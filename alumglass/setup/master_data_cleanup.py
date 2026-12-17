"""Dọn sạch master data Item / Item Group / Item Price trước khi nạp lại mẫu.

Phạm vi (Owner yêu cầu 2026-12-17):
  · XOÁ toàn bộ `Item Price`, `Item`, `Item Group` (giữ gốc cây
    `All Item Groups`) và các bảng phụ của `Item` (Barcode/Supplier/Default/
    Tax/Reorder/Variant Attribute…).
  · LÀM TRỐNG mọi field kiểu Link trỏ tới `Item`/`Item Group`/`Item Price`
    trên dữ liệu nghiệp vụ đang có. Nhờ vậy các mẫu BOM/setting biến
    (`AL BOM`, `AL Bom Item`, `AL BOM Version`, `AL Accessory Set`,
    `AL Variable Library/Set`, `AL Rule`…) vẫn còn, chỉ cột trỏ mã vật tư
    bị trống.
  · LÀM TRỐNG giá trị item-related BÊN TRONG cột JSON snapshot
    `AL BOM Version.bom_set_snapshot` (mã vật tư nằm trong JSON, không phải
    cột Link nên bước quét metadata không thấy). Giữ nguyên cấu trúc, công
    thức và các field không phải Item/Item Group/Item Price (kể cả
    `default_accessory_set`, `accessory_set`, `default_glass_master`).
  · ⛔ KHÔNG xoá setting biến, mẫu BOM, Brand, UOM, AL Profile System,
    AL Material Category hay bất cứ DocType nào ngoài phạm vi trên.

Idempotent: chạy lại khi đã sạch chỉ ra count 0, không lỗi, không tạo/xoá
thêm gì. Mọi bước đều trả/ghi log số bản ghi đã tác động.
"""

import json

import frappe

#: Bảng phụ / bảng liên quan Item cần xoá sạch trước khi xoá Item.
AUXILIARY_ITEM_DOCTYPES = (
    "Item Price",
    "Item Alternative",
    "Item Manufacturer",
    "Item Barcode",
    "Item Supplier",
    "Item Default",
    "Item Tax",
    "Item Reorder",
    "Item Variant Attribute",
    "Item Website Specification",
    "Item Quality Inspection Parameter",
)

#: Ba DocType đích bị xoá dữ liệu (thứ tự an toàn: giá → item → nhóm).
DELETE_DOCTYPES = ("Item Price", "Item", "Item Group")

ITEM_GROUP_ROOT = "All Item Groups"

LINK_TARGETS = ("Item", "Item Group", "Item Price")

SNAPSHOT_DOCTYPE = "AL BOM Version"
SNAPSHOT_FIELD = "bom_set_snapshot"
#: DocType có field được chụp vào `bom_set_snapshot` — dùng để lọc
#: `_link_fields_to_targets()` cho đúng các field item-link nằm trong snapshot.
SNAPSHOT_SOURCE_DOCTYPES = ("AL Bom Item", "AL BOM", "AL BOM Version")
#: Khoá item-related chỉ còn trong snapshot cũ / không nằm trên DocType hiện
#: tại (Item Group là Link hợp lệ thuộc phạm vi Owner yêu cầu).
SNAPSHOT_LEGACY_ITEM_FIELDS = ("item_group",)
#: Dự phòng khi không đọc được metadata (DocField chưa quét được).
SNAPSHOT_ITEM_FIELD_FALLBACK = (
    "item_code", "price_base_item", "representative_item", "item_group",
)


def _logger():
    return frappe.logger("alumglass.master_data_cleanup")


def _table_exists(doctype):
    try:
        return frappe.db.table_exists(doctype)
    except Exception:
        return False


def _item_child_doctypes():
    """Các bảng con của DocType Item (phát hiện từ metadata, không hardcode)."""
    children = set()
    try:
        rows = frappe.db.sql(
            """
            SELECT DISTINCT options FROM `tabDocField`
            WHERE parent = 'Item' AND fieldtype = 'Table' AND options IS NOT NULL
            """,
            as_dict=True,
        )
        children.update(row.get("options") for row in rows if row.get("options"))
    except Exception:
        pass
    try:
        rows = frappe.get_all(
            "Custom Field",
            filters={"dt": "Item", "fieldtype": "Table"},
            fields=["options"],
        ) or []
        children.update(row.get("options") for row in rows if row.get("options"))
    except Exception:
        pass
    return children


def _link_fields_to_targets():
    """Danh sách (doctype, fieldname) có field Link trỏ tới Item/Item Group/Item Price."""
    pairs = set()
    try:
        rows = frappe.db.sql(
            """
            SELECT DISTINCT parent AS doctype, fieldname
            FROM `tabDocField`
            WHERE fieldtype = 'Link' AND options IN %(targets)s
            """,
            {"targets": LINK_TARGETS},
            as_dict=True,
        )
        pairs.update((row.get("doctype"), row.get("fieldname")) for row in rows)
    except Exception:
        # Fallback khi không truy vấn được metadata: dùng API DocField.
        for row in frappe.get_all(
            "DocField",
            filters={"fieldtype": "Link", "options": ["in", list(LINK_TARGETS)]},
            fields=["parent", "fieldname"],
        ) or []:
            pairs.add((row.get("parent"), row.get("fieldname")))
    try:
        rows = frappe.get_all(
            "Custom Field",
            filters={"fieldtype": "Link", "options": ["in", list(LINK_TARGETS)]},
            fields=["dt", "fieldname"],
        ) or []
        pairs.update((row.get("dt"), row.get("fieldname")) for row in rows)
    except Exception:
        pass
    return sorted(pair for pair in pairs if pair[0] and pair[1])


def _count_non_empty(doctype, fieldname):
    try:
        return int(frappe.db.count(doctype, filters={
            fieldname: ["!=", ""]}) or 0)
    except Exception:
        return 0


def clear_item_link_fields():
    """Làm trống mọi field Link tới Item / Item Group / Item Price.

    Trả danh sách ``{doctype, field, rows}`` đã tác động để patch ghi log.
    """
    skip_doctypes = set(DELETE_DOCTYPES) | set(AUXILIARY_ITEM_DOCTYPES)
    skip_doctypes |= _item_child_doctypes()
    cleared = []
    for doctype, fieldname in _link_fields_to_targets():
        if doctype in skip_doctypes:
            continue
        if not frappe.db.exists("DocType", doctype) or not _table_exists(doctype):
            continue
        count = _count_non_empty(doctype, fieldname)
        if count <= 0:
            continue
        table = frappe.qb.DocType(doctype)
        column = table[fieldname]
        condition = (column.isnotnull()) & (column != "")
        frappe.qb.update(table).set(column, None).where(condition).run()
        cleared.append({
            "doctype": doctype,
            "field": fieldname,
            "rows": count,
        })
    return cleared


def _snapshot_item_link_fields():
    """Tên field item-related được phép làm trống bên trong snapshot.

    Lấy từ metadata (`_link_fields_to_targets()`) cho các DocType nguồn của
    snapshot (`AL Bom Item`, `AL BOM`, `AL BOM Version`) + khoá legacy
    `item_group`; không đọc được metadata thì dùng danh sách dự phòng tối
    thiểu. Nhờ vậy ⛔ làm trống nhầm `default_accessory_set`,
    `accessory_set`, `default_glass_master` hay field công thức.
    """
    fields = {
        fieldname
        for doctype, fieldname in _link_fields_to_targets()
        if doctype in SNAPSHOT_SOURCE_DOCTYPES
    }
    if not fields:
        fields.update(SNAPSHOT_ITEM_FIELD_FALLBACK)
    fields.update(SNAPSHOT_LEGACY_ITEM_FIELDS)
    return sorted(fields)


def clear_item_values_in_json(value, item_fields):
    """Đệ quy làm trống giá trị item-related trong dict/list JSON.

    Trả ``(giá trị mới, có_đổi)``. Chỉ thay giá trị vô hướng không rỗng của
    key thuộc ``item_fields``; giữ nguyên cấu trúc dict/list, công thức và
    mọi field khác. Chạy lại trên kết quả đã sạch ⇒ ``có_đổi=False``.
    """
    fields = set(item_fields or ())

    def _walk(node):
        changed = False
        if isinstance(node, dict):
            out = {}
            for key, val in node.items():
                if key in fields and not isinstance(val, (dict, list)):
                    if val not in (None, ""):
                        out[key] = ""
                        changed = True
                    else:
                        out[key] = val
                else:
                    new_val, sub_changed = _walk(val)
                    out[key] = new_val
                    changed = changed or sub_changed
            return out, changed
        if isinstance(node, list):
            out = []
            for entry in node:
                new_entry, sub_changed = _walk(entry)
                out.append(new_entry)
                changed = changed or sub_changed
            return out, changed
        return node, False

    return _walk(value)


def clear_snapshot_item_links():
    """Làm trống giá trị item-related trong `AL BOM Version.bom_set_snapshot`.

    Trả danh sách ``{doctype, field, rows}`` đã tác động (rỗng nếu không đổi).
    JSON hỏng / không phải dict-list bị bỏ qua, giữ nguyên; idempotent.
    """
    if not _table_exists(SNAPSHOT_DOCTYPE):
        return []
    try:
        if hasattr(frappe.db, "has_column") and not frappe.db.has_column(
                SNAPSHOT_DOCTYPE, SNAPSHOT_FIELD):
            return []
    except Exception:
        pass
    item_fields = _snapshot_item_link_fields()
    if not item_fields:
        return []
    try:
        rows = frappe.get_all(
            SNAPSHOT_DOCTYPE,
            fields=["name", SNAPSHOT_FIELD],
            limit_page_length=0,
        ) or []
    except Exception:
        return []
    changed_names = []
    for row in rows:
        raw = row.get(SNAPSHOT_FIELD)
        if not raw:
            continue
        try:
            parsed = json.loads(raw) if isinstance(raw, str) else raw
        except (TypeError, ValueError):
            continue
        if not isinstance(parsed, (dict, list)):
            continue
        cleaned, changed = clear_item_values_in_json(parsed, item_fields)
        if not changed:
            continue
        try:
            frappe.db.set_value(
                SNAPSHOT_DOCTYPE,
                row.get("name"),
                SNAPSHOT_FIELD,
                json.dumps(cleaned, ensure_ascii=False, indent=2, default=str),
                update_modified=False,
            )
        except Exception:
            _logger().warning(
                "master_data_cleanup: không cập nhật được snapshot %s",
                row.get("name"),
            )
            continue
        changed_names.append(row.get("name"))
    if not changed_names:
        return []
    return [{
        "doctype": SNAPSHOT_DOCTYPE,
        "field": SNAPSHOT_FIELD,
        "rows": len(changed_names),
    }]


def _delete_all(doctype):
    """Xoá toàn bộ dòng của một bảng nếu bảng tồn tại; trả số dòng đã xoá."""
    if not _table_exists(doctype):
        return 0
    count = 0
    try:
        count = int(frappe.db.count(doctype) or 0)
    except Exception:
        count = 0
    if count <= 0:
        return 0
    frappe.db.delete(doctype)
    return count


def delete_items_and_prices():
    """Xoá Item Price, các bảng phụ của Item, rồi Item."""
    deleted = {}
    # Giá đi trước — tránh bảng Item Price còn treo item_code.
    for doctype in AUXILIARY_ITEM_DOCTYPES:
        if doctype == "Item Price":
            continue
        rows = _delete_all(doctype)
        if rows:
            deleted[doctype] = rows
    # Bảng con phát hiện động từ DocType Item.
    for doctype in sorted(_item_child_doctypes()):
        if doctype in deleted or doctype in ("Item", "Item Price", "Item Group"):
            continue
        rows = _delete_all(doctype)
        if rows:
            deleted[doctype] = rows
    price_rows = _delete_all("Item Price")
    deleted["Item Price"] = price_rows
    item_rows = _delete_all("Item")
    deleted["Item"] = item_rows
    return deleted


def delete_item_groups():
    """Xoá mọi Item Group trừ gốc ``All Item Groups``; dựng lại cây lft/rgt."""
    if not _table_exists("Item Group"):
        return 0
    total = 0
    try:
        total = int(frappe.db.count("Item Group") or 0)
    except Exception:
        total = 0
    removed = 0
    if total > 0:
        remaining = total
        if frappe.db.exists("Item Group", ITEM_GROUP_ROOT):
            remaining = max(total - 1, 0)
        if remaining > 0:
            frappe.db.delete("Item Group", {"name": ["!=", ITEM_GROUP_ROOT]})
            removed = remaining
    # Dựng lại cây nested set cho phần còn lại (gốc về lft=1, rgt=2).
    try:
        from frappe.utils.nestedset import rebuild_tree
        rebuild_tree("Item Group")
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="master_data_cleanup: rebuild_tree Item Group lỗi",
        )
        raise
    return removed


def cleanup_master_data(commit=False):
    """Chạy toàn bộ dọn master data (idempotent). Trả thống kê để log."""
    stats = {
        "cleared_fields": clear_item_link_fields(),
        "cleared_snapshots": clear_snapshot_item_links(),
        "deleted": delete_items_and_prices(),
        "item_groups_deleted": delete_item_groups(),
    }
    log = _logger()
    for entry in stats["cleared_fields"]:
        log.info("master_data_cleanup: làm trống %s.%s (%d dòng)",
                 entry["doctype"], entry["field"], entry["rows"])
    for entry in stats["cleared_snapshots"]:
        log.info("master_data_cleanup: làm trống %s.%s (%d bản ghi)",
                 entry["doctype"], entry["field"], entry["rows"])
    log.info("master_data_cleanup: đã xoá %s",
             {k: v for k, v in stats["deleted"].items() if v})
    log.info("master_data_cleanup: đã xoá %d Item Group",
             stats["item_groups_deleted"])
    if commit:
        frappe.db.commit()
    return stats
