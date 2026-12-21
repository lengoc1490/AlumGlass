"""v1_0 (post_model_sync) — đồng bộ dữ liệu mẫu đợt 2026-12-19.

Yêu cầu Owner 2026-12-19 (cập nhật 2026-12-21), phần schema/dữ liệu mẫu:
  · Cài custom field mới `Item.al_is_glass_representative` TRƯỚC khi gán cờ
    cho Item (post_model_sync chạy trước hook `after_migrate` nơi
    `install_all_custom_fields` thường chạy).
  · Gán `AL Accessory Set.brand` (Hãng phụ kiện) cho các bộ mẫu đang có,
    tạo Brand còn thiếu.
  · Tạo/cập nhật 10 Item kính đại diện `KINH-01` … `KINH-10` (chỉ là mã
    đại diện theo vị trí; **không** tạo `AL Glass Master`/`Item Price` cùng
    mã, để trống `Item.al_glass_master`), dọn các bản ghi mẫu `KINH-xx`
    nếu site đã lỡ tạo từ bản trước và đổi mã Item mẫu cũ `KINH_01`…
    `KINH_10` (gạch dưới) sang `KINH-01`…`KINH-10` (gạch nối, giữ tham
    chiếu). Tạo/cập nhật 18 Item sản phẩm (`SAN_PHAM`, sửa
    `SAN_PHAM.is_group = 0`).
  · Gán cờ `AL Bom Item.is_glass_category` cho dòng BOM đã lưu (ô «Kính đại
    diện» chỉ hiện ở dòng kính).
  · Chuẩn hoá `AL Bom Item.supplier_location` (Nơi cấp) về `CT`/`NM`
    (CT — Công trình; NM — Nhà máy).
  · Trỏ `representative_item` các BOM mẫu về đúng mã sản phẩm:
    `BOM-CDMQ-2C` / `BOM-CDMQ-2C-XF55` → `CDMQ-2C + FIX`,
    `BOM-CDMQ-4C` → `CDMQ-4C + FIX` (kèm snapshot phiên bản BOM).

Idempotent: mọi bước kiểm tra trước khi ghi; chạy lại không nhân đôi và ⛔
ghi đè giá trị người dùng đã tự sửa trên BOM mẫu.
"""

import frappe

from alumglass.setup import custom_fields, sample_data_import, sample_data_parser, sample_products


def execute():
    print("v1_0 — đồng bộ dữ liệu mẫu 2026-12-19")
    # post_model_sync chạy trước after_migrate ⇒ cài custom field còn thiếu
    # ngay tại đây để cột `al_is_glass_representative` có trước khi ghi Item.
    custom_fields.install_all_custom_fields()

    parsed = sample_data_parser.parse_all()
    brand_stats = sample_data_import.ensure_accessory_set_brands(
        parsed["mau_data"], parsed["bo_phu_kien"])
    print("  · Brand mới: %s; bộ phụ kiện gán hãng: %d"
          % (brand_stats.get("created_brands") or [],
             len(brand_stats.get("updated") or [])))

    product_stats = sample_products.ensure_all()
    cleanup = product_stats.get("glass_representative_cleanup") or {}
    legacy = product_stats.get("glass_legacy_migration") or {}
    glass = product_stats.get("glass_representatives") or {}
    products = product_stats.get("products") or {}
    print("  · Dọn mẫu kính đại diện cũ: xoá %d Glass Master, %d Item Price, "
          "gỡ Item.al_glass_master %d Item"
          % (len(cleanup.get("masters_deleted") or []),
             len(cleanup.get("prices_deleted") or []),
             len(cleanup.get("items_cleared") or [])))
    print("  · Đổi mã kính đại diện cũ KINH_0x → KINH-0x: đổi tên %d, gộp %d, "
          "xoá %d, bỏ qua %d"
          % (len(legacy.get("renamed") or []),
             len(legacy.get("merged") or []),
             len(legacy.get("deleted") or []),
             len(legacy.get("legacy_skipped") or [])))
    print("  · Kính đại diện KINH-01..10: tạo %d, cập nhật %d"
          % (len(glass.get("created") or []),
             len(glass.get("updated") or [])))
    print("  · Item sản phẩm: tạo %d, cập nhật %d"
          % (len(products.get("created") or []),
             len(products.get("updated") or [])))

    from alumglass.al_bom_engine.doctype.al_bom_item import al_bom_item
    flag_stats = al_bom_item.backfill_glass_category_flags()
    print("  · Dòng BOM đánh dấu nhóm kính: cập nhật %d"
          % len(flag_stats.get("updated") or []))

    location_stats = al_bom_item.normalize_supplier_locations()
    print("  · Nơi cấp CT/NM chuẩn hoá: %d dòng; giá trị lạ giữ nguyên: %d"
          % (len(location_stats.get("updated") or []),
             len(location_stats.get("unknown") or [])))

    bom_stats = sample_products.sync_sample_bom_representative_items()
    print("  · BOM mẫu cập nhật: %s"
          % (bom_stats.get("updated") or []))

    frappe.db.commit()
    print("v1_0 — xong đồng bộ dữ liệu mẫu 2026-12-19")
