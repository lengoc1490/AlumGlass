"""Điền ĐVT cho dòng diện tích `TONG_M2` của mẫu tính giá (Owner 2026-12-24).

VÌ SAO CẦN
──────────
Tab «Cấu trúc chi phí» trước đây hiển thị mọi khoản mục như tiền (VNĐ), nên
`TONG_M2` bị ghi «VNĐ 14,72». Nay `AL Cost Template Item` có field `unit` để
tách cột ĐVT; dữ liệu mẫu cũ (và template người dùng đã tạo từ trước) chưa có
giá trị này.

QUY TẮC
───────
  - Chỉ điền `unit = "m2"` cho các dòng có `line_code = "TONG_M2"` ĐANG TRỐNG.
    Dòng người dùng đã tự đặt ĐVT (kể cả giá trị khác) giữ nguyên 100%.
  - Idempotent: chạy lại không ghi gì thêm.
  - Chịu được site chưa migrate DocType field `unit` hoặc chưa có dữ liệu.
"""
import frappe

UNITS_BY_LINE_CODE = {"TONG_M2": "m2"}


def _has_field(doctype, fieldname):
    """Field có trong meta chưa (site chưa migrate ⇒ False, không lỗi)."""
    try:
        meta = frappe.get_meta(doctype)
        return bool(meta and hasattr(meta, "has_field")
                    and meta.has_field(fieldname))
    except Exception:
        return False


def execute():
    stats = {"updated": 0, "skipped": 0}
    try:
        if not frappe.db.exists("DocType", "AL Cost Template Item"):
            print("backfill_cost_template_unit: chưa có DocType — bỏ qua")
            return stats
    except Exception:
        print("backfill_cost_template_unit: không kiểm được DocType — bỏ qua")
        return stats
    if not _has_field("AL Cost Template Item", "unit"):
        print("backfill_cost_template_unit: chưa có field unit — bỏ qua")
        return stats

    for line_code, unit in UNITS_BY_LINE_CODE.items():
        try:
            rows = frappe.get_all(
                "AL Cost Template Item",
                filters={
                    "parenttype": "AL Cost Template",
                    "line_code": line_code,
                },
                fields=["name", "unit"],
                limit_page_length=5000,
            ) or []
        except Exception:
            # DocType/bảng chưa tồn tại hoặc truy vấn lỗi ⇒ dừng an toàn.
            continue
        for row in rows:
            if not isinstance(row, dict):
                continue
            current = str(row.get("unit") or "").strip()
            if current:
                stats["skipped"] += 1
                continue
            try:
                frappe.db.set_value(
                    "AL Cost Template Item", row["name"], "unit", unit,
                    update_modified=False)
                stats["updated"] += 1
            except Exception:
                pass

    try:
        frappe.db.commit()
    except Exception:
        pass
    print(
        "backfill_cost_template_unit: điền %d dòng, giữ nguyên %d dòng"
        % (stats["updated"], stats["skipped"])
    )
    return stats
