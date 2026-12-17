"""Gộp `AL Bom Set` vào `AL BOM` rồi xoá hẳn `AL Bom Set`.

AL BOM trở thành bản mô tả đầy đủ của sản phẩm: mã/tên, sản phẩm, hãng nhôm,
hệ nhôm, bộ biến, bộ phụ kiện, hồ sơ biến, mẫu giá và toàn bộ dòng
`AL Bom Item` (kèm công thức). Từ nay engine chỉ đọc AL BOM.

Patch này chạy ở `[post_model_sync]` (sau khi DocType JSON mới đã được sync
xuống DB). Nội dung:

1. SAO LƯU toàn bộ `AL Bom Set` + dòng con ra `private/backups/` trước khi
   đụng dữ liệu (không ghi được tệp thì ghi log rồi đi tiếp — cổng dữ liệu ở
   bước 2 vẫn bảo đảm không mất dữ liệu).
2. Với mỗi `AL BOM` cũ đang Link `bom_set` (hoặc tìm được qua snapshot BOM
   Version / trùng mã):
   - chép các ô cấu hình còn trống (`product_type`, `brand`, `profile_system`,
     `variable_set`, `default_accessory_set` — lùi về `pk_set` cho dữ liệu rất
     cũ, `variable_profile`, `is_active`) từ `AL Bom Set` sang;
   - chép toàn bộ dòng `AL Bom Item` của set sang bảng con của BOM (tạo
     name mới; BOM đã có dòng riêng thì giữ nguyên → idempotent).
3. Set còn mồ côi (không BOM nào trỏ tới): tạo một `AL BOM` mới cùng mã/tên
   để không mất cấu hình; nếu mã đã có BOM thì chép bổ sung vào BOM đó.
4. Cập nhật metadata công thức còn trỏ AL Bom Set:
   - `Formula Variable Binding.applies_to_doctype` → `AL BOM` (bỏ dòng trùng);
   - `AL Formula Field.target_doctype` → `AL BOM` (bỏ dòng trùng + dọn 2 field
     đã gỡ `item_condition_formula`, `rule_input_expr`).
5. Làm giàu `AL BOM Version.bom_set_snapshot` cũ: bổ sung `bom_code`/
   `bom_name` + các ô cấu hình từ AL BOM vào snapshot còn thiếu, GIỮ NGUYÊN
   danh sách `items` lịch sử. Snapshot cũ vẫn đọc được (giữ `set_code`/
   `set_name` như bí danh).
6. Gán profile mặc định `P_BOM_DEFAULT` cho BOM còn trống `variable_profile`.
7. Gỡ mục sidebar "AL Bom Set" (nếu còn), xoá DocType record `AL Bom Set`,
   `DROP TABLE IF EXISTS \\`tabAL Bom Set\\``. Bảng `tabAL Bom Item` GIỮ LẠI.

Idempotent: bảng `AL Bom Set` không còn ⇒ bỏ qua bước chép/xoá, vẫn chạy các
bước dọn metadata còn sót. Lỗi DDL/DocType được ghi log rồi ném ra để migrate
không "thành công giả".
"""

import json
import os

import frappe

LEGACY_DOCTYPE = "AL Bom Set"
BOM_DOCTYPE = "AL BOM"
ITEM_DOCTYPE = "AL Bom Item"
VERSION_DOCTYPE = "AL BOM Version"
PROFILE_CODE = "P_BOM_DEFAULT"
LEGACY_PROFILE_NAME = "Mặc định — AL Bom Set"
NEW_PROFILE_NAME = "Mặc định — AL BOM"

#: Ô chép từ `AL Bom Set` sang `AL BOM` nếu phía BOM đang trống.
COPY_FIELDS = (
    "product_type",
    "brand",
    "profile_system",
    "variable_set",
    "default_accessory_set",
    "variable_profile",
    "is_active",
)

#: Ô chỉ có ở snapshot (không có cột tương ứng trên một số bảng cũ).
SNAPSHOT_FIELDS = (
    "bom_code",
    "bom_name",
    "representative_item",
    "product_type",
    "brand",
    "profile_system",
    "variable_set",
    "default_accessory_set",
    "variable_profile",
    "default_cost_template",
    "requires_approval_for_new_version",
    "default_installation_team",
)

REMOVED_FORMULA_FIELDS = ("item_condition_formula", "rule_input_expr")


def execute():
    legacy_rows = []
    if _table_exists(LEGACY_DOCTYPE):
        legacy_rows = _read_legacy_sets()
        _backup_legacy(legacy_rows)

    _migrate_boms(legacy_rows)
    _migrate_versions()
    _migrate_formula_metadata()
    _assign_default_profile()
    _cleanup_sidebar()
    _delete_legacy_doctype()
    _drop_legacy_table()
    frappe.db.commit()


# ══════════════════════════════════════════════════════════════════
# Tiện ích đọc/ghi SQL thô
# ══════════════════════════════════════════════════════════════════
def _table_exists(doctype):
    try:
        return bool(frappe.db.table_exists(doctype, cached=False))
    except Exception:
        return False


def _columns(doctype):
    if not _table_exists(doctype):
        return set()
    try:
        return set(frappe.db.get_table_columns(doctype) or [])
    except Exception:
        try:
            rows = frappe.db.sql("SHOW COLUMNS FROM `tab%s`" % doctype, as_dict=True) or []
            return {row.get("Field") for row in rows if row.get("Field")}
        except Exception:
            return set()


def _select(doctype, columns, where="", params=(), order=""):
    if not _table_exists(doctype):
        return []
    table_cols = _columns(doctype)
    if "*" in columns:
        cols = sorted(table_cols)
    else:
        seen = set()
        cols = []
        for c in columns:
            if c in table_cols and c not in seen:
                seen.add(c)
                cols.append(c)
    if not cols:
        return []
    sql = "select %s from `tab%s`" % (
        ", ".join("`%s`" % c for c in cols), doctype)
    if where:
        sql += " where " + where
    if order:
        sql += " order by " + order
    return frappe.db.sql(sql, params, as_dict=True) or []


def _update_row(doctype, name, values):
    """Ghi thẳng cột đã có; bỏ qua cột không tồn tại."""
    cols = _columns(doctype)
    clean = {k: v for k, v in values.items() if k in cols}
    if not clean:
        return
    set_sql = ", ".join("`%s` = %%s" % k for k in clean)
    frappe.db.sql(
        "update `tab%s` set %s where `name` = %%s" % (doctype, set_sql),
        (*tuple(clean.values()), name),
    )


def _empty(value):
    return value is None or (isinstance(value, str) and not value.strip())


# ══════════════════════════════════════════════════════════════════
# 1) Sao lưu
# ══════════════════════════════════════════════════════════════════
def _read_legacy_sets():
    if not _table_exists(LEGACY_DOCTYPE):
        return []
    rows = _select(LEGACY_DOCTYPE, ("*",), order="`name` asc")
    if not rows:
        cols = sorted(_columns(LEGACY_DOCTYPE))
        if not cols:
            return []
        rows = frappe.db.sql(
            "select %s from `tab%s` order by `name` asc"
            % (", ".join("`%s`" % c for c in cols), LEGACY_DOCTYPE),
            as_dict=True,
        ) or []
    for row in rows:
        set_name = row.get("name")
        row["_items"] = _read_legacy_items(set_name)
    return rows


def _read_legacy_items(set_name):
    if not _table_exists(ITEM_DOCTYPE):
        return []
    cols = sorted(_columns(ITEM_DOCTYPE))
    if not cols:
        return []
    return frappe.db.sql(
        "select %s from `tab%s` where `parenttype` = %%s and `parent` = %%s "
        "order by `idx` asc, `name` asc"
        % (", ".join("`%s`" % c for c in cols), ITEM_DOCTYPE),
        (LEGACY_DOCTYPE, set_name),
        as_dict=True,
    ) or []


def _backup_legacy(legacy_rows):
    if not legacy_rows:
        return None
    payload = {
        "doctype": LEGACY_DOCTYPE,
        "bom_rows": _select(
            BOM_DOCTYPE,
            ("*",),
            order="`name` asc",
        ) if _table_exists(BOM_DOCTYPE) else [],
        "legacy_sets": legacy_rows,
    }
    try:
        backup_dir = frappe.get_site_path("private", "backups")
        os.makedirs(backup_dir, exist_ok=True)
        stamp = frappe.utils.now_datetime().strftime("%Y%m%d_%H%M%S")
        path = os.path.join(backup_dir, "al_bom_set_%s.json" % stamp)
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=1, default=str)
        return path
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="merge_bom_set_into_bom: không ghi được tệp sao lưu (tiếp tục migrate)",
        )
        return None


# ══════════════════════════════════════════════════════════════════
# 2) Chép cấu hình + dòng vật tư từ AL Bom Set sang AL BOM
# ══════════════════════════════════════════════════════════════════
def _migrate_boms(legacy_rows):
    if not legacy_rows or not _table_exists(BOM_DOCTYPE):
        return
    sets_by_name = {row.get("name"): row for row in legacy_rows}
    sets_by_code = {
        (row.get("set_code") or row.get("name")): row
        for row in legacy_rows
        if (row.get("set_code") or row.get("name"))
    }
    bom_cols = _columns(BOM_DOCTYPE)
    bom_fields = [
        "name", "bom_code", "bom_name", "representative_item",
        "default_cost_template", "bom_set", "pk_set",
        *COPY_FIELDS,
    ]
    boms = _select(BOM_DOCTYPE, bom_fields, order="`name` asc")

    # Bản đồ BOM → set: ưu tiên Link bom_set (cột cũ còn trong bảng nếu sync
    # chưa xoá cột); nếu cột đã bị bỏ thì lùi về snapshot version hoặc trùng mã.
    snapshot_map = _snapshot_set_map()
    claimed_sets = set()
    for bom in boms:
        bom_name = bom.get("name")
        set_row = None
        source = bom.get("bom_set")
        if source and source in sets_by_name:
            set_row = sets_by_name[source]
        if set_row is None:
            snap_set = snapshot_map.get(bom_name)
            if snap_set and snap_set in sets_by_name:
                set_row = sets_by_name[snap_set]
        if set_row is None:
            code = bom.get("bom_code") or bom_name
            if code in sets_by_code:
                set_row = sets_by_code[code]
        if set_row is None:
            # Không có set tương ứng: vẫn bảo đảm cột default_accessory_set
            # lấy từ pk_set cũ nếu còn.
            if "default_accessory_set" in bom_cols and _empty(bom.get("default_accessory_set")) and bom.get("pk_set"):
                _update_row(BOM_DOCTYPE, bom_name, {"default_accessory_set": bom.get("pk_set")})
            continue

        set_name = set_row.get("name")
        claimed_sets.add(set_name)
        updates = {}
        for field in COPY_FIELDS:
            if field not in bom_cols:
                continue
            if _empty(bom.get(field)) and not _empty(set_row.get(field)):
                updates[field] = set_row.get(field)
        if ("default_accessory_set" in bom_cols
                and _empty(updates.get("default_accessory_set"))
                and _empty(bom.get("default_accessory_set"))
                and _empty(set_row.get("default_accessory_set"))
                and bom.get("pk_set")):
            updates["default_accessory_set"] = bom.get("pk_set")
        if "default_accessory_set" in bom_cols and _empty(bom.get("default_accessory_set")):
            legacy_pk = set_row.get("pk_set") or bom.get("pk_set")
            if _empty(bom.get("default_accessory_set")) and legacy_pk:
                updates.setdefault("default_accessory_set", legacy_pk)
        if updates:
            _update_row(BOM_DOCTYPE, bom_name, updates)

        _copy_items(set_name, bom_name)

    # Set mồ côi: tạo AL BOM mới cùng mã/tên để không mất cấu hình.
    for set_name, set_row in sets_by_name.items():
        if set_name in claimed_sets:
            continue
        _create_bom_from_set(set_row)


def _copy_items(set_name, bom_name):
    """Chép dòng `AL Bom Item` của set sang BOM (bỏ qua nếu BOM đã có dòng)."""
    if not _table_exists(ITEM_DOCTYPE):
        return 0
    existing = frappe.db.sql(
        "select count(*) from `tab%s` where `parenttype` = %%s and `parent` = %%s"
        % ITEM_DOCTYPE,
        (BOM_DOCTYPE, bom_name),
    )
    if existing and existing[0][0]:
        return 0

    rows = frappe.db.sql(
        "select * from `tab%s` where `parenttype` = %%s and `parent` = %%s "
        "order by `idx` asc, `name` asc" % ITEM_DOCTYPE,
        (LEGACY_DOCTYPE, set_name),
        as_dict=True,
    ) or []
    if not rows:
        return 0
    table_cols = _columns(ITEM_DOCTYPE)
    inserted = 0
    for source in rows:
        row = dict(source)
        new_name = _new_item_name()
        row["name"] = new_name
        row["parent"] = bom_name
        row["parenttype"] = BOM_DOCTYPE
        row["parentfield"] = "items"
        cols = [c for c in row.keys() if c in table_cols]
        if not cols:
            continue
        try:
            frappe.db.sql(
                "insert into `tab%s` (%s) values (%s)"
                % (
                    ITEM_DOCTYPE,
                    ", ".join("`%s`" % c for c in cols),
                    ", ".join(["%s"] * len(cols)),
                ),
                tuple(row.get(c) for c in cols),
            )
            inserted += 1
        except Exception:
            frappe.log_error(
                message=frappe.get_traceback(),
                title="merge_bom_set_into_bom: không chép được dòng BOM %s → %s"
                      % (set_name, bom_name),
            )
            raise
    return inserted


def _new_item_name():
    for _ in range(20):
        name = frappe.generate_hash(length=10)
        exists = frappe.db.sql(
            "select 1 from `tab%s` where `name` = %%s" % ITEM_DOCTYPE, (name,))
        if not exists:
            return name
    frappe.throw("merge_bom_set_into_bom: không sinh được name duy nhất cho AL Bom Item.")


def _create_bom_from_set(set_row):
    """Set không BOM nào dùng: tạo AL BOM mới cùng mã để giữ dữ liệu."""
    code = (set_row.get("set_code") or set_row.get("name") or "").strip()
    if not code:
        return None
    exists = frappe.db.sql(
        "select `name` from `tab%s` where `name` = %%s or `bom_code` = %%s limit 1"
        % BOM_DOCTYPE,
        (code, code),
    )
    if exists:
        _copy_items(set_row.get("name"), exists[0][0])
        return exists[0][0]
    if not _table_exists(BOM_DOCTYPE):
        return None
    cols = _columns(BOM_DOCTYPE)
    values = {
        "name": code,
        "bom_code": code,
        "bom_name": set_row.get("set_name") or code,
        "representative_item": set_row.get("item_code"),
        "is_active": set_row.get("is_active", 1),
    }
    for field in COPY_FIELDS:
        if field not in values or _empty(values.get(field)):
            if not _empty(set_row.get(field)):
                values[field] = set_row.get(field)
    if _empty(values.get("default_accessory_set")) and set_row.get("pk_set"):
        values["default_accessory_set"] = set_row.get("pk_set")
    # Cột hệ thống bắt buộc khi chèn SQL thô.
    for sys_field, default in (
        ("owner", "Administrator"),
        ("modified_by", "Administrator"),
        ("creation", frappe.utils.now()),
        ("modified", frappe.utils.now()),
        ("docstatus", 0),
        ("idx", 0),
    ):
        values.setdefault(sys_field, default)
    clean = {k: v for k, v in values.items() if k in cols}
    try:
        frappe.db.sql(
            "insert into `tab%s` (%s) values (%s)"
            % (
                BOM_DOCTYPE,
                ", ".join("`%s`" % c for c in clean),
                ", ".join(["%s"] * len(clean)),
            ),
            tuple(clean.values()),
        )
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="merge_bom_set_into_bom: không tạo được AL BOM cho set mồ côi %s" % code,
        )
        raise
    _copy_items(set_row.get("name"), code)
    return code


# ══════════════════════════════════════════════════════════════════
# 3) Snapshot BOM Version
# ══════════════════════════════════════════════════════════════════
def _snapshot_set_map():
    """`{bom_name: set_code}` đọc từ snapshot cũ (cho trường hợp cột bom_set mất)."""
    out = {}
    for row in _select(VERSION_DOCTYPE, ("bom", "bom_set_snapshot")):
        raw = row.get("bom_set_snapshot")
        if not raw:
            continue
        try:
            snap = json.loads(raw) if isinstance(raw, str) else raw
        except Exception:
            continue
        if not isinstance(snap, dict):
            continue
        set_code = snap.get("set_code") or snap.get("bom_code") or snap.get("name")
        if set_code and row.get("bom"):
            out.setdefault(row.get("bom"), set_code)
    return out


def _migrate_versions():
    """Bổ sung ô cấu hình còn thiếu vào snapshot cũ; giữ nguyên `items`."""
    if not _table_exists(VERSION_DOCTYPE) or not _table_exists(BOM_DOCTYPE):
        return
    bom_map = {}
    for bom in _select(BOM_DOCTYPE, ("name", "bom_code", "bom_name", *SNAPSHOT_FIELDS)):
        bom_map[bom.get("name")] = bom
        if bom.get("bom_code"):
            bom_map.setdefault(bom.get("bom_code"), bom)

    for row in _select(VERSION_DOCTYPE, ("name", "bom", "bom_set_snapshot")):
        raw = row.get("bom_set_snapshot")
        if not raw:
            continue
        try:
            snap = json.loads(raw) if isinstance(raw, str) else raw
        except Exception:
            continue
        if not isinstance(snap, dict):
            continue
        bom = bom_map.get(row.get("bom")) or {}
        changed = False
        # Bí danh cũ cho code đọc cũ — luôn có cả 2 cặp khoá.
        for new_key, old_key, fallback in (
            ("bom_code", "set_code", bom.get("bom_code") or bom.get("name")),
            ("bom_name", "set_name", bom.get("bom_name")),
        ):
            if not snap.get(new_key) and fallback:
                snap[new_key] = fallback
                changed = True
            if not snap.get(old_key) and (snap.get(new_key) or fallback):
                snap[old_key] = snap.get(new_key) or fallback
                changed = True
        for field in SNAPSHOT_FIELDS:
            if snap.get(field) not in (None, "") or not bom:
                continue
            value = bom.get(field)
            if value not in (None, ""):
                snap[field] = value
                changed = True
        # Snapshot cũ chưa có `item_code`; đây là khoá cũ của representative.
        if not snap.get("item_code") and bom.get("representative_item"):
            snap["item_code"] = bom.get("representative_item")
            changed = True
        if not changed:
            continue
        try:
            frappe.db.sql(
                "update `tab%s` set `bom_set_snapshot` = %%s where `name` = %%s"
                % VERSION_DOCTYPE,
                (json.dumps(snap, ensure_ascii=False, indent=2, default=str), row.get("name")),
            )
        except Exception:
            frappe.log_error(
                message=frappe.get_traceback(),
                title="merge_bom_set_into_bom: không cập nhật được snapshot %s"
                      % row.get("name"),
            )


# ══════════════════════════════════════════════════════════════════
# 4) Metadata công thức (FVB + AL Formula Field)
# ══════════════════════════════════════════════════════════════════
def _migrate_formula_metadata():
    _migrate_fvb()
    _migrate_formula_fields()


def _migrate_fvb():
    doctype = "Formula Variable Binding"
    if not _table_exists(doctype):
        return
    cols = _columns(doctype)
    if "applies_to_doctype" not in cols:
        return
    is_global_col = "`is_global`" if "is_global" in cols else "0"
    existing = frappe.db.sql(
        "select `variable_name`, %s from `tab%s` where `applies_to_doctype` = %%s"
        % (is_global_col, doctype),
        (BOM_DOCTYPE,),
    ) or []
    existing_keys = {(r[0], int(r[1] or 0)) for r in existing}
    old_rows = frappe.db.sql(
        "select `name`, `variable_name`, %s from `tab%s` where `applies_to_doctype` = %%s"
        % (is_global_col, doctype),
        (LEGACY_DOCTYPE,),
    ) or []
    for name, var_name, is_global in old_rows:
        key = (var_name, int(is_global or 0))
        if key in existing_keys:
            frappe.db.sql("delete from `tab%s` where `name` = %%s" % doctype, (name,))
        else:
            frappe.db.sql(
                "update `tab%s` set `applies_to_doctype` = %%s where `name` = %%s"
                % doctype,
                (BOM_DOCTYPE, name),
            )
            existing_keys.add(key)


def _migrate_formula_fields():
    doctype = "AL Formula Field"
    if not _table_exists(doctype):
        return
    cols = _columns(doctype)
    if "target_doctype" not in cols:
        return
    # Dọn field đã gỡ khỏi AL Bom Item (cả tên cũ lẫn AL BOM).
    for fieldname in REMOVED_FORMULA_FIELDS:
        frappe.db.sql(
            "delete from `tab%s` where `target_doctype` in (%%s, %%s) "
            "and `child_table` = 'items' and `fieldname` = %%s"
            % doctype,
            (LEGACY_DOCTYPE, BOM_DOCTYPE, fieldname),
        )
    existing = frappe.db.sql(
        "select `child_table`, `fieldname` from `tab%s` where `target_doctype` = %%s"
        % doctype,
        (BOM_DOCTYPE,),
    ) or []
    existing_keys = {(r[0] or "", r[1] or "") for r in existing}
    for name, child_table, fieldname in frappe.db.sql(
        "select `name`, `child_table`, `fieldname` from `tab%s` "
        "where `target_doctype` = %%s" % doctype,
        (LEGACY_DOCTYPE,),
    ) or []:
        key = (child_table or "", fieldname or "")
        if key in existing_keys:
            frappe.db.sql("delete from `tab%s` where `name` = %%s" % doctype, (name,))
        else:
            frappe.db.sql(
                "update `tab%s` set `target_doctype` = %%s where `name` = %%s"
                % doctype,
                (BOM_DOCTYPE, name),
            )
            existing_keys.add(key)


# ══════════════════════════════════════════════════════════════════
# 5) Profile mặc định
# ══════════════════════════════════════════════════════════════════
def _assign_default_profile():
    profile_doctype = "AL Variable Profile"
    if not _table_exists(profile_doctype) or not _table_exists(BOM_DOCTYPE):
        return
    if not frappe.db.exists(profile_doctype, PROFILE_CODE):
        return
    try:
        # Đổi tên hiển thị profile cũ cho khớp mô hình mới.
        frappe.db.sql(
            "update `tab%s` set `profile_name` = %%s where `name` = %%s "
            "and `profile_name` = %%s" % profile_doctype,
            (NEW_PROFILE_NAME, PROFILE_CODE, LEGACY_PROFILE_NAME),
        )
    except Exception:
        pass
    if "variable_profile" not in _columns(BOM_DOCTYPE):
        return
    frappe.db.sql(
        "update `tab%s` set `variable_profile` = %%s "
        "where ifnull(`variable_profile`, '') = ''" % BOM_DOCTYPE,
        (PROFILE_CODE,),
    )


# ══════════════════════════════════════════════════════════════════
# 6) Dọn sidebar + DocType + bảng cũ
# ══════════════════════════════════════════════════════════════════
def _cleanup_sidebar():
    doctype = "Workspace Sidebar Item"
    if not _table_exists(doctype):
        return
    try:
        names = frappe.db.sql(
            "select `name` from `tab%s` where `link_to` = %%s or `label` = %%s"
            % doctype,
            (LEGACY_DOCTYPE, LEGACY_DOCTYPE),
            as_dict=True,
        ) or []
        for row in names:
            name = row.get("name")
            try:
                frappe.delete_doc(doctype, name, force=True, ignore_permissions=True)
            except Exception:
                frappe.db.sql("delete from `tab%s` where `name` = %%s" % doctype, (name,))
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="merge_bom_set_into_bom: không gỡ được mục sidebar AL Bom Set",
        )


def _delete_legacy_doctype():
    if not frappe.db.exists("DocType", LEGACY_DOCTYPE):
        return
    try:
        frappe.delete_doc(
            "DocType", LEGACY_DOCTYPE, force=True, ignore_permissions=True)
    except Exception as exc:
        message = (
            "Không xoá được DocType `%s` sau khi đã gộp dữ liệu vào AL BOM: %s. "
            "Còn ô/liên kết trỏ tới nó — gỡ rồi chạy lại patch: "
            "bench --site <site> execute "
            "alumglass.patches.v1_0.merge_bom_set_into_bom.execute"
            % (LEGACY_DOCTYPE, exc))
        frappe.log_error(message=message, title="Xoá DocType AL Bom Set thất bại")
        frappe.throw(message)


def _drop_legacy_table():
    if not _table_exists(LEGACY_DOCTYPE):
        return
    try:
        frappe.db.sql_ddl("DROP TABLE IF EXISTS `tab%s`" % LEGACY_DOCTYPE)
    except Exception as exc:
        message = (
            "Không DROP được bảng `tab%s` sau khi đã gộp dữ liệu vào AL BOM: %s. "
            "Dữ liệu đã nằm trong AL BOM; chạy tay `DROP TABLE IF EXISTS "
            "`tab%s`` rồi migrate lại." % (LEGACY_DOCTYPE, exc, LEGACY_DOCTYPE))
        frappe.log_error(message=message, title="DROP bảng AL Bom Set thất bại")
        frappe.throw(message)
