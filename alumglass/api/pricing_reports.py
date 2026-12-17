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
    description = _html_to_text(raw_desc) if raw_desc else ""
    if not description:
        description = name
    description = _strip_technical_lines(description)
    dimensions = str(data.get("dimensions") or "").strip() or _row_dimension_text(data, vars_dict)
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
    all_products, products, excluded, warnings = _split_products(rows)
    merged = {}
    for row in products:
        for line in row["lines"]:
            group = _bucket_group(line.get("cost_bucket"))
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
                    "uom": str(line.get("unit") or "").strip(),
                    "qty": 0.0,
                    "unit_price": _num(line.get("unit_price")),
                    "amount": 0.0,
                    "used_in": [],
                    "image": _safe_image_url(line.get("image") or item_images.get(code) or ""),
                }
                merged[key] = existing
            elif not existing.get("image"):
                existing["image"] = _safe_image_url(line.get("image") or item_images.get(code) or "")
            existing["qty"] += qty_total
            existing["amount"] += amount
            if not existing["uom"] and line.get("unit"):
                existing["uom"] = str(line.get("unit")).strip()
            used = row["product_code"] or row["item_name"]
            if used and used not in existing["used_in"]:
                existing["used_in"].append(used)

    all_rows = list(merged.values())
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


def build_cost_report(rows, quote_info=None, options=None):
    all_products, products, excluded, warnings = _split_products(rows)
    columns = [
        {"key": "material", "label": _("Vật liệu")},
        {"key": "labor", "label": _("Nhân công")},
        {"key": "machine", "label": _("Máy")},
        {"key": "overhead", "label": _("Chi phí chung")},
        {"key": "profit", "label": _("Lợi nhuận")},
        {"key": "sell", "label": _("Tổng tiền")},
    ]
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
            "qty": row["qty"],
            "image": row["image"],
            "has_result": has_result,
            "values": {},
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
            report_rows.append({
                "product_code": row["product_code"],
                "customer_code": row["customer_code"],
                "material_code": str(line.get("item_code") or "").strip(),
                "name": _line_name(line),
                "length_mm": length_mm,
                "qty": total_pieces,
                "color": _color_label(color_code, color_names),
                "kg_per_m": kg_per_m,
                "weight_kg": total_weight,
                "supplier": str(line.get("supplier_location") or "").strip() or "—",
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
                "supplier": str(line.get("supplier_location") or "").strip() or "—",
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
                    "supplier": str(line.get("supplier_location") or "").strip() or "—",
                    "used_in": [],
                    "image": _safe_image_url(line.get("image") or item_images.get(code) or ""),
                }
                merged[key] = existing
            elif not existing.get("image"):
                existing["image"] = _safe_image_url(line.get("image") or item_images.get(code) or "")
            existing["qty"] += qty_total
            existing["amount"] += amount
            if not existing["supplier"] or existing["supplier"] == "—":
                existing["supplier"] = str(line.get("supplier_location") or "").strip() or "—"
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
            "description": row["description"] or row["item_name"],
            "dimensions": row["dimensions"],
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
.al-rpt table.rpt-table th,.al-rpt table.rpt-table td{border:1px solid #d1d8dd;padding:6px 8px;text-align:right;vertical-align:top}
.al-rpt table.rpt-table th:first-child,.al-rpt table.rpt-table td:first-child{text-align:left}
.al-rpt table.rpt-table thead th{background:#eef6fe;color:#1a6db8;font-weight:700;white-space:nowrap}
.al-rpt table.rpt-table td.left,.al-rpt table.rpt-table th.left{text-align:left}
.al-rpt table.rpt-table td.num{white-space:nowrap}
.al-rpt table.rpt-table tfoot th{background:#1a6db8;color:#fff;font-weight:700}
.al-rpt table.rpt-table tr.grp-row td{background:#eef6fe;font-weight:700;text-align:left;color:#1a6db8}
.al-rpt table.rpt-table tr.sub-row td{background:#f8f9fa;font-weight:700;text-align:right}
.al-rpt table.rpt-table tr.sub-row td:first-child{text-align:right}
.al-rpt table.rpt-table tr.sub-row td.left{text-align:left}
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
.al-rpt .meta-line{font-size:12px;color:#687178;margin:0 0 10px}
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
        return '<th class="{0}">{1}</th>'.format(_esc(cls), _esc(label))

    head = "".join(_head_cell(h) for h in headers)
    style = ' style="min-width:{0}px"'.format(int(min_width)) if min_width else ""
    foot = ('<tfoot>{0}</tfoot>'.format(footer_html)) if footer_html else ""
    return (
        '<div class="tablewrap"><table class="rpt-table"{0}>'
        "<thead><tr>{1}</tr></thead><tbody>{2}</tbody>{3}</table></div>"
    ).format(style, head, body_rows, foot)


def _image_thumb_cell(url):
    return "<td>{0}</td>".format(_thumb(url))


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
    headers = [{"label": _("STT")}]
    if show_image:
        headers.append({"label": _("Ảnh")})
    headers += [
        {"label": _("Mã vật tư")},
        {"label": _("Tên vật tư"), "cls": "left"}, {"label": _("ĐVT")},
        {"label": _("Tổng nhu cầu")}, {"label": _("Đơn giá")},
        {"label": _("Thành tiền")}, {"label": _("Dùng cho SP"), "cls": "left"},
    ]
    ncols = len(headers)
    amount_span = 7 if show_image else 6
    body = []
    for group in data["groups"]:
        group_uom = group.get("uom") or ""
        body.append(
            '<tr class="grp-row"><td colspan="{0}">{1} · {2} {3}</td></tr>'.format(
                ncols, _esc(group["label"]), len(group["rows"]), _esc(_("mã vật tư"))
            )
        )
        for idx, row in enumerate(group["rows"], 1):
            qty_dec = 0 if group["code"] in ("VL_PK", "VL_VTP") else 3
            uom = row.get("uom") or group_uom or "—"
            cells = ["<td>{0}</td>".format(idx)]
            if show_image:
                cells.append(_image_thumb_cell(row.get("image")))
            cells += [
                "<td>{0}</td>".format(_esc(row["code"] or "—")),
                '<td class="left">{0}</td>'.format(_esc(row["name"])),
                "<td>{0}</td>".format(_esc(uom)),
                "<td>{0}</td>".format(_fmt_num(row["qty"], qty_dec)),
                "<td>{0}</td>".format(_fmt_num(row["unit_price"], 0)),
                "<td><b>{0}</b></td>".format(_fmt_money(row["amount"], currency)),
                '<td class="left small">{0}</td>'.format(_esc(", ".join(row["used_in"]))),
            ]
            body.append("<tr>{0}</tr>".format("".join(cells)))
        body.append(
            '<tr class="sub-row"><td colspan="{0}" class="left">{1}</td>'
            '<td>{2}</td><td class="left"></td></tr>'.format(
                amount_span,
                _esc(_("Cộng {0}").format(group["label"])),
                _fmt_money(group["subtotal"], currency),
            )
        )
    footer = '<tr><th colspan="{0}">{1}</th><th>{2}</th><th></th></tr>'.format(
        amount_span,
        _esc(_("TỔNG CỘNG")),
        _fmt_money(data["grand_total"], currency),
    )
    return _stat_row(stats) + '<p class="meta-line">{0}</p>'.format(_esc(meta)) + _table(
        headers, "".join(body), footer, min_width=900 if show_image else 780
    )


def _render_cost(data, quote_info):
    if not data.get("has_data"):
        return _empty_report_html(
            data,
            _("chưa có kết quả tính giá để phân tích chi phí."),
        )
    currency = (quote_info or {}).get("currency")
    show_image = any(r.get("image") for r in data.get("rows") or [])
    headers = [_("Mã SP KH"), _("Mã SP")]
    if show_image:
        headers.append(_("Ảnh"))
    headers += [
        {"label": _("Diễn giải / kích thước"), "cls": "left"}, _("SL"),
    ] + [col["label"] for col in data["columns"]]
    base_count = 5 if show_image else 4
    body = []
    note = _("Ma trận chi phí theo từng sản phẩm. Số liệu lấy từ kết quả tính giá thật của từng dòng, nhân theo số lượng.")
    for row in data["rows"]:
        cells = [
            "<td>{0}</td>".format(_esc(row["customer_code"] or "—")),
            "<td>{0}</td>".format(_esc(row["product_code"] or "—")),
        ]
        if show_image:
            cells.append(_image_thumb_cell(row.get("image")))
        cells += [
            '<td class="left">{0}<br><span class="muted small">{1}</span></td>'.format(
                _nl2br(row["description"] or row["item_name"]),
                _esc(row["dimensions"] or "—"),
            ),
            "<td>{0}</td>".format(_fmt_num(row["qty"], 0)),
        ]
        for col in data["columns"]:
            val = row["values"].get(col["key"])
            if val is None:
                cells.append('<td class="badge-muted">—</td>')
            elif col["key"] == "sell":
                cells.append("<td><b>{0}</b></td>".format(_fmt_money(val, currency)))
            else:
                cells.append("<td>{0}</td>".format(_fmt_money(val, currency)))
        body.append("<tr>{0}</tr>".format("".join(cells)))
    total_cells = ["<th colspan=\"{0}\">{1}</th>".format(base_count, _esc(_("TỔNG CỘNG")))]
    for col in data["columns"]:
        total_cells.append("<th>{0}</th>".format(_fmt_money(data["totals"].get(col["key"]), currency)))
    return '<p class="meta-line">{0}</p>'.format(_esc(note)) + _table(
        headers, "".join(body), "<tr>{0}</tr>".format("".join(total_cells)),
        min_width=900 if show_image else 760,
    )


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
    headers = [{"label": _("STT")}, {"label": _("Mã SP")}, {"label": _("Mã KH")}]
    if show_image:
        headers.append({"label": _("Ảnh")})
    headers += [
        {"label": _("Mã vật tư")},
        {"label": _("Diễn giải"), "cls": "left"}, {"label": _("Dài (mm)")},
        {"label": _("SL")}, {"label": _("Màu sắc")}, {"label": _("Tỷ trọng (kg/m)")},
        {"label": _("Khối lượng (kg)")}, {"label": _("Nơi cấp")}, {"label": _("Vị trí lắp")},
    ]
    label_span = 10 if show_image else 9
    body = []
    for idx, row in enumerate(data["rows"], 1):
        cells = [
            "<td>{0}</td>".format(idx),
            "<td>{0}</td>".format(_esc(row["product_code"] or "—")),
            "<td>{0}</td>".format(_esc(row["customer_code"] or "—")),
        ]
        if show_image:
            cells.append(_image_thumb_cell(row.get("image")))
        cells += [
            "<td>{0}</td>".format(_esc(row["material_code"] or "—")),
            '<td class="left">{0}</td>'.format(_esc(row["name"])),
            "<td>{0}</td>".format(_fmt_num(row["length_mm"], 0)),
            "<td>{0}</td>".format(_fmt_num(row["qty"], 0)),
            "<td>{0}</td>".format(_esc(row["color"])),
            "<td>{0}</td>".format(_fmt_num(row["kg_per_m"], 3)),
            "<td>{0}</td>".format(_fmt_num(row["weight_kg"], 2)),
            "<td>{0}</td>".format(_esc(row["supplier"])),
            "<td>{0}</td>".format(_esc(row["install_position"])),
        ]
        body.append("<tr>{0}</tr>".format("".join(cells)))
    footer = (
        '<tr><th colspan="{0}">{1}</th><th>{2} kg</th><th colspan="2"></th></tr>'
    ).format(label_span, _esc(_("TỔNG CỘNG")), _fmt_num(st["total_weight_kg"], 2))
    return _stat_row(stats) + '<p class="rpt-note">{0}</p>'.format(_esc(note)) + _table(
        headers, "".join(body), footer, min_width=1180 if show_image else 1020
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
    headers = [{"label": _("STT")}, {"label": _("Mã SP")}, {"label": _("Mã KH")}]
    if show_image:
        headers.append({"label": _("Ảnh")})
    headers += [
        {"label": _("Mã vật tư")},
        {"label": _("Diễn giải"), "cls": "left"}, {"label": _("Rộng (mm)")},
        {"label": _("Cao (mm)")}, {"label": _("SL")}, {"label": _("Màu kính")},
        {"label": _("Diện tích (m²)")}, {"label": _("Đơn giá")},
        {"label": _("Thành tiền")}, {"label": _("Nơi cấp")}, {"label": _("Vị trí lắp")},
    ]
    label_span = 10 if show_image else 9
    body = []
    for idx, row in enumerate(data["rows"], 1):
        cells = [
            "<td>{0}</td>".format(idx),
            "<td>{0}</td>".format(_esc(row["product_code"] or "—")),
            "<td>{0}</td>".format(_esc(row["customer_code"] or "—")),
        ]
        if show_image:
            cells.append(_image_thumb_cell(row.get("image")))
        cells += [
            "<td>{0}</td>".format(_esc(row["material_code"] or "—")),
            '<td class="left">{0}</td>'.format(_esc(row["name"])),
            "<td>{0}</td>".format(_fmt_num(row["width_mm"], 0)),
            "<td>{0}</td>".format(_fmt_num(row["height_mm"], 0)),
            "<td>{0}</td>".format(_fmt_num(row["qty"], 0)),
            "<td>{0}</td>".format(_esc(row["color"])),
            "<td>{0}</td>".format(_fmt_num(row["area"], 3)),
            "<td>{0}</td>".format(_fmt_num(row["unit_price"], 0)),
            "<td><b>{0}</b></td>".format(_fmt_money(row["amount"], currency)),
            "<td>{0}</td>".format(_esc(row["supplier"])),
            "<td>{0}</td>".format(_esc(row["install_position"])),
        ]
        body.append("<tr>{0}</tr>".format("".join(cells)))
    footer = (
        '<tr><th colspan="{0}">{1}</th><th>{2}</th><th></th><th>{3}</th><th colspan="2"></th></tr>'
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
    headers = [{"label": _("STT")}]
    if show_image:
        headers.append({"label": _("Ảnh")})
    headers += [
        {"label": _("Mã vật tư")},
        {"label": _("Tên vật tư"), "cls": "left"}, {"label": _("Nhóm")},
        {"label": _("ĐVT")}, {"label": _("Tổng SL")}, {"label": _("Đơn giá")},
        {"label": _("Thành tiền")}, {"label": _("Nơi cấp")},
        {"label": _("Sử dụng cho SP"), "cls": "left"},
    ]
    label_span = 8 if show_image else 7
    body = []
    for idx, row in enumerate(data["rows"], 1):
        cells = ["<td>{0}</td>".format(idx)]
        if show_image:
            cells.append(_image_thumb_cell(row.get("image")))
        cells += [
            "<td>{0}</td>".format(_esc(row["code"] or "—")),
            '<td class="left">{0}</td>'.format(_esc(row["name"])),
            '<td><span class="pill">{0}</span></td>'.format(_esc(row["group_label"])),
            "<td>{0}</td>".format(_esc(row["uom"] or "—")),
            "<td><b>{0}</b></td>".format(_fmt_num(row["qty"], 0)),
            "<td>{0}</td>".format(_fmt_num(row["unit_price"], 0)),
            "<td><b>{0}</b></td>".format(_fmt_money(row["amount"], currency)),
            "<td>{0}</td>".format(_esc(row["supplier"])),
            '<td class="left small">{0}</td>'.format(_esc(", ".join(row["used_in"]))),
        ]
        body.append("<tr>{0}</tr>".format("".join(cells)))
    footer = '<tr><th colspan="{0}">{1}</th><th>{2}</th><th colspan="2"></th></tr>'.format(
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
            "<td>{0}</td>"
            "<td>{1}</td>"
            "<td>{2}</td>"
            "<td>{3}</td>"
            '<td class="left">{4}</td>'
            "<td>{5}</td>"
            "<td>{6}</td>"
            "<td>{7}</td>"
            "<td>{8}</td>"
            "<td><b>{9}</b></td>"
            "</tr>".format(
                idx,
                _thumb(row["image"], large=True),
                _esc(row["customer_code"] or ""),
                _esc(row["product_code"] or "—"),
                _nl2br(row["description"] or ""),
                _esc(row["dimensions"] or "—"),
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
            '<tr><td colspan="10" class="left badge-muted">{0}</td></tr>'.format(_esc(empty_msg))
        )
    headers = [
        _("STT"), _("Ảnh"), _("Mã SP KH"), _("Mã SP"),
        {"label": _("Diễn giải"), "cls": "left"}, _("Kích thước"),
        _("SL"), _("ĐVT"), _("Đơn giá"), _("Thành tiền"),
    ]
    table = _table(headers, "".join(body_rows), None, min_width=760)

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
        validity = '<div class="small muted">{0}</div>'.format(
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
def _load_bucket_labels():
    labels = {}
    try:
        rows = frappe.get_all(
            "AL Cost Bucket",
            fields=["name", "bucket_code", "bucket_name"],
            limit_page_length=1000,
        )
    except Exception:
        return labels
    for row in rows:
        label = row.get("bucket_name") or row.get("name")
        if not label:
            continue
        if row.get("bucket_code"):
            labels[row["bucket_code"]] = label
        if row.get("name"):
            labels[row["name"]] = label
    return labels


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
    info = _clean_quote_info(quote_info)
    bucket_labels = _load_bucket_labels()
    options = {
        "bucket_labels": bucket_labels,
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
    rows = _quotation_rows(doc)
    info = _quotation_quote_info(doc)
    options = {
        "bucket_labels": _load_bucket_labels(),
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
