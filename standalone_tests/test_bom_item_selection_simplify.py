# -*- coding: utf-8 -*-
"""Standalone test — Owner 2026-12-15: gọn AL Bom Item + chọn mã theo điều kiện.

Yêu cầu: `docs/huong-dan-chon-ma-bom-item.md` (cùng commit).

Phủ:
  (1) Lược đồ AL Bom Item: trường chết đã bỏ, trường giữ còn mô tả tiếng Việt,
      `item_selection_mode` chỉ còn Fixed/Rule, `rule_input_row` hiện rõ.
  (2) Chọn mã theo quy tắc — mô hình một khai báo (AL Rule.input_variable +
      input_scope): ROW/GLOBAL, nhiều vị trí kính khác độ dày/loại kính,
      dòng kính CHƯA chọn kính ⇒ thiếu nguồn (⛔ tra bằng 0), dòng nguồn
      không phải dòng kính, ROW đọc biến dòng KHÁC (item_code) trước khi
      resolve.
  (3) Cache key chuẩn hoá `(rule_code, input)` — ⛔ đụng khoá giữa 0/False,
      None/"" hay chuỗi/số khác kiểu.
  (4) LOOKUP so khớp bỏ khoảng trắng thừa + không phân biệt hoa/thường +
      số ↔ chuỗi số; dòng đầu thắng.
  (5) Validation lúc lưu AL Bom Set: rule phải ITEM + đang bật.
  (6) Patch `simplify_bom_item_selection` (Formula → Fixed/Rule,
      rule_input_expr → input_variable + rule_input_row; idempotent, dry_run
      chỉ đọc, biểu thức hỏng không chết migrate) và patch
      `cleanup_bom_item_formula_fields` xoá đăng ký field cũ.

CÁCH CHẠY (không cần site):
    PYTHONPATH=/home/nxc/myfrappe/apps/formula_builder:/home/nxc/myfrappe/apps/alumglass \\
        python3 standalone_tests/test_bom_item_selection_simplify.py
"""
import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
for _path in (_HERE, _REPO_ROOT):
    if _path not in sys.path:
        sys.path.insert(0, _path)

import test_phase_b_fbmax as base  # noqa: E402  (cài stub frappe)

STUB = base._STUB
BomOrchestrator = base.BomOrchestrator

from alumglass.al_formula_rules import rule_engine  # noqa: E402
import alumglass.engine.bom_orchestrator as eo  # noqa: E402
from alumglass.patches.v1_0 import (  # noqa: E402
    cleanup_bom_item_formula_fields as cleanup_patch,
    simplify_bom_item_selection as patch,
)


def _throw(*args, **kwargs):
    exc_type = kwargs.get("exc")
    for arg in args[1:]:
        if isinstance(arg, type) and issubclass(arg, BaseException):
            exc_type = arg
    raise (exc_type or STUB.ValidationError)(args[0] if args else "frappe.throw")


STUB.throw = _throw

SET_CALLS = []


def _db_set_value(doctype, name, field_or_dict, value=None, **kwargs):
    SET_CALLS.append((doctype, name, field_or_dict, value))


STUB.db.set_value = _db_set_value


# ═══════════════════════════════════════════════════════════════════
# (1) Lược đồ AL Bom Item
# ═══════════════════════════════════════════════════════════════════
REMOVED_FIELDS = (
    "allow_sales_override", "override_item_group", "allow_substitute",
    "substitute_item_group", "item_fallback", "price_type", "price_list",
    "fixed_price", "cut_fee_pct", "item_condition_formula",
    "rule_input_expr", "ctx_inject_prefix",
)
KEPT_FIELDS = (
    "slug", "category", "line_name", "is_active", "show_condition",
    "cost_bucket", "item_selection_mode", "item_code", "item_rule",
    "rule_input_row", "width", "height", "qty", "qty_helper_html",
    "calc_pattern", "input_vars", "price_base_item", "default_glass_master",
    "default_color", "supplier_location", "install_position", "cut_angle",
    "note", "rule_help_html",
)


def _bom_item_json():
    path = os.path.join(
        _REPO_ROOT, "alumglass", "al_bom_engine", "doctype", "al_bom_item",
        "al_bom_item.json")
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def test_schema_bo_truong_chet_giu_truong_dung():
    data = _bom_item_json()
    by_name = {f["fieldname"]: f for f in data["fields"]}
    for name in REMOVED_FIELDS:
        assert name not in by_name, "trường chết còn trong JSON: %s" % name
        assert name not in data["field_order"], "field_order còn: %s" % name
    for name in KEPT_FIELDS:
        assert name in by_name, "thiếu trường cần giữ: %s" % name
        assert name in data["field_order"], "field_order thiếu: %s" % name
        desc = (by_name[name].get("description") or "").strip()
        assert desc, "trường %s chưa có mô tả" % name
        has_vietnamese = any(
            ch in desc for ch in
            "ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợ"
            "úùủũụứừửữựýỳỷỹỵ")
        assert has_vietnamese, (
            "mô tả %s chưa phải tiếng Việt có dấu: %r" % (name, desc))


def test_schema_mode_va_o_chon_dong_nguon_hien():
    by_name = {f["fieldname"]: f for f in _bom_item_json()["fields"]}
    mode = by_name["item_selection_mode"]
    assert mode["options"] == "Fixed\nRule", mode
    assert "Formula" not in mode["options"], mode
    row = by_name["rule_input_row"]
    assert not row.get("hidden"), "ô chọn dòng nguồn phải hiện rõ: %r" % row
    assert not row.get("read_only"), "ô chọn dòng nguồn phải chọn được: %r" % row
    assert row["label"] == "Lấy dữ liệu từ dòng", row["label"]


# ═══════════════════════════════════════════════════════════════════
# (2) Engine — nhiều vị trí kính, loại/độ dày, thiếu kính, biến dòng khác
# ═══════════════════════════════════════════════════════════════════
def _glass_row(slug, line_name, width="1000", height="1000", qty="1"):
    return {
        "slug": slug, "line_name": line_name, "item_code": "",
        "price_base_item": "", "default_glass_master": "",
        "item_selection_mode": "Fixed", "category": "VL_KINH",
        "cost_bucket": "VL_KINH", "calc_pattern": "AREA",
        "width": width, "height": height, "qty": qty, "show_condition": "",
    }


def _rule_row(slug, line_name, rule_code, row_slug, category="VL_NHOM"):
    return {
        "slug": slug, "line_name": line_name, "item_code": "",
        "price_base_item": "", "default_glass_master": "",
        "item_selection_mode": "Rule", "item_rule": rule_code,
        "rule_input_row": row_slug, "category": category,
        "cost_bucket": category, "calc_pattern": "LENGTH_ONLY",
        "width": "1000", "height": "0", "qty": "1", "show_condition": "",
    }


def _fixed_alu_row():
    return {
        "slug": "nhom_tren", "line_name": "Nhôm trên", "item_code": "NHOM-01",
        "price_base_item": "", "default_glass_master": "",
        "item_selection_mode": "Fixed", "category": "VL_NHOM",
        "cost_bucket": "VL_NHOM", "calc_pattern": "LENGTH_ONLY",
        "width": "1000", "height": "0", "qty": "1", "show_condition": "",
    }


def _rule_by_item_code():
    return {
        "slug": "nep_theo_nhom", "line_name": "Nẹp theo mã nhôm",
        "item_code": "", "price_base_item": "", "default_glass_master": "",
        "item_selection_mode": "Rule", "item_rule": "RULE-BY-CODE",
        "rule_input_row": "nhom_tren", "category": "VL_NHOM",
        "cost_bucket": "VL_NHOM", "calc_pattern": "LENGTH_ONLY",
        "width": "1000", "height": "0", "qty": "1", "show_condition": "",
    }


def _run_multi_glass(glass_map, include_alu_rule=False, unselected_reason=False):
    base._prepare_orchestrator()
    st = STUB
    items = [
        _glass_row("kinh_tren", "Kính trên"),
        _glass_row("kinh_duoi", "Kính dưới"),
        _rule_row("nep_tren", "Nẹp trên", "RULE-THICK", "kinh_tren"),
        _rule_row("keo_duoi", "Keo dưới", "RULE-TYPE", "kinh_duoi",
                  category="VL_VTP"),
    ]
    if include_alu_rule:
        items.extend([_fixed_alu_row(), _rule_by_item_code()])
    st.set_doc("AL BOM Version", "ALBOMV-1", {
        "bom": "BOM-1",
        "bom_set_snapshot": json.dumps({"items": items}),
        "cost_template_snapshot": json.dumps({"items": []}),
    })
    st.set_doc("Quotation Item", "QI-0001", {
        "al_bom": "BOM-1", "al_bom_version": "ALBOMV-1", "parent": "QTN-1",
        "al_bom_vars": json.dumps({
            "extra_vars": {},
            "glass_master_map": glass_map,
        }),
    })
    st.set_get_all("Item", [
        {"name": "GM-A", "weight_per_unit": 20.0, "item_name": "Kính A"},
        {"name": "GM-B", "weight_per_unit": 25.0, "item_name": "Kính B"},
        {"name": "NEP-8", "weight_per_unit": 0.2, "item_name": "Nẹp 8"},
        {"name": "NEP-10", "weight_per_unit": 0.3, "item_name": "Nẹp 10"},
        {"name": "KEO-TT-01", "weight_per_unit": 0.1, "item_name": "Keo LOWE"},
        {"name": "KEO-TT-02", "weight_per_unit": 0.1, "item_name": "Keo DON"},
        {"name": "NHOM-01", "weight_per_unit": 1.2, "item_name": "Nhôm"},
    ])
    st.set_get_all("Item Price", [
        {"name": "IP-GM-A", "item_code": "GM-A",
         "price_list_rate": 300000, "price_list": "Standard Selling"},
        {"name": "IP-GM-B", "item_code": "GM-B",
         "price_list_rate": 350000, "price_list": "Standard Selling"},
        {"name": "IP-N8", "item_code": "NEP-8",
         "price_list_rate": 50000, "price_list": "Standard Selling"},
        {"name": "IP-N10", "item_code": "NEP-10",
         "price_list_rate": 60000, "price_list": "Standard Selling"},
        {"name": "IP-K1", "item_code": "KEO-TT-01",
         "price_list_rate": 45000, "price_list": "Standard Selling"},
        {"name": "IP-K2", "item_code": "KEO-TT-02",
         "price_list_rate": 30000, "price_list": "Standard Selling"},
        {"name": "IP-ALU", "item_code": "NHOM-01",
         "price_list_rate": 113000, "price_list": "Standard Selling"},
    ])
    st.set_get_all("AL Glass Master", [
        {"name": "GM-A", "glass_name": "Kính LowE 8 mm",
         "total_thick_mm": 8, "glass_type": "LOWE", "max_area_m2": 6.6},
        {"name": "GM-B", "glass_name": "Kính dán 10 mm",
         "total_thick_mm": 10, "glass_type": "DON", "max_area_m2": 6.6},
    ])
    st.set_get_all("AL Glass Type", [
        {"name": "LOWE", "type_name": "Low-E"},
        {"name": "DON", "type_name": "Kính dán"},
    ])
    st.set_get_all("AL Quantity Calc Method", [
        {"name": "AREA", "output_unit": "m²",
         "calc_pattern_name": "Tính theo diện tích"},
        {"name": "LENGTH_ONLY", "output_unit": "m",
         "calc_pattern_name": "Tính theo chiều dài"},
    ])
    st.set_get_all("AL Material Category", [
        {"name": "VL_KINH", "requires_glass_master": 1},
        {"name": "VL_NHOM"},
        {"name": "VL_VTP"},
    ])
    st.set_get_all("AL Variable Library", [])
    st.set_get_all("AL Variable Dimension Mapping", [])
    st.set_get_all("AL Pricing Dimension", [])
    st.set_get_all("AL Rule", [])
    st.set_doc("AL Rule", "RULE-THICK", {
        "rule_name": "Chọn nẹp theo độ dày kính",
        "result_type": "ITEM", "rule_type": "THRESHOLD",
        "input_variable": "total_thick_mm", "input_scope": "ROW",
        "input_label": "Độ dày kính", "input_unit": "mm",
        "threshold_rows": [
            {"from_value": 0, "to_value": 9, "result_item": "NEP-8"},
            {"from_value": 9, "to_value": 20, "result_item": "NEP-10"},
        ],
        "resolve": lambda value: (
            "NEP-8" if float(value) < 9 else "NEP-10"),
    })
    st.set_doc("AL Rule", "RULE-TYPE", {
        "rule_name": "Chọn keo theo loại kính",
        "result_type": "ITEM", "rule_type": "LOOKUP",
        "input_variable": "glass_type", "input_scope": "ROW",
        "input_label": "Loại kính", "input_unit": "",
        "lookup_rows": [
            {"key_field": "LOWE", "result_item": "KEO-TT-01"},
            {"key_field": "DON", "result_item": "KEO-TT-02"},
        ],
        "resolve": lambda value: (
            "KEO-TT-01" if str(value).strip().upper() == "LOWE"
            else "KEO-TT-02"),
    })
    st.set_doc("AL Rule", "RULE-BY-CODE", {
        "rule_name": "Chọn nẹp theo mã nhôm",
        "result_type": "ITEM", "rule_type": "LOOKUP",
        "input_variable": "item_code", "input_scope": "ROW",
        "input_label": "Mã nhôm", "input_unit": "",
        "lookup_rows": [
            {"key_field": "NHOM-01", "result_item": "NEP-8"},
        ],
        "resolve": lambda value: "NEP-8",
    })

    orch = BomOrchestrator("QI-0001")
    orch.b0_version_pinning()
    orch.b1_gather_inputs()
    orch.b2_prefetch_master_data()
    orch.b3_build_formulas()
    orch.b4_calculate_bom_items()
    return orch


def _line(orch, slug):
    for row in orch.bom_result:
        if row.get("slug") == slug:
            return row
    raise AssertionError("không có dòng %s" % slug)


def test_nhieu_vi_tri_kinh_khac_do_day_va_loai():
    """Mỗi vị trí kính dùng ĐÚNG độ dày/loại kính của vị trí đó."""
    orch = _run_multi_glass({
        "__slug__kinh_tren": "GM-A",   # 8 mm, LOWE
        "__slug__kinh_duoi": "GM-B",   # 10 mm, DON
    })
    assert _line(orch, "nep_tren")["item_code"] == "NEP-8", _line(orch, "nep_tren")
    assert _line(orch, "keo_duoi")["item_code"] == "KEO-TT-02", \
        _line(orch, "keo_duoi")
    assert _line(orch, "kinh_tren")["total_thick_mm"] == 8, _line(orch, "kinh_tren")
    assert _line(orch, "kinh_duoi")["glass_type"] == "DON", _line(orch, "kinh_duoi")
    # Đổi kính giữa 2 vị trí ⇒ kết quả đổi theo, ⛔ dùng giá trị cũ/stale.
    orch2 = _run_multi_glass({
        "__slug__kinh_tren": "GM-B",   # 10 mm, DON
        "__slug__kinh_duoi": "GM-A",   # 8 mm, LOWE
    })
    assert _line(orch2, "nep_tren")["item_code"] == "NEP-10", \
        _line(orch2, "nep_tren")
    assert _line(orch2, "keo_duoi")["item_code"] == "KEO-TT-01", \
        _line(orch2, "keo_duoi")


def test_dong_kinh_chua_chon_kinh_thi_bao_thieu_khong_tra_bang_0():
    """Kính chưa chọn ⇒ biến kính KHÔNG có giá trị (⛔ coi 0 là hợp lệ)."""
    orch = _run_multi_glass({})
    nep = _line(orch, "nep_tren")
    assert nep["item_code"] == "", nep
    assert nep["rule_source_missing"] == 1, nep
    assert nep["rule_missing_reason"] == "row_no_data", nep
    keo = _line(orch, "keo_duoi")
    assert keo["item_code"] == "", keo
    assert keo["rule_source_missing"] == 1, keo


def test_row_rule_doc_duoc_bien_dong_khac_truoc_khi_resolve():
    """Rule ROW trỏ dòng Fixed khác lấy `item_code` (dựng trước batch #5)."""
    orch = _run_multi_glass({
        "__slug__kinh_tren": "GM-A",
        "__slug__kinh_duoi": "GM-B",
    }, include_alu_rule=True)
    nep = _line(orch, "nep_theo_nhom")
    assert nep["item_code"] == "NEP-8", nep


def test_trace_raw_giu_dang_items_dong_cot():
    """API `explain_bom_line` đọc `rule_trace_raw` dạng items.<dòng>.<cột>."""
    orch = _run_multi_glass({
        "__slug__kinh_tren": "GM-A",
        "__slug__kinh_duoi": "GM-B",
    })
    raw = _line(orch, "nep_tren")["rule_trace_raw"]
    assert raw.startswith("items.kinh_tren.total_thick_mm = 8 →"), raw
    assert "RULE-THICK" in raw and "NEP-8" in raw, raw


# ═══════════════════════════════════════════════════════════════════
# (3) Cache key chuẩn hoá
# ═══════════════════════════════════════════════════════════════════
def test_cache_key_khong_dung_khoa_gia_tri_khac_kieu():
    key = eo._rule_cache_key
    assert key("R", 0) != key("R", False), "0 và False ⛔ dùng chung khoá"
    assert key("R", None) != key("R", ""), "None và chuỗi rỗng khác nhau"
    assert key("R", "10") == key("R", 10) == key("R", " 10.0 ")
    assert key("R", "LOWE") == key("R", "  lowe  ")
    assert key("R", "A  B") == key("R", "a b")
    assert key("R", "") != key("R", "0")

    mapping = {key("R", 0): "ZERO", key("R", False): "FALSE",
               key("R", "10"): "TEN"}
    assert eo._rule_cache_get(mapping, "R", 0) == "ZERO"
    assert eo._rule_cache_get(mapping, "R", False) == "FALSE"
    assert eo._rule_cache_get(mapping, "R", 10.0) == "TEN"
    # Tương thích khoá thô cũ do caller/test điền tay.
    assert eo._rule_cache_get({("R", 10): "OLD"}, "R", 10) == "OLD"


# ═══════════════════════════════════════════════════════════════════
# (4) LOOKUP — chuẩn hoá khoảng trắng/hoa-thường/số
# ═══════════════════════════════════════════════════════════════════
def test_lookup_khop_bo_khoang_trang_va_khong_phan_biet_hoa_thuong():
    rows = [
        {"key_field": "  LowE  ", "result_item": "KEO-01"},
        {"key_field": " DON ", "result_item": "KEO-02"},
    ]
    assert rule_engine.match_lookup_row(rows, "lowe")["result_item"] == "KEO-01"
    assert rule_engine.match_lookup_row(rows, "LOWE")["result_item"] == "KEO-01"
    assert rule_engine.match_lookup_row(rows, "don")["result_item"] == "KEO-02"
    assert rule_engine.match_lookup_row(rows, "A  B") is None
    # Khoảng trắng giữa chuỗi cũng gộp.
    rows2 = [{"key_field": "Kính   dán", "result_item": "K"}]
    assert rule_engine.match_lookup_row(rows2, "kính dán")["result_item"] == "K"
    # Dòng đầu tiên khớp thắng.
    rows3 = [{"key_field": "a", "result_item": "FIRST"},
             {"key_field": "A", "result_item": "SECOND"}]
    assert rule_engine.match_lookup_row(rows3, "A")["result_item"] == "FIRST"


def test_lookup_so_va_chuoi_so_khop_nhau():
    rows = [{"key_field": 10, "result_item": "R10"}]
    assert rule_engine.match_lookup_row(rows, "10")["result_item"] == "R10"
    assert rule_engine.match_lookup_row(rows, 10.0)["result_item"] == "R10"
    assert rule_engine.match_lookup_row(rows, " 10.00 ")["result_item"] == "R10"
    assert rule_engine.match_lookup_row(rows, "11") is None
    assert rule_engine.match_lookup_row([{"key_field": "None", "result_item": "X"}],
                                        None) is None


# ═══════════════════════════════════════════════════════════════════
# (5) Validation quy tắc chọn mã khi lưu
# ═══════════════════════════════════════════════════════════════════
def _item(rule_code, slug="nep"):
    return base.FakeDoc({
        "slug": slug, "idx": 2, "line_name": "Nẹp",
        "item_selection_mode": "Rule", "item_rule": rule_code,
        "rule_input_row": "kinh_tren",
    })


def _rule_meta_rows(rows):
    base._reset_stub()
    STUB.set_get_all("AL Rule", rows)


def test_validate_chan_rule_dang_tat():
    from alumglass.al_bom_engine.doctype.al_bom_item.al_bom_item import (
        assert_item_rules_hop_le)
    _rule_meta_rows([{"name": "RULE-TAT", "rule_name": "Nẹp tắt",
                      "result_type": "ITEM", "is_active": 0}])
    try:
        assert_item_rules_hop_le([_item("RULE-TAT")])
    except STUB.ValidationError as exc:
        assert "đang tắt" in str(exc), str(exc)
        assert "Nẹp tắt" in str(exc), str(exc)
    else:
        raise AssertionError("rule tắt ⛔ được chặn")


def test_validate_chan_rule_sai_loai_va_cho_rule_hop_le():
    from alumglass.al_bom_engine.doctype.al_bom_item.al_bom_item import (
        assert_item_rules_hop_le)
    _rule_meta_rows([
        {"name": "RULE-GIA", "rule_name": "Giá màu",
         "result_type": "NUMBER", "is_active": 1},
        {"name": "RULE-OK", "rule_name": "Nẹp hợp lệ",
         "result_type": "ITEM", "is_active": 1},
    ])
    try:
        assert_item_rules_hop_le([_item("RULE-GIA")])
    except STUB.ValidationError as exc:
        msg = str(exc)
        assert "Giá màu" in msg and "RULE-GIA" not in msg, msg
        assert "Quy tắc chọn mã" in msg and "Mã vật tư" in msg, msg
        assert "Mã cố định / Theo quy tắc" not in msg, msg
        assert "Formula" not in msg, msg
    else:
        raise AssertionError("rule NUMBER ⛔ được chặn")
    assert_item_rules_hop_le([_item("RULE-OK")])  # ⛔ throw


# ═══════════════════════════════════════════════════════════════════
# (6) Patch chuyển dữ liệu
# ═══════════════════════════════════════════════════════════════════
VARIABLES = [
    {"name": "glass_thick", "group_label": "Row Literals",
     "var_label": "Độ dày kính (tên cũ)",
     "source_doctype": "AL Glass Master", "source_field": "total_thick_mm"},
    {"name": "total_thick_mm", "group_label": "Row Literals",
     "var_label": "Độ dày kính",
     "source_doctype": "AL Glass Master", "source_field": "total_thick_mm"},
    {"name": "glass_type", "group_label": "Row Literals",
     "var_label": "Loại kính",
     "source_doctype": "AL Glass Master", "source_field": "glass_type"},
    {"name": "width", "group_label": "Row Literals",
     "var_label": "Chiều rộng"},
]


def _apply_calls_to_rows():
    """Áp `set_value` vào dữ liệu stub — mô phỏng DB sau 1 lượt patch."""
    for doctype, name, fields, value in SET_CALLS:
        rows = STUB.get_all_rows.get(doctype) or []
        for row in rows:
            if row.get("name") != name:
                continue
            if isinstance(fields, dict):
                row.update(fields)
            else:
                row[fields] = value


def _patch_setup(items, rules=None):
    base._reset_stub()
    SET_CALLS.clear()
    STUB.set_get_all("AL Bom Item", list(items))
    STUB.set_get_all("AL Rule", list(rules or []))
    STUB.set_get_all("AL Variable Library", list(VARIABLES))


def test_patch_formula_sang_fixed_hoac_rule():
    _patch_setup(items=[
        {"name": "I1", "slug": "a", "item_selection_mode": "Formula",
         "item_code": "ITEM-1", "item_rule": "", "rule_input_expr": "",
         "rule_input_row": ""},
        {"name": "I2", "slug": "b", "item_selection_mode": "Formula",
         "item_code": "", "item_rule": "RULE-X", "rule_input_expr": "",
         "rule_input_row": ""},
        {"name": "I3", "slug": "c", "item_selection_mode": "Formula",
         "item_code": "", "item_rule": "", "rule_input_expr": "",
         "rule_input_row": ""},
        {"name": "I4", "slug": "d", "item_selection_mode": "Fixed",
         "item_code": "ITEM-2", "item_rule": "", "rule_input_expr": "",
         "rule_input_row": ""},
    ], rules=[])
    plan = patch.build_plan()
    modes = {u["name"]: u["value"] for u in plan["mode_updates"]}
    assert modes == {"I1": "Fixed", "I2": "Rule", "I3": "Fixed"}, modes
    summary = patch.execute()
    assert summary["modes_written"] == 3, summary
    mode_calls = [c for c in SET_CALLS if c[2] == "item_selection_mode"]
    assert {c[1]: c[3] for c in mode_calls} == {
        "I1": "Fixed", "I2": "Rule", "I3": "Fixed"}, mode_calls


def test_patch_chuyen_rule_input_expr_sang_bien_va_dong_nguon():
    _patch_setup(
        items=[
            {"name": "I1", "slug": "nep_tren", "item_selection_mode": "Rule",
             "item_code": "", "item_rule": "RULE-NEP",
             "rule_input_expr": "items.kinh_tren.glass_thick",
             "rule_input_row": ""},
            {"name": "I2", "slug": "nep_duoi", "item_selection_mode": "Rule",
             "item_code": "", "item_rule": "RULE-NEP",
             "rule_input_expr": "items.kinh_duoi.glass_thick",
             "rule_input_row": "kinh_giu"},
        ],
        rules=[
            {"name": "RULE-NEP", "result_type": "ITEM", "input_variable": "",
             "input_scope": "", "input_label": ""},
        ])
    plan = patch.build_plan()
    assert len(plan["rule_updates"]) == 1, plan
    update = plan["rule_updates"][0]
    assert update["rule"] == "RULE-NEP", update
    assert update["input_variable"] == "total_thick_mm", update
    assert update["input_scope"] == "ROW", update
    assert update["input_label"] == "Độ dày kính", update
    rows = {u["name"]: u["value"] for u in plan["row_updates"]}
    assert rows == {"I1": "kinh_tren"}, \
        "chỉ điền dòng nguồn đang trống, giữ dòng đã có: %r" % rows

    summary = patch.execute()
    assert summary["rules_written"] == 1, summary
    assert summary["item_rows_written"] == 1, summary
    _apply_calls_to_rows()
    # Chạy lần 2: idempotent — không ghi thêm.
    SET_CALLS.clear()
    summary2 = patch.execute()
    assert summary2["rules_written"] == 0, summary2
    assert summary2["modes_written"] == 0, summary2
    assert SET_CALLS == [], SET_CALLS


def test_patch_giu_khai_bao_quy_tac_da_co():
    _patch_setup(
        items=[
            {"name": "I1", "slug": "nep", "item_selection_mode": "Rule",
             "item_code": "", "item_rule": "RULE-NEP",
             "rule_input_expr": "items.kinh_tren.glass_type",
             "rule_input_row": ""},
        ],
        rules=[
            {"name": "RULE-NEP", "result_type": "ITEM",
             "input_variable": "glass_type", "input_scope": "ROW",
             "input_label": "Loại kính"},
        ])
    plan = patch.build_plan()
    assert plan["rule_updates"] == [], plan
    assert plan["row_updates"] == [{
        "doctype": "AL Bom Item", "name": "I1",
        "field": "rule_input_row", "value": "kinh_tren"}], plan
    summary = patch.execute()
    assert summary["rules_written"] == 0, summary
    assert summary["item_rows_written"] == 1, summary


def test_patch_bieu_thuc_hong_khong_chet_migrate_va_ghi_bo_qua():
    _patch_setup(
        items=[
            {"name": "I1", "slug": "a", "item_selection_mode": "Rule",
             "item_code": "", "item_rule": "RULE-A",
             "rule_input_expr": "glass_thick", "rule_input_row": ""},
            {"name": "I2", "slug": "b", "item_selection_mode": "Rule",
             "item_code": "", "item_rule": "RULE-B",
             "rule_input_expr": "items.kinh_tren.width", "rule_input_row": ""},
            {"name": "I3", "slug": "c", "item_selection_mode": "Rule",
             "item_code": "", "item_rule": "RULE-C",
             "rule_input_expr": "items.kinh_tren.glass_thick",
             "rule_input_row": ""},
            {"name": "I4", "slug": "d", "item_selection_mode": "Rule",
             "item_code": "", "item_rule": "RULE-C",
             "rule_input_expr": "items.kinh_duoi.glass_type",
             "rule_input_row": ""},
        ],
        rules=[
            {"name": "RULE-A", "result_type": "ITEM", "input_variable": "",
             "input_scope": "", "input_label": ""},
            {"name": "RULE-B", "result_type": "ITEM", "input_variable": "",
             "input_scope": "", "input_label": ""},
            {"name": "RULE-C", "result_type": "ITEM", "input_variable": "",
             "input_scope": "", "input_label": ""},
        ])
    summary = patch.execute()
    # `width` là biến trong AL Variable Library ⇒ nay đọc được (mọi field),
    # nên RUle-B + dòng I2 được điền; dòng biểu thức hỏng (I1) và 2 dòng
    # nhiều cột khác nhau (RULE-C) vẫn bị bỏ qua an toàn.
    assert summary["rules_written"] == 1, summary
    assert summary["item_rows_written"] == 1, summary
    written_rule = [c for c in SET_CALLS if c[0] == "AL Rule"]
    assert written_rule and written_rule[0][1] == "RULE-B", written_rule
    assert written_rule[0][2]["input_variable"] == "width", written_rule
    reasons = " | ".join(
        "%s:%s" % (s.get("rule") or s.get("row"), s.get("reason"))
        for s in summary["skipped_detail"])
    assert "items.<dòng>.<cột>" in reasons, reasons
    assert "nhiều cột" in reasons, reasons


def test_patch_chi_doc_dry_run_va_chiu_bang_thieu():
    _patch_setup(
        items=[{"name": "I1", "slug": "a",
                "item_selection_mode": "Formula", "item_code": "X",
                "item_rule": "", "rule_input_expr": "",
                "rule_input_row": ""}],
        rules=[])
    summary = patch.dry_run()
    assert summary["dry_run"] is True, summary
    assert summary["modes_to_update"] == 1, summary
    assert summary["modes_written"] == 0, summary
    assert SET_CALLS == [], SET_CALLS

    base._reset_stub()
    orig_get_all = STUB.get_all
    STUB.get_all = lambda *a, **k: None
    try:
        summary = patch.execute()
        assert summary["modes_written"] == 0, summary
        assert any("không đọc được" in s.get("reason", "")
                   for s in summary["skipped_detail"]), summary
    finally:
        STUB.get_all = orig_get_all


# ═══════════════════════════════════════════════════════════════════
# (6b) Patch dọn AL Formula Field
# ═══════════════════════════════════════════════════════════════════
def test_cleanup_xoa_dang_ky_field_cu_va_giu_field_khac():
    base._reset_stub()
    STUB.set_doc("DocType", "AL Formula Field", {"name": "AL Formula Field"})
    STUB.set_get_all("AL Formula Field", [
        {"name": "FF-1", "target_doctype": "AL BOM", "child_table": "items",
         "fieldname": "item_condition_formula"},
        {"name": "FF-2", "target_doctype": "AL BOM", "child_table": "items",
         "fieldname": "rule_input_expr"},
        {"name": "FF-3", "target_doctype": "AL BOM", "child_table": "items",
         "fieldname": "width"},
        {"name": "FF-4", "target_doctype": "AL Accessory Set",
         "child_table": "items", "fieldname": "rule_input_expr"},
    ])
    deleted = []
    STUB.delete_doc = lambda doctype, name, *a, **k: deleted.append(
        (doctype, name))
    result = cleanup_patch.execute()
    assert result["deleted"] == 2, result
    assert sorted(deleted) == [
        ("AL Formula Field", "FF-1"), ("AL Formula Field", "FF-2")], deleted
    # Chạy lần 2 sau khi bản ghi đã xoá (mô phỏng) ⇒ không xoá thêm.
    STUB.set_get_all("AL Formula Field", [
        {"name": "FF-3", "target_doctype": "AL BOM", "child_table": "items",
         "fieldname": "width"},
    ])
    deleted.clear()
    result2 = cleanup_patch.execute()
    assert result2["deleted"] == 0 and deleted == [], (result2, deleted)


# ═══════════════════════════════════════════════════════════════════
# Runner
# ═══════════════════════════════════════════════════════════════════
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
            failed.append(name)
            print("  FAIL  " + name)
            print("        " + traceback.format_exc().strip().replace(
                "\n", "\n        "))
    print("\n" + "=" * 60)
    print("  TOTAL: %d  PASS: %d  FAIL: %d" % (len(funcs), passed,
                                              len(failed)))
    if failed:
        print("  FAILED: %s" % (failed,))
        raise SystemExit(1)
    print("  ALL TESTS PASSED")


if __name__ == "__main__":
    _main()
