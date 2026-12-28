---
title: "AlumGlass quotation & material reports (Print Format)"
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

# AlumGlass quotation & material report Print Formats

Six Print Formats are available for a **Quotation**. All of them read the
**stored calculation results** on the Quotation and its items — they never
recalculate prices.

| Print Format | Purpose |
|---|---|
| **Báo giá AlumGlass** | Customer-facing quotation: ALUMGLASS header, recipient/project/address, item table (photo, customer code — falls back to product code when empty, product code, full description incl. glass/hardware parameters, **Width (mm)**, **Height (mm)**, qty, UoM, unit price, amount); text columns left-aligned, numbers/money/dates right-aligned; subtotal, VAT, grand total, terms, signature. |
| **Tổng hợp chi tiết vật tư AlumGlass** | Materials across the whole quotation **aggregated by item code** (not per product), grouped by aluminium / glass / hardware / auxiliary materials; columns **Width (mm) / Height (mm) / Thickness (mm)** (aluminium: length in Width, thickness in Thickness; glass: Width × Height, no Thickness), **Total Qty → Total Length** (aluminium / linear materials = Width × Total Qty / 1000, **in metres (m)**; 2D glass shows «—», no Total Length), **Weight** (plain number, no unit: aluminium / linear materials = Total Length (m) × Unit weight (kg/m); glass = Width × Height × Total Qty / 1,000,000; counted hardware / auxiliary materials = Total Qty), **UoM**, **Colour**, **Supplier**, **Install position**, **Cut angle**; group subtotals and grand total. |
| **Phân tích nhóm chi phí AlumGlass** | Two sections in order: **Cost breakdown by group** on top (materials, labour, machine, overhead, profit, total), **Full cost structure (from the costing template)** below (aluminium/glass/hardware/auxiliary materials, manufacturing/installation labour, overhead, cost, profit, VAT, selling price); adds a **Colour** column; labels come from AL Cost Bucket / cost template (no raw codes). |
| **Tổng hợp nhôm AlumGlass** | 1D aluminium cut list — one row per cut bar per product (not merged across products), with colour, **cut angle**, kg/m, weight, supplier, install position. |
| **Ghi chú chung** | **Supplier** shows readable labels in every report/print/Excel: `CT` → **Công ty**, `NM` → **Nhà máy**; other values stay verbatim. **Total Length** is only for linear materials, **in metres (m)** = Width × Total Qty / 1000 (aluminium / linear materials); 2D glass shows «—». **Weight**: aluminium / linear materials = Total Length (m) × Unit weight (kg/m); glass = Width × Height × Total Qty / 1,000,000; counted hardware / auxiliary materials = Total Qty; 0/blank values show «—». |
| **Tổng hợp kính AlumGlass** | Glass cut list: width/height, pieces, colour, area, unit price, amount. |
| **Tổng hợp phụ kiện AlumGlass** | Hardware and auxiliary materials aggregated by material code across the whole quotation, with the products that use them. |

## How to use

1. Open a **Quotation** with priced items.
2. **Save** the quotation if needed.
3. **Menu → Print** → choose one of the six formats.

## Data source

The six formats share one HTML renderer in
`alumglass/api/pricing_reports.py`. Saved Quotation fields supply customer,
project, address, terms and totals; each item's `al_bom_result` (stored JSON)
and `al_bom_vars` supply material/cost reports. Nothing is recalculated.

## Notes

- Items without a stored calculation result appear empty in material reports.
- Print formats are installed/updated automatically by
  `alumglass/setup/print_format.py` (already called from `_after_install` /
  `_after_migrate`); run `bench migrate` after deploying.
- Templates only call server renderers via `frappe.call`; no CSS `zoom` is used
  (wkhtmltopdf compatible).
