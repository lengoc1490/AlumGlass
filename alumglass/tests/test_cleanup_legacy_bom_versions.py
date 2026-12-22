"""Test THUẦN cho patch dọn `AL BOM Version` cũ (`legacy_bom_cleanup`).

Không cần site: `frappe` được stub trong bộ nhớ (bảng dạng list dict) rồi
khôi phục nguyên trạng. Kiểm:
  1. Xoá HẾT version cũ của BOM mẫu (Published/Draft/Retired), gỡ
     `AL BOM.current_version` trước khi xoá, tạo lại 1 version mới Published
     với snapshot sạch `rule_input_expr`, đúng mã sản phẩm mới, gán lại
     `current_version`.
  2. BOM ngoài mẫu: chỉ xoá version có snapshot chứa `rule_input_expr` (kể cả
     lồng nhau); giữ version không legacy; trả `current_version` về version
     còn lại mới hơn hoặc trống.
  3. Quotation Item trỏ version đã xoá được trỏ lại version mới; dữ liệu test
     đổi mã sản phẩm cũ → mã mới, kính `KINH_01` → `KINH-01`, dọn
     `glass_master_map` cũ, xoá kết quả cũ; chứng từ thật giữ kết quả, không
     đổi `rate`/số tiền.
  4. Idempotent: chạy lần 2 không xoá/tạo/ghi gì thêm.
  5. Thiếu DocType/cột: không ném lỗi, không chặn migrate.

Chạy:
    cd ~/myfrappe/apps/alumglass
    python3 alumglass/tests/test_cleanup_legacy_bom_versions.py
"""
import copy
import importlib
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

_NEW_ITEM_KEYS = ("is_glass_category", "is_representative_glass")


def _item_row(slug, item_code, *, legacy_key=False, glass=False):
    row = {
        "slug": slug,
        "line_name": slug,
        "category": "KINH" if glass else "NHOM",
        "is_glass_category": 1 if glass else 0,
        "is_active": 1,
        "item_selection_mode": "Fixed",
        "item_code": item_code,
        "is_representative_glass": 0,
        "item_rule": None,
        "rule_input_row": None,
        "width": "W_mm",
        "height": "",
        "qty": "1",
        "calc_pattern": "AREA" if glass else "LENGTH_TO_WEIGHT",
        "cost_bucket": "VL_KINH" if glass else "VL_NHOM",
        "price_base_item": self_pbi(item_code, glass),
        "default_glass_master": "KINH-LOWE-24" if glass else None,
    }
    if legacy_key:
        row["rule_input_expr"] = "items.kinh_tren.width"
    return row


def self_pbi(item_code, glass):
    return "" if glass else item_code


def _bom(code, rep, current, items):
    return {
        "name": code,
        "bom_code": code,
        "bom_name": "BOM %s" % code,
        "representative_item": rep,
        "current_version": current,
        "default_cost_template": "CT-01-STANDARD",
        "is_active": 1,
        "items": items,
    }


def _version(name, bom, version_name, state, snapshot, creation):
    return {
        "name": name,
        "bom": bom,
        "version_name": version_name,
        "workflow_state": state,
        "bom_set_snapshot": json.dumps(snapshot, ensure_ascii=False)
        if not isinstance(snapshot, str) else snapshot,
        "creation": creation,
        "modified": creation,
    }


def _old_sample_snapshot(bom_code, rep, *, with_legacy=True):
    items = [
        {
            "slug": "khung_ngang_tren",
            "item_code": "XF55-KB-20",
            "default_glass_master": "KINH_01" if with_legacy else None,
        },
        {
            "slug": "nep_kinh_tren",
            "item_code": "",
            "rule_input_expr": "items.kinh_tren.width" if with_legacy
            else "",
        },
    ]
    for row in items:
        if not with_legacy:
            row.pop("rule_input_expr", None)
    return {
        "bom_code": bom_code,
        "representative_item": rep,
        "items": items,
    }


def _initial_store():
    xf55_items = [
        _item_row("khung_ngang_tren", "XF-C3328"),
        _item_row("khung_ngang_duoi", "XF-C3328"),
        _item_row("kinh_tren", "KINH-LOWE-24", glass=True),
        _item_row("nep_kinh_tren", "", legacy_key=True),
    ]
    two_c_items = [
        _item_row("khung_ngang_tren", "XF55-KB-20"),
        _item_row("kinh_tren", "KINH-LOWE-24", glass=True),
    ]
    four_c_items = [
        _item_row("khung_ngang_tren", "XF55-KB-20"),
        _item_row("kinh_tren", "KINH-LOWE-24", glass=True),
    ]
    al_bom_items = []
    for bom_code, items in (
            ("BOM-CDMQ-2C", two_c_items),
            ("BOM-CDMQ-2C-XF55", xf55_items),
            ("BOM-CDMQ-4C", four_c_items)):
        for row in items:
            child = dict(row)
            child["name"] = "%s-%s" % (bom_code, row["slug"])
            child["parent"] = bom_code
            child["parenttype"] = "AL BOM"
            child.setdefault("is_active", 1)
            al_bom_items.append(child)

    store = {
        "AL BOM": [
            _bom("BOM-CDMQ-2C", "NHOM-XINGFA", "V-SAMPLE-OLD-1",
                 two_c_items),
            _bom("BOM-CDMQ-2C-XF55", "XF-C3328", "V-XF-OLD", xf55_items),
            _bom("BOM-CDMQ-4C", "NHOM-XINGFA", "V-4C-OLD", four_c_items),
            _bom("BOM-REAL", "REAL-PROD", "VR-OLD-LEGACY",
                 [_item_row("khung", "REAL-ITEM")]),
            _bom("BOM-REAL2", "REAL2-PROD", "VR2-LEGACY",
                 [_item_row("khung", "REAL2-ITEM")]),
        ],
        "AL Bom Item": al_bom_items,
        "AL BOM Version": [
            _version(
                "V-SAMPLE-OLD-1", "BOM-CDMQ-2C", "v1.0", "Published",
                _old_sample_snapshot("BOM-CDMQ-2C", "NHOM-XINGFA"),
                "2026-12-17 10:00:00"),
            _version(
                "V-SAMPLE-OLD-2", "BOM-CDMQ-2C", "v1.1", "Draft",
                _old_sample_snapshot("BOM-CDMQ-2C", "CDMQ-2C + FIX",
                                     with_legacy=False),
                "2026-12-18 10:00:00"),
            _version(
                "V-XF-OLD", "BOM-CDMQ-2C-XF55", "v1.0", "Published",
                _old_sample_snapshot("BOM-CDMQ-2C-XF55", "XF-C3328",
                                     with_legacy=False),
                "2026-12-18 11:00:00"),
            _version(
                "V-4C-OLD", "BOM-CDMQ-4C", "v1.0", "Retired",
                _old_sample_snapshot("BOM-CDMQ-4C", "NHOM-XINGFA"),
                "2026-12-16 10:00:00"),
            _version(
                "VR-OLD-LEGACY", "BOM-REAL", "v1.0", "Published",
                {"items": [{"slug": "x", "rule_input_expr": "old"}]},
                "2026-11-01 10:00:00"),
            _version(
                "VR-GOOD", "BOM-REAL", "v1.1", "Published",
                {"items": [{"slug": "x", "item_code": "REAL-ITEM"}]},
                "2026-01-01 10:00:00"),
            _version(
                "VR-NEWER", "BOM-REAL", "v1.2", "Draft",
                {"items": [{"slug": "x", "item_code": "REAL-ITEM"}]},
                "2026-06-01 10:00:00"),
            _version(
                "VR2-LEGACY", "BOM-REAL2", "v1.0", "Published",
                {"items": [{"meta": {"rule_input_expr": "old"}}]},
                "2026-11-02 10:00:00"),
        ],
        "AL Cost Template": [{
            "name": "CT-01-STANDARD",
            "template_code": "CT-01-STANDARD",
            "items": [{"line_code": "GIA_VAT", "calc_formula": "GIA_BAN + VAT"}],
        }],
        "Item": [
            {"name": code, "item_code": code, "item_name": name}
            for code, name in (
                ("CDMQ-2C + FIX",
                 "Cửa đi mở quay 2 cánh + Vách kính cố định"),
                ("CDMQ-4C + FIX",
                 "Cửa đi mở quay 4 cánh + Vách kính cố định"),
                ("KINH-01", "Kính đại diện 01"),
                ("REAL-ITEM", "Vật tư thật"),
            )
        ],
        "AL Glass Master": [
            {"name": "KINH-LOWE-24"},
            {"name": "KINH-DON-8"},
        ],
        "Workflow": [{
            "name": "WF-AL-BOM-VERSION",
            "document_type": "AL BOM Version",
            "is_active": 1,
        }],
        "Workflow Document State": [
            {"parent": "WF-AL-BOM-VERSION", "state": "Draft", "idx": 1},
        ],
        "Quotation": [
            {"name": "QTN-TEST-2C", "party_name": "Khach Hang Test",
             "customer_name": "Khach Test"},
            {"name": "QTN-TEST-4C", "party_name": "Khach Hang Test",
             "customer_name": "Khach Test"},
            {"name": "QTN-REAL", "party_name": "Cong Ty That",
             "customer_name": "Cong Ty That"},
        ],
        "Quotation Item": [
            {
                "name": "QI-TEST-2C", "parent": "QTN-TEST-2C",
                "parenttype": "Quotation", "item_code": "CDMQ-2C",
                "item_name": "Cua di 2 canh - test",
                "al_bom": "BOM-CDMQ-2C",
                "al_bom_version": "V-SAMPLE-OLD-1",
                "al_bom_vars": json.dumps({
                    "W_mm": 2400,
                    "glass_master_map": {
                        "KINH_01": "KINH-LOWE-24",
                        "__slug__kinh_tren": "KINH_01",
                    },
                    "glass_master": "KINH_01",
                }),
                "al_bom_result": "{\"old\": 1}",
                "al_gia_ban": 1000, "al_gia_vat": 1100,
                "al_calc_status": "Success",
                "al_calc_job_id": "job-old", "al_calc_error": "",
            },
            {
                "name": "QI-TEST-XF", "parent": "QTN-TEST-2C",
                "parenttype": "Quotation", "item_code": "XF-C3328",
                "item_name": "Cua 2 canh - test",
                "al_bom": "BOM-CDMQ-2C-XF55",
                "al_bom_version": "V-XF-OLD",
                "al_bom_vars": json.dumps({"W_mm": 1500}),
                "al_bom_result": "{}", "al_gia_ban": 0, "al_gia_vat": 0,
                "al_calc_status": "Failed", "al_calc_job_id": "",
                "al_calc_error": "old error",
            },
            {
                "name": "QI-TEST-GLASS", "parent": "QTN-TEST-2C",
                "parenttype": "Quotation", "item_code": "KINH_01",
                "item_name": "Kính đại diện 01 - test",
                "al_bom": "BOM-CDMQ-2C-XF55",
                "al_bom_version": "V-XF-OLD",
                "al_bom_vars": "",
                "al_bom_result": "{}", "al_gia_ban": 0, "al_gia_vat": 0,
                "al_calc_status": "", "al_calc_job_id": "",
                "al_calc_error": "",
            },
            {
                "name": "QI-TEST-4C", "parent": "QTN-TEST-4C",
                "parenttype": "Quotation", "item_code": "CDMQ-4C",
                "item_name": "Cua di 4 canh - test",
                "al_bom": "BOM-CDMQ-4C",
                "al_bom_version": "V-4C-OLD",
                "al_bom_vars": "{}",
                "al_bom_result": "{\"old\": 4}", "al_gia_ban": 4000,
                "al_gia_vat": 4400, "al_calc_status": "Success",
                "al_calc_job_id": "", "al_calc_error": "",
            },
            {
                "name": "QI-REAL", "parent": "QTN-REAL",
                "parenttype": "Quotation", "item_code": "REAL-ITEM",
                "item_name": "Cửa thật",
                "al_bom": "BOM-REAL",
                "al_bom_version": "VR-OLD-LEGACY",
                "al_bom_vars": "{}",
                "al_bom_result": "{\"real\": 1}",
                "al_gia_ban": 5000, "al_gia_vat": 5500,
                "al_calc_status": "Failed", "al_calc_job_id": "job-real",
                "al_calc_error": "loi cu",
            },
        ],
    }
    return store


# ══════════════════════════════════════════════════════════════════════
# Stub frappe
# ══════════════════════════════════════════════════════════════════════
class _FakeDoc:
    def __init__(self, data, store):
        self._data = copy.deepcopy(data or {})
        self._store = store
        self.flags = types.SimpleNamespace()
        self.name = self._data.get("name") or ""

    def get(self, key, default=None):
        return self._data.get(key, default)

    def _autoname(self):
        if self.name:
            return self.name
        data = self._data
        if data.get("doctype") == "AL BOM Version":
            name = "%s-%s-20261221" % (
                data.get("bom"), data.get("version_name"))
        else:
            name = "ROW-%s" % len(self._store)
        self.name = str(name)
        self._data["name"] = self.name
        return self.name

    def _take_snapshot(self):
        bom = next((row for row in self._store.get("AL BOM", [])
                    if row.get("name") == self._data.get("bom")), None)
        if not bom:
            return
        self._data["bom_set_snapshot"] = json.dumps({
            "bom_code": bom.get("bom_code") or bom.get("name"),
            "representative_item": bom.get("representative_item"),
            "items": copy.deepcopy(bom.get("items") or []),
        }, ensure_ascii=False)
        ct_code = bom.get("default_cost_template")
        ct = next((row for row in self._store.get("AL Cost Template", [])
                   if row.get("name") == ct_code), None)
        if ct:
            self._data["cost_template_snapshot"] = json.dumps({
                "template_code": ct.get("template_code"),
                "items": copy.deepcopy(ct.get("items") or []),
            }, ensure_ascii=False)

    def insert(self, ignore_permissions=False):
        doctype = self._data.get("doctype")
        self._autoname()
        if doctype == "AL BOM Version":
            self._take_snapshot()
        self._store.setdefault(doctype, []).append(copy.deepcopy(self._data))
        if doctype == "AL BOM Version" and \
                self._data.get("workflow_state") == "Published":
            for bom in self._store.get("AL BOM", []):
                if bom.get("name") == self._data.get("bom"):
                    bom["current_version"] = self.name
        return self


def _match(row, filters):
    for key, expected in (filters or {}).items():
        if isinstance(expected, (list, tuple)) and len(expected) == 2 \
                and expected[0] == "in":
            if row.get(key) not in expected[1]:
                return False
        elif row.get(key) != expected:
            return False
    return True


class _FakeDB:
    def __init__(self, store):
        self.store = store
        self.writes = []

    def _rows(self, doctype):
        return self.store.setdefault(doctype, [])

    def table_exists(self, doctype):
        return doctype in self.store

    def has_column(self, doctype, fieldname):
        return True

    def exists(self, doctype, name=None):
        if isinstance(name, dict):
            return any(_match(row, name) for row in self._rows(doctype))
        if name is None:
            return bool(self._rows(doctype))
        return any(row.get("name") == name for row in self._rows(doctype))

    def get_value(self, doctype, filters, fieldname, as_dict=False):
        rows = self._rows(doctype)
        if isinstance(filters, str):
            matched = next(
                (row for row in rows if row.get("name") == filters), None)
        elif isinstance(filters, dict):
            matched = next(
                (row for row in rows if _match(row, filters)), None)
        else:
            matched = None
        if not matched:
            return None
        if as_dict and isinstance(fieldname, (list, tuple)):
            return {field: matched.get(field) for field in fieldname}
        return matched.get(fieldname)

    def get_all(self, doctype, filters=None, fields=None, order_by=None,
                limit=None, pluck=None):
        rows = [row for row in self._rows(doctype) if _match(row, filters)]
        if pluck:
            rows = [row.get(pluck) for row in rows]
        elif fields:
            rows = [{field: row.get(field) for field in fields}
                    for row in rows]
        else:
            rows = [dict(row) for row in rows]
        if limit:
            rows = rows[:limit]
        return rows

    def set_value(self, doctype, name, field_or_dict, value=None,
                  update_modified=True):
        values = field_or_dict if isinstance(field_or_dict, dict) else {
            field_or_dict: value}
        self.writes.append((doctype, name, dict(values)))
        for row in self._rows(doctype):
            if row.get("name") == name:
                row.update(values)
                return True
        return False

    def commit(self):
        pass


def _build_frappe(store):
    frappe = types.ModuleType("frappe")
    frappe.__path__ = []
    frappe.db = _FakeDB(store)
    frappe.flags = types.SimpleNamespace()
    frappe.ValidationError = type("ValidationError", (Exception,), {})
    frappe.DoesNotExistError = type("DoesNotExistError", (Exception,), {})
    frappe.throw = lambda msg=None, *a, **k: (_ for _ in ()).throw(
        frappe.ValidationError(msg))

    def _get_doc(*args, **kwargs):
        if len(args) == 1 and isinstance(args[0], dict):
            return _FakeDoc(args[0], store)
        if len(args) >= 2 and isinstance(args[0], str):
            doctype, name = args[0], args[1]
            for row in store.get(doctype, []):
                if row.get("name") == name:
                    data = dict(row)
                    data.setdefault("doctype", doctype)
                    return _FakeDoc(data, store)
            raise frappe.DoesNotExistError(
                "%s %s không tồn tại" % (doctype, name))
        return _FakeDoc(args[0] if args else {}, store)

    frappe.get_doc = _get_doc
    frappe.get_all = frappe.db.get_all
    frappe.delete_doc = lambda doctype, name, **kwargs: _delete_doc(
        store, doctype, name)
    frappe.clear_document_cache = lambda doctype, name: None
    frappe.logger = lambda *a, **k: types.SimpleNamespace(
        info=lambda *x, **y: None,
        warning=lambda *x, **y: None,
        error=lambda *x, **y: None)
    frappe.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda field: True)
    util = types.ModuleType("frappe.utils")
    util.now = lambda: "2026-12-21 10:00:00"
    util.now_datetime = lambda: types.SimpleNamespace(
        isoformat=lambda: "2026-12-21T10:00:00")
    frappe.utils = util
    return frappe, util


def _delete_doc(store, doctype, name):
    rows = store.get(doctype, [])
    for index, row in enumerate(rows):
        if row.get("name") == name:
            rows.pop(index)
            return True
    return False


_APP_MODULES = (
    "alumglass.setup.legacy_bom_cleanup",
    "alumglass.setup.sample_bom_example",
    "alumglass.setup.sample_products",
)


class CleanupLegacyBomVersionsTest(unittest.TestCase):
    def _load(self, store):
        saved = {name: sys.modules.get(name)
                 for name in ("frappe", "frappe.utils", *_APP_MODULES)}
        setup_pkg = importlib.import_module("alumglass.setup")
        saved_attrs = {}
        for attr in ("legacy_bom_cleanup", "sample_bom_example",
                     "sample_products"):
            saved_attrs[attr] = getattr(setup_pkg, attr, None)
            if hasattr(setup_pkg, attr):
                delattr(setup_pkg, attr)
        frappe, util = _build_frappe(store)
        sys.modules["frappe"] = frappe
        sys.modules["frappe.utils"] = util
        for name in _APP_MODULES:
            sys.modules.pop(name, None)
        module = importlib.import_module(
            "alumglass.setup.legacy_bom_cleanup")
        self.addCleanup(self._restore, saved, saved_attrs)
        return module, frappe

    @staticmethod
    def _restore(saved, saved_attrs):
        pkg = sys.modules.get("alumglass.setup")
        if pkg is not None:
            for attr, old in saved_attrs.items():
                if hasattr(pkg, attr):
                    delattr(pkg, attr)
                if old is not None:
                    setattr(pkg, attr, old)
        for name, old in saved.items():
            if old is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = old

    @staticmethod
    def _rows(store, doctype):
        return {row["name"]: row for row in store.get(doctype, [])}

    def test_cleanup_deletes_old_sample_versions_recreates_clean_and_fixes_quotation(
            self):
        store = _initial_store()
        module, _frappe = self._load(store)

        stats = module.cleanup_legacy_bom_versions(commit=False)

        self.assertEqual(
            set(stats["deleted_sample"]),
            {"V-SAMPLE-OLD-1", "V-SAMPLE-OLD-2", "V-XF-OLD", "V-4C-OLD"})
        self.assertEqual(
            set(stats["deleted_non_sample"]), {"VR-OLD-LEGACY", "VR2-LEGACY"})
        self.assertEqual(stats["delete_failed"], [])
        self.assertIn("BOM-CDMQ-2C", stats["current_version_cleared"])
        self.assertIn("BOM-REAL", stats["current_version_cleared"])
        self.assertIn("BOM-REAL2", stats["current_version_cleared"])

        # BOM ngoài mẫu: giữ version không legacy, current_version về bản mới
        # hơn còn lại; BOM không còn version ⇒ trống.
        versions = self._rows(store, "AL BOM Version")
        self.assertIn("VR-GOOD", versions)
        self.assertIn("VR-NEWER", versions)
        self.assertNotIn("VR-OLD-LEGACY", versions)
        self.assertNotIn("VR2-LEGACY", versions)
        boms = self._rows(store, "AL BOM")
        self.assertEqual(boms["BOM-REAL"]["current_version"], "VR-NEWER")
        self.assertEqual(boms["BOM-REAL2"]["current_version"], "")

        # BOM mẫu: tạo lại đúng 1 version Published mới, current_version trỏ
        # version đó; snapshot sạch rule_input_expr + đúng mã sản phẩm mới.
        self.assertEqual(len(stats["recreated_versions"]), 3)
        for bom_code, expected_rep in (
                ("BOM-CDMQ-2C", "CDMQ-2C + FIX"),
                ("BOM-CDMQ-2C-XF55", "CDMQ-2C + FIX"),
                ("BOM-CDMQ-4C", "CDMQ-4C + FIX")):
            bom = boms[bom_code]
            self.assertEqual(bom["representative_item"], expected_rep)
            new_name = bom["current_version"]
            self.assertTrue(new_name, bom_code)
            version = versions[new_name]
            self.assertEqual(version["bom"], bom_code)
            self.assertEqual(version["workflow_state"], "Published")
            raw = version["bom_set_snapshot"]
            self.assertNotIn("rule_input_expr", raw)
            snap = json.loads(raw)
            self.assertEqual(snap["representative_item"], expected_rep)
            for item in snap["items"]:
                self.assertTrue(all(key in item for key in _NEW_ITEM_KEYS))

        # Quotation test: trỏ version mới, đổi mã sản phẩm/kính mới, dọn map
        # kính cũ, xoá kết quả cũ — KHÔNG đổi số tiền kế toán.
        qitems = self._rows(store, "Quotation Item")
        two_c_version = boms["BOM-CDMQ-2C"]["current_version"]
        xf55_version = boms["BOM-CDMQ-2C-XF55"]["current_version"]
        four_c_version = boms["BOM-CDMQ-4C"]["current_version"]

        qi_2c = qitems["QI-TEST-2C"]
        self.assertEqual(qi_2c["al_bom_version"], two_c_version)
        self.assertEqual(qi_2c["item_code"], "CDMQ-2C + FIX")
        self.assertEqual(qi_2c["item_name"],
                         "Cửa đi mở quay 2 cánh + Vách kính cố định")
        self.assertEqual(qi_2c["al_bom_result"], "")
        self.assertEqual(qi_2c["al_calc_status"], "")
        self.assertEqual(qi_2c["al_calc_job_id"], "")
        self.assertEqual(qi_2c["al_gia_ban"], 0)
        self.assertEqual(qi_2c["al_gia_vat"], 0)
        parsed_vars = json.loads(qi_2c["al_bom_vars"])
        self.assertEqual(parsed_vars["glass_master_map"],
                         {"KINH-01": "KINH-LOWE-24"})
        self.assertEqual(parsed_vars["glass_master"], "")
        self.assertNotIn("KINH_01", qi_2c["al_bom_vars"])

        qi_xf = qitems["QI-TEST-XF"]
        self.assertEqual(qi_xf["al_bom_version"], xf55_version)
        self.assertEqual(qi_xf["item_code"], "CDMQ-2C + FIX")
        self.assertEqual(qi_xf["al_bom_result"], "")
        self.assertEqual(qi_xf["al_calc_error"], "")

        qi_glass = qitems["QI-TEST-GLASS"]
        self.assertEqual(qi_glass["item_code"], "KINH-01")
        self.assertEqual(qi_glass["item_name"], "Kính đại diện 01")
        self.assertEqual(qi_glass["al_bom_version"], xf55_version)

        qi_4c = qitems["QI-TEST-4C"]
        self.assertEqual(qi_4c["al_bom_version"], four_c_version)
        self.assertEqual(qi_4c["item_code"], "CDMQ-4C + FIX")
        self.assertEqual(qi_4c["al_bom_result"], "")

        # Chứng từ thật: chỉ repoint version + gỡ trạng thái lỗi; giữ kết
        # quả/số tiền đã có.
        qi_real = qitems["QI-REAL"]
        self.assertEqual(qi_real["al_bom_version"], "VR-NEWER")
        self.assertEqual(qi_real["al_bom_result"], "{\"real\": 1}")
        self.assertEqual(qi_real["al_gia_ban"], 5000)
        self.assertEqual(qi_real["al_gia_vat"], 5500)
        self.assertEqual(qi_real["al_calc_status"], "")
        self.assertEqual(qi_real["al_calc_error"], "")

    def test_cleanup_is_idempotent(self):
        store = _initial_store()
        module, frappe = self._load(store)

        first = module.cleanup_legacy_bom_versions(commit=False)
        self.assertTrue(first["deleted_sample"])
        self.assertEqual(len(first["recreated_versions"]), 3)
        snapshot_after_first = copy.deepcopy(store)
        writes_after_first = len(frappe.db.writes)

        second = module.cleanup_legacy_bom_versions(commit=False)

        self.assertEqual(second["deleted_sample"], [])
        self.assertEqual(second["deleted_non_sample"], [])
        self.assertEqual(second["recreated_versions"], [])
        self.assertEqual(second["current_version_cleared"], [])
        self.assertEqual(second["other_current_version_updated"], [])
        self.assertEqual(second["quotation"]["repointed"], [])
        self.assertEqual(second["quotation"]["test_items_updated"], [])
        self.assertEqual(second["quotation"]["vars_cleaned"], [])
        self.assertEqual(second["quotation"]["results_cleared"], [])
        self.assertEqual(len(frappe.db.writes), writes_after_first)
        self.assertEqual(store, snapshot_after_first)

    def test_safe_when_tables_missing(self):
        store = {}
        module, _frappe = self._load(store)
        stats = module.cleanup_legacy_bom_versions(commit=False)
        self.assertEqual(stats["deleted_sample"], [])
        self.assertEqual(stats["deleted_non_sample"], [])
        self.assertEqual(stats["recreated_versions"], [])
        self.assertEqual(stats["quotation"]["repointed"], [])

    def test_safe_when_columns_missing(self):
        store = _initial_store()
        module, frappe = self._load(store)
        frappe.db.has_column = lambda doctype, field: False
        stats = module.cleanup_legacy_bom_versions(commit=False)
        # Không ném lỗi; vì thiếu cột tên nên bỏ qua an toàn.
        self.assertIsInstance(stats, dict)

    def test_sample_version_lech_du_lieu_dong_hien_tai_bi_coi_la_cu(self):
        store = _initial_store()
        # Snapshot trông "sạch" (đủ field mới, rep mới) nhưng dòng BOM hiện
        # tại đã đổi supplier_location CT → NM ⇒ vẫn là bản cũ, phải xoá.
        bom_xf = next(row for row in store["AL BOM"]
                      if row["name"] == "BOM-CDMQ-2C-XF55")
        snapshot_items = []
        for item in bom_xf["items"]:
            copy_item = dict(item, supplier_location="CT")
            copy_item.pop("rule_input_expr", None)
            snapshot_items.append(copy_item)
        for item in bom_xf["items"]:
            item["supplier_location"] = "NM"
        for row in store["AL Bom Item"]:
            if row["parent"] == "BOM-CDMQ-2C-XF55":
                row["supplier_location"] = "NM"
        store["AL BOM Version"].append(_version(
            "V-XF-CLEAN-OLD", "BOM-CDMQ-2C-XF55", "v0.9", "Published",
            {
                "bom_code": "BOM-CDMQ-2C-XF55",
                "representative_item": "CDMQ-2C + FIX",
                "items": snapshot_items,
            },
            "2026-12-20 10:00:00"))
        module, _frappe = self._load(store)

        stats = module.cleanup_legacy_bom_versions(commit=False)
        self.assertIn("V-XF-CLEAN-OLD", stats["deleted_sample"])

    def test_patch_wrapper_dang_ky_cuoi_va_chay_duoc(self):
        patches_path = os.path.join(_APP_ROOT, "alumglass", "patches.txt")
        with open(patches_path, encoding="utf-8") as handle:
            entries = [line.strip() for line in handle
                       if line.strip() and not line.strip().startswith("#")]
        self.assertIn(
            "alumglass.patches.v1_0.cleanup_legacy_bom_versions_20261221",
            entries)
        self.assertLess(
            entries.index(
                "alumglass.patches.v1_0.cleanup_legacy_bom_versions_20261221"),
            entries.index(
                "alumglass.patches.v1_0.sync_sample_master_data_20261222"))

        store = _initial_store()
        _module, _frappe = self._load(store)
        patch_path = os.path.join(
            _APP_ROOT, "alumglass", "patches", "v1_0",
            "cleanup_legacy_bom_versions_20261221.py")
        spec = importlib.util.spec_from_file_location(
            "cleanup_legacy_bom_versions_patch_test", patch_path)
        patch = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(patch)
        patch.execute()
        self.assertEqual(len(store["AL BOM Version"]), 5)
        self.assertEqual(
            len([row for row in store["AL BOM Version"]
                 if row["bom"].startswith("BOM-CDMQ")]), 3)

    def test_normalize_test_vars(self):
        store = {}
        module, _frappe = self._load(store)
        cleaned, changed = module.normalize_test_bom_vars(
            {
                "glass_master_map": {
                    "KINH_01": "KINH-LOWE-24",
                    "KINH_02": "KINH_02",
                    "__slug__kinh_tren": "KINH_01",
                },
                "glass_master": "KINH_01",
                "extra_vars": {"KINH_03": "x"},
            },
            {"KINH-LOWE-24", "KINH-DON-8"},
        )
        self.assertTrue(changed)
        self.assertEqual(cleaned["glass_master_map"],
                         {"KINH-01": "KINH-LOWE-24"})
        self.assertEqual(cleaned["glass_master"], "")
        self.assertIn("KINH-03", cleaned["extra_vars"])
        self.assertNotIn("KINH_03", cleaned["extra_vars"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
