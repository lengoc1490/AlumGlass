"""API cho trang "Tính giá nhanh" (pricing-center) và dialog Tham số BOM.

Gồm 4 nhóm:
  - `get_variable_groups`: metadata nhóm biến (group_label/usage/is_system) để
    dialog phân loại biến vào 9 vùng mà ⛔ cần sửa `api/__init__.py`.
  - `validate_extra_var_row`: validator Excel cho bảng Biến mở rộng.
  - `export_calculation_xlsx`: xuất kết quả tính giá preview ra Excel.
  - `create_quotation_from_rows`: tạo Quotation nháp từ các dòng đã tính giá.

VỊ TRÍ: file MỚI cạnh `api/__init__.py` — không sửa file dùng chung đang có
agent khác giữ. Mọi hàm đều kiểm quyền và trả lỗi tiếng Việt có lối xử lý.
"""

import json
import unicodedata
from io import BytesIO

import frappe
from frappe import _
from frappe.utils import cint, escape_html, flt, getdate, today


# ══════════════════════════════════════════════════════════════════════════
# Tiện ích
# ══════════════════════════════════════════════════════════════════════════
def _parse_json_arg(value, default=None, label="dữ liệu"):
    if value is None or value == "":
        return default
    if isinstance(value, (dict, list)):
        return value
    try:
        return json.loads(value)
    except (TypeError, ValueError):
        frappe.throw(_("{0} gửi lên không hợp lệ. Vui lòng tải lại trang rồi thử lại.").format(label))


def _as_number(value):
    if value in (None, "", "None"):
        return None
    if isinstance(value, str):
        text = value.strip().replace(" ", "")
        if not text:
            return None
        # Người Việt hay gõ dấu phẩy thập phân (1,5) — chỉ đổi khi không có dấu chấm.
        if "," in text and "." not in text:
            text = text.replace(",", ".")
        text = text.replace(",", "")
        value = text
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _doctype_label(doctype):
    """Nhãn tiếng Việt cho DocType nội bộ — ⛔ phơi tên DocType tiếng Anh."""
    if doctype == "AL Variable Library":
        return _("Bảng biến dùng để tính giá")
    if doctype == "AL BOM":
        return _("BOM sản phẩm")
    if doctype == "AL Color Standard":
        return _("bảng mã màu")
    return _("dữ liệu này")


def _require_read(doctype):
    if not frappe.has_permission(doctype, "read"):
        frappe.throw(
            _("Bạn không có quyền xem {0}. Liên hệ quản trị để được cấp quyền.").format(
                _doctype_label(doctype)
            ),
            frappe.PermissionError,
        )


# ══════════════════════════════════════════════════════════════════════════
# 1) Metadata phân loại biến (dialog Tham số BOM)
# ══════════════════════════════════════════════════════════════════════════
@frappe.whitelist()
def get_variable_groups(variable_names=None):
    """Trả `{var_name: {group_label, usage, is_input, is_system}}` từ Thư viện biến.

    Chỉ đọc đúng các trường phân loại; biến không tồn tại bị bỏ qua để client
    rơi về phân loại tạm theo nhãn.
    """
    names = _parse_json_arg(variable_names, [], _("Danh sách biến"))
    if not isinstance(names, list):
        return {}
    clean = []
    seen = set()
    for name in names:
        name = str(name or "").strip()
        if name and name not in seen:
            seen.add(name)
            clean.append(name)
    if not clean:
        return {}
    if len(clean) > 500:
        clean = clean[:500]

    _require_read("AL Variable Library")
    meta = frappe.get_meta("AL Variable Library")
    wanted = ["group_label", "usage", "is_input", "is_system"]
    fields = ["name"] + [f for f in wanted if meta.has_field(f)]
    rows = frappe.get_all(
        "AL Variable Library",
        filters={"name": ["in", clean]},
        fields=fields,
        limit_page_length=500,
    )
    out = {}
    for row in rows:
        out[row["name"]] = {f: row.get(f) for f in fields if f != "name"}
    return out


# ══════════════════════════════════════════════════════════════════════════
# 1b) Tra tên màu người-đọc-được cho mã AL Color Standard
# ══════════════════════════════════════════════════════════════════════════
@frappe.whitelist()
def get_color_names(codes=None):
    """Trả `{mã màu: tên màu}` từ AL Color Standard cho thẻ sản phẩm.

    Mã màu (`WHITE`, `DARK`…) là khoá kỹ thuật; người dùng cần thấy tên màu
    (`Trắng`, `Đen`…). Mã không tra được / chưa khai tên bị bỏ khỏi kết quả
    để client tự rơi về mã — ⛔ bịa tên và ⛔ trả khoá rỗng.
    """
    raw = _parse_json_arg(codes, [], _("Danh sách mã màu"))
    if isinstance(raw, str):
        raw = [raw]
    if not isinstance(raw, list):
        return {}
    clean = []
    seen = set()
    for code in raw:
        value = str(code or "").strip()
        if value and value not in seen:
            seen.add(value)
            clean.append(value)
    if not clean:
        return {}
    if len(clean) > 200:
        clean = clean[:200]

    _require_read("AL Color Standard")
    meta = frappe.get_meta("AL Color Standard")
    if hasattr(meta, "has_field") and not meta.has_field("color_name"):
        return {}
    rows = frappe.get_all(
        "AL Color Standard",
        filters={"name": ["in", clean]},
        fields=["name", "color_name"],
        limit_page_length=200,
    )
    out = {}
    for row in rows:
        name = str(row.get("color_name") or "").strip()
        if name:
            out[row["name"]] = name
    return out


# ══════════════════════════════════════════════════════════════════════════
# 2) Validator Excel cho bảng Biến mở rộng
# ══════════════════════════════════════════════════════════════════════════
# Bộ nhãn tiếng Việt hiển thị cho người dùng — khớp `VAR_TYPE_LABELS` bên
# JS (quotation_dialog_core.js) để form và Excel dùng cùng một bộ nhãn.
_VAR_TYPE_LABELS = {
    "Data": "Chữ",
    "Float": "Số lẻ",
    "Int": "Số nguyên",
    "Select": "Danh sách chọn",
    "Link": "Liên kết",
    "Check": "Có/Không",
    "Currency": "Tiền tệ",
    "Percent": "Phần trăm",
}

_VAR_TYPE_LABELS_TEXT = ", ".join(_VAR_TYPE_LABELS.values())


def _fold_text(value):
    text = str(value or "").strip().lower()
    text = unicodedata.normalize("NFD", text)
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    return text.replace("đ", "d")


_VAR_TYPE_ALIASES = {
    "data": "Data",
    "du lieu": "Data",
    "van ban": "Data",
    "chu": "Data",
    "noi dung": "Data",
    "float": "Float",
    "so le": "Float",
    "so thuc": "Float",
    # Nhãn cũ của màn Thư viện biến — vẫn nhận khi đọc file Excel cũ.
    "so thap phan": "Float",
    "int": "Int",
    "so nguyen": "Int",
    "select": "Select",
    "danh sach chon": "Select",
    "lua chon": "Select",
    "chon danh sach": "Select",
    "link": "Link",
    "lien ket": "Link",
    "lien ket bang du lieu": "Link",
    "check": "Check",
    "co/khong": "Check",
    "dung/sai": "Check",
    "currency": "Currency",
    "tien te": "Currency",
    "tien": "Currency",
    "percent": "Percent",
    "phan tram": "Percent",
}


def _normalize_var_type(value):
    text = _fold_text(value)
    if not text:
        return ""
    return _VAR_TYPE_ALIASES.get(text, None)


def _normalize_check(value):
    text = str(value or "").strip().lower()
    if text in ("1", "true", "có", "co", "yes", "x", "đồng ý", "dong y"):
        return "1"
    if text in ("0", "false", "không", "khong", "no", "không đồng ý", "khong dong y"):
        return "0"
    return None


def validate_extra_var_row(row, ctx=None):
    """Validator 1 dòng Excel Biến mở rộng (excel_io `_RowContext`).

    Trả `{"data": {...}}` với var_name/var_type/var_value đã chuẩn hoá, hoặc
    câu lỗi tiếng Việt kèm lối xử lý (excel_io tự thêm "Dòng N:").
    """
    row = row or {}
    name = str(row.get("var_name") or "").strip()
    if not name:
        return _("Chưa nhập Tên biến. Điền mã biến trong Thư viện biến hoặc tải lại file mẫu.")

    # Tra CẢ FILE 1 lượt qua ctx.batch để tránh N+1; gọi lẻ (không ctx) dùng get_value.
    info = None
    if ctx is not None and getattr(ctx, "batch", None):
        found = ctx.batch.existing(
            "var_name", field="name",
            fields=["name", "is_system", "var_type", "var_label", "select_options"],
        )
        info = found.get(name)
    else:
        info = frappe.db.get_value(
            "AL Variable Library", name,
            ["name", "is_system", "var_type", "var_label", "select_options"],
            as_dict=True,
        )
    if not info:
        return _("Không tìm thấy biến '{0}' trong Thư viện biến. Kiểm tra lại Tên biến hoặc tải file mẫu mới.").format(name)
    if cint(info.get("is_system")):
        return _("Biến '{0}' là biến hệ thống — sửa ở mục «Biến hệ thống», không khai lại trong Biến mở rộng.").format(name)

    raw_type = str(row.get("var_type") or "").strip()
    if raw_type:
        var_type = _normalize_var_type(raw_type)
        if not var_type:
            return _(
                "Kiểu '{0}' của biến '{1}' không hợp lệ. Dùng một trong: {2}."
            ).format(raw_type, name, _VAR_TYPE_LABELS_TEXT)
    else:
        var_type = info.get("var_type") or "Data"

    raw_value = row.get("var_value")
    value_text = "" if raw_value is None else str(raw_value).strip()
    if value_text == "":
        return _("Chưa nhập Giá trị cho biến '{0}'.").format(name)

    if var_type in ("Float", "Int", "Currency", "Percent"):
        number = _as_number(value_text)
        if number is None:
            return _("Giá trị '{0}' của biến '{1}' phải là số (ví dụ 1200 hoặc 12,5).").format(value_text, name)
        if var_type == "Int" and number != int(number):
            return _("Giá trị '{0}' của biến '{1}' phải là số nguyên.").format(value_text, name)
        value_text = str(int(number)) if var_type == "Int" else str(number)
    elif var_type == "Check":
        check_value = _normalize_check(value_text)
        if check_value is None:
            return _("Giá trị '{0}' của biến '{1}' phải là Có hoặc Không.").format(value_text, name)
        value_text = check_value
    elif var_type == "Select" and info.get("select_options"):
        options = [o.strip() for o in str(info.get("select_options") or "").splitlines() if o.strip()]
        if options and value_text not in options:
            return _(
                "Giá trị '{0}' không thuộc lựa chọn của biến '{1}'. Chọn một trong: {2}."
            ).format(value_text, name, ", ".join(options))

    return {"data": {"var_name": name, "var_type": var_type, "var_value": value_text}}


# ══════════════════════════════════════════════════════════════════════════
# 3) Xuất Excel kết quả tính giá preview
# ══════════════════════════════════════════════════════════════════════════
_KNOWN_COST_LABELS = {
    "GIA_BAN": "Giá bán chưa VAT",
    "GIA_VAT": "Giá bán đã VAT",
    "GIA_THANH": "Tổng chi phí",
    "LOI_NHUAN": "Lợi nhuận",
    "VAT": "Thuế GTGT",
    "THUE": "Thuế",
    "TONG_CHI_PHI": "Tổng chi phí",
    "TOTAL_COST": "Tổng chi phí",
}


def _load_cost_line_labels(bom_code, bom_version):
    """Nhãn khoản mục chi phí lấy từ snapshot version BOM (⛔ phơi mã kỹ thuật)."""
    version_name = bom_version
    if not version_name and bom_code:
        version_name = frappe.db.get_value("AL BOM", bom_code, "current_version")
    if not version_name:
        return {}
    try:
        snap_raw = frappe.get_cached_value("AL BOM Version", version_name, "cost_template_snapshot")
    except Exception:
        return {}
    snap = _parse_json_arg_silent(snap_raw, {})
    out = {}
    for item in (snap.get("items") or []) if isinstance(snap, dict) else []:
        code = item.get("line_code")
        if not code:
            continue
        label = item.get("line_label") or _KNOWN_COST_LABELS.get(code)
        if label:
            out[code] = label
    return out


def _parse_json_arg_silent(value, default):
    try:
        return _parse_json_arg(value, default)
    except Exception:
        return default


def _bucket_names():
    try:
        rows = frappe.get_all("AL Cost Bucket", fields=["name", "bucket_code", "bucket_name"], limit_page_length=1000)
    except Exception:
        return {}
    out = {}
    for row in rows:
        label = row.get("bucket_name") or row.get("name")
        if row.get("bucket_code"):
            out[row.get("bucket_code")] = label
        if row.get("name"):
            out[row.get("name")] = label
    return out


def _preview_totals(result):
    """Tính giá/khối lượng từ response engine (đồng bộ logic JS extract_preview_totals)."""
    r = result if isinstance(result, dict) else {}
    ct = r.get("cost_template") or {}
    gia_ban = _as_number(r.get("gia_ban"))
    if gia_ban is None:
        gia_ban = _as_number(ct.get("GIA_BAN"))
    gia_vat = _as_number(r.get("gia_vat"))
    if gia_vat is None:
        gia_vat = _as_number(ct.get("GIA_VAT"))
        if gia_vat is None:
            gia_vat = _as_number(r.get("GIA_VAT"))
    weight = _as_number(r.get("total_weight"))
    if weight is None:
        weight = _as_number(r.get("weight_kg"))
    if weight is None:
        weight = 0.0
        for ln in r.get("lines") or []:
            if not isinstance(ln, dict):
                continue
            w = _as_number(ln.get("weight_per_unit"))
            has_weight = ln.get("has_weight") if ln.get("has_weight") is not None else (w or 0) > 0
            if not has_weight or w is None or w <= 0:
                continue
            qty = _as_number(ln.get("total_qty"))
            if qty is None:
                qty = _as_number(ln.get("qty")) or 0
            weight += qty * w
        weight = round(weight, 2)
    cost = _as_number(r.get("tong_chi_phi"))
    if cost is None:
        cost = _as_number(ct.get("TONG_CHI_PHI"))
    if cost is None:
        cost = _as_number(ct.get("GIA_THANH"))
    profit = _as_number(r.get("loi_nhuan"))
    if profit is None:
        profit = _as_number(ct.get("LOI_NHUAN"))
    return {
        "gia_ban": gia_ban or 0.0,
        "gia_vat": gia_vat if gia_vat is not None else (gia_ban or 0.0),
        "weight_kg": weight or 0.0,
        "cost_total": cost or 0.0,
        "profit": profit or 0.0,
        "line_count": len(r.get("lines") or []),
    }


def _set_sheet_header(ws, headers, widths=None):
    from openpyxl.styles import Font, PatternFill
    ws.append(headers)
    fill = PatternFill("solid", fgColor="E2E8F0")
    for idx, _label in enumerate(headers, 1):
        cell = ws.cell(row=1, column=idx)
        cell.font = Font(bold=True)
        cell.fill = fill
        if widths and idx - 1 < len(widths):
            from openpyxl.utils import get_column_letter
            ws.column_dimensions[get_column_letter(idx)].width = widths[idx - 1]


def _cell_value(value):
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, bool):
        return "1" if value else "0"
    return str(value)


@frappe.whitelist()
def export_calculation_xlsx(result=None, bom_code=None, bom_version=None,
                            item_code=None, item_name=None, al_bom_vars=None):
    """Xuất kết quả tính giá preview ra file Excel (tiếng Việt, 3 sheet)."""
    if bom_code:
        _require_read("AL BOM")
    raw_result = _parse_json_arg(result, {}, _("Kết quả tính giá"))
    if not isinstance(raw_result, dict) or (not raw_result.get("lines") and not raw_result.get("cost_template")):
        frappe.throw(_("Chưa có kết quả tính giá để xuất Excel. Bấm «Preview tính giá» trước rồi thử lại."))
    if len(json.dumps(raw_result, ensure_ascii=False)) > 5 * 1024 * 1024:
        frappe.throw(_("Kết quả tính giá quá lớn để xuất Excel. Vui lòng rút gọn số dòng vật tư rồi thử lại."))

    try:
        import openpyxl
        from openpyxl.styles import Alignment, Font
    except Exception:
        frappe.throw(_("Máy chủ chưa cài thư viện xuất Excel. Báo quản trị cài đặt rồi thử lại."))

    totals = _preview_totals(raw_result)
    line_labels = _load_cost_line_labels(bom_code, bom_version)
    buckets = _bucket_names()
    wb = openpyxl.Workbook()

    # Sheet 1 — Tóm tắt
    ws = wb.active
    ws.title = "Tóm tắt"
    _set_sheet_header(ws, ["Chỉ tiêu", "Giá trị"], [34, 26])
    meta_rows = [
        ("Sản phẩm", item_name or ""),
        ("Mã sản phẩm", item_code or ""),
        ("BOM", bom_code or ""),
        ("Phiên bản BOM", bom_version or ""),
    ]
    for label, value in meta_rows:
        ws.append([label, _cell_value(value)])
    ws.append(["Giá bán chưa VAT", totals["gia_ban"]])
    ws.append(["Giá bán đã VAT", totals["gia_vat"]])
    ws.append(["Tổng chi phí", totals["cost_total"]])
    ws.append(["Lợi nhuận", totals["profit"]])
    ws.append(["Khối lượng (kg)", totals["weight_kg"]])
    ws.append(["Số dòng vật tư", totals["line_count"]])
    for row in ws.iter_rows(min_row=2, min_col=2, max_col=2):
        for cell in row:
            if isinstance(cell.value, (int, float)):
                cell.number_format = "#,##0.00" if cell.value % 1 else "#,##0"

    # Sheet 2 — Chi tiết vật tư
    ws2 = wb.create_sheet("Chi tiết vật tư")
    headers = [
        "STT", "Nhóm chi phí", "Mã vật tư", "Tên vật tư", "Rộng (mm)", "Cao (mm)",
        "Số lượng", "ĐVT", "Trọng lượng (kg/m)", "Khối lượng (kg)", "Đơn giá", "Thành tiền",
    ]
    _set_sheet_header(ws2, headers, [6, 20, 16, 30, 11, 11, 10, 8, 14, 14, 14, 16])
    for idx, ln in enumerate(raw_result.get("lines") or [], 1):
        if not isinstance(ln, dict):
            continue
        code = ln.get("cost_bucket") or ""
        bucket_label = ln.get("bucket_name") or buckets.get(code) or ""
        w = _as_number(ln.get("weight_per_unit")) or 0
        has_weight = ln.get("has_weight") if ln.get("has_weight") is not None else w > 0
        qty_total = _as_number(ln.get("total_qty"))
        if qty_total is None:
            qty_total = _as_number(ln.get("qty")) or 0
        line_weight = round(qty_total * w, 4) if has_weight and w > 0 else ""
        ws2.append([
            idx,
            _cell_value(bucket_label),
            _cell_value(ln.get("item_code")),
            _cell_value(
                ln.get("line_label")
                or ln.get("item_name")
                or ln.get("line_name")
                or _("Dòng vật tư {0}").format(idx)
            ),
            _as_number(ln.get("width")) or "",
            _as_number(ln.get("height")) or "",
            _as_number(ln.get("qty")) or 0,
            _cell_value(ln.get("unit")),
            w if has_weight and w > 0 else "",
            line_weight,
            _as_number(ln.get("unit_price")) or 0,
            _as_number(ln.get("line_total")) or 0,
        ])
    for row in ws2.iter_rows(min_row=2, min_col=9, max_col=12):
        for cell in row:
            if isinstance(cell.value, (int, float)):
                cell.number_format = "#,##0.00"

    # Sheet 3 — Khoản mục chi phí (nhãn từ snapshot; ⛔ phơi mã)
    ws3 = wb.create_sheet("Khoản mục chi phí")
    _set_sheet_header(ws3, ["Khoản mục", "Giá trị"], [36, 20])
    ct = raw_result.get("cost_template") or {}
    if isinstance(ct, dict):
        for key, value in ct.items():
            label = line_labels.get(key) or _KNOWN_COST_LABELS.get(key)
            if not label:
                continue
            ws3.append([label, _as_number(value) if _as_number(value) is not None else _cell_value(value)])
    # Các khoản chuẩn nếu template chưa có
    for key, label in (("GIA_BAN", "Giá bán chưa VAT"), ("GIA_VAT", "Giá bán đã VAT")):
        if not ct.get(key):
            ws3.append([label, totals["gia_ban"] if key == "GIA_BAN" else totals["gia_vat"]])

    # Mọi ô chữ ghi kiểu chuỗi (data_type="s") — chặn chèn công thức từ dữ liệu người dùng.
    for sheet in wb.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                if isinstance(cell.value, str):
                    cell.data_type = "s"

    stream = BytesIO()
    wb.save(stream)
    frappe.response["filecontent"] = stream.getvalue()
    frappe.response["filename"] = "tinh_toan_gia.xlsx"
    frappe.response["filetype"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    frappe.response["type"] = "binary"


# ══════════════════════════════════════════════════════════════════════════
# 4) Tạo Quotation nháp từ các dòng đã tính giá
# ══════════════════════════════════════════════════════════════════════════
def _resolve_company():
    company = frappe.defaults.get_user_default("Company") or frappe.defaults.get_global_default("company")
    if company and frappe.db.exists("Company", company):
        return company
    companies = frappe.get_all("Company", pluck="name", limit_page_length=2)
    if len(companies) == 1:
        return companies[0]
    frappe.throw(_(
        "Chưa xác định được công ty cho báo giá. Nhờ quản trị đặt Công ty mặc định cho tài khoản của bạn rồi thử lại."
    ))


def _resolve_tax_account(company):
    """Tài khoản thuế GTGT: lấy từ mẫu thuế bán hàng mặc định của công ty."""
    templates = frappe.get_all(
        "Sales Taxes and Charges Template",
        filters={"company": company, "disabled": 0, "is_default": 1},
        fields=["name"],
        limit_page_length=1,
    )
    if not templates:
        templates = frappe.get_all(
            "Sales Taxes and Charges Template",
            filters={"company": company, "disabled": 0},
            fields=["name"],
            limit_page_length=1,
        )
    if templates:
        rows = frappe.get_all(
            "Sales Taxes and Charges",
            filters={"parent": templates[0]["name"], "parenttype": "Sales Taxes and Charges Template"},
            fields=["account_head", "cost_center"],
            limit_page_length=1,
        )
        if rows and rows[0].get("account_head"):
            return rows[0]["account_head"], rows[0].get("cost_center")
    # Dự phòng: tài khoản lá thuộc nhóm Thuế/GTGT của công ty.
    accounts = frappe.get_all(
        "Account",
        filters={"company": company, "is_group": 0, "account_type": "Tax"},
        fields=["name"],
        limit_page_length=1,
    )
    if not accounts:
        accounts = frappe.get_all(
            "Account",
            filters={"company": company, "is_group": 0, "account_name": ["like", "%VAT%"]},
            fields=["name"],
            limit_page_length=1,
        )
    if accounts:
        company_cc = frappe.db.get_value("Company", company, "cost_center")
        return accounts[0]["name"], company_cc
    return None, None


def _resolve_item_uom(item_code):
    """Đơn vị tính của sản phẩm — ưu tiên trường trên Item, ⛔ fallback 'Nos'."""
    try:
        item_meta = frappe.get_meta("Item")
        for fieldname in ("stock_uom", "sales_uom"):
            if item_meta.has_field(fieldname):
                value = frappe.db.get_value("Item", item_code, fieldname)
                if value:
                    return value
    except Exception:
        pass
    # Bản ERP cũ/thiếu cấu hình: thử đơn vị tiếng Việt phổ biến đã có trong hệ thống.
    for candidate in ("Cái", "Chiếc", "Bộ", "Mét", "m2", "m²"):
        try:
            if frappe.db.exists("UOM", candidate):
                return candidate
        except Exception:
            continue
    return ""


def _friendly_preview_result(row):
    result = row.get("result")
    if isinstance(result, str):
        result = _parse_json_arg(result, None, _("Kết quả tính giá"))
    if not isinstance(result, dict):
        result = _parse_json_arg(row.get("result_json"), None, _("Kết quả tính giá"))
    return result if isinstance(result, dict) else None


@frappe.whitelist()
def create_quotation_from_rows(customer=None, transaction_date=None, valid_till=None,
                               note="", vat_rate=0, rows=None):
    """Tạo Quotation nháp (docstatus 0) từ các dòng đã tính giá của trang Tính giá nhanh.

    Quyền: cần `create` trên Quotation; `doc.insert()` chạy đầy đủ validate của
    ERPNext + `preview_guard` (dòng lệch tham số được tính lại server-side).
    """
    if not frappe.has_permission("Quotation", "create"):
        frappe.throw(
            _("Bạn không có quyền tạo báo giá. Liên hệ quản trị để được cấp quyền Báo giá."),
            frappe.PermissionError,
        )

    customer = str(customer or "").strip()
    if not customer:
        frappe.throw(_("Chọn khách hàng trước khi tạo báo giá."))
    if not frappe.db.exists("Customer", customer):
        frappe.throw(_("Chưa tìm thấy khách hàng '{0}'. Chọn lại khách hàng trong danh mục rồi thử lại.").format(customer))

    rows_list = _parse_json_arg(rows, [], _("Danh sách dòng"))
    if not isinstance(rows_list, list) or not rows_list:
        frappe.throw(_("Chưa có dòng sản phẩm nào trong bảng. Chọn tham số & tính giá để thêm dòng trước khi tạo báo giá."))
    if len(rows_list) > 200:
        frappe.throw(_("Báo giá có quá nhiều dòng (tối đa 200 dòng mỗi lần). Chia thành nhiều báo giá rồi thử lại."))

    # Kiểm trạng thái từng dòng TRƯỚC khi tạo phiếu — báo đúng dòng + lối xử lý.
    prepared = []
    for index, row in enumerate(rows_list, 1):
        if not isinstance(row, dict):
            frappe.throw(_("Dòng {0} không hợp lệ. Xoá dòng đó rồi thêm lại bằng «Chọn tham số & tính giá».").format(index))
        status = str(row.get("calc_status") or row.get("status") or "").strip().lower()
        mapped_status = {
            "priced": "priced", "đã tính giá": "priced", "da tinh gia": "priced", "success": "priced",
            "unpriced": "unpriced", "chưa tính giá": "unpriced", "chua tinh gia": "unpriced",
            "error": "error", "cần kiểm tra": "error", "can kiem tra": "error", "failed": "error",
        }.get(status, status)
        if mapped_status != "priced":
            frappe.throw(_(
                "Còn dòng cần kiểm tra — mở «Chọn tham số & tính giá» cho dòng đó hoặc xoá dòng khỏi bảng trước khi tạo báo giá."
            ))
        result = _friendly_preview_result(row)
        if not result or (not result.get("lines") and not result.get("cost_template")):
            frappe.throw(_(
                "Dòng {0} chưa có kết quả tính giá. Mở «Chọn tham số & tính giá», bấm «Preview tính giá» rồi áp dụng lại vào dòng."
            ).format(index))
        item_code = str(row.get("item_code") or "").strip()
        if not item_code:
            frappe.throw(_(
                "Dòng {0} chưa có mã sản phẩm. Mở «Chọn tham số & tính giá», chọn BOM đã gắn sản phẩm đại diện rồi áp dụng lại."
            ).format(index))
        if not frappe.db.exists("Item", item_code):
            frappe.throw(_("Dòng {0}: không tìm thấy sản phẩm '{1}'. Kiểm tra lại BOM/sản phẩm rồi áp dụng lại.").format(index, item_code))
        qty = _as_number(row.get("qty"))
        if qty is None or qty <= 0:
            frappe.throw(_("Dòng {0}: số lượng phải lớn hơn 0. Sửa số lượng rồi thử lại.").format(index))
        al_bom = str(row.get("al_bom") or "").strip()
        if not al_bom:
            frappe.throw(_("Dòng {0} chưa chọn BOM. Mở «Chọn tham số & tính giá» chọn BOM rồi áp dụng lại.").format(index))
        al_bom_vars = row.get("al_bom_vars")
        if isinstance(al_bom_vars, (dict, list)):
            al_bom_vars = json.dumps(al_bom_vars, ensure_ascii=False)
        al_bom_vars = str(al_bom_vars or "{}")
        try:
            parsed_vars = json.loads(al_bom_vars)
            if not isinstance(parsed_vars, dict):
                raise ValueError("not dict")
        except Exception:
            frappe.throw(_("Dòng {0}: tham số BOM bị hỏng. Mở lại «Chọn tham số & tính giá» rồi áp dụng lại.").format(index))
        if len(al_bom_vars) > 512 * 1024:
            frappe.throw(_("Dòng {0}: tham số BOM quá lớn để lưu. Rút gọn biến mở rộng rồi thử lại.").format(index))

        totals = _preview_totals(result)
        unit_price = _as_number(row.get("price_before_vat"))
        if unit_price is None:
            unit_price = totals["gia_ban"]
        if unit_price is None or unit_price < 0:
            frappe.throw(_("Dòng {0}: đơn giá chưa hợp lệ. Bấm «Tính lại giá» rồi thử lại.").format(index))

        item_name = str(row.get("item_name") or row.get("product_name") or "").strip() or item_code
        params_text = str(row.get("params_text") or "").strip()
        desc_parts = []
        if params_text:
            desc_parts.append("<p><strong>Thông số:</strong> {0}</p>".format(escape_html(params_text)))
        # Mô tả in cho khách chỉ có tên sản phẩm/thông số đọc được; mã phiên
        # bản BOM nội bộ lưu ở al_bom_version/al_bom_vars, ⛔ lộ ra mô tả khách.
        bom_version = str(row.get("al_bom_version") or "").strip()
        description = "".join(desc_parts) or "<p>{0}</p>".format(escape_html(item_name))

        uom = _resolve_item_uom(item_code)
        if not uom:
            frappe.throw(_(
                "Dòng {0}: sản phẩm '{1}' chưa có đơn vị tính. Nhờ quản trị khai Đơn vị tính mặc định "
                "cho sản phẩm rồi tạo lại báo giá."
            ).format(index, item_code))
        prepared.append({
            "item_code": item_code,
            "item_name": item_name,
            "description": description,
            "qty": qty,
            "uom": uom,
            "conversion_factor": 1,
            "rate": unit_price,
            "al_bom": al_bom,
            "al_bom_version": bom_version,
            "al_bom_vars": al_bom_vars,
            "al_bom_result": json.dumps(result, ensure_ascii=False),
            "al_calc_status": "Success",
            "al_calc_error": "",
            "al_gia_ban": totals["gia_ban"],
            "al_gia_vat": totals["gia_vat"],
        })

    company = _resolve_company()
    try:
        from alumglass.engine.bom_orchestrator import _default_price_list
        selling_price_list = _default_price_list()
    except Exception:
        selling_price_list = frappe.db.get_single_value("Selling Settings", "selling_price_list") or "Standard Selling"
    if not frappe.db.exists("Price List", selling_price_list):
        frappe.throw(_(
            "Chưa tìm thấy bảng giá bán mặc định '{0}'. Nhờ quản trị cấu hình Bảng giá bán mặc định trong Cài đặt bán hàng rồi thử lại."
        ).format(selling_price_list))

    try:
        trans_date = getdate(transaction_date) if transaction_date else getdate(today())
    except Exception:
        frappe.throw(_("Ngày báo giá không hợp lệ. Chọn lại ngày báo giá rồi thử lại."))
    valid_date = None
    if valid_till:
        try:
            valid_date = getdate(valid_till)
        except Exception:
            frappe.throw(_("Ngày hiệu lực không hợp lệ. Chọn lại ngày hiệu lực rồi thử lại."))
        if valid_date < trans_date:
            frappe.throw(_("Ngày hiệu lực không được trước ngày báo giá. Chọn lại ngày hiệu lực rồi thử lại."))

    vat = _as_number(vat_rate)
    if vat is None:
        vat = 0
    if vat < 0 or vat > 100:
        frappe.throw(_("Thuế VAT phải nằm trong khoảng 0 đến 100%. Sửa lại ô VAT rồi thử lại."))

    doc = frappe.new_doc("Quotation")
    doc.quotation_to = "Customer"
    doc.party_name = customer
    doc.company = company
    doc.transaction_date = trans_date
    if valid_date:
        doc.valid_till = valid_date
    if doc.meta.has_field("order_type"):
        doc.order_type = "Sales"
    doc.selling_price_list = selling_price_list
    doc.ignore_pricing_rule = 1
    note_text = str(note or "").strip()
    if note_text and doc.meta.has_field("terms"):
        doc.terms = "<p>{0}</p>".format(escape_html(note_text).replace("\n", "<br>"))

    item_meta = frappe.get_meta("Quotation Item")
    for item in prepared:
        clean = {k: v for k, v in item.items() if item_meta.has_field(k)}
        doc.append("items", clean)

    account_head, cost_center = _resolve_tax_account(company)
    if vat > 0:
        if not account_head:
            frappe.throw(_(
                "Chưa tìm thấy tài khoản thuế GTGT của công ty {0}. Nhờ quản trị cấu hình mẫu thuế bán hàng mặc định, "
                "hoặc đặt VAT = 0% rồi thử lại."
            ).format(company))
        if not cost_center:
            cost_center = frappe.db.get_value("Company", company, "cost_center")
        tax_row = {
            "charge_type": "On Net Total",
            "account_head": account_head,
            "description": _("Thuế GTGT {0}%").format(vat),
            "rate": vat,
        }
        if cost_center:
            tax_row["cost_center"] = cost_center
        doc.append("taxes", tax_row)
    elif account_head:
        # VAT = 0 nhưng công ty CÓ mẫu thuế mặc định: thêm dòng thuế 0% để
        # ERPNext ⛔ tự áp mẫu mặc định (sẽ cộng VAT ngoài ý người dùng).
        tax_row = {
            "charge_type": "On Net Total",
            "account_head": account_head,
            "description": _("Không áp dụng thuế GTGT"),
            "rate": 0,
        }
        if not cost_center:
            cost_center = frappe.db.get_value("Company", company, "cost_center")
        if cost_center:
            tax_row["cost_center"] = cost_center
        doc.append("taxes", tax_row)

    try:
        doc.insert()
    except frappe.PermissionError:
        raise
    except frappe.ValidationError:
        # Lỗi nghiệp vụ Frappe đã có câu tiếng Việt kèm lý do (thiếu trường,
        # sai liên kết…) — giữ nguyên thay vì nuốt bằng câu chung.
        raise
    except Exception:
        frappe.log_error(message=frappe.get_traceback(), title="pricing_center: tạo báo giá")
        frappe.throw(_(
            "Chưa tạo được báo giá do dữ liệu chưa hợp lệ hoặc thiếu cấu hình kế toán. "
            "Kiểm tra lại khách hàng, công ty, bảng giá và thuế VAT rồi thử lại; nếu vẫn lỗi, báo quản trị."
        ))

    return {
        "quotation": doc.name,
        "message": _("Đã tạo báo giá nháp {0}.").format(doc.name),
    }
