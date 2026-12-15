# -*- coding: utf-8 -*-
"""v28_16 — cập nhật mô tả nghiệp vụ cho các dòng `AL Formula Field Widget`.

Vì sao cần patch:
  Mô tả từng tuỳ chọn khung soạn công thức nằm sẵn trong dòng con đã tạo ở
  site đang chạy (từ seed / patch chuyển `editor_opts`). Đợt sửa 2026-12 đổi
  toàn bộ mô tả sang câu nghiệp vụ (bỏ tên kỹ thuật) ở danh mục widget trong
  `formula_registry.FORMULA_WIDGETS`; patch này đồng bộ lại các dòng đã có để
  form không hiện mô tả cũ.

Nội dung:
  · Với mỗi dòng `AL Formula Field Widget` có `widget` nằm trong danh mục:
    cập nhật `widget_label` và `description` theo danh mục hiện hành.
  · Idempotent: dòng đã đúng thì bỏ qua.
  · Bỏ qua an toàn khi site chưa có bảng con.
"""

import frappe

CHILD_DOCTYPE = "AL Formula Field Widget"


def execute():
    if not frappe.db.exists("DocType", CHILD_DOCTYPE):
        return

    # Import muộn để lấy đúng danh mục hiện hành — MỘT bản dùng chung.
    from alumglass.api.formula_registry import WIDGET_CATALOG

    try:
        rows = frappe.get_all(
            CHILD_DOCTYPE,
            fields=["name", "widget", "widget_label", "description"],
        ) or []
    except Exception:
        return

    updated = 0
    for row in rows:
        name = row.get("name")
        key = (row.get("widget") or "").strip()
        spec = WIDGET_CATALOG.get(key)
        if not name or not spec:
            continue
        if row.get("widget_label") != spec["widget_label"]:
            frappe.db.set_value(
                CHILD_DOCTYPE, name, "widget_label",
                spec["widget_label"], update_modified=False)
        if row.get("description") != spec["description"]:
            frappe.db.set_value(
                CHILD_DOCTYPE, name, "description",
                spec["description"], update_modified=False)
        if (row.get("widget_label") != spec["widget_label"]
                or row.get("description") != spec["description"]):
            updated += 1

    print("v28_16 — đồng bộ mô tả %d dòng %s" % (updated, CHILD_DOCTYPE))
