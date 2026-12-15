# -*- coding: utf-8 -*-
"""Registry field công thức (DATA-DRIVEN) — thay danh sách hardcode
`FORMULA_DOCTYPE_REGISTRY` trong `public/js/formula_setup.js`.

Trước bản vá, danh sách "doctype nào có field công thức nào" nằm CỨNG trong
JS ⇒ thêm 1 field công thức mới phải sửa JS + deploy asset.

Nay nguồn DUY NHẤT là doctype `AL Formula Field` (module AL Master Data).
JS chỉ fetch API này ở `refresh` của form ⇒ thêm field = thêm 1 record, không
sửa code, không build lại asset.

Hợp đồng trả về (DEV3 tiêu thụ trong `alumglass.FormulaFields`):
    [
      {
        "doctype": "AL Bom Set",
        "child_table": "items",          # "" = field trên chính doctype
        "fieldname": "width",
        "id_field": "slug",              # slug field của child table (mặc định)
        "editor_opts": {"height": "70px", "float_popup": true},
        "sort_order": 10,
      },
      ...
    ]

`editor_opts` được DỰNG từ bảng con `AL Formula Field Widget` (user tích chọn
từng widget + nhập giá trị). Bản ghi cũ chưa migrate còn JSON `editor_opts`
thì vẫn đọc được (tương thích ngược); giá trị hỏng ⇒ {} (không làm chết
autocomplete).

⚠ Cột doctype đích trong DB tên `target_doctype` (`doctype` là từ khoá dành
riêng của Frappe) — API vẫn trả key `"doctype"` theo hợp đồng ở trên.
"""

import json

import frappe

# Cache theo REQUEST, không theo worker: `frappe.local` được dựng lại mỗi
# request ⇒ admin thêm/sửa record `AL Formula Field` thấy ngay ở lần mở form
# kế tiếp (cache module-level sẽ sống tới khi restart worker — đúng lỗi cũ).
_CACHE_ATTR = "_al_formula_fields_cache"


def _request_cache():
    """Dict cache gắn vào `frappe.local` (mỗi request/lượt một bản).

    Ngoài ngữ cảnh Frappe (script/test thuần) không có `frappe.local` ⇒ trả
    dict rỗng MỚI mỗi lần gọi (không cache) thay vì ném lỗi.
    """
    try:
        cache = getattr(frappe.local, _CACHE_ATTR, None)
        if cache is None:
            cache = {}
            setattr(frappe.local, _CACHE_ATTR, cache)
        return cache
    except Exception:
        return {}


# Frappe ⛔ KHÔNG cho DocType dùng fieldname `doctype` (từ khoá dành riêng của
# BaseDocument) ⇒ cột thật của `AL Formula Field` là `target_doctype`. Vẫn đọc
# theo meta để chịu được cả 2 cách đặt tên (spec ghi `doctype`) mà không sửa
# code khi schema đổi.
_DOCTYPE_FIELD_CANDIDATES = ("target_doctype", "doctype")

#: Các kiểu field có thể chứa chuỗi công thức — dùng cho danh sách chọn
#: Fieldname trên AL Formula Field.
FORMULA_FIELD_TYPES = ("Data", "Small Text", "Text", "Long Text", "Code")

# ══════════════════════════════════════════════════════════════════════
# Danh mục widget tuỳ chọn editor — MỘT BẢN dùng cho seed, patch, API và JS
# ══════════════════════════════════════════════════════════════════════
# Chỉ liệt kê những opt THẬT SỰ được formula_builder_field.js /
# formula_setup.js đọc khi gắn editor vào field (patchField/initGridField):
#   language, height, show_toolbar, show_preview, float_popup, float_width,
#   float_height, word_wrap, line_numbers.
# Các opt của hộp thoại toàn màn hình (show_sidebar/show_panel/read_only) KHÔNG
# đi qua đây vì patchField không truyền chúng xuống dialog — thêm vào sẽ là
# widget bật mà không có tác dụng.
#
# `language` KHÔNG còn nằm trong bảng người dùng tự sửa: giá trị mặc định
# "formula-builder" đã đúng cho mọi ô công thức, hiện mã trần trong cột Giá
# trị gây khó hiểu. Vẫn giữ định nghĩa ở LEGACY_WIDGETS để bản ghi cũ đã có
# dòng `language` (seed trước đây hoặc cấu hình tay) tiếp tục đọc/validate
# được, không bị coi là tuỳ chọn lạ.
DEFAULT_EDITOR_LANGUAGE = "formula-builder"

LEGACY_WIDGETS = (
    {
        "widget": "language",
        "widget_label": "Ngôn ngữ công thức",
        "widget_type": "Text",
        "default": DEFAULT_EDITOR_LANGUAGE,
        "description": "Ngôn ngữ dùng để tô màu cú pháp trong khung soạn công thức. Hệ thống tự dùng ngôn ngữ công thức của AlumGlass — không cần chọn.",
    },
)

FORMULA_WIDGETS = (
    {
        "widget": "height",
        "widget_label": "Chiều cao khung công thức",
        "widget_type": "Text",
        "default": "70px",
        "description": "Chiều cao khung soạn công thức. Ví dụ 70px cho dòng bảng con, 100px cho ô trên chính bảng dữ liệu. Bỏ trống thì khung tự chọn chiều cao theo loại ô.",
    },
    {
        "widget": "show_toolbar",
        "widget_label": "Hiện thanh công cụ",
        "widget_type": "Boolean",
        "default": "",
        "description": "Bật để hiện thanh công cụ nhỏ (nút chép công thức) trên khung soạn công thức.",
    },
    {
        "widget": "show_preview",
        "widget_label": "Hiện thanh xem kết quả",
        "widget_type": "Boolean",
        "default": "",
        "description": "Bật để hiện thanh xem trước kết quả ngay dưới khung soạn công thức (nút Chạy và kết quả).",
    },
    {
        "widget": "float_popup",
        "widget_label": "Mở bảng nổi khi bấm vào ô",
        "widget_type": "Boolean",
        "default": "",
        "description": "Bật để bấm vào ô công thức trên bảng con sẽ mở khung soạn nổi to hơn — phù hợp với bảng nhiều dòng, ô nhỏ.",
    },
    {
        "widget": "float_width",
        "widget_label": "Chiều rộng bảng nổi",
        "widget_type": "Text",
        "default": "480px",
        "description": "Chiều rộng khung soạn nổi khi bật “Mở bảng nổi khi bấm vào ô”. Ví dụ 480px.",
    },
    {
        "widget": "float_height",
        "widget_label": "Chiều cao bảng nổi",
        "widget_type": "Text",
        "default": "160px",
        "description": "Chiều cao khung soạn nổi khi bật “Mở bảng nổi khi bấm vào ô”. Ví dụ 160px.",
    },
    {
        "widget": "word_wrap",
        "widget_label": "Tự xuống dòng",
        "widget_type": "Boolean",
        "default": "",
        "description": "Bật để công thức dài tự xuống dòng trong khung soạn thay vì cuộn ngang.",
    },
    {
        "widget": "line_numbers",
        "widget_label": "Hiện số dòng",
        "widget_type": "Boolean",
        "default": "",
        "description": "Bật để hiện số dòng bên trái khung soạn (đồng thời cho phép gấp khối). Hữu ích cho công thức nhiều dòng.",
    },
)

WIDGET_CATALOG = {
    item["widget"]: item for item in FORMULA_WIDGETS + LEGACY_WIDGETS
}
LEGACY_WIDGET_KEYS = frozenset(item["widget"] for item in LEGACY_WIDGETS)


def widget_catalog_payload():
    """Danh mục widget cho phía JS — MỘT BẢN từ `FORMULA_WIDGETS`.

    Trả bản sao (không cho phía gọi sửa hằng số dùng chung) kèm
    `default_value` để form mới điền sẵn giá trị gợi ý.
    """
    payload = []
    for spec in FORMULA_WIDGETS:
        item = dict(spec)
        item["default_value"] = str(spec.get("default") or "")
        payload.append(item)
    return payload


@frappe.whitelist()
def get_formula_field_widgets():
    """API cho form AL Formula Field: danh mục đầy đủ các tuỳ chọn khung soạn.

    Nguồn MỘT BẢN dùng chung với seed/patch (`FORMULA_WIDGETS`). Form mới
    (hoặc bản ghi chưa có dòng widget) gọi API này để tự nạp đủ các dòng vào
    bảng `editor_widgets`; người dùng chỉ còn tích “Bật?” và nhập “Giá trị”,
    ⛔ phải chọn mã tuỳ chọn.
    """
    return widget_catalog_payload()


def _get(row, key, default=None):
    """Đọc field từ dict hoặc object (Document/dòng con)."""
    if row is None:
        return default
    if isinstance(row, dict):
        value = row.get(key, default)
    else:
        value = getattr(row, key, default)
    return default if value is None else value


def _truthy(value):
    if isinstance(value, str):
        return value.strip().lower() not in ("", "0", "false", "no")
    return bool(value)


def build_editor_opts(widget_rows):
    """Dựng dict `editor_opts` từ các dòng `AL Formula Field Widget`.

    - Widget Đúng/Sai: CHỈ ghi `True` khi được tích (không ghi `False` để giữ
      nguyên mặc định của từng đường patchField/initGridField).
    - Widget có giá trị: ghi chuỗi giá trị khi được tích và có giá trị.
    - Ngôn ngữ công thức luôn có mặc định ngầm `formula-builder` (không còn
      dòng cho người dùng sửa); bản ghi cũ có dòng `language` bật giá trị khác
      vẫn thắng để không mất cấu hình đã khai.
    """
    opts = {}
    for row in widget_rows or []:
        key = str(_get(row, "widget", "") or "").strip()
        if not key:
            continue
        if not _truthy(_get(row, "enabled", 0)):
            continue
        spec = WIDGET_CATALOG.get(key) or {}
        kind = spec.get("widget_type") or str(_get(row, "widget_type", "") or "Text")
        if kind == "Boolean":
            opts[key] = True
            continue
        value = _get(row, "value", "")
        text = "" if value is None else str(value).strip()
        if text:
            opts[key] = text
    opts.setdefault("language", DEFAULT_EDITOR_LANGUAGE)
    return opts


def widget_rows_from_editor_opts(opts):
    """Bảng widget ĐẦY ĐỦ (mọi widget trong danh mục) từ JSON `editor_opts` cũ.

    Dùng cho seed và patch chuyển dữ liệu: widget không có trong opts vẫn có
    dòng với `enabled = 0` và giá trị gợi ý (default) để người dùng thấy và
    tự tích. Widget Đúng/Sai có trong opts (truthy) ⇒ `enabled = 1`.

    Riêng `language` (LEGACY_WIDGETS) chỉ sinh dòng khi bản ghi cũ thật sự
    khai giá trị khác mặc định — giữ nguyên cấu hình cũ, còn bản ghi mới
    không còn dòng này.
    """
    opts = opts if isinstance(opts, dict) else {}
    rows = []
    for spec in FORMULA_WIDGETS:
        key = spec["widget"]
        if spec["widget_type"] == "Boolean":
            enabled = 1 if opts.get(key) else 0
            value = ""
        else:
            has_value = key in opts and opts.get(key) not in (None, "")
            enabled = 1 if has_value else 0
            value = str(opts.get(key)) if has_value else str(spec.get("default") or "")
        rows.append({
            "widget": key,
            "widget_label": spec["widget_label"],
            "widget_type": spec["widget_type"],
            "description": spec["description"],
            "enabled": enabled,
            "value": value,
        })
    for spec in LEGACY_WIDGETS:
        key = spec["widget"]
        explicit = opts.get(key)
        text = "" if explicit is None else str(explicit).strip()
        if not text or text == str(spec.get("default") or ""):
            continue
        rows.append({
            "widget": key,
            "widget_label": spec["widget_label"],
            "widget_type": spec["widget_type"],
            "description": spec["description"],
            "enabled": 1,
            "value": text,
        })
    return rows


def _meta_fields(meta):
    """Danh sách field của meta dưới dạng list dict (chịu được cả object/dict)."""
    if meta is None:
        return []
    try:
        fields = (meta.get("fields") if hasattr(meta, "get")
                  else getattr(meta, "fields", None))
    except Exception:
        fields = None
    out = []
    for field in fields or []:
        if isinstance(field, dict):
            out.append({
                "fieldname": field.get("fieldname") or "",
                "fieldtype": field.get("fieldtype") or "",
                "options": field.get("options") or "",
            })
        else:
            out.append({
                "fieldname": getattr(field, "fieldname", "") or "",
                "fieldtype": getattr(field, "fieldtype", "") or "",
                "options": getattr(field, "options", "") or "",
            })
    return out


def _meta_fieldnames(doctype):
    """Tên các field hiện có trong meta của `doctype` (lỗi ⇒ set rỗng)."""
    try:
        fields = _meta_fields(frappe.get_meta(doctype))
    except Exception:
        return set()
    return {f["fieldname"] for f in fields if f.get("fieldname")}


def _doctype_fieldname():
    """Tên cột chứa doctype đích của record `AL Formula Field`."""
    meta_fields = _meta_fieldnames("AL Formula Field")
    for candidate in _DOCTYPE_FIELD_CANDIDATES:
        if candidate in meta_fields:
            return candidate
    # Không đọc được meta (hiếm) → dùng tên theo spec; query sẽ tự báo lỗi
    # và được ghi log ở dưới thay vì đoán bừa.
    return "doctype"


def _parse_editor_opts(raw):
    """`editor_opts` lưu dạng JSON string trong DocType — parse lỗi ⇒ {}.

    Chỉ còn dùng cho bản ghi CŨ chưa chuyển sang bảng widget.
    """
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    try:
        parsed = json.loads(raw)
    except (ValueError, TypeError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def field_names_from_meta(fields):
    """Tên các field có thể chứa công thức, theo đúng thứ tự khai trong meta."""
    out = []
    seen = set()
    for field in fields or []:
        fieldtype = (field.get("fieldtype") if isinstance(field, dict)
                     else getattr(field, "fieldtype", "")) or ""
        if fieldtype not in FORMULA_FIELD_TYPES:
            continue
        name = ((field.get("fieldname") if isinstance(field, dict)
                 else getattr(field, "fieldname", "")) or "").strip()
        if name and name not in seen:
            seen.add(name)
            out.append(name)
    return out


def _find_table_field(parent_fields, child_table):
    """Field bảng con tên `child_table` trên doctype cha; None nếu không có."""
    wanted = (child_table or "").strip()
    if not wanted:
        return None
    for field in parent_fields or []:
        if field.get("fieldname") == wanted \
                and field.get("fieldtype") in ("Table", "Table MultiSelect"):
            return field
    return None


def _resolve_formula_field_options(target_doctype, child_table=None):
    """Danh sách fieldname hợp lệ cho `target_doctype` (+ `child_table`).

    Lỗi chọn sai Doctype / bảng con ⇒ `frappe.throw` câu tiếng Việt thân
    thiện; controller và API dùng chung hàm này.
    """
    target = (target_doctype or "").strip()
    child = (child_table or "").strip()
    if not target:
        frappe.throw("Chọn bảng dữ liệu trước để xem danh sách ô dữ liệu hợp lệ.")
    try:
        parent_meta = frappe.get_meta(target)
    except Exception:
        parent_meta = None
    if parent_meta is None or not getattr(parent_meta, "name", None):
        frappe.throw(
            "Không tìm thấy bảng dữ liệu \"%s\" — chọn lại bảng dữ liệu trong danh sách."
            % target)
    parent_fields = _meta_fields(parent_meta)
    if child:
        table_field = _find_table_field(parent_fields, child)
        if not table_field:
            frappe.throw(
                "Không có bảng con \"%s\" trên bảng dữ liệu \"%s\" (hoặc ô đó "
                "không phải bảng con) — chọn lại Bảng con hoặc để trống "
                "nếu ô công thức nằm trên chính bảng dữ liệu."
                % (child, target))
        child_doctype = (table_field.get("options") or "").strip()
        if not child_doctype:
            frappe.throw(
                "Bảng con \"%s\" chưa trỏ tới bảng dữ liệu nào — sửa lại bảng con "
                "trên bảng dữ liệu \"%s\"." % (child, target))
        try:
            child_meta = frappe.get_meta(child_doctype)
        except Exception:
            child_meta = None
        if child_meta is None or not getattr(child_meta, "name", None):
            frappe.throw(
                "Không tìm thấy bảng dữ liệu của bảng con \"%s\" (\"%s\") — kiểm tra "
                "lại cấu hình bảng con." % (child, child_doctype))
        fields = _meta_fields(child_meta)
    else:
        fields = parent_fields
    return field_names_from_meta(fields)


@frappe.whitelist()
def get_formula_field_options(target_doctype, child_table=None):
    """API cho form AL Formula Field: danh sách Fieldname được phép chọn.

    Args:
        target_doctype: Doctype chứa field công thức (vd "AL Bom Set").
        child_table: tên field bảng con (vd "items"), hoặc rỗng nếu field
            nằm trên chính Doctype.

    Trả list fieldname (theo thứ tự khai trong meta) của bảng con nếu có
    `child_table`, ngược lại của doctype cha. Chỉ gồm các kiểu có thể chứa
    công thức. Chọn sai Doctype / bảng con ⇒ báo lỗi tiếng Việt rõ (client
    hiện thông báo và để danh sách rỗng).
    """
    return _resolve_formula_field_options(target_doctype, child_table)


def _fetch_widget_map(names):
    """`{parent_name: [widget rows]}` cho các record AL Formula Field.

    Trả None khi site CHƯA migrate bảng con (dùng đường cũ `editor_opts`).
    """
    names = [name for name in (names or []) if name]
    if not names:
        return None
    try:
        if not frappe.db.exists("DocType", "AL Formula Field Widget"):
            return None
        rows = frappe.get_all(
            "AL Formula Field Widget",
            filters={"parent": ["in", names]},
            fields=["parent", "widget", "widget_type", "enabled", "value"],
            order_by="parent asc, idx asc",
        ) or []
    except Exception:
        return None
    out = {}
    for row in rows:
        parent = row.get("parent")
        if not parent:
            continue
        out.setdefault(parent, []).append(row)
    return out


@frappe.whitelist()
def get_formula_fields(doctype=None):
    """Trả danh sách field công thức đang bật của `doctype` (rỗng = tất cả).

    Args:
        doctype: lọc theo doctype đang mở (vd "AL Bom Set"). Bỏ trống ⇒ trả
            toàn bộ registry (dùng cho trang quản trị/kiểm tra).

    Lỗi/thiếu doctype `AL Formula Field` (site chưa migrate) ⇒ trả [] và ghi
    log — phía JS đã có hợp đồng "API lỗi thì không làm gì" (không fallback
    danh sách cứng, vì danh sách cứng chính là thứ đang được dẹp bỏ).
    """
    cache = _request_cache()
    cache_key = doctype or "*"
    if cache_key in cache:
        return cache[cache_key]

    if not frappe.db.exists("DocType", "AL Formula Field"):
        # Site chưa migrate bản có doctype này — trả rỗng thay vì ném lỗi
        # (form vẫn mở được, chỉ chưa có autocomplete nâng cao).
        cache[cache_key] = []
        return []

    filters = {"is_active": 1}
    doctype_field = _doctype_fieldname()
    if doctype:
        filters[doctype_field] = doctype

    # Chỉ xin cột còn có trong metadata: site đã migrate bỏ `id_field` /
    # `editor_opts` thì cột có thể chưa tồn tại ở site cài mới.
    meta_fields = _meta_fieldnames("AL Formula Field")
    query_fields = [doctype_field, "name", "child_table", "fieldname",
                    "sort_order"]
    for optional in ("editor_opts", "id_field"):
        if optional in meta_fields:
            query_fields.append(optional)
    # `target_doctype` có thể trùng tên với doctype_field khi field đổi tên —
    # loại cột trùng trước khi hỏi DB.
    query_fields = list(dict.fromkeys(query_fields))

    try:
        rows = frappe.get_all(
            "AL Formula Field",
            filters=filters,
            fields=query_fields,
            order_by="sort_order asc, %s asc, fieldname asc" % doctype_field,
        ) or []
    except Exception:
        # Bảng thiếu cột (migrate dở) / lỗi DB — ghi log đủ context, trả rỗng.
        frappe.log_error(
            frappe.get_traceback(),
            title="AlumGlass get_formula_fields failed: %s" % (doctype or "*"),
        )
        cache[cache_key] = []
        return []

    widget_map = _fetch_widget_map([row.get("name") for row in rows])

    result = []
    for row in rows:
        row_name = row.get("name")
        if widget_map is not None and row_name in widget_map:
            editor_opts = build_editor_opts(widget_map.get(row_name))
        else:
            # Tương thích ngược: site chưa migrate hoặc record cũ chưa có dòng
            # widget ⇒ đọc JSON `editor_opts` nếu cột còn.
            editor_opts = _parse_editor_opts(row.get("editor_opts"))
        result.append({
            "doctype": row.get(doctype_field) or "",
            "child_table": row.get("child_table") or "",
            "fieldname": row.get("fieldname") or "",
            "id_field": row.get("id_field") or "slug",
            "editor_opts": editor_opts,
            "sort_order": row.get("sort_order") or 0,
        })

    cache[cache_key] = result
    return result


def get_formula_fieldnames(doctype, child_table="items"):
    """Tên các field công thức của `doctype`, ĐÚNG thứ tự `sort_order`.

    Hàm THUẦN (⛔ whitelist) — dùng chung cho phía máy chủ, đặc biệt là
    engine `bom_orchestrator.b3_build_formulas`. Nhờ vậy "field nào là field
    công thức" chỉ còn ĐÚNG MỘT nhà: `AL Formula Field`.

    Trước đây engine đọc danh sách riêng `AL Bom Set.formula_fieldnames`
    rồi rơi về `DEFAULT_FORMULA_FIELDS` viết cứng — 3 danh sách cùng trả lời
    một câu, lệch nhau mà không ai thấy (thiết kế "gộp nơi cấu hình biến và
    tính toán", mục B1).

    Lọc đúng như editor: `is_active = 1` (do `get_formula_fields`) và
    `child_table == child_table` (mặc định `"items"` — bảng con dòng BOM).
    Trùng fieldname (dữ liệu cũ khai 2 lần) ⇒ giữ lần xuất hiện đầu.

    Trả `[]` khi site chưa migrate / bảng `AL Formula Field` chưa có / lỗi
    đọc — ⛔ hàm này KHÔNG tự chọn danh sách dự phòng: engine phải thấy rỗng
    để KÊU (rơi lưới an toàn phải có cảnh báo, ⛔ im lặng).
    """
    names = []
    seen = set()
    for row in get_formula_fields(doctype):
        if (row.get("child_table") or "") != (child_table or ""):
            continue
        fieldname = (row.get("fieldname") or "").strip()
        if not fieldname or fieldname in seen:
            continue
        seen.add(fieldname)
        names.append(fieldname)
    return names
