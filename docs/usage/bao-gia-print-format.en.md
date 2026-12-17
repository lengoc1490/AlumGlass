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
| **Báo giá AlumGlass** | Customer-facing quotation: ALUMGLASS header, recipient/project/address, item table (photo, customer code, product code, description, size, qty, UoM, unit price, amount), subtotal, VAT, grand total, terms, signature. |
| **Tổng hợp chi tiết vật tư AlumGlass** | Material summary grouped by aluminium, glass, hardware and auxiliary materials, with group subtotals and grand total. |
| **Phân tích nhóm chi phí AlumGlass** | Horizontal cost pivot per product (material, labour, machine if present, overhead, profit, total). Columns with no real data are hidden. |
| **Tổng hợp nhôm AlumGlass** | 1D aluminium cut list — one row per cut bar per product (not merged across products), with colour, kg/m, weight, supplier, install position. |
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
