# Bộ phụ kiện theo lựa chọn (Loại khóa · Loại bản lề · Loại tay nắm)

> **Dành cho:** người cấu hình báo giá (BOM Manager).
> **Ngày:** 2026-12-15 · **Phạm vi:** app `alumglass` (bộ phụ kiện AL Accessory Set, dialog Tham số BOM).
> **Trạng thái kiểm chứng:** viết từ mã trong working tree; đã chạy test tự động, **chưa mở trên site**
> (máy soạn không có site cài `alumglass`). Ghi chú kỹ thuật cho quản trị nằm ở mục 6 cuối tài liệu.

---

## 1. Ý tưởng

Một **bộ phụ kiện** có thể chứa nhiều dòng loại trừ nhau cho cùng một nhóm. Ví dụ bộ cửa đi 2 cánh
Draho có 2 dòng khóa (đơn điểm / đa điểm), 3 dòng bản lề (cối / 3D), 2 dòng tay nắm (cửa đi / chữ D).
Người báo giá chọn ở **dialog Tham số BOM** (mục **Tham số phụ kiện**) — chỉ những dòng khớp lựa
chọn mới được tính tiền.

Hai cột trên **AL Accessory Item** điều khiển việc này:

| Cột | Nghĩa |
|---|---|
| **Nhóm lựa chọn** | Biến kiểu **Danh sách chọn** dùng để nhóm dòng (chỉ chọn được biến kiểu này) |
| **Lựa chọn** | Dòng thuộc nhóm được tính khi người dùng chọn đúng giá trị này |

Quy tắc:

- **Cả hai cột trống** ⇒ dòng **luôn** được tính (phụ kiện cố định: miếng khóa, lõi khóa, chốt cánh
  phụ, hàm chốt…).
- **Cả hai cột điền** ⇒ dòng chỉ được tính khi giá trị người dùng chọn **bằng** ô Lựa chọn.
- **Chỉ một cột được điền** ⇒ dữ liệu lỗi — hệ thống không cho lưu (báo kèm dòng); khi tính giá cũng
  bị chặn.
- Số lượng vẫn dùng cột Số lượng / Công thức số lượng như cũ. Thứ tự dòng giữ đúng thứ tự khai báo
  trong bảng (hệ thống không tự sắp xếp lại theo nhóm).

---

## 2. Cách khai biến lựa chọn

1. Mở **Thư viện biến** (`AL Variable Library`) → tạo mới:
   - **Tên biến**: tiếng Anh, không trùng.
   - **Nhãn hiển thị**: chữ người dùng thấy, ví dụ `Loại khóa`.
   - **Kiểu dữ liệu**: **Danh sách chọn** (`Select`).
   - **Dùng ở**: `Người dùng nhập` — để dialog hiện ô chọn.
   - **Nhóm hiển thị**: `Phụ kiện` — để ô nằm trong vùng **Tham số phụ kiện** của dialog.
   - **Giá trị mặc định**: **để trống** (bắt buộc người dùng chọn; không tự điền).
   - Bảng **Lựa chọn**: thêm từng dòng (`Giá trị lựa chọn` + `Thứ tự`), ví dụ:
     - `Khóa đơn điểm`
     - `Khóa đa điểm`
2. Gắn biến vào **Bộ biến** đang dùng của sản phẩm → thêm dòng mới, tick **Bắt buộc?**,
   **Giá trị mặc định** để trống.

Khi chọn **Nhóm lựa chọn** trên dòng phụ kiện, ô **Lựa chọn** tự nạp danh sách từ biến —
**không gõ tay**. Các trường hợp hệ thống báo bằng thông báo màu cam:

| Tình huống | Hệ thống làm gì |
|---|---|
| Biến không phải kiểu Danh sách chọn | Báo, bỏ nhóm + giá trị của dòng |
| Biến chưa khai lựa chọn nào trong Thư viện biến | Báo cách thêm bảng **Lựa chọn**, **giữ nguyên** giá trị cũ của dòng |
| Không tải được danh sách lựa chọn (mạng/máy chủ/quyền) | Báo đúng câu máy chủ trả (lỗi quyền: nhờ quản trị cấp quyền rồi chọn lại); lỗi mạng mới báo kiểm tra kết nối. **Giữ nguyên** nhóm, giá trị và danh sách đang có (không tự xoá) |
| Biến ở ô **Nhóm lựa chọn** không còn trong Thư viện biến | Báo mở bộ phụ kiện chọn lại biến, rồi mới bỏ nhóm + giá trị của dòng |

---

## 3. Cách cấu hình bộ phụ kiện

1. Mở **AL Accessory Set** (ví dụ `ACC-CDMQ-2C-DRAHO`), chọn **Loại sản phẩm**, **Bộ biến** như cũ.
2. Trên từng dòng **AL Accessory Item**:
   - Dòng cố định: để trống cả **Nhóm lựa chọn** và **Lựa chọn**.
   - Dòng theo lựa chọn: chọn **Nhóm lựa chọn** (chỉ mời các biến Danh sách chọn) → chọn **Lựa chọn**
     từ danh sách tự nạp.
3. Bấm **Lưu**. Hệ thống kiểm:

**Hệ thống không cho lưu**

- **Nhóm lựa chọn** không còn trong Thư viện biến, hoặc biến không phải kiểu Danh sách chọn.
- **Lựa chọn** không nằm trong danh sách lựa chọn của biến.
- Chỉ điền một trong hai cột (báo kèm số dòng).

**Cảnh báo (màu cam, vẫn lưu được, gom một lần)**

- Biến đang dùng có lựa chọn chưa có dòng nào trong bộ (ví dụ biến «Loại bản lề» có «Bản lề 3D»
  nhưng bộ chưa có dòng nào) — kèm lối xử lý: thêm dòng cho lựa chọn này hoặc bỏ lựa chọn khỏi biến.
- Biến nhóm chưa khai lựa chọn nào — mở Thư viện biến thêm Lựa chọn rồi lưu lại bộ.
- Bộ có dòng lựa chọn nhưng chưa gắn **Bộ biến**, hoặc **Bộ BOM** đang dùng bộ này chưa chọn
  **Bộ biến** / thiếu biến lựa chọn đó — kèm việc cần làm: mở «Bộ BOM» chọn «Bộ biến» có biến này.
- Mã dòng bị trùng trong bộ.

---

## 4. Lúc tính giá trong dialog quotation

Người dùng mở dialog **Tham số BOM** → vùng **Tham số phụ kiện** có 3 ô chọn:
**Loại khóa**, **Loại bản lề**, **Loại tay nắm**.

- **Mở dialog chỉ nhắc nhẹ, không dội cảnh báo đỏ**: áp dụng cho cả dialog **Tham số BOM** lẫn
  dialog **Kết quả tính giá** (nút 🖥️ «Preview tính giá» / nút «Preview tính giá» ở form con). Nếu
  còn thiếu lựa chọn phụ kiện bắt buộc, dialog **không** tự gọi tính giá (tự tính lại ngầm) và
  **không** hiện popup/banner đỏ; khu kết quả chỉ hiện lời nhắc trung tính, ví dụ
  `Chọn «Loại khóa» và «Loại bản lề» ở mục «Tham số phụ kiện» để tính giá.` Tương tự, mở lại dialog
  với dòng đang mang lỗi **Chờ tính giá** do thiếu lựa chọn cũng chỉ hiện lời nhắc trung tính này
  (trạng thái lỗi trên dòng vẫn giữ để chặn áp dụng/lưu). Chọn đủ lựa chọn ⇒ dialog tính lại bình
  thường.
- Cảnh báo đỏ chỉ xuất hiện khi người dùng **chủ động tính/lưu**:
  - Bấm **«Tính giá»** toàn bộ (hoặc **Lưu/Submit** báo giá) khi còn thiếu lựa chọn ⇒ vẫn báo lỗi đỏ
    và chặn như cũ (Lưu/Submit do máy chủ kiểm).
  - **Preview tính giá** thủ công trong dialog Tham số BOM vẫn gọi máy chủ và hiện lỗi đỏ:
    `Bộ phụ kiện «…» cần chọn «Loại khóa» (và «Loại bản lề») ở mục «Tham số phụ kiện» trước khi tính giá.`
  - **Áp dụng vào dòng** (cả dialog Tham số BOM, dialog Kết quả tính giá và trang Tính giá nhanh)
    bị chặn ngay kèm toast cam và không ghi gì xuống dòng:
    `Chưa áp dụng được — bộ phụ kiện đang thiếu lựa chọn. Mở mục «Tham số phụ kiện», chọn «Loại khóa» và «Loại bản lề» rồi tính lại.`
- Nếu kết quả tính gần nhất còn lỗi lựa chọn phụ kiện ⇒ bấm áp dụng **không** ghi giá thiếu phụ kiện
  xuống dòng; dialog báo cùng câu toast cam ở trên. Chọn đủ lựa chọn rồi tính lại ⇒ áp dụng bình
  thường. Trang Tính giá nhanh dùng chung hộp thoại này nên cũng bị chặn áp dụng tương tự.
- Bộ phụ kiện đang cấu hình lỗi (thiếu cột lựa chọn, biến không còn / không phải Danh sách chọn…)
  ⇒ dialog báo câu riêng:
  `Chưa áp dụng được — bộ phụ kiện đang cấu hình lỗi. Mở bộ phụ kiện sửa dòng được báo (hoặc chọn lại biến) rồi tính lại.`
  Lỗi cấu hình này vẫn hiện cảnh báo khi mở lại dialog (không bị ẩn như nhóm thiếu lựa chọn).
- **Mọi đường tính giá khác** (Preview tính giá trong dialog, kết quả nền tự về, nút **Tính giá**
  hàng loạt) khi kết quả còn lỗi lựa chọn phụ kiện đều **không ghi giá/đơn giá** xuống dòng: dòng
  chuyển trạng thái **Lỗi** kèm câu lỗi, giữ kết quả để đối chiếu; nút **Tính giá** gom lỗi theo
  từng dòng và báo lại, không mời bấm Lưu. Lưu báo giá còn dòng mang lỗi phụ kiện cũng bị chặn kèm
  chỉ dòng cần xử lý.
- Đã chọn ⇒ chỉ dòng có **Lựa chọn** khớp giá trị người dùng chọn được đưa vào BOM và tính tiền;
  dòng khớp nhóm nhưng khác lựa chọn bị bỏ (không tính tiền) và có ghi lý do trong nhật ký hệ thống.
- Dòng có dữ liệu lựa chọn lỗi (một cột trống, biến không tồn tại / không phải Danh sách chọn) ⇒
  báo lỗi **Tính giá có lỗi** và bỏ dòng, không tính tiền.
- Xem thử (Preview tính giá) lọc và báo lỗi giống hệt lúc tính thật.

---

## 5. Bộ mẫu Draho `ACC-CDMQ-2C-DRAHO`

- **1 sản phẩm · 1 hãng:** loại sản phẩm `DOOR` · hãng `DRAHO` · bộ biến `VS-CDMQ` · 14 dòng.
- Gắn làm bộ phụ kiện mặc định của `BOM-CDMQ-2C` (bộ cũ `ACC-CDMQ-2C` giữ nguyên, không đổi tên).

### 14 dòng mẫu

| Mã dòng | Mã vật tư | SL | Nhóm lựa chọn | Lựa chọn |
|---|---|---|---|---|
| `than_khoa_don` | MSC28/II | 1 | Loại khóa | Khóa đơn điểm |
| `than_khoa_da` | MSC28/I | 1 | Loại khóa | Khóa đa điểm |
| `diem_khoa_bien` | N40 | 2 | Loại khóa | Khóa đa điểm |
| `vau_ham` | SK37 | 2 | Loại khóa | Khóa đa điểm |
| `ban_le_coi` | T-MJ06 | 6 | Loại bản lề | Bản lề Cối |
| `ban_le_3d_r` | LHD63-R | 3 | Loại bản lề | Bản lề 3D |
| `ban_le_3d_l` | LHD63-L | 3 | Loại bản lề | Bản lề 3D |
| `tay_nam_cua_di` | MZS20 | 1 | Loại tay nắm | Tay nắm cửa đi |
| `tay_nam_chu_d` | `T-MLS03-L\LCNH02` | 1 | Loại tay nắm | Tay nắm chữ D |
| `mieng_khoa` | AMS26-9A | 1 | (trống) | (trống) |
| `loi_khoa` | KIL3247/T | 1 | (trống) | (trống) |
| `chot_canh_phu_1` | SCX500B | 1 | (trống) | (trống) |
| `chot_canh_phu_2` | SCX220B | 1 | (trống) | (trống) |
| `ham_chot` | SK30A | 1 | (trống) | (trống) |

### Giá mẫu

Giá mẫu **suy ra từ các tổng tiền đã chốt trong yêu cầu** (bản gốc thiếu cột J — giá từng mã);
không có giá nào tự bịa ngoài các tổng đó:

| Mã | Giá (đ/cái) |
|---|---|
| MSC28/II, MSC28/I | 117.040 |
| N40 | 15.000 |
| SK37 | 10.040 |
| T-MJ06 | 96.250 |
| LHD63-R, LHD63-L | 117.410 |
| MZS20 | 180.000 |
| `T-MLS03-L\LCNH02` | 180.000 *(giả định bằng MZS20 — yêu cầu chưa có giá riêng)* |
| AMS26-9A | 40.000 |
| KIL3247/T | 30.000 |
| SCX500B | 21.000 |
| SCX220B | 18.000 |
| SK30A | 12.360 |

Đối chiếu:

| Tổ hợp | Tổng (đ) |
|---|---|
| 5 dòng cố định (miếng khóa, lõi khóa, 2 chốt cánh phụ, hàm chốt) | 121.360 |
| 6 dòng khi chọn Tay nắm cửa đi (5 dòng cố định + MZS20) | 301.360 |
| Đơn điểm + Cối (tay nắm cửa đi) | 995.900 |
| Đơn điểm + 3D | 1.122.860 |
| Đa điểm + Cối | 1.045.980 |
| Đa điểm + 3D | 1.172.940 |
| Riêng LHD63-L × 3 | 352.230 |
| Đa điểm + 3D trừ LHD63-L | 820.710 |

> **Lưu ý:** MZS20 là dòng theo lựa chọn **Tay nắm cửa đi**, không phải dòng luôn có. Chỉ 5 dòng
> để trống cả hai cột lựa chọn mới luôn được tính.

---

## 6. Mở rộng và ghi chú kỹ thuật (cho quản trị)

### Mở rộng dữ liệu

- **Thêm lựa chọn mới** (ví dụ «Khóa sò»): thêm dòng vào bảng **Lựa chọn** của biến tương ứng
  (hoặc tạo biến mới), rồi thêm dòng **AL Accessory Item** với mã vật tư + giá thật.
- **Khóa sò:** **chưa có mã vật tư và giá** — cần Owner cung cấp; hiện không đưa dòng giả vào bộ mẫu.
- **Tay nắm chữ D:** giá 180.000 đang là **giả định** bằng MZS20; cập nhật `DRAHO_PRICES` trong
  `alumglass/setup/accessory_draho.py` khi có giá chính thức.
- **Chữ A:** cố ý chưa đưa vào bộ mẫu. **Hãng Cmech** chưa có bộ mẫu riêng.
- **Đổi giá mẫu:** sửa `accessory_draho.py` rồi chạy lại patch/seed; nhớ đối chiếu lại các tổng tiền trên.

### Dữ liệu, tệp và cơ chế nội bộ

- Trường trên `AL Accessory Item`: `selection_group` (Link `AL Variable Library`), `selection_value`
  (Select). Form lọc `selection_group` theo `var_type = "Select"` trong
  `alumglass/public/js/al_accessory_item.js` (`frm.set_query` cho bảng `items`, cả handler form cha
  `AL Accessory Set`); asset bump `?v=1.0.4` trong `alumglass/hooks.py`.
- API whitelist `alumglass.api.get_accessory_selection_variable` trả
  `{var_name, var_label, var_type, select_options}`; thiếu quyền đọc biến ⇒ `PermissionError` với câu
  thân thiện; biến không tồn tại ⇒ `{}`.
- Kiểm dữ liệu/cảnh báo khi lưu: `alumglass/al_bom_engine/doctype/al_accessory_set/al_accessory_set.py`
  (`_validate_selection_columns`, `_warn_selection_configuration`, đọc `select_option_rows` ưu tiên
  rồi `select_options`, tên Bộ biến qua `set_name`).
- Lọc phụ kiện lúc tính giá: `BomOrchestrator._load_accessories` trong
  `alumglass/engine/bom_orchestrator.py` — đọc lựa chọn từ `self.inputs` theo tên biến; thiếu lựa chọn
  gom một lỗi `phu_kien_thieu_lua_chon:<mã bộ>`; dòng bị loại/thiếu ghi
  `accessory_selection_trace` + log `alumglass`. `prepare_price_context` chỉ tra giá kính, không gọi
  hàm này; `preview_bom` chạy trọn engine nên lọc/báo lỗi giống tính thật.
- Nhận diện lỗi phụ kiện dùng chung: `_accessory_selection_issue` /
  `_accessory_selection_block_message` / `_accessory_selection_row_error` trong
  `alumglass/public/js/quotation_dialog_core.js`; phân nhánh `phu_kien_thieu_lua_chon` (báo chọn ở
  mục «Tham số phụ kiện» kèm tên nhóm) với lỗi cấu hình `phu_kien_*` khác (báo mở bộ phụ kiện sửa).
- Không làm phiền khi mở dialog (`quotation_dialog_core.js` + `quotation.js`, build `2026-12-15f`):
  `_missing_accessory_selections()` tìm biến phụ kiện bắt buộc (`is_required`, nhóm «Phụ kiện»,
  không phải hệ thống) còn trống từ control dialog; fallback nhận vùng phụ kiện theo nhãn/tên kể
  cả «Loại khóa» (nhãn `khóa`); `_run_preview(false)` hoãn auto-preview và panel chỉ hiện lời nhắc
  trung tính; `_on_primary_action`/`_on_primary_action_standalone` chặn ngay kèm toast cam.
  `split_accessory_missing_selection_errors` / `is_accessory_missing_selection_message` /
  `result_has_accessory_config_error` lọc riêng nhóm thiếu lựa chọn khi hiển thị kết quả đã lưu —
  giữ nguyên cảnh báo lỗi cấu hình phụ kiện khác và không xoá trạng thái `Failed` trên dòng;
  `BOMDialog` (`render_results`, `_render_raw`, realtime, `_render_error`) dùng cùng helper nên mở
  «Kết quả tính giá» cũng chỉ nhắc nhẹ, còn `_calc_all_items` («Tính giá» toàn bộ) giữ nguyên báo
  lỗi đỏ. `get_variable_set_for_bom` trả thêm `group_label` và `usage` của biến để phân loại chắc
  chắn theo nhóm thật.
- Chặn ở mọi đường ghi kết quả: `_apply_result_to_row` (dùng chung cho Preview trong dialog, kết quả
  nền, nút **Tính giá** hàng loạt) và nhánh `standalone` của `_write_result_to_row` — có lỗi
  `phu_kien_*` thì đặt `al_calc_status = Failed`, ghi `al_calc_error`, **không** ghi
  `al_gia_ban`/`al_gia_vat`/`rate`, không đánh dấu kết quả thành công. `_on_primary_action`,
  `_on_primary_action_standalone` và `BOMDialog._apply_to_form_row` vẫn chặn không cho áp dụng.
- Nút **Tính giá** hàng loạt (`alumglass/alumglass/doctype/overrides/quotation.js`): cả nhánh đồng
  bộ và realtime gom lỗi phụ kiện vào `calc_issues` kèm tên dòng, toast đỏ và chỉ dẫn sửa lỗi rồi
  tính lại (không mời bấm Lưu khi còn lỗi).
- Chặn lưu phía máy chủ: `validate_accessory_selection_errors` trong
  `alumglass/api/quotation_events.py` (khai trong `doc_events["Quotation"]["validate"]` của
  `alumglass/hooks.py`) —— Lưu báo giá còn dòng có khoá `phu_kien_*` trong
  `al_bom_result.errors.bom_items` thì chặn, câu báo nêu dòng và việc cần làm.
- Ô chọn phía form (`alumglass/public/js/al_accessory_item.js`): lỗi máy chủ đọc từ
  `_server_messages` / `message` / `exc` (ưu tiên câu quyền); cache `_AL_ACCESSORY_VAR_CACHE` chỉ
  giữ biến Select **đã có lựa chọn**, biến chưa khai lựa chọn thì lần chọn lại gọi API tươi.
- Seed & patch: dữ liệu chung `alumglass/setup/accessory_draho.py`; seed
  `alumglass/setup/seed_demo_data.py`; patch `alumglass.patches.v1_0.seed_accessory_selection_draho`
  đăng ký `[post_model_sync]` trong `alumglass/patches.txt` — chạy `bench --site <site> migrate`
  cho site cũ (idempotent; chỉ trỏ `BOM-CDMQ-2C` sang bộ Draho nếu đang trống hoặc đang trỏ bộ cũ
  `ACC-CDMQ-2C`; không ghi đè bộ người dùng đã tự chọn).
- Kiểm tự động:
  - `python3 standalone_tests/test_accessory_selection.py` (validate, cảnh báo, engine, seed, patch, giá mẫu)
  - `node alumglass/tests/js/test_accessory_selection.js` (ô chọn, lỗi mạng/quyền/biến rỗng, lọc biến Select, cache)
  - `node alumglass/tests/js/test_quotation_glass_pick.js` (chặn áp dụng khi thiếu lựa chọn, câu lỗi cấu hình, 4 đường preview/bulk không ghi giá, cho phép khi đủ)
  - `node alumglass/tests/js/test_quotation_open_no_accessory_warn.js` (mở dialog Tham số BOM và Kết quả tính giá không tự cảnh báo/không auto-preview khi thiếu lựa chọn, fallback nhận «Loại khóa» không cần `group_label`, panel nhắc trung tính, vẫn chặn Áp dụng, lỗi cấu hình và «Tính giá» toàn bộ vẫn báo lỗi)
