# -*- coding: utf-8 -*-
"""Test THUẦN — snapshot AL BOM Version chỉ lấy field meta, không sinh khoá cũ.

Chạy:
    PYTHONPATH=/home/nxc/myfrappe/apps/formula_builder:/home/nxc/myfrappe/apps/alumglass \
        python3 standalone_tests/test_bom_snapshot_fields.py
"""
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
for _path in (_HERE, _REPO_ROOT):
    if _path not in sys.path:
        sys.path.insert(0, _path)

import test_phase_b_fbmax as base  # noqa: E402  (cài stub `frappe`)

STUB = base._STUB

from alumglass.al_bom_engine.doctype.al_bom_version.al_bom_version import (  # noqa: E402
    ALBOMVersion,
)


def test_snapshot_chi_lay_field_meta_bo_khoa_legacy():
    item = {
        "slug": "nep_kinh_tren",
        "line_name": "Nẹp kính trên",
        "rule_input_row": "kinh_tren",
        "rule_input_expr": "items.kinh_tren.glass_thick",
        "glass_thick": 10,
        "total_thick_mm": 10,
    }
    fields = ["slug", "line_name", "rule_input_row",
              "rule_input_expr", "glass_thick", "total_thick_mm",
              "rule_help_html"]
    row = ALBOMVersion._snapshot_item_row(item, fields)
    assert "rule_input_expr" not in row, row
    assert "glass_thick" not in row, row
    assert row["slug"] == "nep_kinh_tren", row
    assert row["rule_input_row"] == "kinh_tren", row
    assert row["total_thick_mm"] == 10, row
    # Khoá chỉ có trên dữ liệu cũ, không nằm trong meta ⇒ ⛔ chép sang.
    assert "glass_thickness" not in ALBOMVersion._snapshot_item_row(
        dict(item, glass_thickness=12), fields)


def test_get_data_fields_bo_field_legacy_va_layout():
    old_meta = getattr(STUB, "get_meta", None)
    old_fields = getattr(STUB, "meta_fields", None)
    try:
        fields = [
            {"fieldname": "slug", "fieldtype": "Link"},
            {"fieldname": "rule_input_row", "fieldtype": "Select"},
            {"fieldname": "rule_help_html", "fieldtype": "HTML"},
            {"fieldname": "rule_input_expr", "fieldtype": "Small Text"},
            {"fieldname": "glass_thick", "fieldtype": "Float"},
            {"fieldname": "total_thick_mm", "fieldtype": "Float"},
        ]
        STUB.get_meta = lambda doctype: base._FakeMeta(fields)
        out = ALBOMVersion._get_bom_item_data_fields()
        assert out == ["slug", "rule_input_row", "total_thick_mm"], out
    finally:
        if old_meta is None:
            if hasattr(STUB, "get_meta"):
                del STUB.get_meta
        else:
            STUB.get_meta = old_meta


def test_snapshot_khong_co_khoa_ngoai_meta():
    item = {"slug": "a", "field_la": 1, "field_khong_meta": 2}
    row = ALBOMVersion._snapshot_item_row(item, ["slug", "field_la"])
    assert row == {"slug": "a", "field_la": 1}, row


def _main():
    import traceback
    funcs = [(name, obj) for name, obj in sorted(globals().items())
             if name.startswith("test_") and callable(obj)]
    passed, failed = 0, []
    for name, fn in funcs:
        try:
            fn()
            print("  PASS  " + name)
            passed += 1
        except Exception:
            print("  FAIL  " + name)
            print("        " + traceback.format_exc().strip().replace("\n", "\n        "))
            failed.append(name)
    print("\n" + "=" * 60)
    print("  TOTAL: %d  PASS: %d  FAIL: %d" % (len(funcs), passed, len(failed)))
    if failed:
        print("  FAILED: %s" % (failed,))
        sys.exit(1)
    print("  ALL TESTS PASSED")


if __name__ == "__main__":
    _main()
