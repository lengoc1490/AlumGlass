"""Test THUẦN cho dữ liệu mẫu bổ sung 2026-12-19 (cập nhật 2026-12-21).

Không cần site/bench: `frappe` được thay bằng kho dữ liệu trong bộ nhớ.

Phủ:
  1. Lược đồ: `AL Accessory Set.brand` (Hãng phụ kiện), `AL Bom Item.
     is_representative_glass` (Kính đại diện) chỉ hiện ở dòng kính qua cờ ẩn
     `is_glass_category`, custom field `Item.al_is_glass_representative`,
     `AL Bom Item.supplier_location` là Select `CT`/`NM` (Nơi cấp).
  2. Parser: mọi bộ phụ kiện mẫu có hãng đúng (Draho → DRAHO, Cmech → CMECH,
     Kinlong → KINLONG); 3 bộ báo giá Draho trong `mau_data.md` có DRAHO.
  3. `sample_products`: đủ 10 Item kính đại diện `KINH-01`…`KINH-10`
     (`KINH`, `al_is_glass_representative = 1`) **không** kèm `AL Glass
     Master`/`Item Price` cùng mã và `al_glass_master` để trống; dọn đúng
     các bản ghi mẫu `KINH-xx` cũ (Glass Master + Item Price `Standard
     Selling`, gồm mã cũ `KINH_01`…`KINH_10`) và giữ nguyên glass
     master/Item Price chuẩn khác; đổi mã Item mẫu cũ `KINH_0x` (gạch dưới)
     sang `KINH-0x` (gạch nối) qua rename/merge và bỏ qua Item không đúng
     dấu hiệu mẫu; 18 sản phẩm đúng mã/tên Owner; `SAN_PHAM` là nhóm lá
     (is_group=0); nạp lần 2 không nhân đôi.
  4. `sample_data_import.ensure_accessory_set_brands`: gán brand cho bộ phụ
     kiện mẫu còn trống, không ghi đè hãng người dùng đã đặt.
  5. `sample_products.sync_sample_bom_representative_items`: sửa
     `representative_item` các BOM mẫu + snapshot, không đụng BOM khác hay
     giá trị người dùng đã sửa; chạy lại idempotent.
  6. Patch `v1_0.sync_sample_master_data_20261219` / `...20261221` chạy trọn
     các bước trên (gồm chuẩn hoá Nơi cấp CT/NM).

Chạy:
    python3 alumglass/tests/test_sample_catalog_update.py
"""
import importlib
import json
import os
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
if _APP_ROOT not in sys.path:
    sys.path.insert(0, _APP_ROOT)

_BOM_DIR = os.path.join(_APP_ROOT, "alumglass", "al_bom_engine", "doctype")
_PATCH_NAME = "alumglass.patches.v1_0.sync_sample_master_data_20261219"
_PATCH_20261221 = "alumglass.patches.v1_0.sync_sample_master_data_20261221"


def _load_json(*parts):
    with open(os.path.join(*parts), encoding="utf-8") as handle:
        return json.load(handle)


def _fields_by_name(data):
    return {field["fieldname"]: field for field in data.get("fields") or []}


def _matches(row, filters):
    for key, expected in (filters or {}).items():
        actual = row.get(key)
        if isinstance(expected, (list, tuple)) and expected:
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


class _Meta:
    def __init__(self, doctype):
        self.doctype = doctype

    def has_field(self, fieldname):
        return True


class _FakeDoc:
    def __init__(self, values, store):
        self.data = dict(values)
        self.flags = types.SimpleNamespace()
        self._store = store

    def get(self, key, default=None):
        return self.data.get(key, default)

    def set(self, key, value):
        self.data[key] = value

    def insert(self, ignore_permissions=False):
        doctype = self.data.get("doctype")
        values = dict(self.data)
        name = values.get("name")
        if not name:
            if doctype == "Item":
                name = values.get("item_code")
            elif doctype == "Brand":
                name = values.get("brand")
            elif doctype == "UOM":
                name = values.get("uom_name")
            elif doctype == "Item Group":
                name = values.get("item_group_name")
            elif doctype == "AL Accessory Set":
                name = values.get("set_code")
            elif doctype == "AL Glass Type":
                name = values.get("type_code")
            elif doctype == "AL Glass Master":
                name = values.get("glass_code")
            elif doctype == "Item Price":
                name = "IP-TEST-%04d" % (
                    len(self._store.setdefault("Item Price", [])) + 1)
        values["name"] = name
        self.data["name"] = name
        self._store.setdefault(doctype, []).append(values)
        return self


class _FakeDB:
    def __init__(self, store):
        self.store = store

    def _rows(self, doctype):
        return self.store.setdefault(doctype, [])

    def exists(self, doctype, name=None, filters=None):
        if doctype == "Custom Field":
            return "custom-field-exists"
        if isinstance(name, dict):
            filters = name
            name = None
        rows = self._rows(doctype)
        if name is not None:
            return any(row.get("name") == name for row in rows) or None
        if filters:
            for row in rows:
                if _matches(row, filters):
                    return row.get("name") or True
            return None
        return rows[0].get("name") if rows else None

    def get_value(self, doctype, filters, fieldname=None, as_dict=False):
        rows = self._rows(doctype)
        if isinstance(filters, str):
            matched = next((r for r in rows if r.get("name") == filters), None)
        else:
            matched = next((r for r in rows if _matches(r, filters)), None)
        if not matched:
            return None
        if as_dict and isinstance(fieldname, (list, tuple)):
            return {f: matched.get(f) for f in fieldname}
        if isinstance(fieldname, (list, tuple)):
            return [matched.get(f) for f in fieldname]
        return matched.get(fieldname)

    def get_all(self, doctype, filters=None, fields=None, order_by=None,
                limit=None, pluck=None):
        rows = [r for r in self._rows(doctype) if _matches(r, filters)]
        if pluck:
            return [r.get(pluck) for r in rows]
        if fields:
            return [{f: r.get(f) for f in fields} for r in rows]
        return [dict(r) for r in rows]

    def set_value(self, doctype, name, field_or_dict, value=None,
                  update_modified=True):
        values = field_or_dict if isinstance(field_or_dict, dict) else {
            field_or_dict: value}
        for row in self._rows(doctype):
            if row.get("name") == name:
                row.update(values)
                return

    def commit(self):
        self.store["_commits"] = self.store.get("_commits", 0) + 1


def _build_frappe(store):
    frappe = types.ModuleType("frappe")
    frappe.__path__ = []
    frappe.db = _FakeDB(store)
    frappe.flags = types.SimpleNamespace()
    frappe.ValidationError = type("ValidationError", (Exception,), {})

    def _throw(message=None, *args, **kwargs):
        raise frappe.ValidationError(message)

    frappe.throw = _throw

    def _delete_doc(doctype, name=None, force=0, ignore_permissions=False,
                    **kwargs):
        rows = store.get(doctype) or []
        store[doctype] = [row for row in rows if row.get("name") != name]
        return True

    frappe.delete_doc = _delete_doc

    def _rename_doc(doctype, old, new, force=0, merge=False,
                    ignore_permissions=False, **kwargs):
        rows = store.setdefault(doctype, [])
        old_row = next((r for r in rows if r.get("name") == old), None)
        if not old_row:
            raise Exception("không tìm thấy %s %s" % (doctype, old))
        target_row = next((r for r in rows if r.get("name") == new), None)
        if target_row:
            if not merge:
                raise Exception("mã %s đã tồn tại" % new)
            rows.remove(old_row)
        else:
            old_row["name"] = new
            if doctype == "Item":
                old_row["item_code"] = new
        if doctype == "Item":
            # Mô phỏng Frappe cập nhật Link/child trỏ tới Item cũ.
            for bom_item in store.get("AL Bom Item", []):
                if bom_item.get("item_code") == old:
                    bom_item["item_code"] = new
        return new

    frappe.rename_doc = _rename_doc
    frappe.whitelist = lambda *a, **k: (
        a[0] if a and callable(a[0]) else (lambda fn: fn))
    frappe.validate_and_sanitize_search_inputs = (
        lambda *a, **k: (a[0] if a and callable(a[0]) else (lambda fn: fn)))
    frappe.get_all = frappe.db.get_all
    frappe.get_meta = lambda doctype: _Meta(doctype)
    frappe.get_doc = lambda values: _FakeDoc(values, store)
    frappe.logger = lambda *a, **k: types.SimpleNamespace(
        info=lambda *args, **kw: None,
        warning=lambda *args, **kw: None,
        error=lambda *args, **kw: None)
    model = types.ModuleType("frappe.model")
    model.__path__ = []
    document = types.ModuleType("frappe.model.document")

    class _BaseDocument:
        pass

    document.Document = _BaseDocument
    model.document = document
    frappe.model = model
    return frappe, model, document


def _load_modules(store):
    """Nạp lại các module cần frappe với kho dữ liệu `store`."""
    fake, model, document = _build_frappe(store)
    saved = {name: sys.modules.get(name) for name in (
        "frappe", "frappe.model", "frappe.model.document")}
    sys.modules["frappe"] = fake
    sys.modules["frappe.model"] = model
    sys.modules["frappe.model.document"] = document
    for name in list(sys.modules):
        if name in (
            "alumglass.setup.sample_products",
            "alumglass.setup.sample_data_import",
            _PATCH_NAME,
            _PATCH_20261221,
            "alumglass.al_bom_engine.doctype.al_bom_item.al_bom_item",
            "alumglass.al_bom_engine.glass_group_resolver",
        ):
            del sys.modules[name]
    sample_products = importlib.import_module(
        "alumglass.setup.sample_products")
    sample_data_import = importlib.import_module(
        "alumglass.setup.sample_data_import")
    # Nạp lại cả 2 module lá để thuộc tính trên package cha không giữ bản cũ
    # (bản gắn `frappe` giả của test trước).
    importlib.import_module(
        "alumglass.al_bom_engine.glass_group_resolver")
    importlib.import_module(
        "alumglass.al_bom_engine.doctype.al_bom_item.al_bom_item")
    patch = importlib.import_module(_PATCH_NAME)
    return fake, sample_products, sample_data_import, patch, saved


def _restore(saved):
    for name, previous in (saved or {}).items():
        if previous is None:
            sys.modules.pop(name, None)
        else:
            sys.modules[name] = previous


def _base_store():
    return {
        "Item Group": [
            {"name": "All Item Groups", "item_group_name": "All Item Groups",
             "is_group": 1},
            {"name": "KINH", "item_group_name": "KINH", "is_group": 0},
            {"name": "SAN_PHAM", "item_group_name": "SAN_PHAM",
             "is_group": 1},
        ],
        "UOM": [
            {"name": "Kg", "uom_name": "Kg"},
            {"name": "m2", "uom_name": "m2"},
            {"name": "Nos", "uom_name": "Nos"},
            {"name": "Bộ", "uom_name": "Bộ"},
        ],
        "Brand": [
            {"name": "XINGFA", "brand": "XINGFA"},
        ],
        "AL Glass Type": [
            {"name": "DON", "type_code": "DON", "type_name": "Kính dán"},
            {"name": "CUONG_LUC", "type_code": "CUONG_LUC",
             "type_name": "Kính cường lực"},
            {"name": "HOP", "type_code": "HOP", "type_name": "Kính hộp"},
            {"name": "LOWE", "type_code": "LOWE",
             "type_name": "Kính Low-E"},
            {"name": "LAM", "type_code": "LAM", "type_name": "Kính Lam"},
        ],
        "AL Glass Master": [],
        "Item": [],
        "Item Price": [],
        "AL Material Category": [
            {"name": "KINH", "category_code": "KINH",
             "category_name": "Kính", "requires_glass_master": 1},
            {"name": "NHOM", "category_code": "NHOM",
             "category_name": "Nhôm", "requires_glass_master": 0},
        ],
        "AL Slug Library": [
            {"name": "kinh_tren", "slug": "kinh_tren",
             "label": "Kính trên", "category": "KINH"},
        ],
        "AL Bom Item": [],
        "AL Accessory Set": [],
        "AL BOM": [],
        "AL BOM Version": [],
    }


# ═══════════════════════════════════════════════════════════════════
# 1. Lược đồ DocType + custom field
# ═══════════════════════════════════════════════════════════════════
class TestSchema(unittest.TestCase):
    def test_accessory_set_co_hang_phu_kien(self):
        data = _load_json(_BOM_DIR, "al_accessory_set",
                          "al_accessory_set.json")
        fields = _fields_by_name(data)
        field = fields["brand"]
        self.assertEqual(field["label"], "Hãng phụ kiện")
        self.assertEqual(field["fieldtype"], "Link")
        self.assertEqual(field["options"], "Brand")
        self.assertEqual(field.get("in_list_view"), 1)
        order = data["field_order"]
        self.assertEqual(order.index("brand"), order.index("category") + 1)

    def test_bom_item_co_tich_kinh_dai_dien(self):
        data = _load_json(_BOM_DIR, "al_bom_item", "al_bom_item.json")
        fields = _fields_by_name(data)
        field = fields["is_representative_glass"]
        self.assertEqual(field["label"], "Kính đại diện")
        self.assertEqual(field["fieldtype"], "Check")
        self.assertIn("kính chính xác", field.get("description") or "")
        # Chỉ hiện ở dòng kính: depends_on dùng cờ ẩn is_glass_category
        # (server/JS đặt theo AL Material Category.requires_glass_master = 1).
        self.assertIn("doc.is_glass_category",
                      field.get("depends_on") or "")
        self.assertIn("item_selection_mode=='Fixed'",
                      field.get("depends_on") or "")
        flag = fields["is_glass_category"]
        self.assertEqual(flag["fieldtype"], "Check")
        self.assertEqual(flag.get("hidden"), 1)
        self.assertEqual(flag.get("read_only"), 1)
        order = data["field_order"]
        self.assertLess(order.index("item_code"),
                        order.index("is_representative_glass"))
        self.assertLess(order.index("is_representative_glass"),
                        order.index("item_rule"))

    def test_custom_field_item_kinh_dai_dien(self):
        from alumglass.setup import custom_fields
        item_fields = {
            field["fieldname"]: field
            for field in custom_fields.CUSTOM_FIELDS["Item"]
        }
        field = item_fields["al_is_glass_representative"]
        self.assertEqual(field["label"], "Kính đại diện")
        self.assertEqual(field["fieldtype"], "Check")
        self.assertEqual(field["insert_after"], "al_is_color_variable")
        self.assertTrue(field.get("description"))

    def test_bom_item_supplier_location_select_ct_nm(self):
        data = _load_json(_BOM_DIR, "al_bom_item", "al_bom_item.json")
        fields = _fields_by_name(data)
        field = fields["supplier_location"]
        self.assertEqual(field["fieldtype"], "Select")
        self.assertEqual(field["options"], "\nCT\nNM")
        self.assertEqual(field["label"], "Nơi cấp vật tư")
        self.assertFalse(field.get("reqd"))
        desc = field.get("description") or ""
        self.assertIn("CT", desc)
        self.assertIn("Công trình", desc)
        self.assertIn("NM", desc)
        self.assertIn("Nhà máy", desc)

    def test_bom_item_default_color_khong_con_loc_mau_dai_dien(self):
        data = _load_json(_BOM_DIR, "al_bom_item", "al_bom_item.json")
        fields = _fields_by_name(data)
        desc = fields["default_color"].get("description") or ""
        self.assertIn("không lọc màu đại diện", desc)


# ═══════════════════════════════════════════════════════════════════
# 2. Parser: hãng phụ kiện của bộ
# ═══════════════════════════════════════════════════════════════════
class TestParserBrand(unittest.TestCase):
    def test_moi_bo_phu_kien_co_brand_dung(self):
        from alumglass.setup import sample_data_parser as parser
        bo = parser.parse_bo_phu_kien()
        expected = {
            "Draho": "DRAHO",
            "Cmech · Felite": "CMECH",
            "Cmech · Felite+": "CMECH",
            "Cmech": "CMECH",
            "Kinlong": "KINLONG",
        }
        for spec in bo["sets"]:
            self.assertTrue(spec.get("brand"), spec["set_code"])
            self.assertEqual(
                spec["brand"], expected[spec["brand_label"]],
                spec["set_code"])
        md = parser.parse_mau_data()
        for spec in md["accessory_sets"]:
            self.assertEqual(spec.get("brand"), "DRAHO", spec["set_code"])


# ═══════════════════════════════════════════════════════════════════
# 3. Kính đại diện + 18 sản phẩm
# ═══════════════════════════════════════════════════════════════════
OWNER_PRODUCTS = [
    ("CDMQ-1C", "Cửa đi mở quay 1 cánh"),
    ("CDMQ-2C", "Cửa đi mở quay 2 cánh"),
    ("CDMQ-4C", "Cửa đi mở quay 4 cánh"),
    ("CDMQ-1C + FIX", "Cửa đi mở quay 1 cánh + Vách kính cố định"),
    ("CDMQ-2C + FIX", "Cửa đi mở quay 2 cánh + Vách kính cố định"),
    ("CDMQ-4C + FIX", "Cửa đi mở quay 4 cánh + Vách kính cố định"),
    ("CSMQ-1C", "Cửa sổ mở quay 1 cánh"),
    ("CSMQ-1C + FIX", "Cửa sổ mở quay 1 cánh + Vách kính cố định"),
    ("CSMH-1C", "Cửa sổ mở hất 1 cánh"),
    ("CSMH-1 + FIX", "Cửa sổ mở hất 1 cánh + Vách kính cố định"),
    ("CDT-1C", "Cửa đi trượt 1 cánh"),
    ("CDT-2C", "Cửa đi trượt 2 cánh"),
    ("CDT-3C", "Cửa đi trượt 3 cánh"),
    ("CDT-4C", "Cửa đi trượt 4 cánh"),
    ("CST-1C", "Cửa sổ trượt 1 cánh"),
    ("CST-2C", "Cửa sổ trượt 2 cánh"),
    ("CST-3C", "Cửa sổ trượt 3 cánh"),
    ("CST-4C", "Cửa sổ trượt 4 cánh"),
]


class TestSampleProducts(unittest.TestCase):
    def test_hang_so_dung_danh_sach_owner(self):
        store = _base_store()
        _fake, sp, sdi, _patch, saved = _load_modules(store)
        try:
            self.assertEqual(
                sp.GLASS_REPRESENTATIVE_ITEMS,
                tuple(("KINH-%02d" % n, "Kính đại diện %02d" % n)
                      for n in range(1, 11)))
            # Mã cũ gạch dưới chỉ còn dùng để đổi tên/dọn dữ liệu mẫu cũ.
            self.assertEqual(
                sp.GLASS_REPRESENTATIVE_LEGACY_ITEMS,
                tuple(("KINH_%02d" % n, "Kính đại diện %02d" % n)
                      for n in range(1, 11)))
            self.assertEqual(sp.PRODUCT_ITEMS, tuple(OWNER_PRODUCTS))
            self.assertEqual(len(sp.PRODUCT_ITEMS), 18)
            # Bản 2026-12-21: không còn danh sách Glass Master/giá mẫu cho
            # kính đại diện KINH-xx.
            self.assertFalse(hasattr(sp, "GLASS_REPRESENTATIVE_MASTERS"))
            self.assertFalse(hasattr(sp, "ensure_glass_representative_masters"))
            self.assertFalse(hasattr(sp, "ensure_glass_representative_prices"))
            self.assertEqual(set(sp.GLASS_TYPE_CODES),
                             {"DON", "CUONG_LUC", "HOP", "LOWE", "LAM"})
            glass_type_codes = {row["type_code"]
                                for row in store["AL Glass Type"]}
            self.assertTrue(set(sp.GLASS_TYPE_CODES) <= glass_type_codes)
            san_pham = next(
                row for row in sdi.BASE_ITEM_GROUPS
                if row[0] == "SAN_PHAM")
            self.assertEqual(san_pham[2], 0,
                             "SAN_PHAM phải là nhóm lá is_group=0")
        finally:
            _restore(saved)

    def test_ensure_all_tao_du_va_idempotent(self):
        store = _base_store()
        fake, sp, _sdi, _patch, saved = _load_modules(store)
        try:
            first = sp.ensure_all()
            self.assertEqual(
                first["glass_representative_cleanup"],
                {"masters_deleted": [], "prices_deleted": [],
                 "items_cleared": []})
            self.assertEqual(
                first["glass_legacy_migration"],
                {"renamed": [], "merged": [], "deleted": [],
                 "legacy_skipped": []})
            self.assertEqual(
                len(first["glass_representatives"]["created"]), 10)
            self.assertEqual(len(first["products"]["created"]), 18)
            # SAN_PHAM từ is_group=1 ⇒ sửa về 0.
            san_pham = next(row for row in store["Item Group"]
                            if row["name"] == "SAN_PHAM")
            self.assertEqual(san_pham["is_group"], 0)
            items = {row["item_code"]: row for row in store["Item"]}
            self.assertEqual(len(items), 28)
            # ⛔ Không tạo AL Glass Master / Item Price cho kính đại diện.
            self.assertEqual(store["AL Glass Master"], [])
            self.assertEqual(store["Item Price"], [])
            for code, name in sp.GLASS_REPRESENTATIVE_ITEMS:
                row = items[code]
                self.assertEqual(row["item_name"], name)
                self.assertEqual(row["item_group"], "KINH")
                self.assertEqual(row["stock_uom"], "m2")
                self.assertEqual(row["is_stock_item"], 1)
                self.assertEqual(row["al_is_glass_representative"], 1)
                self.assertEqual(row.get("al_glass_master") or "", "")
            for code, name in sp.PRODUCT_ITEMS:
                row = items[code]
                self.assertEqual(row["item_name"], name)
                self.assertEqual(row["item_group"], "SAN_PHAM")
                self.assertEqual(row["stock_uom"], "Bộ")
                self.assertEqual(row["is_stock_item"], 0)
                self.assertNotIn("al_is_glass_representative", row)

            second = sp.ensure_all()
            self.assertEqual(
                second["glass_representative_cleanup"],
                {"masters_deleted": [], "prices_deleted": [],
                 "items_cleared": []})
            self.assertEqual(second["glass_representatives"]["created"], [])
            self.assertEqual(len(second["glass_representatives"]["skipped"]),
                             10)
            self.assertEqual(second["products"]["created"], [])
            self.assertEqual(len(second["products"]["skipped"]), 18)
            self.assertEqual(len(store["Item"]), 28)
            self.assertEqual(store["AL Glass Master"], [])
            self.assertEqual(store["Item Price"], [])
            self.assertEqual(store.get("_commits", 0), 0)
            self.assertIs(fake.db.store, store)
        finally:
            _restore(saved)

    def test_ensure_all_cap_nhat_item_lech_va_don_mau_cu(self):
        store = _base_store()
        store["Item"].append({
            "name": "CDMQ-2C", "item_code": "CDMQ-2C",
            "item_name": "Tên cũ", "item_group": "SAN_PHAM",
            "stock_uom": "Nos", "weight_per_unit": 0,
            "is_stock_item": 0, "description": "Sản phẩm hoàn chỉnh (mã sản "
            "phẩm) dùng cho báo giá — không giữ tồn kho.",
        })
        # Item mẫu bản cũ còn gắn Glass Master cùng mã (mã cũ gạch dưới).
        store["Item"].append({
            "name": "KINH_01", "item_code": "KINH_01",
            "item_name": "Kính đại diện 01", "item_group": "KINH",
            "stock_uom": "m2", "weight_per_unit": 0, "is_stock_item": 1,
            "description": "Kính đại diện",
            "al_is_glass_representative": 1,
            "al_glass_master": "KINH_01",
        })
        # Bản ghi mẫu cũ cần dọn: Glass Master + Item Price KINH_01.
        store["AL Glass Master"].append({
            "name": "KINH_01", "glass_code": "KINH_01",
            "glass_name": "Tên cũ", "total_thick_mm": 24.0,
            "glass_type": "LOWE", "item_code": "KINH_01",
        })
        store["Item Price"].append({
            "name": "IP-OLD", "item_code": "KINH_01",
            "price_list": "Standard Selling", "price_list_rate": 300000.0,
            "currency": "VND", "buying": 0, "selling": 1,
        })
        # Bảng giá khác của KINH_01 + glass master/Item Price chuẩn KHÁC ⇒
        # ⛔ bị đụng.
        store["Item Price"].append({
            "name": "IP-BUY", "item_code": "KINH_01",
            "price_list": "Standard Buying", "price_list_rate": 200000.0,
            "currency": "VND", "buying": 1, "selling": 0,
        })
        store["AL Glass Master"].append({
            "name": "KINH-LOWE-24", "glass_code": "KINH-LOWE-24",
            "glass_name": "Kính Low-E 24mm", "total_thick_mm": 24.0,
            "glass_type": "LOWE", "item_code": "KINH-LOWE-24",
        })
        store["Item Price"].append({
            "name": "IP-LOWE", "item_code": "KINH-LOWE-24",
            "price_list": "Standard Selling", "price_list_rate": 1150000.0,
            "currency": "VND", "buying": 0, "selling": 1,
        })
        _fake, sp, _sdi, _patch, saved = _load_modules(store)
        try:
            stats = sp.ensure_all()
            self.assertIn("CDMQ-2C", stats["products"]["updated"])
            row = next(r for r in store["Item"]
                       if r["item_code"] == "CDMQ-2C")
            self.assertEqual(row["item_name"], "Cửa đi mở quay 2 cánh")
            self.assertEqual(len(store["Item"]), 28)

            cleanup = stats["glass_representative_cleanup"]
            self.assertEqual(cleanup["masters_deleted"], ["KINH_01"])
            self.assertEqual(cleanup["prices_deleted"], ["IP-OLD"])
            self.assertEqual(cleanup["items_cleared"], ["KINH_01"])
            self.assertEqual(
                {r["glass_code"] for r in store["AL Glass Master"]},
                {"KINH-LOWE-24"})
            prices = {r["name"]: r for r in store["Item Price"]}
            self.assertEqual(set(prices), {"IP-BUY", "IP-LOWE"})
            self.assertEqual(prices["IP-BUY"]["price_list_rate"], 200000.0)
            self.assertEqual(prices["IP-LOWE"]["price_list_rate"], 1150000.0)

            # Item mẫu cũ `KINH_01` được đổi tên sang `KINH-01`, giữ nguyên
            # một bản và không còn mã gạch dưới.
            migration = stats["glass_legacy_migration"]
            self.assertEqual(migration["renamed"], ["KINH_01"])
            self.assertEqual(migration["merged"], [])
            items = {r["item_code"]: r for r in store["Item"]}
            self.assertNotIn("KINH_01", items)
            self.assertEqual(items["KINH-01"]["al_is_glass_representative"], 1)
            self.assertEqual(items["KINH-01"].get("al_glass_master") or "", "")

            # Chạy lại không còn gì để dọn/xoá.
            second = sp.ensure_all()
            self.assertEqual(
                second["glass_representative_cleanup"],
                {"masters_deleted": [], "prices_deleted": [],
                 "items_cleared": []})
            self.assertEqual(
                second["glass_legacy_migration"],
                {"renamed": [], "merged": [], "deleted": [],
                 "legacy_skipped": []})
            self.assertEqual(
                {r["glass_code"] for r in store["AL Glass Master"]},
                {"KINH-LOWE-24"})
            self.assertEqual(
                {r["name"] for r in store["Item Price"]},
                {"IP-BUY", "IP-LOWE"})
        finally:
            _restore(saved)


# ═══════════════════════════════════════════════════════════════════
# 4. Gán brand cho AL Accessory Set
# ═══════════════════════════════════════════════════════════════════
class TestAccessoryBrandImport(unittest.TestCase):
    def test_gan_brand_bo_mau_khong_ghi_de_bo_nguoi_dung(self):
        store = _base_store()
        store["AL Accessory Set"] = [
            {"name": "ACC-CDMQ-2C-DRAHO",
             "set_code": "ACC-CDMQ-2C-DRAHO", "brand": ""},
            {"name": "ACC-CDMQ-2C-CMECH-FE",
             "set_code": "ACC-CDMQ-2C-CMECH-FE", "brand": None},
            {"name": "ACC-TU-CHINH", "set_code": "ACC-TU-CHINH",
             "brand": "XINGFA"},
        ]
        _fake, _sp, sdi, _patch, saved = _load_modules(store)
        try:
            stats = sdi.ensure_accessory_set_brands()
            self.assertIn("DRAHO", stats["created_brands"])
            sets = {row["set_code"]: row for row in store["AL Accessory Set"]}
            self.assertEqual(sets["ACC-CDMQ-2C-DRAHO"]["brand"], "DRAHO")
            self.assertEqual(sets["ACC-CDMQ-2C-CMECH-FE"]["brand"], "CMECH")
            self.assertEqual(sets["ACC-TU-CHINH"]["brand"], "XINGFA")
            self.assertEqual(
                set(stats["updated"]),
                {"ACC-CDMQ-2C-DRAHO", "ACC-CDMQ-2C-CMECH-FE"})
            second = sdi.ensure_accessory_set_brands()
            self.assertEqual(second["updated"], [])
        finally:
            _restore(saved)


# ═══════════════════════════════════════════════════════════════════
# 5. Đồng bộ BOM mẫu + patch
# ═══════════════════════════════════════════════════════════════════
class TestSampleBomSync(unittest.TestCase):
    def _store_with_boms(self):
        store = _base_store()
        store["Item"] = [
            {"name": "CDMQ-2C + FIX", "item_code": "CDMQ-2C + FIX"},
            {"name": "CDMQ-4C + FIX", "item_code": "CDMQ-4C + FIX"},
            {"name": "CDMQ-1C", "item_code": "CDMQ-1C"},
        ]
        store["AL BOM"] = [
            {"name": "BOM-CDMQ-2C", "bom_code": "BOM-CDMQ-2C",
             "representative_item": "NHOM-XINGFA"},
            {"name": "BOM-CDMQ-2C-XF55", "bom_code": "BOM-CDMQ-2C-XF55",
             "representative_item": "XF-C3328"},
            {"name": "BOM-CDMQ-4C", "bom_code": "BOM-CDMQ-4C",
             "representative_item": "NHOM-XINGFA"},
            {"name": "BOM-TU-CHINH", "bom_code": "BOM-TU-CHINH",
             "representative_item": "NHOM-XINGFA"},
        ]
        store["AL BOM Version"] = [
            {"name": "V1", "bom": "BOM-CDMQ-2C", "bom_set_snapshot": json.dumps(
                {"bom_code": "BOM-CDMQ-2C",
                 "representative_item": "NHOM-XINGFA", "items": []})},
            {"name": "V2", "bom": "BOM-CDMQ-2C", "bom_set_snapshot": json.dumps(
                {"bom_code": "BOM-CDMQ-2C",
                 "representative_item": "CDMQ-1C", "items": []})},
        ]
        return store

    def test_cap_nhat_representative_va_snapshot(self):
        store = self._store_with_boms()
        _fake, sp, _sdi, _patch, saved = _load_modules(store)
        try:
            first = sp.sync_sample_bom_representative_items()
            boms = {row["bom_code"]: row for row in store["AL BOM"]}
            self.assertEqual(boms["BOM-CDMQ-2C"]["representative_item"],
                             "CDMQ-2C + FIX")
            self.assertEqual(boms["BOM-CDMQ-2C-XF55"]["representative_item"],
                             "CDMQ-2C + FIX")
            self.assertEqual(boms["BOM-CDMQ-4C"]["representative_item"],
                             "CDMQ-4C + FIX")
            self.assertEqual(boms["BOM-TU-CHINH"]["representative_item"],
                             "NHOM-XINGFA",
                             "BOM không thuộc mẫu ⛔ bị đụng")
            versions = {row["name"]: row for row in store["AL BOM Version"]}
            snap1 = json.loads(versions["V1"]["bom_set_snapshot"])
            self.assertEqual(snap1["representative_item"], "CDMQ-2C + FIX")
            snap2 = json.loads(versions["V2"]["bom_set_snapshot"])
            self.assertEqual(snap2["representative_item"], "CDMQ-1C",
                             "giá trị người dùng đã sửa trong snapshot giữ nguyên")
            self.assertEqual(
                set(first["updated"]),
                {"AL BOM:BOM-CDMQ-2C", "AL BOM:BOM-CDMQ-2C-XF55",
                 "AL BOM:BOM-CDMQ-4C", "AL BOM Version:V1"})
            second = sp.sync_sample_bom_representative_items()
            self.assertEqual(second["updated"], [])
        finally:
            _restore(saved)

    def test_khong_ghi_de_bom_da_doi_san_pham(self):
        store = self._store_with_boms()
        store["AL BOM"][0]["representative_item"] = "CDMQ-1C"
        _fake, sp, _sdi, _patch, saved = _load_modules(store)
        try:
            sp.sync_sample_bom_representative_items()
            boms = {row["bom_code"]: row for row in store["AL BOM"]}
            self.assertEqual(boms["BOM-CDMQ-2C"]["representative_item"],
                             "CDMQ-1C")
        finally:
            _restore(saved)

    def test_patch_chay_tron_va_commit(self):
        store = self._store_with_boms()
        store["AL Accessory Set"] = [
            {"name": "ACC-CDMQ-2C-DRAHO",
             "set_code": "ACC-CDMQ-2C-DRAHO", "brand": ""},
        ]
        store["AL Bom Item"] = [
            {"name": "BI-1", "slug": "kinh_tren", "category": "KINH",
             "is_glass_category": 0, "supplier_location": "Công trình"},
            {"name": "BI-2", "slug": "kinh_tren", "category": "KINH",
             "is_glass_category": 0, "supplier_location": "nm"},
            {"name": "BI-3", "slug": "kinh_tren", "category": "KINH",
             "is_glass_category": 0, "supplier_location": ""},
            {"name": "BI-4", "slug": "kinh_tren", "category": "KINH",
             "is_glass_category": 0, "supplier_location": "Kho A"},
        ]
        # Item kính đại diện cũ (mã gạch dưới) còn trên site.
        store["Item"].append({
            "name": "KINH_01", "item_code": "KINH_01",
            "item_name": "Kính đại diện 01", "item_group": "KINH",
            "stock_uom": "m2", "weight_per_unit": 0, "is_stock_item": 1,
            "description": "Kính đại diện",
            "al_is_glass_representative": 1,
            "al_glass_master": "",
        })
        # Bản ghi mẫu cũ từ 2026-12-19 còn trên site (mã ĐẠI DIỆN mới cũng
        # cần được dọn nếu đã lỡ tạo Glass Master/Item Price).
        store["AL Glass Master"] = [
            {"name": "KINH-01", "glass_code": "KINH-01",
             "glass_name": "Kính đại diện 01", "total_thick_mm": 24.0,
             "glass_type": "LOWE", "item_code": "KINH-01"},
            {"name": "KINH-LOWE-24", "glass_code": "KINH-LOWE-24",
             "glass_name": "Kính Low-E 24mm", "total_thick_mm": 24.0,
             "glass_type": "LOWE", "item_code": "KINH-LOWE-24"},
        ]
        store["Item Price"] = [
            {"name": "IP-OLD", "item_code": "KINH-01",
             "price_list": "Standard Selling", "price_list_rate": 300000.0,
             "currency": "VND", "buying": 0, "selling": 1},
            {"name": "IP-LOWE", "item_code": "KINH-LOWE-24",
             "price_list": "Standard Selling", "price_list_rate": 1150000.0,
             "currency": "VND", "buying": 0, "selling": 1},
        ]
        _fake, _sp, _sdi, patch, saved = _load_modules(store)
        try:
            patch.execute()
            self.assertEqual(
                next(r for r in store["Item Group"]
                     if r["name"] == "SAN_PHAM")["is_group"], 0)
            items = {row["item_code"]: row for row in store["Item"]}
            self.assertNotIn("KINH_01", items)
            self.assertEqual(items["KINH-01"]["al_is_glass_representative"], 1)
            self.assertEqual(items["KINH-01"].get("al_glass_master") or "", "")
            self.assertEqual(items["CDMQ-2C + FIX"]["item_group"], "SAN_PHAM")
            masters = {row["glass_code"]: row
                       for row in store["AL Glass Master"]}
            self.assertEqual(set(masters), {"KINH-LOWE-24"})
            self.assertEqual(masters["KINH-LOWE-24"]["item_code"],
                             "KINH-LOWE-24")
            prices = {row["name"]: row for row in store["Item Price"]}
            self.assertEqual(set(prices), {"IP-LOWE"})
            self.assertEqual(
                store["AL Bom Item"][0]["is_glass_category"], 1)
            locations = {row["name"]: row["supplier_location"]
                         for row in store["AL Bom Item"]}
            self.assertEqual(locations["BI-1"], "CT")
            self.assertEqual(locations["BI-2"], "NM")
            self.assertEqual(locations["BI-3"], "")
            self.assertEqual(locations["BI-4"], "Kho A",
                             "giá trị lạ giữ nguyên, không đoán bừa")
            boms = {row["bom_code"]: row for row in store["AL BOM"]}
            self.assertEqual(boms["BOM-CDMQ-2C"]["representative_item"],
                             "CDMQ-2C + FIX")
            self.assertEqual(
                next(r for r in store["AL Accessory Set"]
                     if r["set_code"] == "ACC-CDMQ-2C-DRAHO")["brand"],
                "DRAHO")
            self.assertGreaterEqual(store.get("_commits", 0), 1)
        finally:
            _restore(saved)

    def test_patch_20261221_don_mau_cu_va_chuan_hoa_noi_cap(self):
        store = _base_store()
        store["Item"] = [
            {"name": "KINH-01", "item_code": "KINH-01",
             "item_name": "Kính đại diện 01", "item_group": "KINH",
             "stock_uom": "m2", "weight_per_unit": 0, "is_stock_item": 1,
             "al_is_glass_representative": 1,
             "al_glass_master": "KINH-01"},
            # Item mẫu cũ dùng mã gạch dưới ⇒ đổi tên sang KINH-02, giữ tham
            # chiếu từ AL Bom Item.
            {"name": "KINH_02", "item_code": "KINH_02",
             "item_name": "Kính đại diện 02", "item_group": "KINH",
             "stock_uom": "m2", "weight_per_unit": 0, "is_stock_item": 1,
             "al_is_glass_representative": 1,
             "al_glass_master": ""},
            # Item người dùng thật đặt tên khác, không đúng dấu hiệu mẫu ⇒
            # giữ nguyên, không đổi tên/xoá.
            {"name": "KINH_03", "item_code": "KINH_03",
             "item_name": "Kính thật của khách", "item_group": "KINH",
             "stock_uom": "m2", "weight_per_unit": 0, "is_stock_item": 1,
             "al_is_glass_representative": 1,
             "al_glass_master": ""},
        ]
        store["AL Glass Master"] = [
            {"name": "KINH-01", "glass_code": "KINH-01",
             "glass_name": "Kính đại diện 01", "total_thick_mm": 24.0,
             "glass_type": "LOWE", "item_code": "KINH-01"},
            {"name": "KINH-LOWE-24", "glass_code": "KINH-LOWE-24",
             "glass_name": "Kính Low-E 24mm", "total_thick_mm": 24.0,
             "glass_type": "LOWE", "item_code": "KINH-LOWE-24"},
        ]
        store["Item Price"] = [
            {"name": "IP-OLD", "item_code": "KINH-01",
             "price_list": "Standard Selling", "price_list_rate": 300000.0},
            {"name": "IP-LOWE", "item_code": "KINH-LOWE-24",
             "price_list": "Standard Selling", "price_list_rate": 1150000.0},
        ]
        store["AL Bom Item"] = [
            {"name": "BI-1", "supplier_location": "Nhà máy",
             "item_code": "KINH_02"},
            {"name": "BI-2", "supplier_location": " CT "},
            {"name": "BI-3", "supplier_location": ""},
            {"name": "BI-4", "supplier_location": "Kho A"},
        ]
        _fake, sp, _sdi, _patch, saved = _load_modules(store)
        try:
            patch21 = importlib.import_module(_PATCH_20261221)
            patch21.execute()
            self.assertEqual(
                {r["glass_code"] for r in store["AL Glass Master"]},
                {"KINH-LOWE-24"})
            self.assertEqual(
                {r["name"] for r in store["Item Price"]}, {"IP-LOWE"})
            items = {r["item_code"]: r for r in store["Item"]}
            self.assertNotIn("KINH_02", items)
            self.assertNotIn("KINH_01", items)
            self.assertEqual(items["KINH-01"].get("al_glass_master") or "", "")
            for code, _name in sp.GLASS_REPRESENTATIVE_ITEMS:
                self.assertIn(code, items)
            # Item cũ không đúng dấu hiệu mẫu vẫn còn nguyên.
            self.assertEqual(items["KINH_03"]["item_name"],
                             "Kính thật của khách")
            # Tham chiếu AL Bom Item trỏ sang mã mới.
            self.assertEqual(store["AL Bom Item"][0]["item_code"], "KINH-02")
            locs = {r["name"]: r["supplier_location"]
                    for r in store["AL Bom Item"]}
            self.assertEqual(locs, {"BI-1": "NM", "BI-2": "CT",
                                    "BI-3": "", "BI-4": "Kho A"})
            first_count = len(store["Item"])
            # Chạy lại idempotent, không xoá/ghi thêm.
            patch21.execute()
            self.assertEqual(
                {r["glass_code"] for r in store["AL Glass Master"]},
                {"KINH-LOWE-24"})
            self.assertEqual(
                {r["name"] for r in store["Item Price"]}, {"IP-LOWE"})
            self.assertEqual(len(store["Item"]), first_count)
            self.assertEqual(store["AL Bom Item"][0]["item_code"], "KINH-02")
            locs = {r["name"]: r["supplier_location"]
                    for r in store["AL Bom Item"]}
            self.assertEqual(locs, {"BI-1": "NM", "BI-2": "CT",
                                    "BI-3": "", "BI-4": "Kho A"})
        finally:
            _restore(saved)


if __name__ == "__main__":
    unittest.main(verbosity=2)
