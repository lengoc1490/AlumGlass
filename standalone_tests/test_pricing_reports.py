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
    assert "Nhôm" in materials_html and "Kính" in materials_html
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
        test_templates_and_setup,
    ]
    for fn in tests:
        fn()
    print("PASS: %d/%d" % (len(tests), len(tests)))


if __name__ == "__main__":
    main()
