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
    frappe_mod.get_meta = lambda doctype: types.SimpleNamespace(
        has_field=lambda fieldname: True, fields=[],
    )
    frappe_mod.db = types.SimpleNamespace(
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
    assert abs(glass["kl"] - 1200 * 2200 / 1_000_000 * 4) < 1e-9, glass
    assert glass["amount"] == 800, glass
    assert alu["width"] is None and alu["length"] == 6000, alu
    assert alu["total_sl"] == 4, alu
    assert abs(alu["kl"] - 6000 * 4 / 1000 * 1.2) < 1e-9, alu
    assert acc["length"] is None and acc["width"] is None and acc["kl"] is None, acc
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
        "Rộng (mm)", "Cao (mm)", "Dày (mm)", "SL", "Tổng SL", "Tổng Dài",
        "Trọng lượng (kg/m)", "KL", "ĐVT", "Màu sắc", "Nơi cấp",
        "Vị trí lắp đặt", "Góc cắt", "Ghi chú", "Đơn giá", "Thành tiền",
    ], header2
    assert header2.index("Tổng Dài") == header2.index("Tổng SL") + 1
    assert header2.index("ĐVT") == header2.index("KL") + 1
    assert "Dài (mm)" not in header2
    nhom_row = next(r for r in sheet2.rows[1:] if r.cells[3].value == "NHOM-01")
    assert nhom_row.cells[2].value == "Vật liệu nhôm"
    assert nhom_row.cells[5].value == 2400 and nhom_row.cells[6].value == "—", "0/trống ⇒ «—»"
    assert nhom_row.cells[7].value == 1.4, "nhôm có Dày"
    assert nhom_row.cells[8].value == 2 and nhom_row.cells[9].value == 4
    assert nhom_row.cells[10].value == 9600, "Tổng Dài nhôm = Rộng x Tổng SL"
    assert abs(nhom_row.cells[12].value - 11.52) < 1e-6, "KL không kèm đơn vị"
    assert nhom_row.cells[13].value == "m", "ĐVT sau KL"
    assert nhom_row.cells[14].value == "Trắng sứ"
    assert nhom_row.cells[15].value == "Công ty" and nhom_row.cells[16].value == "Cánh mở"
    assert nhom_row.cells[17].value == "45°"
    kinh_row = next(r for r in sheet2.rows[1:] if r.cells[3].value == "KINH-01")
    assert kinh_row.cells[5].value == 1200 and kinh_row.cells[6].value == 1800
    assert kinh_row.cells[7].value == "—", "kính không điền Dày dù có total_thick_mm"
    assert abs(kinh_row.cells[10].value - 4.32) < 1e-6, "tấm 2D: Tổng Dài = Rộng x Cao x Tổng SL"
    assert abs(kinh_row.cells[12].value - 4.32) < 1e-6
    assert kinh_row.cells[13].value == "m²"
    assert kinh_row.cells[14].value == "Chưa có tên màu", "không phơi mã màu GREEN"
    assert kinh_row.cells[15].value == "Nhà máy", "NM ⇒ Nhà máy"
    # Ghi chú đơn vị dưới bảng.
    sheet2_text = " ".join(str(c.value) for r in sheet2.rows for c in r.cells)
    assert "Tổng Dài của nhôm tính bằng mm" in sheet2_text
    assert "kính/tấm 2D tính bằng m²" in sheet2_text
    assert "«—» = không có số liệu" in sheet2_text
    for r in sheet2.rows[1:]:
        values = [str(c.value) for c in r.cells]
        assert "VL_NHOM" not in values and "VL_KINH" not in values
        assert "GREEN" not in values and "WHITE" not in values
        assert "CT" not in values and "NM" not in values, "⛔ phơi mã trần CT/NM"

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
    assert resolver.glass_default_code(
        {"is_representative_glass": 1, "item_code": "KINH_02"}) == "KINH_02"
    assert resolver.glass_default_code(
        {"is_representative_glass": 0, "item_code": "KINH-LOWE-24"}) == ""
    rep, real = resolver.glass_group_rep(
        {"is_representative_glass": 1, "item_code": "KINH_01", "slug": "kinh_tren"})
    assert (rep, real) == ("__slug__kinh_tren", False), (rep, real)
    rep2, real2 = resolver.glass_group_rep(
        {"default_glass_master": "GM-01", "slug": "kinh_tren"})
    assert (rep2, real2) == ("GM-01", True), (rep2, real2)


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
            "item_code": "KINH_02", "item_name": "Kính đại diện 02", "cost_bucket": "VL_KINH",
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
    assert alu["total_length"] == 6000 * 6, alu
    assert alu["color"] == "WHITE" and alu["cut_angle"] == "45°", alu
    assert glass["kind"] == "area" and glass["display_width"] == 1200, glass
    assert glass["display_height"] == 2200 and glass["display_thickness"] is None, glass
    assert abs(glass["total_length"] - 1.2 * 2.2 * 6) < 1e-9, glass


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
    assert info["uom"] == "Nos" and info["item_image"] == "/files/sp.png", info
    assert info["description"] == "Cửa đầy đủ", info
    assert info["bom"] == "BOM-CDMQ-2C" and info["bom_code"] == "BOM-CDMQ-2C", info
    assert info["version_name"] == "v1.0", info
    assert info["profile_system"] == "Hệ Xingfa 55", info
    assert info["accessory_set"] == "Bộ PK Draho", info
    assert info["accessory_brand"] == "DRAHO", info


def main():
    tests = [
        test_split_description_and_params,
        test_find_prepared_by_field_meta_only,
        test_template_tax_rate_dynamic,
        test_quotation_vat_rate_from_doc,
        test_row_materials_xlsx_rows_dimensions_and_kl,
        test_quotation_item_to_row_keeps_saved_result,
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
