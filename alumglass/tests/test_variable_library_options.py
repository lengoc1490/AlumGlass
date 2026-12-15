# -*- coding: utf-8 -*-
"""Test THUẦN cho lựa chọn Select của AL Variable Library.

Phủ:
  1. `ordered_select_option_rows` / `ordered_select_option_values` — giữ đúng
     thứ tự khai báo (sort_order rồi idx), bỏ dòng rỗng, trim giá trị.
  2. `ALVariableLibrary._sync_select_options`:
     - đồng bộ `select_options` = các option_value theo đúng thứ tự;
     - chuẩn hoá sort_order 10, 20, 30…;
     - chuyển text cũ sang dòng con khi bảng con đang trống;
     - chặn giá trị trùng / dòng rỗng bằng câu tiếng Việt;
     - không can thiệp khi var_type khác Select.
  3. `parse_option_lines` của patch v28_16 — tách text, bỏ trùng giữ lần đầu.

Chạy:
    python3 alumglass/tests/test_variable_library_options.py
"""
import importlib.util
import os
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
_LIB_REL = ("alumglass/al_master_data/doctype/al_variable_library/"
            "al_variable_library.py")
_PATCH_REL = ("alumglass/patches/v28_16/migrate_variable_select_options.py")


class _Row(dict):
    """Dòng con: vừa `row.get(...)` vừa `row.option_value = ...`."""

    def __getattr__(self, name):
        return self.get(name)

    def __setattr__(self, name, value):
        self[name] = value


class _Throw(RuntimeError):
    pass


def _build_frappe():
    frappe = types.ModuleType("frappe")
    frappe.__path__ = []
    frappe.throw = lambda msg="", *a, **k: (_ for _ in ()).throw(_Throw(msg))
    frappe.msgprint = lambda *a, **k: None
    frappe._ = lambda s: s
    frappe.db = types.SimpleNamespace(exists=lambda *a, **k: False)

    model = types.ModuleType("frappe.model")
    model.__path__ = []
    document = types.ModuleType("frappe.model.document")

    class Document(object):
        pass

    document.Document = Document
    model.document = document
    frappe.model = model
    return frappe


def _load(rel, name):
    saved = {n: sys.modules.get(n)
             for n in ("frappe", "frappe.model", "frappe.model.document")}
    frappe = _build_frappe()
    sys.modules["frappe"] = frappe
    sys.modules["frappe.model"] = frappe.model
    sys.modules["frappe.model.document"] = frappe.model.document
    spec = importlib.util.spec_from_file_location(
        name, os.path.join(_APP_ROOT, rel))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module, saved


def _restore(saved):
    for name, old in saved.items():
        if old is None:
            sys.modules.pop(name, None)
        else:
            sys.modules[name] = old


def _lib_doc(module, **values):
    doc = module.ALVariableLibrary()
    for key, value in values.items():
        setattr(doc, key, value)
    doc.get = lambda key, default=None: getattr(doc, key, default)

    def _append(field, row):
        target = getattr(doc, field, None)
        if target is None:
            target = []
            setattr(doc, field, target)
        target.append(_Row(row))

    doc.append = _append
    return doc


class TestOrdering(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod, cls.saved = _load(_LIB_REL, "al_variable_library_options_test")

    @classmethod
    def tearDownClass(cls):
        _restore(cls.saved)

    def test_theo_sort_order_roi_idx(self):
        rows = [
            _Row(option_value="C", sort_order=30),
            _Row(option_value="A", sort_order=10),
            _Row(option_value="B", sort_order=0),
            _Row(option_value="  ", sort_order=5),
        ]
        self.assertEqual(self.mod.ordered_select_option_values(rows),
                         ["B", "A", "C"])

    def test_all_zero_giu_thu_tu_dong(self):
        rows = [
            _Row(option_value=" Đỏ "),
            _Row(option_value="Xanh"),
            _Row(option_value=""),
            _Row(option_value="Trắng"),
        ]
        self.assertEqual(self.mod.ordered_select_option_values(rows),
                         ["Đỏ", "Xanh", "Trắng"])
        self.assertEqual(self.mod.sync_select_options_text(rows),
                         "Đỏ\nXanh\nTrắng")

    def test_phat_hien_trung(self):
        rows = [
            _Row(option_value="A"),
            _Row(option_value="B"),
            _Row(option_value=" A "),
        ]
        self.assertEqual(self.mod.duplicate_select_option_values(rows), ["A"])


class TestSyncInValidate(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod, cls.saved = _load(_LIB_REL, "al_variable_library_sync_test")

    @classmethod
    def tearDownClass(cls):
        _restore(cls.saved)

    def test_dong_bo_text_va_chuan_hoa_sort_order(self):
        rows = [
            _Row(option_value="DOMESTIC", sort_order=20),
            _Row(option_value="IMPORT", sort_order=10),
        ]
        doc = _lib_doc(self.mod, var_type="Select",
                       select_option_rows=rows, select_options="")
        doc._sync_select_options()
        self.assertEqual(doc.select_options, "IMPORT\nDOMESTIC")
        self.assertEqual({r.option_value: r.sort_order for r in rows},
                         {"IMPORT": 10, "DOMESTIC": 20})

    def test_chuyen_text_cu_sang_dong_con(self):
        doc = _lib_doc(self.mod, var_type="Select",
                       select_option_rows=[],
                       select_options="A\n\n  B \nA")
        doc._sync_select_options()
        rows = doc.select_option_rows
        self.assertEqual([r.option_value for r in rows], ["A", "B"])
        self.assertEqual(doc.select_options, "A\nB")

    def test_chan_gia_tri_trung(self):
        doc = _lib_doc(self.mod, var_type="Select", select_option_rows=[
            _Row(option_value="X"),
            _Row(option_value="X"),
        ], select_options="")
        with self.assertRaises(_Throw) as ctx:
            doc._sync_select_options()
        self.assertIn("bị trùng", str(ctx.exception))

    def test_chan_dong_rong(self):
        doc = _lib_doc(self.mod, var_type="Select", select_option_rows=[
            _Row(option_value=" "),
        ], select_options="")
        with self.assertRaises(_Throw) as ctx:
            doc._sync_select_options()
        self.assertIn("chưa nhập", str(ctx.exception))

    def test_khac_select_khong_dong_bo(self):
        doc = _lib_doc(self.mod, var_type="Float", select_option_rows=[],
                       select_options="GIU NGUYEN")
        doc._sync_select_options()
        self.assertEqual(doc.select_options, "GIU NGUYEN")

    def test_select_khong_lua_chon_thi_text_rong(self):
        doc = _lib_doc(self.mod, var_type="Select", select_option_rows=[],
                       select_options="")
        doc._sync_select_options()
        self.assertEqual(doc.select_options, "")


class TestValidateSourceDoctype(unittest.TestCase):
    """`validate` cho phép biến hệ `AL Profile System` để trống `source_field`.

    Vì 4 biến OFFSET_* lấy giá trị từ bảng con `AL Profile System.system_variables`
    theo từng hệ nhôm — không còn cột `offset_*` để trỏ `source_field`.
    """

    @classmethod
    def setUpClass(cls):
        cls.mod, cls.saved = _load(_LIB_REL, "al_variable_library_validate_test")

    @classmethod
    def tearDownClass(cls):
        _restore(cls.saved)

    def _doc(self, **values):
        defaults = dict(
            var_type="Float", is_system=1, usage="Toàn đơn",
            group_label="Cấu hình", source_field="")
        defaults.update(values)
        return _lib_doc(self.mod, **defaults)

    def test_bien_he_profile_system_duoc_de_trong_source_field(self):
        for var_name in ("OFFSET_FRAME", "OFFSET_GLASS", "OFFSET_FIXED",
                         "OFFSET_DO_NGANG"):
            doc = self._doc(var_name=var_name, var_label=var_name,
                            source_doctype="AL Profile System")
            doc.validate()

    def test_doctype_khac_thieu_source_field_bi_chan(self):
        doc = self._doc(var_name="NC_SX_PCT", var_label="NC SX",
                        source_doctype="AL Product Type")
        with self.assertRaises(_Throw) as ctx:
            doc.validate()
        msg = str(ctx.exception)
        self.assertIn("Trường nguồn", msg)
        self.assertIn("AL Product Type", msg)
        self.assertIn("Hệ nhôm", msg)
        self.assertNotIn("AL Profile System", msg)

    def test_bao_hang_so_khong_phoi_ten_man_ky_thuat(self):
        """C — cảnh báo hằng số toàn cục dùng tên màn tiếng Việt."""
        doc = self._doc(
            var_name="VAT_RATE", var_label="Thuế GTGT", is_system=1,
            source_doctype="", source_field="", usage="Toàn đơn",
            group_label="Cấu hình")
        messages = []
        original_exists = self.mod.frappe.db.exists
        original_msgprint = self.mod.frappe.msgprint
        self.mod.frappe.db.exists = lambda *a, **k: True
        self.mod.frappe.msgprint = lambda msg, **kw: messages.append(msg)
        try:
            doc._warn_duplicate_global_constant()
        finally:
            self.mod.frappe.db.exists = original_exists
            self.mod.frappe.msgprint = original_msgprint
        self.assertEqual(len(messages), 1)
        msg = messages[0]
        self.assertIn("hằng số toàn cục", msg)
        self.assertIn("Hằng số toàn cục", msg)
        self.assertNotIn("Formula Global Variable", msg)

    def test_doctype_khac_co_source_field_hop_le(self):
        doc = self._doc(var_name="NC_SX_PCT", var_label="NC SX",
                        source_doctype="AL Product Type",
                        source_field="nc_pct")
        doc.validate()


class TestPatchParse(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod, cls.saved = _load(_PATCH_REL, "patch_v28_16_parse_test")

    @classmethod
    def tearDownClass(cls):
        _restore(cls.saved)

    def test_parse_bo_rong_va_trung(self):
        values, dupes = self.mod.parse_option_lines(
            "IMPORT\r\n\r\n DOMESTIC \nIMPORT\n")
        self.assertEqual(values, ["IMPORT", "DOMESTIC"])
        self.assertEqual(dupes, 1)

    def test_parse_rong(self):
        self.assertEqual(self.mod.parse_option_lines(""), ([], 0))
        self.assertEqual(self.mod.parse_option_lines(None), ([], 0))


if __name__ == "__main__":
    unittest.main(verbosity=2)
