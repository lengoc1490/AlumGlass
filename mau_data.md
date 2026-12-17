# Dữ liệu mẫu AlumGlass từ 4 file Excel (Xingfa, Đông Á, Draho)

> **Nguồn:** `xingfa_profile.xlsm`, `Catalogue_Nhom_Dong_A_2022.xlsm`, `draho_phu_kien.xlsm`, `Bao-gia-Phu-kien-DRAHO.xlsx`. Mọi số liệu trong tài liệu được đếm và tính trực tiếp từ 4 file. Cách đặt mã, nhóm, hãng là **đề xuất**, chưa nạp thử vào site; cột nào file không có thì ghi rõ "cần bổ sung".
> **Cách đọc:** dữ liệu nhỏ (Xingfa, Draho) đưa **đủ**; dữ liệu lớn (Đông Á 2.389 dòng) đưa **mẫu đại diện** kèm số liệu toàn bộ. Khối `csv` copy được vào Data Import của Frappe (cột đặt theo tên field).

## Mục lục

- 0. Tóm tắt
- 1. Bốn file có gì và đi vào DocType nào
- 2. Quy ước chuyển đổi đề xuất
- 3. Dữ liệu nền: Brand, Item Group, UOM, AL Profile System
- 4. Nhôm Xingfa (`Item`)
- 5. Nhôm Đông Á (`Item`)
- 6. Nẹp kính theo độ dày kính (`AL Rule`)
- 7. Phụ kiện Draho: `Item`, `Item Price`, `AL Accessory Set`
- 8. Điểm dữ liệu cần quyết định
- 9. Thứ tự nạp
- Phụ lục A. 23 phương án báo giá Draho đầy đủ

---

## 0. Tóm tắt

| Nguồn | Nội dung | Số liệu |
|-------|----------|---------|
| Xingfa | Danh sách profile theo 8 sheet, kèm tỷ trọng kg/m và bảng nẹp kính | 142 dòng, **139 mã khác nhau**, 6 hệ nhôm; 40 dòng nẹp kính |
| Đông Á | Catalogue 2022, 45 sheet hệ nhôm và 1 sheet "Mặt cắt tiêu biểu" | 2.389 dòng, **2.194 mã mới khác nhau**; 161 mã xuất hiện từ 2 lần, trong đó **69 mã mâu thuẫn** tên hoặc tỷ trọng |
| Draho | Danh mục phụ kiện, phương án theo sản phẩm, báo giá | 40 + 437 mã trong danh mục; 16 sản phẩm × phương án; báo giá **23 phương án, 223 dòng, 90 mã có giá** |
| Báo giá `.xlsx` | Bản riêng của bảng báo giá | Trùng từng ô với sheet "Bảng 7" của `draho_phu_kien.xlsm` (đã so sánh) |

Bốn điều quan trọng nhất:

1. **Không file nào có giá nhôm.** Xingfa và Đông Á chỉ có tỷ trọng kg/m. Giá nhôm theo kg vẫn phải lấy từ nơi khác (seed demo đang dùng 113.000 làm ví dụ).
2. **Báo giá Draho ghi ngày 22/05/2023**, giá giao kho HCM, **chưa gồm VAT 10 %**. 16 mã xuất hiện với hai mức giá khác nhau ở các phương án khác nhau (mục 7.2).
3. **Hai nguồn phụ kiện Draho không khớp nhau:** bảng "Phương án phụ kiện" (Bảng 3) và báo giá dùng mã khác nhau cho cùng một sản phẩm (ví dụ cửa đi 2 cánh XF55 dùng `PM-27-Series` ở bảng 3 nhưng `PM-23` ở báo giá). Bộ phụ kiện mẫu dựng từ **báo giá** vì có đơn giá.
4. **Đông Á có 69 mã mới bị gán cho hai món khác nhau** (ví dụ `DY552023100` vừa là "Đối đầu 4 cánh" 0,337 kg/m vừa là "Chắn nước" 0,136 kg/m). Cần sửa nguồn trước khi nạp.

---

## 1. Bốn file có gì và đi vào DocType nào

| File | Sheet | Nội dung | Số dòng dữ liệu | Đích trong AlumGlass |
|------|-------|----------|----------------:|----------------------|
| `xingfa_profile.xlsm` | 8 sheet "Hệ …" (cột A–G) | Mã profile, tên, độ dày, hệ nhôm, kg/m | 142 | `Item` (nhóm `NHOM_XINGFA`) |
| | cùng 8 sheet (cột H–M) | Nẹp kính theo độ dày kính | 40 | `AL Rule` loại THRESHOLD, kết quả là item |
| `Catalogue_Nhom_Dong_A_2022.xlsm` | "Danh sách sản phẩm" | 46 hệ, tên sheet, trang catalogue | 46 | `AL Profile System` |
| | 45 sheet hệ + "Mặt cắt tiêu biểu" | Mã mới, mã cũ, tên, độ dày, hệ, kg/m | 2.389 | `Item` (nhóm `NHOM_DONGA`) |
| `draho_phu_kien.xlsm` | Bảng 1, 5 | Mã phụ kiện, tên Anh/Việt | 40 + 438 | `Item` (nhóm `ACCESSORY`) |
| | Bảng 2, 3 | 16 sản phẩm, phụ kiện và số lượng từng sản phẩm (phương án có SL = 0) | 16 + 186 | tham chiếu cho `AL Accessory Set` |
| | Bảng 4 | Phương án thay thế theo vị trí sử dụng | 70 | ghi chú tùy chọn của dòng phụ kiện |
| | Bảng 6 | 33 phương án theo hệ (NKND, WK, PTL, PM…) | 291 | tham chiếu, chưa có giá |
| | Bảng 7 | **Báo giá**: 23 phương án, mã, số lượng, màu, ĐVT, đơn giá | 223 | `Item Price` + `AL Accessory Set` |
| `Bao-gia-Phu-kien-DRAHO.xlsx` | 1 sheet | Trùng Bảng 7 | 223 | — |

Các cột **Hình ảnh** và **Đường dẫn ảnh** (`D:\Ngoc\catalog\…` ở Đông Á và Draho, `/private/files/….jpg` ở Xingfa) không đưa vào dữ liệu mẫu; đường dẫn `D:\` là ổ đĩa máy cá nhân, không dùng được trên server.

---

## 2. Quy ước chuyển đổi đề xuất

| Thuộc tính | Xingfa | Đông Á | Draho (phụ kiện) |
|-----------|--------|--------|------------------|
| `item_code` | `XF-<mã profile>` (vd `XF-C3328`) | **Mã mới** của catalogue (vd `DY330028200`) | `DH-<mã báo giá làm sạch>` (vd `DH-F58A-F57EU30`) |
| `item_name` | tên profile + độ dày | tên profile + độ dày | tên trên báo giá + mã gốc |
| `item_group` | `NHOM_XINGFA` (đã có) | `NHOM_DONGA` (tạo, cha `NHOM_PROFILE`) | `ACCESSORY` (đã có) |
| `brand` | `XINGFA` (đã có) | `DONGA` (tạo) | `DRAHO` (tạo) |
| `stock_uom` | `Kg` | `Kg` | `Nos` (báo giá ghi `pcs`) hoặc `Set` |
| `weight_per_unit` | cột "Tỷ trọng (Kg/m)" | cột "Tỷ trọng (Kg/m)" | để trống |
| Mã cũ / mã gốc | — | đưa vào `description` | mã gốc ghi trong `description` |

- Engine đọc trọng lượng từ **`Item.weight_per_unit`** (`bom_orchestrator.py` truy vấn field này); field tùy chỉnh `al_weight_per_m` có trong `custom_fields.py` nhưng tôi không thấy engine dùng. Vì vậy dữ liệu mẫu ghi kg/m vào `weight_per_unit`, đúng cách seed demo làm (`XF55-KB-20` = 1,257 trùng `C3328`).
- **Mã làm sạch của Draho:** ký tự ngoài chữ, số, `.`, `-` đổi thành `-` (`79#47/32B` → `79-47-32B`; `FB521 (L=500)` → `FB521-L-500`). Mã gốc giữ trong `description` để tra lại. Hai cách viết `TL-1 (TLG-4.5EG)` và `TL-1 ( TLG-4.5EG)` được coi là một mã.
- **Item Price:** `price_list = Standard Selling`, `currency = VND`, `selling = 1` giống seed, vì engine lấy bảng giá từ Selling Settings. Giá báo giá Draho **chưa VAT**, hợp với cách AlumGlass cộng VAT riêng ở Cost Template.

---

## 3. Dữ liệu nền

### 3.1 Brand, Item Group, UOM

| DocType | Bản ghi | Trạng thái | Ghi chú |
|---------|---------|-----------|---------|
| `Brand` | `XINGFA` | đã có trong seed | |
| `Brand` | `DONGA` | **tạo mới** | Đông Á |
| `Brand` | `DRAHO` | **tạo mới** | |
| `Item Group` | `NHOM_XINGFA`, `ACCESSORY` | đã có | |
| `Item Group` | `NHOM_DONGA` | **tạo mới** | `parent_item_group = NHOM_PROFILE` |
| `UOM` | `Kg`, `m`, `m2` | đã có | |
| `UOM` | `Nos`, `Set` | chuẩn ERPNext | kiểm tra đã bật |
| `AL Material Category` | `NHOM`, `PK` | đã có | `NHOM` có trọng lượng, `PK` đếm theo cái |

### 3.2 `AL Profile System` — 6 hệ Xingfa

| `system_code` | Tên hệ | `brand` | Số mã | Sheet nguồn | Ghi chú |
|---------------|--------|---------|------:|-------------|---------|
| `XF55` | Xingfa hệ 55 | `XINGFA` | 51 | CS lùa, CS mở quay, CĐ mở quay | seed đang dùng mã `XINGFA_55` cho hệ này |
| `XF55-100` | Xingfa hệ 55 bản 100 phào chỉ | `XINGFA` | 16 | Bản 100 phào chỉ |  |
| `XF100` | Xingfa hệ 100 cửa lùa | `XINGFA` | 5 | Cửa lùa 100 |  |
| `XF-P176` | Xingfa P176 bản lề sàn | `XINGFA` | 12 | P176 bản lề sàn |  |
| `XF63` | Xingfa hệ 63 xếp trượt | `XINGFA` | 16 | Xếp trượt 63 |  |
| `XF65` | Xingfa hệ 65 mặt dựng | `XINGFA` | 39 | Mặt dựng 65 |  |

Các offset (`OFFSET_FRAME`, `OFFSET_GLASS`…) nằm trong bảng con `system_variables` của `AL Profile System`; **file không có** dữ liệu này nên cần bổ sung từ bản vẽ kỹ thuật. Hệ Đông Á xem mục 5.1.

---

## 4. Nhôm Xingfa (`Item`)

### 4.1 Số liệu

| Hệ | Số mã | Độ dày (mm) | kg/m nhỏ nhất | kg/m lớn nhất |
|----|------:|------------|--------------:|--------------:|
| `XF55` | 51 | 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 1.9, 2.0, 2.2, 2.3 | 0.139 | 4.957 |
| `XF55-100` | 16 | 1.0, 1.2, 1.4, 1.6, 2.0 | 0.346 | 2.09 |
| `XF100` | 5 | 1.5, 1.6, 1.8 | 0.79 | 2.546 |
| `XF-P176` | 12 | 0.8, 0.9, 1.0, 1.4, 1.5, 2.0 | 0.109 | 3.002 |
| `XF63` | 16 | 1.0, 1.2, 1.3, 1.5, 1.7, 2.0, 3.0, 4.0 | 0.117 | 5.228 |
| `XF65` | 39 | 1.2, 1.3, 1.4, 1.5, 1.8, 2.0, 2.5, 3.0, 3.5, 5.9, 6.4 | 0.106 | 3.251 |

- 142 dòng nguồn thành **139 mã**: `E17523` xuất hiện ở "CS mở quay" và "P176", `F347` ở "CS mở quay", "P176" và "Xếp trượt 63". Giá trị giống hệt nhau nên giữ một bản (hệ lấy theo sheet đầu tiên).
- 5 mã **không có độ dày**: `C1687`, `C1757`, `C1697`, `F347`, `F417` (các ke, thanh nối).

### 4.2 Dữ liệu `Item` (đủ 139 mã)

```csv
item_code,item_name,item_group,brand,stock_uom,weight_per_unit,is_stock_item,description
XF-C3328,Khung cửa đi mở quay 2.0mm,NHOM_XINGFA,XINGFA,Kg,1.257,1,Hệ XF55; mã gốc C3328; nguồn: CĐ mở quay
XF-C18772,Cánh cửa đi mở ngoài (không gẫn) 2.0mm,NHOM_XINGFA,XINGFA,Kg,1.431,1,Hệ XF55; mã gốc C18772; nguồn: CĐ mở quay
XF-C18782,Cánh cửa đi mở trong (không gẫn) 2.0mm,NHOM_XINGFA,XINGFA,Kg,1.431,1,Hệ XF55; mã gốc C18782; nguồn: CĐ mở quay
XF-C6614,Cánh cửa đi ngang dưới (không gẫn) 2.0mm,NHOM_XINGFA,XINGFA,Kg,2.014,1,Hệ XF55; mã gốc C6614; nguồn: CĐ mở quay
XF-C44508,Khung cửa đi mở quay 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.927,1,Hệ XF55; mã gốc C44508; nguồn: CĐ mở quay
XF-C112572,Cánh cửa đi mở ngoài 1.4mm (không gẫn),NHOM_XINGFA,XINGFA,Kg,1.141,1,Hệ XF55; mã gốc C112572; nguồn: CĐ mở quay
XF-C112562,Cánh cửa đi mở trong 1.4mm (không gẫn),NHOM_XINGFA,XINGFA,Kg,1.141,1,Hệ XF55; mã gốc C112562; nguồn: CĐ mở quay
XF-C3304,Cánh cửa đi ngang dưới 2.0mm,NHOM_XINGFA,XINGFA,Kg,2.023,1,Hệ XF55; mã gốc C3304; nguồn: CĐ mở quay
XF-C112592,Cánh cửa đi mở ngoài (không gẫn) 1.9mm,NHOM_XINGFA,XINGFA,Kg,2.172,1,Hệ XF55; mã gốc C112592; nguồn: CĐ mở quay
XF-C119652,Cánh cửa đi mở trong (không gẫn) 1.9mm,NHOM_XINGFA,XINGFA,Kg,2.161,1,Hệ XF55; mã gốc C119652; nguồn: CĐ mở quay
XF-C38032,Cánh cửa đi ngang dưới 2.0mm,NHOM_XINGFA,XINGFA,Kg,2.26,1,Hệ XF55; mã gốc C38032; nguồn: CĐ mở quay
XF-C3303,Cánh cửa đi mở ngoài 2.0mm,NHOM_XINGFA,XINGFA,Kg,1.441,1,Hệ XF55; mã gốc C3303; nguồn: CĐ mở quay
XF-C3332,Cánh cửa đi mở trong 2.0mm,NHOM_XINGFA,XINGFA,Kg,1.442,1,Hệ XF55; mã gốc C3332; nguồn: CĐ mở quay
XF-C22900,Ốp đáy cánh cửa đi 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.476,1,Hệ XF55; mã gốc C22900; nguồn: CĐ mở quay
XF-C3329,Ốp đáy cánh cửa đi 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.428,1,Hệ XF55; mã gốc C3329; nguồn: CĐ mở quay
XF-C3246,Nẹp kính 25-33mm 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.216,1,Hệ XF55; mã gốc C3246; nguồn: CĐ mở quay
XF-C3286,Nẹp kính 22-24mm 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.223,1,Hệ XF55; mã gốc C3286; nguồn: CĐ mở quay
XF-C3236,Nẹp kính 11-21mm 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.227,1,Hệ XF55; mã gốc C3236; nguồn: CĐ mở quay
XF-C3295,Nẹp kính 5-10mm 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.271,1,Hệ XF55; mã gốc C3295; nguồn: CĐ mở quay
XF-C3291,Nẹp kính 22-24mm 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.206,1,Hệ XF55; mã gốc C3291; nguồn: CĐ mở quay
XF-C3225,Nẹp kính 9-21mm 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.211,1,Hệ XF55; mã gốc C3225; nguồn: CĐ mở quay
XF-C3296,Nẹp kính 5-8mm 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.237,1,Hệ XF55; mã gốc C3296; nguồn: CĐ mở quay
XF-D47680,Ngưỡng cửa đi 1.3mm,NHOM_XINGFA,XINGFA,Kg,0.408,1,Hệ XF55; mã gốc D47680; nguồn: CĐ mở quay
XF-C3318,Khung cửa sổ mở quay 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.876,1,Hệ XF55; mã gốc C3318; nguồn: CS mở quay
XF-C8092,Cánh cửa sổ mở quay 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.064,1,Hệ XF55; mã gốc C8092; nguồn: CS mở quay
XF-C70812,Cánh cửa sổ mở quay (không gẫn) 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.053,1,Hệ XF55; mã gốc C70812; nguồn: CS mở quay
XF-C3209,Khung vách kính 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.802,1,Hệ XF55; mã gốc C3209; nguồn: CS mở quay
XF-C3203,Đố cố định 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.95,1,Hệ XF55; mã gốc C3203; nguồn: CS mở quay
XF-C124623,Đố cố định trên khung 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.066,1,Hệ XF55; mã gốc C124623; nguồn: CS mở quay
XF-E1283,Khung lá sách 1.2mm,NHOM_XINGFA,XINGFA,Kg,0.29,1,Hệ XF55; mã gốc E1283; nguồn: CS mở quay
XF-E192,Lá sách 1.2mm,NHOM_XINGFA,XINGFA,Kg,0.317,1,Hệ XF55; mã gốc E192; nguồn: CS mở quay
XF-C25899,Khung đảo chiều 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.727,1,Hệ XF55; mã gốc C25899; nguồn: CS mở quay
XF-C22903,Đố động cửa đi và cửa sổ 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.891,1,Hệ XF55; mã gốc C22903; nguồn: CS mở quay
XF-C3300,Nối khung 2mm 2.0mm,NHOM_XINGFA,XINGFA,Kg,0.347,1,Hệ XF55; mã gốc C3300; nguồn: CS mở quay
XF-C3310,Nối khung 30mm 1.6mm,NHOM_XINGFA,XINGFA,Kg,1.308,1,Hệ XF55; mã gốc C3310; nguồn: CS mở quay
XF-C3326,Nối góc 90 2.2mm,NHOM_XINGFA,XINGFA,Kg,1.275,1,Hệ XF55; mã gốc C3326; nguồn: CS mở quay
XF-C910,Nối góc 135° 1.8mm,NHOM_XINGFA,XINGFA,Kg,0.916,1,Hệ XF55; mã gốc C910; nguồn: CS mở quay
XF-F077,Pano 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.664,1,Hệ XF55; mã gốc F077; nguồn: CS mở quay
XF-E17523,Pano 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.605,1,Hệ XF55; mã gốc E17523; nguồn: CS mở quay
XF-C459,Thanh truyền khoá 2.3mm,NHOM_XINGFA,XINGFA,Kg,0.139,1,Hệ XF55; mã gốc C459; nguồn: CS mở quay
XF-B507,Nan dán trang trí 1.1mm,NHOM_XINGFA,XINGFA,Kg,0.15,1,Hệ XF55; mã gốc B507; nguồn: CS mở quay
XF-C1687,"Ke khung cửa sổ, vách kính",NHOM_XINGFA,XINGFA,Kg,3.134,1,Hệ XF55; mã gốc C1687; nguồn: CS mở quay
XF-C1757,Ke khung đảo chiều,NHOM_XINGFA,XINGFA,Kg,2.167,1,Hệ XF55; mã gốc C1757; nguồn: CS mở quay
XF-C1697,Ke cánh cửa sổ,NHOM_XINGFA,XINGFA,Kg,2.436,1,Hệ XF55; mã gốc C1697; nguồn: CS mở quay
XF-F347,Ke khung và cánh cửa đi,NHOM_XINGFA,XINGFA,Kg,4.957,1,Hệ XF55; mã gốc F347; nguồn: CS mở quay
XF-D23151,Khung cửa sổ lùa 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.949,1,Hệ XF55; mã gốc D23151; nguồn: CS lùa
XF-D45482,Khung cửa sổ lùa 3 ray 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.467,1,Hệ XF55; mã gốc D45482; nguồn: CS lùa
XF-D23156,Cánh cửa sổ lùa 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.936,1,Hệ XF55; mã gốc D23156; nguồn: CS lùa
XF-D23157,Ốp cánh cửa sổ lùa 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.365,1,Hệ XF55; mã gốc D23157; nguồn: CS lùa
XF-D23158,Ốp đối đầu cửa 4 cánh 1.3mm,NHOM_XINGFA,XINGFA,Kg,0.229,1,Hệ XF55; mã gốc D23158; nguồn: CS lùa
XF-D23159,Ốp chắn nước mưa 1.6mm,NHOM_XINGFA,XINGFA,Kg,0.279,1,Hệ XF55; mã gốc D23159; nguồn: CS lùa
XF-C38019,Khung cửa đi mở quay 2.0mm,NHOM_XINGFA,XINGFA,Kg,2.057,1,Hệ XF55-100; mã gốc C38019; nguồn: Bản 100 phào chỉ
XF-C38038,Khung cửa sổ mở quay 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.421,1,Hệ XF55-100; mã gốc C38038; nguồn: Bản 100 phào chỉ
XF-C38039,Khung vách kính 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.375,1,Hệ XF55-100; mã gốc C38039; nguồn: Bản 100 phào chỉ
XF-C48954,Đố cố định 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.521,1,Hệ XF55-100; mã gốc C48954; nguồn: Bản 100 phào chỉ
XF-C48949,Khung vách kính 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.272,1,Hệ XF55-100; mã gốc C48949; nguồn: Bản 100 phào chỉ
XF-C48953,Đố cố định 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.405,1,Hệ XF55-100; mã gốc C48953; nguồn: Bản 100 phào chỉ
XF-C48945,Nẹp phụ 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.346,1,Hệ XF55-100; mã gốc C48945; nguồn: Bản 100 phào chỉ
XF-C38010,Nối khung 2mm 2.0mm,NHOM_XINGFA,XINGFA,Kg,0.817,1,Hệ XF55-100; mã gốc C38010; nguồn: Bản 100 phào chỉ
XF-F12991,Nối phào khung cửa đi mở quay 1.2mm,NHOM_XINGFA,XINGFA,Kg,1.778,1,Hệ XF55-100; mã gốc F12991; nguồn: Bản 100 phào chỉ
XF-F13001,"Nối phào khung cửa sổ mở quay, vách kính 1.2mm",NHOM_XINGFA,XINGFA,Kg,1.621,1,Hệ XF55-100; mã gốc F13001; nguồn: Bản 100 phào chỉ
XF-F13021,Đế phào chỉ 1.6mm,NHOM_XINGFA,XINGFA,Kg,0.657,1,Hệ XF55-100; mã gốc F13021; nguồn: Bản 100 phào chỉ
XF-D87836,Nối phào cho đố chia khung cửa sổ mở quay 1.2mm,NHOM_XINGFA,XINGFA,Kg,1.559,1,Hệ XF55-100; mã gốc D87836; nguồn: Bản 100 phào chỉ
XF-C161393,Đố chia khung cửa mở quay 1.4mm,NHOM_XINGFA,XINGFA,Kg,1.665,1,Hệ XF55-100; mã gốc C161393; nguồn: Bản 100 phào chỉ
XF-F13011,Phào chỉ 1.2mm,NHOM_XINGFA,XINGFA,Kg,0.643,1,Hệ XF55-100; mã gốc F13011; nguồn: Bản 100 phào chỉ
XF-D86750,Pano 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.356,1,Hệ XF55-100; mã gốc D86750; nguồn: Bản 100 phào chỉ
XF-C48980,Nối góc 90° 2.0mm,NHOM_XINGFA,XINGFA,Kg,2.09,1,Hệ XF55-100; mã gốc C48980; nguồn: Bản 100 phào chỉ
XF-D78301,Khung bao cửa lùa 1.6mm,NHOM_XINGFA,XINGFA,Kg,1.797,1,Hệ XF100; mã gốc D78301; nguồn: Cửa lùa 100
XF-D81281,Khung bao cửa lùa (3 ray) 1.6mm,NHOM_XINGFA,XINGFA,Kg,2.546,1,Hệ XF100; mã gốc D81281; nguồn: Cửa lùa 100
XF-D86998,Ốp vách kính cửa lùa (3 ray) 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.79,1,Hệ XF100; mã gốc D86998; nguồn: Cửa lùa 100
XF-D83158,Ray cửa lùa 1.6mm,NHOM_XINGFA,XINGFA,Kg,1.666,1,Hệ XF100; mã gốc D83158; nguồn: Cửa lùa 100
XF-D81291,Ray cửa lùa (3 ray) 1.8mm,NHOM_XINGFA,XINGFA,Kg,2.462,1,Hệ XF100; mã gốc D81291; nguồn: Cửa lùa 100
XF-H596479,Khung nhôm hộp 200x50 2.0mm,NHOM_XINGFA,XINGFA,Kg,2.697,1,Hệ XF-P176; mã gốc H596479; nguồn: P176 bản lề sàn
XF-F08022,Nắp ốp cánh cửa bản lề sàn 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.313,1,Hệ XF-P176; mã gốc F08022; nguồn: P176 bản lề sàn
XF-C77485,Đế nẹp 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.232,1,Hệ XF-P176; mã gốc C77485; nguồn: P176 bản lề sàn
XF-C77495,Đế nẹp 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.388,1,Hệ XF-P176; mã gốc C77495; nguồn: P176 bản lề sàn
XF-C77505,Đế nẹp 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.4,1,Hệ XF-P176; mã gốc C77505; nguồn: P176 bản lề sàn
XF-D86430,Phào chỉ 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.502,1,Hệ XF-P176; mã gốc D86430; nguồn: P176 bản lề sàn
XF-D86440,Đế phào chỉ 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.218,1,Hệ XF-P176; mã gốc D86440; nguồn: P176 bản lề sàn
XF-D92606,Cánh cửa bản lề sàn 2.0mm,NHOM_XINGFA,XINGFA,Kg,3.002,1,Hệ XF-P176; mã gốc D92606; nguồn: P176 bản lề sàn
XF-D1298,Nẹp kính 19-23mm 0.8mm,NHOM_XINGFA,XINGFA,Kg,0.109,1,Hệ XF-P176; mã gốc D1298; nguồn: P176 bản lề sàn
XF-C241,Nẹp kính 16-18mm 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.142,1,Hệ XF-P176; mã gốc C241; nguồn: P176 bản lề sàn
XF-D1168,Nẹp kính 12-15mm 0.9mm,NHOM_XINGFA,XINGFA,Kg,0.13,1,Hệ XF-P176; mã gốc D1168; nguồn: P176 bản lề sàn
XF-C295,Nẹp kính 5-11mm 0.9mm,NHOM_XINGFA,XINGFA,Kg,0.15,1,Hệ XF-P176; mã gốc C295; nguồn: P176 bản lề sàn
XF-F605,Khung ngang trên 3.0mm,NHOM_XINGFA,XINGFA,Kg,3.107,1,Hệ XF63; mã gốc F605; nguồn: Xếp trượt 63
XF-F607,Ray ngang dưới 1.5mm,NHOM_XINGFA,XINGFA,Kg,1.053,1,Hệ XF63; mã gốc F607; nguồn: Xếp trượt 63
XF-F2435,Ray ngang dưới 2.0mm,NHOM_XINGFA,XINGFA,Kg,1.351,1,Hệ XF63; mã gốc F2435; nguồn: Xếp trượt 63
XF-E26509,Ray ngang dưới 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.302,1,Hệ XF63; mã gốc E26509; nguồn: Xếp trượt 63
XF-F606,Khung đứng 1.5mm,NHOM_XINGFA,XINGFA,Kg,1.027,1,Hệ XF63; mã gốc F606; nguồn: Xếp trượt 63
XF-F4116,Khung đứng 1.5mm,NHOM_XINGFA,XINGFA,Kg,1.056,1,Hệ XF63; mã gốc F4116; nguồn: Xếp trượt 63
XF-F523,Cánh cửa đi đơn điểm 1.5mm,NHOM_XINGFA,XINGFA,Kg,1.254,1,Hệ XF63; mã gốc F523; nguồn: Xếp trượt 63
XF-F5017,Cánh cửa đi đa điểm 1.5mm,NHOM_XINGFA,XINGFA,Kg,1.307,1,Hệ XF63; mã gốc F5017; nguồn: Xếp trượt 63
XF-F560,Đố cố định 1.5mm,NHOM_XINGFA,XINGFA,Kg,1.142,1,Hệ XF63; mã gốc F560; nguồn: Xếp trượt 63
XF-F520,Ốp cánh cửa đi 1.3mm,NHOM_XINGFA,XINGFA,Kg,0.241,1,Hệ XF63; mã gốc F520; nguồn: Xếp trượt 63
XF-F519,Nẹp chắn nước mưa 1.2mm,NHOM_XINGFA,XINGFA,Kg,0.117,1,Hệ XF63; mã gốc F519; nguồn: Xếp trượt 63
XF-F6029,Nẹp kính 13-23mm 1.7mm,NHOM_XINGFA,XINGFA,Kg,0.276,1,Hệ XF63; mã gốc F6029; nguồn: Xếp trượt 63
XF-F521,Nẹp kính 5-12mm 1.0mm,NHOM_XINGFA,XINGFA,Kg,0.222,1,Hệ XF63; mã gốc F521; nguồn: Xếp trượt 63
XF-F608,Pát liên kết khung ngang trên 4.0mm,NHOM_XINGFA,XINGFA,Kg,1.44,1,Hệ XF63; mã gốc F608; nguồn: Xếp trượt 63
XF-F609,Pát liên kết khung ngang dưới 4.0mm,NHOM_XINGFA,XINGFA,Kg,1.377,1,Hệ XF63; mã gốc F609; nguồn: Xếp trượt 63
XF-F417,Ke cánh cửa đi đơn điểm,NHOM_XINGFA,XINGFA,Kg,5.228,1,Hệ XF63; mã gốc F417; nguồn: Xếp trượt 63
XF-GK461,Thanh đứng (kính đơn) 2.5mm,NHOM_XINGFA,XINGFA,Kg,2.138,1,Hệ XF65; mã gốc GK461; nguồn: Mặt dựng 65
XF-GK471,Thanh đứng (kính đơn) 2.5mm,NHOM_XINGFA,XINGFA,Kg,2.281,1,Hệ XF65; mã gốc GK471; nguồn: Mặt dựng 65
XF-GK481,Thanh đứng (kính đơn) 2.5mm,NHOM_XINGFA,XINGFA,Kg,2.424,1,Hệ XF65; mã gốc GK481; nguồn: Mặt dựng 65
XF-GK491,Thanh đứng (kính đơn) 2.5mm,NHOM_XINGFA,XINGFA,Kg,2.567,1,Hệ XF65; mã gốc GK491; nguồn: Mặt dựng 65
XF-GK501,Thanh đứng (kính đơn) 2.5mm,NHOM_XINGFA,XINGFA,Kg,2.711,1,Hệ XF65; mã gốc GK501; nguồn: Mặt dựng 65
XF-GK511,Thanh đứng (kính đơn) 2.5mm,NHOM_XINGFA,XINGFA,Kg,3.105,1,Hệ XF65; mã gốc GK511; nguồn: Mặt dựng 65
XF-GK521,Thanh đứng (kính đơn) 2.5mm,NHOM_XINGFA,XINGFA,Kg,3.251,1,Hệ XF65; mã gốc GK521; nguồn: Mặt dựng 65
XF-E21451,Thanh đứng (kính đơn) 2.5mm,NHOM_XINGFA,XINGFA,Kg,2.347,1,Hệ XF65; mã gốc E21451; nguồn: Mặt dựng 65
XF-GK571,Thanh đứng (kính hộp) 2.5mm,NHOM_XINGFA,XINGFA,Kg,2.467,1,Hệ XF65; mã gốc GK571; nguồn: Mặt dựng 65
XF-GK581,Thanh đứng (kính hộp) 2.5mm,NHOM_XINGFA,XINGFA,Kg,2.73,1,Hệ XF65; mã gốc GK581; nguồn: Mặt dựng 65
XF-GK591,Thanh đứng (kính hộp) 2.5mm,NHOM_XINGFA,XINGFA,Kg,2.866,1,Hệ XF65; mã gốc GK591; nguồn: Mặt dựng 65
XF-GK601,Thanh đứng (kính hộp) 2.5mm,NHOM_XINGFA,XINGFA,Kg,3.009,1,Hệ XF65; mã gốc GK601; nguồn: Mặt dựng 65
XF-GK993,Thanh ngang (kính đơn) 2.0mm,NHOM_XINGFA,XINGFA,Kg,1.908,1,Hệ XF65; mã gốc GK993; nguồn: Mặt dựng 65
XF-GK2053,Thanh ngang (kính đơn) 2.0mm,NHOM_XINGFA,XINGFA,Kg,1.863,1,Hệ XF65; mã gốc GK2053; nguồn: Mặt dựng 65
XF-GK1013,Thanh ngang (kính hộp) 2.0mm,NHOM_XINGFA,XINGFA,Kg,2.114,1,Hệ XF65; mã gốc GK1013; nguồn: Mặt dựng 65
XF-GK1073,Nắp đậy thanh ngang 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.292,1,Hệ XF65; mã gốc GK1073; nguồn: Mặt dựng 65
XF-GK015,Đế ốp 3.0mm,NHOM_XINGFA,XINGFA,Kg,0.577,1,Hệ XF65; mã gốc GK015; nguồn: Mặt dựng 65
XF-GK066,Nắp ốp 1.2mm,NHOM_XINGFA,XINGFA,Kg,0.404,1,Hệ XF65; mã gốc GK066; nguồn: Mặt dựng 65
XF-GK1024,Chống nhấc cánh cửa sổ 1.8mm,NHOM_XINGFA,XINGFA,Kg,0.106,1,Hệ XF65; mã gốc GK1024; nguồn: Mặt dựng 65
XF-GK1215,"Ke khung, cánh cửa sổ 6.4mm",NHOM_XINGFA,XINGFA,Kg,0.959,1,Hệ XF65; mã gốc GK1215; nguồn: Mặt dựng 65
XF-GK1295,Khung cửa sổ 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.751,1,Hệ XF65; mã gốc GK1295; nguồn: Mặt dựng 65
XF-GK1365,Cánh cửa sổ 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.801,1,Hệ XF65; mã gốc GK1365; nguồn: Mặt dựng 65
XF-GK1255,Khung ngang trên cửa sổ (móc treo) 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.918,1,Hệ XF65; mã gốc GK1255; nguồn: Mặt dựng 65
XF-GK1325,Cánh ngang trên cửa sổ (móc treo) 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.791,1,Hệ XF65; mã gốc GK1325; nguồn: Mặt dựng 65
XF-GK505,Thanh đỡ kính cánh cửa sổ (kính đơn) 1.2mm,NHOM_XINGFA,XINGFA,Kg,0.163,1,Hệ XF65; mã gốc GK505; nguồn: Mặt dựng 65
XF-GK1144,Thanh đỡ kính cánh cửa sổ (kính hộp) 2.0mm,NHOM_XINGFA,XINGFA,Kg,0.365,1,Hệ XF65; mã gốc GK1144; nguồn: Mặt dựng 65
XF-GK294,Nẹp che rãnh (kính đơn) 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.138,1,Hệ XF65; mã gốc GK294; nguồn: Mặt dựng 65
XF-GK2464,Nẹp che rãnh (kính hộp) 1.5mm,NHOM_XINGFA,XINGFA,Kg,0.264,1,Hệ XF65; mã gốc GK2464; nguồn: Mặt dựng 65
XF-GK780,Đế nối góc 90° 2.0mm,NHOM_XINGFA,XINGFA,Kg,0.743,1,Hệ XF65; mã gốc GK780; nguồn: Mặt dựng 65
XF-GK470,Đế nối góc 90° 2.0mm,NHOM_XINGFA,XINGFA,Kg,0.951,1,Hệ XF65; mã gốc GK470; nguồn: Mặt dựng 65
XF-GK770,Đế nối góc 90° 2.0mm,NHOM_XINGFA,XINGFA,Kg,1.052,1,Hệ XF65; mã gốc GK770; nguồn: Mặt dựng 65
XF-GK1495,Đế nối góc 90° 3.0mm,NHOM_XINGFA,XINGFA,Kg,1.11,1,Hệ XF65; mã gốc GK1495; nguồn: Mặt dựng 65
XF-GK806,Nắp ốp nối góc 90° 1.8mm,NHOM_XINGFA,XINGFA,Kg,1.721,1,Hệ XF65; mã gốc GK806; nguồn: Mặt dựng 65
XF-GK606,Nắp ốp nối góc 135° 1.4mm,NHOM_XINGFA,XINGFA,Kg,0.678,1,Hệ XF65; mã gốc GK606; nguồn: Mặt dựng 65
XF-GK1035,Đế nối góc 135° 3.0mm,NHOM_XINGFA,XINGFA,Kg,0.743,1,Hệ XF65; mã gốc GK1035; nguồn: Mặt dựng 65
XF-GK336,Nắp ốp nối góc 90° 1.3mm,NHOM_XINGFA,XINGFA,Kg,0.55,1,Hệ XF65; mã gốc GK336; nguồn: Mặt dựng 65
XF-GK865,Pát liên kết thanh ngang (GK993) 3.5mm,NHOM_XINGFA,XINGFA,Kg,1.218,1,Hệ XF65; mã gốc GK865; nguồn: Mặt dựng 65
XF-E22573,Pát liên kết thanh ngang (dùng chung) 3.5mm,NHOM_XINGFA,XINGFA,Kg,1.312,1,Hệ XF65; mã gốc E22573; nguồn: Mặt dựng 65
XF-GK2467,Miếng chèn thanh ngang 5.9mm,NHOM_XINGFA,XINGFA,Kg,0.304,1,Hệ XF65; mã gốc GK2467; nguồn: Mặt dựng 65
```

### 4.3 Mã Xingfa có bản tương đương của Đông Á

Mã gốc Xingfa trùng cột **Mã cũ** của Đông Á ở 18 mã; đây là cặp profile cùng kiểu dáng của hai nhà sản xuất, tỷ trọng gần nhau nhưng không bằng nhau. Dùng để chọn nhà cung cấp nhôm thay thế, không thay trực tiếp.

| Mã Xingfa | Tên Xingfa | Độ dày | kg/m Xingfa | Mã mới Đông Á | Độ dày | kg/m Đông Á |
|-----------|-----------|--------|-----------:|---------------|--------|-----------:|
| `C1697` | Ke cánh cửa sổ | — | 2.436 | `DY330097400` | 4.0mm | 3.093 |
| `C3203` | Đố cố định | 1.4mm | 0.95 | `DY330003140` | 1.4mm | 0.953 |
| `C3209` | Khung vách kính | 1.4mm | 0.802 | `DY330008140` | 1.4mm | 0.805 |
| `C3225` | Nẹp kính 9-21mm | 1.0mm | 0.211 | `DY330094100` | 1.0mm | 0.213 |
| `C3286` | Nẹp kính 22-24mm | 1.0mm | 0.223 | `DY330093100` | 1.0mm | 0.225 |
| `C3295` | Nẹp kính 5-10mm | 1.0mm | 0.271 | `DY330095100` | 1.0mm | 0.272 |
| `C3296` | Nẹp kính 5-8mm | 1.0mm | 0.237 | `DY950001100` | 1.0mm | 0.238 |
| `C3300` | Nối khung 2mm | 2.0mm | 0.347 | `DY330000200` | 2.0mm | 0.384 |
| `C3303` | Cánh cửa đi mở ngoài | 2.0mm | 1.441 | `DY330013200` | 2.0mm | 1.457 |
| `C3304` | Cánh cửa đi ngang dưới | 2.0mm | 2.023 | `DY330004200` | 2.0mm | 2.031 |
| `C3318` | Khung cửa sổ mở quay | 1.4mm | 0.876 | `DY330018140` | 1.4mm | 0.848 |
| `C3326` | Nối góc 90 | 2.2mm | 1.275 | `DY330002200` | 2.0mm | 1.187 |
| `C3328` | Khung cửa đi mở quay | 2.0mm | 1.257 | `DY330028200` | 2.0mm | 1.238 |
| `C3329` | Ốp đáy cánh cửa đi | 1.5mm | 0.428 | `DY330029180` | 1.8mm | 0.428 |
| `C3332` | Cánh cửa đi mở trong | 2.0mm | 1.442 | `DY330032200` | 2.0mm | 1.457 |
| `C459` | Thanh truyền khoá | 2.3mm | 0.139 | `DY330059000` | — | 0.139 |
| `E1283` | Khung lá sách | 1.2mm | 0.29 | `DY950020120` | 1.2mm | 0.308 |
| `E192` | Lá sách | 1.2mm | 0.317 | `DY950023120` | 1.2mm | 0.318 |

---

## 5. Nhôm Đông Á (`Item`)

### 5.1 46 hệ trong catalogue (`AL Profile System`)

| # | Hệ theo catalogue | Sheet | Trang | Số dòng |
|--:|-------------------|-------|------:|--------:|
| 1 | CỬA ĐI MỞ QUAY HỆ DY-56 | `DY-56` | 1 | 74 |
| 2 | CỬA ĐI MỞ QUAY HỆ DY-55; WIN-100 | `DY-55 WIN-100` | 5 | 24 |
| 3 | HỆ THỦY LỰC DY-160 | `DY-160` | 8 | 12 |
| 4 | HỆ NỘI THẤT DY-51 | `DY-51` | 10 | 14 |
| 5 | HỆ CỬA LÙA DY-172 | `DY-172` | 11 | 16 |
| 6 | HỆ CỬA LÙA DY-48: 48A | `DY-48` | 13 | 8 |
| 7 | HỆ CỬA LÙA DY-55A; 50; 55-THC; 55-VS | `DY-55A` | 15 | 17 |
| 8 | HỆ CỬA LÙA 4 CÁNH DY-93 | `DY-93` | 18 | 45 |
| 9 | CỬA SỔ BẬT; KẾT HỢP VÁCH KÍNH HỆ DY-560 | `DY-560` | 21 | 24 |
| 10 | CỬA SỔ LÙA 2 CÁNH; CỬA BẬT TRÊN HỆ DY-560 | `DY-560` | 22 | 24 |
| 11 | CỬA ĐI MỞ QUAY 2 CÁNH ; Ô FIX HỆ DY-560 | `DY-560` | 23 | 24 |
| 12 | CỬA LÙA XẾP 4 CÁNH HỆ DY-560 | `DY-560` | 24 | 24 |
| 13 | HỆ CỬA SỔ DY-88 | `DY-88` | 27 | 13 |
| 14 | HỆ CỬA LÙA DY-318 | `DY-318` | 29 | 13 |
| 15 | HỆ CỬA DY-107 | `DY-107` | 31 | 10 |
| 16 | HỆ CỬA LÙA DY-93 | `DY-93 (2)` | 33 | 12 |
| 17 | MẶT DỰNG XƯƠNG NỔI DY-1200 | `DY-1200` | 35 | 16 |
| 18 | MẶT DỰNG XƯƠNG CHÌM DY-1100 | `DY-1100` | 37 | 18 |
| 19 | MẶT DỰNG DY-130: DY-140 | `DY-130 DY-140` | 40 | 11 |
| 20 | HỆ CỬA ĐI MỞ QUAY DY-8800 | `DY-8800` | 42 | 2 |
| 21 | HỆ CỬA XẾP LÙA DY-66 | `DY-66` | 44 | 7 |
| 22 | HỆ CỬA LÙA DY-318 | `DY-318 (2)` | 29 | 12 |
| 23 | HỆ CỬA ĐI MỞ QUAY DY-76 | `DY-76` | 48 | 6 |
| 24 | HỆ CỬA SỔ LÙA DY-44 | `DY-44 & DY-45` | 50 | 73 |
| 25 | HỆ CỬA ĐI MỞ QUAY DY-45 | `DY-44 & DY-45` | 53 | 73 |
| 26 | HỆ CỬA SỔ MỞ BẬT DY-38; DY-39 | `DY-38 DY-39` | 57 | 29 |
| 27 | HỆ CỬA SỔ LÙA DY-500 | `DY-500` | 61 | 49 |
| 28 | HỆ CỬA SỔ LÙA DY-702 | `DY-702` | 63 | 9 |
| 29 | HỆ CỬA SỔ LÙA DY-720 | `DY-720` | 65 | 19 |
| 30 | HỆ CỬA SỔ LÙA DY-780 | `DY-780` | 68 | 28 |
| 31 | HỆ CỬA SỔ MỞ BẬT DY-800 | `DY-800` | 71 | 5 |
| 32 | HỆ CỬA SỔ LÙA DY-890 | `DY-890` | 73 | 15 |
| 33 | HỆ CỬA ĐI MỞ QUAY DY-700 | `DY-700` | 75 | 59 |
| 34 | HỆ CỬA ĐI MỞ TRƯỢT DY-760 | `DY-760` | 79 | 12 |
| 35 | HỆ CỬA ĐI MỞ TRƯỢT DY-1000 | `DY-1000` | 81 | 6 |
| 36 | HỆ CỬA ĐI MỞ QUAY DY-1000 | `DY-1000 (2)` | 83 | 31 |
| 37 | HỆ CỬA ĐI MỞ QUAY DY-1400 | `DY-1400` | 85 | 13 |
| 38 | HỆ CỬA ĐI MỞ QUAY DY-5001 | `DY-5001` | 87 | 5 |
| 39 | HỆ CỬA ĐI MỞ TRƯỢT DY-9000 | `DY-9000` | 89 | 12 |
| 40 | HỆ CỬA ĐI MỞ TRƯỢT DY-9001 | `DY-9001` | 91 | 17 |
| 41 | HỆ CỬA ĐI MỞ TRƯỢT 3 CÁNH HỆ DY-870 | `DY-870` | 93 | 16 |
| 42 | HỆ CỬA ĐI MỞ TRƯỢT 4 CÁNH HỆ DY-901 | `DY-901` | 95 | 11 |
| 43 | HỆ CỬA ĐI XẾP TRƯỢT DY-9400 | `DY-9400` | 97 | 5 |
| 44 | HỆ TỦ - VÁCH NGĂN | `Tủ - Vách ngăn` | 99 | 20 |
| 45 | HỆ LÁ CHỚP | `Lá chớp` | 101 | 6 |
| 46 | MẶT CẮT 1 SỐ THANH NHÔM TIÊU BIỂU | `Mặt cắt tiêu biểu` | 103 | 1595 |

Mã hệ đề xuất: lấy đúng tên sheet (`DY-56`, `DY-93`…), `brand = DONGA`. Một sheet gộp nhiều hệ (`DY-44 & DY-45`, `DY-38 DY-39`) nên tách khi nạp. Offset từng hệ chưa có trong file.

### 5.2 Số liệu

| Chỉ tiêu | Giá trị |
|----------|--------:|
| Tổng dòng | 2.389 |
| Mã mới khác nhau | 2.194 |
| Dòng thuộc sheet "Mặt cắt tiêu biểu" | 1.595 |
| Dòng có mã cũ | 1.968 |
| Dòng **thiếu độ dày** | 216 |
| Dòng **thiếu tỷ trọng** (không tính được khối lượng) | 59 |
| Mã mới xuất hiện từ 2 lần | 161 |
| trong đó **mâu thuẫn** tên/độ dày/tỷ trọng | 69 |

### 5.3 Mẫu `Item` (30 dòng đại diện, mỗi hệ 3 dòng đầu có tỷ trọng)

Toàn bộ 2.194 mã chuyển theo cùng quy tắc; chưa đưa hết để tài liệu không quá dài.

```csv
item_code,item_name,item_group,brand,stock_uom,weight_per_unit,is_stock_item,description
DY330028200,Khung bao cửa đi 2.0mm,NHOM_DONGA,DONGA,Kg,1.238,1,Hệ DY-56; mã cũ C3328; nguồn: DY-56
DYG23560180,Khung bao cửa đi 1.8mm,NHOM_DONGA,DONGA,Kg,1.137,1,Hệ DY-56; mã cũ DA-C3328; nguồn: DY-56
DYG18437140M,Khung bao cửa đi 1.4mm,NHOM_DONGA,DONGA,Kg,0.936,1,Hệ DY-56; mã cũ THC-C3328; nguồn: DY-56
DYM5502-2,Cánh cửa đi (Y) 1.15mm,NHOM_DONGA,DONGA,Kg,0.98,1,Hệ VÁT CẠNH DY-55(Y); mã cũ D91-Y; nguồn: DY-55 WIN-100
DY35502-2,Cánh cửa sổ (Y) 1.15mm,NHOM_DONGA,DONGA,Kg,0.885,1,Hệ VÁT CẠNH DY-55(Y); mã cũ S76-Y; nguồn: DY-55 WIN-100
DYL5503-2,Đố chia cánh (Y) 1.15mm,NHOM_DONGA,DONGA,Kg,0.913,1,Hệ VÁT CẠNH DY-55(Y); mã cũ TD76-Y; nguồn: DY-55 WIN-100
DYG21628200,Cánh 180 2.0mm,NHOM_DONGA,DONGA,Kg,3.156,1,Hệ DY-160; mã cũ DA-TL180; nguồn: DY-160
DYG21197100,Phào cao 1.0 cm 1.0mm,NHOM_DONGA,DONGA,Kg,0.51,1,Hệ DY-160; mã cũ DA-P07; nguồn: DY-160
DYG20800100,Phào cao 2.5cm 1.0mm,NHOM_DONGA,DONGA,Kg,0.592,1,Hệ DY-160; mã cũ DA-TL06; nguồn: DY-160
DY5101-1,Trụ Lớn 1.0mm,NHOM_DONGA,DONGA,Kg,0.82,1,Hệ DY-51; mã cũ —; nguồn: DY-51
DY5131-1,Trụ nhỏ 1.0mm,NHOM_DONGA,DONGA,Kg,0.579,1,Hệ DY-51; mã cũ —; nguồn: DY-51
DY5109-1,Phào nóc tủ 1.0mm,NHOM_DONGA,DONGA,Kg,0.708,1,Hệ DY-51; mã cũ —; nguồn: DY-51
DYG20282170,Khung bao trên 3 ray 1.7mm,NHOM_DONGA,DONGA,Kg,2.895,1,Hệ DY-172; mã cũ DA172-1; nguồn: DY-172
DYG20283135,Khung bao đứng 3 ray 1.35mm,NHOM_DONGA,DONGA,Kg,2.396,1,Hệ DY-172; mã cũ DA172-2; nguồn: DY-172
DYG21088150,Khung bao trên 2 ray 1.5mm,NHOM_DONGA,DONGA,Kg,2.347,1,Hệ DY-172; mã cũ DA172-12; nguồn: DY-172
DY480001100,Khung bao 1.0mm,NHOM_DONGA,DONGA,Kg,0.654,1,Hệ DY-48; mã cũ NS.4821; nguồn: DY-48
DY480006100,Móc cánh 1.0mm,NHOM_DONGA,DONGA,Kg,0.305,1,Hệ DY-48; mã cũ NS.4822; nguồn: DY-48
DY480004100,Cánh lùa 1.0mm,NHOM_DONGA,DONGA,Kg,0.555,1,Hệ DY-48; mã cũ NS.4824; nguồn: DY-48
DY552020110C,Khung bao 1.1mm,NHOM_DONGA,DONGA,Kg,0.711,1,Hệ DY-55A; mã cũ DA5520; nguồn: DY-55A
DY552022100,Móc cánh 1.0mm,NHOM_DONGA,DONGA,Kg,0.289,1,Hệ DY-55A; mã cũ DA5522; nguồn: DY-55A
DY552021100,Cánh lùa 1.0mm,NHOM_DONGA,DONGA,Kg,0.682,1,Hệ DY-55A; mã cũ DA5521; nguồn: DY-55A
DY930007200,(Không có tên trong catalogue) 2.0mm,NHOM_DONGA,DONGA,Kg,1.149,1,Hệ DY-93; mã cũ D1543; nguồn: DY-93
DY930007180,(Không có tên trong catalogue) 1.8mm,NHOM_DONGA,DONGA,Kg,1.035,1,Hệ DY-93; mã cũ D1543A; nguồn: DY-93
DYG15242120,(Không có tên trong catalogue) 1.2mm,NHOM_DONGA,DONGA,Kg,0.73,1,Hệ DY-93; mã cũ XF1543; nguồn: DY-93
DYG20719200,(Không có tên trong catalogue) 2.0mm,NHOM_DONGA,DONGA,Kg,1.746,1,Hệ DY-560; mã cũ 5601; nguồn: DY-560
DYG20721130,(Không có tên trong catalogue) 1.3mm,NHOM_DONGA,DONGA,Kg,0.869,1,Hệ DY-560; mã cũ 5602; nguồn: DY-560
DYG20720150,(Không có tên trong catalogue) 1.5mm,NHOM_DONGA,DONGA,Kg,0.938,1,Hệ DY-560; mã cũ 5603; nguồn: DY-560
DYL8802-2,Cánh kính hộp 1.3mm,NHOM_DONGA,DONGA,Kg,0.841,1,Hệ DY-88; mã cũ THC-8805; nguồn: DY-88
DYL8803-2,Cánh kính đơn 1.3mm,NHOM_DONGA,DONGA,Kg,0.882,1,Hệ DY-88; mã cũ THC-8805A; nguồn: DY-88
DYL8811-3,Khung bao 1.35mm,NHOM_DONGA,DONGA,Kg,1.072,1,Hệ DY-88; mã cũ THC-8806; nguồn: DY-88
```

### 5.4 Mã mâu thuẫn (10 mã đầu trong 69)

| Mã mới | Các bản ghi (sheet: tên, độ dày, kg/m) |
|--------|----------------------------------------|
| `DYG19451140` | DY-56: Khung bao 100 cửa sổ, 1.4mm, 1.418 · DY-55 WIN-100: Sập cánh kính hộp, 1.4mm, 1.418 |
| `DYF11212250` | DY-160: Khung bao 200, 2.5mm, 3.388 · Mặt cắt tiêu biểu: Thanh nhôm tiêu biểu - Hộp, 2.9mm, 3.388 |
| `DYF10538200` | DY-160: Khung bao 150, 2.0mm, 2.117 · Mặt cắt tiêu biểu: Thanh nhôm tiêu biểu - Hộp, —, 2.117 |
| `DY552023100` | DY-55A: Đối đầu 4 cánh, 1.0mm, 0.337 · DY-55A: Chắn nước, 1.0mm, 0.136 |
| `DYL8835-1` | DY-88: Sập ofix, 1.0mm, 0.288 · DY-318: (Không có tên trong catal…, 1.0mm, 0.288 |
| `DYL10723-3` | DY-107: Đố động, 1.4mm, 0.961 · DY-93 (2): (Không có tên trong catal…, 1.4mm, 0.961 |
| `DYT10709300` | DY-130 DY-140: (Không có tên trong catal…, 3.0mm, 0.381 · Mặt cắt tiêu biểu: Thanh nhôm tiêu biểu - Th…, 3.0mm, 0.381 |
| `DY700680110` | DY-44 & DY-45: Đố bé hèm nhỏ, 1.1mm, 0.715 · DY-700: (Không có tên trong catal…, 1.1mm, 0.715 · DY-1000 (2): (Không có tên trong catal…, 1.1mm, 0.715 |
| `DY700679110` | DY-44 & DY-45: Đố lớn hèm nhỏ, 1.1mm, 1.069 · DY-700: Đố ngang, 1.1mm, 1.069 · DY-1000 (2): Ngang cánh, 1.1mm, 1.069 |
| `DY380141140` | DY-38 DY-39: (Không có tên trong catal…, 1.4mm, 0.828 · DY-700: Khung bao, 1.4mm, 0.828 · DY-1000 (2): Khung bao, 1.4mm, 0.828 |

Hai kiểu mâu thuẫn: (a) cùng mã nhưng **tên khác** (nhập nhầm mã), (b) cùng tên nhưng **độ dày hoặc tỷ trọng khác** giữa sheet hệ và sheet "Mặt cắt tiêu biểu". Cần chọn bản đúng trước khi tạo `Item`, vì `item_code` là duy nhất.

---

## 6. Nẹp kính theo độ dày kính (`AL Rule`)

Mỗi sheet Xingfa có bảng nẹp: mã nẹp, khoảng độ dày kính (mm), ghi chú dùng với phần nào. Ghi chú chung của file: *độ dày kính đề xuất tính có ron cả 2 mặt; không dùng ron thì độ dày thay đổi theo thực tế.*

### 6.1 40 dòng nguồn

| Sheet | Mã nẹp | Độ dày kính (mm) | Dùng với |
|-------|--------|------------------|----------|
| CĐ mở quay | `C3291` | 22-24 | — |
| CĐ mở quay | `C3225` | 9-21 | — |
| CĐ mở quay | `C3296` | 5-8 | — |
| CĐ mở quay | `C3246` | 25-33 | — |
| CĐ mở quay | `C3286` | 22-24 | — |
| CĐ mở quay | `C3236` | 11-21 | — |
| CĐ mở quay | `C3295` | 5-10 | — |
| CS mở quay | `C3291` | 22-24 | — |
| CS mở quay | `C3225` | 9-21 | — |
| CS mở quay | `C3296` | 5-8 | — |
| CS mở quay | `C3246` | 25-33 | — |
| CS mở quay | `C3286` | 22-24 | — |
| CS mở quay | `C3236` | 11-21 | — |
| CS mở quay | `C3295` | 5-10 | — |
| Cửa lùa 100 | `D64310` | 33-44 | Ốp vách kính cửa lùa |
| Cửa lùa 100 | `C112775` | 29-32 | Ốp vách kính cửa lùa |
| Cửa lùa 100 | `C112785` | 20-28 | Ốp vách kính cửa lùa |
| Cửa lùa 100 | `C154955` | 12-19 | Ốp vách kính cửa lùa |
| Cửa lùa 100 | `C112765` | 5-11 | Ốp vách kính cửa lùa |
| Cửa lùa 100 | `D64310` | 15-26 | Cánh cửa lùa |
| Cửa lùa 100 | `C112775` | 11-14 | Cánh cửa lùa |
| Cửa lùa 100 | `C112785` | 5-10 | Cánh cửa lùa |
| P176 bản lề sàn | `D1298` | 19-23 | Dùng với đế nẹp C77485 |
| P176 bản lề sàn | `C241` | 16-18 | Dùng với đế nẹp C77485 |
| P176 bản lề sàn | `D1168` | 12-15 | Dùng với đế nẹp C77485 |
| P176 bản lề sàn | `C295` | 5-11 | Dùng với đế nẹp C77485 |
| P176 bản lề sàn | `D1298` | 15-19 | Dùng với đế nẹp C77495 |
| P176 bản lề sàn | `C241` | 12-14 | Dùng với đế nẹp C77495 |
| P176 bản lề sàn | `D1168` | 8-11 | Dùng với đế nẹp C77495 |
| P176 bản lề sàn | `C295` | 5-7 | Dùng với đế nẹp C77495 |
| P176 bản lề sàn | `D1298` | 19-23 | Dùng với đế nẹp C77505 |
| P176 bản lề sàn | `C241` | 16-18 | Dùng với đế nẹp C77505 |
| P176 bản lề sàn | `D1168` | 12-15 | Dùng với đế nẹp C77505 |
| P176 bản lề sàn | `C295` | 5-11 | Dùng với đế nẹp C77505 |
| P176 bản lề sàn | `C3246` | 25-33 | Dùng với cánh cửa bản lề sàn D92606 |
| P176 bản lề sàn | `C3286` | 22-24 | Dùng với cánh cửa bản lề sàn D92606 |
| P176 bản lề sàn | `C3236` | 11-21 | Dùng với cánh cửa bản lề sàn D92606 |
| P176 bản lề sàn | `C3295` | 5-10 | Dùng với cánh cửa bản lề sàn D92606 |
| Xếp trượt 63 | `F6029` | 13-23 | — |
| Xếp trượt 63 | `F521` | 5-12 | — |

### 6.2 Quy tắc mẫu cho cửa đi Xingfa 55

Cùng một sheet có hai nhóm nẹp có khoảng độ dày kính giống nhau (nhóm đầu 4 nẹp, nhóm sau 3 nẹp). **File không nói nhóm nào đi với profile nào**, nên hai quy tắc dưới tách riêng để bạn gán đúng. Dạng giống `RULE-NEP-GLASSTHICK` của seed: `rule_type = THRESHOLD`, `result_type = ITEM`, `input_variable = total_thick_mm`, `input_scope = ROW`.

| `rule_code` | `from_value` | `to_value` | `result_item` | Nguồn |
|-------------|-------------:|-----------:|---------------|-------|
| `RULE-NEP-XF55-N1` | 5 | 8.99 | `XF-C3296` | 5-8 mm |
| `RULE-NEP-XF55-N1` | 9 | 21.99 | `XF-C3225` | 9-21 mm |
| `RULE-NEP-XF55-N1` | 22 | 24.99 | `XF-C3291` | 22-24 mm |
| `RULE-NEP-XF55-N1` | 25 | 33.99 | `XF-C3246` | 25-33 mm |
| `RULE-NEP-XF55-N2` | 5 | 10.99 | `XF-C3295` | 5-10 mm |
| `RULE-NEP-XF55-N2` | 11 | 21.99 | `XF-C3236` | 11-21 mm |
| `RULE-NEP-XF55-N2` | 22 | 24.99 | `XF-C3286` | 22-24 mm |

- Nguồn ghi số nguyên (5–8, 9–21…), nhưng độ dày kính trong tính toán có thể lẻ (ví dụ 8,38). Khoảng hở giữa `8` và `9` làm rule **không ra mã**. Vì vậy `to_value` lấy `x,99` để liền mạch (cách seed đã làm: 10,38 rồi 10,39).
- Độ dày dưới 5 mm hoặc trên 33 mm (nhóm N1), trên 24 mm (nhóm N2) không có nẹp trong nguồn: rule không ra mã và giá nẹp bằng 0.
- Ba hệ còn lại (cửa lùa 100, P176, xếp trượt 63) có nẹp **theo từng phần** (cánh, ốp vách, đế nẹp `C77485/C77495/C77505`); mỗi phần cần một rule riêng, liệt kê ở 6.1.

---

## 7. Phụ kiện Draho

### 7.1 Danh mục phụ kiện

`Bảng 1` có 40 mã dùng cho 16 sản phẩm của bảng 3 (cột tên tiếng Anh hầu như trống). `Bảng 5` có 438 dòng (437 mã) tên Anh và Việt cho các hệ khác (cửa trượt, xếp trượt, mặt dựng…).

**Bảng 1 — 40 mã.** Cột "Có giá" cho biết mã có trong báo giá hay không (so khớp sau khi bỏ khoảng trắng).

| # | Mã | Tên | Có giá |
|--:|----|-----|:------:|
| 1 | `PM-27-Series` | Tay nắm | không |
| 2 | `2885C` | Bụng cửa | có |
| 3 | `KB-19AG` | Miệng ốp | có |
| 4 | `79#47/32B` | Lõi khóa | có |
| 5 | `72#36/36B` | Lõi khóa | không |
| 6 | `ZH-168` | Bản lề | có |
| 7 | `ZH-169-1` | Bản lề | không |
| 8 | `ZH-129` | Bản lề cối | không |
| 9 | `KB-18AG` | Miệng ốp | có |
| 10 | `FB521` | Thanh chốt | không |
| 11 | `FB8D` | Miệng chốt | có |
| 12 | `FB517` | Cần đẩy | có |
| 13 | `FB9T` | Đầu chốt | có |
| 14 | `F20A(F20EU)` | Tay nắm | không |
| 15 | `LG12-Series(H=24,h=10)` | Thanh chuyển động | không |
| 16 | `F23CI` | Vấu hãm | không |
| 17 | `F22CI` | Vấu hãm | không |
| 18 | `F6CI` | Vấu hãm | không |
| 19 | `PTHC221-Series` | Tay chống ma sát | không |
| 20 | `DD05` | Đệm chống xệ | có |
| 21 | `AQXW16-5` | Chốt an toàn | không |
| 22 | `FB512` | Thanh chốt | không |
| 23 | `PTXC22B-Series` | Tay chống ma sát | không |
| 24 | `PTSC29A-Series` | Tay chống sao | không |
| 25 | `LG31-Series(H=24,h=13)` | Thanh chuyển động | không |
| 26 | `TK-38G` | Vấu hãm | có |
| 27 | `FZJ1-S` | Đệm giảm chấn cánh | có |
| 28 | `FZJ1-K` | Đệm giảm chấn khung | có |
| 29 | `LHLS1-K24.5G29.5J140L4` | Bánh xe đôi | có |
| 30 | `FDK3A` | Đệm chống nhấc | không |
| 31 | `TT95-14` | Đệm chống đập cánh | có |
| 32 | `FD1-LX` | Đệm dẫn hướng | có |
| 33 | `FD1-RX` | Đệm dẫn hướng | có |
| 34 | `FD1-LS` | Đệm dẫn hướng | có |
| 35 | `FD1-RS` | Đệm dẫn hướng | có |
| 36 | `TL-1(TLG-4.5EG)` | Chốt sập | có |
| 37 | `TK-3X` | Miệng sập | có |
| 38 | `HLD20-K24.9G34.4J140` | Bánh xe đơn | có |
| 39 | `FDK3` | Đệm chống nhấc | có |
| 40 | `TL-2(TLG-4.5EG)` | Chốt sập | không |

**Bảng 5 — các nhóm tên nhiều nhất** (437 mã khác nhau):

| Tên phụ kiện | Số dòng |
|--------------|--------:|
| Bản lề | 60 |
| Khóa cửa trượt | 36 |
| Thanh truyền động | 32 |
| Bụng cửa | 28 |
| Bánh xe cửa trượt | 24 |
| Ke đón khóa | 20 |
| Miệng ốp | 19 |
| Ke đón khóa cửa trượt | 18 |
| Tay nắm cửa đi | 16 |
| Tay nắm | 12 |
| Bộ truyền động | 12 |
| Chốt cửa | 11 |

**Bảng 5 — 10 dòng mẫu:**

| Mã | Tên tiếng Anh | Tên tiếng Việt |
|----|---------------|----------------|
| `LF21A(F100EU)` | Outward Opening Handle With Seal-capping | Tay nắm mở ngoài có nắp che kín |
| `LF29A` | Outward Opening Handle With Seal-capping | Tay nắm mở ngoài có nắp che kín |
| `LF34A (F100EU)` | Outward Opening Handle With Seal-capping | Tay nắm mở ngoài có nắp che kín |
| `FB3IR (P)` | Locking Block | Chốt khóa |
| `FB5IR (P)` | Locking Block | Chốt khóa |
| `FB6I (P)` | Locking Block | Chốt khóa |
| `90G/40` | Crescent Lock Hook | Móc khóa bán nguyệt |
| `SGG-2-47-W7` | Crescent Lock Hook | Móc khóa bán nguyệt |
| `UDL2` | Roller | Bánh xe cửa trượt |
| `LHLD1` | Roller | Bánh xe cửa trượt |

### 7.2 `Item` và `Item Price` từ báo giá (đủ 90 mã)

Giá lấy ở **lần xuất hiện đầu tiên** của mã trong báo giá. Màu `Đen - Trắng`, `Trắng / Đen`, `Tiêu chuẩn` chung một đơn giá nên không cần chiều giá màu.

**`Item`:**

```csv
item_code,item_name,item_group,brand,stock_uom,weight_per_unit,is_stock_item,description
DH-F58A-F57EU30,Tay nắm F58A (F57EU30),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: F58A (F57EU30); màu: Trắng / Đen / Trắng/Đen / Đen - Trắng; phương án: I, III, IV, V.1, V.2, V.3, XIII, XIV"
DH-LG12-400-H-24-h-10,Thanh chuyển động LG12-400 (H=24; h=10),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: LG12-400 (H=24; h=10); màu: Tiêu chuẩn; phương án: I, III, IV"
DH-F13CI,Vấu hãm F13CI,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: F13CI; màu: Tiêu chuẩn; phương án: I, III, IV, VII, XV"
DH-DD05,Đệm chống xệ DD05,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: DD05; màu: Đen - Trắng; phương án: I, II, III, IV, V.1, V.2, V.3, XV"
DH-PTHC221-10,Bản lề chữ A PTHC221-10,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTHC221-10; màu: —; phương án: I
DH-PTHC221-12,Bản lề chữ A PTHC221-12,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTHC221-12; màu: —; phương án: I
DH-PTHC221-14,Bản lề chữ A PTHC221-14,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: PTHC221-14; màu: Tiêu chuẩn; phương án: I, II, III, V.1, V.2, V.3"
DH-PTHC221-16,Bản lề chữ A PTHC221-16,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTHC221-16; màu: —; phương án: I
DH-PTHC221-18,Bản lề chữ A PTHC221-18,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTHC221-18; màu: —; phương án: I
DH-PTHC221-22,Bản lề chữ A PTHC221-22,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTHC221-22; màu: —; phương án: I
DH-PTSC29A-8,Thanh chống gió PTSC29A-8,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTSC29A-8; màu: Tiêu chuẩn; phương án: I
DH-PTSC29A-10,Thanh chống gió PTSC29A-10,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: PTSC29A-10; màu: Tiêu chuẩn; phương án: I, II"
DH-PTSC29A-12,Thanh chống gió PTSC29A-12,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: PTSC29A-12; màu: Tiêu chuẩn; phương án: I, XV"
DH-PTSC29A-14,Thanh chống gió PTSC29A-14,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTSC29A-14; màu: Tiêu chuẩn; phương án: I
DH-PTSC29A-16,Thanh chống gió PTSC29A-16,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTSC29A-16; màu: Tiêu chuẩn; phương án: I
DH-L409-B17,Tay cài đơn điểm L409-B17,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: L409-B17; màu: Đen - Trắng; phương án: II
DH-AQXW16-5-Tr-i-ho-c-Ph-i,Chốt an toàn AQXW16-5 (Trái hoặc Phải),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: AQXW16-5 (Trái hoặc Phải); màu: Tiêu chuẩn; phương án: III, IV, V.1, V.2, V.3"
DH-ZH-094-3,Bản lề cối ZH-094-3,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: ZH-094-3; màu: Đen - Trắng; phương án: IV
DH-PTXW22A-12,Tay chống PTXW22A-12,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTXW22A-12; màu: Tiêu chuẩn; phương án: IV
DH-FB3H-H-24,Đầu chia đa điểm FB3H (H=24),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB3H (H=24); màu: Tiêu chuẩn; phương án: V.1, V.2, V.3"
DH-FB6I-P-H-10,Đầu khóa biên FB6I (P) (H=10),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB6I (P) (H=10); màu: Tiêu chuẩn; phương án: V.1, V.2, V.3, VII, IX, X"
DH-F14CI,Vấu hãm F14CI,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: F14CI; màu: Tiêu chuẩn; phương án: V.1, V.3, IX, X, XX"
DH-FB516,Chốt liên động FB516,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB516; màu: Tiêu chuẩn; phương án: V.1, VIII"
DH-FB7T,Đầu chốt FB7T,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB7T; màu: Tiêu chuẩn / Trắng / Đen; phương án: V.1, VIII"
DH-FB11D,Miệng chốt FB11D,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB11D; màu: Tiêu chuẩn / Trắng / Đen; phương án: V.1, VIII"
DH-FB513,Thanh chốt phụ FB513,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB513; màu: Tiêu chuẩn; phương án: V.2, IX"
DH-FB8D,Miệng chốt FB8D,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB8D; màu: Tiêu chuẩn; phương án: V.2, V.3, IX, X"
DH-FB521-L-500,Thanh chốt phụ FB521 (L=500),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB521 (L=500); màu: Đen - Trắng; phương án: V.3
DH-FB521-L-250,Thanh chốt phụ FB521 (L=250/),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB521 (L=250/); màu: Đen - Trắng; phương án: V.3
DH-PM-23,Tay nắm PM-23,ACCESSORY,DRAHO,Set,,1,"Mã báo giá: PM-23; màu: Trắng / Đen / Đen - Trắng; phương án: VI.1, VI.2, VII, VIII, IX, X"
DH-2885C,Thân khóa đơn điểm 2885C,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: 2885C; màu: Tiêu chuẩn; phương án: VI.1, VI.2, VIII, XVI, XVII, XVIII, XIX"
DH-79-32-47T,Lõi khóa 79#32/47T,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: 79#32/47T; màu: Tiêu chuẩn; phương án: VI.1, VI.2, VII"
DH-KB-19AG,Miệng khóa KB-19AG,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: KB-19AG; màu: Tiêu chuẩn; phương án: VI.1, VI.2, VII"
DH-ZH-168,Bản lề ZH-168,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: ZH-168; màu: Trắng / Đen / Đen - Trắng; phương án: VI.1, VIII, IX, X"
DH-ZH-LH63,Bản lề ZH-LH63,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: ZH-LH63; màu: Đen - Trắng; phương án: VI.2, VII"
DH-2885C1,Thân khóa đa điểm 2885C1,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: 2885C1; màu: Tiêu chuẩn; phương án: VII, IX, X"
DH-79-47-32B,Lõi khóa 79#47/32B,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: 79#47/32B; màu: Tiêu chuẩn; phương án: VIII, IX, X"
DH-KB-18AG,Miệng khóa KB-18AG,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: KB-18AG; màu: Tiêu chuẩn; phương án: VIII, IX, X, XVII, XIX"
DH-FB517,Cần đẩy FB517,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB517; màu: Tiêu chuẩn; phương án: X
DH-FB9T,Đầu chốt FB9T,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB9T; màu: Tiêu chuẩn; phương án: X
DH-ZH-169,Bản lề ZH-169,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: ZH-169; màu: Trắng / Đen; phương án: X
DH-TL-1-TLG-4.5EG,Khóa âm tự sập TL-1 (TLG-4.5EG),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: TL-1 (TLG-4.5EG); màu: Trắng / Đen / Trắng/Đen; phương án: XI, XIII"
DH-TK-3X,Vấu khóa âm TK-3X,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: TK-3X; màu: Trắng / Đen / Trắng/Đen; phương án: XI, XIII, XIV"
DH-HLD20-K24.9G34.4J140,Bánh xe đơn HLD20-K24.9G34.4J140,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: HLD20-K24.9G34.4J140; màu: Tiêu chuẩn; phương án: XI, XII"
DH-FDK3,Đệm chống nhấc FDK3,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FDK3; màu: Đen; phương án: XI, XII, XIII, XIV"
DH-FD1-LX,Đệm dẫn hướng FD1-LX,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FD1-LX; màu: Đen; phương án: XI, XII, XIII, XIV"
DH-FD1-RX,Đệm dẫn hướng FD1-RX,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FD1-RX; màu: Đen; phương án: XI, XII, XIII, XIV"
DH-FD1-LS,Đệm dẫn hướng FD1-LS,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FD1-LS; màu: Đen; phương án: XI, XII, XIII, XIV"
DH-FD1-RS,Đệm dẫn hướng FD1-RS,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FD1-RS; màu: Đen; phương án: XI, XII, XIII, XIV"
DH-FZJ1-S,Đệm giảm chấn cánh FZJ1-S,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FZJ1-S; màu: Đen; phương án: XI, XII, XIII, XIV"
DH-FZJ1-K,Đệm giảm chấn khung FZJ1-K,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FZJ1-K; màu: Đen; phương án: XI, XII, XIII, XIV"
DH-TU2093-LL-Ph-i,Chốt sò TU2093 (LL) (Phải),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: TU2093 (LL) (Phải); màu: Trắng / Đen; phương án: XII
DH-SKG-44-Z5,Miệng sò SKG/44-Z5,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: SKG/44-Z5; màu: Tiêu chuẩn; phương án: XII
DH-LG31-1200-H-22-h-13,Thanh chuyển động LG31-1200 (H=22; h=13),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: LG31-1200 (H=22; h=13); màu: Tiêu chuẩn; phương án: XIII, XIV"
DH-TK-38G,Vấu hãm TK-38G,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: TK-38G; màu: Tiêu chuẩn; phương án: XIII, XIV"
DH-LHLS1-K24.5G29.5J140L4,Bánh xe đôi LHLS1-K24.5G29.5J140L4,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: LHLS1-K24.5G29.5J140L4; màu: Tiêu chuẩn; phương án: XIII, XIV"
DH-TT95-14,Đệm chống đập cánh TT95-14,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: TT95-14; màu: Đen; phương án: XIII, XIV"
DH-TLXTS-tr-i-ph-i,"Tay kéo TLXTS (trái, phải)",ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: TLXTS (trái, phải); màu: Trắng / Đen; phương án: XIV"
DH-TLXL,Tay kéo TLXL,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: TLXL; màu: Trắng / Đen; phương án: XIV
DH-F65A-F55EU45-24,Tay nắm F65A(F55EU45-24),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: F65A(F55EU45-24); màu: Đen - Trắng; phương án: XV
DH-LG11-600-h-10,Thanh chuyển động LG11-600 (h=10),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: LG11-600 (h=10); màu: Tiêu chuẩn; phương án: XV
DH-PTXC22B-16,Bản lề chữ A PTXC22B-16,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: PTXC22B-16; màu: Tiêu chuẩn; phương án: XV
DH-ZH-JTL1,Bánh xe ray trên ZH-JTL1,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: ZH-JTL1; màu: Đen - Trắng; phương án: XVI, XVII, XVIII, XIX"
DH-ZH-JTL2,Bánh xe ray dưới ZH-JTL2,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: ZH-JTL2; màu: Đen - Trắng; phương án: XVI, XVII, XVIII, XIX"
DH-ZH-JTL3,Bản lề biên ZH-JTL3,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: ZH-JTL3; màu: Đen - Trắng; phương án: XVI, XVII, XVIII, XIX"
DH-ZH-JTL4,Tay kéo chữ D ZH-JTL4,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: ZH-JTL4; màu: Đen - Trắng; phương án: XVI, XVII, XVIII, XIX"
DH-F62A-L-35,Tay nắm F62A (L=35),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: F62A (L=35); màu: Đen - Trắng; phương án: XVI, XVII, XVIII, XIX"
DH-F12G,Bộ chuyển động F12G,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: F12G; màu: Tiêu chuẩn; phương án: XVI, XVII, XVIII, XIX"
DH-22-1400-L-14,Thanh chuyển động 22-1400 (L=14,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: 22-1400 (L=14; màu: Tiêu chuẩn; phương án: XVI
DH-PM-23-L8-90-M5-70,"Tay nắm PM-23 (L8*90, M5*70)",ACCESSORY,DRAHO,Set,,1,"Mã báo giá: PM-23 (L8*90, M5*70); màu: Đen - Trắng; phương án: XVI, XVIII"
DH-72-36-36T,Lõi khóa 72#36/36T,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: 72#36/36T; màu: Mạ Crom; phương án: XVI, XVII, XVIII, XIX"
DH-KB-5G,Miệng khóa KB-5G,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: KB-5G; màu: Tiêu chuẩn; phương án: XVI, XVIII"
DH-LG22-L-1400,Thanh chuyển động LG22 (L=1400),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: LG22 (L=1400); màu: Tiêu chuẩn; phương án: XVII, XVIII, XIX"
DH-PM-23-L-90-M5-70,"Tay nắm PM-23 (L=90, M5*70)",ACCESSORY,DRAHO,Set,,1,"Mã báo giá: PM-23 (L=90, M5*70); màu: Đen - Trắng; phương án: XVII"
DH-FB521-L500,Thanh chốt cánh phụ FB521(L500),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB521(L500); màu: Đen - Trắng; phương án: XVII, XIX"
DH-FB521-L250,Thanh chốt cánh phụ FB521(L250),ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB521(L250); màu: Đen - Trắng; phương án: XVII, XIX"
DH-FB7D,Miệng chốt FB7D,ACCESSORY,DRAHO,Nos,,1,"Mã báo giá: FB7D; màu: Tiêu chuẩn / Đen - Trắng; phương án: XVII, XIX"
DH-PM-23-L-90-M5-65,"Tay nắm PM-23 (L=90, M5*65)",ACCESSORY,DRAHO,Set,,1,"Mã báo giá: PM-23 (L=90, M5*65); màu: Đen - Trắng; phương án: XIX"
DH-F30A-F30EU24,Tay nắm F30A (F30EU24),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: F30A (F30EU24); màu: Đen - Trắng; phương án: XX
DH-FB7H,Chốt chống mở sai FB7H,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB7H; màu: Tiêu chuẩn; phương án: XX
DH-FB3T-H-6.5,Thanh Chốt giữ lật FB3T (H=6.5),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB3T (H=6.5); màu: Tiêu chuẩn; phương án: XX
DH-FB1F,Chốt chống tháo cánh FB1F,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB1F; màu: Tiêu chuẩn; phương án: XX
DH-FB4D,Miệng chốt FB4D,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB4D; màu: Tiêu chuẩn; phương án: XX
DH-DD01,Đệm kê cánh DD01,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: DD01; màu: Đen - Trắng; phương án: XX
DH-FB2L-H-6.5,Bộ chuyển góc FB2L (H=6.5),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB2L (H=6.5); màu: Tiêu chuẩn; phương án: XX
DH-FB1X,Thanh giằng lật FB1X,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FB1X; màu: Tiêu chuẩn; phương án: XX
DH-NDHYA01-Ph-i,Bản lề trên NDHYA01 (Phải),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: NDHYA01 (Phải); màu: Đen - Trắng; phương án: XX
DH-NDHYB01-Ph-i,Bản lề dưới NDHYB01 (Phải),ACCESSORY,DRAHO,Nos,,1,Mã báo giá: NDHYB01 (Phải); màu: Đen - Trắng; phương án: XX
DH-FSG1,Nắp bịt rãnh thoát nước FSG1,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: FSG1; màu: Đen - Trắng; phương án: XX
DH-OSXW20-10,Tay hạn vị góc OSXW20-10,ACCESSORY,DRAHO,Nos,,1,Mã báo giá: OSXW20-10; màu: Tiêu chuẩn; phương án: XX
```

**`Item Price`:**

```csv
item_code,price_list,price_list_rate,currency,valid_from,buying,selling
DH-F58A-F57EU30,Standard Selling,65035,VND,2023-05-22,0,1
DH-LG12-400-H-24-h-10,Standard Selling,25536,VND,2023-05-22,0,1
DH-F13CI,Standard Selling,5450,VND,2023-05-22,0,1
DH-DD05,Standard Selling,1036,VND,2023-05-22,0,1
DH-PTHC221-10,Standard Selling,56569,VND,2023-05-22,0,1
DH-PTHC221-12,Standard Selling,62980,VND,2023-05-22,0,1
DH-PTHC221-14,Standard Selling,67169,VND,2023-05-22,0,1
DH-PTHC221-16,Standard Selling,75291,VND,2023-05-22,0,1
DH-PTHC221-18,Standard Selling,84993,VND,2023-05-22,0,1
DH-PTHC221-22,Standard Selling,106829,VND,2023-05-22,0,1
DH-PTSC29A-8,Standard Selling,34452,VND,2023-05-22,0,1
DH-PTSC29A-10,Standard Selling,37397,VND,2023-05-22,0,1
DH-PTSC29A-12,Standard Selling,39002,VND,2023-05-22,0,1
DH-PTSC29A-14,Standard Selling,40198,VND,2023-05-22,0,1
DH-PTSC29A-16,Standard Selling,45783,VND,2023-05-22,0,1
DH-L409-B17,Standard Selling,62828,VND,2023-05-22,0,1
DH-AQXW16-5-Tr-i-ho-c-Ph-i,Standard Selling,21202,VND,2023-05-22,0,1
DH-ZH-094-3,Standard Selling,47163,VND,2023-05-22,0,1
DH-PTXW22A-12,Standard Selling,34725,VND,2023-05-22,0,1
DH-FB3H-H-24,Standard Selling,13779,VND,2023-05-22,0,1
DH-FB6I-P-H-10,Standard Selling,12615,VND,2023-05-22,0,1
DH-F14CI,Standard Selling,6621,VND,2023-05-22,0,1
DH-FB516,Standard Selling,50012,VND,2023-05-22,0,1
DH-FB7T,Standard Selling,12583,VND,2023-05-22,0,1
DH-FB11D,Standard Selling,8884,VND,2023-05-22,0,1
DH-FB513,Standard Selling,40503,VND,2023-05-22,0,1
DH-FB8D,Standard Selling,9341,VND,2023-05-22,0,1
DH-FB521-L-500,Standard Selling,44579,VND,2023-05-22,0,1
DH-FB521-L-250,Standard Selling,24492,VND,2023-05-22,0,1
DH-PM-23,Standard Selling,119300,VND,2023-05-22,0,1
DH-2885C,Standard Selling,138993,VND,2023-05-22,0,1
DH-79-32-47T,Standard Selling,114156,VND,2023-05-22,0,1
DH-KB-19AG,Standard Selling,15039,VND,2023-05-22,0,1
DH-ZH-168,Standard Selling,126330,VND,2023-05-22,0,1
DH-ZH-LH63,Standard Selling,130190,VND,2023-05-22,0,1
DH-2885C1,Standard Selling,158510,VND,2023-05-22,0,1
DH-79-47-32B,Standard Selling,114156,VND,2023-05-22,0,1
DH-KB-18AG,Standard Selling,15039,VND,2023-05-22,0,1
DH-FB517,Standard Selling,40879,VND,2023-05-22,0,1
DH-FB9T,Standard Selling,13322,VND,2023-05-22,0,1
DH-ZH-169,Standard Selling,131346,VND,2023-05-22,0,1
DH-TL-1-TLG-4.5EG,Standard Selling,31467,VND,2023-05-22,0,1
DH-TK-3X,Standard Selling,5088,VND,2023-05-22,0,1
DH-HLD20-K24.9G34.4J140,Standard Selling,11396,VND,2023-05-22,0,1
DH-FDK3,Standard Selling,5329,VND,2023-05-22,0,1
DH-FD1-LX,Standard Selling,1717,VND,2023-05-22,0,1
DH-FD1-RX,Standard Selling,1717,VND,2023-05-22,0,1
DH-FD1-LS,Standard Selling,1717,VND,2023-05-22,0,1
DH-FD1-RS,Standard Selling,1717,VND,2023-05-22,0,1
DH-FZJ1-S,Standard Selling,635,VND,2023-05-22,0,1
DH-FZJ1-K,Standard Selling,635,VND,2023-05-22,0,1
DH-TU2093-LL-Ph-i,Standard Selling,24372,VND,2023-05-22,0,1
DH-SKG-44-Z5,Standard Selling,2769,VND,2023-05-22,0,1
DH-LG31-1200-H-22-h-13,Standard Selling,85013,VND,2023-05-22,0,1
DH-TK-38G,Standard Selling,4979,VND,2023-05-22,0,1
DH-LHLS1-K24.5G29.5J140L4,Standard Selling,44456.2,VND,2023-05-22,0,1
DH-TT95-14,Standard Selling,5156,VND,2023-05-22,0,1
DH-TLXTS-tr-i-ph-i,Standard Selling,119324,VND,2023-05-22,0,1
DH-TLXL,Standard Selling,55324,VND,2023-05-22,0,1
DH-F65A-F55EU45-24,Standard Selling,87834,VND,2023-05-22,0,1
DH-LG11-600-h-10,Standard Selling,24332,VND,2023-05-22,0,1
DH-PTXC22B-16,Standard Selling,80587,VND,2023-05-22,0,1
DH-ZH-JTL1,Standard Selling,202374,VND,2023-05-22,0,1
DH-ZH-JTL2,Standard Selling,165468,VND,2023-05-22,0,1
DH-ZH-JTL3,Standard Selling,56833,VND,2023-05-22,0,1
DH-ZH-JTL4,Standard Selling,85001,VND,2023-05-22,0,1
DH-F62A-L-35,Standard Selling,49844,VND,2023-05-22,0,1
DH-F12G,Standard Selling,43616,VND,2023-05-22,0,1
DH-22-1400-L-14,Standard Selling,40840,VND,2023-05-22,0,1
DH-PM-23-L8-90-M5-70,Standard Selling,119300,VND,2023-05-22,0,1
DH-72-36-36T,Standard Selling,107736,VND,2023-05-22,0,1
DH-KB-5G,Standard Selling,11909,VND,2023-05-22,0,1
DH-LG22-L-1400,Standard Selling,40840,VND,2023-05-22,0,1
DH-PM-23-L-90-M5-70,Standard Selling,119300,VND,2023-05-22,0,1
DH-FB521-L500,Standard Selling,44579,VND,2023-05-22,0,1
DH-FB521-L250,Standard Selling,24492,VND,2023-05-22,0,1
DH-FB7D,Standard Selling,3925,VND,2023-05-22,0,1
DH-PM-23-L-90-M5-65,Standard Selling,119300,VND,2023-05-22,0,1
DH-F30A-F30EU24,Standard Selling,75114,VND,2023-05-22,0,1
DH-FB7H,Standard Selling,37068,VND,2023-05-22,0,1
DH-FB3T-H-6.5,Standard Selling,17655,VND,2023-05-22,0,1
DH-FB1F,Standard Selling,10593,VND,2023-05-22,0,1
DH-FB4D,Standard Selling,14855,VND,2023-05-22,0,1
DH-DD01,Standard Selling,1380,VND,2023-05-22,0,1
DH-FB2L-H-6.5,Standard Selling,54522,VND,2023-05-22,0,1
DH-FB1X,Standard Selling,112141,VND,2023-05-22,0,1
DH-NDHYA01-Ph-i,Standard Selling,48223,VND,2023-05-22,0,1
DH-NDHYB01-Ph-i,Standard Selling,93227,VND,2023-05-22,0,1
DH-FSG1,Standard Selling,1148,VND,2023-05-22,0,1
DH-OSXW20-10,Standard Selling,26483,VND,2023-05-22,0,1
```

**16 mã có hai mức giá** (cùng mã, hai phương án báo giá khác nhau). **13 mã có mức cao chỉ ở phương án XIII** (cửa đi lùa 4 cánh, 1 tay đa điểm + 2 chốt sập), cao hơn đều 16,7–16,8 % so với cùng mã ở phương án khác; 3 mã còn lại chênh 4–5 % (`DD05`, `PTSC29A-12`) hoặc nằm cùng nhóm. Nguồn không nêu lý do, nên cần quyết định dùng mức nào:

| Mã | Giá thấp | Giá cao | Chênh | Phương án giá thấp | Phương án giá cao |
|----|---------:|--------:|------:|--------------------|-------------------|
| `DD05` | 1.036 | 1.084 | 4.6 % | I | II, III, IV, V.1, V.2, V.3, XV |
| `F58A (F57EU30)` | 65.035 | 75.975 | 16.8 % | I, III, IV, V.1, V.2, V.3, XIV | XIII |
| `FD1-LS` | 1.717 | 2.006 | 16.8 % | XI, XII, XIV | XIII |
| `FD1-LX` | 1.717 | 2.006 | 16.8 % | XI, XII, XIV | XIII |
| `FD1-RS` | 1.717 | 2.006 | 16.8 % | XI, XII, XIV | XIII |
| `FD1-RX` | 1.717 | 2.006 | 16.8 % | XI, XII, XIV | XIII |
| `FDK3` | 5.329 | 6.225 | 16.8 % | XI, XII, XIV | XIII |
| `FZJ1-K` | 635 | 741 | 16.7 % | XI, XII, XIV | XIII |
| `FZJ1-S` | 635 | 741 | 16.7 % | XI, XII, XIV | XIII |
| `LG31-1200 (H=22; h=13)` | 72.771 | 85.013 | 16.8 % | XIV | XIII |
| `LHLS1-K24.5G29.5J140L4` | 38.055 | 44.456 | 16.8 % | XIV | XIII |
| `PTSC29A-12` | 37.461 | 39.002 | 4.1 % | XV | I |
| `TK-38G` | 4.262 | 4.979 | 16.8 % | XIV | XIII |
| `TK-3X` | 5.088 | 5.944 | 16.8 % | XI, XIV | XIII |
| `TL-1 (TLG-4.5EG)` | 31.467 | 36.760 | 16.8 % | XI | XIII |
| `TT95-14` | 4.414 | 5.156 | 16.8 % | XIV | XIII |

### 7.3 `AL Accessory Set` dựng từ báo giá

23 phương án báo giá chia thành 9 họ sản phẩm AlumGlass (cột đề xuất; chưa có file nào xác nhận tên khớp). Phương án nào không có sản phẩm tương ứng trong danh sách đang dùng thì để trống.

| Phương án | Tên trên báo giá | Sản phẩm đề xuất | Loại khóa / ghi chú | Dòng có SL | Tổng báo giá |
|-----------|------------------|------------------|---------------------|-----------:|-------------:|
| I | Xingfa 55 -Cửa sổ hất - 1 cánh, đa điểm | `CSMH-1C` | Khóa đa điểm | 6 | 314.747 |
| II | Xingfa 55 - Cửa sổ hất - 1 cánh, đơn điểm | `CSMH-1C` | Khóa đơn điểm | 4 | 276.296 |
| III | Xingfa 55 - Cửa sổ 1 cánh mở quay - đa điểm - bản lề chữ A | `CSMQ-1C` | Khóa đa điểm; Chữ A | 6 | 259.179 |
| IV | Xingfa 55 - Cửa sổ 1 cánh mở quay - đa điểm - bản lề cối | `CSMQ-1C` | Khóa đa điểm; Bản lề Cối | 7 | 253.892 |
| V.1 | Xingfa 55 - Cửa sổ 2 cánh mở quay - đa điểm | `CSMQ-2C` | Khóa đa điểm | 10 | 504.446 |
| V.2 | Xingfa 55 - Cửa sổ 2 cánh mở quay - đa điểm | `CSMQ-2C` | Khóa đa điểm | 8 | 497.946 |
| V.3 | Xingfa 55 - Cửa sổ 2 cánh mở quay - đa điểm | `CSMQ-2C` | Khóa đa điểm | 10 | 499.253 |
| VI.1 | Xingfa 55 - Cửa đi mở quay - 1 cánh, đơn điểm | `CDMQ-1C` | Khóa đơn điểm | 5 | 766.478 |
| VI.2 | Xingfa 55 - Cửa đi mở quay - 1 cánh, đơn điểm | `CDMQ-1C` | Khóa đơn điểm | 5 | 778.058 |
| VII | Xingfa 55 - Cửa đi mở quay - 1 cánh, đa điểm | `CDMQ-1C` | Khóa đa điểm | 7 | 833.705 |
| VIII | Xingfa 55 - Cửa đi mở quay - 2 cánh, đơn điểm | `CDMQ-2C` | Khóa đơn điểm | 8 | 1.244.569 |
| IX | Xingfa 55 - Cửa đi mở quay - 2 cánh, đa điểm | `CDMQ-2C` | Khóa đa điểm | 9 | 1.318.184 |
| X | Xingfa 55 - Cửa đi mở quay - 4 cánh, đa điểm | `CDMQ-4C` | Khóa đa điểm | 11 | 2.359.801 |
| XI | Xingfa 2001/93 - Cửa sổ lùa 2 cánh - chốt sập | `CSL-2C` | Khóa tự động sập | 10 | 140.299 |
| XII | Xingfa 2001/93 - Cửa sổ lùa 2 cánh - Khóa sò | `CSL-2C` | Khóa sò | 10 | 121.471 |
| XIII | Xingfa 2001/93 - Cửa đi lùa 4 cánh - 1 Tay đa điểm + 2 chốt sập | `CDL-4C` | Phương án 1 | 14 | 670.606 |
| XIV | Xingfa 2001/93 - Cửa đi lùa 4 cánh - 1 Tay đa điểm + 2 tay nắm ch… | `CDL-4C` | Phương án 2 | 15 | 860.406 |
| XV | Cửa sổ mở hất đa điểm - Mặt dựng giấu đố Xingfa 65 | `CW-CS` | Khóa đa điểm | 6 | 363.498 |
| XVI | Xếp trượt 3 cánh (3:3:0) Xingfa 63 - W750 x H2800 mm, tải trọng t… | — | — | 11 | 1.403.752 |
| XVII | Xếp trượt 4 cánh (4:3:1) Xingfa 63 - W750 x H2800 mm, tải trọng t… | `CDGT-4C` | — | 14 | 1.654.302 |
| XVIII | Xếp trượt 5 cánh (5:5:0) Xingfa 63 - W750 x H2800 mm, tải trọng t… | `CDGT-5C` | — | 11 | 2.259.067 |
| XIX | Xếp trượt 6 cánh (6:3:3) Xingfa 63 - W750 x H2800 mm, tải trọng t… | — | — | 14 | 2.509.617 |
| XX | Cửa sổ quay lật W750 x H1500 mm, tải trọng tối đa 90kg/cánh | — | — | 13 | 506.799 |

Mã bộ đề xuất: `ACC-<sản phẩm>-DRAHO-2305` (hậu tố `2305` = báo giá tháng 05/2023) để không trùng bộ `ACC-CDMQ-2C-DRAHO` đã dựng từ file Felite (mã khác: `MSC28/II`, `T-MJ06`…).

#### 7.3.1 Cửa đi mở quay 2 cánh (phương án VIII + IX)

- `set_code`: `ACC-CDMQ-2C-DRAHO-2305`; `set_name`: Bộ PK Cửa đi mở quay 2 cánh — Draho (báo giá 05/2023); `product_type`: `DOOR`; nhóm lựa chọn: **Loại khóa**.

| # | Slug | `item_code` | Tên | SL | Lựa chọn | Đơn giá | Thành tiền |
|--:|------|-------------|-----|---:|----------|--------:|-----------:|
| 1 | `tay_nam` | `DH-PM-23` | Tay nắm | 1 | (luôn có) | 119.300 | 119.300 |
| 2 | `loi_khoa` | `DH-79-47-32B` | Lõi khóa | 1 | (luôn có) | 114.156 | 114.156 |
| 3 | `mieng_khoa` | `DH-KB-18AG` | Miệng khóa | 2 | (luôn có) | 15.039 | 30.078 |
| 4 | `ban_le` | `DH-ZH-168` | Bản lề | 6 | (luôn có) | 126.330 | 757.980 |
| 5 | `than_khoa_don_diem` | `DH-2885C` | Thân khóa đơn điểm | 1 | Khóa đơn điểm | 138.993 | 138.993 |
| 6 | `chot_lien_dong` | `DH-FB516` | Chốt liên động | 1 | Khóa đơn điểm | 50.012 | 50.012 |
| 7 | `dau_chot` | `DH-FB7T` | Đầu chốt | 2 | Khóa đơn điểm | 12.583 | 25.166 |
| 8 | `mieng_chot_fb11d` | `DH-FB11D` | Miệng chốt | 1 | Khóa đơn điểm | 8.884 | 8.884 |
| 9 | `than_khoa_da_diem` | `DH-2885C1` | Thân khóa đa điểm | 1 | Khóa đa điểm | 158.510 | 158.510 |
| 10 | `dau_khoa_bien` | `DH-FB6I-P-H-10` | Đầu khóa biên | 2 | Khóa đa điểm | 12.615 | 25.230 |
| 11 | `vau_ham` | `DH-F14CI` | Vấu hãm | 2 | Khóa đa điểm | 6.621 | 13.242 |
| 12 | `thanh_chot_phu` | `DH-FB513` | Thanh chốt phụ | 2 | Khóa đa điểm | 40.503 | 81.006 |
| 13 | `mieng_chot_fb8d` | `DH-FB8D` | Miệng chốt | 2 | Khóa đa điểm | 9.341 | 18.682 |

Kiểm tổng: Khóa đơn điểm: 1.244.569 so với báo giá VIII 1.244.569 → khớp; Khóa đa điểm: 1.318.184 so với báo giá IX 1.318.184 → khớp.

#### 7.3.2 Cửa sổ lùa 2 cánh (phương án XI + XII)

- `set_code`: `ACC-CSL-2C-DRAHO-2305`; `set_name`: Bộ PK Cửa sổ lùa 2 cánh — Draho (báo giá 05/2023); `product_type`: `WINDOW`; nhóm lựa chọn: **Loại khóa**.

| # | Slug | `item_code` | Tên | SL | Lựa chọn | Đơn giá | Thành tiền |
|--:|------|-------------|-----|---:|----------|--------:|-----------:|
| 1 | `banh_xe_don` | `DH-HLD20-K24.9G34.4J140` | Bánh xe đơn | 4 | (luôn có) | 11.396 | 45.584 |
| 2 | `dem_chong_nhac` | `DH-FDK3` | Đệm chống nhấc | 1 | (luôn có) | 5.329 | 5.329 |
| 3 | `dem_dan_huong_fd1_lx` | `DH-FD1-LX` | Đệm dẫn hướng | 2 | (luôn có) | 1.717 | 3.434 |
| 4 | `dem_dan_huong_fd1_rx` | `DH-FD1-RX` | Đệm dẫn hướng | 2 | (luôn có) | 1.717 | 3.434 |
| 5 | `dem_dan_huong_fd1_ls` | `DH-FD1-LS` | Đệm dẫn hướng | 2 | (luôn có) | 1.717 | 3.434 |
| 6 | `dem_dan_huong_fd1_rs` | `DH-FD1-RS` | Đệm dẫn hướng | 2 | (luôn có) | 1.717 | 3.434 |
| 7 | `dem_giam_chan_canh` | `DH-FZJ1-S` | Đệm giảm chấn cánh | 2 | (luôn có) | 635 | 1.270 |
| 8 | `dem_giam_chan_khung` | `DH-FZJ1-K` | Đệm giảm chấn khung | 2 | (luôn có) | 635 | 1.270 |
| 9 | `khoa_am_tu_sap` | `DH-TL-1-TLG-4.5EG` | Khóa âm tự sập | 2 | Khóa tự động sập | 31.467 | 62.934 |
| 10 | `vau_khoa_am` | `DH-TK-3X` | Vấu khóa âm | 2 | Khóa tự động sập | 5.088 | 10.176 |
| 11 | `chot_so` | `DH-TU2093-LL-Ph-i` | Chốt sò | 2 | Khóa sò | 24.372 | 48.744 |
| 12 | `mieng_so` | `DH-SKG-44-Z5` | Miệng sò | 2 | Khóa sò | 2.769 | 5.538 |

Kiểm tổng: Khóa tự động sập: 140.299 so với báo giá XI 140.299 → khớp; Khóa sò: 121.471 so với báo giá XII 121.471 → khớp.

#### 7.3.3 Cửa sổ mở quay 1 cánh (phương án III + IV)

- `set_code`: `ACC-CSMQ-1C-DRAHO-2305`; `set_name`: Bộ PK Cửa sổ mở quay 1 cánh — Draho (báo giá 05/2023); `product_type`: `WINDOW`; nhóm lựa chọn: **Loại bản lề**.

| # | Slug | `item_code` | Tên | SL | Lựa chọn | Đơn giá | Thành tiền |
|--:|------|-------------|-----|---:|----------|--------:|-----------:|
| 1 | `tay_nam_cua_so` | `DH-F58A-F57EU30` | Tay nắm cửa sỏ | 1 | (luôn có) | 65.035 | 65.035 |
| 2 | `thanh_chuyen_dong` | `DH-LG12-400-H-24-h-10` | Thanh chuyển động | 1 | (luôn có) | 25.536 | 25.536 |
| 3 | `vau_ham` | `DH-F13CI` | Vấu hãm | 2 | (luôn có) | 5.450 | 10.900 |
| 4 | `dem_chong_xe` | `DH-DD05` | Đệm chống xệ | 2 | (luôn có) | 1.084 | 2.168 |
| 5 | `chot_an_toan` | `DH-AQXW16-5-Tr-i-ho-c-Ph-i` | Chốt an toàn | 1 | (luôn có) | 21.202 | 21.202 |
| 6 | `ban_le_chu_a` | `DH-PTHC221-14` | Bản lề chữ A | 2 | Chữ A | 67.169 | 134.338 |
| 7 | `ban_le_coi` | `DH-ZH-094-3` | Bản lề cối | 2 | Bản lề Cối | 47.163 | 94.326 |
| 8 | `tay_chong` | `DH-PTXW22A-12` | Tay chống | 1 | Bản lề Cối | 34.725 | 34.725 |

Kiểm tổng: Chữ A: 259.179 so với báo giá III 259.179 → khớp; Bản lề Cối: 253.892 so với báo giá IV 253.892 → khớp.

**`AL Slug Library`** cho 3 bộ trên (`category = PK`):

```csv
slug,label,category
tay_nam,Tay nắm,PK
loi_khoa,Lõi khóa,PK
mieng_khoa,Miệng khóa,PK
ban_le,Bản lề,PK
than_khoa_don_diem,Thân khóa đơn điểm,PK
chot_lien_dong,Chốt liên động,PK
dau_chot,Đầu chốt,PK
mieng_chot_fb11d,Miệng chốt,PK
than_khoa_da_diem,Thân khóa đa điểm,PK
dau_khoa_bien,Đầu khóa biên,PK
vau_ham,Vấu hãm,PK
thanh_chot_phu,Thanh chốt phụ,PK
mieng_chot_fb8d,Miệng chốt,PK
banh_xe_don,Bánh xe đơn,PK
dem_chong_nhac,Đệm chống nhấc,PK
dem_dan_huong_fd1_lx,Đệm dẫn hướng,PK
dem_dan_huong_fd1_rx,Đệm dẫn hướng,PK
dem_dan_huong_fd1_ls,Đệm dẫn hướng,PK
dem_dan_huong_fd1_rs,Đệm dẫn hướng,PK
dem_giam_chan_canh,Đệm giảm chấn cánh,PK
dem_giam_chan_khung,Đệm giảm chấn khung,PK
khoa_am_tu_sap,Khóa âm tự sập,PK
vau_khoa_am,Vấu khóa âm,PK
chot_so,Chốt sò,PK
mieng_so,Miệng sò,PK
tay_nam_cua_so,Tay nắm cửa sỏ,PK
thanh_chuyen_dong,Thanh chuyển động,PK
dem_chong_xe,Đệm chống xệ,PK
chot_an_toan,Chốt an toàn,PK
ban_le_chu_a,Bản lề chữ A,PK
ban_le_coi,Bản lề cối,PK
tay_chong,Tay chống,PK
```

Ba bộ dùng hai cột **Nhóm lựa chọn / Lựa chọn** theo đề xuất ở `Tài_liệu_nguồn_biến…` §12; `AL Accessory Item` hiện chưa có hai field này. Phương án nhiều biến thể (V.1–V.3, VI.1–VI.2, XIII–XIV) chưa gộp vì file không nói chúng khác nhau ở điểm nào; xem Phụ lục A.

### 7.4 Bảng "Phương án phụ kiện" (Bảng 3) và vì sao không dùng làm bộ có giá

| Sản phẩm | Dòng | SL > 0 | SL > 0 có giá ở báo giá |
|----------|-----:|-------:|------------------------:|
| Cửa đi mở quay XF55-1C | 13 | 5 | 4 |
| Cửa đi mở quay XF55-2C | 13 | 7 | 5 |
| Cửa đi mở quay XF55-4C | 13 | 10 | 7 |
| Cửa đi mở quay XFVC-1C | 13 | 5 | 2 |
| Cửa đi mở quay XFVC-2C | 13 | 7 | 3 |
| Cửa đi mở quay XFVC-4C | 13 | 7 | 3 |
| Cửa sổ mở quay XF55-1C | 11 | 6 | 1 |
| Cửa sổ mở quay XF55-2C | 11 | 8 | 2 |
| Cửa sổ mở quay XFVC-1C | 11 | 5 | 0 |
| Cửa sổ mở quay XFVC-2C | 11 | 7 | 1 |
| Cửa sổ mở hất XF55-1C | 8 | 7 | 1 |
| Cửa sổ mở hất XFVC-1C | 8 | 6 | 0 |
| Cửa đi lùa XF93-2C | 12 | 12 | 9 |
| Cửa đi lùa XF93-4C | 12 | 12 | 9 |
| Cửa sổ lùa XF93-2C | 12 | 12 | 11 |
| Cửa sổ lùa XF93-4C | 12 | 12 | 11 |

Tổng: 128 dòng có SL > 0, trong đó 69 dòng có mã khớp một mã có giá. Mã bảng 3 dạng "Series" (`PTHC221-Series`, `LG12-Series(H=24,h=10)`) là họ mã, báo giá ghi theo cỡ cụ thể (`PTHC221-14`). Bảng 3 giữ cả phương án thay thế với **SL = 0** (ví dụ lõi khóa `72#36/36B`), phù hợp để làm danh sách lựa chọn, không phải bộ phụ kiện cuối.

So sánh cửa đi mở quay 2 cánh XF55:

| Vị trí | Bảng 3 (SL > 0) | Báo giá VIII (đơn điểm) |
|--------|-----------------|--------------------------|
| Tay nắm | `PM-27-Series` × 1 | `PM-23` × 1 |
| Thân khóa | `2885C` × 1 | `2885C` × 1 |
| Lõi khóa | `79#47/32B` × 1 | `79#47/32B` × 1 |
| Miệng khóa | `KB-18AG` × 1 | `KB-18AG` × 2 |
| Chốt | `FB521` × 2 | `FB516` × 1, `FB7T` × 2 |
| Miệng chốt | `FB8D` × 1 | `FB11D` × 1 |
| Bản lề | `ZH-168` × 6 | `ZH-168` × 6 |

**Bảng 4** (70 dòng): phương án thay thế theo vị trí, ví dụ tay nắm `PM-27`/`PM-23`, bản lề cối `ZH-129` (cửa đi hệ XFVC), `ZH-188` (khung - cánh XF55), `ZH-168`, `ZH-169-1`. **Bảng 6** (291 dòng): 33 phương án theo hệ, chưa có giá:

| Phương án | Dòng |
|-----------|-----:|
| Cửa mở quay trong 180° - hất dưới NKND-180XG1 | 11 |
| Cửa mở quay ngoài 90° - hất trên WKSX-90XG2 | 11 |
| Cửa mở quay trong rãnh Euro, 2 điểm khóa NK-001 | 10 |
| Cửa mở quay trong rãnh Euro, đa điểm khóa NK-002 | 11 |
| Cửa mở quay trong rãnh Euro (kiểu False Atrium) NK-005 | 12 |
| Cửa mở quay ngoài không rãnh WK-001 | 8 |
| Cửa mở quay ngoài không rãnh WK-002 | 7 |
| Cửa mở quay ngoài rãnh Euro 55 WK-005 | 8 |
| Cửa hất trên vách kính, rãnh không chuẩn Euro WX-001 | 7 |
| Cửa hất trên vách kính, đa điểm khóa rãnh Euro WX-002 | 10 |
| Cửa sổ hất rãnh Euro 55 WX-003 | 8 |
| Cửa sổ trượt 93/2001 PTL-001 | 7 |
| Cửa đi trượt 93/2001 PTL-002 | 8 |
| Cửa đi trượt 93/2001 PTL-003 | 9 |
| Cửa trượt cách nhiệt TT95 PTL-005 | 15 |
| Cửa đi trượt PTL-006 | 7 |
| Cửa đi trượt 93/2001 PTL-007 | 8 |
| Cửa đi trượt 93/2001 PTL-007-1 | 9 |
| Cửa đi trượt 93/2001 PTL-007-2 | 8 |
| Cửa đi trượt 93/2001 PTL-007-3 | 9 |
| Cửa đi trượt PTL-008 | 8 |
| Cửa đi trượt 93/2001 PTL-009 | 10 |
| Cửa đi trượt PTL-009-1 | 10 |
| Cửa đi trượt PTL-010 | 8 |
| Cửa đi trượt PTL-010-1 | 11 |
| Cửa xếp trượt JTL-001 | 12 |
| Cửa đi mở quay đơn PM-001A | 4 |
| Cửa đi mở quay 2 cánh rãnh Euro 55 PM-002 | 7 |
| Cửa đi mở quay 2 cánh đa điểm rãnh Euro PM-002-1 | 10 |
| Cửa đi mở quay 2 cánh đa điểm rãnh Euro 55 PM-002-2 | 11 |
| Cửa đi mở quay 4 cánh đa điểm rãnh Euro 55 PM-003 | 12 |
| Cửa đi mở quay có thanh ngang giữa PM-004 | 5 |

---

## 8. Điểm dữ liệu cần quyết định

1. **Giá nhôm:** không có trong cả 4 file. Cần nguồn giá theo kg (theo màu, độ dày, bề mặt) trước khi báo giá bằng profile thật.
2. **Báo giá Draho đã cũ** (22/05/2023) và chưa gồm VAT 10 %. Nên xin bảng giá mới hoặc dựa vào `valid_from` để thay khi có giá mới.
3. **16 mã có hai mức giá** (mục 7.2): chọn mức nào, hoặc phương án nào dùng mức nào.
4. **Hai nguồn phụ kiện lệch mã** (Bảng 3 và báo giá, mục 7.4): đề xuất báo giá làm nguồn có giá, Bảng 3 làm danh sách phương án thay thế.
5. **Đông Á:** 69 mã mâu thuẫn, 216 dòng thiếu độ dày, 59 dòng thiếu tỷ trọng (mục 5.2, 5.4).
6. **Nẹp kính hai nhóm** (mục 6.2): file không nói nhóm nào đi với profile nào.
7. **Tên hệ Xingfa:** dữ liệu mẫu dùng `XF55`…; seed đã có `XINGFA_55`. Chọn một cách đặt tên và giữ nhất quán.
8. **Offset hệ nhôm** (`OFFSET_FRAME`, `OFFSET_GLASS`…) không có trong file, cần bổ sung.
9. **Hai họ mã Draho:** tài liệu Felite dùng `MSC28/II`, `T-MJ06`…; báo giá này dùng `PM-23`, `2885C`, `ZH-168`… cho cùng loại cửa. Xác nhận họ mã nào đang bán.
10. **Phương án nhiều biến thể** (V.1–V.3, VI.1–VI.2, XIII–XIV) chưa gộp thành bộ vì file không nói chúng khác nhau ở đâu.
11. **Hình ảnh:** đường dẫn `D:\…` không dùng được; ảnh Xingfa (`/private/files/<mã>.jpg`) chỉ dùng được nếu đã tải lên site.

---

## 9. Thứ tự nạp

1. `Brand`: `DONGA`, `DRAHO`. `Item Group`: `NHOM_DONGA`. Kiểm tra UOM `Nos`, `Set`.
2. `AL Profile System`: 6 hệ Xingfa (mục 3.2) và các hệ Đông Á cần dùng.
3. `Item` nhôm Xingfa (mục 4.2), sau đó Đông Á (mục 5.3 theo cùng quy tắc, **sau khi sửa mã mâu thuẫn**).
4. `Item` và `Item Price` phụ kiện Draho (mục 7.2). Chốt mức giá cho 16 mã hai giá trước khi nạp.
5. `AL Rule` nẹp kính (mục 6.2) sau khi `Item` nẹp `XF-C3296`… đã có.
6. `AL Slug Library` (mục 7.3), rồi `AL Accessory Set`, rồi gắn `default_accessory_set` vào `AL Bom Set`.
7. Chạy thử một báo giá và đối chiếu tổng phụ kiện với kiểm tổng ở mục 7.3.

---

## Phụ lục A. 23 phương án báo giá Draho đầy đủ

Tất cả 23 phương án đã kiểm: tổng (SL × đơn giá) của các dòng bằng đúng dòng TOTAL của báo giá. Dòng **SL "—"** là cỡ hoặc mã thay thế có giá nhưng không nằm trong phương án đã chọn. Ghi chú nguồn: đơn giá giao kho HCM, chưa VAT 10 %; giao hàng 1–2 ngày sau xác nhận đơn.

### I. Xingfa 55 -Cửa sổ hất - 1 cánh, đa điểm

Sản phẩm đề xuất: `CSMH-1C`. Tổng báo giá: **314.747**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `F58A (F57EU30)` | 1 | Đen - Trắng | pcs | 65.035 | 65.035 |  |
| 2 | Thanh chuyển động | `LG12-400 (H=24; h=10)` | 1 | Tiêu chuẩn | pcs | 25.536 | 25.536 |  |
| 3 | Vấu hãm | `F13CI` | 2 | Tiêu chuẩn | pcs | 5.450 | 10.900 |  |
| 4 | Đệm chống xệ | `DD05` | 4 | Đen - Trắng | pcs | 1.036 | 4.144 |  |
| 5 | Bản lề chữ A | `PTHC221-10` | — | — | — | 56.569 | — |  |
|  | Bản lề chữ A | `PTHC221-12` | — | — | — | 62.980 | — |  |
|  | Bản lề chữ A | `PTHC221-14` | 2 | Tiêu chuẩn | pcs | 67.169 | 134.338 |  |
|  | Bản lề chữ A | `PTHC221-16` | — | — | — | 75.291 | — |  |
|  | Bản lề chữ A | `PTHC221-18` | — | — | — | 84.993 | — |  |
|  | Bản lề chữ A | `PTHC221-22` | — | — | — | 106.829 | — |  |
| 6 | Thanh chống gió | `PTSC29A-8` | — | Tiêu chuẩn | — | 34.452 | — |  |
|  | Thanh chống gió | `PTSC29A-10` | 2 | Tiêu chuẩn | pcs | 37.397 | 74.794 |  |
|  | Thanh chống gió | `PTSC29A-12` | — | Tiêu chuẩn | — | 39.002 | — |  |
|  | Thanh chống gió | `PTSC29A-14` | — | Tiêu chuẩn | — | 40.198 | — |  |
|  | Thanh chống gió | `PTSC29A-16` | — | Tiêu chuẩn | — | 45.783 | — |  |

### II. Xingfa 55 - Cửa sổ hất - 1 cánh, đơn điểm

Sản phẩm đề xuất: `CSMH-1C`. Tổng báo giá: **276.296**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay cài đơn điểm | `L409-B17` | 1 | Đen - Trắng | pcs | 62.828 | 62.828 | ( Left & Right) |
| 2 | Bản lề chữ A | `PTHC221-14` | 2 | Tiêu chuẩn | pcs | 67.169 | 134.338 | ( Left & Right) |
| 3 | Thanh chống gió | `PTSC29A-10` | 2 | Tiêu chuẩn | pcs | 37.397 | 74.794 |  |
| 4 | Đệm chống xệ | `DD05` | 4 | Đen - Trắng | pcs | 1.084 | 4.336 | ( Left & Right) |

### III. Xingfa 55 - Cửa sổ 1 cánh mở quay - đa điểm - bản lề chữ A

Sản phẩm đề xuất: `CSMQ-1C`. Tổng báo giá: **259.179**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm cửa sỏ | `F58A (F57EU30)` | 1 | Đen - Trắng | pcs | 65.035 | 65.035 |  |
| 2 | Thanh chuyển động | `LG12-400 (H=24; h=10)` | 1 | Tiêu chuẩn | pcs | 25.536 | 25.536 |  |
| 3 | Vấu hãm | `F13CI` | 2 | Tiêu chuẩn | pcs | 5.450 | 10.900 |  |
| 4 | Đệm chống xệ | `DD05` | 2 | Đen - Trắng | pcs | 1.084 | 2.168 |  |
| 5 | Bản lề chữ A | `PTHC221-14` | 2 | Tiêu chuẩn | pcs | 67.169 | 134.338 |  |
| 6 | Chốt an toàn | `AQXW16-5 (Trái hoặc Phải)` | 1 | Tiêu chuẩn | pcs | 21.202 | 21.202 |  |

### IV. Xingfa 55 - Cửa sổ 1 cánh mở quay - đa điểm - bản lề cối

Sản phẩm đề xuất: `CSMQ-1C`. Tổng báo giá: **253.892**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm cửa sỏ | `F58A (F57EU30)` | 1 | Đen - Trắng | pcs | 65.035 | 65.035 |  |
| 2 | Thanh chuyển động | `LG12-400 (H=24; h=10)` | 1 | Tiêu chuẩn | pcs | 25.536 | 25.536 |  |
| 3 | Vấu hãm | `F13CI` | 2 | Tiêu chuẩn | pcs | 5.450 | 10.900 |  |
| 4 | Bản lề cối | `ZH-094-3` | 2 | Đen - Trắng | pcs | 47.163 | 94.326 |  |
| 5 | Tay chống | `PTXW22A-12` | 1 | Tiêu chuẩn | pcs | 34.725 | 34.725 |  |
| 6 | Chốt an toàn | `AQXW16-5 (Trái hoặc Phải)` | 1 | Tiêu chuẩn | pcs | 21.202 | 21.202 |  |
| 7 | Đệm chống xệ | `DD05` | 2 | Đen - Trắng | pcs | 1.084 | 2.168 |  |

### V.1. Xingfa 55 - Cửa sổ 2 cánh mở quay - đa điểm

Sản phẩm đề xuất: `CSMQ-2C`. Tổng báo giá: **504.446**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm cửa sỏ | `F58A (F57EU30)` | 1 | Đen - Trắng | pcs | 65.035 | 65.035 | ( Left & Right) |
| 2 | Đầu chia đa điểm | `FB3H (H=24)` | 1 | Tiêu chuẩn | pcs | 13.779 | 13.779 | Đầu chia chung cho các hệ nhôm |
| 3 | Đầu khóa biên | `FB6I (P) (H=10)` | 2 | Tiêu chuẩn | pcs | 12.615 | 25.230 |  |
| 4 | Vấu hãm | `F14CI` | 2 | Tiêu chuẩn | pcs | 6.621 | 13.242 |  |
| 5 | Chốt liên động | `FB516` | 1 | Tiêu chuẩn | pcs | 50.012 | 50.012 |  |
| 6 | Đầu chốt | `FB7T` | 2 | Tiêu chuẩn | pcs | 12.583 | 25.166 |  |
| 7 | Miệng chốt | `FB11D` | 2 | Tiêu chuẩn | pcs | 8.884 | 17.768 | Có thể dùng mã FB8D |
| 8 | Bản lề chữ A | `PTHC221-14` | 4 | Tiêu chuẩn | pcs | 67.169 | 268.676 | PTHC221- Series hoặc Có thể dùng mã bản… |
| 9 | Chốt an toàn | `AQXW16-5 (Trái hoặc Phải)` | 1 | Tiêu chuẩn | pcs | 21.202 | 21.202 |  |
| 10 | Đệm chống xệ | `DD05` | 4 | Đen - Trắng | pcs | 1.084 | 4.336 |  |

### V.2. Xingfa 55 - Cửa sổ 2 cánh mở quay - đa điểm

Sản phẩm đề xuất: `CSMQ-2C`. Tổng báo giá: **497.946**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm cửa sỏ | `F58A (F57EU30)` | 1 | Đen - Trắng | pcs | 65.035 | 65.035 | ( Left & Right) |
| 2 | Đầu chia đa điểm | `FB3H (H=24)` | 1 | Tiêu chuẩn | pcs | 13.779 | 13.779 | Đầu chia chung cho các hệ nhôm |
| 3 | Đầu khóa biên | `FB6I (P) (H=10)` | 2 | Tiêu chuẩn | pcs | 12.615 | 25.230 |  |
| 4 | Thanh chốt phụ | `FB513` | 2 | Tiêu chuẩn | pcs | 40.503 | 81.006 |  |
| 5 | Miệng chốt | `FB8D` | 2 | Tiêu chuẩn | pcs | 9.341 | 18.682 | Có thể dùng mã FB11D |
| 6 | Bản lề chữ A | `PTHC221-14` | 4 | Tiêu chuẩn | pcs | 67.169 | 268.676 | PTHC221- Series hoặc Có thể dùng mã bản… |
| 7 | Chốt an toàn | `AQXW16-5 (Trái hoặc Phải)` | 1 | Tiêu chuẩn | pcs | 21.202 | 21.202 |  |
| 8 | Đệm chống xệ | `DD05` | 4 | Đen - Trắng | pcs | 1.084 | 4.336 |  |

### V.3. Xingfa 55 - Cửa sổ 2 cánh mở quay - đa điểm

Sản phẩm đề xuất: `CSMQ-2C`. Tổng báo giá: **499.253**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm cửa sỏ | `F58A (F57EU30)` | 1 | Đen - Trắng | pcs | 65.035 | 65.035 | ( Left & Right) |
| 2 | Đầu chia đa điểm | `FB3H (H=24)` | 1 | Tiêu chuẩn | pcs | 13.779 | 13.779 | Đầu chia chung cho các hệ nhôm |
| 3 | Đầu khóa biên | `FB6I (P) (H=10)` | 2 | Tiêu chuẩn | pcs | 12.615 | 25.230 |  |
| 4 | Vấu hãm | `F14CI` | 2 | Tiêu chuẩn | pcs | 6.621 | 13.242 |  |
| 5 | Thanh chốt phụ | `FB521 (L=500)` | 1 | Đen - Trắng | pcs | 44.579 | 44.579 |  |
| 6 | Thanh chốt phụ | `FB521 (L=250/)` | 1 | Đen - Trắng | pcs | 24.492 | 24.492 |  |
| 7 | Miệng chốt | `FB8D` | 2 | Tiêu chuẩn | pcs | 9.341 | 18.682 | Có thể dùng mã FB11D |
| 8 | Bản lề chữ A | `PTHC221-14` | 4 | Tiêu chuẩn | pcs | 67.169 | 268.676 | PTHC221- Series hoặc Có thể dùng mã bản… |
| 9 | Chốt an toàn | `AQXW16-5 (Trái hoặc Phải)` | 1 | Tiêu chuẩn | pcs | 21.202 | 21.202 |  |
| 10 | Đệm chống xệ | `DD05` | 4 | Đen - Trắng | pcs | 1.084 | 4.336 |  |

### VI.1. Xingfa 55 - Cửa đi mở quay - 1 cánh, đơn điểm

Sản phẩm đề xuất: `CDMQ-1C`. Tổng báo giá: **766.478**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `PM-23` | 1 | Đen - Trắng | Set | 119.300 | 119.300 | (L8*90, M5*70) |
| 2 | Thân khóa đơn điểm | `2885C` | 1 | Tiêu chuẩn | pcs | 138.993 | 138.993 |  |
| 3 | Lõi khóa | `79#32/47T` | 1 | Tiêu chuẩn | pcs | 114.156 | 114.156 |  |
| 4 | Miệng khóa | `KB-19AG` | 1 | Tiêu chuẩn | pcs | 15.039 | 15.039 |  |
| 5 | Bản lề | `ZH-168` | 3 | Đen - Trắng | pcs | 126.330 | 378.990 | ( Left & Right) |

### VI.2. Xingfa 55 - Cửa đi mở quay - 1 cánh, đơn điểm

Sản phẩm đề xuất: `CDMQ-1C`. Tổng báo giá: **778.058**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `PM-23` | 1 | Đen - Trắng | Set | 119.300 | 119.300 | (L8*90, M5*70) |
| 2 | Thân khóa đơn điểm | `2885C` | 1 | Tiêu chuẩn | pcs | 138.993 | 138.993 |  |
| 3 | Lõi khóa | `79#32/47T` | 1 | Tiêu chuẩn | pcs | 114.156 | 114.156 |  |
| 4 | Miệng khóa | `KB-19AG` | 1 | Tiêu chuẩn | pcs | 15.039 | 15.039 |  |
| 5 | Bản lề | `ZH-LH63` | 3 | Đen - Trắng | pcs | 130.190 | 390.570 | ( Left & Right) |

### VII. Xingfa 55 - Cửa đi mở quay - 1 cánh, đa điểm

Sản phẩm đề xuất: `CDMQ-1C`. Tổng báo giá: **833.705**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `PM-23` | 1 | Trắng / Đen | Set | 119.300 | 119.300 | (L8*90, M5*70) |
| 2 | Thân khóa đa điểm | `2885C1` | 1 | Tiêu chuẩn | pcs | 158.510 | 158.510 |  |
| 3 | Lõi khóa | `79#32/47T` | 1 | Tiêu chuẩn | pcs | 114.156 | 114.156 |  |
| 4 | Miệng khóa | `KB-19AG` | 1 | Tiêu chuẩn | pcs | 15.039 | 15.039 |  |
| 5 | Đầu khóa biên | `FB6I (P) (H=10)` | 2 | Tiêu chuẩn | pcs | 12.615 | 25.230 |  |
| 6 | Vấu hãm | `F13CI` | 2 | Tiêu chuẩn | pcs | 5.450 | 10.900 |  |
| 7 | Bản lề | `ZH-LH63` | 3 | Đen - Trắng | pcs | 130.190 | 390.570 | - ( Left & Right) - Có thể thay thế bằn… |

### VIII. Xingfa 55 - Cửa đi mở quay - 2 cánh, đơn điểm

Sản phẩm đề xuất: `CDMQ-2C`. Tổng báo giá: **1.244.569**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `PM-23` | 1 | Đen - Trắng | Set | 119.300 | 119.300 | (L8*90, M5*70) |
| 2 | Thân khóa đơn điểm | `2885C` | 1 | Tiêu chuẩn | pcs | 138.993 | 138.993 |  |
| 3 | Lõi khóa | `79#47/32B` | 1 | Tiêu chuẩn | pcs | 114.156 | 114.156 |  |
| 4 | Miệng khóa | `KB-18AG` | 2 | Tiêu chuẩn | pcs | 15.039 | 30.078 |  |
| 5 | Chốt liên động | `FB516` | 1 | Tiêu chuẩn | pcs | 50.012 | 50.012 | Có thể thay thế bằng FB513 |
| 6 | Đầu chốt | `FB7T` | 2 | Trắng / Đen | pcs | 12.583 | 25.166 | ( Left & Right) |
| 7 | Miệng chốt | `FB11D` | 1 | Trắng / Đen | pcs | 8.884 | 8.884 | Có thể thay thế bằng FB8D |
| 8 | Bản lề | `ZH-168` | 6 | Trắng / Đen | pcs | 126.330 | 757.980 | Có thế thay bằng ZH-LH63 |

### IX. Xingfa 55 - Cửa đi mở quay - 2 cánh, đa điểm

Sản phẩm đề xuất: `CDMQ-2C`. Tổng báo giá: **1.318.184**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `PM-23` | 1 | Đen - Trắng | Set | 119.300 | 119.300 | (L8*90, M5*70) |
| 2 | Thân khóa đa điểm | `2885C1` | 1 | Tiêu chuẩn | pcs | 158.510 | 158.510 |  |
| 3 | Lõi khóa | `79#47/32B` | 1 | Tiêu chuẩn | pcs | 114.156 | 114.156 |  |
| 4 | Miệng khóa | `KB-18AG` | 2 | Tiêu chuẩn | pcs | 15.039 | 30.078 |  |
| 5 | Đầu khóa biên | `FB6I (P) (H=10)` | 2 | Tiêu chuẩn | pcs | 12.615 | 25.230 | Có thể thay thế bằng FB513 |
| 6 | Vấu hãm | `F14CI` | 2 | Tiêu chuẩn | pcs | 6.621 | 13.242 | ( Left & Right) |
| 7 | Thanh chốt phụ | `FB513` | 2 | Tiêu chuẩn | pcs | 40.503 | 81.006 |  |
| 8 | Miệng chốt | `FB8D` | 2 | Tiêu chuẩn | pcs | 9.341 | 18.682 |  |
| 9 | Bản lề | `ZH-168` | 6 | Trắng / Đen | pcs | 126.330 | 757.980 | Có thế thay bằng ZH-LH63 |

### X. Xingfa 55 - Cửa đi mở quay - 4 cánh, đa điểm

Sản phẩm đề xuất: `CDMQ-4C`. Tổng báo giá: **2.359.801**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `PM-23` | 1 | Đen - Trắng | Set | 119.300 | 119.300 | (L8*90, M5*70) |
| 2 | Thân khóa đa điểm | `2885C1` | 1 | Tiêu chuẩn | pcs | 158.510 | 158.510 |  |
| 3 | Lõi khóa | `79#47/32B` | 1 | Tiêu chuẩn | pcs | 114.156 | 114.156 |  |
| 4 | Miệng khóa | `KB-18AG` | 2 | Tiêu chuẩn | pcs | 15.039 | 30.078 |  |
| 5 | Đầu khóa biên | `FB6I (P) (H=10)` | 2 | Tiêu chuẩn | pcs | 12.615 | 25.230 | Có thể thay thế bằng FB513 |
| 6 | Vấu hãm | `F14CI` | 2 | Tiêu chuẩn | pcs | 6.621 | 13.242 | ( Left & Right) |
| 7 | Cần đẩy | `FB517` | 6 | Tiêu chuẩn | pcs | 40.879 | 245.274 |  |
| 8 | Đầu chốt | `FB9T` | 6 | Tiêu chuẩn | pcs | 13.322 | 79.932 |  |
| 9 | Miệng chốt | `FB8D` | 3 | Tiêu chuẩn | pcs | 9.341 | 28.023 |  |
| 10 | Bản lề | `ZH-168` | 6 | Trắng / Đen | pcs | 126.330 | 757.980 | Có thế thay bằng ZH-LH63 |
| 11 | Bản lề | `ZH-169` | 6 | Trắng / Đen | pcs | 131.346 | 788.076 | Có thế thay bằng ZH-LH93 |

### XI. Xingfa 2001/93 - Cửa sổ lùa 2 cánh - chốt sập

Sản phẩm đề xuất: `CSL-2C`. Tổng báo giá: **140.299**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Khóa âm tự sập | `TL-1 (TLG-4.5EG)` | 2 | Trắng / Đen | pcs | 31.467 | 62.934 |  |
| 2 | Vấu khóa âm | `TK-3X` | 2 | Trắng / Đen | pcs | 5.088 | 10.176 |  |
| 3 | Bánh xe đơn | `HLD20-K24.9G34.4J140` | 4 | Tiêu chuẩn | pcs | 11.396 | 45.584 | Chịu tải 40kg |
| 4 | Đệm chống nhấc | `FDK3` | 1 | Đen | pcs | 5.329 | 5.329 |  |
| 5 | Đệm dẫn hướng | `FD1-LX` | 2 | Đen | pcs | 1.717 | 3.434 | Góc dưới trái |
| 6 | Đệm dẫn hướng | `FD1-RX` | 2 | Đen | pcs | 1.717 | 3.434 | Góc dưới phải |
| 7 | Đệm dẫn hướng | `FD1-LS` | 2 | Đen | pcs | 1.717 | 3.434 | Góc trên trái |
| 8 | Đệm dẫn hướng | `FD1-RS` | 2 | Đen | pcs | 1.717 | 3.434 | Góc trên phải |
| 9 | Đệm giảm chấn cánh | `FZJ1-S` | 2 | Đen | pcs | 635 | 1.270 |  |
| 10 | Đệm giảm chấn khung | `FZJ1-K` | 2 | Đen | pcs | 635 | 1.270 |  |

### XII. Xingfa 2001/93 - Cửa sổ lùa 2 cánh - Khóa sò

Sản phẩm đề xuất: `CSL-2C`. Tổng báo giá: **121.471**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Chốt sò | `TU2093 (LL) (Phải)` | 2 | Trắng / Đen | pcs | 24.372 | 48.744 |  |
| 2 | Miệng sò | `SKG/44-Z5` | 2 | Tiêu chuẩn | pcs | 2.769 | 5.538 |  |
| 3 | Bánh xe đơn | `HLD20-K24.9G34.4J140` | 4 | Tiêu chuẩn | pcs | 11.396 | 45.584 | Chịu tải 40kg |
| 4 | Đệm chống nhấc | `FDK3` | 1 | Đen | pcs | 5.329 | 5.329 |  |
| 5 | Đệm dẫn hướng | `FD1-LX` | 2 | Đen | pcs | 1.717 | 3.434 | Góc dưới trái |
| 6 | Đệm dẫn hướng | `FD1-RX` | 2 | Đen | pcs | 1.717 | 3.434 | Góc dưới phải |
| 7 | Đệm dẫn hướng | `FD1-LS` | 2 | Đen | pcs | 1.717 | 3.434 | Góc trên trái |
| 8 | Đệm dẫn hướng | `FD1-RS` | 2 | Đen | pcs | 1.717 | 3.434 | Góc trên phải |
| 9 | Đệm giảm chấn cánh | `FZJ1-S` | 2 | Đen | pcs | 635 | 1.270 |  |
| 10 | Đệm giảm chấn khung | `FZJ1-K` | 2 | Đen | pcs | 635 | 1.270 |  |

### XIII. Xingfa 2001/93 - Cửa đi lùa 4 cánh - 1 Tay đa điểm + 2 chốt sập

Sản phẩm đề xuất: `CDL-4C`. Tổng báo giá: **670.606**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `F58A (F57EU30)` | 1 | Trắng/Đen | pcs | 75.975 | 75.975 | Có thể dùng mã F34A (F34EU30) Hoặc mã F… |
| 2 | Thanh chuyển động | `LG31-1200 (H=22; h=13)` | 1 | Tiêu chuẩn | pcs | 85.013 | 85.013 | Thường chọn chiều dài là 1200mm Hoặc dù… |
| 3 | Vấu hãm | `TK-38G` | 2 | Tiêu chuẩn | pcs | 4.979 | 9.958 |  |
| 4 | Khóa âm tự sập | `TL-1 ( TLG-4.5EG)` | 2 | Trắng/Đen | pcs | 36.760 | 73.520 |  |
| 5 | Vấu khóa âm | `TK-3X` | 2 | Trắng/Đen | pcs | 5.944 | 11.888 |  |
| 6 | Bánh xe đôi | `LHLS1-K24.5G29.5J140L4` | 8 | Tiêu chuẩn | pcs | 44.456 | 355.650 | Chịu tải 80Kg |
| 7 | Đệm chống đập cánh | `TT95-14` | 1 | Đen | pcs | 5.156 | 5.156 |  |
| 8 | Đệm chống nhấc | `FDK3` | 2 | Đen | pcs | 6.225 | 12.450 |  |
| 9 | Đệm dẫn hướng | `FD1-LX` | 4 | Đen | pcs | 2.006 | 8.025 | Góc dưới trái |
| 10 | Đệm dẫn hướng | `FD1-RX` | 4 | Đen | pcs | 2.006 | 8.025 | Góc dưới phải |
| 11 | Đệm dẫn hướng | `FD1-LS` | 4 | Đen | pcs | 2.006 | 8.025 | Góc trên trái |
| 12 | Đệm dẫn hướng | `FD1-RS` | 4 | Đen | pcs | 2.006 | 8.025 | Góc trên phải |
| 13 | Đệm giảm chấn cánh | `FZJ1-S` | 6 | Đen | pcs | 741 | 4.448 |  |
| 14 | Đệm giảm chấn khung | `FZJ1-K` | 6 | Đen | pcs | 741 | 4.448 |  |

### XIV. Xingfa 2001/93 - Cửa đi lùa 4 cánh - 1 Tay đa điểm + 2 tay nắm chữ D

Sản phẩm đề xuất: `CDL-4C`. Tổng báo giá: **860.406**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `F58A (F57EU30)` | 1 | Trắng / Đen | pcs | 65.035 | 65.035 | Có thể dùng mã F34A (F34EU30) Hoặc mã F… |
| 2 | Thanh chuyển động | `LG31-1200 (H=22; h=13)` | 1 | Tiêu chuẩn | pcs | 72.771 | 72.771 | Thường chọn chiều dài là 1200mm Hoặc dù… |
| 3 | Vấu hãm | `TK-38G` | 2 | Tiêu chuẩn | pcs | 4.262 | 8.524 |  |
| 4 | Tay kéo | `TLXTS (trái, phải)` | 2 | Trắng / Đen | pcs | 119.324 | 238.648 | TLG-5.5SG; M5*50 |
| 5 | Tay kéo | `TLXL` | 2 | Trắng / Đen | pcs | 55.324 | 110.648 |  |
| 6 | Vấu khóa âm | `TK-3X` | 2 | Trắng / Đen | pcs | 5.088 | 10.176 |  |
| 7 | Bánh xe đôi | `LHLS1-K24.5G29.5J140L4` | 8 | Tiêu chuẩn | pcs | 38.055 | 304.440 | Chịu tải 80Kg |
| 8 | Đệm chống đập cánh | `TT95-14` | 1 | Đen | pcs | 4.414 | 4.414 |  |
| 9 | Đệm chống nhấc | `FDK3` | 2 | Đen | pcs | 5.329 | 10.658 |  |
| 10 | Đệm dẫn hướng | `FD1-LX` | 4 | Đen | pcs | 1.717 | 6.868 | Góc dưới trái |
| 11 | Đệm dẫn hướng | `FD1-RX` | 4 | Đen | pcs | 1.717 | 6.868 | Góc dưới phải |
| 12 | Đệm dẫn hướng | `FD1-LS` | 4 | Đen | pcs | 1.717 | 6.868 | Góc trên trái |
| 13 | Đệm dẫn hướng | `FD1-RS` | 4 | Đen | pcs | 1.717 | 6.868 | Góc trên phải |
| 14 | Đệm giảm chấn cánh | `FZJ1-S` | 6 | Đen | pcs | 635 | 3.810 |  |
| 15 | Đệm giảm chấn khung | `FZJ1-K` | 6 | Đen | pcs | 635 | 3.810 |  |

### XV. Cửa sổ mở hất đa điểm - Mặt dựng giấu đố Xingfa 65

Sản phẩm đề xuất: `CW-CS`. Tổng báo giá: **363.498**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `F65A(F55EU45-24)` | 1 | Đen - Trắng | pcs | 87.834 | 87.834 |  |
| 2 | Thanh chuyển động | `LG11-600 (h=10)` | 1 | Tiêu chuẩn | pcs | 24.332 | 24.332 |  |
| 3 | Vấu hãm | `F13CI` | 2 | Tiêu chuẩn | pcs | 5.450 | 10.900 |  |
| 4 | Đệm chống xệ | `DD05` | 4 | Đen - Trắng | pcs | 1.084 | 4.336 |  |
| 5 | Bản lề chữ A | `PTXC22B-16` | 2 | Tiêu chuẩn | — | 80.587 | 161.174 |  |
| 6 | Tay chống | `PTSC29A-12` | 2 | Tiêu chuẩn | pcs | 37.461 | 74.922 |  |

### XVI. Xếp trượt 3 cánh (3:3:0) Xingfa 63 - W750 x H2800 mm, tải trọng tối đa 90kg/cánh

Sản phẩm đề xuất: —. Tổng báo giá: **1.403.752**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Bánh xe ray trên | `ZH-JTL1` | 1 | Đen - Trắng | pcs | 202.374 | 202.374 |  |
| 2 | Bánh xe ray dưới | `ZH-JTL2` | 1 | Đen - Trắng | pcs | 165.468 | 165.468 |  |
| 3 | Bản lề biên | `ZH-JTL3` | 7 | Đen - Trắng | pcs | 56.833 | 397.831 |  |
| 4 | Tay kéo chữ D | `ZH-JTL4` | 1 | Đen - Trắng | pcs | 85.001 | 85.001 |  |
| 5 | Tay nắm | `F62A (L=35)` | 1 | Đen - Trắng | pcs | 49.844 | 49.844 |  |
| 6 | Bộ chuyển động | `F12G` | 1 | Tiêu chuẩn | pcs | 43.616 | 43.616 |  |
| 7 | Thanh chuyển động | `22-1400 (L=14` | 2 | Tiêu chuẩn | pcs | 40.840 | 81.680 |  |
| 8 | Tay nắm | `PM-23 (L8*90, M5*70)` | 1 | Đen - Trắng | Set | 119.300 | 119.300 |  |
| 9 | Thân khóa | `2885C` | 1 | Tiêu chuẩn | pcs | 138.993 | 138.993 |  |
| 10 | Lõi khóa | `72#36/36T` | 1 | Mạ Crom | pcs | 107.736 | 107.736 |  |
| 11 | Miệng khóa | `KB-5G` | 1 | Tiêu chuẩn | pcs | 11.909 | 11.909 |  |

### XVII. Xếp trượt 4 cánh (4:3:1) Xingfa 63 - W750 x H2800 mm, tải trọng tối đa 90kg/cánh

Sản phẩm đề xuất: `CDGT-4C`. Tổng báo giá: **1.654.302**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Bánh xe ray trên | `ZH-JTL1` | 1 | Đen - Trắng | pcs | 202.374 | 202.374 |  |
| 2 | Bánh xe ray dưới | `ZH-JTL2` | 1 | Đen - Trắng | pcs | 165.468 | 165.468 |  |
| 3 | Bản lề biên | `ZH-JTL3` | 10 | Đen - Trắng | pcs | 56.833 | 568.330 |  |
| 4 | Tay kéo chữ D | `ZH-JTL4` | 1 | Đen - Trắng | pcs | 85.001 | 85.001 |  |
| 5 | Tay gạt | `F62A (L=35)` | 1 | Đen - Trắng | pcs | 49.844 | 49.844 |  |
| 6 | Bộ chuyển động | `F12G` | 1 | Tiêu chuẩn | pcs | 43.616 | 43.616 |  |
| 7 | Thanh chuyển động | `LG22 (L=1400)` | 2 | Tiêu chuẩn | pcs | 40.840 | 81.680 |  |
| 8 | Tay nắm | `PM-23 (L=90, M5*70)` | 1 | Đen - Trắng | Set | 119.300 | 119.300 |  |
| 9 | Thân khóa | `2885C` | 1 | Tiêu chuẩn | pcs | 138.993 | 138.993 |  |
| 10 | Lõi khóa | `72#36/36T` | 1 | Mạ Crom | pcs | 107.736 | 107.736 |  |
| 11 | Miệng khóa | `KB-18AG` | 1 | Tiêu chuẩn | pcs | 15.039 | 15.039 |  |
| 12 | Thanh chốt cánh phụ | `FB521(L500)` | 1 | Đen - Trắng | pcs | 44.579 | 44.579 |  |
| 13 | Thanh chốt cánh phụ | `FB521(L250)` | 1 | Đen - Trắng | pcs | 24.492 | 24.492 |  |
| 14 | Miệng chốt | `FB7D` | 2 | Đen - Trắng | pcs | 3.925 | 7.850 |  |

### XVIII. Xếp trượt 5 cánh (5:5:0) Xingfa 63 - W750 x H2800 mm, tải trọng tối đa 90kg/cánh

Sản phẩm đề xuất: `CDGT-5C`. Tổng báo giá: **2.259.067**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Bánh xe ray trên | `ZH-JTL1` | 2 | Đen - Trắng | pcs | 202.374 | 404.748 |  |
| 2 | Bánh xe ray dưới | `ZH-JTL2` | 2 | Đen - Trắng | pcs | 165.468 | 330.936 |  |
| 3 | Bản lề biên | `ZH-JTL3` | 11 | Đen - Trắng | pcs | 56.833 | 625.163 |  |
| 4 | Tay kéo chữ D | `ZH-JTL4` | 2 | Đen - Trắng | pcs | 85.001 | 170.002 |  |
| 5 | Tay gạt | `F62A (L=35)` | 2 | Đen - Trắng | pcs | 49.844 | 99.688 |  |
| 6 | Bộ chuyển động | `F12G` | 2 | Tiêu chuẩn | pcs | 43.616 | 87.232 |  |
| 7 | Thanh chuyển động | `LG22 (L=1400)` | 4 | Tiêu chuẩn | pcs | 40.840 | 163.360 |  |
| 8 | Tay nắm | `PM-23 (L8*90, M5*70)` | 1 | Đen - Trắng | Set | 119.300 | 119.300 |  |
| 9 | Thân khóa | `2885C` | 1 | Tiêu chuẩn | pcs | 138.993 | 138.993 |  |
| 10 | Lõi khóa | `72#36/36T` | 1 | Mạ Crom | pcs | 107.736 | 107.736 |  |
| 11 | Miệng khóa | `KB-5G` | 1 | Tiêu chuẩn | pcs | 11.909 | 11.909 |  |

### XIX. Xếp trượt 6 cánh (6:3:3) Xingfa 63 - W750 x H2800 mm, tải trọng tối đa 90kg/cánh

Sản phẩm đề xuất: —. Tổng báo giá: **2.509.617**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Bánh xe ray trên | `ZH-JTL1` | 2 | Đen - Trắng | pcs | 202.374 | 404.748 |  |
| 2 | Bánh xe ray dưới | `ZH-JTL2` | 2 | Đen - Trắng | pcs | 165.468 | 330.936 |  |
| 3 | Bản lề biên | `ZH-JTL3` | 14 | Đen - Trắng | pcs | 56.833 | 795.662 |  |
| 4 | Tay kéo chữ D | `ZH-JTL4` | 2 | Đen - Trắng | pcs | 85.001 | 170.002 |  |
| 5 | Tay gạt | `F62A (L=35)` | 2 | Đen - Trắng | pcs | 49.844 | 99.688 |  |
| 6 | Bộ chuyển động | `F12G` | 2 | Tiêu chuẩn | pcs | 43.616 | 87.232 |  |
| 7 | Thanh chốt cánh phụ | `LG22 (L=1400)` | 4 | Tiêu chuẩn | pcs | 40.840 | 163.360 |  |
| 8 | Tay nắm | `PM-23 (L=90, M5*65)` | 1 | Đen - Trắng | Set | 119.300 | 119.300 |  |
| 9 | Thân khóa | `2885C` | 1 | Tiêu chuẩn | pcs | 138.993 | 138.993 |  |
| 10 | Lõi khóa | `72#36/36T` | 1 | Mạ Crom | pcs | 107.736 | 107.736 |  |
| 11 | Miệng khóa | `KB-18AG` | 1 | Tiêu chuẩn | pcs | 15.039 | 15.039 |  |
| 12 | Thanh chốt cánh phụ | `FB521(L500)` | 1 | Đen - Trắng | pcs | 44.579 | 44.579 |  |
| 13 | Thanh chốt cánh phụ | `FB521(L250)` | 1 | Đen - Trắng | pcs | 24.492 | 24.492 |  |
| 14 | Miệng đón chốt | `FB7D` | 2 | Tiêu chuẩn | pcs | 3.925 | 7.850 |  |

### XX. Cửa sổ quay lật W750 x H1500 mm, tải trọng tối đa 90kg/cánh

Sản phẩm đề xuất: —. Tổng báo giá: **506.799**.

| STT | Tên | Mã | SL | Màu | ĐVT | Đơn giá | Thành tiền | Ghi chú |
|-----|-----|----|---:|-----|-----|--------:|-----------:|---------|
| 1 | Tay nắm | `F30A (F30EU24)` | 1 | Đen - Trắng | pcs | 75.114 | 75.114 |  |
| 2 | Chốt chống mở sai | `FB7H` | 1 | Tiêu chuẩn | pcs | 37.068 | 37.068 |  |
| 3 | Thanh Chốt giữ lật | `FB3T (H=6.5)` | 1 | Tiêu chuẩn | pcs | 17.655 | 17.655 |  |
| 4 | Vấu Hãm | `F14CI` | 2 | Tiêu chuẩn | pcs | 6.621 | 13.242 |  |
| 5 | Chốt chống tháo cánh | `FB1F` | 1 | Tiêu chuẩn | pcs | 10.593 | 10.593 |  |
| 6 | Miệng chốt | `FB4D` | 1 | Tiêu chuẩn | pcs | 14.855 | 14.855 |  |
| 7 | Đệm kê cánh | `DD01` | 1 | Đen - Trắng | pcs | 1.380 | 1.380 |  |
| 8 | Bộ chuyển góc | `FB2L (H=6.5)` | 1 | Tiêu chuẩn | pcs | 54.522 | 54.522 |  |
| 9 | Thanh giằng lật | `FB1X` | 1 | Tiêu chuẩn | pcs | 112.141 | 112.141 |  |
| 10 | Bản lề trên | `NDHYA01 (Phải)` | 1 | Đen - Trắng | pcs | 48.223 | 48.223 |  |
| 11 | Bản lề dưới | `NDHYB01 (Phải)` | 1 | Đen - Trắng | pcs | 93.227 | 93.227 |  |
| 12 | Nắp bịt rãnh thoát nước | `FSG1` | 2 | Đen - Trắng | pcs | 1.148 | 2.296 |  |
| 13 | Tay hạn vị góc | `OSXW20-10` | 1 | Tiêu chuẩn | pcs | 26.483 | 26.483 |  |