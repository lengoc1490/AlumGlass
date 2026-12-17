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
   email, ngày báo giá*, thời hạn hiệu lực (tự tính ngày hiệu lực đến), công
   trình, địa chỉ công trình, bảng giá/loại tiền (theo cấu hình bán hàng), VAT,
   điều khoản thanh toán, ghi chú. Có thể **Lưu nháp** (trình duyệt) và khôi phục
   khi mở lại trang.
2. **Sản phẩm trong báo giá**: bấm **+ Thêm sản phẩm** để chọn BOM từ danh mục;
   mỗi sản phẩm là một thẻ hiển thị ảnh, mã, mô tả (sửa nhanh), mã KH, kích
   thước, số lượng, đơn giá, thành tiền, trạng thái và BOM/phiên bản.
3. **Chi tiết sản phẩm**: chọn thẻ sản phẩm để xem/sửa:
   - **Chọn BOM & cấu hình**: BOM, phiên bản BOM, hãng nhôm, hệ nhôm, bộ phụ
     kiện, mẫu tính giá, ĐVT, mã KH, diễn giải, số lượng.
   - **Tham số sản phẩm / Biến đầu vào** và **Biến hệ thống** (khôi phục mặc
     định được).
   - **Kính theo vị trí**, **Màu sắc theo nhóm**, **Biến mở rộng**.
   - **Tính lại** (preview BOM, không ghi DB) hoặc **Chọn tham số & tính giá**
     (hộp thoại dùng chung `alumglass.quotation.ItemParamDialog` ở chế độ
     standalone — đủ kính theo vị trí, phụ kiện, biến phụ, Excel…).
   - Ba tab: **Chi tiết vật tư**, **Cấu trúc chi phí**, **Phân tích chi phí**.
   - Đổi tham số/cấu hình sau khi đã tính giá ⇒ sản phẩm chuyển trạng thái
     **Tham số đã đổi — cần tính lại** và **không được cộng vào tổng** / không
     cho tạo báo giá tới khi bấm **Tính lại**.
4. **Tổng hợp báo giá** + thanh tổng cuối trang: chỉ cộng sản phẩm đã tính giá;
   VAT tính trên tổng tiền hàng; dòng chưa tính / cần kiểm tra / cần tính lại
   được nêu riêng.
5. **Tạo báo giá**: tạo **Quotation nháp** qua
   `alumglass.api.pricing_center.create_quotation_from_rows` (gửi kèm liên hệ,
   công trình, địa chỉ, điều khoản, bảng giá, loại tiền, mô tả, mã SP khách,
   ảnh từng dòng). Ứng dụng **không tự Submit/Gửi duyệt** — nháp để người dùng
   kiểm tra rồi trình theo quy trình Quotation.

## Sáu báo cáo (nút «Báo cáo» trên đầu trang)

Bấm **Báo cáo** → chọn một mục → xem trước trong cửa sổ lớn → **In / Xuất PDF**
(trình duyệt in). Số liệu lấy từ kết quả tính giá thật trên từng dòng, nhân
theo số lượng; **không bịa** khoản mục nào không có dữ liệu.

| Báo cáo | Nội dung |
|---|---|
| **Bản in báo giá khách hàng** | Đầu ALUMGLASS / BÁO GIÁ, kính gửi, công trình, địa chỉ; bảng STT/Ảnh/Mã SP KH/Mã SP/Diễn giải/Kích thước/SL/ĐVT/Đơn giá/Thành tiền; cộng tiền hàng, VAT, tổng thanh toán; điều khoản/ghi chú; chữ ký. |
| **Tổng hợp chi tiết vật tư** | Gom theo nhóm nhôm / kính / phụ kiện / vật tư phụ; cộng nhóm, tổng cộng; danh sách sản phẩm dùng. |
| **Phân tích nhóm chi phí** | Pivot ngang theo sản phẩm: vật liệu, nhân công, máy (chỉ khi dữ liệu có), chi phí chung, lợi nhuận, tổng tiền. |
| **Tổng hợp nhôm (danh sách cắt)** | Mỗi dòng một thanh cắt cho một sản phẩm (không gom giữa các sản phẩm): dài mm, SL thanh, màu, kg/m, khối lượng, nơi cấp, vị trí lắp; thống kê dòng cắt / thanh / mét / kg. |
| **Tổng hợp kính (danh sách cắt)** | Rộng/cao, số tấm, màu kính, diện tích, đơn giá, thành tiền; thống kê dòng / tấm / m² / tiền. |
| **Tổng hợp phụ kiện & vật tư phụ** | Gom theo mã vật tư toàn báo giá: nhóm, ĐVT, tổng SL, đơn giá, thành tiền, nơi cấp, sản phẩm sử dụng. |

**Chặn khi số liệu chưa sẵn sàng:** nếu còn sản phẩm chưa tính giá, đang lỗi
hoặc đã đổi tham số chưa **Tính lại**, trang chặn mở báo cáo và nêu đúng số
dòng/tên sản phẩm cùng nút xử lý («Tính lại», «Chọn tham số & tính giá», «Xoá
sản phẩm»). Máy chủ cũng chỉ cộng dòng `priced` và không đổi tham số, nên tổng
trên màn = tổng bản in; dòng bị loại được cảnh báo đỏ thay vì cộng giá cũ/0đ.
Giá trị Select trong tham số (xuất xứ, bề mặt…) và màu hiển thị bằng nhãn tiếng
Việt; ô chọn màu dùng tên màu đại diện, thiếu tên hiện «Màu chưa đặt tên».
Bản in dùng khổ A4 dọc (báo giá khách) / A4 ngang (5 báo cáo), tự co chữ và bỏ
`min-width` khi in; modal in chờ ảnh tải xong trước khi mở hộp thoại in.

**API máy chủ:** `alumglass.api.pricing_reports.get_quote_report(report_type,
rows, quote_info)` trả `{title, html, warnings, can_print, bucket_labels}` cho
trang; 5 báo cáo + bản in cũng được gắn thành 6 **Print Format** của Quotation
(`render_quotation_print_html`, `render_quotation_report_html`) — xem
`docs/usage/bao-gia-print-format.vi.md`.

**API danh mục/cấu hình mới:** `alumglass.api.pricing_center.get_bom_catalog`,
`get_bom_config`, `get_quote_defaults`.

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
