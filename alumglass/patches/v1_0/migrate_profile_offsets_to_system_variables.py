# -*- coding: utf-8 -*-
"""PRE_MODEL_SYNC — chuyển 4 ô offset cứng của AL Profile System vào bảng con
`system_variables` (AL Profile System Variable).

Trước 2026-12 AL Profile System có 4 ô cứng `offset_frame`, `offset_glass`,
`offset_fixed`, `offset_crossbar`. Nay 4 ô đó đã bỏ khỏi DocType; giá trị
được lưu thành dòng con `system_variables` theo ánh xạ sẵn có:

    offset_frame    -> OFFSET_FRAME
    offset_glass    -> OFFSET_GLASS
    offset_fixed    -> OFFSET_FIXED
    offset_crossbar -> OFFSET_DO_NGANG

Patch chạy ở [pre_model_sync] nên cột cũ còn trong DB (hoặc đã bỏ nếu site
chạy patch sau khi migrate xong) — chỉ đọc cột nào THẬT SỰ tồn tại bằng
frappe.db.sql. Idempotent theo từng biến: biến nào hệ nhôm đã có dòng con
(kể cả dòng đang tắt) thì không thêm dòng nữa.

Đồng thời xoá `source_field` của các dòng AL Variable Library đang trỏ tới 4
ô offset cũ (GIỮ `source_doctype = "AL Profile System"` để máy vẫn dò được
field Link `profile_system` trên AL Bom Set, từ đó đọc bảng con
`system_variables` theo từng hệ profile; không đụng `default_value`). Cũng gỡ
các Formula Variable Binding `linked_doctype_field` còn trỏ tới 4 cột
offset_* đã bỏ để Formula Builder không đọc cột không còn tồn tại.
"""

import frappe

OFFSET_MAP = [
    ("offset_frame", "OFFSET_FRAME"),
    ("offset_glass", "OFFSET_GLASS"),
    ("offset_fixed", "OFFSET_FIXED"),
    ("offset_crossbar", "OFFSET_DO_NGANG"),
]

PARENT_DOCTYPE = "AL Profile System"
CHILD_DOCTYPE = "AL Profile System Variable"
LIBRARY_DOCTYPE = "AL Variable Library"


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


def _available_offset_columns():
    """Các cột offset còn tồn tại trên bảng AL Profile System."""
    return [
        fieldname for fieldname, _var_name in OFFSET_MAP
        if _has_column(PARENT_DOCTYPE, fieldname)
    ]


def _profile_rows(columns):
    """Đọc `name` + các cột offset còn tồn tại bằng SQL thô."""
    if not columns:
        return []
    try:
        column_sql = ", ".join("`%s`" % col for col in ["name"] + columns)
        return frappe.db.sql(
            "select %s from `tab%s` order by `name` asc"
            % (column_sql, PARENT_DOCTYPE),
            as_dict=True,
        ) or []
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="migrate_profile_offsets_to_system_variables: đọc profile lỗi",
        )
        return []


def _existing_variables(parent_name):
    """Tên biến đã có trong bảng con system_variables của 1 hệ profile."""
    try:
        rows = frappe.db.sql(
            "select `variable` from `tab%s` where `parent` = %%s "
            "and `parentfield` = 'system_variables'" % CHILD_DOCTYPE,
            (parent_name,),
            as_dict=True,
        ) or []
        return {row.get("variable") for row in rows if row.get("variable")}
    except Exception:
        return set()


def _next_idx(parent_name):
    try:
        value = frappe.db.sql(
            "select ifnull(max(`idx`), 0) from `tab%s` where `parent` = %%s "
            "and `parentfield` = 'system_variables'" % CHILD_DOCTYPE,
            (parent_name,),
        )
        return int(value[0][0] or 0) + 1 if value else 1
    except Exception:
        return 1


def _insert_child_row(parent_name, variable, value, idx):
    """Chèn 1 dòng con vào bảng AL Profile System Variable."""
    now = frappe.utils.now_datetime()
    columns = [
        "name", "parent", "parentfield", "parenttype", "idx",
        "creation", "modified", "modified_by", "owner", "docstatus",
        "variable", "value", "is_active",
    ]
    values = [
        frappe.generate_hash(length=10), parent_name, "system_variables",
        PARENT_DOCTYPE, idx, now, now,
        frappe.session.user or "Administrator",
        frappe.session.user or "Administrator", 0,
        variable, str(value), 1,
    ]
    # Chịu được bảng con thiếu cột (site rất cũ) — chỉ chèn cột hiện có.
    present = []
    present_values = []
    for column, val in zip(columns, values):
        if column in ("name", "parent", "parentfield", "parenttype", "idx",
                      "variable", "value") or _has_column(CHILD_DOCTYPE, column):
            present.append("`%s`" % column)
            present_values.append(val)
    template = ", ".join(present)
    placeholders = ", ".join(["%s"] * len(present_values))
    frappe.db.sql(
        "insert into `tab%s` (%s) values (%s)"
        % (CHILD_DOCTYPE, template, placeholders),
        tuple(present_values),
    )


def _clear_library_sources():
    """Xoá source_field offset cũ khỏi AL Variable Library (giữ source_doctype/default)."""
    if not _table_exists(LIBRARY_DOCTYPE):
        return 0
    if not (_has_column(LIBRARY_DOCTYPE, "source_doctype")
            and _has_column(LIBRARY_DOCTYPE, "source_field")):
        return 0
    offset_fields = [fieldname for fieldname, _var in OFFSET_MAP]
    try:
        rows = frappe.get_all(
            LIBRARY_DOCTYPE,
            filters={
                "source_doctype": PARENT_DOCTYPE,
                "source_field": ("in", offset_fields),
            },
            fields=["name"],
        ) or []
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="migrate_profile_offsets_to_system_variables: đọc Library lỗi",
        )
        return 0

    cleared = 0
    for row in rows:
        name = row.get("name")
        if not name:
            continue
        try:
            frappe.db.set_value(
                LIBRARY_DOCTYPE, name,
                {"source_field": ""},
                update_modified=False,
            )
            cleared += 1
        except Exception:
            frappe.logger("alumglass").warning(
                "Không xoá được nguồn offset cũ của biến %s: %s"
                % (name, frappe.get_traceback()))
    return cleared


def _clean_stale_offset_bindings():
    """Gỡ FVB linked_doctype_field còn trỏ tới cột offset_* đã bỏ."""
    import json

    doctype = "Formula Variable Binding"
    if not _table_exists(doctype):
        return 0
    offset_fields = {fieldname for fieldname, _var in OFFSET_MAP}
    try:
        bindings = frappe.get_all(
            doctype,
            filters={"source_type": "linked_doctype_field"},
            fields=["name", "source_config"],
        ) or []
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="migrate_profile_offsets_to_system_variables: đọc FVB lỗi",
        )
        return 0

    removed = 0
    for binding in bindings:
        raw = binding.get("source_config")
        try:
            cfg = json.loads(raw) if isinstance(raw, str) else (raw or {})
        except Exception:
            continue
        if not isinstance(cfg, dict):
            continue
        if (cfg.get("target_doctype") != PARENT_DOCTYPE
                or cfg.get("target_field") not in offset_fields):
            continue
        name = binding.get("name")
        if not name:
            continue
        try:
            frappe.delete_doc(
                doctype, name, force=True, ignore_permissions=True,
                ignore_missing=True)
            removed += 1
        except Exception:
            frappe.logger("alumglass").warning(
                "Không gỡ được FVB %s trỏ tới cột offset cũ: %s"
                % (name, frappe.get_traceback()))
    return removed


def execute():
    inserted = 0
    skipped_existing = 0

    if _table_exists(PARENT_DOCTYPE) and _table_exists(CHILD_DOCTYPE):
        columns = _available_offset_columns()
        if not columns:
            print("migrate_profile_offsets_to_system_variables: "
                  "không còn cột offset_* (site đã migrate) — bỏ qua")
        else:
            for profile in _profile_rows(columns):
                parent_name = profile.get("name")
                if not parent_name:
                    continue
                try:
                    existing = _existing_variables(parent_name)
                    idx = _next_idx(parent_name)
                    for fieldname, var_name in OFFSET_MAP:
                        if fieldname not in columns:
                            continue
                        if var_name in existing:
                            skipped_existing += 1
                            continue
                        value = profile.get(fieldname)
                        if value is None:
                            continue
                        _insert_child_row(parent_name, var_name, value, idx)
                        idx += 1
                        inserted += 1
                except Exception:
                    frappe.log_error(
                        message=frappe.get_traceback(),
                        title="migrate_profile_offsets_to_system_variables: "
                              "hệ profile %s lỗi" % parent_name,
                    )
    else:
        print("migrate_profile_offsets_to_system_variables: "
              "thiếu bảng AL Profile System / bảng con — bỏ qua")

    cleared = _clear_library_sources()
    removed_bindings = _clean_stale_offset_bindings()

    if inserted or cleared or removed_bindings:
        try:
            frappe.db.commit()
        except Exception:
            pass

    print("migrate_profile_offsets_to_system_variables: +%d dòng con, "
          "bỏ qua %d biến đã có, xoá nguồn cũ %d dòng Library, "
          "gỡ %d binding cũ"
          % (inserted, skipped_existing, cleared, removed_bindings))
