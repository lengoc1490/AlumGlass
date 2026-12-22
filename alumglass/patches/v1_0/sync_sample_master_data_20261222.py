# -*- coding: utf-8 -*-
"""v1_0 (post_model_sync) — bổ sung 4 biến kích thước của CDMQ-4C.

Vì sao cần patch này (lỗi Owner báo 2026-12-22):
  `BOM-CDMQ-4C` dùng `TransomHeightTop`, `TransomHeightBottom`,
  `SideLiteWidth`, `SideLiteHeight` trong công thức chiều cao các dòng kính
  (`TransomHeightTop - OFFSET_FIXED`,
  `(H_mm - TransomHeightTop - TransomHeightBottom) - OFFSET_GLASS`,
  `SideLiteHeight - 2*OFFSET_FIXED`...). Site chạy đường seed mới thiếu 4
  bản ghi `AL Variable Library` ⇒ dialog Tham số BOM không có ô nhập ⇒
  FormulaEngine trả chiều cao 0 ⇒ Pricing Center xếp dòng kính thành dạng dài
  (Rộng vào cột Tổng Dài) và KL trống.

Patch làm đúng 2 việc, idempotent, ⛔ không ghi đè cấu hình người dùng đã sửa:
  1. Tạo bản ghi `AL Variable Library` còn thiếu cho 4 biến trên (nhãn, kiểu
     Float, nhóm `Thông số nhập`, dùng `Người dùng nhập`, giá trị mặc định
     600 / 400 / 800 / 2800). Bản ghi đã có giữ nguyên 100%.
  2. Nếu bộ biến `VS-CDMQ-4C` tồn tại thì thêm các dòng biến còn thiếu với
     đúng mặc định và `sort_order` theo tài liệu §4.2 (30, 40, 60, 70).
     Dòng đã có giữ nguyên, ⛔ không xoá dòng nào.

`AL BOM Version` không cần cập nhật vì snapshot BOM không chứa biến.
"""
import frappe

LIBRARY_DOCTYPE = "AL Variable Library"
VARIABLE_SET_4C = "VS-CDMQ-4C"

#: Bốn biến kích thước của CDMQ-4C (nhãn/kiểu/mặc định khớp tài liệu §3.4).
FOUR_C_VARIABLES = (
    {
        "var_name": "TransomHeightTop",
        "var_label": "Cao ô kính trên (mm)",
        "var_type": "Float",
        "group_label": "Thông số nhập",
        "default_value": "600",
    },
    {
        "var_name": "TransomHeightBottom",
        "var_label": "Cao ô kính dưới (mm)",
        "var_type": "Float",
        "group_label": "Thông số nhập",
        "default_value": "400",
    },
    {
        "var_name": "SideLiteWidth",
        "var_label": "Rộng vách kính (mm)",
        "var_type": "Float",
        "group_label": "Thông số nhập",
        "default_value": "800",
    },
    {
        "var_name": "SideLiteHeight",
        "var_label": "Cao vách kính (mm)",
        "var_type": "Float",
        "group_label": "Thông số nhập",
        "default_value": "2800",
    },
)

#: (var_name, default_value, sort_order, is_required) — thứ tự §4.2 của
#: `VS-CDMQ-4C` (khớp dữ liệu mẫu seed_demo_data).
VS_4C_ROWS = (
    ("TransomHeightTop", "600", 30, 1),
    ("TransomHeightBottom", "400", 40, 1),
    ("SideLiteWidth", "800", 60, 0),
    ("SideLiteHeight", "2800", 70, 0),
)


def _log_error(exception, title):
    try:
        frappe.log_error(message=frappe.get_traceback(),
                         title=title)
    except Exception:
        pass
    print("  · lỗi: %s (%s)" % (title, exception))


def _ensure_library_variables(stats):
    for spec in FOUR_C_VARIABLES:
        var_name = spec["var_name"]
        try:
            if frappe.db.exists(LIBRARY_DOCTYPE, var_name):
                stats["library_skipped"].append(var_name)
                continue
            doc = frappe.get_doc({
                "doctype": LIBRARY_DOCTYPE,
                "var_name": var_name,
                "var_label": spec["var_label"],
                "var_type": spec["var_type"],
                "group_label": spec["group_label"],
                "default_value": spec["default_value"],
                "usage": "Người dùng nhập",
                "is_input": 1,
                "is_system": 0,
                "is_active": 1,
                "description": (
                    "Biến người dùng nhập cho tham số kích thước CDMQ-4C."
                ),
            })
            doc.flags.ignore_permissions = True
            doc.insert(ignore_permissions=True)
            stats["library_created"].append(var_name)
        except Exception as exc:
            _log_error(exc, "sync_sample_master_data_20261222: tạo biến %s"
                       % var_name)


def _ensure_variable_set_rows(stats):
    try:
        exists = frappe.db.exists("AL Variable Set", VARIABLE_SET_4C)
    except Exception as exc:
        _log_error(exc, "sync_sample_master_data_20261222: kiểm bộ biến %s"
                   % VARIABLE_SET_4C)
        return
    if not exists:
        stats["set_missing"] = True
        return
    try:
        doc = frappe.get_doc("AL Variable Set", VARIABLE_SET_4C)
    except Exception as exc:
        _log_error(exc, "sync_sample_master_data_20261222: đọc bộ biến %s"
                   % VARIABLE_SET_4C)
        return
    items = list(doc.get("items") or [])
    existing = {
        (row.get("variable") if hasattr(row, "get")
         else getattr(row, "variable", ""))
        for row in items
    }
    specs = {spec["var_name"]: spec for spec in FOUR_C_VARIABLES}
    changed = False
    for var_name, default_value, sort_order, is_required in VS_4C_ROWS:
        if var_name in existing:
            stats["set_rows_skipped"].append(var_name)
            continue
        spec = specs[var_name]
        doc.append("items", {
            "variable": var_name,
            "var_label": spec["var_label"],
            "var_type": spec["var_type"],
            "default_value": default_value,
            "sort_order": sort_order,
            "is_required": is_required,
        })
        existing.add(var_name)
        stats["set_rows_added"].append(var_name)
        changed = True
    if changed:
        try:
            doc.flags.ignore_permissions = True
            doc.save(ignore_permissions=True)
        except Exception as exc:
            _log_error(exc, "sync_sample_master_data_20261222: lưu bộ biến %s"
                       % VARIABLE_SET_4C)


def sync_sample_four_c_variables():
    """Đồng bộ 4 biến CDMQ-4C; trả về thống kê để test/bench execute."""
    stats = {
        "library_created": [],
        "library_skipped": [],
        "set_rows_added": [],
        "set_rows_skipped": [],
        "set_missing": False,
    }
    _ensure_library_variables(stats)
    _ensure_variable_set_rows(stats)
    return stats


def execute():
    print("v1_0 — đồng bộ 4 biến kích thước CDMQ-4C (2026-12-22)")
    stats = sync_sample_four_c_variables()
    print("  · %s: tạo %d, giữ nguyên %d"
          % (LIBRARY_DOCTYPE,
             len(stats["library_created"]),
             len(stats["library_skipped"])))
    if stats["set_missing"]:
        print("  · chưa có bộ biến %s — bỏ qua" % VARIABLE_SET_4C)
    else:
        print("  · %s: thêm %d dòng, giữ nguyên %d"
              % (VARIABLE_SET_4C,
                 len(stats["set_rows_added"]),
                 len(stats["set_rows_skipped"])))
    try:
        frappe.db.commit()
    except Exception:
        pass
    print("v1_0 — xong (2026-12-22)")
