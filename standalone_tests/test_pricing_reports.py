"""Test thuần Python cho `alumglass/api/pricing_reports.py` + bộ Print Format.

Không cần site Frappe: nạp module với stub `frappe` tối thiểu và kiểm:
  - Bộ dựng 6 báo cáo (vật tư, chi phí, nhôm, kính, phụ kiện, bản in khách)
    tính đúng số liệu từ kết quả tính giá thật, nhân theo số lượng sản phẩm.
  - Escape HTML chống XSS, chặn URL ảnh nguy hiểm, không phơi mã nhóm kỹ thuật.
  - 6 template Print Format tồn tại, gọi hàm máy chủ và không dùng CSS zoom
    (wkhtmltopdf).
  - 5 Print Format báo cáo được khai báo trong module setup riêng.

CÁCH CHẠY (không cần site):
    python3 standalone_tests/test_pricing_reports.py
"""

import copy
import datetime
import importlib.util
import json
import os
import re
import sys
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
_REPORTS_PATH = os.path.join(_REPO_ROOT, "alumglass", "api", "pricing_reports.py")
_SETUP_PATH = os.path.join(_REPO_ROOT, "alumglass", "setup", "pricing_report_formats.py")
_TEMPLATE_DIR = os.path.join(_REPO_ROOT, "alumglass", "templates", "print_formats")


def _load_reports_module():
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

    utils_mod = types.ModuleType("frappe.utils")
    utils_mod.flt = lambda value=0, precision=None: float(value or 0)

    def _getdate(value):
        if isinstance(value, (datetime.date, datetime.datetime)):
            return value
        return datetime.date.fromisoformat(str(value)[:10])

    utils_mod.getdate = _getdate

    saved = {name: sys.modules.get(name) for name in ("frappe", "frappe.utils")}
    sys.modules["frappe"] = frappe_mod
    sys.modules["frappe.utils"] = utils_mod
    try:
        spec = importlib.util.spec_from_file_location("alumglass_pricing_reports_under_test", _REPORTS_PATH)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        for name, previous in saved.items():
            if previous is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = previous


def _sample_rows():
    result_1 = {
        "lines": [
            {
                "item_code": "NHOM-01", "item_name": "Thanh nhôm đứng", "cost_bucket": "VL_NHOM",
                "width": 2400, "height": 0, "qty": 2, "total_qty": 4.8,
                "unit": "m", "unit_price": 100000, "line_total": 480000,
                "weight_per_unit": 1.2, "has_weight": 1, "color": "WHITE",
                "supplier_location": "Kho A", "install_position": "Cánh mở",
            },
            {
                "item_code": "KINH-01", "item_name": "Kính cường lực 10mm", "cost_bucket": "VL_KINH",
                "width": 1200, "height": 1800, "qty": 1, "total_qty": 2.16,
                "unit": "m²", "unit_price": 500000, "line_total": 1080000,
                "color": "CLEAR", "supplier_location": "Kính A", "install_position": "Cánh",
            },
            {
                "item_code": "PK-01", "item_name": "Bản lề inox", "cost_bucket": "VL_PK",
                "qty": 1, "total_qty": 3, "unit": "bộ",
                "unit_price": 50000, "line_total": 150000, "supplier_location": "Draho",
            },
            {
                "item_code": "VTP-01", "item_name": "Keo silicone", "cost_bucket": "VL_VTP",
                "qty": 1, "total_qty": 2, "unit": "chai",
                "unit_price": 30000, "line_total": 60000,
            },
        ],
        "buckets": {
            "VL_NHOM": 480000, "VL_KINH": 1080000, "VL_PK": 150000, "VL_VTP": 60000,
        },
        "cost_template": {
            "TONG_VL": 1770000, "TONG_NC": 500000, "TONG_OH": 300000,
            "GIA_THANH": 2570000, "PROFIT": 680000, "GIA_BAN": 3250000,
        },
        "gia_ban": 3250000,
    }
    result_2 = copy.deepcopy(result_1)
    result_2["lines"] = [
        result_2["lines"][2],
        {
            "item_code": "NHOM-02", "item_name": "Thanh nhôm ngang", "cost_bucket": "VL_NHOM",
            "width": 1100, "height": 0, "qty": 1, "total_qty": 1.1,
            "unit": "m", "unit_price": 100000, "line_total": 110000,
            "weight_per_unit": 0.9, "has_weight": 1, "color": "DARK",
            "supplier_location": "Kho B", "install_position": "Khung",
        },
    ]
    result_2["buckets"] = {"VL_NHOM": 110000, "VL_PK": 150000}
    result_2["cost_template"] = {
        "TONG_VL": 260000, "TONG_NC": 50000, "TONG_OH": 20000,
        "GIA_THANH": 330000, "PROFIT": 20000, "GIA_BAN": 350000,
    }
    result_2["gia_ban"] = 350000

    rows = [
        {
            "item_code": "SP-01", "product_code": "SP-01", "item_name": "Cửa đi 2 cánh",
            "customer_item_code": "KH-CUA-01", "description": "Cửa đi 2 cánh mở trong",
            "qty": 2, "uom": "Bộ", "price_before_vat": 3250000, "unit_price": 3250000,
            "amount": 6500000, "calc_status": "priced",
            "al_bom": "BOM-CUA", "al_bom_vars": '{"aluminum_color":"WHITE","color_glass":"CLEAR"}',
            "result": result_1, "item_image": "https://cdn.example/a.png",
        },
        {
            "item_code": "SP-02", "product_code": "SP-02", "item_name": "Cửa sổ 1 cánh",
            "customer_item_code": "KH-CUA-02", "description": "Cửa sổ mở hất",
            "qty": 1, "uom": "Bộ", "price_before_vat": 350000, "unit_price": 350000,
            "amount": 350000, "calc_status": "priced",
            "al_bom": "BOM-SO", "al_bom_vars": '{"aluminum_color":"DARK"}',
            "result": result_2,
        },
    ]
    return rows


COLOR_NAMES = {"WHITE": "Trắng sứ", "DARK": "Đen", "CLEAR": "Trong"}
BUCKET_LABELS = {
    "VL_NHOM": "Vật liệu nhôm", "VL_KINH": "Vật liệu kính",
    "VL_PK": "Phụ kiện", "VL_VTP": "Vật tư phụ",
}


def test_materials_report():
    mod = _load_reports_module()
    data = mod.build_materials_report(
        _sample_rows(), {}, {"bucket_labels": BUCKET_LABELS, "color_names": COLOR_NAMES}
    )
    assert data["has_data"] is True
    assert [g["code"] for g in data["groups"]] == ["VL_NHOM", "VL_KINH", "VL_PK", "VL_VTP"]
    by_code = {}
    for grp in data["groups"]:
        for row in grp["rows"]:
            by_code.setdefault(row["code"], row)
    # Nhôm: 2 sản phẩm khác mã nhôm; Kính chỉ có ở SP-01; PK gom cả 2 sản phẩm.
    assert abs(by_code["NHOM-01"]["qty"] - 9.6) < 1e-9        # 4.8 m x 2 bộ
    assert abs(by_code["NHOM-01"]["amount"] - 960000) < 1e-6   # 480.000 x 2
    assert abs(by_code["KINH-01"]["qty"] - 4.32) < 1e-9
    assert abs(by_code["KINH-01"]["amount"] - 2160000) < 1e-6
    assert abs(by_code["PK-01"]["qty"] - 9) < 1e-9             # 3 x 2 + 3 x 1
    assert abs(by_code["PK-01"]["amount"] - 450000) < 1e-6
    assert by_code["PK-01"]["used_in"] == ["SP-01", "SP-02"]
    assert by_code["PK-01"]["uom"] == "bộ"
    assert abs(by_code["VTP-01"]["qty"] - 4) < 1e-9
    assert abs(data["grand_total"] - (960000 + 110000 + 2160000 + 450000 + 120000)) < 1e-6
    summary = {g["code"]: g["amount"] for g in data["summary_groups"]}
    assert abs(summary["VL_PK"] - 450000) < 1e-6
    print("ok - báo cáo vật tư: gom nhóm, nhân số lượng, used_in")


def test_cost_report():
    mod = _load_reports_module()
    data = mod.build_cost_report(_sample_rows(), {})
    assert data["has_data"] is True
    keys = [c["key"] for c in data["columns"]]
    assert "machine" not in keys, "⛔ bịa cột Máy khi dữ liệu không có"
    assert keys == ["material", "labor", "overhead", "profit", "sell"]
    r1 = data["rows"][0]
    assert abs(r1["values"]["material"] - 1770000 * 2) < 1e-6
    assert abs(r1["values"]["labor"] - 500000 * 2) < 1e-6
    assert abs(r1["values"]["overhead"] - 300000 * 2) < 1e-6
    assert abs(r1["values"]["profit"] - 680000 * 2) < 1e-6
    assert abs(r1["values"]["sell"] - 3250000 * 2) < 1e-6
    assert abs(data["totals"]["sell"] - (6500000 + 350000)) < 1e-6
    assert abs(data["totals"]["material"] - (3540000 + 260000)) < 1e-6
    print("ok - báo cáo chi phí: pivot ngang, ẩn cột không có dữ liệu")


def test_aluminum_report():
    mod = _load_reports_module()
    data = mod.build_aluminum_report(
        _sample_rows(), {}, {"color_names": COLOR_NAMES}
    )
    rows = data["rows"]
    assert len(rows) == 2  # NHOM-01 (SP-01) + NHOM-02 (SP-02)
    # Kiểm dòng NHOM-01: 2 thanh/bộ x 2 bộ = 4 thanh, dài 2400 mm, 9.6 m, 11.52 kg
    nhom1 = next(r for r in rows if r["material_code"] == "NHOM-01")
    assert nhom1["qty"] == 4
    assert abs(nhom1["length_mm"] - 2400) < 1e-9
    assert abs(nhom1["total_length_m"] - 9.6) < 1e-9
    assert abs(nhom1["kg_per_m"] - 1.2) < 1e-9
    assert abs(nhom1["weight_kg"] - 11.52) < 1e-6  # 4.8 x 2 x 1.2
    assert nhom1["color"] == "Trắng sứ"
    assert nhom1["supplier"] == "Kho A"
    assert nhom1["install_position"] == "Cánh mở"
    nhom2 = next(r for r in rows if r["material_code"] == "NHOM-02")
    assert nhom2["qty"] == 1 and abs(nhom2["weight_kg"] - 0.99) < 1e-6
    assert data["stats"]["line_count"] == 2
    assert data["stats"]["total_pieces"] == 5
    assert abs(data["stats"]["total_length_m"] - 10.7) < 1e-6
    print("ok - báo cáo nhôm: danh sách cắt 1D, không gom giữa sản phẩm")


def test_glass_report():
    mod = _load_reports_module()
    data = mod.build_glass_report(_sample_rows(), {}, {"color_names": COLOR_NAMES})
    assert len(data["rows"]) == 1
    row = data["rows"][0]
    assert row["width_mm"] == 1200 and row["height_mm"] == 1800
    assert row["qty"] == 2
    assert abs(row["area"] - 4.32) < 1e-9
    assert abs(row["amount"] - 2160000) < 1e-6
    assert row["color"] == "Trong"
    assert data["stats"]["total_pieces"] == 2
    assert abs(data["stats"]["total_area"] - 4.32) < 1e-9
    print("ok - báo cáo kính: danh sách cắt, diện tích & thành tiền")


def test_hardware_report():
    mod = _load_reports_module()
    data = mod.build_hardware_report(_sample_rows(), {})
    rows = data["rows"]
    assert len(rows) == 2
    assert rows[0]["group_label"] == "Phụ kiện"
    assert rows[1]["group_label"] == "Vật tư phụ"
    pk = next(r for r in rows if r["code"] == "PK-01")
    assert abs(pk["qty"] - 9) < 1e-9
    assert abs(pk["amount"] - 450000) < 1e-6
    assert pk["supplier"] == "Draho"
    assert pk["used_in"] == ["SP-01", "SP-02"]
    vtp = next(r for r in rows if r["code"] == "VTP-01")
    assert abs(vtp["qty"] - 4) < 1e-9
    assert abs(vtp["amount"] - 120000) < 1e-6
    assert data["stats"]["pk_count"] == 1 and data["stats"]["vtp_count"] == 1
    assert abs(data["stats"]["total_amount"] - 570000) < 1e-6
    print("ok - báo cáo phụ kiện: gom theo mã vật tư toàn báo giá")


def test_customer_print_and_escaping():
    mod = _load_reports_module()
    rows = _sample_rows()
    rows[0]["description"] = "<script>alert('x')</script> Cửa đi"
    info = {
        "quote_no": "QTN-2026-0001", "quote_date": "2026-12-15", "valid_till": "2027-01-14",
        "customer": "<b>Công ty KH</b>", "contact": "Anh Minh", "phone": "0900000000",
        "email": "kh@example.com", "project": "Công trình A", "address": "123 Đường B",
        "vat_rate": 10, "currency": "VND", "payment_terms": "Thanh toán 50% khi ký",
        "note": "<script>alert('n')</script> Giao hàng trong 15 ngày",
    }
    data = mod.build_customer_print(rows, info, {"color_names": COLOR_NAMES})
    assert len(data["rows"]) == 2
    assert abs(data["net_total"] - (6500000 + 350000)) < 1e-6
    assert abs(data["vat_amount"] - 685000) < 1e-6
    assert abs(data["grand_total"] - 7535000) < 1e-6
    html = mod.render_report_html("print", rows, info, {"color_names": COLOR_NAMES})
    assert "ALUMGLASS" in html and "BÁO GIÁ" in html
    assert "QTN-2026-0001" in html and "Cộng tiền hàng" in html
    assert "Tổng thanh toán" in html and "7.535.000" in html
    assert "<script" not in html, "⛔ để lọt thẻ script vào bản in"
    assert "Cửa đi" in html
    assert "<b>Công ty KH</b>" not in html and "&lt;b&gt;Công ty KH&lt;/b&gt;" in html
    assert "&lt;script&gt;alert(&#x27;n&#x27;)&lt;/script&gt;" in html
    # URL ảnh nguy hiểm bị loại
    rows[0]["item_image"] = "javascript:alert(1)"
    data2 = mod.build_customer_print(rows, info, {})
    assert data2["rows"][0]["image"] == ""
    # Info tổng override (Quotation đã lưu) được dùng thay vì tự cộng lại
    info2 = dict(info, net_total=7000000, vat_amount=700000, grand_total=7700000)
    data3 = mod.build_customer_print(rows, info2, {})
    assert data3["grand_total"] == 7700000
    print("ok - bản in khách hàng: tổng tiền, VAT, escape HTML, chặn URL xấu")


def test_reports_html_and_errors():
    mod = _load_reports_module()
    rows = _sample_rows()
    options = {"bucket_labels": BUCKET_LABELS, "color_names": COLOR_NAMES}
    for rtype in ("materials", "cost", "aluminum", "glass", "hardware"):
        html = mod.render_report_html(rtype, rows, {"currency": "VND"}, options)
        assert "<style>" in html and "al-rpt" in html
        assert "VL_NHOM" not in html and "VL_KINH" not in html, "⛔ phơi mã nhóm kỹ thuật"
    materials_html = mod.render_report_html("materials", rows, {}, options)
    assert "Vật liệu nhôm" in materials_html and "Vật liệu kính" in materials_html
    assert "TỔNG CỘNG" in materials_html
    cost_html = mod.render_report_html("cost", rows, {}, options)
    assert "Vật liệu" in cost_html and "Nhân công" in cost_html and "Lợi nhuận" in cost_html
    # Không có dữ liệu vật tư ⇒ báo rỗng rõ ràng, không lỗi
    empty_html = mod.render_report_html("materials", [], {}, options)
    assert "rpt-empty" in empty_html
    empty_print = mod.render_report_html("print", [], {}, options)
    assert "Chưa có sản phẩm nào" in empty_print
    try:
        mod.build_report("khong_ton_tai", rows, {}, options)
        raise AssertionError("phải chặn loại báo cáo lạ")
    except Exception as exc:
        assert "không hợp lệ" in str(exc)
    print("ok - dựng HTML 5 báo cáo, rỗng an toàn, chặn loại báo cáo lạ")


def test_report_status_filter_and_warnings():
    mod = _load_reports_module()
    rows = _sample_rows()
    rows[1]["stale"] = True
    rows.append({
        "item_code": "SP-03", "product_code": "SP-03", "item_name": "Cửa lùa",
        "qty": 1, "price_before_vat": 0, "amount": 0,
        "calc_status": "unpriced", "al_bom_vars": "{}", "result": {},
    })
    options = {"bucket_labels": BUCKET_LABELS, "color_names": COLOR_NAMES}
    mat = mod.build_materials_report(rows, {}, options)
    assert mat["row_count"] == 3 and mat["priced_count"] == 1
    assert len(mat["excluded_rows"]) == 2
    assert spec_warning(mat["warnings"], "Cửa sổ") or spec_warning(mat["warnings"], "dòng 2")
    assert abs(mat["grand_total"] - 3540000) < 1e-6  # chỉ SP-01 (2 bộ x 1.770.000)
    info = {"vat_rate": 10, "currency": "VND", "customer": "KH A"}
    pr = mod.build_customer_print(rows, info, options)
    assert len(pr["rows"]) == 1
    assert abs(pr["net_total"] - 6500000) < 1e-6
    assert abs(pr["vat_amount"] - 650000) < 1e-6
    assert abs(pr["grand_total"] - 7150000) < 1e-6
    assert pr["warnings"], "phải cảnh báo dòng bị loại"
    html = mod.render_report_html("print", rows, info, options)
    assert "Cửa sổ mở hất" not in html, "⛔ in dòng stale"
    assert "Cửa lùa" not in html, "⛔ in dòng chưa tính giá"
    assert "rpt-warning" in html and "7.150.000" in html
    assert "@page{size:A4 portrait" in html
    # wkhtmltopdf của Frappe đọc rule `.print-format` (⛔ chỉ @page)
    assert ".print-format{page-size:A4 portrait;margin-top:10mm;margin-bottom:10mm;margin-left:10mm;margin-right:10mm}" in html
    empty = mod.build_materials_report([rows[2]], {}, options)
    empty_html = mod.render_report_html("materials", [rows[2]], {}, options)
    assert empty["has_data"] is False and empty_html.count("Có 1 sản phẩm nhưng") == 1
    assert "Tính lại tất cả" in empty_html and "@page{size:A4 landscape" in empty_html
    assert ".print-format{page-size:A4 landscape;margin-top:8mm;margin-bottom:8mm;margin-left:8mm;margin-right:8mm}" in empty_html
    print("ok - báo cáo/bản in chỉ dùng dòng priced & không stale, cảnh báo + câu rỗng đúng")


def test_quotation_empty_report_messages():
    """Form Quotation không có nút Pricing Center ⇒ câu rỗng riêng, ⛔ trỏ nút không tồn tại."""
    mod = _load_reports_module()
    base_doc = {
        "name": "QTN-2026-0001", "customer_name": "Công ty A", "currency": "VND",
        "transaction_date": "2026-12-15", "total": 1000000, "grand_total": 1000000,
        "total_taxes_and_charges": 0, "items": [
            {
                "item_code": "SP-01", "item_name": "Cửa đi", "qty": 1,
                "rate": 1000000, "amount": 1000000, "al_bom_result": "{}",
            },
        ],
    }
    saved_get_doc = getattr(mod.frappe, "get_doc", None)
    try:
        mod.frappe.get_doc = lambda doctype, name: base_doc
        html = mod._render_quotation_report("QTN-2026-0001", "materials")
        assert "chưa có kết quả tính giá BOM cho sản phẩm" in html, html
        assert "Tính lại" not in html and "Thêm sản phẩm" not in html, html
        assert "<style>" in html and ".print-format{page-size:A4 landscape" in html

        no_items_doc = dict(base_doc, items=[])
        mod.frappe.get_doc = lambda doctype, name: no_items_doc
        html2 = mod._render_quotation_report("QTN-2026-0001", "materials")
        assert "chưa có sản phẩm nào" in html2, html2
        assert "Tính lại" not in html2 and "Thêm sản phẩm" not in html2, html2

        # Đường Pricing Center giữ nguyên câu cũ (đã test ở trên)
        pc_html = mod.render_report_html("materials", [], {}, {})
        assert "Bấm «+ Thêm sản phẩm»" in pc_html
    finally:
        if saved_get_doc is None:
            del mod.frappe.get_doc
        else:
            mod.frappe.get_doc = saved_get_doc
    print("ok - câu rỗng form Quotation riêng, không trỏ nút của Pricing Center")


def spec_warning(warnings, needle):
    return any(needle in w for w in warnings or [])


def test_enum_labels_install_terms_photos():
    mod = _load_reports_module()
    result = {
        "lines": [
            {
                "item_code": "NHOM-01", "item_name": "Thanh nhôm", "cost_bucket": "VL_NHOM",
                "width": 2400, "height": 0, "qty": 1, "total_qty": 2.4, "unit": "m",
                "unit_price": 100000, "line_total": 240000, "weight_per_unit": 1.2,
                "color": "GRAY", "supplier_location": "Kho A",
            },
            {
                "item_code": "KINH-01", "item_name": "Kính", "cost_bucket": "VL_KINH",
                "width": 1000, "height": 2000, "qty": 1, "total_qty": 2.0, "unit": "m²",
                "unit_price": 400000, "line_total": 800000, "color": "WHITE",
            },
        ],
        "cost_template": {"GIA_BAN": 1500000, "TONG_VL": 1040000},
        "gia_ban": 1500000,
    }
    row = {
        "item_code": "SP-01", "product_code": "SP-01", "item_name": "Cửa",
        "description": "Cửa mẫu\nThông số: Xuất xứ nhôm: IMPORT · Bề mặt: POWDER_COATED · glass_master_map: X",
        "qty": 1, "price_before_vat": 1500000, "unit_price": 1500000, "amount": 1500000,
        "calc_status": "priced", "al_bom_vars": '{"installation_height_m": 3.5}',
        "result": result,
    }
    options = {"color_names": {}, "item_images": {"NHOM-01": "/files/nhom.png"}}
    alu = mod.build_aluminum_report([row], {}, options)
    alu_row = alu["rows"][0]
    assert alu_row["color"] == "Màu chưa đặt tên"
    assert alu_row["install_position"] == "Tiêu chuẩn · cao 3,5m"
    assert alu_row["image"] == "/files/nhom.png"
    alu_html = mod.render_report_html("aluminum", [row], {}, options)
    assert "Ảnh" in alu_html and "/files/nhom.png" in alu_html
    mat_html = mod.render_report_html("materials", [row], {}, {"color_names": {}})
    assert "<th>Ảnh</th>" not in mat_html, "không có ảnh thật thì bỏ cột Ảnh"
    glass = mod.build_glass_report([row], {}, {"color_names": {"WHITE": "Trắng sứ"}})
    assert glass["rows"][0]["color"] == "Trắng sứ"
    html = mod.render_report_html("print", [row], {
        "vat_rate": 10, "currency": "VND",
        "payment_terms": "Điều khoản & ghi chú\nThanh toán trong 7 ngày",
        "note": "Điều khoản: Giao hàng tại công trình",
    }, options)
    assert "Nhập khẩu" in html and "Sơn tĩnh điện" in html
    assert "IMPORT" not in html and "POWDER_COATED" not in html
    assert "glass_master_map" not in html
    assert html.count("Điều khoản &amp; ghi chú") == 1, "⛔ lặp tiêu đề điều khoản"
    assert "Thanh toán trong 7 ngày" in html and "Giao hàng tại công trình" in html
    print("ok - nhãn Select, vị trí lắp, ảnh theo lô, điều khoản không lặp tiêu đề")


def test_saved_row_normalization():
    mod = _load_reports_module()
    row = {
        "item_code": "SP-01", "item_name": "Cửa", "qty": 2, "rate": 1000000,
        "calc_status": "priced",
        "description": "<p><strong>Thông số:</strong> Rộng 1200</p><p>Mô tả thêm</p>",
        "al_bom_vars": '{"W_mm":1200,"H_mm":2400}',
        "al_bom_result": '{"lines":[{"item_code":"NHOM-01","item_name":"Nhôm","cost_bucket":"VL_NHOM","width":1200,"qty":1,"total_qty":1.2,"unit_price":100000,"line_total":120000,"weight_per_unit":1.0}],"cost_template":{"GIA_BAN":1000000,"TONG_VL":120000,"TONG_NC":100000,"TONG_OH":50000,"GIA_THANH":270000,"PROFIT":730000}}',
    }
    normalized = mod.normalize_row(row, 0)
    assert "Mô tả thêm" in normalized["description"]
    assert "<p>" not in normalized["description"]
    assert normalized["dimensions"] == "1200 \u00d7 2400 mm"
    assert normalized["unit_price"] == 1000000
    assert len(normalized["lines"]) == 1
    # Dòng có total_qty = 1.2m x 2 bộ = 2.4m
    mat = mod.build_materials_report([row], {}, {})
    assert abs(mat["groups"][0]["rows"][0]["qty"] - 2.4) < 1e-9
    print("ok - chuẩn hoá dòng Quotation đã lưu: mô tả HTML → chữ, kích thước, JSON result")


def test_customer_print_width_height_full_description():
    mod = _load_reports_module()
    rows = _sample_rows()
    rows[0]["sizes"] = [
        {"var_name": "W_mm", "label": "Rộng", "value": "1200"},
        {"var_name": "H_mm", "label": "Cao", "value": "2400"},
    ]
    rows[0]["params_text"] = "Loại kính: Kính cường lực · Loại khóa: Tay nắm"
    options = {"color_names": COLOR_NAMES}
    data = mod.build_customer_print(rows[:1], {"currency": "VND"}, options)
    row = data["rows"][0]
    assert row["width"] == "1.200", row["width"]
    assert row["height"] == "2.400", row["height"]
    assert "Kính cường lực" in row["description"] and "Tay nắm" in row["description"]
    html = mod.render_report_html("print", rows[:1], {"currency": "VND"}, options)
    assert "Rộng (mm)" in html and "Cao (mm)" in html
    assert "Kích thước" not in html, "⛔ cột Kích thước gộp cũ còn sót"
    assert '<th class="left">Mã SP KH</th>' in html
    assert '<th class="left">Diễn giải</th>' in html
    assert '<th class="left">ĐVT</th>' in html
    assert '<th class="num">Đơn giá</th>' in html and '<th class="num">Thành tiền</th>' in html
    assert "Kính cường lực" in html and "Tay nắm" in html

    # Dòng Pricing Center chỉ có chuỗi dimensions → vẫn tách được 2 cột.
    row2 = _sample_rows()[1]
    row2["dimensions"] = "900 x 2100 mm"
    d2 = mod.build_customer_print([row2], {}, {})
    assert d2["rows"][0]["width"] == "900"
    assert d2["rows"][0]["height"] == "2.100"
    print("ok - bản in khách: tách Rộng/Cao, diễn giải đầy đủ, căn lề chữ/số")


def test_materials_aggregate_by_code_and_length():
    mod = _load_reports_module()
    rows = _sample_rows()
    # Thêm cùng mã NHOM-01 ở sản phẩm 2 (tên khác) ⇒ phải gom chung 1 dòng.
    rows[1]["result"]["lines"] = [
        {
            "item_code": "NHOM-01", "item_name": "Thanh nhôm đứng (tên khác)",
            "cost_bucket": "VL_NHOM", "width": 2400, "height": 0,
            "qty": 1, "total_qty": 2.4, "unit": "m",
            "unit_price": 100000, "line_total": 240000,
            "weight_per_unit": 1.2, "color": "WHITE",
        },
    ]
    options = {"bucket_labels": BUCKET_LABELS, "color_names": COLOR_NAMES}
    data = mod.build_materials_report(rows, {}, options)
    nhom_group = next(g for g in data["groups"] if g["code"] == "VL_NHOM")
    nhom_rows = [r for r in nhom_group["rows"] if r["code"] == "NHOM-01"]
    assert len(nhom_rows) == 1, "gom theo mã vật tư, mỗi mã 1 dòng"
    merged = nhom_rows[0]
    assert abs(merged["qty"] - 12.0) < 1e-9          # 9.6 + 2.4
    assert abs(merged["pieces"] - 5) < 1e-9          # 4 thanh + 1 thanh
    assert abs(merged["length_m"] - 12.0) < 1e-9
    assert abs(merged["amount"] - 1200000) < 1e-6
    assert merged["used_in"] == ["SP-01", "SP-02"]   # giữ dữ liệu cũ, ⛔ in lên báo cáo
    html = mod.render_report_html("materials", rows, {}, options)
    assert "Tổng Dài" in html
    assert "Độ dài (m)" not in html, "đổi cột Dài cũ thành Tổng Dài"
    assert "Dùng cho SP" not in html, "bỏ liệt kê theo sản phẩm"
    assert html.count("NHOM-01") == 1
    assert '<td class="num">12</td>' in html, "Tổng Dài (m) nhôm = rộng × Tổng SL / 1000"
    print("ok - vật tư: gom theo mã, nhôm có Tổng Dài, bỏ cột Dùng cho SP")


def test_aluminum_cut_angle():
    mod = _load_reports_module()
    rows = _sample_rows()
    rows[0]["result"]["lines"][0]["cut_angle"] = "45°"
    data = mod.build_aluminum_report(rows, {}, {"color_names": COLOR_NAMES})
    row = next(r for r in data["rows"] if r["material_code"] == "NHOM-01")
    assert row["cut_angle"] == "45°"
    html = mod.render_report_html("aluminum", rows, {}, {"color_names": COLOR_NAMES})
    assert "Góc cắt" in html and "45°" in html
    assert "Màu sắc" in html and "Nơi cấp" in html

    # Fallback từ biến dòng; thiếu hẳn ⇒ "—"
    rows2 = _sample_rows()
    rows2[0]["al_bom_vars"] = '{"aluminum_color":"WHITE","cut_angle":"90°"}'
    d2 = mod.build_aluminum_report(rows2, {}, {"color_names": COLOR_NAMES})
    assert d2["rows"][0]["cut_angle"] == "90°"
    rows3 = _sample_rows()
    rows3[0]["result"]["lines"][0].pop("cut_angle", None)
    assert mod.build_aluminum_report(rows3, {}, {})["rows"][0]["cut_angle"] == "—"
    print("ok - tổng hợp nhôm: thêm cột Góc cắt + màu sắc + nơi cấp")


def test_cost_report_detail_structure_and_color():
    mod = _load_reports_module()
    template_items = [
        {"line_code": "TONG_VL", "line_label": "Tổng vật liệu", "cost_bucket": "TONG_VL", "is_subtotal": 1},
        {"line_code": "NC_SX", "line_label": "Nhân công sản xuất", "cost_bucket": "NC_SX"},
        {"line_code": "NC_LD", "line_label": "Nhân công lắp đặt", "cost_bucket": "NC_LD"},
        {"line_code": "TONG_NC", "line_label": "Tổng nhân công", "cost_bucket": "TONG_NC", "is_subtotal": 1},
        {"line_code": "OH_VC", "line_label": "Overhead vận chuyển", "cost_bucket": "OH_VC"},
        {"line_code": "OH_QLY", "line_label": "Overhead quản lý", "cost_bucket": "OH_QLY"},
        {"line_code": "TONG_OH", "line_label": "Tổng overhead", "cost_bucket": "TONG_OH", "is_subtotal": 1},
        {"line_code": "GIA_THANH", "line_label": "Giá thành", "cost_bucket": "GIA_THANH", "is_subtotal": 1},
        {"line_code": "PROFIT", "line_label": "Lợi nhuận"},
        {"line_code": "GIA_BAN", "line_label": "Giá bán chưa VAT", "cost_bucket": "GIA_BAN",
         "is_subtotal": 1, "is_pre_vat_price": 1},
        {"line_code": "VAT", "line_label": "Thuế VAT"},
        {"line_code": "GIA_VAT", "line_label": "Giá bán có VAT", "cost_bucket": "GIA_VAT",
         "is_subtotal": 1, "is_final_price": 1},
    ]
    rows = _sample_rows()
    for row in rows:
        row["al_bom_version"] = "VER-1"
        row["result"]["cost_template"].update({
            "NC_SX": 400000, "NC_LD": 100000, "OH_VC": 200000, "OH_QLY": 100000,
            "VAT": 325000, "GIA_VAT": 3575000,
        })
    options = {
        "bucket_labels": BUCKET_LABELS,
        "color_names": COLOR_NAMES,
        "bucket_meta": {
            "VL_NHOM": {"label": "Vật liệu nhôm", "parent": "TONG_VL", "sort_order": 1},
            "NC_SX": {"label": "Nhân công SX", "parent": "TONG_NC", "sort_order": 2},
        },
        "cost_templates": {"VER-1": template_items},
    }
    data = mod.build_cost_report(rows, {}, options)
    # Giữ dữ liệu cũ cho tương thích
    assert [c["key"] for c in data["columns"]] == ["material", "labor", "overhead", "profit", "sell"]
    detail_keys = [c["code"] for c in data["detail_columns"]]
    expected = [
        "VL_NHOM", "VL_KINH", "VL_PK", "VL_VTP", "TONG_VL",
        "NC_SX", "NC_LD", "TONG_NC", "OH_VC", "OH_QLY", "TONG_OH",
        "GIA_THANH", "PROFIT", "GIA_BAN", "VAT", "GIA_VAT",
    ]
    assert detail_keys == expected, detail_keys
    labels = {c["code"]: c["label"] for c in data["detail_columns"]}
    assert labels["VL_NHOM"] == "Vật liệu nhôm"
    assert labels["NC_SX"] == "Nhân công sản xuất"
    assert labels["NC_LD"] == "Nhân công lắp đặt"
    assert labels["OH_VC"] == "Overhead vận chuyển"
    assert labels["GIA_VAT"] == "Giá bán có VAT"
    for code, label in labels.items():
        assert label != code, "⛔ phơi mã kỹ thuật %s trong nhãn: %s" % (code, label)
        assert "_" not in label, "⛔ còn mã kỹ thuật trong nhãn: %s" % label
    r1 = data["rows"][0]
    assert r1["color"] == "Trắng sứ, Trong", r1["color"]
    assert abs(r1["detail_values"]["VL_NHOM"] - 480000 * 2) < 1e-6
    assert abs(r1["detail_values"]["NC_SX"] - 400000 * 2) < 1e-6
    assert abs(r1["detail_values"]["GIA_VAT"] - 3575000 * 2) < 1e-6
    html = mod.render_report_html("cost", rows, {}, options)
    assert "Màu sắc" in html and "Trắng sứ" in html
    assert "Nhân công sản xuất" in html and "Nhân công lắp đặt" in html
    assert "Overhead vận chuyển" in html and "Thuế VAT" in html and "Giá bán có VAT" in html
    assert "VL_NHOM" not in html and "NC_SX" not in html and "GIA_VAT" not in html

    # Không có snapshot (dữ liệu cũ) vẫn đủ cột động, nhãn đọc được.
    default = mod.build_cost_report(_sample_rows(), {})
    keys_default = [c["code"] for c in default["detail_columns"]]
    assert keys_default[:4] == ["VL_NHOM", "VL_KINH", "VL_PK", "VL_VTP"]
    assert "GIA_BAN" in keys_default and "PROFIT" in keys_default
    for col in default["detail_columns"]:
        assert col["label"] and col["label"] != col["code"] and "_" not in col["label"]
    print("ok - phân tích chi phí: đầy đủ nhóm cost template động + cột Màu sắc")


def test_print_format_registration_and_upsert():
    """6 Print Format Quotation: đăng ký tự động + upsert idempotent."""
    hooks_path = os.path.join(_REPO_ROOT, "alumglass", "hooks.py")
    hooks_src = open(hooks_path, encoding="utf-8").read()
    assert hooks_src.count("create_bao_gia_print_format()") >= 2, \
        "after_install + after_migrate đều phải gọi create_bao_gia_print_format()"
    pf_path = os.path.join(_REPO_ROOT, "alumglass", "setup", "print_format.py")
    pf_src = open(pf_path, encoding="utf-8").read()
    assert 'PRINT_FORMAT_NAME = "Báo giá AlumGlass"' in pf_src
    assert "create_pricing_report_print_formats()" in pf_src

    # Thử upsert trên frappe giả: đủ 6 format, đều thuộc Quotation, lần 2 bỏ qua.
    created = {}

    class FakeDoc(dict):
        def get(self, key, default=None):
            return dict.get(self, key, default)

        def set(self, key, value):
            self[key] = value

        def insert(self, ignore_permissions=False):
            created[self["name"]] = self

        def save(self, ignore_permissions=False):
            created[self["name"]] = self

    frappe_stub = types.ModuleType("frappe")
    frappe_stub.db = types.SimpleNamespace(
        exists=lambda dt, name: name in created,
        commit=lambda: None,
    )
    frappe_stub.get_app_path = lambda app, path: os.path.join(_REPO_ROOT, "alumglass", path)
    frappe_stub.get_doc = lambda *args, **kwargs: (
        created.get(args[1]) if args and args[0] == "Print Format" else FakeDoc(args[0])
    )
    frappe_stub.logger = lambda name: types.SimpleNamespace(info=lambda *a, **k: None, warning=lambda *a, **k: None)
    saved = sys.modules.get("frappe")
    sys.modules["frappe"] = frappe_stub
    try:
        spec = importlib.util.spec_from_file_location("alumglass_pf_setup_under_test", _SETUP_PATH)
        setup_mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(setup_mod)
        assert setup_mod.ensure_quotation_print_format(
            "Báo giá AlumGlass", "templates/print_formats/bao_gia.html", "Mô tả"
        ) is True
        assert setup_mod.create_pricing_report_print_formats() is True
        assert len(created) == 6
        for name, doc in created.items():
            assert doc.get("doc_type") == "Quotation", name
            assert doc.get("custom_format") == 1, name
            assert doc.get("print_format_type") == "Jinja", name
            assert doc.get("html"), name
        # Lần 2: nội dung khớp ⇒ không tạo/cập nhật lại.
        assert setup_mod.ensure_quotation_print_format(
            "Báo giá AlumGlass", "templates/print_formats/bao_gia.html", "Mô tả"
        ) is False
        assert setup_mod.create_pricing_report_print_formats() is False
    finally:
        if saved is None:
            sys.modules.pop("frappe", None)
        else:
            sys.modules["frappe"] = saved
    print("ok - 6 Print Format Quotation đăng ký sau cài/migrate, upsert idempotent")


def test_templates_and_setup():
    expected = {
        "bao_gia.html": "render_quotation_print_html",
        "bao_cao_vat_tu.html": "report_type='materials'",
        "phan_tich_chi_phi.html": "report_type='cost'",
        "tong_hop_nhom.html": "report_type='aluminum'",
        "tong_hop_kinh.html": "report_type='glass'",
        "tong_hop_phu_kien.html": "report_type='hardware'",
    }
    for fname, needle in expected.items():
        path = os.path.join(_TEMPLATE_DIR, fname)
        assert os.path.exists(path), "thiếu template %s" % fname
        text = open(path, encoding="utf-8").read()
        assert "frappe.call('alumglass.api.pricing_reports." in text, fname
        assert needle in text, "%s phải gọi %s" % (fname, needle)
        assert re.search(r"zoom\s*:", text, re.I) is None, "%s ⛔ dùng CSS zoom" % fname

    # Module setup riêng khai đủ 5 mẫu báo cáo, tên không trùng.
    frappe_stub = types.ModuleType("frappe")
    frappe_stub.whitelist = lambda *a, **k: (a[0] if a and callable(a[0]) else (lambda fn: fn))
    saved = sys.modules.get("frappe")
    sys.modules["frappe"] = frappe_stub
    try:
        spec = importlib.util.spec_from_file_location("alumglass_report_formats_under_test", _SETUP_PATH)
        setup_mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(setup_mod)
    finally:
        if saved is None:
            sys.modules.pop("frappe", None)
        else:
            sys.modules["frappe"] = saved
    formats = setup_mod.REPORT_PRINT_FORMATS
    assert len(formats) == 5
    names = {f["name"] for f in formats}
    assert len(names) == 5
    for spec_item in formats:
        path = os.path.join(_REPO_ROOT, "alumglass", spec_item["template"])
        assert os.path.exists(path), spec_item["template"]
        assert "AlumGlass" in spec_item["name"]
    print("ok - 6 template Print Format + module setup 5 báo cáo")


def test_report_alignment_text_left_numbers_right():
    """Mọi báo cáo/bản in: chữ căn trái, số–tiền–ngày căn phải (mặc định bảng trái)."""
    mod = _load_reports_module()
    rows = _sample_rows()
    rows[0]["result"]["lines"][0]["cut_angle"] = "45°"
    options = {"bucket_labels": BUCKET_LABELS, "color_names": COLOR_NAMES}
    css = mod._REPORT_CSS
    assert "text-align:left;vertical-align:top" in css
    assert "table.rpt-table td.num,.al-rpt table.rpt-table th.num{text-align:right" in css
    for rtype in ("materials", "cost", "aluminum", "glass", "hardware", "print"):
        html = mod.render_report_html(rtype, rows, {"currency": "VND"}, options)
        table = html.split('<table class="rpt-table"', 1)[1].split("</table>", 1)[0]
        thead = table.split("<thead>", 1)[1].split("</thead>", 1)[0]
        tbody = table.split("<tbody>", 1)[1]
        assert not re.search(r"<th(?![^>]*\bclass=)", thead), \
            "%s còn cột tiêu đề chưa đánh dấu căn lề" % rtype
        assert not re.search(r"<td(?![^>]*\bclass=)", tbody), \
            "%s còn ô dữ liệu chưa đánh dấu căn lề" % rtype
        assert 'class="num"' in tbody, "%s thiếu ô số căn phải" % rtype

    print_html = mod.render_report_html("print", rows, {"currency": "VND"}, options)
    assert '<th class="left">Mã SP KH</th>' in print_html
    assert '<th class="left">Mã SP</th>' in print_html
    assert '<th class="left">Diễn giải</th>' in print_html
    assert '<th class="left">ĐVT</th>' in print_html
    assert '<th class="num">Rộng (mm)</th>' in print_html and '<th class="num">Cao (mm)</th>' in print_html
    assert '<th class="num">SL</th>' in print_html and '<th class="num">Đơn giá</th>' in print_html
    assert '<th class="num">Thành tiền</th>' in print_html

    alu_html = mod.render_report_html("aluminum", rows, {}, options)
    assert '<th class="left">Góc cắt</th>' in alu_html
    assert '<td class="left">45°</td>' in alu_html

    glass_html = mod.render_report_html("glass", rows, {"currency": "VND"}, options)
    for label in ("Mã SP", "Mã KH", "Mã vật tư", "Màu kính", "Nơi cấp", "Vị trí lắp"):
        assert '<th class="left">%s</th>' % label in glass_html, label
    assert '<td class="left">KINH-01</td>' in glass_html
    assert '<td class="left">Trong</td>' in glass_html
    assert '<td class="left">Kính A</td>' in glass_html
    assert '<th class="num">Rộng (mm)</th>' in glass_html
    assert '<th class="num">Diện tích (m²)</th>' in glass_html

    hw_html = mod.render_report_html("hardware", rows, {"currency": "VND"}, options)
    for label in ("Mã vật tư", "Tên vật tư", "Nhóm", "ĐVT", "Nơi cấp", "Sử dụng cho SP"):
        assert '<th class="left">%s</th>' % label in hw_html, label
    assert '<td class="left">PK-01</td>' in hw_html
    assert '<td class="left">bộ</td>' in hw_html
    assert '<td class="left">Draho</td>' in hw_html
    assert '<th class="num">Tổng SL</th>' in hw_html and '<th class="num">Thành tiền</th>' in hw_html
    print("ok - căn lề: mặc định chữ trái, số–tiền–ngày phải ở mọi báo cáo/bản in")


def test_full_description_glass_accessory_shared():
    """Diễn giải đầy đủ tên + mô tả + Kính + Phụ kiện + Thông số, dùng chung báo cáo/Excel."""
    mod = _load_reports_module()
    result = {
        "lines": [{
            "item_code": "KINH-01", "item_name": "Kính cường lực 10mm",
            "cost_bucket": "VL_KINH", "is_glass_row": 1,
            "glass_master": "GM-01", "glass_master_name": "Kính cường lực 10mm",
            "qty": 1, "total_qty": 2.16, "unit": "m²", "unit_price": 500000,
            "line_total": 1080000, "color": "CLEAR",
        }],
        "cost_template": {"GIA_BAN": 3250000},
    }
    row = {
        "item_code": "SP-01", "product_code": "SP-01", "item_name": "Cửa đi 2 cánh",
        "description": "Cửa đi 2 cánh mở trong",
        "params_text": "Rộng: 1200 · Cao: 2400",
        "qty": 1, "uom": "Bộ", "price_before_vat": 3250000, "unit_price": 3250000,
        "amount": 3250000, "calc_status": "priced", "al_bom": "BOM-CUA",
        "al_bom_vars": json.dumps({"_accessory_set": "ACC-DRAHO", "aluminum_color": "WHITE"}),
        "result": result,
    }

    def fake_get_all(doctype, filters=None, fields=None, limit_page_length=0, **kw):
        wanted = (filters or {}).get("name", ["in", []])
        names = wanted[1] if isinstance(wanted, list) and len(wanted) > 1 else []
        if doctype == "AL Accessory Set":
            if "ACC-DRAHO" in names:
                return [{"name": "ACC-DRAHO", "set_code": "ACC-DRAHO", "set_name": "Bộ phụ kiện Draho"}]
        if doctype == "AL Glass Master":
            if "GM-01" in names:
                return [{"name": "GM-01", "glass_name": "Kính cường lực 10mm", "item_code": "KINH-01"}]
        return []

    saved_get_all = getattr(mod.frappe, "get_all", None)
    try:
        mod.frappe.get_all = fake_get_all
        enriched = mod.enrich_rows_display([row])
        assert enriched[0]["glass_summary"] == "Kính cường lực 10mm", enriched[0]
        assert enriched[0]["accessory_set"] == "Bộ phụ kiện Draho", enriched[0]
        html = mod.render_report_html("print", enriched, {"currency": "VND"}, {})
        assert "Kính: Kính cường lực 10mm" in html
        assert "Phụ kiện: Bộ phụ kiện Draho" in html
        assert "Thông số: Rộng: 1200" in html
        assert "ACC-DRAHO" not in html and "GM-01" not in html
        desc_idx = html.index("Cửa đi 2 cánh mở trong")
        glass_idx = html.index("Kính: Kính cường lực 10mm")
        acc_idx = html.index("Phụ kiện: Bộ phụ kiện Draho")
        param_idx = html.index("Thông số: Rộng: 1200")
        assert desc_idx < glass_idx < acc_idx < param_idx

        # Excel dùng cùng hàm ghép diễn giải.
        full = mod.compose_row_description(enriched[0])
        assert "Kính: Kính cường lực 10mm" in full, full
        assert "Phụ kiện: Bộ phụ kiện Draho" in full, full
        assert "Thông số: Rộng: 1200" in full, full

        # Mã kính trong vars tra được tên từ AL Glass Master (không phơi mã).
        only_vars = {
            "item_code": "SP-02", "item_name": "Vách kính",
            "al_bom_vars": json.dumps({"glass_master_map": {"o_kinh": "GM-01"}}),
            "result": {"lines": []},
        }
        enriched2 = mod.enrich_rows_display([only_vars])
        assert enriched2[0]["glass_summary"] == "Kính cường lực 10mm", enriched2[0]
    finally:
        if saved_get_all is None:
            del mod.frappe.get_all
        else:
            mod.frappe.get_all = saved_get_all

    # Thiếu dữ liệu ⇒ không chèn nhãn rỗng/rác.
    plain = {
        "item_code": "SP-09", "item_name": "Cửa đơn", "description": "Cửa đơn",
        "qty": 1, "price_before_vat": 10, "amount": 10, "calc_status": "priced",
        "al_bom_vars": "{}", "result": {},
    }
    norm = mod.normalize_row(plain, 0)
    assert norm["description"] == "Cửa đơn", norm["description"]
    assert "Kính:" not in norm["description"] and "Phụ kiện:" not in norm["description"]
    assert "Thông số:" not in norm["description"]

    # Mô tả đã lưu sẵn Kính/Phụ kiện/Thông số ⇒ không lặp lại.
    saved_row = dict(
        row,
        description=(
            "<p>Cửa đi 2 cánh mở trong<br>Kính: Kính cường lực 10mm<br>"
            "Phụ kiện: Bộ phụ kiện Draho</p>"
            "<p><strong>Thông số:</strong> Rộng: 1200 · Cao: 2400</p>"
        ),
        params_text="",
        accessory_set="Bộ phụ kiện Draho",
    )
    norm2 = mod.normalize_row(saved_row, 0)
    assert norm2["description"].count("Kính: Kính cường lực 10mm") == 1, norm2["description"]
    assert norm2["description"].count("Phụ kiện: Bộ phụ kiện Draho") == 1, norm2["description"]
    assert norm2["description"].count("Thông số:") == 1, norm2["description"]
    print("ok - diễn giải đầy đủ: tên + mô tả + Kính + Phụ kiện + Thông số, không lặp rác")


def test_quotation_saved_report_full_description():
    """Bản in từ Quotation đã lưu (chỉ có description + result/vars) vẫn ra đủ Kính/Phụ kiện."""
    mod = _load_reports_module()
    result = {
        "lines": [{
            "item_code": "KINH-01", "item_name": "Kính cường lực 10mm",
            "cost_bucket": "VL_KINH", "is_glass_row": 1,
            "glass_master": "GM-01", "glass_master_name": "Kính cường lực 10mm",
            "qty": 1, "total_qty": 2.16, "unit": "m²", "unit_price": 500000,
            "line_total": 1080000,
        }],
        "cost_template": {"GIA_BAN": 3250000},
    }
    item = {
        "item_code": "SP-01", "item_name": "Cửa đi 2 cánh",
        "qty": 1, "uom": "Bộ", "rate": 3250000, "amount": 3250000,
        "description": "<p>Cửa đi 2 cánh mở trong</p><p><strong>Thông số:</strong> Rộng: 1200</p>",
        "al_bom": "BOM-CUA", "al_bom_version": "V1",
        "al_bom_vars": json.dumps({"_accessory_set": "ACC-DRAHO"}),
        "al_bom_result": json.dumps(result),
    }
    doc = {
        "name": "QTN-2026-0001", "customer_name": "Công ty A", "currency": "VND",
        "transaction_date": "2026-12-15", "total": 3250000,
        "total_taxes_and_charges": 0, "grand_total": 3250000, "items": [item],
    }

    def fake_get_all(doctype, filters=None, fields=None, limit_page_length=0, **kw):
        wanted = (filters or {}).get("name", ["in", []])
        names = wanted[1] if isinstance(wanted, list) and len(wanted) > 1 else []
        if doctype == "AL Accessory Set" and "ACC-DRAHO" in names:
            return [{"name": "ACC-DRAHO", "set_code": "ACC-DRAHO", "set_name": "Bộ phụ kiện Draho"}]
        return []

    saved_doc = getattr(mod.frappe, "get_doc", None)
    saved_all = getattr(mod.frappe, "get_all", None)
    try:
        mod.frappe.get_doc = lambda doctype, name: doc
        mod.frappe.get_all = fake_get_all
        html = mod._render_quotation_report("QTN-2026-0001", "print")
        assert "Kính: Kính cường lực 10mm" in html, html
        assert "Phụ kiện: Bộ phụ kiện Draho" in html, html
        assert "Thông số: Rộng: 1200" in html, html
        assert "ACC-DRAHO" not in html and "GM-01" not in html
    finally:
        if saved_doc is None:
            del mod.frappe.get_doc
        else:
            mod.frappe.get_doc = saved_doc
        if saved_all is None:
            del mod.frappe.get_all
        else:
            mod.frappe.get_all = saved_all
    print("ok - bản in từ Quotation đã lưu dựng lại đủ Kính/Phụ kiện từ result/vars")


def test_customer_code_fallback_to_product_code():
    """Đợt 2026-12-19: không có Mã KH thì Mã KH = Mã SP trên mọi báo cáo/bản in."""
    mod = _load_reports_module()
    rows = _sample_rows()
    for row in rows:
        row.pop("customer_item_code", None)
        row.pop("customer_product_code", None)
    norm = mod.normalize_row(rows[0], 0)
    assert norm["customer_code"] == "SP-01", norm
    # Có Mã KH riêng thì giữ nguyên.
    rows_with_code = _sample_rows()
    assert mod.normalize_row(rows_with_code[0], 0)["customer_code"] == "KH-CUA-01"
    options = {"bucket_labels": BUCKET_LABELS, "color_names": COLOR_NAMES}
    for rtype in ("print", "cost", "aluminum", "glass"):
        html = mod.render_report_html(rtype, rows, {"currency": "VND"}, options)
        assert "SP-01" in html, rtype
        if rtype != "glass":
            assert "SP-02" in html, rtype
    glass_html = mod.render_report_html("glass", rows, {"currency": "VND"}, options)
    assert '<td class="left">SP-01</td>' in glass_html
    pr = mod.build_customer_print(rows, {"currency": "VND"}, options)
    assert pr["rows"][0]["customer_code"] == "SP-01"
    assert pr["rows"][0]["product_code"] == "SP-01"
    cost = mod.build_cost_report(rows, {}, options)
    assert cost["rows"][0]["customer_code"] == "SP-01"
    alu = mod.build_aluminum_report(rows, {}, options)
    assert all(r["customer_code"] == r["product_code"] for r in alu["rows"])
    glass = mod.build_glass_report(rows, {}, options)
    assert all(r["customer_code"] == r["product_code"] for r in glass["rows"])
    print("ok - Mã KH trống ⇒ hiển thị đúng Mã SP ở mọi báo cáo/bản in")


def test_materials_new_columns_dims_length_kl_and_order():
    """Chi tiết vật tư: Rộng/Cao/Dày, Tổng Dài sau Tổng SL, KL không đơn vị, ĐVT sau KL."""
    mod = _load_reports_module()
    result = {
        "lines": [
            {
                "item_code": "NHOM-01", "item_name": "Thanh nhôm", "cost_bucket": "VL_NHOM",
                "width": 2400, "height": 0, "thickness": 1.4,
                "qty": 2, "total_qty": 4.8, "unit": "m",
                "unit_price": 100000, "line_total": 480000,
                "weight_per_unit": 1.2, "color": "WHITE",
                "supplier_location": "CT", "install_position": "Cánh mở", "cut_angle": "45°",
            },
            {
                "item_code": "KINH-01", "item_name": "Kính cường lực", "cost_bucket": "VL_KINH",
                "width": 1200, "height": 1800, "total_thick_mm": 10,
                "qty": 1, "total_qty": 2.16, "unit": "m²",
                "unit_price": 500000, "line_total": 1080000,
                "color": "CLEAR", "supplier_location": "NM",
            },
            {
                "item_code": "VTP-01", "item_name": "Gioăng dài", "cost_bucket": "VL_VTP",
                "width": 1000, "height": 0, "qty": 2, "total_qty": 2,
                "unit": "m", "unit_price": 30000, "line_total": 60000,
            },
            {
                "item_code": "PK-01", "item_name": "Bản lề", "cost_bucket": "VL_PK",
                "qty": 4, "total_qty": 4, "unit": "bộ",
                "unit_price": 50000, "line_total": 200000,
            },
        ],
        "cost_template": {"GIA_BAN": 2000000},
    }
    row = {
        "item_code": "SP-01", "product_code": "SP-01", "item_name": "Cửa đi 2 cánh",
        "description": "Cửa đi 2 cánh", "qty": 2, "uom": "Bộ",
        "price_before_vat": 2000000, "unit_price": 2000000, "amount": 4000000,
        "calc_status": "priced", "al_bom_vars": '{"aluminum_color":"WHITE"}',
        "result": result,
    }
    options = {"bucket_labels": BUCKET_LABELS, "color_names": COLOR_NAMES}
    data = mod.build_materials_report([row], {}, options)
    by_code = {}
    for grp in data["groups"]:
        for item in grp["rows"]:
            by_code[item["code"]] = item
    alu = by_code["NHOM-01"]
    assert alu["width_mm"] == 2400 and alu["height_mm"] is None
    assert alu["thickness_mm"] == 1.4
    assert abs(alu["total_length_m"] - (2400 * 4 / 1000)) < 1e-6
    assert abs(alu["kl"] - (2400 * 4 / 1000 * 1.2)) < 1e-6
    assert alu["color"] == "Trắng sứ"
    assert alu["supplier"] == "CT" and alu["install_position"] == "Cánh mở"
    assert alu["cut_angle"] == "45°"
    glass = by_code["KINH-01"]
    assert glass["width_mm"] == 1200 and glass["height_mm"] == 1800
    # Kính tấm 2D: chỉ Rộng × Cao, không điền Dày; ⛔ Tổng Dài (để «—»);
    # KL = Rộng × Cao × Tổng SL / 1.000.000.
    assert glass["thickness_mm"] is None
    assert glass["total_length_m"] is None
    assert abs(glass["kl"] - (1200 * 1800 * 2 / 1_000_000)) < 1e-6
    vtp = by_code["VTP-01"]
    assert vtp["width_mm"] == 1000 and vtp["height_mm"] is None
    assert abs(vtp["total_length_m"] - 1000 * 4 / 1000) < 1e-6
    assert vtp["kl"] is None, "VTP dạng dài thiếu trọng lượng ⇒ KL «—»"
    assert vtp["install_position"] == ""
    pk = by_code["PK-01"]
    assert pk["width_mm"] is None and pk["height_mm"] is None
    assert abs(pk["kl"] - 8) < 1e-9, "phụ kiện: KL = Tổng SL"

    html = mod.render_report_html("materials", [row], {"currency": "VND"}, options)
    labels = re.findall(r"<th[^>]*>(.*?)</th>", html)
    order = [
        "Rộng (mm)", "Cao (mm)", "Dày (mm)", "Tổng SL", "Tổng Dài (m)",
        "KL", "ĐVT", "Màu sắc", "Nơi cấp", "Vị trí lắp đặt", "Góc cắt",
    ]
    positions = [labels.index(label) for label in order]
    assert positions == sorted(positions), labels
    assert labels.index("Tổng Dài (m)") == labels.index("Tổng SL") + 1
    assert labels.index("ĐVT") == labels.index("KL") + 1
    assert "Trắng sứ" in html and "WHITE" not in html
    assert "45°" in html
    assert ">CT<" in html and ">NM<" in html
    assert "Công ty" not in html and "Nhà máy" not in html, "đổi hẳn sang viết tắt CT/NM"
    assert "11,52" in html and "11,52 kg" not in html, "KL bỏ đơn vị đi kèm"
    assert '<td class="num">9,6</td>' in html, "nhôm: Tổng Dài (m) = Rộng × Tổng SL / 1000"
    assert "Tổng Dài (m) chỉ tính cho vật tư dạng dài = chiều dài × Tổng SL / 1000" in html
    assert "kính và tấm 2D không hiển thị Tổng Dài" in html
    assert "kính = Rộng × Cao × Tổng SL / 1.000.000" in html
    assert "kính/tấm 2D tính bằng m²" not in html, "bỏ ghi chú m² cũ"
    assert "«—» = không có số liệu" in html
    # Căn lề: chữ trái, số phải; cột mới có class.
    for label in ("Rộng (mm)", "Cao (mm)", "Dày (mm)", "Tổng SL", "Tổng Dài (m)", "KL"):
        assert '<th class="num">%s</th>' % label in html, label
    for label in ("Màu sắc", "Nơi cấp", "Vị trí lắp đặt", "Góc cắt"):
        assert '<th class="left">%s</th>' % label in html, label
    assert '<th class="left" title="ĐVT của dòng vật tư' in html, "ĐVT cần tooltip phân biệt dòng vs sản phẩm"
    print("ok - chi tiết vật tư: Rộng/Cao/Dày, Tổng Dài, KL không đơn vị, ĐVT sau KL")


def test_supplier_location_labels_shared_all_reports():
    """Nơi cấp: CT → Công ty, NM → Nhà máy; giá trị khác giữ nguyên; không phơi mã trần."""
    mod = _load_reports_module()
    assert mod.supplier_location_label("CT") == "CT"
    assert mod.supplier_location_label("NM") == "NM"
    assert mod.supplier_location_label("ct") == "CT"
    assert mod.supplier_location_label("Kho A") == "Kho A"
    assert mod.supplier_location_label("") == ""
    assert mod.supplier_location_label(None) == ""

    result = {
        "lines": [
            {
                "item_code": "NHOM-01", "item_name": "Thanh nhôm", "cost_bucket": "VL_NHOM",
                "width": 2400, "qty": 1, "total_qty": 2.4, "unit": "m",
                "unit_price": 100000, "line_total": 240000,
                "supplier_location": "CT", "install_position": "Khung",
            },
            {
                "item_code": "KINH-01", "item_name": "Kính", "cost_bucket": "VL_KINH",
                "width": 1000, "height": 2000, "qty": 1, "total_qty": 2, "unit": "m²",
                "unit_price": 500000, "line_total": 1000000,
                "supplier_location": "NM", "install_position": "Cánh",
            },
            {
                "item_code": "PK-01", "item_name": "Bản lề", "cost_bucket": "VL_PK",
                "qty": 2, "total_qty": 2, "unit": "bộ",
                "unit_price": 50000, "line_total": 100000,
                "supplier_location": "Kho A",
            },
        ],
        "cost_template": {"GIA_BAN": 2000000},
    }
    row = {
        "item_code": "SP-01", "item_name": "Cửa", "description": "Cửa",
        "qty": 1, "uom": "Bộ", "price_before_vat": 2000000,
        "unit_price": 2000000, "amount": 2000000, "calc_status": "priced",
        "result": result,
    }
    options = {"bucket_labels": BUCKET_LABELS, "color_names": COLOR_NAMES}
    mats = mod.build_materials_report([row], {}, options)
    mats_by = {r["code"]: r for g in mats["groups"] for r in g["rows"]}
    assert mats_by["NHOM-01"]["supplier"] == "CT"
    assert mats_by["KINH-01"]["supplier"] == "NM"
    assert mats_by["PK-01"]["supplier"] == "Kho A"
    assert mod.build_aluminum_report([row], {}, options)["rows"][0]["supplier"] == "CT"
    assert mod.build_glass_report([row], {}, options)["rows"][0]["supplier"] == "NM"
    hw = mod.build_hardware_report([row], {}, options)["rows"][0]
    assert hw["supplier"] == "Kho A"
    for rtype, expected in (
        ("materials", ("CT", "NM")),
        ("aluminum", ("CT",)),
        ("glass", ("NM",)),
        ("hardware", ("Kho A",)),
    ):
        html = mod.render_report_html(rtype, [row], {"currency": "VND"}, options)
        for label in expected:
            assert ">%s<" % label in html, (rtype, label)
        assert "Công ty" not in html and "Nhà máy" not in html, rtype
    print("ok - Nơi cấp CT/NM dùng nhãn dùng chung ở mọi báo cáo/bản in, giá trị khác giữ nguyên")


def test_materials_zero_shows_dash_and_unit_note():
    """Tổng Dài/KL bằng 0 hoặc trống hiển thị «—»; có ghi chú đơn vị rõ."""
    mod = _load_reports_module()
    result = {
        "lines": [
            {
                "item_code": "PK-01", "item_name": "Bản lề", "cost_bucket": "VL_PK",
                "qty": 2, "total_qty": 2, "unit": "bộ",
                "unit_price": 50000, "line_total": 100000,
            },
            {
                "item_code": "NHOM-00", "item_name": "Thanh 0", "cost_bucket": "VL_NHOM",
                "width": 0, "height": 0, "qty": 0, "total_qty": 0, "unit": "m",
                "unit_price": 0, "line_total": 0, "weight_per_unit": 0,
            },
        ],
        "cost_template": {},
    }
    row = {
        "item_code": "SP-01", "item_name": "Cửa", "description": "Cửa",
        "qty": 1, "uom": "Bộ", "price_before_vat": 0, "unit_price": 0,
        "amount": 0, "calc_status": "priced", "result": result,
    }
    html = mod.render_report_html("materials", [row], {"currency": "VND"}, {"bucket_labels": BUCKET_LABELS})
    # Không hiện 0,00 cho KL/Tổng Dài; dùng «—».
    assert "0,00" not in html
    assert '<span class="badge-muted">—</span>' in html
    assert "«—» = không có số liệu" in html
    print("ok - Tổng Dài/KL 0/trống hiển thị «—» và có ghi chú đơn vị")


def test_cost_report_sections_order():
    """«Chi tiết theo nhóm chi phí» đặt TRÊN «Cấu trúc chi phí đầy đủ (theo mẫu tính giá)»."""
    mod = _load_reports_module()
    rows = _sample_rows()
    template_items = [
        {"line_code": "TONG_VL", "line_label": "Tổng vật liệu", "cost_bucket": "TONG_VL", "is_subtotal": 1},
        {"line_code": "NC_SX", "line_label": "Nhân công sản xuất", "cost_bucket": "NC_SX"},
        {"line_code": "GIA_BAN", "line_label": "Giá bán chưa VAT", "cost_bucket": "GIA_BAN"},
    ]
    for row in rows:
        row["al_bom_version"] = "VER-1"
        row["result"]["cost_template"].update({"NC_SX": 400000})
    options = {
        "bucket_labels": BUCKET_LABELS,
        "color_names": COLOR_NAMES,
        "cost_templates": {"VER-1": template_items},
    }
    html = mod.render_report_html("cost", rows, {"currency": "VND"}, options)
    first = html.index("Chi tiết theo nhóm chi phí")
    second = html.index("Cấu trúc chi phí đầy đủ (theo mẫu tính giá)")
    assert first < second, "Chi tiết theo nhóm chi phí phải nằm trên Cấu trúc chi phí"
    assert html.index("Vật liệu") < second, "bảng nhóm chi phí ở trên"
    assert html.index("Nhân công sản xuất") > second, "bảng cấu trúc đầy đủ ở dưới"
    assert "VL_NHOM" not in html and "NC_SX" not in html and "GIA_BAN" not in html
    print("ok - thứ tự nhóm phân tích chi phí: Chi tiết theo nhóm trên, Cấu trúc đầy đủ dưới")




def test_description_templates_a_b_and_metadata_keys():
    """Diễn giải sản phẩm đúng Mẫu A/B, đọc dữ liệu động theo variable_keys/vars."""
    mod = _load_reports_module()
    opts = {
        "variable_keys": {
            "brand": "_brand", "profile_system": "_profile_system",
            "accessory_set": "_accessory_set", "accessory_brand": "_accessory_brand",
            "glass_map": "glass_master_map", "color_map": "color_master_map",
            "glass_override": "glass_master", "extra_vars": "extra_vars",
        },
        "enum_labels": {
            "IMPORT": "Nhập khẩu", "POWDER_COATED": "Sơn tĩnh điện",
        },
        "color_names": {"WHITE": "Trắng", "CLEAR": "trắng trong"},
        "profile_names": {"TECHNAL": "Technal"},
        "glass_names": {"GM-CLD": "Kính  CLD 17.52mm  trắng trong"},
        "accessory_names": {"ACC-DRAHO": "Draho đồng bộ"},
    }
    row_a = {
        "item_code": "SP-A", "item_name": "VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐT", "qty": 1,
        "calc_status": "priced", "price_before_vat": 100, "amount": 100,
        "al_bom_vars": json.dumps({
            "_brand": "Xingfa", "aluminum_origin": "IMPORT",
            "_accessory_set": "ACC-DRAHO",
        }, ensure_ascii=False),
        "result": {
            "lines": [{
                "cost_bucket": "VL_KINH", "is_glass_row": 1,
                "glass_master": "GM-CLD", "qty": 1, "total_qty": 1.0,
            }],
            "cost_template": {},
        },
    }
    eq_a = (
        "VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐT\n"
        "- Nhôm: Nhôm Xingfa nhập khẩu\n"
        "- Kính: Kính  CLD 17.52mm  trắng trong\n"
        "- Phụ kiện: Draho đồng bộ"
    )
    got_a = mod.compose_row_description(row_a, 0, opts)
    assert got_a == eq_a, got_a
    row_b = {
        "item_code": "SP-B", "item_name": "Cửa đi mở quay 1 cánh, khóa đa điểm", "qty": 1,
        "al_bom_vars": json.dumps({
            "_profile_system": "TECHNAL", "_accessory_brand": "Technal",
            "_brand": "Technal", "aluminum_surface": "POWDER_COATED",
            "aluminum_color": "WHITE", "accessory_color": "WHITE",
        }, ensure_ascii=False),
        "result": {
            "lines": [
                {"cost_bucket": "VL_NHOM", "qty": 1, "total_qty": 1.0, "color": "WHITE"},
                {
                    "cost_bucket": "VL_KINH", "is_glass_row": 1, "qty": 1, "total_qty": 1.0,
                    "glass_master_name": "Kính hộp 24,76mm (3mm trắng + 0.38mm PVB màu đen + 3mm trắng + 12mm spacer + 3mm trắng + 0.38mm PVB màu đen + 3mm)",
                },
                {"cost_bucket": "VL_PK", "qty": 1, "total_qty": 1.0, "color": "WHITE"},
            ],
            "cost_template": {},
        },
    }
    eq_b = (
        "Cửa đi mở quay 1 cánh, khóa đa điểm\n"
        "- Hệ profile: Technal\n"
        "- Nhôm màu: Sơn tĩnh điện màu trắng\n"
        "- PKKK: Technal\n"
        "- Màu PK: Trắng\n"
        "- Kính: Kính hộp 24,76mm (3mm trắng + 0.38mm PVB màu đen + 3mm trắng + 12mm spacer + 3mm trắng + 0.38mm PVB màu đen + 3mm)"
    )
    got_b = mod.compose_row_description(row_b, 0, opts)
    assert got_b == eq_b, got_b
    # Thiếu dữ liệu ⇒ chỉ còn tiêu đề, ⛔ bịa dòng rỗng.
    bare = {"item_code": "SP-C", "item_name": "Cửa trơn", "qty": 1,
            "al_bom_vars": "{}", "result": {"lines": []}}
    assert mod.compose_row_description(bare, 0, opts) == "Cửa trơn"
    # Đổi khoá biến theo metadata server ⇒ đọc đúng khoá mới (⛔ phụ thuộc tên cũ).
    custom_opts = dict(opts, variable_keys={
        "brand": "nhan_hieu", "profile_system": "he_nhom",
        "accessory_set": "bo_pk", "accessory_brand": "hang_pk",
        "glass_map": "kinh_theo_vi_tri", "color_map": "mau_theo_vi_tri",
        "glass_override": "kinh_chung", "extra_vars": "bien_them",
    })
    custom_row = {
        "item_code": "SP-D", "item_name": "VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐT", "qty": 1,
        "al_bom_vars": json.dumps({
            "nhan_hieu": "Xingfa", "aluminum_origin": "IMPORT",
            "bo_pk": "ACC-DRAHO",
        }, ensure_ascii=False),
        "result": {"lines": [{
            "cost_bucket": "VL_KINH", "is_glass_row": 1,
            "glass_master": "GM-CLD", "qty": 1, "total_qty": 1.0,
        }]},
    }
    assert mod.compose_row_description(custom_row, 0, custom_opts) == eq_a
    # Bản in khách dùng đúng chuỗi diễn giải này.
    html = mod.render_report_html("print", [row_a], {"currency": "VND"}, opts)
    for line in ("- Nhôm: Nhôm Xingfa nhập khẩu",
                 "- Kính: Kính  CLD 17.52mm  trắng trong",
                 "- Phụ kiện: Draho đồng bộ"):
        assert line in html, line
    # Khoá kỹ thuật + nhãn enum tuỳ biến đọc từ metadata (⛔ bảng cứng trong mã).
    meta_row = {
        "item_code": "SP-E", "item_name": "Cửa E", "qty": 1,
        "description": "Cửa E\nThông số: Mã nội bộ: 123 · Bề mặt: CUSTOM_SURFACE · Rộng: 900",
        "al_bom_vars": "{}", "result": {"lines": []},
    }
    meta_opts = dict(opts, technical_param_keys=["Mã nội bộ"],
                     enum_labels=dict(opts["enum_labels"], CUSTOM_SURFACE="Bề mặt đặc biệt"))
    got_meta = mod.compose_row_description(meta_row, 0, meta_opts)
    assert "Mã nội bộ" not in got_meta, got_meta
    assert "Bề mặt đặc biệt" in got_meta and "CUSTOM_SURFACE" not in got_meta, got_meta
    assert "Rộng: 900" in got_meta, got_meta
    print("ok - diễn giải sản phẩm: mẫu A/B + đọc khoá biến động từ metadata")


def test_weight_formulas_three_kinds_and_materials_html():
    """Tổng Dài (m) cho dạng dài; KL 3 công thức; kính/2D ⛔ Tổng Dài."""
    mod = _load_reports_module()
    result = {
        "lines": [
            {
                "item_code": "NHOM-01", "item_name": "Thanh nhôm", "cost_bucket": "VL_NHOM",
                "width": 2000, "height": 0, "qty": 3, "unit": "m",
                "unit_price": 100000, "line_total": 600000,
                "weight_per_unit": 1.5, "has_weight": 1,
            },
            {
                "item_code": "VTP-DAI", "item_name": "Gioăng dài", "cost_bucket": "VL_VTP",
                "width": 1500, "qty": 2, "unit": "m",
                "unit_price": 30000, "line_total": 60000,
                "weight_per_unit": 0.5, "has_weight": 1,
            },
            {
                "item_code": "VTP-DEM", "item_name": "Ốc vít", "cost_bucket": "VL_VTP",
                "qty": 4, "unit": "cái", "unit_price": 5000, "line_total": 20000,
            },
            {
                "item_code": "KINH-01", "item_name": "Kính", "cost_bucket": "VL_KINH",
                "width": 1000, "height": 2000, "qty": 2, "unit": "m²",
                "unit_price": 500000, "line_total": 1000000,
            },
            {
                "item_code": "PK-01", "item_name": "Bản lề", "cost_bucket": "VL_PK",
                "qty": 5, "unit": "bộ", "unit_price": 50000, "line_total": 250000,
            },
        ],
        "cost_template": {"GIA_BAN": 5000000},
    }
    row = {
        "item_code": "SP-01", "item_name": "Cửa", "qty": 2, "uom": "Bộ",
        "price_before_vat": 5000000, "unit_price": 5000000, "amount": 10000000,
        "calc_status": "priced", "result": result,
    }
    options = {"bucket_labels": BUCKET_LABELS}
    data = mod.build_materials_report([row], {}, options)
    by = {r["code"]: r for g in data["groups"] for r in g["rows"]}
    # Nhôm: Tổng Dài (m) = 2000 × (3 × 2) / 1000 = 12; KL = 12 × 1,5 = 18.
    assert abs(by["NHOM-01"]["total_length_m"] - 12) < 1e-6
    assert abs(by["NHOM-01"]["kl"] - 18) < 1e-6
    # VTP dạng dài: Tổng Dài (m) = 1500 × (2 × 2) / 1000 = 6; KL = 6 × 0,5 = 3.
    assert abs(by["VTP-DAI"]["total_length_m"] - 6) < 1e-6
    assert abs(by["VTP-DAI"]["kl"] - 3) < 1e-6
    # Kính 2D: ⛔ Tổng Dài; KL = 1000 × 2000 × (2 × 2) / 1.000.000 = 8.
    assert by["KINH-01"]["total_length_m"] is None
    assert abs(by["KINH-01"]["kl"] - 8) < 1e-6
    # Phụ kiện và VTP đếm số lượng: KL = Tổng SL.
    assert by["PK-01"]["total_length_m"] is None
    assert abs(by["PK-01"]["kl"] - 10) < 1e-6
    assert by["VTP-DEM"]["total_length_m"] is None
    assert abs(by["VTP-DEM"]["kl"] - 8) < 1e-6
    note = mod.materials_unit_note()
    assert "Tổng Dài (m) chỉ tính cho vật tư dạng dài = chiều dài × Tổng SL / 1000" in note
    assert "kính và tấm 2D không hiển thị Tổng Dài" in note
    assert "Tổng Dài (m) × Trọng lượng" in note
    assert "Rộng × Cao × Tổng SL / 1.000.000" in note
    assert "m²" not in note, "bỏ ghi chú m² cũ"
    html = mod.render_report_html("materials", [row], {}, options)
    assert "Kính" in html and "18,00" in html and "3,00" in html and "8,00" in html
    print("ok - Tổng Dài (m); KL đủ 3 công thức nhôm/VTP dài, kính, phụ kiện/đếm SL")


def main():
    tests = [
        test_materials_report,
        test_cost_report,
        test_aluminum_report,
        test_glass_report,
        test_hardware_report,
        test_customer_print_and_escaping,
        test_reports_html_and_errors,
        test_report_status_filter_and_warnings,
        test_quotation_empty_report_messages,
        test_enum_labels_install_terms_photos,
        test_saved_row_normalization,
        test_customer_print_width_height_full_description,
        test_materials_aggregate_by_code_and_length,
        test_aluminum_cut_angle,
        test_cost_report_detail_structure_and_color,
        test_report_alignment_text_left_numbers_right,
        test_full_description_glass_accessory_shared,
        test_quotation_saved_report_full_description,
        test_customer_code_fallback_to_product_code,
        test_materials_new_columns_dims_length_kl_and_order,
        test_supplier_location_labels_shared_all_reports,
        test_materials_zero_shows_dash_and_unit_note,
        test_description_templates_a_b_and_metadata_keys,
        test_weight_formulas_three_kinds_and_materials_html,
        test_cost_report_sections_order,
        test_print_format_registration_and_upsert,
        test_templates_and_setup,
    ]
    for fn in tests:
        fn()
    print("PASS: %d/%d" % (len(tests), len(tests)))


if __name__ == "__main__":
    main()
