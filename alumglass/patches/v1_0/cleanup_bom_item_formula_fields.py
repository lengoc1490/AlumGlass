# -*- coding: utf-8 -*-
"""v1_0 (post_model_sync) — xoá đăng ký field công thức đã bị gỡ.

Owner chốt 2026-12-15: `AL Bom Item` bỏ `item_condition_formula` và
`rule_input_expr` (chế độ `Formula` bị gỡ; dữ liệu tra quy tắc khai một nơi
trên `AL Rule`). Patch này chạy SAU khi đồng bộ DocType và SAU các patch seed
(vì `v28_14.seed_variable_catalog` vẫn còn seed 2 field cũ — sẽ được cập
nhật ở việc khác), nên xoá các bản ghi `AL Formula Field` trỏ tới 2 field
không còn tồn tại:

  target_doctype = "AL Bom Set", child_table = "items",
  fieldname ∈ {"item_condition_formula", "rule_input_expr"}

Idempotent: không còn bản ghi thì không làm gì. Không đụng bản ghi của
doctype/bảng khác. Không chặn migrate nếu bảng chưa có hoặc xoá lỗi — ghi log
để người vận hành xử lý.
"""
import frappe

FORMULA_FIELD_DOCTYPE = "AL Formula Field"
REMOVED_TARGETS = (
    ("AL Bom Set", "items", "item_condition_formula"),
    ("AL Bom Set", "items", "rule_input_expr"),
    ("AL BOM", "items", "item_condition_formula"),
    ("AL BOM", "items", "rule_input_expr"),
)


def _log(message):
    try:
        frappe.logger("alumglass").info(
            "cleanup_bom_item_formula_fields: %s" % message)
    except Exception:  # noqa: BLE001
        pass


def execute():
    if not frappe.db.exists("DocType", FORMULA_FIELD_DOCTYPE):
        return {"deleted": 0, "errors": [], "remaining": 0}

    deleted, errors = [], []
    for target_doctype, child_table, fieldname in REMOVED_TARGETS:
        try:
            names = frappe.get_all(
                FORMULA_FIELD_DOCTYPE,
                filters={
                    "target_doctype": target_doctype,
                    "child_table": child_table,
                    "fieldname": fieldname,
                },
                fields=["name"],
            ) or []
        except Exception as exc:  # noqa: BLE001 — bảng/cột thiếu ⇒ bỏ qua
            errors.append("%s: %s" % (fieldname, exc))
            continue
        for row in names:
            name = row.get("name")
            if not name:
                continue
            try:
                frappe.delete_doc(
                    FORMULA_FIELD_DOCTYPE, name, force=True,
                    ignore_permissions=True)
                deleted.append(name)
            except Exception as exc:  # noqa: BLE001
                errors.append("%s (%s): %s" % (name, fieldname, exc))

    for err in errors:
        _log("lỗi: %s" % err)
    _log("đã xoá %d bản ghi AL Formula Field cũ" % len(deleted))
    print("  · AL Formula Field: xoá %d bản ghi của field đã gỡ (%s)"
          % (len(deleted), ", ".join(deleted) if deleted else "không có"))
    return {"deleted": len(deleted), "errors": errors}
