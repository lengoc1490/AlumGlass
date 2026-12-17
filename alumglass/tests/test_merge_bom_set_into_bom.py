"""Test THUẦN cho patch gộp `AL Bom Set` vào `AL BOM`.

Phủ các bảo đảm chính của `alumglass.patches.v1_0.merge_bom_set_into_bom`:
  (a) Chép ô cấu hình còn trống + toàn bộ dòng `AL Bom Item` từ set sang BOM,
      tạo name mới cho dòng con; BOM đã có dòng thì không chép đè (idempotent).
  (b) Set mồ côi (không BOM nào trỏ) vẫn được giữ bằng một AL BOM mới.
  (c) Snapshot cũ của AL BOM Version được bổ sung ô cấu hình + bí danh
      `bom_code`/`set_code`, GIỮ NGUYÊN danh sách `items` lịch sử.
  (d) execute() khi bảng AL Bom Set đã bị xoá vẫn chạy nốt dọn metadata (không
      nổ, idempotent) và commit.

Chạy không cần site:
    cd ~/myfrappe/apps/alumglass
    python3 alumglass/tests/test_merge_bom_set_into_bom.py
"""
import importlib.util
import json
import os
import re
import sys
import tempfile
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
_PATCH_REL = "alumglass/patches/v1_0/merge_bom_set_into_bom.py"


class _Database:
    """DB giả tối thiểu cho các lệnh SQL mà patch dùng."""

    def __init__(self, tables):
        self.tables = tables

    def table_exists(self, doctype, cached=False):
        return doctype in self.tables

    def get_table_columns(self, doctype):
        rows = self.tables.get(doctype) or []
        if rows:
            return list(rows[0].keys())
        return []

    def _table_name(self, sql):
        match = re.search(r"`tab([^`]+)`", sql)
        return match.group(1) if match else None

    def sql(self, query, params=(), as_dict=False):
        q = re.sub(r"\s+", " ", query.strip())
        table = self._table_name(q)
        low = q.lower()
        if low.startswith("select count(*)"):
            rows = self.tables.get(table, [])
            if "`parenttype` = %s and `parent` = %s" in q:
                rows = [r for r in rows
                        if r.get("parenttype") == params[0]
                        and r.get("parent") == params[1]]
            return [(len(rows),)]
        if low.startswith("select 1 from"):
            rows = self.tables.get(table, [])
            if "where `name` = %s" in q:
                return [[r.get("name")] for r in rows
                        if r.get("name") == params[0]]
            return []
        if low.startswith("select `name` from") and "or `bom_code` = %s" in q:
            rows = self.tables.get(table, [])
            return [[r.get("name")] for r in rows
                    if r.get("name") == params[0]
                    or r.get("bom_code") == params[1]]
        if low.startswith("select * from"):
            rows = self.tables.get(table, [])
            if "where `parenttype` = %s and `parent` = %s" in q:
                rows = [r for r in rows
                        if r.get("parenttype") == params[0]
                        and r.get("parent") == params[1]]
            return [dict(r) for r in rows]
        if low.startswith("select "):
            match = re.match(
                r"select (.+?) from `tab([^`]+)`(?: where .*?)?(?: order by .*)?$",
                q, flags=re.I)
            if match:
                cols = [c.strip(" `") for c in match.group(1).split(",")]
                rows = self.tables.get(match.group(2), [])
                if "where `parenttype` = %s and `parent` = %s" in q:
                    rows = [r for r in rows
                            if r.get("parenttype") == params[0]
                            and r.get("parent") == params[1]]
                return [{c: r.get(c) for c in cols} for r in rows]
        if low.startswith("insert into"):
            match = re.search(r"insert into `tab([^`]+)` \(([^)]+)\)", q)
            if not match:
                raise AssertionError("insert không nhận dạng: %s" % q)
            table = match.group(1)
            cols = [c.strip(" `") for c in match.group(2).split(",")]
            row = dict(zip(cols, params, strict=False))
            self.tables.setdefault(table, []).append(row)
            return None
        if low.startswith("update `tabal bom version` set `bom_set_snapshot`"):
            for row in self.tables.get("AL BOM Version", []):
                if row.get("name") == params[1]:
                    row["bom_set_snapshot"] = params[0]
            return None
        if low.startswith("update `tabal bom` set"):
            match = re.search(r"update `tab([^`]+)` set (.+) where `name` = %s", q)
            if match:
                set_part = match.group(2)
                cols = [c.strip(" `") for c in
                        re.findall(r"`([^`]+)` = %s", set_part)]
                values = list(params[:-1])
                name = params[-1]
                for row in self.tables.get(match.group(1), []):
                    if row.get("name") == name:
                        row.update(dict(zip(cols, values, strict=False)))
                return None
        raise AssertionError("SQL chưa hỗ trợ trong stub: %s" % q)

    def sql_ddl(self, sql):
        match = re.search(r"DROP TABLE IF EXISTS `tab([^`]+)`", sql)
        if match:
            self.tables.pop(match.group(1), None)

    def commit(self):
        pass


def _fake_frappe(db):
    mod = types.ModuleType("frappe")
    mod.db = db
    mod.ValidationError = type("ValidationError", (Exception,), {})
    mod.DoesNotExistError = type("DoesNotExistError", (Exception,), {})
    mod.throw = lambda msg: (_ for _ in ()).throw(mod.ValidationError(msg))
    mod.log_error = lambda message=None, title=None: None
    mod.get_traceback = lambda: ""
    counter = {"n": 0}

    def _hash(length=10):
        counter["n"] += 1
        return ("H%d" % counter["n"]).ljust(length, "0")[:length]

    mod.generate_hash = _hash
    mod.get_site_path = lambda *parts: tempfile.mkdtemp()
    mod.utils = types.SimpleNamespace(
        now=lambda: "2026-12-17 10:00:00",
        now_datetime=lambda: types.SimpleNamespace(
            strftime=lambda fmt: "20261217_100000"))
    mod.get_all = lambda *a, **k: []
    mod.get_doc = lambda *a, **k: None
    mod.delete_doc = lambda *a, **k: None
    mod.exists = lambda *a, **k: False
    return mod


def _load(tables):
    old_frappe = sys.modules.get("frappe")
    db = _Database(tables)
    fake = _fake_frappe(db)
    sys.modules["frappe"] = fake
    try:
        spec = importlib.util.spec_from_file_location(
            "merge_bom_set_into_bom_test",
            os.path.join(_APP_ROOT, _PATCH_REL))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        if old_frappe is None:
            sys.modules.pop("frappe", None)
        else:
            sys.modules["frappe"] = old_frappe
    return module, db, fake


class TestMergeBomSetIntoBom(unittest.TestCase):
    def _run(self, module, fake, fn):
        old = sys.modules.get("frappe")
        sys.modules["frappe"] = fake
        try:
            return fn()
        finally:
            if old is None:
                sys.modules.pop("frappe", None)
            else:
                sys.modules["frappe"] = old

    def test_copy_items_tao_name_moi_va_idempotent(self):
        tables = {
            "AL Bom Set": [{"name": "BS-1", "set_code": "BS-1"}],
            "AL BOM": [{"name": "BOM-1", "bom_code": "BOM-1"}],
            "AL Bom Item": [
                {"name": "old1", "parent": "BS-1", "parenttype": "AL Bom Set",
                 "parentfield": "items", "idx": 1, "slug": "kinh",
                 "width": "W_mm"},
                {"name": "old2", "parent": "BS-1", "parenttype": "AL Bom Set",
                 "parentfield": "items", "idx": 2, "slug": "vit",
                 "width": ""},
            ],
        }
        module, db, fake = _load(tables)

        def go():
            copied = module._copy_items("BS-1", "BOM-1")
            again = module._copy_items("BS-1", "BOM-1")
            return copied, again

        copied, again = self._run(module, fake, go)
        self.assertEqual(copied, 2)
        self.assertEqual(again, 0, "BOM đã có dòng ⇒ không chép thêm")
        rows = [r for r in db.tables["AL Bom Item"]
                if r["parenttype"] == "AL BOM" and r["parent"] == "BOM-1"]
        self.assertEqual(len(rows), 2)
        self.assertEqual([r["slug"] for r in rows], ["kinh", "vit"])
        self.assertTrue(all(r["name"] not in ("old1", "old2") for r in rows))

    def test_migrate_boms_chep_cau_hinh_va_tao_bom_mo_coi(self):
        tables = {
            "AL Bom Set": [
                {"name": "BS-1", "set_code": "BS-1", "set_name": "Bộ 1",
                 "item_code": "SP-1", "product_type": "DOOR",
                 "profile_system": "PS-1", "variable_set": "VS-1",
                 "default_accessory_set": "ACC-1", "variable_profile": "PROF-1",
                 "is_active": 1},
                {"name": "BS-ORPHAN", "set_code": "BS-ORPHAN",
                 "set_name": "Bộ mồ côi", "product_type": "WINDOW",
                 "variable_set": "VS-2", "default_accessory_set": "ACC-2",
                 "is_active": 1},
            ],
            "AL BOM": [
                {"name": "BOM-1", "bom_code": "BOM-1", "bom_name": "BOM 1",
                 "product_type": "", "brand": "", "profile_system": "",
                 "variable_set": "", "default_accessory_set": "",
                 "variable_profile": "", "is_active": 1, "bom_set": "BS-1",
                 "pk_set": "ACC-PK"},
            ],
            "AL Bom Item": [
                {"name": "i1", "parent": "BS-1", "parenttype": "AL Bom Set",
                 "parentfield": "items", "idx": 1, "slug": "kinh"},
                {"name": "i2", "parent": "BS-ORPHAN", "parenttype": "AL Bom Set",
                 "parentfield": "items", "idx": 1, "slug": "kinh"},
            ],
            "AL BOM Version": [],
        }
        module, db, fake = _load(tables)
        legacy_rows = self._run(module, fake, module._read_legacy_sets)

        def go():
            module._migrate_boms(legacy_rows)
            module._migrate_boms(legacy_rows)  # idempotent

        self._run(module, fake, go)
        bom = next(r for r in db.tables["AL BOM"] if r["name"] == "BOM-1")
        self.assertEqual(bom["product_type"], "DOOR")
        self.assertEqual(bom["profile_system"], "PS-1")
        self.assertEqual(bom["variable_set"], "VS-1")
        self.assertEqual(bom["default_accessory_set"], "ACC-1")
        self.assertEqual(bom["variable_profile"], "PROF-1")
        # BOM mới cho set mồ côi, kèm dòng vật tư.
        orphan = next((r for r in db.tables["AL BOM"]
                       if r["name"] == "BS-ORPHAN"), None)
        self.assertIsNotNone(orphan, "set mồ côi phải được giữ bằng AL BOM mới")
        self.assertEqual(orphan["bom_name"], "Bộ mồ côi")
        self.assertEqual(orphan["variable_set"], "VS-2")
        self.assertEqual(orphan["default_accessory_set"], "ACC-2")
        orphan_items = [r for r in db.tables["AL Bom Item"]
                        if r["parenttype"] == "AL BOM"
                        and r["parent"] == "BS-ORPHAN"]
        self.assertEqual(len(orphan_items), 1)
        self.assertEqual(orphan_items[0]["slug"], "kinh")

    def test_migrate_versions_bo_sung_cau_hinh_giu_items(self):
        old_snap = {
            "set_code": "BS-1", "set_name": "Bộ 1", "product_type": "DOOR",
            "profile_system": "PS-1",
            "items": [{"slug": "kinh", "width": "100"}],
        }
        tables = {
            "AL BOM": [{
                "name": "BOM-1", "bom_code": "BOM-1", "bom_name": "BOM 1",
                "representative_item": "SP-1", "product_type": "DOOR",
                "brand": "XINGFA", "profile_system": "PS-1",
                "variable_set": "VS-1", "default_accessory_set": "ACC-1",
                "variable_profile": "PROF-1",
                "default_cost_template": "CT-1",
            }],
            "AL BOM Version": [{
                "name": "V-1", "bom": "BOM-1",
                "bom_set_snapshot": json.dumps(old_snap),
            }],
        }
        module, db, fake = _load(tables)

        self._run(module, fake, module._migrate_versions)
        snap = json.loads(db.tables["AL BOM Version"][0]["bom_set_snapshot"])
        self.assertEqual(snap["bom_code"], "BOM-1")
        self.assertEqual(snap["bom_name"], "BOM 1")
        self.assertEqual(snap["set_code"], "BS-1", "giữ bí danh cũ nếu đã có")
        self.assertEqual(snap["brand"], "XINGFA")
        self.assertEqual(snap["variable_set"], "VS-1")
        self.assertEqual(snap["default_accessory_set"], "ACC-1")
        self.assertEqual(snap["variable_profile"], "PROF-1")
        self.assertEqual(snap["default_cost_template"], "CT-1")
        self.assertEqual(snap["representative_item"], "SP-1")
        self.assertEqual(snap["items"], old_snap["items"],
                         "danh sách dòng lịch sử phải giữ nguyên")

    def test_execute_khi_da_xoa_bang_van_chay_don_metadata(self):
        tables = {"AL BOM": [{"name": "BOM-1"}], "AL Bom Item": []}
        module, db, fake = _load(tables)
        calls = []

        def go():
            module._migrate_versions = lambda: calls.append("versions")
            module._migrate_formula_metadata = lambda: calls.append("formula")
            module._assign_default_profile = lambda: calls.append("profile")
            module._cleanup_sidebar = lambda: calls.append("sidebar")
            module._delete_legacy_doctype = lambda: calls.append("doctype")
            module._drop_legacy_table = lambda: calls.append("drop")
            module.execute()

        self._run(module, fake, go)
        self.assertEqual(calls, ["versions", "formula", "profile", "sidebar",
                                 "doctype", "drop"])
        self.assertEqual(db.tables.keys() >= {"AL BOM", "AL Bom Item"}, True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
