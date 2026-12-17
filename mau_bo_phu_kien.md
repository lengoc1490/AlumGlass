# Mẫu bộ phụ kiện theo hãng cho từng sản phẩm

> **Nguồn:** `Felite-BG-V09-18.xlsm` (khối **III/. PHỤ KIỆN** của từng sheet sản phẩm và sheet `Phu Kien`) và `Tài_liệu_nguồn_biến_AlumGlass_và_Formula_Builder.md` §11–12. Mã, số lượng, đơn giá lấy từ Excel; phần cấu hình `AL Accessory Set` là **đề xuất**, chưa chạy thử trên site.
> **Phạm vi:** 22 sản phẩm có phụ kiện (17 sản phẩm có mã theo 3 cột hãng, 5 nhóm sản phẩm chỉ có một hãng cố định). Vật liệu phụ (mục IV/.) và các sản phẩm không có phụ kiện hãng nằm ngoài tài liệu này (xem mục 8).

## Mục lục

- 1. Cách đọc: hãng, mã bộ, hai biến lựa chọn, quy tắc chuyển từ Excel
- 2. Mẫu đầy đủ: `ACC-CDMQ-2C-DRAHO` (mọi option, có đơn giá, JSON, kiểm số)
- 3. Cửa đi mở quay (CDMQ)
- 4. Cửa sổ mở quay / mở hất (CSM)
- 5. Cửa đi lùa / trượt (CDL)
- 6. Cửa sổ lùa (CSL)
- 7. Sản phẩm một hãng cố định (NVS, CDGT, CW-CS, CTL-ADG, LC-TD)
- 8. Sản phẩm không có bộ phụ kiện hãng
- 9. Việc cần xác nhận trước khi tạo bộ
- 10. Thứ tự tạo và phần code còn thiếu

---

## 1. Cách đọc

### 1.1 "Hãng" trong file là cột mã, không phải tên nhà cung cấp

Excel chọn mã theo ô `C5` (PKKK) và `D3` (hệ nhôm), rồi lấy mã ở cột `P`, `Q` hoặc `R` của từng dòng. Tên hãng ở ô `C5` và nhà cung cấp thật của mã (cột **Nhà cung cấp** của `Phu Kien`) **không trùng nhau**. Đối chiếu trên các sản phẩm có 3 cột:

| Cột Excel | Hệ nhôm (`D3`) | Nhãn ở ô `C5` | Số mã khác nhau | Nhà cung cấp thật theo `Phu Kien` | Tên bộ trong tài liệu này |
|-----------|----------------|---------------|-----------------:|------------------------------------|---------------------------|
| `P` | Xingfa (XF-NK) | Kinlong | 42 | Draho 41, (không có trong Phu Kien) 1 | `…-DRAHO` |
| `Q` | FELITE | Cmech | 52 | Cmech 36, Kinlong 26, (không có trong Phu Kien) 7 | `…-CMECH-FE` |
| `R` | FELITE+ | Cmech | 51 | Cmech 31, Kinlong 29, (không có trong Phu Kien) 7 | `…-CMECH-FEP` |

- Cột `P` toàn bộ là mã của **Draho**, dù ô chọn ghi "Kinlong". Tài liệu nguồn §12.4 cũng gọi bộ này là Draho, nên tôi đặt `DRAHO`.
- Cột `Q`/`R` (nhãn "Cmech") gồm mã Cmech lẫn mã Kinlong. Excel coi cả hai là hãng Cmech nên tôi giữ tên `CMECH-FE` (Felite) và `CMECH-FEP` (Felite+); cột nhà cung cấp theo từng mã vẫn tra được ở `Phu Kien`.
- Không có cột riêng cho Kinlong và Roto. `Phu Kien` có 86 dòng nhà cung cấp Kinlong nhưng chúng nằm lẫn trong cột `Q`/`R` hoặc là phụ kiện ngoài cơ cấu; Roto có trong danh mục nhà cung cấp (`Phu Kien!P`) nhưng chưa có mã nào. Muốn có bộ Kinlong riêng thì cần thêm cột mã Kinlong vào Excel.

### 1.2 Quy ước mã bộ và đầu bộ

| Thuộc tính | Giá trị | Ghi chú |
|-----------|---------|---------|
| `set_code` | `ACC-<mã sản phẩm>-<hãng>` | Ví dụ `ACC-CDMQ-2C-DRAHO`, `ACC-CDMQ-2C-CMECH-FE`, `ACC-CDMQ-2C-CMECH-FEP`. Mỗi sản phẩm một bộ cho mỗi hãng. |
| `set_name` | `Bộ PK <tên sản phẩm> — <hãng>` | |
| `product_type` | `DOOR` / `WINDOW` / `RAILING` | Seed chỉ có `DOOR`; `WINDOW`, `RAILING` cần tạo `AL Product Type` trước. |
| `variable_set` | `VS-<mã sản phẩm>` | `CDMQ-2C` dùng `VS-CDMQ`, `CDMQ-4C` dùng `VS-CDMQ-4C` như seed. Bộ biến phải chứa `loai_khoa`, `loai_ban_le` (xem 1.3). |
| `item_code` mỗi dòng | mã vật tư trong Excel | Cần có `Item` và `Item Price` tương ứng. Seed demo đặt tiền tố `KL-` (ví dụ `KL-MZS20`); thêm tiền tố nếu bạn đặt Item như vậy. |
| `qty` | số lượng cho **1 bộ** (cột `G` của Excel) | Engine nhân thêm số lượng bộ ở báo giá. |
| `calc_pattern`, `cost_bucket` | để trống | `_load_accessories` tự đặt `COUNT` và `VL_PK` khi trống. |
| `unit_price` | để trống | Giá tra từ `Item Price` theo mã. |

### 1.3 Hai biến lựa chọn (mô hình tài liệu nguồn §12.2–12.3)

Hai cột **Nhóm lựa chọn** và **Lựa chọn** trên dòng phụ kiện là đề xuất của tài liệu nguồn; `AL Accessory Item` hiện **chưa có** hai field này (chỉ có `slug`, `item_code`, `qty`, `qty_formula`, `calc_pattern`, `cost_bucket`, `unit_price`, màu, nơi cấp, vị trí, ghi chú). Dòng có hai ô trống thì luôn vào BOM; dòng có cả hai ô thì chỉ vào BOM khi người báo giá chọn đúng giá trị.

| Biến | Nhãn | Kiểu | `select_options` (đã gom từ tiêu đề khối và công thức `$D$5` của mọi sheet) |
|------|------|------|------------------------------------|
| `loai_khoa` | Loại khóa | Select | Khóa đơn điểm; Khóa đa điểm; Khóa chữ D; Khóa chữ P; Khóa tự động sập; Khóa sò |
| `loai_ban_le` | Loại bản lề | Select | Bản lề Cối; Bản lề 3D; Chữ A |

Mỗi sản phẩm chỉ dùng một phần danh sách (ghi ở đầu từng mục). Nếu dùng chung một biến cho mọi sản phẩm thì người báo giá có thể chọn giá trị không có dòng nào (ví dụ Khóa sò cho cửa đi mở quay); khi đó cần chặn lúc tính (§12.6 tài liệu nguồn) hoặc tách biến theo họ sản phẩm. Ô `D5` của `CDMQ-1C` ghi `Bản lề chữ A` nhưng không có dòng nào dùng giá trị đó, tôi không đưa vào.

### 1.4 Quy tắc chuyển Excel thành bộ phụ kiện

- **Tiêu đề khối** (`Khóa đơn điểm`, `Khóa đa điểm`, `Khóa chữ D`…) thành giá trị `loai_khoa` cho các dòng bên dưới.
- **Công thức `=IF($D$5="…",…)` ở cột `H`** thành giá trị `loai_ban_le` của dòng đó.
- **Công thức `=IF($C$5="Kinlong",a,b)` ở cột `G`**: `a` là số lượng của bộ Draho, `b` của hai bộ Cmech. Công thức `=+G#*2`, `=+SUM(…)` được tính ra số.
- **Mỗi hãng dựng riêng**: dòng không có mã ở cột của hãng đó thì không vào bộ của hãng; chuỗi `Ko có` coi là không có mã.
- **Gộp dòng cùng mã** trong cùng khối và cùng lựa chọn bằng cách cộng số lượng (ví dụ `T-MJ06` hai dòng × 3 thành 1 dòng × 6).
- **Dòng chung**: mã có cùng số lượng ở mọi khối khóa thì để trống cả hai ô (luôn có), không lặp theo từng loại khóa như Excel.
- **Bản lề không phụ thuộc loại khóa**: nếu Excel chỉ có dòng bản lề ở một số khối khóa hoặc số lượng lệch giữa các khối, tôi áp số lượng lớn nhất cho mọi loại khóa và ghi cảnh báo trong phần *Chuẩn hoá đã áp* của từng sản phẩm. Đây là sửa lỗi Excel theo suy luận, cần bạn xác nhận (mục 9).
- **Slug** lấy từ tên vật tư (bỏ dấu); 13 mã ở tài liệu nguồn §12.4 dùng đúng slug đã đặt ở đó. Slug trùng trong một bộ thì thêm hậu tố là mã vật tư.
- **Tổng tiền kiểm** = số lượng × đơn giá cột `F` của `Phu Kien`, chưa gồm hao phí. Mã không có trong `Phu Kien` bị bỏ khỏi tổng và đánh dấu ⚠.

---

## 2. Mẫu đầy đủ: `ACC-CDMQ-2C-DRAHO`

Bộ Draho của cửa đi mở quay 2 cánh với mọi option (2 loại khóa × 2 loại bản lề). Kết quả dựng tự động từ Excel **trùng khớp** bảng 12.4 và 12.5 của tài liệu nguồn: 13 dòng, cùng slug, và bốn tổng tiền 995.900 / 1.122.860 / 1.045.980 / 1.172.940.

| Thuộc tính | Giá trị |
|-----------|---------|
| `set_code` | `ACC-CDMQ-2C-DRAHO` |
| `set_name` | Bộ PK Cửa đi 2 cánh mở quay — Draho |
| `product_type` | `DOOR` |
| `variable_set` | `VS-CDMQ` |
| Biến lựa chọn | `loai_khoa`, `loai_ban_le` (cả hai bắt buộc, không giá trị ngầm định) |

### 2.1 13 dòng của bộ

| # | Slug | Mã | Tên vật tư | ĐVT | SL/bộ | Đơn giá | Nhà cung cấp | Nhóm lựa chọn | Lựa chọn |
|---|------|----|-----------|-----|------:|--------:|--------------|---------------|----------|
| 1 | `than_khoa_don` | `MSC28/II` | Thân khóa cửa đi đơn điểm | Chiếc | 1 | 117.040 | Draho | Loại khóa | Khóa đơn điểm |
| 2 | `than_khoa_da` | `MSC28/I` | Thân khóa cửa đi đa điểm | Chiếc | 1 | 133.000 | Draho | Loại khóa | Khóa đa điểm |
| 3 | `diem_khoa_bien` | `N40` | Điểm khóa biên | Chiếc | 2 | 11.650 | Draho | Loại khóa | Khóa đa điểm |
| 4 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | Chiếc | 2 | 5.410 | Draho | Loại khóa | Khóa đa điểm |
| 5 | `ban_le_coi` | `T-MJ06` | Bản lề cối cửa đi (100kg) | Chiếc | 6 | 96.250 | Draho | Loại bản lề | Bản lề Cối |
| 6 | `ban_le_3d_r` | `LHD63-R` | Bản lề 3D | Chiếc | 3 | 117.410 | Draho | Loại bản lề | Bản lề 3D |
| 7 | `ban_le_3d_l` | `LHD63-L` | Bản lề 3D | Chiếc | 3 | 117.410 | Draho | Loại bản lề | Bản lề 3D |
| 8 | `mieng_khoa` | `AMS26-9A` | Miệng khóa cửa đi 1 cánh | Chiếc | 1 | 12.790 | Draho | — | — |
| 9 | `loi_khoa` | `KIL3247/T` | Lõi khóa 1 đầu chìa, quay trong/ ngoài | Chiếc | 1 | 108.510 | Draho | — | — |
| 10 | `tay_nam` | `MZS20` | Tay nắm cửa đi | Chiếc | 1 | 102.650 | Draho | — | — |
| 11 | `chot_canh_phu_1` | `SCX500B` | Thanh chốt cánh phụ | Chiếc | 1 | 40.520 | Draho | — | — |
| 12 | `chot_canh_phu_2` | `SCX220B` | Thanh chốt cánh phụ | Chiếc | 1 | 28.370 | Draho | — | — |
| 13 | `ham_chot` | `SK30A` | Hãm chốt cánh phụ | Chiếc | 1 | 8.520 | Draho | — | — |

Dấu "—" nghĩa là hai ô để **trống** (dòng luôn có).

### 2.2 Người báo giá chọn gì, BOM ra gì

| Loại khóa | Loại bản lề | Số dòng vào BOM | Dòng ngoài phần luôn có | Tiền phụ kiện / bộ |
|-----------|-------------|----------------:|--------------------------|-------------------:|
| Khóa đơn điểm | Bản lề Cối | 8 | MSC28/II × 1; T-MJ06 × 6 | 995.900 |
| Khóa đơn điểm | Bản lề 3D | 9 | MSC28/II × 1; LHD63-R × 3; LHD63-L × 3 | 1.122.860 |
| Khóa đa điểm | Bản lề Cối | 10 | MSC28/I × 1; N40 × 2; SK37 × 2; T-MJ06 × 6 | 1.045.980 |
| Khóa đa điểm | Bản lề 3D | 11 | MSC28/I × 1; N40 × 2; SK37 × 2; LHD63-R × 3; LHD63-L × 3 | 1.172.940 |

Đối chiếu với Excel: tổ hợp *Khóa đa điểm + Bản lề 3D* là 1.172.940; trừ `LHD63-L` (3 × 117.410 = 352.230) còn 820.710 mỗi bộ, nhân 3 bộ ra đúng `K49 = 2.462.130` của sheet `CDMQ-2C`. Nghĩa là Excel **thiếu `LHD63-L` ở khối khóa đa điểm**; bộ này đã thêm cho cả hai loại khóa (mục 9, điểm 2).

### 2.3 Bản ghi mẫu (JSON)

Hai field `option_group`, `option_value` là **tên đề xuất**, DocType chưa có.

```json
{
 "doctype": "AL Accessory Set",
 "set_code": "ACC-CDMQ-2C-DRAHO",
 "set_name": "Bộ PK Cửa đi 2 cánh mở quay — Draho",
 "product_type": "DOOR",
 "variable_set": "VS-CDMQ",
 "is_active": 1,
 "items": [
  {
   "slug": "than_khoa_don",
   "item_code": "MSC28/II",
   "qty": 1.0,
   "option_group": "loai_khoa",
   "option_value": "Khóa đơn điểm"
  },
  {
   "slug": "than_khoa_da",
   "item_code": "MSC28/I",
   "qty": 1.0,
   "option_group": "loai_khoa",
   "option_value": "Khóa đa điểm"
  },
  {
   "slug": "diem_khoa_bien",
   "item_code": "N40",
   "qty": 2.0,
   "option_group": "loai_khoa",
   "option_value": "Khóa đa điểm"
  },
  {
   "slug": "vau_ham",
   "item_code": "SK37",
   "qty": 2.0,
   "option_group": "loai_khoa",
   "option_value": "Khóa đa điểm"
  },
  {
   "slug": "ban_le_coi",
   "item_code": "T-MJ06",
   "qty": 6.0,
   "option_group": "loai_ban_le",
   "option_value": "Bản lề Cối"
  },
  {
   "slug": "ban_le_3d_r",
   "item_code": "LHD63-R",
   "qty": 3.0,
   "option_group": "loai_ban_le",
   "option_value": "Bản lề 3D"
  },
  {
   "slug": "ban_le_3d_l",
   "item_code": "LHD63-L",
   "qty": 3.0,
   "option_group": "loai_ban_le",
   "option_value": "Bản lề 3D"
  },
  {
   "slug": "mieng_khoa",
   "item_code": "AMS26-9A",
   "qty": 1.0
  },
  {
   "slug": "loi_khoa",
   "item_code": "KIL3247/T",
   "qty": 1.0
  },
  {
   "slug": "tay_nam",
   "item_code": "MZS20",
   "qty": 1.0
  },
  {
   "slug": "chot_canh_phu_1",
   "item_code": "SCX500B",
   "qty": 1.0
  },
  {
   "slug": "chot_canh_phu_2",
   "item_code": "SCX220B",
   "qty": 1.0
  },
  {
   "slug": "ham_chot",
   "item_code": "SK30A",
   "qty": 1.0
  }
 ]
}
```

Hai bộ còn lại của cùng sản phẩm (`ACC-CDMQ-2C-CMECH-FE`, `ACC-CDMQ-2C-CMECH-FEP`) ở mục 3.3.

---

## 3. Cửa đi mở quay (CDMQ)

### 3.1 CDMQ-1C — Cửa đi mở quay 1 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDMQ-1C-DRAHO` | `DOOR` | `VS-CDMQ-1C` | 9 |
| Cmech · Felite | `ACC-CDMQ-1C-CMECH-FE` | `DOOR` | `VS-CDMQ-1C` | 12 |
| Cmech · Felite+ | `ACC-CDMQ-1C-CMECH-FEP` | `DOOR` | `VS-CDMQ-1C` | 12 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Bản lề Cối; Bản lề 3D.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa đơn điểm | Bản lề Cối | 629.740 | 1.677.235 ⚠ thiếu giá 2 mã | 1.194.173 ⚠ thiếu giá 4 mã |
| Khóa đơn điểm | Bản lề 3D | 693.220 | 2.207.583 ⚠ thiếu giá 3 mã | 1.723.190 ⚠ thiếu giá 4 mã |
| Khóa đa điểm | Bản lề Cối | 679.820 | 1.988.805 ⚠ thiếu giá 2 mã | 1.989.436 ⚠ thiếu giá 3 mã |
| Khóa đa điểm | Bản lề 3D | 743.300 | 2.519.154 ⚠ thiếu giá 3 mã | 2.518.454 ⚠ thiếu giá 3 mã |

**`ACC-CDMQ-1C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_don` | `MSC28/II` | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm |
| 2 | `than_khoa_da` | `MSC28/I` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm |
| 3 | `diem_khoa_bien` | `N40` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên |
| 4 | `vau_ham` | `SK37` | 2 | Loại khóa | Khóa đa điểm | Vấu hãm cửa 1 cánh |
| 5 | `ban_le_coi` | `T-MJ06` | 3 | Loại bản lề | Bản lề Cối | Bản lề cối cửa đi (100kg) |
| 6 | `ban_le_3d_r` | `LHD63-R` | 3 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 7 | `mieng_khoa` | `AMS26-9A` | 1 | — | — | Miệng khóa cửa đi 1 cánh |
| 8 | `loi_khoa` | `KIL3247/T` | 1 | — | — | Lõi khóa 1 đầu chìa, quay trong/ ngoài |
| 9 | `tay_nam` | `MZS20` | 1 | — | — | Tay nắm cửa đi |

**`ACC-CDMQ-1C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_cua_di_don_diem_bs33` | `D030041` | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm, BS33 |
| 2 | `than_khoa_cua_di_da_diem_bs33` | `D030039` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm, BS33 |
| 3 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 4 | `keeper_vau_ham_cua_2_canh_vit_luc_siet` | `A100127` | 2 | Loại khóa | Khóa đa điểm | Keeper/ Vấu hãm cửa 2 cánh (vít lục siết) |
| 5 | `120kg_left_hinge_silver_ban_le_coi_120_k` | `D040017-01` | 3 | Loại bản lề | Bản lề Cối | 120kg Left Hinge (Silver) / Bản lề cối 120 kg (Bạc) |
| 6 | `140_kg_flush_fit_hinge_silver_ban_le_3d_` | `D040003-01` | 3 | Loại bản lề | Bản lề 3D | 140 kg Flush-Fit Hinge (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 7 | `d140003_01` | `D140003-01` ⚠ | 3 | Loại bản lề | Bản lề 3D | (mã chưa có trong Phu Kien) |
| 8 | `mieng_khoa_cua_di` | `G100001` | 1 | — | — | Miệng khóa cửa đi |
| 9 | `loi_khoa_1_dau_chia_quay_ngoai_r55_30` | `D130110` | 1 | — | — | Lõi khóa 1 đầu chìa, quay ngoài, R55-30 |
| 10 | `tay_nam_cua_di` | `D010133-01` ⚠ | 1 | — | — | Tay nắm cửa đi |
| 11 | `truc_tay_nam_cua_di_l115mm` | `D000070` | 1 | — | — | Trục tay nắm cửa đi L115mm |
| 12 | `d000086_01` | `D000086-01` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |

**`ACC-CDMQ-1C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_cua_di_don_diem` | `D030040` ⚠ | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm |
| 2 | `mieng_khoa_cua_di_1_canh_xe_gan` | `D100020` | 1 | Loại khóa | Khóa đơn điểm | Miệng khóa cửa đi 1 cánh (xẻ gân ) |
| 3 | `than_khoa_cua_di_da_diem_bs33` | `D030039` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm, BS33 |
| 4 | `mieng_khoa_cua_di` | `G100001` | 1 | Loại khóa | Khóa đa điểm | Miệng khóa cửa đi |
| 5 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 6 | `ham_khoa_bien_dau_tru_cua_1_canh` | `A100109` | 2 | Loại khóa | Khóa đa điểm | Hãm khóa biên đầu trụ ( cửa 1 cánh) |
| 7 | `120kgs_hinge_3_wings_silver_ban_le_dang_` | `D040025-01` | 3 | Loại bản lề | Bản lề Cối | 120kgs Hinge 3 Wings (Silver)/ Bản lề dạng thanh trọng tải 120k… |
| 8 | `140_kg_flush_fit_hinge_silver_ban_le_3d_` | `D040003-01` | 3 | Loại bản lề | Bản lề 3D | 140 kg Flush-Fit Hinge (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 9 | `loi_khoa_1_dau_chia_quay_ngoai_r55_30` | `D130110` | 1 | — | — | Lõi khóa 1 đầu chìa, quay ngoài, R55-30 |
| 10 | `tay_nam_cua_di` | `D010133-01` ⚠ | 1 | — | — | Tay nắm cửa đi |
| 11 | `d000068` | `D000068` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 12 | `d000080_01` | `D000080-01` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D000070`, `D000086-01`, `D140003-01` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D000068`, `D000080-01` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

---

### 3.2 CDMQ-1C-4CKhoa — Cửa đi mở quay 1 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDMQ-1C-4CKhoa-DRAHO` | `DOOR` | `VS-CDMQ-1C-4CKhoa` | 9 |
| Cmech · Felite | `ACC-CDMQ-1C-4CKhoa-CMECH-FE` | `DOOR` | `VS-CDMQ-1C-4CKhoa` | 12 |
| Cmech · Felite+ | `ACC-CDMQ-1C-4CKhoa-CMECH-FEP` | `DOOR` | `VS-CDMQ-1C-4CKhoa` | 12 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Bản lề Cối; Bản lề 3D.
- **Nội dung trùng hệt `CDMQ-1C`** (cùng mã vật tư, số lượng, lựa chọn ở cả các hãng). Bảng dòng xem mục CDMQ-1C; chỉ khác `set_code`. Nếu sản phẩm này có phụ kiện riêng (ví dụ số cánh khác) thì Excel chưa được cập nhật — cần xác nhận.

---

### 3.3 CDMQ-2C — Cửa đi mở quay 2 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDMQ-2C-DRAHO` | `DOOR` | `VS-CDMQ` | 13 |
| Cmech · Felite | `ACC-CDMQ-2C-CMECH-FE` | `DOOR` | `VS-CDMQ` | 17 |
| Cmech · Felite+ | `ACC-CDMQ-2C-CMECH-FEP` | `DOOR` | `VS-CDMQ` | 16 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Bản lề Cối; Bản lề 3D.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa đơn điểm | Bản lề Cối | 995.900 | 2.021.787 ⚠ thiếu giá 4 mã | 2.471.125 ⚠ thiếu giá 5 mã |
| Khóa đơn điểm | Bản lề 3D | 1.122.860 | 4.013.553 ⚠ thiếu giá 4 mã | 3.529.160 ⚠ thiếu giá 5 mã |
| Khóa đa điểm | Bản lề Cối | 1.045.980 | 2.333.357 ⚠ thiếu giá 4 mã | 3.266.388 ⚠ thiếu giá 4 mã |
| Khóa đa điểm | Bản lề 3D | 1.172.940 | 4.325.123 ⚠ thiếu giá 4 mã | 4.324.423 ⚠ thiếu giá 4 mã |

**`ACC-CDMQ-2C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_don` | `MSC28/II` | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm |
| 2 | `than_khoa_da` | `MSC28/I` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm |
| 3 | `diem_khoa_bien` | `N40` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên |
| 4 | `vau_ham` | `SK37` | 2 | Loại khóa | Khóa đa điểm | Vấu hãm cửa 1 cánh |
| 5 | `ban_le_coi` | `T-MJ06` | 6 | Loại bản lề | Bản lề Cối | Bản lề cối cửa đi (100kg) |
| 6 | `ban_le_3d_r` | `LHD63-R` | 3 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 7 | `ban_le_3d_l` | `LHD63-L` | 3 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 8 | `mieng_khoa` | `AMS26-9A` | 1 | — | — | Miệng khóa cửa đi 1 cánh |
| 9 | `loi_khoa` | `KIL3247/T` | 1 | — | — | Lõi khóa 1 đầu chìa, quay trong/ ngoài |
| 10 | `tay_nam` | `MZS20` | 1 | — | — | Tay nắm cửa đi |
| 11 | `chot_canh_phu_1` | `SCX500B` | 1 | — | — | Thanh chốt cánh phụ |
| 12 | `chot_canh_phu_2` | `SCX220B` | 1 | — | — | Thanh chốt cánh phụ |
| 13 | `ham_chot` | `SK30A` | 1 | — | — | Hãm chốt cánh phụ |

**`ACC-CDMQ-2C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_cua_di_don_diem_bs33` | `D030041` | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm, BS33 |
| 2 | `than_khoa_cua_di_da_diem_bs33` | `D030039` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm, BS33 |
| 3 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 4 | `keeper_vau_ham_cua_2_canh_vit_luc_siet` | `A100127` | 2 | Loại khóa | Khóa đa điểm | Keeper/ Vấu hãm cửa 2 cánh (vít lục siết) |
| 5 | `120kg_left_hinge_silver_ban_le_coi_120_k` | `D040017-01` | 3 | Loại bản lề | Bản lề Cối | 120kg Left Hinge (Silver) / Bản lề cối 120 kg (Bạc) |
| 6 | `ban_le_coi_cua_di_100kg` | `D040018-01` ⚠ | 3 | Loại bản lề | Bản lề Cối | Bản lề cối cửa đi (100kg) |
| 7 | `140_kg_flush_fit_hinge_silver_ban_le_3d_` | `D040003-01` | 6 | Loại bản lề | Bản lề 3D | 140 kg Flush-Fit Hinge (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 8 | `d140003_01` | `D140003-01` ⚠ | 6 | Loại bản lề | Bản lề 3D | (mã chưa có trong Phu Kien) |
| 9 | `mieng_khoa_cua_di` | `G100001` | 1 | — | — | Miệng khóa cửa đi |
| 10 | `loi_khoa_1_dau_chia_quay_ngoai_r55_30` | `D130110` | 1 | — | — | Lõi khóa 1 đầu chìa, quay ngoài, R55-30 |
| 11 | `tay_nam_cua_di` | `D010133-01` ⚠ | 1 | — | — | Tay nắm cửa đi |
| 12 | `truc_tay_nam_cua_di_l115mm` | `D000070` | 1 | — | — | Trục tay nắm cửa đi L115mm |
| 13 | `d000086_01` | `D000086-01` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 14 | `tay_gat_chot_lien_l41mm` | `D070010` | 1 | — | — | Tay gạt chốt liền L41mm |
| 15 | `dau_chot_canh_phu` | `A070003` | 2 | — | — | Đầu chốt cánh phụ |
| 16 | `ham_chot_canh_phu` | `D070003` | 1 | — | — | Hãm chốt cánh phụ |
| 17 | `d070007` | `D070007` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |

**`ACC-CDMQ-2C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_cua_di_don_diem` | `D030040` ⚠ | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm |
| 2 | `mieng_khoa_cua_di_1_canh_xe_gan` | `D100020` | 1 | Loại khóa | Khóa đơn điểm | Miệng khóa cửa đi 1 cánh (xẻ gân ) |
| 3 | `than_khoa_cua_di_da_diem_bs33` | `D030039` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm, BS33 |
| 4 | `mieng_khoa_cua_di` | `G100001` | 1 | Loại khóa | Khóa đa điểm | Miệng khóa cửa đi |
| 5 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 6 | `ham_khoa_bien_dau_tru_cua_1_canh` | `A100109` | 2 | Loại khóa | Khóa đa điểm | Hãm khóa biên đầu trụ ( cửa 1 cánh) |
| 7 | `120kgs_hinge_3_wings_silver_ban_le_dang_` | `D040025-01` | 6 | Loại bản lề | Bản lề Cối | 120kgs Hinge 3 Wings (Silver)/ Bản lề dạng thanh trọng tải 120k… |
| 8 | `140_kg_flush_fit_hinge_silver_ban_le_3d_` | `D040003-01` | 6 | Loại bản lề | Bản lề 3D | 140 kg Flush-Fit Hinge (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 9 | `loi_khoa_1_dau_chia_quay_ngoai_r55_30` | `D130110` | 1 | — | — | Lõi khóa 1 đầu chìa, quay ngoài, R55-30 |
| 10 | `tay_nam_cua_di` | `D010133-01` ⚠ | 1 | — | — | Tay nắm cửa đi |
| 11 | `d000068` | `D000068` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 12 | `d000080_01` | `D000080-01` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 13 | `tay_gat_chot_lien_l41mm` | `D070010` | 1 | — | — | Tay gạt chốt liền L41mm |
| 14 | `dau_chot_canh_phu` | `A070003` | 2 | — | — | Đầu chốt cánh phụ |
| 15 | `ham_chot_canh_phu` | `D070003` | 1 | — | — | Hãm chốt cánh phụ |
| 16 | `d070007` | `D070007` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D000070`, `D000086-01`, `D070007`, `D140003-01` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D000068`, `D000080-01`, `D070007` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

<details><summary>Chuẩn hoá đã áp khi dựng bộ (3)</summary>

- [DRAHO] `LHD63-L` (Bản lề 3D): Excel chỉ có ở khối ['Khóa đơn điểm'], thiếu ở ['Khóa đa điểm'] → áp SL 3 cho mọi loại khóa
- [CMECH-FE] `D040003-01` (Bản lề 3D): SL khác nhau giữa các khối khóa {'Khóa đơn điểm': 6.0, 'Khóa đa điểm': 3.0} → lấy SL lớn nhất 6 cho mọi loại khóa
- [CMECH-FEP] `D040003-01` (Bản lề 3D): SL khác nhau giữa các khối khóa {'Khóa đơn điểm': 6.0, 'Khóa đa điểm': 3.0} → lấy SL lớn nhất 6 cho mọi loại khóa

</details>

---

### 3.4 CDMQ-3C — Cửa đi mở quay 3 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDMQ-3C-DRAHO` | `DOOR` | `VS-CDMQ-3C` | 17 |
| Cmech · Felite | `ACC-CDMQ-3C-CMECH-FE` | `DOOR` | `VS-CDMQ-3C` | 20 |
| Cmech · Felite+ | `ACC-CDMQ-3C-CMECH-FEP` | `DOOR` | `VS-CDMQ-3C` | 18 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Bản lề Cối; Bản lề 3D.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa đơn điểm | Bản lề Cối | 2.968.410 | 3.297.408 ⚠ thiếu giá 6 mã | 7.509.428 ⚠ thiếu giá 5 mã |
| Khóa đơn điểm | Bản lề 3D | 3.222.330 | 11.863.056 ⚠ thiếu giá 4 mã | 11.378.663 ⚠ thiếu giá 5 mã |
| Khóa đa điểm | Bản lề Cối | 3.018.490 | 3.608.978 ⚠ thiếu giá 6 mã | 8.304.692 ⚠ thiếu giá 4 mã |
| Khóa đa điểm | Bản lề 3D | 3.272.410 | 12.174.626 ⚠ thiếu giá 4 mã | 12.173.926 ⚠ thiếu giá 4 mã |

**`ACC-CDMQ-3C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_don` | `MSC28/II` | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm |
| 2 | `than_khoa_da` | `MSC28/I` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm |
| 3 | `diem_khoa_bien` | `N40` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên |
| 4 | `vau_ham` | `SK37` | 2 | Loại khóa | Khóa đa điểm | Vấu hãm cửa 1 cánh |
| 5 | `ban_le_coi` | `T-MJ06` | 12 | Loại bản lề | Bản lề Cối | Bản lề cối cửa đi (100kg) |
| 6 | `ban_le_3d_lhd93a_l` | `LHD93A-L` | 6 | Loại bản lề | Bản lề Cối | Bản lề 3D |
| 7 | `ban_le_3d_lhd93a_r` | `LHD93A-R` | 3 | Loại bản lề | Bản lề Cối | Bản lề 3D |
| 8 | `ban_le_3d_r` | `LHD63-R` | 6 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 9 | `ban_le_3d_l` | `LHD63-L` | 6 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 10 | `ban_le_3d_lhd93a_l_2` | `LHD93A-L` | 6 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 11 | `ban_le_3d_lhd93a_r_2` | `LHD93A-R` | 3 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 12 | `mieng_khoa` | `AMS26-9A` | 1 | — | — | Miệng khóa cửa đi 1 cánh |
| 13 | `loi_khoa` | `KIL3247/T` | 1 | — | — | Lõi khóa 1 đầu chìa, quay trong/ ngoài |
| 14 | `tay_nam` | `MZS20` | 1 | — | — | Tay nắm cửa đi |
| 15 | `chot_canh_phu_1` | `SCX500B` | 2 | — | — | Thanh chốt cánh phụ |
| 16 | `chot_canh_phu_2` | `SCX220B` | 2 | — | — | Thanh chốt cánh phụ |
| 17 | `ham_chot` | `SK30A` | 2 | — | — | Hãm chốt cánh phụ |

**`ACC-CDMQ-3C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_cua_di_don_diem_bs33` | `D030041` | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm, BS33 |
| 2 | `than_khoa_cua_di_da_diem_bs33` | `D030039` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm, BS33 |
| 3 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 4 | `keeper_vau_ham_cua_2_canh_vit_luc_siet` | `A100127` | 2 | Loại khóa | Khóa đa điểm | Keeper/ Vấu hãm cửa 2 cánh (vít lục siết) |
| 5 | `120kg_left_hinge_silver_ban_le_coi_120_k` | `D040017-01` | 6 | Loại bản lề | Bản lề Cối | 120kg Left Hinge (Silver) / Bản lề cối 120 kg (Bạc) |
| 6 | `ban_le_coi_cua_di_100kg` | `D040018-01` ⚠ | 6 | Loại bản lề | Bản lề Cối | Bản lề cối cửa đi (100kg) |
| 7 | `ban_le_3d_d040019_01` | `D040019-01` ⚠ | 6 | Loại bản lề | Bản lề Cối | Bản lề 3D |
| 8 | `ban_le_3d_d040020_01` | `D040020-01` ⚠ | 3 | Loại bản lề | Bản lề Cối | Bản lề 3D |
| 9 | `140_kg_flush_fit_hinge_silver_ban_le_3d_` | `D040003-01` | 12 | Loại bản lề | Bản lề 3D | 140 kg Flush-Fit Hinge (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 10 | `d140003_01` | `D140003-01` ⚠ | 21 | Loại bản lề | Bản lề 3D | (mã chưa có trong Phu Kien) |
| 11 | `hinge_140kg_silver_silver_ban_le_3d_hai_` | `D040013-01` | 9 | Loại bản lề | Bản lề 3D | Hinge-140kg (Silver) (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 12 | `mieng_khoa_cua_di` | `G100001` | 1 | — | — | Miệng khóa cửa đi |
| 13 | `loi_khoa_1_dau_chia_quay_ngoai_r55_30` | `D130110` | 1 | — | — | Lõi khóa 1 đầu chìa, quay ngoài, R55-30 |
| 14 | `tay_nam_cua_di` | `D010133-01` ⚠ | 1 | — | — | Tay nắm cửa đi |
| 15 | `truc_tay_nam_cua_di_l115mm` | `D000070` | 1 | — | — | Trục tay nắm cửa đi L115mm |
| 16 | `d000086_01` | `D000086-01` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 17 | `tay_gat_chot_lien_l41mm` | `D070010` | 2 | — | — | Tay gạt chốt liền L41mm |
| 18 | `dau_chot_canh_phu` | `A070003` | 4 | — | — | Đầu chốt cánh phụ |
| 19 | `ham_chot_canh_phu` | `D070003` | 2 | — | — | Hãm chốt cánh phụ |
| 20 | `d070007` | `D070007` ⚠ | 2 | — | — | (mã chưa có trong Phu Kien) |

**`ACC-CDMQ-3C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_cua_di_don_diem` | `D030040` ⚠ | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm |
| 2 | `mieng_khoa_cua_di_1_canh_xe_gan` | `D100020` | 1 | Loại khóa | Khóa đơn điểm | Miệng khóa cửa đi 1 cánh (xẻ gân ) |
| 3 | `than_khoa_cua_di_da_diem_bs33` | `D030039` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm, BS33 |
| 4 | `mieng_khoa_cua_di` | `G100001` | 1 | Loại khóa | Khóa đa điểm | Miệng khóa cửa đi |
| 5 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 6 | `ham_khoa_bien_dau_tru_cua_1_canh` | `A100109` | 2 | Loại khóa | Khóa đa điểm | Hãm khóa biên đầu trụ ( cửa 1 cánh) |
| 7 | `120kgs_hinge_3_wings_silver_ban_le_dang__d040025_0` | `D040025-01` | 12 | Loại bản lề | Bản lề Cối | 120kgs Hinge 3 Wings (Silver)/ Bản lề dạng thanh trọng tải 120k… |
| 8 | `120kgs_hinge_3_wings_silver_ban_le_dang__d040028_0` | `D040028-01` | 9 | Loại bản lề | Bản lề Cối | 120kgs Hinge 3 Wings (Silver)/ Bản lề dạng thanh trọng tải 120k… |
| 9 | `140_kg_flush_fit_hinge_silver_ban_le_3d_` | `D040003-01` | 12 | Loại bản lề | Bản lề 3D | 140 kg Flush-Fit Hinge (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 10 | `hinge_140kg_silver_silver_ban_le_3d_hai_` | `D040013-01` | 9 | Loại bản lề | Bản lề 3D | Hinge-140kg (Silver) (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 11 | `loi_khoa_1_dau_chia_quay_ngoai_r55_30` | `D130110` | 1 | — | — | Lõi khóa 1 đầu chìa, quay ngoài, R55-30 |
| 12 | `tay_nam_cua_di` | `D010133-01` ⚠ | 1 | — | — | Tay nắm cửa đi |
| 13 | `d000068` | `D000068` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 14 | `d000080_01` | `D000080-01` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 15 | `tay_gat_chot_lien_l41mm` | `D070010` | 2 | — | — | Tay gạt chốt liền L41mm |
| 16 | `dau_chot_canh_phu` | `A070003` | 4 | — | — | Đầu chốt cánh phụ |
| 17 | `ham_chot_canh_phu` | `D070003` | 2 | — | — | Hãm chốt cánh phụ |
| 18 | `d070007` | `D070007` ⚠ | 2 | — | — | (mã chưa có trong Phu Kien) |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D000070`, `D000086-01`, `D070007`, `D140003-01` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D000068`, `D000080-01`, `D070007` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

<details><summary>Chuẩn hoá đã áp khi dựng bộ (3)</summary>

- [DRAHO] `LHD63-L` (Bản lề 3D): Excel chỉ có ở khối ['Khóa đơn điểm'], thiếu ở ['Khóa đa điểm'] → áp SL 6 cho mọi loại khóa
- [CMECH-FE] `D040003-01` (Bản lề 3D): SL khác nhau giữa các khối khóa {'Khóa đơn điểm': 12.0, 'Khóa đa điểm': 6.0} → lấy SL lớn nhất 12 cho mọi loại khóa
- [CMECH-FEP] `D040003-01` (Bản lề 3D): SL khác nhau giữa các khối khóa {'Khóa đơn điểm': 12.0, 'Khóa đa điểm': 6.0} → lấy SL lớn nhất 12 cho mọi loại khóa

</details>

---

### 3.5 CDMQ-4C — Cửa đi mở quay 4 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDMQ-4C-DRAHO` | `DOOR` | `VS-CDMQ-4C` | 17 |
| Cmech · Felite | `ACC-CDMQ-4C-CMECH-FE` | `DOOR` | `VS-CDMQ-4C` | 20 |
| Cmech · Felite+ | `ACC-CDMQ-4C-CMECH-FEP` | `DOOR` | `VS-CDMQ-4C` | 18 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Bản lề Cối; Bản lề 3D.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa đơn điểm | Bản lề Cối | 3.485.020 | 3.641.960 ⚠ thiếu giá 6 mã | 8.796.964 ⚠ thiếu giá 5 mã |
| Khóa đơn điểm | Bản lề 3D | 3.738.940 | 13.734.980 ⚠ thiếu giá 4 mã | 13.250.587 ⚠ thiếu giá 5 mã |
| Khóa đa điểm | Bản lề Cối | 3.535.100 | 3.953.530 ⚠ thiếu giá 6 mã | 9.592.228 ⚠ thiếu giá 4 mã |
| Khóa đa điểm | Bản lề 3D | 3.789.020 | 14.046.550 ⚠ thiếu giá 4 mã | 14.045.850 ⚠ thiếu giá 4 mã |

**`ACC-CDMQ-4C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_don` | `MSC28/II` | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm |
| 2 | `than_khoa_da` | `MSC28/I` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm |
| 3 | `diem_khoa_bien` | `N40` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên |
| 4 | `vau_ham` | `SK37` | 2 | Loại khóa | Khóa đa điểm | Vấu hãm cửa 1 cánh |
| 5 | `ban_le_coi` | `T-MJ06` | 12 | Loại bản lề | Bản lề Cối | Bản lề cối cửa đi (100kg) |
| 6 | `ban_le_3d_lhd93a_l` | `LHD93A-L` | 6 | Loại bản lề | Bản lề Cối | Bản lề 3D |
| 7 | `ban_le_3d_lhd93a_r` | `LHD93A-R` | 6 | Loại bản lề | Bản lề Cối | Bản lề 3D |
| 8 | `ban_le_3d_r` | `LHD63-R` | 6 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 9 | `ban_le_3d_l` | `LHD63-L` | 6 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 10 | `ban_le_3d_lhd93a_l_2` | `LHD93A-L` | 6 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 11 | `ban_le_3d_lhd93a_r_2` | `LHD93A-R` | 6 | Loại bản lề | Bản lề 3D | Bản lề 3D |
| 12 | `mieng_khoa` | `AMS26-9A` | 1 | — | — | Miệng khóa cửa đi 1 cánh |
| 13 | `loi_khoa` | `KIL3247/T` | 1 | — | — | Lõi khóa 1 đầu chìa, quay trong/ ngoài |
| 14 | `tay_nam` | `MZS20` | 1 | — | — | Tay nắm cửa đi |
| 15 | `chot_canh_phu_1` | `SCX500B` | 3 | — | — | Thanh chốt cánh phụ |
| 16 | `chot_canh_phu_2` | `SCX220B` | 3 | — | — | Thanh chốt cánh phụ |
| 17 | `ham_chot` | `SK30A` | 3 | — | — | Hãm chốt cánh phụ |

**`ACC-CDMQ-4C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_cua_di_don_diem_bs33` | `D030041` | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm, BS33 |
| 2 | `than_khoa_cua_di_da_diem_bs33` | `D030039` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm, BS33 |
| 3 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 4 | `keeper_vau_ham_cua_2_canh_vit_luc_siet` | `A100127` | 2 | Loại khóa | Khóa đa điểm | Keeper/ Vấu hãm cửa 2 cánh (vít lục siết) |
| 5 | `120kg_left_hinge_silver_ban_le_coi_120_k` | `D040017-01` | 6 | Loại bản lề | Bản lề Cối | 120kg Left Hinge (Silver) / Bản lề cối 120 kg (Bạc) |
| 6 | `ban_le_coi_cua_di_100kg` | `D040018-01` ⚠ | 6 | Loại bản lề | Bản lề Cối | Bản lề cối cửa đi (100kg) |
| 7 | `ban_le_3d_d040019_01` | `D040019-01` ⚠ | 6 | Loại bản lề | Bản lề Cối | Bản lề 3D |
| 8 | `ban_le_3d_d040020_01` | `D040020-01` ⚠ | 6 | Loại bản lề | Bản lề Cối | Bản lề 3D |
| 9 | `140_kg_flush_fit_hinge_silver_ban_le_3d_` | `D040003-01` | 12 | Loại bản lề | Bản lề 3D | 140 kg Flush-Fit Hinge (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 10 | `d140003_01` | `D140003-01` ⚠ | 24 | Loại bản lề | Bản lề 3D | (mã chưa có trong Phu Kien) |
| 11 | `hinge_140kg_silver_silver_ban_le_3d_hai_` | `D040013-01` | 12 | Loại bản lề | Bản lề 3D | Hinge-140kg (Silver) (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 12 | `mieng_khoa_cua_di` | `G100001` | 1 | — | — | Miệng khóa cửa đi |
| 13 | `loi_khoa_1_dau_chia_quay_ngoai_r55_30` | `D130110` | 1 | — | — | Lõi khóa 1 đầu chìa, quay ngoài, R55-30 |
| 14 | `tay_nam_cua_di` | `D010133-01` ⚠ | 1 | — | — | Tay nắm cửa đi |
| 15 | `truc_tay_nam_cua_di_l115mm` | `D000070` | 1 | — | — | Trục tay nắm cửa đi L115mm |
| 16 | `d000086_01` | `D000086-01` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 17 | `tay_gat_chot_lien_l41mm` | `D070010` | 3 | — | — | Tay gạt chốt liền L41mm |
| 18 | `dau_chot_canh_phu` | `A070003` | 6 | — | — | Đầu chốt cánh phụ |
| 19 | `ham_chot_canh_phu` | `D070003` | 3 | — | — | Hãm chốt cánh phụ |
| 20 | `d070007` | `D070007` ⚠ | 3 | — | — | (mã chưa có trong Phu Kien) |

**`ACC-CDMQ-4C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_cua_di_don_diem` | `D030040` ⚠ | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm |
| 2 | `mieng_khoa_cua_di_1_canh_xe_gan` | `D100020` | 1 | Loại khóa | Khóa đơn điểm | Miệng khóa cửa đi 1 cánh (xẻ gân ) |
| 3 | `than_khoa_cua_di_da_diem_bs33` | `D030039` | 1 | Loại khóa | Khóa đa điểm | Thân khóa cửa đi đa điểm, BS33 |
| 4 | `mieng_khoa_cua_di` | `G100001` | 1 | Loại khóa | Khóa đa điểm | Miệng khóa cửa đi |
| 5 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 6 | `ham_khoa_bien_dau_tru_cua_1_canh` | `A100109` | 2 | Loại khóa | Khóa đa điểm | Hãm khóa biên đầu trụ ( cửa 1 cánh) |
| 7 | `120kgs_hinge_3_wings_silver_ban_le_dang__d040025_0` | `D040025-01` | 12 | Loại bản lề | Bản lề Cối | 120kgs Hinge 3 Wings (Silver)/ Bản lề dạng thanh trọng tải 120k… |
| 8 | `120kgs_hinge_3_wings_silver_ban_le_dang__d040028_0` | `D040028-01` | 12 | Loại bản lề | Bản lề Cối | 120kgs Hinge 3 Wings (Silver)/ Bản lề dạng thanh trọng tải 120k… |
| 9 | `140_kg_flush_fit_hinge_silver_ban_le_3d_` | `D040003-01` | 12 | Loại bản lề | Bản lề 3D | 140 kg Flush-Fit Hinge (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 10 | `hinge_140kg_silver_silver_ban_le_3d_hai_` | `D040013-01` | 12 | Loại bản lề | Bản lề 3D | Hinge-140kg (Silver) (Silver) / Bản lề 3D ( hai cục) (Bạc) |
| 11 | `loi_khoa_1_dau_chia_quay_ngoai_r55_30` | `D130110` | 1 | — | — | Lõi khóa 1 đầu chìa, quay ngoài, R55-30 |
| 12 | `tay_nam_cua_di` | `D010133-01` ⚠ | 1 | — | — | Tay nắm cửa đi |
| 13 | `d000068` | `D000068` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 14 | `d000080_01` | `D000080-01` ⚠ | 1 | — | — | (mã chưa có trong Phu Kien) |
| 15 | `tay_gat_chot_lien_l41mm` | `D070010` | 3 | — | — | Tay gạt chốt liền L41mm |
| 16 | `dau_chot_canh_phu` | `A070003` | 6 | — | — | Đầu chốt cánh phụ |
| 17 | `ham_chot_canh_phu` | `D070003` | 3 | — | — | Hãm chốt cánh phụ |
| 18 | `d070007` | `D070007` ⚠ | 3 | — | — | (mã chưa có trong Phu Kien) |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D000070`, `D000086-01`, `D070007`, `D140003-01` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D000068`, `D000080-01`, `D070007` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

<details><summary>Chuẩn hoá đã áp khi dựng bộ (3)</summary>

- [DRAHO] `LHD63-L` (Bản lề 3D): Excel chỉ có ở khối ['Khóa đơn điểm'], thiếu ở ['Khóa đa điểm'] → áp SL 6 cho mọi loại khóa
- [CMECH-FE] `D040003-01` (Bản lề 3D): SL khác nhau giữa các khối khóa {'Khóa đơn điểm': 12.0, 'Khóa đa điểm': 6.0} → lấy SL lớn nhất 12 cho mọi loại khóa
- [CMECH-FEP] `D040003-01` (Bản lề 3D): SL khác nhau giữa các khối khóa {'Khóa đơn điểm': 12.0, 'Khóa đa điểm': 6.0} → lấy SL lớn nhất 12 cho mọi loại khóa

</details>

---

## 4. Cửa sổ mở quay / mở hất (CSM)

### 4.1 CSMH-1C-LK — Cửa sổ mở hất 1 cánh (Lật Khung)

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CSMH-1C-LK-DRAHO` | `WINDOW` | `VS-CSMH-1C-LK` | 11 |
| Cmech · Felite | `ACC-CSMH-1C-LK-CMECH-FE` | `WINDOW` | `VS-CSMH-1C-LK` | 11 |
| Cmech · Felite+ | `ACC-CSMH-1C-LK-CMECH-FEP` | `WINDOW` | `VS-CSMH-1C-LK` | 9 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Chữ A; Bản lề Cối.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa đơn điểm | Chữ A | 369.990 | 278.741 | 0 ⚠ thiếu giá 1 mã |
| Khóa đơn điểm | Bản lề Cối | 201.850 | 317.125 | 0 |
| Khóa đa điểm | Chữ A | 415.660 | 917.610 | 620.041 ⚠ thiếu giá 2 mã |
| Khóa đa điểm | Bản lề Cối | 247.520 | 955.994 | 620.041 ⚠ thiếu giá 1 mã |

**`ACC-CSMH-1C-LK-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `tay_nam` | `LCZS770` | 1 | Loại khóa | Khóa đơn điểm | Tay nắm |
| 2 | `dem_8mm_tay_nam_lczs770` | `CZS770-08-8\b` | 1 | Loại khóa | Khóa đơn điểm | Đệm 8mm tay nắm LCZS770 |
| 3 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | 1 | Loại khóa | Khóa đa điểm | Tay nắm đa điểm cửa sổ, KL, màu |
| 4 | `thanh_chuyen_dong_dai_400mm` | `LZDC01-400` | 1 | Loại khóa | Khóa đa điểm | Thanh chuyển động - dài 400mm |
| 5 | `vau_ham` | `SK37` | 2 | Loại khóa | Khóa đa điểm | Vấu hãm cửa 1 cánh |
| 6 | `ban_le_a` | `FJ600A-16` | 2 | Loại bản lề | Chữ A | Bản lề A |
| 7 | `ban_le_chu_a_cua_so_mo_hat_14` | `FJ600A-14` | 2 | Loại bản lề | Chữ A | Bản lề chữ A cửa sổ mở hất 14" |
| 8 | `ban_le_coi_cua_so_mau` | `CJ6` | 2 | Loại bản lề | Bản lề Cối | Bản lề cối cửa sổ, màu |
| 9 | `han_vi_chong_sao_12_ben_trai` | `SC320-12L` | 1 | — | — | Hạn vị chống sao 12", bên trái |
| 10 | `han_vi_chong_sao_12_ben_phai` | `SC320-12R` | 1 | — | — | Hạn vị chống sao 12", bên phải |
| 11 | `dem_chong_xe_mau_den` | `1630FJS-16` | 4 | — | — | Đệm chống xệ, màu đen |

**`ACC-CSMH-1C-LK-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `fork_drive_handle_type_w_new_york_series` | `A010107-01` | 1 | Loại khóa | Khóa đa điểm | Fork Drive Handle (Type W) - New York Series (Silver) / Tay nắm… |
| 2 | `offset_fork_drive_53mm_ca_tay_nam_cua_so` | `A110105` | 1 | Loại khóa | Khóa đa điểm | Offset Fork Drive - 53mm/Cá tay nắm cửa sổ quay, hất dài 53mm |
| 3 | `rivet_m4x10mm` | `A110250` | 2 | Loại khóa | Khóa đa điểm | Rivet M4x10mm |
| 4 | `chia_chuyen_dong_l27_5mm` | `E020012` | 1 | Loại khóa | Khóa đa điểm | Chia Chuyển Động L27.5mm |
| 5 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 6 | `keeper_vau_ham_cua_2_canh_vit_luc_siet` | `A100127` | 2 | Loại khóa | Khóa đa điểm | Keeper/ Vấu hãm cửa 2 cánh (vít lục siết) |
| 7 | `han_vi_chong_sao_10` | `H040067` | 1 | Loại khóa | Khóa đa điểm | Hạn vị chống sao, 10" |
| 8 | `dem_chong_xe_tren_canh` | `A080012` | 2 | Loại khóa | Khóa đa điểm | Đệm chống xệ trên cánh |
| 9 | `dem_chong_se_khung` | `A080003` | 2 | Loại khóa | Khóa đa điểm | Đệm chống sệ khung |
| 10 | `ban_le_a_14_ranh_c_trai_mo_86_do_1_cap_t` | `A040148` | 1 | Loại bản lề | Chữ A | Bản lề A 14" rãnh C (Trái). Mở 86 độ. 1 cặp trên, dưới |
| 11 | `ban_le_coi_cua_so_mau_12` | `B040059-12` | 2 | Loại bản lề | Bản lề Cối | Bản lề cối cửa sổ, màu 12 |

**`ACC-CSMH-1C-LK-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `fork_drive_handle_type_w_new_york_series` | `A010107-01` | 1 | Loại khóa | Khóa đa điểm | Fork Drive Handle (Type W) - New York Series (Silver) / Tay nắm… |
| 2 | `ca_tay_nam_cua_so_quay_hat_dai_27mm` | `A110098` | 1 | Loại khóa | Khóa đa điểm | Cá tay nắm cửa sổ quay, hất dài 27mm |
| 3 | `rivet_m4x10mm` | `A110250` | 2 | Loại khóa | Khóa đa điểm | Rivet M4x10mm |
| 4 | `dau_chia_chuyen_dong` | `E020001` | 1 | Loại khóa | Khóa đa điểm | Đầu chia chuyển động |
| 5 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 6 | `ham_khoa_bien_dau_tru_cua_1_canh` | `A100109` | 2 | Loại khóa | Khóa đa điểm | Hãm khóa biên đầu trụ ( cửa 1 cánh) |
| 7 | `han_vi_chong_sao_10` | `H040067` | 1 | Loại khóa | Khóa đa điểm | Hạn vị chống sao, 10" |
| 8 | `dem_chong_xe_mau_den` | `A080004` ⚠ | 4 | Loại khóa | Khóa đa điểm | Đệm chống xệ, màu đen |
| 9 | `ban_le_chu_a_cua_so_mo_hat_14` | `A040133` ⚠ | 1 | Loại bản lề | Chữ A | Bản lề chữ A cửa sổ mở hất 14" |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `A090005`, `A110105`, `A110250` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `A090005`, `A110098`, `A110250` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

<details><summary>Chuẩn hoá đã áp khi dựng bộ (5)</summary>

- [DRAHO] `FJ600A-16` (Chữ A): Excel chỉ có ở khối ['Khóa đơn điểm'], thiếu ở ['Khóa đa điểm'] → áp SL 2 cho mọi loại khóa
- [DRAHO] `FJ600A-14` (Chữ A): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa
- [CMECH-FE] `A040148` (Chữ A): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 1 cho mọi loại khóa
- [CMECH-FE] `B040059-12` (Bản lề Cối): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa
- [CMECH-FEP] `A040133` (Chữ A): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 1 cho mọi loại khóa

</details>

---

### 4.2 CSMQ-1C-LK — Cửa sổ mở quay 1 cánh (Lật khung)

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CSMQ-1C-LK-DRAHO` | `WINDOW` | `VS-CSMQ-1C-LK` | 10 |
| Cmech · Felite | `ACC-CSMQ-1C-LK-CMECH-FE` | `WINDOW` | `VS-CSMQ-1C-LK` | 12 |
| Cmech · Felite+ | `ACC-CSMQ-1C-LK-CMECH-FEP` | `WINDOW` | `VS-CSMQ-1C-LK` | 12 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Chữ A; Bản lề Cối.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa đơn điểm | Chữ A | 168.230 | 278.741 | 0 ⚠ thiếu giá 1 mã |
| Khóa đơn điểm | Bản lề Cối | 201.850 | 553.837 | 553.837 |
| Khóa đa điểm | Chữ A | 218.200 | 940.019 | 648.746 ⚠ thiếu giá 1 mã |
| Khóa đa điểm | Bản lề Cối | 251.820 | 1.215.115 | 1.202.583 |

**`ACC-CSMQ-1C-LK-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `tay_nam` | `LCZS770` | 1 | Loại khóa | Khóa đơn điểm | Tay nắm |
| 2 | `dem_8mm_tay_nam_lczs770` | `CZS770-08-8\b` | 1 | Loại khóa | Khóa đơn điểm | Đệm 8mm tay nắm LCZS770 |
| 3 | `dem_chong_xe_mau_den_1630fjs_16` | `1630FJS-16` | 4 | Loại khóa | Khóa đơn điểm | Đệm chống xệ, màu đen |
| 4 | `dem_chong_xe_mau_den_1630fjs_16_2` | `1630FJS-16` | 2 | Loại khóa | Khóa đa điểm | Đệm chống xệ, màu đen |
| 5 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | 1 | Loại khóa | Khóa đa điểm | Tay nắm đa điểm cửa sổ, KL, màu |
| 6 | `thanh_chuyen_dong_dai_800mm` | `LZDC01-800` | 1 | Loại khóa | Khóa đa điểm | Thanh chuyển động - dài 800mm |
| 7 | `vau_ham` | `SK37` | 2 | Loại khóa | Khóa đa điểm | Vấu hãm cửa 1 cánh |
| 8 | `ban_le_chu_a_cua_so_mo_quay_14in` | `HC400A-14` | 2 | Loại bản lề | Chữ A | Bản lề chữ A cửa sổ mở quay 14in |
| 9 | `ban_le_coi_cua_so_mau` | `CJ6` | 2 | Loại bản lề | Bản lề Cối | Bản lề cối cửa sổ, màu |
| 10 | `han_vi_ma_sat_10_ich` | `FC410-10` | 2 | Loại bản lề | Bản lề Cối | Hạn vị ma sát 10 ich |

**`ACC-CSMQ-1C-LK-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `fork_drive_handle_type_w_new_york_series` | `A010107-01` | 1 | Loại khóa | Khóa đa điểm | Fork Drive Handle (Type W) - New York Series (Silver) / Tay nắm… |
| 2 | `offset_fork_drive_53mm_ca_tay_nam_cua_so` | `A110105` | 1 | Loại khóa | Khóa đa điểm | Offset Fork Drive - 53mm/Cá tay nắm cửa sổ quay, hất dài 53mm |
| 3 | `rivet_m4x10mm` | `A110250` | 2 | Loại khóa | Khóa đa điểm | Rivet M4x10mm |
| 4 | `chia_chuyen_dong_l27_5mm` | `E020012` | 1 | Loại khóa | Khóa đa điểm | Chia Chuyển Động L27.5mm |
| 5 | `han_vi_chong_sao_10` | `H040067` | 1 | Loại khóa | Khóa đa điểm | Hạn vị chống sao, 10" |
| 6 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 7 | `keeper_vau_ham_cua_2_canh_vit_luc_siet` | `A100127` | 2 | Loại khóa | Khóa đa điểm | Keeper/ Vấu hãm cửa 2 cánh (vít lục siết) |
| 8 | `dem_chong_xe_tren_canh` | `A080012` | 1 | Loại khóa | Khóa đa điểm | Đệm chống xệ trên cánh |
| 9 | `dem_chong_xe_tren_khung` | `A120005` | 1 | Loại khóa | Khóa đa điểm | Đệm chống xệ trên khung |
| 10 | `ban_le_a_14_ranh_c_trai_mo_86_do_1_cap_t` | `A040148` | 1 | Loại bản lề | Chữ A | Bản lề A 14" rãnh C (Trái). Mở 86 độ. 1 cặp trên, dưới |
| 11 | `ban_le_coi_cua_so_mau_12` | `B040059-12` | 2 | Loại bản lề | Bản lề Cối | Bản lề cối cửa sổ, màu 12 |
| 12 | `han_vi_goc_mo_10` | `B040041` | 2 | Loại bản lề | Bản lề Cối | Hạn vị góc mở, 10" |

**`ACC-CSMQ-1C-LK-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `fork_drive_handle_type_w_new_york_series` | `A010107-01` | 1 | Loại khóa | Khóa đa điểm | Fork Drive Handle (Type W) - New York Series (Silver) / Tay nắm… |
| 2 | `ca_tay_nam_cua_so_quay_hat_dai_27mm` | `A110098` | 1 | Loại khóa | Khóa đa điểm | Cá tay nắm cửa sổ quay, hất dài 27mm |
| 3 | `rivet_m4x10mm` | `A110250` | 2 | Loại khóa | Khóa đa điểm | Rivet M4x10mm |
| 4 | `dau_chia_chuyen_dong` | `E020001` | 1 | Loại khóa | Khóa đa điểm | Đầu chia chuyển động |
| 5 | `han_vi_chong_sao_10` | `H040067` | 1 | Loại khóa | Khóa đa điểm | Hạn vị chống sao, 10" |
| 6 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 7 | `keeper_vau_ham_cua_2_canh_vit_luc_siet` | `A100127` | 2 | Loại khóa | Khóa đa điểm | Keeper/ Vấu hãm cửa 2 cánh (vít lục siết) |
| 8 | `dem_chong_xe_tren_canh` | `A080012` | 1 | Loại khóa | Khóa đa điểm | Đệm chống xệ trên cánh |
| 9 | `dem_chong_xe_tren_khung` | `A120005` | 1 | Loại khóa | Khóa đa điểm | Đệm chống xệ trên khung |
| 10 | `ban_le_chu_a_cua_so_mo_quay_14in` | `A040133` ⚠ | 1 | Loại bản lề | Chữ A | Bản lề chữ A cửa sổ mở quay 14in |
| 11 | `ban_le_coi_cua_so_mau_12` | `B040059-12` | 2 | Loại bản lề | Bản lề Cối | Bản lề cối cửa sổ, màu 12 |
| 12 | `han_vi_goc_mo_10` | `B040041` | 2 | Loại bản lề | Bản lề Cối | Hạn vị góc mở, 10" |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `A090005`, `A110105`, `A110250`, `H040067` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `A090005`, `A110098`, `A110250`, `H040067` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

<details><summary>Chuẩn hoá đã áp khi dựng bộ (6)</summary>

- [CMECH-FE] `A040148` (Chữ A): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 1 cho mọi loại khóa
- [CMECH-FE] `B040059-12` (Bản lề Cối): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa
- [CMECH-FE] `B040041` (Bản lề Cối): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa
- [CMECH-FEP] `A040133` (Chữ A): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 1 cho mọi loại khóa
- [CMECH-FEP] `B040059-12` (Bản lề Cối): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa
- [CMECH-FEP] `B040041` (Bản lề Cối): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa

</details>

---

### 4.3 CSMH-1C — Cửa sổ mở hất 1 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CSMH-1C-DRAHO` | `WINDOW` | `VS-CSMH-1C` | 11 |
| Cmech · Felite | `ACC-CSMH-1C-CMECH-FE` | `WINDOW` | `VS-CSMH-1C` | 11 |
| Cmech · Felite+ | `ACC-CSMH-1C-CMECH-FEP` | `WINDOW` | `VS-CSMH-1C` | 9 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Chữ A; Bản lề Cối.
- **Nội dung trùng hệt `CSMH-1C-LK`** (cùng mã vật tư, số lượng, lựa chọn ở cả các hãng). Bảng dòng xem mục CSMH-1C-LK; chỉ khác `set_code`. Nếu sản phẩm này có phụ kiện riêng (ví dụ số cánh khác) thì Excel chưa được cập nhật — cần xác nhận.

---

### 4.4 CSMQ-1C — Cửa sổ mở quay 1 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CSMQ-1C-DRAHO` | `WINDOW` | `VS-CSMQ-1C` | 10 |
| Cmech · Felite | `ACC-CSMQ-1C-CMECH-FE` | `WINDOW` | `VS-CSMQ-1C` | 12 |
| Cmech · Felite+ | `ACC-CSMQ-1C-CMECH-FEP` | `WINDOW` | `VS-CSMQ-1C` | 12 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Chữ A; Bản lề Cối.
- **Nội dung trùng hệt `CSMQ-1C-LK`** (cùng mã vật tư, số lượng, lựa chọn ở cả các hãng). Bảng dòng xem mục CSMQ-1C-LK; chỉ khác `set_code`. Nếu sản phẩm này có phụ kiện riêng (ví dụ số cánh khác) thì Excel chưa được cập nhật — cần xác nhận.

---

### 4.5 CSMQ-2C — Cửa sổ mở quay 2 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CSMQ-2C-DRAHO` | `WINDOW` | `VS-CSMQ-2C` | 10 |
| Cmech · Felite | `ACC-CSMQ-2C-CMECH-FE` | `WINDOW` | `VS-CSMQ-2C` | 15 |
| Cmech · Felite+ | `ACC-CSMQ-2C-CMECH-FEP` | `WINDOW` | `VS-CSMQ-2C` | 10 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Chữ A; Bản lề Cối.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa đơn điểm | Chữ A | 287.550 | 557.483 | 0 ⚠ thiếu giá 1 mã |
| Khóa đơn điểm | Bản lề Cối | 354.790 | 553.837 | 0 |
| Khóa đa điểm | Chữ A | 336.420 | 1.796.518 | 857.692 ⚠ thiếu giá 1 mã |
| Khóa đa điểm | Bản lề Cối | 403.660 | 1.792.872 | 857.692 |

**`ACC-CSMQ-2C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `tay_nam` | `LCZS770` | 1 | Loại khóa | Khóa đơn điểm | Tay nắm |
| 2 | `dem_8mm_tay_nam_lczs770` | `CZS770-08-8\b` | 1 | Loại khóa | Khóa đơn điểm | Đệm 8mm tay nắm LCZS770 |
| 3 | `dem_chong_xe_mau_den_1630fjs_16` | `1630FJS-16` | 8 | Loại khóa | Khóa đơn điểm | Đệm chống xệ, màu đen |
| 4 | `dem_chong_xe_mau_den_1630fjs_16_2` | `1630FJS-16` | 4 | Loại khóa | Khóa đa điểm | Đệm chống xệ, màu đen |
| 5 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | 1 | Loại khóa | Khóa đa điểm | Tay nắm đa điểm cửa sổ, KL, màu |
| 6 | `thanh_chuyen_dong_dai_800mm` | `LZDC01-800` | 1 | Loại khóa | Khóa đa điểm | Thanh chuyển động - dài 800mm |
| 7 | `vau_ham` | `SK37` | 2 | Loại khóa | Khóa đa điểm | Vấu hãm cửa 1 cánh |
| 8 | `ban_le_chu_a_cua_so_mo_quay_14in` | `HC400A-14` | 4 | Loại bản lề | Chữ A | Bản lề chữ A cửa sổ mở quay 14in |
| 9 | `ban_le_coi_cua_so_mau` | `CJ6` | 4 | Loại bản lề | Bản lề Cối | Bản lề cối cửa sổ, màu |
| 10 | `han_vi_ma_sat_10_ich` | `FC410-10` | 4 | Loại bản lề | Bản lề Cối | Hạn vị ma sát 10 ich |

**`ACC-CSMQ-2C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `fork_drive_handle_type_w_new_york_series` | `A010107-01` | 1 | Loại khóa | Khóa đa điểm | Fork Drive Handle (Type W) - New York Series (Silver) / Tay nắm… |
| 2 | `offset_fork_drive_53mm_ca_tay_nam_cua_so` | `A110105` | 1 | Loại khóa | Khóa đa điểm | Offset Fork Drive - 53mm/Cá tay nắm cửa sổ quay, hất dài 53mm |
| 3 | `rivet_m4x10mm` | `A110250` | 1 | Loại khóa | Khóa đa điểm | Rivet M4x10mm |
| 4 | `chia_chuyen_dong_l27_5mm` | `E020012` | 1 | Loại khóa | Khóa đa điểm | Chia Chuyển Động L27.5mm |
| 5 | `han_vi_chong_sao_10` | `H040067` | 2 | Loại khóa | Khóa đa điểm | Hạn vị chống sao, 10" |
| 6 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 7 | `keeper_vau_ham_cua_2_canh_vit_luc_siet` | `A100127` | 2 | Loại khóa | Khóa đa điểm | Keeper/ Vấu hãm cửa 2 cánh (vít lục siết) |
| 8 | `dem_chong_xe_tren_canh` | `A080012` | 2 | Loại khóa | Khóa đa điểm | Đệm chống xệ trên cánh |
| 9 | `dem_chong_xe_tren_khung` | `A120005` | 2 | Loại khóa | Khóa đa điểm | Đệm chống xệ trên khung |
| 10 | `dau_chot_canh_phu` | `A070003` | 2 | Loại khóa | Khóa đa điểm | Đầu chốt cánh phụ |
| 11 | `moc_chot_canh_phu_roi_dai_130mm` | `A020055` | 2 | Loại khóa | Khóa đa điểm | Móc chốt cánh phụ rời dài 130mm |
| 12 | `ham_chot_canh_phu` | `D070003` | 2 | Loại khóa | Khóa đa điểm | Hãm chốt cánh phụ |
| 13 | `ban_le_a_14_ranh_c_trai_mo_86_do_1_cap_t` | `A040148` | 2 | Loại bản lề | Chữ A | Bản lề A 14" rãnh C (Trái). Mở 86 độ. 1 cặp trên, dưới |
| 14 | `ban_le_coi_cua_so_mau_12` | `B040059-12` | 2 | Loại bản lề | Bản lề Cối | Bản lề cối cửa sổ, màu 12 |
| 15 | `han_vi_goc_mo_10` | `B040041` | 2 | Loại bản lề | Bản lề Cối | Hạn vị góc mở, 10" |

**`ACC-CSMQ-2C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `fork_drive_handle_type_w_new_york_series` | `A010107-01` | 1 | Loại khóa | Khóa đa điểm | Fork Drive Handle (Type W) - New York Series (Silver) / Tay nắm… |
| 2 | `ca_tay_nam_cua_so_quay_hat_dai_27mm` | `A110098` | 1 | Loại khóa | Khóa đa điểm | Cá tay nắm cửa sổ quay, hất dài 27mm |
| 3 | `rivet_m4x10mm` | `A110250` | 1 | Loại khóa | Khóa đa điểm | Rivet M4x10mm |
| 4 | `dau_chia_chuyen_dong` | `E020001` | 1 | Loại khóa | Khóa đa điểm | Đầu chia chuyển động |
| 5 | `han_vi_chong_sao_10` | `H040067` | 2 | Loại khóa | Khóa đa điểm | Hạn vị chống sao, 10" |
| 6 | `diem_khoa_bien_dau_tru` | `A090005` | 2 | Loại khóa | Khóa đa điểm | Điểm khóa biên, đầu trụ |
| 7 | `keeper_vau_ham_cua_2_canh_vit_luc_siet` | `A100127` | 2 | Loại khóa | Khóa đa điểm | Keeper/ Vấu hãm cửa 2 cánh (vít lục siết) |
| 8 | `dem_chong_xe_tren_canh` | `A080012` | 2 | Loại khóa | Khóa đa điểm | Đệm chống xệ trên cánh |
| 9 | `dem_chong_xe_tren_khung` | `A120005` | 2 | Loại khóa | Khóa đa điểm | Đệm chống xệ trên khung |
| 10 | `ban_le_chu_a_cua_so_mo_quay_14in` | `A040133` ⚠ | 2 | Loại bản lề | Chữ A | Bản lề chữ A cửa sổ mở quay 14in |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `A020055`, `A070003`, `A090005`, `A110250`, `D070003`, `E020012`, `H040067` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `A090005`, `A110250`, `E020001`, `H040067` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

<details><summary>Chuẩn hoá đã áp khi dựng bộ (6)</summary>

- [DRAHO] `CJ6` (Bản lề Cối): SL khác nhau giữa các khối khóa {'Khóa đơn điểm': 4.0, 'Khóa đa điểm': 2.0} → lấy SL lớn nhất 4 cho mọi loại khóa
- [DRAHO] `FC410-10` (Bản lề Cối): SL khác nhau giữa các khối khóa {'Khóa đơn điểm': 4.0, 'Khóa đa điểm': 2.0} → lấy SL lớn nhất 4 cho mọi loại khóa
- [CMECH-FE] `A040148` (Chữ A): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa
- [CMECH-FE] `B040059-12` (Bản lề Cối): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa
- [CMECH-FE] `B040041` (Bản lề Cối): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa
- [CMECH-FEP] `A040133` (Chữ A): Excel chỉ có ở khối ['Khóa đa điểm'], thiếu ở ['Khóa đơn điểm'] → áp SL 2 cho mọi loại khóa

</details>

---

## 5. Cửa đi lùa / trượt (CDL)

### 5.1 CDL-2C — Cửa đi lùa/trượt 2 cánh (XF93 )

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDL-2C-DRAHO` | `DOOR` | `VS-CDL-2C` | 12 |
| Cmech · Felite | `ACC-CDL-2C-CMECH-FE` | `DOOR` | `VS-CDL-2C` | 19 |
| Cmech · Felite+ | `ACC-CDL-2C-CMECH-FEP` | `DOOR` | `VS-CDL-2C` | 19 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa chữ D; Khóa đa điểm; Khóa chữ P.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa chữ D | — | 121.360 ⚠ thiếu giá 1 mã | 3.464.874 | 3.464.874 |
| Khóa đa điểm | — | 324.300 | 1.958.756 | 2.591.792 |
| Khóa chữ P | — | 1.149.000 | 0 | 0 |

**`ACC-CDL-2C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `n_a_dls10hs` | `DLS10HS` ⚠ | 2 | Loại khóa | Khóa chữ D | #N/A |
| 2 | `n_a_sds_1a` | `SDS-1A` | 2 | Loại khóa | Khóa chữ D | Miệng sập |
| 3 | `n_a_lczs3319` | `LCZS3319` | 2 | Loại khóa | Khóa đa điểm | Tay nắm đa điểm cửa sổ, KL, màu |
| 4 | `n_a_tyg01_1200` | `TYG01-1200` | 2 | Loại khóa | Khóa đa điểm | Thanh khóa đa điểm L1200mm |
| 5 | `n_a_u03c` | `U03C` | 4 | Loại khóa | Khóa đa điểm | Hãm khóa cửa đi trượt |
| 6 | `n_a_u03c_2` | `U03C` | 4 | Loại khóa | Khóa chữ P | Hãm khóa cửa đi trượt |
| 7 | `n_a_t_mls03_l_lcnh02` | `T-MLS03-L\LCNH02` | 2 | Loại khóa | Khóa chữ P | Tay nắm chữ D |
| 8 | `n_a_t_sgs14_i` | `T-SGS14/I` | 2 | Loại khóa | Khóa chữ P | Thân khóa đa điểm |
| 9 | `n_a_tyg05_1200` | `TYG05-1200` | 2 | Loại khóa | Khóa chữ P | Thanh chuyển động - 1200 |
| 10 | `n_a_t_kmb201` | `T-KMB201` | 2 | Loại khóa | Khóa chữ P | Miệng khóa |
| 11 | `n_a_til2828` | `TIL2828` | 2 | Loại khóa | Khóa chữ P | Lõi khóa 2 đầu chìa |
| 12 | `n_a_lsl_2001b` | `LSL-2001B` | 4 | — | — | Bánh xe đôi cửa lùa (90kg/2c) |

**`ACC-CDL-2C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `tay_nam_chu_d_mat_trong_l260mm_mau_12` | `E010106-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt trong L260mm, màu 12 |
| 2 | `tay_nam_chu_d_mat_ngoai_l260mm_mau_12` | `E010101-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt ngoài L260mm, màu 12 |
| 3 | `bo_vit_lap_tay_nam_chu_d` | `E110001` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp tay nắm chữ D |
| 4 | `khoa_1_cum_moc` | `E030017` | 1 | Loại khóa | Khóa chữ D | Khóa 1 Cụm Móc |
| 5 | `mieng_khoa_moc_e030016_e030017` | `E100018` | 2 | Loại khóa | Khóa chữ D | Miệng khóa móc ( E030016, E030017 ) |
| 6 | `loi_khoa_1_dau_chia_cua_lua_70mm_kem_op_` | `D130111` | 1 | Loại khóa | Khóa chữ D | Lõi khóa 1 đầu chìa, cửa lùa, 70mm (kèm ốp chụp) |
| 7 | `op_chup_loi_khoa_cua_lua_mau_12` | `E140001-12` | 1 | Loại khóa | Khóa chữ D | Ốp chụp lõi khóa cửa lùa, màu 12 |
| 8 | `bo_vit_lap_op_e140001` | `E110011` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp ốp E140001 |
| 9 | `banh_xe_doi_cua_di_lua_200kg_e050027` | `E050027` | 4 | Loại khóa | Khóa chữ D | Bánh xe đôi cửa đi lùa (200kg) |
| 10 | `dem_banh_xe_cua_di_lua` | `N21` | 4 | Loại khóa | Khóa chữ D | Đệm bánh xe cửa đi lùa |
| 11 | `tay_nam_cua_lua_da_diem_metro_mau_12` | `E010036-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm cửa lùa đa điểm, Metro, màu 12 |
| 12 | `chia_chuyen_dong_l27_5mm_e020012` | `E020012` | 1 | Loại khóa | Khóa chữ D | Chia Chuyển Động L27.5mm |
| 13 | `diem_khoa_bien_cua_di_lua_e090007` | `E090007` | 2 | Loại khóa | Khóa chữ D | Điểm khóa biên cửa đi lùa |
| 14 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016` | `E100016` | 2 | Loại khóa | Khóa chữ D | Vấu hãm thanh chuyển động cửa lùa |
| 15 | `banh_xe_doi_cua_di_lua_200kg_e050027_2` | `E050027` | 4 | Loại khóa | Khóa đa điểm | Bánh xe đôi cửa đi lùa (200kg) |
| 16 | `chia_chuyen_dong_l27_5mm_e020012_2` | `E020012` | 2 | Loại khóa | Khóa đa điểm | Chia Chuyển Động L27.5mm |
| 17 | `diem_khoa_bien_cua_di_lua_e090007_2` | `E090007` | 4 | Loại khóa | Khóa đa điểm | Điểm khóa biên cửa đi lùa |
| 18 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016_2` | `E100016` | 4 | Loại khóa | Khóa đa điểm | Vấu hãm thanh chuyển động cửa lùa |
| 19 | `metro_handle_silver_tay_da_diem_metro_ba` | `E010036-01` | 2 | Loại khóa | Khóa đa điểm | Metro Handle (Silver) / Tay đa điểm Metro (Bạc) |

**`ACC-CDL-2C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `tay_nam_chu_d_mat_trong_l260mm_mau_12` | `E010106-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt trong L260mm, màu 12 |
| 2 | `tay_nam_chu_d_mat_ngoai_l260mm_mau_12` | `E010101-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt ngoài L260mm, màu 12 |
| 3 | `bo_vit_lap_tay_nam_chu_d` | `E110001` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp tay nắm chữ D |
| 4 | `khoa_1_cum_moc` | `E030017` | 1 | Loại khóa | Khóa chữ D | Khóa 1 Cụm Móc |
| 5 | `mieng_khoa_moc_e030016_e030017` | `E100018` | 2 | Loại khóa | Khóa chữ D | Miệng khóa móc ( E030016, E030017 ) |
| 6 | `loi_khoa_1_dau_chia_cua_lua_70mm_kem_op_` | `D130111` | 1 | Loại khóa | Khóa chữ D | Lõi khóa 1 đầu chìa, cửa lùa, 70mm (kèm ốp chụp) |
| 7 | `op_chup_loi_khoa_cua_lua_mau_12` | `E140001-12` | 1 | Loại khóa | Khóa chữ D | Ốp chụp lõi khóa cửa lùa, màu 12 |
| 8 | `bo_vit_lap_op_e140001` | `E110011` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp ốp E140001 |
| 9 | `banh_xe_doi_cua_di_lua_200kg_e050027` | `E050027` | 4 | Loại khóa | Khóa chữ D | Bánh xe đôi cửa đi lùa (200kg) |
| 10 | `dem_banh_xe_cua_di_lua` | `N21` | 4 | Loại khóa | Khóa chữ D | Đệm bánh xe cửa đi lùa |
| 11 | `tay_nam_cua_lua_da_diem_metro_mau_12` | `E010036-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm cửa lùa đa điểm, Metro, màu 12 |
| 12 | `chia_chuyen_dong_l27_5mm` | `E020012` | 1 | Loại khóa | Khóa chữ D | Chia Chuyển Động L27.5mm |
| 13 | `diem_khoa_bien_cua_di_lua_e090007` | `E090007` | 2 | Loại khóa | Khóa chữ D | Điểm khóa biên cửa đi lùa |
| 14 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016` | `E100016` | 2 | Loại khóa | Khóa chữ D | Vấu hãm thanh chuyển động cửa lùa |
| 15 | `banh_xe_doi_cua_di_lua_200kg_e050027_2` | `E050027` | 4 | Loại khóa | Khóa đa điểm | Bánh xe đôi cửa đi lùa (200kg) |
| 16 | `diem_khoa_bien_cua_di_lua_e090007_2` | `E090007` | 4 | Loại khóa | Khóa đa điểm | Điểm khóa biên cửa đi lùa |
| 17 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016_2` | `E100016` | 4 | Loại khóa | Khóa đa điểm | Vấu hãm thanh chuyển động cửa lùa |
| 18 | `metro_handle_silver_tay_da_diem_metro_ba` | `E010036-01` | 2 | Loại khóa | Khóa đa điểm | Metro Handle (Silver) / Tay đa điểm Metro (Bạc) |
| 19 | `thanh_chuyen_dong_cua_di_lua` | `E030015` | 2 | Loại khóa | Khóa đa điểm | Thanh chuyển động cửa đi lùa |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D130111`, `E010101-12`, `E020012`, `E030017`, `E050022`, `E090007`, `E100016`, `E110001`, `E110011`, `E140001-12`, `N21` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D130111`, `E010101-12`, `E020012`, `E030017`, `E050022`, `E090007`, `E100016`, `E110001`, `E110011`, `E140001-12`, `N21` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

---

### 5.2 CDL-3C-3R — Cửa đi lùa 3 cánh - 3 ray

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDL-3C-3R-DRAHO` | `DOOR` | `VS-CDL-3C-3R` | 12 |
| Cmech · Felite | `ACC-CDL-3C-3R-CMECH-FE` | `DOOR` | `VS-CDL-3C-3R` | 19 |
| Cmech · Felite+ | `ACC-CDL-3C-3R-CMECH-FEP` | `DOOR` | `VS-CDL-3C-3R` | 19 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa chữ D; Khóa đa điểm; Khóa chữ P.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa chữ D | — | 177.840 ⚠ thiếu giá 1 mã | 3.955.224 | 3.955.224 |
| Khóa đa điểm | — | 380.780 | 2.425.586 | 3.058.622 |
| Khóa chữ P | — | 1.205.480 | 0 | 0 |

**`ACC-CDL-3C-3R-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `khoa_chu_d_co_chot_khoa_don_diem_mat_tro` | `DLS10HS` ⚠ | 2 | Loại khóa | Khóa chữ D | Khóa chủ D có chốt + khóa đơn điểm mặt trong + tay nắm phụ mặt … |
| 2 | `mieng_sap` | `SDS-1A` | 2 | Loại khóa | Khóa chữ D | Miệng sập |
| 3 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | 2 | Loại khóa | Khóa đa điểm | Tay nắm đa điểm cửa sổ, KL, màu |
| 4 | `thanh_khoa_da_diem_l1200mm` | `TYG01-1200` | 2 | Loại khóa | Khóa đa điểm | Thanh khóa đa điểm L1200mm |
| 5 | `ham_khoa_cua_di_truot_u03c` | `U03C` | 4 | Loại khóa | Khóa đa điểm | Hãm khóa cửa đi trượt |
| 6 | `ham_khoa_cua_di_truot_u03c_2` | `U03C` | 4 | Loại khóa | Khóa chữ P | Hãm khóa cửa đi trượt |
| 7 | `tay_nam_chu_d` | `T-MLS03-L\LCNH02` | 2 | Loại khóa | Khóa chữ P | Tay nắm chữ D |
| 8 | `than_khoa_da_diem` | `T-SGS14/I` | 2 | Loại khóa | Khóa chữ P | Thân khóa đa điểm |
| 9 | `thanh_chuyen_dong_1200` | `TYG05-1200` | 2 | Loại khóa | Khóa chữ P | Thanh chuyển động - 1200 |
| 10 | `mieng_khoa` | `T-KMB201` | 2 | Loại khóa | Khóa chữ P | Miệng khóa |
| 11 | `loi_khoa_2_dau_chia` | `TIL2828` | 2 | Loại khóa | Khóa chữ P | Lõi khóa 2 đầu chìa |
| 12 | `banh_xe_doi_cua_lua_90kg_2c` | `LSL-2001B` | 6 | — | — | Bánh xe đôi cửa lùa (90kg/2c) |

**`ACC-CDL-3C-3R-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `tay_nam_chu_d_mat_trong_l260mm_mau_12` | `E010106-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt trong L260mm, màu 12 |
| 2 | `tay_nam_chu_d_mat_ngoai_l260mm_mau_12` | `E010101-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt ngoài L260mm, màu 12 |
| 3 | `bo_vit_lap_tay_nam_chu_d` | `E110001` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp tay nắm chữ D |
| 4 | `khoa_1_cum_moc` | `E030017` | 1 | Loại khóa | Khóa chữ D | Khóa 1 Cụm Móc |
| 5 | `mieng_khoa_moc_e030016_e030017` | `E100018` | 2 | Loại khóa | Khóa chữ D | Miệng khóa móc ( E030016, E030017 ) |
| 6 | `loi_khoa_1_dau_chia_cua_lua_70mm_kem_op_` | `D130111` | 1 | Loại khóa | Khóa chữ D | Lõi khóa 1 đầu chìa, cửa lùa, 70mm (kèm ốp chụp) |
| 7 | `op_chup_loi_khoa_cua_lua_mau_12` | `E140001-12` | 1 | Loại khóa | Khóa chữ D | Ốp chụp lõi khóa cửa lùa, màu 12 |
| 8 | `bo_vit_lap_op_e140001` | `E110011` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp ốp E140001 |
| 9 | `banh_xe_doi_cua_di_lua_200kg_e050027` | `E050027` | 6 | Loại khóa | Khóa chữ D | Bánh xe đôi cửa đi lùa (200kg) |
| 10 | `dem_banh_xe_cua_di_lua` | `N21` | 6 | Loại khóa | Khóa chữ D | Đệm bánh xe cửa đi lùa |
| 11 | `tay_nam_cua_lua_da_diem_metro_mau_12` | `E010036-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm cửa lùa đa điểm, Metro, màu 12 |
| 12 | `chia_chuyen_dong_l27_5mm_e020012` | `E020012` | 1 | Loại khóa | Khóa chữ D | Chia Chuyển Động L27.5mm |
| 13 | `diem_khoa_bien_cua_di_lua_e090007` | `E090007` | 2 | Loại khóa | Khóa chữ D | Điểm khóa biên cửa đi lùa |
| 14 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016` | `E100016` | 2 | Loại khóa | Khóa chữ D | Vấu hãm thanh chuyển động cửa lùa |
| 15 | `banh_xe_doi_cua_di_lua_200kg_e050027_2` | `E050027` | 6 | Loại khóa | Khóa đa điểm | Bánh xe đôi cửa đi lùa (200kg) |
| 16 | `chia_chuyen_dong_l27_5mm_e020012_2` | `E020012` | 2 | Loại khóa | Khóa đa điểm | Chia Chuyển Động L27.5mm |
| 17 | `diem_khoa_bien_cua_di_lua_e090007_2` | `E090007` | 4 | Loại khóa | Khóa đa điểm | Điểm khóa biên cửa đi lùa |
| 18 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016_2` | `E100016` | 4 | Loại khóa | Khóa đa điểm | Vấu hãm thanh chuyển động cửa lùa |
| 19 | `metro_handle_silver_tay_da_diem_metro_ba` | `E010036-01` | 2 | Loại khóa | Khóa đa điểm | Metro Handle (Silver) / Tay đa điểm Metro (Bạc) |

**`ACC-CDL-3C-3R-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `tay_nam_chu_d_mat_trong_l260mm_mau_12` | `E010106-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt trong L260mm, màu 12 |
| 2 | `tay_nam_chu_d_mat_ngoai_l260mm_mau_12` | `E010101-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt ngoài L260mm, màu 12 |
| 3 | `bo_vit_lap_tay_nam_chu_d` | `E110001` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp tay nắm chữ D |
| 4 | `khoa_1_cum_moc` | `E030017` | 1 | Loại khóa | Khóa chữ D | Khóa 1 Cụm Móc |
| 5 | `mieng_khoa_moc_e030016_e030017` | `E100018` | 2 | Loại khóa | Khóa chữ D | Miệng khóa móc ( E030016, E030017 ) |
| 6 | `loi_khoa_1_dau_chia_cua_lua_70mm_kem_op_` | `D130111` | 1 | Loại khóa | Khóa chữ D | Lõi khóa 1 đầu chìa, cửa lùa, 70mm (kèm ốp chụp) |
| 7 | `op_chup_loi_khoa_cua_lua_mau_12` | `E140001-12` | 1 | Loại khóa | Khóa chữ D | Ốp chụp lõi khóa cửa lùa, màu 12 |
| 8 | `bo_vit_lap_op_e140001` | `E110011` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp ốp E140001 |
| 9 | `banh_xe_doi_cua_di_lua_200kg_e050027` | `E050027` | 6 | Loại khóa | Khóa chữ D | Bánh xe đôi cửa đi lùa (200kg) |
| 10 | `dem_banh_xe_cua_di_lua` | `N21` | 6 | Loại khóa | Khóa chữ D | Đệm bánh xe cửa đi lùa |
| 11 | `tay_nam_cua_lua_da_diem_metro_mau_12` | `E010036-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm cửa lùa đa điểm, Metro, màu 12 |
| 12 | `chia_chuyen_dong_l27_5mm` | `E020012` | 1 | Loại khóa | Khóa chữ D | Chia Chuyển Động L27.5mm |
| 13 | `diem_khoa_bien_cua_di_lua_e090007` | `E090007` | 2 | Loại khóa | Khóa chữ D | Điểm khóa biên cửa đi lùa |
| 14 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016` | `E100016` | 2 | Loại khóa | Khóa chữ D | Vấu hãm thanh chuyển động cửa lùa |
| 15 | `banh_xe_doi_cua_di_lua_200kg_e050027_2` | `E050027` | 6 | Loại khóa | Khóa đa điểm | Bánh xe đôi cửa đi lùa (200kg) |
| 16 | `diem_khoa_bien_cua_di_lua_e090007_2` | `E090007` | 4 | Loại khóa | Khóa đa điểm | Điểm khóa biên cửa đi lùa |
| 17 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016_2` | `E100016` | 4 | Loại khóa | Khóa đa điểm | Vấu hãm thanh chuyển động cửa lùa |
| 18 | `metro_handle_silver_tay_da_diem_metro_ba` | `E010036-01` | 2 | Loại khóa | Khóa đa điểm | Metro Handle (Silver) / Tay đa điểm Metro (Bạc) |
| 19 | `thanh_chuyen_dong_cua_di_lua` | `E030015` | 2 | Loại khóa | Khóa đa điểm | Thanh chuyển động cửa đi lùa |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D130111`, `E010101-12`, `E020012`, `E030017`, `E050022`, `E090007`, `E100016`, `E110001`, `E110011`, `E140001-12`, `N21` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D130111`, `E010101-12`, `E020012`, `E030017`, `E050022`, `E090007`, `E100016`, `E110001`, `E110011`, `E140001-12`, `N21` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

---

### 5.3 CDL-3C-2R — Cửa đi lùa 3 cánh - 2 ray

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDL-3C-2R-DRAHO` | `DOOR` | `VS-CDL-3C-2R` | 12 |
| Cmech · Felite | `ACC-CDL-3C-2R-CMECH-FE` | `DOOR` | `VS-CDL-3C-2R` | 19 |
| Cmech · Felite+ | `ACC-CDL-3C-2R-CMECH-FEP` | `DOOR` | `VS-CDL-3C-2R` | 19 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa chữ D; Khóa đa điểm; Khóa chữ P.
- **Nội dung trùng hệt `CDL-3C-3R`** (cùng mã vật tư, số lượng, lựa chọn ở cả các hãng). Bảng dòng xem mục CDL-3C-3R; chỉ khác `set_code`. Nếu sản phẩm này có phụ kiện riêng (ví dụ số cánh khác) thì Excel chưa được cập nhật — cần xác nhận.

---

### 5.4 CDL-4C — Cửa đi lùa/trượt 4 cánh 

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDL-4C-DRAHO` | `DOOR` | `VS-CDL-4C` | 12 |
| Cmech · Felite | `ACC-CDL-4C-CMECH-FE` | `DOOR` | `VS-CDL-4C` | 19 |
| Cmech · Felite+ | `ACC-CDL-4C-CMECH-FEP` | `DOOR` | `VS-CDL-4C` | 19 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa chữ D; Khóa đa điểm; Khóa chữ P.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa chữ D | — | 234.320 ⚠ thiếu giá 1 mã | 4.422.054 | 4.422.054 |
| Khóa đa điểm | — | 542.930 | 3.404.964 | 4.354.518 |
| Khóa chữ P | — | 1.779.980 | 0 | 0 |

**`ACC-CDL-4C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `khoa_chu_d_co_chot_khoa_don_diem_mat_tro` | `DLS10HS` ⚠ | 2 | Loại khóa | Khóa chữ D | Khóa chủ D có chốt + khóa đơn điểm mặt trong + tay nắm phụ mặt … |
| 2 | `mieng_sap` | `SDS-1A` | 2 | Loại khóa | Khóa chữ D | Miệng sập |
| 3 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | 3 | Loại khóa | Khóa đa điểm | Tay nắm đa điểm cửa sổ, KL, màu |
| 4 | `thanh_khoa_da_diem_l1200mm` | `TYG01-1200` | 3 | Loại khóa | Khóa đa điểm | Thanh khóa đa điểm L1200mm |
| 5 | `ham_khoa_cua_di_truot_u03c` | `U03C` | 6 | Loại khóa | Khóa đa điểm | Hãm khóa cửa đi trượt |
| 6 | `ham_khoa_cua_di_truot_u03c_2` | `U03C` | 6 | Loại khóa | Khóa chữ P | Hãm khóa cửa đi trượt |
| 7 | `tay_nam_chu_d` | `T-MLS03-L\LCNH02` | 3 | Loại khóa | Khóa chữ P | Tay nắm chữ D |
| 8 | `than_khoa_da_diem` | `T-SGS14/I` | 3 | Loại khóa | Khóa chữ P | Thân khóa đa điểm |
| 9 | `thanh_chuyen_dong_1200` | `TYG05-1200` | 3 | Loại khóa | Khóa chữ P | Thanh chuyển động - 1200 |
| 10 | `mieng_khoa` | `T-KMB201` | 3 | Loại khóa | Khóa chữ P | Miệng khóa |
| 11 | `loi_khoa_2_dau_chia` | `TIL2828` | 3 | Loại khóa | Khóa chữ P | Lõi khóa 2 đầu chìa |
| 12 | `banh_xe_doi_cua_lua_90kg_2c` | `LSL-2001B` | 8 | — | — | Bánh xe đôi cửa lùa (90kg/2c) |

**`ACC-CDL-4C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `tay_nam_chu_d_mat_trong_l260mm_mau_12` | `E010106-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt trong L260mm, màu 12 |
| 2 | `tay_nam_chu_d_mat_ngoai_l260mm_mau_12` | `E010101-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt ngoài L260mm, màu 12 |
| 3 | `bo_vit_lap_tay_nam_chu_d` | `E110001` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp tay nắm chữ D |
| 4 | `khoa_1_cum_moc` | `E030017` | 1 | Loại khóa | Khóa chữ D | Khóa 1 Cụm Móc |
| 5 | `mieng_khoa_moc_e030016_e030017` | `E100018` | 2 | Loại khóa | Khóa chữ D | Miệng khóa móc ( E030016, E030017 ) |
| 6 | `loi_khoa_1_dau_chia_cua_lua_70mm_kem_op_` | `D130111` | 1 | Loại khóa | Khóa chữ D | Lõi khóa 1 đầu chìa, cửa lùa, 70mm (kèm ốp chụp) |
| 7 | `op_chup_loi_khoa_cua_lua_mau_12` | `E140001-12` | 1 | Loại khóa | Khóa chữ D | Ốp chụp lõi khóa cửa lùa, màu 12 |
| 8 | `bo_vit_lap_op_e140001` | `E110011` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp ốp E140001 |
| 9 | `banh_xe_doi_cua_di_lua_200kg_e050027` | `E050027` | 8 | Loại khóa | Khóa chữ D | Bánh xe đôi cửa đi lùa (200kg) |
| 10 | `dem_banh_xe_cua_di_lua` | `N21` | 6 | Loại khóa | Khóa chữ D | Đệm bánh xe cửa đi lùa |
| 11 | `tay_nam_cua_lua_da_diem_metro_mau_12` | `E010036-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm cửa lùa đa điểm, Metro, màu 12 |
| 12 | `chia_chuyen_dong_l27_5mm_e020012` | `E020012` | 1 | Loại khóa | Khóa chữ D | Chia Chuyển Động L27.5mm |
| 13 | `diem_khoa_bien_cua_di_lua_e090007` | `E090007` | 2 | Loại khóa | Khóa chữ D | Điểm khóa biên cửa đi lùa |
| 14 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016` | `E100016` | 2 | Loại khóa | Khóa chữ D | Vấu hãm thanh chuyển động cửa lùa |
| 15 | `banh_xe_doi_cua_di_lua_200kg_e050027_2` | `E050027` | 8 | Loại khóa | Khóa đa điểm | Bánh xe đôi cửa đi lùa (200kg) |
| 16 | `chia_chuyen_dong_l27_5mm_e020012_2` | `E020012` | 3 | Loại khóa | Khóa đa điểm | Chia Chuyển Động L27.5mm |
| 17 | `diem_khoa_bien_cua_di_lua_e090007_2` | `E090007` | 6 | Loại khóa | Khóa đa điểm | Điểm khóa biên cửa đi lùa |
| 18 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016_2` | `E100016` | 6 | Loại khóa | Khóa đa điểm | Vấu hãm thanh chuyển động cửa lùa |
| 19 | `metro_handle_silver_tay_da_diem_metro_ba` | `E010036-01` | 3 | Loại khóa | Khóa đa điểm | Metro Handle (Silver) / Tay đa điểm Metro (Bạc) |

**`ACC-CDL-4C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `tay_nam_chu_d_mat_trong_l260mm_mau_12` | `E010106-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt trong L260mm, màu 12 |
| 2 | `tay_nam_chu_d_mat_ngoai_l260mm_mau_12` | `E010101-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm chữ D mặt ngoài L260mm, màu 12 |
| 3 | `bo_vit_lap_tay_nam_chu_d` | `E110001` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp tay nắm chữ D |
| 4 | `khoa_1_cum_moc` | `E030017` | 1 | Loại khóa | Khóa chữ D | Khóa 1 Cụm Móc |
| 5 | `mieng_khoa_moc_e030016_e030017` | `E100018` | 2 | Loại khóa | Khóa chữ D | Miệng khóa móc ( E030016, E030017 ) |
| 6 | `loi_khoa_1_dau_chia_cua_lua_70mm_kem_op_` | `D130111` | 1 | Loại khóa | Khóa chữ D | Lõi khóa 1 đầu chìa, cửa lùa, 70mm (kèm ốp chụp) |
| 7 | `op_chup_loi_khoa_cua_lua_mau_12` | `E140001-12` | 1 | Loại khóa | Khóa chữ D | Ốp chụp lõi khóa cửa lùa, màu 12 |
| 8 | `bo_vit_lap_op_e140001` | `E110011` | 1 | Loại khóa | Khóa chữ D | Bộ vít lắp ốp E140001 |
| 9 | `banh_xe_doi_cua_di_lua_200kg_e050027` | `E050027` | 8 | Loại khóa | Khóa chữ D | Bánh xe đôi cửa đi lùa (200kg) |
| 10 | `dem_banh_xe_cua_di_lua` | `N21` | 6 | Loại khóa | Khóa chữ D | Đệm bánh xe cửa đi lùa |
| 11 | `tay_nam_cua_lua_da_diem_metro_mau_12` | `E010036-12` | 1 | Loại khóa | Khóa chữ D | Tay nắm cửa lùa đa điểm, Metro, màu 12 |
| 12 | `chia_chuyen_dong_l27_5mm` | `E020012` | 1 | Loại khóa | Khóa chữ D | Chia Chuyển Động L27.5mm |
| 13 | `diem_khoa_bien_cua_di_lua_e090007` | `E090007` | 2 | Loại khóa | Khóa chữ D | Điểm khóa biên cửa đi lùa |
| 14 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016` | `E100016` | 2 | Loại khóa | Khóa chữ D | Vấu hãm thanh chuyển động cửa lùa |
| 15 | `banh_xe_doi_cua_di_lua_200kg_e050027_2` | `E050027` | 8 | Loại khóa | Khóa đa điểm | Bánh xe đôi cửa đi lùa (200kg) |
| 16 | `diem_khoa_bien_cua_di_lua_e090007_2` | `E090007` | 6 | Loại khóa | Khóa đa điểm | Điểm khóa biên cửa đi lùa |
| 17 | `vau_ham_thanh_chuyen_dong_cua_lua_e100016_2` | `E100016` | 6 | Loại khóa | Khóa đa điểm | Vấu hãm thanh chuyển động cửa lùa |
| 18 | `metro_handle_silver_tay_da_diem_metro_ba` | `E010036-01` | 3 | Loại khóa | Khóa đa điểm | Metro Handle (Silver) / Tay đa điểm Metro (Bạc) |
| 19 | `thanh_chuyen_dong_cua_di_lua` | `E030015` | 3 | Loại khóa | Khóa đa điểm | Thanh chuyển động cửa đi lùa |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D130111`, `E010101-12`, `E020012`, `E030017`, `E050022`, `E090007`, `E100016`, `E110001`, `E110011`, `E140001-12`, `N21` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `D130111`, `E010101-12`, `E020012`, `E030017`, `E050022`, `E090007`, `E100016`, `E110001`, `E110011`, `E140001-12`, `N21` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

---

## 6. Cửa sổ lùa (CSL)

### 6.1 CSL-2C — Cửa sổ lùa 2 cánh  (Hệ lùa XF55)

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CSL-2C-DRAHO` | `WINDOW` | `VS-CSL-2C` | 5 |
| Cmech · Felite | `ACC-CSL-2C-CMECH-FE` | `WINDOW` | `VS-CSL-2C` | 4 |
| Cmech · Felite+ | `ACC-CSL-2C-CMECH-FEP` | `WINDOW` | `VS-CSL-2C` | 4 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa tự động sập; Khóa sò.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa tự động sập | — | 111.340 | 614.964 | 614.964 |
| Khóa sò | — | 62.430 | 0 | 0 |

**`ACC-CSL-2C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `chot_sap_tu_dong` | `TLS12K` | 2 | Loại khóa | Khóa tự động sập | Chốt sập tự động |
| 2 | `mieng_sap_sds_1a` | `SDS-1A` | 2 | Loại khóa | Khóa tự động sập | Miệng sập |
| 3 | `khoa_so` | `Y06A/II` | 1 | Loại khóa | Khóa sò | Khóa sò |
| 4 | `mieng_sap_y05_18a` | `Y05-18A` | 1 | Loại khóa | Khóa sò | Miệng sập |
| 5 | `banh_xe_don` | `CL50G33K24` | 4 | — | — | Bánh xe đơn |

**`ACC-CSL-2C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `banh_xe_doi_cua_so_lua_120kg` | `E050025` | 4 | Loại khóa | Khóa tự động sập | Bánh xe đôi cửa sổ lùa (120kg) |
| 2 | `khoa_am_don_diem_cua_so_lua_mau_12` | `E010030-12` | 2 | Loại khóa | Khóa tự động sập | Khóa âm đơn điểm cửa sổ lùa, màu 12 |
| 3 | `luoi_ga_khoa_am_don_diem_cua_so_lua` | `P110003` | 2 | Loại khóa | Khóa tự động sập | Lưỡi gà khóa âm đơn điểm cửa sổ lùa |
| 4 | `ham_khoa_am_don_diem_cua_so_lua` | `P100007` | 2 | Loại khóa | Khóa tự động sập | Hãm khóa âm đơn điểm cửa sổ lùa. |

**`ACC-CSL-2C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `banh_xe_doi_cua_so_lua_120kg` | `E050025` | 4 | Loại khóa | Khóa tự động sập | Bánh xe đôi cửa sổ lùa (120kg) |
| 2 | `khoa_am_don_diem_cua_so_lua_mau_12` | `E010030-12` | 2 | Loại khóa | Khóa tự động sập | Khóa âm đơn điểm cửa sổ lùa, màu 12 |
| 3 | `luoi_ga_khoa_am_don_diem_cua_so_lua` | `P110003` | 2 | Loại khóa | Khóa tự động sập | Lưỡi gà khóa âm đơn điểm cửa sổ lùa |
| 4 | `ham_khoa_am_don_diem_cua_so_lua` | `P100007` | 2 | Loại khóa | Khóa tự động sập | Hãm khóa âm đơn điểm cửa sổ lùa. |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `P110003` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `P110003` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

---

### 6.2 CSL-3C — Cửa sổ lùa 3 cánh  (Hệ lùa XF55)

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CSL-3C-DRAHO` | `WINDOW` | `VS-CSL-3C` | 9 |
| Cmech · Felite | `ACC-CSL-3C-CMECH-FE` | `WINDOW` | `VS-CSL-3C` | 4 |
| Cmech · Felite+ | `ACC-CSL-3C-CMECH-FEP` | `WINDOW` | `VS-CSL-3C` | 4 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa tự động sập; Khóa chữ D; Khóa sò.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa tự động sập | — | 131.900 | 790.844 | 790.844 |
| Khóa chữ D | — | 151.950 | 0 | 0 |
| Khóa sò | — | 104.300 | 0 | 0 |

**`ACC-CSL-3C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `banh_xe_don_cl50g33k24` | `CL50G33K24` | 6 | Loại khóa | Khóa tự động sập | Bánh xe đơn |
| 2 | `chot_sap_tu_dong` | `TLS12K` | 2 | Loại khóa | Khóa tự động sập | Chốt sập tự động |
| 3 | `mieng_sap_sds_1a` | `SDS-1A` | 2 | Loại khóa | Khóa tự động sập | Miệng sập |
| 4 | `banh_xe_don_cl50g33k24_2` | `CL50G33K24` | 4 | Loại khóa | Khóa chữ D | Bánh xe đơn |
| 5 | `khoa_so_y06a_ii` | `Y06A/II` | 5 | Loại khóa | Khóa chữ D | Khóa sò |
| 6 | `mieng_sap_y05_18a` | `Y05-18A` | 6 | Loại khóa | Khóa chữ D | Miệng sập |
| 7 | `banh_xe_don_cl50g33k24_3` | `CL50G33K24` | 6 | Loại khóa | Khóa sò | Bánh xe đơn |
| 8 | `khoa_so_y06a_ii_2` | `Y06A/II` | 2 | Loại khóa | Khóa sò | Khóa sò |
| 9 | `mieng_sap_y05_18a_2` | `Y05-18A` | 2 | Loại khóa | Khóa sò | Miệng sập |

**`ACC-CSL-3C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `banh_xe_doi_cua_so_lua_120kg` | `E050025` | 6 | Loại khóa | Khóa tự động sập | Bánh xe đôi cửa sổ lùa (120kg) |
| 2 | `khoa_am_don_diem_cua_so_lua_mau_12` | `E010030-12` | 2 | Loại khóa | Khóa tự động sập | Khóa âm đơn điểm cửa sổ lùa, màu 12 |
| 3 | `luoi_ga_khoa_am_don_diem_cua_so_lua` | `P110003` | 2 | Loại khóa | Khóa tự động sập | Lưỡi gà khóa âm đơn điểm cửa sổ lùa |
| 4 | `ham_khoa_am_don_diem_cua_so_lua` | `P100007` | 2 | Loại khóa | Khóa tự động sập | Hãm khóa âm đơn điểm cửa sổ lùa. |

**`ACC-CSL-3C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `banh_xe_doi_cua_so_lua_120kg` | `E050025` | 6 | Loại khóa | Khóa tự động sập | Bánh xe đôi cửa sổ lùa (120kg) |
| 2 | `khoa_am_don_diem_cua_so_lua_mau_12` | `E010030-12` | 2 | Loại khóa | Khóa tự động sập | Khóa âm đơn điểm cửa sổ lùa, màu 12 |
| 3 | `luoi_ga_khoa_am_don_diem_cua_so_lua` | `P110003` | 2 | Loại khóa | Khóa tự động sập | Lưỡi gà khóa âm đơn điểm cửa sổ lùa |
| 4 | `ham_khoa_am_don_diem_cua_so_lua` | `P100007` | 2 | Loại khóa | Khóa tự động sập | Hãm khóa âm đơn điểm cửa sổ lùa. |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `P110003` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `P110003` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

---

### 6.3 CSL-4C — Cửa sổ lùa 4 cánh (Hệ lùa XF55)

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CSL-4C-DRAHO` | `WINDOW` | `VS-CSL-4C` | 5 |
| Cmech · Felite | `ACC-CSL-4C-CMECH-FE` | `WINDOW` | `VS-CSL-4C` | 4 |
| Cmech · Felite+ | `ACC-CSL-4C-CMECH-FEP` | `WINDOW` | `VS-CSL-4C` | 4 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa tự động sập; Khóa sò.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho | Cmech · Felite | Cmech · Felite+ |
|---|---|---|---|---|
| Khóa tự động sập | — | 187.570 | 1.098.326 | 1.098.326 |
| Khóa sò | — | 124.860 | 0 | 0 |

**`ACC-CSL-4C-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `chot_sap_tu_dong` | `TLS12K` | 3 | Loại khóa | Khóa tự động sập | Chốt sập tự động |
| 2 | `mieng_sap_sds_1a` | `SDS-1A` | 3 | Loại khóa | Khóa tự động sập | Miệng sập |
| 3 | `khoa_so` | `Y06A/II` | 2 | Loại khóa | Khóa sò | Khóa sò |
| 4 | `mieng_sap_y05_18a` | `Y05-18A` | 2 | Loại khóa | Khóa sò | Miệng sập |
| 5 | `banh_xe_don` | `CL50G33K24` | 8 | — | — | Bánh xe đơn |

**`ACC-CSL-4C-CMECH-FE`** — Cmech · Felite

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `banh_xe_doi_cua_so_lua_120kg` | `E050025` | 8 | Loại khóa | Khóa tự động sập | Bánh xe đôi cửa sổ lùa (120kg) |
| 2 | `khoa_am_don_diem_cua_so_lua_mau_12` | `E010030-12` | 3 | Loại khóa | Khóa tự động sập | Khóa âm đơn điểm cửa sổ lùa, màu 12 |
| 3 | `luoi_ga_khoa_am_don_diem_cua_so_lua` | `P110003` | 3 | Loại khóa | Khóa tự động sập | Lưỡi gà khóa âm đơn điểm cửa sổ lùa |
| 4 | `ham_khoa_am_don_diem_cua_so_lua` | `P100007` | 3 | Loại khóa | Khóa tự động sập | Hãm khóa âm đơn điểm cửa sổ lùa. |

**`ACC-CSL-4C-CMECH-FEP`** — Cmech · Felite+

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `banh_xe_doi_cua_so_lua_120kg` | `E050025` | 8 | Loại khóa | Khóa tự động sập | Bánh xe đôi cửa sổ lùa (120kg) |
| 2 | `khoa_am_don_diem_cua_so_lua_mau_12` | `E010030-12` | 3 | Loại khóa | Khóa tự động sập | Khóa âm đơn điểm cửa sổ lùa, màu 12 |
| 3 | `luoi_ga_khoa_am_don_diem_cua_so_lua` | `P110003` | 3 | Loại khóa | Khóa tự động sập | Lưỡi gà khóa âm đơn điểm cửa sổ lùa |
| 4 | `ham_khoa_am_don_diem_cua_so_lua` | `P100007` | 3 | Loại khóa | Khóa tự động sập | Hãm khóa âm đơn điểm cửa sổ lùa. |

- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `P110003` (Cmech · Felite). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.
- Bộ Cmech có thêm mã **không có dòng tương ứng ở Draho**: `P110003` (Cmech · Felite+). Draho thiếu dòng hay không dùng phụ tùng này: cần xác nhận.

---

## 7. Sản phẩm một hãng cố định

Các sheet này ghi mã trực tiếp ở cột `B`, không có cột `P`/`Q`/`R`, nên chỉ có **một bộ cho một hãng** (hãng lấy theo nhà cung cấp của mã trong `Phu Kien`).

### 7.1 CDMQ-1C-NVS — Cửa đi mở quay 1 cánh nhà vệ sinh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CDMQ-1C-NVS-DRAHO` | `DOOR` | `VS-CDMQ-1C-NVS` | 5 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- Giá trị **Loại bản lề** hợp lệ: Bản lề Cối.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho |
|---|---|---|
| Khóa đơn điểm | Bản lề Cối | 533.490 |
| Khóa đa điểm | Bản lề Cối | 192.500 |

**`ACC-CDMQ-1C-NVS-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `than_khoa_don` | `MSC28/II` | 1 | Loại khóa | Khóa đơn điểm | Thân khóa cửa đi đơn điểm |
| 2 | `mieng_khoa` | `AMS26-9A` | 1 | Loại khóa | Khóa đơn điểm | Miệng khóa cửa đi 1 cánh |
| 3 | `loi_khoa` | `KIL3247/T` | 1 | Loại khóa | Khóa đơn điểm | Lõi khóa 1 đầu chìa, quay trong/ ngoài |
| 4 | `tay_nam` | `MZS20` | 1 | Loại khóa | Khóa đơn điểm | Tay nắm cửa đi |
| 5 | `ban_le_coi` | `T-MJ06` | 2 | Loại bản lề | Bản lề Cối | Bản lề cối cửa đi (100kg) |

<details><summary>Chuẩn hoá đã áp khi dựng bộ (1)</summary>

- [DRAHO] `T-MJ06` (Bản lề Cối): Excel chỉ có ở khối ['Khóa đơn điểm'], thiếu ở ['Khóa đa điểm'] → áp SL 2 cho mọi loại khóa

</details>

---

### 7.2 CDGT-2C — Cửa đi gấp trượt 2 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Cmech | `ACC-CDGT-2C-CMECH` | `DOOR` | `VS-CDGT-2C` | 10 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Cmech |
|---|---|---|
| Khóa đơn điểm | — | 5.699.119 |
| Khóa đa điểm | — | 5.699.119 |

**`ACC-CDGT-2C-CMECH`** — Cmech

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `weight_bearing_roller_silver_banh_xe_duo` | `G050001-01` | 1 | — | — | Weight bearing roller (Silver) / Bánh xe dưới chịu lực (Bạc) |
| 2 | `guide_roller_silver_banh_xe_tren_dan_huo` | `G050002-01` | 1 | — | — | Guide Roller (Silver) / Bánh xe trên dẫn hướng (Bạc) |
| 3 | `adjustable_hinge_silver_ban_le_treo_canh` | `G040001-01` | 6 | — | — | Adjustable hinge (Silver) / Bản lề treo cánh có thể điều chỉnh … |
| 4 | `fixed_hinge_with_handle_silver_ban_le_tr` | `G040002-01` | 1 | — | — | Fixed Hinge with Handle (Silver) / Bản lề treo cánh không điều … |
| 5 | `fly_screen_handle_silver_tay_xoay_hop_so` | `A010004-01` | 1 | — | — | Fly Screen Handle (Silver) / Tay Xoay Hộp Số (Bạc) |
| 6 | `bo_vit_truc_tay_nam_berlin_l62_5mm` | `A110184` | 1 | — | — | Bộ vít + trục tay nắm Berlin, L62.5mm |
| 7 | `than_khoa_canh_phu_cua_gap_truot` | `G020001` | 1 | — | — | Thân khóa cánh phụ cửa gấp trượt |
| 8 | `dau_chot_canh_phu_cua_gap_truot` | `G070001` | 2 | — | — | Đầu chốt cánh phụ cửa gấp trượt |
| 9 | `thanh_ren_chot_canh_phu_cua_gap_truot` | `G020005` | 2 | — | — | Thanh ren chốt cánh phụ cửa gấp trượt |
| 10 | `bo_hit_canh_cua_di_gap_truot` | `G080002` | 2 | — | — | Bộ hít cánh cửa đi gấp trượt |

---

### 7.3 CDGT-4C — Cửa đi gấp trượt 4 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Cmech | `ACC-CDGT-4C-CMECH` | `DOOR` | `VS-CDGT-4C` | 10 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- **Nội dung trùng hệt `CDGT-2C`** (cùng mã vật tư, số lượng, lựa chọn ở cả các hãng). Bảng dòng xem mục CDGT-2C; chỉ khác `set_code`. Nếu sản phẩm này có phụ kiện riêng (ví dụ số cánh khác) thì Excel chưa được cập nhật — cần xác nhận.

---

### 7.4 CDGT-5C — Cửa đi gấp trượt 5 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Cmech | `ACC-CDGT-5C-CMECH` | `DOOR` | `VS-CDGT-5C` | 10 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- **Nội dung trùng hệt `CDGT-2C`** (cùng mã vật tư, số lượng, lựa chọn ở cả các hãng). Bảng dòng xem mục CDGT-2C; chỉ khác `set_code`. Nếu sản phẩm này có phụ kiện riêng (ví dụ số cánh khác) thì Excel chưa được cập nhật — cần xác nhận.

---

### 7.5 CDGT-9C — Cửa đi gấp trượt 9 cánh

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Cmech | `ACC-CDGT-9C-CMECH` | `DOOR` | `VS-CDGT-9C` | 10 |

- Giá trị **Loại khóa** hợp lệ cho sản phẩm này: Khóa đơn điểm; Khóa đa điểm.
- **Nội dung trùng hệt `CDGT-2C`** (cùng mã vật tư, số lượng, lựa chọn ở cả các hãng). Bảng dòng xem mục CDGT-2C; chỉ khác `set_code`. Nếu sản phẩm này có phụ kiện riêng (ví dụ số cánh khác) thì Excel chưa được cập nhật — cần xác nhận.

---

### 7.6 CW-CS — Hệ cửa sổ trên vách dựng

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Draho | `ACC-CW-CS-DRAHO` | `WINDOW` | `VS-CW-CS` | 9 |

- Giá trị **Loại bản lề** hợp lệ: Chữ A; Bản lề Cối.

**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Draho |
|---|---|---|
| — | Chữ A | 308.020 |
| — | Bản lề Cối | 261.640 |

**`ACC-CW-CS-DRAHO`** — Draho

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `ban_le_a` | `FJ600A-16` | 2 | Loại bản lề | Chữ A | Bản lề A |
| 2 | `ban_le_coi_cua_so_mau` | `CJ6` | 2 | Loại bản lề | Bản lề Cối | Bản lề cối cửa sổ, màu |
| 3 | `han_vi_chong_sao_12_ben_trai` | `SC320-12L` | 1 | — | — | Hạn vị chống sao 12", bên trái |
| 4 | `han_vi_chong_sao_12_ben_phai` | `SC320-12R` | 1 | — | — | Hạn vị chống sao 12", bên phải |
| 5 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | 1 | — | — | Tay nắm đa điểm cửa sổ, KL, màu |
| 6 | `dem_chong_xe_mau_den` | `1630FJS-16` | 4 | — | — | Đệm chống xệ, màu đen |
| 7 | `diem_khoa_bien` | `N40` | 2 | — | — | Điểm khóa biên |
| 8 | `vau_ham` | `SK37` | 2 | — | — | Vấu hãm cửa 1 cánh |
| 9 | `bo_chuyen_dong` | `ZCD75` | 1 | — | — | Bộ chuyển động |

---

### 7.7 CTL-ADG-2CN — Cửa thủy lực 2 cánh nhỏ ADG

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Kinlong | `ACC-CTL-ADG-2CN-KINLONG` | `DOOR` | `VS-CTL-ADG-2CN` | 6 |


**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Kinlong |
|---|---|---|
| — | — | 2.812.190 |

**`ACC-CTL-ADG-2CN-KINLONG`** — Kinlong

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `ban_le_san_130kg` | `HD205` | 2 | — | — | Bản lề sàn - 130kg |
| 2 | `tay_nam_inox` | `KLS10208 (10-52mm)` | 2 | — | — | Tay nắm inox |
| 3 | `coi_duoi` | `DY05` | 2 | — | — | Cối dưới |
| 4 | `coi_tren` | `DX03` | 2 | — | — | Cối trên |
| 5 | `chot_dinh` | `BDP30001` | 2 | — | — | Chốt đỉnh |
| 6 | `khoa_san` | `KMS52030` | 2 | — | — | Khóa sàn |

---

### 7.8 LC-TD-01 — Lan can trụ dài mẫu - 01

| Hãng | Mã bộ phụ kiện (`set_code`) | Loại SP | Bộ biến | Số dòng |
|------|------------------------------|---------|---------|-------:|
| Kinlong | `ACC-LC-TD-01-KINLONG` | `RAILING` | `VS-LC-TD-01` | 2 |


**Tổng tiền phụ kiện / 1 bộ** (đơn giá `Phu Kien`, chưa gồm hao phí `HH_PK` 10 %):

| Loại khóa | Loại bản lề | Kinlong |
|---|---|---|
| — | — | 3.500.000 |

**`ACC-LC-TD-01-KINLONG`** — Kinlong

| # | Slug | Mã vật tư | SL/bộ | Nhóm lựa chọn | Lựa chọn | Tên vật tư (sheet Phu Kien) |
|---|------|-----------|------:|---------------|----------|-----------------------------|
| 1 | `lan_can_tru_dai_950mm_vat_lieu_inox_304__roy121_c9` | `ROY121_C950` | 4 | — | — | Lan can trụ dài 950mm, Vật liệu Inox 304 Xước mờ - 2 bên |
| 2 | `lan_can_tru_dai_950mm_vat_lieu_inox_304__roy121sl_` | `ROY121SL_C950` | 2 | — | — | Lan can trụ dài 950mm, Vật liệu Inox 304 Xước mờ - 1 bên |

---

## 8. Sản phẩm không có bộ phụ kiện hãng

Khối PHỤ KIỆN của các sheet sau trống hoặc không có dòng phụ kiện: `VKCD`, `VKCD-R1.2`, `LOUVER-E192`, `LOUVER-E192-D`, `LOUVER-E192-S`, `FIX-CTL-ADG`, `STICK-HDM65`, `SEMI-HDM65`, `SEMI-XF65`, `STICK-XF65`, `STICK-HD60-150`, `LAM-66-450`. Chưa tạo bộ; nếu các sản phẩm này cần phụ kiện (louver, vách dựng, lam) thì Excel chưa có dữ liệu để dựng.

---

## 9. Việc cần xác nhận trước khi tạo bộ

1. **Tên hãng**: cột `P` là mã Draho nhưng Excel gọi là "Kinlong" (mục 1.1). Xác nhận tên bộ (`DRAHO`) và có cần bộ Kinlong riêng không.
2. **Bản lề thiếu hoặc lệch giữa các khối khóa trong Excel.** `LHD63-L` chỉ có ở khối đơn điểm của `CDMQ-2C/3C/4C`; bộ Cmech dùng chung mã `D040003-01` cho R và L nên số lượng bị lệch (6 so với 3). Nhóm cửa sổ cũng có dòng bản lề chỉ ở một khối. Bộ đã áp số lượng lớn nhất cho mọi loại khóa; sai thì sửa lại Excel hoặc bộ. Danh sách chi tiết nằm trong phần *Chuẩn hoá đã áp* của từng sản phẩm.
3. **`CSMQ-2C` (Draho)**: bản lề cối `CJ6` và hạn vị `FC410-10` là 4 ở khối đơn điểm nhưng 2 ở khối đa điểm; bộ lấy 4.
4. **Chữ A** có trong danh sách chọn của Excel nhưng cửa đi mở quay không có dòng nào cho Chữ A; chọn Chữ A ở cửa đi thì tiền bản lề bằng 0.
5. **Mã không có trong `Phu Kien` hoặc giá 0** (tổng tiền kiểm bị thiếu phần này):

| Mã | Hãng | Sản phẩm |
|----|------|----------|
| `A040133` | Cmech · Felite+ | CSMH-1C-LK, CSMQ-1C-LK, CSMH-1C, CSMQ-1C, CSMQ-2C |
| `A080004` | Cmech · Felite+ | CSMH-1C-LK, CSMH-1C |
| `D000068` | Cmech · Felite+ | CDMQ-1C, CDMQ-1C-4CKhoa, CDMQ-2C, CDMQ-3C, CDMQ-4C |
| `D000080-01` | Cmech · Felite+ | CDMQ-1C, CDMQ-1C-4CKhoa, CDMQ-2C, CDMQ-3C, CDMQ-4C |
| `D000086-01` | Cmech · Felite | CDMQ-1C, CDMQ-1C-4CKhoa, CDMQ-2C, CDMQ-3C, CDMQ-4C |
| `D010133-01` | Cmech · Felite, Cmech · Felite+ | CDMQ-1C, CDMQ-1C-4CKhoa, CDMQ-2C, CDMQ-3C, CDMQ-4C |
| `D030040` | Cmech · Felite+ | CDMQ-1C, CDMQ-1C-4CKhoa, CDMQ-2C, CDMQ-3C, CDMQ-4C |
| `D040018-01` | Cmech · Felite | CDMQ-2C, CDMQ-3C, CDMQ-4C |
| `D040019-01` | Cmech · Felite | CDMQ-3C, CDMQ-4C |
| `D040020-01` | Cmech · Felite | CDMQ-3C, CDMQ-4C |
| `D070007` | Cmech · Felite, Cmech · Felite+ | CDMQ-2C, CDMQ-3C, CDMQ-4C |
| `D140003-01` | Cmech · Felite | CDMQ-1C, CDMQ-1C-4CKhoa, CDMQ-2C, CDMQ-3C, CDMQ-4C |
| `DLS10HS` | Draho | CDL-2C, CDL-3C-3R, CDL-3C-2R, CDL-4C |

6. **Bộ Cmech có thêm mã không có ở Draho** (tay nắm phụ, đệm…): ghi ở từng sản phẩm; xác nhận Draho thiếu dòng hay không cần.
7. **Sheet trùng nội dung** (đánh dấu "Nội dung trùng hệt"): có thể là bản sao chưa cập nhật khi đổi số cánh; xác nhận.
8. **`CDMQ-1C-NVS`**: khối "Khóa đa điểm" trống nên bộ không có dòng nào cho khóa đa điểm.
9. **Hao phí**: Excel cộng thêm hao hụt phụ kiện 10 % (`HH_PK`, sheet `Setting`) ngoài số liệu bộ; không đưa vào bộ phụ kiện.

---

## 10. Thứ tự tạo và phần code còn thiếu

1. `AL Variable Library`: tạo `loai_khoa`, `loai_ban_le` (Select, danh sách ở mục 1.3), thêm vào từng `AL Variable Set` (`VS-…`).
2. `AL Product Type`: tạo `WINDOW`, `RAILING` nếu dùng.
3. `Item` và `Item Price`: cho từng mã vật tư (mục 1.2). Mã thiếu giá ở mục 9 cần có giá trước khi báo giá.
4. `AL Slug Library`: tạo các slug trong bảng (mỗi slug một bản ghi).
5. `AL Accessory Set`: tạo từng bộ theo bảng; chọn Nhóm lựa chọn và Lựa chọn trên các dòng có giá trị. Đặt `default_accessory_set` của `AL Bom Set` là bộ của hãng mặc định.
6. Chạy thử: đối chiếu bốn tổng tiền ở mục 2.2, rồi một tổ hợp bất kỳ của sản phẩm khác với bảng tổng tiền.

**Phần code chưa có** (tài liệu nguồn §12.8): hai field Nhóm lựa chọn/Lựa chọn trên `AL Accessory Item`; `_load_accessories` lọc dòng theo `inputs`; kiểm lúc lưu. Khi chưa có, dùng cách tạm thời: một bộ cho mỗi tổ hợp khóa × bản lề, hoặc `qty_formula` dạng `IF` (dễ gõ sai).