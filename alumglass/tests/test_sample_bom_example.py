"""Test THUẦN cho ví dụ AL BOM mới (`alumglass/setup/sample_bom_example.py`).

Không cần site: `frappe` được stub trong bộ nhớ (lưu bảng dạng list dict) rồi
khôi phục nguyên trạng. Kiểm 2 lớp:

  1. Cấu trúc dữ liệu ví dụ — đối chiếu trực tiếp với 2 tệp mẫu qua
     `sample_data_parser` (không chép tay danh sách mã):
       · mã nhôm dùng có trong `mau_data.md`; mã nhôm của 2 rule nẹp kính đều
         được gán giá ví dụ;
       · mọi biến trong công thức dòng BOM có khai trong biến hệ thống / biến
         người dùng / row literal;
       · bộ phụ kiện `ACC-CDMQ-2C-DRAHO` tồn tại trong bộ phụ kiện mẫu và
         dùng đúng bộ biến `VS-CDMQ`; biến lựa chọn có trong tệp mẫu;
       · Item kính/keo/gioăng/vít là phần bổ sung NGOÀI 2 tệp mẫu (test chặn
         nếu sau này tệp mẫu có sẵn mã đó mà docs vẫn nói là bổ sung).
  2. Chạy `seed_sample_bom_example()` 2 lần trên trạng thái mô phỏng "đã nạp
     dữ liệu mẫu mới":
       · tạo đúng 1 AL BOM mới 14 dòng, 1 AL BOM Version Published + snapshot,
         current_version trỏ version; các Item Price/Item/biến/bộ biến/rule/
         template/category/bucket bổ sung được tạo;
       · chạy lần 2 KHÔNG nhân đôi, KHÔNG ghi đè, BOM mẫu cũ giữ nguyên;
       · thiếu dữ liệu mẫu mới ⇒ báo lỗi tiếng Việt chỉ đúng patch cần chạy.

Chạy:
    cd ~/myfrappe/apps/alumglass
    python3 alumglass/tests/test_sample_bom_example.py
"""
import copy
import importlib.util
import json
import os
import re
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
if _APP_ROOT not in sys.path:
    sys.path.insert(0, _APP_ROOT)

_MODULE_REL = "alumglass/setup/sample_bom_example.py"
_PATCH_REL = "alumglass/patches/v1_0/seed_sample_bom_example.py"

from alumglass.setup import sample_data_parser as parser

_PARSE_CACHE = None


def _parsed():
    global _PARSE_CACHE
    if _PARSE_CACHE is None:
        _PARSE_CACHE = parser.parse_all()
    return _PARSE_CACHE


# ══════════════════════════════════════════════════════════════════════
# Stub frappe — đủ bề mặt module + patch dùng
# ══════════════════════════════════════════════════════════════════════
class _FakeValidationError(Exception):
    pass


class _FakeFlags:
    pass


class _FakeDoc:
    def __init__(self, data, store):
        self._data = copy.deepcopy(data or {})
        self._store = store
        self.flags = _FakeFlags()
        self.name = self._data.get("name") or ""

    def get(self, key, default=None):
        return self._data.get(key, default)

    def set(self, key, value):
        self._data[key] = value

    def append(self, fieldname, row):
        self._data.setdefault(fieldname, []).append(dict(row))

    def _autoname(self):
        if self.name:
            return self.name
        data = self._data
        doctype = data.get("doctype")
        mapping = {
            "AL BOM": "bom_code",
            "AL Variable Library": "var_name",
            "AL Cost Template": "template_code",
            "AL Rule": "rule_code",
            "AL Variable Set": "set_code",
            "AL Accessory Set": "set_code",
            "Item": "item_code",
            "Brand": "brand",
            "UOM": "uom_name",
            "Item Group": "item_group_name",
            "AL Profile System": "system_code",
            "AL Product Type": "type_code",
            "AL Material Category": "category_code",
            "AL Quantity Calc Method": "calc_pattern_code",
            "AL Cost Bucket": "bucket_code",
            "AL Slug Library": "slug",
            "AL Glass Type": "type_code",
            "AL Color Standard": "color_code",
            "AL Glass Master": "glass_code",
            "Formula Global Variable": "var_name",
        }
        if doctype == "AL BOM Version":
            name = "%s-%s-20261217" % (
                data.get("bom"), data.get("version_name"))
        elif doctype == "Item Price":
            counter = self._store.setdefault("_counter", {"n": 0})
            counter["n"] += 1
            name = "IP-TEST-%04d" % counter["n"]
        else:
            fieldname = mapping.get(doctype)
            name = data.get(fieldname) if fieldname else None
            if not name:
                counter = self._store.setdefault("_hidden_counter", {"n": 0})
                counter["n"] += 1
                name = "ROW-TEST-%04d" % counter["n"]
        self.name = str(name)
        self._data["name"] = self.name
        return self.name

    def _take_snapshot(self):
        """Mô phỏng trước_insert của AL BOM Version."""
        bom_name = self._data.get("bom")
        bom = next((r for r in self._store["AL BOM"]
                    if r.get("name") == bom_name), None)
        if not bom:
            return
        self._data["bom_set_snapshot"] = json.dumps({
            "bom_code": bom.get("bom_code"),
            "items": copy.deepcopy(bom.get("items") or []),
        })
        ct_code = bom.get("default_cost_template")
        ct = next((r for r in self._store["AL Cost Template"]
                   if r.get("name") == ct_code), None)
        if ct:
            self._data["cost_template_snapshot"] = json.dumps({
                "template_code": ct.get("template_code"),
                "items": copy.deepcopy(ct.get("items") or []),
            })
        self._data.setdefault("pricing_dimension_snapshot", "{}")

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

    def save(self, ignore_permissions=False):
        doctype = self._data.get("doctype")
        rows = self._store.setdefault(doctype, [])
        for index, row in enumerate(rows):
            if row.get("name") == self.name:
                rows[index] = copy.deepcopy(self._data)
                return self
        rows.append(copy.deepcopy(self._data))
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
        self.set_values = []

    def _rows(self, doctype):
        return self.store.setdefault(doctype, [])

    def exists(self, doctype, name=None):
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
            return {f: matched.get(f) for f in fieldname}
        return matched.get(fieldname)

    def get_all(self, doctype, filters=None, fields=None, order_by=None,
                limit=None, pluck=None):
        rows = [row for row in self._rows(doctype)
                if _match(row, filters)]
        if order_by:
            pass
        if pluck:
            rows = [row.get(pluck) for row in rows]
        elif fields:
            rows = [{f: row.get(f) for f in fields} for row in rows]
        else:
            rows = [dict(row) for row in rows]
        if limit:
            rows = rows[:limit]
        return rows

    def set_value(self, doctype, name, field_or_dict, value=None,
                  update_modified=True):
        values = field_or_dict if isinstance(field_or_dict, dict) else {
            field_or_dict: value}
        self.set_values.append((doctype, name, dict(values)))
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
    frappe.ValidationError = _FakeValidationError
    frappe.DoesNotExistError = type(
        "DoesNotExistError", (Exception,), {})

    def _throw(msg=None, *a, **k):
        raise _FakeValidationError(msg)

    frappe.throw = _throw
    frappe.get_all = frappe.db.get_all
    frappe.clear_document_cache = lambda doctype, name: None
    frappe.logger = lambda *a, **k: types.SimpleNamespace(
        info=lambda *args, **kw: None,
        warning=lambda *args, **kw: None,
        error=lambda *args, **kw: None)

    def _get_doc(*args, **kwargs):
        if len(args) == 1 and isinstance(args[0], dict):
            return _FakeDoc(args[0], store)
        if len(args) >= 2 and isinstance(args[0], str):
            doctype, name = args[0], args[1]
            for row in store.setdefault(doctype, []):
                if row.get("name") == name:
                    data = dict(row)
                    data.setdefault("doctype", doctype)
                    return _FakeDoc(data, store)
            raise frappe.DoesNotExistError("%s %s không tồn tại"
                                           % (doctype, name))
        return _FakeDoc(args[0] if args else {}, store)

    frappe.get_doc = _get_doc

    class _Meta:
        def has_field(self, fieldname):
            return True

    frappe.get_meta = lambda doctype: _Meta()

    util = types.ModuleType("frappe.utils")
    util.now = lambda: "2026-12-17 10:00:00"
    util.now_datetime = lambda: types.SimpleNamespace(
        strftime=lambda fmt: "20261217_100000")
    frappe.utils = util
    return frappe, util


def _load_module(store):
    saved = {name: sys.modules.get(name)
             for name in ("frappe", "frappe.utils")}
    frappe, util = _build_frappe(store)
    sys.modules["frappe"] = frappe
    sys.modules["frappe.utils"] = util
    spec = importlib.util.spec_from_file_location(
        "sample_bom_example_test",
        os.path.join(_APP_ROOT, _MODULE_REL))
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    finally:
        pass
    return module, frappe, saved


def _restore(saved):
    for name, old in saved.items():
        if old is None:
            sys.modules.pop(name, None)
        else:
            sys.modules[name] = old


def _initial_store(module):
    """Trạng thái mô phỏng ngay sau `import_sample_master_data`."""
    store = {
        "Item Group": [
            {"name": "All Item Groups", "item_group_name": "All Item Groups"},
            {"name": "NHOM_PROFILE", "item_group_name": "NHOM_PROFILE"},
            {"name": "NHOM_XINGFA", "item_group_name": "NHOM_XINGFA"},
        ],
        "Item": [
            {
                "name": code, "item_code": code,
                "item_name": "Nhôm %s" % code,
                "item_group": "NHOM_XINGFA",
                "brand": "XINGFA",
                "stock_uom": "Kg",
                "weight_per_unit": 1.2,
                "is_stock_item": 1,
            }
            for code in module.REQUIRED_ALUMINUM_ITEMS
        ],
        "AL Profile System": [{
            "name": "XF55",
            "system_code": "XF55",
            "system_name": "Xingfa hệ 55",
            "brand": "XINGFA",
            "system_variables": [],
        }],
        "AL Rule": [
            {"name": "RULE-NEP-XF55-N1", "rule_code": "RULE-NEP-XF55-N1",
             "rule_type": "THRESHOLD", "result_type": "ITEM",
             "input_variable": "total_thick_mm", "input_scope": "ROW",
             "is_active": 1},
            {"name": "RULE-NEP-XF55-N2", "rule_code": "RULE-NEP-XF55-N2",
             "rule_type": "THRESHOLD", "result_type": "ITEM",
             "input_variable": "total_thick_mm", "input_scope": "ROW",
             "is_active": 1},
        ],
        "AL Accessory Set": [{
            "name": "ACC-CDMQ-2C-DRAHO",
            "set_code": "ACC-CDMQ-2C-DRAHO",
            "set_name": "Bộ PK Cửa đi mở quay 2 cánh — Draho",
            "product_type": "DOOR",
            "variable_set": "VS-CDMQ",
            "items": [{"slug": "than_khoa_don", "item_code": "MSC28/II",
                       "qty": 1, "selection_group": "loai_khoa",
                       "selection_value": "Khóa đơn điểm"}],
        }],
        # Bảng con thật của AL Accessory Set — dùng dò bộ phụ kiện còn dùng
        # biến lựa chọn nào (mẫu mới không dùng loai_tay_nam).
        "AL Accessory Item": [{
            "name": "ACC-ROW-1",
            "parent": "ACC-CDMQ-2C-DRAHO",
            "parenttype": "AL Accessory Set",
            "slug": "than_khoa_don",
            "item_code": "MSC28/II",
            "qty": 1,
            "selection_group": "loai_khoa",
            "selection_value": "Khóa đơn điểm",
            "qty_formula": "",
        }],
        "AL Variable Library": [
            {"name": "W_mm", "var_name": "W_mm", "var_type": "Float",
             "var_label": "Chiều rộng (mm)", "group_label": "Thông số nhập",
             "usage": "Người dùng nhập", "is_input": 1, "is_system": 0,
             "default_value": "2400", "is_active": 1},
            {"name": "H_mm", "var_name": "H_mm", "var_type": "Float",
             "var_label": "Chiều cao (mm)", "group_label": "Thông số nhập",
             "usage": "Người dùng nhập", "is_input": 1, "is_system": 0,
             "default_value": "2600", "is_active": 1},
            {"name": "n_panel", "var_name": "n_panel", "var_type": "Int",
             "var_label": "Số cánh", "group_label": "Thông số nhập",
             "usage": "Người dùng nhập", "is_input": 1, "is_system": 0,
             "default_value": "2", "is_active": 1},
            {"name": "installation_height_m",
             "var_name": "installation_height_m", "var_type": "Float",
             "var_label": "Chiều cao lắp đặt (m)",
             "group_label": "Thi công", "usage": "Người dùng nhập",
             "is_input": 1, "is_system": 0,
             "default_value": "3", "is_active": 1},
            {"name": "loai_khoa", "var_name": "loai_khoa",
             "var_type": "Select", "var_label": "Loại khóa",
             "group_label": "Phụ kiện", "usage": "Người dùng nhập",
             "is_input": 1, "is_system": 0, "is_active": 1,
             "select_options": ("Khóa đơn điểm\nKhóa đa điểm\nKhóa 3 điểm\n"
                                "Khóa 4 điểm\nKhóa 5 điểm\nKhóa 6 điểm"),
             "select_option_rows": [
                 {"option_value": "Khóa đơn điểm", "sort_order": 10},
                 {"option_value": "Khóa đa điểm", "sort_order": 20},
                 {"option_value": "Khóa 3 điểm", "sort_order": 30},
                 {"option_value": "Khóa 4 điểm", "sort_order": 40},
                 {"option_value": "Khóa 5 điểm", "sort_order": 50},
                 {"option_value": "Khóa 6 điểm", "sort_order": 60},
             ]},
            {"name": "loai_ban_le", "var_name": "loai_ban_le",
             "var_type": "Select", "var_label": "Loại bản lề",
             "group_label": "Phụ kiện", "usage": "Người dùng nhập",
             "is_input": 1, "is_system": 0, "is_active": 1,
             "select_options": "Bản lề Cối\nBản lề 3D\nBản lề 2D",
             "select_option_rows": [
                 {"option_value": "Bản lề Cối", "sort_order": 10},
                 {"option_value": "Bản lề 3D", "sort_order": 20},
                 {"option_value": "Bản lề 2D", "sort_order": 30},
             ]},
            # Biến cũ của bộ Draho cũ — còn bản ghi Library nhưng mẫu mới
            # không dùng nữa (⛔ xoá Library, chỉ gỡ khỏi bộ biến VS-CDMQ).
            {"name": "loai_tay_nam", "var_name": "loai_tay_nam",
             "var_type": "Select", "var_label": "Loại tay nắm",
             "group_label": "Phụ kiện", "usage": "Người dùng nhập",
             "is_input": 1, "is_system": 0, "is_active": 1,
             "select_options": "Tay nắm cửa đi\nTay nắm chữ D",
             "select_option_rows": [
                 {"option_value": "Tay nắm cửa đi", "sort_order": 10},
                 {"option_value": "Tay nắm chữ D", "sort_order": 20},
             ]},
        ],
        # VS-CDMQ đã tồn tại từ seed cũ: options CŨ (2/2 lựa chọn), còn dòng
        # loai_tay_nam bắt buộc, W_mm đã có default_value người dùng đặt.
        "AL Variable Set": [{
            "name": "VS-CDMQ",
            "set_code": "VS-CDMQ",
            "set_name": "Bộ biến CDMQ-2C",
            "product_type": "DOOR",
            "is_active": 1,
            "items": [
                {"variable": "W_mm", "var_label": "Rộng cũ",
                 "var_type": "Float", "sort_order": 10, "is_required": 1,
                 "default_value": "2500"},
                {"variable": "H_mm", "var_label": "Chiều cao (mm)",
                 "var_type": "Float", "sort_order": 20, "is_required": 1,
                 "default_value": ""},
                {"variable": "n_panel", "var_label": "Số cánh",
                 "var_type": "Int", "sort_order": 30, "is_required": 1},
                {"variable": "loai_khoa", "var_label": "Loại khóa cũ",
                 "var_type": "Select", "sort_order": 40,
                 "is_required": 1,
                 "select_options": "Khóa đơn điểm\nKhóa đa điểm"},
                {"variable": "loai_ban_le", "var_label": "Loại bản lề",
                 "var_type": "Select", "sort_order": 50,
                 "is_required": 1,
                 "select_options": "Bản lề Cối\nBản lề 3D"},
                {"variable": "loai_tay_nam", "var_label": "Loại tay nắm",
                 "var_type": "Select", "sort_order": 60,
                 "is_required": 1,
                 "select_options": "Tay nắm cửa đi\nTay nắm chữ D"},
                {"variable": "installation_height_m",
                 "var_label": "Chiều cao lắp đặt (m)",
                 "var_type": "Float", "sort_order": 70,
                 "is_required": 1, "default_value": ""},
            ],
        }],
        "AL Product Type": [{
            "name": "DOOR", "type_code": "DOOR", "type_name": "Cửa đi",
            "nc_pct": 0, "nc_ld_rate": 0, "profit_margin": 0,
        }],
        "AL Glass Master": [{
            "name": "KINH-LOWE-24", "glass_code": "KINH-LOWE-24",
            "glass_name": "Kính Low-E 24mm", "total_thick_mm": 24,
            "glass_type": "LOWE", "item_code": "",
        }],
        "AL BOM": [{
            "name": "BOM-CDMQ-2C", "bom_code": "BOM-CDMQ-2C",
            "bom_name": "Cửa đi 2 cánh mở quay + ô kính",
            "items": [{"slug": "khung_ngang_tren"}],
        }],
    }
    return store


# ══════════════════════════════════════════════════════════════════════
# 1. Cấu trúc dữ liệu đối chiếu 2 tệp mẫu
# ══════════════════════════════════════════════════════════════════════
class TestDataStructure(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        store = {}
        cls.module, _frappe, saved = _load_module(store)
        _restore(saved)
        cls.parsed = _parsed()
        cls.md = cls.parsed["mau_data"]
        cls.bo = cls.parsed["bo_phu_kien"]

    def test_ma_bom_moi_khong_dung_mau_cu(self):
        mod = self.module
        self.assertEqual(mod.BOM_CODE, "BOM-CDMQ-2C-XF55")
        self.assertNotIn(mod.BOM_CODE, ("BOM-CDMQ-2C", "BOM-CDMQ-4C"))
        slugs = [row["slug"] for row in mod.BOM_ROWS]
        self.assertEqual(len(slugs), len(set(slugs)),
                         "slug dòng BOM bị trùng")
        self.assertEqual(len(mod.BOM_ROWS), 14)
        self.assertEqual(mod.VERSION_NAME, "v1.0")

    def test_ma_nhom_va_rule_nep_lay_tu_mau_data(self):
        mod = self.module
        items = {item["item_code"]: item for item in self.md["items"]}
        for code in mod.REQUIRED_ALUMINUM_ITEMS:
            self.assertIn(code, items, "mã nhôm không có trong mau_data: %s"
                          % code)
            self.assertEqual(items[code]["item_group"], "NHOM_XINGFA")
        # Mọi mã nhôm rule nẹp kính trả về đều được định giá ví dụ.
        rules = {rule["rule_code"]: rule for rule in self.md["rules"]}
        self.assertIn(mod.RULE_NEP_TOP, rules)
        self.assertIn(mod.RULE_NEP_BOTTOM, rules)
        for code in (mod.RULE_NEP_TOP, mod.RULE_NEP_BOTTOM):
            for row in rules[code]["rows"]:
                self.assertIn(row["result_item"],
                              mod.EXAMPLE_ALUMINUM_PRICES)
                self.assertIn(row["result_item"],
                              mod.REQUIRED_ALUMINUM_ITEMS)
        # Dòng Rule nẹp kính / keo trỏ đúng rule + dòng kính nguồn.
        cats = {row["slug"]: row["category"] for row in mod.BOM_ROWS}
        for row in mod.BOM_ROWS:
            if row["mode"] != "Rule":
                continue
            self.assertIn(row["item_rule"], (
                mod.RULE_NEP_TOP, mod.RULE_NEP_BOTTOM, mod.RULE_KEO))
            self.assertEqual(cats[row["rule_input_row"]], "KINH")
        nep_rules = {row["item_rule"] for row in mod.BOM_ROWS
                     if row["slug"].startswith("nep_")}
        self.assertEqual(nep_rules, {mod.RULE_NEP_TOP,
                                     mod.RULE_NEP_BOTTOM})

    def test_item_phu_tro_ngoai_mau_va_gia_du_vong(self):
        mod = self.module
        parser_items = {item["item_code"] for item in self.md["items"]}
        parser_items |= {item["item_code"] for item in self.bo["items"]}
        supporting = {spec["item_code"] for spec in mod.SUPPORTING_ITEM_SPECS}
        # Các mã phụ trợ CỐ Ý nằm ngoài 2 tệp mẫu (docs phải ghi là bổ sung).
        for code in supporting:
            self.assertNotIn(code, parser_items,
                             "%s nay đã có trong 2 tệp mẫu — cập nhật docs"
                             % code)
            self.assertIn(code, mod.SUPPORTING_ITEM_PRICES)
        # Kính mẫu trỏ đúng Item phụ trợ vừa khôi phục.
        glass_items = {spec["item_code"]
                       for spec in mod.GLASS_MASTER_SPECS}
        self.assertTrue(glass_items <= supporting)

    def test_bien_trong_cong_thuc_deu_duoc_khai(self):
        mod = self.module
        declared = {spec["var_name"] for spec in mod.SYSTEM_VARIABLE_SPECS}
        declared |= {spec["var_name"] for spec in mod.USER_VARIABLE_SPECS}
        declared |= {spec["var_name"] for spec in
                     mod.ROW_LITERAL_VARIABLE_SPECS}
        declared |= {"W_mm", "H_mm", "n_panel", "loai_khoa", "loai_ban_le"}
        allowed_funcs = {"safe_div", "lookup_rule", "roundup"}
        for row in mod.BOM_ROWS:
            for fieldname in ("width", "height", "qty"):
                expr = re.sub(
                    r"items\.[A-Za-z_]\w*\.[A-Za-z_]\w*", "0",
                    row.get(fieldname) or "")
                for token in re.findall(r"[A-Za-z_]\w*", expr):
                    if token in allowed_funcs or token == "items":
                        continue
                    self.assertIn(
                        token, declared,
                        "Dòng %s.%s dùng biến chưa khai: %s"
                        % (row["slug"], fieldname, token))
        # Bộ biến VS-CDMQ chứa đủ biến người dùng + lựa chọn cần dùng.
        for name in mod.VARIABLE_SET_ORDER:
            self.assertTrue(
                name in declared or name in ("loai_khoa", "loai_ban_le"),
                "biến %s trong VS-CDMQ chưa có khai báo" % name)

    def test_bo_phu_kien_va_bien_lua_chon_khop_mau_bo_phu_kien(self):
        mod = self.module
        md_sets = {row["set_code"]: row
                   for row in self.md["accessory_sets"]}
        bo_sets = {row["set_code"]: row for row in self.bo["sets"]}
        all_sets = {}
        all_sets.update(md_sets)
        all_sets.update(bo_sets)
        self.assertIn(mod.ACCESSORY_SET, all_sets)
        acc = all_sets[mod.ACCESSORY_SET]
        self.assertEqual(acc["variable_set"], mod.VARIABLE_SET)
        self.assertTrue(acc["rows"])
        selection_vars = self.bo["selection_variables"]
        for var_name in ("loai_khoa", "loai_ban_le"):
            self.assertIn(var_name, selection_vars)
            self.assertIn(var_name, mod.VARIABLE_SET_ORDER)
        for row in acc["rows"]:
            group = row.get("selection_group") or ""
            value = row.get("selection_value") or ""
            if not group:
                continue
            self.assertIn(group, selection_vars)
            self.assertIn(value, selection_vars[group]["select_options_list"])

    def test_cost_template_co_du_dong_va_co_gia_cuoi(self):
        mod = self.module
        codes = [line[0] for line in mod.COST_TEMPLATE_LINES]
        self.assertEqual(len(codes), 14)
        self.assertEqual(len(codes), len(set(codes)))
        final = [line[0] for line in mod.COST_TEMPLATE_LINES
                 if line[5]]
        pre_vat = [line[0] for line in mod.COST_TEMPLATE_LINES
                   if line[6]]
        self.assertEqual(final, ["GIA_VAT"])
        self.assertEqual(pre_vat, ["GIA_BAN"])
        formula_map = {line[0]: line[2] for line in mod.COST_TEMPLATE_LINES}
        self.assertIn("safe_div(", formula_map["DON_GIA_M2"])
        self.assertIn("lookup_rule('RULE-HEIGHT-MULT'",
                      formula_map["NC_LD"])
        unit_map = {line[0]: line[7] for line in mod.COST_TEMPLATE_LINES}
        self.assertEqual(unit_map["TONG_M2"], "m2",
                         "dòng diện tích phải có ĐVT m2")
        self.assertEqual(unit_map["GIA_VAT"], "")


# ══════════════════════════════════════════════════════════════════════
# 2. Chạy seed 2 lần trên stub
# ══════════════════════════════════════════════════════════════════════
class TestSeedIdempotent(unittest.TestCase):
    def _run_seed(self, mutate=None):
        store = _initial_store(self.module)
        if mutate:
            mutate(store)
        saved = {name: sys.modules.get(name)
                 for name in ("frappe", "frappe.utils")}
        frappe, util = _build_frappe(store)
        sys.modules["frappe"] = frappe
        sys.modules["frappe.utils"] = util
        try:
            self.module.frappe = frappe
            first = self.module.seed_sample_bom_example()
            snapshot_after_first = copy.deepcopy(store)
            second = self.module.seed_sample_bom_example()
        finally:
            for name, old in saved.items():
                if old is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = old
        return store, first, second, snapshot_after_first, frappe

    @classmethod
    def setUpClass(cls):
        store = {}
        cls.module, _frappe, saved = _load_module(store)
        _restore(saved)

    def test_seed_lan_dau_tao_du_va_lan_hai_khong_nhan_doi(self):
        store, first, second, after_first, _frappe = self._run_seed()
        mod = self.module

        self.assertIn("AL BOM:%s" % mod.BOM_CODE, first["created"])
        self.assertNotIn("AL BOM:%s" % mod.BOM_CODE, second["created"])
        self.assertIn("AL BOM:%s" % mod.BOM_CODE, second["skipped"])

        # BOM mới đúng 1, 14 dòng; BOM mẫu cũ giữ nguyên.
        new_boms = [r for r in store["AL BOM"]
                    if r.get("bom_code") == mod.BOM_CODE]
        self.assertEqual(len(new_boms), 1)
        bom = new_boms[0]
        self.assertEqual(bom["bom_name"], mod.BOM_NAME)
        self.assertEqual(bom["product_type"], "DOOR")
        self.assertEqual(bom["brand"], "XINGFA")
        self.assertEqual(bom["profile_system"], "XF55")
        self.assertEqual(bom["variable_set"], "VS-CDMQ")
        self.assertEqual(bom["default_accessory_set"], mod.ACCESSORY_SET)
        self.assertEqual(bom["default_cost_template"], "CT-01-STANDARD")
        self.assertEqual(bom["representative_item"], mod.REPRESENTATIVE_ITEM)
        self.assertEqual(bom["representative_item"], "CDMQ-2C + FIX")
        self.assertEqual(len(bom["items"]), 14)
        old_bom = next(r for r in store["AL BOM"]
                       if r.get("bom_code") == "BOM-CDMQ-2C")
        self.assertEqual(old_bom["items"], [{"slug": "khung_ngang_tren"}])

        # Version v1.0 Published + snapshot đủ dòng + current_version.
        versions = [r for r in store["AL BOM Version"]
                    if r.get("bom") == mod.BOM_CODE]
        self.assertEqual(len(versions), 1)
        version = versions[0]
        self.assertEqual(version["version_name"], "v1.0")
        self.assertEqual(version["workflow_state"], "Published")
        snap = json.loads(version["bom_set_snapshot"])
        self.assertEqual(snap["bom_code"], mod.BOM_CODE)
        self.assertEqual(len(snap["items"]), 14)
        ct_snap = json.loads(version["cost_template_snapshot"])
        self.assertEqual(len(ct_snap["items"]), 14)
        self.assertEqual(bom["current_version"], version["name"])
        self.assertIn("AL BOM Version:%s" % version["name"],
                      first["created"])
        self.assertIn("AL BOM Version:%s" % version["name"],
                      second["skipped"])

        # Lần hai không tạo thêm bất kỳ bản ghi nào.
        self.assertEqual(second["created"], [],
                         "chạy lại không được tạo thêm bản ghi: %s"
                         % second["created"])
        self.assertNotIn("AL Variable Set:%s" % mod.VARIABLE_SET,
                         second["updated"],
                         "lần hai ⛔ ghi lại bộ biến đã đồng bộ")
        for doctype in ("Item", "Item Price", "AL Variable Library",
                        "AL BOM", "AL BOM Version", "AL Rule",
                        "AL Cost Template", "AL Slug Library"):
            self.assertEqual(
                len(store.get(doctype) or []),
                len(after_first.get(doctype) or []),
                "số dòng %s đổi ở lần chạy thứ hai" % doctype)

    def test_du_lieu_bo_sung_va_ket_noi_dung(self):
        store, _first, _second, _after, _frappe = self._run_seed()
        mod = self.module

        # Item kính/keo/gioăng/vít + giá ví dụ.
        item_codes = {row["item_code"] for row in store["Item"]}
        for spec in mod.SUPPORTING_ITEM_SPECS:
            self.assertIn(spec["item_code"], item_codes)
        prices = {row["item_code"]: row for row in store["Item Price"]}
        for code, rate in mod.EXAMPLE_ALUMINUM_PRICES.items():
            self.assertIn(code, prices)
            self.assertEqual(prices[code]["price_list_rate"], rate)
        for code, rate in mod.SUPPORTING_ITEM_PRICES.items():
            self.assertIn(code, prices)
            self.assertEqual(prices[code]["price_list_rate"], rate)

        # Hệ XF55 có đủ 4 offset; DOOR có % mặc định.
        profile = next(r for r in store["AL Profile System"]
                       if r["name"] == "XF55")
        offsets = {row["variable"]: row["value"]
                   for row in profile["system_variables"]}
        self.assertEqual(offsets, {
            "OFFSET_FRAME": "48", "OFFSET_GLASS": "90",
            "OFFSET_FIXED": "50", "OFFSET_DO_NGANG": "48",
        })
        product_type = next(r for r in store["AL Product Type"]
                            if r["name"] == "DOOR")
        self.assertEqual(product_type["nc_pct"], 8)
        self.assertEqual(product_type["nc_ld_rate"], 12)
        self.assertEqual(product_type["profit_margin"], 16)

        # Bộ biến VS-CDMQ có đủ 13 biến, không trùng; dòng cũ được đồng bộ
        # theo Library hiện tại, dòng loai_tay_nam không còn bộ phụ kiện nào
        # dùng thì bị gỡ (nhưng bản ghi Library vẫn giữ).
        var_set = next(r for r in store["AL Variable Set"]
                       if r["name"] == "VS-CDMQ")
        names = [row["variable"] for row in var_set["items"]]
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(set(names), set(mod.VARIABLE_SET_ORDER))
        self.assertNotIn("loai_tay_nam", names)
        by_name = {row["variable"]: row for row in var_set["items"]}
        for required in mod.VARIABLE_SET_REQUIRED:
            self.assertEqual(by_name[required]["is_required"], 1)
        self.assertEqual(by_name["loai_khoa"]["select_options"],
                         "Khóa đơn điểm\nKhóa đa điểm\nKhóa 3 điểm\n"
                         "Khóa 4 điểm\nKhóa 5 điểm\nKhóa 6 điểm")
        self.assertEqual(by_name["loai_ban_le"]["select_options"],
                         "Bản lề Cối\nBản lề 3D\nBản lề 2D")
        # var_label/var_type/link_doctype đồng bộ theo Library hiện tại.
        self.assertEqual(by_name["W_mm"]["var_label"], "Chiều rộng (mm)")
        self.assertEqual(by_name["loai_khoa"]["var_label"], "Loại khóa")
        # default_value người dùng đã đặt khác rỗng ⇒ ⛔ ghi đè; dòng trống
        # được điền mặc định mẫu.
        self.assertEqual(by_name["W_mm"]["default_value"], "2500")
        self.assertEqual(by_name["H_mm"]["default_value"], "2600")
        # is_required theo VARIABLE_SET_REQUIRED: biến không bắt buộc bỏ cờ.
        self.assertEqual(by_name["installation_height_m"]["is_required"], 0)
        # ⛔ KHÔNG xoá bản ghi AL Variable Library loai_tay_nam.
        self.assertIn("loai_tay_nam",
                      {row["name"] for row in store["AL Variable Library"]})

        # Biến hệ thống + row literal + biến người dùng đã tạo đúng cờ.
        lib = {row["name"]: row
               for row in store["AL Variable Library"]}
        for spec in mod.SYSTEM_VARIABLE_SPECS:
            self.assertIn(spec["var_name"], lib)
            self.assertEqual(lib[spec["var_name"]]["is_system"], 1)
            self.assertEqual(lib[spec["var_name"]]["usage"], "Toàn đơn")
        for spec in mod.ROW_LITERAL_VARIABLE_SPECS:
            self.assertIn(spec["var_name"], lib)
            self.assertEqual(lib[spec["var_name"]]["usage"], "Từng dòng")
            self.assertEqual(lib[spec["var_name"]]["group_label"],
                             "Row Literals")
        for spec in mod.USER_VARIABLE_SPECS:
            self.assertIn(spec["var_name"], lib)
            self.assertEqual(lib[spec["var_name"]]["is_system"], 0)
            self.assertEqual(lib[spec["var_name"]]["usage"],
                             "Người dùng nhập")

        # Rule bổ sung + kách tính/category/bucket/slug/template.
        rule_codes = {row["name"] for row in store["AL Rule"]}
        self.assertIn(mod.RULE_HEIGHT, rule_codes)
        self.assertIn(mod.RULE_KEO, rule_codes)
        self.assertEqual(
            {row["rule_code"] for row in store["AL Rule"]},
            {"RULE-NEP-XF55-N1", "RULE-NEP-XF55-N2", mod.RULE_HEIGHT,
             mod.RULE_KEO})
        categories = {row["category_code"]
                      for row in store["AL Material Category"]}
        self.assertEqual(categories, {"NHOM", "KINH", "VTP", "PK"})
        calc = {row["calc_pattern_code"]
                for row in store["AL Quantity Calc Method"]}
        self.assertTrue({"LENGTH_TO_WEIGHT", "AREA", "LENGTH_ONLY",
                         "COUNT"} <= calc)
        self.assertEqual(len(store["AL Cost Bucket"]), 14)
        slugs = {row["slug"] for row in store["AL Slug Library"]}
        self.assertTrue({row[0] for row in mod.SLUG_SPECS} <= slugs)
        ct = next(r for r in store["AL Cost Template"]
                  if r["template_code"] == "CT-01-STANDARD")
        self.assertEqual(len(ct["items"]), 14)
        final_line = next(row for row in ct["items"]
                          if row["line_code"] == "GIA_VAT")
        self.assertEqual(final_line["is_final_price"], 1)

        # AL Glass Master cũ được gán lại item_code; kính mới được tạo.
        # Chỉ chứa mã kính chuẩn — ⛔ có mã đại diện KINH-xx (Owner 2026-12-21).
        glass = {row["glass_code"]: row for row in store["AL Glass Master"]}
        self.assertEqual(set(glass), {"KINH-LOWE-24", "KINH-DON-8"})
        self.assertEqual(glass["KINH-LOWE-24"]["item_code"], "KINH-LOWE-24")
        self.assertEqual(glass["KINH-DON-8"]["item_code"], "KINH-DON-8")
        globals_ = {row["var_name"] for row in store["Formula Global Variable"]}
        self.assertEqual(globals_, {"VAT_RATE", "OH_VC_PCT", "OH_QLY_PCT"})

    def test_giu_loai_tay_nam_khi_bo_phu_kien_con_dung(self):
        """Bộ phụ kiện còn dòng dùng loai_tay_nam ⇒ giữ dòng, chỉ hạ is_required=0."""
        def _mutate(store):
            store["AL Accessory Item"].append({
                "name": "ACC-ROW-TN",
                "parent": "ACC-CDMQ-2C-DRAHO",
                "parenttype": "AL Accessory Set",
                "slug": "tay_nam_cua_di",
                "item_code": "MZS20",
                "qty": 1,
                "selection_group": "loai_tay_nam",
                "selection_value": "Tay nắm cửa đi",
                "qty_formula": "",
            })

        store, _first, _second, _after, _frappe = self._run_seed(_mutate)
        var_set = next(r for r in store["AL Variable Set"]
                       if r["name"] == "VS-CDMQ")
        by_name = {row["variable"]: row for row in var_set["items"]}
        self.assertIn("loai_tay_nam", by_name)
        self.assertEqual(by_name["loai_tay_nam"]["is_required"], 0)
        self.assertIn("loai_tay_nam",
                      {row["name"] for row in store["AL Variable Library"]})

    def test_thieu_du_lieu_mau_moi_bao_loi_ro(self):
        store = {"Item Group": [], "Item": []}
        saved = {name: sys.modules.get(name)
                 for name in ("frappe", "frappe.utils")}
        frappe, util = _build_frappe(store)
        sys.modules["frappe"] = frappe
        sys.modules["frappe.utils"] = util
        try:
            self.module.frappe = frappe
            with self.assertRaises(_FakeValidationError) as ctx:
                self.module.seed_sample_bom_example()
        finally:
            for name, old in saved.items():
                if old is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = old
        self.assertIn("import_sample_master_data", str(ctx.exception))


# ══════════════════════════════════════════════════════════════════════
# 3. Patch gọi đúng hàm seed
# ══════════════════════════════════════════════════════════════════════
class TestPatchExecute(unittest.TestCase):
    def test_patch_goi_seed_va_commit(self):
        store = _initial_store(self._module_for_test())
        saved = {name: sys.modules.get(name)
                 for name in ("frappe", "frappe.utils")}
        frappe, util = _build_frappe(store)
        sys.modules["frappe"] = frappe
        sys.modules["frappe.utils"] = util
        try:
            module = self._module_for_test()
            module.frappe = frappe
            fake_pkg = types.ModuleType("alumglass.setup")
            fake_pkg.__path__ = [os.path.join(_APP_ROOT, "alumglass", "setup")]
            fake_pkg.sample_bom_example = module
            saved["alumglass.setup"] = sys.modules.get("alumglass.setup")
            sys.modules["alumglass.setup"] = fake_pkg
            spec = importlib.util.spec_from_file_location(
                "seed_sample_bom_example_test",
                os.path.join(_APP_ROOT, _PATCH_REL))
            patch = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(patch)
            patch.execute()
            patch.execute()
        finally:
            for name, old in saved.items():
                if old is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = old
        self.assertGreaterEqual(store.get("_commits", 0), 2)
        new_boms = [r for r in store["AL BOM"]
                    if r.get("bom_code") == "BOM-CDMQ-2C-XF55"]
        self.assertEqual(len(new_boms), 1)

    @staticmethod
    def _module_for_test():
        store = {}
        module, _frappe, saved = _load_module(store)
        _restore(saved)
        return module


if __name__ == "__main__":
    unittest.main(verbosity=2)
