# -*- coding: utf-8 -*-
"""Test THUẦN cho AL Formula Field — danh sách Fieldname + bảng widget editor.

Phủ (không cần site):
  1. `widget_rows_from_editor_opts` / `build_editor_opts` — chuyển qua lại JSON
     `editor_opts` cũ ↔ bảng widget; widget Đúng/Sai chỉ ghi True khi bật.
  2. `field_names_from_meta` — chỉ mời field chứa được công thức, đúng thứ tự.
  3. `_resolve_formula_field_options` — chọn bảng con hợp lệ / sai bảng con /
     child_table không phải Table ⇒ câu lỗi tiếng Việt rõ; child_table rỗng ⇒
     field cấp cha.
  4. `get_formula_fields` — đọc `editor_opts` dựng từ bảng widget (site mới) và
     vẫn đọc JSON cũ khi site chưa migrate bảng widget.

Chạy:
    python3 alumglass/tests/test_formula_field_options.py
"""
import importlib.util
import json
import os
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
_REGISTRY_REL = "alumglass/api/formula_registry.py"


class _FakeMeta(object):
    def __init__(self, name, fields):
        self.name = name
        self._fields = list(fields)

    def get(self, key, default=None):
        if key == "fields":
            return self._fields
        return default


class _FakeDB(object):
    def __init__(self, state):
        self.state = state

    def exists(self, doctype, name=None):
        if doctype == "DocType":
            return name in self.state["doctypes"]
        return None


def _entry(fieldname, fieldtype, options=""):
    return {"fieldname": fieldname, "fieldtype": fieldtype, "options": options}


def _build_frappe(state):
    frappe = types.ModuleType("frappe")
    frappe.__path__ = []
    frappe.whitelist = lambda *a, **k: (lambda fn: fn)

    class _Throw(RuntimeError):
        pass

    frappe.throw = lambda msg="", *a, **k: (_ for _ in ()).throw(_Throw(msg))
    frappe._ = lambda s: s
    frappe.local = types.SimpleNamespace()
    frappe.db = _FakeDB(state)
    frappe.log_error = lambda *a, **k: None
    frappe.get_traceback = lambda: ""
    frappe.get_all = lambda doctype, filters=None, fields=None, order_by=None, **k: (
        list(state["rows"].get(doctype, [])))
    frappe.get_meta = lambda doctype: state["metas"].get(doctype)
    return frappe


def _load(state):
    saved = sys.modules.get("frappe")
    sys.modules["frappe"] = _build_frappe(state)
    spec = importlib.util.spec_from_file_location(
        "formula_registry_under_test",
        os.path.join(_APP_ROOT, _REGISTRY_REL))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module, saved


def _restore(saved):
    if saved is None:
        sys.modules.pop("frappe", None)
    else:
        sys.modules["frappe"] = saved


def _default_state(**over):
    state = {
        "doctypes": {"AL Formula Field", "AL Formula Field Widget"},
        "metas": {},
        "rows": {},
    }
    state.update(over)
    return state


class TestWidgets(unittest.TestCase):
    def setUp(self):
        self.state = _default_state()
        self.mod, self.saved = _load(self.state)

    def tearDown(self):
        _restore(self.saved)

    def test_danh_muc_du_va_khong_trung(self):
        keys = [w["widget"] for w in self.mod.FORMULA_WIDGETS]
        self.assertEqual(len(keys), len(set(keys)))
        for key in ("height", "show_toolbar", "show_preview",
                    "float_popup", "float_width", "float_height",
                    "word_wrap", "line_numbers"):
            self.assertIn(key, keys)
        # Ngôn ngữ công thức không còn là dòng người dùng tự sửa (mặc định
        # ngầm "formula-builder"), nhưng vẫn giữ định nghĩa để bản ghi cũ
        # còn dòng `language` đọc/validate được.
        self.assertNotIn("language", keys)
        self.assertIn("language", self.mod.LEGACY_WIDGET_KEYS)
        self.assertIn("language", self.mod.WIDGET_CATALOG)
        # Các opt của hộp thoại toàn màn hình không đi qua patchField ⇒
        # không được quảng cáo ở đây.
        self.assertNotIn("show_sidebar", keys)
        self.assertNotIn("show_panel", keys)

    def test_old_opts_sang_bang_widget_va_nguoc_lai(self):
        opts = {"height": "70px", "float_popup": True}
        rows = self.mod.widget_rows_from_editor_opts(opts)
        self.assertEqual([r["widget"] for r in rows],
                         [w["widget"] for w in self.mod.FORMULA_WIDGETS])
        by_key = {r["widget"]: r for r in rows}
        self.assertEqual(by_key["height"]["enabled"], 1)
        self.assertEqual(by_key["height"]["value"], "70px")
        self.assertEqual(by_key["float_popup"]["enabled"], 1)
        self.assertEqual(by_key["float_popup"]["value"], "")
        self.assertEqual(by_key["show_toolbar"]["enabled"], 0)
        # Widget không bật vẫn có giá trị gợi ý để người dùng thấy.
        self.assertEqual(by_key["float_width"]["value"], "480px")
        self.assertEqual(
            self.mod.build_editor_opts(rows),
            {"language": "formula-builder", "height": "70px",
             "float_popup": True})

    def test_dong_language_cu_giu_gia_tri_rieng_va_khong_seed_cho_ban_ghi_moi(self):
        """Bản ghi cũ khai `language: python` vẫn giữ; mặc định thì bỏ dòng."""
        rows = self.mod.widget_rows_from_editor_opts(
            {"language": "python", "height": "70px"})
        by_key = {r["widget"]: r for r in rows}
        self.assertIn("language", by_key)
        self.assertEqual(by_key["language"]["enabled"], 1)
        self.assertEqual(by_key["language"]["value"], "python")
        self.assertEqual(
            self.mod.build_editor_opts(rows)["language"], "python")
        # Giá trị mặc định không còn sinh dòng `language` cho người dùng.
        rows_default = self.mod.widget_rows_from_editor_opts(
            {"language": "formula-builder"})
        self.assertNotIn("language",
                         [r["widget"] for r in rows_default])
        self.assertEqual(
            self.mod.build_editor_opts(rows_default)["language"],
            "formula-builder")

    def test_build_editor_opts_bo_qua_widget_tat_va_gia_tri_rong(self):
        rows = [
            {"widget": "show_preview", "enabled": 1, "value": ""},
            {"widget": "show_toolbar", "enabled": 0, "value": ""},
            {"widget": "height", "enabled": 1, "value": " 80px "},
            {"widget": "language", "enabled": 1, "value": "   "},
            {"widget": "word_wrap", "enabled": "0", "value": ""},
        ]
        self.assertEqual(
            self.mod.build_editor_opts(rows),
            {"language": "formula-builder", "show_preview": True,
             "height": "80px"})

    def test_field_names_chi_lay_kieu_chua_cong_thuc(self):
        fields = [
            _entry("name", "Data"),
            _entry("width", "Small Text"),
            _entry("qty", "Float"),
            _entry("note", "Long Text"),
            _entry("calc_fn", "Code"),
            _entry("link", "Link", "AL Rule"),
            _entry("arr", "Table", "AL Bom Item"),
            _entry("width", "Small Text"),
        ]
        self.assertEqual(self.mod.field_names_from_meta(fields),
                         ["name", "width", "note", "calc_fn"])

    def test_api_danh_muc_widget_dung_mot_ban_danh_muc(self):
        """A — API whitelist trả đủ danh mục từ `FORMULA_WIDGETS` (nguồn một bản)."""
        rows = self.mod.get_formula_field_widgets()
        self.assertEqual([r["widget"] for r in rows],
                         [w["widget"] for w in self.mod.FORMULA_WIDGETS])
        self.assertNotIn("language", [r["widget"] for r in rows])
        for row in rows:
            self.assertTrue(row["widget_label"].strip())
            self.assertTrue(row["description"].strip())
            self.assertIn(row["widget_type"], ("Text", "Boolean"))
            self.assertIn("default_value", row)
        # Trả bản sao: sửa kết quả không làm bẩn danh mục dùng chung.
        rows[0]["widget_label"] = "SỬA THỬ"
        self.assertNotEqual(self.mod.FORMULA_WIDGETS[0]["widget_label"],
                            "SỬA THỬ")

    def test_danh_muc_widget_khong_lo_ma_ky_thuat(self):
        rows = self.mod.get_formula_field_widgets()
        by_key = {r["widget"]: r for r in rows}
        self.assertEqual(by_key["height"]["default_value"], "70px")
        self.assertEqual(by_key["float_popup"]["widget_type"], "Boolean")
        self.assertEqual(by_key["float_popup"]["default_value"], "")
        self.assertNotIn("language", by_key)
        banned = ("patchField", "initGridField", "Monaco", "formula-builder")
        for row in rows:
            for token in banned:
                self.assertNotIn(token, row["description"])

    def test_bang_widget_day_du_cho_ban_ghi_moi(self):
        """A — dòng dựng từ danh mục đủ mọi widget, mặc định chưa bật."""
        rows = self.mod.widget_rows_from_editor_opts({})
        catalog = self.mod.get_formula_field_widgets()
        self.assertEqual(len(rows), len(catalog))
        self.assertNotIn("language", [r["widget"] for r in rows])
        self.assertTrue(all(r["enabled"] == 0 for r in rows))
        values = {r["widget"]: r["value"] for r in rows}
        self.assertEqual(values["height"], "70px")
        self.assertEqual(values["show_toolbar"], "")
        # Chưa bật gì ⇒ chỉ còn mặc định ngôn ngữ ngầm.
        self.assertEqual(
            self.mod.build_editor_opts(rows),
            {"language": "formula-builder"})


class TestResolveOptions(unittest.TestCase):
    def setUp(self):
        self.state = _default_state()
        self.mod, self.saved = _load(self.state)

    def tearDown(self):
        _restore(self.saved)

    def _meta(self, doctype, fields):
        self.state["metas"][doctype] = _FakeMeta(doctype, fields)

    def test_field_cap_cha(self):
        self._meta("AL Alert Config", [
            _entry("trigger_condition", "Small Text"),
            _entry("is_active", "Check"),
        ])
        self.assertEqual(
            self.mod._resolve_formula_field_options("AL Alert Config", ""),
            ["trigger_condition"])

    def test_bang_con_hop_le(self):
        self._meta("AL Bom Set", [
            _entry("items", "Table", "AL Bom Item"),
            _entry("width", "Small Text"),
        ])
        self._meta("AL Bom Item", [
            _entry("width", "Small Text"),
            _entry("qty", "Float"),
            _entry("height", "Small Text"),
        ])
        self.assertEqual(
            self.mod._resolve_formula_field_options("AL Bom Set", "items"),
            ["width", "height"])

    def test_bang_con_khong_ton_tai_bao_loi(self):
        self._meta("AL Bom Set", [_entry("items", "Table", "AL Bom Item")])
        with self.assertRaises(RuntimeError) as ctx:
            self.mod._resolve_formula_field_options("AL Bom Set", "khong_co")
        self.assertIn("khong_co", str(ctx.exception))
        self.assertIn("bảng con", str(ctx.exception))

    def test_field_khong_phai_bang_con_bao_loi(self):
        self._meta("AL Bom Set", [_entry("width", "Small Text")])
        with self.assertRaises(RuntimeError) as ctx:
            self.mod._resolve_formula_field_options("AL Bom Set", "width")
        self.assertIn("không phải bảng con", str(ctx.exception))

    def test_doctype_khong_ton_tai_bao_loi(self):
        with self.assertRaises(RuntimeError) as ctx:
            self.mod._resolve_formula_field_options("AL Khong Co", "")
        self.assertIn("AL Khong Co", str(ctx.exception))


class TestGetFormulaFields(unittest.TestCase):
    def setUp(self):
        self.state = _default_state()
        self.mod, self.saved = _load(self.state)
        self.mod._request_cache = lambda: {}

    def tearDown(self):
        _restore(self.saved)

    def test_dung_editor_opts_tu_bang_widget(self):
        self.state["rows"]["AL Formula Field"] = [{
            "name": "FF-1",
            "target_doctype": "AL Bom Set",
            "child_table": "items",
            "fieldname": "width",
            "sort_order": 10,
        }]
        self.state["rows"]["AL Formula Field Widget"] = [
            {"parent": "FF-1", "widget": "height", "widget_type": "Text",
             "enabled": 1, "value": "70px"},
            {"parent": "FF-1", "widget": "float_popup",
             "widget_type": "Boolean", "enabled": 1, "value": ""},
            {"parent": "FF-1", "widget": "show_toolbar",
             "widget_type": "Boolean", "enabled": 0, "value": ""},
        ]
        rows = self.mod.get_formula_fields("AL Bom Set")
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["fieldname"], "width")
        self.assertEqual(rows[0]["id_field"], "slug")
        self.assertEqual(rows[0]["editor_opts"],
                         {"language": "formula-builder", "height": "70px",
                          "float_popup": True})

    def test_site_chua_migrate_bang_widget_van_doc_json_cu(self):
        self.state["doctypes"] = {"AL Formula Field"}
        self.state["rows"]["AL Formula Field"] = [{
            "name": "FF-1",
            "target_doctype": "AL Bom Set",
            "child_table": "items",
            "fieldname": "width",
            "editor_opts": json.dumps({"height": "70px"}),
            "sort_order": 10,
        }]
        rows = self.mod.get_formula_fields("AL Bom Set")
        self.assertEqual(rows[0]["editor_opts"], {"height": "70px"})


if __name__ == "__main__":
    unittest.main(verbosity=2)
