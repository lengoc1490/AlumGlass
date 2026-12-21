"""Đăng ký 5 Print Format báo cáo vật tư / chi phí cho Quotation.

Tách riêng khỏi `setup/print_format.py` để dễ gắn/mở rộng; hiện
`create_bao_gia_print_format()` (được hooks after_install / after_migrate gọi)
gọi luôn `create_pricing_report_print_formats()` nên ⛔ cần sửa `hooks.py`.

Idempotent: tên đã có thì cập nhật lại template + mô tả (để bản vá giao diện
mới có hiệu lực sau `bench migrate`), nội dung không đổi thì bỏ qua.
"""

import frappe

REPORT_PRINT_FORMATS = [
    {
        "name": "Tổng hợp chi tiết vật tư AlumGlass",
        "template": "templates/print_formats/bao_cao_vat_tu.html",
        "description": "Tổng hợp chi tiết vật tư theo nhóm (nhôm, kính, phụ kiện, vật tư phụ), "
                       "gom theo mã vật tư trên toàn báo giá; có Rộng/Cao/Dày (mm), "
                       "Tổng Dài (chỉ vật tư dạng dài, mm), KL, ĐVT sau KL, Màu sắc, "
                       "Nơi cấp (CT/NM), Vị trí lắp đặt, Góc cắt. "
                       "Đọc kết quả tính giá đã lưu của Quotation, không tính lại.",
    },
    {
        "name": "Phân tích nhóm chi phí AlumGlass",
        "template": "templates/print_formats/phan_tich_chi_phi.html",
        "description": "Phân tích nhóm chi phí theo từng sản phẩm: «Chi tiết theo nhóm chi phí» "
                       "ở trên, «Cấu trúc chi phí đầy đủ (theo mẫu tính giá)» ở dưới; cột Màu sắc, "
                       "nhãn theo AL Cost Bucket/cost template. Không tính lại.",
    },
    {
        "name": "Tổng hợp nhôm AlumGlass",
        "template": "templates/print_formats/tong_hop_nhom.html",
        "description": "Tổng hợp nhôm — danh sách cắt 1D theo từng sản phẩm (không gom tổng) "
                       "kèm màu sắc, góc cắt, nơi cấp. Đọc kết quả tính giá đã lưu, không tính lại.",
    },
    {
        "name": "Tổng hợp kính AlumGlass",
        "template": "templates/print_formats/tong_hop_kinh.html",
        "description": "Tổng hợp kính — danh sách cắt theo từng sản phẩm (không gom tổng). "
                       "Đọc kết quả tính giá đã lưu, không tính lại.",
    },
    {
        "name": "Tổng hợp phụ kiện AlumGlass",
        "template": "templates/print_formats/tong_hop_phu_kien.html",
        "description": "Tổng hợp phụ kiện & vật tư phụ — gom theo mã vật tư trên toàn báo giá. "
                       "Đọc kết quả tính giá đã lưu, không tính lại.",
    },
]


def ensure_quotation_print_format(name, template_path, description):
    """Tạo mới hoặc cập nhật 1 Print Format Quotation từ tệp template.

    Trả về True nếu có tạo/cập nhật, False nếu nội dung đã khớp.
    """
    with open(
        frappe.get_app_path("alumglass", template_path), encoding="utf-8"
    ) as f:
        template = f.read()

    doc = None
    if frappe.db.exists("Print Format", name):
        try:
            doc = frappe.get_doc("Print Format", name)
        except Exception:
            doc = None
        if doc and doc.get("doc_type") != "Quotation":
            # Trùng tên với format của DocType khác — ⛔ ghi đè.
            frappe.logger("alumglass").warning(
                "Bỏ qua Print Format '%s' vì đang thuộc DocType '%s'.",
                name, doc.get("doc_type"),
            )
            return False
    if doc:
        changed = False
        for field, value in (
            ("html", template),
            ("description", description),
            ("custom_format", 1),
            ("print_format_type", "Jinja"),
        ):
            if doc.get(field) != value:
                doc.set(field, value)
                changed = True
        if not changed:
            return False
        doc.save(ignore_permissions=True)
        frappe.logger("alumglass").info("Đã cập nhật Print Format '%s'.", name)
        return True

    frappe.get_doc({
        "doctype": "Print Format",
        "name": name,
        "doc_type": "Quotation",
        "module": "Selling",
        "standard": "No",
        "custom_format": 1,
        "print_format_type": "Jinja",
        "html": template,
        "description": description,
    }).insert(ignore_permissions=True)
    frappe.logger("alumglass").info("Đã tạo Print Format '%s'.", name)
    return True


def create_pricing_report_print_formats():
    """Tạo/cập nhật đủ 5 Print Format báo cáo của Quotation."""
    changed = False
    for spec in REPORT_PRINT_FORMATS:
        if ensure_quotation_print_format(
            spec["name"], spec["template"], spec["description"]
        ):
            changed = True
    if changed:
        frappe.db.commit()
    return changed
