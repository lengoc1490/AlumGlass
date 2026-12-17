"""v1_0 (post_model_sync) — seed bộ phụ kiện Draho theo lựa chọn (§12.2-12.5).

Vì sao cần patch riêng: `seed_demo_data.seed_all()` chỉ tạo dữ liệu mẫu khi
bản ghi CHƯA có (`if _ex(...): return`). Site đã seed trước đây đã có
`BOM-CDMQ-2C`, `VS-CDMQ`, các Slug/Item cũ ⇒ thêm mã mới vào `seed_all()` sẽ
KHÔNG tự chạy lại. Patch này tạo (idempotent — chạy lại không nhân đôi, ⛔ ghi
đè cái admin đã sửa):
  · Hãng DRAHO, nhóm hàng ACCESSORY, đơn vị Nos;
  · 14 mã dòng mới trên `AL Slug Library`;
  · 3 biến Select (`loai_khoa`, `loai_ban_le`, `loai_tay_nam`) và gắn vào bộ
    biến `VS-CDMQ` (bắt buộc, không giá trị ngầm định);
  · 14 Item Draho + dòng giá Standard Selling mẫu;
  · bộ phụ kiện `ACC-CDMQ-2C-DRAHO` 14 dòng;
  · trỏ `AL BOM BOM-CDMQ-2C.default_accessory_set` sang bộ Draho nếu đang là bộ cũ
    `ACC-CDMQ-2C` hoặc để trống (bộ cũ giữ nguyên, ⛔ đổi tên vì còn được tham
    chiếu ở nơi khác).

Nguồn dữ liệu duy nhất: `alumglass.setup.accessory_draho` (dùng chung với seed).
"""
import frappe

from alumglass.setup import accessory_draho


def execute():
    print("v1_0 — seed bộ phụ kiện Draho theo lựa chọn (%s)"
          % accessory_draho.DRAHO_ACCESSORY_SET_CODE)
    stats = accessory_draho.ensure_all()
    print("  · Tạo mới: %s" % stats)
    frappe.db.commit()
    print("v1_0 — xong bộ phụ kiện Draho")
