# -*- coding: utf-8 -*-
"""AL Formula Field — sổ đăng ký field công thức (thay registry hardcode trong JS)."""
import frappe
from frappe import _
from frappe.model.document import Document


def _meta_fields(doctype):
    """Danh sách field của meta dưới dạng list dict (chịu cả object/dict)."""
    try:
        meta = frappe.get_meta(doctype)
    except Exception:
        return []
    if meta is None:
        return []
    fields = None
    if hasattr(meta, "get"):
        try:
            fields = meta.get("fields")
        except Exception:
            fields = None
    if fields is None:
        fields = getattr(meta, "fields", None)
    out = []
    for field in fields or []:
        if isinstance(field, dict):
            out.append({
                "fieldname": field.get("fieldname") or "",
                "label": field.get("label") or "",
                "options": field.get("options") or "",
                "fieldtype": field.get("fieldtype") or "",
            })
        else:
            out.append({
                "fieldname": getattr(field, "fieldname", "") or "",
                "label": getattr(field, "label", "") or "",
                "options": getattr(field, "options", "") or "",
                "fieldtype": getattr(field, "fieldtype", "") or "",
            })
    return out


def _field_label(doctype, fieldname):
    """Nhãn người đọc của một ô trong bảng dữ liệu (rỗng nếu không tìm thấy)."""
    for field in _meta_fields(doctype):
        if field["fieldname"] == fieldname:
            return (field["label"] or "").strip()
    return ""


def _child_doctype(parent_doctype, child_table):
    """Bảng dữ liệu con mà ô bảng con `child_table` trỏ tới (rỗng nếu không có)."""
    for field in _meta_fields(parent_doctype):
        if (field["fieldname"] == child_table
                and field["fieldtype"] in ("Table", "Table MultiSelect")):
            return (field["options"] or "").strip()
    return ""


class ALFormulaField(Document):
    """Một field công thức cụ thể trên một doctype / child table.

    Thay cho `FORMULA_DOCTYPE_REGISTRY` hardcode trong `public/js/formula_setup.js`:
    thêm field mới = thêm 1 record, KHÔNG sửa JS.

    Ghi chú kỹ thuật: cột đích trong DB tên `target_doctype` vì `doctype` là
    từ khoá dành riêng của Frappe (xem `frappe/model/base_document.py::
    _reserved_keywords`). Chi tiết này chỉ nằm trong mã, không phơi ra giao diện.
    """

    def validate(self):
        self._validate_fieldname_exists()
        self._validate_editor_widgets()
        self._validate_unique_combo()

    def _container_label(self):
        """Tên bảng dữ liệu (kèm chữ "bảng con" khi ô nằm trên dòng con)."""
        doctype = (self.target_doctype or "").strip()
        child = (self.child_table or "").strip()
        if not child:
            return doctype
        return "%s (%s)" % (doctype, _("bảng con"))

    def _formula_field_label(self):
        """Nhãn người đọc của ô công thức đang khai (fallback tiếng Việt)."""
        doctype = (self.target_doctype or "").strip()
        child = (self.child_table or "").strip()
        target_meta = doctype
        if child:
            child_doctype = _child_doctype(doctype, child)
            if child_doctype:
                target_meta = child_doctype
        label = _field_label(target_meta, (self.fieldname or "").strip())
        return label or _("ô dữ liệu")

    def _validate_unique_combo(self):
        """Chặn trùng bộ (doctype, child_table, fieldname) — Frappe không hỗ trợ
        unique theo tổ hợp nhiều cột nên phải kiểm tay ở đây.

        Câu lỗi dùng nhãn người đọc (không phơi docname băm hay tên ô kỹ thuật)
        và chỉ rõ việc cần làm.
        """
        if not (self.target_doctype and self.fieldname):
            return

        filters = {
            "target_doctype": self.target_doctype,
            "child_table": self.child_table or "",
            "fieldname": self.fieldname,
        }
        # Bản ghi mới có thể chưa có tên (hash sinh sau validate) ⇒ chỉ thêm
        # điều kiện "khác chính nó" khi đã có tên thật.
        if self.name and not self.is_new():
            filters["name"] = ["!=", self.name]

        duplicate = frappe.db.exists("AL Formula Field", filters)
        if duplicate:
            frappe.throw(_(
                "Ô «{0}» trên «{1}» đã được đăng ký ở một dòng khác. Mở danh "
                "sách đăng ký trường công thức, lọc theo ô này để sửa hoặc "
                "xoá dòng cũ rồi lưu lại."
            ).format(
                self._formula_field_label(),
                self._container_label(),
            ), title=_("Trùng đăng ký trường công thức"))

    def _validate_fieldname_exists(self):
        """Fieldname phải là field thật, chứa được công thức, của đúng Doctype/bảng con.

        Chặn gõ tay/sửa DB để một record "hợp lệ" nhưng vô dụng (field không
        tồn tại ⇒ autocomplete không gắn ở đâu cả). Dùng CHUNG hàm với API
        `get_formula_field_options` để danh sách mời và cổng kiểm không lệch.
        """
        if not (self.target_doctype and self.fieldname):
            return
        from alumglass.api.formula_registry import _resolve_formula_field_options

        options = _resolve_formula_field_options(
            self.target_doctype, self.child_table or "")
        if self.fieldname in options:
            return
        frappe.throw(_(
            "Ô dữ liệu đã chọn không có trên «{0}» hoặc không chứa được công "
            "thức. Chọn lại ô dữ liệu từ danh sách."
        ).format(
            self._container_label(),
        ), title=_("Ô dữ liệu không hợp lệ"))

    def _validate_editor_widgets(self):
        """Chuẩn hoá metadata widget từ danh mục + chặn cấu hình thiếu giá trị."""
        from alumglass.api.formula_registry import (
            LEGACY_WIDGET_KEYS, WIDGET_CATALOG)

        for index, row in enumerate(self.get("editor_widgets") or [], start=1):
            key = (row.get("widget") or "").strip()
            if not key:
                frappe.throw(_(
                    "Dòng {0} trong bảng Tuỳ chọn khung soạn công thức chưa "
                    "gắn tuỳ chọn nào — xoá dòng đó rồi lưu lại."
                ).format(index))
            spec = WIDGET_CATALOG.get(key)
            if not spec:
                frappe.throw(_(
                    "Tuỳ chọn ở dòng {0} không còn trong danh mục hỗ trợ — "
                    "xoá dòng đó rồi thêm lại từ danh mục tuỳ chọn."
                ).format(index))
            row.widget = key
            row.widget_label = spec["widget_label"]
            row.widget_type = spec["widget_type"]
            row.description = spec["description"]
            # Dòng `language` cũ vẫn hợp lệ; giá trị trống đã có mặc định
            # ngầm nên không chặn lưu như các tuỳ chọn chữ khác.
            if row.get("enabled") and spec["widget_type"] == "Text" \
                    and key not in LEGACY_WIDGET_KEYS \
                    and not (row.get("value") or "").strip():
                frappe.throw(_(
                    "Tuỳ chọn «{0}» đang bật nhưng chưa nhập Giá trị — nhập "
                    "giá trị (ví dụ «70px») hoặc bỏ tích Bật?"
                ).format(spec["widget_label"]))
