# -*- coding: utf-8 -*-
"""Test cho đợt sửa 26/12/2026: ép kiểu số biến BOM + ĐVT dòng/sản phẩm.

Yêu cầu Owner 2026-12-26 (mục 2–3, 5–6):
  · B1 ép chuỗi số về số cho biến khai Float/Int/Currency/Percent; không đụng
    Select/Link/Data/Check, khoá kỹ thuật `_...`, dict hay chuỗi không phải số.
  · Công thức mẫu Cánh đứng / Kính trên / Gioăng chạy được khi biến là chuỗi số,
    không lỗi và không ghép chuỗi.
  · ĐVT dòng ưu tiên: `uom` trên dòng → `output_unit` của phương pháp tính →
    `Item.stock_uom`; phụ kiện cũng theo đúng thứ tự đó.
  · `resolve_line_uom`: nhôm = Kg, kính = m2, VTP/phụ kiện theo Item/phương
    pháp tính; mặc định Nos.
  · Patch `ensure_product_uom_20261226`: tạo UOM Bộ (idempotent), điền uom cho
    AL BOM / AL Accessory Set / AL Bom Item / AL Accessory Item còn trống,
    không ghi đè giá trị người dùng đã khai.

CÁCH CHẠY:
    PYTHONPATH=/home/nxc/myfrappe/apps /home/nxc/myfrappe/env/bin/python \\
        standalone_tests/test_b1_numeric_vars_and_line_uom.py
"""

import json
import os
import sys
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
for _path in (_HERE, _REPO_ROOT):
    if _path not in sys.path:
        sys.path.insert(0, _path)

import test_phase_b_fbmax as base  # noqa: E402  (cài stub frappe)

STUB = base._STUB
BomOrchestrator = base.BomOrchestrator


def test_coerce_numeric_var_values_only_declared_numeric_strings():
    from alumglass.engine.bom_orchestrator import coerce_numeric_var_values

    types_map = {
        "W_mm": "Float", "H_mm": "Float", "n_panel": "Int",
        "pct": "Percent", "gia": "Currency", "loai_khoa": "Select",
        "ma_mau": "Link", "ghi_chu": "Data", "co": "Check",
        "ten_dang_so": "Data", "_profile_system": "Float",
    }
    values = {
        "W_mm": "1200", "H_mm": " 2.400,5 ", "n_panel": "2",
        "pct": "8", "gia": "1.200,5", "loai_khoa": "Khóa đơn điểm",
        "ma_mau": "WHITE", "ghi_chu": "Không phải số",
        "co": "1", "ten_dang_so": "123",
        "_profile_system": "PS-1", "khong_khai": "99",
        "glass_master_map": {"kinh_tren": "GM-01"},
        "extra_vars": {"W_mm": "1200"},
        "san_bool": True, "san_so": 5,
    }
    out = coerce_numeric_var_values(values, types_map)
    assert out is values
    assert values["W_mm"] == 1200.0 and isinstance(values["W_mm"], float)
    assert values["H_mm"] == 2400.5 and isinstance(values["H_mm"], float)
    assert values["n_panel"] == 2 and isinstance(values["n_panel"], int)
    assert values["pct"] == 8.0 and values["gia"] == 1200.5
    # Select/Link/Data/Check, Data dạng số, khoá kỹ thuật, dict giữ nguyên.
    assert values["loai_khoa"] == "Khóa đơn điểm"
    assert values["ma_mau"] == "WHITE"
    assert values["ghi_chu"] == "Không phải số"
    assert values["co"] == "1"
    assert values["ten_dang_so"] == "123"
    assert values["_profile_system"] == "PS-1"
    assert values["khong_khai"] == "99"
    assert values["glass_master_map"] == {"kinh_tren": "GM-01"}
    assert values["extra_vars"] == {"W_mm": "1200"}
    assert values["san_bool"] is True and values["san_so"] == 5

    # Chuỗi không phải số, NaN/Inf, rỗng ⇒ giữ nguyên an toàn.
    vn = {
        "W_mm": "1.200", "H_mm": "1.200,5", "n_panel": "1.200",
        "pct": "1,5", "gia": "1.5",
    }
    coerce_numeric_var_values(vn, types_map)
    assert vn["W_mm"] == 1200.0 and isinstance(vn["W_mm"], float), vn
    assert vn["H_mm"] == 1200.5, vn
    assert vn["n_panel"] == 1200 and isinstance(vn["n_panel"], int), vn
    assert vn["pct"] == 1.5 and vn["gia"] == 1.5, vn
    more = {"W_mm": "1.200.000", "H_mm": "1234.567"}
    coerce_numeric_var_values(more, types_map)
    assert more["W_mm"] == 1200000.0, more
    assert abs(more["H_mm"] - 1234.567) < 1e-9, more

    bad = {"W_mm": "abc", "H_mm": "NaN", "n_panel": "12abc", "pct": ""}
    coerce_numeric_var_values(bad, types_map)
    assert bad == {"W_mm": "abc", "H_mm": "NaN", "n_panel": "12abc", "pct": ""}
    assert coerce_numeric_var_values([1], types_map) == [1]


def _string_vars_setup():
    orch = base._prepare_orchestrator(extra={})
    items = [
        {
            "slug": "canh_dung", "line_name": "Cánh đứng",
            "item_code": "NHOM-01", "price_base_item": "",
            "default_glass_master": "", "item_selection_mode": "Fixed",
            "category": "VL_NHOM", "cost_bucket": "VL_NHOM",
            "calc_pattern": "LENGTH_ONLY",
            "width": "(H_mm - TransomHeight_mm) - OFFSET_FRAME",
            "height": "0", "qty": "2", "show_condition": "",
            "item_condition_formula": "", "rule_input_expr": "",
            "uom": "Kg",
        },
        {
            "slug": "kinh_tren", "line_name": "Kính cố định trên",
            "item_code": "KINH-01", "price_base_item": "",
            "default_glass_master": "GM-01", "item_selection_mode": "Fixed",
            "category": "VL_KINH", "cost_bucket": "VL_KINH",
            "calc_pattern": "AREA",
            "width": "W_mm - 2*OFFSET_FIXED",
            "height": "TransomHeight_mm - OFFSET_FIXED",
            "qty": "1", "show_condition": "",
            "item_condition_formula": "", "rule_input_expr": "",
            "uom": "",
        },
        {
            "slug": "gioang", "line_name": "Gioăng",
            "item_code": "GIO-01", "price_base_item": "",
            "default_glass_master": "", "item_selection_mode": "Fixed",
            "category": "VL_VTP", "cost_bucket": "VL_VTP",
            "calc_pattern": "LENGTH_ONLY",
            "width": "items.canh_dung.width + items.kinh_tren.width + items.kinh_tren.height",
            "height": "0", "qty": "1", "show_condition": "",
            "item_condition_formula": "", "rule_input_expr": "",
            "uom": "",
        },
        {
            "slug": "vit", "line_name": "Vít",
            "item_code": "VIT-01", "price_base_item": "",
            "default_glass_master": "", "item_selection_mode": "Fixed",
            "category": "VL_VTP", "cost_bucket": "VL_VTP",
            "calc_pattern": "COUNT", "width": "0", "height": "0",
            "qty": "4", "show_condition": "",
            "item_condition_formula": "", "rule_input_expr": "",
            "uom": "",
        },
    ]
    STUB.set_doc("AL BOM Version", "ALBOMV-1", {
        "bom": "BOM-1",
        "bom_set_snapshot": json.dumps({"items": items}),
        "cost_template_snapshot": json.dumps({"items": []}),
    })
    STUB.set_doc("Quotation Item", "QI-0001", {
        "al_bom": "BOM-1", "al_bom_version": "ALBOMV-1", "parent": "QTN-1",
        "al_bom_vars": json.dumps({
            "W_mm": "1200",
            "H_mm": "2200",
            "loai_kinh": "Low-E",
            "ghi_chu": "123",
            "_foo": "100",
            "glass_master_map": {"kinh_tren": "GM-01"},
            "extra_vars": {"TransomHeight_mm": "600"},
        }, ensure_ascii=False),
    })
    lib = list(STUB.get_all_rows.get("AL Variable Library", []))
    lib.extend([
        {"var_name": "W_mm", "var_label": "Chiều rộng", "var_type": "Float",
         "source_doctype": "", "source_field": "", "default_value": "",
         "is_system": 0, "description": ""},
        {"var_name": "H_mm", "var_label": "Chiều cao", "var_type": "Float",
         "source_doctype": "", "source_field": "", "default_value": "",
         "is_system": 0, "description": ""},
        {"var_name": "TransomHeight_mm", "var_label": "Chiều cao đố",
         "var_type": "Float", "source_doctype": "", "source_field": "",
         "default_value": "", "is_system": 0, "description": ""},
        {"var_name": "loai_kinh", "var_label": "Loại kính", "var_type": "Select",
         "source_doctype": "", "source_field": "", "default_value": "",
         "is_system": 0, "description": ""},
        {"var_name": "ghi_chu", "var_label": "Ghi chú", "var_type": "Data",
         "source_doctype": "", "source_field": "", "default_value": "",
         "is_system": 0, "description": ""},
        {"var_name": "_foo", "var_label": "Kỹ thuật", "var_type": "Float",
         "source_doctype": "", "source_field": "", "default_value": "",
         "is_system": 0, "description": ""},
    ])
    STUB.set_get_all("AL Variable Library", lib)
    STUB.set_get_all("AL Material Category", [
        {"name": "VL_KINH"}, {"name": "VL_NHOM"}, {"name": "VL_VTP"},
    ])
    STUB.set_get_all("Item", [
        {"name": "KINH-01", "weight_per_unit": 15.0, "stock_uom": "m2",
         "item_name": "Kính"},
        {"name": "NHOM-01", "weight_per_unit": 1.2, "stock_uom": "Cây",
         "item_name": "Nhôm"},
        {"name": "GIO-01", "weight_per_unit": 0.5, "stock_uom": "m",
         "item_name": "Gioăng"},
        {"name": "VIT-01", "weight_per_unit": 0.0, "stock_uom": "Cái",
         "item_name": "Vít"},
    ])
    STUB.set_get_all("Item Price", [
        {"name": "IP-1", "item_code": "KINH-01",
         "price_list_rate": 300000, "price_list": "Standard Selling"},
        {"name": "IP-2", "item_code": "NHOM-01",
         "price_list_rate": 120000, "price_list": "Standard Selling"},
        {"name": "IP-3", "item_code": "GIO-01",
         "price_list_rate": 30000, "price_list": "Standard Selling"},
        {"name": "IP-4", "item_code": "VIT-01",
         "price_list_rate": 5000, "price_list": "Standard Selling"},
    ])
    STUB.set_get_all("AL Quantity Calc Method", [
        {"name": "AREA", "output_unit": "m²", "calc_pattern_name": "Diện tích"},
        {"name": "LENGTH_ONLY", "output_unit": "m",
         "calc_pattern_name": "Chiều dài"},
    ])
    STUB.calc_fn["COUNT"] = "lambda w,h,tlr,**kw: 1"
    return orch


def test_engine_string_numeric_vars_fix_canh_dung_kinh_tren_gioang():
    orch = _string_vars_setup()
    orch.b0_version_pinning()
    orch.b1_gather_inputs()
    # Biến numeric khai trong thư viện đã thành số; biến khác giữ nguyên.
    assert orch.inputs["W_mm"] == 1200.0
    assert orch.inputs["H_mm"] == 2200.0
    assert orch.inputs["TransomHeight_mm"] == 600.0
    assert orch.inputs["loai_kinh"] == "Low-E"
    assert orch.inputs["ghi_chu"] == "123"
    assert orch.inputs["_foo"] == "100"
    assert orch.inputs["glass_master_map"] == {"kinh_tren": "GM-01"}

    orch.b2_prefetch_master_data()
    orch.b3_build_formulas()
    orch.b4_calculate_bom_items()
    by_slug = {r["slug"]: r for r in orch.bom_result}
    # Cánh đứng: (2200 - 600) - 20 = 1580 mm; 2 thanh ⇒ 3,16 m.
    canh = by_slug["canh_dung"]
    assert abs(canh["width"] - 1580) < 1e-9, canh
    assert abs(canh["total_qty"] - 3.16) < 1e-9, canh
    assert abs(canh["line_total"] - 379200) < 1e-6, canh
    assert canh["unit"] == "Kg", "uom dòng thắng output_unit/Item.stock_uom: %r" % canh["unit"]
    # Kính trên: (1200 - 2*5) x (600 - 5) = 1190 x 595 mm.
    kinh = by_slug["kinh_tren"]
    assert abs(kinh["width"] - 1190) < 1e-9, kinh
    assert abs(kinh["height"] - 595) < 1e-9, kinh
    assert abs(kinh["total_qty"] - 0.70805) < 1e-9, kinh
    assert kinh["unit"] == "m²", "dòng trống uom ⇒ output_unit của phương pháp tính: %r" % kinh["unit"]
    # Gioăng: cộng chiều dài 3 dòng (1580 + 1190 + 595 = 3365 mm), KHÔNG ghép chuỗi.
    gioang = by_slug["gioang"]
    assert abs(gioang["width"] - 3365) < 1e-9, gioang
    assert abs(gioang["total_qty"] - 3.365) < 1e-9, gioang
    assert abs(gioang["line_total"] - 100950) < 1e-6, gioang
    # Vít: phương pháp COUNT không có output_unit ⇒ lùi về Item.stock_uom.
    assert by_slug["vit"]["unit"] == "Cái", by_slug["vit"]
    real_errors = {k: v for k, v in orch.bom_engine_errors.items()
                   if k != "formula_fields_fallback_registry"}
    assert not real_errors, real_errors


def test_engine_accessory_line_uom_priority():
    orch = base._prepare_with_accessories({"H_mm": 2600, "n_panel": 2})
    STUB.set_doc("AL Accessory Set", "ACC-1", {
        "set_code": "ACC-1",
        "items": [
            {"slug": "tay_nam", "item_code": "PK-01", "qty": 1,
             "qty_formula": "", "uom": "Bộ"},
            {"slug": "ban_le", "item_code": "PK-02", "qty": 0,
             "qty_formula": "lookup_rule('RULE-BANLE-QTY', H_mm) * n_panel"},
        ],
    })
    STUB.set_get_all("Item", [
        {"name": "KINH-01", "weight_per_unit": 15.0, "stock_uom": "m2"},
        {"name": "NHOM-01", "weight_per_unit": 1.2, "stock_uom": "m"},
        {"name": "PK-01", "weight_per_unit": 0.0, "stock_uom": "Nos"},
        {"name": "PK-02", "weight_per_unit": 0.0, "stock_uom": "Nos"},
    ])
    STUB.set_get_all("AL Quantity Calc Method", [
        {"name": "COUNT", "output_unit": "Cái", "calc_pattern_name": "Đếm"},
        {"name": "AREA", "output_unit": "m²", "calc_pattern_name": "Diện tích"},
        {"name": "LENGTH_ONLY", "output_unit": "m", "calc_pattern_name": "Dài"},
    ])
    orch.b0_version_pinning()
    orch.b1_gather_inputs()
    orch.b2_prefetch_master_data()
    orch.b3_build_formulas()
    orch.b4_calculate_bom_items()
    by_slug = {r["slug"]: r for r in orch.bom_result}
    assert by_slug["tay_nam"]["unit"] == "Bộ", by_slug["tay_nam"]
    assert by_slug["ban_le"]["unit"] == "Cái", by_slug["ban_le"]


def test_resolve_line_uom_rules_and_patch_fill_defaults():
    from alumglass.setup import product_uom
    from alumglass.patches.v1_0 import ensure_product_uom_20261226 as patch

    base._reset_stub()
    STUB.set_doc("Item", "I-NOS", {"stock_uom": "Nos"})
    STUB.set_doc("Item", "I-EMPTY", {"stock_uom": ""})
    STUB.set_doc("AL Quantity Calc Method", "P-M", {"output_unit": "m"})
    # Patch điền `uom` đọc trước theo lô bằng get_all ⇒ fixture cần cả bảng get_all.
    STUB.set_get_all("Item", [
        {"name": "I-NOS", "stock_uom": "Nos"},
        {"name": "I-EMPTY", "stock_uom": ""},
    ])
    STUB.set_get_all("AL Quantity Calc Method", [
        {"name": "P-M", "output_unit": "m"},
    ])
    STUB.set_get_all("UOM", [
        {"name": name} for name in ("Bộ", "Kg", "m2", "m", "Nos")
    ])
    assert product_uom.resolve_line_uom("NHOM", "I-NOS", "P-M") == "Kg"
    assert product_uom.resolve_line_uom("KINH", "I-NOS", "P-M") == "m2"
    # Thứ tự: phương pháp tính (output_unit) trước Item.stock_uom.
    assert product_uom.resolve_line_uom("VTP", "I-NOS", "P-M") == "m"
    assert product_uom.resolve_line_uom("VTP", "I-NOS", "") == "Nos"
    assert product_uom.resolve_line_uom("", "I-EMPTY", "P-M", default="X") == "m"
    assert product_uom.resolve_line_uom("", "", "", default="") == "Nos"

    # Patch: tạo UOM Bộ + điền các ô uom còn trống, không ghi đè giá trị đã khai.
    STUB.set_get_all("AL BOM", [
        {"name": "BOM-A", "uom": ""},
        {"name": "BOM-B", "uom": "Cái"},
    ])
    STUB.set_get_all("AL Accessory Set", [{"name": "ACC-A", "uom": ""}])
    STUB.set_get_all("AL Bom Item", [
        {"name": "BI-1", "category": "NHOM", "item_code": "I-NOS",
         "calc_pattern": "P-M", "uom": ""},
        {"name": "BI-2", "category": "KINH", "item_code": "I-NOS",
         "calc_pattern": "P-M", "uom": ""},
        {"name": "BI-3", "category": "VTP", "item_code": "I-EMPTY",
         "calc_pattern": "P-M", "uom": ""},
        {"name": "BI-4", "category": "VTP", "item_code": "I-NOS",
         "calc_pattern": "P-M", "uom": "Đã khai"},
    ])
    STUB.set_get_all("AL Accessory Item", [
        {"name": "AI-1", "item_code": "I-NOS", "calc_pattern": "P-M", "uom": ""},
        {"name": "AI-2", "item_code": "I-EMPTY", "calc_pattern": "P-M", "uom": ""},
    ])
    old_meta = STUB.get_meta
    old_get_doc = STUB.get_doc
    old_get_all = STUB.get_all
    old_set_value = STUB.db.set_value
    calls = []
    created = []

    def _meta(doctype):
        return types.SimpleNamespace(
            has_field=lambda f: f in ("uom", "calc_pattern"))

    def _get_doc(*args, **kwargs):
        if len(args) == 1 and isinstance(args[0], dict):
            values = dict(args[0])
            created.append(values)
            doc = types.SimpleNamespace(**values)
            def _insert(ignore_permissions=False):
                STUB.set_doc("UOM", values.get("uom_name"), values)
                return doc
            doc.insert = _insert
            return doc
        return old_get_doc(*args, **kwargs)

    def _set_value(doctype, name, field, value=None, **kwargs):
        calls.append((doctype, name, field, value))
        for row in STUB.get_all_rows.get(doctype, []):
            if row.get("name") == name:
                row[field] = value

    def _get_all(doctype, filters=None, fields=None, order_by=None, limit=None,
                 pluck=None, limit_page_length=0, **kwargs):
        return old_get_all(doctype, filters=filters, fields=fields,
                           order_by=order_by, limit=limit, pluck=pluck)

    STUB.get_meta = _meta
    STUB.get_doc = _get_doc
    STUB.get_all = _get_all
    STUB.db.set_value = _set_value
    try:
        stats = patch.sync_product_uom_defaults()
        stats2 = patch.sync_product_uom_defaults()
    finally:
        STUB.get_meta = old_meta
        STUB.get_doc = old_get_doc
        STUB.get_all = old_get_all
        STUB.db.set_value = old_set_value
    assert stats["uom_created"] is True and stats2["uom_created"] is False
    assert stats["al_bom"] == ["BOM-A"] and stats2["al_bom"] == []
    assert stats["al_accessory_set"] == ["ACC-A"]
    assert stats["al_bom_item"] == ["BI-1", "BI-2", "BI-3"]
    assert stats["al_accessory_item"] == ["AI-1", "AI-2"]
    assert stats2["al_bom_item"] == [] and stats2["al_accessory_item"] == []
    values = {(dt, name): val for dt, name, _f, val in calls}
    assert values[("AL BOM", "BOM-A")] == "Bộ"
    assert values[("AL Accessory Set", "ACC-A")] == "Bộ"
    assert values[("AL Bom Item", "BI-1")] == "Kg", (values, stats)
    assert values[("AL Bom Item", "BI-2")] == "m2"
    assert values[("AL Bom Item", "BI-3")] == "m"  # Item trống ⇒ output_unit
    assert ("AL Bom Item", "BI-4") not in values, "không ghi đè uom đã khai"
    # Phương pháp tính (output_unit) đứng trước Item.stock_uom ⇒ P-M ra "m".
    assert values[("AL Accessory Item", "AI-1")] == "m"
    assert values[("AL Accessory Item", "AI-2")] == "m"


def main():
    tests = [
        test_coerce_numeric_var_values_only_declared_numeric_strings,
        test_engine_string_numeric_vars_fix_canh_dung_kinh_tren_gioang,
        test_engine_accessory_line_uom_priority,
        test_resolve_line_uom_rules_and_patch_fill_defaults,
    ]
    for test in tests:
        test()
        print("ok - " + test.__name__)
    print("PASS: %d/%d" % (len(tests), len(tests)))


if __name__ == "__main__":
    main()
