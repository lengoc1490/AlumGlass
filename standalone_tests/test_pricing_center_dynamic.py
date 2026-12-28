"""Test thuần Python cho phần Pricing Center mở rộng (2026-12-19).

Không cần site Frappe: nạp `alumglass/api/pricing_center.py` với stub tối thiểu
và kiểm các quy tắc động, không hardcode:
  - Tách mô tả/thông số khi tải lại Quotation; tách điều khoản/ghi chú.
  - Người lập phiếu: chỉ dùng field Link→User sẵn có trên Quotation.
  - Thuế suất VAT đọc từ mẫu Sales Taxes and Charges Template / dòng thuế.
  - Dòng vật tư Excel tính đúng Rộng/Cao/Dày/Dài, SL, Tổng SL, KL.
  - Quotation Item → dòng Pricing Center giữ kết quả đã lưu, không bắt tính lại.

CÁCH CHẠY (không cần site):
    python3 standalone_tests/test_pricing_center_dynamic.py
"""

import datetime
import importlib.util
import json
import os
import sys
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
_MODULE_PATH = os.path.join(_REPO_ROOT, "alumglass", "api", "pricing_center.py")


class _Throw(Exception):
    pass


def _load_module():
    frappe_mod = types.ModuleType("frappe")

    class ValidationError(Exception):
        pass

    class PermissionError(Exception):
        pass

    def _throw(message, *args, **kwargs):
        raise _Throw(message)

    frappe_mod.ValidationError = ValidationError
    frappe_mod.PermissionError = PermissionError
    frappe_mod.throw = _throw
    frappe_mod.whitelist = lambda *a, **k: (a[0] if a and callable(a[0]) else (lambda fn: fn))
    frappe_mod._ = lambda text: text
    frappe_mod.has_permission = lambda *a, **k: True
    frappe_mod.get_all = lambda *a, **k: []
    frappe_mod.get_list = lambda *a, **k: []
    frappe_mod.get_doc = lambda *a, **k: None
    frappe_mod.new_doc = lambda *a, **k: None
    frappe_mod.session = types.SimpleNamespace(user="tester@example.com")
    frappe_mod.get_traceback = lambda: ""
    frappe_mod.log_error = lambda *a, **k: None
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[],
    )
    frappe_mod.db = types.SimpleNamespace(
        # DocType/record mặc định coi như tồn tại (stub cũ không có `exists`;
        # thêm với giá trị False làm các cổng `db.exists("DocType", …)` chặn oan).
        exists=lambda *a, **k: True,
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
    )

    utils_mod = types.ModuleType("frappe.utils")
    utils_mod.cint = lambda value=0: int(value or 0)
    utils_mod.escape_html = lambda value: str(value or "")
    utils_mod.flt = lambda value=0, precision=None: float(value or 0)

    def _getdate(value):
        if isinstance(value, (datetime.date, datetime.datetime)):
            return value
        return datetime.date.fromisoformat(str(value)[:10])

    utils_mod.getdate = _getdate
    utils_mod.today = lambda: "2026-12-19"

    saved = {name: sys.modules.get(name) for name in ("frappe", "frappe.utils")}
    sys.modules["frappe"] = frappe_mod
    sys.modules["frappe.utils"] = utils_mod
    try:
        spec = importlib.util.spec_from_file_location(
            "alumglass_pricing_center_dynamic_under_test", _MODULE_PATH)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module, frappe_mod
    finally:
        for name, previous in saved.items():
            if previous is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = previous


def test_split_description_and_params():
    module, _ = _load_module()
    raw = (
        "<p>Cửa đi mở quay 2 cánh</p>"
        "<p><strong>Thông số:</strong> Rộng: 1200 · Cao: 2200</p>"
    )
    desc, params = module._split_description_and_params(raw)
    assert desc == "Cửa đi mở quay 2 cánh", desc
    assert params == "Rộng: 1200 · Cao: 2200", params
    desc2, params2 = module._split_description_and_params("<p>Chỉ có mô tả</p>")
    assert desc2 == "Chỉ có mô tả" and params2 == ""
    assert module._split_description_and_params("") == ("", "")


def test_find_prepared_by_field_meta_only():
    module, _ = _load_module()
    meta = types.SimpleNamespace(fields=[
        types.SimpleNamespace(fieldname="customer", fieldtype="Link", options="Customer", label="Customer"),
        types.SimpleNamespace(fieldname="custom_prepared_by", fieldtype="Link", options="User", label="Người lập phiếu"),
    ])
    assert module._find_prepared_by_field(meta) == "custom_prepared_by"
    meta2 = types.SimpleNamespace(fields=[
        types.SimpleNamespace(fieldname="owner", fieldtype="Link", options="User", label="Owner"),
    ])
    # ⛔ không tự lấy `owner` làm field Người lập phiếu khi Quotation chưa có field riêng.
    assert module._find_prepared_by_field(meta2) == ""
    assert module._find_prepared_by_field(types.SimpleNamespace(fields=[])) == ""


def test_template_tax_rate_dynamic():
    module, frappe_mod = _load_module()
    rows = [
        {"charge_type": "On Net Total", "rate": 8},
        {"charge_type": "On Previous Row Amount", "rate": 2},
    ]
    frappe_mod.get_all = lambda *a, **k: rows
    assert module._template_tax_rate("VAT 10%") == 10
    frappe_mod.get_all = lambda *a, **k: [{"charge_type": "On Net Total", "rate": 5}]
    assert module._template_tax_rate("VAT 5%") == 5
    frappe_mod.get_all = lambda *a, **k: []
    assert module._template_tax_rate("VAT 0%") == 0


def test_quotation_vat_rate_from_doc():
    module, frappe_mod = _load_module()
    frappe_mod.get_all = lambda *a, **k: [{"charge_type": "On Net Total", "rate": 8}]
    doc = {"taxes_and_charges": "VAT 8%", "taxes": []}
    assert module._quotation_vat_rate(doc) == 8
    doc2 = {"taxes": [{"charge_type": "On Net Total", "rate": 10}]}
    assert module._quotation_vat_rate(doc2) == 10
    doc3 = {"total": 1000, "total_taxes_and_charges": 80, "taxes": []}
    assert module._quotation_vat_rate(doc3) == 8


def test_row_materials_xlsx_rows_dimensions_and_kl():
    module, _ = _load_module()
    result = {
        "lines": [
            {
                "item_code": "KINH-01", "item_name": "Kính cường lực", "cost_bucket": "VL_KINH",
                "width": 1200, "height": 2200, "qty": 2, "total_qty": 4,
                "unit": "Tấm", "unit_price": 100, "line_total": 400,
                "color": "WHITE", "supplier_location": "NM", "install_position": "Tầng 2", "note": "Ghi chú",
            },
            {
                "item_code": "NHOM-01", "item_name": "Thanh nhôm", "cost_bucket": "VL_NHOM",
                "width": 6000, "height": 0, "qty": 2, "total_qty": 2,
                "unit": "kg", "weight_per_unit": 1.2, "unit_price": 50, "line_total": 100,
            },
            {
                "item_code": "PK-01", "item_name": "Ốc vít", "cost_bucket": "VL_PK",
                "qty": 4, "total_qty": 4, "unit": "Cái", "unit_price": 10, "line_total": 40,
            },
        ],
    }
    row = {"qty": 2, "product_name": "Cửa", "result": result}
    rows = module._row_materials_xlsx_rows(row, 1)
    assert len(rows) == 3, rows
    glass, alu, acc = rows
    assert glass["kind"] if "kind" in glass else True
    assert glass["width"] == 1200 and glass["height"] == 2200, glass
    assert glass["total_sl"] == 4, glass
    assert glass["total_length"] is None, "kính/tấm 2D không có Tổng Dài m²"
    assert abs(glass["kl"] - 1200 * 2200 / 1_000_000 * 4) < 1e-9, glass
    assert glass["amount"] == 800, glass
    assert alu["width"] is None and alu["length"] == 6000, alu
    assert alu["total_sl"] == 4, alu
    assert alu["total_length"] == 6000 * 4 / 1000, alu
    assert abs(alu["kl"] - 6000 * 4 / 1000 * 1.2) < 1e-9, alu
    assert acc["length"] is None and acc["width"] is None and acc["total_length"] is None, acc
    assert acc["kl"] == 8, "phụ kiện: KL = Tổng SL"
    assert acc["total_sl"] == 8, acc


def test_quotation_item_to_row_keeps_saved_result():
    module, _ = _load_module()
    result = {
        "lines": [{"item_code": "KINH-01", "qty": 1, "total_qty": 1, "unit_price": 100, "line_total": 100}],
        "cost_template": {"GIA_BAN": 500000, "GIA_VAT": 540000},
        "total_weight": 12.5,
    }
    item = {
        "name": "QI-1", "item_code": "SP-01", "item_name": "Cửa nhôm",
        "customer_item_code": "KH-SP", "qty": 2, "uom": "Bộ", "rate": 500000,
        "amount": 1000000,
        "description": "<p>Cửa mô tả</p><p><strong>Thông số:</strong> Rộng: 1200</p>",
        "al_bom": "BOM-01", "al_bom_version": "V1",
        "al_bom_vars": json.dumps({"W_mm": 1200}),
        "al_bom_result": json.dumps(result, ensure_ascii=False),
        "al_calc_status": "Success", "image": "/files/a.png",
    }
    row = module._quotation_item_to_row(item, 1)
    assert row["calc_status"] == "priced", row
    assert row["description"] == "Cửa mô tả", row
    assert row["params_text"] == "Rộng: 1200", row
    assert row["result"]["cost_template"]["GIA_BAN"] == 500000, row
    assert row["al_bom_result"], row
    assert row["vars"] == {"W_mm": 1200}, row
    assert row["unit_price"] == 500000 and row["amount"] == 1000000, row
    assert row["item_image"] == "/files/a.png", row
    assert row["weight_kg"] == 12.5, row
    # Dòng chưa có kết quả nhưng lỗi đã lưu ⇒ giữ trạng thái lỗi kèm câu xử lý.
    bad = dict(item, al_bom_result="", al_calc_error="BOM thiếu giá", al_calc_status="Failed")
    row_bad = module._quotation_item_to_row(bad, 2)
    assert row_bad["calc_status"] == "error", row_bad
    assert "BOM thiếu giá" in row_bad["note"], row_bad


def test_quotation_item_to_row_syncs_legacy_product_uom():
    """Yêu cầu 26/12/2026: chỉ ĐVT cũ rỗng/Nos/nos/NOS/kg đổi về AL BOM.uom;
    UOM hợp lệ (m, m2, m², Kg, Cái…) giữ nguyên."""
    module, _ = _load_module()
    item = {
        "name": "QI-1", "item_code": "SP-01", "item_name": "Cửa",
        "qty": 1, "al_bom": "BOM-01", "al_bom_vars": "{}",
    }
    for legacy in ("", "Nos", "Nos ", "nos", "NOS", "kg"):
        row = module._quotation_item_to_row(
            dict(item, uom=legacy), 1, bom_uoms={"BOM-01": ""})
        assert row["uom"] == "Bộ", (legacy, row["uom"])
    for valid in ("m", "m2", "m²", "Kg", "Cái", "Set"):
        row = module._quotation_item_to_row(
            dict(item, uom=valid), 1, bom_uoms={"BOM-01": ""})
        assert row["uom"] == valid, (valid, row["uom"])
    # AL BOM đã khai ĐVT riêng ⇒ đồng bộ theo AL BOM, ⛔ ép về Bộ.
    row = module._quotation_item_to_row(
        dict(item, uom="Nos"), 1, bom_uoms={"BOM-01": "Cái"})
    assert row["uom"] == "Cái", row["uom"]
    # ĐVT không có trong UOM master ⇒ không hợp lệ, fallback về AL BOM.uom.
    row = module._quotation_item_to_row(
        dict(item, uom="Không tồn tại"), 1, bom_uoms={"BOM-01": "Cái"},
        uom_master={"bộ": "Bộ", "cái": "Cái"})
    assert row["uom"] == "Cái", row["uom"]
    row = module._quotation_item_to_row(
        dict(item, uom="Không tồn tại"), 1, bom_uoms={"BOM-01": "Bộ"},
        uom_master={"bộ": "Bộ"})
    assert row["uom"] == "Bộ", row["uom"]


def test_update_quotation_cleans_numeric_vars_and_syncs_uom():
    """Yêu cầu 26/12/2026: lưu báo giá làm sạch al_bom_vars + đồng bộ ĐVT Bộ."""
    module, frappe_mod = _load_module()
    draft = _FakeQuotationDoc("QTN-01", {
        "docstatus": 0, "company": "CT1", "party_name": "KH-CU", "items": [],
    })
    _setup_update_stubs(module, draft, uoms=())
    created = []

    def _exists(doctype, name, *a, **kw):
        if doctype == "UOM" and name == "Bộ":
            return any(u.get("uom_name") == "Bộ" for u in created)
        if doctype == "Quotation":
            return name == "QTN-01"
        return doctype in ("Customer", "Price List", "User", "Currency")

    def _get_doc(*a, **kw):
        if len(a) == 1 and isinstance(a[0], dict):
            values = dict(a[0])
            doc = _FakeQuotationDoc(values.get("uom_name"), values)

            def _insert(ignore_permissions=False):
                created.append(dict(values))
                return doc

            doc.insert = _insert
            return doc
        return base_get_doc(*a, **kw)

    base_get_doc = frappe_mod.get_doc
    frappe_mod.db.exists = _exists
    frappe_mod.get_doc = _get_doc
    module._bom_uom_map = lambda names: {"BOM-1": ""}
    module._variable_type_map = lambda: {
        "W_mm": "Float", "H_mm": "Float", "n_panel": "Int",
        "loai_kinh": "Select",
    }
    row = _sample_quotation_row()
    row.update({
        "uom": "Nos",
        "al_bom_vars": json.dumps({
            "W_mm": "1.200,5", "n_panel": "2", "loai_kinh": "Low-E",
            "extra_vars": {"H_mm": "2200"},
        }, ensure_ascii=False),
    })
    result = module.update_quotation_from_rows(
        quotation="QTN-01", customer="KH-1", transaction_date="2026-12-26",
        rows=json.dumps([row]),
    )
    assert result["quotation"] == "QTN-01" and result["updated"] is True, result
    assert [u.get("uom_name") for u in created] == ["Bộ"], created
    saved = draft.get("items")[0]
    assert saved["uom"] == "Bộ", saved
    parsed = json.loads(saved["al_bom_vars"])
    assert parsed["W_mm"] == 1200.5 and isinstance(parsed["W_mm"], float), parsed
    assert parsed["n_panel"] == 2 and isinstance(parsed["n_panel"], int), parsed
    assert parsed["loai_kinh"] == "Low-E", parsed
    assert parsed["extra_vars"]["H_mm"] == 2200.0, parsed

    # AL BOM khai ĐVT khác ⇒ dòng cũ Nos về theo AL BOM; ĐVT hợp lệ giữ nguyên.
    draft2 = _FakeQuotationDoc("QTN-01", {
        "docstatus": 0, "company": "CT1", "items": [],
    })
    _setup_update_stubs(module, draft2, uoms=("Bộ", "Cái"))
    module._bom_uom_map = lambda names: {"BOM-1": "Cái"}
    row2 = _sample_quotation_row()
    row2["uom"] = "Nos"
    module.update_quotation_from_rows(
        quotation="QTN-01", customer="KH-1", transaction_date="2026-12-26",
        rows=json.dumps([row2]),
    )
    assert draft2.get("items")[0]["uom"] == "Cái", draft2.get("items")[0]

    draft3 = _FakeQuotationDoc("QTN-01", {
        "docstatus": 0, "company": "CT1", "items": [],
    })
    _setup_update_stubs(module, draft3, uoms=("Bộ", "Cái"))
    module._bom_uom_map = lambda names: {"BOM-1": "Bộ"}
    row3 = _sample_quotation_row()
    row3["uom"] = "Cái"
    module.update_quotation_from_rows(
        quotation="QTN-01", customer="KH-1", transaction_date="2026-12-26",
        rows=json.dumps([row3]),
    )
    assert draft3.get("items")[0]["uom"] == "Cái", draft3.get("items")[0]


def test_quotation_quote_info_splits_terms_and_prepared():
    module, frappe_mod = _load_module()
    frappe_mod.db = types.SimpleNamespace(
        get_value=lambda doctype, name, field=None, *a, **k: {
            ("Project", "PRJ-1", "project_name"): "Công trình A",
            ("User", "u@example.com", "full_name"): "Nguyễn Văn A",
        }.get((doctype, name, field), name if field is None else None),
    )

    class _Doc(dict):
        pass

    doc = _Doc({
        "name": "QTN-001", "party_name": "KH-1", "customer_name": "Công ty A",
        "contact_person": "CT-1", "contact_display": "Anh Minh", "contact_mobile": "0900",
        "contact_email": "a@b.c", "transaction_date": "2026-12-19",
        "valid_till": "2027-01-18", "project": "PRJ-1",
        "customer_address": "ADDR-1", "address_display": "123 Đường A",
        "selling_price_list": "Bảng giá bán", "currency": "VND",
        "taxes_and_charges": "VAT 8%", "payment_terms_template": "", "terms":
            "<p><strong>Điều khoản thanh toán</strong><br>30 ngày</p><p>Ghi chú giao hàng</p>",
        "custom_prepared_by": "u@example.com", "status": "Draft", "docstatus": 0,
        "grand_total": 1080000,
    })
    frappe_mod.get_all = lambda *a, **k: [{"charge_type": "On Net Total", "rate": 8}]
    info = module._quotation_quote_info(doc, "custom_prepared_by")
    assert info["customer"] == "KH-1" and info["customer_display"] == "Công ty A", info
    assert info["prepared_by"] == "u@example.com" and info["prepared_by_name"] == "Nguyễn Văn A", info
    assert info["payment_terms"] == "30 ngày", info
    assert info["note"] == "Ghi chú giao hàng", info
    assert info["price_list"] == "Bảng giá bán" and info["currency"] == "VND", info
    assert info["validity_days"] == 30, info
    assert info["vat_rate"] == 8, info
    assert info["project_display"] == "Công trình A", info
    # Không có field riêng ⇒ đọc owner để hiển thị Người lập phiếu.
    doc["custom_prepared_by"] = ""
    doc["owner"] = "creator@example.com"
    info2 = module._quotation_quote_info(doc, "")
    assert info2["prepared_by"] == "creator@example.com", info2


def test_default_validity_days_reads_config():
    module, frappe_mod = _load_module()
    frappe_mod.db = types.SimpleNamespace(
        get_single_value=lambda doctype, field: 45 if (doctype, field) == ("CRM Settings", "default_valid_till") else None,
    )
    days, source = module._default_validity_days()
    assert days == 45 and source == "CRM Settings", (days, source)
    frappe_mod.db = types.SimpleNamespace(get_single_value=lambda *a, **k: 0)
    days2, source2 = module._default_validity_days()
    assert days2 >= 28 and source2 == "ERPNext", (days2, source2)


def test_line_group_kind_and_thickness():
    module, _ = _load_module()
    assert module._line_group_kind({"width": 1200, "height": 2200}) == "area"
    assert module._line_group_kind({"width": 6000}) == "length"
    assert module._line_group_kind({"unit": "kg"}) == "length"
    assert module._line_group_kind({"unit": "Cái"}) == "count"
    assert module._line_thickness({"total_thick_mm": 20}) == 20
    assert module._line_thickness({"glass_thick": 10}) == 10
    assert module._line_thickness({}) is None


def test_xlsx_color_and_bucket_fallbacks():
    """Excel không phơi mã màu/nhóm thô; lấy cả aluminum_color từ vars."""
    module, frappe_mod = _load_module()
    assert module._xlsx_color_label("WHITE", {}) == "Chưa có tên màu"
    assert module._xlsx_color_label("WHITE", {"WHITE": "Trắng"}) == "Trắng"
    assert module._xlsx_color_label("Màu xanh", {}) == "Màu xanh"
    assert module._xlsx_color_label("", {}) == ""
    assert module._xlsx_bucket_label("VL_NHOM", {}, {}) == "Nhóm khác"
    assert module._xlsx_bucket_label("", {}, {}) == "Nhóm khác"
    assert module._xlsx_bucket_label(
        "VL_NHOM", {"VL_NHOM": "Vật liệu nhôm"}, {}
    ) == "Vật liệu nhôm"
    # Nhãn trùng mã thô ⇒ vẫn là «Nhóm khác».
    assert module._xlsx_bucket_label(
        "VL_NHOM", {"VL_NHOM": "VL_NHOM"}, {}
    ) == "Nhóm khác"

    class _Meta:
        @staticmethod
        def has_field(fieldname):
            return fieldname == "color_name"

    def _get_all(doctype, filters=None, fields=None, limit_page_length=0, **kw):
        if doctype == "AL Color Standard":
            wanted = (filters or {}).get("name", ["in", []])[1]
            rows = [
                {"name": "WHITE", "color_name": "Trắng"},
                {"name": "DARK", "color_name": "Đen"},
            ]
            return [row for row in rows if row["name"] in wanted]
        return []

    frappe_mod.get_meta = lambda doctype: _Meta()
    frappe_mod.get_all = _get_all
    rows = [{
        "item_name": "Cửa", "qty": 1,
        "al_bom_vars": json.dumps({"aluminum_color": "WHITE"}),
        "result": {"lines": [
            {"cost_bucket": "VL_NHOM", "color": ""},
            {"cost_bucket": "VL_PK", "color": "WHITE"},
            {"cost_bucket": "VL_KINH", "color": "DARK"},
        ]},
    }]
    mapping = module._xlsx_color_label_map(rows)
    assert mapping.get("WHITE") == "Trắng" and mapping.get("DARK") == "Đen", mapping
    lines = module._row_materials_xlsx_rows(rows[0], 1)
    assert lines[0]["color"] == "WHITE", "dòng nhôm phải fallback aluminum_color"
    assert lines[1]["color"] == "WHITE"
    assert lines[2]["color"] == "DARK"
    print("ok - Excel: fallback màu/nhóm có nghĩa, gom aluminum_color từ vars")


def test_xlsx_write_quote_sheets_shared_description_and_labels():
    """Workbook Excel: diễn giải đủ Kính/Phụ kiện/Thông số, mã màu/nhóm không lộ thô."""
    module, frappe_mod = _load_module()

    def _get_all(doctype, filters=None, fields=None, limit_page_length=0, **kw):
        wanted = (filters or {}).get("name", ["in", []])
        names = wanted[1] if isinstance(wanted, list) and len(wanted) > 1 else []
        if doctype == "AL Accessory Set" and "ACC-DRAHO" in names:
            return [{"name": "ACC-DRAHO", "set_code": "ACC-DRAHO", "set_name": "Bộ phụ kiện Draho"}]
        if doctype == "AL Color Standard" and "WHITE" in names:
            return [{"name": "WHITE", "color_name": "Trắng"}]
        if doctype in ("AL Cost Bucket",):
            return [{
                "name": "VL_NHOM", "bucket_code": "VL_NHOM", "bucket_name": "Vật liệu nhôm",
                "bucket_role": "", "parent_bucket": "", "report_group": "",
                "source_type": "", "sort_order": 1,
            }]
        return []

    frappe_mod.get_all = _get_all
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: fieldname == "color_name", fields=[],
    )

    result = {
        "lines": [
            {
                "item_code": "KINH-01", "item_name": "Kính cường lực 10mm",
                "cost_bucket": "VL_KINH", "is_glass_row": 1,
                "glass_master": "GM-01", "glass_master_name": "Kính cường lực 10mm",
                "width": 1200, "height": 2200, "qty": 1, "total_qty": 2.64,
                "unit": "m²", "unit_price": 100, "line_total": 264, "color": "GREEN",
            },
            {
                "item_code": "NHOM-01", "item_name": "Thanh nhôm",
                "cost_bucket": "VL_NHOM", "width": 6000, "height": 0,
                "qty": 1, "total_qty": 1, "unit": "m", "unit_price": 100,
                "line_total": 100, "color": "",
            },
            {
                "item_code": "LA-01", "item_name": "Vật tư lạ",
                "cost_bucket": "VL_LA", "qty": 1, "total_qty": 1,
                "unit": "cái", "unit_price": 50, "line_total": 50, "color": "",
            },
        ],
        "cost_template": {"GIA_BAN": 1000},
    }
    row = {
        "item_code": "SP-01", "item_name": "Cửa đi 2 cánh",
        "description": "Cửa đi mở trong", "params_text": "Rộng: 1200",
        "qty": 1, "uom": "Bộ", "price_before_vat": 1000, "amount": 1000,
        "calc_status": "priced", "al_bom": "BOM-CUA",
        "al_bom_vars": json.dumps({"_accessory_set": "ACC-DRAHO", "aluminum_color": "WHITE"}),
        "result": result,
    }

    # openpyxl giả tối giản: đủ để chạy `_xlsx_write_quote_sheets` và soi ô.
    class _Cell:
        def __init__(self, value=None):
            self.value = value
            self.font = None
            self.fill = None
            self.alignment = None
            self.number_format = ""

    class _Row:
        def __init__(self, values=None):
            self.cells = [_Cell(v) for v in (values or [])]

        def __iter__(self):
            return iter(self.cells)

        def __getitem__(self, idx):
            return self.cells[idx]

    class _Dims(dict):
        def __missing__(self, key):
            value = types.SimpleNamespace(width=0)
            self[key] = value
            return value

    class _Sheet:
        def __init__(self):
            self.title = ""
            self.rows = []
            self.column_dimensions = _Dims()

        @property
        def max_row(self):
            return len(self.rows)

        def append(self, values):
            self.rows.append(_Row(values if isinstance(values, (list, tuple)) else [values]))

        def cell(self, row, column):
            while len(self.rows) < row:
                self.rows.append(_Row([]))
            target = self.rows[row - 1]
            while len(target.cells) < column:
                target.cells.append(_Cell(None))
            return target.cells[column - 1]

        def iter_rows(self, min_row=1, min_col=1, max_col=None):
            for item in self.rows[min_row - 1:]:
                cells = item.cells
                end = max_col if max_col is not None else len(cells)
                yield [
                    cells[i] if i < len(cells) else _Cell(None)
                    for i in range(min_col - 1, end)
                ]

    class _Workbook:
        def __init__(self):
            self.worksheets = []
            self.active = self._add()

        def _add(self):
            sheet = _Sheet()
            self.worksheets.append(sheet)
            return sheet

        def create_sheet(self, title):
            sheet = self._add()
            sheet.title = title
            return sheet

    openpyxl_mod = types.ModuleType("openpyxl")
    openpyxl_mod.Workbook = _Workbook
    styles_mod = types.ModuleType("openpyxl.styles")
    styles_mod.Alignment = lambda **kw: kw
    styles_mod.Font = lambda **kw: kw
    styles_mod.PatternFill = lambda *a, **kw: kw
    utils_mod = types.ModuleType("openpyxl.utils")
    utils_mod.get_column_letter = lambda idx: "C%d" % idx
    openpyxl_mod.styles = styles_mod
    openpyxl_mod.utils = utils_mod
    frappe_utils = types.ModuleType("frappe.utils")
    frappe_utils.flt = lambda value=0, precision=None: float(value or 0)
    frappe_utils.getdate = lambda value: value
    saved_mods = {
        name: sys.modules.get(name)
        for name in ("openpyxl", "openpyxl.styles", "openpyxl.utils", "frappe", "frappe.utils")
    }
    sys.modules["openpyxl"] = openpyxl_mod
    sys.modules["openpyxl.styles"] = styles_mod
    sys.modules["openpyxl.utils"] = utils_mod
    sys.modules["frappe"] = frappe_mod
    sys.modules["frappe.utils"] = frappe_utils
    try:
        wb = _Workbook()
        module._xlsx_write_quote_sheets(wb, {"currency": "VND", "vat_rate": 8}, [row])
    finally:
        for name, previous in saved_mods.items():
            if previous is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = previous

    sheet1, sheet2 = wb.worksheets[0], wb.worksheets[1]
    data_row = next(r for r in sheet1.rows if len(r.cells) > 4 and r.cells[2].value == "SP-01")
    full_desc = str(data_row.cells[4].value)
    assert "Kính: Kính cường lực 10mm" in full_desc, full_desc
    assert "Phụ kiện: Bộ phụ kiện Draho" in full_desc, full_desc
    assert "Thông số: Rộng: 1200" in full_desc, full_desc
    assert "ACC-DRAHO" not in full_desc and "GM-01" not in full_desc
    # Sheet 2: dòng nhôm lấy màu từ aluminum_color → tên màu; nhóm đã map đọc được.
    sheet2_rows = sheet2.rows[1:]
    nhom_row = next(r for r in sheet2_rows if str(r.cells[3].value) == "NHOM-01")
    assert nhom_row.cells[2].value == "Vật liệu nhôm", nhom_row.cells[2].value
    assert nhom_row.cells[14].value == "Trắng", nhom_row.cells[14].value
    kinh_row = next(r for r in sheet2_rows if str(r.cells[3].value) == "KINH-01")
    assert kinh_row.cells[2].value == "Nhóm khác", kinh_row.cells[2].value
    assert kinh_row.cells[14].value == "Chưa có tên màu", kinh_row.cells[14].value
    la_row = next(r for r in sheet2_rows if str(r.cells[3].value) == "LA-01")
    assert la_row.cells[2].value == "Nhóm khác", la_row.cells[2].value
    assert la_row.cells[14].value == "", la_row.cells[14].value
    print("ok - Excel: diễn giải đủ Kính/Phụ kiện/Thông số, fallback màu/nhóm có nghĩa")


def test_payment_terms_template_text_vietnamese_due_date():
    """Mốc hạn ERPNext (enum tiếng Anh) phải thành câu tiếng Việt, ⛔ enum thô."""
    module, frappe_mod = _load_module()

    def _rows_for(rows):
        frappe_mod.get_all = lambda *a, **k: rows

    _rows_for([{
        "payment_term": "Trả sau", "description": "", "invoice_portion": 100,
        "due_date_based_on": "Day(s) after invoice date", "credit_days": 30,
        "credit_months": 0,
    }])
    text = module._payment_terms_template_text("PT")
    assert "30 ngày sau ngày hoá đơn" in text, text
    assert "Day(s)" not in text, text

    _rows_for([{
        "payment_term": "Trả sau", "description": "", "invoice_portion": 100,
        "due_date_based_on": "Day(s) after the end of the invoice month",
        "credit_days": 15, "credit_months": 0,
    }])
    text2 = module._payment_terms_template_text("PT")
    assert "15 ngày sau cuối tháng hoá đơn" in text2, text2
    assert "invoice month" not in text2, text2

    _rows_for([{
        "payment_term": "Trả sau", "description": "", "invoice_portion": 100,
        "due_date_based_on": "Month(s) after the end of the invoice month",
        "credit_days": 0, "credit_months": 1,
    }])
    text3 = module._payment_terms_template_text("PT")
    assert "1 tháng sau cuối tháng hoá đơn" in text3, text3

    # Mô tả có sẵn được ưu tiên; enum lạ không lọt ra chữ khách đọc.
    _rows_for([{
        "payment_term": "Trả sau", "description": "Theo hợp đồng", "invoice_portion": 100,
        "due_date_based_on": "Some future enum", "credit_days": 0, "credit_months": 0,
    }])
    assert "Theo hợp đồng" in module._payment_terms_template_text("PT")
    _rows_for([{
        "payment_term": "Trả sau", "description": "", "invoice_portion": 100,
        "due_date_based_on": "Some future enum", "credit_days": 0, "credit_months": 0,
    }])
    text4 = module._payment_terms_template_text("PT")
    assert "Some future enum" not in text4, text4
    assert "thoả thuận" in text4, text4


def test_version_names_map_and_quotation_row_label():
    module, frappe_mod = _load_module()
    frappe_mod.get_all = lambda doctype, **k: (
        [{"name": "BOM-1-v1.0-261219", "version_name": "v1.0"}]
        if doctype == "AL BOM Version" else []
    )
    mapping = module._version_names_map(["BOM-1-v1.0-261219", "MISSING"])
    assert mapping == {"BOM-1-v1.0-261219": "v1.0"}, mapping
    item = {
        "name": "QI-1", "item_code": "SP-01", "item_name": "Cửa nhôm",
        "qty": 1, "uom": "Bộ", "rate": 1, "amount": 1,
        "al_bom": "BOM-01", "al_bom_version": "BOM-1-v1.0-261219",
        "al_bom_vars": "{}", "al_bom_result": "",
    }
    row = module._quotation_item_to_row(item, 1, "", mapping)
    assert row["al_bom_version"] == "BOM-1-v1.0-261219", row
    assert row["al_bom_version_name"] == "v1.0", row


def test_cost_line_labels_and_link_title_field():
    module, frappe_mod = _load_module()
    frappe_mod.get_all = lambda doctype, **k: (
        [
            {"line_code": "X_TPL", "line_label": "Khoản mục mẫu"},
            {"line_code": "GIA_BAN", "line_label": "Giá bán thực tế"},
        ]
        if doctype == "AL Cost Template Item" else [{"name": "ITEM-1", "item_name": "Van"}]
    )
    labels = module._cost_line_labels()
    assert labels.get("X_TPL") == "Khoản mục mẫu", labels
    # Nhãn thật từ mẫu tính giá thắng bộ nhãn chuẩn fallback.
    assert labels.get("GIA_BAN") == "Giá bán thực tế", labels
    assert module._link_title_field("Item") == "item_name"
    display = module._link_display_map("Item", ["ITEM-1"])
    assert display == {"ITEM-1": "Van"}, display


def test_get_bom_detail_display_labels_for_links_and_row_slug():
    """Bảng chi tiết BOM: nhóm chi phí ra tên, «Lấy dữ liệu từ dòng» ra tên dòng."""
    module, frappe_mod = _load_module()

    class _Bom(dict):
        name = "BOM-CUA"

    bom = _Bom({"current_version": "", "items": [
        {
            "slug": "kinh_tren", "line_name": "Kính trên",
            "item_selection_mode": "Fixed", "rule_input_row": "",
            "cost_bucket": "VL_NHOM",
        },
        {
            "slug": "kinh_duoi", "line_name": "Kính dưới",
            "item_selection_mode": "Rule", "rule_input_row": "kinh_tren",
            "cost_bucket": "VL_KINH",
        },
        {
            "slug": "khong_ten", "line_name": "",
            "item_selection_mode": "Rule", "rule_input_row": "khong_ten",
            "cost_bucket": "VL_LA",
        },
    ]})

    fields = [
        types.SimpleNamespace(fieldname="slug", label="Mã dòng", fieldtype="Data", options="", precision=None),
        types.SimpleNamespace(fieldname="line_name", label="Tên dòng", fieldtype="Data", options="", precision=None),
        types.SimpleNamespace(fieldname="item_selection_mode", label="Cách chọn mã",
                              fieldtype="Select", options="Fixed\nRule", precision=None),
        types.SimpleNamespace(fieldname="rule_input_row", label="Lấy dữ liệu từ dòng",
                              fieldtype="Select", options="", precision=None),
        types.SimpleNamespace(fieldname="cost_bucket", label="Nhóm chi phí",
                              fieldtype="Link", options="AL Cost Bucket", precision=None),
    ]

    def _meta(doctype):
        if doctype == "AL Bom Item":
            return types.SimpleNamespace(has_field=lambda f: True, fields=fields)
        return types.SimpleNamespace(has_field=lambda f: True, fields=[])

    def _get_all(doctype, filters=None, fields=None, **kw):
        if doctype == "AL Cost Bucket":
            wanted = (filters or {}).get("name", ["in", []])
            names = wanted[1] if isinstance(wanted, list) and len(wanted) > 1 else []
            rows = [
                {"name": "VL_NHOM", "bucket_name": "Vật liệu nhôm"},
                {"name": "VL_KINH", "bucket_name": "Vật liệu kính"},
            ]
            return [r for r in rows if r["name"] in names]
        return []

    frappe_mod.get_meta = _meta
    frappe_mod.get_all = _get_all
    frappe_mod.get_doc = lambda doctype, name: bom
    frappe_mod.db = types.SimpleNamespace(
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
        exists=lambda *a, **k: True,
    )

    data = module.get_bom_detail("BOM-CUA")
    items = data["items"]
    assert len(items) == 3, items
    assert items[0]["cost_bucket__display"] == "Vật liệu nhôm", items[0]
    assert items[1]["cost_bucket__display"] == "Vật liệu kính", items[1]
    assert items[1]["rule_input_row__display"] == "Kính trên", items[1]
    # Dòng chưa đặt tên vẫn có nhãn đọc được, ⛔ slug thô.
    assert items[2]["rule_input_row__display"] == "Dòng 3", items[2]
    # Nhóm không tra được tên ⇒ để trống display để client hiện «Chưa có tên»,
    # ⛔ trả mã nhóm thô làm nhãn.
    assert items[2]["cost_bucket__display"] == "", items[2]


def test_xlsx_quote_sheets_new_columns_order_and_fallback():
    """Excel 4 sheet đợt 2026-12-19: cột Chi tiết vật tư mới, thứ tự nhóm, Mã KH = Mã SP."""
    module, frappe_mod = _load_module()

    def _get_all(doctype, filters=None, fields=None, limit_page_length=0, **kw):
        wanted = (filters or {}).get("name", ["in", []])
        names = wanted[1] if isinstance(wanted, list) and len(wanted) > 1 else []
        if doctype == "AL Cost Bucket":
            items = [
                {"name": "VL_NHOM", "bucket_code": "VL_NHOM", "bucket_name": "Vật liệu nhôm",
                 "bucket_role": "", "parent_bucket": "", "report_group": "", "source_type": "", "sort_order": 1},
                {"name": "VL_KINH", "bucket_code": "VL_KINH", "bucket_name": "Vật liệu kính",
                 "bucket_role": "", "parent_bucket": "", "report_group": "", "source_type": "", "sort_order": 2},
            ]
            return items
        if doctype == "AL Color Standard":
            rows = [{"name": "WHITE", "color_name": "Trắng sứ"}]
            return [r for r in rows if r["name"] in names]
        if doctype == "AL Cost Template Item":
            return [
                {"line_code": "TONG_VL", "line_label": "Tổng vật liệu",
                 "cost_bucket": "TONG_VL", "is_subtotal": 1},
                {"line_code": "GIA_BAN", "line_label": "Giá bán chưa VAT",
                 "cost_bucket": "GIA_BAN", "is_pre_vat_price": 1},
            ]
        return []

    frappe_mod.get_all = _get_all
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=(lambda f: f == "color_name") if doctype == "AL Color Standard" else (lambda f: True),
        fields=[],
    )

    result = {
        "lines": [
            {
                "item_code": "NHOM-01", "item_name": "Thanh nhôm", "cost_bucket": "VL_NHOM",
                "width": 2400, "height": 0, "thickness": 1.4,
                "qty": 2, "total_qty": 4.8, "unit": "m", "weight_per_unit": 1.2,
                "unit_price": 100000, "line_total": 480000, "color": "",
                "supplier_location": "CT", "install_position": "Cánh mở", "cut_angle": "45°",
            },
            {
                "item_code": "KINH-01", "item_name": "Kính cường lực", "cost_bucket": "VL_KINH",
                "width": 1200, "height": 1800, "total_thick_mm": 10,
                "qty": 1, "total_qty": 2.16, "unit": "m²",
                "unit_price": 500000, "line_total": 1080000, "color": "GREEN",
                "supplier_location": "NM",
            },
        ],
        "cost_template": {"TONG_VL": 1770000, "GIA_BAN": 2000000},
    }
    row = {
        "item_code": "SP-01", "item_name": "Cửa đi 2 cánh",
        "description": "Cửa đi mở trong", "qty": 2, "uom": "Bộ",
        "price_before_vat": 2000000, "amount": 4000000, "calc_status": "priced",
        "customer_product_code": "",
        "al_bom_vars": json.dumps({"aluminum_color": "WHITE"}),
        "result": result,
    }

    class _Cell:
        def __init__(self, value=None):
            self.value = value
            self.font = None
            self.fill = None
            self.alignment = None
            self.number_format = ""

    class _Row:
        def __init__(self, values=None):
            self.cells = [_Cell(v) for v in (values or [])]

        def __iter__(self):
            return iter(self.cells)

        def __getitem__(self, idx):
            return self.cells[idx]

    class _Dims(dict):
        def __missing__(self, key):
            value = types.SimpleNamespace(width=0)
            self[key] = value
            return value

    class _Sheet:
        def __init__(self):
            self.title = ""
            self.rows = []
            self.column_dimensions = _Dims()

        @property
        def max_row(self):
            return len(self.rows)

        def append(self, values):
            self.rows.append(_Row(values if isinstance(values, (list, tuple)) else [values]))

        def cell(self, row, column):
            while len(self.rows) < row:
                self.rows.append(_Row([]))
            target = self.rows[row - 1]
            while len(target.cells) < column:
                target.cells.append(_Cell(None))
            return target.cells[column - 1]

        def iter_rows(self, min_row=1, min_col=1, max_col=None):
            for item in self.rows[min_row - 1:]:
                cells = item.cells
                end = max_col if max_col is not None else len(cells)
                yield [
                    cells[i] if i < len(cells) else _Cell(None)
                    for i in range(min_col - 1, end)
                ]

    class _Workbook:
        def __init__(self):
            self.worksheets = []
            self.active = self._add()

        def _add(self):
            sheet = _Sheet()
            self.worksheets.append(sheet)
            return sheet

        def create_sheet(self, title):
            sheet = self._add()
            sheet.title = title
            return sheet

    openpyxl_mod = types.ModuleType("openpyxl")
    openpyxl_mod.Workbook = _Workbook
    styles_mod = types.ModuleType("openpyxl.styles")
    styles_mod.Alignment = lambda **kw: kw
    styles_mod.Font = lambda **kw: kw
    styles_mod.PatternFill = lambda *a, **kw: kw
    utils_mod = types.ModuleType("openpyxl.utils")
    utils_mod.get_column_letter = lambda idx: "C%d" % idx
    openpyxl_mod.styles = styles_mod
    openpyxl_mod.utils = utils_mod
    frappe_utils = types.ModuleType("frappe.utils")
    frappe_utils.flt = lambda value=0, precision=None: float(value or 0)
    frappe_utils.getdate = lambda value: value
    saved_mods = {
        name: sys.modules.get(name)
        for name in ("openpyxl", "openpyxl.styles", "openpyxl.utils", "frappe", "frappe.utils")
    }
    sys.modules["openpyxl"] = openpyxl_mod
    sys.modules["openpyxl.styles"] = styles_mod
    sys.modules["openpyxl.utils"] = utils_mod
    sys.modules["frappe"] = frappe_mod
    sys.modules["frappe.utils"] = frappe_utils
    try:
        wb = _Workbook()
        module._xlsx_write_quote_sheets(wb, {"currency": "VND", "vat_rate": 0}, [row])
    finally:
        for name, previous in saved_mods.items():
            if previous is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = previous

    assert module._supplier_location_label("Kho A") == "Kho A"
    assert module._supplier_location_label("") == ""
    assert module._xlsx_metric_value(0) == "—"
    assert module._xlsx_metric_value(None) == "—"
    assert module._xlsx_metric_value(1.5) == 1.5

    sheet1, sheet2, sheet3, sheet4 = wb.worksheets
    # Sheet 1: Mã KH trống ⇒ đúng Mã SP.
    data_row = next(r for r in sheet1.rows if len(r.cells) > 4 and r.cells[2].value == "SP-01")
    assert data_row.cells[1].value == "SP-01", data_row.cells[1].value
    assert data_row.cells[2].value == "SP-01", data_row.cells[2].value

    # Sheet 2: thứ tự cột mới + giá trị theo nhóm vật tư.
    header2 = [c.value for c in sheet2.rows[0].cells]
    assert header2 == [
        "STT", "Sản phẩm", "Nhóm chi phí", "Mã vật tư", "Tên vật tư",
        "Rộng (mm)", "Cao (mm)", "Dày (mm)", "SL", "Tổng SL", "Tổng Dài (m)",
        "Trọng lượng (kg/m)", "KL", "ĐVT", "Màu sắc", "Nơi cấp",
        "Vị trí lắp đặt", "Góc cắt", "Ghi chú", "Đơn giá", "Thành tiền",
    ], header2
    assert header2.index("Tổng Dài (m)") == header2.index("Tổng SL") + 1
    assert header2.index("ĐVT") == header2.index("KL") + 1
    assert "Dài (mm)" not in header2
    nhom_row = next(r for r in sheet2.rows[1:] if r.cells[3].value == "NHOM-01")
    assert nhom_row.cells[2].value == "Vật liệu nhôm"
    assert nhom_row.cells[5].value == 2400 and nhom_row.cells[6].value == "—", "0/trống ⇒ «—»"
    assert nhom_row.cells[7].value == 1.4, "nhôm có Dày"
    assert nhom_row.cells[8].value == 2 and nhom_row.cells[9].value == 4
    assert abs(nhom_row.cells[10].value - 9.6) < 1e-9, "Tổng Dài (m) nhôm = Rộng x Tổng SL / 1000"
    assert abs(nhom_row.cells[12].value - 11.52) < 1e-6, "KL không kèm đơn vị"
    assert nhom_row.cells[13].value == "m", "ĐVT sau KL"
    assert nhom_row.cells[14].value == "Trắng sứ"
    assert nhom_row.cells[15].value == "CT" and nhom_row.cells[16].value == "Cánh mở"
    assert nhom_row.cells[17].value == "45°"
    kinh_row = next(r for r in sheet2.rows[1:] if r.cells[3].value == "KINH-01")
    assert kinh_row.cells[5].value == 1200 and kinh_row.cells[6].value == 1800
    assert kinh_row.cells[7].value == "—", "kính không điền Dày dù có total_thick_mm"
    assert kinh_row.cells[10].value == "—", "kính/tấm 2D không có Tổng Dài"
    assert abs(kinh_row.cells[12].value - 4.32) < 1e-6, "KL kính = Rộng x Cao x Tổng SL / 1.000.000"
    assert kinh_row.cells[13].value == "m²"
    assert kinh_row.cells[14].value == "Chưa có tên màu", "không phơi mã màu GREEN"
    assert kinh_row.cells[15].value == "NM", "Nơi cấp giữ viết tắt NM"
    # Ghi chú đơn vị dưới bảng.
    sheet2_text = " ".join(str(c.value) for r in sheet2.rows for c in r.cells)
    assert "Tổng Dài (m) chỉ tính cho vật tư dạng dài" in sheet2_text
    assert "kính và tấm 2D" in sheet2_text
    assert "«—» = không có số liệu" in sheet2_text
    for r in sheet2.rows[1:]:
        values = [str(c.value) for c in r.cells]
        assert "VL_NHOM" not in values and "VL_KINH" not in values
        assert "GREEN" not in values and "WHITE" not in values
        # CT/NM là nhãn viết tắt đúng của Nơi cấp (Owner 2026-12-21) — vẫn phải
        # là nhãn người dùng thấy, không phải mã kỹ thuật khác.
        assert "VL_NHOM" not in values and "VL_KINH" not in values

    # Sheet 3 ở trên Sheet 4: Chi tiết theo nhóm chi phí trước Cấu trúc chi phí.
    assert sheet3.title == "Chi tiết theo nhóm chi phí", sheet3.title
    assert sheet4.title == "Cấu trúc chi phí", sheet4.title
    group_values = [r.cells[0].value for r in sheet3.rows[1:]]
    assert "Vật liệu nhôm" in group_values, group_values
    assert all(str(v) != "VL_NHOM" for v in group_values), group_values
    struct_labels = [r.cells[4].value for r in sheet4.rows[1:]]
    assert "Giá bán chưa VAT" in struct_labels, struct_labels
    assert all("_" not in str(v) for v in struct_labels if v), struct_labels
    print("ok - Excel: cột chi tiết vật tư mới, thứ tự nhóm chi phí, Mã KH = Mã SP")


def test_glass_representative_helpers():
    """Kính đại diện: nhận cờ + mã mặc định; rep theo slug khi không có default GM."""
    spec = importlib.util.spec_from_file_location(
        "alumglass_glass_group_resolver_under_test",
        os.path.join(_REPO_ROOT, "alumglass", "al_bom_engine", "glass_group_resolver.py"),
    )
    resolver = importlib.util.module_from_spec(spec)
    previous = sys.modules.get("frappe")
    sys.modules["frappe"] = types.ModuleType("frappe")
    try:
        spec.loader.exec_module(resolver)
    finally:
        if previous is None:
            sys.modules.pop("frappe", None)
        else:
            sys.modules["frappe"] = previous
    assert resolver.is_representative_glass({"is_representative_glass": 1}) is True
    assert resolver.is_representative_glass({"is_representative_glass": "1"}) is True
    assert resolver.is_representative_glass({"is_representative_glass": 0}) is False
    # 2026-12-21: mã đại diện KINH-xx KHÔNG phải kính mặc định; rep = chính mã
    # đại diện trên AL Bom Item, mỗi mã đại diện một trường chọn kính thực tế.
    assert resolver.glass_default_code(
        {"is_representative_glass": 1, "item_code": "KINH-02"}) == ""
    assert resolver.glass_default_code(
        {"is_representative_glass": 0, "item_code": "KINH-LOWE-24"}) == ""
    rep, real = resolver.glass_group_rep(
        {"is_representative_glass": 1, "item_code": "KINH-01", "slug": "kinh_tren"})
    assert (rep, real) == ("KINH-01", False), (rep, real)
    rep2, real2 = resolver.glass_group_rep(
        {"default_glass_master": "GM-01", "slug": "kinh_tren"})
    assert (rep2, real2) == ("GM-01", True), (rep2, real2)
    rep3, real3 = resolver.glass_group_rep(
        {"is_representative_glass": 0, "item_code": "KINH-01", "slug": "kinh_tren"})
    assert (rep3, real3) == ("__slug__kinh_tren", False), (rep3, real3)
    assert resolver.saved_glass_selection(
        {"is_representative_glass": 1, "item_code": "KINH-01", "slug": "kinh_tren"},
        {"KINH-01": "KINH-DON-8"}) == "KINH-DON-8"
    assert resolver.saved_glass_selection(
        {"is_representative_glass": 1, "item_code": "KINH-01", "slug": "kinh_tren"},
        {"__slug__kinh_tren": "KINH-LOWE-24"}) == "KINH-LOWE-24"


def test_effective_customer_code_and_row_fallback():
    """Mã KH trống ⇒ dùng Mã SP ở dòng tải lại (màn hình/payload/báo cáo/Excel)."""
    module, _ = _load_module()
    assert module._effective_customer_code({"item_code": "SP-01"}) == "SP-01"
    assert module._effective_customer_code(
        {"item_code": "SP-01", "customer_product_code": "KH-9"}) == "KH-9"
    item = {
        "name": "QI-1", "item_code": "SP-01", "item_name": "Cửa nhôm",
        "qty": 1, "uom": "Bộ", "rate": 1, "amount": 1,
        "al_bom": "BOM-01", "al_bom_vars": "{}", "al_bom_result": "",
    }
    row = module._quotation_item_to_row(item, 1)
    assert row["customer_product_code"] == "SP-01", row
    assert row["customer_product_code_auto"] is True, row
    item_kh = dict(item, customer_item_code="KH-9")
    row_kh = module._quotation_item_to_row(item_kh, 2)
    assert row_kh["customer_product_code"] == "KH-9", row_kh
    assert row_kh["customer_product_code_auto"] is False, row_kh


def test_row_materials_display_columns_aluminum_and_glass():
    """Cột hiển thị 2026-12-19: nhôm Rộng/Dày/Tổng Dài; kính Rộng x Cao không Dày."""
    module, _ = _load_module()
    result = {"lines": [
        {
            "item_code": "NHOM-01", "item_name": "Thanh nhôm", "cost_bucket": "VL_NHOM",
            "width": 6000, "height": 0, "qty": 2, "unit": "kg", "weight_per_unit": 1.2,
            "unit_price": 50, "line_total": 100, "color": "", "cut_angle": "45°",
        },
        {
            "item_code": "KINH-02", "item_name": "Kính đại diện 02", "cost_bucket": "VL_KINH",
            "width": 1200, "height": 2200, "total_thick_mm": 10, "qty": 2,
            "unit": "m²", "unit_price": 100, "line_total": 200,
        },
    ]}
    row = {
        "qty": 3, "product_name": "Cửa",
        "al_bom_vars": json.dumps({"aluminum_thickness": 1.4, "aluminum_color": "WHITE"}),
        "result": result,
    }
    rows = module._row_materials_xlsx_rows(row, 1)
    alu, glass = rows
    assert alu["kind"] == "length" and alu["display_width"] == 6000, alu
    assert alu["display_height"] is None and alu["display_thickness"] == 1.4, alu
    assert alu["total_length"] == 6000 * 6 / 1000, alu
    assert alu["color"] == "WHITE" and alu["cut_angle"] == "45°", alu
    assert glass["kind"] == "area" and glass["display_width"] == 1200, glass
    assert glass["display_height"] == 2200 and glass["display_thickness"] is None, glass
    assert glass["total_length"] is None, "kính/tấm 2D không có Tổng Dài"
    assert abs(glass["kl"] - 1200 * 2200 * 6 / 1_000_000) < 1e-9, glass


def test_accessory_set_query_and_link_display_names():
    """Bộ phụ kiện lọc theo hãng (AL Accessory Set.brand); tên Link đọc được."""
    module, frappe_mod = _load_module()
    calls = {}

    def _get_all(doctype, filters=None, fields=None, order_by=None,
                 limit_page_length=0, pluck=None, **kw):
        calls[str(doctype)] = {"filters": filters, "fields": fields}
        if doctype == "AL Accessory Set":
            rows = [
                {"name": "ACC-DRAHO", "set_code": "ACC-DRAHO", "set_name": "Bộ Draho",
                 "brand": "DRAHO"},
                {"name": "ACC-XF", "set_code": "ACC-XF", "set_name": "Bộ Xingfa",
                 "brand": "XINGFA"},
            ]
            wanted_brand = (filters or {}).get("brand")
            if wanted_brand:
                rows = [r for r in rows if r.get("brand") == wanted_brand]
            return rows
        if doctype == "Brand":
            return [{"name": "DRAHO", "brand": "Draho"}]
        return []

    frappe_mod.get_all = _get_all
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[], title_field="")
    rows = module.accessory_set_query(
        "AL Accessory Set", "", "name", 0, 20, {"brand": "DRAHO"}, False)
    assert rows == [("ACC-DRAHO", "Bộ Draho")], rows
    assert calls["AL Accessory Set"]["filters"].get("brand") == "DRAHO"
    rows_all = module.accessory_set_query(
        "AL Accessory Set", "xingfa", "name", 0, 20, {}, False)
    assert rows_all == [("ACC-XF", "Bộ Xingfa")], rows_all
    names = module.get_link_display_names("Brand", json.dumps(["DRAHO"]))
    assert names == {"DRAHO": "Draho"}, names


def test_get_product_item_info_syncs_item_and_bom():
    """Đổi Mã SP: trả tên/ảnh/ĐVT + BOM duy nhất (kèm nhãn hệ nhôm/phụ kiện)."""
    module, frappe_mod = _load_module()
    frappe_mod.get_all = lambda doctype, filters=None, fields=None, **kw: (
        [{"name": "CDMQ-2C + FIX", "item_name": "Cửa đi mở quay 2 cánh + Vách kính cố định",
          "image": "/files/sp.png", "stock_uom": "Nos", "brand": "",
          "description": "<p>Cửa đầy đủ</p>"}]
        if doctype == "Item" else
        [{"name": "BOM-CDMQ-2C", "bom_code": "BOM-CDMQ-2C",
          "bom_name": "Cửa đi 2 cánh", "representative_item": "CDMQ-2C + FIX",
          "current_version": "V1", "product_type": "DOOR", "brand": "XINGFA",
          "profile_system": "XINGFA_55",
          "default_accessory_set": "ACC-DRAHO"}]
        if doctype == "AL BOM" else
        []
    )

    def _db_get_value(doctype, name, field=None, *a, **k):
        if doctype == "AL BOM Version" and field == "version_name":
            return "v1.0"
        if doctype == "AL Product Type" and field == "type_name":
            return "Cửa đi"
        if doctype == "AL Profile System" and field == "system_name":
            return "Hệ Xingfa 55"
        if doctype == "AL Accessory Set":
            return {"set_name": "Bộ PK Draho", "brand": "DRAHO"}
        return None

    frappe_mod.db.get_value = _db_get_value
    info = module.get_product_item_info("CDMQ-2C + FIX", "")
    assert info["item_name"].startswith("Cửa đi mở quay 2 cánh"), info
    assert info["uom"] == "Bộ" and info["item_image"] == "/files/sp.png", info
    assert info["description"] == "Cửa đầy đủ", info
    assert info["bom"] == "BOM-CDMQ-2C" and info["bom_code"] == "BOM-CDMQ-2C", info
    assert info["version_name"] == "v1.0", info
    assert info["profile_system"] == "Hệ Xingfa 55", info
    assert info["accessory_set"] == "Bộ PK Draho", info
    assert info["accessory_brand"] == "DRAHO", info


def test_dynamic_metadata_from_doctypes_and_translations():
    """Metadata trang Pricing Center dựng từ DocType/setting + bảng dịch, ⛔ bảng cứng."""
    module, frappe_mod = _load_module()

    meta_fields = {
        "AL Accessory Item": [
            types.SimpleNamespace(fieldname="supplier_location", fieldtype="Select",
                                  options="\nCT\nNM"),
        ],
        "AL Bom Item": [
            types.SimpleNamespace(fieldname="item_selection_mode", fieldtype="Select",
                                  options="Fixed\nRule"),
            types.SimpleNamespace(fieldname="cost_bucket", fieldtype="Link",
                                  options="AL Cost Bucket"),
            types.SimpleNamespace(fieldname="category", fieldtype="Link",
                                  options="AL Material Category"),
            types.SimpleNamespace(fieldname="supplier_location", fieldtype="Select",
                                  options="\nCT\nNM",
                                  description="CT = Công trình, NM = Nhà máy"),
            types.SimpleNamespace(
                fieldname="cut_angle", fieldtype="Select",
                options="\n| \\\n/ |\n| |\n/ \\\n\\ /\n\\ |\n| /",
                description="Mỗi vế là một đầu thanh"),
        ],
        "AL BOM": [
            types.SimpleNamespace(fieldname="profile_system", fieldtype="Link",
                                  options="AL Profile System"),
            types.SimpleNamespace(fieldname="default_accessory_set", fieldtype="Link",
                                  options="AL Accessory Set"),
            types.SimpleNamespace(fieldname="default_cost_template", fieldtype="Link",
                                  options="AL Cost Template"),
            types.SimpleNamespace(fieldname="brand", fieldtype="Link", options="Brand"),
        ],
    }

    def _get_meta(doctype):
        fields = meta_fields.get(doctype, [])
        return types.SimpleNamespace(
            has_field=lambda f: any(getattr(x, "fieldname", None) == f for x in fields),
            fields=fields,
        )

    def _get_all(doctype, filters=None, fields=None, **kw):
        if doctype == "AL Cost Bucket":
            return [
                {"name": "VL_NHOM", "bucket_code": "VL_NHOM", "bucket_name": "Vật liệu nhôm",
                 "bucket_role": "LEAF", "parent_bucket": "TONG_VL", "report_group": "",
                 "source_type": "aggregate_from_items", "sort_order": 1},
                {"name": "VL_KINH", "bucket_code": "VL_KINH", "bucket_name": "Vật liệu kính",
                 "bucket_role": "LEAF", "parent_bucket": "TONG_VL", "report_group": "",
                 "source_type": "aggregate_from_items", "sort_order": 2},
                {"name": "TONG_VL", "bucket_code": "TONG_VL", "bucket_name": "Tổng vật liệu",
                 "bucket_role": "AGGREGATE", "parent_bucket": "", "report_group": "",
                 "source_type": "formula", "sort_order": 3},
                {"name": "TONG_NC", "bucket_code": "TONG_NC", "bucket_name": "Tổng nhân công",
                 "bucket_role": "AGGREGATE", "parent_bucket": "", "report_group": "",
                 "source_type": "formula", "sort_order": 4},
            ]
        if doctype == "AL Material Category":
            return [
                {"name": "NHOM", "category_name": "Nhôm", "default_cost_bucket": "VL_NHOM",
                 "requires_glass_master": 0, "has_weight": 1},
                {"name": "KINH", "category_name": "Kính", "default_cost_bucket": "VL_KINH",
                 "requires_glass_master": 1, "has_weight": 0},
            ]
        if doctype == "AL Cost Template Item":
            return [
                {"line_code": "TONG_VL", "line_label": "Tổng vật liệu",
                 "cost_bucket": "TONG_VL", "is_subtotal": 1},
                {"line_code": "GIA_BAN", "line_label": "Giá bán chưa VAT",
                 "cost_bucket": "GIA_BAN", "is_pre_vat_price": 1},
                {"line_code": "PROFIT", "line_label": "Lợi nhuận",
                 "cost_bucket": "", "is_subtotal": 0},
            ]
        if doctype == "AL Variable Library":
            return [
                {"name": "glass_master", "var_name": "glass_master",
                 "link_doctype": "AL Glass Master", "is_system": 0, "is_input": 1,
                 "group_label": "Cấu hình"},
                {"name": "total_thick_mm", "var_name": "total_thick_mm",
                 "link_doctype": "", "is_system": 0, "is_input": 0,
                 "group_label": "Row Literals"},
                {"name": "aluminum_origin", "var_name": "aluminum_origin",
                 "link_doctype": "", "is_system": 0, "is_input": 1,
                 "group_label": "Xuất xứ"},
            ]
        if doctype in ("AL Variable Set Item",):
            return [
                {"select_options": "IMPORT\nDOMESTIC"},
                {"select_options": "POWDER_COATED\nANODIZED\nWOOD_GRAIN"},
            ]
        return []

    frappe_mod.get_meta = _get_meta
    frappe_mod.get_all = _get_all

    labels = module.enum_label_catalog()
    assert labels.get("IMPORT") == "Nhập khẩu", labels
    assert labels.get("DOMESTIC") == "Trong nước", labels
    assert labels.get("POWDER_COATED") == "Sơn tĩnh điện", labels
    assert labels.get("ANODIZED") == "Anodized", labels
    assert labels.get("WOOD_GRAIN") == "Vân gỗ", labels
    assert labels.get("FIXED") == "Mã cố định", labels
    assert labels.get("RULE") == "Theo quy tắc", labels
    # Nơi cấp hiển thị viết tắt CT/NM — ⛔ dịch sang Công ty/Nhà máy.
    assert labels.get("CT") in (None, "CT") and labels.get("NM") in (None, "NM"), labels

    locations = module.supplier_location_options()
    assert locations == [
        {"value": "CT", "label": "CT",
         "description": "CT = Công trình, NM = Nhà máy"},
        {"value": "NM", "label": "NM",
         "description": "CT = Công trình, NM = Nhà máy"},
    ], locations
    # Hiển thị đúng viết tắt CT/NM; giá trị ngoài danh mục giữ nguyên, ⛔ đoán nhãn.
    assert module._supplier_location_label("CT") == "CT"
    assert module._supplier_location_label("NM") == "NM"
    assert module._supplier_location_label("Kho A") == "Kho A"
    assert module._supplier_location_label("KHO-LA") == "KHO-LA"

    # Góc cắt đọc động từ Select options của AL Bom Item; bỏ dòng trống;
    # mô tả lấy từ field description metadata, ⛔ bịa trong JS.
    cut_values = ["| \\", "/ |", "| |", "/ \\", "\\ /", "\\ |", "| /"]
    cut_opts = module.cut_angle_options()
    assert cut_opts == [
        {"value": v, "label": v, "description": "Mỗi vế là một đầu thanh"}
        for v in cut_values
    ], cut_opts

    buckets = {b["code"]: b for b in module._bucket_meta()}
    assert buckets["VL_NHOM"]["is_aluminum"] is True, buckets["VL_NHOM"]
    assert buckets["VL_NHOM"]["summary_role"] == "material", buckets["VL_NHOM"]
    assert buckets["VL_KINH"]["is_glass"] is True, buckets["VL_KINH"]
    assert buckets["TONG_VL"]["summary_role"] == "material", buckets["TONG_VL"]
    assert buckets["TONG_NC"]["summary_role"] == "labor", buckets["TONG_NC"]

    roles = module._cost_summary_roles()
    assert roles.get("TONG_VL") == "material", roles
    assert roles.get("GIA_BAN") == "sell_pre_vat", roles
    assert roles.get("PROFIT") == "profit", roles

    hidden = module.technical_param_keys()
    assert "glass_master" in hidden and "total_thick_mm" in hidden, hidden
    assert "aluminum_origin" not in hidden, hidden

    flags = module.variable_ui_flags(
        "glass_master", link_doctype="AL Glass Master", is_system=0, is_input=1,
        config_links={"AL Glass Master"},
    )
    assert flags["is_hidden"] == 1 and flags["is_internal_link"] == 1, flags
    flags_color = module.variable_ui_flags(
        "aluminum_color", link_doctype="AL Color Standard", is_system=0, is_input=1,
        config_links={"AL Color Standard"},
    )
    assert flags_color["is_color_link"] == 1 and flags_color["is_hidden"] == 1, flags_color

    text = module._sanitize_params_text(
        "Rộng: 1200 · aluminum_surface: POWDER_COATED · glass_master_map: x",
        variables=[{"var_name": "aluminum_surface", "var_label": "Bề mặt hoàn thiện",
                    "var_type": "Select"}],
    )
    assert "Thông số chưa đặt tên: Sơn tĩnh điện" in text, text
    assert "POWDER_COATED" not in text and "glass_master_map" not in text, text
    assert "aluminum_surface" not in text, text


def test_variable_roles_metadata_only():
    """Vai trò biến (Rộng/Cao/Vị trí lắp/Độ dày/Màu) suy ở máy chủ từ metadata."""
    module, _ = _load_module()
    variables = [
        {"var_name": "W_mm", "var_label": "Chiều rộng (mm)", "var_type": "Float"},
        {"var_name": "H_mm", "var_label": "Chiều cao (mm)", "var_type": "Float"},
        {"var_name": "TransomHeight_mm", "var_label": "Cao ô kính cố định (mm)",
         "var_type": "Float"},
        {"var_name": "SideLiteWidth", "var_label": "Rộng vách kính (mm)",
         "var_type": "Float"},
        {"var_name": "installation_height_m", "var_label": "Chiều cao lắp đặt (m)",
         "var_type": "Float"},
        {"var_name": "install_position", "var_label": "Vị trí lắp đặt",
         "var_type": "Data"},
        {"var_name": "aluminum_color", "var_label": "Màu nhôm", "var_type": "Link",
         "link_doctype": "AL Color Standard"},
        {"var_name": "aluminum_thickness", "var_label": "Độ dày nhôm (micron)",
         "var_type": "Float"},
        {"var_name": "n_panel", "var_label": "Số cánh", "var_type": "Int"},
    ]
    roles = module.enrich_variables_with_roles(variables)
    assert roles["width"]["var_name"] == "W_mm", roles["width"]
    assert roles["width"]["unit"] == "mm", roles["width"]
    assert roles["height"]["var_name"] == "H_mm", roles["height"]
    assert roles["height"]["unit"] == "mm", roles["height"]
    assert roles["install_height"]["var_name"] == "installation_height_m", roles
    assert roles["install_height"]["unit"] == "m", roles["install_height"]
    assert roles["install_condition"]["var_name"] == "install_position", roles
    assert roles["color"]["var_name"] == "aluminum_color", roles
    assert roles["color_vars"] == ["aluminum_color"], roles
    assert roles["thickness"]["var_name"] == "aluminum_thickness", roles
    assert roles["thickness"]["unit"] == "micron", roles
    assert roles["size_vars"] == ["W_mm", "H_mm"], roles["size_vars"]
    by_name = {v["var_name"]: v for v in variables}
    assert by_name["W_mm"]["ui_role"] == "width" and by_name["W_mm"]["ui_unit"] == "mm"
    assert by_name["installation_height_m"]["ui_role"] == "install_height"
    assert by_name["n_panel"]["ui_role"] == ""
    # Kích thước phụ (vách kính/ô kính) ⛔ nhận làm Rộng/Cao chính khi thiếu W/H.
    only_secondary = [
        {"var_name": "SideLiteWidth", "var_label": "Rộng vách kính (mm)",
         "var_type": "Float"},
        {"var_name": "TransomHeight_mm", "var_label": "Cao ô kính cố định (mm)",
         "var_type": "Float"},
    ]
    bare = module.enrich_variables_with_roles(only_secondary)
    assert bare["width"]["var_name"] == "" and bare["height"]["var_name"] == "", bare
    # Thiếu metadata/không khớp ⇒ rỗng trung tính (client ⛔ đoán theo tên).
    assert module.variable_ui_role("abc", "Mô tả chung", "Data") == ""
    flags = module.variable_ui_flags(
        "W_mm", link_doctype="", is_system=0, is_input=1,
        group_label="Kích thước", var_label="Chiều rộng (mm)", var_type="Float",
    )
    assert flags["ui_role"] == "width" and flags["ui_unit"] == "mm", flags
    assert "glass_map" in module.VARIABLE_KEYS and "color_map" in module.VARIABLE_KEYS


def test_get_variable_groups_tra_ve_vai_tro_metadata():
    """get_variable_groups trả kèm ui_role/ui_label/ui_unit cho client đọc."""
    module, frappe_mod = _load_module()
    rows = [{
        "name": "W_mm", "var_name": "W_mm", "var_label": "Chiều rộng (mm)",
        "var_type": "Float", "group_label": "Kích thước", "usage": "Người dùng nhập",
        "is_input": 1, "is_system": 0, "link_doctype": "",
    }]
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[],
    )
    frappe_mod.get_all = lambda *a, **k: rows if (a and a[0] == "AL Variable Library") else []
    out = module.get_variable_groups(json.dumps(["W_mm"]))
    entry = out.get("W_mm") or {}
    assert entry.get("ui_role") == "width", entry
    assert entry.get("ui_unit") == "mm", entry
    assert entry.get("ui_label") == "Chiều rộng (mm)", entry
    assert entry.get("zone") == "size", entry


def test_glass_master_query_and_color_options_dynamic():
    """Tra danh mục kính thực tế AL Glass Master + toàn bộ màu (⛔ lọc đại diện)."""
    module, frappe_mod = _load_module()
    calls = []

    def _get_all(doctype, filters=None, fields=None, order_by=None,
                 limit_page_length=0, pluck=None, **kw):
        calls.append((doctype, filters, fields, limit_page_length))
        if doctype == "AL Glass Master":
            return [
                {"name": "KINH-LOWE-24", "glass_code": "KINH-LOWE-24",
                 "glass_name": "Kính hộp 24mm"},
                {"name": "KINH-DON-8", "glass_code": "KINH-DON-8",
                 "glass_name": "Kính đơn 8mm"},
            ]
        if doctype == "AL Color Standard":
            return [
                {"name": "WHITE", "color_name": "Trắng sứ"},
                {"name": "CUS", "color_name": "Màu tự do"},
            ]
        return []

    frappe_mod.get_all = _get_all
    frappe_mod.has_permission = lambda *a, **k: True
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[],
    )
    rows = module.glass_master_query(
        "AL Glass Master", "low", "name", 0, 20, {}, False)
    assert rows == [("KINH-LOWE-24", "Kính hộp 24mm")], rows
    as_dict = module.glass_master_query(
        "AL Glass Master", "don", "name", 0, 20, {}, True)
    assert as_dict == [{"name": "KINH-DON-8", "label": "Kính đơn 8mm"}], as_dict
    colors = module._color_options()
    assert {c["value"] for c in colors} == {"WHITE", "CUS"}, colors
    color_calls = [c for c in calls if c[0] == "AL Color Standard"]
    assert color_calls, calls
    for _doctype, filters, _fields, _limit in color_calls:
        assert not filters or "is_representative" not in filters, filters

    # Query Link màu: trả toàn bộ màu chuẩn (cả không đại diện), tìm theo mã/tên.
    calls.clear()
    found = module.color_standard_query(
        "AL Color Standard", "trắng", "name", 0, 20, {}, False)
    assert found == [("WHITE", "Trắng sứ")], found
    all_colors = module.color_standard_query(
        "AL Color Standard", "", "name", 0, 20, {}, True)
    assert {c["name"] for c in all_colors} == {"WHITE", "CUS"}, all_colors
    assert {c["label"] for c in all_colors} >= {"Trắng sứ", "Màu tự do"}, all_colors
    query_calls = [c for c in calls if c[0] == "AL Color Standard"]
    assert query_calls, calls
    for _doctype, filters, fields, _limit in query_calls:
        assert not filters or "is_representative" not in filters, filters
        assert "color_name" in fields, fields
    # Thiếu quyền đọc bảng màu ⇒ chặn (không lộ danh mục).
    frappe_mod.has_permission = lambda doctype, *a, **k: doctype != "AL Color Standard"
    try:
        module.color_standard_query("AL Color Standard", "", "name", 0, 20, {}, False)
    except Exception as exc:
        assert "quyền" in str(exc), str(exc)
    else:
        raise AssertionError("thiếu quyền mà vẫn tra được màu")


def test_description_templates_samples_server():
    """Bộ sinh diễn giải dùng chung (pricing_reports) khớp 2 mẫu thực tế."""
    module, frappe_mod = _load_module()
    saved_mods = {name: sys.modules.get(name) for name in ("frappe", "frappe.utils")}
    stub = types.ModuleType("frappe")
    stub._ = lambda text: text
    stub.whitelist = lambda *a, **k: (a[0] if a and callable(a[0]) else (lambda fn: fn))
    stub.throw = lambda message, *a, **k: (_ for _ in ()).throw(Exception(message))
    stub.ValidationError = Exception
    stub.PermissionError = Exception
    stub.DoesNotExistError = Exception
    stub.get_all = lambda *a, **k: []
    stub.has_permission = lambda *a, **k: True
    stub.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[])
    stub.db = types.SimpleNamespace(get_value=lambda *a, **k: None)
    stub_utils = types.ModuleType("frappe.utils")
    stub_utils.flt = lambda value=0, precision=None: float(value or 0)
    stub_utils.getdate = lambda value: value
    stub_utils.get_url = lambda path="": path
    sys.modules["frappe"] = stub
    sys.modules["frappe.utils"] = stub_utils
    try:
        module._REPORT_HELPERS_CACHE = None
        helpers = module._report_helpers()
    finally:
        module._REPORT_HELPERS_CACHE = None
        for name, previous in saved_mods.items():
            if previous is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = previous
    assert helpers is not None
    opts_a = {
        "enum_labels": {"IMPORT": "Nhập khẩu"},
        "glass_names": {"KINH-CLD-17.52": "Kính CLD 17.52mm trắng trong"},
    }
    row_a = {
        "item_name": "VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐ",
        "description": "VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐ",
        "brand": "XINGFA",
        "aluminum_origin": "IMPORT",
        "glass_summary": "KINH-CLD-17.52",
        "accessory_set": "Draho đồng bộ",
    }
    text_a = helpers.compose_row_description(row_a, 0, opts_a)
    assert text_a.split("\n") == [
        "VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐ",
        "- Nhôm: Nhôm Xingfa nhập khẩu",
        "- Kính: Kính CLD 17.52mm trắng trong",
        "- Phụ kiện: Draho đồng bộ",
    ], text_a

    glass_b = ("Kính hộp 24,76mm (3mm trắng + 0.38mm PVB màu đen + "
               "3mm trắng + 12mm spacer + 3mm trắng + 0.38mm PVB màu đen + 3mm)")
    opts_b = {
        "enum_labels": {"POWDER_COATED": "Sơn tĩnh điện"},
        "color_names": {"WHITE": "Trắng"},
        "glass_names": {"KINH-HOP-24.76": glass_b},
    }
    row_b = {
        "item_name": "Cửa đi mở quay 1 cánh, khóa đa điểm",
        "description": "Cửa đi mở quay 1 cánh, khóa đa điểm",
        "profile_system": "Technal",
        "aluminum_surface": "POWDER_COATED",
        "accessory_brand": "TECHNAL",
        "glass_summary": "KINH-HOP-24.76",
        "result": {"lines": [
            {"cost_bucket": "VL_NHOM", "color": "WHITE"},
            {"cost_bucket": "VL_PK", "color": "WHITE"},
        ]},
    }
    text_b = helpers.compose_row_description(row_b, 0, opts_b)
    assert text_b.split("\n") == [
        "Cửa đi mở quay 1 cánh, khóa đa điểm",
        "- Hệ profile: Technal",
        "- Nhôm màu: Sơn tĩnh điện màu trắng",
        "- PKKK: Technal",
        "- Màu PK: Trắng",
        "- Kính: " + glass_b,
    ], text_b
    # Thiếu dữ liệu ⇒ không bịa nhãn rỗng.
    bare = helpers.compose_row_description(
        {"item_name": "Cửa đơn", "description": "Cửa đơn"}, 0, {})
    assert bare == "Cửa đơn", bare


class _FakeQuotationDoc:
    """Doc Quotation giả tối thiểu cho luồng cập nhật nháp."""

    def __init__(self, name, data=None):
        object.__setattr__(self, "name", name)
        object.__setattr__(self, "_data", dict(data or {}))
        object.__setattr__(self, "meta", types.SimpleNamespace(
            has_field=lambda fieldname: True, fields=[]))
        object.__setattr__(self, "saved", 0)

    def get(self, key, default=None):
        return self._data.get(key, default)

    def set(self, key, value):
        self._data[key] = list(value) if key in ("items", "taxes") else value

    def append(self, key, row):
        self._data.setdefault(key, [])
        self._data[key].append(row)

    def save(self):
        object.__setattr__(self, "saved", self.saved + 1)

    def __getattr__(self, key):
        if key in self._data:
            return self._data[key]
        raise AttributeError(key)

    def __setattr__(self, key, value):
        if key in ("name", "_data", "meta", "saved"):
            object.__setattr__(self, key, value)
        else:
            self._data[key] = value


def _setup_update_stubs(module, existing_doc, allow_write=True, item_image="",
                        line_edits_field=True, uoms=("Bộ",)):
    frappe_mod = module.frappe
    state = {"new_doc": 0, "list_filters": None, "permissions": []}

    def _get_all(doctype, filters=None, fields=None, limit_page_length=0,
                 pluck=None, **kw):
        if doctype == "Item":
            wanted = (filters or {}).get("name", ["in", []])
            names = wanted[1] if isinstance(wanted, list) and len(wanted) > 1 else []
            rows = [{"name": "SP-MOI", "item_name": "Cửa mới", "image": item_image,
                     "stock_uom": "Bộ", "sales_uom": ""}]
            rows = [r for r in rows if r["name"] in names]
            return [r.get(pluck) for r in rows] if pluck else rows
        if doctype == "UOM":
            wanted = (filters or {}).get("name", ["in", []])
            names = wanted[1] if isinstance(wanted, list) and len(wanted) > 1 else []
            found = [n for n in uoms if n in names]
            return found if pluck else [{"name": n} for n in found]
        return []

    def _get_value(doctype, name, field=None, *a, **kw):
        if doctype == "Company":
            if field == "default_currency":
                return "VND"
            if field == "cost_center":
                return "CC-1"
        return None

    def _exists(doctype, name, *a, **kw):
        if doctype == "Quotation":
            return name == "QTN-01"
        return doctype in ("Customer", "Price List", "User", "UOM", "Currency")

    frappe_mod.get_all = _get_all
    frappe_mod.get_list = lambda *a, **k: []
    frappe_mod.get_doc = lambda doctype, name: existing_doc if doctype == "Quotation" else None
    # Site chưa migrate field `al_line_edits` ⇒ giả lập meta chưa có field đó.
    def _has_field(fieldname):
        if fieldname == "al_line_edits":
            return line_edits_field
        return True

    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=_has_field, fields=[])
    frappe_mod.db = types.SimpleNamespace(
        exists=_exists, get_value=_get_value, get_single_value=lambda *a, **k: None)
    frappe_mod.has_permission = lambda *a, **k: allow_write
    frappe_mod.get_traceback = lambda: ""
    frappe_mod.log_error = lambda *a, **k: None
    frappe_mod.session = types.SimpleNamespace(user="tester@example.com")

    def _new_doc(*a, **k):
        state["new_doc"] += 1
        return _FakeQuotationDoc("MOI", {})
    frappe_mod.new_doc = _new_doc
    module._report_helpers = lambda: None
    return state


def _sample_quotation_row():
    result = {
        "lines": [
            {"item_code": "SP-MOI", "item_name": "Cửa mới", "cost_bucket": "VL_NHOM",
             "qty": 1, "total_qty": 1, "unit": "Bộ", "unit_price": 100,
             "line_total": 100},
        ],
        "cost_template": {"GIA_BAN": 1000, "GIA_VAT": 1100},
        "errors": {},
    }
    return {
        "item_code": "SP-MOI", "item_name": "Cửa mới",
        "description": "Cửa mới", "params_text": "",
        "qty": 2, "uom": "Bộ", "price_before_vat": 1000,
        "unit_price": 1000, "amount": 2000, "calc_status": "priced",
        "al_bom": "BOM-1", "al_bom_version": "V1",
        "al_bom_vars": json.dumps({"W_mm": 1000}),
        "result": result, "al_bom_result": json.dumps(result),
    }


def test_list_quotations_only_draft_and_submit():
    module, frappe_mod = _load_module()
    filters_seen = {}

    def _get_all(doctype, filters=None, fields=None, limit_page_length=0, **kw):
        if doctype == "Quotation Item":
            field = next(iter(filters or {}), "")
            return [{"parent": "Q1"}, {"parent": "Q2"}, {"parent": "Q3"}]
        return []

    def _get_list(doctype, filters=None, fields=None, **kw):
        filters_seen.update(filters or {})
        return [
            {"name": "Q1", "party_name": "KH-1", "customer_name": "Khách 1",
             "transaction_date": "2026-12-20", "valid_till": "2026-12-30",
             "grand_total": 1000, "currency": "VND", "status": "Draft",
             "company": "CT1", "docstatus": 0},
            {"name": "Q2", "party_name": "KH-2", "customer_name": "Khách 2",
             "transaction_date": "2026-12-20", "valid_till": "2026-12-30",
             "grand_total": 2000, "currency": "VND", "status": "Open",
             "company": "CT1", "docstatus": 1},
            {"name": "Q3", "party_name": "KH-3", "customer_name": "Khách 3",
             "transaction_date": "2026-12-20", "valid_till": "",
             "grand_total": 3000, "currency": "VND", "status": "Cancelled",
             "company": "CT1", "docstatus": 2},
        ]

    frappe_mod.get_all = _get_all
    frappe_mod.get_list = _get_list
    frappe_mod.has_permission = lambda *a, **k: True
    payload = module.get_quotation_list(search="", limit=20, page=1)
    assert filters_seen.get("docstatus") == ["in", [0, 1]], filters_seen
    names = [q["name"] for q in payload["items"]]
    assert names == ["Q1", "Q2"], names
    assert payload["items"][0]["editable"] is True
    assert payload["items"][0]["status_label"] == "Nháp"
    assert payload["items"][1]["editable"] is False
    assert payload["items"][1]["is_submitted"] is True
    assert payload["items"][1]["status_label"] == "Đã submit"
    # Bí danh cùng kết quả.
    alias = module.list_quotations_for_pricing(search="", limit=20, page=1)
    assert [q["name"] for q in alias["items"]] == ["Q1", "Q2"]
    print("ok - danh sách tải báo giá chỉ trả Nháp/Đã submit kèm nhãn + editable")


def test_load_quotation_for_pricing_flags():
    module, frappe_mod = _load_module()
    frappe_mod.has_permission = lambda *a, **k: True
    rows = [{"id": "loaded-1", "product_name": "Cửa"}]

    def _payload_for(ds):
        doc = _FakeQuotationDoc("QTN-01", {
            "docstatus": ds, "status": "Draft" if ds == 0 else "Open",
            "taxes": [], "terms": "", "grand_total": 1000, "currency": "VND",
        })
        return doc

    module._resolve_quotation_payload = lambda q: (_payload_for(0), "", rows)
    draft = module.load_quotation_for_pricing("QTN-01")
    assert draft["docstatus"] == 0 and draft["editable"] is True
    assert draft["can_update"] is True and draft["is_submitted"] is False
    assert draft["status_label"] == "Nháp", draft["status_label"]
    assert draft["quote_info"]["editable"] is True
    assert draft["rows"] == rows

    module._resolve_quotation_payload = lambda q: (_payload_for(1), "", rows)
    submitted = module.load_quotation_for_pricing("QTN-01")
    assert submitted["docstatus"] == 1 and submitted["editable"] is False
    assert submitted["can_update"] is False and submitted["is_submitted"] is True
    assert submitted["status_label"] == "Đã submit", submitted["status_label"]
    assert submitted["quote_info"]["can_update"] is False

    module._resolve_quotation_payload = lambda q: (_payload_for(2), "", rows)
    try:
        module.load_quotation_for_pricing("QTN-01")
        raise AssertionError("báo giá đã huỷ phải bị chặn")
    except Exception as exc:
        assert "đã huỷ" in str(exc), str(exc)
    print("ok - load_quotation_for_pricing trả đúng cờ nháp/đã submit")


def test_update_quotation_guard_submitted_and_update_items():
    module, frappe_mod = _load_module()
    closed = _FakeQuotationDoc("QTN-01", {
        "docstatus": 1, "company": "CT1", "items": [{"name": "OLD"}]})
    _setup_update_stubs(module, closed)
    try:
        module.update_quotation_from_rows(
            quotation="QTN-01", customer="KH-1",
            transaction_date="2026-12-21", rows=json.dumps([_sample_quotation_row()]),
        )
        raise AssertionError("báo giá đã submit phải bị chặn")
    except Exception as exc:
        assert "đã submit — không sửa được" in str(exc), str(exc)
    assert closed.saved == 0, "không được gọi save() trên báo giá đã submit"

    draft = _FakeQuotationDoc("QTN-01", {
        "docstatus": 0, "company": "CT1", "party_name": "KH-CU",
        "items": [{"name": "OLD", "item_code": "SP-CU"}],
        "taxes": [{"name": "TAX-OLD"}],
    })
    state = _setup_update_stubs(module, draft)
    result = module.update_quotation_from_rows(
        quotation="QTN-01", customer="KH-1", transaction_date="2026-12-21",
        valid_till="", note="Ghi chú mới", vat_rate=0,
        rows=json.dumps([_sample_quotation_row()]), payment_terms="",
        project="", contact_person="", contact_mobile="", contact_email="",
        customer_address="", price_list="Standard Selling", currency="VND",
        prepared_by="tester@example.com", taxes_and_charges="",
        payment_terms_template="",
    )
    assert result["quotation"] == "QTN-01", result
    assert result["updated"] is True, result
    assert draft.saved == 1, "phải save() đúng phiếu nháp cũ"
    assert state["new_doc"] == 0, "cập nhật ⛔ tạo phiếu mới"
    assert draft.name == "QTN-01"
    items = draft.get("items")
    assert len(items) == 1 and items[0]["item_code"] == "SP-MOI", items
    assert items[0]["qty"] == 2 and items[0]["al_bom"] == "BOM-1", items
    assert draft.get("party_name") == "KH-1", draft.get("party_name")
    assert draft.get("taxes") == [], "phải thay toàn bộ bảng thuế theo dữ liệu mới"

    forbidden = _FakeQuotationDoc("QTN-01", {"docstatus": 0, "company": "CT1"})
    _setup_update_stubs(module, forbidden, allow_write=False)
    try:
        module.update_quotation_from_rows(
            quotation="QTN-01", customer="KH-1",
            transaction_date="2026-12-21",
            rows=json.dumps([_sample_quotation_row()]),
        )
        raise AssertionError("thiếu quyền write phải bị chặn")
    except Exception as exc:
        assert "không có quyền sửa báo giá" in str(exc), str(exc)
    assert forbidden.saved == 0
    print("ok - update_quotation_from_rows chặn submit/thiếu quyền, cập nhật đúng phiếu + items")


def test_update_quotation_syncs_image_fields_and_clear_flag():
    """Pricing Center → Quotation nháp: đổi/xoá ảnh + các trường sửa được."""
    module, _ = _load_module()

    def _update_with(row, item_image=""):
        draft = _FakeQuotationDoc("QTN-01", {
            "docstatus": 0, "company": "CT1", "items": [],
            "taxes": [{"name": "TAX-OLD"}],
        })
        _setup_update_stubs(module, draft, item_image=item_image)
        result = module.update_quotation_from_rows(
            quotation="QTN-01", customer="KH-1",
            transaction_date="2026-12-21", valid_till="",
            note="", vat_rate=0, rows=json.dumps([row]),
            payment_terms="", project="", contact_person="",
            contact_mobile="", contact_email="", customer_address="",
            price_list="Standard Selling", currency="VND",
            prepared_by="tester@example.com", taxes_and_charges="",
            payment_terms_template="",
        )
        assert result["updated"] is True, result
        return draft.get("items")[0]

    row = _sample_quotation_row()
    row.update({
        "item_image": "/files/new.png",
        "image": "/files/new.png",
        "customer_product_code": "KH-MOI",
        "description": "Mô tả mới",
        "qty": 3,
        "price_before_vat": 1500,
        "unit_price": 1500,
        "amount": 4500,
    })
    item = _update_with(row, item_image="/files/item.png")
    assert item["image"] == "/files/new.png", item
    assert item["customer_item_code"] == "KH-MOI", item
    assert item["qty"] == 3 and item["rate"] == 1500, item
    assert "Mô tả mới" in item["description"], item

    # Xoá ảnh ở Pricing Center ⇒ lưu trống đúng ý, ⛔ điền lại ảnh Item mặc định.
    cleared_row = _sample_quotation_row()
    cleared_row.update({"item_image": "", "image": "", "image_cleared": True})
    cleared_item = _update_with(cleared_row, item_image="/files/item.png")
    assert cleared_item["image"] == "", cleared_item

    # Dòng không gửi ảnh riêng ⇒ dùng ảnh Item hiện tại như trước.
    fallback_row = _sample_quotation_row()
    fallback_row.update({"item_image": "", "image": ""})
    fallback_item = _update_with(fallback_row, item_image="/files/item.png")
    assert fallback_item["image"] == "/files/item.png", fallback_item
    print("ok - update lưu đúng ảnh (đổi/xoá) + mô tả/số lượng/đơn giá/Mã KH")


def test_update_quotation_persists_latest_params_and_line_edits():
    """Cập nhật báo giá giữ đúng tham số + sửa tay dòng kết quả mới nhất."""
    module, _ = _load_module()
    draft = _FakeQuotationDoc("QTN-01", {
        "docstatus": 0, "company": "CT1", "items": [],
        "taxes": [{"name": "TAX-OLD"}],
    })
    _setup_update_stubs(module, draft)
    row = _sample_quotation_row()
    result = {
        "lines": [{
            "item_code": "SP-MOI", "item_name": "Cửa mới",
            "cost_bucket": "VL_PK", "qty": 3, "total_qty": 3,
            "unit": "Bộ", "unit_price": 100, "line_total": 300,
            "color": "GREEN", "supplier_location": "NM",
            "install_position": "Trong nhà", "cut_angle": "45°",
            "note": "Ghi chú dòng",
        }],
        "cost_template": {"GIA_BAN": 1200, "GIA_VAT": 1320},
        "total_weight": 7.5,
        "errors": {},
    }
    row.update({
        "qty": 2, "uom": "Bộ", "price_before_vat": 1200,
        "unit_price": 1200, "amount": 2400,
        "result": result, "al_bom_result": json.dumps(result),
        # Một số luồng chỉ gửi object `vars` thay vì chuỗi `al_bom_vars`.
        "al_bom_vars": "",
        "vars": {"W_mm": 2400, "accessory_set": "ACC-B"},
    })
    module.update_quotation_from_rows(
        quotation="QTN-01", customer="KH-1",
        transaction_date="2026-12-21", valid_till="",
        note="", vat_rate=0, rows=json.dumps([row]),
        payment_terms="", project="", contact_person="",
        contact_mobile="", contact_email="", customer_address="",
        price_list="Standard Selling", currency="VND",
        prepared_by="tester@example.com", taxes_and_charges="",
        payment_terms_template="",
    )
    item = draft.get("items")[0]
    assert json.loads(item["al_bom_vars"]) == {
        "W_mm": 2400, "accessory_set": "ACC-B"}, item["al_bom_vars"]
    saved = json.loads(item["al_bom_result"])
    line = saved["lines"][0]
    assert line["qty"] == 3 and line["color"] == "GREEN", line
    assert line["supplier_location"] == "NM", line
    assert line["install_position"] == "Trong nhà", line
    assert line["cut_angle"] == "45°" and line["note"] == "Ghi chú dòng", line
    assert saved["total_weight"] == 7.5, saved
    assert item["al_gia_ban"] == 1200 and item["al_gia_vat"] == 1320, item
    assert item["rate"] == 1200 and item["qty"] == 2, item
    assert item["al_calc_status"] == "Success", item
    print("ok - cập nhật báo giá lưu đủ tham số + kết quả sửa tay mới nhất")


def test_quotation_item_to_row_restores_line_edits():
    """`al_line_edits` đã lưu → `line_edits` dict khi tải lại (dữ liệu cũ ⇒ {})."""
    module, _ = _load_module()
    edits = {"slug:khung": {
        "qty": 3, "color": "WHITE", "supplier_location": "NM",
        "install_position": "Trong nhà", "cut_angle": "45°", "note": "Ghi chú",
    }}
    base = {
        "name": "QI-1", "item_code": "SP-01", "item_name": "Cửa",
        "qty": 1, "rate": 100, "al_bom": "BOM-1",
        "al_bom_result": json.dumps({"lines": [], "cost_template": {"GIA_BAN": 100}}),
    }
    row = module._quotation_item_to_row(
        dict(base, al_line_edits=json.dumps(edits, ensure_ascii=False)), 1)
    assert row["line_edits"] == edits, row["line_edits"]
    assert json.loads(row["al_line_edits"]) == edits, row["al_line_edits"]
    # Nhận cả dict (không chỉ chuỗi JSON).
    row_dict = module._quotation_item_to_row(dict(base, al_line_edits=edits), 2)
    assert row_dict["line_edits"] == edits, row_dict["line_edits"]
    # Dữ liệu cũ (field trống) ⇒ {} không lỗi.
    row_old = module._quotation_item_to_row(dict(base), 3)
    assert row_old["line_edits"] == {}, row_old["line_edits"]
    assert row_old["al_line_edits"] == "", row_old["al_line_edits"]
    # JSON hỏng / không phải dict / quá 128 KB ⇒ {} an toàn.
    for bad in ("{hỏng", "[1, 2]", '"chuỗi"', 123,
                {"x": {"qty": 1}, "lớn": "a" * (128 * 1024)}):
        row_bad = module._quotation_item_to_row(dict(base, al_line_edits=bad), 4)
        assert row_bad["line_edits"] == {}, (bad, row_bad["line_edits"])
    print("ok - _quotation_item_to_row trả line_edits dict, dữ liệu cũ/hỏng/quá lớn ⇒ {}")


def test_update_quotation_persists_line_edits_field():
    """Cập nhật báo giá ghi `al_line_edits` JSON; dữ liệu hỏng/lớn bỏ an toàn."""
    module, _ = _load_module()
    edits = {"slug:canh": {"qty": 2, "note": "Sửa tay"}}

    def _save_with(row, line_edits_field=True):
        draft = _FakeQuotationDoc("QTN-01", {
            "docstatus": 0, "company": "CT1", "items": [],
            "taxes": [{"name": "TAX-OLD"}],
        })
        _setup_update_stubs(module, draft, line_edits_field=line_edits_field)
        result = module.update_quotation_from_rows(
            quotation="QTN-01", customer="KH-1",
            transaction_date="2026-12-21", valid_till="",
            note="", vat_rate=0, rows=json.dumps([row]),
            payment_terms="", project="", contact_person="",
            contact_mobile="", contact_email="", customer_address="",
            price_list="Standard Selling", currency="VND",
            prepared_by="tester@example.com", taxes_and_charges="",
            payment_terms_template="",
        )
        assert result["updated"] is True, result
        return draft.get("items")[0]

    row = dict(_sample_quotation_row(), line_edits=edits)
    item = _save_with(row)
    assert json.loads(item["al_line_edits"]) == edits, item["al_line_edits"]
    # Nhận chuỗi JSON ở `line_edits` hoặc ở `al_line_edits`.
    row_json = dict(_sample_quotation_row(),
                    line_edits=json.dumps(edits, ensure_ascii=False))
    assert json.loads(_save_with(row_json)["al_line_edits"]) == edits
    row_alt = dict(_sample_quotation_row())
    row_alt["al_line_edits"] = json.dumps(edits, ensure_ascii=False)
    assert json.loads(_save_with(row_alt)["al_line_edits"]) == edits
    # Rỗng/hỏng/không phải dict/quá lớn ⇒ "{}" (không lỗi lưu).
    for bad in (None, "", "{hỏng", [1], "chuỗi",
                {"lớn": "a" * (128 * 1024 + 1)}):
        row_bad = dict(_sample_quotation_row(), line_edits=bad)
        assert _save_with(row_bad)["al_line_edits"] == "{}", bad
    # Site chưa migrate field ⇒ bỏ khoá để ⛔ lỗi insert, vẫn lưu dòng.
    row_no_field = dict(_sample_quotation_row(), line_edits=edits)
    item_no_field = _save_with(row_no_field, line_edits_field=False)
    assert "al_line_edits" not in item_no_field, item_no_field
    assert item_no_field["item_code"] == "SP-MOI", item_no_field
    print("ok - lưu báo giá ghi al_line_edits JSON, bỏ an toàn khi hỏng/lớn/chưa có field")


def test_load_quotation_reflects_direct_edits_and_bom_version():
    """Quotation sửa trực tiếp → Pricing Center tải lại thấy đúng giá trị mới."""
    module, frappe_mod = _load_module()
    result = {
        "lines": [{"item_code": "SP-1", "qty": 1, "total_qty": 1,
                   "unit_price": 100, "line_total": 100}],
        "cost_template": {"GIA_BAN": 1000, "GIA_VAT": 1100},
        "total_weight": 5.0,
    }
    doc = _FakeQuotationDoc("QTN-01", {
        "docstatus": 0, "status": "Draft", "party_name": "KH-MOI",
        "customer_name": "Khách mới", "contact_person": "CT-1",
        "contact_display": "Anh A", "contact_mobile": "0900",
        "contact_email": "a@b.c", "transaction_date": "2026-12-25",
        "valid_till": "2027-01-24", "project": "PRJ-1",
        "customer_address": "ADDR-1", "address_display": "123 Đường B",
        "selling_price_list": "Bảng giá mới", "currency": "VND",
        "taxes_and_charges": "", "taxes": [
            {"charge_type": "On Net Total", "rate": 8}],
        "terms": "<p><strong>Điều khoản thanh toán</strong><br>15 ngày</p><p>Ghi chú trực tiếp</p>",
        "owner": "owner@example.com", "grand_total": 5000,
        "items": [
            {
                "name": "QI-1", "item_code": "SP-1", "item_name": "Tên trực tiếp",
                "customer_item_code": "KH-D", "qty": 5, "uom": "Bộ",
                "rate": 1234, "amount": 6170,
                "description": "<p>Mô tả trực tiếp</p><p><strong>Thông số:</strong> Rộng: 1500</p>",
                "image": "/files/q.png", "al_bom": "BOM-1",
                "al_bom_version": "V-1",
                "al_bom_vars": json.dumps({"W_mm": 1500}),
                "al_bom_result": json.dumps(result, ensure_ascii=False),
                "al_calc_status": "Success",
            },
            {
                "name": "QI-2", "item_code": "SP-2", "item_name": "Vách",
                "qty": 1, "uom": "Bộ", "rate": 100, "amount": 100,
                "description": "Vách",
                "image": "", "al_bom": "BOM-2",
                "al_bom_version": "V-1",
                "al_bom_vars": "{}",
                "al_bom_result": json.dumps({"lines": [], "cost_template": {"GIA_BAN": 100}}),
                "al_calc_status": "Success",
            },
        ],
    })

    def _get_all(doctype, filters=None, fields=None, limit_page_length=0,
                 pluck=None, **kw):
        if doctype == "AL BOM":
            return [
                {"name": "BOM-1", "current_version": "V-2"},
                {"name": "BOM-2", "current_version": "V-1"},
            ]
        if doctype == "AL BOM Version":
            return [
                {"name": "V-1", "version_name": "v1.0"},
                {"name": "V-2", "version_name": "v2.0"},
            ]
        if doctype == "Item":
            return [{"name": "SP-2", "image": "/files/item2.png"}]
        return []

    frappe_mod.get_doc = lambda doctype, name=None, *a, **k: (
        doc if doctype == "Quotation" else None)
    frappe_mod.get_all = _get_all
    frappe_mod.has_permission = lambda *a, **k: True
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[])
    frappe_mod.db = types.SimpleNamespace(
        exists=lambda *a, **k: True,
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
    )
    module._report_helpers = lambda: types.SimpleNamespace(
        enrich_rows_display=lambda rows: rows)

    payload = module.load_quotation_for_pricing("QTN-01")
    rows = payload["rows"]
    assert len(rows) == 2, rows
    first = rows[0]
    assert first["item_name"] == "Tên trực tiếp", first
    assert first["customer_product_code"] == "KH-D", first
    assert first["customer_product_code_auto"] is False, first
    assert first["description"] == "Mô tả trực tiếp", first
    assert first["params_text"] == "Rộng: 1500", first
    assert first["qty"] == 5, first
    assert first["unit_price"] == 1234 and first["amount"] == 6170, first
    assert first["item_image"] == "/files/q.png", first
    assert first["vars"] == {"W_mm": 1500}, first
    # BOM đã xuất bản phiên bản mới ⇒ dùng bản hiện tại + đánh dấu cần tính lại.
    assert first["al_bom_version"] == "V-2", first
    assert first["al_bom_version_name"] == "v2.0", first
    assert first["stale"] is True, first
    # Dòng chưa có ảnh riêng ⇒ lấy ảnh Item hiện tại; phiên bản còn khớp ⇒ không stale.
    second = rows[1]
    assert second["item_image"] == "/files/item2.png", second
    assert second["al_bom_version"] == "V-1", second
    assert second["al_bom_version_name"] == "v1.0", second
    assert second["stale"] is False, second

    info = payload["quote_info"]
    assert info["customer"] == "KH-MOI" and info["customer_name"] == "Khách mới", info
    assert info["company"] == "", info
    assert info["quote_date"] == "2026-12-25", info
    assert info["valid_till"] == "2027-01-24", info
    assert info["validity_days"] == 30, info
    assert info["payment_terms"] == "15 ngày", info
    assert info["note"] == "Ghi chú trực tiếp", info
    assert info["price_list"] == "Bảng giá mới", info
    assert info["vat_rate"] == 8, info
    assert payload["docstatus"] == 0 and payload["editable"] is True
    print("ok - tải lại Quotation phản ánh đúng sửa trực tiếp + ảnh Item + phiên bản BOM")


def test_get_bom_config_doc_reads_current_data_each_call():
    """Cấu hình BOM đọc dữ liệu hiện tại mỗi lần gọi (⛔ cache/snapshot cũ)."""
    module, frappe_mod = _load_module()
    bom_state = {
        "name": "BOM-1", "bom_code": "BOM-1", "bom_name": "Cửa A",
        "product_type": "", "profile_system": "PS-1",
        "default_accessory_set": "", "variable_set": "",
        "default_cost_template": "", "representative_item": "",
        "current_version": "",
    }
    ps_state = {"system_code": "PS-1", "system_name": "Hệ nhôm A",
                "system_variables": []}

    def _get_doc(doctype, name=None, *a, **k):
        if doctype == "AL BOM":
            return _FakeQuotationDoc(name or "BOM-1", bom_state)
        if doctype == "AL Profile System":
            return _FakeQuotationDoc(name or "PS-1", ps_state)
        return None

    frappe_mod.get_doc = _get_doc
    frappe_mod.get_all = lambda *a, **k: []
    frappe_mod.has_permission = lambda *a, **k: True
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[])
    frappe_mod.db = types.SimpleNamespace(
        exists=lambda *a, **k: True,
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
    )
    module._bucket_meta_by_code = lambda: {}
    module._bucket_names = lambda: {}
    module._cost_line_labels = lambda: {}

    first = module.get_bom_config("BOM-1")
    assert first["bom_name"] == "Cửa A", first
    assert first["profile_system_name"] == "Hệ nhôm A", first
    assert first["color_doctype"] == "AL Color Standard", first
    assert first["color_query"] == "alumglass.api.pricing_center.color_standard_query", first
    # AL BOM chưa khai uom ⇒ mặc định Bộ (⛔ Item.stock_uom).
    assert first["uom"] == "Bộ", first
    # BOM/hệ nhôm bị sửa sau lần đọc đầu ⇒ lần đọc lại thấy ngay giá trị mới.
    bom_state["bom_name"] = "Cửa B"
    bom_state["uom"] = "Cái"
    ps_state["system_name"] = "Hệ nhôm B"
    second = module.get_bom_config("BOM-1")
    assert second["bom_name"] == "Cửa B", second
    assert second["profile_system_name"] == "Hệ nhôm B", second
    assert second["uom"] == "Cái", second
    print("ok - get_bom_config đọc lại dữ liệu BOM/hệ nhôm hiện tại mỗi lần gọi")


def test_batch_meta_dedupes_and_isolates_row_errors():
    """Batch meta: 1 request gộp trùng cấu hình/tập biến, lỗi 1 dòng ⛔ làm hỏng cả batch."""
    module, frappe_mod = _load_module()
    meta_calls = []
    config_calls = []
    group_calls = []

    def _fake_meta(**kwargs):
        meta_calls.append(kwargs)
        bom = kwargs.get("bom_code")
        if bom == "BOM-PARAM-FAIL" and kwargs.get("params"):
            raise Exception("Không có quyền tạo báo giá theo tham số này")
        if bom == "BOM-DENY":
            raise Exception("Bạn không có quyền xem BOM này")
        return {
            "variables": [
                {"var_name": "W_mm", "var_label": "Rộng", "var_type": "Float"},
                {"var_name": "W_mm", "var_label": "Rộng trùng"},
            ],
            "variable_keys": {"profile_system": "_profile_system"},
        }

    def _fake_config(**kwargs):
        config_calls.append(kwargs)
        if kwargs.get("bom_code") == "BOM-CFG-FAIL":
            raise Exception("Cấu hình chi tiết hỏng")
        return {
            "selection_variables": [{"var_name": "lock_type"}],
            "current_version": kwargs.get("bom_version") or "V1",
            "version_label": "v1.0",
        }

    def _fake_groups(variable_names=None):
        group_calls.append(variable_names)
        return {name: {"group_label": "Nhóm"} for name in (variable_names or [])}

    module._load_variable_set_for_bom = _fake_meta
    module.get_bom_config = _fake_config
    module.get_variable_groups = _fake_groups
    rows = [
        {"key": "r1", "al_bom": "BOM-1", "al_bom_version": "V1",
         "al_bom_vars": json.dumps({"W_mm": 1200, "_profile_system": "PS-1"}),
         "item_code": "SP-1", "item_name": "Cửa 1"},
        {"key": "r2", "al_bom": "BOM-1", "al_bom_version": "V1",
         "al_bom_vars": json.dumps({"W_mm": 1200, "_profile_system": "PS-1"}),
         "item_code": "SP-1", "item_name": "Cửa 1"},
        {"key": "r3", "al_bom": "BOM-1", "al_bom_version": "V2",
         "al_bom_vars": json.dumps({"W_mm": 1200, "_profile_system": "PS-1"}),
         "item_code": "SP-1", "item_name": "Cửa 1"},
        {"key": "r4", "al_bom": "BOM-PARAM-FAIL", "al_bom_version": "V1",
         "al_bom_vars": "{}", "item_code": "SP-2", "item_name": "Cửa 2"},
        {"key": "r5", "al_bom": "BOM-DENY", "al_bom_version": "V1",
         "al_bom_vars": "{}", "item_code": "SP-3", "item_name": "Cửa 3"},
        {"key": "r6", "al_bom": "BOM-CFG-FAIL", "al_bom_version": "V1",
         "al_bom_vars": "{}", "item_code": "SP-4", "item_name": "Cửa 4"},
        {"key": "r7", "al_bom": ""},
    ]
    res = module.get_pricing_rows_meta(rows=json.dumps(rows))
    by_key = {item["key"]: item for item in res["items"]}
    assert by_key["r1"]["error"] == "" and by_key["r2"]["error"] == "", res
    assert by_key["r1"]["meta_key"] == by_key["r2"]["meta_key"], "cùng dữ liệu phải gộp meta"
    assert by_key["r1"]["config_key"] == by_key["r2"]["config_key"], "cùng cấu hình phải gộp config"
    assert by_key["r1"]["meta_key"] != by_key["r3"]["meta_key"], "khác phiên bản phải tách meta"
    assert by_key["r1"]["config_key"] != by_key["r3"]["config_key"]
    assert by_key["r4"]["error"] == "", "thiếu quyền params thì lùi về gọi không params"
    assert by_key["r5"]["error"] and "quyền" in by_key["r5"]["error"], by_key["r5"]
    assert by_key["r6"]["error"] == "", "cấu hình lỗi ⛔ chặn meta"
    assert by_key["r7"]["error"], "dòng thiếu BOM phải báo lỗi riêng"
    # BOM-1 với 2 phiên bản: config gọi 2 lần; r1/r2 chỉ 1 lần; có r4/r6.
    cfg_boms = [c["bom_code"] + "@" + c["bom_version"] for c in config_calls]
    assert cfg_boms.count("BOM-1@V1") == 1, cfg_boms
    assert cfg_boms.count("BOM-1@V2") == 1, cfg_boms
    assert "BOM-CFG-FAIL@V1" in cfg_boms, cfg_boms
    # Profile hệ nhôm đọc từ al_bom_vars (khoá máy chủ khai) nếu client không gửi.
    assert any(c.get("profile_system") == "PS-1" for c in config_calls), config_calls
    # BOM-PARAM-FAIL gọi 2 lần: có params (lỗi) rồi không params (thành công).
    param_fail_calls = [c for c in meta_calls if c.get("bom_code") == "BOM-PARAM-FAIL"]
    assert len(param_fail_calls) == 2, param_fail_calls
    assert param_fail_calls[0].get("params") and not param_fail_calls[1].get("params")
    # Tập tên biến trùng được gộp (r1/r2 dùng chung 1 lượt gọi nhóm).
    assert len(group_calls) == len({json.dumps(sorted(g)) for g in group_calls}), group_calls
    assert res["metas"] and res["configs"] and res["var_meta"], res
    assert res["color_doctype"] == "AL Color Standard", res
    assert res["color_query"] == "alumglass.api.pricing_center.color_standard_query", res
    # Config lỗi cho r6 vẫn có bản ghi config rỗng, meta vẫn dùng được.
    assert res["configs"][by_key["r6"]["config_key"]] == {}


def test_batch_preview_results_errors_and_shared_checks():
    """Batch preview: giữ kiểm quyền như hàm đơn, trả kết quả/lỗi theo từng dòng."""
    module, frappe_mod = _load_module()
    checks = []
    runs = []

    class _ErrBase(Exception):
        pass

    frappe_mod.ValidationError = _ErrBase
    frappe_mod.PermissionError = type("PermissionError", (_ErrBase,), {})
    frappe_mod.db = types.SimpleNamespace(
        exists=lambda doctype, name: name != "BG-MISSING",
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
    )

    def _parse(params):
        if params == "BAD":
            raise _ErrBase("Tham số dòng không hợp lệ")
        if isinstance(params, str):
            return json.loads(params) if params.strip() else {}
        return dict(params or {})

    def _require_quotation(parent, ptype="read"):
        checks.append(("quotation", parent))
        if parent == "Q-DENY":
            raise frappe_mod.PermissionError("Bạn không có quyền xem báo giá này")

    def _require_doc(doctype, name, action_label):
        checks.append((doctype, name))
        if name == "BOM-DENY":
            raise frappe_mod.PermissionError(
                "Bạn không có quyền xem mã BOM 'BOM-DENY' nên không thể tính giá.")

    editable_checks = []

    def _assert_parent_editable(parent):
        editable_checks.append(parent)

    deps = {
        "_parse_preview_params": _parse,
        "_assert_parent_editable": _assert_parent_editable,
        "_require_quotation_permission": _require_quotation,
        "_require_doc_read_permission": _require_doc,
        "_estimate_bom_line_count": lambda p: 1,
        "_get_async_threshold": lambda: 10,
        "_normalize_bom_response": lambda r: r,
        "_enqueue_preview": lambda p, n: {"async": True, "job_id": "J"},
    }
    module._preview_api_deps = lambda: deps

    def _fake_run(engine_params, deps_arg):
        runs.append(engine_params)
        return {"gia_ban": 123, "al_bom": engine_params.get("al_bom", "")}

    module._run_preview_engine = _fake_run
    # Cổng `assert_parent_editable` tiêm qua deps để không nạp engine thật.
    rows = [
        {"key": "a", "params": json.dumps({"al_bom": "BOM-1", "parent": "Q-1"})},
        {"key": "b", "params": json.dumps({"al_bom": "BOM-1", "parent": "Q-1"})},
        {"key": "c", "params": json.dumps({"al_bom": "BOM-DENY", "parent": "Q-1"})},
        {"key": "d", "params": json.dumps({"al_bom": "BOM-1", "parent": "Q-DENY"})},
        {"key": "e", "params": "BAD"},
    ]
    res = module.preview_bom_pricing_batch(
        rows=json.dumps(rows), price_list="BG-1", currency="VND")
    out = {item["key"]: item for item in res["results"]}
    assert out["a"]["result"]["gia_ban"] == 123 and not out["a"].get("error"), out
    assert out["b"]["result"] == out["a"]["result"], "cùng tham số gộp 1 lượt tính"
    assert len(runs) == 1, runs
    assert runs[0]["_price_list"] == "BG-1" and runs[0]["_currency"] == "VND", runs[0]
    assert out["c"]["error"] and "quyền" in out["c"]["error"], out["c"]
    assert out["d"]["error"] and "quyền" in out["d"]["error"], out["d"]
    assert out["e"]["error"] and "Tham số dòng không hợp lệ" in out["e"]["error"], out["e"]
    assert ("AL BOM", "BOM-DENY") in checks, checks
    assert ("quotation", "Q-DENY") in checks, checks
    assert editable_checks and all(p == "Q-1" for p in editable_checks), editable_checks

    # Bảng giá/loại tiền kiểm 1 lần trước cả batch (sai ⇒ chặn toàn bộ).
    try:
        module.preview_bom_pricing_batch(
            rows=json.dumps(rows[:1]), price_list="BG-MISSING", currency="VND")
    except Exception as exc:
        assert "Không tìm thấy bảng giá" in str(exc), str(exc)
    else:
        raise AssertionError("bảng giá sai phải bị chặn")
    try:
        module.preview_bom_pricing_batch(
            rows=json.dumps(rows[:1]), price_list="BG-1", currency="VND")
    except Exception as exc:
        raise AssertionError("lần gọi hợp lệ không được ném: %s" % exc)


def test_get_bom_config_selection_variables_follow_accessory_set():
    """Biến lựa chọn + required bám đúng bộ phụ kiện đang chọn (2026-12-24)."""
    module, frappe_mod = _load_module()
    bom_state = {
        "name": "BOM-1", "bom_code": "BOM-1", "bom_name": "Cửa A",
        "product_type": "", "profile_system": "",
        "default_accessory_set": "ACC-DEFAULT", "variable_set": "",
        "default_cost_template": "", "representative_item": "",
        "current_version": "",
    }
    acc_sets = {
        "ACC-A": _FakeQuotationDoc("ACC-A", {
            "name": "ACC-A", "set_code": "ACC-A", "set_name": "Bộ A",
            "brand": "DRAHO",
            "items": [
                {"selection_group": "khoa", "selection_value": "Đơn",
                 "is_required": 1},
                {"selection_group": "khoa", "selection_value": "Đa",
                 "is_required": 0},
                {"selection_group": "ban_le", "selection_value": "Cối"},
            ],
        }),
        "ACC-B": _FakeQuotationDoc("ACC-B", {
            "name": "ACC-B", "set_code": "ACC-B", "set_name": "Bộ B",
            "brand": "DRAHO",
            "items": [
                {"selection_group": "khoa", "selection_value": "Khác",
                 "is_required": 0},
                {"selection_group": "tay_nam", "selection_value": "Chữ D",
                 "is_required": 1},
            ],
        }),
        "ACC-DEFAULT": _FakeQuotationDoc("ACC-DEFAULT", {
            "name": "ACC-DEFAULT", "set_code": "ACC-DEFAULT",
            "set_name": "Bộ mặc định", "brand": "DRAHO",
            "items": [
                {"selection_group": "mac_dinh", "selection_value": "Có",
                 "is_required": 1},
            ],
        }),
    }
    lib_rows = [
        {"name": "khoa", "var_label": "Loại khóa", "var_type": "Select",
         "select_options": "Giá trị cứng A\nGiá trị cứng B",
         "default_value": "Giá trị cứng A", "group_label": "Phụ kiện",
         "link_doctype": "", "is_system": 0, "is_input": 0},
        {"name": "ban_le", "var_label": "Loại bản lề", "var_type": "Select",
         "select_options": "Cứng C\nCứng D", "default_value": "",
         "group_label": "Phụ kiện", "link_doctype": "", "is_system": 0,
         "is_input": 0},
        {"name": "tay_nam", "var_label": "Loại tay nắm", "var_type": "Select",
         "select_options": "Cứng E", "default_value": "",
         "group_label": "Phụ kiện", "link_doctype": "", "is_system": 0,
         "is_input": 0},
        {"name": "mac_dinh", "var_label": "Lựa chọn mặc định",
         "var_type": "Select", "select_options": "Có\nKhông",
         "default_value": "", "group_label": "Phụ kiện", "link_doctype": "",
         "is_system": 0, "is_input": 0},
    ]

    def _get_doc(doctype, name=None, *a, **k):
        if doctype == "AL BOM":
            return _FakeQuotationDoc(name or "BOM-1", bom_state)
        if doctype == "AL Accessory Set":
            return acc_sets.get(name)
        return None

    def _get_all(doctype, filters=None, fields=None, **kw):
        if doctype == "AL Variable Library":
            wanted = (filters or {}).get("name", ["in", []])
            names = wanted[1] if isinstance(wanted, list) and len(wanted) > 1 else []
            return [r for r in lib_rows if r["name"] in names]
        if doctype == "AL Accessory Set" and filters:
            for key in ("set_code", "set_name"):
                if key in filters:
                    return [{"name": code} for code, d in acc_sets.items()
                            if d.get(key) == filters[key]]
        return []

    frappe_mod.get_doc = _get_doc
    frappe_mod.get_all = _get_all
    frappe_mod.has_permission = lambda *a, **k: True
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[])
    frappe_mod.db = types.SimpleNamespace(
        exists=lambda *a, **k: True,
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
    )
    module._bucket_meta_by_code = lambda: {}
    module._bucket_names = lambda: {}
    module._cost_line_labels = lambda: {}
    frappe_mod.local = types.SimpleNamespace()

    # Chọn bộ A: 2 nhóm khoa + ban_le; khoa required=1, ban_le thiếu field
    # is_required ⇒ 0 (không lỗi); options lấy giá trị trong bộ, ⛔ cứng thư viện.
    cfg_a = module.get_bom_config("BOM-1", accessory_set="ACC-A")
    by_name_a = {v["var_name"]: v for v in cfg_a["selection_variables"]}
    assert list(by_name_a) == ["khoa", "ban_le"], by_name_a
    assert by_name_a["khoa"]["required"] == 1, by_name_a["khoa"]
    assert by_name_a["khoa"]["select_options"] == "Đơn\nĐa", by_name_a["khoa"]
    assert by_name_a["khoa"]["default_value"] == "", by_name_a["khoa"]
    assert by_name_a["ban_le"]["required"] == 0, by_name_a["ban_le"]
    assert by_name_a["ban_le"]["select_options"] == "Cối", by_name_a["ban_le"]
    assert cfg_a["accessory_set"] == "ACC-A", cfg_a["accessory_set"]

    # Cùng request, đổi sang bộ B ⇒ danh sách biến/lựa chọn đổi theo, ⛔ cache
    # bộ A. Truyền tên bộ ("Bộ B") cũng resolve được.
    cfg_b = module.get_bom_config("BOM-1", accessory_set="Bộ B")
    by_name_b = {v["var_name"]: v for v in cfg_b["selection_variables"]}
    assert list(by_name_b) == ["khoa", "tay_nam"], by_name_b
    assert by_name_b["khoa"]["required"] == 0, by_name_b["khoa"]
    assert by_name_b["khoa"]["select_options"] == "Khác", by_name_b["khoa"]
    assert by_name_b["tay_nam"]["required"] == 1, by_name_b["tay_nam"]
    assert cfg_b["accessory_set"] == "ACC-B", cfg_b["accessory_set"]

    # Không truyền accessory_set ⇒ dùng bộ mặc định của BOM.
    cfg_default = module.get_bom_config("BOM-1")
    names_default = [v["var_name"] for v in cfg_default["selection_variables"]]
    assert names_default == ["mac_dinh"], names_default
    assert cfg_default["selection_variables"][0]["required"] == 1
    print("ok - biến lựa chọn phụ kiện bám bộ đang chọn + required theo is_required")


def test_get_bom_config_cost_template_unit_snapshot_and_live():
    """ĐVT khoản mục: snapshot cũ bù theo template, trống ⇒ VNĐ (2026-12-24)."""
    module, frappe_mod = _load_module()
    bom_state = {
        "name": "BOM-1", "bom_code": "BOM-1", "bom_name": "Cửa A",
        "product_type": "", "profile_system": "",
        "default_accessory_set": "", "variable_set": "",
        "default_cost_template": "CT-1", "representative_item": "",
        "current_version": "V1",
    }
    snap = {
        "template_code": "CT-1", "template_name": "Mẫu chuẩn",
        "items": [
            {"line_code": "TONG_VL", "line_label": "Tổng vật liệu",
             "calc_formula": "VL_NHOM", "sort_order": 1,
             "is_subtotal": 1},
            {"line_code": "TONG_M2", "line_label": "Tổng diện tích",
             "calc_formula": "(W_mm/1000)*(H_mm/1000)", "sort_order": 2},
        ],
    }
    version_state = _FakeQuotationDoc("V1", {
        "bom": "BOM-1", "version_name": "v1.0",
        "cost_template_snapshot": json.dumps(snap),
    })

    def _get_doc(doctype, name=None, *a, **k):
        if doctype == "AL BOM":
            return _FakeQuotationDoc(name or "BOM-1", bom_state)
        if doctype == "AL BOM Version":
            return version_state
        if doctype == "AL Cost Template" and name == "CT-LIVE":
            return _FakeQuotationDoc("CT-LIVE", {
                "template_code": "CT-LIVE", "template_name": "Mẫu sống",
                "items": [
                    {"line_code": "TONG_M2", "line_label": "Tổng diện tích",
                     "unit": "m2", "calc_formula": "x", "sort_order": 1},
                    {"line_code": "GIA_VAT", "line_label": "Giá bán có VAT",
                     "unit": "", "calc_formula": "y", "sort_order": 2},
                ],
            })
        return None

    def _get_all(doctype, filters=None, fields=None, **kw):
        if doctype == "AL Cost Template Item":
            return [
                {"line_code": "TONG_M2", "unit": "m2"},
                {"line_code": "TONG_VL", "unit": ""},
            ]
        return []

    frappe_mod.get_doc = _get_doc
    frappe_mod.get_all = _get_all
    frappe_mod.has_permission = lambda *a, **k: True
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[])
    frappe_mod.db = types.SimpleNamespace(
        exists=lambda *a, **k: True,
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
    )
    module._bucket_meta_by_code = lambda: {}
    module._bucket_names = lambda: {}
    module._cost_line_labels = lambda: {}
    module._summary_role_for_cost_line = lambda *a, **k: ""

    cfg = module.get_bom_config("BOM-1")
    items = {x["line_code"]: x for x in cfg["cost_template_items"]}
    assert items["TONG_M2"]["unit"] == "m2", items["TONG_M2"]
    assert items["TONG_M2"]["unit_is_currency"] == 0, items["TONG_M2"]
    assert items["TONG_VL"]["unit"] == "VNĐ", items["TONG_VL"]
    assert items["TONG_VL"]["unit_is_currency"] == 1, items["TONG_VL"]

    # Không có version (fallback template sống) ⇒ đọc unit từ chính template.
    bom_state["default_cost_template"] = "CT-LIVE"
    bom_state["current_version"] = ""
    cfg_live = module.get_bom_config("BOM-1")
    live_items = {x["line_code"]: x for x in cfg_live["cost_template_items"]}
    assert live_items["TONG_M2"]["unit"] == "m2", live_items["TONG_M2"]
    assert live_items["TONG_M2"]["unit_is_currency"] == 0, live_items["TONG_M2"]
    assert live_items["GIA_VAT"]["unit"] == "VNĐ", live_items["GIA_VAT"]
    assert live_items["GIA_VAT"]["unit_is_currency"] == 1, live_items["GIA_VAT"]
    print("ok - cost_template_items có ĐVT: snapshot cũ bù theo template, trống ⇒ VNĐ")


def test_normalize_cost_template_unit_dien_tich_theo_nhan():
    """ĐVT: `unit` khai tường minh thắng; trống + nhãn diện tích ⇒ m2, còn lại VNĐ."""
    module, frappe_mod = _load_module()
    assert module._normalize_cost_template_unit("") == ("VNĐ", 1)
    assert module._normalize_cost_template_unit("", "Tổng diện tích") == ("m2", 0)
    assert module._normalize_cost_template_unit("", "DIỆN TÍCH KÍNH") == ("m2", 0)
    assert module._normalize_cost_template_unit("", "Total area") == ("m2", 0)
    assert module._normalize_cost_template_unit("", "Tổng vật liệu") == ("VNĐ", 1)
    # Khai tường minh thì giữ đúng chuỗi người dùng khai.
    assert module._normalize_cost_template_unit("m2", "Tổng diện tích") == ("m2", 0)
    assert module._normalize_cost_template_unit("VNĐ", "Tổng diện tích") == ("VNĐ", 1)
    assert module._normalize_cost_template_unit("kg", "") == ("kg", 0)

    # get_bom_config: snapshot thiếu unit lẫn line_label ⇒ nhãn lấy từ metadata
    # vẫn suy được m2 cho dòng diện tích, không thành VNĐ.
    bom_state = {
        "name": "BOM-1", "bom_code": "BOM-1", "bom_name": "Cửa A",
        "product_type": "", "profile_system": "",
        "default_accessory_set": "", "variable_set": "",
        "default_cost_template": "CT-1", "representative_item": "",
        "current_version": "V1",
    }
    snap = {
        "template_code": "CT-1", "template_name": "Mẫu chuẩn",
        "items": [
            {"line_code": "DT_KHAC", "line_label": "",
             "calc_formula": "x", "sort_order": 1},
            {"line_code": "TONG_VL", "line_label": "Tổng vật liệu",
             "calc_formula": "y", "sort_order": 2},
        ],
    }
    version_state = _FakeQuotationDoc("V1", {
        "bom": "BOM-1", "version_name": "v1.0",
        "cost_template_snapshot": json.dumps(snap),
    })

    def _get_doc(doctype, name=None, *a, **k):
        if doctype == "AL BOM":
            return _FakeQuotationDoc(name or "BOM-1", bom_state)
        if doctype == "AL BOM Version":
            return version_state
        return None

    frappe_mod.get_doc = _get_doc
    frappe_mod.get_all = lambda *a, **k: []
    frappe_mod.has_permission = lambda *a, **k: True
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[])
    frappe_mod.db = types.SimpleNamespace(
        exists=lambda *a, **k: True,
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
    )
    module._bucket_meta_by_code = lambda: {}
    module._bucket_names = lambda: {}
    module._cost_line_labels = lambda: {"DT_KHAC": "Diện tích khác"}
    module._summary_role_for_cost_line = lambda *a, **k: ""
    cfg = module.get_bom_config("BOM-1")
    items = {x["line_code"]: x for x in cfg["cost_template_items"]}
    assert items["DT_KHAC"]["unit"] == "m2", items["DT_KHAC"]
    assert items["DT_KHAC"]["unit_is_currency"] == 0, items["DT_KHAC"]
    assert items["TONG_VL"]["unit"] == "VNĐ", items["TONG_VL"]
    assert items["TONG_VL"]["unit_is_currency"] == 1, items["TONG_VL"]
    print("ok - ĐVT dòng diện tích suy từ nhãn khoản mục, không thành VNĐ")


def test_request_cache_per_request_and_no_mutation_leak():
    """Cache metadata treo ở frappe.local: dùng lại trong 1 request, tách request, trả bản sao."""
    module, frappe_mod = _load_module()
    calls = {"n": 0}

    def _get_all(doctype, **kwargs):
        calls["n"] += 1
        if doctype == "AL Color Standard":
            return [{"name": "WHITE", "color_name": "Trắng sứ"}]
        return []

    frappe_mod.get_all = _get_all
    frappe_mod.has_permission = lambda *a, **k: True
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[])
    # Không có frappe.local ⇒ ⛔ cache (stub test cũ vẫn đọc mới mỗi lần).
    a = module._color_options()
    b = module._color_options()
    assert calls["n"] == 2, calls
    assert a == b
    # Có frappe.local ⇒ cache trong request.
    frappe_mod.local = types.SimpleNamespace()
    calls["n"] = 0
    first = module._color_options()
    second = module._color_options()
    assert calls["n"] == 1, calls
    assert first == second
    # Sửa kết quả trả về ⛔ làm bẩn cache.
    first.append({"value": "MUTATED", "label": "Bẩn"})
    third = module._color_options()
    assert len(third) == 1 and third[0]["value"] == "WHITE", third
    # Request mới => frappe.local mới => đọc lại.
    frappe_mod.local = types.SimpleNamespace()
    calls["n"] = 0
    module._color_options()
    assert calls["n"] == 1, calls
    # Các metadata tĩnh khác dùng chung cơ chế cache theo request.
    calls["n"] = 0
    module.enum_label_catalog()
    module.enum_label_catalog()
    n_after_enum = calls["n"]
    assert n_after_enum > 0
    module.enum_label_catalog()
    assert calls["n"] == n_after_enum, "gọi lại trong cùng request phải trúng cache"


def _fake_accessory_stub(frappe_mod, sets):
    """Stub `AL Accessory Set`: chỉ docname có thật mới được `get_doc`.

    Mô phỏng hành vi Frappe thật: `get_doc` với bản ghi không tồn tại ghi
    «AL Accessory Set … not found» (đây là message rác từng nổi lên UI).
    """
    calls = {"get_doc": [], "messages": []}

    def _exists(doctype, name, *a, **k):
        if doctype == "AL Accessory Set":
            return name in sets
        return True

    def _get_doc(doctype, name=None, *a, **k):
        if doctype == "AL Accessory Set":
            calls["get_doc"].append(name)
            if name not in sets:
                calls["messages"].append(
                    "AL Accessory Set %s not found" % name)
                raise Exception("AL Accessory Set %s not found" % name)
            return _FakeQuotationDoc(name, dict(sets[name]))
        return None

    def _get_all(doctype, filters=None, fields=None, **kw):
        if doctype == "AL Accessory Set" and filters:
            out = []
            for code, data in sets.items():
                for fld in ("set_code", "set_name", "name"):
                    expected = data.get(fld) or code
                    if filters.get(fld) == expected:
                        out.append({"name": code})
                        break
            limit = (kw.get("limit") or kw.get("page_length")
                     or kw.get("limit_page_length") or len(out))
            return out[:limit]
        return []

    frappe_mod.db = types.SimpleNamespace(
        exists=_exists,
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
    )
    frappe_mod.get_doc = _get_doc
    frappe_mod.get_all = _get_all
    return calls


def test_resolve_accessory_set_khong_goi_get_doc_bang_ten_hien_thi():
    """Dữ liệu cũ lưu tên hiển thị/set_code ⇒ resolve ra docname, ⛔ not found."""
    module, frappe_mod = _load_module()
    calls = _fake_accessory_stub(frappe_mod, {
        "ACC-CDMQ-4C": {
            "set_code": "ACC-CDMQ-4C", "set_name": "Bộ PK Cửa đi 4 cánh"},
        "ACC-DRAHO": {
            "set_code": "SET-DRAHO",
            "set_name": "Bộ PK Cửa đi mở quay 2 cánh — Draho"},
    })

    doc = module._resolve_accessory_set_doc("Bộ PK Cửa đi 4 cánh")
    assert doc is not None and doc.name == "ACC-CDMQ-4C", doc
    assert "Bộ PK Cửa đi 4 cánh" not in calls["get_doc"], calls
    assert calls["messages"] == [], calls

    doc_code = module._resolve_accessory_set_doc("SET-DRAHO")
    assert doc_code is not None and doc_code.name == "ACC-DRAHO", doc_code
    assert calls["messages"] == [], calls

    doc_direct = module._resolve_accessory_set_doc("ACC-CDMQ-4C")
    assert doc_direct is not None and doc_direct.name == "ACC-CDMQ-4C", doc_direct

    calls["get_doc"].clear()
    missing = module._resolve_accessory_set_doc("Bộ PK Không Tồn Tại")
    assert missing is None, missing
    assert calls["get_doc"] == [], calls
    assert calls["messages"] == [], calls


def test_quotation_item_to_row_chuan_hoa_accessory_set_ve_docname():
    """`al_bom_vars._accessory_set` là tên hiển thị ⇒ đổi về docname, giữ khoá khác."""
    module, frappe_mod = _load_module()
    calls = _fake_accessory_stub(frappe_mod, {
        "ACC-CDMQ-4C": {
            "set_code": "ACC-CDMQ-4C", "set_name": "Bộ PK Cửa đi 4 cánh"},
    })
    item = {
        "name": "QI-1", "item_code": "SP-01", "item_name": "Cửa",
        "al_bom": "BOM-01", "al_bom_version": "V1",
        "al_bom_vars": json.dumps({
            "_accessory_set": "Bộ PK Cửa đi 4 cánh",
            "accessory_set": "ACC-CDMQ-4C",
            "W_mm": 1200,
            "extra_vars": {"W_mm": 1200},
        }, ensure_ascii=False),
    }
    row = module._quotation_item_to_row(item, 1)
    assert row["vars"]["_accessory_set"] == "ACC-CDMQ-4C", row["vars"]
    assert json.loads(row["al_bom_vars"])["_accessory_set"] == "ACC-CDMQ-4C"
    assert row["vars"]["accessory_set"] == "ACC-CDMQ-4C", row["vars"]
    assert row["vars"]["W_mm"] == 1200, row["vars"]
    assert row["vars"]["extra_vars"] == {"W_mm": 1200}, row["vars"]
    assert calls["messages"] == [], calls

    # Không resolve được ⇒ giữ nguyên dữ liệu cũ, không gọi get_doc.
    calls["get_doc"].clear()
    item_old = dict(item, al_bom_vars=json.dumps({
        "_accessory_set": "Bộ PK Đã Xoá", "W_mm": 1200}, ensure_ascii=False))
    row_old = module._quotation_item_to_row(item_old, 2)
    assert row_old["vars"]["_accessory_set"] == "Bộ PK Đã Xoá", row_old["vars"]
    assert row_old["vars"]["W_mm"] == 1200, row_old["vars"]
    assert calls["get_doc"] == [], calls
    assert calls["messages"] == [], calls


def test_bom_uom_map_falls_back_to_accessory_set_uom():
    """ĐVT sản phẩm: AL BOM.uom → AL Accessory Set.uom → Bộ (batch, ⛔ N+1)."""
    module, frappe_mod = _load_module()

    def _get_all(doctype, filters=None, fields=None, **kw):
        if doctype == "UOM":
            return [{"name": n} for n in ("Bộ", "Cái", "m")]
        if doctype == "AL BOM":
            return [
                {"name": "BOM-A", "uom": "", "default_accessory_set": "ACC-1"},
                {"name": "BOM-B", "uom": "Cái", "default_accessory_set": "ACC-1"},
                {"name": "BOM-C", "uom": "Nos", "default_accessory_set": "ACC-1"},
                {"name": "BOM-D", "uom": "", "default_accessory_set": "ACC-KHONG"},
            ]
        if doctype == "AL Accessory Set":
            return [{"name": "ACC-1", "uom": "m"}]
        return []

    frappe_mod.get_all = _get_all
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[])
    mapping = module._bom_uom_map(["BOM-A", "BOM-B", "BOM-C", "BOM-D"])
    assert mapping == {
        "BOM-A": "m", "BOM-B": "Cái", "BOM-C": "m", "BOM-D": "Bộ",
    }, mapping


def test_get_bom_config_uom_falls_back_to_accessory_set():
    module, frappe_mod = _load_module()
    bom_state = {
        "name": "BOM-1", "bom_code": "BOM-1", "bom_name": "Cửa",
        "product_type": "", "profile_system": "",
        "default_accessory_set": "ACC-1", "variable_set": "",
        "default_cost_template": "", "representative_item": "",
        "current_version": "", "uom": "",
    }
    acc_state = {
        "name": "ACC-1", "set_code": "ACC-1", "set_name": "Bộ PK",
        "brand": "", "uom": "Cái", "items": [],
    }

    def _get_doc(doctype, name=None, *a, **k):
        if doctype == "AL BOM":
            return _FakeQuotationDoc(name or "BOM-1", bom_state)
        if doctype == "AL Accessory Set":
            return _FakeQuotationDoc(name or "ACC-1", acc_state)
        return None

    frappe_mod.get_doc = _get_doc
    frappe_mod.get_all = lambda *a, **k: []
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[])
    frappe_mod.db = types.SimpleNamespace(
        exists=lambda *a, **k: True,
        get_value=lambda *a, **k: None,
        get_single_value=lambda *a, **k: None,
    )
    frappe_mod.has_permission = lambda *a, **k: True
    module._bucket_meta_by_code = lambda: {}
    module._bucket_names = lambda: {}
    module._cost_line_labels = lambda: {}
    cfg = module.get_bom_config("BOM-1")
    assert cfg["uom"] == "Cái", cfg
    bom_state["uom"] = "m"
    cfg2 = module.get_bom_config("BOM-1")
    assert cfg2["uom"] == "m", cfg2


def test_product_item_info_uom_falls_back_to_accessory_set():
    module, frappe_mod = _load_module()

    def _get_all(doctype, filters=None, fields=None, **kw):
        if doctype == "Item":
            return [{"name": "SP-1", "item_name": "Cửa", "image": "",
                     "stock_uom": "Nos", "brand": "", "description": ""}]
        if doctype == "AL BOM":
            return [{"name": "BOM-1", "bom_code": "BOM-1", "bom_name": "BOM",
                     "representative_item": "SP-1", "current_version": "",
                     "product_type": "", "brand": "", "profile_system": "",
                     "default_accessory_set": "ACC-1", "uom": ""}]
        if doctype == "UOM":
            return [{"name": "Cái"}, {"name": "Bộ"}]
        return []

    frappe_mod.get_all = _get_all
    frappe_mod.db.get_value = lambda doctype, name, fields=None, *a, **k: (
        {"set_name": "Bộ PK", "brand": "DRAHO", "uom": "cái"}
        if doctype == "AL Accessory Set" else None
    )
    info = module.get_product_item_info("SP-1", "")
    assert info["uom"] == "Cái", info


def main():
    tests = [
        test_split_description_and_params,
        test_find_prepared_by_field_meta_only,
        test_template_tax_rate_dynamic,
        test_quotation_vat_rate_from_doc,
        test_row_materials_xlsx_rows_dimensions_and_kl,
        test_quotation_item_to_row_keeps_saved_result,
        test_quotation_item_to_row_syncs_legacy_product_uom,
        test_update_quotation_cleans_numeric_vars_and_syncs_uom,
        test_quotation_quote_info_splits_terms_and_prepared,
        test_default_validity_days_reads_config,
        test_line_group_kind_and_thickness,
        test_xlsx_color_and_bucket_fallbacks,
        test_xlsx_write_quote_sheets_shared_description_and_labels,
        test_xlsx_quote_sheets_new_columns_order_and_fallback,
        test_payment_terms_template_text_vietnamese_due_date,
        test_version_names_map_and_quotation_row_label,
        test_cost_line_labels_and_link_title_field,
        test_get_bom_detail_display_labels_for_links_and_row_slug,
        test_glass_representative_helpers,
        test_effective_customer_code_and_row_fallback,
        test_row_materials_display_columns_aluminum_and_glass,
        test_accessory_set_query_and_link_display_names,
        test_get_product_item_info_syncs_item_and_bom,
        test_dynamic_metadata_from_doctypes_and_translations,
        test_variable_roles_metadata_only,
        test_get_variable_groups_tra_ve_vai_tro_metadata,
        test_glass_master_query_and_color_options_dynamic,
        test_description_templates_samples_server,
        test_list_quotations_only_draft_and_submit,
        test_load_quotation_for_pricing_flags,
        test_update_quotation_guard_submitted_and_update_items,
        test_update_quotation_syncs_image_fields_and_clear_flag,
        test_update_quotation_persists_latest_params_and_line_edits,
        test_quotation_item_to_row_restores_line_edits,
        test_update_quotation_persists_line_edits_field,
        test_load_quotation_reflects_direct_edits_and_bom_version,
        test_get_bom_config_doc_reads_current_data_each_call,
        test_get_bom_config_selection_variables_follow_accessory_set,
        test_get_bom_config_cost_template_unit_snapshot_and_live,
        test_batch_meta_dedupes_and_isolates_row_errors,
        test_batch_preview_results_errors_and_shared_checks,
        test_normalize_cost_template_unit_dien_tich_theo_nhan,
        test_request_cache_per_request_and_no_mutation_leak,
        test_resolve_accessory_set_khong_goi_get_doc_bang_ten_hien_thi,
        test_quotation_item_to_row_chuan_hoa_accessory_set_ve_docname,
        test_bom_uom_map_falls_back_to_accessory_set_uom,
        test_get_bom_config_uom_falls_back_to_accessory_set,
        test_product_item_info_uom_falls_back_to_accessory_set,
    ]
    passed = 0
    for fn in tests:
        fn()
        passed += 1
        print("ok - %s" % fn.__name__)
    print("")
    print("PASS: %d/%d" % (passed, len(tests)))


if __name__ == "__main__":
    main()
