"""Test THUẦN cho tính năng «Kính đại diện» trên AL Bom Item (2026-12-19).

Không cần site: stub `frappe` trong bộ nhớ.

Phủ:
  1. `glass_representative_item_query` chỉ trả Item có
     `al_is_glass_representative = 1` (KINH-01…), lọc txt TRONG SQL trước
     LIMIT (danh mục vượt page_len vẫn tìm thấy mã ngoài trang đầu).
  2. `apply_glass_representative_defaults`: đánh cờ `is_glass_category` cho
     đúng dòng kính; dòng kính mới (category có `requires_glass_master = 1`,
     chế độ Fixed, trống mã) mặc định `KINH-01` + tích «Kính đại diện»; dòng
     đã có mã chính xác, dòng Rule hay dòng không phải kính giữ nguyên.
  3. `assert_representative_glass_items`: chặn tích «Kính đại diện» trên dòng
     không phải kính (kèm câu tiếng Việt rõ dòng + việc cần làm) và chặn mã
     không phải kính đại diện; bỏ tích thì mã chính xác hợp lệ.
  4. `get_slug_info` trả thêm `is_glass`.
  5. `ALBomItem.validate` áp mặc định, chặn tích nhầm dòng không kính / mã sai.
  6. `backfill_glass_category_flags` gán cờ cho dòng BOM đã lưu.
  7. `normalize_supplier_locations` / `ALBomItem.validate`: chuẩn hoá Nơi
     cấp về `CT`/`NM` (Owner 2026-12-21), giữ nguyên giá trị lạ để xem lại.

Chạy:
    python3 alumglass/tests/test_bom_glass_representative.py
"""
import importlib.util
import os
import re
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
if _APP_ROOT not in sys.path:
    sys.path.insert(0, _APP_ROOT)

_MODULE_REL = (
    "alumglass/al_bom_engine/doctype/al_bom_item/al_bom_item.py")


def _matches_condition(actual, op, operand):
    if op == "in":
        return actual in operand
    if op == "not in":
        return actual not in operand
    if op == "like":
        pattern = re.escape(str(operand)).replace("%", ".*").replace("_", ".")
        return bool(re.match("^" + pattern + "$", str(actual or ""),
                             flags=re.IGNORECASE))
    raise AssertionError("toán tử lọc chưa hỗ trợ: %r" % (op,))


def _matches(row, filters):
    for key, expected in (filters or {}).items():
        actual = row.get(key)
        if isinstance(expected, (list, tuple)) and expected:
            if not _matches_condition(actual, expected[0], expected[1]):
                return False
        elif actual != expected:
            return False
    return True


def _matches_or(row, or_filters):
    if not or_filters:
        return True
    return any(
        _matches_condition(row.get(cond[0]), cond[1], cond[2])
        for cond in or_filters
        if len(cond) >= 3
    )


class _FakeDB:
    def __init__(self, store):
        self.store = store

    def get_all(self, doctype, filters=None, or_filters=None, fields=None,
                order_by=None, limit=None, limit_page_length=None,
                limit_start=0, pluck=None):
        rows = [
            row for row in self.store.get(doctype, [])
            if _matches(row, filters) and _matches_or(row, or_filters)
        ]
        if pluck:
            rows = [row.get(pluck) for row in rows]
        elif fields:
            rows = [{field: row.get(field) for field in fields}
                    for row in rows]
        else:
            rows = [dict(row) for row in rows]
        if limit_start:
            rows = rows[int(limit_start):]
        size = limit or limit_page_length
        if size:
            rows = rows[:int(size)]
        return rows

    def set_value(self, doctype, name, field_or_dict, value=None,
                  update_modified=True):
        values = field_or_dict if isinstance(field_or_dict, dict) else {
            field_or_dict: value}
        for row in self.store.get(doctype, []):
            if row.get("name") == name:
                row.update(values)
                return


class _Meta:
    def has_field(self, fieldname):
        return True


class _Document:
    def __init__(self, data=None, **kwargs):
        values = dict(data or {})
        values.update(kwargs)
        self.__dict__.update(values)

    def get(self, key, default=None):
        return self.__dict__.get(key, default)

    def set(self, key, value):
        self.__dict__[key] = value

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return None


def _build_frappe(store):
    frappe = types.ModuleType("frappe")
    frappe.__path__ = []
    frappe.db = _FakeDB(store)
    frappe.flags = types.SimpleNamespace()
    frappe.ValidationError = type("ValidationError", (Exception,), {})

    def _throw(message=None, *args, **kwargs):
        raise frappe.ValidationError(message)

    frappe.throw = _throw
    frappe.whitelist = lambda *a, **k: (
        a[0] if a and callable(a[0]) else (lambda fn: fn))
    frappe.validate_and_sanitize_search_inputs = (
        lambda *a, **k: (a[0] if a and callable(a[0]) else (lambda fn: fn)))
    frappe.get_all = frappe.db.get_all
    frappe.get_meta = lambda doctype: _Meta()

    def _get_cached_doc(doctype, name):
        for row in store.get(doctype, []):
            if row.get("name") == name:
                values = dict(row)
                if doctype == "AL Material Category":
                    values.setdefault("requires_item_code", 1)
                    values.setdefault("requires_price_base_item", 0)
                    values.setdefault("requires_glass_master", 0)
                    values.setdefault("category_name", name)
                    values.setdefault("has_weight", 0)
                    values.setdefault("has_dimensions", 0)
                    values.setdefault("default_calc_pattern", "")
                    values.setdefault("default_cost_bucket", "")
                return types.SimpleNamespace(**values)
        raise frappe.DoesNotExistError("%s %s không tồn tại" % (doctype, name))

    frappe.get_cached_doc = _get_cached_doc
    frappe.DoesNotExistError = type("DoesNotExistError", (Exception,), {})

    model = types.ModuleType("frappe.model")
    model.__path__ = []
    document = types.ModuleType("frappe.model.document")
    document.Document = _Document
    frappe.model = model
    model.document = document
    return frappe, model, document


def _load_module(store):
    frappe, model, document = _build_frappe(store)
    saved = {name: sys.modules.get(name) for name in (
        "frappe", "frappe.model", "frappe.model.document")}
    sys.modules["frappe"] = frappe
    sys.modules["frappe.model"] = model
    sys.modules["frappe.model.document"] = document
    spec = importlib.util.spec_from_file_location(
        "al_bom_item_glass_test",
        os.path.join(_APP_ROOT, _MODULE_REL))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module, frappe, saved


def _restore(saved):
    for name, old in saved.items():
        if old is None:
            sys.modules.pop(name, None)
        else:
            sys.modules[name] = old


def _store():
    return {
        "AL Slug Library": [
            {"name": "kinh_tren", "slug": "kinh_tren",
             "label": "Kính trên", "category": "KINH"},
            {"name": "khung", "slug": "khung",
             "label": "Khung", "category": "NHOM"},
        ],
        "AL Material Category": [
            {"name": "KINH", "category_code": "KINH",
             "category_name": "Kính", "requires_glass_master": 1},
            {"name": "NHOM", "category_code": "NHOM",
             "category_name": "Nhôm", "requires_glass_master": 0},
        ],
        "Item": [
            {"name": "KINH-01", "item_name": "Kính đại diện 01",
             "al_is_glass_representative": 1, "disabled": 0,
             "has_variants": 0},
            {"name": "KINH-02", "item_name": "Kính đại diện 02",
             "al_is_glass_representative": 1, "disabled": 0,
             "has_variants": 0},
            {"name": "KINH-05", "item_name": "Kính đại diện 05",
             "al_is_glass_representative": 1, "disabled": 1,
             "has_variants": 0},
            {"name": "KINH-LOWE-24", "item_name": "Kính Low-E 24mm",
             "al_is_glass_representative": 0, "disabled": 0,
             "has_variants": 0},
        ],
    }


class TestGlassRepresentativeQuery(unittest.TestCase):
    def test_chi_tra_item_kinh_dai_dien_dang_dung(self):
        module, _frappe, saved = _load_module(_store())
        try:
            rows = module.glass_representative_item_query(
                "Item", "", "name", 0, 20, {}, False)
            self.assertEqual([row[0] for row in rows],
                             ["KINH-01", "KINH-02"])
            self.assertEqual(rows[0][1], "Kính đại diện 01")
            filtered = module.glass_representative_item_query(
                "Item", "02", "name", 0, 20, {}, False)
            self.assertEqual([row[0] for row in filtered], ["KINH-02"])
            as_dict = module.glass_representative_item_query(
                "Item", "KINH", "name", 0, 20, {}, True)
            self.assertEqual(
                {row["name"] for row in as_dict}, {"KINH-01", "KINH-02"})
        finally:
            _restore(saved)

    def test_loc_txt_truoc_limit_khi_danh_muc_vuot_page_len(self):
        store = _store()
        store["Item"].extend([
            {"name": "KINH-03", "item_name": "Kính đại diện 03",
             "al_is_glass_representative": 1, "disabled": 0,
             "has_variants": 0},
            {"name": "KINH-04", "item_name": "Kính đại diện 04",
             "al_is_glass_representative": 1, "disabled": 0,
             "has_variants": 0},
        ])
        module, _frappe, saved = _load_module(store)
        try:
            # page_len=1: mã nằm ngoài trang đầu vẫn phải tìm thấy theo txt.
            by_code = module.glass_representative_item_query(
                "Item", "04", "name", 0, 1, {}, False)
            self.assertEqual([row[0] for row in by_code], ["KINH-04"])
            by_name = module.glass_representative_item_query(
                "Item", "đại diện 03", "name", 0, 1, {}, False)
            self.assertEqual([row[0] for row in by_name], ["KINH-03"])
        finally:
            _restore(saved)


class TestGlassRepresentativeDefaults(unittest.TestCase):
    def test_dong_kinh_moi_mac_dinh_kinh_01_va_tich(self):
        module, _frappe, saved = _load_module(_store())
        try:
            rows = [
                {"slug": "kinh_tren", "item_selection_mode": "Fixed",
                 "item_code": ""},
                {"slug": "khung", "item_selection_mode": "Fixed",
                 "item_code": ""},
            ]
            module.apply_glass_representative_defaults(rows)
            self.assertEqual(rows[0]["category"], "KINH")
            self.assertEqual(rows[0]["line_name"], "Kính trên")
            self.assertEqual(rows[0]["item_code"], "KINH-01")
            self.assertEqual(rows[0]["is_representative_glass"], 1)
            self.assertEqual(rows[0]["is_glass_category"], 1)
            self.assertFalse(rows[1].get("item_code"))
            self.assertEqual(rows[1]["category"], "NHOM")
            self.assertEqual(rows[1]["is_glass_category"], 0)
        finally:
            _restore(saved)

    def test_khong_doi_ma_chinh_xac_hay_dong_rule(self):
        module, _frappe, saved = _load_module(_store())
        try:
            rows = [
                {"slug": "kinh_tren", "item_selection_mode": "Fixed",
                 "item_code": "KINH-LOWE-24",
                 "category": "KINH", "line_name": "Kính trên"},
                {"slug": "kinh_tren", "item_selection_mode": "Rule",
                 "item_code": "", "category": "KINH",
                 "line_name": "Kính trên"},
            ]
            module.apply_glass_representative_defaults(rows)
            self.assertEqual(rows[0]["item_code"], "KINH-LOWE-24")
            self.assertFalse(rows[0].get("is_representative_glass"))
            self.assertFalse(rows[1].get("item_code"))
        finally:
            _restore(saved)

    def test_chan_ma_khong_phai_kinh_dai_dien(self):
        module, frappe, saved = _load_module(_store())
        try:
            module.assert_representative_glass_items([
                {"slug": "kinh_tren", "line_name": "Kính trên",
                 "is_representative_glass": 1, "item_code": "KINH-02"},
            ])
            with self.assertRaises(frappe.ValidationError) as ctx:
                module.assert_representative_glass_items([
                    {"slug": "kinh_tren", "line_name": "Kính trên",
                     "is_representative_glass": 1,
                     "item_code": "KINH-LOWE-24"},
                ])
            message = str(ctx.exception)
            self.assertIn("không phải kính đại diện", message)
            self.assertIn("Kính trên", message)
            module.assert_representative_glass_items([
                {"slug": "kinh_tren", "line_name": "Kính trên",
                 "is_representative_glass": 0, "item_code": "KINH-LOWE-24"},
            ])
        finally:
            _restore(saved)

    def test_chan_tich_kinh_dai_dien_tren_dong_khong_phai_kinh(self):
        module, frappe, saved = _load_module(_store())
        try:
            with self.assertRaises(frappe.ValidationError) as ctx:
                module.assert_representative_glass_items([
                    {"slug": "khung", "line_name": "Khung",
                     "is_representative_glass": 1, "item_code": "KINH-01"},
                ])
            message = str(ctx.exception)
            self.assertIn("Khung", message)
            self.assertIn("nhóm vật tư kính", message)
            self.assertIn("Bỏ tích", message)
            # Dòng nhôm không tích «Kính đại diện» ⇒ hợp lệ.
            module.assert_representative_glass_items([
                {"slug": "khung", "line_name": "Khung",
                 "is_representative_glass": 0, "item_code": "NHOM-XINGFA"},
            ])
        finally:
            _restore(saved)

    def test_backfill_is_glass_category_cho_dong_bom_da_luu(self):
        store = _store()
        store["AL Bom Item"] = [
            {"name": "BI-1", "slug": "kinh_tren", "category": "KINH",
             "is_glass_category": 0},
            {"name": "BI-2", "slug": "khung", "category": "NHOM",
             "is_glass_category": 1},
            {"name": "BI-3", "slug": "khung", "category": "NHOM",
             "is_glass_category": 0},
        ]
        module, _frappe, saved = _load_module(store)
        try:
            stats = module.backfill_glass_category_flags()
            self.assertEqual(set(stats["updated"]), {"BI-1", "BI-2"})
            rows = {row["name"]: row for row in store["AL Bom Item"]}
            self.assertEqual(rows["BI-1"]["is_glass_category"], 1)
            self.assertEqual(rows["BI-2"]["is_glass_category"], 0)
            self.assertEqual(rows["BI-3"]["is_glass_category"], 0)
            second = module.backfill_glass_category_flags()
            self.assertEqual(second["updated"], [])
        finally:
            _restore(saved)

    def test_get_slug_info_bao_is_glass(self):
        module, _frappe, saved = _load_module(_store())
        try:
            info = module.get_slug_info("kinh_tren")
            self.assertEqual(info["category"], "KINH")
            self.assertEqual(info["line_name"], "Kính trên")
            self.assertEqual(info["is_glass"], 1)
            self.assertEqual(
                info["glass_representative_default"], "KINH-01")
            khung = module.get_slug_info("khung")
            self.assertEqual(khung["is_glass"], 0)
            self.assertEqual(
                khung.get("glass_representative_default"), "")
        finally:
            _restore(saved)


class TestSupplierLocationNormalize(unittest.TestCase):
    def test_chuan_hoa_ct_nm_va_giu_gia_tri_la(self):
        store = _store()
        store["AL Bom Item"] = [
            {"name": "BI-1", "supplier_location": "Công trình"},
            {"name": "BI-2", "supplier_location": " NM "},
            {"name": "BI-3", "supplier_location": ""},
            {"name": "BI-4", "supplier_location": "CT"},
            {"name": "BI-5", "supplier_location": "Kho A"},
        ]
        module, _frappe, saved = _load_module(store)
        try:
            stats = module.normalize_supplier_locations()
            self.assertEqual(set(stats["updated"]), {"BI-1", "BI-2"})
            self.assertEqual(stats["unknown"],
                             [{"name": "BI-5", "value": "Kho A"}])
            rows = {r["name"]: r["supplier_location"]
                    for r in store["AL Bom Item"]}
            self.assertEqual(rows["BI-1"], "CT")
            self.assertEqual(rows["BI-2"], "NM")
            self.assertEqual(rows["BI-3"], "")
            self.assertEqual(rows["BI-4"], "CT")
            self.assertEqual(rows["BI-5"], "Kho A")
            second = module.normalize_supplier_locations()
            self.assertEqual(second["updated"], [])
        finally:
            _restore(saved)

    def test_validate_dong_bom_chuan_hoa_noi_cap(self):
        module, _frappe, saved = _load_module(_store())
        try:
            doc = module.ALBomItem({
                "slug": "khung", "category": "NHOM",
                "item_selection_mode": "Fixed", "item_code": "NHOM-XINGFA",
                "qty": "1", "supplier_location": "Nhà máy",
            })
            doc.validate()
            self.assertEqual(doc.supplier_location, "NM")
        finally:
            _restore(saved)


class TestBomItemValidate(unittest.TestCase):
    def test_validate_dong_kinh_moi_mac_dinh_kinh_01(self):
        module, frappe, saved = _load_module(_store())
        try:
            doc = module.ALBomItem({
                "slug": "kinh_tren", "item_selection_mode": "Fixed",
                "item_code": "", "qty": "1",
            })
            doc.validate()
            self.assertEqual(doc.category, "KINH")
            self.assertEqual(doc.item_code, "KINH-01")
            self.assertEqual(doc.is_representative_glass, 1)
            self.assertEqual(doc.is_glass_category, 1)

            bad = module.ALBomItem({
                "slug": "kinh_tren", "item_selection_mode": "Fixed",
                "item_code": "KINH-LOWE-24", "category": "KINH",
                "line_name": "Kính trên", "qty": "1",
                "is_representative_glass": 1,
            })
            with self.assertRaises(frappe.ValidationError) as ctx:
                bad.validate()
            self.assertIn("không phải kính đại diện", str(ctx.exception))

            bad_column = module.ALBomItem({
                "slug": "khung", "item_selection_mode": "Fixed",
                "item_code": "KINH-01", "category": "NHOM",
                "line_name": "Khung", "qty": "1",
                "is_representative_glass": 1,
            })
            with self.assertRaises(frappe.ValidationError) as ctx:
                bad_column.validate()
            self.assertIn("nhóm vật tư kính", str(ctx.exception))
            self.assertEqual(bad_column.is_glass_category, 0)
        finally:
            _restore(saved)


if __name__ == "__main__":
    unittest.main(verbosity=2)
