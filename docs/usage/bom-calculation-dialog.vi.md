---
title: "Cửa sổ Tham số BOM / Preview tính giá — chi tiết màn hình"
contexts:
  - "Form/Quotation"
  - "Form/Quotation Item"
tags: [sales-crm]
doc_type: doctype
---

# Cửa sổ tính giá — chi tiết màn hình

> Trang này tả **từng ô, từng vùng** trên cửa sổ tính giá.
> Cách dùng đầu-cuối, ý nghĩa "giá chưa lưu", lưu và in: xem tệp chuẩn
> `docs/usage/tinh-gia-bao-gia.vi.md`. ⛔ Không chép lại ở đây.
> Lý do kỹ thuật (cho người bảo trì): `docs/design/preview-khong-ghi-db.md`.

## Mở cửa sổ

Mỗi dòng hàng có 2 nút nhỏ ở góc phải ô mã hàng:

- **📐** — mở **Tham số BOM**. Bấm đúp vào dòng cũng mở.
- **🖥️** — bấm thẳng **Preview tính giá** (chưa chọn BOM thì hệ thống nhắc mở 📐 trước).

Khi mở rộng dòng, 2 nút **📐 Tham số BOM** và **🖥️ Preview tính giá** nằm ở đầu vùng
mở rộng. Nút hiện ngay khi mở form có dòng sẵn; không nhân đôi khi lưới vẽ lại.

## Vùng "Chọn BOM"

Chọn **BOM** và **BOM Version**. Bên dưới là **Thông tin sản phẩm** — các ô chỉ đọc,
bố cục 2 cột: **BOM**, **Variable Set**, **Hệ profile**, **Hãng nhôm**, **Phụ kiện**
(BOM đã gồm đầy đủ cấu trúc và dòng vật tư nên không còn ô «Bộ BOM» riêng). Mỗi ô hiện `tên (mã)`; thiếu dữ liệu hiện **"—"**. Đổi BOM thì các ô này
và vùng tham số **vẽ lại ngay trong cửa sổ** (không mở cửa sổ mới).

## Vùng tham số

- Form tham số sinh tự động từ bộ biến của BOM, bố cục **3 cột**. Nhãn ô ghi nhãn
  diễn giải kèm mã biến trong ngoặc vuông, ví dụ *Chiều rộng (mm) [W_mm]*; nhãn đã
  chứa mã biến thì không lặp.
- **Biến đầu vào**: kích thước, số cánh, màu, xuất xứ, độ dày, bề mặt… Biến nào là
  thông số tính giá thì **không bắt buộc** — để trống thì hệ thống bỏ qua thông số đó
  khi chọn giá.
- **Biến hệ thống**: hiện đủ tên và giá trị mặc định, **sửa được** (kể cả biến hệ
  thống bị đánh dấu kỹ thuật/ẩn thì vẫn hiện trong khối này; biến hệ thống không chặn
  tính tự động); nút **↺ Khôi phục mặc định biến hệ thống** trả về giá trị chuẩn.
- **Đơn vị tính sản phẩm**: dòng hàng dùng `AL BOM.uom` → `AL Accessory Set.uom`
  (mặc định **Bộ**), không lấy `Nos`/`Kg` của `Item.stock_uom`; ĐVT hợp lệ người dùng
  chọn được giữ (`m`, `m2`, `Kg`…), chỉ `""`/`Nos`/`nos`/`NOS`/`kg` coi là chưa khai;
  đổi BOM đặt lại ĐVT theo BOM mới. Dòng vật tư trong bảng kết quả dùng ĐVT riêng: ưu
  tiên `uom` trên dòng vật tư, thiếu thì theo phương pháp tính, thiếu nữa theo
  `Item.stock_uom` (nhôm `Kg`, kính `m2`); cột **ĐVT** có tooltip phân biệt ĐVT dòng
  vật tư với ĐVT sản phẩm.
- Cạnh mỗi biến có thể có dòng ghi nguồn giá trị, ví dụ *"ĐÃ RESOLVE từ …"* hoặc
  *"Default · Resolve … khi chạy BOM"* — cho biết số đang lấy từ đâu.
- Muốn thêm tham số không có trong bộ biến: dùng bảng **Biến mở rộng** (thêm/xoá dòng).
  Cột **Tên biến** chọn từ danh mục biến; chọn xong cột **Kiểu** tự điền.

Đổi bất kỳ tham số nào → hệ thống tự tính lại sau vài giây. Trong lúc chờ có dòng nhắc
vàng: *"Tham số vừa đổi — đang tự động tính lại giá..."*.

## Vùng "Tham số phụ kiện"

Các biến nhóm **Phụ kiện** (ví dụ **Loại khóa**, **Loại bản lề**, **Loại tay nắm**)
hiện ở đây thành ô chọn; bộ phụ kiện chỉ tính những dòng khớp lựa chọn. Chi tiết
cách khai bộ phụ kiện và lựa chọn: `docs/usage/bo-phu-kien-theo-lua-chon.vi.md`.

## Vùng "Kính theo vị trí"

Mỗi vị trí kính có một ô chọn kính riêng, **luôn có** — kể cả khi BOM không khai mã
kính mặc định.

- Dưới ô chọn có **dòng trạng thái**: *"Đã chọn: …"*, *"Đang dùng mã cố định trên BOM:
  … · Đổi được nếu khách chọn kính khác."*, *"Đang áp dụng kính mới — tự tính lại giá
  sau giây lát"*, hoặc *"Chưa có mã kính — chọn kính cho vị trí này"*.
- Dòng thứ hai là **giá** của mã kính đang chọn: *"Giá: …"*; giá tạm tính có dấu **≈**
  kèm *"(giá chốt khi tính lại xong)"*; chưa có giá thì ghi rõ lý do.
- Đổi mã kính → giá cạnh ô đổi ngay, cả dòng tự tính lại.
- Xoá trắng ô → hệ thống hiện lại mã đang thực sự dùng (mã cố định của BOM) để bạn
  không bị "ô trống mà vẫn ra giá".

Chi tiết xử lý sự cố kính: `docs/usage/tinh-gia-bao-gia.vi.md` §8.

## Vùng "Màu sắc"

Nhóm theo loại vật tư (Nhôm / Kính / Phụ kiện / Vật tư phụ). Mỗi vị trí có màu cấu
hình riêng thì có một ô chọn màu; vị trí dùng màu cố định thì không hiện ô.

## Bảng kết quả

Cửa sổ 📐 và cửa sổ 🖥️ dùng **cùng một kiểu bảng**:

1. **Tóm tắt (cho 1 bộ)**: giá bán (chưa VAT / bộ), giá bán (đã VAT / bộ), tổng chi
   phí / bộ, lợi nhuận / bộ, diện tích (m²) / bộ, khối lượng (kg) / bộ, số dòng vật tư.
2. **Chi tiết vật tư** (gập được) — đủ **20 cột**, cùng thứ tự và cùng cách tính với
   bảng **Chi tiết vật tư** ở Pricing Center: **STT · Nhóm · Mã vật tư · Tên vật tư ·
   Rộng (mm) · Cao (mm) · Dày (mm) · SL · Tổng SL · Tổng Dài · Trọng lượng · KL · ĐVT ·
   Màu sắc · Nơi cấp · Vị trí lắp đặt · Góc cắt · Ghi chú · Đơn giá · Thành tiền**.
   - Bảng cuộn ngang khi cửa sổ hẹp; hàng tiêu đề cột căn giữa; cột **Tổng Dài** có
     dòng đơn vị phụ *m · vật tư dạng dài*, cột **KL** có *kg · SL*, kèm tooltip giải
     thích cho **SL**, **Tổng SL**, **Trọng lượng**, **Tổng Dài**, **KL**.
   - Các dòng gom động theo mã nhóm (`cost_bucket`, thứ tự xuất hiện). Hàng đầu nhóm
     hiện **nhãn người đọc** của nhóm lấy từ metadata **AL Cost Bucket** (chưa có nhãn
     thì hiện mã; không có mã thì **"Chưa phân nhóm"**), kèm số dòng vật tư và cộng
     **tổng Thành tiền** của nhóm. Cột **Nhóm** ở từng dòng vẫn hiện mã nhóm, có
     tooltip nhãn người đọc.
   - Cột **STT** đánh liên tục 1,2,3… theo đúng thứ tự dòng đang hiển thị (không tính
     hàng tiêu đề nhóm).
   - **Rộng / Cao / Dày**: kính điền **Rộng** và **Cao**, không điền **Dày**; nhôm dạng
     dài điền chiều dài ở **Rộng** và độ dày ở **Dày**; phụ kiện đếm số lượng điền **SL**
     và **Tổng SL** (Rộng/Cao để **"—"**). Độ dày nhôm có thể lấy từ biến độ dày của
     BOM khi dòng chưa khai (cả 3 đường dialog: Tham số BOM, Kết quả tính giá, Preview
     giá toàn bộ).
   - **SL** = số lượng mỗi bộ; **Tổng SL** = SL × số lượng dòng báo giá; **Tổng Dài (m)**
     = chiều dài (mm) × Tổng SL / 1000 (chỉ nhôm/vật tư dạng dài; kính tấm 2D hiện
     **"—"**).
   - **Trọng lượng** là trọng lượng đơn vị (kg/m) của vật tư dạng dài, hiện **số trần**;
     dòng không có trọng lượng hiện **"—"**. **KL** theo quy tắc Pricing Center: dạng
     dài = Tổng Dài (m) × Trọng lượng (kg/m); kính = Rộng × Cao × Tổng SL / 1.000.000; phụ
     kiện đếm = Tổng SL. Giá trị trống/0 hiện **"—"**.
   - **Đơn giá** = đơn giá vật tư; **Thành tiền** = thành tiền dòng × số lượng dòng
     báo giá. Định dạng số/tiền theo kiểu Việt Nam như các bảng khác.
   - **Ghi chú phạm vi dưới bảng**: SL theo BOM cho 1 bộ; Tổng SL/Thành tiền từng dòng
     và tổng đầu nhóm tính cho **N đơn vị** (N = số lượng dòng báo giá); thanh tổng phía
     trên và bảng Tổng theo nhóm chi phí phía dưới đều tính cho **1 bộ**. Khi N khác 1,
     tiêu đề bảng ghi thêm *cho N đơn vị*; khi N = 1, ghi chú bỏ các vế phạm vi N cho gọn.
3. **Tổng theo nhóm chi phí** (gập được) — 5 cột: **STT · Mã nhóm · Diễn giải ·
   Thành tiền / bộ · ĐVT**; tiêu đề ghi rõ *(cho 1 bộ)*. **Diễn giải** là nhãn
   người đọc của nhóm (cùng nguồn metadata AL Cost Bucket, fallback mã); **ĐVT** luôn
   `VNĐ` vì đây là tổng tiền theo nhóm (⛔ suy `m2` từ tên nhóm).
4. **Chi phí chế tạo** (gập được) — 5 cột: **Khoản mục · Công thức · Diễn giải ·
   Giá trị · ĐVT**. Dòng tổng được in đậm, nền vàng. Cột **Diễn giải** ghi từng bước,
   ví dụ *"8% × TONG_VL(1.000.000) = 80.000"*.

Mỗi dòng vật tư có nút **"Vì sao ra số này?"** — mở bảng giải thích đúng kết quả đang
hiện, kể cả khi chưa lưu. Bấm vào **Mã vật tư** (hoặc trạng thái **"Chưa tra được mã"**
khi dòng có mã cần giải thích) cũng mở bảng giải thích cách tra cứu mã đó; dòng không
có mã/không giải thích được giữ chữ thường, không phải link.

Với dòng có số lượng tính theo quy tắc (bản lề, keo, nẹp…), bảng kết quả hiện sẵn
**một dòng căn cứ nhỏ ngay dưới tên vật tư** (ví dụ *“Chọn số lượng theo quy tắc
‘Số bản lề theo chiều cao’: Chiều cao = 3200 mm → 4 × số cánh 2 = 8.”*), không cần
bấm gì. Bấm **?** để mở bảng giải thích đầy đủ, trong đó có bước **“Quy tắc tính
số lượng”**: chiều cao (hoặc giá trị) đem tra, kết quả mỗi cánh, và hệ số nhân
(ví dụ số cánh).

Cửa sổ **🖥️ Preview tính giá** bổ sung công thức và phần giải thích chi tiết cho từng
dòng chi phí. Với kết quả vừa tính, đầu cửa sổ nhắc *"Kết quả chỉ để xem — chưa ghi vào
báo giá…"*; 2 nút **Áp dụng vào dòng** / **Đóng**. Nút Áp dụng **mờ khi chưa có kết quả**.

## BOM lớn — tính trong nền

- BOM nhỏ/vừa: tính ngay, kết quả hiện tức thì.
- BOM lớn: hệ thống xếp hàng tính trong nền, cửa sổ hiện khung chờ. Kết quả **tự hiện**
  khi xong, **chỉ khi cửa sổ còn mở**; kèm thông báo xanh dương
  *"Tính giá xong — chưa lưu vào báo giá."*
- Đóng cửa sổ trước khi có kết quả: cửa sổ **không tự bật lại**. Mở lại bằng **🖥️**.
- Chờ lâu không thấy: đóng cửa sổ rồi bấm lại nút tính giá.

## Lưu ý

- Giá tính theo **BOM Version đã chốt**: đổi cấu hình BOM sau đó không làm đổi giá báo
  giá đã chốt.
- Không sửa tay các ô giá và bảng kết quả trên dòng — đó là số hệ thống tính.
- Bản ghi tái lập (`ConfigSnapshot`) chỉ tạo khi **gửi duyệt** báo giá; lúc tính giá
  hoặc xem trước thì không tạo.
- Quy tắc "khi nào số được ghi vào báo giá", "in thì hỏi gì": xem tệp chuẩn
  `docs/usage/tinh-gia-bao-gia.vi.md`.
