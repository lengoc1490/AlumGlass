"""Kiểm lọc cảnh báo `bien_chua_co_o_buoc` khi nạp Row Literals.

BỐI CẢNH (Owner báo lỗi thực tế — BOM-CDMQ-4C, 2026-12-22):
  Mở dialog tham số / tính BOM thấy 7 cảnh báo giả:
    · SL đơn vị / Tổng SL / Thành tiền (unit_qty/total_qty/line_total) — biến
      engine tự tính ở B4, metadata không khai nguồn;
    · Độ dày kính / Độ dày kính (tên cũ) / Loại kính / Khổ kính tối đa
      (total_thick_mm/glass_thick/glass_type/max_area_m2) — nguồn AL Glass
      Master, nhưng dòng nhôm/phụ kiện không có nguồn này.

Yêu cầu phủ:
  (1) BOM có cả dòng nhôm + dòng kính đã chọn kính, catalog đủ 7 biến
      trên ⇒ B2 không sinh cảnh báo `bien_chua_co_o_buoc`; dòng kính vẫn có
      giá trị kính; dòng nhôm không bị coi là "có nguồn AL Glass Master chưa
      sẵn sàng".
  (2) Dòng kính CHƯA chọn kính ⇒ không cảnh báo giả biến kính, nhưng resolver
      cho quy tắc ROW vẫn `found=False` (rule vẫn báo thiếu nguồn như cũ).
  (3) Cấu hình sai THẬT vẫn cảnh báo: nguồn có bản ghi nhưng thiếu field
      (`thieu_field:...`); link trỏ bản ghi nguồn không tồn tại
      (`khong_co_nguon:...` kèm link cụ thể).
  (4) ĐỐI CHỨNG ÂM: bỏ cơ chế lọc (luôn báo) ⇒ cảnh báo giả xuất hiện lại,
      chứng minh phép kiểm (1) không xanh giả.

CÁCH CHẠY (không cần site):
    PYTHONPATH=/home/nxc/myfrappe/apps/formula_builder:/home/nxc/myfrappe/apps:/home/nxc/myfrappe/apps/alumglass \\
        python3 standalone_tests/test_row_literal_warning_filter.py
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

import test_phase_b_fbmax as base  # (cài stub `frappe` khi import)

STUB = base._STUB
BomOrchestrator = base.BomOrchestrator


def _throw(*args, **kwargs):
    exc_type = kwargs.get("exc")
    for arg in args[1:]:
        if isinstance(arg, type) and issubclass(arg, BaseException):
            exc_type = arg
    raise (exc_type or STUB.ValidationError)(
        args[0] if args else "frappe.throw")


STUB.throw = _throw


# ═══════════════════════════════════════════════════════════════════
# Catalog Row Literals giống seed thật (7 biến gây cảnh báo giả + biến lõi)
# ═══════════════════════════════════════════════════════════════════
#: (var_name, var_label, var_type, group_label, sort_order,
#:  source_doctype, source_field)
_ROW_LITERALS = (
    ("weight_per_unit", "TL riêng (kg/m)", "Float", "Row Literals", 10,
     "Item", "weight_per_unit"),
    ("unit_price", "Đơn giá", "Float", "Row Literals", 20,
     "Item Price", "price_list_rate"),
    ("unit_qty", "SL đơn vị", "Float", "Row Literals", 30, "", ""),
    ("total_qty", "Tổng SL", "Float", "Row Literals", 40, "", ""),
    ("line_total", "Thành tiền", "Float", "Row Literals", 50, "", ""),
    ("total_thick_mm", "Độ dày kính", "Float", "Row Literals", 65,
     "AL Glass Master", "total_thick_mm"),
    ("glass_thick", "Độ dày kính (tên cũ)", "Float", "Row Literals", 70,
     "AL Glass Master", "total_thick_mm"),
    ("glass_type", "Loại kính", "Data", "Row Literals", 80,
     "AL Glass Master", "glass_type"),
    ("calc_pattern", "Pattern", "Data", "Row Literals", 90,
     "AL Bom Item", "calc_pattern"),
    ("max_area_m2", "Khổ kính tối đa (m²)", "Float", "Row Literals", 100,
     "AL Glass Master", "max_area_m2"),
)

#: 7 biến từng nổi cảnh báo giả trên BOM-CDMQ-4C.
_FALSE_WARNING_VARS = (
    "unit_qty", "total_qty", "line_total",
    "total_thick_mm", "glass_thick", "glass_type", "max_area_m2",
)


def _catalog_rows(extra=()):
    rows = [
        {
            "name": name, "var_name": name, "var_label": label,
            "var_type": var_type, "group_label": group,
            "usage": "Từng dòng", "sort_order": order,
            "source_doctype": doctype, "source_field": field,
            "is_active": 1,
        }
        for name, label, var_type, group, order, doctype, field
        in _ROW_LITERALS
    ]
    for row in extra:
        rows.append(dict(row))
    return rows


def _bom_items(row_extra=None):
    items = [
        {
            "slug": "kinh_tren", "line_name": "Kính trên",
            "item_code": "KINH-01", "price_base_item": "",
            "default_glass_master": "", "item_selection_mode": "Fixed",
            "category": "VL_KINH", "cost_bucket": "VL_KINH",
            "calc_pattern": "AREA", "width": "2000", "height": "1000",
            "qty": "2", "show_condition": "", "rule_input_expr": "",
            "rule_input_row": "",
        },
        {
            "slug": "nhom_tren", "line_name": "Nhôm trên",
            "item_code": "NHOM-01", "price_base_item": "",
            "default_glass_master": "", "item_selection_mode": "Fixed",
            "category": "VL_NHOM", "cost_bucket": "VL_NHOM",
            "calc_pattern": "LENGTH_ONLY", "width": "2500", "height": "0",
            "qty": "4", "show_condition": "", "rule_input_expr": "",
            "rule_input_row": "",
        },
        {
            "slug": "nep_tren", "line_name": "Nẹp trên", "item_code": "",
            "price_base_item": "", "default_glass_master": "",
            "item_selection_mode": "Rule", "item_rule": "RULE-THICK",
            "rule_input_row": "kinh_tren", "category": "VL_NHOM",
            "cost_bucket": "VL_NHOM", "calc_pattern": "LENGTH_ONLY",
            "width": "1000", "height": "0", "qty": "1",
            "show_condition": "", "rule_input_expr": "",
        },
    ]
    if row_extra:
        for item in items:
            if item["slug"] == row_extra.get("slug"):
                item.update(row_extra.get("values") or {})
    return items


def _run_b2(glass_map, catalog_extra=(), row_extra=None, glass_override=None):
    """Dựng BOM 2 loại dòng (kính + nhôm + rule) rồi chạy b0→b3."""
    base._reset_stub()
    st = STUB
    items = _bom_items(row_extra)
    st.set_doc("AL BOM Version", "ALBOMV-1", {
        "bom": "BOM-1",
        "bom_set_snapshot": json.dumps({"items": items}),
        "cost_template_snapshot": json.dumps({"items": []}),
    })
    st.set_doc("Quotation Item", "QI-0001", {
        "al_bom": "BOM-1", "al_bom_version": "ALBOMV-1", "parent": "QTN-1",
        "al_bom_vars": json.dumps({
            "extra_vars": {}, "glass_master_map": glass_map or {},
        }),
    })
    st.set_doc("Quotation", "QTN-1", {"docstatus": 0})
    st.set_doc("AL BOM", "BOM-1", {
        "bom_code": "BOM-1", "bom_name": "BOM 1",
        "current_version": "ALBOMV-1",
    })
    st.set_meta_fields("AL Bom Item", [
        types.SimpleNamespace(fieldname="category", fieldtype="Link",
                              options="AL Material Category"),
        types.SimpleNamespace(fieldname="item_code", fieldtype="Link",
                              options="Item"),
        types.SimpleNamespace(fieldname="default_glass_master",
                              fieldtype="Link", options="AL Glass Master"),
        types.SimpleNamespace(fieldname="custom_ref", fieldtype="Link",
                              options="AL Supplier"),
    ])
    st.set_meta_fields("AL Material Category", [
        types.SimpleNamespace(fieldname="requires_glass_master",
                              fieldtype="Check"),
        types.SimpleNamespace(fieldname="supplier_code", fieldtype="Data"),
    ])
    st.set_meta_fields("AL Glass Master", [
        types.SimpleNamespace(fieldname="total_thick_mm", fieldtype="Float"),
        types.SimpleNamespace(fieldname="glass_type", fieldtype="Data"),
        types.SimpleNamespace(fieldname="max_area_m2", fieldtype="Float"),
        types.SimpleNamespace(fieldname="glass_name", fieldtype="Data"),
    ])
    st.set_meta_fields("Item", [
        types.SimpleNamespace(fieldname="weight_per_unit", fieldtype="Float"),
        types.SimpleNamespace(fieldname="item_name", fieldtype="Data"),
    ])
    st.set_meta_fields("AL BOM", [])
    st.set_get_all("Item", [
        {"name": "KINH-01", "weight_per_unit": 15.0,
         "item_name": "Kính cường lực"},
        {"name": "NHOM-01", "weight_per_unit": 1.2, "item_name": "Nhôm"},
        {"name": "GM-A", "weight_per_unit": 20.0,
         "item_name": "Kính LowE 8 mm"},
        {"name": "NEP-8", "weight_per_unit": 0.2, "item_name": "Nẹp 8"},
    ])
    st.set_get_all("Item Price", [
        {"name": "IP-K", "item_code": "KINH-01",
         "price_list_rate": 300000, "price_list": "Standard Selling"},
        {"name": "IP-N", "item_code": "NHOM-01",
         "price_list_rate": 113000, "price_list": "Standard Selling"},
        {"name": "IP-GM", "item_code": "GM-A",
         "price_list_rate": 350000, "price_list": "Standard Selling"},
        {"name": "IP-NEP", "item_code": "NEP-8",
         "price_list_rate": 50000, "price_list": "Standard Selling"},
    ])
    glass_master = {
        "name": "GM-A", "glass_code": "GM-A",
        "glass_name": "Kính LowE 8 mm", "item_code": "GM-A",
        "total_thick_mm": 8, "glass_type": "LOWE", "max_area_m2": 6.6,
    }
    if glass_override:
        glass_master.update(glass_override)
    st.set_get_all("AL Glass Master", [glass_master])
    st.set_get_all("AL Glass Type", [
        {"name": "LOWE", "type_name": "Low-E"},
    ])
    st.set_get_all("AL Quantity Calc Method", [
        {"name": "AREA", "output_unit": "m²",
         "calc_pattern_name": "Tính theo diện tích"},
        {"name": "LENGTH_ONLY", "output_unit": "m",
         "calc_pattern_name": "Tính theo chiều dài"},
    ])
    st.set_get_all("AL Material Category", [
        {"name": "VL_KINH", "requires_glass_master": 1,
         "supplier_code": "NCC-KINH"},
        {"name": "VL_NHOM", "supplier_code": "NCC-NHOM"},
    ])
    st.set_get_all("AL Variable Library", _catalog_rows(catalog_extra))
    st.set_get_all("AL Variable Dimension Mapping", [])
    st.set_get_all("AL Pricing Dimension", [])
    st.set_get_all("AL Slug Library", [])
    st.set_get_all("Formula Variable Binding", [])
    st.set_get_all("AL Rule", [])
    st.set_doc("AL Rule", "RULE-THICK", {
        "rule_name": "Chọn nẹp theo độ dày kính",
        "result_type": "ITEM", "rule_type": "THRESHOLD",
        "is_active": 1,
        "input_variable": "total_thick_mm", "input_scope": "ROW",
        "input_label": "Độ dày kính", "input_unit": "mm",
        "threshold_rows": [
            {"from_value": 0, "to_value": 9, "result_item": "NEP-8"},
        ],
        "resolve": lambda value: (
            "NEP-8" if float(value) < 9 else ""),
    })

    orch = BomOrchestrator("QI-0001")
    orch.b0_version_pinning()
    orch.b1_gather_inputs()
    orch.b2_prefetch_master_data()
    orch.b3_build_formulas()
    return orch


def _literals_warning_keys(orch):
    return [key for key in (orch.bom_engine_errors or {})
            if key.startswith("bien_chua_co_o_buoc:")]


# ═══════════════════════════════════════════════════════════════════
# (1) Cảnh báo giả trên 7 biến + nguồn kính chỉ gắn cho dòng kính
# ═══════════════════════════════════════════════════════════════════
def test_khong_canh_bao_gia_voi_catalog_that_va_bom_nhom_kinh():
    orch = _run_b2({"__slug__kinh_tren": "GM-A"})
    keys = _literals_warning_keys(orch)
    assert keys == [], "còn cảnh báo giả: %r" % (
        {k: orch.bom_engine_errors[k] for k in keys},)
    # Đối chứng: không có cảnh báo riêng cho 7 biến từng báo.
    for name in _FALSE_WARNING_VARS:
        assert "bien_chua_co_o_buoc:%s:b2" % name not in (
            orch.bom_engine_errors or {}), name

    # Dòng kính có giá trị kính đúng (0 cũng hợp lệ — ở đây 8/6.6/LOWE).
    lit = orch.row_literals.get("kinh_tren") or {}
    assert lit.get("total_thick_mm") == 8, lit
    assert lit.get("glass_thick") == 8, lit
    assert lit.get("glass_type") == "LOWE", lit
    assert lit.get("max_area_m2") == 6.6, lit

    # Ngữ cảnh: dòng kính có nguồn AL Glass Master; dòng nhôm KHÔNG bị gắn
    # trạng thái nguồn kính chưa sẵn sàng.
    ctx_kinh = orch._build_row_context("kinh_tren")
    assert isinstance(ctx_kinh["source_records"].get("AL Glass Master"),
                      dict), ctx_kinh["source_records"]
    ctx_nhom = orch._build_row_context("nhom_tren")
    assert "AL Glass Master" not in ctx_nhom["source_records"], (
        "dòng nhôm vẫn bị gắn nguồn AL Glass Master: %r" % (
            ctx_nhom["source_records"],))


def test_gia_tri_0_hop_le_van_duoc_dien_khong_canh_bao():
    """Nguồn kính CÓ giá trị 0/"" hợp lệ ⇒ vẫn điền, ⛔ coi là thiếu."""
    orch = _run_b2(
        {"__slug__kinh_tren": "GM-A"},
        glass_override={"total_thick_mm": 0, "glass_type": "",
                        "max_area_m2": 0})
    lit = orch.row_literals.get("kinh_tren") or {}
    assert lit.get("total_thick_mm") == 0, lit
    assert lit.get("glass_thick") == 0, lit
    assert lit.get("glass_type") == "", lit
    assert lit.get("max_area_m2") == 0, lit
    assert _literals_warning_keys(orch) == [], (
        {k: orch.bom_engine_errors[k] for k in _literals_warning_keys(orch)})


def test_dong_kinh_chua_chon_kinh_khong_canh_bao_gia_rule_van_bao_thieu():
    orch = _run_b2({})
    keys = _literals_warning_keys(orch)
    assert keys == [], "còn cảnh báo giả biến kính: %r" % (
        {k: orch.bom_engine_errors[k] for k in keys},)
    # Nguồn kính CHƯA sẵn sàng (None) trên dòng kính — phân biệt với thiếu key.
    ctx = orch._build_row_context("kinh_tren")
    assert "AL Glass Master" in ctx["source_records"], ctx["source_records"]
    assert ctx["source_records"].get("AL Glass Master") is None
    # Resolver cho quy tắc ROW vẫn trả found=False (⛔ tra bằng 0).
    value, found = orch._rule_input_from_row("kinh_tren", "total_thick_mm")
    assert (value, found) == (None, False), (value, found)
    # Quy tắc chọn mã vẫn có cảnh báo thiếu nguồn riêng (⛔ im lặng).
    assert any(key.startswith("dynamic_rule_thieu_nguon:RULE-THICK:")
               for key in (orch.bom_engine_errors or {})), (
        orch.bom_engine_errors)


# ═══════════════════════════════════════════════════════════════════
# (2) Cấu hình sai THẬT vẫn phải cảnh báo
# ═══════════════════════════════════════════════════════════════════
def test_nguon_co_ban_ghi_nhung_thieu_field_van_canh_bao():
    bad = {
        "name": "glass_bad_field", "var_name": "glass_bad_field",
        "var_label": "Field kính không tồn tại", "var_type": "Data",
        "group_label": "Row Literals", "usage": "Từng dòng",
        "source_doctype": "AL Glass Master",
        "source_field": "khong_co_field_nay", "is_active": 1,
    }
    orch = _run_b2({"__slug__kinh_tren": "GM-A"}, catalog_extra=[bad])
    key = "bien_chua_co_o_buoc:glass_bad_field:b2"
    assert key in (orch.bom_engine_errors or {}), orch.bom_engine_errors
    message = orch.bom_engine_errors[key]
    assert "dữ liệu nguồn không có thông tin cần lấy" in message, message


def test_link_tro_nguon_khong_ton_tai_van_canh_bao():
    """Nguồn chung của dòng CÓ bản ghi nhưng link tường minh trỏ mã khác
    không tồn tại ⇒ vẫn phải cảnh báo (⛔ bỏ sót vì thấy bản ghi chung)."""
    bad = {
        "name": "supplier_via_ref", "var_name": "supplier_via_ref",
        "var_label": "NCC theo mã tự chọn", "var_type": "Data",
        "group_label": "Row Literals", "usage": "Từng dòng",
        "source_doctype": "AL Material Category",
        "source_field": "supplier_code",
        "source_link_field": "custom_ref", "is_active": 1,
    }
    row_extra = {"slug": "nhom_tren", "values": {"custom_ref": "NCC-KHONG"}}
    orch = _run_b2({"__slug__kinh_tren": "GM-A"},
                   catalog_extra=[bad], row_extra=row_extra)
    key = "bien_chua_co_o_buoc:supplier_via_ref:b2"
    assert key in (orch.bom_engine_errors or {}), orch.bom_engine_errors
    message = orch.bom_engine_errors[key]
    assert "chưa tìm được dữ liệu nguồn đã khai" in message, message


# ═══════════════════════════════════════════════════════════════════
# (3) ĐỐI CHỨNG ÂM — bỏ cơ chế lọc ⇒ cảnh báo giả quay lại
# ═══════════════════════════════════════════════════════════════════
def test_doi_chung_am_bo_loc_thi_canh_bao_gia_xuat_hien():
    original = BomOrchestrator.__dict__["_literal_missing_should_warn"]
    BomOrchestrator._literal_missing_should_warn = staticmethod(
        lambda *args, **kwargs: True)
    try:
        orch = _run_b2({"__slug__kinh_tren": "GM-A"})
    finally:
        BomOrchestrator._literal_missing_should_warn = original
    keys = _literals_warning_keys(orch)
    # Bỏ lọc ⇒ cả 7 biến lại báo thiếu, chứng minh phép kiểm (1) không xanh giả.
    for name in _FALSE_WARNING_VARS:
        assert "bien_chua_co_o_buoc:%s:b2" % name in keys, (name, keys)


def _main():
    import traceback

    funcs = [(name, obj) for name, obj in sorted(globals().items())
             if name.startswith("test_") and callable(obj)]
    passed, failed = 0, []
    for name, fn in funcs:
        try:
            fn()
            passed += 1
            print("  PASS  %s" % name)
        except Exception:
            failed.append(name)
            print("  FAIL  %s" % name)
            traceback.print_exc()
    print("\n%s" % ("=" * 60))
    print("  TOTAL: %d  PASS: %d  FAIL: %d" % (len(funcs), passed, len(failed)))
    if failed:
        print("  FAILED: %s" % failed)
        raise SystemExit(1)
    print("  ALL TESTS PASSED")


if __name__ == "__main__":
    _main()
