"""Print Format báo giá & bộ báo cáo của AlumGlass (Quotation).

Từ đợt 2026-12-17:
  - «Báo giá AlumGlass» là bản in báo giá khách hàng theo mẫu mới (đầu báo giá
    ALUMGLASS, bảng STT/Ảnh/Mã KH/Mã SP/Diễn giải đầy đủ/Rộng (mm)/Cao
    (mm)/SL/ĐVT/Đơn giá/Thành tiền, cộng tiền hàng + VAT + tổng thanh toán,
    chữ ký). Không có Mã KH thì hiển thị đúng Mã SP.
  - Kèm 5 Print Format báo cáo vật tư/chi phí cho Quotation (xem
    `setup/pricing_report_formats.py`).

Tất cả đọc dữ liệu ĐÃ TÍNH SẴN của Quotation (al_bom_result, al_bom_vars…),
KHÔNG tính lại; phần dựng HTML nằm ở `api/pricing_reports.py` để dùng chung
với trang Pricing Center. Template là Jinja mỏng gọi hàm máy chủ, ⛔ dùng CSS
zoom (wkhtmltopdf không hỗ trợ).
"""
import frappe

from alumglass.setup.pricing_report_formats import (
    create_pricing_report_print_formats,
    ensure_quotation_print_format,
)

PRINT_FORMAT_NAME = "Báo giá AlumGlass"
TEMPLATE_PATH = "templates/print_formats/bao_gia.html"
PRINT_FORMAT_DESCRIPTION = (
    "Báo giá AlumGlass — bản in báo giá khách hàng từ dữ liệu đã tính của "
    "Quotation (al_bom_result, al_bom_vars). Không tính lại."
)


def create_bao_gia_print_format():
    """Tạo/cập nhật «Báo giá AlumGlass» + 5 Print Format báo cáo.

    Idempotent: đã có thì cập nhật nếu template đổi, chưa có thì tạo mới.
    Trả về True nếu có tạo/cập nhật.
    """
    changed = ensure_quotation_print_format(
        PRINT_FORMAT_NAME, TEMPLATE_PATH, PRINT_FORMAT_DESCRIPTION
    )
    try:
        if create_pricing_report_print_formats():
            changed = True
    except Exception:
        # Bộ 5 Print Format báo cáo lỗi không được phá `bench migrate` /
        # cài app — ghi Nhật ký lỗi để quản trị bổ sung, bản in báo giá vẫn chạy.
        frappe.log_error(
            title="AlumGlass: không tạo được Print Format báo cáo vật tư",
            message=frappe.get_traceback(),
        )
    if changed:
        frappe.db.commit()
    return changed
