"""Bộ nạp CHUNG cho biến theo dòng (B3a).

Trước bản vá, muốn có một biến theo dòng mới phải sửa 6 danh sách cứng trong
`bom_orchestrator` (weight, price, glass, material…) — thêm biến là phải nhờ
DEV. Module này đọc định nghĩa từ `AL Variable Library`
(`group_label = Row Literals`) và lấy giá trị theo `source_doctype` +
`source_field`.

PHẠM VI AN TOÀN (quan trọng — đọc trước khi sửa):
  · Hàm ở đây chỉ **điền tên CÒN THIẾU** trong `lit`. Tên đã có (17 literal
    lõi do engine dựng) ⛔ bị ghi đè ⇒ số tiền hiện tại **không đổi**.
  · Nguồn không xác định/không có field ⇒ trả `None` + lý do; caller ⛔ gán 0
    (0 là giá trị thật, gán 0 che mất lỗi cấu hình).
  · Đây là lớp THUẦN (không DB): orchestrator tự dựng `sources` từ dữ liệu đã
    nạp, nhờ vậy test được bằng bộ nhớ.
"""


def collect_defs(rows, require_source=True):
    """Lọc định nghĩa dùng được từ dòng `AL Variable Library`.

    Trả list `{name, label, source_doctype, source_field, source_link_field,
    var_type, default_value, usage, scope}` — bỏ dòng thiếu tên hoặc thiếu
    nguồn (không đoán). `require_source=False` giữ cả biến không khai nguồn
    (đọc trực tiếp field cùng tên trên dòng) cho resolver tổng quát.
    """
    defs = []
    for row in rows or []:
        name = str(row.get("var_name") or row.get("name") or "").strip()
        doctype = str(row.get("source_doctype") or "").strip()
        field = str(row.get("source_field") or "").strip()
        if not name:
            continue
        if require_source and (not doctype or not field):
            continue
        defs.append({
            "name": name,
            "label": row.get("var_label") or row.get("label") or name,
            "source_doctype": doctype,
            "source_field": field,
            "source_link_field": str(
                row.get("source_link_field") or "").strip(),
            "var_type": str(row.get("var_type") or "").strip(),
            "default_value": row.get("default_value"),
            "usage": row.get("usage") or "",
            "scope": row.get("scope") or "",
            "is_active": row.get("is_active"),
        })
    return defs


def _resolve_dotted(mapping, path):
    """Đọc field/path `a.b` từ dict; trả `(value, found)`."""
    path = str(path or "").strip()
    if not path or not isinstance(mapping, dict):
        return None, False
    if path in mapping:
        return mapping.get(path), True
    current = mapping
    for part in path.split("."):
        if not isinstance(current, dict) or part not in current:
            return None, False
        current = current.get(part)
    return current, True


def resolve_value(def_row, sources):
    """`(giá trị, lý do_thiếu)` cho 1 định nghĩa; `(None, "")` khi đủ.

    `sources` = `{tên doctype: dict field → giá trị}` do caller dựng từ dữ
    liệu đã prefetch (không truy vấn DB ở đây). Hỗ trợ `source_field` dạng
    đường dẫn `a.b` (field lồng trong bản ghi nguồn) — tra bất kỳ field nào.
    """
    doctype = str(def_row.get("source_doctype") or "").strip()
    field = str(def_row.get("source_field") or "").strip()
    if not doctype:
        return None, "khong_co_nguon"
    src = sources.get(doctype)
    if src is None:
        return None, "khong_co_nguon:%s" % doctype
    if field and _resolve_dotted(src, field)[1]:
        return _resolve_dotted(src, field)[0], ""
    if field and "." not in field and field in src:
        return src.get(field), ""
    if field:
        return None, "thieu_field:%s.%s" % (doctype, field)
    return src, ""


def fill_literals(lit, defs, sources):
    """Điền biến thiếu vào `lit` (sửa tại chỗ). Trả `(lit, missing)`.

    `missing` = list `{name, label, reason}` — caller ghi cảnh báo
    `bien_chua_co_o_buoc:<tên>:<bước>`, ⛔ im lặng.
    """
    missing = []
    for def_row in defs or []:
        name = def_row["name"]
        if name in lit:
            # Tên lõi đã có giá trị từ engine — ⛔ ghi đè (giữ số tiền cũ).
            continue
        value, reason = resolve_value(def_row, sources)
        if reason:
            missing.append({
                "name": name,
                "label": def_row.get("label") or name,
                "reason": reason,
            })
            continue
        lit[name] = value
    return lit, missing
