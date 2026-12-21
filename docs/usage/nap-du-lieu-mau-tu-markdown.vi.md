# Nạp lại master data mẫu AlumGlass từ 2 tệp markdown

Nguồn sự thật là 2 tệp ở thư mục gốc app:

- `mau_data.md` — Brand/Item Group/UOM, `AL Profile System`, Item nhôm
  Xingfa/Đông Á, phụ kiện Draho + `Item Price`, `AL Rule` nẹp kính,
  `AL Slug Library`, `AL Accessory Set` dựng từ báo giá Draho.
- `mau_bo_phu_kien.md` — bộ phụ kiện theo hãng cho từng sản phẩm, biến lựa
  chọn `loai_khoa` / `loai_ban_le`, bộ biến.

## Cách chạy

Các patch tự chạy trong `migrate` (mục `[post_model_sync]` của
`alumglass/patches.txt`), theo thứ tự:

1. `alumglass.patches.v1_0.clean_master_data_for_reseed` — dọn sạch
   `Item Price`, `Item`, `Item Group` (giữ gốc `All Item Groups`) + các bảng
   phụ của Item; làm trống mọi field kiểu Link trỏ tới Item / Item Group /
   Item Price trên dữ liệu nghiệp vụ, và làm trống giá trị item-related bên
   trong JSON snapshot `AL BOM Version.bom_set_snapshot` (giữ cấu trúc,
   công thức và field khác như `default_accessory_set`, `default_glass_master`).
   Giữ nguyên setting biến, mẫu BOM, Brand, UOM, AL Profile System,
   AL Material Category.
2. `alumglass.patches.v1_0.import_sample_master_data` — nạp lại dữ liệu mẫu
   (upsert theo mã, idempotent).
3. `alumglass.patches.v1_0.seed_sample_bom_example` — tạo ví dụ
   `BOM-CDMQ-2C-XF55` và đồng bộ `VS-CDMQ` theo `AL Variable Library` hiện
   tại (xem `docs/usage/vi-du-bom-mau-moi.vi.md`).
4. `alumglass.patches.v1_0.sync_sample_master_data_20261219` — đợt bổ sung
   2026-12-19, cập nhật 2026-12-21 (idempotent): cài custom field
   `Item.al_is_glass_representative` (nếu còn thiếu), gán
   `AL Accessory Set.brand` ("Hãng phụ kiện") cho các bộ mẫu đang trống; tạo
   10 Item kính đại diện `KINH-01`…`KINH-10` (`KINH`,
   `al_is_glass_representative = 1`) — **chỉ là mã đại diện**, ⛔ tạo `AL
   Glass Master`/`Item Price` cùng mã, để trống `Item.al_glass_master`; dọn
   10 `AL Glass Master` + 10 `Item Price` mẫu (`Standard Selling`) `KINH-xx`
   (gồm mã cũ `KINH_01`…`KINH_10`) nếu đã lỡ tạo từ bản trước (giữ nguyên
   glass master/Item Price chuẩn khác); đổi tên Item mẫu cũ `KINH_01`…
   `KINH_10` (gạch dưới) sang `KINH-01`…`KINH-10` (gạch nối) qua
   `rename_doc` để giữ tham chiếu (Item cũ không đúng dấu hiệu dữ liệu mẫu
   giữ nguyên, không xoá); chuẩn hoá `AL Bom Item.supplier_location` (Nơi
   cấp) về `CT`/`NM`;
   đánh cờ ẩn `AL Bom Item.is_glass_category` cho dòng BOM đã lưu; tạo 18
   Item sản phẩm (`SAN_PHAM`, `is_stock_item = 0`) và sửa
   `SAN_PHAM.is_group = 0`; trỏ `representative_item` các BOM mẫu về mã sản
   phẩm (`BOM-CDMQ-2C` / `BOM-CDMQ-2C-XF55` → `CDMQ-2C + FIX`,
   `BOM-CDMQ-4C` → `CDMQ-4C + FIX`).
5. `alumglass.patches.v1_0.sync_sample_master_data_20261221` — chạy lại
   idempotent bước dọn mẫu kính đại diện cũ (`AL Glass Master` + `Item Price`
   `Standard Selling` mã `KINH-xx`, gồm mã cũ `KINH_01`…`KINH_10`, gỡ
   `Item.al_glass_master`), đổi tên Item mẫu cũ `KINH_01`…`KINH_10` sang
   `KINH-01`…`KINH-10`, tạo bổ sung Item `KINH-01`…`KINH-10` còn thiếu và
   chuẩn hoá Nơi cấp `CT`/`NM` cho site đã ghi Patch Log của bản 2026-12-19
   trước khi bản đó được sửa. Patch chuẩn hoá map `CT`/`NM` hoa-thường, `Công
   trình`/`Công ty` → `CT`, `Nhà máy` → `NM`; giá trị lạ **giữ nguyên** và
   được cảnh báo để chọn lại (Select chỉ nhận `CT`/`NM`).

Chạy lại tay khi cần:

```bash
bench --site <site> execute alumglass.patches.v1_0.import_sample_master_data.execute
```

⚠️ Patch dọn dữ liệu xoá master data thật — chỉ chạy trên site được phép làm
sạch, luôn backup (`bench --site <site> backup --with-files`) trước.

## Mã nguồn

- `alumglass/setup/sample_data_parser.py` — parser markdown thuần Python
  (không cần Frappe/bench).
- `alumglass/setup/sample_data_import.py` — lớp ghi DB, upsert từng nhóm.
- `alumglass/setup/master_data_cleanup.py` — lớp dọn master data.
- `standalone_tests/test_sample_data_parser.py` — test đếm/đối chiếu parser:

```bash
python3 standalone_tests/test_sample_data_parser.py
```

## Số liệu phân tích

| Nhóm | Số lượng |
|------|---------:|
| Item nhôm Xingfa (`NHOM_XINGFA`) | 139 |
| Item nhôm Đông Á (mẫu trong tệp, `NHOM_DONGA`) | 30 |
| Item phụ kiện Draho (`ACCESSORY`) | 90 |
| Item Price Draho (mục 7.2) | 90 |
| Item Price bộ phụ kiện (mục 2.1 `mau_bo_phu_kien.md`) | 13 |
| AL Profile System | 6 Xingfa + 46 Đông Á |
| AL Rule nẹp kính | 2 rule / 7 dòng ngưỡng |
| AL Slug Library | 32 (mau_data) + 149 (bộ phụ kiện) |
| AL Accessory Set | 3 bộ báo giá Draho + 59 bộ theo hãng |
| Dòng `AL Accessory Item` của 59 bộ theo hãng | 692 |
| Vật tư suy từ bộ phụ kiện (chưa có ở `mau_data`) | 123 |
| AL Variable Set | 25 |
| Biến lựa chọn | `loai_khoa` (6 lựa chọn), `loai_ban_le` (3 lựa chọn) |
| Item kính đại diện (bổ sung 2026-12-19; cập nhật 2026-12-21) | 10 Item (`KINH-01`…`KINH-10`, nhóm `KINH`, tích `al_is_glass_representative`) — chỉ là mã đại diện, `al_glass_master` để trống; Item mẫu cũ `KINH_01`…`KINH_10` được đổi tên sang mã gạch nối, giữ tham chiếu |
| AL Glass Master kính đại diện | 0 — `AL Glass Master` chỉ chứa mã kính chuẩn (`KINH-LOWE-24`, `KINH-DON-8`…); bản 2026-12-21 dọn các bản ghi `KINH-xx` cũ nếu có |
| Item Price kính đại diện | 0 — bản 2026-12-21 xoá 10 `Item Price` mẫu `KINH-xx` (`Standard Selling`) nếu đã lỡ tạo; không tạo lại |
| Item sản phẩm (bổ sung 2026-12-19) | 18 (nhóm `SAN_PHAM`, `is_stock_item = 0`) |

## Mapping cột mẫu → field DocType

| Nguồn | Cột mẫu | Field DocType | Cột bỏ qua |
|-------|---------|---------------|------------|
| `mau_data.md` mục 4.2/5.3/7.2 (Item) | `item_code, item_name, item_group, brand, stock_uom, weight_per_unit, is_stock_item, description` | `Item` cùng tên field | — |
| `mau_data.md` mục 7.2 (Item Price) | `item_code, price_list, price_list_rate, currency, valid_from, buying, selling` | `Item Price` cùng tên field | — |
| `mau_data.md` mục 3.1 | Brand / Item Group / UOM | `Brand`, `Item Group`, `UOM` | cột Trạng thái/Ghi chú |
| `mau_data.md` mục 3.2, 5.1 | `system_code, system_name, brand` | `AL Profile System` | số mã, trang, số dòng |
| `mau_data.md` mục 6.2 | `rule_code, from_value, to_value, result_item` | `AL Rule` + `AL Rule Threshold Row` | cột Nguồn (ghi chú) |
| `mau_data.md` mục 7.3.1–7.3.3 | `slug, item_code, qty, selection_group, selection_value, unit_price` | `AL Accessory Item` | `#`, `Tên`, `Thành tiền` (Đơn giá đã vào `unit_price`) |
| `mau_data.md` mục 7.3 (slug) | `slug, label, category` | `AL Slug Library` | — |
| `mau_bo_phu_kien.md` bảng dòng | `slug, item_code, qty, selection_group, selection_value` | `AL Accessory Item` | `#`, `Tên vật tư` (tên dùng tạo Item, dòng phụ kiện không có field item_name) |
| `mau_bo_phu_kien.md` bảng bộ | `set_code, set_name, product_type, variable_set, brand` | `AL Accessory Set` (`brand` = Hãng phụ kiện: Draho→`DRAHO`, Cmech→`CMECH`, Kinlong→`KINLONG`) | — |
| `mau_bo_phu_kien.md` mục 1.3 | `var_name, var_label, var_type, select_options` | `AL Variable Library` + `AL Variable Option` | — |

Biến lựa chọn không có field mới nào được thêm: `AL Accessory Item` đã có
sẵn `selection_group` (Link `AL Variable Library`) và `selection_value`
(Select) từ đợt trước. Nhóm `Loại khóa` / `Loại bản lề` được map vào
`loai_khoa` / `loai_ban_le`.

## Lưu ý dữ liệu

- Không tệp nào có giá nhôm: chỉ Item nhôm (weight kg/m), không bịa Item Price.
- Giá Draho lấy từ báo giá 2023-05-22, chưa VAT 10 %, `Standard Selling`.
- 16 mã Draho có hai mức giá trong báo giá: lấy mức ở lần xuất hiện đầu tiên
  (đúng như cột `Item Price` của `mau_data.md`).
- Mã vật tư của Cmech/Kinlong/mã Draho khác trong `mau_bo_phu_kien.md` được
  tạo `Item` nhóm `ACCESSORY` (brand `CMECH` / `KINLONG` / `DRAHO`, ĐVT
  `Nos`), chưa có giá (trừ 13 mã mục 2.1 có cột Đơn giá).
- 46 hệ Đông Á trong bảng mẫu: mã hệ lấy từ tên sheet, sheet trùng nhiều dòng
  thêm hậu tố `-2`, `-3`… để có 46 mã riêng.
- Các mục ghi "Nội dung trùng hệt" (vd `CDMQ-1C-4CKhoa`, `CSMH-1C`,
  `CDL-3C-2R`, `CDGT-4C/5C/9C`) chép dòng của mục nguồn cùng hãng, chỉ khác
  `set_code`/`set_name`.
