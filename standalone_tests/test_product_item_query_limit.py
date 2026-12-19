"""Test THUẦN cho `alumglass.api.product_item_query` (2026-12-19).

Kiểm lỗi UX1 🟢3: bộ lọc `txt` phải nằm TRONG câu SQL (trước LIMIT). Nếu
lọc ở Python sau `get_all(limit_page_length=page_len)` thì danh mục sản phẩm
vượt giới hạn sẽ không tìm thấy mã/tên nằm ngoài trang đầu.

Chạy:
    python3 standalone_tests/test_product_item_query_limit.py
"""
import os
import sys
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)


def _load_api_with_stub():
    """Nạp `alumglass.api` với stub `frappe` tối thiểu."""
    frappe = types.ModuleType("frappe")
    frappe.__path__ = []
    frappe._ = lambda text: text
    frappe.whitelist = lambda *a, **k: (
        a[0] if a and callable(a[0]) else (lambda fn: fn))
    frappe.validate_and_sanitize_search_inputs = frappe.whitelist
    frappe.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True)
    frappe.db = types.SimpleNamespace(
        exists=lambda doctype, name, *a, **k: None)
    frappe.get_cached_doc = lambda doctype, name: None
    frappe.get_all = lambda doctype, *a, **k: []
    sys.modules["frappe"] = frappe
    import alumglass.api as api
    return api


def test_product_item_query_loc_txt_truoc_limit():
    """page_len = 1 nhưng gõ mã/tên nằm ngoài trang đầu vẫn phải thấy."""
    api = _load_api_with_stub()
    captured = {}
    rows = [
        {"name": "CDMQ-1C", "item_name": "Cửa đi mở quay 1 cánh"},
        {"name": "CDMQ-2C + FIX",
         "item_name": "Cửa đi mở quay 2 cánh + Vách kính cố định"},
        {"name": "CST-1C", "item_name": "Cửa sổ trượt 1 cánh"},
    ]

    def _fake_get_all(doctype, *args, **kwargs):
        if doctype == "Item Group":
            return []
        if doctype == "Item":
            captured.update(kwargs)
            matched = list(rows)
            or_filters = kwargs.get("or_filters") or []
            if or_filters:
                needle = str(or_filters[0][2]).strip("%").lower()
                matched = [
                    row for row in matched
                    if needle in row["name"].lower()
                    or needle in row["item_name"].lower()
                ]
            start = int(kwargs.get("limit_start") or 0)
            page_len = int(kwargs.get("limit_page_length") or 20)
            return matched[start:start + page_len]
        return []

    api.frappe.db.exists = lambda doctype, name, *a, **k: (
        "SAN_PHAM" if (doctype, name) == ("Item Group", "SAN_PHAM")
        else None)
    api.frappe.get_cached_doc = lambda doctype, name: types.SimpleNamespace(
        lft=1, rgt=10)
    api.frappe.get_all = _fake_get_all

    by_code = api.product_item_query(
        "Item", "FIX", "name", 0, 1, {}, False)
    assert by_code == [(
        "CDMQ-2C + FIX",
        "Cửa đi mở quay 2 cánh + Vách kính cố định",
    )], by_code
    assert captured.get("or_filters"), captured
    assert captured.get("limit_page_length") == 1, captured

    by_name = api.product_item_query(
        "Item", "Cửa sổ trượt", "name", 0, 1, {}, True)
    assert [row["name"] for row in by_name] == ["CST-1C"], by_name


def _main():
    test_product_item_query_loc_txt_truoc_limit()
    print("  PASS  product_item_query lọc txt trước LIMIT")


if __name__ == "__main__":
    _main()
