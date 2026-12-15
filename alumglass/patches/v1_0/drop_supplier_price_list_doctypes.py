# -*- coding: utf-8 -*-
"""POST_MODEL_SYNC — xoá hẳn 2 DocType `AL Supplier Price List` và
`AL Supplier Price List Item` (đã bỏ khỏi mã nguồn và menu).

Gồm:
  1. Gỡ mục menu Workspace Sidebar còn trỏ tới `AL Supplier Price List` (nếu
     site còn dùng Workspace Sidebar) để không bị link gãy.
  2. Xoá DocType record (con trước, cha sau) — idempotent.
  3. DROP hẳn 2 bảng `tabAL Supplier Price List Item`,
     `tabAL Supplier Price List` (frappe.delete_doc không xoá bảng vật lý).

Chạy ở [post_model_sync], đăng ký cuối mục này trong patches.txt.
"""

import frappe

DOCTYPE_ORDER = ("AL Supplier Price List Item", "AL Supplier Price List")
TABLE_ORDER = ("tabAL Supplier Price List Item", "tabAL Supplier Price List")


def _remove_sidebar_links():
    """Bỏ mục menu Sidebar còn trỏ tới DocType sắp xoá (idempotent)."""
    try:
        if not frappe.db.exists("DocType", "Workspace Sidebar Item"):
            return 0
        names = frappe.get_all(
            "Workspace Sidebar Item",
            filters={"link_to": "AL Supplier Price List"},
            pluck="name",
        ) or []
    except Exception:
        return 0
    removed = 0
    for name in names:
        try:
            frappe.delete_doc(
                "Workspace Sidebar Item", name, force=True,
                ignore_permissions=True, ignore_missing=True)
            removed += 1
        except Exception:
            frappe.log_error(
                message=frappe.get_traceback(),
                title="drop_supplier_price_list_doctypes: xoá mục menu lỗi",
            )
    return removed


def _delete_doctype(doctype):
    if not frappe.db.exists("DocType", doctype):
        return False
    try:
        frappe.delete_doc(
            "DocType", doctype, force=True, ignore_permissions=True,
            ignore_missing=True)
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="drop_supplier_price_list_doctypes: xoá DocType %s lỗi" % doctype,
        )
        raise
    return True


def _drop_table(table_name):
    try:
        frappe.db.sql_ddl("DROP TABLE IF EXISTS `%s`" % table_name)
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="drop_supplier_price_list_doctypes: DROP %s lỗi" % table_name,
        )
        raise


def execute():
    removed_links = _remove_sidebar_links()
    for doctype in DOCTYPE_ORDER:
        _delete_doctype(doctype)
    for table_name in TABLE_ORDER:
        _drop_table(table_name)
    print("drop_supplier_price_list_doctypes: xoá %d mục menu, %d DocType, "
          "%d bảng" % (removed_links, len(DOCTYPE_ORDER), len(TABLE_ORDER)))
