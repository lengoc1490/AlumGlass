# -*- coding: utf-8 -*-
"""Test THUẦN cho câu lỗi trùng đăng ký của `AL Formula Field` (R3).

Yêu cầu UX1: câu lỗi không phơi docname băm hay tên ô kỹ thuật; dùng nhãn
người đọc của ô/bảng dữ liệu và chỉ rõ việc cần làm.

Chạy:
    python3 alumglass/tests/test_al_formula_field_validate.py
"""
import importlib.util
import os
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
_FIELD_REL = ("alumglass/al_master_data/doctype/al_formula_field/"
              "al_formula_field.py")


class _Throw(RuntimeError):
    pass


class _FakeMeta(object):
    def __init__(self, fields):
        self.fields = fields

    def get(self, key, default=None):
        if key == "fields":
            return self.fields
        return default


def _build_frappe(metas, duplicate="FF-HASH123"):
    frappe = types.ModuleType("frappe")
    frappe.__path__ = []
    frappe._ = lambda s: s
    frappe.bold = lambda s: str(s)
    frappe.whitelist = lambda *a, **k: (lambda fn: fn)
    frappe.throw = lambda msg="", *a, **k: (_ for _ in ()).throw(_Throw(msg))
    frappe.get_meta = lambda doctype: _FakeMeta(metas.get(doctype, []))
    frappe.db = types.SimpleNamespace(
        exists=lambda doctype, filters=None: duplicate)

    model = types.ModuleType("frappe.model")
    model.__path__ = []
    document = types.ModuleType("frappe.model.document")

    class Document(object):
        pass

    document.Document = Document
    model.document = document
    frappe.model = model
    return frappe


def _load(metas, duplicate="FF-HASH123"):
    saved = {n: sys.modules.get(n)
             for n in ("frappe", "frappe.model", "frappe.model.document")}
    frappe = _build_frappe(metas, duplicate)
    sys.modules["frappe"] = frappe
    sys.modules["frappe.model"] = frappe.model
    sys.modules["frappe.model.document"] = frappe.model.document
    spec = importlib.util.spec_from_file_location(
        "al_formula_field_validate_test", os.path.join(_APP_ROOT, _FIELD_REL))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module, saved


def _restore(saved):
    for name, old in saved.items():
        if old is None:
            sys.modules.pop(name, None)
        else:
            sys.modules[name] = old


class TestValidateUniqueCombo(unittest.TestCase):
    def setUp(self):
        self.metas = {
            "AL Bom Set": [
                {"fieldname": "items", "label": "Items", "fieldtype": "Table",
                 "options": "AL Bom Item"},
            ],
            "AL Bom Item": [
                {"fieldname": "width", "label": "Công thức rộng",
                 "fieldtype": "Small Text", "options": ""},
            ],
        }
        self.mod, self.saved = _load(self.metas)
        self.addCleanup(_restore, self.saved)

    def test_cau_loi_dung_nhan_khong_phoi_hash_hay_tu_ky_thuat(self):
        doc = self.mod.ALFormulaField()
        doc.target_doctype = "AL Bom Set"
        doc.child_table = "items"
        doc.fieldname = "width"
        doc.name = ""
        doc.is_new = lambda: True
        with self.assertRaises(_Throw) as ctx:
            doc._validate_unique_combo()
        msg = str(ctx.exception)
        self.assertIn("Công thức rộng", msg)
        self.assertIn("AL Bom Set", msg)
        self.assertIn("một dòng khác", msg)
        self.assertIn("lọc theo ô này", msg)
        for banned in ("FF-HASH123", "Field", "Doctype", "Child table",
                       "Fieldname", "width"):
            self.assertNotIn(banned, msg,
                             "câu lỗi còn phơi %r: %s" % (banned, msg))

    def test_fallback_nhan_tieng_viet_khi_meta_khong_co(self):
        mod, saved = _load({})
        try:
            doc = mod.ALFormulaField()
            doc.target_doctype = "AL Bom Set"
            doc.child_table = "items"
            doc.fieldname = "width"
            doc.name = ""
            doc.is_new = lambda: True
            with self.assertRaises(_Throw) as ctx:
                doc._validate_unique_combo()
            msg = str(ctx.exception)
            self.assertIn("ô dữ liệu", msg)
            self.assertIn("AL Bom Set", msg)
            self.assertNotIn("width", msg)
        finally:
            _restore(saved)


class _WidgetRow(dict):
    def __getattr__(self, name):
        return self.get(name)

    def __setattr__(self, name, value):
        self[name] = value


class TestValidateEditorWidgets(unittest.TestCase):
    def setUp(self):
        import types
        self.mod, self.saved = _load({})
        saved_modules = {
            name: sys.modules.get(name)
            for name in ("alumglass", "alumglass.api",
                         "alumglass.api.formula_registry")
        }
        root = types.ModuleType("alumglass")
        api_pkg = types.ModuleType("alumglass.api")
        root.api = api_pkg
        sys.modules["alumglass"] = root
        sys.modules["alumglass.api"] = api_pkg
        # Dùng chính registry thật (nguồn một bản) với stub frappe đang cài.
        reg_path = os.path.join(_APP_ROOT, "alumglass", "api",
                                "formula_registry.py")
        spec = importlib.util.spec_from_file_location(
            "alumglass.api.formula_registry", reg_path)
        registry = importlib.util.module_from_spec(spec)
        api_pkg.formula_registry = registry
        sys.modules["alumglass.api.formula_registry"] = registry
        spec.loader.exec_module(registry)
        self.registry = registry
        self.addCleanup(self._restore_modules, saved_modules)

    def _restore_modules(self, saved_modules):
        for name, old in saved_modules.items():
            if old is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = old

    def _doc(self, rows):
        doc = self.mod.ALFormulaField()
        doc.editor_widgets = rows
        doc.get = lambda key, default=None: getattr(doc, key, default)
        return doc

    def test_widget_khong_ton_tai_khong_phoi_ma_may(self):
        doc = self._doc([_WidgetRow(widget="khoa_bi_mat", enabled=0)])
        with self.assertRaises(_Throw) as ctx:
            doc._validate_editor_widgets()
        msg = str(ctx.exception)
        self.assertIn("không còn trong danh mục", msg)
        self.assertNotIn("khoa_bi_mat", msg)
        self.assertNotIn("**", msg)

    def test_thieu_gia_tri_khong_du_dau_cham(self):
        doc = self._doc([_WidgetRow(widget="height", enabled=1, value="")])
        with self.assertRaises(_Throw) as ctx:
            doc._validate_editor_widgets()
        msg = str(ctx.exception)
        self.assertIn("bỏ tích Bật?", msg)
        self.assertNotIn("Bật?.", msg)

    def test_widget_hop_le_duoc_chuan_hoa_metadata(self):
        row = _WidgetRow(widget="height", enabled=1, value="70px",
                         widget_label="", widget_type="", description="")
        doc = self._doc([row])
        doc._validate_editor_widgets()
        self.assertEqual(row.widget_label, "Chiều cao khung công thức")
        self.assertEqual(row.widget_type, "Text")
        self.assertEqual(
            row.description,
            self.registry.WIDGET_CATALOG["height"]["description"])

    def test_nap_du_danh_muc_va_luu_duoc_khong_can_patch(self):
        """A — dòng widget dựng từ danh mục (như form mới nạp) qua được validate."""
        rows = self.registry.widget_rows_from_editor_opts({})
        self.assertEqual(len(rows), len(self.registry.FORMULA_WIDGETS))
        doc = self._doc([_WidgetRow(**row) for row in rows])
        doc._validate_editor_widgets()  # không ném lỗi ⇒ lưu được
        # Một dòng bật tuỳ chọn có tham số + nhập giá trị cũng lưu được.
        rows_by_key = {r["widget"]: r for r in rows}
        rows_by_key["height"]["enabled"] = 1
        rows_by_key["height"]["value"] = "70px"
        doc2 = self._doc([_WidgetRow(**row) for row in rows])
        doc2._validate_editor_widgets()
        self.assertEqual(
            self.registry.build_editor_opts(doc2.editor_widgets),
            {"language": "formula-builder", "height": "70px"})

    def test_dong_ngon_ngu_cu_van_hop_le_va_giu_gia_tri(self):
        """Bản ghi cũ còn dòng `language` vẫn lưu được, giá trị tự chọn giữ nguyên."""
        row = _WidgetRow(widget="language", enabled=1, value="python",
                         widget_label="", widget_type="", description="")
        doc = self._doc([row])
        doc._validate_editor_widgets()
        self.assertEqual(row.widget_label, "Ngôn ngữ công thức")
        self.assertEqual(
            self.registry.build_editor_opts(doc.editor_widgets)["language"],
            "python")
        # Dòng cũ bật nhưng để trống giá trị cũng không bị chặn.
        doc2 = self._doc([
            _WidgetRow(widget="language", enabled=1, value="",
                       widget_label="", widget_type="", description="")])
        doc2._validate_editor_widgets()
        self.assertEqual(
            self.registry.build_editor_opts(doc2.editor_widgets)["language"],
            "formula-builder")


if __name__ == "__main__":
    unittest.main(verbosity=2)
