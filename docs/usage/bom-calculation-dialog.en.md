---
title: "BOM Price Calculation on Quotation (Preview / Calculate dialog)"
contexts:
  - "Form/Quotation"
tags: [sales-crm]
doc_type: doctype
---

# BOM Price Calculation on Quotation

> This page describes the **screen layout** of the pricing windows.
> The canonical end-to-end guide (Vietnamese) is
> `docs/usage/tinh-gia-bao-gia.vi.md` — how to price, what "not saved yet" means,
> saving and printing are **not repeated here**.
>
> Architecture and rationale: `docs/design/preview-khong-ghi-db.md`.

## Opening the windows

Each quotation line has two small buttons at the right corner of the item-code
cell:

- **📐** opens **BOM Parameters** (double-clicking the row also opens it).
- **🖥️** runs **Preview price** directly; if no BOM is selected yet, the system
  asks you to open 📐 first.

When a row is expanded, both buttons — **📐 BOM Parameters** / **🖥️ Preview
price** — appear at the top of the expanded form. Buttons appear as soon as the
form opens with existing rows and are never duplicated when the grid re-renders.

## "Select BOM" section

Pick a **BOM** and a **BOM Version**. Below it, **Product info** shows read-only
cells in a 2-column layout: **BOM**, **Variable Set**, **Profile system**,
**Aluminum brand**, **Accessory set** (the BOM already holds its full structure
and item rows, so there is no separate "BOM Set" field). Each cell shows `name (code)`;
missing data shows **"—"**. Changing the BOM re-renders this section and the
parameter section in place (no new window, no flicker).

## Parameter section

- The parameter form is generated from the BOM's variable set, **3-column**
  layout. Each label shows its descriptive label plus the variable code in
  square brackets, e.g. *Chiều rộng (mm) [W_mm]* (never duplicated).
- **Input variables**: width/height, panel count, color, origin, thickness,
  surface… Dimensions used for pricing are **optional** — leaving one empty makes
  the system ignore that dimension when picking a price.
- **System variables** show their full label and default value and are
  **editable** (even ones flagged technical/hidden are shown in this block, and
  they never block automatic recalculation). The **↺ Restore system variable
  defaults** button resets them.
- **Product unit**: the quotation line uses `AL BOM.uom` → `AL Accessory Set.uom`
  (default **Bộ**), not the sales item's `Nos`/`Kg`; a valid user-chosen UoM is kept
  (`m`, `m2`, `Kg`…), only `""`/`Nos`/`nos`/`NOS`/`kg` count as unset, and changing
  the BOM resets the UoM to the new BOM. Material lines carry their own unit: the
  line's `uom` first, then the calculation method, then `Item.stock_uom` (aluminium
  `Kg`, glass `m2`); the UoM column has a tooltip distinguishing it from the
  product UoM.
- Some variables show a source note, e.g. *"ĐÃ RESOLVE từ …"* or
  *"Default · Resolve … khi chạy BOM"*.
- To add a parameter not in the variable set, use the **Extra variables** table
  (add/remove rows). The **Variable name** column picks from the variable
  catalogue; the **Type** column fills in automatically.

Changing any parameter triggers an automatic recalculation after a moment; a
yellow note appears while waiting: *"Tham số vừa đổi — đang tự động tính lại
giá..."*.

## "Glass per position" section

Every glass position has its own glass selector — always present, even when the
BOM has no default glass code.

- A **status line** under the selector says what is in use, e.g. *"Đã chọn: …"*,
  *"Đang dùng mã cố định trên BOM: … · Đổi được nếu khách chọn kính khác."*,
  *"Đang áp dụng kính mới — tự tính lại giá sau giây lát"*, or *"Chưa có mã kính —
  chọn kính cho vị trí này"*.
- A **price line** follows: *"Giá: …"*; a provisional price has a **≈** prefix and
  *(giá chốt khi tính lại xong)*; a missing price says why.
- Changing the glass code updates the price line and recalculates the whole line.

## "Color" section

Grouped by material type (aluminium / glass / accessories / auxiliary). Positions
with a configurable colour get a colour selector; positions with a fixed colour do
not.

## Result tables

Both the 📐 window and the 🖥️ window use the **same layout**:

1. **Summary (for 1 set)**: selling price (pre-VAT / set), selling price
   (VAT-inclusive / set), total cost / set, profit / set, area (m²) / set,
   weight (kg) / set, material line count.
2. **Material lines** (collapsible) — the full **20 columns**, in the same order
   and using the same calculation as the **Material lines** table in Pricing
   Center: **STT · Bucket · Item code · Item name · Width (mm) · Height (mm) ·
   Thickness (mm) · Qty · Total Qty · Total Length · Unit weight · Weight ·
   Unit · Color · Source · Install position · Cut angle · Note · Unit price ·
   Amount**.
   - The table scrolls horizontally when the window is narrow; column headers
     are centred; **Total Length** has the sub-unit *m · long stock*, **Weight**
     has *kg · Qty*, with tooltips explaining **Qty**, **Total Qty**,
     **Unit weight**, **Total Length**, **Weight**.
   - Rows are grouped dynamically by cost bucket code (`cost_bucket`, in order
     of appearance). Each group header shows the bucket's **human-readable
     label** from **AL Cost Bucket** metadata (fallback: the code; no code:
     **"Chưa phân nhóm"**), the material-line count and the group's total
     **Amount**. The per-row **Bucket** column still shows the bucket code,
     with the label as tooltip.
   - The **STT** column numbers 1, 2, 3… in the order the rows are displayed
     (group headers are not numbered).
   - **Width / Height / Thickness**: glass fills **Width** and **Height**, not
     **Thickness**; long aluminium fills length in **Width** and thickness in
     **Thickness**; counted accessories fill **Qty** and **Total Qty**
     (Width/Height are **"—"**). Aluminium thickness can come from the BOM's
     thickness variable when a line leaves it empty (all 3 dialog paths).
   - **Qty** = quantity per set; **Total Qty** = Qty × the quotation line
     quantity; **Total Length (m)** = length (mm) × Total Qty / 1000 (long
     stock only; 2D glass sheets show **"—"**).
   - **Unit weight** is the unit weight (kg/m) of long stock, shown **bare**;
     lines without weight show **"—"**. **Weight** follows the Pricing Center
     rules: long stock = Total Length (m) × Unit weight (kg/m); glass = Width ×
     Height × Total Qty / 1,000,000; counted accessories = Total Qty. Empty/0
     values show **"—"**.
   - **Unit price** = item unit price; **Amount** = line amount × the quotation
     line quantity. Numbers/currency use Vietnamese formatting like the other
     tables.
   - **Scope note under the table**: Qty is per BOM for 1 set; Total Qty/Amount
     per row and the group total are for **N units** (N = quotation line
     quantity); the summary bar above and the Totals by cost bucket table below
     are both for **1 set**. When N ≠ 1, the table title appends *for N units*;
     when N = 1, the note drops the N-scope clauses to stay short.
3. **Totals by cost bucket** (collapsible) — 5 columns: **STT · Bucket code ·
   Description · Amount / set · Unit**; the title states *(for 1 set)*.
   **Description** is the bucket's human-readable label (same AL Cost Bucket
   metadata, fallback to the code); **Unit** is always `VNĐ` because these are
   money totals per bucket (never derive `m2` from the bucket name).
4. **Manufacturing costs** (collapsible) — 5 columns: **Item · Formula ·
   Explanation · Value · Unit**. Subtotal rows are bold on amber. The
   **Explanation** column shows the step-by-step trace, e.g.
   *"8% × TONG_VL(1,000,000) = 80,000"*.

Each material line has a **"Why this number?"** button that explains the result
currently shown, including unsaved results. Clicking the **Item code** (or the
**"Chưa tra được mã"** status when the line has a code to explain) also opens
the code-lookup explanation; lines without a code that cannot be explained stay
plain text, not links.

The **🖥️ Preview price** window adds formula/explanation detail per cost row. At
the top it states the result is for viewing only and not yet written to the
quotation; the two buttons are **Apply to line** / **Close**. **Apply to line**
is dim until a result exists.

## Large BOMs — background calculation

- Small/medium BOMs calculate immediately.
- Large BOMs are queued: the window shows a waiting panel. The result appears
  automatically when done, **only while the window stays open**, with the
  notification *"Tính giá xong — chưa lưu vào báo giá."*
- If the window was closed before the result arrived, it does **not** reopen by
  itself — reopen it with **🖥️**.
- If it takes too long, close the window and click the calculate button again.

## Notes

- Prices follow the **frozen BOM Version**: later configuration changes do not
  alter a quotation already priced.
- Do not edit the price cells or the result table on the line — they are computed
  values.
- The reproducibility snapshot is created only when the quotation is **submitted**,
  not on every calculation.
- Saving and printing rules: see the canonical guide
  `docs/usage/tinh-gia-bao-gia.vi.md`.
