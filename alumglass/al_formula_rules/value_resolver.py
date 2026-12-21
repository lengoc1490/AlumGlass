# -*- coding: utf-8 -*-
"""Bộ phân giải GIÁ TRỊ TỔNG QUÁT cho biến/quy tắc — metadata điều khiển 100%.

Module THUẦN (không import frappe, không đọc DB) — caller dựng `context` (dòng
BOM, inputs, bản ghi nguồn đã nạp, bảng metadata biến) rồi truyền vào. Nhờ vậy
mọi field của mọi doctype (kể cả field tuỳ chỉnh) đọc được mà không cần danh
sách trắng/tên field cứng trong mã.

Quy ước kết quả `(value, found, reason)`:
  - `found = True` khi ĐÚNG nguồn/field tồn tại — giá trị `0`, `""` vẫn là giá
    trị hợp lệ (phân biệt với "không có nguồn/field").
  - `found = False` khi nguồn chưa sẵn sàng (vd dòng kính chưa chọn kính),
    không có field, hoặc không có giá trị ở bất kỳ nguồn nào.

Nguồn giá trị:
  1. `context["row"]` — mọi field của dòng đang xét (đã gồm giá trị engine
     tính nếu caller gộp).
  2. `context["inputs"]` — tham số lượt tính (chỉ dùng khi caller cho phép).
  3. Metadata biến (`AL Variable Library`): `source_doctype` + `source_field`
     + `source_link_field` → đọc từ `context["source_records"]` /
     `source_records_by_name` / `fetch_record` (cache theo context).
  4. Biến khác trong cùng danh mục có CÙNG `(source_doctype, source_field)`
     là tương đương nguồn (vd tên cũ/tên chuẩn) — không cần bảng alias cứng.
"""

ROW_SCOPE = "ROW"
GLOBAL_SCOPE = "GLOBAL"

#: Nhóm cũ của biến theo dòng (chỉ là fallback khi bản ghi chưa có `usage`).
ROW_LITERAL_GROUP = "Row Literals"

_ROW_USAGE = {"từng dòng", "tung dong", "row"}
_GLOBAL_USAGE = {"toàn đơn", "toan don", "global", "người dùng nhập",
                 "nguoi dung nhap", "input"}
_MISSING = object()


def _get(obj, key, default=None):
    """Đọc field từ dict / Document / object — không giả định một kiểu."""
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    getter = getattr(obj, "get", None)
    if callable(getter):
        try:
            return getter(key, default)
        except TypeError:
            try:
                value = getter(key)
            except Exception:  # noqa: BLE001
                return default
            return default if value is None else value
        except Exception:  # noqa: BLE001
            return default
    return getattr(obj, key, default)


def _text(value):
    if value is None:
        return ""
    return str(value).strip()


def _is_blank(value):
    return value is None or (isinstance(value, str) and not value.strip())


def normalize_variable(row):
    """Chuẩn hoá 1 bản ghi `AL Variable Library` thành dict metadata thống nhất.

    Nhận cả dạng stub (`name`) và dạng DB (`var_name`, `name` trùng var_name).
    Trả `{}` khi thiếu tên biến.
    """
    if not row:
        return {}
    name = _text(_get(row, "var_name")) or _text(_get(row, "name"))
    if not name:
        return {}
    usage = _text(_get(row, "usage"))
    group = _text(_get(row, "group_label")) or _text(_get(row, "category"))
    meta = {
        "name": name,
        "var_name": name,
        "var_label": _text(_get(row, "var_label")) or _text(_get(row, "label")),
        "label": _text(_get(row, "label")) or _text(_get(row, "var_label")),
        "group_label": group,
        "category": group,
        "usage": usage,
        "var_type": _text(_get(row, "var_type")),
        "source_doctype": _text(_get(row, "source_doctype")),
        "source_field": _text(_get(row, "source_field")),
        "source_link_field": _text(_get(row, "source_link_field")),
        "default_value": _get(row, "default_value"),
        "is_active": _get(row, "is_active"),
        "is_system": _get(row, "is_system"),
        "is_input": _get(row, "is_input"),
        "sort_order": _get(row, "sort_order"),
        "description": _text(_get(row, "description")),
        "link_doctype": _text(_get(row, "link_doctype")),
        "select_options": _text(_get(row, "select_options")),
    }
    meta["scope"] = variable_scope(meta)
    return meta


def variable_scope(meta):
    """Phạm vi biến (`ROW`/`GLOBAL`) suy từ metadata thư viện.

    Ưu tiên `usage` ("Từng dòng" ⇒ ROW; "Toàn đơn"/"Người dùng nhập" ⇒ GLOBAL);
    bản ghi cũ chưa có `usage` thì lùi về `group_label == "Row Literals"`;
    còn lại GLOBAL.
    """
    if not meta:
        return GLOBAL_SCOPE
    usage = _text(_get(meta, "usage")).casefold()
    if usage in _ROW_USAGE:
        return ROW_SCOPE
    if usage in _GLOBAL_USAGE:
        return GLOBAL_SCOPE
    group = _text(_get(meta, "group_label") or _get(meta, "category"))
    if group == ROW_LITERAL_GROUP:
        return ROW_SCOPE
    scope = _text(_get(meta, "scope")).upper()
    if scope in (ROW_SCOPE, GLOBAL_SCOPE):
        return scope
    return GLOBAL_SCOPE


def variable_is_active(meta):
    """Biến đang bật không (thiếu field / None ⇒ coi như bật, dữ liệu cũ)."""
    value = _get(meta, "is_active")
    if value is None or value == "":
        return True
    if isinstance(value, bool):
        return value
    try:
        return int(value) != 0
    except (TypeError, ValueError):
        return str(value).strip().lower() not in ("0", "false", "no")


def _meta_index(variables):
    """`{tên: metadata chuẩn hoá}` từ danh sách bản ghi/metadata."""
    out = {}
    for row in variables or []:
        meta = row if isinstance(row, dict) and "name" in row and "scope" in row \
            else normalize_variable(row)
        if meta and meta.get("name"):
            out[meta["name"]] = meta
    return out


def canonical_variable_name(var_name, variables=None, meta=None):
    """Tên chuẩn của biến — suy từ metadata, KHÔNG bảng alias cứng.

    Nếu bản ghi biến khai `source_doctype` + `source_field` và chính
    `source_field` là tên một biến khác trong thư viện (cùng nguồn) thì biến
    này là tên cũ/alias của biến kia ⇒ trả `source_field`. Không tìm thấy ⇒
    trả nguyên tên đã trim.
    """
    name = _text(var_name)
    if not name:
        return ""
    index = _meta_index(variables) if variables else {}
    info = meta or index.get(name) or {}
    source_field = _text(_get(info, "source_field"))
    if source_field and source_field != name:
        source_dt = _text(_get(info, "source_doctype"))
        target = index.get(source_field)
        if target is not None:
            target_dt = _text(_get(target, "source_doctype"))
            if not source_dt or not target_dt or source_dt == target_dt:
                return source_field
    return name


def is_legacy_variable_alias(var_name, variables=None, meta=None):
    """True nếu tên là tên cũ của một biến khác (suy từ metadata)."""
    name = _text(var_name)
    return bool(name) and canonical_variable_name(name, variables, meta) != name


def resolve_path(mapping, path):
    """Đọc field/path (hỗ trợ `a.b.c`) từ dict/Document → `(value, found)`."""
    path = _text(path)
    if not path or mapping is None:
        return None, False
    # Key nguyên văn (fieldname hiếm khi có dấu chấm nhưng ưu tiên đúng key).
    if isinstance(mapping, dict) and path in mapping:
        return mapping.get(path), True
    current = mapping
    for part in path.split("."):
        if current is None:
            return None, False
        if isinstance(current, dict):
            if part not in current:
                return None, False
            current = current.get(part)
            continue
        getter = getattr(current, "get", None)
        if callable(getter) and not isinstance(current, dict):
            try:
                value = getter(part)
            except Exception:  # noqa: BLE001
                value = _MISSING
            if value is not _MISSING:
                current = value
                continue
        try:
            keys = current.keys() if hasattr(current, "keys") else None
        except Exception:  # noqa: BLE001
            keys = None
        if keys is not None:
            if part not in keys:
                return None, False
            current = _get(current, part)
            continue
        if not hasattr(current, part):
            return None, False
        current = getattr(current, part)
    return current, True


def _read_paths(sources, paths):
    """Thử lần lượt các path trên từng nguồn (dict) → `(value, found, key)`."""
    for source in sources:
        if source is None:
            continue
        for path in paths:
            value, found = resolve_path(source, path)
            if found:
                return value, True, path
    return None, False, ""


def _same_source_siblings(meta, index):
    """Các tên biến khác cùng nguồn `(doctype, field)` — tương đương dữ liệu."""
    if not meta or not index:
        return []
    dt = _text(meta.get("source_doctype"))
    field = _text(meta.get("source_field"))
    if not dt or not field:
        return []
    own = meta.get("name")
    out = []
    for name, other in index.items():
        if name == own:
            continue
        if (_text(other.get("source_doctype")) == dt
                and _text(other.get("source_field")) == field):
            out.append(name)
    return out


def source_record_name(meta, context):
    """Tên bản ghi nguồn cho 1 biến (theo `source_link_field` hoặc context).

    `source_link_field` TƯỜNG MINH khai trên metadata biến thắng map Link tự
    dò (`source_links`/`link_fields`) — để một biến trỏ bản ghi khác cùng
    doctype (vd `custom_ref` → danh mục khác với `category` của dòng).
    """
    source_doctype = _text(_get(meta, "source_doctype"))
    if not source_doctype:
        return ""
    ctx = context or {}
    row = ctx.get("row") or {}
    explicit = _text(_get(meta, "source_link_field"))
    if explicit:
        value, found = resolve_path(row, explicit)
        if found and _text(value):
            return _text(value)
        bom = ctx.get("bom") or {}
        value, found = resolve_path(bom, explicit)
        if found and _text(value):
            return _text(value)
    links = ctx.get("source_links") or {}
    if source_doctype in links and _text(links.get(source_doctype)):
        return _text(links.get(source_doctype))
    link_fields = ctx.get("link_fields") or {}
    fieldname = _text(link_fields.get(source_doctype))
    if fieldname:
        value, found = resolve_path(row, fieldname)
        if found and _text(value):
            return _text(value)
        bom = ctx.get("bom") or {}
        value, found = resolve_path(bom, fieldname)
        if found and _text(value):
            return _text(value)
    return ""


def _fetch_record(context, source_doctype, record_name):
    """Lấy bản ghi nguồn qua callback context (có cache) nếu caller cung cấp."""
    ctx = context or {}
    cache = ctx.get("fetch_cache")
    if cache is None:
        cache = {}
        ctx["fetch_cache"] = cache
    key = (source_doctype, record_name)
    if key in cache:
        return cache.get(key)
    fetcher = ctx.get("fetch_record")
    if not callable(fetcher):
        cache[key] = None
        return None
    try:
        record = fetcher(source_doctype, record_name)
    except Exception:  # noqa: BLE001 — lỗi nguồn ⛔ làm chết lượt tính
        record = None
    if isinstance(record, dict):
        record = dict(record)
    cache[key] = record
    return record


def _source_record(meta, context):
    """Trả `(record, found, unavailable_reason)` cho nguồn metadata của biến."""
    ctx = context or {}
    source_doctype = _text(_get(meta, "source_doctype"))
    if not source_doctype:
        return None, False, ""
    # Dòng hiện tại chính là doctype nguồn (vd AL Bom Item).
    if source_doctype == _text(ctx.get("row_doctype")):
        return ctx.get("row") or {}, True, ""
    unavailable = set(ctx.get("unavailable_sources") or ())
    if source_doctype in unavailable:
        return None, False, "khong_co_nguon:%s" % source_doctype
    name = source_record_name(meta, ctx)
    explicit = _text(_get(meta, "source_link_field"))
    records = ctx.get("source_records") or {}
    if source_doctype in records:
        record = records.get(source_doctype)
        if record is None:
            return None, False, "khong_co_nguon:%s" % source_doctype
        if isinstance(record, dict) and record.get("_selected") is False:
            return None, False, "khong_co_nguon:%s" % source_doctype
        # Nguồn chung của dòng chỉ dùng khi khớp tên Link tường minh (nếu có);
        # lệch tên ⇒ đi tra bản ghi đúng tên bên dưới.
        if not (explicit and name):
            return record, True, ""
        rec_name = _text(record.get("name")) if isinstance(record, dict) else ""
        if not rec_name or rec_name == name:
            return record, True, ""
    by_name = (ctx.get("source_records_by_name") or {}).get(source_doctype) or {}
    if name and isinstance(by_name, dict) and name in by_name:
        record = by_name.get(name)
        if record is None:
            return None, False, "khong_co_nguon:%s" % source_doctype
        return record, True, ""
    if name:
        record = _fetch_record(ctx, source_doctype, name)
        if record is not None:
            return record, True, ""
        return None, False, "khong_co_nguon:%s" % source_doctype
    return None, False, ""


def _typed_default(meta):
    raw = _get(meta, "default_value")
    if _is_blank(raw):
        return None, False
    var_type = _text(_get(meta, "var_type"))
    if var_type in ("Float", "Int", "Currency", "Percent"):
        try:
            num = float(raw)
            if var_type == "Int":
                return int(num), True
            return num, True
        except (TypeError, ValueError):
            return raw, True
    return raw, True


def resolve_variable(var_name, context=None, meta=None, variables=None,
                     allow_inputs=True):
    """Phân giải 1 biến theo metadata tổng quát → `(value, found, reason)`.

    `context` (tuỳ chọn):
      - `row`: dict field dòng đang xét (gồm cả field tuỳ chỉnh)
      - `row_doctype`: doctype của dòng (để metadata trỏ đúng dòng)
      - `inputs`: tham số lượt tính (GLOBAL)
      - `bom`: dict field chứng từ BOM (nếu cần)
      - `source_records`: `{doctype: record_dict}` đã nạp
      - `source_records_by_name`: `{doctype: {name: record_dict}}`
      - `source_links`: `{doctype: record_name}`
      - `link_fields`: `{source_doctype: fieldname_tren_row}`
      - `unavailable_sources`: set doctype nguồn CHƯA sẵn sàng (vd kính chưa
        chọn) — chặn mọi fallback để `found=False`.
      - `fetch_record`: callback `(doctype, name) -> dict|None` (có cache)
      - `variables`: danh sách metadata biến cùng `variables` arg
    """
    name = _text(var_name)
    ctx = context or {}
    if not name:
        return None, False, "thieu_ten_bien"
    catalog = variables if variables is not None else ctx.get("variables")
    index = _meta_index(catalog or [])
    info = meta if (isinstance(meta, dict) and meta) else index.get(name)
    if info and not isinstance(info, dict):
        info = normalize_variable(info)
    if info and not info.get("scope"):
        info = dict(info)
        info["scope"] = variable_scope(info)

    # 1. Tham số lượt tính (GLOBAL) — giá trị 0 hợp lệ; "" coi như chưa có.
    # Biến THEO DÒNG ⛔ mượn tham số cùng tên của lượt tính (dòng phải thắng).
    is_row_scope = (info or {}).get("scope") == ROW_SCOPE
    if (allow_inputs and not is_row_scope
            and isinstance(ctx.get("inputs"), dict)):
        inputs = ctx["inputs"]
        if name in inputs and inputs.get(name) not in (None, ""):
            return inputs.get(name), True, "inputs"

    source_doctype = _text(_get(info, "source_doctype"))
    source_field = _text(_get(info, "source_field"))
    row = ctx.get("row") or {}
    sibling_names = _same_source_siblings(info, index)

    def _direct_sources():
        """Nguồn phẳng thay thế khi chưa có bản ghi nguồn riêng."""
        out = [row]
        for key in ("values", "bom"):
            value = ctx.get(key)
            if isinstance(value, dict):
                out.append(value)
        for key in ("row_literals", "pre_rule_literals"):
            direct = ctx.get(key) or {}
            if isinstance(direct, dict) and "slug" in ctx:
                nested = direct.get(ctx.get("slug") or "")
                if isinstance(nested, dict):
                    out.append(nested)
        return out

    # 2. Có nguồn doctype theo metadata ⇒ đọc bản ghi nguồn.
    if source_doctype:
        record, rec_found, reason = _source_record(info, ctx)
        if rec_found:
            paths = []
            if source_field:
                paths.append(source_field)
            paths.append(name)
            paths.extend(sibling_names)
            value, found, _key = _read_paths([record], paths)
            if found:
                return value, True, "nguon:%s" % source_doctype
            return None, False, "thieu_field:%s.%s" % (
                source_doctype, source_field or name)
        if reason:
            # Nguồn được khai TƯỜNG MINH là chưa sẵn sàng ⇒ ⛔ fallback bừa
            # sang dữ liệu khác (vd dòng kính chưa chọn kính).
            return None, False, reason
        # Không có bản ghi nguồn nào trong context (vd unit test chỉ truyền
        # row_literals) ⇒ thử đọc trực tiếp theo tên biến/tên field nguồn và
        # biến cùng nguồn (alias metadata), KHÔNG dùng bảng alias cứng.
        paths = [name]
        if source_field and source_field != name:
            paths.append(source_field)
        paths.extend(sibling_names)
        value, found, _key = _read_paths(_direct_sources(), paths)
        if found:
            return value, True, "fallback_direct"
        return None, False, "khong_co_nguon:%s" % source_doctype

    # 3. Không khai nguồn doctype ⇒ đọc trực tiếp từ context dòng/nguồn.
    paths = [name]
    if source_field and source_field != name:
        paths.append(source_field)
    paths.extend(sibling_names)
    value, found, _key = _read_paths(_direct_sources(), paths)
    if found:
        return value, True, "row"
    # Metadata biến dạng cũ/không nguồn: fallback default_value nếu có.
    default, ok = _typed_default(info or {})
    if ok:
        return default, True, "default"
    return None, False, "khong_co_gia_tri"


def read_row_value(mapping, field, meta=None, variables=None):
    """Đọc `field` trên 1 dict dòng → `(value, found)` theo metadata.

    Giữ tên hàm cũ cho tương thích; alias được suy từ metadata
    (`source_field` + biến cùng nguồn), KHÔNG bảng alias cứng.
    """
    if not isinstance(mapping, dict) or not _text(field):
        return None, False
    index = _meta_index(variables or [])
    info = meta if isinstance(meta, dict) and meta else index.get(_text(field))
    paths = [_text(field)]
    source_field = _text(_get(info, "source_field"))
    if source_field and source_field not in paths:
        paths.append(source_field)
    for sib in _same_source_siblings(info, index):
        if sib not in paths:
            paths.append(sib)
    for path in paths:
        value, found = resolve_path(mapping, path)
        if found:
            return value, True
    return None, False
