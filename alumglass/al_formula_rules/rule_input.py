# -*- coding: utf-8 -*-
"""Chặng 3 — quy tắc tự khai "tra theo dữ liệu gì".

Thiết kế: `docs/design/tra-cuu-quy-tac-de-hieu.md` §7.

`AL Rule.input_variable` (Link → `AL Variable Library`) nói quy tắc tra theo
biến nào; `AL Rule.input_expression` (tuỳ chọn) cho phép tính dữ liệu đem tra
bằng biểu thức an toàn trên field/variable bất kỳ; `AL Rule.input_scope`
(Select ROW/GLOBAL) nói biến đó là dữ liệu theo TỪNG DÒNG hay biến TOÀN CỤC
của lượt tính. Phạm vi **suy từ metadata thư viện** (`usage`/`group_label`),
⛔ danh sách trắng hay tên field/biến cứng trong mã:

    usage = "Từng dòng" (hoặc group_label == "Row Literals")  ⇒ ROW
    còn lại                                                    ⇒ GLOBAL

Module này KHÔNG quyết định giá trị cuối cùng — nó chỉ:
  - đọc cấu hình đầu vào của 1 quy tắc (`rule_input_config`);
  - đọc toàn bộ metadata biến trong `AL Variable Library` (`variable_catalog`)
    làm nguồn duy nhất cho nhãn/phạm vi/nguồn dữ liệu/alias;
  - chuyển việc đọc field cho `value_resolver` tổng quát (metadata
    `source_doctype`/`source_field`/`source_link_field` — tra được MỌI field
    của dòng/nguồn liên kết, kể cả field tuỳ chỉnh; alias tên cũ suy từ
    `source_field`/biến cùng nguồn, ⛔ bảng alias cứng);
  - parse lời gọi `lookup_rule(...)` trong chuỗi công thức (đếm tham số, lấy
    mã literal, lấy token đơn) — dùng CHUNG cho engine, validate và patch để
    ba nơi không tự viết regex riêng rồi trôi lệch nhau.

⛔ Đổi số tiền: mọi hàm ở đây chỉ đọc/parse chuỗi và metadata.
"""

import re

import frappe

from alumglass.al_formula_rules import value_resolver as vr

ROW_SCOPE = vr.ROW_SCOPE
GLOBAL_SCOPE = vr.GLOBAL_SCOPE

#: Nhãn nhóm cũ của biến theo dòng trong `AL Variable Library` — chỉ dùng
#: tương thích dữ liệu cũ chưa có field `usage`.
ROW_LITERAL_CATEGORY = vr.ROW_LITERAL_GROUP

VARIABLE_DOCTYPE = "AL Variable Library"

#: Các cột metadata đọc từ `AL Variable Library`; đọc rộng rồi lùi dần khi
#: site chưa migrate (thiếu cột mới) — ⛔ chết form/lượt tính vì thiếu cột.
_VARIABLE_FIELDS = [
    "name", "var_name", "var_label", "group_label", "usage", "var_type",
    "source_doctype", "source_field", "source_link_field", "default_value",
    "is_active", "is_system", "is_input", "sort_order", "description",
    "link_doctype", "select_options",
]
_VARIABLE_FIELDS_OLD = [
    "name", "var_name", "var_label", "group_label", "var_type",
    "source_doctype", "source_field", "default_value", "is_active",
    "is_system", "is_input", "sort_order", "description",
]


def variable_catalog(active_only=False, scope=None):
    """Danh sách metadata biến theo `AL Variable Library` — nguồn DUY NHẤT.

    Trả list dict đã chuẩn hoá (`value_resolver.normalize_variable`) + các
    trường suy từ metadata (`scope`, `resolvable`, `computed`,
    `canonical_name`, `legacy_alias`). Dữ liệu thư viện điều khiển toàn bộ —
    ⛔ danh sách/tên biến hay tên field cứng trong mã.

    Lỗi đọc/không có bảng ⇒ `[]` (nơi gọi giữ hành vi cũ, ⛔ chết tính giá).
    """
    rows = []
    for fields in (_VARIABLE_FIELDS, _VARIABLE_FIELDS_OLD,
                   ["name", "var_name", "var_label", "group_label"]):
        try:
            rows = frappe.get_all(VARIABLE_DOCTYPE, fields=list(fields)) or []
            break
        except Exception:  # noqa: BLE001 — site chưa migrate cột mới
            rows = []
    raw = [r for r in rows if isinstance(r, dict)]
    catalog = []
    for row in raw:
        meta = vr.normalize_variable(row)
        if not meta:
            continue
        if active_only and not vr.variable_is_active(meta):
            continue
        if scope and meta.get("scope") != scope:
            continue
        catalog.append(meta)
    _enrich_catalog(catalog)
    return catalog


def _enrich_catalog(catalog):
    """Bổ sung các trường suy từ metadata (đột biến tại chỗ + trả list)."""
    for meta in catalog:
        meta["resolvable"] = _variable_resolvable(meta)
        meta["computed"] = bool(
            meta.get("scope") == ROW_SCOPE and meta.get("resolvable"))
        meta["canonical_name"] = vr.canonical_variable_name(
            meta.get("name"), catalog, meta=meta)
        meta["legacy_alias"] = bool(
            meta.get("canonical_name") != meta.get("name"))
    return catalog


def _variable_resolvable(meta):
    """Biến có phân giải được không — suy từ metadata thư viện.

    - Biến toàn cục: engine đọc được từ inputs/nguồn toàn cục/BOM ⇒ có.
    - Biến theo dòng: resolver tổng quát đọc được mọi field của dòng/nguồn
      liên kết theo `source_doctype`/`source_field`/`source_link_field`
      (kể cả field tuỳ chỉnh) ⇒ có, trừ khi biến đang TẮT.
    """
    if not vr.variable_is_active(meta):
        return False
    if meta.get("scope") == GLOBAL_SCOPE:
        return True
    if meta.get("scope") == ROW_SCOPE:
        return True
    return False


def is_row_variable_resolvable(var_name, meta=None, variables=None):
    """Biến theo dòng này có phân giải được theo metadata không.

    `meta` là bản ghi `AL Variable Library` đã chuẩn hoá (tuỳ chọn). Không có
    metadata ⇒ biến lạ không kết luận được ⇒ False (tương thích cảnh báo cũ).
    """
    name = (var_name or "").strip()
    if not name:
        return False
    info = meta if isinstance(meta, dict) and meta else None
    if info is None:
        catalog = variables if variables is not None else variable_catalog()
        info = next((m for m in catalog if m.get("name") == name), None)
        if info is None:
            return False
    info = vr.normalize_variable(info) if "scope" not in info else info
    if info.get("scope") == GLOBAL_SCOPE:
        return True
    if not vr.variable_is_active(info):
        return False
    return True


def variable_meta(var_name, variables=None):
    """Metadata 1 biến trong `AL Variable Library`; `{}` nếu thiếu.

    Trả toàn bộ metadata thư viện đã chuẩn hoá: `name`, `var_name`,
    `var_label`, `group_label`, `usage`, `var_type`, `source_doctype`,
    `source_field`, `source_link_field`, `default_value`, `is_active`,
    `scope`, `resolvable`, `computed`, `canonical_name`, `legacy_alias` …
    """
    name = (var_name or "").strip()
    if not name:
        return {}
    catalog = variables if variables is not None else variable_catalog()
    for meta in catalog:
        if meta.get("name") == name:
            return dict(meta)
    return {}


#: Biểu thức cũ `rule_input_expr` phải khớp TOÀN BỘ dạng
#: `items.<dòng>.<cột>` — dùng chung cho engine, patch và migrate.
ITEM_INPUT_EXPR_RE = re.compile(
    r"^items\.([A-Za-z_][\w-]*)\.([A-Za-z_]\w*)$")


def input_row_from_legacy_expr(expr):
    """Slug dòng nguồn trong `rule_input_expr` cũ; "" nếu rỗng/sai dạng."""
    text = str(expr or "").strip()
    if not text:
        return ""
    match = ITEM_INPUT_EXPR_RE.match(text)
    return match.group(1) if match else ""


def infer_input_row_from_slug(item_slug, candidate_slugs):
    """Suy dòng nguồn từ slug cho dữ liệu cũ thiếu `rule_input_row`.

    Hai mức ứng viên (loại trừ chính dòng đó):
      1. "khớp chặt" — slug ứng viên là hậu tố/tiền tố theo đoạn `_` của
         slug dòng (`nep_kinh_tren` ← `kinh_tren`);
      2. "khớp lá" — segment cuối (tách `_`) trùng segment cuối slug dòng
         và ứng viên không nhiều đoạn hơn dòng cần tra (`keo_tren` ←
         `kinh_tren`, ⛔ kéo `nep_kinh_tren`/`khung_ngang_tren`).

    Mỗi mức chỉ nhận khi ĐÚNG MỘT ứng viên; mức chặt thắng mức lá. Mơ hồ
    (0 hoặc ≥2 ứng viên) ⇒ "" để caller vẫn báo thiếu nguồn như cũ.
    Hàm THUẦN, không đọc DB.
    """
    target = str(item_slug or "").strip()
    if not target:
        return ""
    target_parts = target.split("_")
    target_last = target_parts[-1]
    strong, weak = set(), set()
    for raw in candidate_slugs or ():
        slug = str(raw or "").strip()
        if not slug or slug == target:
            continue
        if target.endswith("_" + slug) or target.startswith(slug + "_"):
            strong.add(slug)
            continue
        parts = slug.split("_")
        if parts[-1] == target_last and len(parts) <= len(target_parts):
            weak.add(slug)
    if strong:
        return next(iter(strong)) if len(strong) == 1 else ""
    return next(iter(weak)) if len(weak) == 1 else ""


#: Nhãn người-đọc DỰ PHÒNG khi quy tắc không có nhãn cho dữ liệu đem tra.
#: ⛔ KHÔNG bao giờ lấy tên biến kỹ thuật (`input_variable`) làm nhãn — câu
#: cảnh báo/lỗi sẽ phơi `total_thick_mm` ra người dùng.
INPUT_LABEL_FALLBACK = "dữ liệu quy tắc đọc"

#: Nhãn tự gợi ý khi quy tắc chỉ khai `input_expression` (công thức) mà để
#: trống `input_label` — câu đọc được, ⛔ phơi biểu thức/field kỹ thuật.
EXPRESSION_LABEL_FALLBACK = "Công thức dữ liệu đem tra"


def _meta_fieldnames(doctype):
    """Tên field của 1 DocType theo metadata (chưa có/lỗi ⇒ rỗng)."""
    try:
        meta = frappe.get_meta(doctype)
    except Exception:  # noqa: BLE001 — chỉ để suy phạm vi, lỗi ⛔ chặn lưu
        return set()
    fields = None
    getter = getattr(meta, "get", None)
    if callable(getter):
        try:
            fields = getter("fields")
        except Exception:  # noqa: BLE001
            fields = None
    if fields is None:
        fields = getattr(meta, "fields", None)
    out = set()
    for field in fields or []:
        name = field.get("fieldname") if isinstance(field, dict) else getattr(
            field, "fieldname", None)
        if name:
            out.add(str(name))
    return out


def infer_input_scope(expression, variables=None):
    """Suy phạm vi ROW/GLOBAL của `input_expression` từ metadata.

    Công thức chỉ khai mà không có biến `input_variable` vẫn phải biết có cần
    dòng nguồn hay không (UX1: ⛔ tự khoá GLOBAL/ẩn ô "Lấy dữ liệu từ dòng"
    khi công thức đọc field của dòng). Quy tắc:
      - có `items.` / `row.` ⇒ ROW;
      - chạm tên field của `AL Bom Item` (metadata) hoặc biến theo dòng trong
        Thư viện biến ⇒ ROW;
      - chĩ chạm biến toàn cục (hoặc không đọc được tên nào) ⇒ GLOBAL.
    """
    text = str(expression or "").strip()
    if not text:
        return ""
    if re.search(r"\b(?:items|row)\s*\.", text):
        return ROW_SCOPE
    catalog = variables if variables is not None else variable_catalog()
    row_names, global_names = set(), set()
    for raw in catalog or []:
        meta = raw if isinstance(raw, dict) and "scope" in raw else vr.normalize_variable(raw)
        if not meta:
            continue
        names = {
            str(meta.get(key) or "").strip()
            for key in ("name", "var_name", "source_field")
            if str(meta.get(key) or "").strip()
        }
        if meta.get("scope") == ROW_SCOPE:
            row_names.update(names)
        else:
            global_names.update(names)
    row_fields = _meta_fieldnames("AL Bom Item")
    cleaned = _FORMULA_STRING_RE.sub(" ", text)
    identifiers = [m.group(1) for m in _FORMULA_IDENT_RE.finditer(cleaned)]
    if not identifiers:
        return GLOBAL_SCOPE
    if any(name in row_names or name in row_fields for name in identifiers):
        return ROW_SCOPE
    if any(name in global_names for name in identifiers):
        return GLOBAL_SCOPE
    # Tên lạ (vd field tuỳ chỉnh chưa nạp metadata) ⇒ mặc định GLOBAL như cũ,
    # ⛔ đoán bừa cần dòng.
    return GLOBAL_SCOPE


def suggest_input_label(expression, variable="", meta=None, variables=None):
    """Nhãn đọc được tự gợi ý khi `input_label` đang trống.

    - Có biến: `var_label` của biến (thiếu ⇒ câu chung `INPUT_LABEL_FALLBACK`);
    - Chỉ có công thức: thử tên biến/field đơn trong thư viện biến; không
      khớp ⇒ `EXPRESSION_LABEL_FALLBACK`.
    """
    var = str(variable or "").strip()
    text = str(expression or "").strip()
    if text:
        if _SIMPLE_VARIABLE_RE.match(text):
            catalog = variables if variables is not None else variable_catalog()
            for raw in catalog or []:
                info = raw if isinstance(raw, dict) and "scope" in raw else vr.normalize_variable(raw)
                if not info:
                    continue
                if text in (info.get("name"), info.get("source_field")):
                    label = str(info.get("var_label") or "").strip()
                    if label:
                        return label
        return EXPRESSION_LABEL_FALLBACK
    if var:
        info = meta if isinstance(meta, dict) else variable_meta(var, variables)
        label = str((info or {}).get("var_label") or "").strip()
        return readable_input_label(label, var)
    return ""


#: Chuỗi literal trong công thức (`'MÃ'`, `"MÃ"`) — phải bỏ trước khi dò tên,
#: nếu không `lookup_rule('RULE-BANLE-QTY')` bị coi là dùng biến `BANLE`.
_FORMULA_STRING_RE = re.compile(r"'[^'\n]*'|\"[^\"\n]*\"")
#: Token tên biến: KHÔNG dính sau dấu chấm (`items.kinh.unit_price` — sau khi
#: tách, `unit_price` có dấu chấm trước) và KHÔNG phải lời gọi hàm (`roundup(`).
_FORMULA_IDENT_RE = re.compile(r"(?<![\w.])([A-Za-z_]\w*)(?!\s*\()")


def find_bare_row_variables(formula, row_variables):
    """Tên biến THEO DÒNG đang dùng TRẦN trong công thức.

    B4/B6 chỉ có biến theo dòng ở dạng `items.<dòng>.<cột>` (engine normalize
    thành `<dòng>__<cột>`). Viết trần `unit_price` qua được validator (tên
    nằm trong `known_names` của cross-row) nhưng lúc chạy **không có** trong
    `inputs` ⇒ **ra 0 âm thầm**. Hàm này tìm đúng các ca đó để cảnh báo.

    `row_variables` nhận dict `{tên: nhãn}` hoặc iterable tên.
    Trả list tên theo thứ tự xuất hiện, không trùng. Hàm THUẦN.
    """
    if isinstance(row_variables, dict):
        names = {str(k).strip() for k in row_variables if str(k).strip()}
    else:
        names = {str(n).strip() for n in (row_variables or ()) if str(n).strip()}
    if not names:
        return []

    expr = _FORMULA_STRING_RE.sub(" ", formula or "")
    found = []
    for match in _FORMULA_IDENT_RE.finditer(expr):
        name = match.group(1)
        if name in names and name not in found:
            found.append(name)
    return found


def readable_input_label(label, var_name=""):
    """Nhãn người-đọc của DỮ LIỆU QUY TẮC ĐEM TRA — một bản dùng CHUNG.

    `label` rỗng, HOẶC trùng đúng tên biến (bỏ khoảng trắng hai đầu, ⛔ phân
    biệt hoa/thường — dữ liệu cũ từng điền tay tên biến vào ô nhãn) ⇒
    `INPUT_LABEL_FALLBACK`; ngược lại giữ nguyên `label`.

    Đặt ở tầng THẤP này (module ⛔ import `rule_engine`/engine) để controller,
    `rule_engine` và `bom_orchestrator` dùng chung một bản — chép hằng ở
    nhiều nơi là bắt đầu trôi lệch (bài học gộp rule 2026-11-23).
    """
    text = str(label or "").strip()
    var = str(var_name or "").strip()
    if not text or (var and text.casefold() == var.casefold()):
        return INPUT_LABEL_FALLBACK
    return text

#: `lookup_rule(` — `\b` đầu để `mylookup_rule(` / `lookup_rule2(` không khớp.
_LOOKUP_START_RE = re.compile(r"\blookup_rule\s*\(")

#: Token BIẾN đơn (không phải số, không phải biểu thức).
_SIMPLE_VARIABLE_RE = re.compile(r"^[A-Za-z_]\w*$")


# ── Metadata biến trong `AL Variable Library` ───────────────────────
def canonical_variable_name(var_name, variables=None):
    """Tên chuẩn của biến — suy từ metadata thư viện (⛔ bảng alias cứng)."""
    if variables is None:
        variables = variable_catalog()
    return vr.canonical_variable_name(var_name, variables)


def is_legacy_variable_alias(var_name, variables=None):
    """True nếu tên là tên cũ của biến khác (suy từ metadata thư viện)."""
    if variables is None:
        variables = variable_catalog()
    return vr.is_legacy_variable_alias(var_name, variables)


def scope_of_variable(var_name, meta=None):
    """Phạm vi biến (`ROW`/`GLOBAL`) theo metadata thư viện."""
    info = meta if isinstance(meta, dict) and meta else variable_meta(var_name)
    if not info:
        return GLOBAL_SCOPE
    return vr.variable_scope(info)


def _rule_get(rule, key):
    """Đọc 1 field từ Document/`_dict`/dict mà ⛔ giả định kiểu cụ thể."""
    if rule is None:
        return ""
    getter = getattr(rule, "get", None)
    if callable(getter):
        try:
            value = getter(key)
        except Exception:  # noqa: BLE001 — object lạ chỉ để đọc
            value = None
    else:
        value = getattr(rule, key, None)
    return "" if value is None else str(value).strip()


def rule_input_config(rule):
    """Cấu hình đầu vào của quy tắc — `{}` khi chưa khai gì.

    Trả `{input_variable, input_expression, input_scope, input_label}`:
      - `input_variable`: biến trong `AL Variable Library` (đường cũ);
      - `input_expression`: biểu thức/field path an toàn (tuỳ chọn, nếu có thì
        engine đánh giá trên ngữ cảnh dòng/BOM);
      - `input_scope` lấy đúng giá trị đã lưu; chỉ suy lại từ metadata biến
        khi trống;
      - `input_label` rỗng ⇒ `var_label` của biến; trùng tên biến ⇒ câu chung
        `INPUT_LABEL_FALLBACK` — ⛔ trả tên biến kỹ thuật.
    """
    var = _rule_get(rule, "input_variable")
    expression = _rule_get(rule, "input_expression")
    if not var and not expression:
        return {}
    scope = _rule_get(rule, "input_scope").upper()
    meta = variable_meta(var) if var else {}
    if scope not in (ROW_SCOPE, GLOBAL_SCOPE):
        if var:
            scope = vr.variable_scope(meta) if meta else GLOBAL_SCOPE
        elif expression:
            scope = infer_input_scope(expression) or GLOBAL_SCOPE
        else:
            scope = GLOBAL_SCOPE
    elif expression and not var and scope == GLOBAL_SCOPE:
        # Quy tắc chỉ khai công thức mà đang để GLOBAL (dữ liệu cũ tự suy
        # GLOBAL): công thức đọc field dòng ⇒ nâng lên ROW để giao diện còn
        # hỏi dòng nguồn (UX1: ⛔ ẩn ô "Lấy dữ liệu từ dòng").
        if infer_input_scope(expression) == ROW_SCOPE:
            scope = ROW_SCOPE
    label = _rule_get(rule, "input_label")
    if not label:
        label = suggest_input_label(expression, var, meta=meta)
    return {
        "input_variable": var,
        "input_expression": expression,
        "input_scope": scope,
        "input_label": readable_input_label(label, var),
    }


def read_row_value(mapping, field, meta=None, variables=None):
    """Đọc `field` từ dict dữ liệu 1 dòng → `(value, found)` theo metadata.

    `found` phân biệt "không có đầu vào" với "giá trị 0 hợp lệ". Alias tên
    cũ/tên chuẩn được suy từ metadata (cùng `source_doctype`+`source_field`),
    ⛔ bảng alias cứng.
    """
    if variables is None:
        variables = variable_catalog()
    return vr.read_row_value(mapping, field, meta=meta, variables=variables)


# ── Parse lời gọi `lookup_rule(...)` trong chuỗi công thức ──────────
def _skip_string(text, index):
    """Vị trí ngay SAU chuỗi bắt đầu tại `index`; -1 khi chuỗi không đóng."""
    quote = text[index]
    index += 1
    while index < len(text):
        char = text[index]
        if char == "\\":
            index += 2
            continue
        if char == quote:
            return index + 1
        index += 1
    return -1


def _find_close_paren(text, start):
    """Vị trí `)` đóng lời gọi (đếm độ sâu, bỏ qua chuỗi); None nếu thiếu."""
    depth = 1
    index = start
    while index < len(text):
        char = text[index]
        if char in "'\"":
            index = _skip_string(text, index)
            if index < 0:
                return None
            continue
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
            if depth == 0:
                return index
        index += 1
    return None


def _split_args(text):
    """Tách tham số theo dấu phẩy MỨC 0 (bỏ qua chuỗi + ngoặc lồng)."""
    args = []
    buffer = []
    depth = 0
    index = 0
    while index < len(text):
        char = text[index]
        if char in "'\"":
            end = _skip_string(text, index)
            if end < 0:
                buffer.append(text[index:])
                index = len(text)
                continue
            buffer.append(text[index:end])
            index = end
            continue
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
        if char == "," and depth == 0:
            args.append("".join(buffer).strip())
            buffer = []
            index += 1
            continue
        buffer.append(char)
        index += 1
    tail = "".join(buffer).strip()
    if tail or args:
        args.append(tail)
    return args


def _literal_code(token):
    """Mã quy tắc LITERAL (`'MÃ'` / `"MÃ"`); None khi là biểu thức/nối chuỗi."""
    token = (token or "").strip()
    if len(token) >= 2 and token[0] in "'\"" and token[-1] == token[0]:
        inner = token[1:-1]
        if token[0] not in inner:
            return inner
    return None


def parse_lookup_rule_calls(expr):
    """Mọi lời gọi `lookup_rule(...)` trong `expr`.

    Trả list `[{code: str|None, args: [str, ...]}, ...]` theo thứ tự xuất
    hiện. `code is None` nghĩa là tham số đầu KHÔNG phải mã literal (biến,
    nối chuỗi, biểu thức) — nơi gọi tự bỏ qua. Lời gọi lồng nhau được tách
    đúng nhờ đếm độ sâu ngoặc, nên `roundup(lookup_rule('A', x), 0)` vẫn
    thấy đúng 1 lời gọi.
    """
    text = expr or ""
    calls = []
    position = 0
    while position < len(text):
        match = _LOOKUP_START_RE.search(text, position)
        if not match:
            break
        start = match.end()
        close = _find_close_paren(text, start)
        if close is None:
            break
        args = _split_args(text[start:close])
        calls.append({
            "code": _literal_code(args[0]) if args else None,
            "args": args,
        })
        position = close + 1
    return calls


def lookup_rule_arities(expr):
    """`{mã: {số_tham_số, ...}}` cho các lời gọi có mã LITERAL."""
    arities = {}
    for call in parse_lookup_rule_calls(expr):
        code = call.get("code")
        if not code:
            continue
        arities.setdefault(code, set()).add(len(call.get("args") or []))
    return arities


def one_arg_rule_codes(expr):
    """Tập mã quy tắc được gọi với ĐÚNG MỘT tham số trong `expr`."""
    return {code for code, counts in lookup_rule_arities(expr).items()
            if 1 in counts}


def simple_variable_arg(args):
    """Tham số thứ 2 khi nó là TOKEN BIẾN đơn; None khi số/biểu thức/thiếu.

    Dùng cho patch suy `input_variable`: chỉ nhận `lookup_rule('MÃ', H_mm)`.
    """
    if not args or len(args) != 2:
        return None
    token = (args[1] or "").strip()
    return token if _SIMPLE_VARIABLE_RE.match(token) else None
