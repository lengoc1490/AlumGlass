"""Glass group rep resolver — DÙNG CHUNG giữa api.get_variable_set_for_bom
(dựng dialog "Kính theo vị trí") và engine.BomOrchestrator (đọc lại lựa chọn
kính user đã lưu). Tách riêng để 2 nơi KHÔNG BAO GIỜ lệch công thức tính khoá
`rep` — nếu lệch, `glass_master_map` lưu từ dialog sẽ không khớp key khi
engine tra cứu lúc tính giá → chọn kính không có tác dụng (tái phát y hệt bug
glass_master_map trước đây).
"""
import frappe


def fetch_glass_category_codes(category_codes):
    """{category} có requires_glass_master=1 — NGUỒN DUY NHẤT nhận diện
    "category kính" (thay hardcode "KINH"). Dùng chung bom_orchestrator.py
    (2 chỗ) + api/__init__.py (glass_groups) — 3 nơi KHÔNG bao giờ lệch.
    """
    if not category_codes:
        return set()
    return {
        mc["name"] for mc in frappe.get_all(
            "AL Material Category",
            filters={"name": ("in", list(set(category_codes))),
                     "requires_glass_master": 1},
            fields=["name"],
        )
    }


def glass_group_rep(item):
    """Rep key nhóm/chọn kính theo vị trí cho 1 dòng AL Bom Item (category=KINH).

    Ưu tiên `default_glass_master` khi AL BOM CÓ cấu hình sẵn — cho phép
    nhiều dòng dùng CHUNG 1 selector nếu cố tình set cùng 1 mã (case hiếm).

    Khi dòng KHÔNG cấu hình `default_glass_master` (trường hợp phổ biến nhất
    trong thực tế — quá nhiều loại kính, KHÔNG thể hardcode 1 mã mặc định
    trong AL BOM, sản xuất/báo giá phải tự chọn đúng lúc lập báo giá) →
    fallback dùng CHÍNH slug của dòng làm rep. Đảm bảo MỖI vị trí luôn có
    đúng 1 selector độc lập, KHÔNG cần tạo Glass Master placeholder nào.

    Dòng «Kính đại diện» (`is_representative_glass = 1`) vẫn dùng rep theo
    slug khi không có `default_glass_master` — nhờ vậy mỗi vị trí có lựa chọn
    riêng dù nhiều dòng cùng trỏ mã đại diện mặc định `KINH_01`.

    Returns:
        (rep: str, is_real_master: bool)
        is_real_master=True  → rep chính là 1 mã AL Glass Master thật, có
            thể dùng làm fallback hiển thị/tra cứu mặc định.
        is_real_master=False → rep chỉ là khoá tổng hợp theo slug, KHÔNG có
            ý nghĩa tra cứu Glass Master. Nếu user chưa chọn kính cho vị trí
            này (`glass_master_map` chưa có key này) → nơi gọi phải tự quyết
            theo cờ kính đại diện (xem `glass_default_code`).
    """
    rep = (item.get("default_glass_master") or "").strip()
    if rep:
        return rep, True
    slug = item.get("slug") or ""
    return "__slug__%s" % slug, False


def is_representative_glass(item):
    """Dòng BOM có tích «Kính đại diện» hay không (chấp nhận bool/0-1/chuỗi)."""
    if not isinstance(item, dict):
        try:
            item = item or {}
            value = item.get("is_representative_glass")
        except Exception:
            value = getattr(item, "is_representative_glass", 0)
    else:
        value = item.get("is_representative_glass")
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    return str(value or "").strip().lower() in ("1", "true", "yes", "on")


def glass_default_code(item):
    """Mã kính mặc định của dòng BOM khi chưa chọn theo vị trí.

    - Dòng thường: rỗng (fallback do nơi gọi quyết như cũ).
    - Dòng «Kính đại diện»: CHÍNH `item_code` của dòng (VD `KINH_01`) — mã
      kính đại diện mặc định để engine tra giá theo đúng mã đó.
    """
    if is_representative_glass(item):
        return str((item or {}).get("item_code") or "").strip()
    return ""
