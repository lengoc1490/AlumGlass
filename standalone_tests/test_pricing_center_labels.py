"""Test thuần Python cho `alumglass/api/pricing_center.py`.

Phủ hai việc:
  1. Bộ nhãn kiểu dữ liệu của biến dùng CHUNG với lõi dialog
     (`quotation_dialog_core.js`): nhận đủ nhãn chuẩn ("Chữ", "Số lẻ",
     "Số nguyên", "Danh sách chọn", "Liên kết", "Có/Không", "Tiền tệ",
     "Phần trăm"), nhãn cũ của màn Thư viện biến ("Số thập phân",
     "Chọn danh sách", "Liên kết bảng dữ liệu", "Tiền", "Đúng/Sai"),
     bản không dấu và mã nội bộ Data/Float/Int/Select/Link/Check/Currency/Percent.
  2. `get_color_names` trả tên màu đọc được và bỏ mã không tra được.

CÁCH CHẠY (không cần site):
    python3 standalone_tests/test_pricing_center_labels.py
"""

import importlib.util
import os
import sys
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
_MODULE_PATH = os.path.join(_REPO_ROOT, "alumglass", "api", "pricing_center.py")

_LABEL_CASES = [
    # Nhãn chuẩn
    ("Chữ", "Data"),
    ("Số lẻ", "Float"),
    ("Số nguyên", "Int"),
    ("Danh sách chọn", "Select"),
    ("Liên kết", "Link"),
    ("Có/Không", "Check"),
    ("Tiền tệ", "Currency"),
    ("Phần trăm", "Percent"),
    # Nhãn cũ
    ("Số thập phân", "Float"),
    ("Chọn danh sách", "Select"),
    ("Liên kết bảng dữ liệu", "Link"),
    ("Tiền", "Currency"),
    ("Đúng/Sai", "Check"),
    # Bản không dấu
    ("Chu", "Data"),
    ("So le", "Float"),
    ("So nguyen", "Int"),
    ("Danh sach chon", "Select"),
    ("Lien ket", "Link"),
    ("Co/Khong", "Check"),
    ("Tien te", "Currency"),
    ("Phan tram", "Percent"),
    ("So thap phan", "Float"),
    ("Chon danh sach", "Select"),
    ("Lien ket bang du lieu", "Link"),
    ("Tien", "Currency"),
    ("Dung/Sai", "Check"),
    # Mã nội bộ
    ("Data", "Data"),
    ("Float", "Float"),
    ("Int", "Int"),
    ("Select", "Select"),
    ("Link", "Link"),
    ("Check", "Check"),
    ("Currency", "Currency"),
    ("Percent", "Percent"),
]


def _load_module():
    """Nạp pricing_center.py với stub `frappe` tối thiểu (không cần site)."""
    frappe_mod = types.ModuleType("frappe")

    class ValidationError(Exception):
        pass

    class PermissionError(Exception):
        pass

    def _throw(message, *args, **kwargs):
        raise ValidationError(message)

    frappe_mod.ValidationError = ValidationError
    frappe_mod.PermissionError = PermissionError
    frappe_mod.throw = _throw
    frappe_mod.whitelist = lambda *a, **k: (a[0] if a and callable(a[0]) else (lambda fn: fn))
    frappe_mod._ = lambda text: text
    frappe_mod.has_permission = lambda *a, **k: True
    frappe_mod.get_all = lambda *a, **k: []
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True)

    utils_mod = types.ModuleType("frappe.utils")
    utils_mod.cint = lambda value=0: int(value or 0)
    utils_mod.escape_html = lambda value: str(value or "")
    utils_mod.flt = lambda value=0, precision=None: float(value or 0)
    utils_mod.getdate = lambda value: value
    utils_mod.today = lambda: "2026-12-15"

    saved = {name: sys.modules.get(name) for name in ("frappe", "frappe.utils")}
    sys.modules["frappe"] = frappe_mod
    sys.modules["frappe.utils"] = utils_mod
    try:
        spec = importlib.util.spec_from_file_location(
            "alumglass_pricing_center_under_test", _MODULE_PATH)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module, frappe_mod
    finally:
        for name, previous in saved.items():
            if previous is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = previous


def test_labels():
    module, _frappe = _load_module()
    for label, expected in _LABEL_CASES:
        actual = module._normalize_var_type(label)
        assert actual == expected, "%r → %r (mong đợi %r)" % (label, actual, expected)
    assert module._normalize_var_type("Không rõ") is None
    # Nhãn chuẩn dùng cho file Excel/hướng dẫn đúng bộ chuẩn
    assert "Chữ" in module._VAR_TYPE_LABELS_TEXT
    assert "Số lẻ" in module._VAR_TYPE_LABELS_TEXT
    assert "Có/Không" in module._VAR_TYPE_LABELS_TEXT
    assert "Số thập phân" not in module._VAR_TYPE_LABELS_TEXT
    print("ok - nhãn kiểu dữ liệu: %d biến thể" % len(_LABEL_CASES))


def test_get_color_names():
    module, _frappe = _load_module()

    class _Meta:
        @staticmethod
        def has_field(fieldname):
            return fieldname == "color_name"

    def _get_all(doctype, filters=None, fields=None, limit_page_length=0):
        assert doctype == "AL Color Standard"
        wanted = (filters or {}).get("name", ["in", []])[1]
        rows = [
            {"name": "WHITE", "color_name": "Trắng"},
            {"name": "DARK", "color_name": "Đen"},
            {"name": "GRAY", "color_name": ""},
        ]
        return [row for row in rows if row["name"] in wanted]

    module.frappe.get_meta = lambda doctype: _Meta()
    module.frappe.get_all = _get_all
    got = module.get_color_names('["WHITE", "DARK", "GRAY", "MISSING"]')
    assert got == {"WHITE": "Trắng", "DARK": "Đen"}, got
    assert module.get_color_names("[]") == {}
    print("ok - get_color_names trả tên màu, bỏ mã thiếu tên/không tồn tại")


def _main():
    test_labels()
    test_get_color_names()
    print("PASS: 2/2")


if __name__ == "__main__":
    _main()
