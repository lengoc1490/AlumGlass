"""v1_0 (post_model_sync) — dọn mẫu kính đại diện cũ + đồng bộ Nơi cấp CT/NM.

Yêu cầu Owner 2026-12-21:
  · `AL Glass Master` chỉ chứa mã kính chuẩn; `KINH-01` … `KINH-10` chỉ là
    Item kính đại diện. Dọn 10 `AL Glass Master` cùng mã + 10 `Item Price`
    mẫu (`Standard Selling`) nếu site đã lỡ tạo từ bản 2026-12-19 và gỡ
    `Item.al_glass_master` trên đúng các Item `KINH-xx` (chạy lại cho site
    đã ghi Patch Log của bản 2026-12-19 trước khi bản đó được sửa), gồm cả
    mã cũ `KINH_01`…`KINH_10`.
  · Đổi mã Item kính đại diện mẫu cũ `KINH_01`…`KINH_10` (gạch dưới) sang
    `KINH-01`…`KINH-10` (gạch nối) bằng `rename_doc` để giữ tham chiếu; tạo
    bổ sung các Item `KINH-01`…`KINH-10` còn thiếu (idempotent). Item cũ
    không đúng dấu hiệu dữ liệu mẫu thì giữ nguyên.
  · `AL Bom Item.supplier_location` đổi sang Select `CT`/`NM` (CT — Công
    trình; NM — Nhà máy); chuẩn hoá giá trị cũ viết đầy đủ / khác hoa thường
    về đúng mã `CT`/`NM`.

Idempotent: chạy lại không xoá/ghi thêm; ⛔ đụng dữ liệu khác (vd
`KINH-LOWE-24`, `KINH-DON-8`).
"""

import frappe

from alumglass.al_bom_engine.doctype.al_bom_item import al_bom_item
from alumglass.setup import sample_products


def execute():
    print("v1_0 — dọn mẫu kính đại diện cũ + chuẩn hoá Nơi cấp CT/NM (2026-12-21)")
    cleanup = sample_products.cleanup_glass_representative_artifacts()
    print("  · Dọn mẫu kính đại diện cũ: xoá %d Glass Master, %d Item Price, "
          "gỡ Item.al_glass_master %d Item"
          % (len(cleanup.get("masters_deleted") or []),
             len(cleanup.get("prices_deleted") or []),
             len(cleanup.get("items_cleared") or [])))

    legacy = sample_products.migrate_legacy_glass_representative_items()
    print("  · Đổi mã kính đại diện cũ KINH_0x → KINH-0x: đổi tên %d, gộp %d, "
          "xoá %d, bỏ qua %d"
          % (len(legacy.get("renamed") or []),
             len(legacy.get("merged") or []),
             len(legacy.get("deleted") or []),
             len(legacy.get("legacy_skipped") or [])))

    glass = sample_products.ensure_glass_representative_items()
    print("  · Kính đại diện KINH-01..10: tạo %d, cập nhật %d"
          % (len(glass.get("created") or []),
             len(glass.get("updated") or [])))

    location_stats = al_bom_item.normalize_supplier_locations()
    print("  · Nơi cấp CT/NM chuẩn hoá: %d dòng; giá trị lạ giữ nguyên: %d"
          % (len(location_stats.get("updated") or []),
             len(location_stats.get("unknown") or [])))

    frappe.db.commit()
    print("v1_0 — xong (2026-12-21)")
