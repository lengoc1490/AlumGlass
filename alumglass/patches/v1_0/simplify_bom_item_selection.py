# -*- coding: utf-8 -*-
"""v1_0 (pre_model_sync) — chuyển AL Bom Item sang mô hình chọn mã gọn.

Owner chốt 2026-12-15: bỏ chế độ chọn mã `Formula` và bỏ biểu thức
`rule_input_expr`; chỉ còn **Mã cố định** / **Theo quy tắc**, dữ liệu tra của
quy tắc khai MỘT nơi trên `AL Rule`: `input_variable` + `input_scope`
(ROW/GLOBAL). Patch này chạy TRƯỚC khi Frappe đồng bộ JSON DocType (lúc cột
`rule_input_expr` / giá trị `Formula` còn trong DB) để chuyển dữ liệu cũ:

1. `item_selection_mode = Formula`:
   - có `item_code` ⇒ `Fixed`;
   - không có `item_code` nhưng có `item_rule` ⇒ `Rule`;
   - còn lại ⇒ `Fixed` (ghi log để người vận hành biết dòng nào cần xem lại).

2. `rule_input_expr = items.<dòng>.<cột>`:
   - tách `<dòng>` ⇒ điền `rule_input_row` nếu đang trống;
   - tách `<cột>` ⇒ bản đồ sang biến `AL Variable Library`
     (`glass_thick` → `total_thick_mm` nếu danh mục có tên chuẩn), điền
     `AL Rule.input_variable` / `input_scope` / `input_label` nếu quy tắc
     chưa khai (chỉ điền khi MỌI dòng của quy tắc cùng một biến, biến theo
     dòng và engine đọc được ở bước chọn mã);
   - quy tắc ĐÃ khai biến sẵn ⇒ giữ nguyên khai báo, chỉ điền dòng nguồn
     còn trống nếu quy tắc theo phạm vi dòng;
   - biểu thức không parse được / cột không có trong danh mục / công thức
     nhiều cột khác nhau ⇒ ghi log cảnh báo, KHÔNG ném lỗi, KHÔNG chết
     migrate. Engine sẽ báo thiếu nguồn bằng câu người đọc được.

Nguyên tắc an toàn: idempotent (chạy lại không ghi thêm), chỉ điền field
đang trống, chịu được bảng/cột chưa có, ⛔ `frappe.db.commit()`.
"""
import json
import re

import frappe

from alumglass.al_formula_rules import rule_input

ITEM_DOCTYPE = "AL Bom Item"
RULE_DOCTYPE = "AL Rule"
VARIABLE_DOCTYPE = rule_input.VARIABLE_DOCTYPE

#: Biểu thức cũ phải khớp TOÀN BỘ dạng `items.<slug>.<field>`.
_ITEM_EXPR_RE = re.compile(r"^items\.([A-Za-z_][\w-]*)\.([A-Za-z_]\w*)$")

_RULE_BASE_FIELDS = ("name", "result_type", "input_variable", "input_scope",
                     "input_label")


def _log(level, message):
    """Ghi log — lỗi logger ⛔ làm chết migrate."""
    try:
        logger = frappe.logger("alumglass")
        getattr(logger, level, logger.info)(
            "simplify_bom_item_selection: %s" % message)
    except Exception:  # noqa: BLE001
        pass


def _get_rows(doctype, fields, filters=None):
    """`frappe.get_all` chịu lỗi — None khi bảng/cột chưa có."""
    try:
        rows = frappe.get_all(
            doctype, filters=filters, fields=list(fields))
    except Exception:  # noqa: BLE001 — site chưa migrate ⇒ bỏ qua
        return None
    return None if rows is None else list(rows)


def _load_items():
    """Toàn bộ AL Bom Item; thiếu cột `rule_input_expr` vẫn đọc được."""
    base = ("name", "slug", "item_selection_mode", "item_code", "item_rule",
            "rule_input_row")
    rows = _get_rows(ITEM_DOCTYPE, base + ("rule_input_expr",))
    if rows is None:
        rows = _get_rows(ITEM_DOCTYPE, base)
        if rows is None:
            return None
        for row in rows:
            row["rule_input_expr"] = ""
    return rows


def _load_rules():
    rows = _get_rows(RULE_DOCTYPE, _RULE_BASE_FIELDS)
    if rows is None:
        rows = _get_rows(RULE_DOCTYPE, ("name", "result_type"))
        if rows is None:
            return None
        for row in rows:
            for field in ("input_variable", "input_scope", "input_label"):
                row[field] = ""
    return {row.get("name"): row for row in rows if row.get("name")}


def _load_variables():
    rows = _get_rows(VARIABLE_DOCTYPE, ("name", "group_label", "var_label"))
    if not rows:
        return {}
    return {row.get("name"): row for row in rows if row.get("name")}


def _scope_and_label(variable):
    row = variable or {}
    scope = (rule_input.ROW_SCOPE
             if (row.get("group_label") or "").strip()
             == rule_input.ROW_LITERAL_CATEGORY
             else rule_input.GLOBAL_SCOPE)
    return scope, (row.get("var_label") or "").strip()


def _plan_mode_conversion(items):
    """Dòng `Formula` → `Fixed`/`Rule`. Trả list `{name, value, reason}`."""
    updates, unresolved = [], []
    for row in items:
        mode = (row.get("item_selection_mode") or "").strip()
        if mode != "Formula":
            continue
        item_code = (row.get("item_code") or "").strip()
        item_rule = (row.get("item_rule") or "").strip()
        if item_code:
            value, reason = "Fixed", "có mã vật tư"
        elif item_rule:
            value, reason = "Rule", "không có mã vật tư, có quy tắc"
        else:
            value, reason = "Fixed", "không có mã vật tư lẫn quy tắc"
            unresolved.append(row.get("name"))
        updates.append({"name": row.get("name"), "value": value,
                        "reason": reason})
    if unresolved:
        _log("warning",
             "%d dòng mode Formula không có mã vật tư/quy tắc → Fixed: %s"
             % (len(unresolved), ", ".join(str(n) for n in unresolved)))
    return updates


def _plan_rule_input_conversion(items, rules, variables):
    """Chuyển `rule_input_expr` cũ → `AL Rule.input_variable` + dòng nguồn.

    Trả `(rule_updates, row_updates, skipped)`.
    """
    rows_by_rule = {}
    skipped = []
    for row in items:
        rule_code = (row.get("item_rule") or "").strip()
        expr = str(row.get("rule_input_expr") or "").strip()
        if not expr:
            continue
        if not rule_code:
            skipped.append({
                "row": row.get("name"), "slug": row.get("slug"),
                "reason": "có biểu thức nhưng chưa chọn quy tắc"})
            continue
        match = _ITEM_EXPR_RE.match(expr)
        if not match:
            skipped.append({
                "row": row.get("name"), "slug": row.get("slug"),
                "rule": rule_code,
                "reason": "biểu thức không đúng dạng items.<dòng>.<cột>"})
            continue
        rows_by_rule.setdefault(rule_code, []).append({
            "row": row, "slug": match.group(1), "field": match.group(2),
            "expr": expr,
        })

    rule_updates, row_updates = [], []
    for rule_code, entries in rows_by_rule.items():
        rule = rules.get(rule_code)
        if not rule:
            skipped.append({
                "rule": rule_code,
                "reason": "không tìm thấy AL Rule",
                "rows": [e["row"].get("name") for e in entries]})
            continue
        if (rule.get("result_type") or "") != "ITEM":
            skipped.append({
                "rule": rule_code,
                "reason": "quy tắc không trả mã vật tư (result_type != ITEM)",
                "rows": [e["row"].get("name") for e in entries]})
            continue

        existing_var = (rule.get("input_variable") or "").strip()
        if existing_var:
            scope = (rule.get("input_scope") or "").strip().upper()
            if scope not in (rule_input.ROW_SCOPE, rule_input.GLOBAL_SCOPE):
                scope = rule_input.scope_of_variable(existing_var)
            if scope == rule_input.ROW_SCOPE:
                for entry in entries:
                    if str(entry["row"].get("rule_input_row") or "").strip():
                        continue
                    row_updates.append({
                        "doctype": ITEM_DOCTYPE,
                        "name": entry["row"].get("name"),
                        "field": "rule_input_row",
                        "value": entry["slug"],
                    })
            else:
                skipped.append({
                    "rule": rule_code,
                    "reason": "quy tắc đã khai biến toàn cục — bỏ qua biểu "
                              "thức dòng cũ",
                    "rows": [e["row"].get("name") for e in entries]})
            continue

        # Quy tắc chưa khai biến: mọi dòng phải cùng một biến tra được.
        mapped = []
        reason = ""
        for entry in entries:
            field = entry["field"]
            if field == "glass_thick" and "total_thick_mm" in variables:
                field = "total_thick_mm"
            variable = variables.get(field)
            if variable is None:
                reason = ("cột '%s' không có trong %s"
                          % (field, VARIABLE_DOCTYPE))
                break
            scope, label = _scope_and_label(variable)
            if (scope != rule_input.ROW_SCOPE
                    or not rule_input.is_row_variable_resolvable(field)):
                reason = ("biến '%s' theo dòng nhưng engine không đọc được ở "
                          "bước chọn mã" % field)
                break
            mapped.append((entry, field, scope, label))

        if reason:
            skipped.append({
                "rule": rule_code, "reason": reason,
                "rows": [e["row"].get("name") for e in entries]})
            continue

        fields = {item[1] for item in mapped}
        if len(fields) != 1:
            skipped.append({
                "rule": rule_code,
                "reason": "các dòng dùng nhiều cột khác nhau: %s"
                          % ", ".join(sorted(fields)),
                "rows": [e["row"].get("name") for e in entries]})
            continue

        _entry, var_name, scope, label = mapped[0]
        payload = {
            "rule": rule_code,
            "input_variable": var_name,
            "input_scope": scope,
            "input_label": ("" if (rule.get("input_label") or "").strip()
                            else label),
        }
        rule_updates.append(payload)
        for entry, _field, _scope, _label in mapped:
            if str(entry["row"].get("rule_input_row") or "").strip():
                continue
            row_updates.append({
                "doctype": ITEM_DOCTYPE,
                "name": entry["row"].get("name"),
                "field": "rule_input_row",
                "value": entry["slug"],
            })
    return rule_updates, row_updates, skipped


def build_plan():
    """Tính kế hoạch (chỉ đọc) — dùng chung cho `execute`/`dry_run`."""
    items = _load_items()
    if items is None:
        return {
            "mode_updates": [], "rule_updates": [], "row_updates": [],
            "skipped": [{"reason": "không đọc được bảng %s" % ITEM_DOCTYPE}],
        }
    rules = _load_rules()
    variables = _load_variables()
    mode_updates = _plan_mode_conversion(items)
    if rules is None:
        return {
            "mode_updates": mode_updates, "rule_updates": [],
            "row_updates": [],
            "skipped": [{"reason": "không đọc được bảng %s" % RULE_DOCTYPE}],
        }
    rule_updates, row_updates, skipped = _plan_rule_input_conversion(
        items, rules, variables)
    return {
        "mode_updates": mode_updates,
        "rule_updates": rule_updates,
        "row_updates": row_updates,
        "skipped": skipped,
    }


def _apply(plan):
    written_modes = written_rules = written_rows = 0
    errors = []
    for update in plan["mode_updates"]:
        try:
            frappe.db.set_value(
                ITEM_DOCTYPE, update["name"], "item_selection_mode",
                update["value"], update_modified=False)
            written_modes += 1
        except Exception as exc:  # noqa: BLE001 — 1 dòng lỗi ⛔ chặn cả patch
            errors.append("mode %s: %s" % (update["name"], exc))
    for update in plan["rule_updates"]:
        payload = {
            "input_variable": update["input_variable"],
            "input_scope": update["input_scope"],
        }
        if update.get("input_label"):
            payload["input_label"] = update["input_label"]
        try:
            frappe.db.set_value(
                RULE_DOCTYPE, update["rule"], payload,
                update_modified=False)
            written_rules += 1
        except Exception as exc:  # noqa: BLE001
            errors.append("rule %s: %s" % (update["rule"], exc))
    for update in plan["row_updates"]:
        try:
            frappe.db.set_value(
                update["doctype"], update["name"], update["field"],
                update["value"], update_modified=False)
            written_rows += 1
        except Exception as exc:  # noqa: BLE001 — cột chưa migrate ⇒ dừng
            errors.append("dòng %s: %s" % (update["name"], exc))
            break
    return written_modes, written_rules, written_rows, errors


def _summary(plan, written_modes=0, written_rules=0, written_rows=0,
             errors=None):
    return {
        "modes_to_update": len(plan["mode_updates"]),
        "rules_to_update": len(plan["rule_updates"]),
        "item_rows_to_update": len(plan["row_updates"]),
        "modes_written": written_modes,
        "rules_written": written_rules,
        "item_rows_written": written_rows,
        "skipped": len(plan["skipped"]),
        "skipped_detail": plan["skipped"],
        "errors": list(errors or []),
    }


def execute():
    """Chạy trong `bench migrate` (pre_model_sync)."""
    plan = build_plan()
    written_modes, written_rules, written_rows, errors = _apply(plan)
    summary = _summary(plan, written_modes, written_rules, written_rows,
                       errors)
    for item in plan["skipped"]:
        _log("warning", "bỏ qua: %s" % json.dumps(item, ensure_ascii=False,
                                                   default=str))
    for err in errors:
        _log("warning", "lỗi ghi: %s" % err)
    _log("info", json.dumps(summary, ensure_ascii=False, default=str))
    print("  · AL Bom Item: %d dòng Formula chuyển chế độ, %d dòng điền "
          "dòng nguồn; %d AL Rule điền biến tra; bỏ qua %d"
          % (written_modes, written_rows, written_rules,
             len(plan["skipped"])))
    return summary


def dry_run():
    """Chỉ đọc — kiểm kế hoạch trước khi migrate."""
    plan = build_plan()
    summary = _summary(plan)
    summary["dry_run"] = True
    summary["planned"] = {
        "modes": list(plan["mode_updates"]),
        "rules": list(plan["rule_updates"]),
        "item_rows": list(plan["row_updates"]),
        "skipped": list(plan["skipped"]),
    }
    return summary
