"""ĐVT sản phẩm mặc định của AlumGlass («Bộ») và cách suy ĐVT dòng vật tư.

Vì sao có module này: sản phẩm AlumGlass bán theo «Bộ», ⛔ theo `Item.stock_uom`
của hàng bán (Nos/Kg/m/m2). Đợt 26/12/2026 thêm `uom` cho AL BOM, AL Bom Item,
AL Accessory Set, AL Accessory Item; mọi nơi cần cùng một quy tắc suy mặc định:
  · nhôm (NHOM) → Kg; kính (KINH) → m2;
  · VTP/phụ kiện → `calc_pattern.output_unit`, thiếu thì `Item.stock_uom`,
    thiếu nữa mới dùng mặc định truyền vào;
  · tên ĐVT phải có trong UOM master (chuẩn hoá hoa/thường, vd `kg` → `Kg`),
    ứng viên không có trong master bị bỏ qua.
"""

import frappe

DEFAULT_PRODUCT_UOM = "Bộ"
CATEGORY_DEFAULT_UOMS = {"NHOM": "Kg", "KINH": "m2"}
ACCESSORY_DEFAULT_UOM = "Nos"
_UNSET = object()


def ensure_product_uom(uom=DEFAULT_PRODUCT_UOM):
    """Tạo UOM mặc định nếu site chưa có (idempotent). Trả True nếu vừa tạo."""
    name = str(uom or "").strip()
    if not name:
        return False
    if frappe.db.exists("UOM", name):
        return False
    doc = frappe.get_doc({"doctype": "UOM", "uom_name": name})
    if hasattr(doc, "flags"):
        doc.flags.ignore_permissions = True
    doc.insert(ignore_permissions=True)
    return True


def load_uom_master():
    """Đọc tên UOM master theo lô: `casefold -> tên chuẩn`. Lỗi ⇒ None."""
    try:
        rows = frappe.get_all(
            "UOM", fields=["name"], limit_page_length=0) or []
    except Exception:
        return None
    out = {}
    for row in rows:
        name = str((row or {}).get("name") or "").strip()
        if name:
            out[name.casefold()] = name
    return out


def normalize_uom(value, uom_master=_UNSET):
    """Trả tên UOM chuẩn trong master; rỗng/không có phép ⇒ ''."""
    text = str(value or "").strip()
    if not text:
        return ""
    master = load_uom_master() if uom_master is _UNSET else uom_master
    if master is None:
        return text
    return master.get(text.casefold(), "")


def resolve_line_uom(category="", item_code="", calc_pattern="", default="",
                     item_uom=None, pattern_uom=None, uom_master=_UNSET):
    """Suy ĐVT một dòng vật tư: nhóm → phương pháp tính → Item → mặc định.

    `item_uom`/`pattern_uom`/`uom_master` là map đã nạp sẵn theo lô; truyền
    `None` cho `item_uom`/`pattern_uom` để hàm tự đọc từng bản ghi (lời gọi lẻ).
    """
    master = load_uom_master() if uom_master is _UNSET else uom_master
    cat = str(category or "").strip()
    if cat in CATEGORY_DEFAULT_UOMS:
        uom = normalize_uom(CATEGORY_DEFAULT_UOMS[cat], master)
        if uom:
            return uom

    pattern = str(calc_pattern or "").strip()
    if pattern_uom is None and pattern:
        try:
            pattern_uom = frappe.db.get_value(
                "AL Quantity Calc Method", pattern, "output_unit")
        except Exception:
            pattern_uom = ""
    uom = normalize_uom(pattern_uom, master)
    if uom:
        return uom

    code = str(item_code or "").strip()
    if item_uom is None and code:
        try:
            item_uom = frappe.db.get_value("Item", code, "stock_uom")
        except Exception:
            item_uom = ""
    uom = normalize_uom(item_uom, master)
    if uom:
        return uom

    uom = normalize_uom(default, master) or normalize_uom(
        ACCESSORY_DEFAULT_UOM, master)
    if uom:
        return uom
    if master is not None:
        return ""
    return str(default or "").strip() or ACCESSORY_DEFAULT_UOM
