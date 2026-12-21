# -*- coding: utf-8 -*-
"""Bộ máy DÙNG CHUNG cho rule có dải ngưỡng.

`AL Rule` gộp cả hai loại kết quả (NUMBER trả `result_value`, ITEM trả
`result_item`) về một DocType. Trước đây hai doctype rule song song mỗi bên
tự chép: sort theo `from_value`, kiểm chồng lấp, cảnh báo khe hở, resolve
biên nửa mở + lưới tương thích dữ liệu cũ. Chép đôi ⇒ hai bên trôi khỏi nhau
(từng có chuyện một bên CẤM chạm biên còn bên kia CHO PHÉP). Hai DocType cũ
đã bị xoá (2026-11-23), phần dùng chung ở đây là nơi duy nhất.

Quy ước chung (F9):
  - Dải biên NỬA MỞ ``[from, to)``. Hai dải chạm biên là HỢP LỆ và luôn xác
    định: dải TRÊN thắng (``[0,10)`` + ``[10,20)`` với input 10 ⇒ dải sau).
  - ``to`` ĐỂ TRỐNG = dải MỞ phía trên ``[from, +∞)`` (nhãn form "Đến (bỏ
    trống = trở lên)"). Chỉ dải CUỐI được mở; dải mở ở giữa bị validate chặn.
  - Dòng xếp theo ``from_value`` — ⛔ KHÔNG theo thứ tự lưu.
  - Lưới tương thích DỮ LIỆU CŨ: nếu nửa mở không khớp dòng nào, thử lại
    đúng tại biên trên ĐÓNG. Rule cũ khai ``[0,10]`` + ``[10.1,20]`` cần
    input 10 vẫn khớp (nếu không, NV_LD về 0 ⇒ sai giá âm thầm). Đây là
    chịu-lỗi cho dữ liệu cũ, ⛔ phải quy ước thứ hai.

Module này CHỈ đọc dữ liệu dòng (không tự lưu/xoá gì). `frappe.throw` dùng để
chặn lúc Lưu DocType; `frappe.msgprint` để cảnh báo khe hở (⛔ throw — dữ liệu
cũ đang chạy được).
"""

import math
import re
from datetime import date, datetime

import frappe

from alumglass.al_formula_rules import rule_input
from alumglass.al_formula_rules import value_resolver as vr
from alumglass.al_formula_rules.rule_input import (
    INPUT_LABEL_FALLBACK,  # noqa: F401 — re-export cho nơi dùng cũ
    readable_input_label,
)

#: Nhãn người-đọc của cột kết quả trên từng loại rule.
RESULT_LABELS = {
    "result_value": "Giá trị kết quả",
    "result_item": "Mã vật tư",
}

# ══════════════════════════════════════════════════════════════════
# Nhãn người-đọc cho các ENUM của `AL Rule`
# ══════════════════════════════════════════════════════════════════
# Giá trị LƯU trong DB vẫn là enum (CONSTANT/THRESHOLD/LOOKUP,
# NUMBER/ITEM) — các bảng dưới đây CHỈ dùng để dựng câu cho người dùng.
# ⛔ Phơi enum ra thông báo/lỗi: người dùng thấy "quy tắc THRESHOLD cần
# ít nhất 1 dòng" là mã kỹ thuật lọt ra ngoài.
# Đặt ở ĐÂY (không chép sang `al_rule.py`) để controller và engine dùng
# CHUNG một bản — hai bản sẽ trôi khỏi nhau (bài học gộp rule 2026-11-23).

#: Loại quy tắc → nhãn nghiệp vụ.
RULE_TYPE_LABELS = {
    "CONSTANT": "Hằng số",
    "THRESHOLD": "Tra theo dải",
    "LOOKUP": "Tra theo bảng",
}

#: Loại kết quả → nhãn nghiệp vụ.
RESULT_TYPE_LABELS = {
    "NUMBER": "Số",
    "ITEM": "Mã vật tư",
}

#: Nhãn thay thế khi quy tắc KHÔNG có nhãn người-đọc cho dữ liệu đem tra.
#: MỘT BẢN duy nhất ở `rule_input` (import ở đầu tệp) — ⛔ định nghĩa lại
#: ở đây để hai bản không trôi khỏi nhau.


def rule_type_label(value):
    """Nhãn người-đọc của `rule_type`; giá trị lạ ⇒ "chưa xác định"."""
    return RULE_TYPE_LABELS.get(value, "chưa xác định")


def result_type_label(value):
    """Nhãn người-đọc của `result_type`; giá trị lạ ⇒ "chưa xác định"."""
    return RESULT_TYPE_LABELS.get(value, "chưa xác định")


def rule_input_label(rule):
    """Nhãn người-đọc cho DỮ LIỆU QUY TẮC ĐEM TRA.

    Uỷ quyền cho `rule_input.readable_input_label` (một bản dùng chung):
      - `input_label` có giá trị đọc được ⇒ dùng nguyên văn;
      - rỗng, HOẶC trùng đúng `input_variable` (dữ liệu cũ điền tay / nhãn
        chưa đặt nên hệ thống từng lấy tên biến) ⇒ câu chung
        "dữ liệu quy tắc đọc" — ⛔ phơi tên biến ra người dùng.
    """
    return readable_input_label(
        _get(rule, "input_label"), _get(rule, "input_variable"))


# ── Truy cập dòng: chịu được cả Document thật, frappe._dict và dict thường ──
def _get(row, field, default=None):
    """Đọc 1 field của dòng — dùng được cho Document, `_dict` và `dict`."""
    if isinstance(row, dict):
        return row.get(field, default)
    getter = getattr(row, "get", None)
    if callable(getter):
        try:
            return getter(field, default)
        except TypeError:  # object có .get() nhưng không nhận default
            value = getter(field)
            return default if value is None else value
    return getattr(row, field, default)


def _is_missing(value):
    """Rỗng thật sự. Lưu ý 0 / 0.0 là GIÁ TRỊ HỢP LỆ cho `result_value`."""
    return value is None or value == ""


def _num(value, default=0.0):
    """Ép số an toàn — dữ liệu form có thể là chuỗi."""
    if value is None or value == "":
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _fmt(value):
    """Hiển thị số gọn cho câu lỗi (10.0 → '10')."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return str(value)
    if number == int(number):
        return str(int(number))
    return repr(number)


#: Bản CÔNG KHAI của `_get`/`_num` cho controller/API (`ALRule.preview`).
#: Cùng một cách đọc dòng — ⛔ chép lại accessor ở nơi khác rồi trôi khỏi nhau.
def row_field(row, field, default=None):
    """Đọc 1 field của dòng: nhận Document, `frappe._dict` và dict thường."""
    return _get(row, field, default)


def as_number(value, default=0.0):
    """Ép số an toàn cho field của dòng (None/chuỗi rỗng ⇒ `default`)."""
    return _num(value, default)


# ══════════════════════════════════════════════════════════════════
# So sánh / điều kiện TỔNG QUÁT (NUMBER / chuỗi / ngày / bool)
# ══════════════════════════════════════════════════════════════════
#: Toán tử LOOKUP hỗ trợ — giá trị lưu tiếng Anh, nhãn người đọc tiếng Việt.
LOOKUP_OPERATORS = {
    "=": "bằng",
    "!=": "khác",
    ">": "lớn hơn",
    ">=": "lớn hơn hoặc bằng",
    "<": "nhỏ hơn",
    "<=": "nhỏ hơn hoặc bằng",
    "between": "trong khoảng",
    "contains": "chứa",
    "not_contains": "không chứa",
    "starts_with": "bắt đầu bằng",
    "ends_with": "kết thúc bằng",
    "is_empty": "rỗng",
    "is_not_empty": "không rỗng",
    "in": "thuộc danh sách",
    "not_in": "không thuộc danh sách",
}
_OPERATOR_ALIASES = {
    "==": "=", "eq": "=", "equals": "=", "equal": "=",
    "ne": "!=", "neq": "!=", "not_equals": "!=",
    "gt": ">", "gte": ">=", "ge": ">=", "lt": "<", "lte": "<=", "le": "<=",
    "not_in_list": "not_in", "in_list": "in",
}

#: Hàm an toàn cho biểu thức điều kiện (subset cơ bản, không mở builtins).
_CONDITION_FUNCS = {
    "abs": abs, "min": min, "max": max, "round": round, "len": len,
    "str": str, "float": float, "int": int,
    "lower": lambda value: str(value or "").strip().casefold(),
    "upper": lambda value: str(value or "").strip().upper(),
    "contains": lambda value, needle: _contains_text(value, needle),
    "not_contains": lambda value, needle: not _contains_text(value, needle),
    "starts_with": lambda value, prefix: str(value or "").strip().casefold().startswith(
        str(prefix or "").strip().casefold()),
    "ends_with": lambda value, suffix: str(value or "").strip().casefold().endswith(
        str(suffix or "").strip().casefold()),
    "is_empty": lambda value: _is_blank(value),
    "is_not_empty": lambda value: not _is_blank(value),
}
_CONDITION_COMPILED = {}

#: Danh sách hàm an toàn hiện cho người cấu hình trong câu lỗi tiếng Việt.
_EXPRESSION_FUNCTION_HINT = (
    "abs, min, max, round, len, str, float, int, lower, upper, contains, "
    "not_contains, starts_with, ends_with, is_empty, is_not_empty"
)


def _log_expression_error(expr, exc, where="rule"):
    """Ghi nguyên văn lỗi kỹ thuật của biểu thức vào log để đối chiếu."""
    message = (
        "Biểu thức không hợp lệ (%s): %s\nBiểu thức: %s"
        % (where, exc, str(expr or "")))
    try:
        logger = getattr(frappe, "logger", None)
        if callable(logger):
            logger("alumglass").warning(message)
            return
    except Exception:  # noqa: BLE001 — log lỗi ⛔ làm chết luồng validate
        pass
    try:
        if hasattr(frappe, "log_error"):
            frappe.log_error(message, "AlumGlass — Biểu thức quy tắc")
    except Exception:  # noqa: BLE001
        pass


def expression_error_message(exc):
    """Đổi lỗi kỹ thuật của `compile_expression` thành câu tiếng Việt.

    Phân theo nhóm để người cấu hình biết sửa gì, ⛔ phơi tiếng Anh/mã kỹ
    thuật ra màn hình; nguyên văn `exc` đi vào log (`_log_expression_error`).
    """
    raw = str(exc or "")
    lowered = raw.casefold()
    if ("syntax" in lowered or isinstance(exc, SyntaxError)):
        return (
            "Biểu thức chưa đúng cú pháp — kiểm tra dấu ngoặc, dấu toán tử và "
            "tên hàm; chỉ dùng các hàm %s." % _EXPRESSION_FUNCTION_HINT)
    forbidden_markers = (
        "forbidden", "not allowed", "dunder", "method call",
        "complex call", "subscript", "is not allowed",
    )
    if any(marker in lowered for marker in forbidden_markers):
        return (
            "Biểu thức dùng thành phần không được phép — chỉ dùng field/biến, "
            "số, chuỗi, phép toán và các hàm an toàn (%s); bỏ thành phần đó "
            "rồi lưu lại." % _EXPRESSION_FUNCTION_HINT)
    return (
        "Biểu thức chưa hợp lệ — kiểm tra lại cách viết biểu thức rồi lưu "
        "lại.")


def _is_blank(value):
    """None / chuỗi rỗng / khoảng trắng — 0 và False KHÔNG rỗng."""
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    return False


def normalize_lookup_operator(value):
    """Toán tử đã chuẩn hoá; rỗng ⇒ '=' (tương thích dữ liệu cũ)."""
    raw = str(value or "").strip()
    if not raw:
        return "="
    key = raw.casefold()
    if key in LOOKUP_OPERATORS:
        return key
    return _OPERATOR_ALIASES.get(key, raw)


def lookup_operator_label(value):
    """Nhãn người đọc của toán tử LOOKUP."""
    return LOOKUP_OPERATORS.get(normalize_lookup_operator(value), "")


def _to_number_or_none(value):
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        number = float(value)
        return number if math.isfinite(number) else None
    text = str(value).strip().replace(" ", "")
    if not text:
        return None
    if "," in text and "." in text:
        text = text.replace(".", "").replace(",", ".")
    elif "," in text:
        text = text.replace(",", ".")
    try:
        number = float(text)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _parse_date_value(value):
    """Đọc ngày từ date/datetime/ISO hoặc dd/mm/yyyy; None nếu không phải."""
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day)
    text = str(value or "").strip()
    if not text:
        return None
    if "T" in text:
        text = text.split("T", 1)[0]
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(text[:10] if fmt == "%Y-%m-%d" else text, fmt)
        except ValueError:
            continue
    return None


def _compare_order(left, right):
    """So sánh thứ tự an toàn theo kiểu: ngày → số → chuỗi ⇒ -1/0/1 hoặc None.

    None khi không so sánh được (vd chuỗi ký tự không parse số).
    """
    if left is None or right is None:
        return None
    left_bool = isinstance(left, bool)
    right_bool = isinstance(right, bool)
    if left_bool or right_bool:
        if left_bool and right_bool:
            left_i, right_i = int(left), int(right)
            return -1 if left_i < right_i else (1 if left_i > right_i else 0)
        return None
    left_date = _parse_date_value(left)
    right_date = _parse_date_value(right)
    if left_date is not None and right_date is not None:
        return -1 if left_date < right_date else (
            1 if left_date > right_date else 0)
    left_num = _to_number_or_none(left)
    right_num = _to_number_or_none(right)
    if left_num is not None and right_num is not None:
        return -1 if left_num < right_num else (
            1 if left_num > right_num else 0)
    if not isinstance(left, (int, float, date, datetime)) and not isinstance(
            right, (int, float, date, datetime)):
        left_text = re.sub(r"\s+", " ", str(left)).strip().casefold()
        right_text = re.sub(r"\s+", " ", str(right)).strip().casefold()
        return -1 if left_text < right_text else (
            1 if left_text > right_text else 0)
    return None


def _contains_text(left, right):
    if left is None or right is None:
        return False
    return str(right).strip().casefold() in str(left).casefold()


def _list_members(right):
    if isinstance(right, (list, tuple, set)):
        return list(right)
    text = str(right or "").strip()
    if not text:
        return []
    return [part.strip() for part in re.split(r"[;,]", text) if part.strip()]


def compare_by_operator(left, right, operator, upper=None):
    """So khớp `left operator right` theo kiểu dữ liệu an toàn."""
    op = normalize_lookup_operator(operator)
    if op == "is_empty":
        return _is_blank(left)
    if op == "is_not_empty":
        return not _is_blank(left)
    if op == "not_contains":
        return not _contains_text(left, right)
    if op == "contains":
        return _contains_text(left, right)
    if op == "starts_with":
        return str(left or "").strip().casefold().startswith(
            str(right or "").strip().casefold())
    if op == "ends_with":
        return str(left or "").strip().casefold().endswith(
            str(right or "").strip().casefold())
    if op in ("in", "not_in"):
        found = any(lookup_values_equal(left, item)
                    for item in _list_members(right))
        return found if op == "in" else not found
    if op == "between":
        low_order = _compare_order(left, right)
        high_order = _compare_order(left, upper)
        if low_order is None or high_order is None:
            return False
        return low_order >= 0 and high_order <= 0
    if op == "=":
        return lookup_values_equal(left, right)
    if op == "!=":
        return not lookup_values_equal(left, right)
    order = _compare_order(left, right)
    if order is None:
        return False
    if op == ">":
        return order > 0
    if op == ">=":
        return order >= 0
    if op == "<":
        return order < 0
    if op == "<=":
        return order <= 0
    return False


class _AttrBag(dict):
    """Dict cho phép `obj.field` trong biểu thức điều kiện an toàn."""

    def __getattr__(self, item):
        if item.startswith("__"):
            raise AttributeError(item)
        if item in self:
            return self[item]
        raise AttributeError(item)


def _wrap_attr(value):
    if isinstance(value, _AttrBag):
        return value
    if isinstance(value, dict):
        return _AttrBag({k: _wrap_attr(v) for k, v in value.items()})
    if isinstance(value, list):
        return [_wrap_attr(v) for v in value]
    return value


def _flatten_condition_scope(context, input_value=None):
    """Bảng giá trị cho biểu thức điều kiện: field dòng + inputs + sources."""
    ctx = context if isinstance(context, dict) else {}
    scope = {}
    for key in ("values", "inputs"):
        data = ctx.get(key)
        if isinstance(data, dict):
            scope.update(data)
    # Giá trị dòng đã tính/tra (row_literals/pre_rule_literals) — cho phép
    # biểu thức đọc thẳng tên biến bất kỳ của dòng đang xét.
    slug = ctx.get("slug") or ""
    for key in ("row_literals", "pre_rule_literals"):
        data = ctx.get(key)
        if not isinstance(data, dict):
            continue
        nested = data
        if slug and isinstance(data.get(slug), dict):
            nested = data.get(slug)
        elif slug and any(isinstance(v, dict) for v in data.values()):
            nested = {}
        if isinstance(nested, dict):
            scope.update(nested)
    row = ctx.get("row")
    if isinstance(row, dict):
        # Field thô của dòng thắng giá trị đã tính cùng tên nếu có? Giữ
        # `row` là nguồn trực tiếp của dòng; field đã tính nằm ở scope từ
        # `values`/row_literals ở trên. Cập nhật row sau cùng cho khớp hành vi
        # đường resolver (row được đọc trước).
        for key, value in row.items():
            if not str(key).startswith("_"):
                scope[key] = value
        scope["row"] = _wrap_attr(row)
    bom = ctx.get("bom")
    if isinstance(bom, dict):
        scope["bom"] = _wrap_attr(bom)
    if isinstance(ctx.get("items"), dict):
        scope["items"] = _wrap_attr(ctx["items"])
    for name, record in (ctx.get("source_records") or {}).items():
        if isinstance(record, dict):
            scope.setdefault("source", {})
            if isinstance(scope["source"], dict):
                scope["source"][name] = _wrap_attr(record)
    if ctx.get("input"):
        scope["input"] = ctx.get("input")
    if input_value is not None:
        scope.setdefault("value", input_value)
        scope.setdefault("input", input_value)
    if ctx.get("input_name"):
        scope.setdefault(ctx["input_name"], input_value)
    # Gộp mọi field nguồn phẳng để biểu thức viết trực tiếp `color == 'A'`.
    for record in (ctx.get("source_records") or {}).values():
        if isinstance(record, dict):
            for key, value in record.items():
                if not str(key).startswith("_"):
                    scope.setdefault(key, value)
    return scope


def evaluate_condition_expression(expr, context=None, input_value=None):
    """Đánh giá biểu thức điều kiện an toàn → `(truthy, error)`.

    Dùng `safe_eval` của Formula Builder (AST whitelist, globals rỗng, chỉ
    hàm trong allowlist), ⛔ `eval` thô. Lỗi cú pháp/biểu thức bị từ chối ⇒
    `(False, "<lý do>")` để caller báo người cấu hình.
    """
    text = str(expr or "").strip()
    if not text:
        return True, ""
    safe = _CONDITION_COMPILED.get(text)
    if safe is None:
        try:
            from formula_builder.security.safe_eval import compile_expression
        except Exception as exc:  # noqa: BLE001 — thiếu FB ⛔ đoán bừa
            _log_expression_error(text, exc, "điều kiện")
            return False, (
                "Chưa kiểm tra được biểu thức — hệ thống thiếu phần xử lý "
                "biểu thức; báo quản trị.")
        try:
            safe = compile_expression(
                text, allowed_functions=tuple(_CONDITION_FUNCS))
        except Exception as exc:  # noqa: BLE001
            _log_expression_error(text, exc, "điều kiện")
            return False, expression_error_message(exc)
        _CONDITION_COMPILED[text] = safe
    scope = _flatten_condition_scope(context, input_value)
    scope = dict(scope)
    scope.update(_CONDITION_FUNCS)
    try:
        return bool(safe.eval(scope)), ""
    except Exception as exc:  # noqa: BLE001 — lỗi đánh giá ⇒ không khớp
        _log_expression_error(text, exc, "đánh giá điều kiện")
        return False, (
            "Không tính được biểu thức điều kiện — kiểm tra lại tên "
            "field/biến và kiểu dữ liệu trong biểu thức.")


def validate_condition_expression(expr):
    """Kiểm biểu thức điều kiện lúc Lưu DocType; trả `(ok, lý do)`.

    Lý do là câu tiếng Việt người cấu hình đọc được; lỗi kỹ thuật gốc được
    ghi log để đối chiếu.
    """
    text = str(expr or "").strip()
    if not text:
        return True, ""
    try:
        from formula_builder.security.safe_eval import compile_expression
        compile_expression(text, allowed_functions=tuple(_CONDITION_FUNCS))
    except Exception as exc:  # noqa: BLE001
        _log_expression_error(text, exc, "kiểm biểu thức")
        if isinstance(exc, ImportError):
            return False, (
                "Chưa kiểm tra được biểu thức — hệ thống thiếu phần xử lý "
                "biểu thức; báo quản trị.")
        return False, expression_error_message(exc)
    return True, ""


def evaluate_expression_value(expr, context=None):
    """Tính GIÁ TRỊ biểu thức an toàn (cho `AL Rule.input_expression`).

    Trả `(value, error)`; dùng cùng allowlist hàm và `safe_eval` với biểu
    thức điều kiện — ⛔ `eval` thô. Câu lỗi là tiếng Việt người đọc được;
    nguyên văn lỗi kỹ thuật ghi log.
    """
    text = str(expr or "").strip()
    if not text:
        return None, ""
    safe = _CONDITION_COMPILED.get(text)
    if safe is None:
        try:
            from formula_builder.security.safe_eval import compile_expression
        except Exception as exc:  # noqa: BLE001 — thiếu FB ⛔ đoán bừa
            _log_expression_error(text, exc, "công thức dữ liệu đem tra")
            return None, (
                "Chưa kiểm tra được biểu thức — hệ thống thiếu phần xử lý "
                "biểu thức; báo quản trị.")
        try:
            safe = compile_expression(
                text, allowed_functions=tuple(_CONDITION_FUNCS))
        except Exception as exc:  # noqa: BLE001
            _log_expression_error(text, exc, "công thức dữ liệu đem tra")
            return None, expression_error_message(exc)
        _CONDITION_COMPILED[text] = safe
    scope = dict(_flatten_condition_scope(context))
    scope.update(_CONDITION_FUNCS)
    try:
        return safe.eval(scope), ""
    except Exception as exc:  # noqa: BLE001
        _log_expression_error(text, exc, "đánh giá công thức dữ liệu đem tra")
        return None, (
            "Không tính được biểu thức — kiểm tra lại tên field/biến và kiểu "
            "dữ liệu trong biểu thức.")


def _lookup_context_value(path, context, input_value=None):
    """Đọc field/variable `path` từ ngữ cảnh điều kiện LOOKUP."""
    name = str(path or "").strip()
    if not name:
        return input_value, True
    ctx = context if isinstance(context, dict) else {}
    if name in ("input", "value"):
        return input_value, True
    containers = [ctx.get("values"), ctx.get("row"), ctx.get("inputs"),
                  ctx.get("bom"), ctx]
    for container in containers:
        if not isinstance(container, dict):
            continue
        value, found = vr.resolve_path(container, name)
        if found:
            return value, True
    for record in (ctx.get("source_records") or {}).values():
        if isinstance(record, dict):
            value, found = vr.resolve_path(record, name)
            if found:
                return value, True
    value, found = vr.resolve_path(
        _flatten_condition_scope(ctx, input_value), name)
    if found:
        return value, True
    return None, False


def _threshold_row_is_text(row):
    """Dòng ngưỡng dùng mốc chữ/ngày (`from_value_text`/`to_value_text`)."""
    return (not _is_missing(_get(row, "from_value_text"))
            or not _is_missing(_get(row, "to_value_text")))


def _threshold_bounds(row):
    """Trả `(from, to, is_text)` của dòng ngưỡng — số cũ hoặc chữ/ngày mới."""
    if _threshold_row_is_text(row):
        return (_get(row, "from_value_text"), _get(row, "to_value_text"), True)
    return (_get(row, "from_value"), _get(row, "to_value"), False)


def _threshold_sort_key(row):
    """Khoá sắp dòng threshold: ngày/số trước, chữ sau; giữ thứ tự cũ với số."""
    if _threshold_row_is_text(row):
        raw = _get(row, "from_value_text")
        parsed = _parse_date_value(raw)
        if parsed is not None:
            return (0, parsed.timestamp(), "")
        return (1, 0.0, str(raw or "").casefold())
    return (0, _num(_get(row, "from_value")), "")


def sorted_threshold_rows(rows):
    """Dòng threshold xếp theo mốc bắt đầu TĂNG DẦN — ⛔ theo thứ tự lưu."""
    return sorted(rows or [], key=_threshold_sort_key)


def rule_is_active(rule):
    """Rule còn bật không.

    Field `is_active` thiếu/rỗng ⇒ coi như ĐANG BẬT (dữ liệu cũ, stub test);
    chỉ giá trị khai báo tường minh bằng 0/"0"/False mới là TẮT.
    """
    value = _get(rule, "is_active")
    if value is None or value == "":
        return True
    try:
        return int(value) != 0
    except (TypeError, ValueError):
        return bool(value)


def warn_threshold_gaps(rows, title):
    """Cảnh báo KHE HỞ giữa 2 dải liền nhau (F9).

    Quy ước `[from, to)` khiến 2 dải liền nhau phải khai `to` = `from` dải
    sau (vd [0,24] + [24,30]). Kiểu khai cũ có khe 0.1 (vd [0,24] + [24.1,30])
    để lại vùng 24 → 24.1 KHÔNG dải nào phủ ⇒ giá trị rơi vào đó (vd 24.05)
    không khớp dòng nào và trả None âm thầm. Cảnh báo (KHÔNG throw — dữ liệu
    cũ đang chạy được) để người khai rule thấy ngay lúc save.

    Dải để TRỐNG "Đến" là dải MỞ phía trên (+∞) ⇒ nó không có khe phía trên,
    ⛔ được đọc `to` rỗng thành 0 rồi báo khe oan.
    """
    rows = sorted_threshold_rows(rows)
    gaps = []
    for i in range(len(rows) - 1):
        to_value = _get(rows[i], "to_value")
        if _is_missing(to_value):
            continue
        next_from = _get(rows[i + 1], "from_value")
        if _num(to_value) < _num(next_from):
            gaps.append("[%s – %s]" % (_fmt(to_value), _fmt(next_from)))
    if gaps:
        frappe.msgprint(
            "Các dải tra theo đang có KHE HỞ — giá trị nằm trong khe sẽ không "
            "khớp dòng nào (trả rỗng): " + ", ".join(gaps) + ". Nên khai liền: "
            "dải sau bắt đầu đúng bằng giá trị \"Đến\" của dải trước.",
            title=title,
            indicator="orange",
        )


def validate_threshold_rows(rows, result_field, doctype_label=None):
    """Kiểm dải threshold lúc Lưu DocType. Throw nếu dữ liệu không dùng được.

    Kiểm:
      1. Mỗi dòng có cột kết quả (`result_field`) và `from_value` (Từ) bắt buộc.
      2. `to_value` (Đến) ĐƯỢC ĐỂ TRỐNG = dải mở phía trên (+∞). Chỉ dải
         CUỐI (theo `from`) được mở; mở ở giữa ⇒ throw (dải mở nuốt mọi dải
         nằm trên nó nên cấu hình đó không bao giờ dùng được).
      3. `from_value <= to_value` — chỉ kiểm dải ĐÓNG.
      4. Không chồng lấp: biên NỬA MỞ `[from, to)`, chạm biên HỢP LỆ.
      5. Cảnh báo (KHÔNG throw) khe hở giữa các dải liền nhau.
    """
    result_label = RESULT_LABELS.get(result_field, result_field)
    rows = sorted_threshold_rows(rows)

    open_indexes = []
    for i, row in enumerate(rows):
        if _is_missing(_get(row, result_field)):
            frappe.throw(
                "Dòng ngưỡng %d: còn thiếu '%s' — điền giá trị kết quả "
                "cho dòng này rồi lưu lại." % (i + 1, result_label))
        from_value, to_value, is_text = _threshold_bounds(row)
        if _is_missing(from_value):
            frappe.throw(
                "Dòng ngưỡng %d: còn thiếu 'Từ' — điền giá trị bắt "
                "đầu của dải rồi lưu lại." % (i + 1))
        if _is_missing(to_value):
            open_indexes.append(i)
            continue
        if is_text:
            order = _compare_order(from_value, to_value)
            reversed_range = order is not None and order > 0
        else:
            reversed_range = _num(from_value) > _num(to_value)
        if reversed_range:
            frappe.throw(
                "Dòng ngưỡng %d: 'Từ' (%s) lớn hơn 'Đến' (%s) — "
                "dải ngược không dùng được. Sửa lại cho 'Từ' nhỏ hơn hoặc "
                "bằng 'Đến'."
                % (i + 1, _fmt(from_value), _fmt(to_value)))

    # Dải mở phía trên CHỈ hợp lệ khi nằm CUỐI (theo `from`). Mở ở giữa thì
    # mọi giá trị từ `from` trở lên đều rơi vào nó, các dải phía trên vô nghĩa.
    for index in open_indexes:
        if index != len(rows) - 1:
            frappe.throw(
                "Dòng ngưỡng %d: 'Đến' để trống nghĩa là dải mở phía "
                "trên (+∞) — chỉ dải CUỐI được để trống. Điền 'Đến' cho dòng "
                "này hoặc chuyển nó xuống cuối bảng." % (index + 1))

    for i in range(len(rows) - 1):
        # Quy ước biên NỬA MỞ [from, to): chạm biên (to == next.from) là HỢP
        # LỆ và luôn xác định — dải TRÊN thắng, xem resolve_threshold().
        # Dải trước MỞ (+∞) thì không có "chồng lấp" tính được; validate đã
        # chặn trường hợp đó ở trên — bỏ qua để ⛔ đọc `to` rỗng thành 0.
        _from_i, to_value, is_text_i = _threshold_bounds(rows[i])
        if _is_missing(to_value):
            continue
        next_from = _threshold_bounds(rows[i + 1])[0]
        if is_text_i:
            order = _compare_order(to_value, next_from)
            overlap = order is not None and order > 0
        else:
            overlap = _num(to_value) > _num(next_from)
        if overlap:
            frappe.throw(
                "Các dải tra theo bị chồng lấp: [%s-%s] và [%s-%s] — sửa lại "
                "sao cho 'Đến' của dải trước không vượt quá 'Từ' của dải "
                "sau." % (
                    _fmt(_threshold_bounds(rows[i])[0]),
                    _fmt(to_value),
                    _fmt(next_from),
                    _fmt(_threshold_bounds(rows[i + 1])[1]),
                )
            )

    if not any(_threshold_row_is_text(row) for row in rows):
        warn_threshold_gaps(
            rows,
            "%s — Cảnh báo khe hở" % doctype_label
            if doctype_label else "Cảnh báo khe hở",
        )


def match_threshold_row(rows, value):
    """Trả DÒNG threshold khớp `value` (None nếu không khớp dòng nào).

    Ngữ nghĩa: nửa mở `[from, to)`; dòng để TRỐNG `to` là dải MỞ phía trên
    (+∞) nên khớp mọi giá trị `>= from`. Sau đó (chỉ khi chưa khớp) mới chạy
    lưới tương thích dữ liệu cũ tại biên trên ĐÓNG.
    Hỗ trợ cả mốc số (`from_value`/`to_value`) lẫn mốc chữ/ngày
    (`from_value_text`/`to_value_text`) — so sánh theo kiểu dữ liệu an toàn.
    """
    rows = sorted_threshold_rows(rows)
    try:
        val = float(value)
    except (ValueError, TypeError):
        val = None
    for row in rows:
        from_value, to_value, is_text = _threshold_bounds(row)
        if is_text:
            low_order = _compare_order(value, from_value)
            if low_order is None or low_order < 0:
                continue
            if _is_missing(to_value):
                return row
            high_order = _compare_order(value, to_value)
            if high_order is not None and high_order < 0:
                return row
            continue
        if val is None:
            continue
        from_num = _num(from_value)
        if _is_missing(to_value):
            if from_num <= val:  # dải mở: [from, +∞)
                return row
            continue
        if from_num <= val < _num(to_value):
            return row
    # Lưới tương thích dữ liệu cũ: biên trên ĐÓNG (chỉ dòng CÓ cận trên).
    for row in rows:
        _from_value, to_value, is_text = _threshold_bounds(row)
        if _is_missing(to_value):
            continue
        if is_text:
            order = _compare_order(value, to_value)
            if order == 0:
                return row
        elif val is not None and val == _num(to_value):
            return row
    return None


def lookup_key(value):
    """Khoá so khớp chuẩn hoá cho bảng tra (LOOKUP) — một bản dùng chung.

    Vì sao cần chuẩn hoá: dữ liệu form có thể là số (`10`, `10.0`) hoặc chuỗi
    (`"10"`), bản ghi loại kính lưu tay có thể thừa khoảng trắng hoặc khác
    hoa/thường (`" LowE  "` vs `"lowe"`). So `str(a) == str(b)` cũ làm trượt
    oan ⇒ rule không khớp ⇒ dòng mất mã âm thầm.

    Quy tắc:
      - số hữu hạn (kể cả chuỗi số như `"10"`, `"10.0"`) ⇒ so theo giá trị số;
      - chuỗi còn lại ⇒ bỏ khoảng trắng hai đầu, gộp khoảng trắng giữa,
        không phân biệt hoa/thường;
      - `None` ⇒ khoá rỗng riêng, ⛔ khớp chuỗi "None".
    """
    if value is None:
        return ("none",)
    if isinstance(value, bool):
        return ("text", str(value).lower())
    if isinstance(value, (int, float)):
        number = float(value)
        if math.isfinite(number):
            return ("num", number)
        return ("text", str(value))
    text = re.sub(r"\s+", " ", str(value)).strip()
    if not text:
        return ("empty",)
    try:
        number = float(text)
    except (TypeError, ValueError):
        return ("text", text.casefold())
    if math.isfinite(number):
        return ("num", number)
    return ("text", text.casefold())


def lookup_values_equal(left, right):
    """Hai giá trị có khớp nhau theo cùng quy tắc chuẩn hoá của LOOKUP.

    Nếu CẢ HAI đọc được thành ngày (ISO hoặc dd/mm/yyyy) thì so theo ngày —
    `15/01/2026` khớp `2026-01-15`; còn lại giữ quy tắc `lookup_key` cũ.
    """
    left_date = _parse_date_value(left)
    right_date = _parse_date_value(right)
    if left_date is not None and right_date is not None:
        return left_date == right_date
    return lookup_key(left) == lookup_key(right)


def lookup_row_condition_matches(row, value, context=None):
    """Dòng LOOKUP có khớp không — hỗ trợ điều kiện TỔNG QUÁT.

    - Mặc định (dữ liệu cũ): so `value` với `key_field` bằng toán tử `=`.
    - `condition_field`: field/variable bất kỳ trong ngữ cảnh làm vế trái.
    - `operator`: `=`, `!=`, `>`, `>=`, `<`, `<=`, `between`, `contains`,
      `not_contains`, `starts_with`, `ends_with`, `is_empty`, `is_not_empty`,
      `in`, `not_in`.
    - `value_to`: cận trên cho `between`.
    - `condition_expr`: biểu thức an toàn (AND với điều kiện field nếu có),
      dùng `safe_eval` của Formula Builder — ⛔ `eval` thô.
    """
    ctx = context if isinstance(context, dict) else {}
    expr = str(_get(row, "condition_expr") or "").strip()
    if expr:
        ok, _error = evaluate_condition_expression(expr, ctx, value)
        if not ok:
            return False
    fieldname = str(_get(row, "condition_field") or "").strip()
    operator_raw = str(_get(row, "operator") or "").strip()
    key = _get(row, "key_field")
    upper = _get(row, "value_to")
    has_primary = bool(
        fieldname or operator_raw or not _is_blank(key) or not _is_blank(upper)
    )
    if not has_primary:
        return True if expr else compare_by_operator(value, key, "=")
    if fieldname:
        left, found = _lookup_context_value(fieldname, ctx, value)
        if not found:
            return False
    else:
        left = value
    return compare_by_operator(left, key, operator_raw, upper)


def match_lookup_row(rows, value, context=None):
    """Trả DÒNG tra bảng khớp `value` (None nếu không khớp).

    Với dữ liệu cũ (chỉ có `key_field`) giữ nguyên ngữ nghĩa so khớp chuẩn
    hoá qua `lookup_key` (số ↔ chuỗi số; bỏ khoảng trắng, không phân biệt
    hoa/thường). Dòng đầu tiên khớp thắng. Điều kiện tổng quát xem
    `lookup_row_condition_matches`.
    """
    ctx = context if isinstance(context, dict) else None
    for row in rows or []:
        if ctx is None and not (
                str(_get(row, "operator") or "").strip()
                or str(_get(row, "condition_field") or "").strip()
                or str(_get(row, "condition_expr") or "").strip()
                or not _is_blank(_get(row, "value_to"))):
            if lookup_values_equal(_get(row, "key_field"), value):
                return row
            continue
        if lookup_row_condition_matches(row, value, ctx):
            return row
    return None


#: Khoá ngữ cảnh luôn hợp lệ trong `condition_field` (không phải field DB).
_CONTEXT_FIELD_NAMES = {
    "value", "input", "input_name", "row", "bom", "source", "items",
}


def _meta_field_names(doctype):
    """Tên field của 1 DocType theo metadata (lỗi/không có ⇒ [])."""
    if not doctype:
        return []
    try:
        meta = frappe.get_meta(doctype)
    except Exception:  # noqa: BLE001 — chưa cài/không quyền ⇒ không kết luận
        return []
    fields = None
    if meta is not None:
        getter = getattr(meta, "get", None)
        if callable(getter):
            try:
                fields = getter("fields")
            except Exception:  # noqa: BLE001
                fields = None
        if fields is None:
            fields = getattr(meta, "fields", None)
    names = []
    for field in fields or []:
        if isinstance(field, dict):
            name = field.get("fieldname")
        else:
            name = getattr(field, "fieldname", None)
        if name:
            names.append(str(name))
    return names


def known_condition_fields():
    """Tập field/biến hợp lệ cho `condition_field` — `None` khi chưa kiểm được.

    Nguồn duy nhất là metadata: field của `AL Bom Item` (và `AL Accessory
    Item`), field của mọi `source_doctype` khai trong Thư viện biến, cùng
    tên/source_field của biến. ⛔ danh sách cứng. Site/chạy test chưa có
    metadata bảng dòng (vd stub rỗng) ⇒ `None` để ⛔ chặn oan.
    """
    bom_fields = _meta_field_names("AL Bom Item")
    if not bom_fields:
        return None
    names = set(bom_fields)
    names.update(_meta_field_names("AL Accessory Item"))
    try:
        catalog = rule_input.variable_catalog(active_only=False)
    except Exception:  # noqa: BLE001
        catalog = []
    source_doctypes = set()
    for meta in catalog or []:
        for key in ("name", "var_name", "source_field", "source_link_field"):
            value = str(meta.get(key) or "").strip()
            if value:
                names.add(value)
        source_doctype = str(meta.get("source_doctype") or "").strip()
        if source_doctype:
            source_doctypes.add(source_doctype)
    for doctype in source_doctypes:
        names.update(_meta_field_names(doctype))
    names.update(_CONTEXT_FIELD_NAMES)
    return names


def find_unknown_condition_field(rows):
    """Tìm dòng `condition_field` không khớp metadata ⇒ `(field, dòng)`.

    Trả `None` khi mọi dòng hợp lệ hoặc chưa đọc được metadata để kết luận
    (⛔ chặn oan field của doctype nguồn liên kết chưa nạp).
    """
    known = known_condition_fields()
    if not known:
        return None
    for index, row in enumerate(rows or [], start=1):
        field = str(_get(row, "condition_field") or "").strip()
        if not field:
            continue
        if field in known:
            continue
        # Đường dẫn có dấu chấm (`row.width`, `source.Color`) — chỉ cần gốc
        # là khoá ngữ cảnh hợp lệ.
        root = field.split(".", 1)[0].strip()
        if "." in field and root in _CONTEXT_FIELD_NAMES:
            continue
        return field, index
    return None


def validate_lookup_rows(rows, doctype_label=None):
    """Kiểm dòng LOOKUP tổng quát lúc Lưu DocType (throw câu tiếng Việt)."""
    label = doctype_label or "AL Rule"
    allowed = ", ".join(LOOKUP_OPERATORS.values())
    for i, row in enumerate(rows or [], start=1):
        op_raw = str(_get(row, "operator") or "").strip()
        op = normalize_lookup_operator(op_raw)
        if op_raw and op not in LOOKUP_OPERATORS:
            frappe.throw(
                "%s dòng %d: toán tử \"%s\" chưa hỗ trợ — chọn một trong: %s."
                % (label, i, op_raw, allowed))
        if op == "between" and _is_blank(_get(row, "value_to")):
            frappe.throw(
                "%s dòng %d: toán tử 'trong khoảng' cần nhập 'Đến' (cận trên) "
                "cho giá trị so sánh." % (label, i))
        expr = str(_get(row, "condition_expr") or "").strip()
        if expr:
            ok, reason = validate_condition_expression(expr)
            if not ok:
                frappe.throw(
                    "%s dòng %d: Biểu thức điều kiện chưa hợp lệ — %s"
                    % (label, i, reason))
    unknown = find_unknown_condition_field(rows)
    if unknown:
        field, index = unknown
        frappe.throw(
            "Không tìm thấy trường «%s» trên dòng/BOM hoặc Thư viện biến — "
            "kiểm tra lại tên trường ở dòng %d của bảng tra." % (field, index))


def resolve_threshold(rows, value, result_field):
    """Tra 1 dòng threshold theo quy ước biên NỬA MỞ `[from, to)`.

    Duyệt theo `from_value` TĂNG DẦN (trước đây theo thứ tự lưu ⇒ đổi thứ tự
    dòng là đổi kết quả khi 2 dải chạm biên).

    Lưới tương thích dữ liệu CŨ: rule hiện khai theo lối ĐÓNG hai đầu có khe
    0.1 (vd seed RULE-HEIGHT-MULT [(0,10),(10.1,30)…]) — giá trị đúng bằng
    biên trên một dải (10, 2100, 2700…) sẽ trượt hết nếu chỉ dùng nửa mở, làm
    NV_LD về 0 ⇒ SAI GIÁ âm thầm. Nên nếu nửa mở không khớp dòng nào, thử lại
    đúng tại biên trên ĐÓNG. Đây là chịu-lỗi cho dữ liệu cũ, KHÔNG phải quy
    ước thứ hai: chỗ 2 dải chạm biên vẫn xử theo nửa mở (dải trên thắng).
    """
    row = match_threshold_row(rows, value)
    if row is None:
        return None
    return _get(row, result_field)
