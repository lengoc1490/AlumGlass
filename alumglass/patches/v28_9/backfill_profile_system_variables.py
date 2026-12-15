# -*- coding: utf-8 -*-
"""
Backfill AL Profile System Variable (child table) từ 4 field offset_* cũ.

Mapping (theo Variable Library source_field hiện tại):
    offset_frame    -> OFFSET_FRAME
    offset_glass    -> OFFSET_GLASS
    offset_fixed    -> OFFSET_FIXED
    offset_crossbar -> OFFSET_DO_NGANG

Idempotent: chỉ backfill cho profile CHƯA có row nào trong system_variables.
POST_model_sync (child table đã sync trước khi patch chạy).
"""

import frappe

OFFSET_MAP = [
    ("offset_frame", "OFFSET_FRAME"),
    ("offset_glass", "OFFSET_GLASS"),
    ("offset_fixed", "OFFSET_FIXED"),
    ("offset_crossbar", "OFFSET_DO_NGANG"),
]


def execute():
    """Backfill an toàn khi 4 cột offset_* đã bỏ khỏi AL Profile System.

    Site đã chạy patch mới (migrate_profile_offsets_to_system_variables) hoặc
    đã migrate schema mới sẽ không còn cột offset_* — kiểm tra cột tồn tại
    trước khi query, thiếu thì bỏ qua thay vì ném lỗi SQL.
    """
    try:
        meta = frappe.get_meta("AL Profile System")
        available = [
            fieldname for fieldname, _var_name in OFFSET_MAP
            if meta.has_field(fieldname)
        ]
    except Exception:
        available = []
    if not available:
        print("backfill_profile_system_variables: không còn cột offset_* — bỏ qua")
        return

    try:
        if not frappe.db.table_exists("AL Profile System Variable", cached=False):
            print("backfill_profile_system_variables: chưa có bảng con — bỏ qua")
            return
    except Exception:
        return

    try:
        profiles = frappe.get_all(
            "AL Profile System",
            fields=["name"] + available,
            order_by="name asc",
        ) or []
    except Exception:
        frappe.logger("alumglass").warning(
            "backfill_profile_system_variables: không đọc được AL Profile System "
            "— bỏ qua: %s" % frappe.get_traceback())
        return

    updated = 0
    skipped = 0
    for p in profiles:
        try:
            existing = frappe.get_all(
                "AL Profile System Variable",
                filters={"parent": p["name"]},
                limit=1,
            )
        except Exception:
            skipped += 1
            continue
        if existing:
            skipped += 1
            continue

        rows = []
        for fieldname, var_name in OFFSET_MAP:
            if fieldname not in available:
                continue
            val = p.get(fieldname)
            if val is None:
                continue
            # Float lưu trực tiếp dạng số — tránh mất precision khi round
            rows.append(
                {
                    "variable": var_name,
                    "value": str(val),
                    "is_active": 1,
                }
            )

        if not rows:
            skipped += 1
            continue

        try:
            doc = frappe.get_doc("AL Profile System", p["name"])
            doc.set("system_variables", rows)
            doc.flags.ignore_permissions = True
            doc.save()
            updated += 1
        except Exception:
            frappe.logger("alumglass").warning(
                "backfill_profile_system_variables: hệ %s lỗi — bỏ qua: %s"
                % (p.get("name"), frappe.get_traceback()))

    frappe.db.commit()
    print(f"backfill_profile_system_variables: {updated} updated, {skipped} skipped")
