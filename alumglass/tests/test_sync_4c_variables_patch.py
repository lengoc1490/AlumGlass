"""Test THUẦN cho patch bổ sung 4 biến kích thước CDMQ-4C (2026-12-22).

Không cần site: `frappe` được thay bằng kho dữ liệu trong bộ nhớ.

Phủ:
  1. Patch `v1_0.sync_sample_master_data_20261222` tạo đủ 4 `AL Variable Library`
     còn thiếu (nhãn, kiểu, nhóm, mặc định, dùng người dùng nhập) và idempotent.
  2. Patch ⛔ ghi đè bản ghi người dùng đã sửa (giữ nguyên nhãn/mặc định cũ).
  3. Patch thêm đúng các dòng còn thiếu vào `VS-CDMQ-4C` theo §4.2 (30/40/60/70),
     giữ nguyên dòng đã có, ⛔ xoá dòng, chạy lại không nhân đôi.
  4. Khai báo 4 biến đồng bộ giữa `sample_bom_example.USER_VARIABLE_SPECS`,
     `sample_data_import.BASE_VARIABLE_SPECS`, `seed_variable_catalog`
     `_COMMON_VARIABLES` và patch.
  5. Dữ liệu mẫu 4C: thư viện biến có 4 biến; 4 dòng kính của BOM-CDMQ-4C cho
     chiều cao > 0 với kích thước chuẩn (3600×3200, ô trên 600, ô dưới 400,
     vách 800×2800) ⇒ Pricing Center xếp chúng thành tấm 2D (area), không có
     Tổng Dài, KL > 0.

Chạy:
    cd ~/myfrappe/apps/alumglass
    python3 alumglass/tests/test_sync_4c_variables_patch.py
"""
import ast
import copy
import importlib.util
import os
import re
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
if _APP_ROOT not in sys.path:
    sys.path.insert(0, _APP_ROOT)

_PATCH_REL = os.path.join(
    _APP_ROOT, "alumglass", "patches", "v1_0",
    "sync_sample_master_data_20261222.py")

FOUR_C_NAMES = (
    "TransomHeightTop", "TransomHeightBottom",
    "SideLiteWidth", "SideLiteHeight",
)
FOUR_C_DEFAULTS = {
    "TransomHeightTop": "600",
    "TransomHeightBottom": "400",
    "SideLiteWidth": "800",
    "SideLiteHeight": "2800",
}


class _FakeDoc:
    def __init__(self, data, store, table=None, name=None):
        self.data = copy.deepcopy(data or {})
        self.store = store
        self._table = table or self.data.get("doctype")
        self.flags = types.SimpleNamespace()
        self.name = (self.data.get("name") or name
                     or self.data.get("var_name")
                     or self.data.get("set_code"))

    def get(self, key, default=None):
        return self.data.get(key, default)

    def set(self, key, value):
        self.data[key] = value

    def append(self, fieldname, row):
        self.data.setdefault(fieldname, []).append(dict(row))

    def insert(self, ignore_permissions=False):
        if not self.name:
            self.name = self.data.get("var_name") or self.data.get("set_code")
        self.data["name"] = self.name
        self.store.setdefault(self._table, []).append(copy.deepcopy(self.data))
        return self

    def save(self, ignore_permissions=False):
        rows = self.store.setdefault(self._table, [])
        for index, row in enumerate(rows):
            if row.get("name") == self.name:
                rows[index] = copy.deepcopy(self.data)
                return self
        rows.append(copy.deepcopy(self.data))
        return self


class _FakeDB:
    def __init__(self, store):
        self.store = store
        self.commits = 0

    def exists(self, doctype, name=None):
        rows = self.store.get(doctype, [])
        if name is None:
            return bool(rows)
        return any(
            row.get("name") == name or row.get("var_name") == name
            or row.get("set_code") == name
            for row in rows
        )

    def commit(self):
        self.commits += 1


def _build_frappe(store):
    frappe = types.ModuleType("frappe")
    frappe.__path__ = []
    frappe.db = _FakeDB(store)

    def _get_doc(*args, **kwargs):
        if len(args) == 1 and isinstance(args[0], dict):
            return _FakeDoc(args[0], store)
        if len(args) >= 2 and isinstance(args[0], str):
            doctype, name = args[0], args[1]
            for row in store.get(doctype, []):
                if row.get("name") == name:
                    return _FakeDoc(row, store, table=doctype, name=name)
            raise KeyError("%s %s không tồn tại" % (doctype, name))
        return _FakeDoc(args[0] if args else {}, store)

    frappe.get_doc = _get_doc
    frappe.get_traceback = lambda: "traceback"
    frappe.log_error = lambda *a, **k: None
    return frappe


def _load_patch(store):
    saved = sys.modules.get("frappe")
    frappe = _build_frappe(store)
    sys.modules["frappe"] = frappe
    try:
        spec = importlib.util.spec_from_file_location(
            "sync_sample_master_data_20261222_test", _PATCH_REL)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        if saved is None:
            sys.modules.pop("frappe", None)
        else:
            sys.modules["frappe"] = saved
    return module


class TestPatchFourCVariables(unittest.TestCase):
    def test_tao_du_4_bien_va_idempotent(self):
        store = {}
        patch = _load_patch(store)
        stats = patch.sync_sample_four_c_variables()
        self.assertEqual(set(stats["library_created"]), set(FOUR_C_NAMES))
        self.assertEqual(len(store["AL Variable Library"]), 4)
        by_name = {row["var_name"]: row for row in store["AL Variable Library"]}
        for name in FOUR_C_NAMES:
            row = by_name[name]
            self.assertEqual(row["var_type"], "Float")
            self.assertEqual(row["group_label"], "Thông số nhập")
            self.assertEqual(row["usage"], "Người dùng nhập")
            self.assertEqual(row["default_value"], FOUR_C_DEFAULTS[name])
            self.assertEqual(row["is_input"], 1)
            self.assertEqual(row["is_system"], 0)
            self.assertEqual(row["is_active"], 1)

        stats2 = patch.sync_sample_four_c_variables()
        self.assertEqual(stats2["library_created"], [])
        self.assertEqual(set(stats2["library_skipped"]), set(FOUR_C_NAMES))
        self.assertEqual(len(store["AL Variable Library"]), 4)

    def test_khong_ghi_de_bien_nguoi_dung_da_sua(self):
        store = {
            "AL Variable Library": [{
                "name": "TransomHeightTop",
                "var_name": "TransomHeightTop",
                "var_label": "Nhãn người dùng đặt",
                "var_type": "Float",
                "group_label": "Kích thước",
                "default_value": "777",
                "usage": "Người dùng nhập",
                "is_input": 1,
                "is_system": 0,
                "is_active": 1,
            }],
        }
        before = copy.deepcopy(store["AL Variable Library"][0])
        patch = _load_patch(store)
        stats = patch.sync_sample_four_c_variables()
        self.assertEqual(
            set(stats["library_created"]),
            set(FOUR_C_NAMES) - {"TransomHeightTop"})
        self.assertEqual(stats["library_skipped"], ["TransomHeightTop"])
        self.assertEqual(store["AL Variable Library"][0], before)
        self.assertEqual(len(store["AL Variable Library"]), 4)

    def test_bo_sung_dong_con_thieu_cho_vs_cdmq_4c(self):
        store = {
            "AL Variable Library": [],
            "AL Variable Set": [{
                "name": "VS-CDMQ-4C",
                "set_code": "VS-CDMQ-4C",
                "set_name": "Cửa đi 4 cánh mở quay + 2 ô kính + vách",
                "product_type": "DOOR",
                "items": [
                    {"variable": "W_mm", "default_value": "3600",
                     "sort_order": 10, "is_required": 1},
                    {"variable": "H_mm", "default_value": "3200",
                     "sort_order": 20, "is_required": 1},
                    {"variable": "SideLiteWidth", "default_value": "900",
                     "sort_order": 60, "is_required": 0},
                ],
            }],
        }
        patch = _load_patch(store)
        stats = patch.sync_sample_four_c_variables()
        self.assertEqual(
            set(stats["set_rows_added"]),
            {"TransomHeightTop", "TransomHeightBottom", "SideLiteHeight"})
        self.assertEqual(stats["set_rows_skipped"], ["SideLiteWidth"])
        rows = store["AL Variable Set"][0]["items"]
        by_var = {row["variable"]: row for row in rows}
        self.assertEqual(len(rows), 6)
        self.assertEqual(by_var["W_mm"]["default_value"], "3600")
        self.assertEqual(by_var["SideLiteWidth"]["default_value"], "900")
        self.assertEqual(by_var["TransomHeightTop"]["default_value"], "600")
        self.assertEqual(by_var["TransomHeightTop"]["sort_order"], 30)
        self.assertEqual(by_var["TransomHeightTop"]["is_required"], 1)
        self.assertEqual(by_var["TransomHeightBottom"]["default_value"], "400")
        self.assertEqual(by_var["TransomHeightBottom"]["sort_order"], 40)
        self.assertEqual(by_var["SideLiteHeight"]["default_value"], "2800")
        self.assertEqual(by_var["SideLiteHeight"]["sort_order"], 70)
        self.assertEqual(by_var["SideLiteHeight"]["is_required"], 0)

        stats2 = patch.sync_sample_four_c_variables()
        self.assertEqual(stats2["set_rows_added"], [])
        self.assertEqual(len(store["AL Variable Set"][0]["items"]), 6)
        self.assertEqual(
            len([row for row in store["AL Variable Set"][0]["items"]
                 if row["variable"] == "TransomHeightTop"]), 1)

    def test_khong_co_bo_bien_thi_bo_qua_khong_loi(self):
        store = {}
        patch = _load_patch(store)
        stats = patch.sync_sample_four_c_variables()
        self.assertTrue(stats["set_missing"])
        self.assertEqual(len(store["AL Variable Library"]), 4)
        self.assertNotIn("AL Variable Set", store)


def _load_module(module_name, rel_path, store=None):
    saved = {name: sys.modules.get(name)
             for name in ("frappe", "frappe.utils")}
    frappe = _build_frappe(store or {})
    util = types.ModuleType("frappe.utils")
    util.now = lambda: "2026-12-22 10:00:00"
    util.now_datetime = lambda: types.SimpleNamespace(
        strftime=lambda fmt: "20261222_100000")
    frappe.utils = util
    sys.modules["frappe"] = frappe
    sys.modules["frappe.utils"] = util
    try:
        spec = importlib.util.spec_from_file_location(
            module_name, os.path.join(_APP_ROOT, rel_path))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        for name, previous in saved.items():
            if previous is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = previous


def _seed_demo_ast():
    path = os.path.join(_APP_ROOT, "alumglass", "setup", "seed_demo_data.py")
    with open(path, encoding="utf-8") as handle:
        return ast.parse(handle.read())


def _list_assignments(func, var_name):
    rows = []
    for node in ast.walk(func):
        if isinstance(node, ast.Assign) and len(node.targets) == 1:
            target = node.targets[0]
            if isinstance(target, ast.Name) and target.id == var_name \
                    and isinstance(node.value, ast.List):
                for element in node.value.elts:
                    if isinstance(element, ast.Tuple):
                        try:
                            rows.append(tuple(
                                ast.literal_eval(item) for item in element.elts))
                        except (ValueError, SyntaxError):
                            continue
    return rows


class TestSeedConsistency(unittest.TestCase):
    def test_khai_bao_4_bien_dong_bo_giua_cac_seed(self):
        patch = _load_patch({})
        patch_specs = {
            spec["var_name"]: spec for spec in patch.FOUR_C_VARIABLES}
        self.assertEqual(set(patch_specs), set(FOUR_C_NAMES))

        example = _load_module(
            "alumglass.setup.sample_bom_example_test",
            "alumglass/setup/sample_bom_example.py")
        example_specs = {
            spec["var_name"]: spec for spec in example.USER_VARIABLE_SPECS}
        for name in FOUR_C_NAMES:
            self.assertIn(name, example_specs)
            self.assertEqual(example_specs[name]["var_label"],
                             patch_specs[name]["var_label"])
            self.assertEqual(example_specs[name]["default_value"],
                             FOUR_C_DEFAULTS[name])
            self.assertEqual(example_specs[name]["group_label"],
                             "Thông số nhập")

        importer = _load_module(
            "alumglass.setup.sample_data_import_test",
            "alumglass/setup/sample_data_import.py")
        for name in FOUR_C_NAMES:
            self.assertIn(name, importer.BASE_VARIABLE_SPECS)
            self.assertEqual(
                importer.BASE_VARIABLE_SPECS[name]["default_value"],
                FOUR_C_DEFAULTS[name])
            self.assertEqual(
                importer.BASE_VARIABLE_SPECS[name]["usage"],
                "Người dùng nhập")

        catalog = _load_module(
            "alumglass.patches.v28_14.seed_variable_catalog_test",
            "alumglass/patches/v28_14/seed_variable_catalog.py")
        catalog_rows = {
            row[0]: row for row in catalog._COMMON_VARIABLES}
        for name in FOUR_C_NAMES:
            self.assertIn(name, catalog_rows)
            row = catalog_rows[name]
            self.assertEqual(row[1], patch_specs[name]["var_label"])
            self.assertEqual(row[2], "Float")
            self.assertEqual(row[3], "Thông số nhập")
            self.assertEqual(row[5], FOUR_C_DEFAULTS[name])

    def test_seed_demo_4c_dung_bien_thu_vien_va_4_dong_kinh_co_cao_duong(self):
        tree = _seed_demo_ast()
        functions = {
            node.name: node for node in ast.walk(tree)
            if isinstance(node, ast.FunctionDef)
        }
        library_rows = _list_assignments(
            functions["_variable_library"], "libs")
        library_by_name = {row[0]: row for row in library_rows}
        for name in FOUR_C_NAMES:
            self.assertIn(name, library_by_name,
                          "seed_demo_data._variable_library thiếu %s" % name)
            self.assertEqual(library_by_name[name][6], "Thông số nhập")

        set_rows = []
        for node in ast.walk(functions["_variable_set_4c"]):
            if isinstance(node, ast.For) and isinstance(
                    node.iter, ast.List):
                for element in node.iter.elts:
                    if isinstance(element, ast.Tuple):
                        set_rows.append(tuple(
                            ast.literal_eval(item) for item in element.elts))
        set_defaults = {row[0]: (row[1], row[2]) for row in set_rows}
        for name in FOUR_C_NAMES:
            self.assertIn(name, set_defaults)
            self.assertEqual(set_defaults[name][0], FOUR_C_DEFAULTS[name])

        bom_rows = _list_assignments(
            functions["_bom_items_and_set_4c"], "items")
        glass_rows = {
            row[0]: row for row in bom_rows
            if row[0] in ("kinh_fixed_top", "kinh_fixed_bottom",
                          "kinh_canh", "kinh_sidelite")
        }
        self.assertEqual(
            set(glass_rows),
            {"kinh_fixed_top", "kinh_fixed_bottom", "kinh_canh",
             "kinh_sidelite"})

        variables = {
            "W_mm": 3600, "H_mm": 3200, "n_panel": 4,
            "TransomHeightTop": 600, "TransomHeightBottom": 400,
            "SideLiteWidth": 800, "SideLiteHeight": 2800,
            "OFFSET_FIXED": 50, "OFFSET_GLASS": 90,
        }
        allowed = set(variables) | {"safe_div", "items"}

        def safe_div(numerator, denominator, fallback=0):
            return numerator / denominator if denominator else fallback

        env = dict(variables)
        env["safe_div"] = safe_div
        expected = {
            "kinh_fixed_top": (3500, 550),
            "kinh_fixed_bottom": (3500, 350),
            "kinh_canh": (810, 2110),
            "kinh_sidelite": (700, 2700),
        }
        for slug, row in glass_rows.items():
            width_expr = row[3] or ""
            height_expr = row[4] or ""
            for expr in (width_expr, height_expr):
                expr_no_row = re.sub(
                    r"items\.[A-Za-z_]\w*\.[A-Za-z_]\w*", "0", expr)
                for token in re.findall(r"[A-Za-z_]\w*", expr_no_row):
                    self.assertIn(token, allowed,
                                  "%s dùng biến chưa khai: %s"
                                  % (slug, token))
            width = eval(width_expr, {"__builtins__": {}}, env)
            height = eval(height_expr, {"__builtins__": {}}, env)
            self.assertEqual((width, height), expected[slug], slug)
            self.assertGreater(height, 0, slug)

        products = _load_module(
            "alumglass.setup.sample_products_test",
            "alumglass/setup/sample_products.py")
        self.assertEqual(
            products.SAMPLE_BOM_REPRESENTATIVE_ITEMS["BOM-CDMQ-4C"],
            "CDMQ-4C + FIX")

    def test_patch_dang_ky_cuoi_patches_txt(self):
        with open(os.path.join(_APP_ROOT, "alumglass", "patches.txt"),
                  encoding="utf-8") as handle:
            entries = [line.strip() for line in handle
                       if line.strip() and not line.strip().startswith("#")]
        self.assertEqual(
            entries[-1],
            "alumglass.patches.v1_0.ensure_product_uom_20261226")
        self.assertLess(
            entries.index(
                "alumglass.patches.v1_0.sync_sample_master_data_20261221"),
            entries.index(
                "alumglass.patches.v1_0.sync_sample_master_data_20261222"))
        self.assertLess(
            entries.index(
                "alumglass.patches.v1_0.sync_sample_master_data_20261222"),
            entries.index(
                "alumglass.patches.v1_0.ensure_product_uom_20261226"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
