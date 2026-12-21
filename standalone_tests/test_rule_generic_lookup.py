# -*- coding: utf-8 -*-
"""Kiểm phân giải TỔNG QUÁT theo metadata + điều kiện LOOKUP/THRESHOLD mở rộng.

Yêu cầu: không danh sách/tên field cứng trong đường resolve/tra cứu — đọc
được mọi field của dòng, nguồn liên kết, kể cả field tuỳ chỉnh; LOOKUP nhận
mọi điều kiện/kiểu dữ liệu bằng toán tử an toàn hoặc biểu thức safe_eval.

CÁCH CHẠY:
    PYTHONPATH=/home/nxc/myfrappe/apps/formula_builder:/home/nxc/myfrappe/apps/alumglass \
        python3 standalone_tests/test_rule_generic_lookup.py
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

import test_phase_b_fbmax as base  # noqa: E402
from alumglass.al_formula_rules import rule_engine  # noqa: E402
from alumglass.al_formula_rules import value_resolver as vr  # noqa: E402
from alumglass.al_formula_rules import rule_input  # noqa: E402
from alumglass.al_formula_rules.doctype.al_rule.al_rule import (  # noqa: E402
    ALRule,
)
from alumglass.engine.bom_orchestrator import BomOrchestrator  # noqa: E402
import alumglass.api as api  # noqa: E402

STUB = base._STUB


def _throw(*args, **kwargs):
    exc_type = kwargs.get("exc")
    for arg in args[1:]:
        if isinstance(arg, type) and issubclass(arg, BaseException):
            exc_type = arg
    raise (exc_type or STUB.ValidationError)(args[0] if args else "frappe.throw")


STUB.throw = _throw
MSGPRINTS = []
STUB.msgprint = lambda message, **kwargs: MSGPRINTS.append(message)


# ═══════════════════════════════════════════════════════════════════
# 1) Resolver tổng quát theo metadata
# ═══════════════════════════════════════════════════════════════════
VARS_ALIAS = [
    {"name": "total_thick_mm", "var_name": "total_thick_mm",
     "var_label": "Độ dày kính", "group_label": "Row Literals",
     "source_doctype": "AL Glass Master",
     "source_field": "total_thick_mm", "is_active": 1},
    {"name": "glass_thick", "var_name": "glass_thick",
     "var_label": "Độ dày kính cũ", "group_label": "Row Literals",
     "source_doctype": "AL Glass Master",
     "source_field": "total_thick_mm", "is_active": 1},
]
CTX_GLASS = {
    "row_doctype": "AL Bom Item",
    "row": {"slug": "kinh_tren", "custom_note": "ghi chú dòng"},
    "source_records": {
        "AL Glass Master": {
            "name": "GM-01", "total_thick_mm": 6,
            "custom_coating": "LowE",
        },
    },
    "variables": VARS_ALIAS,
}


def test_alias_cu_glass_thick_doc_tu_metadata():
    assert vr.canonical_variable_name(
        "glass_thick", VARS_ALIAS) == "total_thick_mm"
    assert vr.is_legacy_variable_alias("glass_thick", VARS_ALIAS)
    assert not vr.is_legacy_variable_alias("total_thick_mm", VARS_ALIAS)
    value, found, reason = vr.resolve_variable(
        "glass_thick", context=CTX_GLASS, variables=VARS_ALIAS)
    assert found is True and value == 6, (value, found, reason)


def test_khong_con_alias_cung_khi_bo_metadata():
    """Cùng dữ liệu nhưng metadata không khai source_field ⇒ KHÔNG tự đoán."""
    meta = {"name": "glass_thick", "source_doctype": "AL Glass Master",
            "source_field": "", "group_label": "Row Literals"}
    # Dòng CÓ field trùng tên cũng ⛔ được dùng khi nguồn AL Glass Master có
    # bản ghi nhưng thiếu field đó (chứng minh không có bảng alias cứng).
    ctx = dict(CTX_GLASS, row={"glass_thick": 99})
    value, found, reason = vr.resolve_variable(
        "glass_thick", context=ctx, meta=meta, variables=[])
    assert found is False, (value, found, reason)
    assert reason.startswith("thieu_field:AL Glass Master"), reason
    # Bỏ hẳn nguồn doctype ⇒ đọc trực tiếp field cùng tên của dòng.
    meta_direct = {"name": "glass_thick", "group_label": "Row Literals"}
    value, found, reason = vr.resolve_variable(
        "glass_thick", context=ctx, meta=meta_direct, variables=[])
    assert found is True and value == 99, (value, found, reason)


def test_doc_moi_field_tuy_chinh_cua_bang_nguon_va_dong():
    meta = {"name": "custom_coating",
            "source_doctype": "AL Glass Master",
            "source_field": "custom_coating"}
    value, found, reason = vr.resolve_variable(
        "custom_coating", context=CTX_GLASS, meta=meta, variables=[])
    assert (value, found) == ("LowE", True), (value, found, reason)

    # Field bất kỳ của chính dòng AL Bom Item (doctype = row_doctype).
    meta_row = {"name": "custom_note", "source_doctype": "AL Bom Item",
                "source_field": "custom_note"}
    value, found, reason = vr.resolve_variable(
        "custom_note", context=CTX_GLASS, meta=meta_row, variables=[])
    assert (value, found) == ("ghi chú dòng", True), (value, found, reason)


def test_found_phan_biet_0_hop_le_voi_nguon_thieu():
    meta = {"name": "total_thick_mm",
            "source_doctype": "AL Glass Master",
            "source_field": "total_thick_mm"}
    ctx_zero = dict(CTX_GLASS)
    ctx_zero["source_records"] = {
        "AL Glass Master": {"name": "GM-ZERO", "total_thick_mm": 0},
    }
    value, found, reason = vr.resolve_variable(
        "total_thick_mm", context=ctx_zero, meta=meta, variables=[])
    assert found is True and value == 0, (value, found, reason)

    ctx_missing = dict(CTX_GLASS)
    ctx_missing["source_records"] = {"AL Glass Master": None}
    value, found, reason = vr.resolve_variable(
        "total_thick_mm", context=ctx_missing, meta=meta, variables=[])
    assert found is False and value is None, (value, found, reason)
    assert "khong_co_nguon:AL Glass Master" in reason, reason

    # Field không có trên bản ghi nguồn: found False, khác 0/rỗng hợp lệ.
    ctx_empty_field = dict(CTX_GLASS)
    ctx_empty_field["source_records"] = {
        "AL Glass Master": {"name": "GM-02", "glass_note": ""},
    }
    meta_note = {"name": "glass_note",
                 "source_doctype": "AL Glass Master",
                 "source_field": "glass_note"}
    value, found, reason = vr.resolve_variable(
        "glass_note", context=ctx_empty_field, meta=meta_note, variables=[])
    assert found is True and value == "", (value, found, reason)
    value, found, reason = vr.resolve_variable(
        "khong_ton_tai", context=ctx_empty_field, meta={
            "name": "khong_ton_tai", "source_doctype": "AL Glass Master",
            "source_field": "khong_ton_tai"}, variables=[])
    assert found is False and reason.startswith("thieu_field:"), (value, found, reason)


def test_nguon_bat_ky_dung_fetch_callback_va_cache():
    """Doctype nguồn bất kỳ + gọi nạp đúng 1 lần cho nhiều biến cùng bản ghi."""
    calls = []

    def fetch(doctype, name):
        calls.append((doctype, name))
        return {"name": name, "custom_code": "X-9", "other": 42}

    ctx = {
        "row_doctype": "AL Bom Item",
        "row": {"custom_ref": "REC-1"},
        "link_fields": {"AL Custom Source": "custom_ref"},
        "fetch_record": fetch,
    }
    m1 = {"name": "custom_code", "source_doctype": "AL Custom Source",
          "source_field": "custom_code"}
    m2 = {"name": "other", "source_doctype": "AL Custom Source",
          "source_field": "other"}
    v1, f1, _ = vr.resolve_variable("custom_code", context=ctx, meta=m1)
    v2, f2, _ = vr.resolve_variable("other", context=ctx, meta=m2)
    assert (v1, f1) == ("X-9", True), (v1, f1)
    assert (v2, f2) == (42, True), (v2, f2)
    assert calls == [("AL Custom Source", "REC-1")], calls

    # source_link_field tường minh ưu tiên hơn field Link tự dò.
    ctx2 = {
        "row": {"custom_ref": "REC-2", "other_ref": "REC-IGNORE"},
        "link_fields": {"AL Custom Source": "other_ref"},
    }
    meta_explicit = {
        "name": "custom_code", "source_doctype": "AL Custom Source",
        "source_field": "custom_code", "source_link_field": "custom_ref",
    }
    assert vr.source_record_name(meta_explicit, ctx2) == "REC-2"


def test_read_row_value_alias_metadata_khong_cung():
    vars_alias = [
        {"name": "norm_field", "source_doctype": "AL X",
         "source_field": "norm_field"},
        {"name": "old_field", "source_doctype": "AL X",
         "source_field": "norm_field"},
    ]
    assert rule_input.read_row_value(
        {"norm_field": 7}, "old_field", variables=vars_alias) == (7, True)
    assert rule_input.read_row_value(
        {"norm_field": 7}, "old_field", variables=[]) == (None, False)
    # Không phải source_field của biến khác trong thư viện ⇒ không alias.
    unrelated = [{"name": "norm_field", "source_doctype": "AL X",
                  "source_field": "x"}]
    meta = {"name": "old_field", "source_doctype": "AL Y",
            "source_field": "norm_field"}
    assert vr.canonical_variable_name("old_field", unrelated, meta=meta) == \
        "old_field"


def test_thu_vien_bien_doc_metadata_dong_va_bien_inactive():
    base._prepare_orchestrator()
    st = base._STUB
    rows = list(st.get_all_rows.get("AL Variable Library", []))
    rows.append({
        "name": "supplier_code", "var_name": "supplier_code",
        "var_label": "Mã NCC", "group_label": "Row Literals",
        "usage": "Từng dòng", "var_type": "Data",
        "source_doctype": "AL Material Category",
        "source_field": "supplier_code", "is_active": 1,
        "description": "Mã nhà cung cấp theo danh mục",
    })
    rows.append({
        "name": "tam_tat", "var_name": "tam_tat",
        "var_label": "Biến tắt", "group_label": "Row Literals",
        "source_doctype": "AL Material Category",
        "source_field": "supplier_code", "is_active": 0,
    })
    st.set_get_all("AL Variable Library", rows)
    catalog = rule_input.variable_catalog(active_only=False)
    by_name = {m["name"]: m for m in catalog}
    assert "supplier_code" in by_name, list(by_name)
    meta = by_name["supplier_code"]
    assert meta["source_doctype"] == "AL Material Category"
    assert meta["source_field"] == "supplier_code"
    assert meta["resolvable"] is True
    assert meta["scope"] == rule_input.ROW_SCOPE
    assert by_name["tam_tat"]["resolvable"] is False


# ═══════════════════════════════════════════════════════════════════
# 2) Orchestrator: Row Literals động + field tuỳ chỉnh + input_expression
# ═══════════════════════════════════════════════════════════════════
def _prepare_custom_orchestrator():
    base._prepare_orchestrator()
    st = base._STUB
    items = [
        {
            "slug": "kinh_tren", "item_code": "KINH-01",
            "price_base_item": "", "default_glass_master": "GM-01",
            "item_selection_mode": "Manual", "category": "VL_KINH",
            "cost_bucket": "VL_KINH", "calc_pattern": "AREA",
            "width": "2000", "height": "1000", "qty": "2",
            "show_condition": "", "item_condition_formula": "",
            "rule_input_expr": "", "rule_input_row": "",
            "custom_note": "ghi chú dòng kính",
            "finish_note": "Mờ",
            "custom_ref": "VL_NHOM",
        },
        {
            "slug": "vien_nhom", "item_code": "NHOM-01",
            "price_base_item": "", "default_glass_master": "",
            "item_selection_mode": "Manual", "category": "VL_NHOM",
            "cost_bucket": "VL_NHOM", "calc_pattern": "LENGTH_ONLY",
            "width": "2500", "height": "0", "qty": "4",
            "show_condition": "", "item_condition_formula": "",
            "rule_input_expr": "", "rule_input_row": "",
            "custom_note": "", "finish_note": "",
            "custom_ref": "VL_KINH",
        },
    ]
    st.set_doc("AL BOM Version", "ALBOMV-1", {
        "bom": "BOM-1",
        "bom_set_snapshot": json.dumps({"items": items}),
        "cost_template_snapshot": json.dumps({"items": []}),
    })
    st.set_doc("Quotation Item", "QI-0001", {
        "al_bom": "BOM-1", "al_bom_version": "ALBOMV-1",
        "al_bom_vars": json.dumps({"extra_vars": {},
                                   "glass_master_map": {"__slug__kinh_tren": "GM-01"}}),
        "parent": "QTN-1",
    })
    st.set_meta_fields("AL Bom Item", [
        types.SimpleNamespace(fieldname="category", fieldtype="Link",
                              options="AL Material Category"),
        types.SimpleNamespace(fieldname="item_code", fieldtype="Link",
                              options="Item"),
        types.SimpleNamespace(fieldname="default_glass_master", fieldtype="Link",
                              options="AL Glass Master"),
        types.SimpleNamespace(fieldname="custom_ref", fieldtype="Link",
                              options="AL Supplier"),
        types.SimpleNamespace(fieldname="custom_note", fieldtype="Data"),
        types.SimpleNamespace(fieldname="finish_note", fieldtype="Data"),
    ])
    st.set_meta_fields("AL Material Category", [
        types.SimpleNamespace(fieldname="requires_glass_master", fieldtype="Check"),
        types.SimpleNamespace(fieldname="supplier_code", fieldtype="Data"),
        types.SimpleNamespace(fieldname="category_group", fieldtype="Data"),
    ])
    st.set_meta_fields("AL Glass Master", [
        types.SimpleNamespace(fieldname="total_thick_mm", fieldtype="Float"),
        types.SimpleNamespace(fieldname="glass_type", fieldtype="Data"),
        types.SimpleNamespace(fieldname="custom_coating", fieldtype="Data"),
    ])
    st.set_meta_fields("Item", [
        types.SimpleNamespace(fieldname="weight_per_unit", fieldtype="Float"),
        types.SimpleNamespace(fieldname="item_name", fieldtype="Data"),
        types.SimpleNamespace(fieldname="item_group", fieldtype="Data"),
        types.SimpleNamespace(fieldname="custom_origin", fieldtype="Data"),
    ])
    st.set_meta_fields("AL BOM", [
        types.SimpleNamespace(fieldname="profile_system", fieldtype="Link",
                              options="AL Profile System"),
        types.SimpleNamespace(fieldname="product_type", fieldtype="Link",
                              options="AL Product Type"),
        types.SimpleNamespace(fieldname="custom_bom_tag", fieldtype="Data"),
    ])
    st.set_doc("AL BOM", "BOM-1", {
        "bom_code": "BOM-1", "bom_name": "BOM 1",
        "current_version": "ALBOMV-1",
        "profile_system": "ALPS-1", "product_type": "ALPT-1",
        "custom_bom_tag": "BOM-TAG",
    })
    st.set_get_all("AL Material Category", [
        {"name": "VL_KINH", "requires_glass_master": 1,
         "supplier_code": "NCC-KINH", "category_group": "Kính"},
        {"name": "VL_NHOM", "supplier_code": "NCC-NHOM",
         "category_group": "Nhôm"},
    ])
    st.set_get_all("AL Glass Master", [
        {"name": "GM-01", "glass_name": "Kính 6 ly",
         "total_thick_mm": 6, "glass_type": "Clear", "max_area_m2": 6.6,
         "custom_coating": "LowE"},
    ])
    st.set_get_all("Item", [
        {"name": "KINH-01", "weight_per_unit": 15.0,
         "item_name": "Kính cường lực", "item_group": "Kính",
         "custom_origin": "VN"},
        {"name": "NHOM-01", "weight_per_unit": 1.2,
         "item_name": "Nhôm", "item_group": "Nhôm", "custom_origin": "VN"},
    ])
    st.set_get_all("Item Price", [
        {"name": "IP-1", "item_code": "KINH-01", "price_list_rate": 300000,
         "price_list": "Standard Selling"},
        {"name": "IP-2", "item_code": "GM-01", "price_list_rate": 300000,
         "price_list": "Standard Selling"},
        {"name": "IP-3", "item_code": "NHOM-01", "price_list_rate": 120000,
         "price_list": "Standard Selling"},
    ])
    st.set_get_all("AL Quantity Calc Method", [
        {"name": "AREA", "output_unit": "m²"},
        {"name": "LENGTH_ONLY", "output_unit": "m"},
    ])
    st.set_get_all("AL Slug Library", [])
    st.set_get_all("AL Variable Dimension Mapping", [])
    rows = list(st.get_all_rows.get("AL Variable Library", []))
    rows.extend([
        {"name": "total_thick_mm", "var_name": "total_thick_mm",
         "var_label": "Độ dày kính", "group_label": "Row Literals",
         "source_doctype": "AL Glass Master",
         "source_field": "total_thick_mm", "is_active": 1},
        {"name": "glass_thick", "var_name": "glass_thick",
         "var_label": "Độ dày kính (tên cũ)",
         "group_label": "Row Literals",
         "source_doctype": "AL Glass Master",
         "source_field": "total_thick_mm", "is_active": 1},
        {"name": "glass_coating", "var_name": "glass_coating",
         "var_label": "Lớp phủ kính", "group_label": "Row Literals",
         "source_doctype": "AL Glass Master",
         "source_field": "custom_coating", "is_active": 1},
        {"name": "row_finish", "var_name": "row_finish",
         "var_label": "Bề mặt", "group_label": "Row Literals",
         "source_doctype": "AL Bom Item",
         "source_field": "finish_note", "is_active": 1},
        {"name": "supplier_code", "var_name": "supplier_code",
         "var_label": "Mã NCC", "group_label": "Row Literals",
         "usage": "Từng dòng", "source_doctype": "AL Material Category",
         "source_field": "supplier_code", "is_active": 1},
        {"name": "custom_ref_supplier", "var_name": "custom_ref_supplier",
         "var_label": "NCC theo mã tự chọn", "group_label": "Row Literals",
         "source_doctype": "AL Material Category",
         "source_field": "supplier_code",
         "source_link_field": "custom_ref", "is_active": 1},
        {"name": "item_group", "var_name": "item_group",
         "var_label": "Nhóm vật tư", "group_label": "Row Literals",
         "source_doctype": "Item", "source_field": "item_group",
         "is_active": 1},
        {"name": "item_origin", "var_name": "item_origin",
         "var_label": "Xuất xứ vật tư", "group_label": "Row Literals",
         "source_doctype": "Item", "source_field": "custom_origin",
         "is_active": 1},
        {"name": "bom_name", "var_name": "bom_name",
         "var_label": "Tên BOM", "group_label": "Toàn đơn",
         "source_doctype": "AL BOM", "source_field": "bom_name",
         "is_active": 1},
    ])
    st.set_get_all("AL Variable Library", rows)
    st.set_doc("AL Rule", "RULE-EXPR", {
        "rule_name": "Quy tắc biểu thức",
        "rule_type": "LOOKUP", "result_type": "NUMBER",
        "input_variable": "", "input_scope": "ROW",
        "input_expression": "float(width) / 1000 + float(height) / 1000",
        "input_label": "Tổng kích thước",
        "lookup_rows": [
            {"condition_expr": "value >= 3", "result_value": 7},
        ],
    })
    return BomOrchestrator("QI-0001")


def test_orchestrator_row_literals_dong_theo_metadata():
    orch = _prepare_custom_orchestrator()
    orch.b0_version_pinning()
    orch.b1_gather_inputs()
    orch.b2_prefetch_master_data()
    lit = orch._pre_rule_literals.get("kinh_tren") or {}
    assert lit.get("total_thick_mm") == 6, lit
    assert lit.get("glass_thick") == 6, lit
    assert lit.get("glass_coating") == "LowE", lit
    assert lit.get("row_finish") == "Mờ", lit
    assert lit.get("supplier_code") == "NCC-KINH", lit
    # source_link_field tường minh đọc theo custom_ref = VL_NHOM (khác category)
    assert lit.get("custom_ref_supplier") == "NCC-NHOM", lit
    assert lit.get("item_group") == "Kính", lit
    assert lit.get("item_origin") == "VN", lit

    # Dòng nhôm: có nguồn AL Material Category qua Link tự dò, không có kính.
    lit_nhom = orch._pre_rule_literals.get("vien_nhom") or {}
    assert lit_nhom.get("supplier_code") == "NCC-NHOM", lit_nhom
    value, found = orch._rule_input_from_row("vien_nhom", "glass_thick")
    assert found is False and value is None, (value, found)


def test_orchestrator_doc_moi_field_cua_item_va_rule_expression():
    orch = _prepare_custom_orchestrator()
    orch.b0_version_pinning()
    orch.b1_gather_inputs()
    orch.b2_prefetch_master_data()
    ctx = orch._build_row_context("kinh_tren")
    assert ctx["row"]["custom_note"] == "ghi chú dòng kính"
    assert ctx["source_records"]["AL Material Category"]["supplier_code"] == \
        "NCC-KINH"
    ctx_nhom = orch._build_row_context("vien_nhom")
    assert ctx_nhom["source_records"]["Item"]["item_group"] == "Nhôm"
    assert ctx_nhom["source_records"]["Item"]["custom_origin"] == "VN"

    # Biến GLOBAL đọc field bất kỳ của BOM qua metadata.
    value, found = orch._rule_input_global("bom_name", {})
    assert (value, found) == ("BOM 1", True), (value, found)

    # Quy tắc dùng input_expression an toàn trên ngữ cảnh dòng.
    item = {"slug": "vien_nhom", "item_rule": "RULE-EXPR",
            "rule_input_row": "kinh_tren"}
    parts = orch._describe_rule_input(item)
    assert parts["input_found"] is True, parts
    assert parts["input_value"] == 3.0, parts
    assert parts["input_expression"] == "float(width) / 1000 + float(height) / 1000"


def test_orchestrator_khong_nguon_kinh_khong_tra_nham_0():
    orch = _prepare_custom_orchestrator()
    orch.b0_version_pinning()
    orch.b1_gather_inputs()
    orch.b2_prefetch_master_data()
    # Giả lập dòng kính chưa chọn kính: nguồn AL Glass Master chưa sẵn sàng.
    orch._glass_data = {"kinh_tren": {"_selected": False}}
    value, found = orch._rule_input_from_row("kinh_tren", "glass_thick")
    assert found is False and value is None, (value, found)
    # Đối chứng: nguồn có field 0 hợp lệ ⇒ found True, value 0.
    orch._glass_data = {"kinh_tren": {"name": "GM-0",
                                      "total_thick_mm": 0, "_selected": True}}
    value, found = orch._rule_input_from_row("kinh_tren", "glass_thick")
    assert found is True and value == 0, (value, found)


def test_runtime_nguon_khong_phai_kinh_bao_thieu_nguon_khong_can_hardcode():
    """Cùng biến kính nhưng dòng nguồn không phải kính ⇒ runtime báo row_no_data."""
    orch = _prepare_custom_orchestrator()
    base._STUB.set_doc("AL Rule", "RULE-THICK", {
        "rule_name": "Chọn nẹp theo độ dày",
        "rule_type": "LOOKUP", "result_type": "NUMBER",
        "input_variable": "glass_thick", "input_scope": "ROW",
        "input_label": "Độ dày kính",
        "lookup_rows": [{"key_field": "8", "result_value": 1}],
    })
    orch.b0_version_pinning()
    orch.b1_gather_inputs()
    orch.b2_prefetch_master_data()
    item = {"slug": "nep", "item_rule": "RULE-THICK",
            "rule_input_row": "vien_nhom", "item_selection_mode": "Rule"}
    parts = orch._describe_rule_input(item)
    assert parts["input_found"] is False, parts
    assert parts["input_missing"] == "row_no_data", parts
    assert parts["input_value"] is None, parts
    # Câu cảnh báo thiếu nguồn chung, ⛔ phơi tên field/doctype kỹ thuật.
    text = orch._rule_missing_trace_text(parts, "row_no_data")
    assert "không có" in text and "glass" not in text, text


def test_trace_dung_nhan_bien_tu_metadata_khong_phai_ma_field():
    orch = _prepare_custom_orchestrator()
    BaseStub = base._STUB
    BaseStub.set_doc("AL Rule", "RULE-TRACE", {
        "rule_name": "Quy tắc lấy xuất xứ",
        "rule_type": "LOOKUP", "result_type": "NUMBER",
        "input_variable": "item_origin", "input_scope": "ROW",
        "input_label": "", "input_unit": "",
        "lookup_rows": [
            {"key_field": "VN", "result_value": 1},
        ],
    })
    orch.b0_version_pinning()
    orch.b1_gather_inputs()
    orch.b2_prefetch_master_data()
    item = {"slug": "vien_nhom", "item_rule": "RULE-TRACE",
            "rule_input_row": "vien_nhom", "item_selection_mode": "Rule"}
    parts = orch._rule_trace_parts(item)
    assert parts["input_label"] == "Xuất xứ vật tư", parts
    text = orch._rule_trace_text(parts)
    assert "Xuất xứ vật tư" in text and "item_origin" not in text, text


# ═══════════════════════════════════════════════════════════════════
# 3) LOOKUP đa toán tử + condition_expr an toàn
# ═══════════════════════════════════════════════════════════════════
def test_toan_tu_lookup_du_kieu_du_lieu():
    cmp = rule_engine.compare_by_operator
    assert cmp("10", 10, "=") is True
    assert cmp("10.0", 10, "!=") is False
    assert cmp("abc", "ABC", "=") is True
    assert cmp(15, 10, ">") is True
    assert cmp(10, 10, ">=") is True
    assert cmp(9, 10, "<") is True
    assert cmp(10, 10, "<=") is True
    assert cmp(15, 10, "between", 20) is True
    assert cmp(10, 10, "between", 20) is True
    assert cmp(20, 10, "between", 20) is True
    assert cmp(21, 10, "between", 20) is False
    assert cmp("Kính LowE", "lowe", "contains") is True
    assert cmp("Kính LowE", "trong", "not_contains") is True
    assert cmp("Kính LowE", "KÍNH", "starts_with") is True
    assert cmp("Kính LowE", "lowe", "ends_with") is True
    assert cmp("", "", "is_empty") and cmp(None, None, "is_empty")
    assert cmp("   ", "", "is_empty") is True
    assert cmp(0, "", "is_empty") is False
    assert cmp(False, "", "is_empty") is False
    assert cmp("x", "", "is_not_empty") is True
    assert cmp("Clear", "Clear; LowE", "in") is True
    assert cmp("Blue", "Clear, LowE", "not_in") is True
    # So sánh ngày, bool và chuỗi theo thứ tự an toàn.
    assert cmp("2026-02-01", "2026-01-15", ">") is True
    assert cmp("15/01/2026", "2026-01-15", "=") is True
    assert cmp(True, False, "!=") is True
    assert cmp(True, False, ">") is True
    assert cmp("b", "a", ">") is True
    assert cmp("không phải số", 10, ">") is False


def test_condition_expression_an_toan_khong_eval_tho():
    ctx = {"row": {"width": 2000, "color": " LowE "},
           "inputs": {"qty": 2}}
    ok, err = rule_engine.evaluate_condition_expression(
        "width >= 2000 and lower(color) == 'lowe' and qty == 2", ctx)
    assert ok is True and err == "", (ok, err)
    ok, err = rule_engine.evaluate_condition_expression(
        "value > 10", ctx, input_value=5)
    assert ok is False and err == "", (ok, err)
    # Truy cập thuộc tính dòng qua `row.` và hàm an toàn.
    ok, err = rule_engine.evaluate_condition_expression(
        "row.width / 1000 >= 2 and max(qty, 1) == 2", ctx)
    assert ok is True, (ok, err)

    for unsafe in (
        "__import__('os').system('echo x')",
        "(1).__class__.__mro__",
        "open('/etc/passwd')",
        "eval('1+1')",
    ):
        ok, err = rule_engine.evaluate_condition_expression(unsafe, ctx)
        assert ok is False, (unsafe, ok, err)
        valid, reason = rule_engine.validate_condition_expression(unsafe)
        assert valid is False and reason, (unsafe, valid, reason)

    valid, reason = rule_engine.validate_condition_expression(
        "width > 100 and contains(lower(color), 'lowe')")
    assert valid is True, reason
    assert rule_engine.validate_condition_expression("")[0] is True


def test_lookup_dong_dieu_kien_tong_quat_va_AND():
    rows = [
        {"condition_field": "color", "operator": "contains",
         "key_field": "lowe", "result_value": 11},
        {"condition_field": "width", "operator": "between",
         "key_field": 1000, "value_to": 2000, "condition_expr": "qty >= 2",
         "result_value": 22},
        {"condition_expr": "value > 5 and lower(color) == 'clear'",
         "result_value": 33},
        {"condition_field": "is_active", "operator": "is_not_empty",
         "result_value": 44},
    ]
    ctx = {"row": {"color": "LowE", "width": 1500, "qty": 2,
                   "is_active": False}}
    row = rule_engine.match_lookup_row(rows, None, ctx)
    assert row and row["result_value"] == 11, row
    row = rule_engine.match_lookup_row(rows, 0, ctx)
    assert row and row["result_value"] == 11, row
    ctx2 = {"row": {"color": "Clear", "width": 1500, "qty": 1}}
    row = rule_engine.match_lookup_row(rows, 8, ctx2)
    assert row and row["result_value"] == 33, row
    # AND: primary khớp nhưng condition_expr sai ⇒ không khớp dòng 2.
    ctx3 = {"row": {"color": "Clear", "width": 1500, "qty": 1}}
    row = rule_engine.match_lookup_row(rows, 0, ctx3)
    assert row is None or row["result_value"] != 22, row
    # is_not_empty coi False là CÓ giá trị.
    ctx4 = {"row": {"color": "Black", "width": 500, "qty": 0,
                    "is_active": False}}
    row = rule_engine.match_lookup_row(rows, 0, ctx4)
    assert row and row["result_value"] == 44, row


def test_lookup_tuong_thich_du_lieu_cu_va_validate():
    legacy = [
        {"key_field": "Clear", "result_item": "ITEM-CLR"},
        {"key_field": "10", "result_value": 5},
    ]
    assert rule_engine.match_lookup_row(legacy, " cleaR ") is not None
    assert rule_engine.match_lookup_row(legacy, 10)["result_value"] == 5
    # Có context vẫn giữ đường cũ `key_field`.
    row = rule_engine.match_lookup_row(
        legacy, "Clear", {"row": {"color": "Clear"}})
    assert row and row["result_item"] == "ITEM-CLR", row

    # Validate: toán tử lạ, between thiếu cận trên, biểu thức nguy hiểm.
    for bad in (
        [{"operator": "regex", "key_field": "x", "result_value": 1}],
        [{"operator": "between", "condition_field": "w", "key_field": 1,
          "result_value": 1}],
        [{"condition_expr": "__import__('os')", "result_value": 1}],
    ):
        try:
            rule_engine.validate_lookup_rows(bad, "AL Rule")
        except Exception:
            pass
        else:
            raise AssertionError("phải chặn dòng LOOKUP xấu: %r" % (bad,))
    rule_engine.validate_lookup_rows([
        {"condition_field": "w", "operator": ">=", "key_field": 10,
         "result_value": 1},
        {"condition_expr": "width > 0 and value != 5", "result_value": 2},
    ], "AL Rule")


def test_al_rule_resolve_lookup_tong_quat_va_input_expression_validate():
    doc = ALRule()
    doc._data = {
        "is_active": 1, "rule_type": "LOOKUP", "result_type": "NUMBER",
        "input_variable": "width", "input_scope": "ROW",
        "input_expression": "", "input_label": "Chiều rộng",
        "lookup_rows": [
            {"condition_expr": "qty >= 2", "condition_field": "color",
             "operator": "!=", "key_field": "Đen", "result_value": 50},
        ],
    }
    doc.rule_type = "LOOKUP"
    doc.result_type = "NUMBER"
    doc.lookup_rows = doc._data["lookup_rows"]
    ctx = {"row": {"qty": 2, "color": "Trắng"}}
    assert doc.resolve(1500, context=ctx) == 50
    assert doc.resolve(1500, context={"row": {"qty": 1, "color": "Trắng"}}) is None
    assert doc.resolve(1500, context={"row": {"qty": 2, "color": "Đen"}}) is None
    preview = doc.preview(1500)
    assert preview["success"] is True
    # Khi không truyền context, preview dùng ngữ cảnh tối thiểu (điều kiện
    # row không có ⇒ không khớp) nhưng vẫn là hợp đồng không throw.
    assert preview["result"] is None or preview["success"] is True

    # Validate biểu thức đầu vào: an toàn cho qua, nguy hiểm bị chặn.
    doc._data.update({"input_variable": "", "input_expression": "width / 2",
                      "lookup_rows": [
                          {"condition_field": "width", "operator": ">",
                           "key_field": 100, "result_value": 1}]})
    doc.validate()
    doc._data["input_expression"] = "__import__('os').system('x')"
    try:
        doc.validate()
    except Exception:
        pass
    else:
        raise AssertionError("validate phải chặn input_expression nguy hiểm")


# ═══════════════════════════════════════════════════════════════════
# 4) THRESHOLD chữ/ngày + tương thích số
# ═══════════════════════════════════════════════════════════════════
def test_threshold_moc_ngay_va_chu_va_so_cu():
    rows = [
        {"from_value_text": "2026-01-01", "to_value_text": "2026-06-01",
         "result_value": 1},
        {"from_value_text": "2026-06-01", "to_value_text": "",
         "result_value": 2},
    ]
    rule_engine.validate_threshold_rows(rows, "result_value", "AL Rule")
    assert rule_engine.resolve_threshold(rows, "2025-12-31", "result_value") is None
    assert rule_engine.resolve_threshold(rows, "2026-01-01", "result_value") == 1
    assert rule_engine.resolve_threshold(rows, "2026-05-31", "result_value") == 1
    assert rule_engine.resolve_threshold(rows, "2026-06-01", "result_value") == 2
    assert rule_engine.resolve_threshold(rows, "15/07/2026", "result_value") == 2

    text_rows = [
        {"from_value_text": "A", "to_value_text": "M", "result_value": 10},
        {"from_value_text": "M", "to_value_text": "", "result_value": 20},
    ]
    rule_engine.validate_threshold_rows(text_rows, "result_value", "AL Rule")
    assert rule_engine.resolve_threshold(text_rows, "B", "result_value") == 10
    assert rule_engine.resolve_threshold(text_rows, "Z", "result_value") == 20

    # Đường số cũ giữ nguyên: nửa mở + lưới đóng tại biên.
    num_rows = [
        {"from_value": 0, "to_value": 10, "result_value": 100},
        {"from_value": 10, "to_value": 20, "result_value": 200},
    ]
    assert rule_engine.resolve_threshold(num_rows, 0, "result_value") == 100
    assert rule_engine.resolve_threshold(num_rows, 9.99, "result_value") == 100
    assert rule_engine.resolve_threshold(num_rows, 10, "result_value") == 200
    assert rule_engine.resolve_threshold(num_rows, 20, "result_value") == 200
    assert rule_engine.resolve_threshold(num_rows, 21, "result_value") is None


# ═══════════════════════════════════════════════════════════════════
# 5) API động: danh mục biến + field bất kỳ theo meta/quyền
# ═══════════════════════════════════════════════════════════════════
def test_api_danh_muc_bien_va_field_dong():
    base._prepare_orchestrator()
    st = base._STUB
    rows = list(st.get_all_rows.get("AL Variable Library", []))
    rows.append({
        "name": "custom_field_moi", "var_name": "custom_field_moi",
        "var_label": "Field mới", "group_label": "Row Literals",
        "source_doctype": "AL Custom New Doc",
        "source_field": "custom_field_abc", "is_active": 1,
    })
    st.set_get_all("AL Variable Library", rows)
    st.set_meta_fields("AL Custom New Doc", [
        types.SimpleNamespace(fieldname="custom_field_abc", fieldtype="Data",
                              label="Field tuỳ chỉnh", options=""),
        types.SimpleNamespace(fieldname="section_1", fieldtype="Section Break",
                              label="Mục", options=""),
        types.SimpleNamespace(fieldname="child_table", fieldtype="Table",
                              label="Bảng con", options="AL Child"),
        types.SimpleNamespace(fieldname="link_field", fieldtype="Link",
                              label="Liên kết", options="Item"),
    ])
    original = getattr(st, "has_permission", None)
    st.has_permission = lambda doctype, ptype="read", *a, **k: True
    try:
        variables = api.get_rule_input_variables()
        found = [v for v in variables if v["name"] == "custom_field_moi"]
        assert len(found) == 1, variables
        assert found[0]["source_doctype"] == "AL Custom New Doc"
        assert found[0]["source_field"] == "custom_field_abc"
        assert found[0]["scope"] == rule_input.ROW_SCOPE
        assert found[0]["resolvable"] is True

        fields = api.get_rule_input_fields("AL Custom New Doc")
        names = [f["fieldname"] for f in fields]
        assert names == ["custom_field_abc", "link_field"], names
        assert fields[0]["label"] == "Field tuỳ chỉnh"
        assert fields[1]["options"] == "Item"

        # Thiếu quyền đọc doctype nguồn ⇒ [] (không lộ metadata).
        st.has_permission = lambda doctype, ptype="read", *a, **k: (
            doctype == "AL Rule")
        assert api.get_rule_input_fields("AL Custom New Doc") == []
    finally:
        if original is None:
            del st.has_permission
        else:
            st.has_permission = original


# ═══════════════════════════════════════════════════════════════════
# 6) UX1 2026-12-21 — thông báo tiếng Việt, bảng tra tổng quát, trường lạ
# ═══════════════════════════════════════════════════════════════════
class _VietErrorFilter(object):
    """Bắt lỗi frappe.throw để kiểm câu người đọc thấy."""

    def __init__(self):
        self.message = ""

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        if exc_type is None:
            return False
        self.message = str(exc)
        return True


def _assert_vi_expression_error(reason, expected_group, where=""):
    """Câu lỗi biểu thức phải tiếng Việt, ⛔ lọt tiếng Anh/mã kỹ thuật."""
    text = str(reason or "")
    assert text, "câu lỗi rỗng"
    needles = {
        "syntax": "chưa đúng cú pháp",
        "forbidden": "không được phép",
        "generic": "chưa hợp lệ",
    }
    assert needles[expected_group] in text, (where, expected_group, text)
    lowered = text.casefold()
    for english in (
        "syntaxerror", "invalid syntax", "forbidden", "not allowed",
        "dunder", "method call", "complex call", "subscript", "traceback",
        "valueerror", "typeerror",
    ):
        assert english not in lowered, (
            "lọt lỗi kỹ thuật tiếng Anh %r ở %s: %s"
            % (english, where, text))


def test_loi_bieu_thuc_tieng_viet_khong_lo_anh():
    logs = []
    original_logger = getattr(STUB, "logger", None)

    def _logger(*args, **kwargs):
        return types.SimpleNamespace(warning=lambda msg: logs.append(str(msg)))

    STUB.logger = _logger
    try:
        # Cú pháp hỏng.
        ok, reason = rule_engine.validate_condition_expression("width >= ")
        assert ok is False and reason
        _assert_vi_expression_error(reason, "syntax", "validate cú pháp")

        # Thành phần bị cấm (__import__, method call...).
        for unsafe in ("__import__('os').system('x')", "eval('1+1')",
                       "(1).__class__.__mro__"):
            ok, reason = rule_engine.validate_condition_expression(unsafe)
            assert ok is False and reason, (unsafe, ok, reason)
            _assert_vi_expression_error(reason, "forbidden", "validate " + unsafe)

        # evaluate_condition_expression cũng trả câu Việt, ⛔ str(exc).
        ok, reason = rule_engine.evaluate_condition_expression(
            "__import__('os')", {})
        assert ok is False and reason
        _assert_vi_expression_error(reason, "forbidden", "evaluate điều kiện")

        value, reason = rule_engine.evaluate_expression_value(
            "width >= ", {})
        assert value is None and reason
        _assert_vi_expression_error(reason, "syntax", "evaluate giá trị")

        # Lỗi kỹ thuật lạ ⇒ câu chung, nguyên văn vào log.
        logs.clear()
        generic = rule_engine.expression_error_message(
            ValueError("Internal Parser Failure"))
        _assert_vi_expression_error(generic, "generic", "lỗi lạ")
        rule_engine.validate_condition_expression("__import__('os')")
        assert any("Biểu thức" in line for line in logs), logs
    finally:
        if original_logger is None:
            if hasattr(STUB, "logger"):
                delattr(STUB, "logger")
        else:
            STUB.logger = original_logger


def test_validate_lookup_toan_tu_va_dong_loi_tieng_viet():
    # Toán tử lạ: liệt kê nhãn tiếng Việt, ⛔ mã tiếng Anh.
    with _VietErrorFilter() as caught:
        rule_engine.validate_lookup_rows(
            [{"operator": "regex", "key_field": "x", "result_value": 1}],
            "AL Rule")
    assert "chưa hỗ trợ" in caught.message, caught.message
    assert "lớn hơn" in caught.message and "trong khoảng" in caught.message, \
        caught.message
    assert "chứa" in caught.message, caught.message
    for english in ("between", "contains", "starts_with", "ends_with",
                    "is_empty", "not_in"):
        assert english not in caught.message, (
            "lộ mã toán tử tiếng Anh %r: %s" % (english, caught.message))

    # Biểu thức điều kiện lỗi: nêu rõ ô đang sửa + dòng + lý do Việt.
    with _VietErrorFilter() as caught:
        rule_engine.validate_lookup_rows(
            [{"condition_expr": "qty >=", "result_value": 1}], "AL Rule")
    assert "Biểu thức điều kiện chưa hợp lệ" in caught.message, caught.message
    # Dòng đã nêu ở đầu câu (`AL Rule dòng 1:`) — ⛔ lặp "dòng 1" lần nữa.
    assert "Biểu thức điều kiện dòng" not in caught.message, caught.message
    _assert_vi_expression_error(caught.message, "syntax", "lookup expr")


def test_lookup_khong_khop_dung_cau_dieu_kien_tong_quat():
    doc = ALRule()
    doc._data = {
        "is_active": 1, "rule_type": "LOOKUP", "result_type": "NUMBER",
        "input_variable": "", "input_scope": "GLOBAL",
        "input_expression": "", "input_label": "Độ dày kính",
        "lookup_rows": [
            {"condition_field": "width", "operator": ">", "key_field": 100,
             "result_value": 1},
            {"condition_expr": "qty >= 2", "result_value": 2},
        ],
    }
    doc.rule_type = "LOOKUP"
    doc.result_type = "NUMBER"
    doc.lookup_rows = doc._data["lookup_rows"]
    preview = doc.preview(50)
    message = preview.get("message") or ""
    assert "Chưa khớp dòng điều kiện nào" in message, message
    assert "Các điều kiện đang có" in message, message
    assert "trong/lớn hơn" not in message and "không có trong bảng tra" not in message, (
        "bảng điều kiện tổng quát ⛔ dùng câu bảng khoá cũ: %s" % message)
    assert "Nếu qty >= 2" in message, message

    # Bảng khoá thuần GIỮ câu cũ kèm danh sách khoá.
    legacy = ALRule()
    legacy._data = dict(doc._data, lookup_rows=[
        {"key_field": "LOWE", "result_value": 1},
        {"key_field": "CLEAR", "result_value": 2},
    ])
    legacy.rule_type = "LOOKUP"
    legacy.result_type = "NUMBER"
    legacy.lookup_rows = legacy._data["lookup_rows"]
    legacy_msg = legacy.preview("TINTED")["message"]
    assert "không có trong bảng tra" in legacy_msg, legacy_msg
    assert "LOWE" in legacy_msg and "CLEAR" in legacy_msg, legacy_msg


def test_condition_field_khong_ton_tai_bao_ro_va_khong_chan_oan_nguon_lien_ket():
    original_meta = dict(getattr(STUB, "meta_fields", {}))
    original_catalog = list(STUB.get_all_rows.get("AL Variable Library", []))
    try:
        STUB.set_meta_fields("AL Bom Item", [
            types.SimpleNamespace(fieldname="width", label="Chiều rộng"),
            types.SimpleNamespace(fieldname="color", label="Màu"),
        ])
        STUB.set_meta_fields("AL Glass Master", [
            types.SimpleNamespace(fieldname="custom_coating", label="Lớp phủ"),
        ])
        STUB.set_get_all("AL Variable Library", [{
            "name": "total_thick_mm", "var_name": "total_thick_mm",
            "var_label": "Độ dày kính", "group_label": "Row Literals",
            "source_doctype": "AL Glass Master",
            "source_field": "total_thick_mm", "is_active": 1,
        }])
        # Field hợp lệ trên dòng và trên doctype nguồn liên kết ⇒ cho qua.
        rule_engine.validate_lookup_rows([
            {"condition_field": "width", "operator": ">", "key_field": 1,
             "result_value": 1},
            {"condition_field": "custom_coating", "operator": "=",
             "key_field": "LowE", "result_value": 2},
            {"condition_field": "source.custom_coating", "operator": "=",
             "key_field": "LowE", "result_value": 3},
        ], "AL Rule")

        # Field không có trong metadata ⇒ báo đúng tên + dòng.
        with _VietErrorFilter() as caught:
            rule_engine.validate_lookup_rows([
                {"condition_field": "width", "key_field": "1",
                 "result_value": 1},
                {"condition_field": "field_khong_co", "key_field": "x",
                 "result_value": 2},
            ], "AL Rule")
        assert "Không tìm thấy trường «field_khong_co»" in caught.message, \
            caught.message
        assert "dòng 2" in caught.message, caught.message

        # Preview cũng nêu rõ trường lạ (⛔ im lặng "không khớp"),
        # và không làm hỏng cột kết quả của bảng.
        doc = ALRule()
        doc._data = {
            "is_active": 1, "rule_type": "LOOKUP", "result_type": "NUMBER",
            "input_variable": "", "input_scope": "GLOBAL",
            "input_expression": "", "input_label": "Giá trị",
            "lookup_rows": [
                {"condition_field": "field_khong_co", "operator": ">",
                 "key_field": 1, "result_value": 99},
            ],
        }
        doc.rule_type = "LOOKUP"
        doc.result_type = "NUMBER"
        doc.lookup_rows = doc._data["lookup_rows"]
        preview = doc.preview(5)
        assert "Không tìm thấy trường «field_khong_co»" in preview["message"], \
            preview["message"]
        assert preview["rows"][0]["result_text"], preview["rows"][0]
    finally:
        STUB.meta_fields = original_meta
        STUB.set_get_all("AL Variable Library", original_catalog)


def test_input_expression_suy_pham_vi_va_nhan_doc_duoc():
    original_meta = dict(getattr(STUB, "meta_fields", {}))
    original_catalog = list(STUB.get_all_rows.get("AL Variable Library", []))
    try:
        STUB.set_meta_fields("AL Bom Item", [
            types.SimpleNamespace(fieldname="width", label="Chiều rộng"),
        ])
        STUB.set_get_all("AL Variable Library", [{
            "name": "total_thick_mm", "var_name": "total_thick_mm",
            "var_label": "Độ dày kính", "group_label": "Row Literals",
            "source_doctype": "AL Glass Master",
            "source_field": "total_thick_mm", "is_active": 1,
        }])
        # Công thức đọc field dòng ⇒ ROW (vẫn cho chọn dòng nguồn).
        assert rule_input.infer_input_scope("width * 2") == rule_input.ROW_SCOPE
        assert rule_input.infer_input_scope("items.kinh.width + 1") == \
            rule_input.ROW_SCOPE
        assert rule_input.infer_input_scope("1 + 2") == rule_input.GLOBAL_SCOPE

        cfg = rule_input.rule_input_config({
            "input_variable": "", "input_expression": "width * 2",
            "input_scope": "GLOBAL", "input_label": "",
        })
        assert cfg["input_scope"] == rule_input.ROW_SCOPE, cfg
        assert cfg["input_label"] == rule_input.EXPRESSION_LABEL_FALLBACK, cfg

        # Tên biến đơn ⇒ gợi ý nhãn biến; công thức phức hợp ⇒ câu chung.
        assert rule_input.suggest_input_label(
            "total_thick_mm", "", variables=[
                {"name": "total_thick_mm", "var_label": "Độ dày kính",
                 "source_field": "total_thick_mm", "group_label": "Row Literals",
                }]) == "Độ dày kính"
        assert rule_input.suggest_input_label(
            "width * 2", "") == rule_input.EXPRESSION_LABEL_FALLBACK
        assert rule_input.suggest_input_label(
            "", "total_thick_mm", meta={"var_label": "Độ dày kính"}) == \
            "Độ dày kính"
        # Có cả biến lẫn công thức: công thức thắng ⇒ nhãn theo công thức.
        assert rule_input.suggest_input_label(
            "width * 2", "total_thick_mm",
            meta={"var_label": "Độ dày kính"}) == \
            rule_input.EXPRESSION_LABEL_FALLBACK

        # Lưu AL Rule chỉ khai công thức ⇒ input_scope tự lên ROW + nhãn đọc được.
        doc = ALRule()
        doc._data = {
            "is_active": 1, "rule_type": "CONSTANT", "result_type": "NUMBER",
            "constant_value": 1, "input_variable": "",
            "input_expression": "width * 2", "input_scope": "GLOBAL",
            "input_label": "",
        }
        doc.rule_type = "CONSTANT"
        doc.result_type = "NUMBER"
        doc.constant_value = 1
        doc.input_scope = "GLOBAL"
        doc.validate()
        assert doc.input_scope == rule_input.ROW_SCOPE, doc.input_scope
        assert doc.input_label == rule_input.EXPRESSION_LABEL_FALLBACK, \
            doc.input_label
    finally:
        STUB.meta_fields = original_meta
        STUB.set_get_all("AL Variable Library", original_catalog)


def _main():
    import traceback

    funcs = [(name, obj) for name, obj in sorted(globals().items())
             if name.startswith("test_") and callable(obj)]
    passed, failed = 0, []
    for name, fn in funcs:
        try:
            fn()
            print("  PASS  " + name)
            passed += 1
        except Exception:
            print("  FAIL  " + name)
            print("        " + traceback.format_exc().strip().replace(
                "\n", "\n        "))
            failed.append(name)
    print("\n" + "=" * 60)
    print("  TOTAL: %d  PASS: %d  FAIL: %d" % (len(funcs), passed, len(failed)))
    if failed:
        print("  FAILED: %s" % (failed,))
        sys.exit(1)
    print("  ALL TESTS PASSED")


if __name__ == "__main__":
    _main()
