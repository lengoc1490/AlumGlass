# Hướng dẫn AL Rule · AL Formula Field · AL Variable Library

> **Phạm vi:** ba nhóm màn cấu hình công thức và biến của AlumGlass:
> `AL Rule` (quy tắc tra cứu), `AL Formula Field` (đăng ký ô dữ liệu có khung soạn công thức),
> `AL Variable Library` (thư viện biến dùng trong công thức).
> **Cập nhật:** 2026-12-21.

Tài liệu gồm hai phần: **Hướng dẫn sử dụng** (gọi các ô theo nhãn hiển thị trên màn hình) và
**Dành cho quản trị kỹ thuật** (tên ô trong cơ sở dữ liệu và chi tiết kỹ thuật).

---

## PHẦN I — HƯỚNG DẪN SỬ DỤNG

## 1. AL Rule — quy tắc tra cứu dùng trong công thức

### 1.1 Mục đích

`AL Rule` gom mọi "bảng tra" của nghiệp vụ vào **một** chỗ: thay vì viết điều kiện rẽ nhánh
trong công thức, quản trị khai một quy tắc có mã rồi dùng quy tắc đó trong công thức hoặc chọn
ở dòng BOM.

Ví dụ thực tế:

- Kính dày 0–8 mm dùng nẹp A, 8–10 mm dùng nẹp B, 10 mm trở lên dùng nẹp C ⇒ một quy tắc
  **Tra theo dải**, kết quả là **Mã vật tư**.
- Loại kính LOWE dùng keo K-LOWE, CLEAR dùng keo K-CLEAR ⇒ một quy tắc **Tra theo bảng**.
- Mọi trường hợp luôn cần 4 bản lề/cánh ⇒ một quy tắc **Hằng số**.

Quy tắc có thể trả **Số** (dùng tiếp trong công thức tính) hoặc **Mã vật tư** (dùng để chọn mã
hàng cho dòng BOM/báo giá).

### 1.2 Ý nghĩa từng ô + ví dụ

| Ô trên màn hình | Ý nghĩa | Ví dụ |
| --- | --- | --- |
| **Mã quy tắc** | Mã kỹ thuật duy nhất, công thức dùng đúng mã này để tra quy tắc. Đổi mã sẽ làm công thức đang trỏ tới mã cũ không tra được. | `RULE-NEP-THEO-DAY-KINH` |
| **Tên quy tắc** | Tên nghiệp vụ người dùng đọc được khi chọn quy tắc. | `Chọn nẹp theo độ dày kính` |
| **Mô tả nghiệp vụ** | Một câu nói quy tắc làm gì; hiện dưới tiêu đề form và trong hộp giải thích giá. Để trống vẫn chạy. | `Kính 8 mm dùng nẹp A, kính 10 mm dùng nẹp B` |
| **Kiểu quy tắc** | Cách trả kết quả: Hằng số · Tra theo dải số liền nhau · Tra theo bảng giá trị khoá. | `Tra theo dải`: 0–8 → nẹp A; 8–10 → nẹp B |
| **Loại kết quả** | Số = trả số để tính tiếp; Mã vật tư = trả mã hàng để chọn hàng. Hằng số chỉ dùng với Số. | `Mã vật tư` cho quy tắc chọn nẹp |
| **Giá trị cố định** | Số luôn trả về khi **Kiểu quy tắc** = Hằng số và **Loại kết quả** = Số. | `4` (luôn 4 bản lề/cánh) |
| **Tra theo** | Biến quy tắc đọc để tra — chọn từ **Thư viện biến**. Đọc được mọi biến đang bật, kể cả biến mới trỏ tới field tuỳ chỉnh của dòng/bảng nguồn bất kỳ (xem §1.2.1). | `Độ dày kính` |
| **Công thức dữ liệu tra** | Tuỳ chọn thay cho một biến đơn: biểu thức an toàn trên field/biến của dòng/BOM, ví dụ `float(width) / 1000 + float(height) / 1000`. Có khai thì quy tắc dùng biểu thức này. | `float(width) / 1000` |
| **Phạm vi dữ liệu tra** | Máy tự suy từ nhóm của biến: dữ liệu của từng dòng BOM hoặc dữ liệu của cả lượt tính. Ẩn trên form, không sửa tay. | tự điền khi chọn `Độ dày kính` |
| **Tên dữ liệu đem tra** | Nhãn người đọc cho dữ liệu đem tra, dùng ở tiêu đề cột bảng điều kiện và câu thử tra. Để trống thì tự lấy nhãn của biến. | `Độ dày kính` |
| **Đơn vị** | Đơn vị chỉ để hiển thị. | `mm` |
| **Kết quả trả về** | Nhãn cột kết quả của bảng điều kiện. | `Mã nẹp` |
| **Vùng giải thích** | Vùng do form tự vẽ (câu "Quy tắc này tra theo…", số điều kiện, khoảng trống/chồng lấn, khoá lặp). Không nhập tay. | tự động theo bảng điều kiện |
| **Bảng ngưỡng** | Với Tra theo dải: mỗi dòng là dải **Từ** (tính vào dải) – **Đến** (không tính vào dải; bỏ trống ở dòng cuối = trở lên) → kết quả. Các dải phải liền nhau, không chồng lấn. | `0–8 mm → nẹp A`; `8–10 mm → nẹp B`; `10 mm trở lên → nẹp C` |
| **Bảng tra** | Với Tra theo bảng: mỗi dòng có thể là cặp khoá cũ (`Giá trị` → kết quả) hoặc điều kiện tổng quát: chọn **Trường điều kiện**, **Phép so sánh**, giá trị (và `Đến (giá trị)` cho khoảng), hoặc **Biểu thức điều kiện** an toàn. Nhiều điều kiện trong cùng dòng là VÀ; dòng đầu tiên khớp thắng. | `Màu kính chứa lowe → K-LOWE`; `qty >= 2 và width between 1000–2000 → NẸP-8` |
| **Đang dùng?** | Tắt thì mọi nơi đang dùng quy tắc ngừng tra được. Chỉ tắt khi đã chuyển hết chỗ dùng. | bỏ tích để tạm ngưng quy tắc |

### 1.2.1 Tra theo và điều kiện tổng quát — không danh sách cứng

- **Biến theo dòng**: metadata trong **Thư viện biến** quyết định nguồn đọc — `Bảng dữ liệu nguồn`
  + `Trường nguồn` (có thể là field tuỳ chỉnh) + `Trường liên kết nguồn` (để trống thì tự dò field
  Link trên dòng BOM/AL BOM). Thêm biến mới cho field/doctype mới chỉ cần thêm dòng Thư viện biến,
  không sửa mã. Tên cũ như `glass_thick` vẫn chạy nếu Thư viện biến khai nó trỏ cùng nguồn
  `AL Glass Master` / `total_thick_mm` như biến chuẩn.
- **Phân biệt thiếu nguồn với số 0**: nguồn chưa sẵn sàng (ví dụ dòng kính chưa chọn kính) hoặc
  field không tồn tại ⇒ báo "không có dữ liệu"; field có giá trị `0` hoặc rỗng hợp lệ ⇒ vẫn tính là
  có dữ liệu. Không còn danh sách field kính/field chuẩn cứng trong đường resolve.
- **Trường điều kiện bảng tra**: đọc field/biến bất kỳ trong ngữ cảnh dòng, gồm cả field tuỳ chỉnh.
  Các **Phép so sánh** hỗ trợ: bằng (`=`), khác (`!=`), lớn hơn (`>`), lớn hơn hoặc bằng (`>=`),
  nhỏ hơn (`<`), nhỏ hơn hoặc bằng (`<=`), trong khoảng (`between`), chứa (`contains`), không chứa
  (`not_contains`), bắt đầu bằng (`starts_with`), kết thúc bằng (`ends_with`), rỗng (`is_empty`),
  không rỗng (`is_not_empty`), thuộc danh sách (`in`), không thuộc danh sách (`not_in`). Giá trị lưu
  tiếng Anh, nhãn hiển thị tiếng Việt; so sánh số/chuỗi/ngày/bool an toàn theo kiểu dữ liệu.
- **Biểu thức điều kiện / công thức dữ liệu tra**: chạy bằng bộ đánh giá an toàn của Formula Builder
  (không `eval` thô), cho phép các hàm `abs`, `min`, `max`, `round`, `len`, `str`, `float`, `int`,
  `lower`, `upper`, `contains`, `not_contains`, `starts_with`, `ends_with`, `is_empty`,
  `is_not_empty`. Biểu thức nguy hiểm bị chặn ngay khi Lưu quy tắc.
- **Bảng ngưỡng**: ngoài mốc số `Từ` / `Đến` còn có **Từ (chữ/ngày)** / **Đến (chữ/ngày)** để so
  ngày (`YYYY-MM-DD`, `DD/MM/YYYY`) hoặc chuỗi; dải vẫn nửa mở `[Từ, Đến)`, dòng cuối bỏ trống
  `Đến` = trở lên, dữ liệu số cũ giữ nguyên tương thích.

### 1.3 Dùng trong công thức

- Dùng **Mã quy tắc** trong công thức để tra quy tắc theo một giá trị đem tra.
- Giá trị đem tra có thể là một biến hoặc một biểu thức; quy tắc dùng **Tên dữ liệu đem tra** để
  giải thích và cảnh báo khi thiếu giá trị.
- Khi quy tắc là Tra theo dải hoặc Tra theo bảng và **Loại kết quả** = Số, kết quả dùng tiếp trong
  phép tính bình thường.
- Nút **Thử tra** trên form cho nhập một giá trị và xem dòng khớp + kết quả, thấy ngay dải đang
  trống hoặc khoá bị gõ sai — không cần tính cả báo giá. Với quy tắc khai **Công thức dữ liệu tra**,
  ô nhập là giá trị **giả định sau công thức**; muốn thử bằng dữ liệu dòng thật, bấm **Thử tra** trên
  dòng BOM đã chọn dòng nguồn.

### 1.4 Dùng để chọn mã hàng BOM

- Đặt **Loại kết quả** = **Mã vật tư**. Trên bảng ngưỡng/bảng tra, cột kết quả là mã vật tư; cột
  số bị ẩn và phải để trống.
- Trên dòng BOM chọn quy tắc ở ô **Quy tắc chọn mã**; ô đó chỉ mời quy tắc đang bật có **Loại
  kết quả** = **Mã vật tư**. Hệ thống tra theo giá trị dữ liệu dòng (ví dụ độ dày kính) rồi lấy mã
  vật tư trả về cho dòng hàng.
- Không dùng Hằng số với Mã vật tư — chọn mã phải theo dải hoặc bảng.

### 1.5 Quy trình tạo một quy tắc

1. Mở `AL Rule` → **Mới**.
2. Nhập **Mã quy tắc** (không dấu, viết hoa, nêu rõ mục đích), **Tên quy tắc**, **Mô tả nghiệp vụ**.
3. Chọn **Kiểu quy tắc** và **Loại kết quả**.
   - Hằng số + Số: nhập **Giá trị cố định**.
   - Tra theo dải hoặc Tra theo bảng: chọn **Tra theo** (biến từ thư viện), kiểm tra **Tên dữ liệu
     đem tra** / **Đơn vị** / **Kết quả trả về** hiển thị đúng.
4. Nhập **Bảng ngưỡng** hoặc **Bảng tra** (nút thêm nhanh ngay trên lưới; dải ngưỡng khai liền
   nhau; với kết quả Mã vật tư thì chọn mã hàng).
5. Lưu → bấm **Thử tra**, nhập vài giá trị thật (ví dụ 8, 10, 12) để xem kết quả và cảnh báo.
6. Dùng mã quy tắc trong công thức hoặc chọn quy tắc ở dòng BOM.

### 1.6 Ghi chú phiên bản

Trường **Phiên bản hiện tại** cũ đã bỏ vì chưa có mã nào tạo phiên bản quy tắc mới nên ô này luôn
trống. Màn `AL Rule Version` vẫn được giữ làm chỗ chờ cho phiên bản thật ở chặng sau.

---

## 2. AL Formula Field — khai báo ô dữ liệu có khung soạn công thức

### 2.1 Mục đích

`AL Formula Field` là sổ đăng ký: ô dữ liệu nào trên bảng dữ liệu/bảng con được gắn khung soạn
công thức và gợi ý biến, và dùng tuỳ chọn khung soạn nào. Thêm ô công thức mới = thêm một bản ghi,
**không sửa mã**. Hệ thống cũng đọc sổ này để biết ô nào cần đánh giá công thức trên dòng BOM.

### 2.2 Ý nghĩa từng ô

| Ô trên màn hình | Ý nghĩa | Ví dụ |
| --- | --- | --- |
| **Bảng dữ liệu** | Bảng dữ liệu chứa ô công thức. | `AL BOM` |
| **Bảng con** | Tên bảng con nếu ô công thức nằm trên dòng bảng con; để trống nếu ô nằm trên chính bảng dữ liệu. | để trống cho `AL Alert Config` |
| **Tên ô dữ liệu** | Ô chọn, danh sách nạp động theo bảng dữ liệu/bảng con — **không gõ tay**. Chỉ mời các ô chứa được chuỗi công thức. | `width`, `calc_formula` |
| **Tuỳ chọn khung soạn công thức** | Bảng đầy đủ các tuỳ chọn của khung soạn; tích **Bật?** cho tuỳ chọn muốn dùng, nhập **Giá trị** nếu tuỳ chọn có tham số. | bật `Chiều cao khung công thức` = `70px` |
| **Thứ tự** | Thứ tự ô công thức (số nhỏ trước). Hệ thống lấy danh sách ô theo thứ tự này nên giữ thứ tự ổn định. | rộng = 10, cao = 20, số lượng = 30 |
| **Đang dùng** | Tắt thì ô không còn khung soạn công thức/gợi ý biến và hệ thống không coi là ô công thức. | bỏ tích để tạm tắt |

### 2.3 Bảng tuỳ chọn khung soạn công thức

Khi mở bản ghi mới (hoặc bản ghi chưa có dòng tuỳ chọn), hệ thống **tự nạp đủ danh mục tuỳ chọn**
vào bảng. Mỗi dòng có các cột **Tên tuỳ chọn**, **Giải thích**, **Bật?**, **Giá trị** — người cấu
hình không phải chọn mã tuỳ chọn. Tích **Bật?** cho tuỳ chọn muốn dùng; tuỳ chọn có tham số thì
nhập thêm **Giá trị**. Tuỳ chọn không tích sẽ dùng mặc định của công cụ công thức. Nếu bấm **Thêm
dòng**, hệ thống gán tuỳ chọn kế tiếp chưa có trong bảng.

| Tuỳ chọn | Bật khi nào | Giá trị / ví dụ |
| --- | --- | --- |
| **Chiều cao khung công thức** | Ô cần cao/thấp hơn mặc định. | `70px` cho dòng bảng con; `100px` cho ô trên chính bảng dữ liệu |
| **Hiện thanh công cụ** | Người dùng hay chép công thức. | bật (Có/Không) |
| **Hiện thanh xem kết quả** | Muốn thấy nút Chạy và kết quả ngay dưới ô. | bật (Có/Không) |
| **Mở bảng nổi khi bấm vào ô** | Bảng con nhiều dòng, ô công thức nhỏ. | bật (Có/Không) |
| **Chiều rộng bảng nổi** | Đi cùng tuỳ chọn bảng nổi. | `480px` |
| **Chiều cao bảng nổi** | Đi cùng tuỳ chọn bảng nổi. | `160px` |
| **Tự xuống dòng** | Công thức dài, không muốn cuộn ngang. | bật (Có/Không) |
| **Hiện số dòng** | Công thức nhiều dòng cần đối chiếu dòng. | bật (Có/Không) |

Ngôn ngữ tô màu cú pháp luôn dùng mặc định của AlumGlass nên không còn dòng
tùy chọn cho người dùng sửa (bản ghi cũ còn dòng **Ngôn ngữ công thức** vẫn
giữ nguyên và đọc đúng). Nếu nạp danh mục tuỳ chọn bị lỗi mạng, form hiện hộp
báo cam kèm nút **Thử lại**; khi bảng còn rỗng vì lỗi nạp, hệ thống chặn Lưu
để tránh lưu bản ghi thiếu cấu hình.

### 2.4 Luồng chọn Tên ô dữ liệu

1. Chọn **Bảng dữ liệu** (và **Bảng con** nếu có).
2. Form nạp lại danh sách **Tên ô dữ liệu** hợp lệ của đúng bảng dữ liệu/bảng con.
3. Nếu giá trị đang có không còn trong danh sách (đổi bảng dữ liệu/bảng con) thì giá trị được xoá
   kèm thông báo để chọn lại.
4. Khi Lưu, máy chủ kiểm lại bằng cùng danh sách: chọn ô không tồn tại hoặc không chứa được công
   thức sẽ bị chặn với câu hướng dẫn chọn từ danh sách. Nếu bộ **Bảng dữ liệu / Bảng con / Tên ô
   dữ liệu** trùng với dòng đã có, hệ thống báo ngay để sửa hoặc xoá dòng cũ.

---

## 3. AL Variable Library — thư viện biến tập trung

### 3.1 Mục đích

Mỗi biến dùng trong công thức được khai **một lần** ở `AL Variable Library`: tên, nhãn, kiểu, giá
trị mặc định, nguồn lấy giá trị (nếu là biến hệ thống), và lựa chọn (nếu kiểu Danh sách chọn). Mọi
nơi (hộp Tham số BOM, gợi ý công thức, kiểm công thức, engine) đọc lại từ đây — không khai trùng ở
nhiều nơi.

### 3.2 Ý nghĩa từng ô + ví dụ

| Ô trên màn hình | Ý nghĩa | Ví dụ |
| --- | --- | --- |
| **Tên biến** | Tên trong công thức, không dấu/không khoảng trắng, không trùng. | `W_mm`, `n_panel`, `aluminum_color` |
| **Nhãn hiển thị** | Tên người dùng đọc được ở bảng tham số, gợi ý và thông báo lỗi. | `Chiều rộng (mm)` |
| **Kiểu dữ liệu** | Số lẻ, Số nguyên, Chữ, Danh sách chọn, Liên kết, Có/Không, Tiền tệ, Phần trăm. Phần trăm: giá trị > 1 tự chia 100 khi dùng trong công thức. | `Danh sách chọn` cho màu/xuất xứ |
| **Biến hệ thống?** | Máy tự lấy giá trị từ nguồn (**Bảng dữ liệu nguồn** / **Trường nguồn**), hoặc dùng **Giá trị mặc định** khi để trống nguồn. Trong hộp Tham số BOM, biến hệ thống hiện ở khu vực riêng **Biến hệ thống (tự động)** — thường để máy tự điền, chỉ sửa ở đó khi thật cần. Bỏ tích cho biến người dùng khai hoặc người dùng nhập. | tích cho `NC_SX_PCT` lấy từ `AL Product Type`; riêng biến theo hệ nhôm như `OFFSET_FRAME` khai giá trị ở bảng **Biến hệ thống** của hệ nhôm |
| **Dùng ở** | Toàn đơn = biến chung của cả báo giá; Từng dòng = hệ thống tự điền riêng cho mỗi dòng BOM; Người dùng nhập = người lập báo giá nhập trong hộp Tham số BOM. Máy tự suy cờ người-dùng-nhập và nhóm hiển thị bên dưới. | `W_mm` → Người dùng nhập; `unit_price` → Từng dòng; `VAT_RATE` → Toàn đơn |
| **Nhóm hiển thị** | Chỉ gom nhóm khi hiển thị gợi ý biến — không ảnh hưởng tính toán. Để trống thì máy tự xếp theo **Dùng ở**. Riêng nhóm `Row Literals` là nhóm kỹ thuật do máy đặt cho biến Từng dòng. Có thể gõ nhóm mới, không còn danh sách cố định. | `Kích thước`, `Cấu hình`, `Màu sắc` |
| **Người dùng nhập** | Ẩn; tự suy từ **Dùng ở** = Người dùng nhập. Dùng cho gợi ý/phân loại. | tự tích cho `H_mm` |
| **Thứ tự** | Thứ tự trong gợi ý/danh sách (số nhỏ trước). Không ảnh hưởng kết quả tính. | `W_mm=10`, `H_mm=20` |
| **Đang dùng** | Tắt thì không gợi ý và không coi là biến hợp lệ khi kiểm công thức; không đổi giá trị hệ thống đang dùng cho BOM đã cấu hình. | tắt biến chưa dùng thay vì xoá |
| **Bảng dữ liệu liên kết** | Với kiểu Liên kết: bảng dữ liệu đích để người dùng chọn bản ghi. | `AL Glass Master` |
| **Danh sách lựa chọn** | Ô chỉ đọc, **tự đồng bộ** từ bảng **Lựa chọn** khi Lưu. Giữ để tương thích các nơi đang đọc danh sách giá trị. | `IMPORT\nDOMESTIC` |
| **Lựa chọn** | Bảng con để thêm/xoá/sửa lựa chọn cho kiểu Danh sách chọn; mỗi dòng chỉ khai **Giá trị lựa chọn** và **Thứ tự**. Khi Lưu, máy đồng bộ sang ô **Danh sách lựa chọn**. Thứ tự dòng (hoặc **Thứ tự**) là thứ tự hiển thị khi dùng biến. | dòng `IMPORT`, dòng `DOMESTIC` |
| **Bảng dữ liệu nguồn** | Nguồn lấy giá trị cho biến hệ thống hoặc biến theo dòng. | `AL Profile System`, `AL Glass Master` |
| **Trường nguồn** | Tên ô trên bảng dữ liệu nguồn lấy giá trị. Bắt buộc khi đã chọn Bảng dữ liệu nguồn cho biến hệ thống — trừ biến lấy theo từng hệ nhôm (`OFFSET_*`): khai giá trị ở bảng **Biến hệ thống** của hệ nhôm và để trống ô này. | tên ô lấy giá trị trên bảng nguồn |
| **Trường liên kết nguồn** | Tuỳ chọn: tên ô liên kết trên bảng dữ liệu đang dùng để tìm bản ghi nguồn. Để trống thì hệ thống tự dò ô liên kết đầu tiên trỏ tới bảng dữ liệu nguồn (có thể chọn sai khi có nhiều ô cùng trỏ một nơi). | để trống nếu không cần chỉ định |
| **Giá trị mặc định** | Giá trị dùng khi không có nguồn/người dùng không nhập; có thể ghi đè trong từng bộ biến. Ô tự đổi kiểu theo **Kiểu dữ liệu**. | `W_mm = 2400` |
| **Mô tả** | Câu giải thích biến dùng làm gì, hiện trong gợi ý/danh sách. | `Chiều rộng cửa (mm)` |

### 3.3 Luồng lựa chọn cho kiểu Danh sách chọn (không gõ tay)

1. Chọn **Kiểu dữ liệu** = **Danh sách chọn** ⇒ bảng **Lựa chọn** hiện ra ngay dưới ô Danh sách
   lựa chọn.
2. Nhấn **Thêm dòng** để thêm lựa chọn, nhập **Giá trị lựa chọn** và **Thứ tự** (để trống = theo
   thứ tự dòng). Giá trị lựa chọn là giá trị thật lưu vào biến và dùng trong tính toán; bảng không
   có ô nhãn hiển thị riêng.
3. Bấm Lưu: máy chủ kiểm không trống/không trùng, chuẩn hoá thứ tự (10, 20, 30…), rồi ghi **Danh
   sách lựa chọn** = các giá trị nối bằng xuống dòng **đúng thứ tự khai báo**.
4. Khi dùng biến (hộp Tham số BOM, dòng biến trong bộ biến, hộp thoại báo giá): danh sách lựa chọn
   được đọc theo đúng thứ tự đó; ô giá trị hiện danh sách chọn (có thêm lựa chọn rỗng đầu danh
   sách nếu biến không bắt buộc).
5. Dữ liệu cũ có danh sách lựa chọn dạng chữ nhưng chưa có dòng trong bảng **Lựa chọn**: mở form
   rồi Lưu sẽ tự chuyển thành dòng; bản cập nhật cũng có bước chuyển dữ liệu tự động.

Lưu ý: giá trị lưu vào biến là **Giá trị lựa chọn**. Nếu đổi giá trị sau khi đã dùng, kiểm tra lại
công thức/giá trị mặc định đang trỏ tới giá trị cũ.

### 3.4 Nguồn biến tập trung nằm ở đâu?

Có ba nhóm màn là nguồn sự thật, phân vai rõ:

| Màn | Vai trò | Ghi chú |
| --- | --- | --- |
| **Thư viện biến** (`AL Variable Library`) | Định nghĩa **mọi** biến: tên, nhãn, kiểu, lựa chọn, nguồn, giá trị mặc định. | Một tên biến chỉ khai một lần. Biến hệ thống cũng nằm ở đây: lấy giá trị từ Bảng dữ liệu nguồn + Trường nguồn, hoặc từ bảng **Biến hệ thống** của hệ nhôm. |
| **Bộ biến** (`AL Variable Set` + dòng bộ biến) | Gán **bộ biến** cho một sản phẩm/BOM Set và ghi đè giá trị mặc định/bắt buộc nhập cho riêng bộ đó. | Dòng con chọn biến từ Thư viện biến (không định nghĩa lại tên/kiểu). |
| **Biến hệ thống của hệ nhôm** (bảng con trên `AL Profile System`) | Giá trị cụ thể của biến hệ thống theo từng hệ nhôm (ví dụ khe hở khung-cánh). | Dòng con chọn tên biến từ Thư viện biến (`OFFSET_FRAME`, `OFFSET_GLASS`, `OFFSET_FIXED`, `OFFSET_DO_NGANG`…); giá trị dòng con thắng giá trị thư viện/nguồn, chỉ sau giá trị người dùng nhập. |

Bốn biến theo hệ nhôm `OFFSET_*` không còn là bốn cột cứng trên màn Hệ nhôm — giá trị nằm ở bảng
**Biến hệ thống**; dòng biến trong **Thư viện biến** tương ứng chọn **Bảng dữ liệu nguồn** = `AL
Profile System` và để trống **Trường nguồn**.

Riêng ba tỷ lệ của loại sản phẩm, **`AL Product Type` là nguồn duy nhất**: `NC_SX_PCT` ← **NC SX
(%)**, `NC_LD_PCT` ← **NC LĐ (%)**, `PROFIT_MARGIN` ← **Tỷ lệ lợi nhuận (%)**. Dòng biến tương ứng
trong **Thư viện biến** giữ **Bảng dữ liệu nguồn** + **Trường nguồn** nhưng để trống **Giá trị mặc
định** — đổi tỷ lệ thì sửa ở **Loại sản phẩm**, không sửa hai nơi.

Tóm lại: **định nghĩa biến = Thư viện biến**; **giá trị theo sản phẩm = Bộ biến**; **giá trị hệ
nhôm = bảng Biến hệ thống của hệ nhôm**; **tỷ lệ loại sản phẩm = Loại sản phẩm**.

---

## PHẦN II — DÀNH CHO QUẢN TRỊ KỸ THUẬT

### A. AL Rule — tên ô và chi tiết kỹ thuật

- Các trường chính (nhãn trên form → tên trường): Mã quy tắc → `rule_code`; Tên quy tắc →
  `rule_name`; Mô tả nghiệp vụ → `rule_description`; Kiểu quy tắc → `rule_type`
  (`CONSTANT`/`THRESHOLD`/`LOOKUP`); Loại kết quả → `result_type` (`NUMBER`/`ITEM`); Giá trị cố
  định → `constant_value`; Tra theo → `input_variable`; Phạm vi dữ liệu tra → `input_scope`
  (`ROW`/`GLOBAL`); Tên dữ liệu đem tra → `input_label`; Đơn vị → `input_unit`; Kết quả trả về →
  `output_label`; Vùng giải thích → `input_help_html`; Bảng ngưỡng → `threshold_rows`; Bảng tra →
  `lookup_rows`; Đang dùng? → `is_active`.
- Form đổi nhãn hiển thị của hai ô Select sang tiếng Việt bằng `options` dạng `{value, label}`
  (giá trị lưu DB giữ nguyên enum); danh sách dùng `al_rule_list.js` + `rule_helper.js` để hiển thị
  cùng nhãn. Hai trường `rule_type`, `result_type` đã bỏ khỏi bộ lọc nhanh (`in_standard_filter`)
  để bộ lọc bên trái không phơi mã enum thô.
- `input_scope` tự suy từ nhóm của biến: nhóm `Row Literals` ⇒ `ROW`, còn lại ⇒ `GLOBAL`.
- Công thức gọi quy tắc bằng `lookup_rule('MÃ_QUY_TẮC', giá_trị)`. Tham số thứ 1 là đúng
  `rule_code`; tham số thứ 2 là biến/biểu thức đem tra.
- Với `result_type = ITEM`, cột kết quả trên hai bảng con là `result_item` (Link tới `Item`); cột
  số `result_value` bị ẩn và phải để trống. Không dùng `CONSTANT` với `ITEM`.
- Trường `current_version` cũ đã bỏ (chưa có mã nào tạo bản ghi `AL Rule Version`). DocType
  `AL Rule Version` vẫn được giữ làm chỗ chờ cho versioning thật (patch migrate lịch sử và workflow
  còn tham chiếu tới nó).
- Trên dòng BOM, ô `item_rule` có bộ lọc `get_query` chỉ mời `AL Rule` có `result_type = "ITEM"`
  và `is_active = 1` (đặt trong `public/js/al_bom_item.js`).

### B. AL Formula Field — tên ô và chi tiết kỹ thuật

- Tên trường: Bảng dữ liệu → `target_doctype` (cột DB là `target_doctype` vì `doctype` là từ khoá
  dành riêng của Frappe); Bảng con → `child_table`; Tên ô dữ liệu → `fieldname`; Tuỳ chọn khung
  soạn công thức → `editor_widgets` (bảng con `AL Formula Field Widget`); Thứ tự → `sort_order`;
  Đang dùng → `is_active`.
- `id_field` đã bỏ khỏi `AL Formula Field`: hệ thống dùng mặc định `slug` cho khoá dòng của bảng
  con (formula builder tự fallback `custom_slug` / `slug` / `line_ref` khi đọc). `editor_opts` JSON
  cũ đã được patch `v28_16.migrate_formula_field_widgets` chuyển sang bảng widget; patch
  `v28_16.sync_formula_widget_descriptions` đồng bộ lại mô tả widget trên site đã chạy.
- Bảng widget là các tuỳ chọn **thực sự được Formula Builder đọc** khi gắn editor vào field
  (`patchField` / `initGridField`):

| Widget (`widget`) | Ý nghĩa / giá trị |
| --- | --- |
| `language` | Ngôn ngữ tô màu cú pháp. **Không còn trong bảng người dùng sửa** — hệ thống luôn dùng mặc định `formula-builder` khi dựng `editor_opts`; bản ghi cũ còn dòng `language` vẫn được đọc/validate và giá trị riêng (vd `python`) được giữ nguyên. |
| `height` | Chiều cao khung, vd `70px` cho dòng bảng con, `100px` cho field cấp cha. |
| `show_toolbar` | Hiện thanh công cụ nhỏ (nút chép công thức). |
| `show_preview` | Hiện thanh xem kết quả (nút Chạy + kết quả). |
| `float_popup` | Mở khung soạn nổi khi bấm vào ô trên bảng con. |
| `float_width`, `float_height` | Kích thước khung soạn nổi (`480px`, `160px`). |
| `word_wrap` | Công thức dài tự xuống dòng. |
| `line_numbers` | Hiện số dòng bên trái (đồng thời bật gấp khối). |

- Các tuỳ chọn `show_sidebar`, `show_panel`, `read_only` thuộc hộp thoại toàn màn hình (không đi qua
  đường gắn editor vào field) nên không có trong bảng này.
- Ví dụ giá trị nhập ở ô **Bảng con**: `items` (tên field bảng con trên `AL BOM`); ô nằm trên chính doctype thì để trống (vd `AL Alert Config`).
- Form gọi API `get_formula_field_options(target_doctype, child_table)` để nạp danh sách
  `fieldname` hợp lệ từ metadata của đúng doctype/bảng con; server kiểm lại bằng cùng danh sách
  khi Lưu. Chọn sai bảng con/doctype ⇒ câu lỗi tiếng Việt rõ, client hiện thông báo và để danh
  sách rỗng. Trùng bộ ba `(target_doctype, child_table, fieldname)` ⇒ controller chặn lưu, báo
  bằng nhãn người đọc (không phơi docname băm hay tên ô kỹ thuật).
- Danh mục widget nằm một bản ở `alumglass/api/formula_registry.py` (`FORMULA_WIDGETS`), dùng chung
  cho seed, patch và kiểm tra khi lưu.

### C. AL Variable Library — tên ô và chi tiết kỹ thuật

- Tên trường: Tên biến → `var_name`; Nhãn hiển thị → `var_label`; Kiểu dữ liệu → `var_type`
  (`Float`/`Int`/`Data`/`Select`/`Link`/`Check`/`Currency`/`Percent`); Biến hệ thống? →
  `is_system`; Dùng ở → `usage` (`Toàn đơn`/`Từng dòng`/`Người dùng nhập`); Nhóm hiển thị →
  `group_label`; Người dùng nhập → `is_input`; Thứ tự → `sort_order`; Đang dùng → `is_active`;
  Bảng dữ liệu liên kết → `link_doctype`; Danh sách lựa chọn → `select_options`; Lựa chọn →
  `select_option_rows` (bảng con `AL Variable Library Option`); Bảng dữ liệu nguồn →
  `source_doctype`; Trường nguồn → `source_field`; Trường liên kết nguồn → `source_link_field`;
  Giá trị mặc định → `default_value`; Mô tả → `description`.
- Form đổi nhãn hiển thị ô `var_type` sang tiếng Việt bằng `options` dạng `{value, label}` (giá
  trị lưu DB giữ nguyên enum); danh sách dùng `al_variable_library_list.js` để hiển thị cùng nhãn.
- Bảng con `AL Variable Library Option` chỉ có `option_value` và `sort_order`; ô "Nhãn hiển thị"
  (`option_label`) đã bỏ vì trước đây không được nơi nào đọc (mọi nơi dùng `select_options`).
- `validate()` tự suy `is_input`/`group_label` từ `usage` (Đ4 — không bắt khai tay 4 ô); với biến
  `is_system=1` chọn `Từng dòng`/`Người dùng nhập` thì chỉ cảnh báo, không tự hạ cờ hệ thống.
- `_sync_select_options()` đồng bộ `select_options` từ bảng con theo thứ tự khai báo, chuyển
  text cũ sang dòng con khi bảng con trống, chuẩn hoá `sort_order` 10, 20, 30…, chặn dòng rỗng và
  giá trị trùng.
- Trong hộp Tham số BOM, biến hệ thống (`is_system=1`) hiện trong vùng riêng "Biến hệ thống (tự
  động)" và vẫn sửa được khi cần; biến người dùng nhập lấy từ `AL Variable Set` + metadata nhóm
  biến (`alumglass.api.pricing_center.get_variable_groups` / `get_variable_set_for_bom`).
- Ví dụ `source_field`: `nc_pct`, `total_thick_mm`; ví dụ `source_link_field`: `profile_system`.
- Bốn biến `OFFSET_*`: dòng `AL Variable Library` giữ `source_doctype = AL Profile System` và để
  trống `source_field`; giá trị nằm ở bảng con `AL Profile System.system_variables`
  (`CHILD_TABLE_SOURCE_DOCTYPES` được miễn kiểm `source_field` trong `validate()`).
- Ba biến `NC_SX_PCT`, `NC_LD_PCT`, `PROFIT_MARGIN` lấy `source_doctype = AL Product Type`,
  `source_field` = `nc_pct`, `nc_ld_rate`, `profit_margin`; `default_value` để trống.
- Không thêm danh sách biến cứng trong mã — biến mới khai ở Library (và gán vào Set/profile khi
  cần).
