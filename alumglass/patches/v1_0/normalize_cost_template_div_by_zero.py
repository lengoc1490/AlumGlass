# -*- coding: utf-8 -*-
"""Chuẩn hoá công thức chia trần cũ `GIA_BAN / TONG_M2` thành `safe_div`.

VÌ SAO CẦN THÊM PATCH
─────────────────────
`v28_13.fix_cost_template_div_by_zero` chỉ vá `AL BOM Version` có
`workflow_state = Published`. Bản nháp/phiên bản khác hoặc template sống còn
dòng `GIA_BAN / TONG_M2` ⇒ khi dòng mới chưa có kích thước (TONG_M2 = 0) engine
chia cho 0. Engine đã được vá để không ném fatal, nhưng dữ liệu vẫn nên được
chuẩn hoá về `safe_div(...)`.

CHỈ đổi khi công thức khớp CHÍNH XÁC mẫu cũ (sau chuẩn hoá khoảng trắng) —
công thức người dùng tự đặt khác không bị đụng. Idempotent: chạy lại không
ghi gì thêm.
"""
import json

import frappe

_OLD_FORMULA = "GIA_BAN / TONG_M2"
_NEW_FORMULA = "safe_div(GIA_BAN, TONG_M2, 0)"


def _norm(value):
    return " ".join((value or "").split())


def execute():
    changed_rows = 0
    rows = frappe.get_all(
        "AL Cost Template Item",
        filters={"parenttype": "AL Cost Template"},
        fields=["name", "calc_formula"],
    ) or []
    for row in rows:
        if _norm(row.get("calc_formula")) == _norm(_OLD_FORMULA):
            frappe.db.set_value(
                "AL Cost Template Item", row["name"], "calc_formula", _NEW_FORMULA)
            changed_rows += 1

    changed_versions = 0
    versions = frappe.get_all(
        "AL BOM Version",
        fields=["name", "cost_template_snapshot"],
    ) or []
    for version in versions:
        raw = version.get("cost_template_snapshot")
        if not raw:
            continue
        try:
            snap = json.loads(raw) if isinstance(raw, str) else raw
        except (ValueError, TypeError):
            continue
        if not isinstance(snap, dict):
            continue
        items = snap.get("items")
        if not isinstance(items, list):
            continue
        dirty = False
        for item in items:
            if not isinstance(item, dict):
                continue
            if _norm(item.get("calc_formula")) == _norm(_OLD_FORMULA):
                item["calc_formula"] = _NEW_FORMULA
                dirty = True
        if dirty:
            frappe.db.set_value(
                "AL BOM Version", version["name"], "cost_template_snapshot",
                json.dumps(snap, indent=2), update_modified=False,
            )
            changed_versions += 1

    print(
        "normalize_cost_template_div_by_zero: %d dòng template, %d snapshot version sửa"
        % (changed_rows, changed_versions)
    )
