# -*- coding: utf-8 -*-
"""v28_16 — chuyển `editor_opts` JSON của `AL Formula Field` sang bảng widget.

Vì sao cần patch:
  `AL Formula Field.editor_opts` (JSON tự gõ) đã được thay bằng bảng con
  `editor_widgets` (+ `AL Formula Field Widget`) để người dùng tích chọn từng
  widget và đọc giải thích ngay trên form. Site đang chạy có các bản ghi cũ
  khai `editor_opts` ⇒ phải chuyển dữ liệu sang dòng con, không để mất cấu
  hình chiều cao / bảng nổi.

Nội dung:
  · Với mỗi record `AL Formula Field` CHƯA có dòng widget nào: đọc JSON
    `editor_opts` cũ (nếu cột còn) rồi tạo đủ danh mục widget với `enabled` /
    `value` tương ứng.
  · Idempotent: record đã có dòng widget (chạy lại / lần seed mới) ⇒ BỎ QUA,
    không nhân đôi và không đè cấu hình admin đã sửa.
  · Chịu được cột `editor_opts` đã bị bỏ khỏi metadata: chỉ đọc bằng SQL khi
    cột còn trong bảng.
"""

import json

import frappe

PARENT_DOCTYPE = "AL Formula Field"
CHILD_DOCTYPE = "AL Formula Field Widget"
CHILD_FIELD = "editor_widgets"


def _parse_editor_opts(raw):
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    try:
        parsed = json.loads(raw)
    except (ValueError, TypeError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _legacy_rows():
    """`[{name, editor_opts}]` của các record hiện có (cột còn mới đọc)."""
    try:
        if not frappe.db.has_column(PARENT_DOCTYPE, "editor_opts"):
            return []
        return frappe.db.sql(
            "select name, editor_opts from `tab%s`" % PARENT_DOCTYPE,
            as_dict=True,
        ) or []
    except Exception:
        return []


def _existing_parents():
    """Tên các record AL Formula Field đã có dòng widget (để idempotent)."""
    try:
        rows = frappe.get_all(
            CHILD_DOCTYPE,
            filters={"parentfield": CHILD_FIELD},
            fields=["parent"],
        ) or []
    except Exception:
        return set()
    return {row.get("parent") for row in rows if row.get("parent")}


def _insert_widget_rows(parent_name, widget_rows):
    for position, row in enumerate(widget_rows, start=1):
        doc = frappe.get_doc({
            "doctype": CHILD_DOCTYPE,
            "parent": parent_name,
            "parenttype": PARENT_DOCTYPE,
            "parentfield": CHILD_FIELD,
            "idx": position,
            "widget": row["widget"],
            "widget_label": row["widget_label"],
            "widget_type": row["widget_type"],
            "description": row["description"],
            "enabled": row["enabled"],
            "value": row["value"],
        })
        doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)


def _widget_rows_from_opts(opts):
    # Import muộn: danh mục widget ở formula_registry là MỘT bản dùng chung
    # cho seed + patch + API.
    from alumglass.api.formula_registry import widget_rows_from_editor_opts
    return widget_rows_from_editor_opts(opts)


def execute():
    if not frappe.db.exists("DocType", CHILD_DOCTYPE):
        frappe.throw(
            "v28_16.migrate_formula_field_widgets: chưa có doctype '%s'. "
            "Patch phải chạy ở [post_model_sync] sau khi sync doctype — "
            "kiểm tra lại alumglass/patches.txt." % CHILD_DOCTYPE)

    print("v28_16 — chuyển editor_opts sang bảng widget (%s)" % PARENT_DOCTYPE)
    existing = _existing_parents()
    migrated = 0
    skipped = 0
    for row in _legacy_rows():
        name = row.get("name")
        if not name:
            continue
        if name in existing:
            skipped += 1
            continue
        opts = _parse_editor_opts(row.get("editor_opts"))
        widget_rows = _widget_rows_from_opts(opts)
        _insert_widget_rows(name, widget_rows)
        migrated += 1

    print("  · Đã chuyển %d, bỏ qua %d đã có widget" % (migrated, skipped))
    frappe.db.commit()
    print("v28_16 — xong chuyển widget")
