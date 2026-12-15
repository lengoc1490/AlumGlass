# -*- coding: utf-8 -*-
"""v28_16 — chuyển `select_options` text của `AL Variable Library` sang bảng con.

Vì sao cần patch:
  Trước đây lựa chọn của biến kiểu Select là một ô Small Text tự gõ (mỗi dòng
  một giá trị), dễ sai chính tả và không thêm/xoá dòng được. Nay lựa chọn khai
  bằng bảng con `select_option_rows` (`AL Variable Library Option`); controller
  đồng bộ ngược ra text để các nơi đang đọc text không vỡ. Site đang chạy có
  dữ liệu text cũ ⇒ chuyển sang dòng con để mở form thấy đủ danh sách.

Nội dung:
  · Mỗi record `AL Variable Library` có `select_options` khác rỗng và CHƯA có
    dòng lựa chọn nào ⇒ tách text theo dòng, bỏ dòng rỗng/trùng (giữ lần đầu),
    tạo các dòng `AL Variable Library Option` với sort_order 10, 20, 30…
  · Ghi lại `select_options` đã chuẩn hoá (mỗi dòng một giá trị, đúng thứ tự).
  · Idempotent: record đã có dòng con ⇒ BỎ QUA, không nhân đôi.
"""

import frappe

PARENT_DOCTYPE = "AL Variable Library"
CHILD_DOCTYPE = "AL Variable Library Option"
CHILD_FIELD = "select_option_rows"


def parse_option_lines(text):
    """Tách text thành list giá trị (trim, bỏ rỗng, bỏ trùng giữ lần đầu).

    Trả `(values, duplicate_count)` — hàm THUẦN dùng chung logic test.
    """
    values = []
    seen = set()
    duplicates = 0
    for line in str(text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        value = line.strip()
        if not value:
            continue
        if value in seen:
            duplicates += 1
            continue
        seen.add(value)
        values.append(value)
    return values, duplicates


def _existing_parents():
    """Record AL Variable Library đã có dòng lựa chọn (để idempotent)."""
    try:
        rows = frappe.get_all(
            CHILD_DOCTYPE,
            filters={"parentfield": CHILD_FIELD},
            fields=["parent"],
        ) or []
    except Exception:
        return set()
    return {row.get("parent") for row in rows if row.get("parent")}


def _insert_option_rows(parent_name, values):
    for position, value in enumerate(values, start=1):
        doc = frappe.get_doc({
            "doctype": CHILD_DOCTYPE,
            "parent": parent_name,
            "parenttype": PARENT_DOCTYPE,
            "parentfield": CHILD_FIELD,
            "idx": position,
            "option_value": value,
            "sort_order": position * 10,
        })
        doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)


def execute():
    if not frappe.db.exists("DocType", CHILD_DOCTYPE):
        frappe.throw(
            "v28_16.migrate_variable_select_options: chưa có doctype '%s'. "
            "Patch phải chạy ở [post_model_sync] sau khi sync doctype — "
            "kiểm tra lại alumglass/patches.txt." % CHILD_DOCTYPE)

    print("v28_16 — chuyển select_options text sang bảng Lựa chọn (%s)"
          % PARENT_DOCTYPE)
    existing = _existing_parents()
    rows = frappe.get_all(
        PARENT_DOCTYPE,
        fields=["name", "var_type", "select_options"],
    ) or []
    migrated = 0
    skipped = 0
    duplicates_total = 0
    for row in rows:
        name = row.get("name")
        if not name or name in existing:
            if name:
                skipped += 1
            continue
        values, duplicates = parse_option_lines(row.get("select_options"))
        if not values:
            continue
        duplicates_total += duplicates
        _insert_option_rows(name, values)
        if (row.get("select_options") or "") != "\n".join(values):
            frappe.db.set_value(
                PARENT_DOCTYPE, name, "select_options", "\n".join(values),
                update_modified=False)
        migrated += 1

    print("  · Đã chuyển %d, bỏ qua %d đã có dòng, bỏ %d giá trị trùng"
          % (migrated, skipped, duplicates_total))
    frappe.db.commit()
    print("v28_16 — xong chuyển lựa chọn Select")
