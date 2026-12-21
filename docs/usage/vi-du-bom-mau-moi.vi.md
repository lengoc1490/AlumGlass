# Ví dụ AL BOM mẫu mới — `BOM-CDMQ-2C-XF55`

Ví dụ BOM đầy đủ dựng trên master data mới nạp từ `mau_data.md` +
`mau_bo_phu_kien.md` (sau khi dọn master data cũ). Ví dụ cũ
`BOM-CDMQ-2C` / `BOM-CDMQ-4C` **được giữ nguyên**, không sửa, không xoá.

- **Mã BOM:** `BOM-CDMQ-2C-XF55`
- **Tên:** Cửa đi 2 cánh mở quay — Xingfa 55 (dữ liệu mẫu mới)
- **Sản phẩm / hãng:** `DOOR` / `XINGFA`
- **Mã sản phẩm (Item đại diện):** `CDMQ-2C + FIX` (Cửa đi mở quay 2 cánh +
  Vách kính cố định) — cập nhật 2026-12-19; trước đây là `XF-C3328`.
- **Hệ nhôm:** `XF55` (Xingfa hệ 55)
- **Bộ biến:** `VS-CDMQ`
- **Bộ phụ kiện mặc định:** `ACC-CDMQ-2C-DRAHO`
- **Mẫu chi phí:** `CT-01-STANDARD`
- **Phiên bản:** `v1.0`, trạng thái `Published`, đã gán làm
  `current_version` của BOM để quotation dùng được ngay.

## Các dòng của BOM (14 dòng)

| # | Slug | Nhóm | Chọn mã | Mã / quy tắc | Công thức tóm tắt | Cost bucket |
|---|------|------|---------|--------------|-------------------|-------------|
| 1 | `khung_ngang_tren` | NHOM | Fixed | `XF-C3328` | dài = `W_mm`, SL 1 | VL_NHOM |
| 2 | `khung_ngang_duoi` | NHOM | Fixed | `XF-C3328` | dài = `W_mm`, SL 1 | VL_NHOM |
| 3 | `khung_dung` | NHOM | Fixed | `XF-C3328` | dài = `H_mm`, SL 2 | VL_NHOM |
| 4 | `do_ngang` | NHOM | Fixed | `XF-C3203` | dài = `W_mm - 2*OFFSET_DO_NGANG`, SL 1 | VL_NHOM |
| 5 | `canh_ngang` | NHOM | Fixed | `XF-C3304` | dài = `safe_div(W_mm, n_panel, 0) - OFFSET_FRAME`, SL `2*n_panel` | VL_NHOM |
| 6 | `canh_dung` | NHOM | Fixed | `XF-C3303` | dài = `(H_mm - TransomHeight_mm) - OFFSET_FRAME`, SL `2*n_panel` | VL_NHOM |
| 7 | `kinh_tren` | KINH | Fixed | `KINH-LOWE-24` | rộng = `W_mm - 2*OFFSET_FIXED`; cao = `TransomHeight_mm - OFFSET_FIXED`; SL 1; kính mẫu `KINH-LOWE-24` | VL_KINH |
| 8 | `kinh_duoi` | KINH | Fixed | `KINH-LOWE-24` | rộng = `safe_div(W_mm, n_panel, 0) - OFFSET_GLASS`; cao = `(H_mm - TransomHeight_mm) - OFFSET_GLASS`; SL `n_panel` | VL_KINH |
| 9 | `nep_kinh_tren` | NHOM | Rule | `RULE-NEP-XF55-N1`, nguồn dòng `kinh_tren` | dài = `2*(items.kinh_tren.width + items.kinh_tren.height)`, SL 2 | VL_NHOM |
| 10 | `nep_kinh_duoi` | NHOM | Rule | `RULE-NEP-XF55-N2`, nguồn dòng `kinh_duoi` | dài = `2*(items.kinh_duoi.width + items.kinh_duoi.height)`, SL `2*n_panel` | VL_NHOM |
| 11 | `keo_tren` | VTP | Rule | `RULE-KEO-GLASSTYPE`, nguồn dòng `kinh_tren` | dài = `2*(items.kinh_tren.width + items.kinh_tren.height)`, SL 1 | VL_VTP |
| 12 | `keo_duoi` | VTP | Rule | `RULE-KEO-GLASSTYPE`, nguồn dòng `kinh_duoi` | dài = `2*(items.kinh_duoi.width + items.kinh_duoi.height)`, SL `n_panel` | VL_VTP |
| 13 | `gioang` | VTP | Fixed | `GIO-EPDM-55` | dài = tổng dài khung trên + khung dưới + 2×khung đứng, SL 1 | VL_VTP |
| 14 | `vit` | VTP | Fixed | `VIT-TK-35X16` | SL = `10*n_panel + 8` (đếm cái) | VL_VTP |

Ghi chú:

- Hai quy tắc nẹp kính `RULE-NEP-XF55-N1` / `RULE-NEP-XF55-N2` và toàn bộ
  Item nhôm `XF-*` lấy từ `import_sample_master_data` (nguồn `mau_data.md`);
  quy tắc đọc `total_thick_mm` của dòng kính được trỏ ở `rule_input_row`.
- `RULE-KEO-GLASSTYPE` và `RULE-HEIGHT-MULT` là dữ liệu bổ sung của ví dụ
  (2 tệp mẫu không có quy tắc này), chỉ tạo nếu site chưa có.
- `price_base_item` của dòng nhôm là `XF-C3328` (các dòng nhôm lấy giá theo
  mã khung; dòng nẹp kính cũng dùng giá `XF-C3328` khi mã quy tắc chưa có
  giá riêng).
- **Kính đại diện `KINH-01`…`KINH-10`** (từ 2026-12-19; cập nhật 2026-12-21):
  chỉ là Item mã đại diện theo vị trí (`al_is_glass_representative = 1`, nhóm
  `KINH`), **không** gắn `Item.al_glass_master`, **không** có `AL Glass
  Master`/`Item Price` cùng mã. `AL Glass Master` chỉ chứa mã kính chuẩn
  (`KINH-LOWE-24`, `KINH-DON-8`…); khi tính giá nhập mã kính thực tế để tra
  `AL Glass Master` theo mã đó (rồi tra keo/nẹp/NVL liên quan).
- **Nơi cấp** trên dòng BOM (`AL Bom Item.supplier_location`, từ 2026-12-21):
  Select `CT` — Công trình, `NM` — Nhà máy; cho phép trống. Dữ liệu cũ viết
  đầy đủ/khác hoa thường được patch chuẩn hoá về `CT`/`NM`.
- **Màu đại diện mặc định** (`default_color`): form không còn lọc theo cờ
  **Màu đại diện** — chọn được mọi `AL Color Standard` (tạo bản ghi Chuẩn màu
  nếu mã màu chưa có).

## Bộ biến `VS-CDMQ`

Bộ biến cần đủ 13 biến theo thứ tự:

| Biến | Ý nghĩa | Loại | Giá trị mặc định ví dụ |
|------|---------|------|------------------------|
| `W_mm` | Chiều rộng (mm) | Float, nhập | `2400` |
| `H_mm` | Chiều cao (mm) | Float, nhập | `2600` |
| `TransomHeight_mm` | Cao ô kính cố định (mm) | Float, nhập | `600` |
| `n_panel` | Số cánh | Int, nhập | `2` |
| `aluminum_color` | Màu nhôm | Link `AL Color Standard` | `WHITE` |
| `aluminum_origin` | Xuất xứ nhôm | Select | `IMPORT` |
| `aluminum_thickness` | Độ dày nhôm (micron) | Float | `20` |
| `aluminum_surface` | Bề mặt hoàn thiện | Select | `POWDER_COATED` |
| `glass_master` | Loại kính | Link `AL Glass Master` | để trống |
| `accessory_set` | Bộ phụ kiện | Link `AL Accessory Set` | để trống |
| `installation_height_m` | Chiều cao lắp đặt (m) | Float | `3` |
| `loai_khoa` | Loại khóa (phụ kiện) | Select, **bắt buộc** | chọn theo bộ phụ kiện |
| `loai_ban_le` | Loại bản lề (phụ kiện) | Select, **bắt buộc** | chọn theo bộ phụ kiện |

- `W_mm`, `H_mm`, `n_panel`, `loai_khoa`, `loai_ban_le` là biến bắt buộc.
- `loai_khoa` / `loai_ban_le` do `import_sample_master_data` tạo từ
  `mau_bo_phu_kien.md` (6 lựa chọn khóa, 3 lựa chọn bản lề); module **không**
  đoán lại danh sách lựa chọn.
- Parser mới đưa vào `VS-CDMQ` 5 biến (`W_mm`, `H_mm`, `n_panel`,
  `loai_khoa`, `loai_ban_le`); module bổ sung 8 biến còn thiếu vào bộ biến
  một cách idempotent. Với dòng đã có trong `VS-CDMQ` từ seed cũ, module
  đồng bộ `var_label`, `var_type`, `select_options`, `link_doctype` theo
  `AL Variable Library` hiện tại và `is_required` theo danh sách bắt buộc;
  `default_value` người dùng đã đặt khác rỗng **không** bị ghi đè.
- `loai_tay_nam`: mẫu bộ phụ kiện mới không dùng biến này nữa. Patch gỡ
  dòng `loai_tay_nam` khỏi `VS-CDMQ` nếu không còn `AL Accessory Set` nào có
  dòng phụ kiện dùng nó; nếu còn bộ dùng thì giữ dòng và chỉ hạ
  `is_required = 0`. Bản ghi `AL Variable Library` `loai_tay_nam` **được giữ
  nguyên** (không xoá setting biến).
- Biến hệ thống dùng trong công thức: `OFFSET_FRAME`, `OFFSET_GLASS`,
  `OFFSET_FIXED`, `OFFSET_DO_NGANG` (lấy từ `AL Profile System` → `XF55`,
  module thêm vào bảng con `system_variables` nếu thiếu);
  `NC_SX_PCT`, `NC_LD_PCT`, `PROFIT_MARGIN` (lấy từ `AL Product Type` →
  `DOOR`, module điền 8 / 12 / 16 nếu đang trống); `VAT_RATE`, `OH_VC_PCT`,
  `OH_QLY_PCT` (hằng số toàn cục 10 / 3 / 3). Hai biến dòng
  `total_thick_mm`, `glass_type` lấy từ `AL Glass Master` của dòng kính.

### Mẫu thử một lượt tính giá

Chọn `BOM = BOM-CDMQ-2C-XF55`, `BOM Version = v1.0`, nhập `W_mm = 2400`,
`H_mm = 2600`, `TransomHeight_mm = 600`, `n_panel = 2`,
`aluminum_color = WHITE`, `installation_height_m = 3`, rồi chọn một cặp
lựa chọn phụ kiện có dòng trong `ACC-CDMQ-2C-DRAHO` (ví dụ
`loai_khoa = Khóa đơn điểm`, `loai_ban_le = Bản lề Cối`).

## Bộ phụ kiện dùng

- **Bộ mặc định:** `ACC-CDMQ-2C-DRAHO` — dựng từ bảng 2.1 của
  `mau_bo_phu_kien.md`, 13 dòng (`MSC28/II`, `MSC28/I`, `N40`, `SK37`,
  `T-MJ06`, `LHD63-R`, `LHD63-L`, `AMS26-9A`, `KIL3247/T`, `MZS20`,
  `SCX500B`, `SCX220B`, `SK30A`), có đủ `Item Price` từ mục 2.1.
- Bộ dùng `variable_set = VS-CDMQ`; dòng phụ kiện lọc theo
  `selection_group` / `selection_value` của `loai_khoa` và `loai_ban_le`.
  Thiếu một trong hai lựa chọn, engine báo lỗi cấu trúc và bỏ dòng phụ
  kiện thay vì tự đoán.

## Dữ liệu bổ sung ngoài 2 tệp mẫu

Các mục dưới đây **không có** trong `mau_data.md` / `mau_bo_phu_kien.md`;
module tạo tối thiểu để ví dụ chạy trọn vòng tính giá. Mọi giá là **giá
ví dụ** theo mức seed demo cũ, không phải giá kinh doanh:

1. **Item phụ trợ + Item Price** (chỉ tạo nếu Item chưa có; Item Price chỉ
   tạo khi mã chưa có giá ở `Standard Selling`):

   | Mã | Tên | Nhóm / ĐVT | Giá ví dụ |
   |----|-----|------------|----------:|
   | `KINH-LOWE-24` | Kính Low-E 24mm | KINH / m2 | 1.150.000 |
   | `KINH-DON-8` | Kính dán 8mm | KINH / m2 | 550.000 |
   | `KEO-TT-01` | Keo trung tính | VTP / m | 45.000 |
   | `KEO-TT-02` | Keo thường | VTP / m | 30.000 |
   | `GIO-EPDM-55` | Gioăng EPDM 55 | VTP / m | 1.250 |
   | `VIT-TK-35X16` | Vít tự khoan 3.5x16 | VTP / Nos | 850 |

2. **Item Price nhôm ví dụ:** 113.000 đ/kg cho đúng 11 mã nhôm ví dụ dùng
   (`XF-C3328`, `XF-C3203`, `XF-C3303`, `XF-C3304`, `XF-C3296`, `XF-C3225`,
   `XF-C3291`, `XF-C3246`, `XF-C3295`, `XF-C3236`, `XF-C3286`). 2 tệp mẫu
   không có giá nhôm nên **không** gán giá cho các mã nhôm khác.

3. **Cấu hình hệ / sản phẩm / hằng số:**
   - `AL Profile System` `XF55`: thêm `OFFSET_FRAME=48`,
     `OFFSET_GLASS=90`, `OFFSET_FIXED=50`, `OFFSET_DO_NGANG=48` vào bảng
     con `system_variables` nếu thiếu.
   - `AL Product Type` `DOOR`: điền `nc_pct=8`, `nc_ld_rate=12`,
     `profit_margin=16` nếu đang trống.
   - `Formula Global Variable`: `VAT_RATE=10`, `OH_VC_PCT=3`,
     `OH_QLY_PCT=3` (và biến thư viện tương ứng) nếu thiếu.

4. **Quy tắc bổ sung:** `RULE-KEO-GLASSTYPE` (tra kính `LOWE` →
   `KEO-TT-01`, `DON` → `KEO-TT-02`) và `RULE-HEIGHT-MULT` (hệ số nhân công
   lắp đặt theo chiều cao: ≤10 m → 1,0; ≤30 m → 1,2; ≤60 m → 1,5; còn lại
   2,0).

5. **Danh mục nền** (chỉ tạo khi chưa có): `AL Quantity Calc Method`
   (`LENGTH_TO_WEIGHT`, `AREA`, `LENGTH_ONLY`, `COUNT`), `AL Cost Bucket`
   (14 bucket VL_NHOM → GIA_VAT), `AL Material Category` (`NHOM`, `KINH`,
   `VTP`, `PK`), `AL Slug Library` (14 slug của ví dụ), `AL Glass Type`
   (`LOWE`, `DON`), `AL Glass Master` (`KINH-LOWE-24`, `KINH-DON-8` — gán
   lại `item_code` nếu bản cũ bị dọn trống), `AL Color Standard` (`WHITE`,
   `DARK`), `Item Group` (`KINH`, `VTP`), `UOM` (`Kg`, `m`, `m2`, `Nos`),
   `Brand` (`XINGFA`).

6. **Mẫu chi phí `CT-01-STANDARD`** (chỉ tạo nếu chưa có): 14 dòng chuẩn,
   `GIA_BAN` gắn cờ giá trước VAT, `GIA_VAT` gắn cờ giá cuối.

Module **không** sửa Item nhôm (giữ trọng lượng kg/m thật từ parser), không
tạo mã nhôm mới, không xoá/ghi đè BOM cũ hay dữ liệu người dùng đã sửa.

## Cách chạy patch

Patch `alumglass.patches.v1_0.seed_sample_bom_example` chạy **sau**
`import_sample_master_data`. Việc thêm patch vào `alumglass/patches.txt` do
bên điều phối làm sau bước nhập dữ liệu mẫu; chạy tay:

```bash
bench --site <site> execute alumglass.patches.v1_0.seed_sample_bom_example.execute
```

hoặc gọi trực tiếp từ console:

```python
from alumglass.setup.sample_bom_example import seed_sample_bom_example
stats = seed_sample_bom_example()
```

Kiểm tra trước khi chạy: site phải đã có `XF55`, `XF-C3328`, `XF-C3203`,
`XF-C3303`, `XF-C3304`, 7 mã nẹp `XF-*` trong 2 quy tắc, `ACC-CDMQ-2C-DRAHO`
và biến `loai_khoa`, `loai_ban_le`; thiếu thì module dừng với thông báo chỉ
rõ cần chạy `import_sample_master_data` trước.

Idempotent: chạy lại lần 2 chỉ báo `Tạo mới 0, cập nhật 0, bỏ qua ...`,
không nhân đôi BOM / phiên bản / dòng. Nếu lần đầu dừng giữa chừng khiến
phiên bản `v1.0` còn `Draft` và BOM chưa có `current_version`, dòng lệnh
chạy lại sẽ xuất bản nốt; bản admin đã sửa thì giữ nguyên.

## Mã nguồn và test

- `alumglass/setup/sample_bom_example.py` — toàn bộ logic và dữ liệu ví dụ.
- `alumglass/patches/v1_0/seed_sample_bom_example.py` — vỏ patch gọi module
  rồi commit.
- `alumglass/tests/test_sample_bom_example.py` — test cấu trúc dữ liệu,
  idempotency và patch trên mô hình Frappe giả (không cần bench/DB):

```bash
python3 alumglass/tests/test_sample_bom_example.py
```
