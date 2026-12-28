---
title: "In báo giá & báo cáo vật tư AlumGlass (Print Format)"
contexts:
  - "print-format/Báo giá AlumGlass"
  - "print-format/Tổng hợp chi tiết vật tư AlumGlass"
  - "print-format/Phân tích nhóm chi phí AlumGlass"
  - "print-format/Tổng hợp nhôm AlumGlass"
  - "print-format/Tổng hợp kính AlumGlass"
  - "print-format/Tổng hợp phụ kiện AlumGlass"
tags: [sales-crm]
doc_type: print_format
---

# In báo giá & báo cáo vật tư AlumGlass

> Quy tắc "khi nào số được ghi vào báo giá", "in khi còn số chưa lưu thì hỏi gì":
> xem tệp chuẩn `docs/usage/tinh-gia-bao-gia.vi.md`.
>
> Trang **Tính giá & lập báo giá** (`/app/pricing-center`) có cùng 6 báo cáo
> xem trước / in / xuất PDF trực tiếp: xem `docs/usage/pricing-center-bao-cao.vi.md`.

## Sáu mẫu in cho Quotation

Từ đợt 2026-12-17, bộ in của AlumGlass gồm 6 Print Format (đều đọc **dữ liệu đã
tính và lưu** trên Quotation — **không tính lại giá**):

| Print Format | Dùng để in |
|---|---|
| **Báo giá AlumGlass** | Bản in báo giá gửi khách hàng: đầu trang ALUMGLASS / BÁO GIÁ, kính gửi, công trình, địa chỉ; bảng STT / Ảnh / Mã KH (trống thì hiện đúng Mã SP) / Mã SP / Diễn giải đầy đủ (tên sản phẩm + thông số kính/phụ kiện) / **Rộng (mm)** / **Cao (mm)** / SL / ĐVT / Đơn giá / Thành tiền; cột chữ căn trái, số–tiền–ngày căn phải; cộng tiền hàng, thuế VAT, tổng thanh toán; điều khoản, ghi chú, chữ ký. |
| **Tổng hợp chi tiết vật tư AlumGlass** | Vật tư toàn báo giá **gom theo mã vật tư** (không phân biệt sản phẩm), nhóm theo nhôm / kính / phụ kiện / vật tư phụ; cột **Rộng (mm) / Cao (mm) / Dày (mm)** (nhôm: chiều dài ở Rộng, độ dày ở Dày; kính: Rộng × Cao, không điền Dày), **Tổng SL → Tổng Dài** (nhôm/VTP dạng dài = Rộng × Tổng SL / 1000, **tính bằng mét (m)**; kính/tấm 2D để «—», ⛔ không có Tổng Dài), **KL** (số thuần, không kèm đơn vị: nhôm/VTP dạng dài = Tổng Dài (m) × Trọng lượng (kg/m); kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện/VTP đếm số lượng = Tổng SL), **ĐVT**, **Màu sắc**, **Nơi cấp**, **Vị trí lắp đặt**, **Góc cắt**; cộng nhóm và tổng cộng. |
| **Phân tích nhóm chi phí AlumGlass** | Hai phần theo thứ tự: **Chi tiết theo nhóm chi phí** ở trên (vật liệu, nhân công, máy, chi phí chung, lợi nhuận, tổng tiền), **Cấu trúc chi phí đầy đủ (theo mẫu tính giá)** ở dưới (vật liệu nhôm/kính/phụ kiện/VTP, nhân công SX/LĐ, overhead, giá thành, lợi nhuận, VAT, giá bán); **thêm cột Màu sắc**; nhãn lấy từ AL Cost Bucket / cost template, không phơi mã kỹ thuật. |
| **Tổng hợp nhôm AlumGlass** | Danh sách cắt 1D: mỗi dòng là một thanh cần cắt cho một sản phẩm (không gom giữa các sản phẩm) kèm màu, **góc cắt**, kg/m, khối lượng, nơi cấp, vị trí lắp. |
| **Ghi chú chung** | **Nơi cấp** hiển thị nhãn đọc được ở mọi báo cáo/bản in/Excel: `CT` → **Công ty**, `NM` → **Nhà máy**; giá trị khác giữ nguyên nguyên văn. **Tổng Dài** chỉ dành cho vật tư dạng dài, **tính bằng mét (m)** = Rộng × Tổng SL / 1000 (nhôm/VTP dạng dài); kính/tấm 2D để «—». **KL**: nhôm/VTP dạng dài = Tổng Dài (m) × Trọng lượng (kg/m); kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện/VTP đếm số lượng = Tổng SL; giá trị 0/trống hiển thị «—». |
| **Tổng hợp kính AlumGlass** | Danh sách cắt kính: rộng/cao, số tấm, màu kính, diện tích, đơn giá, thành tiền. |
| **Tổng hợp phụ kiện AlumGlass** | Phụ kiện & vật tư phụ gom theo mã vật tư trên toàn báo giá, kèm danh sách sản phẩm sử dụng. |

## Cách dùng

1. Mở **Quotation** đã có dòng hàng tính giá.
2. **Lưu** báo giá (nếu vừa tính lại giá mà chưa lưu).
3. Bấm **Menu → Print** → chọn một trong 6 mẫu trên.
4. Kiểm tra số liệu rồi in / xuất PDF.

Khi in từ **form báo giá** mà còn số vừa tính chưa lưu, hệ thống mở hộp thoại
**Lưu rồi in** / **Huỷ** — để bản in chắc chắn khớp số trên màn hình.

## Dữ liệu nguồn

Cả 6 mẫu dùng chung bộ dựng HTML ở `alumglass/api/pricing_reports.py`, đọc lại
chứng từ đã lưu:

| Hiển thị trên bản in | Lấy từ |
|---|---|
| Khách hàng, người liên hệ, công trình, địa chỉ, ghi chú, điều khoản | các trường của Quotation (`contact_display`, `address_display`, `project`, `terms`…) |
| Bảng sản phẩm, đơn giá, thành tiền, VAT | Quotation Item (`rate`, `amount`, `qty`, `uom`, `description`, `customer_item_code`, `image`) + `total` / `total_taxes_and_charges` / `grand_total` của Quotation |
| Vật tư, nhôm, kính, phụ kiện, nhóm chi phí | `al_bom_result` (JSON kết quả tính đã chốt) và `al_bom_vars` trên từng dòng hàng |

## Lưu ý

- Dòng hàng **chưa tính giá** không có `al_bom_result` nên các báo cáo vật tư/
  nhôm/kính/phụ kiện sẽ báo chưa có dữ liệu cho dòng đó — hãy tính giá trước khi in.
- BOM lớn tính trong nền: đợi kết quả về dòng rồi mới in.
- **Giới hạn:** hộp thoại hỏi lưu chỉ có khi in **từ form báo giá**. In từ danh
  sách, in hàng loạt, hoặc mở link in trực tiếp **chưa có** lớp hỏi này — hãy
  `Lưu` trước.
- Template Jinja chỉ gọi hàm máy chủ (`frappe.call`) để dựng HTML; **không dùng
  CSS `zoom`** — tương thích **wkhtmltopdf** lẫn browser preview. Nếu gặp lệch
  font/size trên wkhtmltopdf → xem trước qua browser preview.
- Bộ Print Format được tạo/cập nhật tự động bởi `alumglass/setup/print_format.py`
  (hooks `_after_install` / `_after_migrate` đã gọi sẵn) — không cần sửa
  `hooks.py`; chạy `bench migrate` sau khi cập nhật mã.
