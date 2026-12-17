"""v1_0 (post_model_sync) — tạo ví dụ AL BOM đầy đủ trên master data mới.

Chạy SAU `import_sample_master_data` (nạp `mau_data.md` + `mau_bo_phu_kien.md`)
để ví dụ dùng đúng Item nhôm Xingfa mới, `AL Rule` nẹp kính mới
(`RULE-NEP-XF55-N1` / `N2`) và bộ phụ kiện Draho mới (`ACC-CDMQ-2C-DRAHO`).
Không đụng 2 BOM mẫu cũ `BOM-CDMQ-2C` / `BOM-CDMQ-4C`.

Idempotent: chạy lại không nhân đôi, không ghi đè cấu hình đã sửa. Toàn bộ
logic và danh sách dữ liệu bổ sung ngoài 2 tệp mẫu nằm ở
`alumglass.setup.sample_bom_example`.
"""

import frappe

from alumglass.setup import sample_bom_example


def execute():
    print(
        "v1_0 — tạo ví dụ AL BOM mới (%s)"
        % sample_bom_example.BOM_CODE
    )
    stats = sample_bom_example.seed_sample_bom_example(commit=False)
    print(
        "  · Tạo mới %d, cập nhật %d, bỏ qua %d"
        % (len(stats.get("created") or []),
           len(stats.get("updated") or []),
           len(stats.get("skipped") or []))
    )
    frappe.db.commit()
    print("v1_0 — xong ví dụ AL BOM mới")
