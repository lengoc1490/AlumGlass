"""v1_0 (post_model_sync) — ĐVT sản phẩm «Bộ» và điền `uom` cho dòng BOM/phụ kiện.

Yêu cầu Owner 2026-12-26:
  · Sản phẩm AlumGlass bán theo «Bộ» (⛔ `Item.stock_uom` Nos/Kg/m/m2).
  · `AL Bom Item.uom` / `AL Accessory Item.uom` mới thêm (DocType JSON) cần có
    giá trị cho dữ liệu đã có: NHOM → Kg, KINH → m2, VTP/phụ kiện → ĐVT của
    Item hoặc `calc_pattern.output_unit`.
  · `AL BOM.uom` / `AL Accessory Set.uom` mặc định «Bộ».

Patch idempotent, chỉ điền ô đang trống — ⛔ ghi đè ĐVT người dùng đã khai.
"""

import frappe

from alumglass.setup.product_uom import (
    DEFAULT_PRODUCT_UOM,
    ensure_product_uom,
    load_uom_master,
    resolve_line_uom,
)


def _has_field(doctype, fieldname):
    try:
        return bool(frappe.get_meta(doctype).has_field(fieldname))
    except Exception:
        return False


def _set_uom(doctype, name, uom):
    try:
        frappe.db.set_value(doctype, name, "uom", uom, update_modified=False)
        return True
    except Exception:
        return False


def _missing_uom_rows(doctype, fields):
    """Lấy dòng `uom` trống — gồm cả NULL (`is not set`) lẫn chuỗi rỗng."""
    rows = []
    seen = set()
    for filters in ({"uom": ["is", "not set"]}, {"uom": ""}):
        try:
            found = frappe.get_all(
                doctype,
                filters=filters,
                fields=fields,
                limit_page_length=0,
            ) or []
        except Exception:
            found = []
        for row in found:
            name = row.get("name") if isinstance(row, dict) else row
            if name and name not in seen:
                seen.add(name)
                rows.append(row)
    return rows


def _fetch_uom_map(doctype, names, field):
    wanted = sorted({str(n or "").strip() for n in (names or [])} - {""})
    if not wanted:
        return {}
    try:
        rows = frappe.get_all(
            doctype,
            filters={"name": ["in", wanted]},
            fields=["name", field],
            limit_page_length=len(wanted),
        ) or []
    except Exception:
        return {}
    return {
        str(row.get("name") or "").strip(): str(row.get(field) or "").strip()
        for row in rows
        if isinstance(row, dict) and str(row.get("name") or "").strip()
    }


def _fill_header(doctype, stats, key):
    if not _has_field(doctype, "uom"):
        return
    for row in _missing_uom_rows(doctype, ["name"]):
        name = row.get("name") if isinstance(row, dict) else row
        if name and _set_uom(doctype, name, DEFAULT_PRODUCT_UOM):
            stats[key].append(name)


def _fill_lines(doctype, stats, key, with_category=True):
    if not _has_field(doctype, "uom"):
        return
    fields = ["name", "item_code"]
    if with_category:
        fields.append("category")
    has_pattern = _has_field(doctype, "calc_pattern")
    if has_pattern:
        fields.append("calc_pattern")
    rows = _missing_uom_rows(doctype, fields)
    item_codes = [row.get("item_code") for row in rows if isinstance(row, dict)]
    patterns = [
        row.get("calc_pattern") for row in rows
        if isinstance(row, dict) and has_pattern
    ]
    stock_uoms = _fetch_uom_map("Item", item_codes, "stock_uom")
    pattern_units = _fetch_uom_map(
        "AL Quantity Calc Method", patterns, "output_unit")
    uom_master = load_uom_master()
    for row in rows:
        if not isinstance(row, dict):
            continue
        name = row.get("name")
        if not name:
            continue
        code = str(row.get("item_code") or "").strip()
        pattern = str(row.get("calc_pattern") or "").strip() if has_pattern else ""
        uom = resolve_line_uom(
            row.get("category") if with_category else "",
            code,
            pattern,
            default="Nos",
            item_uom=stock_uoms.get(code, ""),
            pattern_uom=pattern_units.get(pattern, "") if pattern else "",
            uom_master=uom_master,
        )
        if uom and _set_uom(doctype, name, uom):
            stats[key].append(name)


def sync_product_uom_defaults():
    """Tạo UOM «Bộ» + điền `uom` còn trống; trả thống kê để test/bench execute."""
    stats = {
        "uom_created": ensure_product_uom(),
        "al_bom": [],
        "al_accessory_set": [],
        "al_bom_item": [],
        "al_accessory_item": [],
    }
    _fill_header("AL BOM", stats, "al_bom")
    _fill_header("AL Accessory Set", stats, "al_accessory_set")
    _fill_lines("AL Bom Item", stats, "al_bom_item", with_category=True)
    _fill_lines("AL Accessory Item", stats, "al_accessory_item", with_category=False)
    return stats


def execute():
    print("v1_0 — ĐVT sản phẩm «%s» và điền uom dòng BOM/phụ kiện (2026-12-26)"
          % DEFAULT_PRODUCT_UOM)
    stats = sync_product_uom_defaults()
    print(
        "  · UOM tạo mới: %s | AL BOM: %d | AL Accessory Set: %d | "
        "AL Bom Item: %d | AL Accessory Item: %d"
        % (
            stats["uom_created"],
            len(stats["al_bom"]),
            len(stats["al_accessory_set"]),
            len(stats["al_bom_item"]),
            len(stats["al_accessory_item"]),
        )
    )
    try:
        frappe.db.commit()
    except Exception:
        pass
    print("v1_0 — xong (2026-12-26)")
