from frappe.model.document import Document


class ALAccessorySet(Document):
    """AL Accessory Set — bộ phụ kiện (tay nắm, khóa, bản lề...) nạp vào BOM
    dưới cost_bucket VL_PK mặc định (override được per-item, xem
    bom_orchestrator._load_accessories()).

    Đây chỉ là danh sách cấu hình phụ kiện: không chặn lưu, không cảnh báo
    khi lưu (kể cả cấu hình lựa chọn còn thiếu). Người cấu hình được tự do
    lưu nháp; cấu hình sai sẽ lộ ra lúc tính giá trong báo giá.
    """

    def validate(self):
        # Cố ý không kiểm tra gì — giữ hook để chỗ gọi không phải đổi.
        pass
