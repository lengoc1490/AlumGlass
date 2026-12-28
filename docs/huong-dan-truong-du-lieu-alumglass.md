# Hướng dẫn trường dữ liệu master data AlumGlass

Tài liệu này gồm hai phần:

- **Hướng dẫn sử dụng** — dành cho người cấu hình dữ liệu trên Desk: mỗi màn dùng để làm gì,
  các ô trên màn có nghĩa gì (gọi theo **nhãn hiển thị trên màn hình**), dữ liệu đi qua những bước
  nào khi tính BOM / báo giá.
- **Dành cho quản trị kỹ thuật** — tên ô trong cơ sở dữ liệu, mã nội bộ và chi tiết cần khi bảo
  trì.

## PHẦN I — HƯỚNG DẪN SỬ DỤNG

### 1. Dữ liệu master data đi đâu khi tính giá

```
Bộ BOM
  ├─ Các dòng vật tư (Bảng con trên bộ BOM)
  ├─ Hệ nhôm — kèm bảng Biến hệ thống của hệ nhôm
  ├─ Loại sản phẩm (tỷ lệ nhân công, lợi nhuận)
  ├─ Bộ biến (biến người dùng nhập)
  ├─ Bộ phụ kiện
  └─ Công thức chi phí — các dòng dùng chung Nhóm chi phí
```

Khi tính một dòng báo giá, hệ thống lần lượt:

1. Chọn đúng phiên bản BOM (bản chụp cấu hình) theo ngày hoặc chứng từ.
2. Gom giá trị các biến đầu vào: giá trị người dùng nhập → giá trị khai trên hệ nhôm →
   nguồn biến của công cụ công thức → hằng số toàn cục → Thư viện biến.
3. Nạp dữ liệu tham chiếu theo dòng: kính, nhôm, phụ kiện, quy tắc chọn mã, bảng giá.
4. Dựng công thức từ các ô công thức của bộ BOM.
5. Tính kích thước, số lượng, đơn giá, thành tiền từng dòng.
6. Gom thành tiền các dòng theo **Nhóm chi phí**.
7. Tính các dòng chi phí và giá bán theo **Công thức chi phí**.
8. Ghi kết quả vào dòng báo giá và chụp bản chụp nếu cần.

Luồng tra giá theo nhiều chiều dùng chung một đường:

```
Giá trị biến đầu vào (ví dụ màu sắc)
  → Ánh xạ biến theo chiều: Tên biến → Chiều tra giá (lọc theo Nhóm vật tư)
  → Chiều tra giá: Ô dữ liệu trên bảng giá
  → Bảng giá: lọc theo Mã hàng, bảng giá và các ô dữ liệu của từng chiều
  → Đơn giá
```

### 2. Danh mục loại dòng (Mã dòng)

Mỗi **Mã dòng** là một "loại dòng" dùng lại nhiều nơi (dòng vật tư, dòng phụ kiện, quy tắc).

| Ô trên màn hình | Ý nghĩa |
| --- | --- |
| **Mã dòng** | Mã loại dòng, viết thường, không dấu (ví dụ `kinh_tren`). Công thức của dòng khác tham chiếu dòng này qua Mã dòng; đổi mã sẽ làm công thức cũ không tìm thấy dòng. |
| **Tên dòng** | Tên hiển thị cho người dùng (ví dụ Kính trên, Nẹp trên). |
| **Nhóm vật tư** | Nhóm vật liệu (nhôm, kính, phụ kiện, vật tư phụ…). Đây là căn cứ phân nhóm duy nhất trên giao diện. |
| **Đang dùng?** | Bỏ tích để tạm ngừng dùng một mã dòng mà không xoá bản ghi. |
| **Mô tả** | Ghi chú thêm cho người cấu hình. |

Danh sách gợi ý biến chéo dòng gom nhóm theo **Nhóm vật tư** (để trống → "Khác").

### 3. Nhóm vật tư — cờ hành vi theo nhóm

Màn **Nhóm vật tư** mô tả cách hệ thống đối xử với một nhóm vật tư:

| Ô trên màn hình | Ý nghĩa khi bật |
| --- | --- |
| **Bắt buộc mã hàng?** | Dòng BOM thuộc nhóm này phải khai **Mã hàng** khi **Cách chọn mã** là **Mã cố định**. Hệ thống chặn lưu dòng thiếu mã. |
| **Bắt buộc mã hàng đại diện tra giá?** | Dòng BOM thuộc nhóm này phải chọn **Mã hàng đại diện tra giá**. Để trống thì hệ thống tra giá theo chính mã hàng của dòng nên có thể mất phụ phí theo màu, xuất xứ, độ dày, bề mặt. |
| **Là nhóm kính?** | Nhóm này là kính: hệ thống dùng để nhận diện nhóm kính, nạp nhóm chọn kính theo vị trí trong báo giá và gợi ý cách tính diện tích. Dòng kính vẫn có thể để trống **Mã kính mặc định** và chọn kính lúc báo giá. |
| **Yêu cầu tiền tố ngữ cảnh? (cờ cũ)** | Cờ cấu hình cũ, **hiện chưa có tác dụng**: bật hay tắt đều không đổi hành vi lưu và tính giá. Giữ lại để tham khảo. |
| **Có trọng lượng (kg/m)?** | Vật tư có trọng lượng riêng (kg/m). Hệ thống gợi ý cách tính theo trọng lượng (chiều dài hoặc diện tích × trọng lượng, thể tích) và hiện cột Trọng lượng trên kết quả tính BOM khi vật tư có khai trọng lượng đơn vị lớn hơn 0. |
| **Tính theo kích thước rộng × cao?** | Vật tư tính theo kích thước rộng × cao (mm). Khi bật, hệ thống gợi ý cách tính theo diện tích hoặc chiều dài; khi tắt, chỉ gợi ý cách tính đếm (số lượng, bộ). |

Nhóm vật tư không còn ô **tỷ lệ hao hụt mặc định**. Muốn có hao hụt theo dòng thì viết trực
tiếp trong **Công thức số lượng** của dòng BOM.

### 4. Hệ nhôm và biến hệ theo từng hệ

Màn **Hệ nhôm** giữ thông tin nhận diện hệ nhôm (**Mã hệ nhôm**, **Tên hệ nhôm**, **Nhãn hàng**,
**Đang dùng?**) và bảng con **Biến hệ thống**.

Bảng **Biến hệ thống** gồm:

| Cột trên màn hình | Ý nghĩa |
| --- | --- |
| **Biến** | Biến hệ thống được phép ghi đè hoặc khai giá trị mặc định cho hệ nhôm này — chọn từ **Thư viện biến** (không gõ tay). Ví dụ: biến khe hở khung, khe hở cánh. |
| **Giá trị** | Giá trị của biến cho hệ nhôm này (số hoặc chuỗi công thức). Giá trị ở đây ưu tiên hơn giá trị mặc định trong **Thư viện biến** hoặc nguồn dữ liệu khi tính BOM và khi hiển thị trong hộp thoại báo giá. Để trống = không ghi đè. |
| **Đang dùng** | Bỏ tích để tạm thời không dùng dòng này mà không cần xoá dòng. |

Thứ tự ưu tiên của biến hệ thống: giá trị người dùng nhập trong hộp tham số báo giá thắng tất cả;
sau đó là bảng **Biến hệ thống** của hệ nhôm; sau đó là nguồn biến của công cụ công thức hoặc
**Thư viện biến**.

### 5. Chuẩn màu

Màn **Chuẩn màu** gồm:

| Ô trên màn hình | Ý nghĩa |
| --- | --- |
| **Mã màu** | Mã màu dùng trong cấu hình và công thức. |
| **Tên màu** | Tên màu hiển thị cho người dùng. |
| **Màu đại diện** | Bật để màu này là màu đại diện: hiện trong danh sách chọn Màu đại diện mặc định ở dòng BOM và trong nhóm chọn màu theo vị trí của hộp thoại báo giá. Dùng để chọn mặc định hoặc lọc màu trong báo giá và bộ BOM. |

Hệ thống không còn tự nhân hệ số giá theo màu. Muốn phụ phí theo màu thì cấu hình giá riêng theo
màu trong bảng giá hoặc tính hệ số tường minh trong công thức.

### 6. Ánh xạ biến theo chiều và chiều tra giá

Hai màn này cấu hình cách một biến đầu vào trở thành điều kiện tra giá trên bảng giá.

**Ánh xạ biến theo chiều:**

| Ô trên màn hình | Ý nghĩa |
| --- | --- |
| **Tên biến** | Biến dùng trong công thức và hộp tham số báo giá (khai ở **Thư viện biến**). Hệ thống đọc giá trị của biến này để khớp dòng giá theo chiều tương ứng. |
| **Chiều tra giá** | Chiều giá mà biến này đại diện — quyết định ô dữ liệu trên bảng giá dùng để khớp giá. Muốn thêm chiều mới thì thêm một dòng ánh xạ, không phải sửa mã. |
| **Nhóm vật tư** | Chỉ áp ánh xạ cho nhóm vật tư này; để trống thì áp cho mọi nhóm vật tư. |
| **Đang dùng?** | Tắt để ngừng dùng ánh xạ mà không phải xoá bản ghi (giữ lịch sử). |

**Chiều tra giá:**

| Ô trên màn hình | Ý nghĩa |
| --- | --- |
| **Mã chiều giá** / **Tên chiều giá** | Mã và tên chiều tra giá (ví dụ Màu sắc, Xuất xứ, Độ dày, Bề mặt). |
| **Kiểu dữ liệu** | Liên kết (chọn **Bảng dữ liệu liên kết**), Danh sách chọn (khai **Danh sách lựa chọn**), hoặc Chữ, Số lẻ, Số nguyên. |
| **Bảng dữ liệu liên kết** | Bảng dữ liệu đích khi kiểu là Liên kết (ví dụ Chuẩn màu). Hệ thống dùng để tra tên hiển thị của giá trị trong phần giải thích giá. |
| **Danh sách lựa chọn** | Các giá trị cho phép khi kiểu là Danh sách chọn — mỗi dòng một giá trị. |
| **Ô dữ liệu trên bảng giá** | Tên ô trên bảng giá dùng để khớp giá trị của chiều này — do hệ thống tự sinh hoặc đồng bộ, chỉ đọc, không sửa tay. |
| **Bắt buộc khi tra giá?** | Đánh dấu chiều cần có giá trị khi tra giá theo nhiều chiều. Hiện cờ được lưu và hiển thị; hệ thống **chưa chặn** khi thiếu theo cờ này. |
| **Đang dùng?** | Tắt để ngừng dùng chiều cho cấu hình và tra giá mới mà không xoá lịch sử. |
| **Là chiều màu sắc?** | Bật nếu chiều này đại diện cho màu sắc — hệ thống dùng để nhận diện biến màu theo nhóm vật tư và lọc nhóm màu trong báo giá. |
| **Thứ tự** | Thứ tự hiển thị và sắp xếp chiều (số nhỏ trước). |

Luồng tra giá theo nhiều chiều:

1. Lấy các ánh xạ đang bật (lọc theo **Nhóm vật tư** của dòng BOM).
2. Với từng ánh xạ, lấy **Ô dữ liệu trên bảng giá** của chiều tra giá.
3. Đọc các dòng bảng giá của mã hàng và bảng giá, so các ô theo chiều với giá trị biến đầu vào.
4. Khớp đủ chiều thì lấy đơn giá; không khớp đủ thì quay về dòng giá gốc (không gắn chiều).

Mọi hệ số hoặc phụ phí phải thể hiện trong giá của dòng bảng giá hoặc trong công thức tường minh —
hệ thống không còn nhân hệ số ngầm.

### 7. Loại sản phẩm

| Ô trên màn hình | Ý nghĩa |
| --- | --- |
| **Mã loại sản phẩm** / **Tên loại sản phẩm** | Mã và tên hiển thị của loại sản phẩm. |
| **NC SX (%)** | Tỷ lệ nhân công sản xuất (%). Nhập phần trăm nguyên (ví dụ 15 cho 15%); hệ thống tự chia 100 khi dùng trong công thức. Đây là nơi duy nhất khai theo từng loại sản phẩm — không khai lại trong Thư viện biến. |
| **NC LĐ (%)** | Tỷ lệ nhân công lắp đặt (%). Nhập phần trăm nguyên; hệ thống tự chia 100 khi dùng trong công thức. |
| **Tỷ lệ lợi nhuận (%)** | Tỷ lệ lợi nhuận (%). Nhập phần trăm nguyên; hệ thống tự chia 100 khi dùng trong công thức. |
| **Chính sách bảo hành mặc định** | Chính sách bảo hành gợi ý cho loại sản phẩm. Hiện chưa có quy trình nào đọc ô này — giữ để khai thác khi nối với nghiệp vụ bảo hành. |

Ba tỷ lệ **NC SX (%)**, **NC LĐ (%)**, **Tỷ lệ lợi nhuận (%)** là nguồn duy nhất cho các biến
tương ứng khi tính BOM: muốn đổi tỷ lệ thì sửa ở **Loại sản phẩm**, các dòng biến trong
**Thư viện biến** để trống Giá trị mặc định và trỏ nguồn về đây.

### 8. Nhóm chi phí

| Ô trên màn hình | Ý nghĩa |
| --- | --- |
| **Mã nhóm chi phí** / **Tên nhóm chi phí** | Mã và tên nhóm chi phí. |
| **Vai trò nhóm** | Từ dòng vật tư = nhóm cộng trực tiếp từ các dòng BOM hoặc tính thuần; Tổng hợp / công thức = nhóm gom từ nhóm chi phí khác hoặc tính bằng công thức giá thành. |
| **Nhóm chi phí cha** | Chỉ lưu để mô tả cây phân nhóm; khi tính, hệ thống gom theo công thức ở bảng Công thức chi phí và chưa đọc ô này. |
| **Đang dùng?** | Tắt để ngừng dùng nhóm mà không phải xoá bản ghi. |
| **Cách tính** | Cách tính giá trị nhóm chi phí. **Hiện hệ thống chỉ thực thi “Cộng từ các dòng vật tư”** (cộng tiền các dòng BOM thuộc nhóm; chi tiết khai ở **Cấu hình chi tiết**). Các cách còn lại (công thức giá thành, tra từ bảng dữ liệu khác, hàm tính riêng, số cố định, chuỗi bước tính, tính theo điều kiện, thử lần lượt nhiều nguồn) mới được khai báo, chưa có đường chạy: nếu chọn, hệ thống cảnh báo và vẫn tạm cộng tiền các dòng như cách mặc định. |
| **Cấu hình chi tiết** | Cấu hình cho cách tính, dạng JSON. Với cách **Cộng từ các dòng vật tư**: khai nguồn dòng, khoá gom, giá trị cộng, bộ lọc, giá trị mặc định… theo hướng dẫn của công cụ công thức. Để trống thì hệ thống cộng thành tiền các dòng theo cách mặc định. |
| **Phụ thuộc nhóm khác** | Danh sách mã nhóm chi phí cần tính trước nhóm này. Hiện hệ thống tính theo thứ tự quy định và chưa tự sắp xếp theo ô này. |
| **Nhóm tính gộp** | Nhóm xử lý chung nếu cần gom nhiều nhóm vào một lượt tính. |
| **Tài khoản chi phí mặc định** / **Nhóm báo cáo** / **Thứ tự** | Thông tin hạch toán, gom báo cáo và thứ tự hiển thị. |

Khi tính giá, hệ thống gom thành tiền các dòng theo **Nhóm chi phí**, rồi tính các dòng chi phí và
giá bán trong **Công thức chi phí**.

### 9. Bỏ bảng giá nhà cung cấp

Mục **Bảng giá nhà cung cấp** đã được bỏ khỏi menu. Giá đầu vào thực tế đi qua bảng giá chuẩn.

---

## PHẦN II — DÀNH CHO QUẢN TRỊ KỸ THUẬT

### A. Luồng engine và tên ô

Màn hình dùng nhãn tiếng Việt ở trên; dưới đây là tên ô trong cơ sở dữ liệu.

- Các bước tính một dòng báo giá: `BomOrchestrator` chạy B0–B7:
  1. **B0** — chọn đúng phiên bản BOM (`AL BOM Version` snapshot) theo ngày/chứng từ.
  2. **B1** — gom biến đầu vào: biến người dùng nhập > bảng con `AL Profile System.system_variables`
     > `Formula Variable Binding` (Formula Builder) > biến cứng toàn cục > thư viện biến hệ thống.
  3. **B2** — nạp master data theo dòng (kính, nhôm, phụ kiện, quy tắc chọn mã, bảng giá).
  4. **B3** — dựng công thức từ trường động của bộ BOM.
  5. **B4** — tính kích thước, số lượng, đơn giá, thành tiền từng dòng.
  6. **B5** — gom dòng theo `AL Cost Bucket` (tổng tiền từng nhóm chi phí).
  7. **B6** — tính các dòng chi phí/giá bán trong `AL Cost Template`.
  8. **B7** — lưu kết quả vào dòng báo giá và chụp snapshot nếu cần.
- Bảng tra giá: biến đầu vào (vd `MAU_SAC`) → `AL Variable Dimension Mapping`
  (`variable_name` → `pricing_dimension`, `material_category`) → `AL Pricing Dimension`
  (`custom_fieldname` = tên field trên `Item Price`) → `Item Price` (lọc thêm `item_code`,
  `price_list`; khớp theo các field dimension) → đơn giá.

### B. AL Slug Library

| Trường | Ý nghĩa |
| --- | --- |
| `slug` | Mã loại dòng, viết thường, dùng làm tên biến trong công thức (`items.<slug>.<field>`). |
| `label` | Tên hiển thị cho người dùng. |
| `category` | Nhóm vật liệu. Đây là căn cứ phân nhóm duy nhất trên giao diện. |

Đã bỏ `group_tag`. Trước đây giao diện nhóm theo `group_tag` trong khi engine cần nhóm theo
`category` ⇒ hai cách phân nhóm lệch nhau. Nay danh sách slug (gợi ý biến chéo dòng) chỉ trả
`slug`, `label`, `category`, sắp theo `category` rồi `slug`, và gom nhóm theo `category` (rỗng →
"Khác"). `AL Bom Item.get_slug_info` cũng chỉ còn trả `category` và `label`.

### C. AL Material Category

Bảng dưới đây dùng tên trường trong JSON (màn hình đã có nhãn tiếng Việt tương ứng):

| Trường | Ý nghĩa |
| --- | --- |
| `requires_item_code` | Dòng BOM thuộc nhóm này phải có `item_code` khi `item_selection_mode = Fixed`. Engine chặn lưu dòng thiếu mã và trả cờ cho giao diện qua `get_category_requirements`. |
| `requires_price_base_item` | Dòng BOM phải chọn `price_base_item`. Để trống thì engine tra giá theo chính mã vật tư nên mất phụ phí composite (màu/xuất xứ/độ dày/bề mặt). |
| `requires_glass_master` | Engine nhận diện nhóm kính qua `glass_group_resolver.fetch_glass_category_codes`, nạp nhóm chọn kính theo vị trí và gợi ý pattern tính diện tích. |
| `requires_ctx_inject_prefix` | Cờ cũ, hiện chưa có tác dụng: `ctx_inject_prefix` trên `AL Bom Item` đã bị bỏ nên engine không đọc cờ này; giữ lại để tham khảo. |
| `has_weight` | Nhóm có khối lượng đơn vị (lấy `weight_per_unit` của Item để nhân thành khối lượng). |
| `has_dimensions` | Nhóm chịu tra giá theo các chiều kích thước. |

**Đã bỏ `default_scrap_pct`.** Trước đây engine chép giá trị này thành literal `scrap_pct` của
từng dòng, cộng vào `total_qty`, và phần giải thích dòng cũng kể "hao hụt". Nay:

- không còn `scrap_pct` trong literal dòng, trong bảng nguồn hiển thị (`field_provenance`),
  trong kết quả tính, và trong câu giải thích dòng;
- `total_qty` luôn là `đơn_vị_tính * số_lượng` theo kết quả tính của dòng;
- ai cần hao hụt theo dòng/công thức thì viết trực tiếp trong công thức số lượng của dòng BOM.

`seed_demo_data.py` cũng đã bỏ `default_scrap_pct` khỏi dữ liệu mẫu.

### D. AL Profile System

Bảng `AL Profile System` giữ thông tin nhận diện hệ nhôm (`system_code`, `system_name`, `brand`)
và bảng con `system_variables` kiểu `AL Profile System Variable`.

Bốn ô cứng cũ `offset_frame`, `offset_glass`, `offset_fixed`, `offset_crossbar` đã bị bỏ. Lý do:
chúng chỉ phục vụ đúng bốn biến offset, muốn thêm biến theo hệ nhôm phải thêm cột và sửa mã nhiều
nơi; đồng thời tên biến thật trong thư viện là `OFFSET_DO_NGANG`, không phải `OFFSET_CROSSBAR`,
nên dễ khai lệch.

Nay giá trị theo hệ nhôm nằm thành dòng con `system_variables`:

| Trường con | Ý nghĩa |
| --- | --- |
| `variable` | Tên biến hệ thống, chọn từ `AL Variable Library` (vd `OFFSET_FRAME`). |
| `value` | Giá trị cho hệ nhôm này; ghi đè mọi nguồn thấp hơn (FB/thư viện). |
| `is_active` | Bỏ tích để tạm ngưng dòng mà không xóa. |

Ánh xạ khi chuyển dữ liệu cũ:

| Cột cũ | Biến mới |
| --- | --- |
| `offset_frame` | `OFFSET_FRAME` |
| `offset_glass` | `OFFSET_GLASS` |
| `offset_fixed` | `OFFSET_FIXED` |
| `offset_crossbar` | `OFFSET_DO_NGANG` |

Patch `alumglass.patches.v1_0.migrate_profile_offsets_to_system_variables` chạy ở
`pre_model_sync` (trước khi Frappe xóa cột cũ khỏi DB):

- đọc các cột offset còn tồn tại bằng SQL thô, chèn dòng con còn thiếu cho từng hệ nhôm;
  biến đã có dòng con (kể cả đang tắt) thì giữ nguyên;
- ở `AL Variable Library`, với các dòng biến offset đang trỏ tới cột cũ: **giữ**
  `source_doctype = AL Profile System` để máy vẫn tự dò được field Link `profile_system` trên
  `AL BOM` rồi đọc bảng con theo đúng hệ profile, chỉ xóa `source_field` (cột không còn),
  không đụng `default_value`;
- gỡ các `Formula Variable Binding` kiểu `linked_doctype_field` còn trỏ tới bốn cột offset cũ,
  tránh Formula Builder đọc cột đã xóa.

Dữ liệu mẫu `seed_demo_data.py` sinh hệ nhôm kèm sẵn bốn dòng `system_variables` và dòng
`AL Variable Library` tương ứng. API đọc ngữ cảnh công thức (`_resolve_doc_values`) và engine
dùng chung `system_variable_resolver`; không còn fallback bốn offset viết cứng.

Quy tắc ưu tiên của biến hệ thống: dòng con `AL Profile System.system_variables` thắng giá trị
lấy từ `Formula Variable Binding` hoặc thư viện biến; giá trị người dùng nhập trong hộp tham số
báo giá vẫn thắng tất cả.

### E. Bỏ AL Supplier Price List

Hai DocType `AL Supplier Price List` và `AL Supplier Price List Item` đã bị xóa khỏi mã nguồn
cùng mục menu trên sidebar. Lý do: không còn luồng nghiệp vụ nào đọc bảng giá nhà cung cấp này;
giá đầu vào thực tế đi qua `Item Price` / bảng giá chuẩn.

Patch `alumglass.patches.v1_0.drop_supplier_price_list_doctypes` chạy ở `post_model_sync`:

1. gỡ mục `Workspace Sidebar Item` còn trỏ tới `AL Supplier Price List`;
2. xóa record DocType con `AL Supplier Price List Item` trước, cha `AL Supplier Price List` sau;
3. `DROP TABLE IF EXISTS` hai bảng vật lý.

Chạy lại nhiều lần không lỗi. Nếu trên site có dữ liệu nhập tay trong hai bảng này thì dữ liệu
đó sẽ mất theo thiết kế dọn bỏ — cần sao lưu trước khi migrate nếu muốn giữ để tham khảo.

### F. AL Color Standard

Các trường giữ lại:

| Trường | Ý nghĩa |
| --- | --- |
| `color_code` | Mã màu. |
| `color_name` | Tên màu hiển thị. |
| `is_representative` | Đánh dấu màu đại diện để giao diện lọc/nhóm (JS dùng). |

Đã bỏ: `price_multiplier` (hệ số nhân giá theo màu), `is_standard_stock`, `is_default`,
`default_safety_stock_qty`, `applies_to`, và các layout section/column đi kèm.

Hệ quả kèm theo:

- `AL Variable Dimension Mapping.price_multiplier` bị bỏ;
- chế độ tra giá `multiplier_chain` của handler `aluminum_price_composite` vẫn giữ tên để tương
  thích cấu hình cũ nhưng chỉ trả giá dòng gốc, **không nhân hệ số**;
- engine `_fetch_composite_prices_multiplier_chain`, `_record_price_info`, câu giải thích giá và
  `fb_handlers` không còn nhánh nhân hệ số;
- snapshot `pricing_dimension_mappings` trên `AL BOM Version` không còn khóa `price_multiplier`;
- patch backfill cũ (`v28_9.backfill_pricing_dimension_snapshot`,
  `v28_10.rebackfill_snapshot_category_final_price`) và seed không còn đọc/ghi trường này.

### G. AL Variable Dimension Mapping và AL Pricing Dimension

| Trường `AL Variable Dimension Mapping` | Ý nghĩa |
| --- | --- |
| `variable_name` | Tên biến trong công thức / hộp tham số. |
| `pricing_dimension` | Liên kết tới `AL Pricing Dimension`. |
| `material_category` | Chỉ áp mapping cho nhóm vật tư này; để trống thì áp cho mọi nhóm. |
| `is_active` | Bật/tắt mapping. |

| Trường `AL Pricing Dimension` | Ý nghĩa |
| --- | --- |
| `dimension_code` / `dimension_name` | Mã và tên chiều giá. |
| `dimension_type` | `Link`, `Select`, `Data`, `Float`, `Int` — form hiển thị nhãn tiếng Việt. |
| `link_doctype` | Doctype đích khi kiểu `Link`. |
| `select_options` | Danh sách lựa chọn khi kiểu `Select`. |
| `custom_fieldname` | Tên field thật trên `Item Price` dùng để khớp giá trị của chiều này. |
| `represents_color` | Đánh dấu đây là chiều màu; engine dùng cờ này để nhận diện nhóm màu. |
| `is_required_for_price` | Hiện chỉ lưu và trả ra giao diện — engine chưa dùng để chặn khi thiếu chiều này. |
| `sort_order` | Thứ tự sắp xếp chiều. |

Luồng tra giá composite: lọc mapping đang bật theo `material_category` của dòng BOM → lấy
`custom_fieldname` của `AL Pricing Dimension` → đọc các dòng `Item Price` của mã hàng + bảng giá,
so các field dimension với giá trị biến đầu vào → khớp đủ chiều lấy `price_list_rate`, không khớp
đủ rơi về dòng giá gốc.

### H. AL Product Type

| Trường | Ý nghĩa |
| --- | --- |
| `nc_pct` | Tỷ lệ nhân công sản xuất (%). |
| `nc_ld_rate` | Tỷ lệ nhân công lắp đặt (%). |
| `profit_margin` | Tỷ lệ lợi nhuận (%). |
| `default_warranty_policy` | Chính sách bảo hành mặc định; hiện chỉ lưu, chưa có luồng nào đọc. |

Ba tỷ lệ trên là **nguồn duy nhất** cho các biến hệ thống `NC_SX_PCT`, `NC_LD_PCT`,
`PROFIT_MARGIN`:

- dòng `AL Variable Library` tương ứng giữ `source_doctype = AL Product Type` và `source_field`,
  nhưng `default_value` để trống — muốn đổi tỷ lệ thì sửa ở `AL Product Type`;
- nếu `Formula Variable Binding` kiểu `linked_doctype_field` đang trỏ tới `AL Product Type` còn
  lưu `default_value` cũ, patch `clean_product_type_library_defaults` (post_model_sync) xóa
  `default_value` đó, giữ nguyên cấu hình nguồn;
- khi tính BOM, biến được resolve từ bản ghi `AL Product Type` của bộ BOM.

### I. Dọn trường thừa của các bộ và quy tắc tạo sản phẩm từ mẫu

Các bộ `AL BOM`, `AL Accessory Set`, `AL Variable Set`, `AL Cost Template` đã bỏ ba trường
dấu vết sao chép: `section_provenance`, `cloned_from`, `cloned_at`.

`product_clone.py` không còn ghi các trường này. Nguồn gốc của một bộ người dùng tự đặt mã/tên để
phân biệt; clone chỉ tạo dữ liệu và báo lỗi trùng mã như trước.

`AL BOM` bỏ thêm:

- `apply_scrap_pct` — không còn cộng hao hụt theo cờ này;
- `formula_fieldnames` — danh sách trường công thức JSON riêng của từng bộ đã bị loại bỏ; engine
  luôn hỏi danh sách trường từ `formula_registry` theo DocType;
- `section_cfg` — cấu hình giao diện không còn dùng.

### J. AL Cost Bucket

| Trường | Ý nghĩa |
| --- | --- |
| `bucket_role` | `LEAF` = bucket lá (cộng trực tiếp từ dòng BOM hoặc tính thuần); `AGGREGATE` = bucket tổng (gom từ bucket con hoặc tính bằng công thức giá thành). Hiện B5 chỉ hiển thị, không rẽ nhánh theo giá trị này. |
| `parent_bucket` | Bucket cha trong cây phân nhóm; hiện chỉ lưu để mô tả cây, engine chưa đọc khi tính. |
| `source_type` | Kiểu nguồn tính tổng. Hiện engine B5 chỉ thực thi giá trị `aggregate_from_items`; giá trị khác ghi cảnh báo rồi rơi về cộng `line_total` bằng Python. |
| `source_config` | JSON cấu hình cho `source_type` (với `aggregate_from_items`: nguồn dòng, khóa gom, trường giá trị, phép tổng...). |
| `depends_on` | Nhóm phụ thuộc (được kiểm khi lưu bucket); hiện không tham gia sắp thứ tự tính ở engine. |

Cách gom ở B5:

- nếu bucket có `source_type = aggregate_from_items`, engine tạo binding Formula Builder kiểu
  `aggregate_from_items`, truyền danh sách dòng đã tính vào `resolved_so_far["rows"]`, và
  Formula Builder lọc theo `key_field == key_value` rồi tổng `value_field`;
- nếu thiếu cấu hình hoặc nguồn khác, engine cộng tay `line_total` của các dòng cùng bucket và
  có cảnh báo để người dùng biết chưa đi đường Formula Builder.

### K. `source_type` trên Formula Variable Binding — giải thích và tái dùng

`Formula Variable Binding` là nơi Formula Builder khai "biến này lấy giá trị từ đâu". Mỗi binding
có `source_type` trỏ tới một handler đã đăng ký. Handler chuẩn nằm trong
`formula_builder/api/data_source_registry.py`; app ngoài đăng ký handler riêng qua
`@register_source` của `formula_builder/api/source_type_registry.py`.

Các kiểu nguồn dựng sẵn hiện có (19 kiểu):

| Nhóm | `source_type` và tác dụng |
| --- | --- |
| Hằng/phiên | `constant` (giá trị cố định), `global_default` (giá trị mặc định hệ thống), `session_variable` (người dùng, ngày, công ty...). |
| Bản ghi liên kết | `linked_doctype_field` (đọc 1 field của bản ghi nối qua Link), `whole_doctype` (trả cả bản ghi để đọc `obj.field`), `dynamic_link` (Link động), `doctype_query` (truy vấn 1 giá trị/bản ghi theo điều kiện). |
| Bảng con | `child_table_aggregate` (tổng hợp bảng con), `child_table_lookup` (tra đúng 1 dòng bảng con theo khóa). |
| Tra bảng | `composite_key_lookup` (khóa nhiều chiều, hỗ trợ thứ tự chiều dự phòng), `matrix_lookup` (ma trận 2 chiều), `range_lookup` (bảng khoảng from–to → kết quả). |
| Tổng hợp | `aggregate_from_items` (kiểu SUMIF trên dòng snapshot/bảng con/truy vấn/danh sách đã tính). |
| Tính toán | `computed` (ghép biểu thức), `pipeline` (chuỗi xử lý), `conditional` (rẽ nhánh), `fallback_chain` (thử lần lượt nhiều nguồn), `custom_function` (gọi hàm an toàn), `reuse_formula_result` (dùng lại kết quả công thức/tài liệu khác). |

AlumGlass đăng ký thêm hai kiểu riêng:

- `aluminum_price_composite` — tra giá nhôm/kính theo `Item Price` + các chiều giá composite, có
  `exact_match` và `multiplier_chain` (nay không nhân hệ số ngầm);
- `glass_master_data` — đọc thông số kỹ thuật kính từ `AL Glass Master`.

Phần lớn 19 kiểu dựng sẵn của Formula Builder dùng lại được cho AlumGlass mà không phải viết
handler mới — chỉ cần tạo/sửa `Formula Variable Binding` với `source_type` tương ứng và
`source_config` đúng lược đồ (giao diện Formula Builder sinh form từ `config_schema`). Chỉ khi
nghiệp vụ cần cách đọc dữ liệu riêng mới cần viết handler `@register_source` mới. Chi tiết lược
đồ từng kiểu: xem tài liệu của app `formula_builder` (`docs/fb_source_type_contract.md`,
`docs/composite_key_lookup.md`, `docs/aggregate_from_items.md`, `docs/matrix_lookup.md`,
`docs/reuse_formula_result.md`).

### L. Các patch dữ liệu mới và thứ tự chạy

| Patch | Thời điểm | Việc làm |
| --- | --- | --- |
| `v1_0.migrate_profile_offsets_to_system_variables` | `pre_model_sync` (cuối mục) | Chuyển 4 offset cũ sang bảng con; xóa `source_field` offset cũ; gỡ FVB offset cũ. |
| `v1_0.clean_product_type_library_defaults` | `post_model_sync` (cuối mục) | Xóa `default_value` trùng ở Library/FVB cho 3 biến lấy từ `AL Product Type`. |
| `v1_0.drop_supplier_price_list_doctypes` | `post_model_sync` (cuối mục) | Gỡ menu, xóa 2 DocType và DROP 2 bảng Supplier Price List. |
| `v1_0.ensure_product_uom_20261226` | `post_model_sync` (cuối mục) | Tạo UOM **Bộ** nếu thiếu; điền `uom` còn trống cho `AL BOM`, `AL Accessory Set` (mặc định **Bộ**) và `AL Bom Item`, `AL Accessory Item` (nhôm `Kg`, kính `m2`, còn lại theo phương pháp tính → `Item.stock_uom` → `Nos`); ⛔ ghi đè giá trị người dùng đã khai. |

Mọi patch đều idempotent: chạy lại không thêm dòng trùng, không xóa nhầm dữ liệu người dùng khai.

### M. Đơn vị tính (đợt 26/12/2026)

- `AL BOM.uom` và `AL Accessory Set.uom`: **Đơn vị tính** sản phẩm hoàn chỉnh, Link `UOM`,
  mặc định **Bộ**; dùng khi lập báo giá thay cho `Item.stock_uom` (trước đây ra `Nos`/`Kg`).
  Thứ tự lấy: ĐVT người dùng chọn (nếu hợp lệ) → `AL BOM.uom` → `AL Accessory Set.uom`
  → **Bộ**.
- `AL Bom Item.uom` và `AL Accessory Item.uom`: **Đơn vị tính** từng dòng vật tư/phụ kiện,
  Link `UOM`, để trống thì engine lùi theo `AL Quantity Calc Method.output_unit` rồi
  `Item.stock_uom`; mặc định seed: nhôm `Kg`, kính `m2`, VTP/phụ kiện theo `Item`/phương pháp.
- Chỉ các giá trị `uom` cũ **đúng nguyên văn** `""`, `Nos`, `nos`, `NOS`, `kg` mới bị coi là
  chưa khai và đồng bộ theo thứ tự `AL BOM.uom` → `AL Accessory Set.uom` → **Bộ** khi
  nạp/lưu. ĐVT hợp lệ khác do người dùng khai hoặc do BOM khai (`m`, `m2`, `m²`, `Kg`, `Cái`…)
  được giữ nguyên. Khi lưu báo giá, máy chủ bảo đảm UOM cần dùng tồn tại và làm sạch
  `al_bom_vars` (ép kiểu số cho biến khai numeric).
