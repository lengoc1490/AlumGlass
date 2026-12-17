import frappe
from frappe.model.document import Document

from alumglass.al_bom_engine.doctype.al_bom_item.al_bom_item import (
    ENGINE_SYNTHETIC_FIELDS)
from alumglass.al_bom_engine.formula_validate import (
    build_known_names, check_formula_fields, load_rule_meta, lookup_rule_codes,
    row_reference_label, validate_lookup_rule_codes)

# V6 P10: field công thức trên AL Accessory Item — trước bản vá này KHÔNG
# có autocomplete lẫn validate (doctype + child đều "pass" trơn).
ACCESSORY_FORMULA_FIELDS = ("qty_formula",)

# Fallback CUỐI khi không đọc được meta/helper (hiếm: site chưa migrate) —
# đúng các field engine nạp cho dòng phụ kiện ở b3_build_formulas. ⛔ Chỉ là
# lưới an toàn: nguồn chính là meta của `AL Accessory Item`.
# 3 synthetic `unit_qty/total_qty/line_total` KHÔNG phải field của meta (engine
# tự tạo) nên phải có mặt ở đây, xem _cross_row_fields().
_FALLBACK_CROSS_ROW_FIELDS = ("qty", "unit_price", "calc_pattern",
                              "qty_formula")


def _row_get(row, key, default=""):
    """Đọc field của dòng/tài liệu (dict hoặc object) — None coi như rỗng."""
    if row is None:
        return default
    getter = getattr(row, "get", None)
    value = getter(key, default) if callable(getter) else getattr(row, key, default)
    return default if value is None else value


def _text(value):
    return str(value if value is not None else "").strip()


def _select_options_of(var_doc):
    """Danh sách giá trị lựa chọn của biến Select, giữ đúng thứ tự khai.

    Ưu tiên bảng con `select_option_rows` (nguồn thật sau v28_16); fallback
    `select_options` text đã được controller Thư viện biến đồng bộ.
    """
    rows = _row_get(var_doc, "select_option_rows", []) or []
    if rows:
        indexed = []
        for position, row in enumerate(rows):
            value = _text(_row_get(row, "option_value"))
            if not value:
                continue
            try:
                sort_order = int(_row_get(row, "sort_order", 0) or 0)
            except (TypeError, ValueError):
                sort_order = 0
            indexed.append((sort_order, position, value))
        indexed.sort(key=lambda item: (item[0], item[1]))
        if indexed:
            return [item[2] for item in indexed]
    raw = str(_row_get(var_doc, "select_options", "") or "")
    return [line.strip() for line in raw.splitlines() if line.strip()]


def _library_variable(name):
    """Đọc `AL Variable Library` theo tên; thiếu/lỗi đọc ⇒ None."""
    name = _text(name)
    if not name:
        return None
    try:
        return frappe.get_cached_doc("AL Variable Library", name)
    except Exception:
        return None


def _variable_set_variables(variable_set_name):
    """Tập tên biến trong `AL Variable Set`; không đọc được ⇒ None."""
    name = _text(variable_set_name)
    if not name:
        return set()
    try:
        doc = frappe.get_cached_doc("AL Variable Set", name)
    except Exception:
        return None
    out = set()
    for item in (_row_get(doc, "items", []) or []):
        var_name = _text(_row_get(item, "variable")) or _text(
            _row_get(item, "var_name"))
        if var_name:
            out.add(var_name)
    return out


def _variable_set_display_name(variable_set_name):
    """Nhãn người-đọc-được của `AL Variable Set`; không đọc được ⇒ ""."""
    name = _text(variable_set_name)
    if not name:
        return ""
    try:
        doc = frappe.get_cached_doc("AL Variable Set", name)
    except Exception:
        return ""
    return _text(_row_get(doc, "set_name"))


def _with_synthetic(fields):
    """Hợp `fields` với `ENGINE_SYNTHETIC_FIELDS`, giữ thứ tự, bỏ trùng."""
    out = list(fields)
    for name in ENGINE_SYNTHETIC_FIELDS:
        if name not in out:
            out.append(name)
    return tuple(out)


def _cross_row_fields():
    """Field có thể tham chiếu chéo dòng `items.<slug>.<field>` cho phụ kiện.

    Lấy từ META của `AL Accessory Item` (không hardcode danh sách) — nguồn
    chính — rồi HỢP với `ENGINE_SYNTHETIC_FIELDS` (`unit_qty`, `total_qty`,
    `line_total`). Engine B3 (`bom_orchestrator.b3_build_formulas`) LUÔN tạo 3
    khoá `{slug}__{field}` synthetic này cho MỌI dòng — kể cả dòng phụ kiện
    (`_load_accessories` append vào `bom_items`) — nên chúng KHÔNG bao giờ có
    trong meta mà vẫn là biến hợp lệ lúc runtime. Thiếu chúng ở đây = công
    thức `items.<slug>.total_qty` chạy đúng vẫn bị chặn oan "Biến không khai
    báo" (đúng ca seed profile `P_ACCESSORY_DEFAULT` gợi ý `total_qty`/
    `line_total`).

    Danh sách theo meta là PERMISSIVE có chủ đích: field không được engine nạp
    chỉ cho ra 0 lúc chạy, còn validate thì không chặn oan người dùng.
    ⚠ Superset này CHỈ nới `known_names` cho validate — nó ⛔ KHÔNG làm field
    lạ có giá trị lúc runtime (field không được engine inject vẫn ra 0).
    """
    try:
        from alumglass.variable_sources.context import get_scalar_fieldnames
        names = tuple(get_scalar_fieldnames("AL Accessory Item") or ())
        if names:
            return _with_synthetic(names)
    except Exception:
        pass
    return _with_synthetic(_FALLBACK_CROSS_ROW_FIELDS)


class ALAccessorySet(Document):
    """AL Accessory Set — bộ phụ kiện (tay nắm, khóa, bản lề...) nạp vào BOM
    dưới cost_bucket VL_PK mặc định (override được per-item, xem
    bom_orchestrator._load_accessories())."""

    def validate(self):
        self._validate_item_formulas()
        # §12.6: kiểm cột Nhóm lựa chọn / Lựa chọn (chặn dữ liệu sai) + cảnh
        # báo (KHÔNG throw) cấu hình lựa chọn thiếu/sót.
        self._validate_selection_columns()
        self._warn_selection_configuration()
        # Cảnh báo (KHÔNG throw) mã quy tắc literal trong `qty_formula` —
        # cùng mức với cảnh báo Rule Input của AL BOM.
        self._warn_lookup_rule_codes()

    def _validate_selection_columns(self):
        """Chặn dữ liệu sai ở 2 cột lựa chọn phụ kiện (§12.6).

        - Hai cột phải cùng trống hoặc cùng điền;
        - Nhóm lựa chọn phải là biến tồn tại và kiểu Danh sách chọn;
        - Giá trị Lựa chọn phải nằm trong danh sách lựa chọn của biến.
        """
        if not self.items:
            return
        errors = []
        cache = {}
        for item in self.items:
            group = _text(_row_get(item, "selection_group"))
            value = _text(_row_get(item, "selection_value"))
            if not group and not value:
                continue
            label = row_reference_label(item)
            if bool(group) != bool(value):
                missing = "Nhóm lựa chọn" if not group else "Lựa chọn"
                errors.append(
                    "%s: thiếu «%s» — hai ô «Nhóm lựa chọn» và «Lựa chọn» "
                    "phải cùng trống hoặc cùng điền." % (label, missing))
                continue
            if group not in cache:
                cache[group] = _library_variable(group)
            var_doc = cache.get(group)
            if not var_doc:
                errors.append(
                    "%s: biến ở ô «Nhóm lựa chọn» không còn trong Thư viện "
                    "biến — mở bộ phụ kiện chọn lại biến." % label)
                continue
            var_type = _text(_row_get(var_doc, "var_type"))
            var_label = _text(_row_get(var_doc, "var_label"))
            if var_type != "Select":
                who = ("biến «%s»" % var_label) if var_label else (
                    "biến ở ô «Nhóm lựa chọn»")
                errors.append(
                    "%s: %s không phải kiểu Danh sách chọn nên không dùng "
                    "làm nhóm lựa chọn được." % (label, who))
                continue
            options = _select_options_of(var_doc)
            if value not in options:
                who = ("biến «%s»" % var_label) if var_label else (
                    "biến ở ô «Nhóm lựa chọn»")
                errors.append(
                    "%s: giá trị «%s» không nằm trong danh sách lựa chọn của "
                    "%s." % (label, value, who))
        if errors:
            frappe.throw("Lựa chọn phụ kiện không hợp lệ:\n" + "\n".join(errors))

    def _warn_selection_configuration(self):
        """Cảnh báo (KHÔNG throw) cấu hình lựa chọn phụ kiện còn thiếu.

        Gom MỘT `frappe.msgprint` cho cả lần lưu (giống `_warn_lookup_rule_codes`):
        giá trị lựa chọn của biến chưa có dòng nào, bộ/bộ BOM chưa gắn bộ
        biến hoặc thiếu biến lựa chọn, và mã dòng bị trùng trong bộ.
        """
        if not self.items:
            return
        warnings = []
        used_values = {}
        var_cache = {}
        for item in self.items:
            group = _text(_row_get(item, "selection_group"))
            if not group:
                continue
            value = _text(_row_get(item, "selection_value"))
            used_values.setdefault(group, set())
            if value:
                used_values[group].add(value)

        for group, present_values in used_values.items():
            if group not in var_cache:
                var_cache[group] = _library_variable(group)
            var_doc = var_cache.get(group)
            if not var_doc:
                continue
            var_label = _text(_row_get(var_doc, "var_label"))
            who = ("biến «%s»" % var_label) if var_label else (
                "biến ở ô «Nhóm lựa chọn»")
            options = _select_options_of(var_doc)
            if not options:
                who_sentence = who[:1].upper() + who[1:]
                warnings.append(
                    "%s chưa khai lựa chọn nào — mở Thư viện biến thêm "
                    "Lựa chọn rồi lưu lại bộ." % who_sentence)
            for option in options:
                if option not in present_values:
                    warnings.append(
                        "Biến «%s» có lựa chọn «%s» nhưng bộ chưa có dòng nào "
                        "— thêm dòng cho lựa chọn này hoặc bỏ lựa chọn khỏi "
                        "biến." % (var_label or "ở ô «Nhóm lựa chọn»", option))

        if used_values:
            group_labels = []
            for group in used_values:
                if group not in var_cache:
                    var_cache[group] = _library_variable(group)
                var_doc = var_cache.get(group)
                if not var_doc:
                    group_label = "biến không còn trong Thư viện biến"
                else:
                    group_label = (_text(_row_get(var_doc, "var_label"))
                                   or "biến chưa đặt nhãn")
                if group_label not in group_labels:
                    group_labels.append(group_label)
            if not _text(_row_get(self, "variable_set")):
                warnings.append(
                    "Bộ phụ kiện đang dùng biến lựa chọn (%s) nhưng chưa gắn "
                    "«Bộ biến» — hộp thoại báo giá sẽ không hiện ô chọn. "
                    "Mở bộ phụ kiện chọn «Bộ biến»."
                    % ", ".join(group_labels))
            if self.name:
                try:
                    bom_sets = frappe.get_all(
                        "AL BOM",
                        filters={"default_accessory_set": self.name},
                        fields=["name", "bom_code", "bom_name", "variable_set"],
                    ) or []
                except Exception:
                    bom_sets = []
                for bs in bom_sets:
                    bs_label = (_text(_row_get(bs, "bom_name"))
                                or "bộ BOM này")
                    bs_vs = _text(_row_get(bs, "variable_set"))
                    if not bs_vs:
                        warnings.append(
                            "Bộ BOM «%s» đang gắn bộ phụ kiện này nhưng chưa "
                            "chọn «Bộ biến» — hộp thoại báo giá sẽ không hiện "
                            "ô chọn «%s». Mở Bộ BOM «%s» chọn «Bộ biến» có "
                            "biến này." % (bs_label, "», «".join(group_labels),
                                           bs_label))
                        continue
                    vs_vars = _variable_set_variables(bs_vs)
                    vs_label = _variable_set_display_name(bs_vs)
                    if vs_vars is None:
                        warnings.append(
                            "Không đọc được «Bộ biến» của bộ BOM «%s» nên chưa "
                            "kiểm được biến lựa chọn — mở Bộ BOM «%s» kiểm "
                            "tra lại «Bộ biến»." % (bs_label, bs_label))
                        continue
                    missing = []
                    for group in used_values:
                        if group in vs_vars:
                            continue
                        var_doc = var_cache.get(group)
                        if var_doc:
                            var_label = _text(_row_get(var_doc, "var_label"))
                            missing.append(var_label or "biến chưa đặt nhãn")
                        else:
                            missing.append("biến không còn trong Thư viện biến")
                    if missing:
                        vs_part = (" «%s»" % vs_label) if vs_label else ""
                        warnings.append(
                            "Bộ BOM «%s» dùng «Bộ biến»%s nhưng thiếu biến "
                            "lựa chọn: %s — Mở Bộ BOM «%s» chọn «Bộ biến» có "
                            "biến này (hộp thoại báo giá sẽ không hiện ô "
                            "chọn)." % (bs_label, vs_part, ", ".join(missing),
                                        bs_label))

        seen_slugs = {}
        for item in self.items:
            slug = _text(_row_get(item, "slug"))
            if not slug:
                continue
            seen_slugs.setdefault(slug, []).append(row_reference_label(item))
        for slug, labels in seen_slugs.items():
            if len(labels) > 1:
                warnings.append(
                    "Mã dòng «%s» bị trùng trong bộ (%s) — mỗi dòng cần một "
                    "mã riêng." % (slug, ", ".join(labels)))

        if warnings:
            frappe.msgprint(
                "Cấu hình lựa chọn phụ kiện cần kiểm tra:\n"
                + "\n".join(warnings),
                title="Bộ phụ kiện — Cảnh báo lựa chọn phụ kiện",
                indicator="orange",
            )

    def _validate_item_formulas(self):
        if not self.items:
            return
        # AL Accessory Set KHÔNG có variable_set riêng — dùng đúng cùng
        # nguồn biến toàn cục (Cost Bucket/System Var/Formula Global Var)
        # như mọi doctype khác qua get_formula_context.
        # v28_14: profile mới (P_ACCESSORY_DEFAULT) có `cross_row` +
        # `slug_reference` cho bảng items ⇒ autocomplete gợi ý
        # `items.<slug>.<field>`. Validate PHẢI chấp nhận cùng cú pháp, nếu
        # không người dùng thấy gợi ý nhưng bị chặn khi lưu. Engine B3 thật
        # sự dựng `{slug}__qty` (từ qty_formula) + `items` dict cho MỌI dòng
        # trong bom_items (kể cả phụ kiện) ⇒ cross-row chạy được.
        slugs = [i.slug for i in self.items if i.slug]
        known_names = build_known_names(
            "AL Accessory Set", self.name,
            cross_row_slugs=slugs, cross_row_fields=_cross_row_fields(),
        )
        all_errors = []
        for item in self.items:
            errs = check_formula_fields(
                item, ACCESSORY_FORMULA_FIELDS, known_names,
                allow_cross_row=True,
                field_labels={"qty_formula": "Công thức số lượng"})
            if errs:
                all_errors.append(row_reference_label(item) + ": " + "; ".join(errs))
        if all_errors:
            frappe.throw("Công thức không hợp lệ:\n" + "\n".join(all_errors))

    def _warn_lookup_rule_codes(self):
        """Cảnh báo (KHÔNG throw) mã quy tắc literal trong `qty_formula`.

        Gõ mã bằng trí nhớ mà mã sai / quy tắc tắt / quy tắc trả mã vật tư
        dùng trong công thức số ⇒ lúc tính giá chỉ ra 0 âm thầm. Một
        `frappe.msgprint` cho cả lần lưu (metadata đọc 1 query).
        """
        if not self.items:
            return
        pairs = [(item, item.get("qty_formula") or "") for item in self.items]
        codes = []
        for _item, expr in pairs:
            codes.extend(lookup_rule_codes(expr))
        rule_meta = load_rule_meta(codes)
        if rule_meta is None:
            # Không đọc được bảng quy tắc ⇒ ⛔ cảnh báo "mã không tồn tại" oan.
            return
        warnings = []
        for item, expr in pairs:
            errs = validate_lookup_rule_codes(expr, "NUMBER", rule_meta=rule_meta)
            if errs:
                warnings.append(
                    row_reference_label(item) + ": " + "; ".join(errs))
        if warnings:
            frappe.msgprint(
                "Mã quy tắc trong công thức số lượng cần kiểm tra:\n"
                + "\n".join(warnings),
                title="AL Accessory Set — Cảnh báo mã quy tắc",
                indicator="orange",
            )
