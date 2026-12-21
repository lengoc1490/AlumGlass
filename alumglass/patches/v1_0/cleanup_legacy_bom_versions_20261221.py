"""Xoá `AL BOM Version` cũ của dữ liệu mẫu + tạo lại version mới + sửa data
test Quotation theo dữ liệu mẫu mới (yêu cầu Owner 2026-12-21).

Logic ở `alumglass.setup.legacy_bom_cleanup` để test/`bench execute` lại được.
Patch idempotent, không chặn migrate khi thiếu DocType/cột.
"""

import frappe

from alumglass.setup.legacy_bom_cleanup import cleanup_legacy_bom_versions


def execute():
    stats = cleanup_legacy_bom_versions(commit=False)
    print(
        "cleanup_legacy_bom_versions_20261221: "
        "xoá mẫu %d, xoá ngoài mẫu %d, xoá lỗi %d, "
        "version mẫu tạo lại %d, quotation trỏ lại %d, sửa data test %d"
        % (
            len(stats.get("deleted_sample") or []),
            len(stats.get("deleted_non_sample") or []),
            len(stats.get("delete_failed") or []),
            len(stats.get("recreated_versions") or []),
            len((stats.get("quotation") or {}).get("repointed") or []),
            len((stats.get("quotation") or {}).get("test_items_updated")
                or []),
        )
    )
    if stats.get("quotation", {}).get("errors"):
        print("  quotation lỗi ghi: %s"
              % (stats["quotation"]["errors"],))
    try:
        frappe.db.commit()
    except Exception:
        pass
