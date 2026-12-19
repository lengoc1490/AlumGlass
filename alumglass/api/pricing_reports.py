"""Báo cáo & bản in cho trang Tính giá và báo giá (pricing-center).

Gồm 6 báo cáo lấy từ dữ liệu tính giá THẬT của từng dòng (⛔ bịa số):
  - print     : Bản in báo giá gửi khách hàng.
  - materials : Tổng hợp chi tiết vật tư theo nhóm (nhôm / kính / phụ kiện / VTP).
  - cost      : Phân tích nhóm chi phí theo sản phẩm (pivot ngang).
  - aluminum  : Tổng hợp nhôm — danh sách cắt 1D (không gom giữa các sản phẩm).
  - glass     : Tổng hợp kính — danh sách cắt (không gom giữa các sản phẩm).
  - hardware  : Tổng hợp phụ kiện & vật tư phụ (gom theo mã vật tư).

Hai đường dùng chung một bộ dựng HTML:
  1. Trang Tính giá gọi `get_quote_report` (xem trước / in / xuất PDF từ các dòng
     đang tính trên màn hình).
  2. Print Format của Quotation gọi `render_quotation_print_html` /
     `render_quotation_report_html` — đọc lại chứng từ đã lưu, ⛔ tính lại giá.

Mọi hàm đều kiểm quyền, giới hạn kích thước đầu vào và escape toàn bộ chữ do
người dùng nhập trước khi dựng HTML.
"""

import html
import json
import re

import frappe
from frappe import _
from frappe.utils import flt, getdate

REPORT_TITLES = {
    "print": _("Bản in báo giá khách hàng"),
    "materials": _("Tổng hợp chi tiết vật tư"),
    "cost": _("Phân tích nhóm chi phí theo sản phẩm"),
    "aluminum": _("Tổng hợp nhôm — danh sách cắt 1D"),
    "glass": _("Tổng hợp kính — danh sách cắt"),
    "hardware": _("Tổng hợp phụ kiện & vật tư phụ"),
}
ALLOWED_REPORT_TYPES = tuple(REPORT_TITLES.keys())

#: Nhóm vật tư theo thứ tự hiển thị trong báo cáo vật tư.
MATERIAL_GROUPS = (
    ("VL_NHOM", _("Nhôm"), "m"),
    ("VL_KINH", _("Kính"), "m²"),
    ("VL_PK", _("Phụ kiện"), "bộ"),
    ("VL_VTP", _("Vật tư phụ (VTP)"), "bộ"),
)

#: Tên nhóm dự phòng khi chưa đọc được AL Cost Bucket (⛔ phơi mã kỹ thuật).
DEFAULT_BUCKET_LABELS = {
    "VL_NHOM": _("Vật liệu nhôm"),
    "VL_KINH": _("Vật liệu kính"),
    "VL_PK": _("Phụ kiện"),
    "VL_VTP": _("Vật tư phụ"),
    "NC_SX": _("Nhân công sản xuất"),
    "NC_LD": _("Nhân công lắp đặt"),
    "NC": _("Nhân công"),
    "OH": _("Chi phí chung"),
    "MAY": _("Máy"),
    "GIA_THANH": _("Giá thành"),
    "PROFIT": _("Lợi nhuận"),
    "LOI_NHUAN": _("Lợi nhuận"),
    "GIA_BAN": _("Giá bán chưa VAT"),
    "GIA_VAT": _("Giá bán đã VAT"),
}

#: Nhãn tiếng Việt cho các giá trị Select hay gặp trong tham số BOM.
#: ⛔ phơi mã thô (IMPORT, POWDER_COATED…) ra màn hình / bản in khách.
ENUM_LABELS = {
    "IMPORT": _("Nhập khẩu"),
    "DOMESTIC": _("Trong nước"),
    "POWDER_COATED": _("Sơn tĩnh điện"),
    "ANODIZED": _("Anodized"),
    "WOOD_GRAIN": _("Vân gỗ"),
}

#: Nhãn đọc được cho giá trị «Nơi cấp» (CT/NM); giá trị khác giữ nguyên nguyên văn.
SUPPLIER_LOCATION_LABELS = {
    "CT": _("Công ty"),
    "NM": _("Nhà máy"),
}


def supplier_location_label(value):
    """Nhãn Nơi cấp dùng chung cho màn/báo cáo/in/Excel (CT → Công ty, NM → Nhà máy)."""
    text = str(value or "").strip()
    if not text:
        return ""
    return SUPPLIER_LOCATION_LABELS.get(text.upper(), text)


#: Biến kỹ thuật nội bộ — ⛔ đưa vào mô tả/ bản in khách.
TECHNICAL_PARAM_KEYS = {
    "glass_master", "glass_master_map", "color_master_map", "aluminum_color",
    "accessory_set", "extra_vars", "brand", "profile_system", "cost_template",
}

_KNOWN_COST_LABELS = {
    "GIA_BAN": _("Giá bán chưa VAT"),
    "GIA_VAT": _("Giá bán đã VAT"),
    "GIA_THANH": _("Tổng chi phí"),
    "TONG_CHI_PHI": _("Tổng chi phí"),
    "LOI_NHUAN": _("Lợi nhuận"),
    "PROFIT": _("Lợi nhuận"),
    "TONG_VL": _("Vật liệu"),
    "TONG_NC": _("Nhân công"),
    "TONG_OH": _("Chi phí chung"),
    "VAT": _("Thuế GTGT"),
    "THUE": _("Thuế"),
}

_MAX_ROWS = 200
_MAX_PAYLOAD_BYTES = 12 * 1024 * 1024


# ══════════════════════════════════════════════════════════════════════════
# Tiện ích số / chữ / HTML
# ══════════════════════════════════════════════════════════════════════════
def _num(value):
    if value in (None, "", "None"):
        return 0.0
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(" ", "")
    if not text:
        return 0.0
    if "," in text and "." not in text:
        text = text.replace(",", ".")
    text = text.replace(",", "")
    try:
        return float(text)
    except (TypeError, ValueError):
        return 0.0


def _num_or_none(value):
    if value in (None, "", "None"):
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    text = str(value).strip().replace(" ", "")
    if not text:
        return None
    if "," in text and "." not in text:
        text = text.replace(",", ".")
    text = text.replace(",", "")
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def _fmt_num(value, decimals=0):
    n = _num(value)
    if decimals <= 0:
        text = "{:,.0f}".format(n)
    else:
        text = "{:,.{d}f}".format(n, d=decimals)
    # Quy ước Việt Nam: chấm hàng nghìn, phẩy thập phân.
    return text.replace(",", "_").replace(".", ",").replace("_", ".")


def _currency_suffix(currency):
    code = str(currency or "VND").strip().upper()
    if not code or code in ("VND", "VNĐ", "VNDONG"):
        return "đ"
    return code


def _fmt_money(value, currency="VND"):
    return _fmt_num(value, 0) + " " + _currency_suffix(currency)


def _fmt_date(value):
    if not value:
        return ""
    try:
        return getdate(value).strftime("%d/%m/%Y")
    except Exception:
        return str(value)


def _esc(value):
    return html.escape("" if value is None else str(value), quote=True)


def _nl2br(text):
    return _esc(text).replace("\n", "<br>")


def _html_to_text(raw):
    """Đổi mô tả HTML (Quotation Item.description) sang chữ thuần nhiều dòng."""
    if raw is None:
        return ""
    text = str(raw)
    text = re.sub(r"(?is)<\s*br\s*/?\s*>", "\n", text)
    text = re.sub(r"(?is)</\s*(p|div|li|tr|h[1-6])\s*>", "\n", text)
    text = re.sub(r"(?is)<\s*li[^>]*>", "- ", text)
    text = re.sub(r"(?s)<[^>]+>", "", text)
    text = html.unescape(text)
    lines = [re.sub(r"[ \t\r\f\v]+", " ", ln).strip() for ln in text.split("\n")]
    return "\n".join(ln for ln in lines if ln)


def _enum_label(value):
    """Nhãn tiếng Việt cho giá trị Select; fallback đọc được, ⛔ mã thô."""
    text = str(value if value is not None else "").strip()
    if not text:
        return ""
    mapped = ENUM_LABELS.get(text.upper())
    if mapped:
        return mapped
    # Giá trị đã là chữ người đọc (có dấu / có khoảng trắng) ⇒ giữ nguyên.
    if re.search(r"[^\x00-\x7f]", text) or " " in text:
        return text
    # Mã kiểu SNAKE_CASE / ALLCAPS ⇒ đổi thành chữ thường dễ đọc, không lộ mã.
    if re.fullmatch(r"[A-Z0-9_\-]+", text):
        words = [w for w in re.split(r"[_\-]+", text) if w]
        if not words:
            return text
        human = " ".join(w.lower() for w in words)
        return human[:1].upper() + human[1:]
    return text


def _sanitize_enum_text(text):
    """Thay mã enum đã biết trong chuỗi tham số bằng nhãn tiếng Việt."""
    raw = str(text or "")
    if not raw:
        return ""
    for code, label in ENUM_LABELS.items():
        raw = re.sub(r"(?<![A-Za-z0-9_])" + re.escape(code) + r"(?![A-Za-z0-9_])", label, raw)
    return raw


def _is_technical_key(key):
    clean = str(key or "").strip().lower().replace(" ", "_")
    return bool(clean) and (
        clean.startswith("_") or clean in TECHNICAL_PARAM_KEYS or clean.endswith("_map")
    )


def _strip_technical_lines(text):
    """Bỏ mục tham số kỹ thuật nội bộ (cả đoạn «·») khỏi mô tả gửi khách."""
    lines = []
    for line in str(text or "").split("\n"):
        stripped = line.strip()
        if not stripped:
            continue
        parts = [p.strip() for p in stripped.split(" · ")] if " · " in stripped else [stripped]
        kept = []
        for part in parts:
            if not part:
                continue
            if ":" in part:
                key = part.split(":", 1)[0]
                if _is_technical_key(key):
                    continue
            kept.append(_sanitize_enum_text(part))
        if kept:
            lines.append(" · ".join(kept))
    return "\n".join(lines)


def _parse_json_obj(value):
    if isinstance(value, dict):
        return value
    if isinstance(value, list):
        return {"lines": value}
    if not value or not isinstance(value, str):
        return {}
    try:
        data = json.loads(value)
    except (TypeError, ValueError):
        return {}
    if isinstance(data, dict):
        return data
    if isinstance(data, list):
        return {"lines": data}
    return {}


def _safe_image_url(url):
    """Chỉ nhận URL ảnh http(s) hoặc đường dẫn tương đối bắt đầu bằng `/`."""
    text = str(url or "").strip()
    if not text:
        return ""
    if text.startswith("//"):
        text = "https:" + text
    if re.match(r"^https?://", text, flags=re.I):
        return text
    if text.startswith("/"):
        return text
    return ""


def _absolute_image_url(url):
    clean = _safe_image_url(url)
    if not clean:
        return ""
    if clean.startswith("http://") or clean.startswith("https://"):
        return clean
    try:
        from frappe.utils import get_url
        base = get_url()
        if base:
            return base.rstrip("/") + "/" + clean.lstrip("/")
    except Exception:
        pass
    return clean


# ══════════════════════════════════════════════════════════════════════════
# Chuẩn hoá dữ liệu dòng
# ══════════════════════════════════════════════════════════════════════════
def _bucket_group(code):
    c = str(code or "").strip().upper()
    if c in ("VL_NHOM", "NHOM"):
        return "VL_NHOM"
    if c in ("VL_KINH", "KINH"):
        return "VL_KINH"
    if c in ("VL_PK", "PK", "PHU_KIEN"):
        return "VL_PK"
    if c in ("VL_VTP", "VTP", "VAT_TU_PHU"):
        return "VL_VTP"
    return c


def _bucket_label(code, bucket_labels=None):
    group = _bucket_group(code)
    for key, label, _uom in MATERIAL_GROUPS:
        if key == group:
            return label
    labels = bucket_labels or {}
    return labels.get(code) or labels.get(group) or DEFAULT_BUCKET_LABELS.get(
        code, _("Nhóm vật tư khác")
    )


def _line_total_qty(line):
    total = _num_or_none(line.get("total_qty"))
    if total is None:
        qty = _num(line.get("qty"))
        unit_qty = _num_or_none(line.get("unit_qty"))
        total = qty * (unit_qty if unit_qty is not None else 1)
    return total


def _line_amount(line, row_qty):
    unit_price = _num(line.get("unit_price"))
    line_total = _num_or_none(line.get("line_total"))
    if line_total is None:
        line_total = _line_total_qty(line) * unit_price
    return line_total * row_qty


def _line_qty_total(line, row_qty, use_unit_qty=False):
    if use_unit_qty:
        base = _line_total_qty(line)
    else:
        base = _num(line.get("qty"))
        if base <= 0 and _line_total_qty(line) > 0:
            base = 1
    return base * row_qty


def _line_name(line):
    return str(
        line.get("item_name")
        or line.get("line_label")
        or line.get("line_name")
        or line.get("name")
        or line.get("item_code")
        or ""
    ).strip() or _("Vật tư")


def _fmt_dimension_value(value):
    """Hiển thị số đo theo quy ước Việt Nam; rỗng/0 ⇒ chuỗi rỗng."""
    if value in (None, ""):
        return ""
    n = _num_or_none(value)
    if n is None:
        return str(value).strip()
    if abs(n) < 1e-12:
        return ""
    if abs(n - round(n)) < 1e-9:
        return _fmt_num(n, 0)
    return _fmt_num(n, 3).rstrip("0").rstrip(",")


def _extract_dimensions(row, vars_dict):
    """Tách kích thước thành 2 cột Rộng / Cao (mm).

    Nguồn ưu tiên: danh sách `sizes` → biến W/H → chuỗi `dimensions`
    (đã có sẵn trên dòng Pricing Center). Không bịa số khi thiếu.
    """
    width = height = None
    sizes = row.get("sizes")
    if isinstance(sizes, list):
        for item in sizes:
            if not isinstance(item, dict):
                continue
            key = " ".join(
                str(item.get(k) or "") for k in ("var_name", "label", "var_label")
            ).lower()
            val = item.get("value")
            if val in (None, ""):
                continue
            if re.search(r"rộng|width|\bw\b|^w_", key) and not re.search(r"cao|height", key):
                if width is None:
                    width = val
            elif re.search(r"cao|height|\bh\b|^h_", key):
                if height is None:
                    height = val
    if isinstance(vars_dict, dict):
        if width is None:
            for k in ("W_mm", "width", "w"):
                if vars_dict.get(k) not in (None, ""):
                    width = vars_dict.get(k)
                    break
        if height is None:
            for k in ("H_mm", "height", "h"):
                if vars_dict.get(k) not in (None, ""):
                    height = vars_dict.get(k)
                    break
    if width is None or height is None:
        text = str(row.get("dimensions") or "").strip()
        m = re.match(
            r"^\s*([0-9][0-9\.,]*)\s*(?:x|" + "\u00d7" + r"|\*)\s*([0-9][0-9\.,]*)",
            text, flags=re.I,
        )
        if m:
            if width is None:
                width = m.group(1)
            if height is None:
                height = m.group(2)
    return _fmt_dimension_value(width), _fmt_dimension_value(height)


def _row_dimension_text(row, vars_dict):
    sizes = row.get("sizes")
    if isinstance(sizes, list):
        width = height = None
        unit = ""
        for item in sizes:
            if not isinstance(item, dict):
                continue
            key = " ".join(
                str(item.get(k) or "") for k in ("var_name", "label", "var_label")
            ).lower()
            val = item.get("value")
            if val in (None, ""):
                continue
            if re.search(r"rộng|width|\bw\b|^w_", key) and not re.search(r"cao|height", key):
                if width is None:
                    width = val
                    unit = unit or str(item.get("unit") or "")
            elif re.search(r"cao|height|\bh\b|^h_", key):
                if height is None:
                    height = val
                    unit = unit or str(item.get("unit") or "")
        if width is not None and height is not None:
            suffix = (" " + unit) if unit and re.search(r"mm|cm|m$", unit, re.I) else ""
            return "{0} \u00d7 {1}{2}".format(width, height, suffix if "mm" in suffix else "")
    if isinstance(vars_dict, dict):
        width = vars_dict.get("W_mm") or vars_dict.get("width") or vars_dict.get("w")
        height = vars_dict.get("H_mm") or vars_dict.get("height") or vars_dict.get("h")
        if width not in (None, "") and height not in (None, ""):
            return "{0} \u00d7 {1} mm".format(width, height)
    return _sanitize_enum_text(str(row.get("params_text") or "").strip())


def _is_code_like(value):
    """Giá trị trông như mã kỹ thuật (ALLCAPS / có số / gạch dưới) — ⛔ đưa thẳng ra người dùng."""
    text = str(value or "").strip()
    if not text:
        return False
    if re.search(r"[^\x00-\x7f]", text) or " " in text:
        return False
    if re.search(r"[A-Za-z]", text) and text == text.upper():
        return True
    return bool(re.search(r"[_\d]", text))


def _display_value(value):
    """Chuẩn hoá giá trị hiển thị: bỏ mục kỹ thuật, đổi mã enum đã biết."""
    text = _strip_technical_lines(str(value or "").strip())
    return _sanitize_enum_text(text).strip()


def _is_glass_line(line):
    """Dòng kính theo đúng dấu hiệu màn Pricing Center dùng (`row_summary_text`)."""
    if not isinstance(line, dict):
        return False
    if line.get("is_glass_row"):
        return True
    if str(line.get("glass_master") or "").strip():
        return True
    if str(line.get("glass_type") or "").strip():
        return True
    if _num(line.get("glass_thick")) > 0 or _num(line.get("total_thick_mm")) > 0:
        return True
    return False


def _glass_line_label(line, glass_names=None):
    """Tên kính đọc được của 1 dòng kết quả; ⛔ trả mã kỹ thuật thô."""
    line = line if isinstance(line, dict) else {}
    names = glass_names or {}
    master_name = _display_value(line.get("glass_master_name"))
    if master_name and not _is_code_like(master_name):
        return master_name
    code = str(line.get("glass_master") or "").strip()
    if code and names.get(code):
        resolved = _display_value(names.get(code))
        if resolved and not _is_code_like(resolved):
            return resolved
    for key in ("item_name", "line_label", "line_name", "glass_type_name"):
        text = _display_value(line.get(key))
        if text and not _is_code_like(text):
            return text
    glass_type = _display_value(line.get("glass_type"))
    if glass_type:
        if names.get(glass_type):
            return _display_value(names[glass_type])
        if not _is_code_like(glass_type):
            return glass_type
        human_type = _enum_label(glass_type)
        if human_type and not _is_code_like(human_type):
            return human_type
    glass_master = _display_value(line.get("glass_master"))
    if glass_master:
        if names.get(line.get("glass_master")):
            return _display_value(names[line.get("glass_master")])
        if not _is_code_like(glass_master):
            return glass_master
    return ""


def _split_glass_codes(value):
    """Tách chuỗi nhiều mã kính (thường gặp `A, B`) hoặc trả danh sách 1 phần tử."""
    raw = str(value or "").strip()
    if not raw:
        return []
    if "," in raw:
        return [part.strip() for part in raw.split(",") if part.strip()]
    return [raw]


def _row_glass_summary(row, vars_dict=None, result=None, glass_names=None):
    """Diễn giải phần kính: `glass_summary` → dòng kính trong kết quả → vars."""
    data = row if isinstance(row, dict) else {}
    names = glass_names or {}
    explicit = str(data.get("glass_summary") or data.get("glass_summary_text") or "").strip()
    if explicit:
        bits = []
        for part in _split_glass_codes(explicit):
            resolved = names.get(part) or part
            text = _display_value(resolved)
            if text and not _is_code_like(text) and text not in bits:
                bits.append(text)
        if bits:
            return ", ".join(bits)
    result = result if isinstance(result, dict) else {}
    found = []
    seen = set()
    for line in result.get("lines") or []:
        if not _is_glass_line(line):
            continue
        text = _glass_line_label(line, names)
        if text and text.casefold() not in seen:
            seen.add(text.casefold())
            found.append(text)
    if found:
        return ", ".join(found)
    # Dự phòng từ biến: bản đồ kính theo vị trí / kính chọn chung.
    codes = []
    vars_dict = vars_dict if isinstance(vars_dict, dict) else {}
    glass_map = vars_dict.get("glass_master_map")
    if isinstance(glass_map, dict):
        for value in glass_map.values():
            for part in _split_glass_codes(value):
                if part and part not in codes:
                    codes.append(part)
    for part in _split_glass_codes(vars_dict.get("glass_master")):
        if part and part not in codes:
            codes.append(part)
    found = []
    seen = set()
    for code in codes:
        resolved = names.get(code)
        text = _display_value(resolved if resolved else code)
        if text and not _is_code_like(text) and text.casefold() not in seen:
            seen.add(text.casefold())
            found.append(text)
    return ", ".join(found)


def _row_accessory_refs(row, vars_dict=None):
    """Các nguồn mã bộ phụ kiện của dòng (ưu tiên dữ liệu dòng → biến)."""
    data = row if isinstance(row, dict) else {}
    refs = []
    for key in ("accessory_set", "accessory_set_name"):
        value = _display_value(data.get(key))
        if value and value not in refs:
            refs.append(value)
    vars_dict = vars_dict if isinstance(vars_dict, dict) else {}
    for key in ("_accessory_set", "accessory_set", "accessory_set_name"):
        value = str(vars_dict.get(key) or "").strip()
        if value and value not in refs:
            refs.append(value)
    return refs


def _row_accessory_summary(row, vars_dict=None, accessory_names=None, extra_refs=None):
    """Diễn giải phần phụ kiện (bộ phụ kiện); ⛔ phơi mã chưa có tên."""
    names = accessory_names or {}
    refs = _row_accessory_refs(row, vars_dict)
    for value in extra_refs or []:
        value = str(value or "").strip()
        if value and value not in refs:
            refs.append(value)
    found = []
    seen = set()
    for ref in refs:
        mapped = names.get(ref)
        if mapped:
            text = _display_value(mapped)
        elif _is_code_like(ref):
            continue
        else:
            text = _display_value(ref)
        if text and not _is_code_like(text) and text.casefold() not in seen:
            seen.add(text.casefold())
            found.append(text)
    return ", ".join(found)


def _row_display_extras(row, vars_dict=None, result=None, glass_names=None,
                        accessory_names=None, extra_accessory_refs=None):
    """Tên kính + bộ phụ kiện hiển thị của một dòng (nguồn chung cho báo cáo/Excel)."""
    data = row if isinstance(row, dict) else {}
    if vars_dict is None:
        vars_dict = _parse_json_obj(data.get("al_bom_vars"))
        if not vars_dict and isinstance(data.get("vars"), dict):
            vars_dict = data.get("vars")
    if result is None:
        result = data.get("result")
        if not isinstance(result, dict):
            result = _parse_json_obj(result) or _parse_json_obj(data.get("al_bom_result"))
    glass_text = _row_glass_summary(data, vars_dict, result, glass_names)
    accessory_text = _row_accessory_summary(
        data, vars_dict, accessory_names, extra_refs=extra_accessory_refs
    )
    return glass_text, accessory_text


def _split_description_params(raw_desc):
    """Tách «Thông số: …» khỏi mô tả HTML đã lưu nếu có nội dung mô tả phía trước."""
    text = _html_to_text(raw_desc)
    if not text:
        return "", ""
    marker = re.search(r"(?im)^\s*thông\s+số\s*:\s*", text)
    if not marker:
        return text, ""
    before = text[:marker.start()].strip()
    after = text[marker.end():].strip()
    if not before:
        return text, ""
    return before, after


def _compact_text(text):
    return re.sub(r"\s+", " ", str(text or "")).strip().casefold()


def _compose_full_description(raw_desc, name, params_text="", glass_text="", accessory_text=""):
    """Diễn giải đầy đủ cho bản in/báo cáo: tên SP + mô tả + kính + phụ kiện + thông số.

    Dùng CHUNG một nguồn cho mọi báo cáo/Excel (⛔ rút gọn lệch giữa các màn/in).
    Phần tham số kỹ thuật nội bộ đã bị lọc bởi `_strip_technical_lines`.
    """
    desc = _html_to_text(raw_desc) if raw_desc else ""
    desc = _strip_technical_lines(desc)
    item_name = _strip_technical_lines(str(name or "").strip())
    if item_name and desc:
        if _compact_text(item_name) not in _compact_text(desc):
            desc = item_name + "\n" + desc
    elif item_name and not desc:
        desc = item_name

    def _append_labeled(base, label, value):
        text = _strip_technical_lines(_sanitize_enum_text(str(value or "").strip()))
        if not text or _is_code_like(text):
            return base
        prefix = label + ":"
        line = text if text.casefold().startswith(prefix.casefold()) else "{0} {1}".format(prefix, text)
        # ⛔ lặp lại dòng đã có trong mô tả (vd dữ liệu lưu đã gồm Kính/Phụ kiện).
        if _compact_text(line) in _compact_text(base):
            return base
        return (base + "\n" + line).strip() if base else line

    desc = _append_labeled(desc, _("Kính"), glass_text)
    desc = _append_labeled(desc, _("Phụ kiện"), accessory_text)

    params = _strip_technical_lines(str(params_text or "").strip())
    if params:
        compact_desc = _compact_text(desc)
        compact_params = _compact_text(params)
        if compact_params and compact_params not in compact_desc:
            params_line = _("Thông số: {0}").format(params)
            desc = (desc + "\n" + params_line).strip() if desc else params_line
    return desc


def compose_row_description(row, index=0):
    """Diễn giải đầy đủ từ 1 dòng thô (Quotation/Pricing Center/Excel)."""
    data = row if isinstance(row, dict) else {}
    item_name = str(
        data.get("item_name") or data.get("product_name") or data.get("product_code")
        or data.get("item_code") or ""
    ).strip()
    if not item_name:
        item_name = _("Sản phẩm {0}").format(index + 1)
    raw_desc = data.get("description")
    params_text = data.get("params_text")
    if not params_text and raw_desc:
        split_desc, split_params = _split_description_params(raw_desc)
        if split_params:
            raw_desc, params_text = split_desc, split_params
    glass_text, accessory_text = _row_display_extras(data)
    return _compose_full_description(raw_desc, item_name, params_text, glass_text, accessory_text)


def _load_glass_name_map(codes):
    """Tra tên kính từ `AL Glass Master` theo lô; lỗi/thiếu ⇒ {} (chịu lỗi)."""
    names = {}
    wanted = sorted({str(c).strip() for c in codes or [] if str(c or "").strip()})[:500]
    if not wanted:
        return names
    found = []
    try:
        found = frappe.get_all(
            "AL Glass Master",
            filters={"name": ["in", wanted]},
            fields=["name", "glass_name", "item_code"],
            limit_page_length=500,
        ) or []
    except Exception:
        found = []
    for item in found:
        name = str(item.get("glass_name") or "").strip()
        if not name:
            continue
        for key in (item.get("name"), item.get("item_code")):
            key = str(key or "").strip()
            if key:
                names[key] = name
    missing = [code for code in wanted if code not in names]
    if missing:
        try:
            found = frappe.get_all(
                "AL Glass Master",
                filters={"item_code": ["in", missing]},
                fields=["name", "glass_name", "item_code"],
                limit_page_length=500,
            ) or []
        except Exception:
            found = []
        for item in found:
            name = str(item.get("glass_name") or "").strip()
            if not name:
                continue
            for key in (item.get("name"), item.get("item_code")):
                key = str(key or "").strip()
                if key:
                    names[key] = name
    return names


def _load_accessory_name_map(refs):
    """Tra tên bộ phụ kiện từ `AL Accessory Set` theo lô; lỗi/thiếu ⇒ {}."""
    names = {}
    wanted = sorted({str(r).strip() for r in refs or [] if str(r or "").strip()})[:500]
    if not wanted:
        return names
    try:
        found = frappe.get_all(
            "AL Accessory Set",
            filters={"name": ["in", wanted]},
            fields=["name", "set_code", "set_name"],
            limit_page_length=500,
        ) or []
    except Exception:
        found = []
    for item in found:
        name = str(item.get("set_name") or "").strip()
        if not name:
            continue
        for key in (item.get("name"), item.get("set_code")):
            key = str(key or "").strip()
            if key:
                names[key] = name
    missing = [ref for ref in wanted if ref not in names]
    if missing:
        try:
            found = frappe.get_all(
                "AL Accessory Set",
                filters={"set_code": ["in", missing]},
                fields=["name", "set_code", "set_name"],
                limit_page_length=500,
            ) or []
        except Exception:
            found = []
        for item in found:
            name = str(item.get("set_name") or "").strip()
            if not name:
                continue
            for key in (item.get("name"), item.get("set_code")):
                key = str(key or "").strip()
                if key:
                    names[key] = name
    return names


def enrich_rows_display(rows):
    """Bổ sung tên kính/bộ phụ kiện đọc được cho các dòng (1 lô, chịu lỗi).

    Dùng chung cho báo cáo, bản in và Excel: thay mã kỹ thuật bằng tên thật
    từ danh mục (`AL Glass Master`, `AL Accessory Set`, mặc định trên `AL BOM`).
    """
    if not isinstance(rows, list):
        return rows
    copies = [dict(r) if isinstance(r, dict) else r for r in rows]
    glass_codes = set()
    accessory_refs = set()
    bom_codes = set()
    per_row = []
    for row in copies:
        if not isinstance(row, dict):
            per_row.append(None)
            continue
        vars_dict = _parse_json_obj(row.get("al_bom_vars"))
        if not vars_dict and isinstance(row.get("vars"), dict):
            vars_dict = row.get("vars")
        result = row.get("result")
        if not isinstance(result, dict):
            result = _parse_json_obj(result) or _parse_json_obj(row.get("al_bom_result"))
        if not str(row.get("glass_summary") or "").strip():
            for line in (result.get("lines") if isinstance(result, dict) else None) or []:
                if not isinstance(line, dict) or not _is_glass_line(line):
                    continue
                if not _glass_line_label(line):
                    code = str(line.get("glass_master") or "").strip()
                    if code:
                        glass_codes.add(code)
            glass_map = vars_dict.get("glass_master_map") if isinstance(vars_dict, dict) else None
            if isinstance(glass_map, dict):
                for value in glass_map.values():
                    for part in _split_glass_codes(value):
                        if part:
                            glass_codes.add(part)
            for part in _split_glass_codes(
                vars_dict.get("glass_master") if isinstance(vars_dict, dict) else ""
            ):
                if part:
                    glass_codes.add(part)
        explicit_acc = str(row.get("accessory_set") or "").strip()
        needs_bom_acc = not explicit_acc or _is_code_like(explicit_acc)
        refs = (
            _row_accessory_refs(row, vars_dict)
            if needs_bom_acc
            else []
        )
        for ref in refs:
            if _is_code_like(ref):
                accessory_refs.add(ref)
        if needs_bom_acc and not refs and str(row.get("al_bom") or "").strip():
            bom_codes.add(str(row.get("al_bom")).strip())
        per_row.append((vars_dict, result, refs))
    glass_names = _load_glass_name_map(glass_codes)
    bom_accessory = {}
    if bom_codes:
        try:
            boms = frappe.get_all(
                "AL BOM",
                filters={"name": ["in", sorted(bom_codes)[:500]]},
                fields=["name", "default_accessory_set"],
                limit_page_length=500,
            ) or []
        except Exception:
            boms = []
        for bom in boms:
            ref = str(bom.get("default_accessory_set") or "").strip()
            if ref:
                bom_accessory[str(bom.get("name") or "")] = ref
                if _is_code_like(ref):
                    accessory_refs.add(ref)
    accessory_names = _load_accessory_name_map(accessory_refs)
    for idx, row in enumerate(copies):
        if not isinstance(row, dict) or per_row[idx] is None:
            continue
        vars_dict, result, refs = per_row[idx]
        extra = []
        explicit_acc = str(row.get("accessory_set") or "").strip()
        if not refs and not explicit_acc and row.get("al_bom"):
            bom_ref = bom_accessory.get(str(row.get("al_bom")).strip())
            if bom_ref:
                extra.append(bom_ref)
        glass_text, accessory_text = _row_display_extras(
            row, vars_dict, result, glass_names, accessory_names, extra
        )
        row["glass_summary"] = glass_text
        row["accessory_set"] = accessory_text
    return copies


def normalize_row(row, index=0):
    """Chuẩn hoá 1 dòng (từ Pricing Center hoặc Quotation Item đã lưu)."""
    data = row if isinstance(row, dict) else {}
    item_code = str(data.get("item_code") or data.get("product_code") or "").strip()
    product_code = str(data.get("product_code") or item_code or "").strip()
    name = str(
        data.get("item_name") or data.get("product_name") or product_code or ""
    ).strip() or _("Sản phẩm {0}").format(index + 1)
    customer_code = str(
        data.get("customer_product_code") or data.get("customer_item_code") or ""
    ).strip()
    # Quy ước 2026-12-19: báo giá chưa nhập Mã KH thì Mã KH hiển thị đúng Mã SP.
    if not customer_code:
        customer_code = product_code or item_code
    qty = _num(data.get("qty"))
    price_pre = _num_or_none(data.get("price_before_vat"))
    if price_pre is None:
        price_pre = _num_or_none(data.get("unit_price"))
    if price_pre is None:
        price_pre = _num_or_none(data.get("rate"))
    unit_price = _num(data.get("unit_price"))
    if unit_price <= 0:
        unit_price = _num(data.get("rate"))
    if unit_price <= 0 and price_pre:
        unit_price = price_pre
    amount = _num_or_none(data.get("amount"))
    if amount is None or amount <= 0:
        amount = price_pre * qty if price_pre else unit_price * qty
    vars_dict = _parse_json_obj(data.get("al_bom_vars"))
    if not vars_dict and isinstance(data.get("vars"), dict):
        vars_dict = data["vars"]
    result = data.get("result")
    if not isinstance(result, dict):
        result = _parse_json_obj(result) or _parse_json_obj(data.get("al_bom_result"))
    raw_desc = data.get("description")
    params_text = data.get("params_text")
    if not params_text and raw_desc:
        split_desc, split_params = _split_description_params(raw_desc)
        if split_params:
            raw_desc, params_text = split_desc, split_params
    glass_text, accessory_text = _row_display_extras(data, vars_dict, result)
    description = _compose_full_description(
        raw_desc, name, params_text, glass_text, accessory_text
    )
    if not description:
        description = name
    dimensions = str(data.get("dimensions") or "").strip() or _row_dimension_text(data, vars_dict)
    width, height = _extract_dimensions(data, vars_dict)
    image = _absolute_image_url(data.get("image") or data.get("item_image") or "")
    uom = str(data.get("uom") or "").strip()
    status = str(data.get("calc_status") or "").strip().lower()
    stale = bool(data.get("stale"))
    return {
        "index": index + 1,
        "item_code": item_code,
        "product_code": product_code or item_code,
        "item_name": name,
        "customer_code": customer_code,
        "description": description,
        "dimensions": dimensions,
        "width": width,
        "height": height,
        "qty": qty,
        "uom": uom,
        "unit_price": unit_price if price_pre is None else price_pre,
        "amount": amount,
        "calc_status": status,
        "stale": stale,
        "image": image,
        "vars": vars_dict,
        "result": result if isinstance(result, dict) else {},
        "lines": [ln for ln in (result.get("lines") or []) if isinstance(ln, dict)]
        if isinstance(result, dict)
        else [],
        "al_bom": str(data.get("al_bom") or ""),
        "al_bom_version": str(data.get("al_bom_version") or ""),
    }


def _normalize_rows(rows):
    if isinstance(rows, str):
        try:
            rows = json.loads(rows)
        except (TypeError, ValueError):
            return []
    if not isinstance(rows, list):
        return []
    return [normalize_row(row, idx) for idx, row in enumerate(rows) if isinstance(row, dict)]


def _row_code(row):
    return row.get("product_code") or row.get("item_code") or row.get("item_name") or ""


def _split_products(rows):
    """Tách dòng đủ điều kiện (đã tính giá, không stale) khỏi dòng lỗi/cũ.

    Mọi báo cáo & bản in khách chỉ dùng dòng đủ điều kiện để tổng màn = tổng in;
    dòng bị loại được ghi cảnh báo rõ thay vì cộng giá cũ/0đ.
    """
    all_products = _normalize_rows(rows)
    eligible = []
    excluded = []
    for row in all_products:
        if row.get("calc_status") == "priced" and not row.get("stale"):
            eligible.append(row)
            continue
        if row.get("stale"):
            reason = _("đã đổi tham số nhưng chưa tính lại")
        elif row.get("calc_status") == "error":
            reason = _("đang lỗi cần kiểm tra")
        else:
            reason = _("chưa tính giá")
        excluded.append({
            "index": row.get("index"),
            "code": _row_code(row),
            "name": row.get("item_name") or "",
            "reason": reason,
        })
    warnings = []
    if excluded:
        bits = []
        for item in excluded[:8]:
            label = item["code"] or item["name"] or _("sản phẩm")
            bits.append(_("dòng {0} ({1}) {2}").format(item["index"], label, item["reason"]))
        more = _("… và {0} dòng khác").format(len(excluded) - 8) if len(excluded) > 8 else ""
        warnings.append(_(
            "Có {0} sản phẩm chưa tính giá hoặc đã đổi tham số nên không đưa vào báo cáo: {1}{2}. "
            "Bấm «Tính lại» cho từng sản phẩm rồi mở lại báo cáo."
        ).format(len(excluded), ", ".join(bits), (" " + more) if more else ""))
    return all_products, eligible, excluded, warnings


# ══════════════════════════════════════════════════════════════════════════
# Bộ dựng dữ liệu báo cáo (thuần, test được không cần site)
# ══════════════════════════════════════════════════════════════════════════
def _color_label(code, color_names=None):
    clean = str(code or "").strip()
    if not clean:
        return "—"
    names = color_names or {}
    name = str(names.get(clean) or "").strip()
    if name and name != clean:
        return name
    if re.search(r"[^\x00-\x7f]", clean) or " " in clean:
        return clean
    return _("Màu chưa đặt tên")


def _fmt_height(value):
    n = _num(value)
    if n <= 0:
        return ""
    if abs(n - round(n)) < 1e-9:
        return str(round(n))
    return ("{0:.3f}".format(n)).rstrip("0").rstrip(".").replace(".", ",")


def _line_thickness_mm(line, vars_dict=None, group=None):
    """Độ dày (mm) đọc từ dòng vật tư; thiếu/0 ⇒ None.

    Dòng nhôm chưa có độ dày riêng thì lấy biến `aluminum_thickness` của dòng
    (đồng bộ quy tắc màn Pricing Center).
    """
    for key in ("total_thick_mm", "glass_thick", "thickness", "thick", "depth"):
        val = _num_or_none(line.get(key))
        if val is not None and val > 0:
            return val
    if group == "VL_NHOM" and isinstance(vars_dict, dict):
        val = _num_or_none(vars_dict.get("aluminum_thickness"))
        if val is not None and val > 0:
            return val
    return None


def _line_screen_metrics(line, row_qty, group=None, vars_dict=None):
    """Số liệu hiển thị 1 dòng vật tư theo đúng quy ước màn Pricing Center.

    - Nhôm: toàn bộ chiều dài điền cột Rộng, độ dày điền cột Dày.
    - Kính (2D): Rộng × Cao, không điền Dày.
    - Vật tư phụ/phụ kiện: chỉ số lượng ⇒ SL/Tổng SL; có chiều dài ⇒ điền Rộng.
    - Tổng Dài = Rộng × Tổng SL (1D); với tấm 2D là tổng diện tích Rộng × Cao.
    """
    data = line if isinstance(line, dict) else {}
    rq = _num(row_qty)
    if rq <= 0:
        rq = 1.0
    width_raw = _num_or_none(data.get("width"))
    height_raw = _num_or_none(data.get("height"))
    width = width_raw if width_raw is not None and width_raw > 0 else None
    height = height_raw if height_raw is not None and height_raw > 0 else None
    grp = _bucket_group(group if group is not None else data.get("cost_bucket"))
    thickness = _line_thickness_mm(data, vars_dict=vars_dict, group=grp)
    sl_raw = _num_or_none(data.get("qty"))
    if sl_raw is None:
        sl = 1.0 if _num_or_none(data.get("unit_qty")) == 1 else 0.0
    else:
        sl = sl_raw
    total_sl = sl * rq
    unit = str(data.get("unit") or "").strip().lower()

    if grp == "VL_NHOM":
        is_area = False
        is_length = bool(width or height or unit in ("m", "kg"))
        width_out = width if width is not None else height
        height_out = None
        thickness_out = thickness
    elif grp == "VL_KINH":
        is_area = bool(width and height)
        is_length = (not is_area) and bool(width or height or unit in ("m", "kg"))
        width_out = width if width is not None else height
        height_out = height if is_area else None
        thickness_out = None  # Kính chỉ Rộng × Cao, không điền Dày.
    else:
        is_area = bool(width and height)
        is_length = (not is_area) and bool(width or height or unit in ("m", "kg"))
        if is_area:
            width_out, height_out = width, height
        elif is_length:
            width_out, height_out = (width if width is not None else height), None
        else:
            width_out, height_out = None, None
        thickness_out = thickness

    length_mm = width_out if is_length else None
    weight = _num(data.get("weight_per_unit"))
    kl = None
    total_length_mm = None
    if is_area and width and height:
        area = width * height / 1_000_000.0 * total_sl
        kl = area
        # Tấm 2D: «Tổng Dài» = tổng diện tích Rộng × Cao (đồng bộ màn hình).
        total_length_mm = area
    elif is_length and length_mm:
        total_length_mm = length_mm * total_sl
        if weight > 0:
            kl = length_mm * total_sl / 1000.0 * weight
    return {
        "kind": "area" if is_area else ("length" if is_length else "count"),
        "sl": sl,
        "total_sl": total_sl,
        "width": width_out,
        "height": height_out,
        "thickness": thickness_out,
        "length_mm": length_mm,
        "total_length_mm": total_length_mm,
        "weight_per_unit": weight if weight > 0 else None,
        "kl": kl,
    }


def _line_install_text(line, row):
    """Vị trí lắp đặt đọc được; không có dữ liệu ⇒ chuỗi rỗng (theo yêu cầu)."""
    text = _install_position(line, row)
    return "" if text == "—" else text


def _fmt_qty_compact(value):
    """Số lượng: số nguyên hiển thị không lẻ, số lẻ tối đa 3 chữ số."""
    n = _num(value)
    if abs(n - round(n)) < 1e-9:
        return _fmt_num(n, 0)
    return _fmt_dimension_value(n)


def _install_position(line, row):
    text = str(line.get("install_position") or "").strip()
    if text and text != "—":
        return _sanitize_enum_text(text)
    vars_dict = row.get("vars") or {}
    condition = ""
    for key in (
        "install_condition", "installation_condition",
        "install_position", "installation_position",
    ):
        val = str(vars_dict.get(key) or "").strip()
        if val:
            condition = _sanitize_enum_text(val)
            break
    height = ""
    for key in (
        "installation_height_m", "install_height_m",
        "install_height", "installation_height",
    ):
        val = _fmt_height(vars_dict.get(key))
        if val:
            height = val
            break
    if condition and height:
        return _("{0} · cao {1}m").format(condition, height)
    if height:
        return _("Tiêu chuẩn · cao {0}m").format(height)
    if condition:
        return condition
    return "—"


def build_materials_report(rows, quote_info=None, options=None):
    opts = options or {}
    bucket_labels = opts.get("bucket_labels") or {}
    item_images = opts.get("item_images") or {}
    color_names = opts.get("color_names") or {}
    all_products, products, excluded, warnings = _split_products(rows)
    merged = {}

    def _single(values):
        if len(values) == 1:
            return next(iter(values))
        return None

    for row in products:
        vars_dict = row.get("vars") or {}
        if not isinstance(vars_dict, dict):
            vars_dict = {}
        for line in row["lines"]:
            group = _bucket_group(line.get("cost_bucket"))
            code = str(line.get("item_code") or "").strip()
            # Gom theo MÃ VẬT TƯ trên toàn báo giá (⛔ phân biệt sản phẩm).
            # Mã rỗng mới tách theo nhóm + tên để không trộn nhầm vật tư.
            key = code or "{0}::{1}".format(group, _line_name(line))
            qty_total = _line_total_qty(line) * row["qty"]
            pieces_total = _line_qty_total(line, row["qty"], use_unit_qty=False)
            if pieces_total <= 0:
                pieces_total = _num(line.get("qty")) * row["qty"]
            if group == "VL_NHOM" and qty_total <= 0:
                length_mm = _num_or_none(line.get("width"))
                if length_mm is None:
                    length_mm = _num_or_none(line.get("length_mm"))
                if length_mm is None:
                    length_mm = _num_or_none(line.get("cut_length"))
                if length_mm:
                    qty_total = pieces_total * _num(length_mm) / 1000.0
            amount = _line_amount(line, row["qty"])
            metrics = _line_screen_metrics(line, row["qty"], group=group, vars_dict=vars_dict)
            color_code = str(line.get("color") or "").strip()
            if not color_code and group == "VL_NHOM":
                color_code = str(vars_dict.get("aluminum_color") or "").strip()
            elif not color_code and group == "VL_KINH":
                color_code = str(vars_dict.get("color_glass") or "").strip()
            color_label = _color_label(color_code, color_names) if color_code else ""
            supplier_text = supplier_location_label(line.get("supplier_location"))
            install_text = _line_install_text(line, row)
            cut_angle_raw = str(
                line.get("cut_angle") or vars_dict.get("cut_angle") or ""
            ).strip()
            cut_angle_text = _sanitize_enum_text(cut_angle_raw)
            existing = merged.get(key)
            if not existing:
                existing = {
                    "code": code,
                    "name": _line_name(line),
                    "group": group,
                    "uom": str(line.get("unit") or "").strip(),
                    "qty": 0.0,
                    "pieces": 0.0,
                    "length_m": 0.0,
                    "unit_price": _num(line.get("unit_price")),
                    "amount": 0.0,
                    "used_in": [],
                    "image": _safe_image_url(line.get("image") or item_images.get(code) or ""),
                    "_widths": set(),
                    "_heights": set(),
                    "_thicknesses": set(),
                    "total_length_mm": None,
                    "kl": None,
                    "_colors": [],
                    "_suppliers": [],
                    "_installs": [],
                    "_cut_angles": [],
                }
                merged[key] = existing
            elif not existing.get("image"):
                existing["image"] = _safe_image_url(line.get("image") or item_images.get(code) or "")
            existing["qty"] += qty_total
            existing["pieces"] += pieces_total
            if existing.get("group") == "VL_NHOM":
                existing["length_m"] += qty_total
            existing["amount"] += amount
            if not existing["uom"] and line.get("unit"):
                existing["uom"] = str(line.get("unit")).strip()
            if metrics["width"] is not None:
                existing["_widths"].add(round(_num(metrics["width"]), 4))
            if metrics["height"] is not None:
                existing["_heights"].add(round(_num(metrics["height"]), 4))
            if metrics["thickness"] is not None:
                existing["_thicknesses"].add(round(_num(metrics["thickness"]), 4))
            if metrics["total_length_mm"] is not None:
                existing["total_length_mm"] = _num(existing["total_length_mm"]) + _num(
                    metrics["total_length_mm"]
                )
            if metrics["kl"] is not None:
                existing["kl"] = _num(existing["kl"]) + _num(metrics["kl"])
            if color_label and color_label != "—" and color_label not in existing["_colors"]:
                existing["_colors"].append(color_label)
            if supplier_text and supplier_text not in existing["_suppliers"]:
                existing["_suppliers"].append(supplier_text)
            if install_text and install_text not in existing["_installs"]:
                existing["_installs"].append(install_text)
            if cut_angle_text and cut_angle_text not in existing["_cut_angles"]:
                existing["_cut_angles"].append(cut_angle_text)
            used = row["product_code"] or row["item_name"]
            if used and used not in existing["used_in"]:
                existing["used_in"].append(used)

    all_rows = list(merged.values())
    for row in all_rows:
        row["width_mm"] = _single(row.pop("_widths", set()))
        row["height_mm"] = _single(row.pop("_heights", set()))
        row["thickness_mm"] = _single(row.pop("_thicknesses", set()))
        colors = row.pop("_colors", [])
        suppliers = row.pop("_suppliers", [])
        installs = row.pop("_installs", [])
        angles = row.pop("_cut_angles", [])
        row["color"] = ", ".join(colors) if colors else "—"
        row["supplier"] = ", ".join(suppliers) if suppliers else "—"
        row["install_position"] = ", ".join(installs)
        row["cut_angle"] = ", ".join(angles) if angles else "—"
    groups = []
    group_stats = {}
    grand_total = 0.0
    known = {key for key, _label, _uom in MATERIAL_GROUPS}
    ordered = [(key, label, uom) for key, label, uom in MATERIAL_GROUPS]
    extra_codes = sorted({r["group"] for r in all_rows if r["group"] not in known})
    for code in extra_codes:
        ordered.append((code, _bucket_label(code, bucket_labels), ""))

    for code, label, default_uom in ordered:
        list_rows = sorted(
            [r for r in all_rows if r["group"] == code], key=lambda r: r["code"] or r["name"]
        )
        if not list_rows:
            group_stats[code] = 0.0
            continue
        sub = sum(r["amount"] for r in list_rows)
        group_stats[code] = sub
        grand_total += sub
        groups.append({
            "code": code,
            "label": label,
            "uom": default_uom,
            "rows": list_rows,
            "subtotal": sub,
        })

    summary_groups = [
        {"code": code, "label": label, "amount": group_stats.get(code, 0.0)}
        for code, label, _uom in MATERIAL_GROUPS[:4]
    ]
    return {
        "type": "materials",
        "title": REPORT_TITLES["materials"],
        "product_count": len(products),
        "groups": groups,
        "summary_groups": summary_groups,
        "grand_total": grand_total,
        "has_data": bool(groups),
        "row_count": len(all_products),
        "priced_count": len(products),
        "excluded_rows": excluded,
        "warnings": warnings,
        "quote_info": quote_info or {},
    }


def _result_cost_groups(result):
    """Tách nhóm chi phí thật từ kết quả engine; ⛔ bịa khoản không có."""
    r = result if isinstance(result, dict) else {}
    ct = r.get("cost_template") if isinstance(r.get("cost_template"), dict) else {}
    buckets = r.get("buckets") if isinstance(r.get("buckets"), dict) else {}

    def ct_val(*keys):
        for key in keys:
            val = _num_or_none(ct.get(key))
            if val is not None:
                return val
        return None

    # Vật liệu: ưu tiên TONG_VL; nếu thiếu ⇒ cộng các bucket VL_*.
    material = ct_val("TONG_VL")
    if material is None:
        material = sum(v for k, v in buckets.items() if str(k).upper().startswith("VL_"))
    # Nhân công: TONG_NC hoặc cộng bucket NC_*.
    labor = ct_val("TONG_NC")
    if labor is None:
        labor = sum(
            _num(v) for k, v in buckets.items()
            if str(k).upper().startswith("NC_") or str(k).upper() == "NC"
        )
    # Máy (chỉ có khi dữ liệu thật có bucket máy riêng).
    machine = ct_val("TONG_MAY", "MAY")
    if machine is None:
        machine = sum(
            _num(v) for k, v in buckets.items()
            if re.match(r"^(MAY|MACHINE)", str(k).upper())
        )
    overhead = ct_val("TONG_OH")
    if overhead is None:
        overhead = sum(
            _num(v) for k, v in buckets.items()
            if str(k).upper().startswith("OH_") or str(k).upper() == "OH"
        )
    cost = ct_val("GIA_THANH", "TONG_CHI_PHI", "TOTAL_COST")
    if cost is None:
        cost = material + labor + machine + overhead
    sell = _num_or_none(r.get("gia_ban"))
    if sell is None:
        sell = ct_val("GIA_BAN", "GIA_VAT")
    if sell is None:
        sell = cost
    profit = ct_val("PROFIT", "LOI_NHUAN")
    if profit is None:
        profit = sell - cost
    return {
        "material": material,
        "labor": labor,
        "machine": machine,
        "overhead": overhead,
        "cost": cost,
        "profit": profit,
        "sell": sell,
        "has_machine": machine > 0 or "TONG_MAY" in ct or "MAY" in ct,
    }


def _bucket_meta_lookup(options):
    """Gộp metadata AL Cost Bucket + nhãn truyền vào (chịu thiếu dữ liệu)."""
    opts = options or {}
    labels = opts.get("bucket_labels") or {}
    out = {}
    meta = opts.get("bucket_meta") or {}
    if isinstance(meta, dict):
        for key, info in meta.items():
            if not isinstance(info, dict):
                continue
            item = dict(info)
            label = item.get("label") or labels.get(key) or info.get("bucket_name") or ""
            if label:
                item["label"] = label
            out[key] = item
    for key, label in labels.items():
        if key not in out and label:
            out[key] = {"label": label, "parent": "", "sort_order": 0}
    return out


def _cost_label(code, bucket_meta=None, bucket_labels=None):
    """Nhãn người đọc cho một khoản mục chi phí — ⛔ phơi mã kỹ thuật."""
    code_s = str(code or "").strip()
    if not code_s:
        return _("Khoản mục khác")
    meta = (bucket_meta or {}).get(code_s) or {}
    if meta.get("label"):
        return meta["label"]
    labels = bucket_labels or {}
    if labels.get(code_s):
        return labels[code_s]
    if _KNOWN_COST_LABELS.get(code_s):
        return _KNOWN_COST_LABELS[code_s]
    group = _bucket_group(code_s)
    for key, label, _uom in MATERIAL_GROUPS:
        if key == group:
            return label
    if DEFAULT_BUCKET_LABELS.get(code_s):
        return DEFAULT_BUCKET_LABELS[code_s]
    return _enum_label(code_s) or _("Khoản mục khác")


def _row_cost_template_items(row, options):
    """Danh sách dòng cost template (snapshot) áp cho 1 sản phẩm."""
    snaps = (options or {}).get("cost_templates") or {}
    if not isinstance(snaps, dict):
        return []
    for key in (row.get("al_bom_version"), row.get("al_bom")):
        items = snaps.get(key) if key else None
        if isinstance(items, list):
            return [it for it in items if isinstance(it, dict)]
    return []


def _cost_detail_columns(products, options):
    """Cột phân tích chi phí ĐỘNG: đủ bucket thực tế + dòng cost template.

    Thứ tự: bucket vật tư/nhóm chi phí xuất hiện trong kết quả (theo nhóm
    chuẩn rồi sort_order) → các dòng cost template theo đúng thứ tự khai báo
    → còn lại là khoá cost_template thực tế. ⛔ hardcode chỉ 6 cột như cũ.
    """
    opts = options or {}
    bucket_meta = _bucket_meta_lookup(opts)
    bucket_labels = opts.get("bucket_labels") or {}
    bucket_present = []
    template_order = []
    template_labels = {}
    template_items = {}
    ct_order = []

    for row in products:
        result = row.get("result") or {}
        buckets = result.get("buckets") if isinstance(result.get("buckets"), dict) else {}
        for code in (buckets or {}):
            code_s = str(code or "").strip()
            if code_s and code_s not in bucket_present:
                bucket_present.append(code_s)
        items = _row_cost_template_items(row, opts)
        for item in items:
            code_s = str(item.get("line_code") or "").strip()
            if not code_s:
                continue
            label = str(item.get("line_label") or "").strip()
            if label and code_s not in template_labels:
                template_labels[code_s] = label
            template_items.setdefault(code_s, item)
            if code_s not in template_order:
                template_order.append(code_s)
        ct = result.get("cost_template") if isinstance(result.get("cost_template"), dict) else {}
        for code in (ct or {}):
            code_s = str(code or "").strip()
            if code_s and code_s not in ct_order:
                ct_order.append(code_s)

    group_order = {key: idx for idx, (key, _label, _uom) in enumerate(MATERIAL_GROUPS)}

    def _bucket_sort_key(code):
        meta = bucket_meta.get(code) or {}
        return (
            group_order.get(_bucket_group(code), len(group_order)),
            int(meta.get("sort_order") or 0),
            str(meta.get("label") or code),
        )

    ordered = []
    seen = set()

    def _add(code):
        code_s = str(code or "").strip()
        if code_s and code_s not in seen:
            seen.add(code_s)
            ordered.append(code_s)

    for code in sorted(bucket_present, key=_bucket_sort_key):
        _add(code)
    for code in template_order:
        _add(code)
    for code in ct_order:
        _add(code)

    columns = []
    for code in ordered:
        item = template_items.get(code) or {}
        meta = bucket_meta.get(code) or {}
        bucket_code = str(item.get("cost_bucket") or "").strip()
        if not bucket_code and meta:
            bucket_code = code
        label = (
            template_labels.get(code)
            or meta.get("label")
            or bucket_labels.get(code)
            or _cost_label(code, bucket_meta, bucket_labels)
        )
        upper = code.upper()
        is_subtotal = bool(item.get("is_subtotal")) or upper.startswith(("TONG_", "GIA_")) or upper in (
            "PROFIT", "LOI_NHUAN", "VAT", "THUE", "GIA_THANH", "TONG_CHI_PHI", "TOTAL_COST",
        )
        is_final = bool(item.get("is_final_price")) or bool(item.get("is_pre_vat_price"))
        parent = str(meta.get("parent") or "").upper()
        prefix = (bucket_code or code).upper()
        group = "other"
        if parent == "TONG_VL" or prefix.startswith("VL_"):
            group = "material"
        elif parent == "TONG_NC" or prefix.startswith("NC_"):
            group = "labor"
        elif parent == "TONG_OH" or prefix.startswith("OH_"):
            group = "other"
        elif upper.startswith(("TONG_", "GIA_")) or upper in ("PROFIT", "LOI_NHUAN", "VAT", "THUE"):
            group = "total"
        columns.append({
            "key": code,
            "code": code,
            "label": label,
            "group": group,
            "bucket_code": bucket_code,
            "is_subtotal": is_subtotal,
            "is_final": is_final,
        })
    return columns


def _cost_detail_value(result, code):
    if not isinstance(result, dict):
        return None
    ct = result.get("cost_template") if isinstance(result.get("cost_template"), dict) else {}
    buckets = result.get("buckets") if isinstance(result.get("buckets"), dict) else {}
    val = _num_or_none(ct.get(code)) if code in ct else None
    if val is None and code in buckets:
        val = _num_or_none(buckets.get(code))
    return val


def _row_color_label(row, color_names=None, limit=4):
    """Màu sắc của sản phẩm: gom từ tham số + các dòng vật tư (nhãn tiếng Việt)."""
    codes = []
    vars_dict = row.get("vars") or {}
    if isinstance(vars_dict, dict):
        for key in ("aluminum_color", "color_glass", "glass_color", "color"):
            val = vars_dict.get(key)
            if isinstance(val, str) and val.strip():
                codes.append(val.strip())
        color_map = vars_dict.get("color_master_map")
        if isinstance(color_map, dict):
            for val in color_map.values():
                if isinstance(val, str) and val.strip():
                    codes.append(val.strip())
    for line in row.get("lines") or []:
        if not isinstance(line, dict):
            continue
        val = line.get("color")
        if isinstance(val, str) and val.strip():
            codes.append(val.strip())
    labels = []
    for code in codes:
        label = _color_label(code, color_names)
        if label and label != "—" and label not in labels:
            labels.append(label)
    if not labels:
        return "—"
    if len(labels) > limit:
        return ", ".join(labels[:limit]) + " …"
    return ", ".join(labels)


def build_cost_report(rows, quote_info=None, options=None):
    opts = options or {}
    color_names = opts.get("color_names") or {}
    all_products, products, excluded, warnings = _split_products(rows)
    columns = [
        {"key": "material", "label": _("Vật liệu")},
        {"key": "labor", "label": _("Nhân công")},
        {"key": "machine", "label": _("Máy")},
        {"key": "overhead", "label": _("Chi phí chung")},
        {"key": "profit", "label": _("Lợi nhuận")},
        {"key": "sell", "label": _("Tổng tiền")},
    ]
    detail_columns = _cost_detail_columns(products, opts)
    detail_totals = {col["key"]: 0.0 for col in detail_columns}
    detail_has = {col["key"]: False for col in detail_columns}
    report_rows = []
    has_any = {col["key"]: False for col in columns}
    for row in products:
        result = row["result"]
        has_result = bool(result and (result.get("lines") or result.get("cost_template")))
        costs = _result_cost_groups(result) if has_result else None
        entry = {
            "index": row["index"],
            "customer_code": row["customer_code"],
            "product_code": row["product_code"],
            "item_name": row["item_name"],
            "description": row["description"],
            "dimensions": row["dimensions"],
            "color": _row_color_label(row, color_names),
            "qty": row["qty"],
            "image": row["image"],
            "has_result": has_result,
            "values": {},
            "detail_values": {},
        }
        if costs:
            for col in columns:
                if col["key"] == "machine" and not costs["has_machine"]:
                    entry["values"]["machine"] = None
                    continue
                val = costs[col["key"]] * row["qty"]
                entry["values"][col["key"]] = val
                if abs(val) > 0.000001:
                    has_any[col["key"]] = True
        else:
            for col in columns:
                entry["values"][col["key"]] = None
        if has_result:
            for col in detail_columns:
                raw = _cost_detail_value(result, col["code"])
                if raw is None:
                    entry["detail_values"][col["key"]] = None
                    continue
                val = raw * row["qty"]
                entry["detail_values"][col["key"]] = val
                detail_totals[col["key"]] = detail_totals.get(col["key"], 0.0) + val
                if abs(val) > 0.000001:
                    detail_has[col["key"]] = True
        else:
            for col in detail_columns:
                entry["detail_values"][col["key"]] = None
        report_rows.append(entry)

    # Ẩn cột Máy nếu toàn bộ dòng không có dữ liệu máy — ⛔ bịa cột rỗng.
    visible_columns = [
        col for col in columns if col["key"] != "machine" or has_any.get("machine")
    ]
    totals = {col["key"]: 0.0 for col in visible_columns}
    for entry in report_rows:
        for col in visible_columns:
            totals[col["key"]] += _num(entry["values"].get(col["key"]))
    return {
        "type": "cost",
        "title": REPORT_TITLES["cost"],
        "columns": visible_columns,
        "rows": report_rows,
        "totals": totals,
        "detail_columns": detail_columns,
        "detail_totals": detail_totals,
        "detail_has": detail_has,
        "has_data": any(r["has_result"] for r in report_rows),
        "row_count": len(all_products),
        "priced_count": len(products),
        "excluded_rows": excluded,
        "warnings": warnings,
        "quote_info": quote_info or {},
    }


def build_aluminum_report(rows, quote_info=None, options=None):
    opts = options or {}
    color_names = opts.get("color_names") or {}
    item_images = opts.get("item_images") or {}
    all_products, products, excluded, warnings = _split_products(rows)
    report_rows = []
    for row in products:
        for line in row["lines"]:
            if _bucket_group(line.get("cost_bucket")) != "VL_NHOM":
                continue
            pieces_per_unit = _num(line.get("qty"))
            if pieces_per_unit <= 0:
                pieces_per_unit = 1
            total_pieces = pieces_per_unit * row["qty"]
            length_mm = _num_or_none(line.get("width"))
            if length_mm is None:
                length_mm = _num_or_none(line.get("length_mm"))
            if length_mm is None:
                length_mm = _num_or_none(line.get("cut_length"))
            length_mm = length_mm or 0.0
            total_length_m = total_pieces * length_mm / 1000.0
            kg_per_m = _num(line.get("weight_per_unit"))
            weight_qty = _line_total_qty(line) * row["qty"]
            total_weight = weight_qty * kg_per_m if kg_per_m > 0 else 0.0
            color_code = line.get("color") or (row["vars"] or {}).get("aluminum_color") or ""
            cut_angle_raw = line.get("cut_angle") or (row["vars"] or {}).get("cut_angle") or ""
            report_rows.append({
                "product_code": row["product_code"],
                "customer_code": row["customer_code"],
                "material_code": str(line.get("item_code") or "").strip(),
                "name": _line_name(line),
                "length_mm": length_mm,
                "qty": total_pieces,
                "color": _color_label(color_code, color_names),
                "cut_angle": _sanitize_enum_text(str(cut_angle_raw).strip()) or "—",
                "kg_per_m": kg_per_m,
                "weight_kg": total_weight,
                "supplier": supplier_location_label(line.get("supplier_location")) or "—",
                "install_position": _install_position(line, row),
                "total_length_m": total_length_m,
                "image": _safe_image_url(
                    line.get("image") or item_images.get(str(line.get("item_code") or "").strip()) or ""
                ),
            })
    stats = {
        "line_count": len(report_rows),
        "total_pieces": sum(r["qty"] for r in report_rows),
        "total_length_m": sum(r["total_length_m"] for r in report_rows),
        "total_weight_kg": sum(r["weight_kg"] for r in report_rows),
    }
    return {
        "type": "aluminum",
        "title": REPORT_TITLES["aluminum"],
        "rows": report_rows,
        "stats": stats,
        "has_data": bool(report_rows),
        "row_count": len(all_products),
        "priced_count": len(products),
        "excluded_rows": excluded,
        "warnings": warnings,
        "quote_info": quote_info or {},
    }


def build_glass_report(rows, quote_info=None, options=None):
    opts = options or {}
    color_names = opts.get("color_names") or {}
    item_images = opts.get("item_images") or {}
    all_products, products, excluded, warnings = _split_products(rows)
    report_rows = []
    for row in products:
        for line in row["lines"]:
            if _bucket_group(line.get("cost_bucket")) != "VL_KINH":
                continue
            width_mm = _num(line.get("width"))
            height_mm = _num(line.get("height"))
            pieces_per_unit = _num(line.get("qty"))
            if pieces_per_unit <= 0:
                pieces_per_unit = 1
            total_pieces = pieces_per_unit * row["qty"]
            area = _line_total_qty(line) * row["qty"]
            if area <= 0 and width_mm > 0 and height_mm > 0:
                area = total_pieces * width_mm * height_mm / 1_000_000.0
            unit_price = _num(line.get("unit_price"))
            amount = _line_amount(line, row["qty"])
            if amount <= 0 and area > 0:
                amount = area * unit_price
            color_code = line.get("color") or (row["vars"] or {}).get("color_glass") or ""
            report_rows.append({
                "product_code": row["product_code"],
                "customer_code": row["customer_code"],
                "material_code": str(line.get("item_code") or "").strip(),
                "name": _line_name(line),
                "width_mm": width_mm,
                "height_mm": height_mm,
                "qty": total_pieces,
                "color": _color_label(color_code, color_names),
                "area": area,
                "unit_price": unit_price,
                "amount": amount,
                "supplier": supplier_location_label(line.get("supplier_location")) or "—",
                "install_position": _install_position(line, row),
                "image": _safe_image_url(
                    line.get("image") or item_images.get(str(line.get("item_code") or "").strip()) or ""
                ),
            })
    stats = {
        "line_count": len(report_rows),
        "total_pieces": sum(r["qty"] for r in report_rows),
        "total_area": sum(r["area"] for r in report_rows),
        "total_amount": sum(r["amount"] for r in report_rows),
    }
    return {
        "type": "glass",
        "title": REPORT_TITLES["glass"],
        "rows": report_rows,
        "stats": stats,
        "has_data": bool(report_rows),
        "row_count": len(all_products),
        "priced_count": len(products),
        "excluded_rows": excluded,
        "warnings": warnings,
        "quote_info": quote_info or {},
    }


def build_hardware_report(rows, quote_info=None, options=None):
    opts = options or {}
    item_images = opts.get("item_images") or {}
    all_products, products, excluded, warnings = _split_products(rows)
    merged = {}
    for row in products:
        for line in row["lines"]:
            group = _bucket_group(line.get("cost_bucket"))
            if group not in ("VL_PK", "VL_VTP"):
                continue
            code = str(line.get("item_code") or "").strip()
            key = (group, code or _line_name(line))
            qty_total = _line_total_qty(line) * row["qty"]
            amount = _line_amount(line, row["qty"])
            existing = merged.get(key)
            if not existing:
                existing = {
                    "code": code,
                    "name": _line_name(line),
                    "group": group,
                    "group_label": _("Phụ kiện") if group == "VL_PK" else _("Vật tư phụ"),
                    "uom": str(line.get("unit") or "").strip(),
                    "qty": 0.0,
                    "unit_price": _num(line.get("unit_price")),
                    "amount": 0.0,
                    "supplier": supplier_location_label(line.get("supplier_location")) or "—",
                    "used_in": [],
                    "image": _safe_image_url(line.get("image") or item_images.get(code) or ""),
                }
                merged[key] = existing
            elif not existing.get("image"):
                existing["image"] = _safe_image_url(line.get("image") or item_images.get(code) or "")
            existing["qty"] += qty_total
            existing["amount"] += amount
            if not existing["supplier"] or existing["supplier"] == "—":
                existing["supplier"] = supplier_location_label(line.get("supplier_location")) or "—"
            used = row["product_code"] or row["item_name"]
            if used and used not in existing["used_in"]:
                existing["used_in"].append(used)

    order = {"VL_PK": 0, "VL_VTP": 1}
    report_rows = sorted(
        merged.values(),
        key=lambda r: (order.get(r["group"], 9), r["code"] or r["name"]),
    )
    pk_count = sum(1 for r in report_rows if r["group"] == "VL_PK")
    vtp_count = sum(1 for r in report_rows if r["group"] == "VL_VTP")
    return {
        "type": "hardware",
        "title": REPORT_TITLES["hardware"],
        "rows": report_rows,
        "stats": {
            "pk_count": pk_count,
            "vtp_count": vtp_count,
            "total_qty": sum(r["qty"] for r in report_rows),
            "total_amount": sum(r["amount"] for r in report_rows),
            "uom": report_rows[0]["uom"] if len({r["uom"] for r in report_rows}) == 1
            else "",
        },
        "has_data": bool(report_rows),
        "row_count": len(all_products),
        "priced_count": len(products),
        "excluded_rows": excluded,
        "warnings": warnings,
        "quote_info": quote_info or {},
    }


def build_customer_print(rows, quote_info=None, options=None):
    info = quote_info or {}
    opts = options or {}
    item_images = opts.get("item_images") or {}
    all_products, products, excluded, warnings = _split_products(rows)
    line_rows = []
    for row in products:
        unit_price = row["unit_price"]
        amount = row["amount"]
        if amount <= 0 and unit_price > 0 and row["qty"] > 0:
            amount = unit_price * row["qty"]
        image = row["image"] or _safe_image_url(item_images.get(row["item_code"]) or "")
        line_rows.append({
            "index": row["index"],
            "image": image,
            "customer_code": row["customer_code"],
            "product_code": row["product_code"],
            "item_name": row["item_name"],
            "description": row["description"] or row["item_name"],
            "dimensions": row["dimensions"],
            "width": row.get("width") or "",
            "height": row.get("height") or "",
            "qty": row["qty"],
            "uom": row["uom"],
            "unit_price": unit_price,
            "amount": amount,
        })
    has_overrides = any(
        info.get(key) not in (None, "") for key in ("net_total", "vat_amount", "grand_total")
    )
    if not has_overrides and any(r["unit_price"] <= 0 or r["amount"] <= 0 for r in line_rows):
        warnings = [
            *warnings,
            _("Có dòng sản phẩm đang có giá 0đ — kiểm tra lại đơn giá trước khi gửi khách."),
        ]
    net = sum(r["amount"] for r in line_rows)
    vat_rate = _num(info.get("vat_rate"))
    if vat_rate < 0 or vat_rate > 100:
        vat_rate = 0.0
    vat_amount = round(net * vat_rate / 100.0, 2)
    grand = net + vat_amount
    if info.get("net_total") not in (None, ""):
        net = _num(info.get("net_total"))
    if info.get("vat_amount") not in (None, ""):
        vat_amount = _num(info.get("vat_amount"))
    if info.get("grand_total") not in (None, ""):
        grand = _num(info.get("grand_total"))
    currency = info.get("currency") or "VND"
    return {
        "type": "print",
        "title": REPORT_TITLES["print"],
        "rows": line_rows,
        "quote_no": str(info.get("quote_no") or "").strip() or _("Chưa cấp số"),
        "quote_date": _fmt_date(info.get("quote_date")),
        "valid_till": _fmt_date(info.get("valid_till")),
        "customer": str(info.get("customer") or "").strip() or _("Chưa chọn khách hàng"),
        "contact": str(info.get("contact") or "").strip(),
        "phone": str(info.get("phone") or "").strip(),
        "email": str(info.get("email") or "").strip(),
        "project": str(info.get("project") or "").strip(),
        "address": str(info.get("address") or "").strip(),
        "payment_terms": str(info.get("payment_terms") or "").strip(),
        "note": str(info.get("note") or "").strip(),
        "currency": currency,
        "vat_rate": vat_rate,
        "net_total": net,
        "vat_amount": vat_amount,
        "grand_total": grand,
        "has_data": bool(line_rows),
        "row_count": len(all_products),
        "priced_count": len(products),
        "excluded_rows": excluded,
        "warnings": warnings,
        "quote_info": info,
    }


def build_report(report_type, rows, quote_info=None, options=None):
    rtype = str(report_type or "").strip().lower()
    if rtype not in ALLOWED_REPORT_TYPES:
        frappe.throw(
            _("Loại báo cáo không hợp lệ. Chọn lại báo cáo trong nút «Báo cáo» rồi thử lại.")
        )
    if rtype == "print":
        return build_customer_print(rows, quote_info, options)
    if rtype == "materials":
        return build_materials_report(rows, quote_info, options)
    if rtype == "cost":
        return build_cost_report(rows, quote_info, options)
    if rtype == "aluminum":
        return build_aluminum_report(rows, quote_info, options)
    if rtype == "glass":
        return build_glass_report(rows, quote_info, options)
    return build_hardware_report(rows, quote_info, options)


# ══════════════════════════════════════════════════════════════════════════
# Dựng HTML (dùng chung cho modal, in / xuất PDF và Print Format)
# ══════════════════════════════════════════════════════════════════════════
_REPORT_CSS = """
.al-rpt{font-family:Arial,Helvetica,sans-serif;color:#1f272e;font-size:13px;line-height:1.45}
.al-rpt *{box-sizing:border-box}
.al-rpt h2{font-size:18px;color:#1a6db8;margin:0 0 4px}
.al-rpt .muted{color:#687178}
.al-rpt .small{font-size:11px}
.al-rpt .tablewrap{width:100%;overflow-x:auto}
.al-rpt table.rpt-table{width:100%;border-collapse:collapse;font-size:12px;margin:0}
.al-rpt table.rpt-table th,.al-rpt table.rpt-table td{border:1px solid #d1d8dd;padding:6px 8px;text-align:left;vertical-align:top}
.al-rpt table.rpt-table thead th{background:#eef6fe;color:#1a6db8;font-weight:700;white-space:nowrap}
.al-rpt table.rpt-table td.left,.al-rpt table.rpt-table th.left{text-align:left}
.al-rpt table.rpt-table td.center,.al-rpt table.rpt-table th.center{text-align:center}
.al-rpt table.rpt-table td.num,.al-rpt table.rpt-table th.num{text-align:right;white-space:nowrap}
.al-rpt table.rpt-table th.right,.al-rpt table.rpt-table td.right{text-align:right}
.al-rpt table.rpt-table th.sub,.al-rpt table.rpt-table th.final{color:#7c4a03}
.al-rpt table.rpt-table td.sub,.al-rpt table.rpt-table td.final{white-space:nowrap}
.al-rpt table.rpt-table tfoot th{background:#1a6db8;color:#fff;font-weight:700}
.al-rpt table.rpt-table tr.grp-row td{background:#eef6fe;font-weight:700;text-align:left;color:#1a6db8}
.al-rpt table.rpt-table tr.sub-row td{background:#f8f9fa;font-weight:700;text-align:left}
.al-rpt table.rpt-table tr.sub-row td:last-child{text-align:right}
.al-rpt table.rpt-stats{width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 0 12px -8px}
.al-rpt table.rpt-stats td{background:#f8f9fa;border:1px solid #e2e6e9;border-radius:6px;padding:8px 10px;vertical-align:top}
.al-rpt table.rpt-stats span{display:block;font-size:10px;color:#687178;text-transform:uppercase;font-weight:700}
.al-rpt table.rpt-stats b{display:block;font-size:15px;font-weight:700;color:#1f272e;margin-top:2px}
.al-rpt .rpt-note{font-size:11px;color:#687178;margin:0 0 10px}
.al-rpt .rpt-empty{padding:28px 12px;text-align:center;color:#687178;border:1px dashed #d1d8dd;border-radius:6px}
.al-rpt .thumb{width:42px;height:36px;object-fit:contain;vertical-align:middle}
.al-rpt .thumb-lg{width:62px;height:52px;object-fit:contain;vertical-align:middle}
.al-rpt .no-thumb{display:inline-block;width:42px;height:36px;line-height:36px;text-align:center;background:#f3f5f6;border:1px solid #e2e6e9;border-radius:4px;color:#98a2aa;font-size:11px}
.al-rpt .print-head{width:100%;border-collapse:collapse;border-bottom:2px solid #1a6db8;margin-bottom:14px}
.al-rpt .print-head td{vertical-align:top;padding:0 0 10px}
.al-rpt .print-head .brand{font-size:22px;font-weight:800;color:#1a6db8;letter-spacing:.5px}
.al-rpt .print-head .tagline{font-size:10px;letter-spacing:1px;color:#687178}
.al-rpt .print-head .doc-title{font-size:22px;font-weight:800;color:#1a6db8;text-align:right}
.al-rpt .print-head .doc-meta{text-align:right;font-size:12px;color:#3c4850}
.al-rpt .print-to{margin:0 0 12px;line-height:1.7}
.al-rpt .cost-box{margin:16px 0 0 auto;width:330px;max-width:100%}
.al-rpt .cost-box table{width:100%;border-collapse:collapse}
.al-rpt .cost-box td{padding:6px 0;border-bottom:1px solid #e2e6e9}
.al-rpt .cost-box td:last-child{text-align:right;font-weight:700;white-space:nowrap}
.al-rpt .cost-box tr.total td{border-top:1px solid #cbd2d8;border-bottom:0;padding-top:9px;font-weight:700}
.al-rpt .cost-box tr.grand td{background:#eef6fe;color:#1a6db8;font-size:15px;font-weight:800;padding:10px 12px;border:0}
.al-rpt .signature{margin-top:42px;text-align:right;font-weight:700}
.al-rpt .sign-block{margin-top:36px;width:100%;border-collapse:collapse}
.al-rpt .sign-block td{width:50%;vertical-align:top;text-align:center}
.al-rpt .sign-block .line{height:64px}
.al-rpt .terms{margin-top:14px;font-size:11px;color:#3c4850;white-space:pre-line}
.al-rpt .right{text-align:right}
.al-rpt .meta-line{font-size:12px;color:#687178;margin:0 0 10px}
.al-rpt .rpt-section-title{font-size:14px;color:#1a6db8;margin:14px 0 6px}
.al-rpt .pill{display:inline-block;padding:2px 7px;border-radius:10px;background:#eef6fe;color:#1a6db8;font-size:11px;font-weight:700}
.al-rpt .badge-muted{color:#8a949b}
.al-rpt .rpt-warning{border:1px solid #f0b4b4;background:#fff5f5;color:#9b1c1c;padding:8px 10px;border-radius:6px;margin:0 0 10px;font-size:12px;line-height:1.5}
@media print{
  .al-rpt{font-size:10.5px}
  .al-rpt table.rpt-table{font-size:9px;min-width:0!important;width:100%;table-layout:auto}
  .al-rpt table.rpt-table th,.al-rpt table.rpt-table td{padding:3px 4px;word-break:break-word;overflow-wrap:anywhere}
  .al-rpt .tablewrap{overflow:visible}
  .al-rpt .print-head .brand,.al-rpt .print-head .doc-title{font-size:18px}
  .al-rpt .rpt-stats b{font-size:13px}
}
"""


def _stat_row(items):
    if not items:
        return ""
    cells = []
    for item in items:
        label, value = item
        cells.append(
            "<td><span>{0}</span><b>{1}</b></td>".format(_esc(label), _esc(value))
        )
    return '<table class="rpt-stats"><tr>{0}</tr></table>'.format("".join(cells))


def _thumb(url, large=False):
    clean = _safe_image_url(url)
    if clean:
        cls = "thumb-lg" if large else "thumb"
        return '<img class="{0}" src="{1}" alt="">'.format(cls, _esc(clean))
    return '<span class="no-thumb">—</span>'


def _has_more(row):
    return ""


def _table(headers, body_rows, footer_html=None, min_width=None):
    def _head_cell(h):
        if isinstance(h, dict):
            cls = h.get("cls") or ""
            label = h.get("label") or ""
        else:
            cls = ""
            label = h
        cls_attr = ' class="{0}"'.format(_esc(cls)) if cls else ""
        return "<th{0}>{1}</th>".format(cls_attr, _esc(label))

    head = "".join(_head_cell(h) for h in headers)
    style = ' style="min-width:{0}px"'.format(int(min_width)) if min_width else ""
    foot = ('<tfoot>{0}</tfoot>'.format(footer_html)) if footer_html else ""
    return (
        '<div class="tablewrap"><table class="rpt-table"{0}>'
        "<thead><tr>{1}</tr></thead><tbody>{2}</tbody>{3}</table></div>"
    ).format(style, head, body_rows, foot)


def _image_thumb_cell(url):
    return '<td class="center">{0}</td>'.format(_thumb(url))


def _empty_report_html(data, detail_msg):
    row_count = int(data.get("row_count") or 0)
    source = str(data.get("source") or "").strip().lower()
    if source == "quotation":
        # Form Quotation không có các nút «Tính lại»/«Tính lại tất cả»/«+ Thêm sản phẩm»
        # của trang Pricing Center ⇒ dùng câu riêng, ⛔ trỏ nút không tồn tại.
        if row_count > 0:
            return '<div class="rpt-empty">{0}</div>'.format(_esc(
                _("Báo giá này chưa có kết quả tính giá BOM cho sản phẩm — báo cáo chỉ có dữ liệu với báo giá lập từ trang «Tính giá & lập báo giá».")
            ))
        return '<div class="rpt-empty">{0}</div>'.format(_esc(
            _("Báo giá này chưa có sản phẩm nào nên chưa có dữ liệu để lập báo cáo.")
        ))
    if row_count > 0:
        return '<div class="rpt-empty">{0}</div>'.format(_esc(
            _("Có {0} sản phẩm nhưng {1} Bấm «Tính lại» cho từng sản phẩm (hoặc «Tính lại tất cả») rồi mở lại báo cáo.").format(
                row_count, detail_msg
            )
        ))
    return '<div class="rpt-empty">{0}</div>'.format(_esc(
        _("Chưa có sản phẩm nào trong báo giá. Bấm «+ Thêm sản phẩm» để thêm sản phẩm và tính giá.")
    ))


def _render_materials(data, quote_info):
    if not data.get("has_data"):
        return _empty_report_html(
            data,
            _("chưa có vật tư nào trong kết quả tính giá."),
        )
    currency = (quote_info or {}).get("currency")
    stats = [
        (g["label"], _fmt_money(g["amount"], currency))
        for g in data["summary_groups"]
    ]
    quote_no = str((quote_info or {}).get("quote_no") or "").strip()
    meta = _("Báo giá: {0} · Tổng hợp vật tư của {1} sản phẩm, gom theo nhóm").format(
        quote_no or _("chưa cấp số"), data["product_count"]
    )
    all_rows = [r for grp in data["groups"] for r in grp["rows"]]
    show_image = any(r.get("image") for r in all_rows)
    headers = [{"label": _("STT"), "cls": "center"}]
    if show_image:
        headers.append({"label": _("Ảnh"), "cls": "center"})
    headers += [
        {"label": _("Mã vật tư"), "cls": "left"},
        {"label": _("Tên vật tư"), "cls": "left"},
        {"label": _("Rộng (mm)"), "cls": "num"},
        {"label": _("Cao (mm)"), "cls": "num"},
        {"label": _("Dày (mm)"), "cls": "num"},
        {"label": _("Tổng SL"), "cls": "num"},
        {"label": _("Tổng Dài"), "cls": "num"},
        {"label": _("KL"), "cls": "num"},
        {"label": _("ĐVT"), "cls": "left"},
        {"label": _("Màu sắc"), "cls": "left"},
        {"label": _("Nơi cấp"), "cls": "left"},
        {"label": _("Vị trí lắp đặt"), "cls": "left"},
        {"label": _("Góc cắt"), "cls": "left"},
        {"label": _("Đơn giá"), "cls": "num"},
        {"label": _("Thành tiền"), "cls": "num"},
    ]
    ncols = len(headers)

    def _dim_cell(value):
        text = _fmt_dimension_value(value)
        return '<td class="num">{0}</td>'.format(_esc(text) if text else '<span class="badge-muted">—</span>')

    body = []
    for group in data["groups"]:
        group_uom = group.get("uom") or ""
        body.append(
            '<tr class="grp-row"><td colspan="{0}" class="left">{1} · {2} {3}</td></tr>'.format(
                ncols, _esc(group["label"]), len(group["rows"]), _esc(_("mã vật tư"))
            )
        )
        for idx, row in enumerate(group["rows"], 1):
            qty_val = row.get("pieces") if _num(row.get("pieces")) > 0 else row["qty"]
            uom = row.get("uom") or group_uom or "—"
            total_length = row.get("total_length_mm")
            if total_length is not None and _num(total_length) <= 0:
                total_length = None
            kl = row.get("kl")
            if kl is not None and _num(kl) <= 0:
                kl = None
            cells = ['<td class="center">{0}</td>'.format(idx)]
            if show_image:
                cells.append(_image_thumb_cell(row.get("image")))
            cells += [
                '<td class="left">{0}</td>'.format(_esc(row["code"] or "—")),
                '<td class="left">{0}</td>'.format(_esc(row["name"])),
                _dim_cell(row.get("width_mm")),
                _dim_cell(row.get("height_mm")),
                _dim_cell(row.get("thickness_mm")),
                '<td class="num">{0}</td>'.format(_esc(_fmt_qty_compact(qty_val))),
                '<td class="num">{0}</td>'.format(
                    _fmt_qty_compact(total_length) if total_length is not None else "—"
                ),
                '<td class="num">{0}</td>'.format(
                    _fmt_num(kl, 2) if kl is not None else "—"
                ),
                '<td class="left">{0}</td>'.format(_esc(uom)),
                '<td class="left">{0}</td>'.format(_esc(row.get("color") or "—")),
                '<td class="left">{0}</td>'.format(_esc(row.get("supplier") or "—")),
                '<td class="left">{0}</td>'.format(_esc(row.get("install_position") or "")),
                '<td class="left">{0}</td>'.format(_esc(row.get("cut_angle") or "—")),
                '<td class="num">{0}</td>'.format(_fmt_num(row["unit_price"], 0)),
                '<td class="num"><b>{0}</b></td>'.format(_fmt_money(row["amount"], currency)),
            ]
            body.append("<tr>{0}</tr>".format("".join(cells)))
        body.append(
            '<tr class="sub-row"><td colspan="{0}" class="left">{1}</td>'
            '<td class="num">{2}</td></tr>'.format(
                ncols - 1,
                _esc(_("Cộng {0}").format(group["label"])),
                _fmt_money(group["subtotal"], currency),
            )
        )
    footer = '<tr><th colspan="{0}">{1}</th><th class="num">{2}</th></tr>'.format(
        ncols - 1,
        _esc(_("TỔNG CỘNG")),
        _fmt_money(data["grand_total"], currency),
    )
    unit_note = _(
        "Đơn vị: Tổng Dài của nhôm tính bằng mm; kính/tấm 2D tính bằng m²; "
        "KL kính = diện tích (m²). «—» = không có số liệu."
    )
    return (
        _stat_row(stats)
        + '<p class="meta-line">{0}</p>'.format(_esc(meta))
        + _table(headers, "".join(body), footer, min_width=130 * ncols)
        + '<p class="rpt-note">{0}</p>'.format(_esc(unit_note))
    )


def _render_cost(data, quote_info):
    if not data.get("has_data"):
        return _empty_report_html(
            data,
            _("chưa có kết quả tính giá để phân tích chi phí."),
        )
    currency = (quote_info or {}).get("currency")
    show_image = any(r.get("image") for r in data.get("rows") or [])
    detail_columns = data.get("detail_columns") or []

    def _section_table(columns, values_key, totals_src, has_src):
        headers = [
            {"label": _("Mã SP KH"), "cls": "left"},
            {"label": _("Mã SP"), "cls": "left"},
        ]
        if show_image:
            headers.append({"label": _("Ảnh"), "cls": "center"})
        headers += [
            {"label": _("Diễn giải / kích thước"), "cls": "left"},
            {"label": _("Màu sắc"), "cls": "left"},
            {"label": _("SL"), "cls": "num"},
        ]
        for col in columns:
            cls = "right"
            if col.get("is_final"):
                cls += " final"
            elif col.get("is_subtotal"):
                cls += " sub"
            headers.append({"label": col["label"], "cls": cls.strip()})
        base_count = len(headers) - len(columns)
        body = []
        for row in data["rows"]:
            cells = [
                '<td class="left">{0}</td>'.format(_esc(row["customer_code"] or "—")),
                '<td class="left">{0}</td>'.format(_esc(row["product_code"] or "—")),
            ]
            if show_image:
                cells.append(_image_thumb_cell(row.get("image")))
            cells += [
                '<td class="left">{0}<br><span class="muted small">{1}</span></td>'.format(
                    _nl2br(row["description"] or row["item_name"]),
                    _esc(row["dimensions"] or "—"),
                ),
                '<td class="left">{0}</td>'.format(_esc(row.get("color") or "—")),
                '<td class="num">{0}</td>'.format(_fmt_num(row["qty"], 0)),
            ]
            row_values = row.get(values_key)
            for col in columns:
                val = (row_values or {}).get(col["key"])
                if val is None:
                    cells.append('<td class="badge-muted num">—</td>')
                elif col["key"] == "sell" or col.get("is_final") or col.get("is_subtotal"):
                    cells.append('<td class="num"><b>{0}</b></td>'.format(_fmt_money(val, currency)))
                else:
                    cells.append('<td class="num">{0}</td>'.format(_fmt_money(val, currency)))
            body.append("<tr>{0}</tr>".format("".join(cells)))
        total_cells = ['<th colspan="{0}">{1}</th>'.format(base_count, _esc(_("TỔNG CỘNG")))]
        for col in columns:
            if has_src is not None and not has_src.get(col["key"]):
                total_cells.append('<th class="num">—</th>')
            else:
                total_cells.append(
                    '<th class="num">{0}</th>'.format(
                        _fmt_money((totals_src or {}).get(col["key"]), currency)
                    )
                )
        return _table(
            headers, "".join(body), "<tr>{0}</tr>".format("".join(total_cells)),
            min_width=max(900, base_count * 130 + len(columns) * 120),
        )

    note = _(
        "Ma trận chi phí ĐẦY ĐỦ theo từng sản phẩm: vật liệu (nhôm, kính, phụ "
        "kiện, VTP), nhân công (SX, LĐ), chi phí khác/overhead, lợi nhuận, "
        "VAT và giá bán theo đúng các dòng cost template thực tế. Số liệu lấy "
        "từ kết quả tính giá thật của từng dòng, nhân theo số lượng."
    )
    # Thứ tự đợt 2026-12-19: «Chi tiết theo nhóm chi phí» ở TRÊN, «Cấu trúc
    # chi phí đầy đủ (theo mẫu tính giá)» ở DƯỚI (đồng bộ màn Pricing Center).
    sections = [
        '<h4 class="rpt-section-title">{0}</h4>'.format(_esc(_("Chi tiết theo nhóm chi phí"))),
        _section_table(data.get("columns") or [], "values", data.get("totals"), None),
    ]
    if detail_columns:
        sections += [
            '<h4 class="rpt-section-title">{0}</h4>'.format(
                _esc(_("Cấu trúc chi phí đầy đủ (theo mẫu tính giá)"))
            ),
            _section_table(
                detail_columns, "detail_values", data.get("detail_totals"), data.get("detail_has")
            ),
        ]
    return '<p class="meta-line">{0}</p>'.format(_esc(note)) + "".join(sections)


def _render_aluminum(data, quote_info):
    if not data.get("has_data"):
        return _empty_report_html(
            data,
            _("chưa có vật tư nhôm trong kết quả tính giá."),
        )
    st = data["stats"]
    stats = [
        (_("Số dòng cắt"), _fmt_num(st["line_count"])),
        (_("Tổng số thanh"), _fmt_num(st["total_pieces"])),
        (_("Tổng chiều dài"), _fmt_num(st["total_length_m"], 2) + " m"),
        (_("Tổng khối lượng"), _fmt_num(st["total_weight_kg"], 2) + " kg"),
    ]
    note = _("Danh sách cắt 1D: mỗi dòng là một thanh cần cắt cho một sản phẩm — không gom tổng giữa các sản phẩm để phục vụ tối ưu cắt thanh và mua hàng theo màu/nơi cấp.")
    show_image = any(r.get("image") for r in data["rows"])
    headers = [
        {"label": _("STT"), "cls": "center"},
        {"label": _("Mã SP"), "cls": "left"},
        {"label": _("Mã KH"), "cls": "left"},
    ]
    if show_image:
        headers.append({"label": _("Ảnh"), "cls": "center"})
    headers += [
        {"label": _("Mã vật tư"), "cls": "left"},
        {"label": _("Diễn giải"), "cls": "left"},
        {"label": _("Dài (mm)"), "cls": "num"},
        {"label": _("Góc cắt"), "cls": "left"},
        {"label": _("SL"), "cls": "num"},
        {"label": _("Màu sắc"), "cls": "left"},
        {"label": _("Tỷ trọng (kg/m)"), "cls": "num"},
        {"label": _("Khối lượng (kg)"), "cls": "num"},
        {"label": _("Nơi cấp"), "cls": "left"},
        {"label": _("Vị trí lắp"), "cls": "left"},
    ]
    weight_index = next(
        (i for i, h in enumerate(headers, 1) if h.get("label") == _("Khối lượng (kg)")),
        len(headers),
    )
    label_span = weight_index - 1
    rest_span = len(headers) - weight_index
    body = []
    for idx, row in enumerate(data["rows"], 1):
        cells = [
            '<td class="center">{0}</td>'.format(idx),
            '<td class="left">{0}</td>'.format(_esc(row["product_code"] or "—")),
            '<td class="left">{0}</td>'.format(_esc(row["customer_code"] or "—")),
        ]
        if show_image:
            cells.append(_image_thumb_cell(row.get("image")))
        cells += [
            '<td class="left">{0}</td>'.format(_esc(row["material_code"] or "—")),
            '<td class="left">{0}</td>'.format(_esc(row["name"])),
            '<td class="num">{0}</td>'.format(_fmt_num(row["length_mm"], 0)),
            '<td class="left">{0}</td>'.format(_esc(row.get("cut_angle") or "—")),
            '<td class="num">{0}</td>'.format(_fmt_num(row["qty"], 0)),
            '<td class="left">{0}</td>'.format(_esc(row["color"])),
            '<td class="num">{0}</td>'.format(_fmt_num(row["kg_per_m"], 3)),
            '<td class="num">{0}</td>'.format(_fmt_num(row["weight_kg"], 2)),
            '<td class="left">{0}</td>'.format(_esc(row["supplier"])),
            '<td class="left">{0}</td>'.format(_esc(row["install_position"])),
        ]
        body.append("<tr>{0}</tr>".format("".join(cells)))
    footer = (
        '<tr><th colspan="{0}">{1}</th><th class="num">{2} kg</th><th colspan="{3}"></th></tr>'
    ).format(
        label_span, _esc(_("TỔNG CỘNG")),
        _fmt_num(st["total_weight_kg"], 2), rest_span,
    )
    return _stat_row(stats) + '<p class="rpt-note">{0}</p>'.format(_esc(note)) + _table(
        headers, "".join(body), footer, min_width=1300 if show_image else 1140
    )


def _render_glass(data, quote_info):
    if not data.get("has_data"):
        return _empty_report_html(
            data,
            _("chưa có vật tư kính trong kết quả tính giá."),
        )
    st = data["stats"]
    currency = (quote_info or {}).get("currency")
    stats = [
        (_("Số dòng kính"), _fmt_num(st["line_count"])),
        (_("Tổng số tấm"), _fmt_num(st["total_pieces"])),
        (_("Tổng diện tích"), _fmt_num(st["total_area"], 2) + " m²"),
        (_("Tổng thành tiền"), _fmt_money(st["total_amount"], currency)),
    ]
    note = _("Danh sách cắt kính: mỗi dòng là một tấm kính cần cắt cho một sản phẩm — không gom tổng giữa các sản phẩm.")
    show_image = any(r.get("image") for r in data["rows"])
    headers = [
        {"label": _("STT"), "cls": "center"},
        {"label": _("Mã SP"), "cls": "left"},
        {"label": _("Mã KH"), "cls": "left"},
    ]
    if show_image:
        headers.append({"label": _("Ảnh"), "cls": "center"})
    headers += [
        {"label": _("Mã vật tư"), "cls": "left"},
        {"label": _("Diễn giải"), "cls": "left"},
        {"label": _("Rộng (mm)"), "cls": "num"},
        {"label": _("Cao (mm)"), "cls": "num"},
        {"label": _("SL"), "cls": "num"},
        {"label": _("Màu kính"), "cls": "left"},
        {"label": _("Diện tích (m²)"), "cls": "num"},
        {"label": _("Đơn giá"), "cls": "num"},
        {"label": _("Thành tiền"), "cls": "num"},
        {"label": _("Nơi cấp"), "cls": "left"},
        {"label": _("Vị trí lắp"), "cls": "left"},
    ]
    label_span = 10 if show_image else 9
    body = []
    for idx, row in enumerate(data["rows"], 1):
        cells = [
            '<td class="center">{0}</td>'.format(idx),
            '<td class="left">{0}</td>'.format(_esc(row["product_code"] or "—")),
            '<td class="left">{0}</td>'.format(_esc(row["customer_code"] or "—")),
        ]
        if show_image:
            cells.append(_image_thumb_cell(row.get("image")))
        cells += [
            '<td class="left">{0}</td>'.format(_esc(row["material_code"] or "—")),
            '<td class="left">{0}</td>'.format(_esc(row["name"])),
            '<td class="num">{0}</td>'.format(_fmt_num(row["width_mm"], 0)),
            '<td class="num">{0}</td>'.format(_fmt_num(row["height_mm"], 0)),
            '<td class="num">{0}</td>'.format(_fmt_num(row["qty"], 0)),
            '<td class="left">{0}</td>'.format(_esc(row["color"])),
            '<td class="num">{0}</td>'.format(_fmt_num(row["area"], 3)),
            '<td class="num">{0}</td>'.format(_fmt_num(row["unit_price"], 0)),
            '<td class="num"><b>{0}</b></td>'.format(_fmt_money(row["amount"], currency)),
            '<td class="left">{0}</td>'.format(_esc(row["supplier"])),
            '<td class="left">{0}</td>'.format(_esc(row["install_position"])),
        ]
        body.append("<tr>{0}</tr>".format("".join(cells)))
    footer = (
        '<tr><th colspan="{0}">{1}</th><th class="num">{2}</th><th></th>'
        '<th class="num">{3}</th><th colspan="2"></th></tr>'
    ).format(
        label_span, _esc(_("TỔNG CỘNG")), _fmt_num(st["total_area"], 3),
        _fmt_money(st["total_amount"], currency),
    )
    return _stat_row(stats) + '<p class="rpt-note">{0}</p>'.format(_esc(note)) + _table(
        headers, "".join(body), footer, min_width=1200 if show_image else 1040
    )


def _render_hardware(data, quote_info):
    if not data.get("has_data"):
        return _empty_report_html(
            data,
            _("chưa có phụ kiện / vật tư phụ trong kết quả tính giá."),
        )
    st = data["stats"]
    currency = (quote_info or {}).get("currency")
    uom_suffix = (" " + st["uom"]) if st.get("uom") else ""
    stats = [
        (_("Phụ kiện"), _("{0} mã").format(st["pk_count"])),
        (_("Vật tư phụ"), _("{0} mã").format(st["vtp_count"])),
        (_("Tổng số lượng"), _fmt_num(st["total_qty"], 0) + uom_suffix),
        (_("Tổng thành tiền"), _fmt_money(st["total_amount"], currency)),
    ]
    note = _("Gom theo mã vật tư — tổng nhu cầu phụ kiện & vật tư phụ trên toàn bộ báo giá, phục vụ mua hàng.")
    show_image = any(r.get("image") for r in data["rows"])
    headers = [{"label": _("STT"), "cls": "center"}]
    if show_image:
        headers.append({"label": _("Ảnh"), "cls": "center"})
    headers += [
        {"label": _("Mã vật tư"), "cls": "left"},
        {"label": _("Tên vật tư"), "cls": "left"},
        {"label": _("Nhóm"), "cls": "left"},
        {"label": _("ĐVT"), "cls": "left"},
        {"label": _("Tổng SL"), "cls": "num"},
        {"label": _("Đơn giá"), "cls": "num"},
        {"label": _("Thành tiền"), "cls": "num"},
        {"label": _("Nơi cấp"), "cls": "left"},
        {"label": _("Sử dụng cho SP"), "cls": "left"},
    ]
    label_span = 8 if show_image else 7
    body = []
    for idx, row in enumerate(data["rows"], 1):
        cells = ['<td class="center">{0}</td>'.format(idx)]
        if show_image:
            cells.append(_image_thumb_cell(row.get("image")))
        cells += [
            '<td class="left">{0}</td>'.format(_esc(row["code"] or "—")),
            '<td class="left">{0}</td>'.format(_esc(row["name"])),
            '<td class="left"><span class="pill">{0}</span></td>'.format(_esc(row["group_label"])),
            '<td class="left">{0}</td>'.format(_esc(row["uom"] or "—")),
            '<td class="num"><b>{0}</b></td>'.format(_fmt_num(row["qty"], 0)),
            '<td class="num">{0}</td>'.format(_fmt_num(row["unit_price"], 0)),
            '<td class="num"><b>{0}</b></td>'.format(_fmt_money(row["amount"], currency)),
            '<td class="left">{0}</td>'.format(_esc(row["supplier"])),
            '<td class="left small">{0}</td>'.format(_esc(", ".join(row["used_in"]))),
        ]
        body.append("<tr>{0}</tr>".format("".join(cells)))
    footer = '<tr><th colspan="{0}">{1}</th><th class="num">{2}</th><th colspan="2"></th></tr>'.format(
        label_span, _esc(_("TỔNG CỘNG")), _fmt_money(st["total_amount"], currency)
    )
    return _stat_row(stats) + '<p class="rpt-note">{0}</p>'.format(_esc(note)) + _table(
        headers, "".join(body), footer, min_width=1000 if show_image else 880
    )


def _strip_terms_heading(text):
    """Bỏ tiêu đề «Điều khoản & ghi chú» lặp trong nội dung điều khoản/ghi chú."""
    raw = str(text or "").strip()
    if not raw:
        return ""
    lines = raw.split("\n")
    while lines:
        first = lines[0].strip()
        if not first:
            lines.pop(0)
            continue
        stripped_title = re.sub(
            r"^(?:điều\s+khoản(?:\s*(?:&|và)\s*ghi\s+chú)?|ghi\s+chú|điều\s+khoản\s+thanh\s+toán)\s*:?\s*",
            "", first, flags=re.I,
        ).strip()
        if stripped_title == "":
            lines.pop(0)
            continue
        lines[0] = stripped_title
        break
    return "\n".join(lines).strip()


def _render_print(data, quote_info):
    currency = data.get("currency")
    body_rows = []
    for idx, row in enumerate(data.get("rows") or [], 1):
        body_rows.append(
            "<tr>"
            '<td class="center">{0}</td>'
            '<td class="center">{1}</td>'
            '<td class="left">{2}</td>'
            '<td class="left">{3}</td>'
            '<td class="left">{4}</td>'
            '<td class="num">{5}</td>'
            '<td class="num">{6}</td>'
            '<td class="num">{7}</td>'
            '<td class="left">{8}</td>'
            '<td class="num">{9}</td>'
            '<td class="num"><b>{10}</b></td>'
            "</tr>".format(
                idx,
                _thumb(row["image"], large=True),
                _esc(row["customer_code"] or "—"),
                _esc(row["product_code"] or "—"),
                _nl2br(row["description"] or ""),
                _esc(row.get("width") or "—"),
                _esc(row.get("height") or "—"),
                _fmt_num(row["qty"], 0),
                _esc(row["uom"] or "—"),
                _fmt_money(row["unit_price"], currency),
                _fmt_money(row["amount"], currency),
            )
        )
    if not body_rows:
        empty_msg = _("Chưa có sản phẩm nào đủ điều kiện để in.") if int(data.get("row_count") or 0) > 0 \
            else _("Chưa có sản phẩm nào trong báo giá.")
        body_rows.append(
            '<tr><td colspan="11" class="left badge-muted">{0}</td></tr>'.format(_esc(empty_msg))
        )
    headers = [
        {"label": _("STT"), "cls": "center"},
        {"label": _("Ảnh"), "cls": "center"},
        {"label": _("Mã SP KH"), "cls": "left"},
        {"label": _("Mã SP"), "cls": "left"},
        {"label": _("Diễn giải"), "cls": "left"},
        {"label": _("Rộng (mm)"), "cls": "num"},
        {"label": _("Cao (mm)"), "cls": "num"},
        {"label": _("SL"), "cls": "num"},
        {"label": _("ĐVT"), "cls": "left"},
        {"label": _("Đơn giá"), "cls": "num"},
        {"label": _("Thành tiền"), "cls": "num"},
    ]
    table = _table(headers, "".join(body_rows), None, min_width=900)

    contact_lines = []
    if data.get("contact"):
        contact_lines.append(_("Người liên hệ: {0}").format(data["contact"]))
    if data.get("phone"):
        contact_lines.append(_("Điện thoại: {0}").format(data["phone"]))
    if data.get("email"):
        contact_lines.append(_("Email: {0}").format(data["email"]))
    contact_html = ""
    if contact_lines:
        contact_html = "<br>" + "<br>".join(_esc(x) for x in contact_lines)

    validity = ""
    if data.get("valid_till"):
        validity = '<div class="small muted right">{0}</div>'.format(
            _esc(_("Hiệu lực đến: {0}").format(data["valid_till"]))
        )
    terms_html = ""
    parts = []
    for raw in (data.get("payment_terms"), data.get("note")):
        cleaned = _strip_terms_heading(raw)
        if cleaned:
            parts.append(cleaned)
    if parts:
        terms_html = '<div class="terms"><b>{0}</b><br>{1}</div>'.format(
            _esc(_("Điều khoản & ghi chú")), _nl2br("\n".join(parts))
        )

    cost_box = (
        '<div class="cost-box"><table>'
        "<tr><td>{0}</td><td>{1}</td></tr>"
        "<tr><td>{2} ({3}%)</td><td>{4}</td></tr>"
        '<tr class="grand"><td>{5}</td><td>{6}</td></tr>'
        "</table></div>"
    ).format(
        _esc(_("Cộng tiền hàng")),
        _esc(_fmt_money(data["net_total"], currency)),
        _esc(_("Thuế VAT")),
        _esc(_fmt_num(data["vat_rate"], 0)),
        _esc(_fmt_money(data["vat_amount"], currency)),
        _esc(_("Tổng thanh toán")),
        _esc(_fmt_money(data["grand_total"], currency)),
    )

    header = (
        '<table class="print-head"><tr>'
        '<td><div class="brand">ALUMGLASS</div>'
        '<div class="tagline">{0}</div></td>'
        '<td><div class="doc-title">{1}</div>'
        '<div class="doc-meta"><b>{2}</b><br>{3}</div></td>'
        "</tr></table>"
    ).format(
        _esc(_("GIẢI PHÁP CỬA NHÔM & KÍNH")),
        _esc(_("BÁO GIÁ")),
        _esc(data["quote_no"]),
        _esc(_("Ngày báo giá: {0}").format(data["quote_date"] or "—")),
    )

    recipients = []
    recipients.append("<b>{0}:</b> {1}{2}".format(
        _esc(_("Kính gửi")), _esc(data["customer"]), contact_html
    ))
    if data.get("project"):
        recipients.append("<b>{0}:</b> {1}".format(_esc(_("Công trình")), _esc(data["project"])))
    if data.get("address"):
        recipients.append("<b>{0}:</b> {1}".format(_esc(_("Địa chỉ")), _esc(data["address"])))

    return (
        header
        + '<div class="print-to">{0}{1}</div>'.format(
            "<br>".join(recipients), validity
        )
        + table
        + cost_box
        + terms_html
        + '<div class="signature">ĐẠI DIỆN ĐƠN VỊ BÁO GIÁ</div>'
    )


def render_report_html(report_type, rows, quote_info=None, options=None):
    """Dựng HTML đầy đủ (kèm CSS phạm vi `.al-rpt`) cho báo cáo."""
    data = build_report(report_type, rows, quote_info, options)
    # Nguồn dựng báo cáo («quotation» = Print Format form Quotation, mặc định Pricing Center).
    data["source"] = str((options or {}).get("source") or "").strip().lower()
    rtype = data["type"]
    if rtype == "print":
        body = _render_print(data, quote_info)
    elif rtype == "materials":
        body = _render_materials(data, quote_info)
    elif rtype == "cost":
        body = _render_cost(data, quote_info)
    elif rtype == "aluminum":
        body = _render_aluminum(data, quote_info)
    elif rtype == "glass":
        body = _render_glass(data, quote_info)
    elif rtype == "hardware":
        body = _render_hardware(data, quote_info)
    else:
        body = ""
    title = REPORT_TITLES.get(rtype, REPORT_TITLES["materials"])
    heading = ""
    if rtype != "print":
        heading = '<div class="meta-line"><b>{0}</b></div>'.format(_esc(title))
    warnings_html = ""
    warnings = [str(w).strip() for w in (data.get("warnings") or []) if str(w).strip()]
    if warnings:
        warnings_html = '<div class="rpt-warning">' + "<br>".join(_esc(w) for w in warnings) + "</div>"
    orientation = "portrait" if rtype == "print" else "landscape"
    margin = "10mm" if rtype == "print" else "8mm"
    # wkhtmltopdf (pdf.py của Frappe) đọc rule `.print-format` chứ không nhận @page
    # ⇒ khai cả hai: @page cho trình duyệt, .print-format cho bản in/PDF.
    page_css = (
        "@page{{size:A4 {0};margin:{1}}}"
        ".print-format{{page-size:A4 {0};margin-top:{1};margin-bottom:{1};margin-left:{1};margin-right:{1}}}"
    ).format(orientation, margin)
    return '<style>{0}{1}</style><div class="al-rpt">{2}{3}{4}</div>'.format(
        page_css, _REPORT_CSS, heading, warnings_html, body
    )


# ══════════════════════════════════════════════════════════════════════════
# Đọc dữ liệu phụ trợ từ site (nhãn nhóm, tên màu) — chịu lỗi, ⛔ N+1
# ══════════════════════════════════════════════════════════════════════════
def _load_bucket_meta():
    """Đọc metadata AL Cost Bucket theo lô (nhãn, nhóm cha, thứ tự).

    Trả dict `{code_or_name: {label, parent, sort_order, report_group, role}}`;
    lỗi/thiếu quyền ⇒ rỗng để báo cáo vẫn dựng được với nhãn dự phòng.
    """
    meta = {}
    try:
        rows = frappe.get_all(
            "AL Cost Bucket",
            fields=[
                "name", "bucket_code", "bucket_name", "parent_bucket",
                "sort_order", "report_group", "bucket_role",
            ],
            limit_page_length=1000,
        )
    except Exception:
        return meta
    for row in rows or []:
        code = str(row.get("bucket_code") or "").strip()
        name = str(row.get("name") or "").strip()
        label = str(row.get("bucket_name") or code or name or "").strip()
        if not label:
            continue
        item = {
            "code": code or name,
            "label": label,
            "parent": str(row.get("parent_bucket") or "").strip(),
            "sort_order": int(row.get("sort_order") or 0),
            "report_group": str(row.get("report_group") or "").strip(),
            "role": str(row.get("bucket_role") or "").strip(),
        }
        for key in (code, name):
            if key:
                meta[key] = item
    return meta


def _bucket_labels_from_meta(meta):
    labels = {}
    for key, info in (meta or {}).items():
        if isinstance(info, dict) and info.get("label"):
            labels[key] = info["label"]
    return labels


def _load_bucket_labels():
    return _bucket_labels_from_meta(_load_bucket_meta())


def _load_cost_template_snapshots(rows):
    """Đọc snapshot cost template của các phiên bản BOM dòng đang dùng (1 lô).

    Trả dict `{bom_version_name: [items]}` và map thêm theo tên BOM (qua
    `current_version`) để tra theo cả hai khoá; lỗi/thiếu ⇒ {} (báo cáo dùng
    nhãn dự phòng, ⛔ chặn dựng báo cáo).
    """
    out = {}
    version_names = set()
    bom_names = set()
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        version = str(row.get("al_bom_version") or "").strip()
        bom = str(row.get("al_bom") or "").strip()
        if version:
            version_names.add(version)
        elif bom:
            bom_names.add(bom)
    if bom_names:
        try:
            bom_rows = frappe.get_all(
                "AL BOM",
                filters={"name": ["in", sorted(bom_names)[:500]]},
                fields=["name", "current_version"],
                limit_page_length=500,
            )
        except Exception:
            bom_rows = []
        for bom_row in bom_rows or []:
            current = str(bom_row.get("current_version") or "").strip()
            if current:
                version_names.add(current)
                out[str(bom_row.get("name") or "")] = current
    versions = {}
    if version_names:
        try:
            version_rows = frappe.get_all(
                "AL BOM Version",
                filters={"name": ["in", sorted(version_names)[:500]]},
                fields=["name", "cost_template_snapshot"],
                limit_page_length=500,
            )
        except Exception:
            version_rows = []
        for ver in version_rows or []:
            raw = ver.get("cost_template_snapshot")
            if not raw:
                continue
            try:
                snap = json.loads(raw) if isinstance(raw, str) else raw
            except (TypeError, ValueError):
                continue
            if not isinstance(snap, dict):
                continue
            items = snap.get("items")
            if isinstance(items, list):
                versions[str(ver.get("name") or "")] = [
                    it for it in items if isinstance(it, dict)
                ]
    snapshots = dict(versions)
    # Map tên BOM → danh sách dòng template của version hiện hành.
    for key in list(out.keys()):
        current = out.get(key)
        if current and current in versions:
            snapshots[key] = versions[current]
    return snapshots


def _load_color_names(rows):
    codes = set()
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        vars_dict = _parse_json_obj(row.get("al_bom_vars"))
        if not vars_dict and isinstance(row.get("vars"), dict):
            vars_dict = row.get("vars")
        for key in ("aluminum_color", "color_glass"):
            val = str(vars_dict.get(key) or "").strip()
            if val:
                codes.add(val)
        color_map = vars_dict.get("color_master_map")
        if isinstance(color_map, dict):
            for val in color_map.values():
                clean = str(val or "").strip()
                if clean:
                    codes.add(clean)
        result = row.get("result")
        if not isinstance(result, dict):
            result = _parse_json_obj(result) or _parse_json_obj(row.get("al_bom_result"))
        for line in (result.get("lines") if isinstance(result, dict) else []) or []:
            if not isinstance(line, dict):
                continue
            if line.get("color"):
                codes.add(str(line.get("color")).strip())
    if not codes:
        return {}
    names = {}
    try:
        meta = frappe.get_meta("AL Color Standard")
        if hasattr(meta, "has_field") and not meta.has_field("color_name"):
            return names
        found = frappe.get_all(
            "AL Color Standard",
            filters={"name": ["in", sorted(codes)[:500]]},
            fields=["name", "color_name"],
            limit_page_length=500,
        )
        for item in found:
            nm = str(item.get("color_name") or "").strip()
            if nm:
                names[item["name"]] = nm
    except Exception:
        return names
    return names


def _load_item_images(rows):
    """Lấy ảnh Item theo lô (1 truy vấn) cho các báo cáo; lỗi/thiếu quyền ⇒ rỗng."""
    codes = set()
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        code = str(row.get("item_code") or row.get("product_code") or "").strip()
        if code:
            codes.add(code)
        result = row.get("result")
        if not isinstance(result, dict):
            result = _parse_json_obj(result) or _parse_json_obj(row.get("al_bom_result"))
        if isinstance(result, dict):
            for line in result.get("lines") or []:
                if isinstance(line, dict):
                    lc = str(line.get("item_code") or "").strip()
                    if lc:
                        codes.add(lc)
    if not codes:
        return {}
    try:
        if hasattr(frappe, "has_permission") and not frappe.has_permission("Item", "read"):
            return {}
    except Exception:
        pass
    try:
        found = frappe.get_all(
            "Item",
            filters={"name": ["in", sorted(codes)[:1000]]},
            fields=["name", "image"],
            limit_page_length=1000,
        )
    except Exception:
        return {}
    images = {}
    for item in found or []:
        url = _absolute_image_url((item or {}).get("image") or "")
        if url:
            images[item.get("name")] = url
    return images


def _clean_quote_info(raw):
    if isinstance(raw, str):
        if len(raw) > 100 * 1024:
            frappe.throw(_("Thông tin báo giá gửi lên quá lớn. Tải lại trang rồi thử lại."))
        try:
            raw = json.loads(raw) if raw.strip() else {}
        except (TypeError, ValueError):
            frappe.throw(_("Thông tin báo giá gửi lên không hợp lệ. Tải lại trang rồi thử lại."))
    if not isinstance(raw, dict):
        raw = {}
    fields = (
        "quote_no", "quote_date", "valid_till", "customer", "contact",
        "phone", "email", "project", "address", "payment_terms", "note",
        "currency", "vat_rate", "net_total", "vat_amount", "grand_total",
    )
    out = {}
    for key in fields:
        value = raw.get(key)
        if value is not None:
            out[key] = value
    return out


def _check_report_permission():
    try:
        allowed = (
            frappe.has_permission("Quotation", "read")
            or frappe.has_permission("Quotation", "create")
        )
    except Exception:
        allowed = False
    if not allowed:
        frappe.throw(
            _("Bạn không có quyền xem báo giá. Liên hệ quản trị để được cấp quyền Báo giá."),
            frappe.PermissionError,
        )


# ══════════════════════════════════════════════════════════════════════════
# API cho trang Pricing Center
# ══════════════════════════════════════════════════════════════════════════
@frappe.whitelist()
def get_quote_report(report_type="materials", rows=None, quote_info=None):
    """Dựng HTML báo cáo từ các dòng đang tính trên trang Pricing Center."""
    _check_report_permission()
    rtype = str(report_type or "").strip().lower()
    if rtype not in ALLOWED_REPORT_TYPES:
        frappe.throw(
            _("Loại báo cáo không hợp lệ. Chọn lại báo cáo trong nút «Báo cáo» rồi thử lại.")
        )
    if isinstance(rows, str):
        if len(rows) > _MAX_PAYLOAD_BYTES:
            frappe.throw(
                _("Dữ liệu báo cáo quá lớn để xem trước. Rút gọn số dòng sản phẩm hoặc lưu báo giá rồi in từ phiếu.")
            )
        try:
            rows_list = json.loads(rows) if rows.strip() else []
        except (TypeError, ValueError):
            frappe.throw(_("Dữ liệu dòng sản phẩm gửi lên không hợp lệ. Tải lại trang rồi thử lại."))
    else:
        rows_list = rows
    if not isinstance(rows_list, list):
        rows_list = []
    if len(rows_list) > _MAX_ROWS:
        frappe.throw(
            _("Báo cáo có quá nhiều dòng (tối đa {0} dòng). Chia báo giá thành nhiều phần rồi thử lại.").format(_MAX_ROWS)
        )
    try:
        if len(json.dumps(rows_list, ensure_ascii=False)) > _MAX_PAYLOAD_BYTES:
            frappe.throw(
                _("Dữ liệu báo cáo quá lớn để xem trước. Rút gọn số dòng sản phẩm hoặc lưu báo giá rồi in từ phiếu.")
            )
    except (TypeError, ValueError):
        frappe.throw(_("Dữ liệu dòng sản phẩm gửi lên không hợp lệ. Tải lại trang rồi thử lại."))
    rows_list = enrich_rows_display(rows_list)
    info = _clean_quote_info(quote_info)
    bucket_meta = _load_bucket_meta()
    bucket_labels = _bucket_labels_from_meta(bucket_meta)
    options = {
        "bucket_labels": bucket_labels,
        "bucket_meta": bucket_meta,
        "cost_templates": _load_cost_template_snapshots(rows_list),
        "color_names": _load_color_names(rows_list),
        "item_images": _load_item_images(rows_list),
    }
    data = build_report(rtype, rows_list, info, options)
    warnings = [str(w).strip() for w in (data.get("warnings") or []) if str(w).strip()]
    html_text = render_report_html(rtype, rows_list, info, options)
    can_print = not (rtype == "print" and warnings)
    return {
        "report_type": rtype,
        "title": REPORT_TITLES[rtype],
        "html": html_text,
        "warnings": warnings,
        "can_print": can_print,
        "bucket_labels": bucket_labels,
    }


# ══════════════════════════════════════════════════════════════════════════
# API cho Print Format của Quotation (đọc chứng từ đã lưu, ⛔ tính lại)
# ══════════════════════════════════════════════════════════════════════════
def _can_read_quotation(name):
    try:
        return bool(frappe.has_permission("Quotation", "read", name))
    except TypeError:
        return bool(frappe.has_permission("Quotation", "read"))
    except Exception:
        return False


def _quotation_rows(doc):
    rows = []
    for item in doc.get("items") or []:
        data = {
            "item_code": item.get("item_code"),
            "product_code": item.get("item_code"),
            "item_name": item.get("item_name"),
            "product_name": item.get("item_name"),
            "customer_item_code": item.get("customer_item_code"),
            "description": item.get("description"),
            "qty": item.get("qty"),
            "uom": item.get("uom"),
            "rate": item.get("rate"),
            "unit_price": item.get("rate"),
            "price_before_vat": item.get("rate"),
            "amount": item.get("amount"),
            "image": item.get("image"),
            "al_bom": item.get("al_bom"),
            "al_bom_version": item.get("al_bom_version"),
            "al_bom_vars": item.get("al_bom_vars"),
            "al_bom_result": item.get("al_bom_result"),
            "result": item.get("al_bom_result"),
            "calc_status": "priced",
            "stale": False,
        }
        rows.append(data)
    return rows


def _quotation_quote_info(doc):
    customer = doc.get("customer_name") or doc.get("party_name") or ""
    contact = doc.get("contact_display") or ""
    if not contact and doc.get("contact_person"):
        contact = doc.get("contact_person")
    project = doc.get("project") or ""
    project_name = project
    if project:
        try:
            project_name = frappe.db.get_value("Project", project, "project_name") or project
        except Exception:
            project_name = project
    vat_rate = 0.0
    taxes = doc.get("taxes") or []
    total_tax = _num(doc.get("total_taxes_and_charges"))
    net_total = _num(doc.get("total"))
    if total_tax > 0 and net_total > 0:
        vat_rate = round(total_tax / net_total * 100.0, 4)
    elif taxes:
        for tax in taxes:
            rate = _num(tax.get("rate"))
            if rate > 0:
                vat_rate = rate
                break
    address = doc.get("address_display") or doc.get("customer_address") or ""
    terms_text = _html_to_text(doc.get("terms") or "")
    return {
        "quote_no": doc.get("name") or "",
        "quote_date": doc.get("transaction_date") or doc.get("posting_date") or "",
        "valid_till": doc.get("valid_till") or "",
        "customer": customer,
        "contact": contact,
        "phone": doc.get("contact_mobile") or "",
        "email": doc.get("contact_email") or "",
        "project": project_name,
        "address": address,
        "payment_terms": terms_text,
        "note": "",
        "currency": doc.get("currency") or "VND",
        "vat_rate": vat_rate,
        "net_total": net_total,
        "vat_amount": total_tax,
        "grand_total": _num(doc.get("grand_total")),
    }


def _render_quotation_report(quotation, report_type):
    rtype = str(report_type or "materials").strip().lower()
    if rtype not in ALLOWED_REPORT_TYPES:
        frappe.throw(
            _("Loại báo cáo không hợp lệ. Chọn lại báo cáo trong nút «Báo cáo» rồi thử lại.")
        )
    if not quotation or not _can_read_quotation(quotation):
        frappe.throw(
            _("Bạn không có quyền xem báo giá này. Liên hệ quản trị để được cấp quyền."),
            frappe.PermissionError,
        )
    doc = frappe.get_doc("Quotation", quotation)
    rows = enrich_rows_display(_quotation_rows(doc))
    info = _quotation_quote_info(doc)
    bucket_meta = _load_bucket_meta()
    options = {
        "bucket_labels": _bucket_labels_from_meta(bucket_meta),
        "bucket_meta": bucket_meta,
        "cost_templates": _load_cost_template_snapshots(rows),
        "color_names": _load_color_names(rows),
        "item_images": _load_item_images(rows),
        "source": "quotation",
    }
    return render_report_html(rtype, rows, info, options)


@frappe.whitelist()
def render_quotation_print_html(quotation):
    """Print Format «Báo giá AlumGlass» — bản in báo giá khách hàng."""
    return _render_quotation_report(quotation, "print")


@frappe.whitelist()
def render_quotation_report_html(quotation, report_type="materials"):
    """Print Format cho 5 báo cáo vật tư/chi phí của một Quotation đã lưu."""
    return _render_quotation_report(quotation, report_type)
