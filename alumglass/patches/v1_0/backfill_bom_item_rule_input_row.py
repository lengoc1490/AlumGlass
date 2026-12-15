# -*- coding: utf-8 -*-
"""v1_0 (post_model_sync) — điền `rule_input_row` cho dữ liệu BOM cũ.

Owner báo lỗi dialog quotation: dòng chọn mã theo quy tắc ROW thiếu
`rule_input_row` (dữ liệu cũ, hoặc snapshot cũ thiếu field) nên engine
không chọn được mã vật tư. Patch này chạy SAU khi Frappe đồng bộ DocType,
idempotent (chạy lại không sửa thêm):

1. Mọi `AL Bom Item` có `item_selection_mode = 'Rule'`, rule của nó có
   `input_scope = 'ROW'` và `rule_input_row` rỗng:
   - ưu tiên cột legacy `rule_input_expr` (`items.<dòng>.<cột>`) nếu cột còn
     trong DB (kiểm tra `frappe.db.has_column` trước khi SELECT);
   - nếu không có, suy theo slug — chỉ nhận khi ĐÚNG MỘT dòng khác cùng bộ
     BOM (`parent`) khớp quy tắc slug của engine (`rule_input`).

2. Mọi `AL BOM Version.bom_set_snapshot` (JSON): từng item thiếu
   `rule_input_row` với rule ROW — lấy từ `rule_input_expr` ngay trong
   snapshot, hoặc suy slug trên chính danh sách item của snapshot; ghi lại
   JSON (giữ nguyên khoá khác, `ensure_ascii=False`) chỉ khi có thay đổi.

Nguyên tắc an toàn: đọc thẳng bảng bằng SQL (không load doc), bảng/cột thiếu
⇒ bỏ qua + ghi log, ⛔ `frappe.db.commit()`, ⛔ chết migrate.
"""
import json

import frappe

from alumglass.al_formula_rules import rule_input

ITEM_DOCTYPE = "AL Bom Item"
RULE_DOCTYPE = "AL Rule"
VERSION_DOCTYPE = "AL BOM Version"

_ITEM_REQUIRED_COLUMNS = (
    "name", "parent", "slug", "item_selection_mode", "item_rule",
    "rule_input_row",
)


def _log(message):
    """Ghi log — lỗi logger ⛔ làm chết migrate."""
    try:
        frappe.logger("alumglass").info(
            "backfill_bom_item_rule_input_row: %s" % message)
    except Exception:  # noqa: BLE001
        pass


def _table_exists(doctype):
    try:
        return bool(frappe.db.table_exists(doctype, cached=False))
    except Exception:  # noqa: BLE001 — site thiếu bảng ⇒ coi như chưa có
        return False


def _has_column(doctype, column):
    try:
        return bool(frappe.db.has_column(doctype, column))
    except Exception:  # noqa: BLE001
        return False


def _load_row_rule_codes():
    """Tập mã `AL Rule` có `input_scope = 'ROW'`; rỗng khi chưa đọc được."""
    if not (_table_exists(RULE_DOCTYPE)
            and _has_column(RULE_DOCTYPE, "input_scope")):
        _log("bỏ qua: chưa có bảng/cột %s.input_scope" % RULE_DOCTYPE)
        return set()
    try:
        rows = frappe.db.sql(
            "select `name` from `tab%s` where `input_scope` = %%s"
            % RULE_DOCTYPE,
            (rule_input.ROW_SCOPE,),
            as_dict=True,
        ) or []
    except Exception:  # noqa: BLE001
        _log("không đọc được %s — bỏ qua patch" % RULE_DOCTYPE)
        return set()
    return {row.get("name") for row in rows if row.get("name")}


def _load_items():
    """Toàn bộ `AL Bom Item` cần cho suy slug; None khi bảng/cột thiếu."""
    if not _table_exists(ITEM_DOCTYPE):
        return None
    if not all(_has_column(ITEM_DOCTYPE, col)
               for col in _ITEM_REQUIRED_COLUMNS):
        _log("bỏ qua: thiếu cột trên %s" % ITEM_DOCTYPE)
        return None
    columns = list(_ITEM_REQUIRED_COLUMNS)
    has_expr = _has_column(ITEM_DOCTYPE, "rule_input_expr")
    if has_expr:
        columns.append("rule_input_expr")
    column_sql = ", ".join("`%s`" % col for col in columns)
    try:
        rows = frappe.db.sql(
            "select %s from `tab%s` order by `parent` asc, `name` asc"
            % (column_sql, ITEM_DOCTYPE),
            as_dict=True,
        ) or []
    except Exception:  # noqa: BLE001
        _log("không đọc được %s — bỏ qua" % ITEM_DOCTYPE)
        return None
    if not has_expr:
        for row in rows:
            row["rule_input_expr"] = ""
    return rows


def _infer_row_slug(item, candidate_slugs):
    """Dòng nguồn cho 1 item: legacy `rule_input_expr` → suy slug."""
    legacy = rule_input.input_row_from_legacy_expr(
        item.get("rule_input_expr"))
    if legacy:
        return legacy
    return rule_input.infer_input_row_from_slug(
        item.get("slug"), candidate_slugs)


def _needs_backfill(item, row_rule_codes):
    return (
        (item.get("item_selection_mode") or "").strip() == "Rule"
        and (item.get("item_rule") or "") in row_rule_codes
        and not str(item.get("rule_input_row") or "").strip()
    )


def _plan_item_updates(row_rule_codes):
    """Danh sách `(name, row_slug)` cần điền trên `AL Bom Item`."""
    if not row_rule_codes:
        return []
    rows = _load_items()
    if rows is None:
        return []
    siblings = {}
    for row in rows:
        parent = row.get("parent") or ""
        slug = str(row.get("slug") or "").strip()
        if slug:
            siblings.setdefault(parent, []).append(slug)
    updates = []
    for row in rows:
        if not _needs_backfill(row, row_rule_codes):
            continue
        slug = _infer_row_slug(
            row, siblings.get(row.get("parent") or "", []))
        if slug and row.get("name"):
            updates.append((row.get("name"), slug))
    return updates


def _load_versions():
    if not (_table_exists(VERSION_DOCTYPE)
            and _has_column(VERSION_DOCTYPE, "bom_set_snapshot")):
        _log("bỏ qua: chưa có bảng/cột %s.bom_set_snapshot"
             % VERSION_DOCTYPE)
        return []
    try:
        return frappe.db.sql(
            "select `name`, `bom_set_snapshot` from `tab%s` "
            "where `bom_set_snapshot` is not null "
            "and `bom_set_snapshot` != ''" % VERSION_DOCTYPE,
            as_dict=True,
        ) or []
    except Exception:  # noqa: BLE001
        _log("không đọc được %s — bỏ qua phần snapshot" % VERSION_DOCTYPE)
        return []


def _backfill_snapshot(snap, row_rule_codes):
    """Điền `rule_input_row` trong snapshot tại chỗ; trả số item đã điền."""
    if not isinstance(snap, dict):
        return 0
    items = snap.get("items")
    if not isinstance(items, list):
        return 0
    candidates = [
        item.get("slug") for item in items if isinstance(item, dict)
    ]
    filled = 0
    for item in items:
        if not isinstance(item, dict):
            continue
        if not _needs_backfill(item, row_rule_codes):
            continue
        slug = _infer_row_slug(item, candidates)
        if not slug:
            continue
        item["rule_input_row"] = slug
        filled += 1
    return filled


def execute():
    """Chạy trong `bench migrate` (post_model_sync). Idempotent."""
    row_rule_codes = _load_row_rule_codes()

    rows_fixed = 0
    for name, slug in _plan_item_updates(row_rule_codes):
        try:
            frappe.db.set_value(
                ITEM_DOCTYPE, name, "rule_input_row", slug,
                update_modified=False)
            rows_fixed += 1
        except Exception as exc:  # noqa: BLE001 — 1 dòng lỗi ⛔ chặn cả patch
            _log("lỗi ghi dòng %s: %s" % (name, exc))

    versions_fixed = 0
    for row in _load_versions():
        name = row.get("name")
        raw = row.get("bom_set_snapshot")
        try:
            snap = json.loads(raw) if isinstance(raw, str) else raw
        except (TypeError, ValueError):
            _log("snapshot của %s không phải JSON — bỏ qua" % name)
            continue
        filled = _backfill_snapshot(snap, row_rule_codes)
        if not filled:
            continue
        try:
            frappe.db.set_value(
                VERSION_DOCTYPE, name, "bom_set_snapshot",
                json.dumps(snap, ensure_ascii=False),
                update_modified=False)
            versions_fixed += 1
        except Exception as exc:  # noqa: BLE001
            _log("lỗi ghi version %s: %s" % (name, exc))

    summary = {
        "item_rows_filled": rows_fixed,
        "versions_updated": versions_fixed,
    }
    _log("đã điền rule_input_row cho %d dòng %s, cập nhật %d %s"
         % (rows_fixed, ITEM_DOCTYPE, versions_fixed, VERSION_DOCTYPE))
    print("  · AL Bom Item: điền dòng nguồn cho %d dòng; "
          "AL BOM Version: cập nhật %d snapshot" % (rows_fixed, versions_fixed))
    return summary
