# -*- coding: utf-8 -*-
"""POST_MODEL_SYNC — dọn default_value trùng của các biến hệ lấy từ
AL Product Type (NC_SX_PCT, NC_LD_PCT, PROFIT_MARGIN).

Nguyên tắc: MỘT nơi khai duy nhất cho tỷ lệ theo từng loại sản phẩm là
AL Product Type (nc_pct, nc_ld_rate, profit_margin). Các dòng AL Variable
Library có `source_doctype = "AL Product Type"` và `source_field` còn khai
(nguồn còn hiệu lực) không được giữ `default_value` trùng nữa — nếu giữ, sửa
giá trị ở Library `default_value` không có tác dụng và người dùng phải sửa
hai nơi.

Patch cũng dọn `default_value` của các Formula Variable Binding
`linked_doctype_field` đang trỏ tới AL Product Type (FVB seed từ default_value
cũ của Library). Không đụng `source_doctype`/`source_field`/`source_config`
và không đụng dòng Library nào đã bỏ nguồn.

Idempotent: chỉ ghi dòng còn giá trị khác rỗng.
"""

import json

import frappe

PRODUCT_TYPE_DOCTYPE = "AL Product Type"
LIBRARY_DOCTYPE = "AL Variable Library"
FVB_DOCTYPE = "Formula Variable Binding"


def _clear_library_defaults():
    if not frappe.db.exists("DocType", LIBRARY_DOCTYPE):
        return set(), 0
    try:
        rows = frappe.get_all(
            LIBRARY_DOCTYPE,
            filters={"source_doctype": PRODUCT_TYPE_DOCTYPE},
            fields=["name", "var_name", "source_field", "default_value"],
        ) or []
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="clean_product_type_library_defaults: đọc Library lỗi",
        )
        return set(), 0

    var_names = set()
    cleared = 0
    for row in rows:
        source_field = (row.get("source_field") or "").strip()
        if not source_field:
            continue
        var_name = row.get("var_name")
        if var_name:
            var_names.add(var_name)
        if row.get("default_value") not in (None, ""):
            try:
                frappe.db.set_value(
                    LIBRARY_DOCTYPE, row["name"], {"default_value": ""},
                    update_modified=False,
                )
                cleared += 1
            except Exception:
                frappe.log_error(
                    message=frappe.get_traceback(),
                    title="clean_product_type_library_defaults: xoá default %s lỗi"
                          % row.get("name"),
                )
    return var_names, cleared


def _binding_targets_product_type(binding):
    raw = binding.get("source_config")
    try:
        cfg = json.loads(raw) if isinstance(raw, str) else (raw or {})
    except Exception:
        return False
    return isinstance(cfg, dict) and cfg.get("target_doctype") == PRODUCT_TYPE_DOCTYPE


def _clear_binding_defaults(var_names):
    if not var_names or not frappe.db.exists("DocType", FVB_DOCTYPE):
        return 0
    try:
        bindings = frappe.get_all(
            FVB_DOCTYPE,
            filters={"variable_name": ("in", sorted(var_names))},
            fields=["name", "variable_name", "source_type",
                    "source_config", "default_value"],
        ) or []
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title="clean_product_type_library_defaults: đọc FVB lỗi",
        )
        return 0

    cleared = 0
    for binding in bindings:
        if binding.get("source_type") != "linked_doctype_field":
            continue
        if not _binding_targets_product_type(binding):
            continue
        if binding.get("default_value") in (None, ""):
            continue
        try:
            frappe.db.set_value(
                FVB_DOCTYPE, binding["name"], {"default_value": ""},
                update_modified=False,
            )
            cleared += 1
        except Exception:
            frappe.log_error(
                message=frappe.get_traceback(),
                title="clean_product_type_library_defaults: xoá default FVB %s lỗi"
                      % binding.get("name"),
            )
    return cleared


def execute():
    var_names, lib_cleared = _clear_library_defaults()
    fvb_cleared = _clear_binding_defaults(var_names)
    if lib_cleared or fvb_cleared:
        try:
            frappe.db.commit()
        except Exception:
            pass
    print("clean_product_type_library_defaults: xoá default_value %d dòng "
          "Library, %d dòng FVB" % (lib_cleared, fvb_cleared))
