# -*- coding: utf-8 -*-
"""Test THUẦN cho 4 patch dọn dữ liệu master data (2026-12).

Không cần site: stub `frappe` trong bộ nhớ rồi khôi phục nguyên trạng.

Phủ:
  1. `migrate_profile_offsets_to_system_variables` (pre_model_sync):
     - chuyển 4 cột offset_* cũ vào bảng con system_variables, idempotent;
     - GIỮ source_doctype của AL Variable Library để máy dò được hệ profile,
       chỉ xoá source_field offset cũ, không đụng default_value;
     - gỡ FVB linked_doctype_field còn trỏ tới cột offset_* đã bỏ.
  2. `clean_product_type_library_defaults` (post_model_sync):
     - xoá default_value trùng ở AL Variable Library (source AL Product Type)
       và FVB linked_doctype_field trỏ AL Product Type; giữ nguồn, idempotent.
  3. `drop_supplier_price_list_doctypes` (post_model_sync):
     - gỡ menu, xoá DocType con trước cha, DROP 2 bảng; chạy lại không lỗi.
  4. `cleanup_legacy_scrap_and_cross_row` (post_model_sync):
     - xoá dòng Library `scrap_pct` nhóm Row Literals; bỏ `scrap_pct` khỏi
       `AL Variable Cross Row.fields`; giữ nguyên dòng/JSON khác, idempotent,
       bỏ qua khi thiếu bảng/cột hoặc JSON hỏng.

Chạy:
    python3 alumglass/tests/test_master_data_cleanup_patches.py
"""
import importlib.util
import json
import os
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
if _APP_ROOT not in sys.path:
    sys.path.insert(0, _APP_ROOT)

_PATCH_DIR = os.path.join(_APP_ROOT, "alumglass", "patches", "v1_0")
_OFFSET_REL = os.path.join(
    _PATCH_DIR, "migrate_profile_offsets_to_system_variables.py")
_PRODUCT_TYPE_REL = os.path.join(
    _PATCH_DIR, "clean_product_type_library_defaults.py")
_DROP_REL = os.path.join(_PATCH_DIR, "drop_supplier_price_list_doctypes.py")
_CLEANUP_REL = os.path.join(
    _PATCH_DIR, "cleanup_legacy_scrap_and_cross_row.py")
_MASTER_CLEANUP_REL = os.path.join(
    _APP_ROOT, "alumglass", "setup", "master_data_cleanup.py")


def _matches(row, filters):
    for key, expected in (filters or {}).items():
        actual = row.get(key)
        if isinstance(expected, (tuple, list)) and expected:
            op, operand = expected[0], expected[1]
            if op == "in":
                if actual not in operand:
                    return False
            elif op == "not in":
                if actual in operand:
                    return False
            else:
                raise AssertionError("filter chưa hỗ trợ: %r" % (expected,))
        elif actual != expected:
            return False
    return True


class _FakeDB:
    def __init__(self, state):
        self.state = state

    def table_exists(self, doctype, cached=False):
        return doctype in self.state["tables"]

    def has_column(self, doctype, column):
        return column in self.state["columns"].get(doctype, set())

    def exists(self, doctype, name=None):
        if doctype == "DocType":
            return True if name in self.state["doctypes"] else None
        return None

    def set_value(self, doctype, name, field_or_dict, value=None,
                  update_modified=True):
        if isinstance(field_or_dict, dict):
            values = dict(field_or_dict)
        else:
            values = {field_or_dict: value}
        self.state["set_values"].append((doctype, name, values))
        rows = self.state["rows"].get(doctype, [])
        for row in rows:
            if row.get("name") == name:
                row.update(values)
                return

    def delete(self, doctype, name):
        rows = self.state["rows"].get(doctype, [])
        self.state["rows"][doctype] = [
            row for row in rows if row.get("name") != name]

    def commit(self):
        self.state["commits"] += 1

    def sql_ddl(self, query):
        self.state["ddl"].append(query)

    def sql(self, query, values=None, as_dict=False):
        q = query.lower()
        if "tabal profile system variable" in q:
            if "select ifnull(max(`idx`)" in q:
                parent = values[0]
                idxs = [
                    int(r.get("idx") or 0)
                    for r in self.state["child_rows"]
                    if r.get("parent") == parent]
                return [(max(idxs) if idxs else 0,)]
            if q.strip().startswith("select `variable`"):
                parent = values[0]
                return [
                    {"variable": r.get("variable")}
                    for r in self.state["child_rows"]
                    if r.get("parent") == parent]
            if q.strip().startswith("insert into"):
                columns = [part.strip().strip("`") for part in
                           q.split("(", 1)[1].split(")", 1)[0].split(",")]
                row = dict(zip(columns, values))
                self.state["child_rows"].append(row)
                return []
        if "tabal profile system" in q and q.strip().startswith("select"):
            columns = [part.strip().strip("`") for part in
                       q.split("select ", 1)[1].split(" from ", 1)[0].split(",")]
            out = []
            for row in self.state["profiles"]:
                out.append({col: row.get(col) for col in columns})
            return out
        return []


def _build_frappe(state):
    frappe = types.ModuleType("frappe")
    frappe.__path__ = []
    frappe.db = _FakeDB(state)
    frappe.session = types.SimpleNamespace(user="Administrator")
    frappe.utils = types.SimpleNamespace(
        now_datetime=lambda: "2026-12-15 10:00:00")

    def get_all(doctype, filters=None, fields=None, pluck=None, **kwargs):
        rows = [row for row in state["rows"].get(doctype, [])
                if _matches(row, filters)]
        if pluck:
            return [row.get(pluck) for row in rows]
        if fields:
            return [{f: row.get(f) for f in fields} for row in rows]
        return list(rows)

    def delete_doc(doctype, name=None, **kwargs):
        state["deleted"].append((doctype, name))
        if doctype == "DocType" and name in state.get("doctypes", set()):
            state["doctypes"].discard(name)
        if name and doctype in state["rows"]:
            state["rows"][doctype] = [
                row for row in state["rows"][doctype]
                if row.get("name") != name]

    frappe.get_all = get_all
    frappe.delete_doc = delete_doc
    frappe.generate_hash = lambda length=10: ("hash%06d" % length)[:length]
    frappe.log_error = lambda **kwargs: state["logs"].append(kwargs)
    frappe.get_traceback = lambda: ""
    frappe.logger = lambda *a, **k: types.SimpleNamespace(
        info=lambda *args, **kw: None,
        warning=lambda *args, **kw: None,
        error=lambda *args, **kw: None)
    return frappe


def _load_patch(rel_path, state):
    saved = {name: sys.modules.get(name) for name in ("frappe",)}
    sys.modules["frappe"] = _build_frappe(state)
    module_name = "alumglass.patches.v1_0._test_" + os.path.basename(
        rel_path).replace(".py", "")
    sys.modules.pop(module_name, None)
    spec = importlib.util.spec_from_file_location(module_name, rel_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module, saved


def _restore(saved):
    for name, old in saved.items():
        if old is None:
            sys.modules.pop(name, None)
        else:
            sys.modules[name] = old


# ══════════════════════════════════════════════════════════════════════
# 1. migrate_profile_offsets_to_system_variables
# ══════════════════════════════════════════════════════════════════════
def _offset_state():
    return {
        "tables": {
            "AL Profile System", "AL Profile System Variable",
            "AL Variable Library", "Formula Variable Binding"},
        "columns": {
            "AL Profile System": {
                "offset_frame", "offset_glass", "offset_fixed",
                "offset_crossbar"},
            "AL Profile System Variable": {
                "name", "parent", "parentfield", "parenttype", "idx",
                "creation", "modified", "modified_by", "owner", "docstatus",
                "variable", "value", "is_active"},
            "AL Variable Library": {"source_doctype", "source_field"},
        },
        "profiles": [
            {"name": "XINGFA_55", "offset_frame": 48, "offset_glass": 90,
             "offset_fixed": 50, "offset_crossbar": 48},
            {"name": "ALUMIL_M9560", "offset_frame": 44, "offset_glass": 86,
             "offset_fixed": 46, "offset_crossbar": 44},
        ],
        "child_rows": [
            {"name": "c1", "parent": "ALUMIL_M9560",
             "parentfield": "system_variables", "variable": "OFFSET_FRAME",
             "value": "44", "is_active": 1, "idx": 1},
        ],
        "rows": {
            "AL Variable Library": [
                {"name": "OFFSET_FRAME", "source_doctype": "AL Profile System",
                 "source_field": "offset_frame", "default_value": ""},
                {"name": "OFFSET_DO_NGANG", "source_doctype": "AL Profile System",
                 "source_field": "offset_crossbar", "default_value": "0"},
                {"name": "NC_SX_PCT", "source_doctype": "AL Product Type",
                 "source_field": "nc_pct", "default_value": ""},
            ],
            "Formula Variable Binding": [
                {"name": "FVB-OFF", "source_type": "linked_doctype_field",
                 "source_config": json.dumps({
                     "link_field": "profile_system",
                     "target_doctype": "AL Profile System",
                     "target_field": "offset_frame"})},
                {"name": "FVB-OTHER", "source_type": "linked_doctype_field",
                 "source_config": json.dumps({
                     "link_field": "product_type",
                     "target_doctype": "AL Product Type",
                     "target_field": "nc_pct"})},
            ],
        },
        "set_values": [], "deleted": [], "ddl": [], "logs": [], "commits": 0,
    }


class TestOffsetPatch(unittest.TestCase):
    def test_chuyen_gia_tri_va_idempotent(self):
        state = _offset_state()
        mod, saved = _load_patch(_OFFSET_REL, state)
        try:
            mod.execute()
            after_first = [r for r in state["child_rows"]]
            mod.execute()
            after_second = [r for r in state["child_rows"]]
        finally:
            _restore(saved)
        # ALUMIL đã có OFFSET_FRAME → không thêm trùng.
        alumil = [r for r in after_first if r.get("parent") == "ALUMIL_M9560"]
        self.assertEqual(sorted(r["variable"] for r in alumil),
                         ["OFFSET_DO_NGANG", "OFFSET_FIXED",
                          "OFFSET_FRAME", "OFFSET_GLASS"])
        xingfa = [r for r in after_first if r.get("parent") == "XINGFA_55"]
        self.assertEqual(len(xingfa), 4)
        by_var = {r["variable"]: r["value"] for r in xingfa}
        self.assertEqual(by_var["OFFSET_FRAME"], "48")
        self.assertEqual(by_var["OFFSET_DO_NGANG"], "48")
        # Chạy lại không thêm dòng.
        self.assertEqual(len(after_second), len(after_first))

    def test_giu_source_doctype_xoa_source_field(self):
        state = _offset_state()
        mod, saved = _load_patch(_OFFSET_REL, state)
        try:
            mod.execute()
        finally:
            _restore(saved)
        lib = {r["name"]: r for r in state["rows"]["AL Variable Library"]}
        self.assertEqual(lib["OFFSET_FRAME"]["source_doctype"],
                         "AL Profile System")
        self.assertEqual(lib["OFFSET_FRAME"]["source_field"], "")
        self.assertEqual(lib["OFFSET_DO_NGANG"]["source_doctype"],
                         "AL Profile System")
        self.assertEqual(lib["OFFSET_DO_NGANG"]["source_field"], "")
        self.assertEqual(lib["OFFSET_DO_NGANG"]["default_value"], "0")
        # Dòng không liên quan không bị đổi.
        self.assertEqual(lib["NC_SX_PCT"]["source_field"], "nc_pct")

    def test_go_fvb_cu_tro_cot_offset(self):
        state = _offset_state()
        mod, saved = _load_patch(_OFFSET_REL, state)
        try:
            mod.execute()
        finally:
            _restore(saved)
        deleted = [name for doctype, name in state["deleted"]
                   if doctype == "Formula Variable Binding"]
        self.assertEqual(deleted, ["FVB-OFF"])
        left = {r["name"] for r in state["rows"]["Formula Variable Binding"]}
        self.assertEqual(left, {"FVB-OTHER"})


# ══════════════════════════════════════════════════════════════════════
# 2. clean_product_type_library_defaults
# ══════════════════════════════════════════════════════════════════════
def _product_type_state():
    return {
        "tables": set(),
        "columns": {},
        "doctypes": {"AL Variable Library", "Formula Variable Binding"},
        "rows": {
            "AL Variable Library": [
                {"name": "NC_SX_PCT", "var_name": "NC_SX_PCT",
                 "source_doctype": "AL Product Type",
                 "source_field": "nc_pct", "default_value": "12"},
                {"name": "NC_LD_PCT", "var_name": "NC_LD_PCT",
                 "source_doctype": "AL Product Type",
                 "source_field": "nc_ld_rate", "default_value": ""},
                {"name": "PROFIT_MARGIN", "var_name": "PROFIT_MARGIN",
                 "source_doctype": "AL Product Type",
                 "source_field": "", "default_value": "20"},
            ],
            "Formula Variable Binding": [
                {"name": "FVB-NC", "variable_name": "NC_SX_PCT",
                 "source_type": "linked_doctype_field",
                 "source_config": json.dumps({
                     "target_doctype": "AL Product Type",
                     "target_field": "nc_pct"}),
                 "default_value": "0.12"},
                {"name": "FVB-CONST", "variable_name": "NC_SX_PCT",
                 "source_type": "constant",
                 "source_config": "{}", "default_value": "0.12"},
                {"name": "FVB-OTHER", "variable_name": "OFFSET_FRAME",
                 "source_type": "linked_doctype_field",
                 "source_config": json.dumps({
                     "target_doctype": "AL Profile System",
                     "target_field": "offset_frame"}),
                 "default_value": "0"},
            ],
        },
        "set_values": [], "deleted": [], "ddl": [], "logs": [], "commits": 0,
    }


class TestProductTypePatch(unittest.TestCase):
    def test_xoa_default_trung_va_idempotent(self):
        state = _product_type_state()
        mod, saved = _load_patch(_PRODUCT_TYPE_REL, state)
        try:
            mod.execute()
            first_set_values = list(state["set_values"])
            mod.execute()
            second_set_values = list(state["set_values"])
        finally:
            _restore(saved)
        self.assertEqual(len(first_set_values), 2)
        self.assertEqual(len(second_set_values), 2,
                         "chạy lại không được xoá thêm")
        updated = {(d, n): v for d, n, v in first_set_values}
        self.assertEqual(updated[("AL Variable Library", "NC_SX_PCT")],
                         {"default_value": ""})
        self.assertEqual(
            updated[("Formula Variable Binding", "FVB-NC")],
            {"default_value": ""})
        lib = {r["name"]: r for r in state["rows"]["AL Variable Library"]}
        # Giữ nguyên nguồn, chỉ xoá default_value.
        self.assertEqual(lib["NC_SX_PCT"]["source_doctype"], "AL Product Type")
        self.assertEqual(lib["NC_SX_PCT"]["source_field"], "nc_pct")
        # Dòng source_field rỗng không bị coi là nguồn AL Product Type.
        self.assertEqual(lib["PROFIT_MARGIN"]["default_value"], "20")
        # FVB constant/nguồn khác không bị đụng.
        fvb = {r["name"]: r for r in
               state["rows"]["Formula Variable Binding"]}
        self.assertEqual(fvb["FVB-CONST"]["default_value"], "0.12")
        self.assertEqual(fvb["FVB-OTHER"]["default_value"], "0")


# ══════════════════════════════════════════════════════════════════════
# 3. drop_supplier_price_list_doctypes
# ══════════════════════════════════════════════════════════════════════
class TestDropSupplierPriceListPatch(unittest.TestCase):
    def _state(self, ductypes_present=True):
        return {
            "tables": set(), "columns": {},
            "doctypes": ({"AL Supplier Price List",
                          "AL Supplier Price List Item",
                          "Workspace Sidebar Item"}
                         if ductypes_present else {"Workspace Sidebar Item"}),
            "rows": {
                "Workspace Sidebar Item": [
                    {"name": "SBI-1", "link_to": "AL Supplier Price List"},
                    {"name": "SBI-2", "link_to": "AL BOM"},
                ],
            },
            "set_values": [], "deleted": [], "ddl": [], "logs": [],
            "commits": 0,
        }

    def test_go_menu_xoa_doctype_va_drop_bang(self):
        state = self._state()
        mod, saved = _load_patch(_DROP_REL, state)
        try:
            mod.execute()
            mod.execute()
        finally:
            _restore(saved)
        sidebar_deleted = [
            name for doctype, name in state["deleted"]
            if doctype == "Workspace Sidebar Item"]
        self.assertEqual(sidebar_deleted, ["SBI-1"])
        doctype_deleted = [
            name for doctype, name in state["deleted"] if doctype == "DocType"]
        self.assertIn("AL Supplier Price List", doctype_deleted)
        self.assertIn("AL Supplier Price List Item", doctype_deleted)
        self.assertLess(doctype_deleted.index("AL Supplier Price List Item"),
                        doctype_deleted.index("AL Supplier Price List"))
        self.assertIn("DROP TABLE IF EXISTS `tabAL Supplier Price List Item`",
                      state["ddl"])
        self.assertIn("DROP TABLE IF EXISTS `tabAL Supplier Price List`",
                      state["ddl"])
        # Chạy lần hai không xoá thêm DocType (idempotent).
        self.assertEqual(doctype_deleted.count("AL Supplier Price List"), 1)

    def test_chay_duoc_khi_da_xoa_truoc(self):
        state = self._state(ductypes_present=False)
        mod, saved = _load_patch(_DROP_REL, state)
        try:
            mod.execute()
        finally:
            _restore(saved)
        doctype_deleted = [
            name for doctype, name in state["deleted"] if doctype == "DocType"]
        self.assertEqual(doctype_deleted, [])
        self.assertEqual(len(state["ddl"]), 2)


# ══════════════════════════════════════════════════════════════════════
# 4. cleanup_legacy_scrap_and_cross_row
# ══════════════════════════════════════════════════════════════════════
class TestCleanupLegacyScrapPatch(unittest.TestCase):
    def _state(self, with_data=True):
        state = {
            "tables": ({"AL Variable Library", "AL Variable Cross Row"}
                       if with_data else set()),
            "columns": (
                {"AL Variable Library": {"var_name", "group_label"},
                 "AL Variable Cross Row": {"fields"}}
                if with_data else {}),
            "rows": {
                "AL Variable Library": [
                    {"name": "scrap_pct", "var_name": "scrap_pct",
                     "group_label": "Row Literals"},
                    {"name": "unit_price", "var_name": "unit_price",
                     "group_label": "Row Literals"},
                    # Cùng var_name nhưng KHÔNG nhóm Row Literals ⇒ giữ.
                    {"name": "scrap_pct_khac", "var_name": "scrap_pct",
                     "group_label": "Khác"},
                ] if with_data else [],
                "AL Variable Cross Row": [
                    {"name": "CR-1", "parent": "P_BOM_DEFAULT",
                     "parenttype": "AL Variable Profile",
                     "parentfield": "cross_row",
                     "fields": json.dumps(
                         ["width", "scrap_pct", "qty"])},
                    {"name": "CR-2", "parent": "P_OTHER",
                     "parenttype": "AL Variable Profile",
                     "parentfield": "cross_row",
                     "fields": json.dumps(["width", "qty"])},
                    {"name": "CR-3", "parent": "P_BAD",
                     "parenttype": "AL Variable Profile",
                     "parentfield": "cross_row",
                     "fields": "[not json"},
                    {"name": "CR-4", "parent": "P_EMPTY",
                     "parenttype": "AL Variable Profile",
                     "parentfield": "cross_row",
                     "fields": ""},
                ] if with_data else [],
            },
            "set_values": [], "deleted": [], "ddl": [], "logs": [],
            "commits": 0,
        }
        return state

    def test_xoa_library_va_clean_cross_row_idempotent(self):
        state = self._state()
        mod, saved = _load_patch(_CLEANUP_REL, state)
        try:
            mod.execute()
            mod.execute()
        finally:
            _restore(saved)

        lib_names = [r["name"]
                     for r in state["rows"]["AL Variable Library"]]
        self.assertEqual(lib_names, ["unit_price", "scrap_pct_khac"])
        deleted_lib = [name for doctype, name in state["deleted"]
                       if doctype == "AL Variable Library"]
        self.assertEqual(deleted_lib, ["scrap_pct"],
                         "chạy lại ⛔ xoá thêm / xoá nhầm dòng khác nhóm")

        rows = {r["name"]: r for r in state["rows"]["AL Variable Cross Row"]}
        self.assertEqual(json.loads(rows["CR-1"]["fields"]),
                         ["width", "qty"])
        self.assertEqual(json.loads(rows["CR-2"]["fields"]),
                         ["width", "qty"])
        # JSON hỏng / rỗng: giữ nguyên, ⛔ tự đổi thành allowlist.
        self.assertEqual(rows["CR-3"]["fields"], "[not json")
        self.assertEqual(rows["CR-4"]["fields"], "")
        cleaned = [name for doctype, name, _v in state["set_values"]
                   if doctype == "AL Variable Cross Row"]
        self.assertEqual(cleaned, ["CR-1"],
                         "chạy lại ⛔ ghi thêm dòng đã sạch")

    def test_khong_co_du_lieu_khong_loi(self):
        state = self._state(with_data=False)
        mod, saved = _load_patch(_CLEANUP_REL, state)
        try:
            mod.execute()
        finally:
            _restore(saved)
        self.assertEqual(state["deleted"], [])
        self.assertEqual(state["set_values"], [])
        self.assertFalse(
            [e for e in state["logs"]
             if "cleanup_legacy_scrap_and_cross_row" in str(e)])

    def test_thieu_cot_cung_bo_qua_khong_loi(self):
        state = self._state()
        state["columns"] = {}
        mod, saved = _load_patch(_CLEANUP_REL, state)
        try:
            mod.execute()
        finally:
            _restore(saved)
        self.assertEqual(state["deleted"], [])
        self.assertEqual(state["set_values"], [])


# ══════════════════════════════════════════════════════════════════════
# 5. master_data_cleanup — làm trống item-related trong JSON snapshot
# ══════════════════════════════════════════════════════════════════════
def _snapshot_state():
    snapshot = {
        "bom_code": "BOM-CDMQ-2C",
        "set_code": "BOM-CDMQ-2C",
        "representative_item": "NHOM-XINGFA",
        "item_code": "NHOM-XINGFA",
        "default_accessory_set": "ACC-CDMQ-2C",
        "accessory_set": "ACC-CDMQ-2C",
        "variable_set": "VS-CDMQ",
        "profile_system": "XINGFA_55",
        "product_type": "DOOR",
        "items": [
            {
                "slug": "khung_dung",
                "line_name": "Khung đứng",
                "item_code": "NHOM-XINGFA",
                "price_base_item": "NHOM-XINGFA",
                "default_glass_master": "KINH-LOWE-24",
                "item_group": "NHOM_XINGFA",
                "width": "H_mm",
                "qty": "2",
                "calc_pattern": "LENGTH_TO_WEIGHT",
                "default_accessory_set": "X-GIU-NGUYEN",
            }
        ],
    }
    return {
        "tables": {"AL BOM Version"},
        "columns": {"AL BOM Version": {"name", "bom_set_snapshot"}},
        "doctypes": {"AL BOM Version", "AL BOM", "AL Bom Item"},
        "rows": {
            "DocField": [
                {"parent": "AL Bom Item", "fieldname": "item_code",
                 "fieldtype": "Link", "options": "Item"},
                {"parent": "AL Bom Item", "fieldname": "price_base_item",
                 "fieldtype": "Link", "options": "Item"},
                {"parent": "AL BOM", "fieldname": "representative_item",
                 "fieldtype": "Link", "options": "Item"},
                {"parent": "AL BOM", "fieldname": "default_accessory_set",
                 "fieldtype": "Link", "options": "AL Accessory Set"},
                {"parent": "AL Accessory Set", "fieldname": "item_code",
                 "fieldtype": "Link", "options": "Item"},
            ],
            "Custom Field": [],
            "AL BOM Version": [
                {"name": "V1", "bom_set_snapshot": json.dumps(snapshot)},
                {"name": "V2", "bom_set_snapshot": "[not json"},
                {"name": "V3", "bom_set_snapshot": json.dumps({
                    "bom_code": "B2",
                    "items": [{"item_code": "", "price_base_item": None,
                               "width": "W_mm"}],
                })},
            ],
        },
        "set_values": [], "deleted": [], "ddl": [], "logs": [],
        "commits": 0,
    }


class TestMasterDataCleanupSnapshot(unittest.TestCase):
    def test_lam_trong_json_item_giu_cau_truc_va_field_khac(self):
        state = _snapshot_state()
        mod, saved = _load_patch(_MASTER_CLEANUP_REL, state)
        try:
            first = mod.clear_snapshot_item_links()
            second = mod.clear_snapshot_item_links()
        finally:
            _restore(saved)
        self.assertEqual(first, [{
            "doctype": "AL BOM Version",
            "field": "bom_set_snapshot",
            "rows": 1,
        }])
        self.assertEqual(second, [],
                         "chạy lại khi đã sạch ⛔ ghi thêm")
        self.assertEqual(len(state["set_values"]), 1)

        rows = {r["name"]: r for r in state["rows"]["AL BOM Version"]}
        snap = json.loads(rows["V1"]["bom_set_snapshot"])
        # Field item-related bị làm trống (kể cả trong dòng con).
        self.assertEqual(snap["representative_item"], "")
        self.assertEqual(snap["item_code"], "")
        row = snap["items"][0]
        self.assertEqual(row["item_code"], "")
        self.assertEqual(row["price_base_item"], "")
        self.assertEqual(row["item_group"], "")
        # Field khác giữ nguyên — kể cả bộ phụ kiện và kính (⛔ phải Item).
        self.assertEqual(snap["default_accessory_set"], "ACC-CDMQ-2C")
        self.assertEqual(snap["accessory_set"], "ACC-CDMQ-2C")
        self.assertEqual(row["default_accessory_set"], "X-GIU-NGUYEN")
        self.assertEqual(row["default_glass_master"], "KINH-LOWE-24")
        self.assertEqual(row["width"], "H_mm")
        self.assertEqual(row["qty"], "2")
        self.assertEqual(row["calc_pattern"], "LENGTH_TO_WEIGHT")
        self.assertEqual(snap["bom_code"], "BOM-CDMQ-2C")
        # JSON hỏng giữ nguyên; bản đã sạch ⛔ bị ghi lại.
        self.assertEqual(rows["V2"]["bom_set_snapshot"], "[not json")
        self.assertEqual(json.loads(rows["V3"]["bom_set_snapshot"])["items"][0],
                         {"item_code": "", "price_base_item": None,
                          "width": "W_mm"})

    def test_danh_sach_field_lay_tu_metadata_khong_qua_rong(self):
        state = _snapshot_state()
        mod, saved = _load_patch(_MASTER_CLEANUP_REL, state)
        try:
            fields = mod._snapshot_item_link_fields()
        finally:
            _restore(saved)
        self.assertEqual(
            fields,
            ["item_code", "item_group", "price_base_item",
             "representative_item"])
        self.assertNotIn("default_accessory_set", fields)
        self.assertNotIn("default_glass_master", fields)

    def test_ham_thuan_xu_ly_ca_list_va_idempotent(self):
        state = _snapshot_state()
        mod, saved = _load_patch(_MASTER_CLEANUP_REL, state)
        try:
            data = [{"item_code": "X", "qty": "1",
                     "default_accessory_set": "ACC-1"}]
            cleaned, changed = mod.clear_item_values_in_json(
                data, ["item_code"])
            again, changed_again = mod.clear_item_values_in_json(
                cleaned, ["item_code"])
        finally:
            _restore(saved)
        self.assertTrue(changed)
        self.assertEqual(cleaned, [{"item_code": "", "qty": "1",
                                    "default_accessory_set": "ACC-1"}])
        self.assertFalse(changed_again)
        self.assertEqual(again, cleaned)


if __name__ == "__main__":
    unittest.main(verbosity=2)
