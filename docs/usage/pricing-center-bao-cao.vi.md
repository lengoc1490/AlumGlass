---
title: "Tính giá & lập báo giá — giao diện mới và 6 báo cáo"
contexts:
  - "page/pricing-center"
tags: [sales-crm]
doc_type: page
---

# Tính giá & lập báo giá (Pricing Center)

Trang `/app/pricing-center` (Page **pricing-center**) được làm lại theo mẫu
`mau_mockup_baogia.html` (đợt 2026-12-17): nhiều sản phẩm trong một báo giá,
sửa tham số ngay khối Chi tiết, báo cáo & bản in đầy đủ.

## Luồng dùng chính

1. **Khách hàng & thông tin báo giá**: khách hàng*, người liên hệ, điện thoại,
   email, **người lập phiếu** (Link `User`, mặc định người đang đăng nhập),
   ngày báo giá*, **hiệu lực báo giá đến** (chọn ngày trực tiếp, mặc định lấy
   theo cấu hình/ngày báo giá), công trình, địa chỉ công trình, **bảng giá**
   (Link `Price List` bán hàng), **loại tiền** (Link `Currency`), **VAT** (Link
   `Sales Taxes and Charges Template`, thuế suất đọc từ mẫu), **điều khoản
   thanh toán** (Link `Payment Terms Template`), ghi chú. Có thể **Lưu nháp**
   (trình duyệt) và khôi phục khi mở lại trang.
2. **Sản phẩm trong báo giá**: bấm **+ Thêm sản phẩm** để mở danh mục BOM, tích
   chọn **nhiều sản phẩm** rồi bấm **Thêm sản phẩm đã chọn** (hoặc nút `+` nhỏ
   để thêm ngay một sản phẩm); danh mục có bộ lọc động **hãng nhôm**, **hãng
   phụ kiện**, loại sản phẩm, hệ nhôm và link mở nhanh BOM/sản phẩm. Mỗi sản
   phẩm là một thẻ tách dòng rõ: ảnh, mã, mô tả (một nhãn, sửa nhanh), mã KH,
   kích thước, số lượng, đơn giá, thành tiền, BOM, phiên bản BOM, hãng nhôm
   (đều là link mở bản ghi), trạng thái và nút `×` / **Xoá sản phẩm**.
3. **Chi tiết sản phẩm**: chọn thẻ sản phẩm để xem/sửa:
   - **Chọn BOM & cấu hình**: BOM, phiên bản BOM, hãng nhôm, hệ nhôm, bộ phụ
     kiện, mẫu tính giá, **ĐVT** (giữ ĐVT hợp lệ người dùng chọn, nếu chưa có thì
     lấy `AL BOM.uom` → `AL Accessory Set.uom` → «Bộ»; chỉ các giá trị cũ đúng
     `""`, `Nos`, `nos`, `NOS`, `kg` bị coi là chưa khai và đồng bộ lại, còn `m`,
     `m2`, `m²`, `Kg`… là ĐVT hợp lệ được giữ),
     mã KH, diễn giải, số lượng; nút **Xem BOM** /
     **Xem định nghĩa BOM** mở bảng đầy đủ cột và công thức của `AL Bom Item`.
   - **Tham số sản phẩm / Biến đầu vào** và **Biến hệ thống** (khôi phục mặc
     định được; biến hệ thống vẫn hiện trong khối «Biến hệ thống (tự động)» dù
     máy chủ gắn cờ kỹ thuật/ẩn và không chặn tính tự động). Nhãn tham số ghi
     kèm mã biến trong ngoặc vuông, ví dụ *Chiều rộng (mm) [W_mm]*. Biến tự
     nạp giá trị mặc định theo cấu hình BOM/hệ nhôm/lựa chọn phụ kiện và tự
     tính lại khi đủ đầu vào. Giá trị biến số dạng chuỗi (kể cả dấu phẩy thập
     phân) được máy chủ ép kiểu số theo khai báo `AL Variable Library` trước
     khi tính/lưu, ⛔ làm lỗi công thức hay ghép chuỗi; biến Select/Link/Data
     giữ nguyên. Đổi **Bộ phụ kiện** thì danh
     sách biến lựa chọn phụ kiện đổi theo bộ đang chọn (bộ không khai nhóm lựa
     chọn thì các ô phụ kiện cũ được bỏ khỏi bảng và `al_bom_vars`). Trường
     phụ kiện chỉ **Bắt buộc** khi dòng `AL Accessory Set Item` có
     `is_required=1`; trường tuỳ chọn có lựa chọn trống `—` đầu danh sách và
     không tự điền giá trị đầu tiên khi người dùng chưa chọn.
   - **Kính theo vị trí**, **Màu sắc theo nhóm**, **Biến mở rộng**.
   - **Tính lại** (preview BOM, không ghi DB) hoặc **Chọn tham số & tính giá**
     (hộp thoại dùng chung `alumglass.quotation.ItemParamDialog` ở chế độ
     standalone — đủ kính theo vị trí, phụ kiện, biến phụ, Excel…).
   - Ba tab:
     - **Chi tiết vật tư**: gom nhóm động theo mã `cost_bucket` của từng dòng
       (`VL_NHOM`, `VL_KINH`, `VL_VTP`, `VL_PK`, nhóm mới theo BOM tự hiện).
       Hàng tiêu đề cột căn **giữa** toàn bộ các cột; ô dữ liệu bên dưới vẫn
       căn trái/số như cũ. Cột **STT** đánh số **liên tục 1,2,3… theo thứ tự
       dòng đang hiển thị** (không tính hàng tiêu đề nhóm; thu gọn/mở nhóm thì
       đánh lại để số trong các nhóm đang mở không bị nhảy quãng). Cột **Nhóm**
       ở từng dòng vẫn hiện đúng mã `cost_bucket` (có `title` nhãn người đọc để
       không phải nhớ mã); hàng tiêu đề nhóm hiện
       **nhãn người đọc** lấy động từ metadata **AL Cost Bucket** (chưa có nhãn
       thì fallback mã; không có mã thì **"Chưa phân nhóm"**); tiêu đề nhóm cộng
       **tổng Thành tiền** các dòng và đặt nút thu gọn **bên trái** tiêu đề. Bấm
       vào **Mã vật tư** mở hộp giải thích quy luật tra cứu giá của đúng dòng
       đang thấy (không có nút `?` riêng). Sửa được SL, màu sắc, nơi cấp, vị trí
       lắp đặt, góc cắt, ghi chú; **chỉ sửa SL** mới gửi máy chủ tính lại
       (`line_edits`) để buckets, cấu trúc chi phí, phân tích và giá đồng bộ;
       màu/nơi cấp/vị trí/góc cắt/ghi chú chỉ cập nhật dữ liệu dòng. Cột
       **Thành tiền** tính từ BOM theo SL hiện tại (sửa SL làm đổi thành tiền);
       chỉ kích thước, KL, đơn giá tính từ BOM nên khóa. Dòng có SL sửa tay hiện
       nhãn nhỏ **SL sửa tay** kèm chú thích.
     - **Cấu trúc chi phí**: bảng STT, Mã khoản mục, Khoản mục, Công thức,
       Giá trị / bộ và cột **ĐVT** riêng (tiền `VNĐ`, diện tích `m2`); ô giá
       trị chỉ hiện số theo ĐVT (SL/tiền nguyên bỏ đuôi `,00`; diện tích/tỷ lệ
       giữ 2 số).
     - **Phân tích chi phí**: lưới **4 khối, 2 hàng × 2 cột** (màn hẹp xuống 1
       cột): (1) **Chi phí NVL** theo nhóm vật liệu động của BOM kèm cột STT,
       Mã chi phí, Tiền, ĐVT, `% / tổng NVL` và dòng **Tổng chi phí NVL**; (2)
       **Các nhóm chi phí khác** lấy từ mẫu tính giá (bỏ công thức và dòng tổng
       hợp để không cộng trùng, hợp thêm bucket chi phí mới có trong kết quả BOM
       mà mẫu chưa khai), cũng có cột STT, Mã chi phí, tính `% / tổng chi phí
       khác` trừ dòng diện tích (`m2` không tính `%`); (3) **Giá thành / bộ &
       tổng hợp** gồm giá thành, lợi nhuận, giá bán (chưa/đã VAT), VAT, diện
       tích/bộ, SL, tổng diện tích, tổng thành tiền (chưa/đã VAT), mỗi dòng có
       cột STT + ĐVT; (4) **Biểu đồ chi phí** — biểu đồ cột từng nhóm chi phí
       tiền (nhãn người đọc, không dùng mã nhóm) và cột **Toàn bộ chi phí**
       bằng tổng các nhóm tiền, cột bắt đầu từ mép trên khung và cao tỷ lệ
       theo giá trị lớn nhất, mỗi cột tối thiểu 84px và cuộn ngang khi nhiều
       nhóm; khoản khác đơn vị như diện tích không đưa vào cột tiền.
   - Đổi tham số/cấu hình sau khi đã tính giá ⇒ sản phẩm chuyển trạng thái
     **Tham số đã đổi — cần tính lại** và **không được cộng vào tổng** / không
     cho tạo báo giá tới khi bấm **Tính lại**.
4. **Tổng hợp báo giá** + thanh tổng cuối trang: chỉ cộng sản phẩm đã tính giá;
   VAT tính trên tổng tiền hàng; dòng chưa tính / cần kiểm tra / cần tính lại
   được nêu riêng. Bảng tổng hợp có đủ cột Ảnh, Mã SP KH, Mã SP, Diễn giải đầy
   đủ (tên sản phẩm + kính/phụ kiện/thông số), Rộng, Cao, SL, ĐVT, Đơn giá chưa
   VAT, Thành tiền chưa VAT, Trạng thái.
5. **Tạo/cập nhật báo giá**: tạo **Quotation nháp** qua
   `alumglass.api.pricing_center.create_quotation_from_rows` (gửi kèm liên hệ,
   công trình, địa chỉ, người lập phiếu, điều khoản thanh toán, mẫu VAT, bảng
   giá, loại tiền, mô tả, mã SP khách, ảnh từng dòng). Khi đang mở một báo giá
   **nháp**, nút chính đổi thành **Cập nhật báo giá** và gọi
   `update_quotation_from_rows` để ghi đè chính Quotation đó (giữ nguyên tên
   phiếu, không tạo bản trùng). Ứng dụng **không tự Submit/Gửi duyệt** — nháp
   để người dùng kiểm tra rồi trình theo quy trình Quotation.
6. **Tải lại báo giá đã tạo**: nút **Tải báo giá** mở danh sách Quotation đã có
   dòng sản phẩm AlumGlass, chỉ gồm **Nháp** và **Đã submit** (bỏ phiếu đã huỷ);
   chọn **Tải vào trang** để nạp lại thông tin đầu báo giá + từng dòng kèm kết
   quả tính giá đã lưu, hiển thị đúng chi tiết như lúc tính giá (không bắt tính
   lại). Báo giá **nháp**: sửa được mọi thông tin và bấm **Cập nhật báo giá**.
   Báo giá **đã submit**: chỉ xem (khoá ô nhập, nút thêm/xoá dòng, nút lưu),
   vẫn mở báo giá gốc/xem BOM/xuất Excel/in báo cáo; muốn sửa thì bấm **Tạo bản
   nháp mới** để tách thành phiếu nháp mới.
7. **Xuất Excel toàn bộ báo giá**: nút **Xuất Excel** tải tệp `.xlsx` nhiều
   sheet (Tổng hợp báo giá, Chi tiết vật tư, Cấu trúc chi phí, Tổng hợp nhóm
   chi phí).

## Cập nhật đợt 2026-12-19 (trang Tính giá & báo cáo)

- **Thông tin báo giá linh hoạt**: người lập phiếu mặc định là người đang đăng
  nhập (lưu vào field Link `User` sẵn có trên Quotation; nếu Quotation chưa có
  field này thì ghi chú + `owner` để tải lại vẫn biết người lập). Bảng giá mặc
  định theo cấu hình bán hàng nhưng chọn được; chọn bảng giá tự gợi ý loại tiền
  nếu người dùng chưa sửa tay. VAT lấy danh sách `Sales Taxes and Charges
  Template` đang bật của công ty và đọc thuế suất từ mẫu (không còn danh sách
  cứng). Điều khoản thanh toán chọn từ `Payment Terms Template`. Hiệu lực báo
  giá chọn ngày trực tiếp, mặc định theo cấu hình/ngày báo giá.
- **Danh mục thêm sản phẩm**: tích chọn nhiều sản phẩm rồi thêm một lần; nút
  `+` nhỏ ở góc thẻ để thêm ngay; bộ lọc dựng động từ dữ liệu thật gồm **hãng
  nhôm**, **hãng phụ kiện**, loại sản phẩm, hệ nhôm; thẻ hiện đầy đủ tên, mã,
  mô tả, ảnh, hãng nhôm/phụ kiện, hệ nhôm, BOM, phiên bản, ĐVT và link mở nhanh
  BOM/sản phẩm.
- **Thẻ sản phẩm trong báo giá**: tách từng dòng thông tin (mô tả chỉ một nhãn,
  mã KH, kích thước, số lượng, đơn giá, thành tiền, BOM, phiên bản BOM, hãng
  nhôm); BOM/phiên bản/hãng nhôm là link mở bản ghi; có nút `×` và **Xoá sản
  phẩm**; chữ không tràn khỏi thẻ.
- **Xem chi tiết BOM**: nút **Xem BOM** / **Xem định nghĩa BOM** gọi
  `get_bom_detail`, dựng cột động từ metadata `AL Bom Item` (mọi trường có dữ
  liệu, kèm công thức và link bản ghi), đọc theo phiên bản/snapshot đã chọn.
- **Biến tự nạp và tự tính**: giá trị mặc định của biến lấy theo cấu hình BOM /
  hệ nhôm / lựa chọn phụ kiện; ô Select ghi đúng lựa chọn đang hiển thị; đủ
  đầu vào thì tự tính lại (kể cả khi người dùng không nhập lại các tham số đã
  có giá trị).
- **Chi tiết vật tư**: hàng tiêu đề cột căn giữa toàn bộ; cột STT đánh liên
  tục theo thứ tự dòng đang hiển thị. Cột Nhóm (mã `cost_bucket`, có tooltip
  nhãn người đọc), Mã vật tư
  căn trái như Tên vật tư; tách kích thước **Rộng / Cao / Dày** (kèm Dài cho
  nhôm); có SL, Tổng SL, ĐVT, Trọng lượng, KL, Màu sắc, Nơi cấp, Vị trí lắp
  đặt, Góc cắt, Ghi chú, Đơn giá, Thành tiền. Nhóm vật tư gom động theo mã
  `cost_bucket`; tiêu đề nhóm hiện **nhãn người đọc** từ metadata **AL Cost
  Bucket** (fallback mã khi chưa có nhãn, **"Chưa phân nhóm"** khi không có
  mã), cộng tổng Thành tiền và nút thu gọn nằm bên trái tiêu đề. Bấm vào
  Mã vật tư mở hộp giải thích quy luật tra cứu giá. Sửa được SL, màu sắc, nơi
  cấp, vị trí lắp đặt, góc cắt, ghi chú; chỉ sửa SL mới kích hoạt tính lại
  máy chủ để Thành tiền, Cấu trúc chi phí và Phân tích chi phí đồng bộ; các
  cột kích thước, KL, đơn giá tính từ BOM nên khóa (Thành tiền tính từ BOM
  theo SL hiện tại nên sửa SL làm đổi Thành tiền). **Tổng Dài (m)** chỉ dành
  cho vật tư dạng dài = chiều dài (mm) × Tổng SL / 1000; kính/tấm 2D để «—».
  **KL** không kèm đơn vị: nhôm/VTP dạng dài = Tổng Dài (m) × Trọng lượng
  (kg/m); kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện/VTP đếm số lượng =
  Tổng SL. Cột **ĐVT** từng dòng lấy theo `uom` của dòng vật tư (thiếu thì
  theo phương pháp tính/`Item.stock_uom`; nhôm `Kg`, kính `m2`). **Nơi cấp** hiển thị viết tắt
  **CT** (Công trình) / **NM** (Nhà máy) lấy từ AL Bom Item; **Màu sắc** chọn
  từ danh mục màu chuẩn (giá trị ngoài danh mục được giữ nguyên).
- **Cấu trúc chi phí**: bảng gồm STT, Mã khoản mục, Khoản mục, Công thức, Giá
  trị / bộ và cột **ĐVT** (tiền: `VNĐ`, diện tích: `m2`); ô giá trị chỉ hiện
  số, không lặp mã tiền tệ.
- **Phân tích chi phí**: lưới 4 khối 2×2 gồm **Chi phí NVL** (nhóm vật liệu
  động theo BOM, cột STT + Mã chi phí + `% / tổng NVL`), **Các nhóm chi phí
  khác** (dòng chi phí lá của mẫu tính giá, cột STT + Mã chi phí, dòng diện
  tích hiện riêng không tính `%`), **Giá thành / bộ & tổng hợp** (giá thành,
  giá bán, VAT, SL, diện tích, thành tiền kèm ĐVT) và **Biểu đồ chi phí**
  (biểu đồ cột từng nhóm chi phí tiền + cột toàn bộ chi phí).
- **Mở rộng / thu gọn**: mọi khối/nhóm dùng chung một kiểu nút (icon ▾/▸,
  nhãn **Thu gọn** / **Mở rộng**, `aria-expanded`); phần lớn nút nằm cuối hàng
  tiêu đề bên phải, riêng tiêu đề nhóm vật tư đặt nút thu gọn **bên trái**
  tiêu đề nhóm; bấm cả hàng tiêu đề hoặc nút đều chạy cùng một hành vi. Nút đầu trang
  thu gọn/mở rộng tất cả khối, nhóm tham số, nhóm vật tư và phân tích chi phí.
  Hộp thoại Tham số BOM / Kết quả tính giá dùng cùng quy ước lớp
  `.al-pc-collapse-btn`, `.al-pc-collapse-icon`, `.al-pc-collapse-label`,
  `.al-pc-collapsible-head`.
- **Bản in & báo cáo**: bản in báo giá khách hàng tách cột **Rộng / Cao**, diễn
  giải đầy đủ như Tổng hợp báo giá, chữ căn trái còn số–tiền–ngày căn phải; bản
  in tổng hợp chi tiết vật tư gom theo mã vật tư toàn báo giá (không phân biệt
  sản phẩm), nhôm có cột **Độ dài (m)**; bản in nhôm thêm **góc cắt**, **màu
  sắc**, **nơi cấp**; phân tích nhóm chi phí theo sản phẩm đủ thành phần như mẫu
  tính giá và thêm cột **Màu sắc** (xem bảng sáu báo cáo bên dưới và
  `docs/usage/bao-gia-print-format.vi.md`).

### Cập nhật Pricing Center (đợt 2026-12-19, bổ sung)

- **Thẻ sản phẩm**: bỏ đoạn mô tả dài; tách dòng **Mã SP** (chọn từ danh mục
  sản phẩm) và **Diễn giải** (sửa được). Mã KH sửa nhanh ngay trên thẻ; để
  trống thì dùng Mã SP ở màn hình, dữ liệu gửi đi, báo cáo và Excel. Đổi Mã SP
  ở khối chi tiết thì tên/ảnh/đơn vị tính/BOM liên quan được cập nhật theo;
  Mã KH và diễn giải người dùng tự nhập được giữ, cấu hình riêng của sản phẩm
  cũ được đặt lại theo sản phẩm mới. Nếu sản phẩm mới chưa gắn BOM, hệ thống
  báo rõ để chọn sản phẩm khác hoặc tạo BOM, không giữ BOM cũ.
- **Thu gọn**: bấm cả hàng tiêu đề hoặc nút (cùng icon/nhãn/vị trí/aria) để
  thu gọn/mở rộng các khối Chọn BOM & cấu hình, Tham số sản phẩm, Biến hệ
  thống, Kính theo vị trí, Màu sắc theo nhóm, Chi tiết vật tư & chi phí; từng
  nhóm tham số đầu vào; từng nhóm vật tư; bốn khối Phân tích chi phí; và hai
  khối Khách hàng / Tổng hợp báo giá.
- **Hãng phụ kiện**: chọn hãng từ danh mục thương hiệu; mặc định lấy theo bộ
  phụ kiện của BOM; danh sách bộ phụ kiện và lựa chọn phụ kiện được lọc theo
  hãng đang chọn. Hộp thoại Tham số BOM cũng có ô **Hãng phụ kiện** (Link
  Brand) và lọc ô **Bộ phụ kiện** theo hãng đang chọn.
- **Chi tiết vật tư**:
  - Cột **Rộng / Cao / Dày**: nhôm và vật tư dạng dài điền chiều dài ở
    **Rộng**, độ dày ở **Dày**, để trống **Cao**; kính điền **Rộng** và
    **Cao**, không điền **Dày**; phụ kiện điền số lượng ở **SL** và
    **Tổng SL**.
  - **Tổng Dài (m)** nằm ngay sau **Tổng SL**: chỉ là chiều dài (m) của nhôm/vật
    tư dạng dài = chiều dài (mm) × Tổng SL / 1000; kính/tấm 2D để trống «—», ⛔ không có m².
  - **KL** (không kèm đơn vị trong ô, cột ĐVT ở sau): nhôm/VTP dạng dài = Tổng
    Dài (m) × Trọng lượng (kg/m); kính = Rộng × Cao × Tổng SL / 1.000.000; phụ
    kiện/VTP đếm số lượng = Tổng SL. Giá trị 0 hoặc trống hiển thị «—» (báo
    cáo và Excel dùng cùng quy ước này).
  - **Màu sắc**: chọn bất kỳ màu nào trong AL Color Standard (⛔ lọc màu đại
    diện) hoặc nhập màu tự do; nhập ngoài danh mục lưu nguyên chuỗi. **Nơi
    cấp** hiển thị viết tắt **CT** / **NM** lấy từ AL Bom Item, giá trị lạ giữ
    nguyên; **Vị trí lắp đặt** lấy từ dòng BOM (trống nếu chưa khai); **Góc
    cắt** chọn từ danh sách 7 kiểu hai đầu thanh (`| \`, `/ |`, `| |`, `/ \`,
    `\ /`, `\ |`, `| /`, có lựa chọn trống — lấy từ Select options của AL Bom
    Item), giá trị cũ/lạ ngoài danh sách vẫn hiện và lưu nguyên. Sửa được số lượng, màu sắc, nơi cấp, vị trí
    lắp đặt, góc cắt, ghi chú; các cột kích thước, KL, đơn giá tính từ BOM nên
    khóa (Thành tiền tính từ BOM theo SL hiện tại nên sửa SL làm đổi thành
    tiền; chỉ sửa SL mới kích hoạt tính lại máy chủ).
- **Danh mục thêm sản phẩm**: bộ lọc là ô chọn chuẩn (Hãng nhôm, Hãng phụ
  kiện, Loại sản phẩm, Hệ nhôm); mỗi sản phẩm tách từng dòng liên kết Mã SP,
  Tên SP, Hãng nhôm, Hệ nhôm, Hãng phụ kiện, Bộ phụ kiện, BOM, Phiên bản.
  Bấm trái mở cùng thẻ như liên kết bản ghi thông thường; bấm chuột phải hoặc
  Ctrl+bấm để mở thẻ mới. Phiên bản chưa đặt tên chỉ hiện «Phiên bản chưa đặt
  tên», không tạo liên kết.
- **Kính đại diện & kính thực tế (2026-12-21)**:
  - `Item` `KINH-01`…`KINH-10` chỉ là **mã kính đại diện** đánh dấu dòng kính
    trên AL Bom Item, ⛔ chỉ định sẵn Glass Master; `AL Glass Master` chỉ có mã
    chuẩn (`KINH-LOWE-24`, `KINH-DON-8`…), ⛔ không có mã đại diện và
    `Item.al_glass_master` để trống.
  - Pricing Center (và hộp thoại Quotation) đọc `glass_groups` từ BOM: **có bao
    nhiêu mã kính đại diện trong BOM thì render bấy nhiêu trường**, mỗi mã một
    trường chọn **mã kính thực tế** từ AL Glass Master chuẩn (query
    `alumglass.api.pricing_center.glass_master_query`, tìm theo mã/tên kính).
  - Lựa chọn lưu trong `glass_master_map[<mã đại diện>]` (đọc dự phòng khoá cũ
    `__slug__<slug>`/`<slug>`); sau khi chọn, hệ thống tra AL Glass Master
    theo đúng mã thực tế rồi dùng Glass Master đó cho thông số kích thước,
    keo/nẹp/vật tư liên quan và tra Item Price theo đúng
    `AL Glass Master.item_code` + pricing dimension như cũ.
  - Chưa chọn kính thực tế ⇒ trường hiển thị trạng thái **«Chưa chọn kính thực
    tế cho vị trí …»** kèm việc cần làm, ⛔ tra giá 0 rồi báo lỗi kỹ thuật, ⛔
    lấy mã KINH-xx/`Item.al_glass_master` làm kính mặc định. Mã nhập không có
    trong AL Glass Master ⇒ báo rõ tiếng Việt + lối xử lý, không phơi mã kỹ
    thuật.
- **Diễn giải sản phẩm dùng chung**: bộ sinh phía máy chủ
  (`alumglass.api.pricing_reports`: `description_context_from_row`,
  `compose_product_description`, `compose_row_description`, `enrich_rows_display`,
  `_compose_full_description`) dựng dòng đầu = tên SP + mô tả, các dòng sau
  dạng `- Nhãn: Giá trị` (Hệ profile, Nhôm, Nhôm màu, PKKK, Màu PK, Kính, Phụ
  kiện) chỉ hiện khi có dữ liệu — nhãn/thứ tự giống mẫu thực tế:

  ```text
  VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐ
  - Nhôm: Nhôm Xingfa nhập khẩu
  - Kính: Kính CLD 17.52mm trắng trong
  - Phụ kiện: Draho đồng bộ
  ```

  ```text
  Cửa đi mở quay 1 cánh, khóa đa điểm
  - Hệ profile: Technal
  - Nhôm màu: Sơn tĩnh điện màu trắng
  - PKKK: Technal
  - Màu PK: Trắng
  - Kính: Kính hộp 24,76mm (…)
  ```

  Thẻ sản phẩm, Tổng hợp báo giá, payload Quotation, bản in, báo cáo và Excel
  dùng cùng nguồn diễn giải này; client Pricing Center dựng cùng quy tắc từ
  metadata máy chủ (bucket_meta, variable_keys, enum_labels, color_names,
  glass_options).
- **Tra giá kính theo mã thực tế**, **Nơi cấp CT/NM**: `supplier_locations`
  trả `{value, label, description}` với label đúng viết tắt CT/NM từ Select
  options AL Bom Item (mô tả CT = Công trình, NM = Nhà máy lấy từ field
  description metadata); màu trả toàn bộ `AL Color Standard` (⛔ lọc đại diện)
  và cho nhập tự do.
- **Biến liên kết trên Pricing Center**: ô liên kết hiển thị tên người-đọc-được,
  có gợi ý và nút mở bản ghi chuẩn của hệ thống; biến chọn danh sách giữ nguyên.
- **Hãng phụ kiện và thương hiệu** trong Chi tiết sản phẩm dùng ô chọn chuẩn,
  có tên hiển thị và nút mở bản ghi; không hiện thêm mũi tên trùng lặp.
- **Cột Tổng Dài / KL trong báo cáo, Excel**: tiêu đề cột **Tổng Dài (m)** và
  **KL**, không ghi đơn vị trong ô; **Tổng Dài tính bằng mét (m)** = chiều dài
  (mm) × Tổng SL / 1000, KL dạng dài = Tổng Dài (m) × Trọng lượng (kg/m), kính
  = Rộng × Cao × Tổng SL / 1.000.000, phụ kiện/VTP đếm = Tổng SL; giá trị
  0/trống hiển thị «—» (thống nhất với màn hình).

### Cập nhật đợt 2026-12-26

- **Biến hệ thống**: hiện trong khối «Biến hệ thống (tự động)» của cả Pricing
  Center và hộp thoại Tham số BOM (vẫn ẩn link nội bộ/màu); không chặn tính tự
  động; vẫn sửa/khôi phục mặc định được.
- **Ép kiểu số cho biến BOM**: sau khi gom `al_bom_vars`, biến khai
  `Float`/`Int`/`Currency`/`Percent` trong `AL Variable Library` mà đang là
  chuỗi số (kể cả `1.200,5`) được ép về số; Select/Link/Data/Check và khoá kỹ
  thuật giữ nguyên. Công thức như Cánh đứng, Kính trên, Gioăng hết lỗi / không
  ghép chuỗi.
- **Nhãn tham số**: `Nhãn (đơn vị) [mã biến]`, nhãn đã có mã biến thì không lặp.
- **ĐVT**: thêm `uom` trên `AL BOM`, `AL Bom Item`, `AL Accessory Set`,
  `AL Accessory Item`; sản phẩm mặc định «Bộ» (`UOM` Bộ được tạo tự động khi
  migrate/seed), thứ tự lấy ĐVT sản phẩm: người dùng chọn (nếu hợp lệ) →
  `AL BOM.uom` → `AL Accessory Set.uom` → «Bộ». Ô ĐVT sản phẩm ở Pricing Center
  không nhận các giá trị cũ `Nos`/`kg`/rỗng (đặt lại giá trị trước và báo ngắn);
  đổi BOM đồng bộ lại ĐVT theo BOM mới. Dòng vật tư ưu tiên `AL Bom Item/AL Accessory
  Item.uom` → phương pháp tính → `Item.stock_uom`, cột ĐVT dòng vật tư có tooltip
  phân biệt với ĐVT sản phẩm; lưu báo giá tự kiểm UOM tồn tại.
- **Đồng bộ sau tính toán**: mọi đường tính lại (từng dòng, «Tính lại tất
  cả», hàng loạt, đổi tham số/số lượng/BOM/ĐVT) vẽ lại đủ các tab Chi tiết
  vật tư / Cấu trúc chi phí / Phân tích chi phí, tổng hợp và dữ liệu báo
  cáo/bản in; «Cập nhật báo giá» lưu đúng phiếu nháp đang tải, gửi kết quả
  mới nhất, `al_bom_vars` đã làm sạch và ĐVT đã đồng bộ.

## Liên kết biến trong công thức (AL Bom Item, Cost Template, AL Rule)

Trong các ô công thức động, rê chuột vào biến để xem tooltip; biến trỏ tới một
bản ghi (cost bucket, thư viện biến, biến hệ Formula Builder, bộ biến, trường
Link có giá trị…) thì hiển thị link và bấm/Ctrl+bấm (hoặc Enter) để mở bản ghi
tương ứng. Biến không có bản ghi đích thì không hiện link, chỉ giữ tooltip. Biến
"tra theo" của AL Rule cũng là link tới `AL Variable Library`. Cơ chế dùng chung
`formula_builder_links.js` của app `formula_builder`; AlumGlass chỉ khai bảng
`source_kind → doctype` trong `formula_setup.js`. Chi tiết ở
[docs/formula-links.md](../../../formula_builder/docs/formula-links.md)
(repo `formula_builder`).

## Sáu báo cáo (nút «Báo cáo» trên đầu trang)

Bấm **Báo cáo** → chọn một mục → xem trước trong cửa sổ lớn → **In / Xuất PDF**
(trình duyệt in). Số liệu lấy từ kết quả tính giá thật trên từng dòng, nhân
theo số lượng; **không bịa** khoản mục nào không có dữ liệu.

| Báo cáo | Nội dung |
|---|---|
| **Bản in báo giá khách hàng** | Đầu ALUMGLASS / BÁO GIÁ, kính gửi, công trình, địa chỉ; bảng STT/Ảnh/Mã SP KH/Mã SP/Diễn giải đầy đủ/**Rộng (mm)**/**Cao (mm)**/SL/ĐVT/Đơn giá/Thành tiền (chữ căn trái, số–tiền–ngày căn phải); cộng tiền hàng, VAT, tổng thanh toán; điều khoản/ghi chú; chữ ký. |
| **Tổng hợp chi tiết vật tư** | Gom **theo mã vật tư** trên toàn báo giá (không phân biệt sản phẩm), nhóm nhôm / kính / phụ kiện / vật tư phụ; nhôm có cột **Độ dài (m)**; cộng nhóm, tổng cộng. |
| **Phân tích nhóm chi phí** | Pivot ngang đầy đủ theo sản phẩm theo đúng cost template: vật liệu (nhôm, kính, phụ kiện, VTP), nhân công (SX, LĐ), chi phí khác/overhead, giá thành, lợi nhuận, VAT, giá bán; **cột Màu sắc**; nhãn từ AL Cost Bucket / cost template. |
| **Tổng hợp nhôm (danh sách cắt)** | Mỗi dòng một thanh cắt cho một sản phẩm (không gom giữa các sản phẩm): dài mm, **góc cắt**, SL thanh, màu, kg/m, khối lượng, nơi cấp, vị trí lắp; thống kê dòng cắt / thanh / mét / kg. |
| **Tổng hợp kính (danh sách cắt)** | Rộng/cao, số tấm, màu kính, diện tích, đơn giá, thành tiền; thống kê dòng / tấm / m² / tiền. |
| **Tổng hợp phụ kiện & vật tư phụ** | Gom theo mã vật tư toàn báo giá: nhóm, ĐVT, tổng SL, đơn giá, thành tiền, nơi cấp, sản phẩm sử dụng. |

**Chặn khi số liệu chưa sẵn sàng:** nếu còn sản phẩm chưa tính giá, đang lỗi
hoặc đã đổi tham số chưa **Tính lại**, trang chặn mở báo cáo và nêu đúng số
dòng/tên sản phẩm cùng nút xử lý («Tính lại», «Chọn tham số & tính giá», «Xoá
sản phẩm»). Máy chủ cũng chỉ cộng dòng `priced` và không đổi tham số, nên tổng
trên màn = tổng bản in; dòng bị loại được cảnh báo đỏ thay vì cộng giá cũ/0đ.
Giá trị Select trong tham số (xuất xứ, bề mặt…) và màu hiển thị bằng nhãn tiếng
Việt; ô chọn màu dùng toàn bộ tên màu (kèm nhập tự do), thiếu tên hiện «Màu
chưa đặt tên».
Bản in dùng khổ A4 dọc (báo giá khách) / A4 ngang (5 báo cáo), tự co chữ và bỏ
`min-width` khi in; modal in chờ ảnh tải xong trước khi mở hộp thoại in.

**API máy chủ:** `alumglass.api.pricing_reports.get_quote_report(report_type,
rows, quote_info)` trả `{title, html, warnings, can_print, bucket_labels}` cho
trang; 5 báo cáo + bản in cũng được gắn thành 6 **Print Format** của Quotation
(`render_quotation_print_html`, `render_quotation_report_html`) — xem
`docs/usage/bao-gia-print-format.vi.md`.

**API danh mục/cấu hình mới:** `alumglass.api.pricing_center.get_bom_catalog`,
`get_bom_config`, `get_quote_defaults`.

**Metadata động cho trang Pricing Center:** trang không giữ bảng mã→nhãn hay
bảng cờ nghiệp vụ cứng; máy chủ trả kèm metadata để trang chỉ hiển thị:
- `get_quote_defaults`: `enum_labels` (mã Select → nhãn, dựng từ metadata DocType
  và bảng dịch `translations/vi.csv`), `supplier_locations` (lựa chọn Nơi cấp
  `{value, label, description}` từ Select options AL Bom Item, nhãn CT/NM),
  `color_options` (toàn bộ màu, ⛔ lọc đại diện), `technical_param_keys` (khoá kỹ thuật/ẩn từ AL Variable Library),
  `bucket_meta` (vai trò/cờ nhóm chi phí từ AL Cost Bucket + AL Material
  Category), `cost_roles` (mã khoản mục → vai trò phân tích từ AL Cost Template
  Item).
- `get_variable_set_for_bom`, `get_variable_groups`, `get_bom_config`: mỗi biến
  có cờ `is_system`, `is_input`, `is_technical`, `is_hidden`, `is_internal_link`,
  `is_color_link`, `zone`; dòng mẫu tính giá có `line_label`, `cost_bucket_label`,
  `summary_role`. `glass_groups` mỗi nhóm kính trả `rep`, `label`,
  `representative_code`, `slugs`, `line_labels`, `link_doctype` (`AL Glass
  Master`), `glass_options`, `saved`, `effective_code`, `effective_name`,
  `needs_selection`, `invalid_selection`, `status_message`, `price_note`.
Trang chỉ đọc các cờ/nhãn này; thiếu metadata thì hiển thị nhãn trung tính, không
đoán theo tên biến hay mã.

## Cập nhật đợt 2026-12-21

- **Lỗi chia cho 0 khi thêm nhiều sản phẩm**: mẫu tính giá cũ có công thức
  `GIA_BAN / TONG_M2` (chia cho tổng diện tích bằng 0 khi dòng mới chưa nhập
  kích thước) không còn làm trang báo lỗi 500. Bước tính BOM/mẫu tính giá chạy
  công thức ở chế độ cho phép chia 0: khoản mục đó tạm tính 0 kèm cảnh báo
  tiếng Việt (nêu đúng tên khoản mục, hướng dẫn nhập đủ kích thước/dữ liệu rồi
  tính lại), các sản phẩm và khoản mục khác vẫn tính tiếp. Có patch chuẩn hoá
  dữ liệu cũ `GIA_BAN / TONG_M2` → `safe_div(GIA_BAN, TONG_M2, 0)` cho cả AL
  Cost Template Item lẫn snapshot phiên bản BOM (chạy lại nhiều lần vẫn đúng
  một kết quả, không xoá công thức tuỳ chỉnh khác).
- **Xem/cập nhật báo giá nháp, khoá báo giá đã submit**: `get_quotation_list`
  (bí danh `list_quotations_for_pricing`) chỉ trả Quotation `docstatus in
  (0, 1)` kèm `status_label`, `editable`, `can_update`, `is_submitted`;
  `load_quotation_for_pricing` trả thêm các cờ trên (`docstatus`, `editable`,
  `is_submitted`, `can_update`). `update_quotation_from_rows` kiểm quyền ghi,
  từ chối báo giá đã submit/đã huỷ bằng thông báo tiếng Việt, thay toàn bộ
  dòng hàng/thuế và lưu cùng phiếu nháp.
- **Biến mất cảnh báo sớm**: cảnh báo thiếu biến chỉ hiện sau khi người dùng
  bấm tính; tự tính nền không hiện cảnh báo giả cho dòng chưa đủ dữ liệu.

## Cập nhật đợt 2026-12-24

- **Biến lựa chọn phụ kiện theo bộ phụ kiện**: `get_bom_config` trả
  `selection_variables` lấy đúng bộ phụ kiện đang chọn (nhận tên bộ, `set_code`
  hoặc docname); `select_options` là các giá trị lựa chọn có thật trong bộ đó
  (đổi bộ thì đổi danh sách lựa chọn), `required = 1` chỉ khi bộ có ít nhất một
  dòng `AL Accessory Item` cùng nhóm lựa chọn được tích `is_required`.
  `get_variable_set_for_bom` cũng đồng bộ option/cờ bắt buộc cho các biến trùng
  tên trong Bộ biến theo bộ phụ kiện đang chọn (tham số dialog hoặc bộ mặc
  định của BOM) và bỏ khỏi `variables` các biến vùng phụ kiện cũ không còn
  nhóm lựa chọn trong bộ đang dùng (bộ không khai nhóm nào ⇒ bỏ hết biến phụ
  kiện cũ; không có bộ phụ kiện ⇒ giữ nguyên).
- **ĐVT khoản mục chi phí**: `AL Cost Template Item` có field `unit` (ĐVT); để
  trống = VNĐ, diện tích ghi `m2`. `get_bom_config` trả `unit` đã chuẩn hoá
  (không rỗng) kèm `unit_is_currency` (1/0) trong mọi `cost_template_items`;
  snapshot cũ thiếu `unit` được bù theo `AL Cost Template Item` hiện tại theo
  `line_code`. Snapshot thiếu cả `line_label` ⇒ nhãn lấy từ metadata; `unit`
  trống mà nhãn khoản mục chứa «diện tích»/«area» ⇒ trả `m2` thay vì `VNĐ`
  (unit khai tường minh luôn được ưu tiên). Patch
  `backfill_cost_template_unit` điền `m2` cho dòng `TONG_M2` đang trống, không
  ghi đè ĐVT người dùng đã tự đặt.
- **Sửa tay dòng vật tư (`line_edits`)**: preview nhận `line_edits` trong
  allowlist params (chuỗi JSON hoặc dict map `slug:<slug>` / fallback
  `idx:<n>` → `{qty, color, supplier_location, install_position, cut_angle,
  note}`); engine áp sau B4, trước B5 cho cả preview đơn, batch và async. Sửa
  `qty` tính lại `total_qty = unit_qty * qty` (thiếu `unit_qty` ⇒ suy từ
  `total_qty cũ / qty cũ`, cuối cùng 1) và `line_total = total_qty *
  unit_price`, rồi B5/B6 tính lại bucket, mẫu tính giá và giá báo giá theo SL
  mới; các trường màu/nơi cấp/vị trí/góc cắt/ghi chú chỉ ghi đè chuỗi hiển
  thị (kể cả rỗng để xoá), không đổi giá; JSON hỏng bị bỏ qua êm.
- **Đồng bộ báo giá**: `update_quotation_from_rows` /
  `create_quotation_from_rows` lưu đủ tham số (`al_bom_vars`, nhận cả object
  `vars`), kết quả mới nhất trong `al_bom_result` (kể cả sửa tay dòng như số
  lượng, màu, nơi cấp, vị trí lắp đặt, góc cắt, ghi chú), các giá trị tính toán
  và mô tả/ảnh/Mã KH; báo giá đã submit hoặc đã huỷ vẫn bị chặn cập nhật.
- **Giải thích dòng**: `explain_bom_line` gọi được từ Pricing Center với
  `quotation_item_name=""`, `parent="new-pricing-center"`, `result_json` và
  `slug`; cổng quyền vẫn đòi quyền tạo Quotation như các dòng `new-…`.

### Giao diện Pricing Center (đợt 2026-12-24)

- **Đổi bộ phụ kiện**: trang gửi đúng bộ phụ kiện đang chọn khi nạp lại cấu
  hình/param (kể cả lúc cấu hình BOM đang được tải lại) và giữ lựa chọn vừa
  đổi trên dòng. Danh sách biến lựa chọn phụ kiện đổi theo bộ mới; đổi sang bộ
  không khai nhóm lựa chọn (`selection_variables` rỗng) thì biến vùng phụ kiện
  của bộ cũ bị bỏ khỏi bảng tham số và `al_bom_vars` (biến khác và biến mở
  rộng giữ nguyên), giá trị cũ trùng tên còn hợp lệ được giữ. Trường phụ kiện
  chỉ **Bắt buộc** khi `is_required=1` (bộ có dòng cùng nhóm được tích); trường
  `is_required=0` có lựa chọn trống `—` đầu danh sách, không tự điền giá trị
  đầu tiên khi người dùng chưa chọn và không chặn tự tính/«Tính lại».
- **Chọn BOM & cấu hình**: bỏ khối diễn giải chỉ-đọc (BOM/Loại sản phẩm/Bộ
  biến/Mã sản phẩm) vì đã có các ô cấu hình tương ứng.
- **Chi tiết vật tư**:
  - Hàng tiêu đề cột căn **giữa** toàn bộ các cột (ô dữ liệu bên dưới vẫn căn
    trái/số như cũ). Cột **STT** đánh liên tục 1,2,3… theo thứ tự dòng đang
    hiển thị, không tính hàng tiêu đề nhóm; thu gọn/mở nhóm thì đánh lại để
    số trong nhóm đang mở không nhảy quãng.
  - **Chỉ sửa SL** mới kích hoạt tính lại máy chủ: param gửi preview kèm
    `line_edits` theo dòng nên máy chủ tính lại buckets, mẫu chi phí, giá và
    mọi tab/thẻ/tổng/thanh tổng dùng đúng kết quả mới; SL không bị áp hai lần.
    **Màu sắc**, **Nơi cấp**, **Vị trí lắp đặt**, **Góc cắt**, **Ghi chú** chỉ
    cập nhật dữ liệu dòng (màu vẫn ghi vào `line_edits` để lần tính lại sau giữ
    đúng), không tự tính lại hay nạp lại cấu hình. Các ô sửa tay được giữ và gửi
    kèm báo giá (payload tạo/cập nhật Quotation có kết quả và `line_edits` mới
    nhất).
  - Cột **Nhóm** ở từng dòng vẫn hiện mã `cost_bucket` (theo dữ liệu BOM, thêm
    nhóm mới tự hiện); **tiêu đề nhóm** hiện nhãn người đọc lấy động từ metadata
    **AL Cost Bucket** (chưa có nhãn thì fallback mã; không có mã thì **"Chưa
    phân nhóm"**). Tiêu đề nhóm cộng **tổng Thành tiền** của các dòng và đặt
    nút thu gọn bên trái tiêu đề. Dòng có SL sửa tay hiện nhãn nhỏ **SL sửa
    tay** kèm chú thích; SL nhập phải lớn hơn 0 (để trống hoặc 0 bị chặn, giữ
    nguyên số lượng cũ của dòng).
  - Bấm vào **Mã vật tư** mở hộp giải thích quy luật tra cứu giá của dòng đang
    thấy (cùng lõi giải thích của báo giá, không thêm nút `?`, không tự tính
    lại).
- **Cấu trúc chi phí**: tách thêm cột **ĐVT** (tiền: `VNĐ`, diện tích: `m2`);
  ô giá trị chỉ hiện số, không lặp mã tiền tệ; SL/tiền nguyên bỏ đuôi `,00`,
  diện tích/tỷ lệ giữ 2 số.
- **Phân tích chi phí** chia lưới **4 khối, 2 hàng × 2 cột** (màn hẹp dưới
  900px xuống 1 cột); các khối không tràn/đè nhau, bảng rộng cuộn ngang trong
  khối:
  1. **Chi phí NVL** — nhóm vật liệu động theo kết quả BOM (thêm nhóm mới tự
     hiện), cột **STT**, **Mã chi phí**, Nhóm vật liệu, Tiền, ĐVT,
     `% / tổng NVL`, có dòng **Tổng chi phí NVL** (để trống/«—» ở cột STT và
     Mã chi phí).
  2. **Các nhóm chi phí khác** — lấy các dòng chi phí lá của mẫu tính giá (bỏ
     dòng tổng hợp để không cộng trùng, không hiện công thức) và **hợp thêm các
     bucket chi phí mới có trong `result.buckets` mà mẫu chưa khai** (không cộng
     trùng dòng mẫu đã có), cột **STT**, **Mã chi phí**, `% / tổng chi phí
     khác`; dòng diện tích (`m2`) hiện riêng và không tính `%`. Mã bucket lạ
     chưa có trong AL Cost Bucket hiện đúng mã `cost_bucket` thay vì «Nhóm
     khác».
  3. **Giá thành / bộ & tổng hợp** — Giá thành/bộ, Lợi nhuận/bộ, Giá bán/bộ
     (chưa/đã VAT), VAT, Diện tích/bộ, SL, Tổng diện tích, Tổng thành tiền
     (chưa/đã VAT) kèm cột STT + ĐVT; SL hiện số nguyên không đuôi `,00`.
  4. **Biểu đồ chi phí** — biểu đồ cột dựng bằng **CSS thuần** (không SVG, không
     thư viện ngoài): một cột cho mỗi nhóm chi phí tiền (nhóm vật liệu + nhóm
     chi phí khác, nhãn người đọc, không dùng mã nhóm) và cột **Toàn bộ chi
     phí** bằng tổng các nhóm tiền đó; cột bắt đầu từ mép trên khung và cao tỷ
     lệ theo giá trị lớn nhất, mỗi cột tối thiểu 84px, có giá trị tiền + tooltip
     đầy đủ; nhiều cột thì cuộn ngang trong khối;
     khoản khác đơn vị như diện tích (`m2`) không đưa vào cột tiền (ghi rõ
     đơn vị VNĐ ở chú thích). Nhóm/mã lấy động từ kết quả và metadata, không
     hardcode.

## Giới hạn / khác mẫu mockup

- Mẫu mockup có ô **Bộ BOM (Bom Set)** riêng; dữ liệu hiện tại đã gộp Bộ BOM
  vào **AL BOM** nên không có ô này.
- Mockup có trạng thái **Đã gửi duyệt/Submitted** và VAT theo từng sản phẩm;
  ứng dụng tạo **Quotation nháp** và dùng **VAT chung của báo giá** đúng theo
  phép tính/lưu hiện có.
- Báo cáo lấy ảnh **vật tư** theo mã Item một lần; mã nào chưa có ảnh thật thì
  ẩn hẳn cột Ảnh thay vì để cột toàn dấu «—». Ảnh **sản phẩm** lấy từ Item hoặc
  ảnh người dùng tải lên.
- Bảng phân tích chi phí chỉ hiện các nhóm có dữ liệu thật từ kết quả tính
  (không tự tách "Máy" nếu template/BOM không có bucket máy).
