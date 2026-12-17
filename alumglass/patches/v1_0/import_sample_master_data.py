"""v1_0 (post_model_sync) — nạp lại master data mẫu từ 2 tệp markdown.

Chạy NGAY SAU `clean_master_data_for_reseed` trong cùng mục
`[post_model_sync]`. Nguồn sự thật là `mau_data.md` và
`mau_bo_phu_kien.md` ở thư mục gốc app.

Nội dung nạp: Brand/Item Group/UOM/AL Product Type, AL Variable Library
(`loai_khoa`, `loai_ban_le` + biến nền), AL Variable Set, AL Profile System
(6 hệ Xingfa + 46 hệ Đông Á từ bảng mẫu), AL Slug Library, Item nhôm Xingfa/
Đông Á + phụ kiện Draho + vật tư bộ phụ kiện, Item Price (chỉ mã có giá
trong 2 tệp), AL Rule nẹp kính, AL Accessory Set (3 bộ báo giá Draho + 59 bộ
theo hãng của tệp bộ phụ kiện).

Idempotent: upsert theo mã, chạy lại không nhân đôi; toàn bộ logic nằm ở
`alumglass.setup.sample_data_import.import_sample_data()`.
"""

import frappe

from alumglass.setup import sample_data_import


def execute():
    print("v1_0 — nạp dữ liệu mẫu từ mau_data.md + mau_bo_phu_kien.md")
    stats = sample_data_import.import_sample_data(commit=False)
    for key in ("items", "item_prices", "profile_systems", "slugs",
                "accessory_sets", "variable_sets", "rules"):
        entry = stats.get(key) or {}
        print("  · %s: tạo %d, cập nhật %d"
              % (key, len(entry.get("created") or []),
                 len(entry.get("updated") or [])))
    frappe.db.commit()
    print("v1_0 — xong nạp dữ liệu mẫu")
