"""POST_MODEL_SYNC — dọn dữ liệu cũ của cơ chế hao hụt cứng (`scrap_pct`).

Chủ trương 2026-12: bỏ hao hụt cứng khỏi engine (không còn field
`AL Material Category.default_scrap_pct`, không còn literal dòng `scrap_pct`,
không còn cờ `AL Bom Set.apply_scrap_pct`). Dữ liệu đã seed/patch trên site cũ
vẫn còn hai chỗ cấu hình trỏ tới biến đã chết:

  1. Dòng `AL Variable Library` có `var_name = "scrap_pct"` và
     `group_label = "Row Literals"` — gợi ý một literal mà engine không cấp
     giá trị nữa.
  2. Dòng con `AL Variable Cross Row.fields` (JSON list) của
     `AL Variable Profile` còn chứa `"scrap_pct"` — gợi ý
     `items.<slug>.scrap_pct` không bao giờ có giá trị.

Patch chỉ gỡ đúng phần đó, giữ nguyên mọi cấu hình khác; idempotent (chạy lại
không xoá/sửa thêm). Bỏ qua an toàn khi bảng/cột chưa có hoặc dòng JSON hỏng.
"""

import json

import frappe

LIBRARY_DOCTYPE = "AL Variable Library"
CROSS_ROW_DOCTYPE = "AL Variable Cross Row"
PROFILE_PARENTTYPE = "AL Variable Profile"
SCRAP_VAR_NAME = "scrap_pct"
ROW_LITERAL_GROUP = "Row Literals"


def _table_exists(doctype):
    try:
        return bool(frappe.db.table_exists(doctype, cached=False))
    except Exception:
        return False


def _has_column(doctype, column):
    try:
        return bool(frappe.db.has_column(doctype, column))
    except Exception:
        return False


def _delete_library_row():
    """Xoá dòng Library `scrap_pct` nhóm Row Literals. Trả số dòng đã xoá."""
    if not _table_exists(LIBRARY_DOCTYPE):
        return 0
    if not (_has_column(LIBRARY_DOCTYPE, "var_name")
            and _has_column(LIBRARY_DOCTYPE, "group_label")):
        return 0
    try:
        names = frappe.get_all(
            LIBRARY_DOCTYPE,
            filters={
                "var_name": SCRAP_VAR_NAME,
                "group_label": ROW_LITERAL_GROUP,
            },
            pluck="name",
        ) or []
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="cleanup_legacy_scrap_and_cross_row: đọc Library lỗi",
        )
        return 0

    deleted = 0
    for name in names:
        if not name:
            continue
        try:
            frappe.delete_doc(
                LIBRARY_DOCTYPE, name, force=True, ignore_permissions=True,
                ignore_missing=True)
            deleted += 1
        except Exception:
            frappe.log_error(
                message=frappe.get_traceback(),
                title="cleanup_legacy_scrap_and_cross_row: xoá Library %s lỗi"
                      % name,
            )
    return deleted


def _parse_field_list(raw):
    """`cross_row.fields` → list[str], hoặc None khi rỗng/hỏng JSON."""
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not text:
        return None
    try:
        value = json.loads(text)
    except (TypeError, ValueError):
        return None
    return value if isinstance(value, list) else None


def _clean_cross_row_fields():
    """Bỏ `"scrap_pct"` khỏi `AL Variable Cross Row.fields`. Trả số dòng đã sửa."""
    if not _table_exists(CROSS_ROW_DOCTYPE):
        return 0
    if not _has_column(CROSS_ROW_DOCTYPE, "fields"):
        return 0
    try:
        rows = frappe.get_all(
            CROSS_ROW_DOCTYPE,
            filters={
                "parenttype": PROFILE_PARENTTYPE,
                "parentfield": "cross_row",
            },
            fields=["name", "fields"],
        ) or []
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="cleanup_legacy_scrap_and_cross_row: đọc Cross Row lỗi",
        )
        return 0

    cleaned = 0
    for row in rows:
        fields = _parse_field_list(row.get("fields"))
        # Rỗng/hỏng JSON = "mọi field" hoặc không đọc được — ⛔ tự biến thành
        # allowlist (cùng nguyên tắc với patch v28_15).
        if fields is None or SCRAP_VAR_NAME not in fields:
            continue
        new_fields = [f for f in fields if f != SCRAP_VAR_NAME]
        name = row.get("name")
        if not name:
            continue
        try:
            frappe.db.set_value(
                CROSS_ROW_DOCTYPE, name,
                {"fields": json.dumps(new_fields, ensure_ascii=False)},
                update_modified=False,
            )
            cleaned += 1
        except Exception:
            frappe.log_error(
                message=frappe.get_traceback(),
                title="cleanup_legacy_scrap_and_cross_row: sửa Cross Row %s lỗi"
                      % name,
            )
    return cleaned


def execute():
    deleted = _delete_library_row()
    cleaned = _clean_cross_row_fields()
    if deleted or cleaned:
        try:
            frappe.db.commit()
        except Exception:
            pass
    print("cleanup_legacy_scrap_and_cross_row: xoá %d dòng Library, "
          "sửa %d dòng cross-row" % (deleted, cleaned))
