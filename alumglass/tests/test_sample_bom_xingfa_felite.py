"""Test THUẦN cho mẫu BOM hệ Xingfa (`sample_bom_xingfa_felite.py`).

Không cần site: dùng lại bộ stub frappe trong bộ nhớ của
`test_sample_bom_example.py`. Kiểm:
  1. Bản đóng gói JSON khớp tệp `bom-xingfa-felite.md` (30 BOM, 23 bộ phụ
     kiện, 324 dòng BOM, 240 dòng phụ kiện, 2 quy tắc nẹp).
  2. Seed lần đầu tạo đủ BOM/Bộ biến/Bộ phụ kiện/Quy tắc/Item/Slug/Phiên bản
     Published; mọi mã Item BOM tham chiếu đều có bản ghi Item.
  3. Chạy lần 2 không tạo trùng, không cập nhật gì.
  4. BOM đã có nhưng phiên bản bị dọn trống mã vật tư ⇒ seed sửa BOM và tạo
     phiên bản mới (đánh dấu báo giá cũ cần tính lại), không tạo trùng.

Chạy:
    cd ~/myfrappe/apps/alumglass
    python3 alumglass/tests/test_sample_bom_xingfa_felite.py
"""
import copy
import importlib
import importlib.util
import json
import os
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
_TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
for _path in (_APP_ROOT, _TESTS_DIR):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from alumglass.setup import sample_bom_xingfa_parser as parser

_spec = importlib.util.spec_from_file_location(
    "sample_bom_example_test_harness",
    os.path.join(_TESTS_DIR, "test_sample_bom_example.py"))
_harness = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_harness)


def _fresh_import(store):
    frappe, util = _harness._build_frappe(store)
    sys.modules["frappe"] = frappe
    sys.modules["frappe.utils"] = util

    db_get_all = frappe.db.get_all

    def get_all(doctype, filters=None, fields=None, order_by=None,
                limit=None, pluck=None, limit_page_length=None, **kwargs):
        return db_get_all(
            doctype, filters=filters, fields=fields, order_by=order_by,
            limit=limit if limit is not None else (
                limit_page_length or None), pluck=pluck)

    frappe.get_all = get_all
    frappe.db.get_all = get_all
    for name in list(sys.modules):
        if name == "alumglass.setup" or name.startswith("alumglass.setup."):
            sys.modules.pop(name, None)
    try:
        delattr(sys.modules["alumglass"], "setup")
    except (KeyError, AttributeError):
        pass
    module = importlib.import_module(
        "alumglass.setup.sample_bom_xingfa_felite")
    return module, frappe


class TestParserData(unittest.TestCase):
    def test_json_khop_markdown(self):
        parsed = parser.parse()
        packaged = parser.load_data()
        self.assertEqual(parsed, packaged,
                         "JSON đóng gói lệch bom-xingfa-felite.md — chạy lại "
                         "dump_data()")
        self.assertEqual(len(packaged["boms"]), 30)
        self.assertEqual(len(packaged["accessory_sets"]), 23)
        self.assertEqual(len(packaged["rules"]), 2)
        self.assertEqual(
            sum(len(b["rows"]) for b in packaged["boms"]), 324)
        self.assertEqual(
            sum(len(s["rows"]) for s in packaged["accessory_sets"]), 240)

    def test_ma_va_cong_thuc_sach(self):
        data = parser.load_data()
        for bom in data["boms"]:
            slugs = {row["slug"] for row in bom["rows"]}
            for row in bom["rows"]:
                self.assertNotIn("`", row["show_condition"])
                if row["item_selection_mode"] == "Rule":
                    self.assertTrue(row["item_rule"])
                    self.assertIn(row["rule_input_row"], slugs)
                else:
                    self.assertTrue(row["item_code"])
            self.assertTrue(
                any(row["is_representative_glass"] for row in bom["rows"]))
        for acc in data["accessory_sets"]:
            for row in acc["rows"]:
                self.assertTrue(row["item_code"])
                self.assertEqual(row["selection_group"] in ("", "loai_khoa",
                                                             "loai_ban_le"),
                                 True)


    def test_doc_type_uom_link_uom_mac_dinh_bo(self):
        for relpath, default in (
            ("alumglass/al_bom_engine/doctype/al_bom/al_bom.json", "Bộ"),
            ("alumglass/al_bom_engine/doctype/al_accessory_set/al_accessory_set.json", "Bộ"),
            ("alumglass/al_bom_engine/doctype/al_bom_item/al_bom_item.json", None),
        ):
            with open(os.path.join(_APP_ROOT, relpath), encoding="utf-8") as handle:
                doc = json.load(handle)
            field = next(f for f in doc["fields"] if f["fieldname"] == "uom")
            self.assertEqual(field["fieldtype"], "Link")
            self.assertEqual(field["options"], "UOM")
            self.assertEqual(field.get("default"), default)


class TestSeed(unittest.TestCase):
    def _run(self):
        store = {}
        module, frappe = _fresh_import(store)
        stats = module.seed_sample_bom_xingfa_felite()
        return store, module, stats

    def test_seed_tao_du_va_lan_hai_khong_doi(self):
        store, module, stats = self._run()
        data = parser.load_data()
        self.assertEqual(len(store["AL BOM"]), 30)
        self.assertEqual(len(store["AL BOM Version"]), 30)
        self.assertEqual(len(store["AL Accessory Set"]), 23)
        boms = {row["bom_code"]: row for row in store["AL BOM"]}
        for spec in data["boms"]:
            bom = boms[spec["bom_code"]]
            self.assertEqual(bom["uom"], "Bộ")
            self.assertEqual(bom["profile_system"], spec["profile_system"])
            self.assertEqual(bom["variable_set"], spec["variable_set"])
            self.assertEqual(bom["representative_item"],
                             spec["representative_item"])
            self.assertEqual(len(bom["items"]), len(spec["rows"]))
            for item in bom["items"]:
                if item["category"] == "NHOM":
                    self.assertEqual(item["uom"], "Kg")
                elif item["category"] == "KINH":
                    self.assertEqual(item["uom"], "m2")
            self.assertTrue(bom.get("current_version"))
            version = next(
                row for row in store["AL BOM Version"]
                if row["name"] == bom["current_version"])
            self.assertEqual(version.get("workflow_state"), "Published")
            snapshot = json.loads(version["bom_set_snapshot"])
            self.assertEqual(
                [item.get("item_code") for item in snapshot["items"]],
                [item.get("item_code") for item in bom["items"]])

        item_codes = {row["name"] for row in store["Item"]}
        for spec in data["boms"]:
            for row in spec["rows"]:
                if row["item_code"]:
                    self.assertIn(row["item_code"], item_codes)
            self.assertIn(spec["representative_item"], item_codes)
        for acc in data["accessory_sets"]:
            acc_doc = next(row for row in store["AL Accessory Set"]
                           if row["name"] == acc["set_code"])
            self.assertEqual(acc_doc["uom"], "Bộ")
            self.assertEqual(len(acc_doc["items"]), len(acc["rows"]))
            for row in acc_doc["items"]:
                self.assertIn(row["item_code"], item_codes)

        library_names = {row["name"]
                         for row in store["AL Variable Library"]}
        for name in ("so_do_ngang", "so_do_doc", "buoc_lam", "nguong_cua",
                     "total_thick_mm"):
            self.assertIn(name, library_names)
        for spec in data["boms"]:
            var_set = next(row for row in store["AL Variable Set"]
                           if row["name"] == spec["variable_set"])
            vars_in_set = {row["variable"] for row in var_set["items"]}
            for var in spec["variables"]:
                self.assertIn(var["var_name"], vars_in_set)

        self.assertIn("RULE-NEP-XF63",
                      [row["name"] for row in store["AL Rule"]])
        self.assertIn("A010122-10", item_codes)
        self.assertIn("XF-HDM654", item_codes)
        self.assertIn("DG-03", item_codes)

        second = module.seed_sample_bom_xingfa_felite()
        self.assertEqual(second["created"], [])
        self.assertEqual(second["updated"], [])

    def test_sua_phien_ban_bi_don_trong_ma(self):
        store, module, _stats = self._run()
        bom = next(row for row in store["AL BOM"]
                   if row["bom_code"] == "BOM-CDMQ-2C-XF55")
        old_version = bom["current_version"]
        for row in store["AL BOM Version"]:
            if row["name"] == old_version:
                snapshot = json.loads(row["bom_set_snapshot"])
                for item in snapshot["items"]:
                    item["item_code"] = ""
                row["bom_set_snapshot"] = json.dumps(snapshot)
        for item in bom["items"]:
            item["item_code"] = ""

        module.seed_sample_bom_xingfa_felite()
        bom = next(row for row in store["AL BOM"]
                   if row["bom_code"] == "BOM-CDMQ-2C-XF55")
        self.assertNotEqual(bom["current_version"], old_version,
                            "phải tạo phiên bản mới thay vì sửa bản đã xuất bản")
        versions = [row for row in store["AL BOM Version"]
                    if row["bom"] == "BOM-CDMQ-2C-XF55"]
        self.assertEqual(len(versions), 2)
        new_version = next(row for row in versions
                           if row["name"] == bom["current_version"])
        snapshot = json.loads(new_version["bom_set_snapshot"])
        codes = [item.get("item_code") for item in snapshot["items"]]
        self.assertIn("XF-C3328", codes)
        self.assertIn("KINH-01", codes)
        self.assertEqual(
            codes, [item.get("item_code") for item in bom["items"]])

        third = module.seed_sample_bom_xingfa_felite()
        self.assertEqual(third["created"], [])
        self.assertEqual(third["updated"], [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
