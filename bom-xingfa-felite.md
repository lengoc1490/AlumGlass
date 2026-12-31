# BOM hệ Xingfa, chuyển từ Felite-BG-V09-18.xlsm

## Lỗi tính giá trong file Excel gốc (nên xử lý trước)

Theo số đang lưu trong sheet `Thong ke Cua`:

1. **Tiền kính không được cộng vào giá.** Cột `Y` (Kính/bộ) trống ở mọi dòng. Macro tìm mục `II/.` sau khi đã đi qua mục `III/.`, nên không tìm thấy (thứ tự dòng 22–25 của bảng map trong sheet `Setting`).
2. **Tiền phụ kiện không chia cho số bộ.** Cột `W` là tổng cho cả `S` bộ, nhưng công thức `AC` chỉ chia `S` cho phần nhôm. Đơn hàng từ 2 bộ trở lên bị tính lặp phụ kiện.

Ví dụ dòng VK3 (CDMQ-2C, 3 bộ): giá NVL/bộ trong file là 7.605.551 đ. Tính lại có kính và chia phụ kiện là khoảng 9.233.128 đ (nhôm 4.897.208, phụ kiện 902.781, kính 3.433.139).

## Công thức giá

Công thức đúng cho 1 bộ:

    NVL = kg_nhôm × (1 + 20%) × đơn_giá_nhôm
        + tiền_phụ_kiện × (1 + 10%)
        + m2_kính × đơn_giá_kính
        + tiền_vật_tư_phụ × (1 + 2%)
    Giá bán lẻ = NVL × hệ_số   (cột AI, ví dụ 1,65)

Sheet `BAO GIA-G` còn một cách tính giá khác (cộng nhân công, vận chuyển rồi chia cho 1 trừ các tỷ lệ). Phần này thuộc Cost Template, chưa chuyển trong bộ tài liệu này.

## Quy ước

- Cấu trúc theo ví dụ `BOM-CDMQ-2C-XF55` và `mau_bo_phu_kien.md` của AlumGlass. Số lượng tính cho 1 bộ.
- **Phụ kiện** liệt kê đủ mọi lựa chọn trong `AL Accessory Set`. Người dùng chọn `loai_khoa`, `loai_ban_le` ở Pricing Center, engine lọc theo `selection_group` / `selection_value`. Không dùng `IF`.
- **Nẹp kính** chọn mã bằng `AL Rule` theo `total_thick_mm` của kính thực tế nhập cho dòng `kinh`.
- Mã phụ kiện cột `P` của Excel là mã Draho (Excel ghi nhãn Kinlong). Cửa gấp trượt dùng mã Cmech.
- Thanh cánh cửa đi ghi `XF-C3303` (mở ngoài). Cửa mở trong đổi sang `XF-C3332`.
- Bản lề số lượng lệch giữa các khối khóa trong Excel được lấy theo cách chuẩn hoá của `mau_bo_phu_kien.md`. Chỗ khác Excel ghi ở từng bộ.
- Mỗi ô cửa mới có một tấm kính như file gốc, nên **dùng để báo giá, chưa dùng để cắt hay đặt hàng**.

## Quy tắc nẹp kính

`rule_type = THRESHOLD`, `result_type = ITEM`, `input_variable = total_thick_mm`, `input_scope = ROW`.

| rule_code | from_value | to_value | result_item |
|---|---|---|---|
| `RULE-NEP-XF55-N2` | 5 | 10.99 | `XF-C3295` |
| `RULE-NEP-XF55-N2` | 11 | 21.99 | `XF-C3236` |
| `RULE-NEP-XF55-N2` | 22 | 24.99 | `XF-C3286` |
| `RULE-NEP-XF63` | 5 | 12.99 | `XF-F521` |
| `RULE-NEP-XF63` | 13 | 23.99 | `XF-F6029` |

- Excel luôn dùng `C3295` cho XF55 nên tài liệu chọn nhóm N2. Ví dụ của AlumGlass dùng N1 (`C3296`, `C3225`, `C3291`, `C3246`) cho ô kính cố định; nếu vách kính của bạn cũng vậy thì đổi quy tắc ở `VKCD`.
- Kính ngoài khoảng trên thì quy tắc không ra mã nẹp. Cần chặn hoặc bổ sung, nhất là với XF55 trên 24,99 mm.
- Cửa lùa (`CSL`, `CDL`) không có dòng nẹp có mã trong Excel. `HDM654` ở `STICK-XF65` giữ cố định vì không có bảng độ dày.

## Item nhôm

Tỷ trọng Excel khác `mau_data.md`. AlumGlass tính theo Item, nên giá sẽ lệch Excel ở các mã này:

| item_code | kg/m Excel | kg/m mau_data |
|---|---|---|
| `XF-C3203` | 0.953 | 0.95 |
| `XF-C3209` | 0.825 | 0.802 |
| `XF-D23151` | 0.95 | 0.949 |
| `XF-D23157` | 0.366 | 0.365 |
| `XF-E192` | 0.318 | 0.317 |
| `XF-F519` | 0.177 | 0.117 |
| `XF-GK461` | 2.133 | 2.138 |

Mã chưa có trong `mau_data.md`, cần tạo Item: `XF-C1283`, `XF-C3202`, `XF-C3319`, `XF-C3323`, `XF-C3323B`, `XF-D1541A`, `XF-D1543A`, `XF-D1544A`, `XF-D1545A`, `XF-D1546A`, `XF-D1547A`, `XF-D1548A`, `XF-D1942`, `XF-DT0102`, `XF-GK-1375`, `XF-GK-805`, `XF-GK1215`, `XF-GK208`, `XF-GK218`, `XF-GK261`, `XF-GK267`, `XF-GK348`, `XF-GK358`, `XF-GK403`, `XF-GK803`, `XF-GK843`, `XF-HDM65`, `XF-HDM653`, `XF-HDM654`.

## Danh sách BOM hệ Xingfa

| BOM | Tên | Dòng nhôm | Dòng phụ kiện | Quy tắc nẹp |
|---|---|---|---|---|
| [BOM-VKCD-XF55](#bom-vkcd-xf55) | Vách kính cố định có chia đố | 7 | 0 | RULE-NEP-XF55-N2 |
| [BOM-VKCD-R1.2-XF55](#bom-vkcd-r1.2-xf55) | Vách kính cố định có chia đố R 1/2 | 7 | 0 | RULE-NEP-XF55-N2 |
| [BOM-CSMH-1C-LK-XF55](#bom-csmh-1c-lk-xf55) | Cửa sổ mở hất 1 cánh (Lật Khung) | 6 | 11 | RULE-NEP-XF55-N2 |
| [BOM-CSMQ-1C-LK-XF55](#bom-csmq-1c-lk-xf55) | Cửa sổ mở quay 1 cánh (Lật khung) | 6 | 10 | RULE-NEP-XF55-N2 |
| [BOM-CSMH-1C-XF55](#bom-csmh-1c-xf55) | Cửa sổ mở hất 1 cánh | 6 | 11 | RULE-NEP-XF55-N2 |
| [BOM-CSMQ-1C-XF55](#bom-csmq-1c-xf55) | Cửa sổ mở quay 1 cánh | 6 | 10 | RULE-NEP-XF55-N2 |
| [BOM-CSMQ-2C-XF55](#bom-csmq-2c-xf55) | Cửa sổ mở quay 2 cánh | 7 | 10 | RULE-NEP-XF55-N2 |
| [BOM-CDMQ-1C-XF55](#bom-cdmq-1c-xf55) | Cửa đi mở quay 1 cánh | 10 | 9 | RULE-NEP-XF55-N2 |
| [BOM-CDMQ-1C-4CKhoa-XF55](#bom-cdmq-1c-4ckhoa-xf55) | Cửa đi mở quay 1 cánh | 10 | 11 | RULE-NEP-XF55-N2 |
| [BOM-CDMQ-1C-NVS-XF55](#bom-cdmq-1c-nvs-xf55) | Cửa đi mở quay 1 cánh nhà vệ sinh | 10 | 5 | RULE-NEP-XF55-N2 |
| [BOM-CDMQ-2C-XF55](#bom-cdmq-2c-xf55) | Cửa đi mở quay 2 cánh | 11 | 13 | RULE-NEP-XF55-N2 |
| [BOM-CDMQ-3C-XF55](#bom-cdmq-3c-xf55) | Cửa đi mở quay 3 cánh | 11 | 17 | RULE-NEP-XF55-N2 |
| [BOM-CDMQ-4C-XF55](#bom-cdmq-4c-xf55) | Cửa đi mở quay 4 cánh | 11 | 17 | RULE-NEP-XF55-N2 |
| [BOM-CDL-2C-XF93](#bom-cdl-2c-xf93) | Cửa đi lùa/trượt 2 cánh (XF93 ) | 7 | 12 |  |
| [BOM-CDL-3C-3R-XF93](#bom-cdl-3c-3r-xf93) | Cửa đi lùa 3 cánh - 3 ray | 7 | 12 |  |
| [BOM-CDL-3C-2R-XF93](#bom-cdl-3c-2r-xf93) | Cửa đi lùa 3 cánh - 2 ray | 7 | 12 |  |
| [BOM-CDL-4C-XF93](#bom-cdl-4c-xf93) | Cửa đi lùa/trượt 4 cánh | 8 | 12 |  |
| [BOM-CSL-2C-XF55-LUA](#bom-csl-2c-xf55-lua) | Cửa sổ lùa 2 cánh  (Hệ lùa XF55) | 6 | 5 |  |
| [BOM-CSL-3C-XF55-LUA](#bom-csl-3c-xf55-lua) | Cửa sổ lùa 3 cánh  (Hệ lùa XF55) | 6 | 9 |  |
| [BOM-CSL-4C-XF55-LUA](#bom-csl-4c-xf55-lua) | Cửa sổ lùa 4 cánh (Hệ lùa XF55) | 7 | 5 |  |
| [BOM-CDGT-2C-XF63](#bom-cdgt-2c-xf63) | Cửa đi gấp trượt 2 cánh | 12 | 10 | RULE-NEP-XF63 |
| [BOM-CDGT-4C-XF63](#bom-cdgt-4c-xf63) | Cửa đi gấp trượt 4 cánh | 12 | 10 | RULE-NEP-XF63 |
| [BOM-CDGT-5C-XF63](#bom-cdgt-5c-xf63) | Cửa đi gấp trượt 5 cánh | 12 | 10 | RULE-NEP-XF63 |
| [BOM-CDGT-9C-XF63](#bom-cdgt-9c-xf63) | Cửa đi gấp trượt 9 cánh | 12 | 10 | RULE-NEP-XF63 |

## Cần xác nhận có thuộc Xingfa không

| BOM | Tên | Dòng nhôm | Dòng phụ kiện | Quy tắc nẹp |
|---|---|---|---|---|
| [BOM-LOUVER-E192-XF55](#bom-louver-e192-xf55) | Louver E-192 - Fix | 7 | 0 |  |
| [BOM-LOUVER-E192-D-XF55](#bom-louver-e192-d-xf55) | Louver E-192 - Lắp trên cửa đi | 7 | 0 |  |
| [BOM-LOUVER-E192-S-XF55](#bom-louver-e192-s-xf55) | Louver E-192 - Lắp trên cửa sổ | 7 | 0 |  |
| [BOM-SEMI-XF65-XF65](#bom-semi-xf65-xf65) | Hệ vách dựng Semi Xingfa 65 móc treo | 11 | 0 |  |
| [BOM-STICK-XF65-XF65](#bom-stick-xf65-xf65) | Hệ vách dựng lộ đố XF65 | 8 | 0 |  |
| [BOM-CW-CS-XF65](#bom-cw-cs-xf65) | Hệ cửa sổ trên vách dựng | 5 | 9 |  |

---

<a id="bom-vkcd-xf55"></a>

## `BOM-VKCD-XF55` — Vách kính cố định có chia đố

- Sản phẩm / hãng: `FIXED` / `XINGFA`. Item đại diện: `VKCD`. Hệ: `XF55`. Bộ biến: `VS-VKCD`.
- Bộ phụ kiện mặc định: không có. Nguồn: sheet `VKCD`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1000 |
| `H_mm` | Chiều cao (mm) | Float | 2000 |
| `so_do_ngang` | Số đố ngang | Int | 1 |
| `so_do_doc` | Số đố đứng | Int | 1 |

### Dòng BOM (8)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_fix_ngang` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_fix_dung` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `do_co_dinh_ngang` | Đố cố định | NHOM | Fixed | `XF-C3203` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `do_co_dinh_dung` | Đố cố định | NHOM | Fixed | `XF-C3203` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `items.khung_bao_fix_ngang.width` |  | `items.khung_bao_fix_ngang.qty+items.do_co_dinh_ngang.qty*2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm` |  | `items.khung_bao_fix_dung.qty+items.do_co_dinh_dung.qty*2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `noi_khung_ngang` | Nối khung | NHOM | Fixed | `XF-C3300` | `W_mm` |  | `0` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

**Cần xác nhận:**

- Excel gõ cứng `H12 = 1500` thay cho chiều rộng. Tài liệu dùng `W_mm`.

---

<a id="bom-vkcd-r1.2-xf55"></a>

## `BOM-VKCD-R1.2-XF55` — Vách kính cố định có chia đố R 1/2

- Sản phẩm / hãng: `FIXED` / `XINGFA`. Item đại diện: `VKCD-R1.2`. Hệ: `XF55`. Bộ biến: `VS-VKCD-R1.2`.
- Bộ phụ kiện mặc định: không có. Nguồn: sheet `VKCD-R1.2`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1500 |
| `H_mm` | Chiều cao (mm) | Float | 750 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |

### Dòng BOM (8)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_fix_ngang` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_fix_dung` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `2*3.14*H_mm/2+2*0.3` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `do_co_dinh_ngang` | Đố cố định | NHOM | Fixed | `XF-C3203` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `do_co_dinh_dung` | Đố cố định | NHOM | Fixed | `XF-C3203` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `items.khung_bao_fix_ngang.width` |  | `items.khung_bao_fix_ngang.qty+items.do_co_dinh_ngang.qty*2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_2` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `items.khung_bao_fix_dung.width` |  | `items.khung_bao_fix_dung.qty+items.do_co_dinh_dung.qty*2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `noi_khung_ngang` | Nối khung | NHOM | Fixed | `XF-C3300` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

---

<a id="bom-csmh-1c-lk-xf55"></a>

## `BOM-CSMH-1C-LK-XF55` — Cửa sổ mở hất 1 cánh (Lật Khung)

- Sản phẩm / hãng: `WINDOW` / `XINGFA`. Item đại diện: `CSMH-1C-LK`. Hệ: `XF55`. Bộ biến: `VS-CSMH-1C-LK`.
- Bộ phụ kiện mặc định: `ACC-CSMH-1C-LK-DRAHO`. Nguồn: sheet `CSMH-1C-LK`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 900 |
| `H_mm` | Chiều cao (mm) | Float | 1650 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Chữ A; Bản lề Cối |

### Dòng BOM (7)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_so_ngang` | Khung bao cửa sổ | NHOM | Fixed | `XF-C3318` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_so_dung` | Khung bao cửa sổ | NHOM | Fixed | `XF-C3318` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_so_ngang` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_so_dung` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `H_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CSMH-1C-LK-DRAHO` (11 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `tay_nam` | `LCZS770` | Tay nắm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `dem_8mm_tay_nam_lczs770` | `CZS770-08-8\b` | Đệm 8mm tay nắm LCZS770 | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 3 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `thanh_chuyen_dong_dai_400mm` | `LZDC01-400` | Thanh chuyển động - dài 400mm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `ban_le_a` | `FJ600A-16` | Bản lề A | 2 | `loai_ban_le` | Chữ A | 1 |
| 7 | `ban_le_chu_a_cua_so_mo_hat_14` | `FJ600A-14` | Bản lề chữ A cửa sổ mở hất 14" | 2 | `loai_ban_le` | Chữ A | 1 |
| 8 | `ban_le_coi_cua_so_mau` | `CJ6` | Bản lề cối cửa sổ, màu | 2 | `loai_ban_le` | Bản lề Cối | 1 |
| 9 | `han_vi_chong_sao_12_ben_trai` | `SC320-12L` | Hạn vị chống sao 12", bên trái | 1 |  |  | 0 |
| 10 | `han_vi_chong_sao_12_ben_phai` | `SC320-12R` | Hạn vị chống sao 12", bên phải | 1 |  |  | 0 |
| 11 | `dem_chong_xe_mau_den` | `1630FJS-16` | Đệm chống xệ, màu đen | 4 |  |  | 0 |

<details><summary>Khác Excel khi chọn từng tổ hợp (2)</summary>

- Khóa đa điểm + Chữ A: `FJ600A-16` Excel 0, tài liệu 2
- Khóa đơn điểm + Chữ A: `FJ600A-14` Excel 0, tài liệu 2

</details>

---

<a id="bom-csmq-1c-lk-xf55"></a>

## `BOM-CSMQ-1C-LK-XF55` — Cửa sổ mở quay 1 cánh (Lật khung)

- Sản phẩm / hãng: `WINDOW` / `XINGFA`. Item đại diện: `CSMQ-1C-LK`. Hệ: `XF55`. Bộ biến: `VS-CSMQ-1C-LK`.
- Bộ phụ kiện mặc định: `ACC-CSMQ-1C-LK-DRAHO`. Nguồn: sheet `CSMQ-1C-LK`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 2500 |
| `H_mm` | Chiều cao (mm) | Float | 3100 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Chữ A; Bản lề Cối |

### Dòng BOM (7)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_so_ngang` | Khung bao cửa sổ | NHOM | Fixed | `XF-C3318` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_so_dung` | Khung bao cửa sổ | NHOM | Fixed | `XF-C3318` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_so_ngang` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_so_dung` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `H_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CSMQ-1C-LK-DRAHO` (10 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `tay_nam` | `LCZS770` | Tay nắm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `dem_8mm_tay_nam_lczs770` | `CZS770-08-8\b` | Đệm 8mm tay nắm LCZS770 | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 3 | `dem_chong_xe_mau_den_1630fjs_16` | `1630FJS-16` | Đệm chống xệ, màu đen | 4 | `loai_khoa` | Khóa đơn điểm | 1 |
| 4 | `dem_chong_xe_mau_den_1630fjs_16_2` | `1630FJS-16` | Đệm chống xệ, màu đen | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `thanh_chuyen_dong_dai_800mm` | `LZDC01-800` | Thanh chuyển động - dài 800mm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 7 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 8 | `ban_le_chu_a_cua_so_mo_quay_14in` | `HC400A-14` | Bản lề chữ A cửa sổ mở quay 14in | 2 | `loai_ban_le` | Chữ A | 1 |
| 9 | `ban_le_coi_cua_so_mau` | `CJ6` | Bản lề cối cửa sổ, màu | 2 | `loai_ban_le` | Bản lề Cối | 1 |
| 10 | `han_vi_ma_sat_10_ich` | `FC410-10` | Hạn vị ma sát 10 ich | 2 | `loai_ban_le` | Bản lề Cối | 1 |

---

<a id="bom-csmh-1c-xf55"></a>

## `BOM-CSMH-1C-XF55` — Cửa sổ mở hất 1 cánh

- Sản phẩm / hãng: `WINDOW` / `XINGFA`. Item đại diện: `CSMH-1C`. Hệ: `XF55`. Bộ biến: `VS-CSMH-1C`.
- Bộ phụ kiện mặc định: `ACC-CSMH-1C-DRAHO`. Nguồn: sheet `CSMH-1C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1500 |
| `H_mm` | Chiều cao (mm) | Float | 1950 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Chữ A; Bản lề Cối |

### Dòng BOM (7)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_so_ngang` | Khung bao cửa sổ | NHOM | Fixed | `XF-C3318` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_so_dung` | Khung bao cửa sổ | NHOM | Fixed | `XF-C3318` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_so_ngang` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_so_dung` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `H_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CSMH-1C-DRAHO` (11 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `tay_nam` | `LCZS770` | Tay nắm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `dem_8mm_tay_nam_lczs770` | `CZS770-08-8\b` | Đệm 8mm tay nắm LCZS770 | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 3 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `thanh_chuyen_dong_dai_400mm` | `LZDC01-400` | Thanh chuyển động - dài 400mm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `ban_le_a` | `FJ600A-16` | Bản lề A | 2 | `loai_ban_le` | Chữ A | 1 |
| 7 | `ban_le_chu_a_cua_so_mo_hat_14` | `FJ600A-14` | Bản lề chữ A cửa sổ mở hất 14" | 2 | `loai_ban_le` | Chữ A | 1 |
| 8 | `ban_le_coi_cua_so_mau` | `CJ6` | Bản lề cối cửa sổ, màu | 2 | `loai_ban_le` | Bản lề Cối | 1 |
| 9 | `han_vi_chong_sao_12_ben_trai` | `SC320-12L` | Hạn vị chống sao 12", bên trái | 1 |  |  | 0 |
| 10 | `han_vi_chong_sao_12_ben_phai` | `SC320-12R` | Hạn vị chống sao 12", bên phải | 1 |  |  | 0 |
| 11 | `dem_chong_xe_mau_den` | `1630FJS-16` | Đệm chống xệ, màu đen | 4 |  |  | 0 |

<details><summary>Khác Excel khi chọn từng tổ hợp (2)</summary>

- Khóa đa điểm + Chữ A: `FJ600A-16` Excel 0, tài liệu 2
- Khóa đơn điểm + Chữ A: `FJ600A-14` Excel 0, tài liệu 2

</details>

---

<a id="bom-csmq-1c-xf55"></a>

## `BOM-CSMQ-1C-XF55` — Cửa sổ mở quay 1 cánh

- Sản phẩm / hãng: `WINDOW` / `XINGFA`. Item đại diện: `CSMQ-1C`. Hệ: `XF55`. Bộ biến: `VS-CSMQ-1C`.
- Bộ phụ kiện mặc định: `ACC-CSMQ-1C-DRAHO`. Nguồn: sheet `CSMQ-1C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 700 |
| `H_mm` | Chiều cao (mm) | Float | 1572 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Chữ A; Bản lề Cối |

### Dòng BOM (7)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_di_ngang` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_di_dung` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_so_ngang` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_so_dung` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `H_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CSMQ-1C-DRAHO` (10 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `tay_nam` | `LCZS770` | Tay nắm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `dem_8mm_tay_nam_lczs770` | `CZS770-08-8\b` | Đệm 8mm tay nắm LCZS770 | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 3 | `dem_chong_xe_mau_den_1630fjs_16` | `1630FJS-16` | Đệm chống xệ, màu đen | 4 | `loai_khoa` | Khóa đơn điểm | 1 |
| 4 | `dem_chong_xe_mau_den_1630fjs_16_2` | `1630FJS-16` | Đệm chống xệ, màu đen | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `thanh_chuyen_dong_dai_800mm` | `LZDC01-800` | Thanh chuyển động - dài 800mm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 7 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 8 | `ban_le_chu_a_cua_so_mo_quay_14in` | `HC400A-14` | Bản lề chữ A cửa sổ mở quay 14in | 2 | `loai_ban_le` | Chữ A | 1 |
| 9 | `ban_le_coi_cua_so_mau` | `CJ6` | Bản lề cối cửa sổ, màu | 2 | `loai_ban_le` | Bản lề Cối | 1 |
| 10 | `han_vi_ma_sat_10_ich` | `FC410-10` | Hạn vị ma sát 10 ich | 2 | `loai_ban_le` | Bản lề Cối | 1 |

---

<a id="bom-csmq-2c-xf55"></a>

## `BOM-CSMQ-2C-XF55` — Cửa sổ mở quay 2 cánh

- Sản phẩm / hãng: `WINDOW` / `XINGFA`. Item đại diện: `CSMQ-2C`. Hệ: `XF55`. Bộ biến: `VS-CSMQ-2C`.
- Bộ phụ kiện mặc định: `ACC-CSMQ-2C-DRAHO`. Nguồn: sheet `CSMQ-2C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1500 |
| `H_mm` | Chiều cao (mm) | Float | 1148 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Chữ A; Bản lề Cối |

### Dòng BOM (8)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_di_ngang` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_di_dung` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_so_ngang` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_so_dung` | Cánh cửa sổ | NHOM | Fixed | `XF-C3202` | `H_mm-2*24` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `items.canh_cua_so_ngang.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `items.canh_cua_so_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_dong_cua_so_dung` | Đố động cửa sổ | NHOM | Fixed | `XF-C3323B` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CSMQ-2C-DRAHO` (10 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `tay_nam` | `LCZS770` | Tay nắm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `dem_8mm_tay_nam_lczs770` | `CZS770-08-8\b` | Đệm 8mm tay nắm LCZS770 | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 3 | `dem_chong_xe_mau_den_1630fjs_16` | `1630FJS-16` | Đệm chống xệ, màu đen | 8 | `loai_khoa` | Khóa đơn điểm | 1 |
| 4 | `dem_chong_xe_mau_den_1630fjs_16_2` | `1630FJS-16` | Đệm chống xệ, màu đen | 4 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `thanh_chuyen_dong_dai_800mm` | `LZDC01-800` | Thanh chuyển động - dài 800mm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 7 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 8 | `ban_le_chu_a_cua_so_mo_quay_14in` | `HC400A-14` | Bản lề chữ A cửa sổ mở quay 14in | 4 | `loai_ban_le` | Chữ A | 1 |
| 9 | `ban_le_coi_cua_so_mau` | `CJ6` | Bản lề cối cửa sổ, màu | 4 | `loai_ban_le` | Bản lề Cối | 1 |
| 10 | `han_vi_ma_sat_10_ich` | `FC410-10` | Hạn vị ma sát 10 ich | 4 | `loai_ban_le` | Bản lề Cối | 1 |

<details><summary>Khác Excel khi chọn từng tổ hợp (2)</summary>

- Khóa đa điểm + Bản lề Cối: `CJ6` Excel 2, tài liệu 4
- Khóa đa điểm + Bản lề Cối: `FC410-10` Excel 2, tài liệu 4

</details>

---

<a id="bom-cdmq-1c-xf55"></a>

## `BOM-CDMQ-1C-XF55` — Cửa đi mở quay 1 cánh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDMQ-1C`. Hệ: `XF55`. Bộ biến: `VS-CDMQ-1C`.
- Bộ phụ kiện mặc định: `ACC-CDMQ-1C-DRAHO`. Nguồn: sheet `CDMQ-1C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1000 |
| `H_mm` | Chiều cao (mm) | Float | 2400 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |
| `nguong_cua` | Có ngưỡng cửa | Select | Yes; No |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Bản lề Cối; Bản lề 3D |

### Dòng BOM (11)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_di_ngang` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_di_dung` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_di_mo_quay_ngoai_trong_ngang` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_di_mo_quay_ngoai_trong_dung` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `H_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_ngang` | Đố cố định | NHOM | Fixed | `XF-C3203` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_dung` | Đố cố định | NHOM | Fixed | `XF-C3203` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `op_day_cua_di_ngang` | Ốp đáy cửa đi | NHOM | Fixed | `XF-C22900` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `nguong_cua_di_ngang` | Ngưỡng cửa đi | NHOM | Fixed | `XF-C3319` | `W_mm` |  | `1` | `nguong_cua == 'Yes'` | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDMQ-1C-DRAHO` (9 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `than_khoa_don` | `MSC28/II` | Thân khóa cửa đi đơn điểm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `than_khoa_da` | `MSC28/I` | Thân khóa cửa đi đa điểm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 3 | `diem_khoa_bien` | `N40` | Điểm khóa biên | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `ban_le_coi` | `T-MJ06` | Bản lề cối cửa đi (100kg) | 3 | `loai_ban_le` | Bản lề Cối | 1 |
| 6 | `ban_le_3d_r` | `LHD63-R` | Bản lề 3D | 3 | `loai_ban_le` | Bản lề 3D | 1 |
| 7 | `mieng_khoa` | `AMS26-9A` | Miệng khóa cửa đi 1 cánh | 1 |  |  | 0 |
| 8 | `loi_khoa` | `KIL3247/T` | Lõi khóa 1 đầu chìa, quay trong/ ngoài | 1 |  |  | 0 |
| 9 | `tay_nam` | `MZS20` | Tay nắm cửa đi | 1 |  |  | 0 |

**Cần xác nhận:**

- Ngưỡng cửa dùng `show_condition`, số lượng 1. Excel đang tính 0 (so sánh sai `Có`/`Yes` hoặc bỏ trống số lượng).

---

<a id="bom-cdmq-1c-4ckhoa-xf55"></a>

## `BOM-CDMQ-1C-4CKhoa-XF55` — Cửa đi mở quay 1 cánh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDMQ-1C-4CKhoa`. Hệ: `XF55`. Bộ biến: `VS-CDMQ-1C-4CKhoa`.
- Bộ phụ kiện mặc định: `ACC-CDMQ-1C-4CKhoa-DRAHO`. Nguồn: sheet `CDMQ-1C-4CKhoa`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 930 |
| `H_mm` | Chiều cao (mm) | Float | 2350 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |
| `nguong_cua` | Có ngưỡng cửa | Select | Yes; No |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Bản lề Cối; Bản lề Cối D040024; Bản lề 3D |

### Dòng BOM (11)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_di_ngang` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_di_dung` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_di_mo_quay_ngoai_trong_ngang` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_di_mo_quay_ngoai_trong_dung` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `H_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_ngang` | Đố cố định | NHOM | Fixed | `XF-C3203` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_dung` | Đố cố định | NHOM | Fixed | `XF-C3203` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `op_day_cua_di_ngang` | Ốp đáy cửa đi | NHOM | Fixed | `XF-C22900` | `W_mm` |  | `0` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `nguong_cua_di_ngang` | Ngưỡng cửa đi | NHOM | Fixed | `XF-C3319` | `W_mm` |  | `1` | `nguong_cua == 'Yes'` | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDMQ-1C-4CKhoa-DRAHO` (11 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `than_khoa_don` | `MSC28/II` | Thân khóa cửa đi đơn điểm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `tay_nam` | `MZS20` | Tay nắm cửa đi | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 3 | `hop_khoa_a020103` | `A020103` | Hộp khóa cửa sổ Berlin, BS30mm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `diem_khoa_bien` | `A090032` | Điểm khóa biên, đầu nấm | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `ham_khoa` | `A100122` | Hãm khóa đa điểm, đầu nấm | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `tay_nam_a010122` | `A010122-10` | Spindle Drive Handle with Key-New York Series (Black)/ Tay nắm cửa sổ quay, hất kiểu New York có chìa (Đen) | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 7 | `mieng_khoa` | `AMS26-9A` | Miệng khóa cửa đi 1 cánh | 1 |  |  | 0 |
| 8 | `loi_khoa` | `KIL3247/T` | Lõi khóa 1 đầu chìa, quay trong/ ngoài | 1 |  |  | 0 |
| 9 | `ban_le_coi` | `T-MJ06` | Bản lề cối cửa đi (100kg) | 3 | `loai_ban_le` | Bản lề Cối | 1 |
| 10 | `ban_le_coi_d040024` | `D040024` | Bản lề cối | 3 | `loai_ban_le` | Bản lề Cối D040024 | 1 |
| 11 | `ban_le_3d_r` | `LHD63-R` | Bản lề 3D | 3 | `loai_ban_le` | Bản lề 3D | 1 |

<details><summary>Khác Excel khi chọn từng tổ hợp (4)</summary>

- Khóa đa điểm + Bản lề Cối D040024: `D040024` Excel 0, tài liệu 3
- Khóa đa điểm + Bản lề Cối: `D040024` Excel 3, tài liệu 0
- Khóa đa điểm + Bản lề Cối: `T-MJ06` Excel 0, tài liệu 3
- Khóa đơn điểm + Bản lề Cối D040024: `D040024` Excel 0, tài liệu 3

</details>

**Cần xác nhận:**

- Excel của sheet này đã đổi so với `mau_bo_phu_kien.md`. Khối khóa đa điểm dùng mã ghi là phụ kiện cửa sổ (`A020103`, `A010122-10`) trên một cửa đi.
- Khối khóa đơn điểm trong Excel có cột `B` (mã) để trống nên đang không ra tiền. Tài liệu lấy mã ở cột `P`.
- Bản lề cối ở khối đơn điểm là `T-MJ06`, ở khối đa điểm là `D040024`. Tài liệu tách thành hai lựa chọn bản lề để người dùng tự chọn.
- Ngưỡng cửa dùng `show_condition`, số lượng 1. Excel đang tính 0 (so sánh sai `Có`/`Yes` hoặc bỏ trống số lượng).

---

<a id="bom-cdmq-1c-nvs-xf55"></a>

## `BOM-CDMQ-1C-NVS-XF55` — Cửa đi mở quay 1 cánh nhà vệ sinh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDMQ-1C-NVS`. Hệ: `XF55`. Bộ biến: `VS-CDMQ-1C-NVS`.
- Bộ phụ kiện mặc định: `ACC-CDMQ-1C-NVS-DRAHO`. Nguồn: sheet `CDMQ-1C-NVS`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 800 |
| `H_mm` | Chiều cao (mm) | Float | 2200 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |
| `nguong_cua` | Có ngưỡng cửa | Select | Yes; No |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Bản lề Cối |

### Dòng BOM (11)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_so_ngang` | Khung bao cửa sổ | NHOM | Fixed | `XF-C3318` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_so_dung` | Khung bao cửa sổ | NHOM | Fixed | `XF-C3318` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_di_mo_quay_ngoai_trong_ngang` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_di_mo_quay_ngoai_trong_dung` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `H_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_ngang` | Đố cố định | NHOM | Fixed | `XF-C3203` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_dung` | Đố cố định | NHOM | Fixed | `XF-C3203` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `op_day_cua_di_ngang` | Ốp đáy cửa đi | NHOM | Fixed | `XF-C22900` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `nguong_cua_di_ngang` | Ngưỡng cửa đi | NHOM | Fixed | `XF-C3319` | `W_mm` |  | `1` | `nguong_cua == 'Yes'` | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDMQ-1C-NVS-DRAHO` (5 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `than_khoa_don` | `MSC28/II` | Thân khóa cửa đi đơn điểm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `mieng_khoa` | `AMS26-9A` | Miệng khóa cửa đi 1 cánh | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 3 | `loi_khoa` | `KIL3247/T` | Lõi khóa 1 đầu chìa, quay trong/ ngoài | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 4 | `tay_nam` | `MZS20` | Tay nắm cửa đi | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 5 | `ban_le_coi` | `T-MJ06` | Bản lề cối cửa đi (100kg) | 2 | `loai_ban_le` | Bản lề Cối | 1 |

**Cần xác nhận:**

- Ngưỡng cửa dùng `show_condition`, số lượng 1. Excel đang tính 0 (so sánh sai `Có`/`Yes` hoặc bỏ trống số lượng).

---

<a id="bom-cdmq-2c-xf55"></a>

## `BOM-CDMQ-2C-XF55` — Cửa đi mở quay 2 cánh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDMQ-2C`. Hệ: `XF55`. Bộ biến: `VS-CDMQ-2C`.
- Bộ phụ kiện mặc định: `ACC-CDMQ-2C-DRAHO`. Nguồn: sheet `CDMQ-2C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1800 |
| `H_mm` | Chiều cao (mm) | Float | 2400 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |
| `nguong_cua` | Có ngưỡng cửa | Select | Yes; No |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Bản lề Cối; Bản lề 3D |

### Dòng BOM (12)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_di_ngang` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_di_dung` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_di_mo_quay_ngoai_trong_ngang` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_di_mo_quay_ngoai_trong_dung` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `H_mm-2*24` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `items.canh_cua_di_mo_quay_ngoai_trong_ngang.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `items.canh_cua_di_mo_quay_ngoai_trong_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_ngang` | Đố cố định | NHOM | Fixed | `XF-C3203` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_dung` | Đố cố định | NHOM | Fixed | `XF-C3203` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `op_day_cua_di_ngang` | Ốp đáy cửa đi | NHOM | Fixed | `XF-C22900` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `nguong_cua_di_ngang` | Ngưỡng cửa đi | NHOM | Fixed | `XF-C3319` | `W_mm` |  | `1` | `nguong_cua == 'Yes'` | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `do_dong_cua_di_dung` | Đố động cửa đi | NHOM | Fixed | `XF-C3323` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 12 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDMQ-2C-DRAHO` (13 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `than_khoa_don` | `MSC28/II` | Thân khóa cửa đi đơn điểm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `than_khoa_da` | `MSC28/I` | Thân khóa cửa đi đa điểm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 3 | `diem_khoa_bien` | `N40` | Điểm khóa biên | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `ban_le_coi` | `T-MJ06` | Bản lề cối cửa đi (100kg) | 6 | `loai_ban_le` | Bản lề Cối | 1 |
| 6 | `ban_le_3d_r` | `LHD63-R` | Bản lề 3D | 3 | `loai_ban_le` | Bản lề 3D | 1 |
| 7 | `ban_le_3d_l` | `LHD63-L` | Bản lề 3D | 3 | `loai_ban_le` | Bản lề 3D | 1 |
| 8 | `mieng_khoa` | `AMS26-9A` | Miệng khóa cửa đi 1 cánh | 1 |  |  | 0 |
| 9 | `loi_khoa` | `KIL3247/T` | Lõi khóa 1 đầu chìa, quay trong/ ngoài | 1 |  |  | 0 |
| 10 | `tay_nam` | `MZS20` | Tay nắm cửa đi | 1 |  |  | 0 |
| 11 | `chot_canh_phu_1` | `SCX500B` | Thanh chốt cánh phụ | 1 |  |  | 0 |
| 12 | `chot_canh_phu_2` | `SCX220B` | Thanh chốt cánh phụ | 1 |  |  | 0 |
| 13 | `ham_chot` | `SK30A` | Hãm chốt cánh phụ | 1 |  |  | 0 |

<details><summary>Khác Excel khi chọn từng tổ hợp (1)</summary>

- Khóa đa điểm + Bản lề 3D: `LHD63-L` Excel 0, tài liệu 3

</details>

**Cần xác nhận:**

- Ngưỡng cửa dùng `show_condition`, số lượng 1. Excel đang tính 0 (so sánh sai `Có`/`Yes` hoặc bỏ trống số lượng).

---

<a id="bom-cdmq-3c-xf55"></a>

## `BOM-CDMQ-3C-XF55` — Cửa đi mở quay 3 cánh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDMQ-3C`. Hệ: `XF55`. Bộ biến: `VS-CDMQ-3C`.
- Bộ phụ kiện mặc định: `ACC-CDMQ-3C-DRAHO`. Nguồn: sheet `CDMQ-3C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 2400 |
| `H_mm` | Chiều cao (mm) | Float | 2400 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |
| `nguong_cua` | Có ngưỡng cửa | Select | Yes; No |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Bản lề Cối; Bản lề 3D |

### Dòng BOM (12)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_di_ngang` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_di_dung` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_di_mo_quay_ngoai_trong_ngang` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_di_mo_quay_ngoai_trong_dung` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `H_mm-2*24` |  | `6` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `items.canh_cua_di_mo_quay_ngoai_trong_ngang.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `items.canh_cua_di_mo_quay_ngoai_trong_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_ngang` | Đố cố định | NHOM | Fixed | `XF-C3203` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_dung` | Đố cố định | NHOM | Fixed | `XF-C3203` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `op_day_cua_di_ngang` | Ốp đáy cửa đi | NHOM | Fixed | `XF-C22900` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `nguong_cua_di_ngang` | Ngưỡng cửa đi | NHOM | Fixed | `XF-C3319` | `W_mm` |  | `1` | `nguong_cua == 'Yes'` | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `do_dong_cua_di_dung` | Đố động cửa đi | NHOM | Fixed | `XF-C3323` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 12 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDMQ-3C-DRAHO` (17 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `than_khoa_don` | `MSC28/II` | Thân khóa cửa đi đơn điểm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `than_khoa_da` | `MSC28/I` | Thân khóa cửa đi đa điểm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 3 | `diem_khoa_bien` | `N40` | Điểm khóa biên | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `ban_le_coi` | `T-MJ06` | Bản lề cối cửa đi (100kg) | 12 | `loai_ban_le` | Bản lề Cối | 1 |
| 6 | `ban_le_3d_lhd93a_l` | `LHD93A-L` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề Cối | 1 |
| 7 | `ban_le_3d_lhd93a_r` | `LHD93A-R` | Bản lề 3D | 3 | `loai_ban_le` | Bản lề Cối | 1 |
| 8 | `ban_le_3d_r` | `LHD63-R` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề 3D | 1 |
| 9 | `ban_le_3d_l` | `LHD63-L` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề 3D | 1 |
| 10 | `ban_le_3d_lhd93a_l_2` | `LHD93A-L` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề 3D | 1 |
| 11 | `ban_le_3d_lhd93a_r_2` | `LHD93A-R` | Bản lề 3D | 3 | `loai_ban_le` | Bản lề 3D | 1 |
| 12 | `mieng_khoa` | `AMS26-9A` | Miệng khóa cửa đi 1 cánh | 1 |  |  | 0 |
| 13 | `loi_khoa` | `KIL3247/T` | Lõi khóa 1 đầu chìa, quay trong/ ngoài | 1 |  |  | 0 |
| 14 | `tay_nam` | `MZS20` | Tay nắm cửa đi | 1 |  |  | 0 |
| 15 | `chot_canh_phu_1` | `SCX500B` | Thanh chốt cánh phụ | 2 |  |  | 0 |
| 16 | `chot_canh_phu_2` | `SCX220B` | Thanh chốt cánh phụ | 2 |  |  | 0 |
| 17 | `ham_chot` | `SK30A` | Hãm chốt cánh phụ | 2 |  |  | 0 |

<details><summary>Khác Excel khi chọn từng tổ hợp (1)</summary>

- Khóa đa điểm + Bản lề 3D: `LHD63-L` Excel 0, tài liệu 6

</details>

**Cần xác nhận:**

- Ngưỡng cửa dùng `show_condition`, số lượng 1. Excel đang tính 0 (so sánh sai `Có`/`Yes` hoặc bỏ trống số lượng).

---

<a id="bom-cdmq-4c-xf55"></a>

## `BOM-CDMQ-4C-XF55` — Cửa đi mở quay 4 cánh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDMQ-4C`. Hệ: `XF55`. Bộ biến: `VS-CDMQ-4C`.
- Bộ phụ kiện mặc định: `ACC-CDMQ-4C-DRAHO`. Nguồn: sheet `CDMQ-4C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 3200 |
| `H_mm` | Chiều cao (mm) | Float | 1500 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |
| `nguong_cua` | Có ngưỡng cửa | Select | Yes; No |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa đơn điểm; Khóa đa điểm |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Bản lề Cối; Bản lề 3D |

### Dòng BOM (12)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_di_ngang` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_di_dung` | Khung bao cửa đi | NHOM | Fixed | `XF-C3328` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_di_mo_quay_ngoai_trong_ngang` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_di_mo_quay_ngoai_trong_dung` | Cánh cửa đi mở quay ngoài/trong | NHOM | Fixed | `XF-C3303` | `H_mm-2*24` |  | `8` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `W_mm-2*100` |  | `items.canh_cua_di_mo_quay_ngoai_trong_ngang.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính đơn | NHOM | Rule | `RULE-NEP-XF55-N2` (nguồn dòng `kinh`) | `H_mm-2*76` |  | `items.canh_cua_di_mo_quay_ngoai_trong_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_ngang` | Đố cố định | NHOM | Fixed | `XF-C3203` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_dung` | Đố cố định | NHOM | Fixed | `XF-C3203` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `op_day_cua_di_ngang` | Ốp đáy cửa đi | NHOM | Fixed | `XF-C22900` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `nguong_cua_di_ngang` | Ngưỡng cửa đi | NHOM | Fixed | `XF-C3319` | `W_mm` |  | `1` | `nguong_cua == 'Yes'` | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `do_dong_cua_di_dung` | Đố động cửa đi | NHOM | Fixed | `XF-C3323` | `H_mm` |  | `3` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 12 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDMQ-4C-DRAHO` (17 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `than_khoa_don` | `MSC28/II` | Thân khóa cửa đi đơn điểm | 1 | `loai_khoa` | Khóa đơn điểm | 1 |
| 2 | `than_khoa_da` | `MSC28/I` | Thân khóa cửa đi đa điểm | 1 | `loai_khoa` | Khóa đa điểm | 1 |
| 3 | `diem_khoa_bien` | `N40` | Điểm khóa biên | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `ban_le_coi` | `T-MJ06` | Bản lề cối cửa đi (100kg) | 12 | `loai_ban_le` | Bản lề Cối | 1 |
| 6 | `ban_le_3d_lhd93a_l` | `LHD93A-L` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề Cối | 1 |
| 7 | `ban_le_3d_lhd93a_r` | `LHD93A-R` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề Cối | 1 |
| 8 | `ban_le_3d_r` | `LHD63-R` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề 3D | 1 |
| 9 | `ban_le_3d_l` | `LHD63-L` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề 3D | 1 |
| 10 | `ban_le_3d_lhd93a_l_2` | `LHD93A-L` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề 3D | 1 |
| 11 | `ban_le_3d_lhd93a_r_2` | `LHD93A-R` | Bản lề 3D | 6 | `loai_ban_le` | Bản lề 3D | 1 |
| 12 | `mieng_khoa` | `AMS26-9A` | Miệng khóa cửa đi 1 cánh | 1 |  |  | 0 |
| 13 | `loi_khoa` | `KIL3247/T` | Lõi khóa 1 đầu chìa, quay trong/ ngoài | 1 |  |  | 0 |
| 14 | `tay_nam` | `MZS20` | Tay nắm cửa đi | 1 |  |  | 0 |
| 15 | `chot_canh_phu_1` | `SCX500B` | Thanh chốt cánh phụ | 3 |  |  | 0 |
| 16 | `chot_canh_phu_2` | `SCX220B` | Thanh chốt cánh phụ | 3 |  |  | 0 |
| 17 | `ham_chot` | `SK30A` | Hãm chốt cánh phụ | 3 |  |  | 0 |

<details><summary>Khác Excel khi chọn từng tổ hợp (1)</summary>

- Khóa đa điểm + Bản lề 3D: `LHD63-L` Excel 0, tài liệu 6

</details>

**Cần xác nhận:**

- Ngưỡng cửa dùng `show_condition`, số lượng 1. Excel đang tính 0 (so sánh sai `Có`/`Yes` hoặc bỏ trống số lượng).

---

<a id="bom-cdl-2c-xf93"></a>

## `BOM-CDL-2C-XF93` — Cửa đi lùa/trượt 2 cánh (XF93 )

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDL-2C`. Hệ: `XF93`. Bộ biến: `VS-CDL-2C`.
- Bộ phụ kiện mặc định: `ACC-CDL-2C-DRAHO`. Nguồn: sheet `CDL-2C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 2400 |
| `H_mm` | Chiều cao (mm) | Float | 2200 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa chữ D; Khóa đa điểm; Khóa chữ P |

### Dòng BOM (17)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_dung_cua_di_lua_xf93_dung` | Khung đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1543A` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `ray_ngay_duoi_cua_di_lua_xf93_ra_ngang` | Ray ngay dưới cửa đi lùa XF93 (Ray bằng) | NHOM | Fixed | `XF-D1942` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `khung_ngang_tren_cua_di_lua_xf93_ngang` | Khung ngang trên của đi lùa XF93 | NHOM | Fixed | `XF-D1541A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_tron_dung_cua_di_lua_xf93_dung` | Canh trơn đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1546A` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `canh_moc_dung_cua_di_lua_xf93_dung` | Canh móc đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1547A` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `canh_ngang_tren_cua_di_lua_xf93_ngang` | Canh ngang trên cửa đi lùa XF93 | NHOM | Fixed | `XF-D1544A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `canh_ngang_duoi_cua_di_lua_xf93_ngang` | Canh ngang dưới cửa đi lùa XF93 | NHOM | Fixed | `XF-D1545A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |
| 9 | `vtp_dg_05` | Đệm dẫn hướng | VTP | Fixed | `DG-05` |  |  | `2` |  | COUNT | VL_VTP |
| 10 | `vtp_dg_06` | Đệm dẫn hướng | VTP | Fixed | `DG-06` |  |  | `2` |  | COUNT | VL_VTP |
| 11 | `vtp_dg_03` | Đệm dẫn hướng | VTP | Fixed | `DG-03` |  |  | `2` |  | COUNT | VL_VTP |
| 12 | `vtp_dg_04` | Đệm dẫn hướng | VTP | Fixed | `DG-04` |  |  | `2` |  | COUNT | VL_VTP |
| 13 | `vtp_fk_a` | Đệm giảm chấn | VTP | Fixed | `FK-A` |  |  | `4` |  | COUNT | VL_VTP |
| 14 | `vtp_fk_b` | Đệm giảm chấn | VTP | Fixed | `FK-B` |  |  | `4` |  | COUNT | VL_VTP |
| 15 | `vtp_t_fdk01` | Đệm chống nhấc | VTP | Fixed | `T-FDK01` |  |  | `1` |  | COUNT | VL_VTP |
| 16 | `vtp_t_fk_d` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `1` |  | COUNT | VL_VTP |
| 17 | `vtp_t_fk_d_2` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `1` |  | COUNT | VL_VTP |

### Bộ phụ kiện `ACC-CDL-2C-DRAHO` (12 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `n_a_dls10hs` | `DLS10HS` | #N/A | 2 | `loai_khoa` | Khóa chữ D | 1 |
| 2 | `n_a_sds_1a` | `SDS-1A` | Miệng sập | 2 | `loai_khoa` | Khóa chữ D | 1 |
| 3 | `n_a_lczs3319` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `n_a_tyg01_1200` | `TYG01-1200` | Thanh khóa đa điểm L1200mm | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `n_a_u03c` | `U03C` | Hãm khóa cửa đi trượt | 4 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `n_a_u03c_2` | `U03C` | Hãm khóa cửa đi trượt | 4 | `loai_khoa` | Khóa chữ P | 1 |
| 7 | `n_a_t_mls03_l_lcnh02` | `T-MLS03-L\LCNH02` | Tay nắm chữ D | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 8 | `n_a_t_sgs14_i` | `T-SGS14/I` | Thân khóa đa điểm | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 9 | `n_a_tyg05_1200` | `TYG05-1200` | Thanh chuyển động - 1200 | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 10 | `n_a_t_kmb201` | `T-KMB201` | Miệng khóa | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 11 | `n_a_til2828` | `TIL2828` | Lõi khóa 2 đầu chìa | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 12 | `n_a_lsl_2001b` | `LSL-2001B` | Bánh xe đôi cửa lùa (90kg/2c) | 4 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 22 (dài `=$K$7`, SL `1`); dòng 23 (dài `=K7`, SL `1`); dòng 24 (dài `=2*$H$12+4*$K$7`, SL `1`).

---

<a id="bom-cdl-3c-3r-xf93"></a>

## `BOM-CDL-3C-3R-XF93` — Cửa đi lùa 3 cánh - 3 ray

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDL-3C-3R`. Hệ: `XF93`. Bộ biến: `VS-CDL-3C-3R`.
- Bộ phụ kiện mặc định: `ACC-CDL-3C-3R-DRAHO`. Nguồn: sheet `CDL-3C-3R`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 4600 |
| `H_mm` | Chiều cao (mm) | Float | 3100 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa chữ D; Khóa đa điểm; Khóa chữ P |

### Dòng BOM (17)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_dung_cua_di_lua_xf93_dung` | Khung đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1543A` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `ray_ngay_duoi_cua_di_lua_xf93_ra_ngang` | Ray ngay dưới cửa đi lùa XF93 (Ray bằng) | NHOM | Fixed | `XF-D1942` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `khung_ngang_tren_cua_di_lua_xf93_ngang` | Khung ngang trên của đi lùa XF93 | NHOM | Fixed | `XF-D1541A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_tron_dung_cua_di_lua_xf93_dung` | Canh trơn đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1546A` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `canh_moc_dung_cua_di_lua_xf93_dung` | Canh móc đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1547A` | `H_mm` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `canh_ngang_tren_cua_di_lua_xf93_ngang` | Canh ngang trên cửa đi lùa XF93 | NHOM | Fixed | `XF-D1544A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `canh_ngang_duoi_cua_di_lua_xf93_ngang` | Canh ngang dưới cửa đi lùa XF93 | NHOM | Fixed | `XF-D1545A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |
| 9 | `vtp_dg_05` | Đệm dẫn hướng | VTP | Fixed | `DG-05` |  |  | `3` |  | COUNT | VL_VTP |
| 10 | `vtp_dg_06` | Đệm dẫn hướng | VTP | Fixed | `DG-06` |  |  | `3` |  | COUNT | VL_VTP |
| 11 | `vtp_dg_03` | Đệm dẫn hướng | VTP | Fixed | `DG-03` |  |  | `3` |  | COUNT | VL_VTP |
| 12 | `vtp_dg_04` | Đệm dẫn hướng | VTP | Fixed | `DG-04` |  |  | `3` |  | COUNT | VL_VTP |
| 13 | `vtp_fk_a` | Đệm giảm chấn | VTP | Fixed | `FK-A` |  |  | `6` |  | COUNT | VL_VTP |
| 14 | `vtp_fk_b` | Đệm giảm chấn | VTP | Fixed | `FK-B` |  |  | `6` |  | COUNT | VL_VTP |
| 15 | `vtp_t_fdk01` | Đệm chống nhấc | VTP | Fixed | `T-FDK01` |  |  | `2` |  | COUNT | VL_VTP |
| 16 | `vtp_t_fk_d` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `2` |  | COUNT | VL_VTP |
| 17 | `vtp_t_fk_d_2` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `2` |  | COUNT | VL_VTP |

### Bộ phụ kiện `ACC-CDL-3C-3R-DRAHO` (12 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `khoa_chu_d_co_chot_khoa_don_diem_mat_tro` | `DLS10HS` | Khóa chủ D có chốt + khóa đơn điểm mặt trong + tay nắm phụ mặt … | 2 | `loai_khoa` | Khóa chữ D | 1 |
| 2 | `mieng_sap` | `SDS-1A` | Miệng sập | 2 | `loai_khoa` | Khóa chữ D | 1 |
| 3 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `thanh_khoa_da_diem_l1200mm` | `TYG01-1200` | Thanh khóa đa điểm L1200mm | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `ham_khoa_cua_di_truot_u03c` | `U03C` | Hãm khóa cửa đi trượt | 4 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `ham_khoa_cua_di_truot_u03c_2` | `U03C` | Hãm khóa cửa đi trượt | 4 | `loai_khoa` | Khóa chữ P | 1 |
| 7 | `tay_nam_chu_d` | `T-MLS03-L\LCNH02` | Tay nắm chữ D | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 8 | `than_khoa_da_diem` | `T-SGS14/I` | Thân khóa đa điểm | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 9 | `thanh_chuyen_dong_1200` | `TYG05-1200` | Thanh chuyển động - 1200 | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 10 | `mieng_khoa` | `T-KMB201` | Miệng khóa | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 11 | `loi_khoa_2_dau_chia` | `TIL2828` | Lõi khóa 2 đầu chìa | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 12 | `banh_xe_doi_cua_lua_90kg_2c` | `LSL-2001B` | Bánh xe đôi cửa lùa (90kg/2c) | 6 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 22 (dài `=$K$7`, SL `2`); dòng 23 (dài `=$K$7`, SL `2`); dòng 24 (dài `=2*$H$12+6*$K$7`, SL `1`); dòng 25 (dài `=$K$7`, SL `2`); dòng 26 (dài `=$H$12`, SL `1`); dòng 27 (dài `=$H$12`, SL `1`).

---

<a id="bom-cdl-3c-2r-xf93"></a>

## `BOM-CDL-3C-2R-XF93` — Cửa đi lùa 3 cánh - 2 ray

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDL-3C-2R`. Hệ: `XF93`. Bộ biến: `VS-CDL-3C-2R`.
- Bộ phụ kiện mặc định: `ACC-CDL-3C-2R-DRAHO`. Nguồn: sheet `CDL-3C-2R`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 2400 |
| `H_mm` | Chiều cao (mm) | Float | 2200 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa chữ D; Khóa đa điểm; Khóa chữ P |

### Dòng BOM (17)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_dung_cua_di_lua_xf93_dung` | Khung đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1543A` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `ray_ngay_duoi_cua_di_lua_xf93_ra_ngang` | Ray ngay dưới cửa đi lùa XF93 (Ray bằng) | NHOM | Fixed | `XF-D1942` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `khung_ngang_tren_cua_di_lua_xf93_ngang` | Khung ngang trên của đi lùa XF93 | NHOM | Fixed | `XF-D1541A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_tron_dung_cua_di_lua_xf93_dung` | Canh trơn đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1546A` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `canh_moc_dung_cua_di_lua_xf93_dung` | Canh móc đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1547A` | `H_mm` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `canh_ngang_tren_cua_di_lua_xf93_ngang` | Canh ngang trên cửa đi lùa XF93 | NHOM | Fixed | `XF-D1544A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `canh_ngang_duoi_cua_di_lua_xf93_ngang` | Canh ngang dưới cửa đi lùa XF93 | NHOM | Fixed | `XF-D1545A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |
| 9 | `vtp_dg_05` | Đệm dẫn hướng | VTP | Fixed | `DG-05` |  |  | `3` |  | COUNT | VL_VTP |
| 10 | `vtp_dg_06` | Đệm dẫn hướng | VTP | Fixed | `DG-06` |  |  | `3` |  | COUNT | VL_VTP |
| 11 | `vtp_dg_03` | Đệm dẫn hướng | VTP | Fixed | `DG-03` |  |  | `3` |  | COUNT | VL_VTP |
| 12 | `vtp_dg_04` | Đệm dẫn hướng | VTP | Fixed | `DG-04` |  |  | `3` |  | COUNT | VL_VTP |
| 13 | `vtp_fk_a` | Đệm giảm chấn | VTP | Fixed | `FK-A` |  |  | `4` |  | COUNT | VL_VTP |
| 14 | `vtp_fk_b` | Đệm giảm chấn | VTP | Fixed | `FK-B` |  |  | `4` |  | COUNT | VL_VTP |
| 15 | `vtp_t_fdk01` | Đệm chống nhấc | VTP | Fixed | `T-FDK01` |  |  | `2` |  | COUNT | VL_VTP |
| 16 | `vtp_t_fk_d` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `2` |  | COUNT | VL_VTP |
| 17 | `vtp_t_fk_d_2` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `2` |  | COUNT | VL_VTP |

### Bộ phụ kiện `ACC-CDL-3C-2R-DRAHO` (12 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `khoa_chu_d_co_chot_khoa_don_diem_mat_tro` | `DLS10HS` | Khóa chủ D có chốt + khóa đơn điểm mặt trong + tay nắm phụ mặt … | 2 | `loai_khoa` | Khóa chữ D | 1 |
| 2 | `mieng_sap` | `SDS-1A` | Miệng sập | 2 | `loai_khoa` | Khóa chữ D | 1 |
| 3 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `thanh_khoa_da_diem_l1200mm` | `TYG01-1200` | Thanh khóa đa điểm L1200mm | 2 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `ham_khoa_cua_di_truot_u03c` | `U03C` | Hãm khóa cửa đi trượt | 4 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `ham_khoa_cua_di_truot_u03c_2` | `U03C` | Hãm khóa cửa đi trượt | 4 | `loai_khoa` | Khóa chữ P | 1 |
| 7 | `tay_nam_chu_d` | `T-MLS03-L\LCNH02` | Tay nắm chữ D | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 8 | `than_khoa_da_diem` | `T-SGS14/I` | Thân khóa đa điểm | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 9 | `thanh_chuyen_dong_1200` | `TYG05-1200` | Thanh chuyển động - 1200 | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 10 | `mieng_khoa` | `T-KMB201` | Miệng khóa | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 11 | `loi_khoa_2_dau_chia` | `TIL2828` | Lõi khóa 2 đầu chìa | 2 | `loai_khoa` | Khóa chữ P | 1 |
| 12 | `banh_xe_doi_cua_lua_90kg_2c` | `LSL-2001B` | Bánh xe đôi cửa lùa (90kg/2c) | 6 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 22 (dài `=$K$7`, SL `2`); dòng 23 (dài `=$K$7`, SL `2`); dòng 24 (dài `=2*$H$12+6*$K$7`, SL `1`).

---

<a id="bom-cdl-4c-xf93"></a>

## `BOM-CDL-4C-XF93` — Cửa đi lùa/trượt 4 cánh 

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDL-4C`. Hệ: `XF93`. Bộ biến: `VS-CDL-4C`.
- Bộ phụ kiện mặc định: `ACC-CDL-4C-DRAHO`. Nguồn: sheet `CDL-4C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 2400 |
| `H_mm` | Chiều cao (mm) | Float | 2200 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa chữ D; Khóa đa điểm; Khóa chữ P |

### Dòng BOM (18)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_dung_cua_di_lua_xf93_dung` | Khung đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1543A` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `ray_ngay_duoi_cua_di_lua_xf93_ra_ngang` | Ray ngay dưới cửa đi lùa XF93 (Ray bằng) | NHOM | Fixed | `XF-D1942` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `khung_ngang_tren_cua_di_lua_xf93_ngang` | Khung ngang trên của đi lùa XF93 | NHOM | Fixed | `XF-D1541A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_tron_dung_cua_di_lua_xf93_dung` | Canh trơn đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1546A` | `H_mm` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `canh_moc_dung_cua_di_lua_xf93_dung` | Canh móc đứng cửa đi lùa XF93 | NHOM | Fixed | `XF-D1547A` | `H_mm` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `canh_ngang_tren_cua_di_lua_xf93_ngang` | Canh ngang trên cửa đi lùa XF93 | NHOM | Fixed | `XF-D1544A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `canh_ngang_duoi_cua_di_lua_xf93_ngang` | Canh ngang dưới cửa đi lùa XF93 | NHOM | Fixed | `XF-D1545A` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `noi_canh_dung` | Nối cánh | NHOM | Fixed | `XF-D1548A` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |
| 10 | `vtp_dg_05` | Đệm dẫn hướng | VTP | Fixed | `DG-05` |  |  | `4` |  | COUNT | VL_VTP |
| 11 | `vtp_dg_06` | Đệm dẫn hướng | VTP | Fixed | `DG-06` |  |  | `4` |  | COUNT | VL_VTP |
| 12 | `vtp_dg_03` | Đệm dẫn hướng | VTP | Fixed | `DG-03` |  |  | `4` |  | COUNT | VL_VTP |
| 13 | `vtp_dg_04` | Đệm dẫn hướng | VTP | Fixed | `DG-04` |  |  | `4` |  | COUNT | VL_VTP |
| 14 | `vtp_fk_a` | Đệm giảm chấn | VTP | Fixed | `FK-A` |  |  | `4` |  | COUNT | VL_VTP |
| 15 | `vtp_fk_b` | Đệm giảm chấn | VTP | Fixed | `FK-B` |  |  | `4` |  | COUNT | VL_VTP |
| 16 | `vtp_t_fdk01` | Đệm chống nhấc | VTP | Fixed | `T-FDK01` |  |  | `2` |  | COUNT | VL_VTP |
| 17 | `vtp_t_fk_d` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `2` |  | COUNT | VL_VTP |
| 18 | `vtp_t_fk_d_2` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `2` |  | COUNT | VL_VTP |

### Bộ phụ kiện `ACC-CDL-4C-DRAHO` (12 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `khoa_chu_d_co_chot_khoa_don_diem_mat_tro` | `DLS10HS` | Khóa chủ D có chốt + khóa đơn điểm mặt trong + tay nắm phụ mặt … | 2 | `loai_khoa` | Khóa chữ D | 1 |
| 2 | `mieng_sap` | `SDS-1A` | Miệng sập | 2 | `loai_khoa` | Khóa chữ D | 1 |
| 3 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 3 | `loai_khoa` | Khóa đa điểm | 1 |
| 4 | `thanh_khoa_da_diem_l1200mm` | `TYG01-1200` | Thanh khóa đa điểm L1200mm | 3 | `loai_khoa` | Khóa đa điểm | 1 |
| 5 | `ham_khoa_cua_di_truot_u03c` | `U03C` | Hãm khóa cửa đi trượt | 6 | `loai_khoa` | Khóa đa điểm | 1 |
| 6 | `ham_khoa_cua_di_truot_u03c_2` | `U03C` | Hãm khóa cửa đi trượt | 6 | `loai_khoa` | Khóa chữ P | 1 |
| 7 | `tay_nam_chu_d` | `T-MLS03-L\LCNH02` | Tay nắm chữ D | 3 | `loai_khoa` | Khóa chữ P | 1 |
| 8 | `than_khoa_da_diem` | `T-SGS14/I` | Thân khóa đa điểm | 3 | `loai_khoa` | Khóa chữ P | 1 |
| 9 | `thanh_chuyen_dong_1200` | `TYG05-1200` | Thanh chuyển động - 1200 | 3 | `loai_khoa` | Khóa chữ P | 1 |
| 10 | `mieng_khoa` | `T-KMB201` | Miệng khóa | 3 | `loai_khoa` | Khóa chữ P | 1 |
| 11 | `loi_khoa_2_dau_chia` | `TIL2828` | Lõi khóa 2 đầu chìa | 3 | `loai_khoa` | Khóa chữ P | 1 |
| 12 | `banh_xe_doi_cua_lua_90kg_2c` | `LSL-2001B` | Bánh xe đôi cửa lùa (90kg/2c) | 8 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 22 (dài `=$K$7`, SL `2`); dòng 23 (dài `=$K$7`, SL `2`); dòng 24 (dài `=2*$H$12+8*$K$7`, SL `1`).

---

<a id="bom-csl-2c-xf55-lua"></a>

## `BOM-CSL-2C-XF55-LUA` — Cửa sổ lùa 2 cánh  (Hệ lùa XF55)

- Sản phẩm / hãng: `WINDOW` / `XINGFA`. Item đại diện: `CSL-2C`. Hệ: `XF55-LUA`. Bộ biến: `VS-CSL-2C`.
- Bộ phụ kiện mặc định: `ACC-CSL-2C-DRAHO`. Nguồn: sheet `CSL-2C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1500 |
| `H_mm` | Chiều cao (mm) | Float | 1430 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa tự động sập; Khóa sò |

### Dòng BOM (10)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_so_lua_xf55_ngang` | Khung bao cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23151` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_so_lua_xf55_dung` | Khung bao cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23151` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_so_lua_xf55_ngang` | Cánh cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23156` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_so_lua_xf55_dung` | Cánh cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23156` | `H_mm` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `op_moc_canh_cua_lua_xf55_dung` | Ốp móc cánh cửa lùa XF55 | NHOM | Fixed | `XF-D23157` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `thanh_chan_nuoc_mua_cua_lua_xf55_ngang` | Thanh chắn nước mưa cửa lùa XF55 | NHOM | Fixed | `XF-D23159` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-2*108` | `H_mm-179` | `1` |  | AREA | VL_KINH |
| 8 | `vtp_t_fdk01` | Đệm chống nhấc | VTP | Fixed | `T-FDK01` |  |  | `1` |  | COUNT | VL_VTP |
| 9 | `vtp_t_fk_d` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `1` |  | COUNT | VL_VTP |
| 10 | `vtp_fk_b` | Đệm giảm chấn | VTP | Fixed | `FK-B` |  |  | `4` |  | COUNT | VL_VTP |

### Bộ phụ kiện `ACC-CSL-2C-DRAHO` (5 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `chot_sap_tu_dong` | `TLS12K` | Chốt sập tự động | 2 | `loai_khoa` | Khóa tự động sập | 1 |
| 2 | `mieng_sap_sds_1a` | `SDS-1A` | Miệng sập | 2 | `loai_khoa` | Khóa tự động sập | 1 |
| 3 | `khoa_so` | `Y06A/II` | Khóa sò | 1 | `loai_khoa` | Khóa sò | 1 |
| 4 | `mieng_sap_y05_18a` | `Y05-18A` | Miệng sập | 1 | `loai_khoa` | Khóa sò | 1 |
| 5 | `banh_xe_don` | `CL50G33K24` | Bánh xe đơn | 4 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 21 (dài `=$H$12`, SL `2`); dòng 22 (dài `=2*$H$12+4*$K$7`, SL `1`).

---

<a id="bom-csl-3c-xf55-lua"></a>

## `BOM-CSL-3C-XF55-LUA` — Cửa sổ lùa 3 cánh  (Hệ lùa XF55)

- Sản phẩm / hãng: `WINDOW` / `XINGFA`. Item đại diện: `CSL-3C`. Hệ: `XF55-LUA`. Bộ biến: `VS-CSL-3C`.
- Bộ phụ kiện mặc định: `ACC-CSL-3C-DRAHO`. Nguồn: sheet `CSL-3C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1500 |
| `H_mm` | Chiều cao (mm) | Float | 2450 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa tự động sập; Khóa chữ D; Khóa sò |

### Dòng BOM (10)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_so_lua_xf55_ngang` | Khung bao cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23151` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_so_lua_xf55_dung` | Khung bao cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23151` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_so_lua_xf55_ngang` | Cánh cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23156` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_so_lua_xf55_dung` | Cánh cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23156` | `H_mm` |  | `6` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `op_moc_canh_cua_lua_xf55_dung` | Ốp móc cánh cửa lùa XF55 | NHOM | Fixed | `XF-D23157` | `H_mm` |  | `6` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `thanh_chan_nuoc_mua_cua_lua_xf55_ngang` | Thanh chắn nước mưa cửa lùa XF55 | NHOM | Fixed | `XF-D23159` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-2*108` | `H_mm-179` | `1` |  | AREA | VL_KINH |
| 8 | `vtp_t_fdk01` | Đệm chống nhấc | VTP | Fixed | `T-FDK01` |  |  | `2` |  | COUNT | VL_VTP |
| 9 | `vtp_t_fk_d` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `2` |  | COUNT | VL_VTP |
| 10 | `vtp_fk_b` | Đệm giảm chấn | VTP | Fixed | `FK-B` |  |  | `6` |  | COUNT | VL_VTP |

### Bộ phụ kiện `ACC-CSL-3C-DRAHO` (9 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `banh_xe_don_cl50g33k24` | `CL50G33K24` | Bánh xe đơn | 6 | `loai_khoa` | Khóa tự động sập | 1 |
| 2 | `chot_sap_tu_dong` | `TLS12K` | Chốt sập tự động | 2 | `loai_khoa` | Khóa tự động sập | 1 |
| 3 | `mieng_sap_sds_1a` | `SDS-1A` | Miệng sập | 2 | `loai_khoa` | Khóa tự động sập | 1 |
| 4 | `banh_xe_don_cl50g33k24_2` | `CL50G33K24` | Bánh xe đơn | 4 | `loai_khoa` | Khóa chữ D | 1 |
| 5 | `khoa_so_y06a_ii` | `Y06A/II` | Khóa sò | 5 | `loai_khoa` | Khóa chữ D | 1 |
| 6 | `mieng_sap_y05_18a` | `Y05-18A` | Miệng sập | 6 | `loai_khoa` | Khóa chữ D | 1 |
| 7 | `banh_xe_don_cl50g33k24_3` | `CL50G33K24` | Bánh xe đơn | 6 | `loai_khoa` | Khóa sò | 1 |
| 8 | `khoa_so_y06a_ii_2` | `Y06A/II` | Khóa sò | 2 | `loai_khoa` | Khóa sò | 1 |
| 9 | `mieng_sap_y05_18a_2` | `Y05-18A` | Miệng sập | 2 | `loai_khoa` | Khóa sò | 1 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 21 (dài `=$H$12`, SL `2`); dòng 22 (dài `=2*$H$12+4*$K$7`, SL `1`).

---

<a id="bom-csl-4c-xf55-lua"></a>

## `BOM-CSL-4C-XF55-LUA` — Cửa sổ lùa 4 cánh (Hệ lùa XF55)

- Sản phẩm / hãng: `WINDOW` / `XINGFA`. Item đại diện: `CSL-4C`. Hệ: `XF55-LUA`. Bộ biến: `VS-CSL-4C`.
- Bộ phụ kiện mặc định: `ACC-CSL-4C-DRAHO`. Nguồn: sheet `CSL-4C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1500 |
| `H_mm` | Chiều cao (mm) | Float | 1600 |
| `loai_khoa` | Loại khóa | Select, người dùng chọn ở Pricing Center | Khóa tự động sập; Khóa sò |

### Dòng BOM (11)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_so_lua_xf55_ngang` | Khung bao cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23151` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_so_lua_xf55_dung` | Khung bao cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23151` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_so_lua_xf55_ngang` | Cánh cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23156` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_so_lua_xf55_dung` | Cánh cửa sổ lùa XF55 | NHOM | Fixed | `XF-D23156` | `H_mm` |  | `8` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `op_moc_canh_cua_lua_xf55_dung` | Ốp móc cánh cửa lùa XF55 | NHOM | Fixed | `XF-D23157` | `H_mm` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `thanh_chan_nuoc_mua_cua_lua_xf55_ngang` | Thanh chắn nước mưa cửa lùa XF55 | NHOM | Fixed | `XF-D23159` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `noi_canh_cua_lua_xf55_dung` | Nối cánh cửa lùa XF55 | NHOM | Fixed | `XF-D23158` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-2*108` | `H_mm-179` | `1` |  | AREA | VL_KINH |
| 9 | `vtp_t_fdk01` | Đệm chống nhấc | VTP | Fixed | `T-FDK01` |  |  | `3` |  | COUNT | VL_VTP |
| 10 | `vtp_t_fk_d` | Đệm chống đập cánh | VTP | Fixed | `T-FK-D` |  |  | `2` |  | COUNT | VL_VTP |
| 11 | `vtp_fk_b` | Đệm giảm chấn | VTP | Fixed | `FK-B` |  |  | `8` |  | COUNT | VL_VTP |

### Bộ phụ kiện `ACC-CSL-4C-DRAHO` (5 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `chot_sap_tu_dong` | `TLS12K` | Chốt sập tự động | 3 | `loai_khoa` | Khóa tự động sập | 1 |
| 2 | `mieng_sap_sds_1a` | `SDS-1A` | Miệng sập | 3 | `loai_khoa` | Khóa tự động sập | 1 |
| 3 | `khoa_so` | `Y06A/II` | Khóa sò | 2 | `loai_khoa` | Khóa sò | 1 |
| 4 | `mieng_sap_y05_18a` | `Y05-18A` | Miệng sập | 2 | `loai_khoa` | Khóa sò | 1 |
| 5 | `banh_xe_don` | `CL50G33K24` | Bánh xe đơn | 8 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 21 (dài `=$H$12`, SL `2`); dòng 22 (dài `=2*$H$12+4*$K$7`, SL `1`).

---

<a id="bom-cdgt-2c-xf63"></a>

## `BOM-CDGT-2C-XF63` — Cửa đi gấp trượt 2 cánh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDGT-2C`. Hệ: `XF63`. Bộ biến: `VS-CDGT-2C`.
- Bộ phụ kiện mặc định: `ACC-CDGT-2C-CMECH`. Nguồn: sheet `CDGT-2C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1660 |
| `H_mm` | Chiều cao (mm) | Float | 2700 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |

### Dòng BOM (13)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_ngang_tren_ngang` | Khung ngang trên | NHOM | Fixed | `XF-F605` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_dung_khoa_da_diem_dung` | Khung đứng - khóa đa điểm | NHOM | Fixed | `XF-F4116` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_khong_lo_vit_khoa_don_d_ngang` | Cánh cửa không lỗ vít - khóa đơn điểm | NHOM | Fixed | `XF-F523` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_khong_lo_vit_khoa_don_d_dung` | Cánh cửa không lỗ vít - khóa đơn điểm | NHOM | Fixed | `XF-F523` | `H_mm` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính | NHOM | Rule | `RULE-NEP-XF63` (nguồn dòng `kinh`) | `W_mm` |  | `items.canh_cua_khong_lo_vit_khoa_don_d_ngang.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính | NHOM | Rule | `RULE-NEP-XF63` (nguồn dòng `kinh`) | `H_mm` |  | `items.canh_cua_khong_lo_vit_khoa_don_d_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_tren_canh_ngang` | Đố cố định trên cánh | NHOM | Fixed | `XF-F560` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_tren_canh_dung` | Đố cố định trên cánh | NHOM | Fixed | `XF-F560` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `khung_ngang_duoi_ray_noi_ngang` | Khung ngang dưới - ray nổi | NHOM | Fixed | `XF-F607` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `op_giua_2_canh_mo_dung` | Ốp giữa 2 cánh mở | NHOM | Fixed | `XF-F520` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `op_giua_2_canh_mo_dung_2` | Ốp giữa 2 cánh mở | NHOM | Fixed | `XF-F520` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 12 | `op_che_nuoc_mua_ngang` | Ốp che nước mưa | NHOM | Fixed | `XF-F519` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 13 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDGT-2C-CMECH` (10 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `weight_bearing_roller_silver_banh_xe_duo` | `G050001-01` | Weight bearing roller (Silver) / Bánh xe dưới chịu lực (Bạc) | 1 |  |  | 0 |
| 2 | `guide_roller_silver_banh_xe_tren_dan_huo` | `G050002-01` | Guide Roller (Silver) / Bánh xe trên dẫn hướng (Bạc) | 1 |  |  | 0 |
| 3 | `adjustable_hinge_silver_ban_le_treo_canh` | `G040001-01` | Adjustable hinge (Silver) / Bản lề treo cánh có thể điều chỉnh … | 6 |  |  | 0 |
| 4 | `fixed_hinge_with_handle_silver_ban_le_tr` | `G040002-01` | Fixed Hinge with Handle (Silver) / Bản lề treo cánh không điều … | 1 |  |  | 0 |
| 5 | `fly_screen_handle_silver_tay_xoay_hop_so` | `A010004-01` | Fly Screen Handle (Silver) / Tay Xoay Hộp Số (Bạc) | 1 |  |  | 0 |
| 6 | `bo_vit_truc_tay_nam_berlin_l62_5mm` | `A110184` | Bộ vít + trục tay nắm Berlin, L62.5mm | 1 |  |  | 0 |
| 7 | `than_khoa_canh_phu_cua_gap_truot` | `G020001` | Thân khóa cánh phụ cửa gấp trượt | 1 |  |  | 0 |
| 8 | `dau_chot_canh_phu_cua_gap_truot` | `G070001` | Đầu chốt cánh phụ cửa gấp trượt | 2 |  |  | 0 |
| 9 | `thanh_ren_chot_canh_phu_cua_gap_truot` | `G020005` | Thanh ren chốt cánh phụ cửa gấp trượt | 2 |  |  | 0 |
| 10 | `bo_hit_canh_cua_di_gap_truot` | `G080002` | Bộ hít cánh cửa đi gấp trượt | 2 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 24 (dài `=$H$12`, SL `2`); dòng 25 (dài `=$H$12`, SL `2`); dòng 26 (dài `=$K$7`, SL `1`).

---

<a id="bom-cdgt-4c-xf63"></a>

## `BOM-CDGT-4C-XF63` — Cửa đi gấp trượt 4 cánh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDGT-4C`. Hệ: `XF63`. Bộ biến: `VS-CDGT-4C`.
- Bộ phụ kiện mặc định: `ACC-CDGT-4C-CMECH`. Nguồn: sheet `CDGT-4C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 3000 |
| `H_mm` | Chiều cao (mm) | Float | 2700 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |

### Dòng BOM (13)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_ngang_tren_ngang` | Khung ngang trên | NHOM | Fixed | `XF-F605` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_dung_khoa_da_diem_dung` | Khung đứng - khóa đa điểm | NHOM | Fixed | `XF-F4116` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_khong_lo_vit_khoa_don_d_ngang` | Cánh cửa không lỗ vít - khóa đơn điểm | NHOM | Fixed | `XF-F523` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_khong_lo_vit_khoa_don_d_dung` | Cánh cửa không lỗ vít - khóa đơn điểm | NHOM | Fixed | `XF-F523` | `H_mm` |  | `10` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính | NHOM | Rule | `RULE-NEP-XF63` (nguồn dòng `kinh`) | `W_mm` |  | `items.canh_cua_khong_lo_vit_khoa_don_d_ngang.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính | NHOM | Rule | `RULE-NEP-XF63` (nguồn dòng `kinh`) | `H_mm` |  | `items.canh_cua_khong_lo_vit_khoa_don_d_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_tren_canh_ngang` | Đố cố định trên cánh | NHOM | Fixed | `XF-F560` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_tren_canh_dung` | Đố cố định trên cánh | NHOM | Fixed | `XF-F560` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `khung_ngang_duoi_ray_noi_ngang` | Khung ngang dưới - ray nổi | NHOM | Fixed | `XF-F607` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `op_giua_2_canh_mo_dung` | Ốp giữa 2 cánh mở | NHOM | Fixed | `XF-F520` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `op_giua_2_canh_mo_dung_2` | Ốp giữa 2 cánh mở | NHOM | Fixed | `XF-F520` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 12 | `op_che_nuoc_mua_ngang` | Ốp che nước mưa | NHOM | Fixed | `XF-F519` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 13 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDGT-4C-CMECH` (10 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `weight_bearing_roller_silver_banh_xe_duo` | `G050001-01` | Weight bearing roller (Silver) / Bánh xe dưới chịu lực (Bạc) | 1 |  |  | 0 |
| 2 | `guide_roller_silver_banh_xe_tren_dan_huo` | `G050002-01` | Guide Roller (Silver) / Bánh xe trên dẫn hướng (Bạc) | 1 |  |  | 0 |
| 3 | `adjustable_hinge_silver_ban_le_treo_canh` | `G040001-01` | Adjustable hinge (Silver) / Bản lề treo cánh có thể điều chỉnh … | 6 |  |  | 0 |
| 4 | `fixed_hinge_with_handle_silver_ban_le_tr` | `G040002-01` | Fixed Hinge with Handle (Silver) / Bản lề treo cánh không điều … | 1 |  |  | 0 |
| 5 | `fly_screen_handle_silver_tay_xoay_hop_so` | `A010004-01` | Fly Screen Handle (Silver) / Tay Xoay Hộp Số (Bạc) | 1 |  |  | 0 |
| 6 | `bo_vit_truc_tay_nam_berlin_l62_5mm` | `A110184` | Bộ vít + trục tay nắm Berlin, L62.5mm | 1 |  |  | 0 |
| 7 | `than_khoa_canh_phu_cua_gap_truot` | `G020001` | Thân khóa cánh phụ cửa gấp trượt | 1 |  |  | 0 |
| 8 | `dau_chot_canh_phu_cua_gap_truot` | `G070001` | Đầu chốt cánh phụ cửa gấp trượt | 2 |  |  | 0 |
| 9 | `thanh_ren_chot_canh_phu_cua_gap_truot` | `G020005` | Thanh ren chốt cánh phụ cửa gấp trượt | 2 |  |  | 0 |
| 10 | `bo_hit_canh_cua_di_gap_truot` | `G080002` | Bộ hít cánh cửa đi gấp trượt | 2 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 24 (dài `=$H$12`, SL `2`); dòng 25 (dài `=$H$12`, SL `2`); dòng 26 (dài `=$K$7`, SL `1`).

---

<a id="bom-cdgt-5c-xf63"></a>

## `BOM-CDGT-5C-XF63` — Cửa đi gấp trượt 5 cánh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDGT-5C`. Hệ: `XF63`. Bộ biến: `VS-CDGT-5C`.
- Bộ phụ kiện mặc định: `ACC-CDGT-5C-CMECH`. Nguồn: sheet `CDGT-5C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 3500 |
| `H_mm` | Chiều cao (mm) | Float | 2700 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |

### Dòng BOM (13)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_ngang_tren_ngang` | Khung ngang trên | NHOM | Fixed | `XF-F605` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_dung_khoa_da_diem_dung` | Khung đứng - khóa đa điểm | NHOM | Fixed | `XF-F4116` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_khong_lo_vit_khoa_don_d_ngang` | Cánh cửa không lỗ vít - khóa đơn điểm | NHOM | Fixed | `XF-F523` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_khong_lo_vit_khoa_don_d_dung` | Cánh cửa không lỗ vít - khóa đơn điểm | NHOM | Fixed | `XF-F523` | `H_mm` |  | `10` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính | NHOM | Rule | `RULE-NEP-XF63` (nguồn dòng `kinh`) | `W_mm` |  | `items.canh_cua_khong_lo_vit_khoa_don_d_ngang.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính | NHOM | Rule | `RULE-NEP-XF63` (nguồn dòng `kinh`) | `H_mm` |  | `items.canh_cua_khong_lo_vit_khoa_don_d_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_tren_canh_ngang` | Đố cố định trên cánh | NHOM | Fixed | `XF-F560` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_tren_canh_dung` | Đố cố định trên cánh | NHOM | Fixed | `XF-F560` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `khung_ngang_duoi_ray_noi_ngang` | Khung ngang dưới - ray nổi | NHOM | Fixed | `XF-F607` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `op_giua_2_canh_mo_dung` | Ốp giữa 2 cánh mở | NHOM | Fixed | `XF-F520` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `op_giua_2_canh_mo_dung_2` | Ốp giữa 2 cánh mở | NHOM | Fixed | `XF-F520` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 12 | `op_che_nuoc_mua_ngang` | Ốp che nước mưa | NHOM | Fixed | `XF-F519` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 13 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDGT-5C-CMECH` (10 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `weight_bearing_roller_silver_banh_xe_duo` | `G050001-01` | Weight bearing roller (Silver) / Bánh xe dưới chịu lực (Bạc) | 1 |  |  | 0 |
| 2 | `guide_roller_silver_banh_xe_tren_dan_huo` | `G050002-01` | Guide Roller (Silver) / Bánh xe trên dẫn hướng (Bạc) | 1 |  |  | 0 |
| 3 | `adjustable_hinge_silver_ban_le_treo_canh` | `G040001-01` | Adjustable hinge (Silver) / Bản lề treo cánh có thể điều chỉnh … | 6 |  |  | 0 |
| 4 | `fixed_hinge_with_handle_silver_ban_le_tr` | `G040002-01` | Fixed Hinge with Handle (Silver) / Bản lề treo cánh không điều … | 1 |  |  | 0 |
| 5 | `fly_screen_handle_silver_tay_xoay_hop_so` | `A010004-01` | Fly Screen Handle (Silver) / Tay Xoay Hộp Số (Bạc) | 1 |  |  | 0 |
| 6 | `bo_vit_truc_tay_nam_berlin_l62_5mm` | `A110184` | Bộ vít + trục tay nắm Berlin, L62.5mm | 1 |  |  | 0 |
| 7 | `than_khoa_canh_phu_cua_gap_truot` | `G020001` | Thân khóa cánh phụ cửa gấp trượt | 1 |  |  | 0 |
| 8 | `dau_chot_canh_phu_cua_gap_truot` | `G070001` | Đầu chốt cánh phụ cửa gấp trượt | 2 |  |  | 0 |
| 9 | `thanh_ren_chot_canh_phu_cua_gap_truot` | `G020005` | Thanh ren chốt cánh phụ cửa gấp trượt | 2 |  |  | 0 |
| 10 | `bo_hit_canh_cua_di_gap_truot` | `G080002` | Bộ hít cánh cửa đi gấp trượt | 2 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 24 (dài `=$H$12`, SL `2`); dòng 25 (dài `=$H$12`, SL `2`); dòng 26 (dài `=$K$7`, SL `1`).

---

<a id="bom-cdgt-9c-xf63"></a>

## `BOM-CDGT-9C-XF63` — Cửa đi gấp trượt 9 cánh

- Sản phẩm / hãng: `DOOR` / `XINGFA`. Item đại diện: `CDGT-9C`. Hệ: `XF63`. Bộ biến: `VS-CDGT-9C`.
- Bộ phụ kiện mặc định: `ACC-CDGT-9C-CMECH`. Nguồn: sheet `CDGT-9C`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 4200 |
| `H_mm` | Chiều cao (mm) | Float | 2400 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |

### Dòng BOM (13)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_ngang_tren_ngang` | Khung ngang trên | NHOM | Fixed | `XF-F605` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_dung_khoa_da_diem_dung` | Khung đứng - khóa đa điểm | NHOM | Fixed | `XF-F4116` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `canh_cua_khong_lo_vit_khoa_don_d_ngang` | Cánh cửa không lỗ vít - khóa đơn điểm | NHOM | Fixed | `XF-F523` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `canh_cua_khong_lo_vit_khoa_don_d_dung` | Cánh cửa không lỗ vít - khóa đơn điểm | NHOM | Fixed | `XF-F523` | `H_mm` |  | `18` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_ngang` | Nẹp kính | NHOM | Rule | `RULE-NEP-XF63` (nguồn dòng `kinh`) | `W_mm` |  | `items.canh_cua_khong_lo_vit_khoa_don_d_ngang.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_dung` | Nẹp kính | NHOM | Rule | `RULE-NEP-XF63` (nguồn dòng `kinh`) | `H_mm` |  | `items.canh_cua_khong_lo_vit_khoa_don_d_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `do_co_dinh_tren_canh_ngang` | Đố cố định trên cánh | NHOM | Fixed | `XF-F560` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `do_co_dinh_tren_canh_dung` | Đố cố định trên cánh | NHOM | Fixed | `XF-F560` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `khung_ngang_duoi_ray_noi_ngang` | Khung ngang dưới - ray nổi | NHOM | Fixed | `XF-F607` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `op_giua_2_canh_mo_dung` | Ốp giữa 2 cánh mở | NHOM | Fixed | `XF-F520` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `op_giua_2_canh_mo_dung_2` | Ốp giữa 2 cánh mở | NHOM | Fixed | `XF-F520` | `H_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 12 | `op_che_nuoc_mua_ngang` | Ốp che nước mưa | NHOM | Fixed | `XF-F519` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 13 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CDGT-9C-CMECH` (10 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `weight_bearing_roller_silver_banh_xe_duo` | `G050001-01` | Weight bearing roller (Silver) / Bánh xe dưới chịu lực (Bạc) | 1 |  |  | 0 |
| 2 | `guide_roller_silver_banh_xe_tren_dan_huo` | `G050002-01` | Guide Roller (Silver) / Bánh xe trên dẫn hướng (Bạc) | 1 |  |  | 0 |
| 3 | `adjustable_hinge_silver_ban_le_treo_canh` | `G040001-01` | Adjustable hinge (Silver) / Bản lề treo cánh có thể điều chỉnh … | 6 |  |  | 0 |
| 4 | `fixed_hinge_with_handle_silver_ban_le_tr` | `G040002-01` | Fixed Hinge with Handle (Silver) / Bản lề treo cánh không điều … | 1 |  |  | 0 |
| 5 | `fly_screen_handle_silver_tay_xoay_hop_so` | `A010004-01` | Fly Screen Handle (Silver) / Tay Xoay Hộp Số (Bạc) | 1 |  |  | 0 |
| 6 | `bo_vit_truc_tay_nam_berlin_l62_5mm` | `A110184` | Bộ vít + trục tay nắm Berlin, L62.5mm | 1 |  |  | 0 |
| 7 | `than_khoa_canh_phu_cua_gap_truot` | `G020001` | Thân khóa cánh phụ cửa gấp trượt | 1 |  |  | 0 |
| 8 | `dau_chot_canh_phu_cua_gap_truot` | `G070001` | Đầu chốt cánh phụ cửa gấp trượt | 2 |  |  | 0 |
| 9 | `thanh_ren_chot_canh_phu_cua_gap_truot` | `G020005` | Thanh ren chốt cánh phụ cửa gấp trượt | 2 |  |  | 0 |
| 10 | `bo_hit_canh_cua_di_gap_truot` | `G080002` | Bộ hít cánh cửa đi gấp trượt | 2 |  |  | 0 |

**Cần xác nhận:**

- Excel có dòng nhôm chưa có mã Xingfa, chưa đưa vào BOM: dòng 24 (dài `=$H$12`, SL `1`); dòng 25 (dài `=$H$12`, SL `2`); dòng 26 (dài `=$K$7`, SL `1`).

---

<a id="bom-louver-e192-xf55"></a>

## `BOM-LOUVER-E192-XF55` — Louver E-192 - Fix

- Sản phẩm / hãng: `LOUVER` / `XINGFA`. Item đại diện: `LOUVER-E192`. Hệ: `XF55`. Bộ biến: `VS-LOUVER-E192`.
- Bộ phụ kiện mặc định: không có. Nguồn: sheet `LOUVER-E192`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 700 |
| `H_mm` | Chiều cao (mm) | Float | 1000 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |
| `buoc_lam` | Bước lam (mm) | Float | 50 |

### Dòng BOM (8)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_fix_ngang` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_fix_dung` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `do_co_dinh_ngang` | Đố cố định | NHOM | Fixed | `XF-C3203` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `do_co_dinh_dung` | Đố cố định | NHOM | Fixed | `XF-C3203` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `de_chop_chu_z` | Đế chớp chữ Z | NHOM | Fixed | `XF-C1283` | `items.khung_bao_fix_ngang.width` |  | `items.khung_bao_fix_ngang.qty+items.do_co_dinh_ngang.qty*2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `de_chop_chu_z_dung` | Đế chớp chữ Z | NHOM | Fixed | `XF-C1283` | `H_mm` |  | `items.khung_bao_fix_dung.qty+items.do_co_dinh_dung.qty*2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `chop_chu_z_ngang` | Chớp chữ Z | NHOM | Fixed | `XF-E192` | `W_mm` |  | `ROUNDUP((H_mm-2*43)/buoc_lam-1,0)` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

---

<a id="bom-louver-e192-d-xf55"></a>

## `BOM-LOUVER-E192-D-XF55` — Louver E-192 - Lắp trên cửa đi

- Sản phẩm / hãng: `LOUVER` / `XINGFA`. Item đại diện: `LOUVER-E192-D`. Hệ: `XF55`. Bộ biến: `VS-LOUVER-E192-D`.
- Bộ phụ kiện mặc định: không có. Nguồn: sheet `LOUVER-E192-D`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 700 |
| `H_mm` | Chiều cao (mm) | Float | 1000 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |
| `buoc_lam` | Bước lam (mm) | Float | 50 |

### Dòng BOM (8)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_fix_ngang` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `W_mm-2*110` |  | `0` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_fix_dung` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `H_mm-110-80` |  | `0` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `do_co_dinh` | Đố cố định | NHOM | Fixed | `XF-C3203` | `items.khung_bao_fix_ngang.width` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `do_co_dinh_2` | Đố cố định | NHOM | Fixed | `XF-C3203` | `items.khung_bao_fix_dung.width` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `de_chop_chu_z` | Đế chớp chữ Z | NHOM | Fixed | `XF-C1283` | `items.khung_bao_fix_ngang.width` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `de_chop_chu_z_2` | Đế chớp chữ Z | NHOM | Fixed | `XF-C1283` | `items.khung_bao_fix_dung.width` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `chop_chu_z` | Chớp chữ Z | NHOM | Fixed | `XF-E192` | `items.khung_bao_fix_ngang.width` |  | `ROUNDUP((H_mm-2*43)/buoc_lam-1,0)` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

---

<a id="bom-louver-e192-s-xf55"></a>

## `BOM-LOUVER-E192-S-XF55` — Louver E-192 - Lắp trên cửa sổ

- Sản phẩm / hãng: `LOUVER` / `XINGFA`. Item đại diện: `LOUVER-E192-S`. Hệ: `XF55`. Bộ biến: `VS-LOUVER-E192-S`.
- Bộ phụ kiện mặc định: không có. Nguồn: sheet `LOUVER-E192-S`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 700 |
| `H_mm` | Chiều cao (mm) | Float | 1000 |
| `so_do_ngang` | Số đố ngang | Int | 0 |
| `so_do_doc` | Số đố đứng | Int | 0 |
| `buoc_lam` | Bước lam (mm) | Float | 50 |

### Dòng BOM (8)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_fix_ngang` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `W_mm-2*82` |  | `0` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_fix_dung` | Khung bao FIX | NHOM | Fixed | `XF-C3209` | `H_mm-2*82` |  | `0` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `do_co_dinh` | Đố cố định | NHOM | Fixed | `XF-C3203` | `items.khung_bao_fix_ngang.width` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `do_co_dinh_2` | Đố cố định | NHOM | Fixed | `XF-C3203` | `items.khung_bao_fix_dung.width` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `de_chop_chu_z` | Đế chớp chữ Z | NHOM | Fixed | `XF-C1283` | `items.khung_bao_fix_ngang.width` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `de_chop_chu_z_2` | Đế chớp chữ Z | NHOM | Fixed | `XF-C1283` | `items.khung_bao_fix_dung.width` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `chop_chu_z` | Chớp chữ Z | NHOM | Fixed | `XF-E192` | `items.khung_bao_fix_ngang.width` |  | `ROUNDUP((H_mm-2*43)/buoc_lam-1,0)` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

---

<a id="bom-semi-xf65-xf65"></a>

## `BOM-SEMI-XF65-XF65` — Hệ vách dựng Semi Xingfa 65 móc treo

- Sản phẩm / hãng: `CURTAIN_WALL` / `XINGFA`. Item đại diện: `SEMI-XF65`. Hệ: `XF65`. Bộ biến: `VS-SEMI-XF65`.
- Bộ phụ kiện mặc định: không có. Nguồn: sheet `SEMI-XF65`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 5460 |
| `H_mm` | Chiều cao (mm) | Float | 4100 |
| `so_do_ngang` | Số đố ngang | Int | 3 |
| `so_do_doc` | Số đố đứng | Int | 6 |

### Dòng BOM (12)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `do_dung_mat_dung_giau_do_dung` | Đố đứng mặt dựng giấu đố | NHOM | Fixed | `XF-GK261` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `loi_do_dung` | Lõi đố đứng | NHOM | Fixed | `XF-GK267` | `300` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `khung_dan_kinh_dung` | Khung dán kính | NHOM | Fixed | `XF-GK348` | `H_mm` |  | `items.do_dung_mat_dung_giau_do_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `khung_dan_kinh_dung_2` | Khung dán kính | NHOM | Fixed | `XF-GK358` | `H_mm` |  | `items.do_dung_mat_dung_giau_do_dung.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `do_ngang_mat_dung_giau_do_ngang` | Đố ngang mặt dựng giấu đố | NHOM | Fixed | `XF-GK803` | `W_mm` |  | `1+(so_do_ngang-2)` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `do_ngang_mat_dung_giau_do_ngang_2` | Đố ngang mặt dựng giấu đố | NHOM | Fixed | `XF-GK843` | `W_mm` |  | `1` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `op_do_ngang_giau_do_ngang` | Ốp đố ngang giấu đố | NHOM | Fixed | `XF-GK403` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `khung_dan_kinh_ngang` | Khung dán kính | NHOM | Fixed | `XF-GK208` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `khung_dan_kinh_ngang_2` | Khung dán kính | NHOM | Fixed | `XF-GK218` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 10 | `bat_lien_ket_do_ngang_voi_do_dun` | Bát liên kết đố ngang với đố đứng | NHOM | Fixed | `XF-GK-1375` | `30` |  | `((so_do_doc-1)*so_do_ngang*2)` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 11 | `chot_bat_lien_ket_do_ngang_voi_d` | Chốt bát liên kết đố ngang với đố đứng | NHOM | Fixed | `XF-GK-805` | `30` |  | `items.bat_lien_ket_do_ngang_voi_do_dun.qty` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 12 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

---

<a id="bom-stick-xf65-xf65"></a>

## `BOM-STICK-XF65-XF65` — Hệ vách dựng lộ đố XF65

- Sản phẩm / hãng: `CURTAIN_WALL` / `XINGFA`. Item đại diện: `STICK-XF65`. Hệ: `XF65`. Bộ biến: `VS-STICK-XF65`.
- Bộ phụ kiện mặc định: không có. Nguồn: sheet `STICK-XF65`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 6770 |
| `H_mm` | Chiều cao (mm) | Float | 3800 |
| `so_do_ngang` | Số đố ngang | Int | 3 |
| `so_do_doc` | Số đố đứng | Int | 6 |

### Dòng BOM (9)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `do_nhom_ngang_80_dung` | Đố nhôm ngang 80 | NHOM | Fixed | `XF-GK461` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `do_nhom_ngang_80_ngang` | Đố nhôm ngang 80 | NHOM | Fixed | `XF-GK461` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `hop_bien` | Hộp biên | NHOM | Fixed | `XF-DT0102` | `(W_mm+H_mm)` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `thanh_tang_cung_59x59_5mm` | Thanh tăng cứng 59x59.5mm | NHOM | Fixed | `XF-HDM65` | `30` |  | `so_do_ngang*so_do_doc*2-so_do_ngang*2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `nep_kinh_9_6mm_dung` | Nẹp kính 9.6mm | NHOM | Fixed | `XF-HDM654` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `nep_kinh_9_6mm_ngang` | Nẹp kính 9.6mm | NHOM | Fixed | `XF-HDM654` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 7 | `nap_chup_26_5mm_dung` | Nắp chụp 26.5mm | NHOM | Fixed | `XF-HDM653` | `H_mm` |  | `so_do_doc` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 8 | `nap_chup_26_5mm_ngang` | Nắp chụp 26.5mm | NHOM | Fixed | `XF-HDM653` | `W_mm` |  | `so_do_ngang` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 9 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

---

<a id="bom-cw-cs-xf65"></a>

## `BOM-CW-CS-XF65` — Hệ cửa sổ trên vách dựng

- Sản phẩm / hãng: `WINDOW` / `XINGFA`. Item đại diện: `CW-CS`. Hệ: `XF65`. Bộ biến: `VS-CW-CS`.
- Bộ phụ kiện mặc định: `ACC-CW-CS-DRAHO`. Nguồn: sheet `CW-CS`.

### Biến đầu vào

| Biến | Ý nghĩa | Loại | Giá trị mẫu / lựa chọn |
|---|---|---|---|
| `W_mm` | Chiều rộng (mm) | Float | 1200 |
| `H_mm` | Chiều cao (mm) | Float | 1900 |
| `loai_ban_le` | Loại bản lề | Select, người dùng chọn ở Pricing Center | Chữ A; Bản lề Cối |

### Dòng BOM (6)

| # | slug | Diễn giải | Nhóm | Chọn mã | Mã / quy tắc | width | height | qty | show_condition | calc_pattern | cost_bucket |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `khung_bao_cua_so_vach_dung_ngang` | Khung bao cửa sổ vách dựng | NHOM | Fixed | `XF-GK1295` | `W_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 2 | `khung_bao_cua_so_vach_dung_dung` | Khung bao cửa sổ vách dựng | NHOM | Fixed | `XF-GK1295` | `H_mm` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 3 | `khung_canh_cua_so_vach_dung_ngang` | Khung cánh cửa sổ vách dựng | NHOM | Fixed | `XF-GK1365` | `W_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 4 | `khung_canh_cua_so_vach_dung_dung` | Khung cánh cửa sổ vách dựng | NHOM | Fixed | `XF-GK1365` | `H_mm-2*24` |  | `2` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 5 | `ke_goc_cua_so_vach_dung` | Ke góc cửa sổ vách dựng | NHOM | Fixed | `XF-GK1215` | `50` |  | `4` |  | LENGTH_TO_WEIGHT | VL_NHOM |
| 6 | `kinh` | Kính | KINH | Fixed | `KINH-01` (đại diện) | `W_mm-86` | `H_mm-86` | `1` |  | AREA | VL_KINH |

### Bộ phụ kiện `ACC-CW-CS-DRAHO` (9 dòng)

Dòng để trống hai cột lựa chọn thì luôn tính. `calc_pattern = COUNT`, `cost_bucket = VL_PK`.

| # | slug | item_code | Tên | qty | selection_group | selection_value | is_required |
|---|---|---|---|---|---|---|---|
| 1 | `ban_le_a` | `FJ600A-16` | Bản lề A | 2 | `loai_ban_le` | Chữ A | 1 |
| 2 | `ban_le_coi_cua_so_mau` | `CJ6` | Bản lề cối cửa sổ, màu | 2 | `loai_ban_le` | Bản lề Cối | 1 |
| 3 | `han_vi_chong_sao_12_ben_trai` | `SC320-12L` | Hạn vị chống sao 12", bên trái | 1 |  |  | 0 |
| 4 | `han_vi_chong_sao_12_ben_phai` | `SC320-12R` | Hạn vị chống sao 12", bên phải | 1 |  |  | 0 |
| 5 | `tay_nam_da_diem_cua_so_kl_mau` | `LCZS3319` | Tay nắm đa điểm cửa sổ, KL, màu | 1 |  |  | 0 |
| 6 | `dem_chong_xe_mau_den` | `1630FJS-16` | Đệm chống xệ, màu đen | 4 |  |  | 0 |
| 7 | `diem_khoa_bien` | `N40` | Điểm khóa biên | 2 |  |  | 0 |
| 8 | `vau_ham` | `SK37` | Vấu hãm cửa 1 cánh | 2 |  |  | 0 |
| 9 | `bo_chuyen_dong` | `ZCD75` | Bộ chuyển động | 1 |  |  | 0 |