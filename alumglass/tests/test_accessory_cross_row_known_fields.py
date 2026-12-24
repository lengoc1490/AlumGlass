"""AL Accessory Set / Item — chỉ là setting list phụ kiện (Owner 2026-12-24).

Owner yêu cầu: ở `AL Accessory Set` "chỉ là setting list phụ kiện, không được
check bất kỳ thứ gì"; `AL Accessory Item` có thêm cờ `is_required` để đánh
dấu loại phụ kiện bắt buộc / tùy chọn.

Bộ test này (thay cho bộ test cross-row validate cũ) xác nhận:
  · `ALAccessorySet.validate()` không throw, không msgprint kể cả khi cấu hình
    lựa chọn thiếu/sai, mã dòng trùng, công thức lỗi, mã quy tắc tắt…
  · các hàm kiểm tra/cảnh báo cũ đã bị bỏ hẳn khỏi controller;
  · `AL Accessory Item.is_required` có đủ metadata (Check, mặc định "0",
    hiện trong lưới, nhãn tiếng Việt).

CÁCH CHẠY
---------
Không cần site (tự stub frappe, giống các test thuần khác):
    python3 alumglass/tests/test_accessory_cross_row_known_fields.py
Hoặc qua bench:
    bench --site <site> run-tests --app alumglass \
        --module alumglass.tests.test_accessory_cross_row_known_fields
"""
import importlib.util
import json
import os
import sys
import types
import unittest

_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_ACCESSORY_SET_PY = (
    "alumglass/al_bom_engine/doctype/al_accessory_set/al_accessory_set.py")
_ACCESSORY_SET_JSON = (
    "alumglass/al_bom_engine/doctype/al_accessory_set/al_accessory_set.json")
_ACCESSORY_ITEM_JSON = (
    "alumglass/al_bom_engine/doctype/al_accessory_item/al_accessory_item.json")

_USED_MODULES = (
    "frappe",
    "frappe.model",
    "frappe.model.document",
    "alumglass",
    "alumglass.al_bom_engine",
    "alumglass.al_bom_engine.doctype",
    "alumglass.al_bom_engine.doctype.al_accessory_set",
    "alumglass.al_bom_engine.doctype.al_accessory_set.al_accessory_set",
)


def _load_json(rel_path):
    with open(os.path.join(_REPO_ROOT, rel_path), encoding="utf-8") as handle:
        return json.load(handle)


class _LoadWithStubs:
    """Nạp `al_accessory_set.py` thật, chỉ stub `frappe` (thu throw/msgprint)."""

    def __init__(self):
        self._saved = {}
        self.throws = []
        self.msgprints = []

    def __enter__(self):
        self._saved = {name: sys.modules.get(name) for name in _USED_MODULES}

        frappe = types.ModuleType("frappe")
        frappe.__path__ = []
        outer = self

        def _throw(*args, **kwargs):
            outer.throws.append((args, kwargs))
            raise RuntimeError(args[0] if args else "frappe.throw")

        def _msgprint(*args, **kwargs):
            outer.msgprints.append((args, kwargs))

        frappe.throw = _throw
        frappe.msgprint = _msgprint
        frappe.log_error = lambda *a, **k: None

        model = types.ModuleType("frappe.model")
        model.__path__ = []
        document = types.ModuleType("frappe.model.document")

        class _Document:
            pass

        document.Document = _Document
        model.document = document
        frappe.model = model
        for name, mod in (("frappe", frappe), ("frappe.model", model),
                          ("frappe.model.document", document)):
            sys.modules[name] = mod

        for name in ("alumglass", "alumglass.al_bom_engine",
                     "alumglass.al_bom_engine.doctype",
                     "alumglass.al_bom_engine.doctype.al_accessory_set"):
            pkg = types.ModuleType(name)
            pkg.__path__ = []
            sys.modules[name] = pkg

        spec = importlib.util.spec_from_file_location(
            "alumglass.al_bom_engine.doctype.al_accessory_set.al_accessory_set",
            os.path.join(_REPO_ROOT, _ACCESSORY_SET_PY))
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module
        spec.loader.exec_module(module)
        self.accessory = module
        return self

    def __exit__(self, *exc):
        for name, old in self._saved.items():
            if old is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = old
        return False


class _Row(dict):
    """Dòng phụ kiện giả — đủ các field liên quan để thử validate."""

    def __getattr__(self, key):
        try:
            return self[key]
        except KeyError:
            return ""


class TestAccessorySetNoValidation(unittest.TestCase):
    """`AL Accessory Set.validate` không kiểm tra, không chặn, không cảnh báo."""

    def setUp(self):
        self._ctx = _LoadWithStubs().__enter__()
        self.mod = self._ctx.accessory

    def tearDown(self):
        self._ctx.__exit__(None, None, None)

    def _doc(self, rows):
        doc = self.mod.ALAccessorySet()
        doc.name = "ACC-TEST"
        doc.variable_set = ""
        doc.items = rows
        return doc

    def test_validate_khong_throw_khong_canh_bao_khi_thieu_cau_hinh(self):
        """Cấu hình lựa chọn thiếu/sai, slug trùng, công thức lỗi, mã quy tắc
        tắt — lưu vẫn im lặng (không throw, không msgprint)."""
        doc = self._doc([
            _Row(idx=1, slug="trung", item_code="MSC28/II",
                 selection_group="loai_khoa", selection_value=""),
            _Row(idx=2, slug="trung", item_code="MSC28/I",
                 selection_group="khong_ton_tai", selection_value="A"),
            _Row(idx=3, slug="ban_le", item_code="T-MJ06",
                 selection_group="loai_ban_le", selection_value="Bản lề 3D",
                 qty_formula="lookup_rule('RULE-TAT', H_mm) * bien_chua_khai"),
        ])
        doc.validate()
        self.assertEqual(self._ctx.throws, [])
        self.assertEqual(self._ctx.msgprints, [])

    def test_validate_rong_khong_throw_khong_canh_bao(self):
        doc = self._doc([])
        doc.validate()
        self.assertEqual(self._ctx.throws, [])
        self.assertEqual(self._ctx.msgprints, [])

    def test_khong_con_cac_ham_kiem_tra_cu(self):
        """Các hàm chặn/cảnh báo cũ đã bỏ hẳn khỏi controller."""
        for name in (
            "_validate_selection_columns",
            "_warn_selection_configuration",
            "_validate_item_formulas",
            "_warn_lookup_rule_codes",
        ):
            self.assertFalse(
                hasattr(self.mod.ALAccessorySet, name),
                "vẫn còn hàm kiểm tra cũ: %s" % name)


class TestAccessorySchema(unittest.TestCase):
    """Metadata `AL Accessory Item` / `AL Accessory Set`."""

    def test_is_required_tren_al_accessory_item(self):
        doctype = _load_json(_ACCESSORY_ITEM_JSON)
        fields = {f.get("fieldname"): f for f in doctype.get("fields") or []}
        self.assertIn("is_required", fields, "thiếu field is_required")
        field = fields["is_required"]
        self.assertEqual(field.get("fieldtype"), "Check")
        self.assertEqual(str(field.get("default")), "0")
        self.assertEqual(int(field.get("in_list_view") or 0), 1,
                         "cờ bắt buộc phải tick được ngay trong lưới")
        self.assertEqual(field.get("label"), "Bắt buộc")
        self.assertIn("is_required", doctype.get("field_order") or [])

    def test_al_accessory_set_items_tro_al_accessory_item(self):
        doctype = _load_json(_ACCESSORY_SET_JSON)
        fields = {f.get("fieldname"): f for f in doctype.get("fields") or []}
        self.assertEqual(fields["items"].get("fieldtype"), "Table")
        self.assertEqual(fields["items"].get("options"), "AL Accessory Item")


if __name__ == "__main__":
    unittest.main(verbosity=2)
