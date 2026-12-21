---
title: "Item làm master data — Mã sản phẩm (AL BOM / Bom Set / Accessory Set)"
contexts:
  - "Form/AL BOM"
  - "Form/AL BOM"
  - "Form/AL Accessory Set"
tags: [khac]
doc_type: design
---

# Item làm master data — Mã sản phẩm (AL BOM / Bom Set / Accessory Set)

> **Job:** `2026-08-22_quotation-dialog-row-vars` (phần P2 data-model)
> **Trạng thái:** Implemented 2026-08-23 · **PA B đã chốt** (Owner 2026-08-23) ·
> chờ Owner verify migrate alumglass-dev

## Quyết định (đã chốt với Owner)

1. **AL BOM:** TÁI DÙNG `representative_item` (Link → Item có sẵn) — đổi label
   thành **"Mã sản phẩm"**, get_query lọc Item Group `SAN_PHAM` + group con
   (**PA B**). KHÔNG tạo field mới.
2. **Item Group `SAN_PHAM`** (tên tiếng Việt "Sản phẩm hoàn chỉnh"):
   tạo trong `setup/seed_demo_data.py` `_item_groups()` và
   `setup/sample_data_import.py` `BASE_ITEM_GROUPS`. **Giữ tên code `SAN_PHAM`**
   (Owner chốt) — nhất quán với NHOM_PROFILE/NHOM_XINGFA/KINH, tên tiếng Việt
   trong description. **Cập nhật 2026-12-19:** `SAN_PHAM` là nhóm **LÁ**
   (`is_group = 0`) vì 18 Item sản phẩm thuộc trực tiếp nhóm này (ERPNext lọc
   Item Group theo `is_group = 0`); trước đây `is_group = 1` chỉ dùng làm group
   cha. `mau_data.md` không có `SAN_PHAM` — group này do seed/import tạo.
3. **Bom identity:** `item_code + brand + profile_system`. AL BOM vốn đã có
   `brand` + `profile_system` → chỉ thêm `item_code` cho đủ bộ.
4. **AL BOM + AL Accessory Set:** thêm field `item_code` (Link → Item, label
   "Mã sản phẩm", get_query lọc `SAN_PHAM` + group con).
5. **Filter "Mã sản phẩm" = PA B** (Owner chốt 2026-08-23): server-side
   whitelisted method `alumglass.api.product_item_query` trả Item thuộc
   `SAN_PHAM` + mọi group con. Thay filter JS đơn giản `{item_group: "SAN_PHAM"}`.

## Data model

| DocType | Field | Thay đổi |
|---|---|---|
| AL BOM | `representative_item` | Label "Representative Item" → **"Mã sản phẩm"** (giữ fieldname, giữ reqd). Description cập nhật. |
| AL BOM | `item_code` | **Mới** — Link → Item, label "Mã sản phẩm", in_list_view, sau `set_name`. |
| AL Accessory Set | `item_code` | **Mới** — Link → Item, label "Mã sản phẩm", in_list_view, sau `set_name`. |
| Item Group | `SAN_PHAM` | **Mới** — parent "All Item Groups", is_group=0 (nhóm lá, từ 2026-12-19), description "Sản phẩm hoàn chỉnh…". |
| Item | 18 mã sản phẩm (`CDMQ-1C` … `CST-4C`, kể cả mã `+ FIX`) | `Item Group = SAN_PHAM`, `is_stock_item = 0`; nạp idempotent qua `setup/sample_products.py` + patch `v1_0.sync_sample_master_data_20261219`. |
| Item / AL Glass Master / Item Price | 10 Item kính đại diện (`KINH-01`…`KINH-10`) | **Cập nhật 2026-12-21 (Owner):** `KINH-01`…`KINH-10` chỉ là **mã kính đại diện** theo vị trí — `Item.item_group = KINH`, `al_is_glass_representative = 1`, **không** gán `Item.al_glass_master` (để trống), **không** có `AL Glass Master`/`Item Price` cùng mã. `AL Glass Master` chỉ chứa mã kính chuẩn/thực tế (`KINH-LOWE-24`, `KINH-DON-8`…); lúc tính giá người dùng nhập mã kính thực tế, hệ thống tra `AL Glass Master` theo mã thực tế đó. Bản cũ lỡ tạo `AL Glass Master`/`Item Price` `KINH-xx` được dọn bởi `cleanup_glass_representative_artifacts` (patch 2026-12-19 / 2026-12-21), giữ nguyên glass master/Item Price chuẩn khác. Item mẫu mã cũ `KINH_01`…`KINH_10` (gạch dưới) được `migrate_legacy_glass_representative_items` đổi tên sang `KINH-01`…`KINH-10` (gạch nối) qua `rename_doc` (gộp nếu mã mới đã có), chỉ đụng Item đúng dấu hiệu dữ liệu mẫu. |
| AL Bom Item | `supplier_location` (Nơi cấp) | **Cập nhật 2026-12-21:** đổi từ Data sang Select `CT`/`NM` (`CT` — Công trình, `NM` — Nhà máy; cho phép trống), đồng bộ với `AL Accessory Item`. Patch chuẩn hoá giá trị cũ viết đầy đủ/khác hoa thường về `CT`/`NM`. |
| AL Bom Item | `default_color` (Màu đại diện mặc định) | **Cập nhật 2026-12-21:** form không còn lọc theo cờ `Màu đại diện` — mọi `AL Color Standard` đều chọn được (cùng bỏ lọc ở `AL Accessory Item`). |

`get_query` cho cả 3 field trỏ tới server-side method **`alumglass.api.product_item_query`**
(qua `frm.set_query` trong doctype JS — xem bên dưới).

## Vì sao filter là server-side query method, không phải filter JS đơn giản

- **PA B (Owner chốt):** filter `SAN_PHAM` + mọi group con của nó. Filter JS
  `{item_group: "SAN_PHAM"}` chỉ lấy đúng group (không gồm group con) → không đủ.
- **DocField v14 KHÔNG có cột `get_query`** (kiểm tra `docfield.json` không có
  fieldname này) → không thể persist `get_query` trong file doctype JSON.
- → Đặt `frm.set_query("representative_item"/"item_code", ...)` trả
  `{query: "alumglass.api.product_item_query"}` trong `al_bom.js` /
  `al_bom.js` / `al_accessory_set.js`. Method này follow đúng contract
  `erpnext.controllers.queries.item_query` (whitelisted + validate_and_sanitize_search_inputs,
  nhận `(doctype, txt, searchfield, start, page_len, filters, as_dict)`) nên hoạt
  động với `frappe.desk.search.search_widget`.

## Method `alumglass.api.product_item_query`

- Bước 1: `frappe.db.exists("Item Group", "SAN_PHAM")`; nếu có → lấy cached doc
  root (có `lft`/`rgt`), query các Item Group có `lft > root.lft AND rgt < root.rgt`
  (descendants). Gộp thành `[SAN_PHAM] + descendants`.
- Bước 2: `frappe.get_all("Item", filters={"item_group": ["in", group_names],
  "disabled": 0, "has_variants": 0})`.
- Bước 3: lọc theo `txt` trên `name`/`item_name`.
- SAN_PHAM chưa có group con / chưa có Item → trả `[]` (không crash). Đã verify
  bằng probe (tạm insert 1 Item vào SAN_PHAM rồi rollback → method trả đúng item đó).

## ⚠ Dữ liệu cũ — NHOM-XINGFA không thuộc SAN_PHAM (đã chốt)

`BOM-CDMQ-2C.representative_item = NHOM-XINGFA` thuộc group `NHOM_XINGFA` (Item
đại diện VẬT LIỆU nhôm), KHÔNG phải sản phẩm hoàn chỉnh.

- **Cập nhật 2026-12-19 (Owner):** BOM mẫu được trỏ lại đúng mã sản phẩm —
  `BOM-CDMQ-2C` và `BOM-CDMQ-2C-XF55` → `CDMQ-2C + FIX`, `BOM-CDMQ-4C` →
  `CDMQ-4C + FIX` (cả trong `representative_item` lẫn snapshot phiên bản BOM).
  Patch chỉ đổi khi giá trị đang là giá trị cũ/trống; giá trị người dùng đã tự
  sửa giữ nguyên.
- **Quyết định Owner (PA B):** method `product_item_query` vẫn chỉ trả Item
  thuộc `SAN_PHAM` + group con — không mở rộng cho item ngoài dây.

## Item Group name = code

Item Group chuẩn ERPNext chỉ có `item_group_name` (unique, hiển thị). Theo
convention app (NHOM_PROFILE, NHOM_XINGFA, KINH…) đặt group name = **code**
(`SAN_PHAM`) — vừa làm key filter trong get_query, vừa hiển thị trên tree.
Tên tiếng Việt "Sản phẩm hoàn chỉnh" ghi trong `description`. **Owner đã chốt
giữ code `SAN_PHAM`** — không đổi tên.

## Files

- `alumglass/setup/seed_demo_data.py` — `_item_groups()` thêm group SAN_PHAM
- `alumglass/alumglass/api/__init__.py` — `product_item_query` (server-side query method)
- `alumglass/al_bom_engine/doctype/al_bom/al_bom.json` + `al_bom.js`
- `alumglass/al_bom_engine/doctype/al_bom/al_bom.json` + `al_bom.js`
- `alumglass/al_bom_engine/doctype/al_accessory_set/al_accessory_set.json` + `al_accessory_set.js`
