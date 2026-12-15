# -*- coding: utf-8 -*-
"""Test THUẦN cho JSON `AL Rule` — bỏ field chết + giải thích đầy đủ.

Owner yêu cầu: giải thích chi tiết từng trường (kèm ví dụ) và bỏ trường không
dùng. `current_version` chưa bao giờ được ghi (không có mã tạo `AL Rule
Version`) ⇒ đã bỏ; các trường nghiệp vụ còn lại phải có mô tả tiếng Việt kèm
ví dụ.

Chạy:
    python3 alumglass/tests/test_al_rule_fields.py
"""
import json
import os
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
_RULE_JSON = os.path.join(
    _APP_ROOT, "alumglass", "al_formula_rules", "doctype", "al_rule",
    "al_rule.json")


def _doc():
    with open(_RULE_JSON, encoding="utf-8") as handle:
        return json.load(handle)


class TestAlRuleJson(unittest.TestCase):
    def test_da_bo_current_version(self):
        data = _doc()
        names = {f["fieldname"] for f in data["fields"]}
        self.assertNotIn("current_version", names)
        self.assertNotIn("current_version", data["field_order"])

    def test_field_order_khop_fields(self):
        data = _doc()
        names = {f["fieldname"] for f in data["fields"]}
        self.assertEqual(set(data["field_order"]), names)

    def test_truong_nghiep_vu_con_du_va_co_mo_ta_vi_du(self):
        by_name = {f["fieldname"]: f for f in _doc()["fields"]}
        for name in ("rule_code", "rule_name", "rule_description", "rule_type",
                     "result_type", "constant_value", "input_variable",
                     "input_scope", "input_label", "input_unit",
                     "output_label", "input_help_html", "threshold_rows",
                     "lookup_rows", "is_active"):
            self.assertIn(name, by_name, "thiếu field nghiệp vụ %s" % name)
            desc = (by_name[name].get("description") or "").strip()
            self.assertTrue(desc, "%s chưa có description" % name)
            if name in ("rule_code", "rule_type", "result_type",
                        "constant_value", "input_variable", "input_label",
                        "input_unit", "output_label", "threshold_rows",
                        "lookup_rows"):
                self.assertIn("ví dụ", desc.lower(),
                              "%s nên có ví dụ cụ thể trong description" % name)

    def test_rule_type_va_result_type_giu_gia_tri_db(self):
        by_name = {f["fieldname"]: f for f in _doc()["fields"]}
        self.assertEqual(by_name["rule_type"]["options"],
                         "CONSTANT\nTHRESHOLD\nLOOKUP")
        self.assertEqual(by_name["result_type"]["options"], "NUMBER\nITEM")


if __name__ == "__main__":
    unittest.main(verbosity=2)
