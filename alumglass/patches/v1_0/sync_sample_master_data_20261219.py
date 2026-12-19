"""v1_0 (post_model_sync) — đồng bộ dữ liệu mẫu đợt 2026-12-19.

Yêu cầu Owner 2026-12-19, phần schema/dữ liệu mẫu:
  · Cài custom field mới `Item.al_is_glass_representative` TRƯỚC khi gán cờ
    cho Item (post_model_sync chạy trước hook `after_migrate` nơi
    `install_all_custom_fields` thường chạy).
  · Gán `AL Accessory Set.brand` (Hãng phụ kiện) cho các bộ mẫu đang có,
    tạo Brand còn thiếu.
  · Tạo/cập nhật 10 Item kính đại diện `KINH_01` … `KINH_10`, 10
    `AL Glass Master` cùng mã (độ dày + loại kính thật) và 10 `Item Price`
    mẫu ở bảng giá `Standard Selling` để engine có thông số/giá ngay; gán
    `Item.al_glass_master`. Tạo/cập nhật 18 Item sản phẩm (`SAN_PHAM`, sửa
    `SAN_PHAM.is_group = 0`).
  · Gán cờ `AL Bom Item.is_glass_category` cho dòng BOM đã lưu (ô «Kính đại
    diện» chỉ hiện ở dòng kính).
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
    masters = product_stats.get("glass_representative_masters") or {}
    glass = product_stats.get("glass_representatives") or {}
    glass_prices = product_stats.get("glass_representative_prices") or {}
    products = product_stats.get("products") or {}
    print("  · AL Glass Master kính đại diện: tạo %d, cập nhật %d"
          % (len(masters.get("created") or []),
             len(masters.get("updated") or [])))
    print("  · Kính đại diện KINH_01..10: tạo %d, cập nhật %d"
          % (len(glass.get("created") or []),
             len(glass.get("updated") or [])))
    print("  · Item Price kính đại diện: tạo %d, cập nhật %d"
          % (len(glass_prices.get("created") or []),
             len(glass_prices.get("updated") or [])))
    print("  · Item sản phẩm: tạo %d, cập nhật %d"
          % (len(products.get("created") or []),
             len(products.get("updated") or [])))

    from alumglass.al_bom_engine.doctype.al_bom_item import al_bom_item
    flag_stats = al_bom_item.backfill_glass_category_flags()
    print("  · Dòng BOM đánh dấu nhóm kính: cập nhật %d"
          % len(flag_stats.get("updated") or []))

    bom_stats = sample_products.sync_sample_bom_representative_items()
    print("  · BOM mẫu cập nhật: %s"
          % (bom_stats.get("updated") or []))

    frappe.db.commit()
    print("v1_0 — xong đồng bộ dữ liệu mẫu 2026-12-19")
