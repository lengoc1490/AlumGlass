"""v1_0 (post_model_sync) — dọn sạch Item / Item Group / Item Price để nạp lại.

Chạy TRƯỚC `import_sample_master_data` trong cùng mục `[post_model_sync]`.
Vì sao post_model_sync: patch quét metadata field Link tới Item/Item Group/
Item Price nên cần DocType đã đồng bộ.

Giữ nguyên: setting biến (`AL Variable Library/Set`), mẫu BOM (`AL BOM`,
`AL Bom Item`, `AL BOM Version`, `AL Bom Set`, `AL Accessory Set`,
`AL Accessory Item`, `AL Rule`…), Brand, UOM, AL Profile System,
AL Material Category. Chỉ cột Link trỏ tới Item/Item Group/Item Price trong
các bản ghi đó bị làm trống, kể cả giá trị item-related bên trong cột JSON
`AL BOM Version.bom_set_snapshot` (giữ cấu trúc/công thức/field khác).

Idempotent: chạy lại (bench execute) khi đã sạch không lỗi và không xoá thêm
gì ngoài phạm vi. Toàn bộ logic nằm ở
`alumglass.setup.master_data_cleanup.cleanup_master_data()`.
"""

import frappe

from alumglass.setup import master_data_cleanup


def execute():
    print("v1_0 — dọn master data Item / Item Group / Item Price")
    stats = master_data_cleanup.cleanup_master_data(commit=False)
    cleared = stats.get("cleared_fields") or []
    print("  · Làm trống %d field Link trên %d DocType"
          % (len(cleared), len({row["doctype"] for row in cleared})))
    snapshots = stats.get("cleared_snapshots") or []
    snapshot_rows = sum(int(row.get("rows") or 0) for row in snapshots)
    print("  · Làm trống mã vật tư trong %d bản ghi snapshot BOM Version"
          % snapshot_rows)
    deleted = {key: value for key, value in (stats.get("deleted") or {}).items()
               if value}
    if deleted:
        print("  · Đã xoá: %s" % deleted)
    print("  · Đã xoá %d Item Group (giữ gốc 'All Item Groups')"
          % int(stats.get("item_groups_deleted") or 0))
    frappe.db.commit()
    print("v1_0 — xong dọn master data")
