# Hướng dẫn chọn mã vật tư cho dòng BOM

Áp dụng cho cấu hình dòng vật tư trong **Bộ BOM** (`AL BOM`, bảng con **Dòng vật tư**) theo
yêu cầu nghiệp vụ ngày 15/12/2026: gọn lại các ô chọn mã và chọn đúng mã theo điều kiện (độ dày
kính, loại kính, kích thước…).

Tài liệu gồm hai phần: **Hướng dẫn sử dụng** (nhãn trên màn hình) và **Dành cho quản trị kỹ thuật**
(tên ô trong cơ sở dữ liệu và chi tiết kỹ thuật).

## PHẦN I — HƯỚNG DẪN SỬ DỤNG

### 1. Cấu trúc mới trong một câu

Mỗi dòng BOM có **Cách chọn mã** chỉ còn 2 lựa chọn:

| Lựa chọn | Khi nào dùng |
| --- | --- |
| **Mã cố định** | Dòng luôn dùng đúng một **Mã hàng**. |
| **Theo quy tắc** | Hệ thống tự chọn mã theo quy tắc ở màn `AL Rule` (**Quy tắc chọn mã**). |

Quy tắc tự khai dữ liệu đem tra ở **một nơi duy nhất** là `AL Rule`:

- **Tra theo**: biến đem tra, chọn từ **Thư viện biến**;
- **Phạm vi dữ liệu tra**: máy tự suy theo nhóm của biến — biến của một dòng BOM thì lấy dữ liệu
  của dòng đó; biến còn lại lấy thông số của cả lượt tính (ví dụ Chiều cao, Chiều rộng).

Trên dòng BOM chọn **Theo quy tắc**:

- chọn **Quy tắc chọn mã** — danh sách chỉ mời quy tắc đang bật có **Loại kết quả** = **Mã vật
  tư**;
- nếu quy tắc lấy dữ liệu theo dòng: chọn **Lấy dữ liệu từ dòng** — ô chọn hiện rõ trên form,
  danh sách lấy từ chính các dòng trong bộ và hiển thị tên dòng;
- nếu quy tắc dùng thông số của cả lượt tính: để trống ô **Lấy dữ liệu từ dòng**.

Không còn chế độ dùng biểu thức điều kiện chọn mã và không còn khối "Nâng cao" như trước.

### 2. Các mục đã bỏ khỏi dòng BOM

Các ô chết hoặc không còn dùng đã được bỏ: biểu thức điều kiện chọn mã, ô cho phép khách ghi đè
lựa chọn, nhóm hàng thay thế, hàng thay thế dự phòng, loại giá/bảng giá/giá cố định/phí cắt, và ô
tiền tố ngữ cảnh cũ. Cờ **Yêu cầu tiền tố ngữ cảnh? (cờ cũ)** trên **Nhóm vật tư** được giữ lại
nhưng không còn tác dụng với dòng BOM.

Các ô được giữ và có mô tả tiếng Việt đầy đủ trên form: Mã dòng, Nhóm vật tư, Tên dòng, Đang dùng,
Điều kiện hiện dòng, Nhóm chi phí, Cách chọn mã, Mã hàng, Kính đại diện, Quy tắc chọn mã, Lấy
dữ liệu từ dòng, khối hướng dẫn quy tắc, Công thức rộng, Công thức cao, Công thức số lượng, vùng
nút Chọn công thức, Phương pháp tính số lượng, Biến phụ, Mã hàng đại diện tra giá, Mã kính mặc
định, Màu đại diện mặc định, Nơi cấp vật tư, Vị trí lắp đặt, Góc cắt, Ghi chú.

**Kính đại diện** (từ 2026-12-19; cập nhật 2026-12-21): ô này **chỉ hiện trên dòng thuộc nhóm
vật tư kính** (nhóm có tích **Là nhóm kính?** trong AL Material Category); dòng nhôm/phụ kiện không
hiện và nếu cố tích qua dữ liệu/API thì khi lưu hệ thống chặn kèm câu nói rõ dòng cần bỏ tích.
Dòng kính mới mặc định tích ô này và điền `KINH-01`; khi tích, ô **Mã hàng** chỉ cho chọn các Item
kính đại diện (`KINH-01`…`KINH-10`, Item có tích `Kính đại diện`). Bỏ tích để nhập mã kính chính
xác như trước. Site đã chạy bản trước dùng mã cũ `KINH_01`…`KINH_10` (gạch dưới) được patch đổi
tên sang `KINH-01`…`KINH-10` (gạch nối) và giữ tham chiếu dòng BOM đã có.

Các mã `KINH-xx` **chỉ là mã đại diện** theo vị trí: ⛔ có `AL Glass Master` cùng mã, ⛔ gắn
`Item.al_glass_master`, ⛔ có `Item Price` mẫu. `AL Glass Master` chỉ chứa mã kính chuẩn/thực tế
(`KINH-LOWE-24`, `KINH-DON-8`…). Lúc lập báo giá, người dùng nhập mã kính thực tế theo từng vị
trí; hệ thống tra `AL Glass Master` theo chính mã thực tế đó để lấy độ dày/loại kính và tra các mã
vật tư liên quan (keo, nẹp…).

**Nơi cấp vật tư** (từ 2026-12-21): chọn `CT` (**Công trình**) hoặc `NM` (**Nhà máy**); để trống
nếu không dùng. **Màu đại diện mặc định** (`default_color`): danh sách hiện **mọi** màu trong
`AL Color Standard` (không còn lọc theo cờ **Màu đại diện**); muốn dùng mã màu chưa có thì tạo bản
ghi `AL Color Standard` rồi chọn.

Lưu ý: **Phương pháp tính số lượng** và **Biến phụ** vẫn được giữ vì bước tính số lượng của hệ
thống đọc chúng.

### 3. Các bước cấu hình một dòng chọn mã theo điều kiện

#### Bước 1 — Chuẩn bị dòng nguồn dữ liệu

Với quy tắc theo dòng kính, bộ BOM cần có dòng kính (nhóm vật tư có tích **Là nhóm kính?**). Mỗi
vị trí kính là một dòng riêng (ví dụ Kính trên, Kính dưới, Kính cánh). Lúc lập báo giá/sản xuất,
người dùng chọn kính thật cho từng vị trí trong hộp thoại "Kính theo vị trí"; hệ thống lấy độ dày
và loại kính từ kính đã chọn ở đúng vị trí đó.

⚠ Dòng kính **chưa được chọn kính** không có dữ liệu kính thật — hệ thống báo "thiếu dữ liệu" và
dòng chọn mã không ra mã, chứ không âm thầm tra bằng 0.

#### Bước 2 — Tạo quy tắc trên `AL Rule`

1. Mở `AL Rule`, đặt **Loại kết quả** = **Mã vật tư**, **Đang dùng?** = bật.
2. Chọn **Kiểu quy tắc**:
   - **Tra theo dải**: mỗi dòng con có **Từ**, **Đến** (bỏ trống ở dòng cuối = trở lên), **Mã vật
     tư**. Biên là nửa mở `[Từ, Đến)`; hai dải chạm biên hợp lệ, dải trên thắng.
   - **Tra theo bảng**: mỗi dòng con có **Giá trị** và **Mã vật tư**. So khớp bỏ khoảng trắng thừa,
     không phân biệt hoa/thường; số và chuỗi số khớp nhau; dòng đầu tiên khớp thắng.
   - **Hằng số**: chỉ dùng khi **Loại kết quả** = **Số**; không dùng cho **Mã vật tư** — chọn mã
     phải theo dải hoặc bảng.
3. Chọn ô **Tra theo** và **Tên dữ liệu đem tra**, ví dụ:
   - Độ dày kính: nhãn **Độ dày kính**, đơn vị `mm`;
   - Loại kính: nhãn **Loại kính**;
   - Chiều cao cửa: nhãn **Chiều cao** (lấy thông số cả lượt tính).
4. Lưu quy tắc. **Phạm vi dữ liệu tra** tự suy từ nhóm của biến; không cần sửa tay.

#### Bước 3 — Gắn quy tắc vào dòng BOM

1. Mở bộ BOM, mở rộng dòng cần chọn mã theo quy tắc.
2. Đặt **Cách chọn mã** = **Theo quy tắc**.
3. Chọn **Quy tắc chọn mã** (chỉ mời quy tắc đang bật có Loại kết quả = Mã vật tư).
4. Nếu quy tắc lấy dữ liệu theo dòng: chọn dòng nguồn ở ô **Lấy dữ liệu từ dòng**. Ô hiển thị tên
   dòng; nếu dòng nguồn phải là dòng kính mà bạn chọn dòng khác, khối hướng dẫn quy tắc báo ngay.
5. Nút **Thử tra** dưới khối hướng dẫn: nhập/sử dụng giá trị hiện tại của dòng nguồn để xem quy
   tắc khớp dải/bảng nào và ra mã gì. Nút **Xem quy tắc** mở form `AL Rule` ở tab mới.
6. Lưu bộ BOM. Khi lưu, hệ thống **chặn** nếu quy tắc không tồn tại, không phải loại Mã vật tư
   hoặc đang tắt; **cảnh báo (không chặn)** nếu quy tắc chưa khai **Tra theo**, quy tắc theo dòng
   thiếu dòng nguồn, dòng nguồn không còn trong bộ, biến không đọc được ở bước chọn mã, hoặc biến
   kính mà dòng nguồn không phải dòng kính.

### 4. Ví dụ cụ thể

#### Ví dụ A — Chọn nẹp theo độ dày kính (Tra theo dải)

Bộ có 2 dòng kính Kính trên và Kính dưới, 2 dòng nẹp Nẹp trên và Nẹp dưới.

1. Rule `RULE-NEP-GLASSTHICK`:
   - Kiểu quy tắc = Tra theo dải; Loại kết quả = Mã vật tư; đang bật.
   - Tra theo = biến Độ dày kính; nhãn **Độ dày kính**; đơn vị `mm`.
   - Các dòng: Từ 0 → Đến 10.38 ⇒ `C3209-20`; Từ 10.39 → Đến 16 ⇒ `C3210-20`; Từ 16.01 → Đến
     (trống) ⇒ `C3211-20`.
2. Dòng Nẹp trên: Cách chọn mã = Theo quy tắc; Quy tắc chọn mã = `RULE-NEP-GLASSTHICK`; **Lấy dữ
   liệu từ dòng** = Kính trên.
3. Dòng Nẹp dưới: cùng quy tắc; **Lấy dữ liệu từ dòng** = Kính dưới.
4. Lúc báo giá, người dùng chọn kính 8 mm cho Kính trên và 10 mm cho Kính dưới ⇒ Nẹp trên ra
   `C3209-20`, Nẹp dưới ra `C3210-20`. Đổi kính chỉ ở một vị trí ⇒ chỉ dòng nẹp tương ứng đổi mã.

#### Ví dụ B — Chọn keo theo loại kính (Tra theo bảng)

1. Rule `RULE-KEO-GLASSTYPE`: Kiểu quy tắc = Tra theo bảng; Loại kết quả = Mã vật tư; Tra theo =
   biến Loại kính; nhãn **Loại kính**.
2. Bảng tra: `LOWE` ⇒ `KEO-TT-01`; `DON` ⇒ `KEO-TT-02`.
3. Dòng Keo trên: Cách chọn mã = Theo quy tắc; Quy tắc = `RULE-KEO-GLASSTYPE`; Lấy dữ liệu từ
   dòng = Kính trên.
4. Kính trên có loại kính `LOWE` (dữ liệu có thể lưu `" lowe "` — vẫn khớp) ⇒ dòng keo ra
   `KEO-TT-01`.

#### Ví dụ C — Quy tắc dùng thông số của cả lượt tính

Rule `RULE-BANLE-QTY` khai Tra theo = biến Chiều cao (nhóm thông số nhập; nhãn **Chiều cao**). Dòng
chọn mã dùng quy tắc này chỉ cần chọn Quy tắc, **để trống Lấy dữ liệu từ dòng**. Hệ thống tự lấy
Chiều cao của lượt tính; nếu thiếu, dòng báo "chưa có Chiều cao cho lượt tính này".

#### Ví dụ D — Quy tắc theo dòng đọc dữ liệu dòng KHÁC không phải kính

Rule khai Tra theo = biến Mã hàng (lấy theo dòng), bảng tra `NHOM-01` ⇒ `NEP-8`. Dòng chọn mã trỏ
**Lấy dữ liệu từ dòng** = dòng nhôm Nhôm trên (dòng Mã cố định có Mã hàng = `NHOM-01`). Hệ thống
dựng dữ liệu dòng cơ bản trước khi chọn mã nên đọc được Mã hàng, Phương pháp tính số lượng, đơn
giá… của dòng nguồn.

### 5. Giới hạn cần biết

- Quy tắc đọc theo dòng chỉ đọc được dữ liệu có ở bước chọn mã: dữ liệu kính của dòng kính đã
  chọn kính (độ dày, loại kính, diện tích tối đa, tên kính, loại kính) và dữ liệu dòng cơ bản
  (trọng lượng, đơn giá, phương pháp tính số lượng, mã hàng, có trọng lượng, màu, nơi cấp vật tư,
  vị trí lắp đặt, góc cắt, ghi chú). **Không** đọc được kết quả tính ra sau bước chọn mã như
  chiều rộng, chiều cao, số lượng, thành tiền.
- Một quy tắc chỉ khai một biến tra. Cần chọn theo nhiều điều kiện/kết hợp biểu thức thì tách
  thành quy tắc khác nhau hoặc dùng công thức.
- Khi dòng nguồn là dòng kính, kính của vị trí đó phải được chọn (mặc định trên dòng hoặc trong
  hộp thoại "Kính theo vị trí"). Chưa chọn thì dòng chọn mã báo thiếu dữ liệu, không ra mã.

---

## PHẦN II — DÀNH CHO QUẢN TRỊ KỸ THUẬT

### A. Tên trường và giá trị lưu

- Trên dòng BOM (`AL Bom Item`): Cách chọn mã → `item_selection_mode` (`Fixed` = Mã cố định,
  `Rule` = Theo quy tắc); Mã hàng → `item_code`; Quy tắc chọn mã → `item_rule` (Link `AL Rule`);
  Lấy dữ liệu từ dòng → `rule_input_row` (lưu `slug`, hiển thị tên dòng); khối hướng dẫn →
  `rule_help_html`; Mã hàng đại diện tra giá → `price_base_item`; Công thức rộng/cao/số lượng →
  `width`/`height`/`qty`; Phương pháp tính số lượng → `calc_pattern`; Biến phụ → `input_vars`.
- Trên `AL Rule`: Tra theo → `input_variable`; Phạm vi dữ liệu tra → `input_scope` (`ROW` /
  `GLOBAL`, tự suy theo nhóm của biến: nhóm `Row Literals` ⇒ `ROW`, còn lại ⇒ `GLOBAL`); Loại
  kết quả → `result_type` (`NUMBER` / `ITEM`); Kiểu quy tắc → `rule_type`
  (`CONSTANT`/`THRESHOLD`/`LOOKUP`).
- Đã bỏ khỏi `AL Bom Item`: `item_selection_mode = Formula`, `item_condition_formula`,
  `rule_input_expr`, `allow_sales_override`, `override_item_group`, `allow_substitute`,
  `substitute_item_group`, `item_fallback`, `price_type`, `price_list`, `fixed_price`,
  `cut_fee_pct`, `ctx_inject_prefix`. Cột DB cũ không bị DROP (giữ dữ liệu để đối chiếu/khôi phục
  nếu cần).
- Cờ `requires_ctx_inject_prefix` trên `AL Material Category` vẫn còn nhưng không còn được dòng
  BOM dùng.
- `calc_pattern` và `input_vars` được giữ vì bước B3 của engine đọc chúng để tính số lượng.

### B. Chọn mã theo quy tắc — mô hình một khai báo

Quy tắc khai `input_variable` + `input_scope`; dòng BOM chọn `rule_input_row` khi `ROW`. Khi lưu
`AL BOM`, `assert_item_rules_hop_le` chặn quy tắc không tồn tại / sai loại / đang tắt và nêu
tên quy tắc (không phơi mã nội bộ trừ khi cần định vị quy tắc không tồn tại); `_warn_rule_input_row`
cảnh báo các trường hợp mất mã âm thầm (chưa khai Tra theo, thiếu dòng nguồn, dòng nguồn không còn
trong bộ, biến không đọc được ở bước chọn mã, biến kính mà dòng nguồn không phải dòng kính).
`AL BOM._validate_child_formulas` dùng `_cross_row_known_fields()` là superset gồm
`FORMULA_FIELDS`, row literal đang bật và `ENGINE_SYNTHETIC_FIELDS` (`unit_qty`, `total_qty`,
`line_total`).

### C. Sửa lỗi chính xác khi chọn mã theo kính

- Cache kết quả chọn mã đổi sang khoá chuẩn hoá `(mã quy tắc, giá trị đã chuẩn hoá)`: phân biệt
  `0` với `False`, `None` với chuỗi rỗng; `"10"` và `10` dùng chung kết quả; chuỗi khác
  hoa/thường/khoảng trắng dùng chung khoá.
- LOOKUP so khớp bỏ khoảng trắng thừa, không phân biệt hoa/thường, số ↔ chuỗi số; áp dụng chung
  cho engine, "Thử tra" và câu mô tả khớp.
- Dữ liệu dòng cơ bản được dựng **trước** bước chọn mã: quy tắc ROW trỏ dòng không phải kính (như
  `item_code` của dòng nhôm) đọc được ngay, không phụ thuộc thứ tự dòng.
- Dòng kính chưa chọn kính được đánh dấu rõ thay vì mang giá trị giữ chỗ 0/""; quy tắc ROW báo
  thiếu nguồn (`dòng nguồn không có dữ liệu`) thay vì tra bằng 0.
- `scrap_pct` bỏ khỏi danh sách biến theo dòng engine nạp ở bước chọn mã.

Dữ liệu dòng kiểu kính đọc được: `total_thick_mm`, `glass_thick`, `glass_type`, `max_area_m2`,
`glass_name`, `glass_type_name`; dữ liệu dòng cơ bản: `weight_per_unit`, `unit_price`,
`calc_pattern`, `item_code`, `has_weight`, `color`, `supplier_location`, `install_position`,
`cut_angle`, `note`. Không đọc được `width`, `height`, `qty`, `unit_qty`, `total_qty`,
`line_total` vì là kết quả tính sau bước chọn mã. `glass_thick` vẫn là alias của `total_thick_mm`
trong engine.

### D. Chuyển dữ liệu cũ (patch migrate)

Chạy `bench migrate` sẽ tự áp 2 patch mới:

1. **`v1_0.simplify_bom_item_selection`** (`pre_model_sync`, chạy trước khi đồng bộ JSON DocType):
   - dòng có `item_selection_mode = Formula`: có `item_code` ⇒ `Fixed`; không có `item_code` nhưng
     có `item_rule` ⇒ `Rule`; còn lại ⇒ `Fixed` (có ghi log các dòng không có mã lẫn quy tắc);
   - dòng có `rule_input_expr = items.<dòng>.<cột>`: điền `rule_input_row` (nếu trống) theo
     `<dòng>`; với quy tắc chưa khai `input_variable`, điền `input_variable` theo `<cột>`
     (`glass_thick` → `total_thick_mm` nếu danh mục có tên chuẩn), `input_scope`, `input_label` —
     chỉ khi mọi dòng dùng quy tắc cùng một biến và biến dòng đọc được ở bước chọn mã;
   - biểu thức sai dạng, cột không có trong `AL Variable Library`, nhiều cột khác nhau… ⇒ ghi log
     và bỏ qua, **không chặn migrate**; sửa tay trên form theo cảnh báo khi lưu bộ BOM;
   - patch idempotent (chạy lại không ghi thêm), chỉ điền ô đang trống, giữ khai báo quy tắc đã
     có.
2. **`v1_0.cleanup_bom_item_formula_fields`** (`post_model_sync`): xoá bản ghi `AL Formula Field`
   của `AL BOM / items` cho 2 field đã gỡ (`item_condition_formula`, `rule_input_expr`).
   Không đụng field công thức khác (`width`, `height`, `qty`, `show_condition`).

### E. Ghi chú vận hành còn lại

- `alumglass/patches/v28_14/seed_variable_catalog.py` và `seed_bom_profile.py` (ngoài phạm vi đợt
  sửa này) vẫn còn tham chiếu `item_condition_formula` / `rule_input_expr`; patch dọn ở mục D xoá
  bản ghi `AL Formula Field` sau seed, nhưng nên cập nhật 2 tệp seed ở việc riêng để bản cài mới
  không tạo lại rồi xoá.
- `seed_demo_data.py` đã dùng mô hình mới: các quy tắc mẫu khai `input_variable`/`input_scope`/
  `input_label`, dòng chọn mã mẫu dùng `rule_input_row`.
- Cờ `requires_ctx_inject_prefix` trên `AL Material Category` không còn được dòng BOM dùng; cần
  quyết định giữ làm tài liệu hay gỡ ở việc dọn danh mục.
