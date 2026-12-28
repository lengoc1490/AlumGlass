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

import copy
import csv
import html as html_lib
import json
import os
import re
import unicodedata
from io import BytesIO

import frappe
from frappe import _
from frappe.utils import cint, escape_html, flt, getdate, today

#: Đơn vị tính mặc định của sản phẩm AlumGlass khi AL BOM/AL Accessory Set chưa khai `uom`.
DEFAULT_PRODUCT_UOM = "Bộ"
#: Giá trị ĐVT sản phẩm cũ cần đồng bộ lại về `AL BOM.uom` (mặc định Bộ).
#: So khớp chính xác hoa/thường; `m`, `m2`, `m²`, `Kg`, `Cái`, `Set`… là UOM hợp lệ.
_LEGACY_PRODUCT_UOMS = {"", "Nos", "nos", "NOS", "kg"}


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


def _request_cache_get(namespace, key, builder):
    """Cache metadata tĩnh TRONG PHẠM VI 1 REQUEST (treo ở `frappe.local`).

    Chỉ dùng khi có `frappe.local` (môi trường Frappe thật); stub test không có
    `frappe.local` ⇒ luôn gọi thẳng `builder` (không dính cache, không rò giữa
    các lượt test). Khoá tách theo không gian tên; trả bản sao để nơi dùng
    sửa kết quả cũng ⛔ làm bẩn cache. Dữ liệu cache toàn là metadata công
    khai (nhãn/mẫu/bucket) — ⛔ chứa dữ liệu theo quyền người dùng; quyền vẫn
    được kiểm ở từng hàm gọi trước khi tra cache.
    """
    local = getattr(frappe, "local", None)
    if local is None:
        return builder()
    try:
        cache = getattr(local, "_alumglass_pc_request_cache", None)
        if cache is None:
            cache = {}
            local._alumglass_pc_request_cache = cache
    except Exception:
        return builder()
    try:
        bucket = cache.setdefault(str(namespace), {})
        ckey = key if isinstance(key, (str, int, float, bool, tuple)) else json.dumps(
            key, sort_keys=True, ensure_ascii=False, default=str)
        if ckey not in bucket:
            bucket[ckey] = builder()
        return copy.deepcopy(bucket[ckey])
    except Exception:
        return builder()



def _request_cache_obj(namespace, key, builder):
    """Như `_request_cache_get` nhưng trả nguyên object (⛔ deepcopy) — chỉ
    dùng cho đối tượng CHỈ ĐỌC nội bộ (document Frappe) trong cùng request.
    """
    local = getattr(frappe, "local", None)
    if local is None:
        return builder()
    try:
        cache = getattr(local, "_alumglass_pc_request_cache", None)
        if cache is None:
            cache = {}
            local._alumglass_pc_request_cache = cache
        bucket = cache.setdefault(str(namespace), {})
        ckey = key if isinstance(key, (str, int, float, bool, tuple)) else json.dumps(
            key, sort_keys=True, ensure_ascii=False, default=str)
        if ckey not in bucket:
            bucket[ckey] = builder()
        return bucket[ckey]
    except Exception:
        return builder()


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


def _require_doc_read(doctype, name, action_label):
    """Kiểm quyền đọc theo TỪNG BẢN GHI (không chỉ cấp DocType)."""
    try:
        allowed = bool(frappe.has_permission(doctype, "read", name))
    except TypeError:
        allowed = bool(frappe.has_permission(doctype, "read"))
    if not allowed:
        frappe.throw(
            _("Bạn không có quyền xem {0} '{1}' nên không thể {2}. Liên hệ quản trị nếu cần quyền.").format(
                _doctype_label(doctype), name, action_label
            ),
            frappe.PermissionError,
        )


def _clean_text(value, max_len, label):
    text = str(value or "").strip()
    if len(text) > max_len:
        frappe.throw(
            _("{0} quá dài (tối đa {1} ký tự). Rút gọn rồi thử lại.").format(label, max_len)
        )
    return text


def _safe_image_field(value):
    """URL ảnh dòng hàng: chỉ nhận http(s) hoặc đường dẫn nội bộ bắt đầu `/`."""
    text = str(value or "").strip()
    if not text or len(text) > 500:
        return ""
    if text.startswith("http://") or text.startswith("https://") or text.startswith("/"):
        return text
    return ""


#: DocType có các ô Select chứa mã nghiệp vụ hiển thị trên trang Pricing
#: Center. Chỉ dùng để đọc metadata; nhãn lấy từ bảng dịch của app.
_SELECT_METADATA_DOCTYPES = (
    "AL Bom Item", "Quotation", "AL Variable Library", "AL Accessory Item",
    "AL BOM", "AL Cost Bucket", "AL Material Category", "AL Cost Template Item",
)
#: Khoá do engine sinh ra (map theo vị trí / tham số nội bộ) — không phải
#: tham số người dùng, không đưa vào mô tả in khách.
_INTERNAL_PARAM_KEYS = frozenset({
    "glass_master", "glass_master_map", "color_master_map", "aluminum_color",
    "accessory_set", "extra_vars", "brand", "profile_system", "cost_template",
    "_accessory_set", "_accessory_brand", "_brand", "_profile_system",
    "_cost_template", "_bom_name", "_bom_set",
})
#: Khoá kỹ thuật trong `al_bom_vars` mà engine và giao diện cùng đọc/ghi
#: (override cấu hình, map kính/màu theo vị trí). Máy chủ là nguồn duy nhất
#: khai các khoá này; ⛔ client tự viết chuỗi tên biến cứng.
VARIABLE_KEYS = {
    "brand": "_brand",
    "profile_system": "_profile_system",
    "accessory_set": "_accessory_set",
    "accessory_brand": "_accessory_brand",
    "cost_template": "_cost_template",
    "glass_override": "glass_master",
    "glass_map": "glass_master_map",
    "color_map": "color_master_map",
    "extra_vars": "extra_vars",
    "bom_name": "_bom_name",
    "bom_set": "_bom_set",
}
#: Kiểu biến dùng được làm kích thước/kích thước lắp đặt.
_NUMERIC_VAR_TYPES = frozenset({"Float", "Int", "Currency", "Percent"})
_TRANSLATION_CACHE = None


def _safe_get_all(doctype, **kwargs):
    try:
        return frappe.get_all(doctype, **kwargs) or []
    except Exception:
        return []


def _meta_fields(doctype):
    """Danh sách (fieldname, fieldtype, options) chịu được stub/thiếu meta."""
    try:
        meta = frappe.get_meta(doctype)
    except Exception:
        return []
    fields = meta.get("fields", []) if isinstance(meta, dict) else (getattr(meta, "fields", None) or [])
    out = []
    for df in fields:
        if isinstance(df, dict):
            out.append((df.get("fieldname"), df.get("fieldtype"), df.get("options")))
        else:
            out.append((
                getattr(df, "fieldname", None),
                getattr(df, "fieldtype", None),
                getattr(df, "options", None),
            ))
    return out


def _translation_catalog():
    """Đọc bảng dịch vi.csv của app (dữ liệu cấu hình, ⛔ bảng cứng trong mã)."""
    global _TRANSLATION_CACHE
    if _TRANSLATION_CACHE is not None:
        return _TRANSLATION_CACHE
    out = {}
    try:
        app_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        path = os.path.join(app_root, "translations", "vi.csv")
        with open(path, encoding="utf-8-sig", newline="") as fh:
            for row in csv.reader(fh):
                if len(row) < 2:
                    continue
                source = str(row[0] or "").strip()
                target = str(row[1] or "").strip()
                if source and target:
                    out[source] = target
    except Exception:
        out = {}
    _TRANSLATION_CACHE = out
    return out


def _looks_like_code(text):
    value = str(text or "").strip()
    if not value:
        return False
    if re.search(r"[^\x00-\x7f]", value) or " " in value:
        return False
    if not re.search(r"[A-Za-z]", value):
        return False
    return bool(
        value == value.upper() or "_" in value or "-" in value or re.search(r"\d", value)
    )


def _collect_select_option_codes():
    """Gom mã lựa chọn từ metadata Select + dữ liệu Thư viện biến."""
    codes = []
    seen = set()

    def add(value):
        text = str(value or "").strip()
        if text and text not in seen:
            seen.add(text)
            codes.append(text)

    for doctype in _SELECT_METADATA_DOCTYPES:
        for _fieldname, fieldtype, options in _meta_fields(doctype):
            if fieldtype != "Select" or not options:
                continue
            # Góc cắt là ký hiệu hai đầu thanh, ⛔ mã enum cần dịch nhãn.
            if _fieldname == "cut_angle":
                continue
            for line in str(options).splitlines():
                add(line)

    for doctype in ("AL Variable Library", "AL Variable Set Item"):
        for row in _safe_get_all(
            doctype, fields=["select_options"], limit_page_length=5000
        ):
            if not isinstance(row, dict):
                continue
            for line in str(row.get("select_options") or "").splitlines():
                add(line)
    return codes


def enum_label_catalog():
    """Map mã lựa chọn → nhãn tiếng Việt, dựng động từ metadata + vi.csv."""
    return _request_cache_get("enum_label_catalog", "all", _enum_label_catalog_build)


def _enum_label_catalog_build():
    trans = _translation_catalog()
    out = {}

    def put(code, label):
        key = str(code or "").strip().upper()
        value = str(label or "").strip()
        if key and value and key not in out:
            out[key] = value

    for code in _collect_select_option_codes():
        label = trans.get(code) or trans.get(code.upper())
        if not label:
            try:
                translated = _(code)
            except Exception:
                translated = ""
            if translated and translated != code:
                label = translated
        if label:
            put(code, label)
        elif not _looks_like_code(code):
            put(code, code)
    # Bảng dịch cũng là nguồn mã→nhãn (vd CT/NM của Nơi cấp).
    for code, label in trans.items():
        if _looks_like_code(code):
            put(code, label)
    return out


def _meta_field_description(doctype, fieldname):
    """Mô tả (description) của 1 trường trên DocType — chịu được stub/thiếu."""
    try:
        meta = frappe.get_meta(doctype)
        fields = meta.get("fields", []) if isinstance(meta, dict) else (
            getattr(meta, "fields", None) or [])
        for df in fields:
            name = (df.get("fieldname") if isinstance(df, dict)
                    else getattr(df, "fieldname", ""))
            if name != fieldname:
                continue
            return str((df.get("description") if isinstance(df, dict)
                        else getattr(df, "description", "")) or "").strip()
    except Exception:
        return ""
    return ""


def supplier_location_options():
    return _request_cache_get("supplier_location_options", "all", _supplier_location_options_build)


def _supplier_location_options_build():
    """Lựa chọn «Nơi cấp» đọc động từ Select options của AL Bom Item (ưu tiên)
    rồi AL Accessory Item. Giá trị viết tắt CT/NM hiển thị ĐÚNG CT/NM (nhãn =
    chính giá trị); mô tả người đọc (CT = Công trình, NM = Nhà máy) lấy từ
    field description metadata nếu có — ⛔ bảng map cứng trong JS.
    """
    values = []
    descriptions = {}
    for doctype in ("AL Bom Item", "AL Accessory Item"):
        desc = _meta_field_description(doctype, "supplier_location")
        for fieldname, fieldtype, options in _meta_fields(doctype):
            if fieldname != "supplier_location" or fieldtype != "Select" or not options:
                continue
            for line in str(options).splitlines():
                val = line.strip()
                if not val:
                    continue
                if val not in values:
                    values.append(val)
                if desc and val not in descriptions:
                    descriptions[val] = desc
    out = []
    for val in values:
        # Nhãn hiển thị đúng viết tắt trong Select (CT/NM); giá trị lạ giữ nguyên.
        out.append({
            "value": val,
            "label": val,
            "description": descriptions.get(val, ""),
        })
    return out


def cut_angle_options():
    return _request_cache_get("cut_angle_options", "all", _cut_angle_options_build)


def _cut_angle_options_build():
    """Lựa chọn «Góc cắt» đọc động từ Select options của AL Bom Item.

    Giá trị là cặp ký tự hai đầu thanh (ví dụ `| \\`); nhãn hiển thị đúng
    chính giá trị, ⛔ bảng cứng trong JS. Mô tả người đọc lấy từ field
    description metadata (giải thích cách đọc hai đầu thanh) nếu có — ⛔ bịa
    trong JS. Bỏ dòng trống vì client tự thêm lựa chọn trống «—».
    """
    values = []
    description = _meta_field_description("AL Bom Item", "cut_angle")
    for fieldname, fieldtype, options in _meta_fields("AL Bom Item"):
        if fieldname != "cut_angle" or fieldtype != "Select" or not options:
            continue
        for line in str(options).splitlines():
            # Chỉ bỏ khoảng trắng 2 đầu, giữ nguyên khoảng trắng giữa hai đầu thanh.
            val = line.strip()
            if not val:
                continue
            if val not in values:
                values.append(val)
    return [
        {"value": val, "label": val, "description": description}
        for val in values
    ]


def _config_link_doctypes():
    return _request_cache_get("config_link_doctypes", "all", _config_link_doctypes_build)


def _config_link_doctypes_build():
    """DocType đích của các ô Link cấu hình trên BOM/dòng BOM/bộ phụ kiện."""
    out = set()
    for doctype in ("AL BOM", "AL Bom Item", "AL Accessory Set"):
        for _fieldname, fieldtype, options in _meta_fields(doctype):
            if fieldtype == "Link" and options:
                value = str(options).strip()
                if value:
                    out.add(value)
    return out


def _unit_from_variable_label(label):
    """Lấy đơn vị trong ngoặc ở cuối nhãn biến, vd «Chiều rộng (mm)» → «mm»."""
    text = str(label or "").strip()
    match = re.search(r"\(([^)]{1,16})\)\s*$", text)
    if not match:
        return ""
    unit = match.group(1).strip()
    if re.fullmatch(r"[A-Za-z0-9²³/.\-]+", unit):
        return unit
    return ""


def variable_ui_role(
    var_name="", var_label="", var_type="", link_doctype="",
    is_system=0, is_input=None,
):
    """Vai trò hiển thị của 1 biến, suy từ metadata AL Variable Library.

    Nguồn dữ liệu: `var_name`, `var_label`, `var_type`, `link_doctype`,
    `group_label`/`usage`/`is_system` của DocType `AL Variable Library`
    (truyền qua `AL Variable Set Item`). Máy chủ quyết định một lần ở đây,
    client chỉ đọc `ui_role`/`ui_unit` — ⛔ đoán lại theo tên trên JS.
    Thiếu metadata hoặc không khớp vai trò nào ⇒ trả chuỗi rỗng (trung tính).
    """
    name = str(var_name or "").strip()
    label = str(var_label or "").strip()
    link = str(link_doctype or "").strip()
    if link == "AL Color Standard":
        return "color"
    folded_name = _fold_text(name.replace("_", " "))
    folded_label = _fold_text(label)
    folded = (folded_name + " " + folded_label).strip()
    if not folded:
        return ""
    # Chiều cao/vị trí lắp đặt: nhận trước để ⛔ bị nhầm thành Cao chung.
    if ("cao" in folded and "lap" in folded) or (
        "height" in folded and "install" in folded
    ):
        return "install_height"
    if "vi tri lap" in folded or (
        "install" in folded and ("condition" in folded or "position" in folded)
    ):
        return "install_condition"
    vtype = str(var_type or "").strip()
    if vtype and vtype not in _NUMERIC_VAR_TYPES:
        return ""
    # Độ dày (nhôm/kính) — biến số, nhãn/trường có «độ dày».
    if "do day" in folded or "thickness" in folded:
        return "thickness"
    # Kích thước phụ (ô kính trên/dưới, vách kính, side lite, transom) ⛔
    # nhận làm Rộng/Cao chính.
    secondary = any(
        key in folded for key in (
            "transom", "side lite", "sidellite", "o kinh", "vach kinh",
        )
    )
    if not secondary:
        if (
            re.search(r"(^|\s)w(\s|$)", folded_name)
            or "chieu rong" in folded
            or (re.search(r"(^|\s)rong(\s|$)", folded) and "cao" not in folded)
            or re.search(r"(^|\s)width(\s|$)", folded_name)
        ):
            return "width"
        if (
            re.search(r"(^|\s)h(\s|$)", folded_name)
            or "chieu cao" in folded
            or (re.search(r"(^|\s)cao(\s|$)", folded) and "rong" not in folded)
            or re.search(r"(^|\s)height(\s|$)", folded_name)
        ):
            return "height"
    return ""


def variable_role_meta(
    var_name="", var_label="", var_type="", link_doctype="",
    is_system=0, is_input=None,
):
    """Các trường vai trò hiển thị trả kèm mỗi biến cho client đọc."""
    label = str(var_label or "").strip() or str(var_name or "").strip()
    return {
        "ui_role": variable_ui_role(
            var_name=var_name, var_label=var_label, var_type=var_type,
            link_doctype=link_doctype, is_system=is_system, is_input=is_input,
        ),
        "ui_label": label,
        "ui_unit": _unit_from_variable_label(var_label),
    }


def enrich_variables_with_roles(variables):
    """Gắn `ui_role`/`ui_label`/`ui_unit` cho danh sách biến; trả bảng vai trò.

    Bảng vai trò (dùng client thay cho đoán theo tên biến):
      `width`, `height`, `install_condition`, `install_height`, `thickness`,
      `color` (mỗi vai trò là `{var_name, label, unit}`; không có thì chuỗi
      rỗng), kèm `color_vars` (mọi biến màu) và `size_vars` (Rộng + Cao).
    """
    roles = {
        "width": None,
        "height": None,
        "install_condition": None,
        "install_height": None,
        "thickness": None,
        "color": None,
        "color_vars": [],
        "size_vars": [],
    }
    for var in variables or []:
        if not isinstance(var, dict):
            continue
        name = str(var.get("var_name") or "").strip()
        label = str(var.get("var_label") or "").strip()
        info = variable_role_meta(
            var_name=name,
            var_label=label,
            var_type=var.get("var_type") or "",
            link_doctype=var.get("link_doctype") or "",
        )
        var.update(info)
        role = info.get("ui_role") or ""
        if not role or not name:
            continue
        entry = {
            "var_name": name,
            "label": label or name,
            "unit": info.get("ui_unit") or "",
        }
        if role == "color":
            if name not in roles["color_vars"]:
                roles["color_vars"].append(name)
            if roles.get("color") is None:
                roles["color"] = entry
        elif role in roles and roles.get(role) is None:
            roles[role] = entry
        if role in ("width", "height") and name not in roles["size_vars"]:
            roles["size_vars"].append(name)
    # UI không có `None` trong JSON; trả chuỗi rỗng cho vai trò không có.
    for key in ("width", "height", "install_condition", "install_height",
                "thickness", "color"):
        if roles.get(key) is None:
            roles[key] = {"var_name": "", "label": "", "unit": ""}
    return roles


def variable_ui_flags(
    var_name, link_doctype="", is_system=0, is_input=None,
    group_label="", config_links=None, var_label="", var_type="",
):
    """Cờ hiển thị của biến do máy chủ quyết định từ metadata — JS chỉ đọc."""
    name = str(var_name or "").strip()
    link = str(link_doctype or "").strip()
    config_links = _config_link_doctypes() if config_links is None else config_links
    try:
        system = bool(int(is_system or 0))
    except Exception:
        system = bool(is_system)
    if is_input in (None, ""):
        input_flag = None
    else:
        try:
            input_flag = bool(int(is_input))
        except Exception:
            input_flag = bool(is_input)
    color_link = link == "AL Color Standard"
    internal_link = bool(link) and link in config_links
    technical = system or input_flag is False or name.startswith("_") or name.endswith("_map")
    hidden = technical or internal_link or color_link
    group = str(group_label or "").lower()
    if system:
        zone = "system"
    elif color_link or ("màu" in group):
        zone = "color"
    elif ("phụ kiện" in group) or ("accessor" in group):
        zone = "accessory"
    elif "kích thước" in group:
        zone = "size"
    else:
        zone = ""
    role_info = variable_role_meta(
        var_name=name, var_label=var_label, var_type=var_type,
        link_doctype=link, is_system=is_system, is_input=is_input,
    )
    return {
        "is_system": 1 if system else 0,
        "is_input": 1 if input_flag else 0,
        "is_technical": 1 if technical else 0,
        "is_hidden": 1 if hidden else 0,
        "is_internal_link": 1 if internal_link else 0,
        "is_color_link": 1 if color_link else 0,
        "zone": zone,
        **role_info,
    }


def technical_param_keys():
    return _request_cache_get("technical_param_keys", "all", _technical_param_keys_build)


def _technical_param_keys_build():
    """Khoá tham số kỹ thuật/ẩn để lọc khỏi mô tả in khách."""
    keys = set(_INTERNAL_PARAM_KEYS)
    config_links = _config_link_doctypes()
    rows = _safe_get_all(
        "AL Variable Library",
        fields=["name", "var_name", "link_doctype", "is_system", "is_input", "group_label"],
        limit_page_length=5000,
    )
    for row in rows:
        if not isinstance(row, dict):
            continue
        name = str(row.get("name") or row.get("var_name") or "").strip()
        if not name:
            continue
        flags = variable_ui_flags(
            name,
            link_doctype=row.get("link_doctype") or "",
            is_system=row.get("is_system") or 0,
            is_input=row.get("is_input"),
            group_label=row.get("group_label") or "",
            config_links=config_links,
        )
        if flags.get("is_technical") or flags.get("is_hidden") or flags.get("is_internal_link"):
            keys.add(name)
    return sorted(keys)


def _is_technical_param_key(key, variables=None, hidden_keys=None):
    clean = str(key or "").strip()
    if not clean:
        return False
    lname = clean.lower()
    if lname in set(str(k or "").lower() for k in (hidden_keys or [])):
        return True
    for var in variables or []:
        if not isinstance(var, dict):
            continue
        if str(var.get("var_name") or "").strip().lower() != lname:
            continue
        return bool(
            var.get("is_system") or var.get("is_technical")
            or var.get("is_hidden") or var.get("is_internal_link")
        )
    return False


def _sanitize_params_text(text, variables=None):
    """Mô tả thông số gửi khách: bỏ biến kỹ thuật, đổi mã Select sang nhãn động."""
    raw = str(text or "").strip()
    if not raw:
        return ""
    labels = enum_label_catalog()
    hidden = technical_param_keys()
    var_list = variables if isinstance(variables, list) else []
    parts = []
    for part in re.split(r"\s*[·\n]\s*", raw):
        piece = part.strip()
        if not piece:
            continue
        if ":" in piece:
            key, value = piece.split(":", 1)
            clean_key = key.strip().lower().replace(" ", "_")
            if _is_technical_param_key(clean_key, var_list, hidden):
                continue
            val = value.strip()
            for code, label in labels.items():
                val = re.sub(
                    r"(?<![A-Za-z0-9_])" + re.escape(code) + r"(?![A-Za-z0-9_])",
                    lambda _m, text=label: text, val, flags=re.IGNORECASE,
                )
            if _looks_like_code(val):
                val = _("Giá trị chưa đặt tên")
            shown_key = key.strip()
            if _looks_like_code(shown_key):
                shown_key = _("Thông số chưa đặt tên")
            piece = shown_key + ": " + val
        else:
            for code, label in labels.items():
                piece = re.sub(
                    r"(?<![A-Za-z0-9_])" + re.escape(code) + r"(?![A-Za-z0-9_])",
                    lambda _m, text=label: text, piece, flags=re.IGNORECASE,
                )
            if _looks_like_code(piece):
                piece = _("Giá trị chưa đặt tên")
        parts.append(piece)
    return " · ".join(parts)


def _compose_address_display(address_name):
    """Dựng chuỗi địa chỉ đọc được từ Address (để in ngay cả trước khi reload)."""
    try:
        addr = frappe.db.get_value(
            "Address", address_name,
            ["address_line1", "address_line2", "city", "state", "pincode", "country"],
            as_dict=True,
        )
    except Exception:
        return ""
    if not addr:
        return ""
    parts = [
        str(addr.get("address_line1") or "").strip(),
        str(addr.get("address_line2") or "").strip(),
        ", ".join(x for x in (
            str(addr.get("city") or "").strip(),
            str(addr.get("state") or "").strip(),
        ) if x),
        " ".join(x for x in (
            str(addr.get("pincode") or "").strip(),
            str(addr.get("country") or "").strip(),
        ) if x),
    ]
    return ", ".join(p for p in parts if p)


def _strip_html_text(value):
    """Đổi HTML (mô tả Quotation Item/Item) thành chữ thuần nhiều dòng."""
    raw = str(value or "")
    if not raw.strip():
        return ""
    text = re.sub(r"(?i)<\s*br\s*/?>", "\n", raw)
    text = re.sub(r"(?i)</\s*(p|div|li|tr|h[1-6])\s*>", "\n", text)
    text = re.sub(r"(?s)<[^>]+>", " ", text)
    text = html_lib.unescape(text)
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line).strip()


def _split_description_and_params(raw_description):
    """Tách mô tả Quotation Item thành `(description, params_text)`.

    Mô tả do Pricing Center tạo có dạng `<p>mô tả</p><p><strong>Thông số:</strong>
    ...</p>` — tách lại để mở báo giá đã lưu không nhân đôi thông số khi lưu lại.
    """
    text = _strip_html_text(raw_description)
    if not text:
        return "", ""
    marker = re.search(r"(?im)^\s*thông\s+số\s*:\s*", text)
    if not marker:
        return text.strip(), ""
    desc = text[:marker.start()].strip()
    params = text[marker.end():].strip()
    return desc, params


def _parse_json_obj(value):
    """JSON (chuỗi/dict) → dict; rỗng/hỏng ⇒ `{}` (không ném)."""
    if isinstance(value, dict):
        return value
    if not value or not isinstance(value, str):
        return {}
    try:
        data = json.loads(value)
    except (TypeError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


_LINE_EDITS_MAX_BYTES = 128 * 1024


def _normalize_line_edits(value):
    """Chuẩn hoá `line_edits` của dòng vật tư: dict (hoặc chuỗi JSON) → dict.

    Chỉ nhận dict hợp lệ, JSON tối đa 128 KB. Rỗng/hỏng/không phải dict/quá
    lớn ⇒ `{}` — ⛔ làm lỗi thao tác lưu báo giá.
    """
    if isinstance(value, str):
        if not value.strip():
            return {}
        try:
            value = json.loads(value)
        except (TypeError, ValueError):
            return {}
    if not isinstance(value, dict) or not value:
        return {}
    try:
        encoded = json.dumps(value, ensure_ascii=False).encode("utf-8")
    except (TypeError, ValueError):
        return {}
    if len(encoded) > _LINE_EDITS_MAX_BYTES:
        return {}
    return value


def _effective_customer_code(row):
    """Mã SP KH hiển thị: ưu tiên mã người dùng nhập; trống ⇒ Mã SP."""
    r = row if isinstance(row, dict) else {}
    own = str(r.get("customer_product_code") or r.get("customer_item_code") or "").strip()
    if own:
        return own
    return str(r.get("item_code") or r.get("product_code") or "").strip()


def _find_prepared_by_field(meta=None):
    """Tìm field Link→User sẵn có trên Quotation để lưu «Người lập phiếu».

    ⛔ Không tự thêm field mới: chỉ dùng field đã có trong meta (Custom Field
    hoặc chuẩn). Trả `""` nếu Quotation chưa có field phù hợp — khi đó nơi
    gọi ghi chú/owner thay thế.
    """
    try:
        meta = meta or frappe.get_meta("Quotation")
        fields = getattr(meta, "fields", None)
        if fields is None and isinstance(meta, dict):
            fields = meta.get("fields")
        fields = list(fields or [])
    except Exception:
        return ""
    preferred = (
        "al_prepared_by", "custom_prepared_by", "prepared_by",
        "al_writer", "custom_writer", "writer", "al_created_by",
        "custom_created_by", "al_quotation_by", "quotation_by",
    )
    by_name = {}
    for field in fields:
        fieldname = getattr(field, "fieldname", None) or (field.get("fieldname") if isinstance(field, dict) else "")
        fieldtype = getattr(field, "fieldtype", None) or (field.get("fieldtype") if isinstance(field, dict) else "")
        options = getattr(field, "options", None) or (field.get("options") if isinstance(field, dict) else "")
        label = str(
            getattr(field, "label", None)
            or (field.get("label") if isinstance(field, dict) else "")
            or ""
        ).strip().lower()
        if fieldtype == "Link" and options == "User":
            by_name[str(fieldname or "")] = (str(fieldname or ""), label)
    for candidate in preferred:
        if candidate in by_name:
            return by_name[candidate][0]
    for fieldname, label in by_name.values():
        if any(token in fieldname.lower() or token in label for token in (
            "prepared", "người lập", "nguoi lap", "người báo giá", "nguoi bao gia",
            "người tạo báo giá", "nguoi tao bao gia",
        )):
            return fieldname
    return ""


def _user_display(user):
    """Tên hiển thị của User (họ tên nếu có, else email/mã đăng nhập)."""
    user = str(user or "").strip()
    if not user:
        return ""
    try:
        full_name = frappe.db.get_value("User", user, "full_name") or ""
    except Exception:
        full_name = ""
    return str(full_name).strip() or user


def _template_tax_rate(name):
    """Tổng thuế suất (%) của mẫu thuế bán hàng (đọc từ dòng con)."""
    name = str(name or "").strip()
    if not name:
        return 0.0
    try:
        rows = frappe.get_all(
            "Sales Taxes and Charges",
            filters={"parent": name, "parenttype": "Sales Taxes and Charges Template"},
            fields=["charge_type", "rate"],
            order_by="idx asc",
            limit_page_length=50,
        ) or []
    except Exception:
        return 0.0
    total = 0.0
    for row in rows:
        charge_type = str(row.get("charge_type") or "").strip()
        if charge_type in ("On Net Total", "On Previous Row Amount", "On Previous Row Total", ""):
            val = _as_number(row.get("rate"))
            if val is not None:
                total += val
    return round(total, 4)


def _tax_template_options(company):
    """Danh sách mẫu VAT bán hàng của công ty kèm thuế suất động."""
    return _request_cache_get('tax_template_options', str(company or ""), lambda: __tax_template_options_build(company))


def __tax_template_options_build(company):
    filters = {"disabled": 0}
    if company:
        filters["company"] = company
    try:
        rows = frappe.get_all(
            "Sales Taxes and Charges Template",
            filters=filters,
            fields=["name", "title", "is_default", "company"],
            order_by="is_default desc, name asc",
            limit_page_length=200,
        ) or []
    except Exception:
        return []
    out = []
    for row in rows:
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        rate = _template_tax_rate(name)
        title = str(row.get("title") or "").strip()
        out.append({
            "name": name,
            "label": title or name,
            "title": title,
            "rate": rate,
            "is_default": 1 if cint(row.get("is_default")) else 0,
            "company": row.get("company") or "",
        })
    return out


# Mốc tính hạn thanh toán (enum tiếng Anh của ERPNext) → câu tiếng Việt đọc
# được. ⛔ Không ghép enum thô vào nội dung điều khoản in cho khách.
_DUE_DATE_BASED_ON_TEXT = {
    "Day(s) after invoice date": _("sau ngày hoá đơn"),
    "Day(s) after the end of the invoice month": _("sau cuối tháng hoá đơn"),
    "Month(s) after the end of the invoice month": _("sau cuối tháng hoá đơn"),
}


def _payment_terms_template_text(name):
    """Nội dung điều khoản thanh toán đọc được từ Payment Terms Template."""
    name = str(name or "").strip()
    if not name:
        return ""
    try:
        rows = frappe.get_all(
            "Payment Terms Template Detail",
            filters={"parent": name, "parenttype": "Payment Terms Template"},
            fields=[
                "payment_term", "description", "invoice_portion",
                "due_date_based_on", "credit_days", "credit_months",
            ],
            order_by="idx asc",
            limit_page_length=100,
        ) or []
    except Exception:
        rows = []
    if not rows:
        return ""
    lines = []
    for row in rows:
        desc = str(row.get("description") or "").strip()
        term = str(row.get("payment_term") or "").strip()
        portion = _as_number(row.get("invoice_portion"))
        portion_text = ""
        if portion is not None and portion > 0:
            portion_text = _("{0}%").format(
                ("%g" % portion) if abs(portion - round(portion)) > 1e-9 else str(round(portion))
            )
        credit_bits = []
        credit_days = _as_number(row.get("credit_days"))
        if credit_days is not None and credit_days > 0:
            credit_bits.append(_("{0} ngày").format(round(credit_days)))
        credit_months = _as_number(row.get("credit_months"))
        if credit_months is not None and credit_months > 0:
            credit_bits.append(_("{0} tháng").format(round(credit_months)))
        due = str(row.get("due_date_based_on") or "").strip()
        due_text = _DUE_DATE_BASED_ON_TEXT.get(due, "")
        credit_text = ", ".join(credit_bits)
        if credit_text and due_text:
            due_tail = "{0} {1}".format(credit_text, due_text)
        elif due_text:
            due_tail = due_text
        elif credit_text:
            due_tail = credit_text
        elif due:
            # Enum lạ (phiên bản ERP khác): dùng câu an toàn, ⛔ phơi mã tiếng Anh.
            due_tail = _("Theo thoả thuận thanh toán")
        else:
            due_tail = ""
        head = " — ".join(x for x in (term, portion_text) if x)
        tail = desc or due_tail
        line = ": ".join(x for x in (head, tail) if x)
        if line:
            lines.append(line)
    return "\n".join(lines)


def _payment_terms_template_options():
    """Danh sách mẫu điều khoản thanh toán (tên + nội dung đọc được)."""
    return _request_cache_get('payment_terms_template_options', "all", lambda: __payment_terms_template_options_build())


def __payment_terms_template_options_build():
    try:
        rows = frappe.get_all(
            "Payment Terms Template",
            fields=["name", "template_name"],
            order_by="template_name asc, name asc",
            limit_page_length=200,
        ) or []
    except Exception:
        return []
    out = []
    for row in rows:
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        out.append({
            "name": name,
            "label": str(row.get("template_name") or "").strip() or name,
            "terms_text": _payment_terms_template_text(name),
        })
    return out


def _default_validity_days():
    """Số ngày hiệu lực mặc định: CRM Settings → add_months 1 tháng của ERPNext."""
    try:
        raw = frappe.db.get_single_value("CRM Settings", "default_valid_till")
        match = re.search(r"\d+", str(raw or ""))
        value = int(match.group(0)) if match else 0
        if value > 0:
            return value, "CRM Settings"
    except Exception:
        pass
    try:
        from frappe.utils import add_months
        base = getdate(today())
        return max((getdate(add_months(base, 1)) - base).days, 1), "ERPNext"
    except Exception:
        return 30, "ERPNext"


def _summary_role_from_text(text, is_final=False, is_pre_vat=False):
    """Vai trò phân tích chi phí suy từ nhãn/mô tả metadata (không theo mã)."""
    if is_final:
        return "sell"
    if is_pre_vat:
        return "sell_pre_vat"
    folded = _fold_text(text)
    if not folded:
        return ""
    if "loi nhuan" in folded or "profit" in folded:
        return "profit"
    if "gia thanh" in folded or "tong chi phi" in folded or "total cost" in folded:
        return "cost"
    if any(k in folded for k in ("vat lieu", "material", "nhom", "alumin", "kinh", "phu kien", "vat tu")):
        return "material"
    if any(k in folded for k in ("nhan cong", "tien cong", "labor")):
        return "labor"
    if any(k in folded for k in ("overhead", "chi phi chung", "chi phi khac")):
        return "overhead"
    if "gia ban" in folded:
        if any(k in folded for k in ("co vat", "da vat", "sau vat", "sell final")):
            return "sell"
        return "sell_pre_vat"
    if any(k in folded for k in ("thue", "vat", "tax")):
        return "vat"
    if "machine" in folded or re.search(r"(^|\s)may(\s|$)", folded):
        return "machine"
    if re.search(r"(^|\s)sell(\s|$)", folded):
        return "sell_pre_vat"
    return ""


def _material_bucket_flags():
    """Cờ nhôm/kính của từng bucket lấy từ AL Material Category (metadata)."""
    return _request_cache_get('material_bucket_flags', "all", lambda: __material_bucket_flags_build())


def __material_bucket_flags_build():
    out = {}
    rows = _safe_get_all(
        "AL Material Category",
        fields=["name", "category_name", "default_cost_bucket",
                "requires_glass_master", "has_weight"],
        limit_page_length=1000,
    )
    for row in rows:
        if not isinstance(row, dict):
            continue
        bucket = str(row.get("default_cost_bucket") or "").strip()
        if not bucket:
            continue
        info = out.setdefault(bucket, {"is_aluminum": False, "is_glass": False})
        if row.get("requires_glass_master"):
            info["is_glass"] = True
        elif row.get("has_weight"):
            info["is_aluminum"] = True
        name = _fold_text("%s %s" % (row.get("category_name") or "", row.get("name") or ""))
        if "kinh" in name or "glass" in name:
            info["is_glass"] = True
        if "nhom" in name or "alumin" in name:
            info["is_aluminum"] = True
    return out


def _bucket_meta():
    """Metadata đầy đủ + vai trò/cờ của AL Cost Bucket cho phân tích động."""
    return _request_cache_get('bucket_meta', "all", lambda: __bucket_meta_build())


def __bucket_meta_build():
    meta = frappe.get_meta("AL Cost Bucket")
    wanted = [
        "bucket_code", "bucket_name", "bucket_role", "parent_bucket",
        "report_group", "source_type", "sort_order",
    ]
    fields = ["name"] + [f for f in wanted if meta.has_field(f)]
    try:
        rows = frappe.get_all(
            "AL Cost Bucket",
            fields=fields,
            order_by=("sort_order asc, bucket_code asc" if meta.has_field("sort_order") else "name asc"),
            limit_page_length=1000,
        ) or []
    except Exception:
        return []
    raw = []
    doc_to_code = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        code = str(row.get("bucket_code") or row.get("name") or "").strip()
        if not code:
            continue
        docname = str(row.get("name") or code).strip()
        doc_to_code[docname] = code
        doc_to_code[code] = code
        raw.append({
            "code": code,
            "name": docname,
            "label": row.get("bucket_name") or docname or code,
            "role": row.get("bucket_role") or "",
            "parent_bucket": row.get("parent_bucket") or "",
            "report_group": row.get("report_group") or "",
            "source_type": row.get("source_type") or "",
            "sort_order": cint(row.get("sort_order") or 0) if meta.has_field("sort_order") else 0,
        })
    mat_flags = _material_bucket_flags()
    by_code = {item["code"]: item for item in raw}
    # Vai trò gốc theo nhãn/tên/nhóm báo cáo; sau đó kế thừa từ bucket cha.
    for item in raw:
        text = " ".join([
            item.get("label") or "", item.get("name") or "",
            item.get("report_group") or "",
        ])
        item["summary_role"] = _summary_role_from_text(text)
        if not item["summary_role"] and item.get("source_type") == "aggregate_from_items":
            item["summary_role"] = "material"
    for _pass in range(len(raw)):
        changed = False
        for item in raw:
            if item.get("summary_role"):
                continue
            parent = doc_to_code.get(str(item.get("parent_bucket") or "").strip(), "")
            parent_role = (by_code.get(parent) or {}).get("summary_role") or ""
            if parent_role:
                item["summary_role"] = parent_role
                changed = True
        if not changed:
            break
    out = []
    for item in raw:
        code = item["code"]
        flag_src = mat_flags.get(code) or mat_flags.get(item.get("name") or "") or {}
        text = _fold_text(" ".join([
            item.get("label") or "", item.get("name") or "",
            item.get("report_group") or "",
        ]))
        is_aluminum = bool(
            flag_src.get("is_aluminum") or "nhom" in text or "alumin" in text or "profile" in text
        )
        is_glass = bool(flag_src.get("is_glass") or "kinh" in text or "glass" in text)
        role = item.get("summary_role") or ""
        item.update({
            "summary_role": role,
            "is_material": role == "material",
            "is_labor": role == "labor",
            "is_machine": role == "machine",
            "is_overhead": role == "overhead",
            "is_cost": role == "cost",
            "is_profit": role == "profit",
            "is_vat": role == "vat",
            "is_sell": role in ("sell", "sell_pre_vat"),
            "is_sell_pre_vat": role == "sell_pre_vat",
            "is_aluminum": is_aluminum,
            "is_glass": is_glass,
        })
        out.append(item)
    return out


def _bucket_meta_by_code():
    return _request_cache_get('bucket_meta_by_code', "all", lambda: __bucket_meta_by_code_build())


def __bucket_meta_by_code_build():
    return {str(b.get("code") or ""): b for b in _bucket_meta() if b.get("code")}


def _summary_role_for_cost_line(label, bucket_code, is_final=False, is_pre_vat=False, bucket_meta=None):
    meta_map = bucket_meta if isinstance(bucket_meta, dict) else _bucket_meta_by_code()
    bucket = meta_map.get(str(bucket_code or "").strip(), {})
    role = _summary_role_from_text(label or "", bool(is_final), bool(is_pre_vat))
    if role:
        return role
    return str(bucket.get("summary_role") or "")


def _version_names_map(version_docnames):
    """Tra nhãn `version_name` (vd v1.0) cho nhiều docname AL BOM Version một lượt."""
    names = sorted({str(v or "").strip() for v in (version_docnames or [])} - {""})
    if not names:
        return {}
    try:
        rows = frappe.get_all(
            "AL BOM Version",
            filters={"name": ["in", names]},
            fields=["name", "version_name"],
            limit_page_length=len(names),
        ) or []
    except Exception:
        return {}
    out = {}
    for row in rows:
        name = str(row.get("name") or "").strip()
        if name:
            out[name] = str(row.get("version_name") or "").strip()
    return out


def _cost_line_labels():
    """Nhãn khoản mục chi phí động: chỉ từ AL Cost Template Item (⛔ bảng cứng)."""
    return _request_cache_get('cost_line_labels', "all", lambda: __cost_line_labels_build())


def __cost_line_labels_build():
    out = {}
    rows = _safe_get_all(
        "AL Cost Template Item",
        fields=["line_code", "line_label"],
        limit_page_length=5000,
    )
    for row in rows:
        if not isinstance(row, dict):
            continue
        code = str(row.get("line_code") or "").strip()
        label = str(row.get("line_label") or "").strip()
        if code and label and not out.get(code):
            out[code] = label
    return out


def _cost_summary_roles():
    """Map line_code → vai trò phân tích, dựng từ mẫu tính giá + bucket metadata."""
    return _request_cache_get('cost_summary_roles', "all", lambda: __cost_summary_roles_build())


def __cost_summary_roles_build():
    bucket_meta = _bucket_meta_by_code()
    doc_to_code = {}
    for info in bucket_meta.values():
        doc_to_code[str(info.get("name") or "")] = info.get("code") or ""
        doc_to_code[str(info.get("code") or "")] = info.get("code") or ""
    out = {}
    rows = _safe_get_all(
        "AL Cost Template Item",
        fields=["line_code", "line_label", "cost_bucket", "is_subtotal",
                "is_final_price", "is_pre_vat_price"],
        limit_page_length=5000,
    )
    for row in rows:
        if not isinstance(row, dict):
            continue
        code = str(row.get("line_code") or "").strip()
        if not code or code in out:
            continue
        bucket_code = doc_to_code.get(str(row.get("cost_bucket") or "").strip(), row.get("cost_bucket") or "")
        role = _summary_role_for_cost_line(
            row.get("line_label") or "", bucket_code,
            bool(row.get("is_final_price")), bool(row.get("is_pre_vat_price")),
            bucket_meta,
        )
        if role:
            out[code] = role
    return out


def _link_title_field(doctype):
    """Trường tên người-đọc-được của DocType Link (ưu tiên metadata title_field)."""
    doctype = str(doctype or "").strip()
    if not doctype:
        return ""
    try:
        meta = frappe.get_meta(doctype)
        title_field = getattr(meta, "title_field", None)
        if title_field:
            return str(title_field)
        if isinstance(meta, dict) and meta.get("title_field"):
            return str(meta.get("title_field"))
    except Exception:
        pass
    return {
        "Item": "item_name",
        "User": "full_name",
        "Customer": "customer_name",
        "Brand": "brand",
        "AL BOM": "bom_name",
        "AL BOM Version": "version_name",
        "AL Cost Bucket": "bucket_name",
        "AL Cost Template": "template_name",
        "AL Profile System": "system_name",
        "AL Accessory Set": "set_name",
        "AL Product Type": "type_name",
        "AL Glass Master": "glass_name",
        "AL Color Standard": "color_name",
    }.get(doctype, "")


def _link_display_map(doctype, names):
    """Map docname → tên người-đọc-được cho các ô Link (một truy vấn cho cả cột)."""
    values = sorted({str(n or "").strip() for n in (names or [])} - {""})
    if not values:
        return {}
    field = _link_title_field(doctype)
    if not field:
        return {}
    try:
        rows = frappe.get_all(
            doctype,
            filters={"name": ["in", values]},
            fields=["name", field],
            limit_page_length=len(values),
        ) or []
    except Exception:
        return {}
    out = {}
    for row in rows:
        name = str(row.get("name") or "").strip()
        if name:
            out[name] = str(row.get(field) or "").strip()
    return out


def _quotation_vat_rate(doc):
    """Thuế suất VAT (%) đọc từ mẫu thuế / dòng thuế của Quotation."""
    name = str(doc.get("taxes_and_charges") or "").strip()
    if name:
        rate = _template_tax_rate(name)
        if rate:
            return rate
    taxes = doc.get("taxes") or []
    total = 0.0
    for tax in taxes:
        charge_type = str(tax.get("charge_type") or "").strip()
        if charge_type in ("On Net Total", "On Previous Row Amount", "On Previous Row Total", ""):
            val = _as_number(tax.get("rate"))
            if val is not None:
                total += val
    if total:
        return round(total, 4)
    try:
        net_total = _as_number(doc.get("total"))
        tax_total = _as_number(doc.get("total_taxes_and_charges"))
        if net_total and tax_total and net_total > 0:
            return round(tax_total / net_total * 100.0, 4)
    except Exception:
        pass
    return 0.0


def _row_width_height(row, vars_dict=None):
    """Lấy (Rộng, Cao) từ sizes hoặc biến kích thước của dòng (không bịa)."""
    data = row if isinstance(row, dict) else {}
    vars_dict = vars_dict if isinstance(vars_dict, dict) else _parse_json_obj(data.get("al_bom_vars"))
    sizes = data.get("sizes")
    width = height = None
    if isinstance(sizes, list):
        for item in sizes:
            if not isinstance(item, dict):
                continue
            key = " ".join(str(item.get(k) or "") for k in ("var_name", "label", "var_label")).lower()
            val = item.get("value")
            if val in (None, ""):
                continue
            if re.search(r"rộng|width|\bw\b|^w_", key) and not re.search(r"cao|height", key):
                if width is None:
                    width = val
            elif re.search(r"cao|height|\bh\b|^h_", key):
                if height is None:
                    height = val
    if width in (None, "") or height in (None, ""):
        for key in ("W_mm", "width", "w"):
            if vars_dict.get(key) not in (None, ""):
                width = width if width not in (None, "") else vars_dict.get(key)
                break
        for key in ("H_mm", "height", "h"):
            if vars_dict.get(key) not in (None, ""):
                height = height if height not in (None, "") else vars_dict.get(key)
                break
    return width, height


def _line_group_kind(line):
    """Phân loại dòng vật tư theo dữ liệu kết quả (⛔ hardcode mã nhóm)."""
    l = line if isinstance(line, dict) else {}
    width = _as_number(l.get("width")) or 0
    height = _as_number(l.get("height")) or 0
    unit = str(l.get("unit") or "").strip().lower()
    if width > 0 and height > 0:
        return "area"
    if width > 0 or unit in ("m", "kg"):
        return "length"
    return "count"


def _line_thickness(line):
    l = line if isinstance(line, dict) else {}
    for key in ("total_thick_mm", "glass_thick", "thickness", "thick", "depth"):
        val = _as_number(l.get(key))
        if val is not None and val > 0:
            return val
    return None


def _xlsx_material_group(code):
    """Chuẩn hoá nhóm vật tư cho Excel (nhôm/kính/phụ kiện/VTP)."""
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


def _row_materials_xlsx_rows(row, row_index):
    """Dòng chi tiết vật tư cho Excel (cùng quy tắc với bảng Chi tiết vật tư)."""
    data = row if isinstance(row, dict) else {}
    result = data.get("result") if isinstance(data.get("result"), dict) else _parse_json_obj(data.get("al_bom_result"))
    vars_dict = data.get("vars") if isinstance(data.get("vars"), dict) else _parse_json_obj(data.get("al_bom_vars"))
    lines = result.get("lines") if isinstance(result, dict) else []
    out = []
    row_qty = _as_number(data.get("qty")) or 0
    product_label = str(
        data.get("item_name") or data.get("product_name") or data.get("item_code") or data.get("product_code") or ""
    ).strip()
    for idx, line in enumerate(lines or [], 1):
        if not isinstance(line, dict):
            continue
        bucket_group = _xlsx_material_group(line.get("cost_bucket"))
        kind = _line_group_kind(line)
        width = _as_number(line.get("width"))
        height = _as_number(line.get("height"))
        unit_low = str(line.get("unit") or "").strip().lower()
        # Cùng quy ước với bảng Chi tiết vật tư trên màn/báo cáo:
        #   kính tấm 2D = area; nhôm/VTP dạng dài = length; phụ kiện/VTP đếm = count.
        if bucket_group == "VL_KINH":
            if (width or 0) > 0 and (height or 0) > 0:
                kind = "area"
            elif (width or 0) > 0 or (height or 0) > 0 or unit_low in ("m", "mm", "kg"):
                kind = "length"
            else:
                kind = "count"
        elif bucket_group == "VL_PK":
            kind = "count"
        else:
            if (width or 0) > 0 or (height or 0) > 0 or unit_low in ("m", "mm", "kg"):
                kind = "length"
            else:
                kind = "count"
        thick = _line_thickness(line)
        if thick is None and bucket_group == "VL_NHOM" and isinstance(vars_dict, dict):
            al_thick = _as_number(vars_dict.get("aluminum_thickness"))
            if al_thick is not None and al_thick > 0:
                thick = al_thick
        sl = _as_number(line.get("qty"))
        if sl is None:
            sl = 1.0 if _as_number(line.get("unit_qty")) == 1 else 0.0
        total_sl = sl * row_qty
        weight_per_unit = _as_number(line.get("weight_per_unit")) or 0.0
        if kind == "area":
            length_mm = None
            kl_val = ((width or 0) * (height or 0) / 1_000_000.0) * total_sl
            kl = kl_val if kl_val > 0 else None
            # Kính/tấm 2D KHÔNG có Tổng Dài (để «—»), không hiển thị diện tích ở cột đó.
            total_length = None
        elif kind == "length":
            length_mm = width if width is not None else height
            total_length = ((length_mm * total_sl / 1000.0)
                            if length_mm is not None and total_sl > 0 else None)
            kl_val = (total_length * weight_per_unit) if total_length and weight_per_unit > 0 else 0.0
            kl = kl_val if kl_val > 0 else None
        else:
            length_mm = None
            kl = total_sl if total_sl and total_sl > 0 else None
            total_length = None
        # Bảng hiển thị: Rộng/Cao/Dày theo quy ước mới (kính không điền Dày).
        display_width = None
        display_height = None
        if kind == "area":
            display_width = width
            display_height = height
        elif kind == "length":
            display_width = length_mm
        display_thickness = thick
        if kind == "area" or bucket_group == "VL_KINH":
            display_thickness = None
        unit_price = _as_number(line.get("unit_price")) or 0.0
        line_total = _as_number(line.get("line_total"))
        if line_total is None:
            line_total = (_as_number(line.get("total_qty")) or 0.0) * unit_price
        amount = line_total * row_qty
        color_code = str(line.get("color") or "").strip()
        # Dòng nhôm chưa tô màu riêng ⇒ dùng màu nhôm của tham số dòng (như màn Pricing Center).
        if not color_code and bucket_group == "VL_NHOM":
            color_code = str((vars_dict or {}).get("aluminum_color") or "").strip()
        elif not color_code and bucket_group == "VL_KINH":
            color_code = str((vars_dict or {}).get("color_glass") or "").strip()
        cut_angle = str(line.get("cut_angle") or (vars_dict or {}).get("cut_angle") or "").strip()
        out.append({
            "row_index": row_index,
            "line_index": idx,
            "product": product_label,
            "bucket": str(line.get("cost_bucket") or ""),
            "bucket_group": bucket_group,
            "kind": kind,
            "item_code": str(line.get("item_code") or ""),
            "item_name": str(line.get("item_name") or line.get("line_label") or line.get("line_name") or "").strip(),
            "width": width if kind == "area" else None,
            "height": height if kind == "area" else None,
            "thickness": thick,
            "length": length_mm if kind == "length" else None,
            "display_width": display_width,
            "display_height": display_height,
            "display_thickness": display_thickness,
            "total_length": total_length,
            "sl": sl,
            "total_sl": total_sl,
            "unit": str(line.get("unit") or ""),
            "weight_per_unit": weight_per_unit if kind == "length" else None,
            "kl": kl if kl is not None else None,
            "color": color_code,
            "supplier": str(line.get("supplier_location") or ""),
            "install_position": str(line.get("install_position") or ""),
            "cut_angle": cut_angle,
            "note": str(line.get("note") or ""),
            "unit_price": unit_price,
            "amount": amount,
        })
    return out


def _load_cost_template_snapshot_for(bom_code, version_name):
    """Đọc dòng mẫu tính giá của BOM/Version cho Excel (nhãn + công thức)."""
    version_name = str(version_name or "").strip()
    bom_code = str(bom_code or "").strip()
    if not version_name and bom_code:
        try:
            version_name = frappe.db.get_value("AL BOM", bom_code, "current_version") or ""
        except Exception:
            version_name = ""
    if version_name:
        try:
            raw = frappe.db.get_value("AL BOM Version", version_name, "cost_template_snapshot") or ""
            snap = _parse_json_obj(raw)
            items = snap.get("items") if isinstance(snap, dict) else []
            if items:
                return items
        except Exception:
            pass
    if not bom_code:
        return []
    try:
        template = frappe.db.get_value("AL BOM", bom_code, "default_cost_template") or ""
        if not template:
            return []
        rows = frappe.get_all(
            "AL Cost Template Item",
            filters={"parent": template, "parenttype": "AL Cost Template"},
            fields=["line_code", "line_label", "unit", "calc_formula",
                    "cost_bucket", "sort_order"],
            order_by="sort_order asc, idx asc",
            limit_page_length=300,
        )
        return rows or []
    except Exception:
        return []


_CURRENCY_UNIT_TOKENS = frozenset({"", "vnđ", "vnd", "đ", "dong", "đồng"})


def _normalize_cost_template_unit(raw_unit, line_label=""):
    """Chuẩn hoá ĐVT khoản mục chi phí thành `(unit, is_currency)`.

    - Có `unit` khai tường minh ⇒ giữ đúng chuỗi người dùng khai (vd `m2`,
      `VNĐ/m2`, `kg`).
    - `unit` trống mà nhãn khoản mục là diện tích («diện tích» / «area»,
      không phân biệt hoa thường/dấu) ⇒ `m2`, `is_currency=0`.
    - Còn lại để trống = tiền Việt Nam (hiển thị `VNĐ`, `is_currency=1`).
    """
    text = str(raw_unit or "").strip()
    is_currency = 1 if text.casefold() in _CURRENCY_UNIT_TOKENS else 0
    if is_currency:
        label = unicodedata.normalize("NFD", str(line_label or ""))
        label = "".join(ch for ch in label
                        if unicodedata.category(ch) != "Mn").casefold()
        label = label.replace("đ", "d")
        if not text and ("dien tich" in label or "area" in label):
            return "m2", 0
        return "VNĐ", 1
    return text, 0


def _cost_template_unit_map(template_ref):
    """`line_code → unit` của `AL Cost Template Item` hiện tại (cache 1 request).

    Dùng để bù `unit` cho snapshot cũ thiếu khoá này. Chịu được site chưa
    migrate field `unit` / chưa có doctype (trả `{}`). Cache key gồm tên
    template nên ⛔ lẫn giữa các template.
    """
    template_ref = str(template_ref or "").strip()
    if not template_ref:
        return {}

    def _build():
        try:
            rows = frappe.get_all(
                "AL Cost Template Item",
                filters={"parent": template_ref, "parenttype": "AL Cost Template"},
                fields=["line_code", "unit"],
                limit_page_length=500,
            ) or []
        except Exception:
            return {}
        out = {}
        for row in rows:
            if not isinstance(row, dict):
                continue
            code = str(row.get("line_code") or "").strip()
            unit = str(row.get("unit") or "").strip()
            if code and unit and code not in out:
                out[code] = unit
        return out

    return _request_cache_get("cost_template_units", template_ref, _build)


def _accessory_row_value(row, fieldname, default=""):
    """Đọc 1 field từ dòng con `AL Accessory Item` (dict hoặc Document)."""
    if row is None:
        return default
    value = default
    if isinstance(row, dict):
        value = row.get(fieldname, default)
    else:
        try:
            value = row.get(fieldname, default)
        except Exception:
            value = getattr(row, fieldname, default)
    return default if value is None else value


def _resolve_accessory_set_doc(ref):
    """Tìm `AL Accessory Set` theo tên doc, `set_code` hoặc `set_name`.

    Phải kiểm tồn tại bằng `frappe.db.exists` TRƯỚC khi gọi `get_doc`:
    Frappe ghi câu «AL Accessory Set … not found» vào message_log mỗi lần nạp
    bản ghi không tồn tại, nên dữ liệu cũ lưu tên hiển thị sẽ làm lỗi rác nổi
    lên UI dù đã `except`. Không phải docname thì tra `set_code`/`set_name`
    bằng `get_all` rồi mới nạp theo tên trả về. Trả document hoặc None.
    """
    ref = str(ref or "").strip()
    if not ref:
        return None
    perm_error = getattr(frappe, "PermissionError", PermissionError)

    def _load(name):
        name = str(name or "").strip()
        if not name:
            return None
        try:
            if not frappe.db.exists("AL Accessory Set", name):
                return None
        except Exception:
            return None
        try:
            return frappe.get_doc("AL Accessory Set", name) or None
        except perm_error:
            raise
        except Exception:
            return None

    doc = _load(ref)
    if doc:
        return doc
    for fieldname in ("set_code", "set_name"):
        try:
            rows = frappe.get_all(
                "AL Accessory Set",
                filters={fieldname: ref},
                fields=["name"],
            ) or []
        except Exception:
            rows = []
        for row in rows:
            name = (row.get("name") if isinstance(row, dict)
                    else getattr(row, "name", None))
            found = _load(name)
            if found:
                return found
    return None


def _normalize_accessory_set_vars(vars_dict, ref_map=None):
    """Đổi `_accessory_set`/`accessory_set` lưu tên hiển thị/set_code về docname.

    Dữ liệu cũ (Quotation đã lưu) có thể mang tên hiển thị («Bộ PK …») thay
    vì docname. Resolve an toàn để lần lưu/tính sau dùng đúng docname; không
    resolve được thì giữ nguyên giá trị cũ, không chạm các khoá khác.
    `ref_map` (tuỳ chọn) là bộ nhớ đệm dùng chung cho cả lô dòng — tránh N+1.
    """
    if not isinstance(vars_dict, dict):
        return vars_dict
    wanted = []
    for key in ("_accessory_set", "accessory_set"):
        ref = str(vars_dict.get(key) or "").strip()
        if ref and ref not in wanted:
            wanted.append(ref)
    if not wanted:
        return vars_dict
    resolved = {}
    for ref in wanted:
        if ref_map is not None and ref in ref_map:
            doc = ref_map[ref]
        else:
            try:
                doc = _resolve_accessory_set_doc(ref)
            except Exception:
                doc = None
            if ref_map is not None:
                ref_map[ref] = doc
        if not doc:
            continue
        name = str(getattr(doc, "name", "") or "").strip()
        if not name and isinstance(doc, dict):
            name = str(doc.get("name") or "").strip()
        if name:
            resolved[ref] = name
    if not resolved:
        return vars_dict
    out = dict(vars_dict)
    for key in ("_accessory_set", "accessory_set"):
        if key not in out:
            continue
        ref = str(out.get(key) or "").strip()
        if ref in resolved:
            out[key] = resolved[ref]
    return out


def _load_uom_master_cached():
    """Đọc UOM master 1 lần mỗi request: `casefold -> tên chuẩn`; lỗi ⇒ None."""
    def _load():
        try:
            rows = frappe.get_all(
                "UOM", fields=["name"], limit_page_length=0) or []
        except Exception:
            return None
        out = {}
        for row in rows:
            name = str((row or {}).get("name") or "").strip()
            if name:
                out[name.casefold()] = name
        return out
    return _request_cache_obj("uom_master", "all", _load)


def _resolve_product_uom(value="", bom_uom="", accessory_uom="", uom_master=None):
    """ĐVT sản phẩm: giá trị người dùng khai → `AL BOM.uom` → `AL Accessory Set.uom` → «Bộ».

    Bỏ giá trị rỗng/legacy (`Nos`/`nos`/`NOS`/`kg`) và tên không có trong UOM
    master; master rỗng/không đọc được thì giữ tên đã khai.
    """
    master = _load_uom_master_cached() if uom_master is None else uom_master
    for raw in (value, bom_uom, accessory_uom):
        text = str(raw or "").strip()
        if not text or text in _LEGACY_PRODUCT_UOMS:
            continue
        if master:
            text = str(master.get(text.casefold()) or "")
            if not text:
                continue
        return text
    return DEFAULT_PRODUCT_UOM


def _bom_uom_map(bom_names):
    """Tra ĐVT sản phẩm theo lô: `AL BOM.uom` → `AL Accessory Set.uom` → «Bộ»."""
    names = sorted({str(n or "").strip() for n in (bom_names or [])} - {""})
    if not names:
        return {}
    fields = ["name", "uom"]
    if _meta_has_field("AL BOM", "default_accessory_set"):
        fields.append("default_accessory_set")
    try:
        if not _meta_has_field("AL BOM", "uom"):
            return {}
        rows = frappe.get_all(
            "AL BOM",
            filters={"name": ["in", names]},
            fields=fields,
            limit_page_length=len(names),
        ) or []
    except Exception:
        return {}
    acc_names = sorted({
        str(row.get("default_accessory_set") or "").strip()
        for row in rows
        if isinstance(row, dict)
    } - {""})
    acc_uoms = {}
    if acc_names and _meta_has_field("AL Accessory Set", "uom"):
        try:
            for row in frappe.get_all(
                "AL Accessory Set",
                filters={"name": ["in", acc_names]},
                fields=["name", "uom"],
                limit_page_length=len(acc_names),
            ) or []:
                if isinstance(row, dict):
                    name = str(row.get("name") or "").strip()
                    if name:
                        acc_uoms[name] = str(row.get("uom") or "").strip()
        except Exception:
            acc_uoms = {}
    master = _load_uom_master_cached()
    out = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        acc_ref = str(row.get("default_accessory_set") or "").strip()
        out[name] = _resolve_product_uom(
            bom_uom=row.get("uom"),
            accessory_uom=acc_uoms.get(acc_ref, ""),
            uom_master=master,
        )
    return out


def _variable_type_map():
    """Kiểu khai của biến AL Variable Library theo lô (một query mỗi lượt lưu)."""
    try:
        rows = frappe.get_all(
            "AL Variable Library",
            fields=["var_name", "var_type"],
            limit_page_length=0,
        ) or []
    except Exception:
        return {}
    out = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        name = str(row.get("var_name") or "").strip()
        var_type = str(row.get("var_type") or "").strip()
        if name and var_type:
            out[name] = var_type
    return out


def _clean_numeric_vars(parsed_vars, var_types):
    """Ép kiểu số cho biến khai numeric trong `al_bom_vars` trước khi lưu."""
    if not isinstance(parsed_vars, dict) or not var_types:
        return parsed_vars
    try:
        from alumglass.engine.bom_orchestrator import coerce_numeric_var_values
    except Exception:
        return parsed_vars
    coerce_numeric_var_values(parsed_vars, var_types)
    extra = parsed_vars.get("extra_vars")
    if isinstance(extra, dict):
        coerce_numeric_var_values(extra, var_types)
    return parsed_vars


def _ensure_uom_exists(uom_name):
    """Bảo đảm UOM tồn tại trước khi lưu Quotation (mặc định «Bộ»)."""
    name = str(uom_name or "").strip()
    if not name:
        return False
    try:
        if frappe.db.exists("UOM", name):
            return True
        doc = frappe.get_doc({"doctype": "UOM", "uom_name": name})
        if hasattr(doc, "flags"):
            doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)
        return True
    except Exception:
        try:
            return bool(frappe.db.exists("UOM", name))
        except Exception:
            return False


def _bom_current_version_map(bom_names):
    """Tra `AL BOM.current_version` theo lô — dữ liệu hiện tại, ⛔ cache cũ."""
    names = sorted({str(n or "").strip() for n in (bom_names or [])} - {""})
    if not names:
        return {}
    try:
        rows = frappe.get_all(
            "AL BOM",
            filters={"name": ["in", names]},
            fields=["name", "current_version"],
            limit_page_length=len(names),
        ) or []
    except Exception:
        return {}
    out = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        name = str(row.get("name") or "").strip()
        if name:
            out[name] = str(row.get("current_version") or "").strip()
    return out


def _item_image_map(item_codes):
    """Tra ảnh hiện tại của Item theo lô (dòng chưa có ảnh riêng dùng ảnh Item)."""
    codes = sorted({str(c or "").strip() for c in (item_codes or [])} - {""})
    if not codes:
        return {}
    try:
        rows = frappe.get_all(
            "Item",
            filters={"name": ["in", codes]},
            fields=["name", "image"],
            limit_page_length=len(codes),
        ) or []
    except Exception:
        return {}
    out = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        name = str(row.get("name") or "").strip()
        if name:
            out[name] = str(row.get("image") or "").strip()
    return out


def _resolve_quotation_payload(quotation):
    """Đọc đầy đủ 1 Quotation (thông tin đầu + các dòng AlumGlass) cho trang.

    Mọi giá trị đọc từ chính Quotation đang lưu (người dùng có thể đã sửa
    trực tiếp trên form Quotation): mô tả, ảnh, số lượng, đơn giá, Mã KH,
    thông tin đầu báo giá… ⛔ dùng snapshot cũ.
    """
    name = str(quotation or "").strip()
    if not name:
        frappe.throw(_("Chưa chọn báo giá cần tải."))
    if not frappe.db.exists("Quotation", name):
        frappe.throw(_("Không tìm thấy báo giá '{0}'. Có thể báo giá đã bị xoá — tải lại danh sách.").format(name))
    _require_doc_read("Quotation", name, "tải báo giá này")
    doc = frappe.get_doc("Quotation", name)
    prepared_field = _find_prepared_by_field(doc.meta)
    pricing_items = [
        item for item in (doc.get("items") or [])
        if item.get("al_bom") or item.get("al_bom_result")
    ]
    bom_current_versions = _bom_current_version_map(
        [item.get("al_bom") for item in pricing_items]
    )
    bom_uoms = _bom_uom_map([item.get("al_bom") for item in pricing_items])
    uom_master = _load_uom_master_cached()
    wanted_versions = [item.get("al_bom_version") for item in pricing_items]
    wanted_versions.extend(bom_current_versions.values())
    version_names = _version_names_map(wanted_versions)
    missing_images = [
        item.get("item_code") for item in pricing_items
        if not str(item.get("image") or item.get("item_image") or "").strip()
    ]
    item_images = _item_image_map(missing_images)
    rows = []
    accessory_ref_map = {}
    for idx, item in enumerate(pricing_items, 1):
        row = _quotation_item_to_row(
            item, idx, prepared_field, version_names,
            item_images=item_images,
            bom_current_versions=bom_current_versions,
            accessory_ref_map=accessory_ref_map,
            bom_uoms=bom_uoms,
            uom_master=uom_master,
        )
        rows.append(row)
    if not rows:
        frappe.throw(_(
            "Báo giá '{0}' không có dòng sản phẩm tính giá AlumGlass nên không tải lại để chỉnh sửa được."
        ).format(name))
    try:
        # Suy tên kính/bộ phụ kiện đọc được (1 lô) để màn, báo cáo và Excel khớp nhau.
        rows = _report_helpers().enrich_rows_display(rows)
    except Exception:
        pass
    return doc, prepared_field, rows


def _quotation_item_to_row(item, index, prepared_field="", version_names=None,
                           item_images=None, bom_current_versions=None,
                           accessory_ref_map=None, bom_uoms=None, uom_master=None):
    """Chuyển 1 Quotation Item đã lưu thành dòng của trang Pricing Center.

    `item_images`/`bom_current_versions` (tuỳ chọn) là bản đồ tra theo lô đã
    nạp sẵn — tránh N+1. Thiếu Quotation Item.image thì lấy ảnh Item hiện tại;
    BOM đã xuất bản phiên bản mới thì dùng phiên bản hiện tại và đánh dấu
    «cần tính lại» (trung tính, ⛔ tự báo cảnh báo trước khi bấm tính).
    `_accessory_set`/`accessory_set` trong `al_bom_vars` được chuẩn hoá về
    docname nếu dữ liệu cũ lưu tên hiển thị/set_code.
    """
    result = _parse_json_obj(item.get("al_bom_result"))
    vars_dict = _parse_json_obj(item.get("al_bom_vars"))
    if isinstance(vars_dict, dict):
        vars_dict = _normalize_accessory_set_vars(
            vars_dict, ref_map=accessory_ref_map)
    line_edits = _normalize_line_edits(item.get("al_line_edits"))
    raw_desc = item.get("description") or ""
    desc_text, params_text = _split_description_and_params(raw_desc)
    item_name = str(item.get("item_name") or "").strip()
    item_code = str(item.get("item_code") or "").strip()
    product_name = item_name or item_code or _("Sản phẩm")
    description = desc_text or product_name
    qty = _as_number(item.get("qty"))
    if qty is None or qty <= 0:
        qty = 1.0
    rate = _as_number(item.get("rate"))
    if rate is None:
        rate = 0.0
    amount = _as_number(item.get("amount"))
    if amount is None:
        amount = rate * qty
    totals = _preview_totals(result) if result else {}
    result_json = json.dumps(result, ensure_ascii=False) if result else ""
    status_raw = str(item.get("al_calc_status") or "").strip().lower()
    if result and (not status_raw or status_raw in ("success", "priced", "đã tính giá")):
        calc_status = "priced"
        note = ""
    elif result and status_raw in ("failed", "error"):
        calc_status = "error"
        note = str(item.get("al_calc_error") or _("Dòng đã lưu ở trạng thái lỗi — bấm «Tính lại» để cập nhật."))
    elif result:
        calc_status = "priced"
        note = ""
    else:
        calc_status = "error" if status_raw in ("failed", "error") else "unpriced"
        note = str(item.get("al_calc_error") or _("Dòng chưa có kết quả tính giá — bấm «Tính lại» để tính."))

    image = str(item.get("image") or item.get("item_image") or "").strip()
    if not image:
        if item_images is not None:
            image = str((item_images or {}).get(item_code) or "").strip()
        elif item_code:
            try:
                image = str(frappe.db.get_value("Item", item_code, "image") or "").strip()
            except Exception:
                image = ""

    al_bom = str(item.get("al_bom") or "").strip()
    bom_uom = str((bom_uoms or {}).get(al_bom) or "").strip() or DEFAULT_PRODUCT_UOM
    saved_uom = str(item.get("uom") or "").strip()
    row_uom = _resolve_product_uom(
        saved_uom, bom_uom=bom_uom, uom_master=uom_master)
    saved_version = str(item.get("al_bom_version") or "").strip()
    current_version = ""
    if bom_current_versions:
        entry = bom_current_versions.get(al_bom)
        if isinstance(entry, dict):
            current_version = str(entry.get("current_version") or "").strip()
        else:
            current_version = str(entry or "").strip()
    version_value = saved_version
    stale = False
    if current_version and current_version != saved_version:
        # BOM đã xuất bản phiên bản mới (hoặc phiên bản đã chọn không còn):
        # dùng bản hiện tại; kết quả đã lưu có thể lệch ⇒ đánh dấu cần tính lại.
        version_value = current_version
        if saved_version and result:
            stale = True
    row = {
        "id": "loaded-" + str(item.get("name") or index),
        "item_code": item_code,
        "product_code": item_code,
        "item_name": item_name,
        "product_name": product_name,
        # Mã KH trống ⇒ dùng Mã SP (thống nhất màn hình, payload, báo cáo, Excel).
        # Cờ `customer_product_code_auto` giúp client phân biệt mã hệ thống điền
        # hộ với mã người dùng tự nhập khi đổi Mã SP.
        "customer_product_code": str(item.get("customer_item_code") or "").strip() or item_code,
        "customer_product_code_auto": not bool(str(item.get("customer_item_code") or "").strip()),
        "description": description,
        "params_text": params_text,
        "qty": qty,
        "uom": row_uom,
        "unit_price": rate,
        "price_before_vat": rate,
        "amount": amount,
        "calc_status": calc_status,
        "note": note,
        "stale": stale,
        "al_bom": al_bom,
        "al_bom_version": version_value,
        "al_bom_version_name": str(
            (version_names or {}).get(version_value, "") or ""
        ),
        "al_bom_vars": json.dumps(vars_dict, ensure_ascii=False),
        "vars": vars_dict,
        "al_bom_result": result_json,
        "al_line_edits": json.dumps(line_edits, ensure_ascii=False) if line_edits else "",
        # Sửa tay dòng vật tư đã lưu — trả dict để lần tính lại sau giữ đúng.
        "line_edits": line_edits,
        "result": result or None,
        "weight_kg": _as_number(totals.get("weight_kg")) or 0.0,
        "item_image": image,
        "brand": str(item.get("brand") or ""),
        "sizes": [],
        "glass_summary": "",
        "loaded_item_name": str(item.get("name") or ""),
    }
    if result:
        row["al_gia_ban"] = _as_number(item.get("al_gia_ban")) if _as_number(item.get("al_gia_ban")) is not None else totals.get("gia_ban")
        row["al_gia_vat"] = _as_number(item.get("al_gia_vat")) if _as_number(item.get("al_gia_vat")) is not None else totals.get("gia_vat")
    return row


def _quotation_quote_info(doc, prepared_field=""):
    """Thông tin đầu báo giá đọc từ Quotation đã lưu."""
    raw_terms = str(doc.get("terms") or "")
    payment_text = ""
    note_text = ""
    if raw_terms:
        # Mô tả do trang tạo: mỗi đoạn 1 <p> — đoạn mở đầu bằng nhãn
        # «Điều khoản thanh toán» là điều khoản, các đoạn còn lại là ghi chú.
        is_html_para = bool(re.search(r"(?i)<\s*p[\s>]", raw_terms))
        if is_html_para:
            blocks = [
                _strip_html_text(part)
                for part in re.split(r"(?is)</\s*p\s*>", raw_terms)
                if part.strip()
            ]
            for block in blocks:
                text_block = str(block or "").strip()
                if not text_block:
                    continue
                first_line = text_block.splitlines()[0].strip()
                low = first_line.lower()
                if low.startswith("điều khoản thanh toán") or low.startswith("dieu khoan thanh toan"):
                    rest = text_block[len(first_line):].strip()
                    if rest:
                        payment_text = (payment_text + "\n" + rest).strip()
                    continue
                note_text = (note_text + "\n" + text_block).strip()
        else:
            in_payment = False
            for line in _strip_html_text(raw_terms).splitlines():
                clean = line.strip()
                if not clean:
                    continue
                low = clean.lower()
                if low.startswith("điều khoản thanh toán") or low.startswith("dieu khoan thanh toan"):
                    in_payment = True
                    rest = clean.split(":", 1)[1].strip() if ":" in clean else ""
                    if rest:
                        payment_text = (payment_text + "\n" + rest).strip()
                    continue
                if in_payment:
                    payment_text = (payment_text + "\n" + clean).strip()
                else:
                    note_text = (note_text + "\n" + clean).strip()
    template_name = str(doc.get("payment_terms_template") or "")
    if not payment_text and template_name:
        payment_text = _payment_terms_template_text(template_name)
    prepared_by = ""
    if prepared_field:
        prepared_by = str(doc.get(prepared_field) or "").strip()
    if not prepared_by:
        prepared_by = str(doc.get("owner") or "").strip()
    project = str(doc.get("project") or "")
    project_display = project
    if project:
        try:
            project_display = frappe.db.get_value("Project", project, "project_name") or project
        except Exception:
            project_display = project
    quote_date = str(doc.get("transaction_date") or "")
    valid_till = str(doc.get("valid_till") or "")
    validity_days = 0
    if quote_date and valid_till:
        try:
            validity_days = max((getdate(valid_till) - getdate(quote_date)).days, 0)
        except Exception:
            validity_days = 0
    return {
        "quotation": doc.get("name") or "",
        "status": doc.get("status") or "",
        "docstatus": cint(doc.get("docstatus")),
        "customer": str(doc.get("party_name") or doc.get("customer") or ""),
        "customer_name": str(doc.get("customer_name") or ""),
        "company": str(doc.get("company") or ""),
        "customer_display": str(doc.get("customer_name") or doc.get("party_name") or ""),
        "contact_person": str(doc.get("contact_person") or ""),
        "contact_display": str(doc.get("contact_display") or ""),
        "contact_mobile": str(doc.get("contact_mobile") or ""),
        "contact_email": str(doc.get("contact_email") or ""),
        "quote_date": quote_date,
        "valid_till": valid_till,
        "validity_days": validity_days,
        "project": project,
        "project_display": project_display,
        "customer_address": str(doc.get("customer_address") or ""),
        "address_display": str(doc.get("address_display") or ""),
        "price_list": str(doc.get("selling_price_list") or ""),
        "currency": str(doc.get("currency") or ""),
        "taxes_and_charges": str(doc.get("taxes_and_charges") or ""),
        "vat_rate": _quotation_vat_rate(doc),
        "payment_terms_template": template_name,
        "payment_terms": payment_text,
        "note": note_text or str(doc.get("note") or ""),
        "prepared_by": prepared_by,
        "prepared_by_name": _user_display(prepared_by),
        "prepared_by_field": prepared_field,
        "grand_total": _as_number(doc.get("grand_total")) or 0.0,
        "currency_symbol": str(doc.get("currency") or ""),
    }


def _resolve_quotation_preview_payload(quotation=None, rows=None, quote_info=None):
    """Chuẩn hoá dữ liệu cho Excel: ưu tiên Quotation đã lưu nếu có tên."""
    qname = str(quotation or "").strip()
    if qname:
        doc, prepared_field, rows_data = _resolve_quotation_payload(qname)
        return _quotation_quote_info(doc, prepared_field), rows_data
    info = _parse_json_obj(quote_info) if isinstance(quote_info, (str, dict)) else {}
    raw_rows = _parse_json_arg(rows, [], _("Danh sách dòng"))
    if not isinstance(raw_rows, list):
        raw_rows = []
    if len(raw_rows) > 200:
        frappe.throw(_("Báo giá có quá nhiều dòng (tối đa 200 dòng mỗi lần). Chia thành nhiều báo giá rồi xuất lại."))
    if len(json.dumps(raw_rows, ensure_ascii=False)) > 12 * 1024 * 1024:
        frappe.throw(_("Dữ liệu báo giá quá lớn để xuất Excel. Rút gọn số dòng sản phẩm rồi thử lại."))
    out_rows = []
    for raw in raw_rows:
        if not isinstance(raw, dict):
            continue
        row = dict(raw)
        result = row.get("result")
        if not isinstance(result, dict) or not result:
            result = _parse_json_obj(row.get("al_bom_result"))
        row["result"] = result or {}
        row["al_bom_result"] = json.dumps(result, ensure_ascii=False) if result else str(row.get("al_bom_result") or "")
        out_rows.append(row)
    return info, out_rows


_REPORT_HELPERS_CACHE = None


def _report_helpers():
    """Nạp module báo cáo dùng chung — Excel ghép diễn giải giống bản in/báo cáo."""
    global _REPORT_HELPERS_CACHE
    if _REPORT_HELPERS_CACHE is not None:
        return _REPORT_HELPERS_CACHE
    mod = None
    try:
        from alumglass.api import pricing_reports as mod  # noqa: F401
    except Exception:
        mod = None
    if mod is None:
        import importlib.util
        import os
        import sys
        import types
        injected = []
        # Môi trường test độc lập không giữ `frappe` trong sys.modules — bổ tạm
        # để nạp được module báo cáo; production `frappe` luôn có sẵn.
        if "frappe" not in sys.modules:
            sys.modules["frappe"] = frappe
            injected.append("frappe")
        if "frappe.utils" not in sys.modules:
            utils_mod = types.ModuleType("frappe.utils")
            flt_fn = getattr(frappe, "flt", None)
            utils_mod.flt = flt_fn if callable(flt_fn) else (
                lambda value=0, precision=None: float(value or 0)
            )
            getdate_fn = getattr(frappe, "getdate", None)
            if not callable(getdate_fn):
                def getdate_fn(value):
                    return value
            utils_mod.getdate = getdate_fn
            sys.modules["frappe.utils"] = utils_mod
            injected.append("frappe.utils")
        try:
            path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pricing_reports.py")
            spec = importlib.util.spec_from_file_location("alumglass_pricing_reports_shared", path)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
        finally:
            for name in injected:
                sys.modules.pop(name, None)
    _REPORT_HELPERS_CACHE = mod
    return mod


def _xlsx_code_like(value):
    """Giá trị trông như mã kỹ thuật (ALLCAPS / có số / gạch dưới)."""
    text = str(value or "").strip()
    if not text:
        return False
    if re.search(r"[^\x00-\x7f]", text) or " " in text:
        return False
    if re.search(r"[A-Za-z]", text) and text == text.upper():
        return True
    return bool(re.search(r"[_\d]", text))


def _supplier_location_label(value):
    """Nhãn «Nơi cấp»: CT/NM giữ đúng viết tắt như Select trên AL Bom Item;
    giá trị cũ/lạ giữ nguyên văn (không dịch ngược sang Công ty/Nhà máy)."""
    text = str(value or "").strip()
    if not text:
        return ""
    for opt in supplier_location_options():
        if str(opt.get("value") or "").strip().upper() == text.upper():
            return str(opt.get("label") or opt.get("value") or text)
    return text


def _xlsx_metric_value(value):
    """Giá trị số đo/KL cho Excel: 0/rỗng ⇒ «—» (thống nhất với màn)."""
    if value is None:
        return "—"
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        if abs(float(value)) < 1e-9:
            return "—"
        return value
    text = str(value).strip()
    if not text:
        return "—"
    n = _as_number(text)
    if n is not None and abs(n) < 1e-9:
        return "—"
    return value


def _xlsx_color_label(code, color_names):
    """Tên màu đọc được cho Excel; ⛔ phơi mã thô khi chưa có tên."""
    clean = str(code or "").strip()
    if not clean:
        return ""
    name = str((color_names or {}).get(clean) or "").strip()
    if name and name != clean and not _xlsx_code_like(name):
        return name
    if not _xlsx_code_like(clean):
        return clean
    return _("Chưa có tên màu")


def _xlsx_bucket_label(code, buckets, bucket_meta):
    """Nhãn nhóm chi phí đọc được; thiếu map / chỉ có mã thô ⇒ «Nhóm khác»."""
    clean = str(code or "").strip()
    if not clean:
        return _("Nhóm khác")
    candidates = [
        (buckets or {}).get(clean),
        (buckets or {}).get(clean.upper()),
        (bucket_meta.get(clean) or {}).get("label") if isinstance(bucket_meta, dict) else "",
        (bucket_meta.get(clean.upper()) or {}).get("label") if isinstance(bucket_meta, dict) else "",
    ]
    for label in candidates:
        text = str(label or "").strip()
        if text and text != clean and not _xlsx_code_like(text):
            return text
    return _("Nhóm khác")


def _xlsx_color_label_map(rows_data):
    """Tên màu đọc được cho cột Màu sắc của Excel (⛔ phơi mã thô nếu có tên)."""
    codes = set()
    for row in rows_data or []:
        data = row if isinstance(row, dict) else {}
        vars_dict = data.get("vars") if isinstance(data.get("vars"), dict) else _parse_json_obj(data.get("al_bom_vars"))
        alu_color = str((vars_dict or {}).get("aluminum_color") or data.get("aluminum_color") or "").strip()
        if alu_color:
            codes.add(alu_color)
        result = data.get("result") if isinstance(data.get("result"), dict) and data.get("result") else _parse_json_obj(data.get("al_bom_result"))
        for line in (result.get("lines") if isinstance(result, dict) else None) or []:
            if isinstance(line, dict):
                code = str(line.get("color") or "").strip()
                if code:
                    codes.add(code)
    if not codes:
        return {}
    try:
        meta = frappe.get_meta("AL Color Standard")
        if hasattr(meta, "has_field") and not meta.has_field("color_name"):
            return {}
        rows = frappe.get_all(
            "AL Color Standard",
            filters={"name": ["in", sorted(codes)]},
            fields=["name", "color_name"],
            limit_page_length=min(len(codes), 500),
        ) or []
    except Exception:
        return {}
    return {
        str(r.get("name")): str(r.get("color_name")).strip()
        for r in rows
        if r and r.get("name") and str(r.get("color_name") or "").strip()
    }


def _xlsx_write_quote_sheets(wb, info, rows_data):
    """Ghi các sheet Tổng hợp / Chi tiết vật tư / Cấu trúc chi phí cho 1 báo giá."""
    from openpyxl.styles import Alignment, Font

    report_helpers = None
    try:
        report_helpers = _report_helpers()
        rows_data = report_helpers.enrich_rows_display(rows_data)
    except Exception:
        report_helpers = None
    buckets = _bucket_names()
    bucket_meta = {b["code"]: b for b in _bucket_meta()}
    line_labels = _cost_line_labels()
    color_names = _xlsx_color_label_map(rows_data)
    currency = str(info.get("currency") or "")
    vat_rate = _as_number(info.get("vat_rate")) or 0.0

    # ── Sheet 1: Tổng hợp báo giá ────────────────────────────────────
    ws = wb.active
    ws.title = "Tổng hợp báo giá"
    _set_sheet_header(ws, ["Chỉ tiêu", "Giá trị"], [32, 46])
    meta_rows = [
        (_("Số báo giá"), info.get("quotation") or info.get("quote_no") or ""),
        (_("Ngày báo giá"), info.get("quote_date") or ""),
        (_("Hiệu lực đến"), info.get("valid_till") or ""),
        (_("Khách hàng"), info.get("customer_display") or info.get("customer_name") or info.get("customer") or ""),
        (_("Người liên hệ"), info.get("contact_display") or info.get("contact_person") or ""),
        (_("Điện thoại"), info.get("contact_mobile") or info.get("phone") or ""),
        (_("Email"), info.get("contact_email") or info.get("email") or ""),
        (_("Công trình"), info.get("project_display") or info.get("project") or ""),
        (_("Địa chỉ"), info.get("address_display") or info.get("address") or ""),
        (_("Bảng giá"), info.get("price_list") or ""),
        (_("Loại tiền"), currency),
        (_("Người lập phiếu"), info.get("prepared_by_name") or info.get("prepared_by") or ""),
        (_("Mẫu VAT"), info.get("taxes_and_charges") or ""),
        (_("Thuế suất VAT (%)"), vat_rate),
        (_("Mẫu điều khoản thanh toán"), info.get("payment_terms_template") or ""),
        (_("Điều khoản thanh toán"), info.get("payment_terms") or ""),
        (_("Ghi chú"), info.get("note") or ""),
    ]
    for label, value in meta_rows:
        ws.append([label, _cell_value(value)])
    ws.append([])
    headers = [
        _("STT"), _("Mã SP KH"), _("Mã SP"), _("Tên sản phẩm"), _("Diễn giải"),
        _("Rộng"), _("Cao"), _("SL"), _("ĐVT"), _("Đơn giá chưa VAT"),
        _("Thành tiền chưa VAT"), _("VAT"), _("Tổng sau VAT"), _("BOM"),
        _("Phiên bản BOM"), _("Hãng nhôm"),
    ]
    header_row = ws.max_row + 1
    ws.append(headers)
    for col in range(1, len(headers) + 1):
        cell = ws.cell(row=header_row, column=col)
        cell.font = Font(bold=True)
    total_amount = 0.0
    total_vat = 0.0
    total_qty = 0.0
    for idx, row in enumerate(rows_data, 1):
        data = row if isinstance(row, dict) else {}
        vars_dict = _parse_json_obj(data.get("al_bom_vars")) if not isinstance(data.get("vars"), dict) else data.get("vars")
        result = data.get("result") if isinstance(data.get("result"), dict) else _parse_json_obj(data.get("al_bom_result"))
        priced = str(data.get("calc_status") or "").strip().lower() == "priced" and not bool(data.get("stale"))
        qty = _as_number(data.get("qty")) or 0.0
        unit_price = _as_number(data.get("price_before_vat"))
        if unit_price is None:
            unit_price = _as_number(data.get("unit_price")) or 0.0
        amount = _as_number(data.get("amount"))
        if amount is None:
            amount = unit_price * qty
        vat_amount = amount * vat_rate / 100.0 if priced else 0.0
        if priced:
            total_amount += amount
            total_vat += vat_amount
            total_qty += qty
        width, height = _row_width_height(data, vars_dict)
        item_name = str(data.get("item_name") or data.get("product_name") or "").strip()
        if report_helpers:
            # Cùng một logic ghép diễn giải với bản in/báo cáo (tên + mô tả + kính + phụ kiện + thông số).
            full_desc = report_helpers.compose_row_description(data, idx - 1)
        else:
            desc = str(data.get("description") or "").strip()
            params_text = str(data.get("params_text") or "").strip()
            full_desc = desc or item_name
            if item_name and desc and item_name.casefold() not in desc.casefold():
                full_desc = item_name + "\n" + desc
            if params_text and params_text.casefold() not in full_desc.casefold():
                full_desc = (full_desc + "\n" + _("Thông số: {0}").format(params_text)).strip()
        product_code = str(data.get("item_code") or data.get("product_code") or "").strip()
        customer_code = _effective_customer_code(data) or product_code
        ws.append([
            idx,
            _cell_value(customer_code),
            _cell_value(product_code),
            _cell_value(item_name),
            _cell_value(full_desc if priced else (full_desc or _("Chưa tính giá"))),
            _cell_value(width),
            _cell_value(height),
            qty,
            _cell_value(data.get("uom")),
            unit_price if priced else "",
            amount if priced else "",
            vat_amount if priced else "",
            (amount + vat_amount) if priced else "",
            _cell_value(data.get("al_bom")),
            _cell_value(data.get("al_bom_version")),
            _cell_value(data.get("brand")),
        ])
    ws.append([])
    ws.append([_("Tổng số lượng"), total_qty])
    ws.append([_("Cộng tiền hàng (chưa VAT)"), total_amount])
    ws.append([_("Thuế VAT ({0}%)").format("%g" % vat_rate), total_vat])
    ws.append([_("Tổng thanh toán"), total_amount + total_vat])
    for row in ws.iter_rows(min_row=1, min_col=1, max_col=len(headers)):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    for col, width in enumerate(
        [26, 16, 14, 28, 44, 10, 10, 8, 8, 14, 16, 12, 14, 18, 22, 16], 1
    ):
        from openpyxl.utils import get_column_letter
        ws.column_dimensions[get_column_letter(col)].width = width

    # ── Sheet 2: Chi tiết vật tư ─────────────────────────────────────
    ws2 = wb.create_sheet("Chi tiết vật tư")
    headers2 = [
        _("STT"), _("Sản phẩm"), _("Nhóm chi phí"), _("Mã vật tư"), _("Tên vật tư"),
        _("Rộng (mm)"), _("Cao (mm)"), _("Dày (mm)"), _("SL"),
        _("Tổng SL"), _("Tổng Dài (m)"), _("Trọng lượng (kg/m)"), _("KL"),
        _("ĐVT"), _("Màu sắc"), _("Nơi cấp"), _("Vị trí lắp đặt"), _("Góc cắt"),
        _("Ghi chú"), _("Đơn giá"), _("Thành tiền"),
    ]
    _set_sheet_header(
        ws2, headers2,
        [6, 26, 18, 16, 28, 10, 10, 10, 8, 10, 12, 14, 12, 8, 12, 12, 18, 12, 24, 14, 16],
    )
    line_idx = 0
    for row_idx, row in enumerate(rows_data, 1):
        for line_row in _row_materials_xlsx_rows(row, row_idx):
            line_idx += 1
            bucket_code = line_row["bucket"]
            bucket_label = _xlsx_bucket_label(bucket_code, buckets, bucket_meta)
            ws2.append([
                line_idx,
                _cell_value(line_row["product"]),
                _cell_value(bucket_label),
                _cell_value(line_row["item_code"]),
                _cell_value(line_row["item_name"]),
                _cell_value(_xlsx_metric_value(line_row["display_width"])),
                _cell_value(_xlsx_metric_value(line_row["display_height"])),
                _cell_value(_xlsx_metric_value(line_row["display_thickness"])),
                line_row["sl"],
                line_row["total_sl"],
                _cell_value(_xlsx_metric_value(line_row["total_length"])),
                _cell_value(_xlsx_metric_value(line_row["weight_per_unit"])),
                _cell_value(_xlsx_metric_value(line_row["kl"])),
                _cell_value(line_row["unit"]),
                _cell_value(_xlsx_color_label(line_row["color"], color_names)),
                _cell_value(
                    (report_helpers.supplier_location_label(line_row["supplier"])
                     if report_helpers and hasattr(report_helpers, "supplier_location_label")
                     else _supplier_location_label(line_row["supplier"]))
                    or "—"
                ),
                _cell_value(line_row["install_position"]),
                _cell_value(line_row["cut_angle"]),
                _cell_value(line_row["note"]),
                line_row["unit_price"],
                line_row["amount"],
            ])
    for row in ws2.iter_rows(min_row=2, min_col=6, max_col=21):
        for cell in row:
            if isinstance(cell.value, (int, float)):
                cell.number_format = "#,##0.00" if isinstance(cell.value, float) else "#,##0"
    ws2.append([])
    unit_note = None
    if report_helpers and hasattr(report_helpers, "materials_unit_note"):
        try:
            unit_note = report_helpers.materials_unit_note()
        except Exception:
            unit_note = None
    if not unit_note:
        unit_note = _(
            "Đơn vị: Tổng Dài (m) chỉ tính cho vật tư dạng dài = chiều dài × Tổng SL / 1000; "
            "kính và tấm 2D không hiển thị Tổng Dài. KL: nhôm và VTP dạng dài = Tổng Dài (m) × Trọng lượng; "
            "kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện và VTP đếm số lượng = Tổng SL. "
            "«—» = không có số liệu."
        )
    ws2.append([unit_note])

    # ── Sheet 3: Chi tiết theo nhóm chi phí ──────────────────────────
    # Đặt TRƯỚC «Cấu trúc chi phí» theo yêu cầu Owner 2026-12-19.
    ws3 = wb.create_sheet("Chi tiết theo nhóm chi phí")
    _set_sheet_header(ws3, [_("Nhóm chi phí"), _("Giá trị")], [34, 18])
    totals = {}
    for row in rows_data:
        data = row if isinstance(row, dict) else {}
        result = data.get("result") if isinstance(data.get("result"), dict) else _parse_json_obj(data.get("al_bom_result"))
        row_qty = _as_number(data.get("qty")) or 0.0
        for line in (result.get("lines") or []) if isinstance(result, dict) else []:
            if not isinstance(line, dict):
                continue
            bucket = str(line.get("cost_bucket") or "")
            line_total = _as_number(line.get("line_total"))
            if line_total is None:
                line_total = (_as_number(line.get("total_qty")) or 0.0) * (_as_number(line.get("unit_price")) or 0.0)
            totals[bucket] = totals.get(bucket, 0.0) + line_total * row_qty
    for code, val in sorted(totals.items(), key=lambda kv: (-kv[1], kv[0])):
        label = _xlsx_bucket_label(code, buckets, bucket_meta)
        ws3.append([_cell_value(label), val])

    # ── Sheet 4: Cấu trúc chi phí ────────────────────────────────────
    ws4 = wb.create_sheet("Cấu trúc chi phí")
    headers4 = [
        _("STT"), _("Sản phẩm"), _("STT khoản mục"), _("Mã khoản mục"),
        _("Tên khoản mục"), _("Công thức"), _("Giá trị"),
    ]
    _set_sheet_header(ws4, headers4, [6, 26, 10, 18, 30, 44, 16])
    out_idx = 0
    for row in rows_data:
        data = row if isinstance(row, dict) else {}
        result = data.get("result") if isinstance(data.get("result"), dict) else _parse_json_obj(data.get("al_bom_result"))
        ct_values = result.get("cost_template") if isinstance(result, dict) else {}
        ct_values = ct_values if isinstance(ct_values, dict) else {}
        template_items = _load_cost_template_snapshot_for(data.get("al_bom"), data.get("al_bom_version"))
        product_label = str(data.get("item_name") or data.get("product_name") or data.get("item_code") or "").strip()
        seen = set()
        item_idx = 0
        for tmpl in template_items or []:
            if not isinstance(tmpl, dict):
                continue
            code = str(tmpl.get("line_code") or "").strip()
            if not code or code in seen:
                continue
            seen.add(code)
            item_idx += 1
            out_idx += 1
            label = (
                tmpl.get("line_label")
                or line_labels.get(code)
                or _xlsx_bucket_label(code, buckets, bucket_meta)
            )
            val = ct_values.get(code)
            ws4.append([
                out_idx,
                _cell_value(product_label),
                item_idx,
                _cell_value(code),
                _cell_value(label),
                _cell_value(tmpl.get("calc_formula") or ""),
                _as_number(val) if _as_number(val) is not None else _cell_value(val),
            ])
        for code, val in ct_values.items():
            if code in seen:
                continue
            label = line_labels.get(code) or _xlsx_bucket_label(code, buckets, bucket_meta)
            item_idx += 1
            out_idx += 1
            ws4.append([
                out_idx,
                _cell_value(product_label),
                item_idx,
                _cell_value(code),
                _cell_value(label),
                "",
                _as_number(val) if _as_number(val) is not None else _cell_value(val),
            ])
    return {"total_amount": total_amount, "total_vat": total_vat, "total_qty": total_qty}


# ══════════════════════════════════════════════════════════════════════════
# 0) Dữ liệu cho trang Pricing Center (danh mục BOM, cấu hình BOM, mặc định)
# ══════════════════════════════════════════════════════════════════════════
@frappe.whitelist()
def get_bom_catalog(search="", limit=30, page=1, brand="", accessory_brand="",
                    product_type="", profile_system=""):
    """Danh mục BOM cho hộp «Thêm sản phẩm vào báo giá».

    Trả `{items, total, page, page_size, has_more, filters}`:
      - `items`: thông tin sản phẩm/BOM phong phú (mã, tên, mô tả, ảnh, ĐVT,
        hãng nhôm, hãng phụ kiện, hệ nhôm, BOM, phiên bản…).
      - `filters`: bộ lọc dựng ĐỘNG từ dữ liệu thật (hãng nhôm, hãng phụ
        kiện, loại sản phẩm, hệ nhôm) — ⛔ danh sách cứng.
    Gom truy vấn theo lô (⛔ N+1).
    """
    _require_read("AL BOM")
    keyword = _fold_text(str(search or "").strip()[:100])
    try:
        limit_n = max(1, min(100, int(limit or 30)))
    except (TypeError, ValueError):
        limit_n = 30
    try:
        page_n = max(1, int(page or 1))
    except (TypeError, ValueError):
        page_n = 1
    brand_filter = str(brand or "").strip()
    accessory_brand_filter = str(accessory_brand or "").strip()
    product_type_filter = str(product_type or "").strip()
    profile_filter = str(profile_system or "").strip()

    bom_meta = frappe.get_meta("AL BOM")
    wanted_fields = [
        "name", "bom_code", "bom_name", "representative_item", "product_type",
        "brand", "profile_system", "default_accessory_set", "current_version",
        "uom",
    ]
    fields = [f for f in wanted_fields if f == "name" or bom_meta.has_field(f)]
    try:
        boms = frappe.get_all(
            "AL BOM",
            filters=({"is_active": 1} if bom_meta.has_field("is_active") else {}),
            fields=fields,
            order_by="bom_code asc, name asc",
            limit_page_length=2000,
        ) or []
    except Exception:
        core_fields = [f for f in ("name", "bom_code", "bom_name", "representative_item") if f in fields]
        boms = frappe.get_all(
            "AL BOM",
            fields=core_fields,
            order_by="name asc",
            limit_page_length=2000,
        ) or []

    # ── Nạp theo lô: Item, bộ phụ kiện + item phụ kiện, nhãn hệ/loại ─────
    item_codes = sorted({str(b.get("representative_item") or "").strip() for b in boms} - {""})
    items = {}
    if item_codes:
        try:
            item_rows = frappe.get_all(
                "Item",
                filters={"name": ["in", item_codes]},
                fields=["name", "item_name", "description", "image", "stock_uom", "brand"],
                limit_page_length=len(item_codes),
            ) or []
            items = {r["name"]: r for r in item_rows}
        except Exception:
            items = {}

    accessory_set_names = sorted({
        str(b.get("default_accessory_set") or "").strip() for b in boms
    } - {""})
    accessory_items = {}
    accessory_brand_by_item = {}
    if accessory_set_names:
        try:
            acc_rows = frappe.get_all(
                "AL Accessory Item",
                filters={"parent": ["in", accessory_set_names], "parenttype": "AL Accessory Set"},
                fields=["parent", "item_code", "selection_group", "selection_value"],
                limit_page_length=5000,
            ) or []
            for r in acc_rows:
                parent = r.get("parent")
                code = str(r.get("item_code") or "").strip()
                if parent and code:
                    accessory_items.setdefault(parent, []).append(r)
        except Exception:
            accessory_items = {}
        acc_codes = sorted({
            str(r.get("item_code") or "").strip()
            for rows in accessory_items.values()
            for r in rows
        } - {""})
        if acc_codes:
            try:
                for r in frappe.get_all(
                    "Item",
                    filters={"name": ["in", acc_codes]},
                    fields=["name", "brand"],
                    limit_page_length=len(acc_codes),
                ) or []:
                    if r.get("brand"):
                        accessory_brand_by_item[r["name"]] = str(r["brand"]).strip()
            except Exception:
                accessory_brand_by_item = {}

    def _labels(doctype, names, code_field, name_field):
        names = sorted({str(n or "").strip() for n in names} - {""})
        if not names:
            return {}
        try:
            rows = frappe.get_all(
                doctype,
                filters={"name": ["in", names]},
                fields=["name", code_field, name_field],
                limit_page_length=len(names),
            ) or []
            out = {}
            for r in rows:
                out[r["name"]] = {
                    "code": r.get(code_field) or r["name"],
                    "name": r.get(name_field) or r.get(code_field) or r["name"],
                }
            return out
        except Exception:
            return {}

    product_types = _labels(
        "AL Product Type",
        [b.get("product_type") for b in boms],
        "type_code", "type_name",
    )
    profiles = _labels(
        "AL Profile System",
        [b.get("profile_system") for b in boms],
        "system_code", "system_name",
    )
    # Bộ phụ kiện: lấy thêm `brand` (AL Accessory Set.brand, 2026-12-19) để
    # ưu tiên hãng phụ kiện khai trên bộ — chưa có dữ liệu mới rơi về hãng
    # của Item phụ kiện như trước.
    accessories = {}
    accessory_brand_by_set = {}
    accessory_uom_by_set = {}
    if accessory_set_names:
        acc_fields = ["name", "set_code", "set_name"]
        has_acc_brand = False
        has_acc_uom = False
        try:
            _acc_meta = frappe.get_meta("AL Accessory Set")
            has_acc_brand = bool(hasattr(_acc_meta, "has_field")
                                 and _acc_meta.has_field("brand"))
            has_acc_uom = bool(hasattr(_acc_meta, "has_field")
                               and _acc_meta.has_field("uom"))
        except Exception:
            has_acc_brand = False
            has_acc_uom = False
        if has_acc_brand:
            acc_fields.append("brand")
        if has_acc_uom:
            acc_fields.append("uom")
        try:
            for r in frappe.get_all(
                    "AL Accessory Set",
                    filters={"name": ["in", accessory_set_names]},
                    fields=acc_fields,
                    limit_page_length=len(accessory_set_names)) or []:
                _name = r.get("name")
                if not _name:
                    continue
                accessories[_name] = {
                    "code": r.get("set_code") or _name,
                    "name": r.get("set_name") or r.get("set_code") or _name,
                }
                _brand = str(r.get("brand") or "").strip()
                if _brand:
                    accessory_brand_by_set[_name] = _brand
                _uom = str(r.get("uom") or "").strip()
                if _uom:
                    accessory_uom_by_set[_name] = _uom
        except Exception:
            accessories = {}
            accessory_uom_by_set = {}

    # Nhãn phiên bản hiện hành (v1.0…) một lượt cho cả danh mục — ⛔ hiện docname thô.
    version_names = _version_names_map([b.get("current_version") for b in boms])
    uom_master = _load_uom_master_cached()

    def _accessory_brands(acc_set):
        _set_name = str(acc_set or "").strip()
        set_brand = accessory_brand_by_set.get(_set_name) or ""
        if set_brand:
            return [set_brand]
        brands = []
        for acc_row in accessory_items.get(_set_name, []):
            code = str(acc_row.get("item_code") or "").strip()
            b = accessory_brand_by_item.get(code) or ""
            if b and b not in brands:
                brands.append(b)
        return brands

    enriched = []
    brand_options = []
    accessory_brand_options = []
    product_type_options = []
    profile_options = []
    seen = {"brand": set(), "acc": set(), "pt": set(), "ps": set()}

    def _add_option(target, seen_set, value, label):
        if not value or value in seen_set:
            return
        seen_set.add(value)
        target.append({"value": value, "label": label or value})

    for row in boms:
        rep = str(row.get("representative_item") or "").strip()
        item = items.get(rep, {})
        pt = product_types.get(row.get("product_type"), {})
        ps = profiles.get(row.get("profile_system"), {})
        acc = accessories.get(row.get("default_accessory_set"), {})
        acc_brands = _accessory_brands(row.get("default_accessory_set"))
        item_name = item.get("item_name") or row.get("bom_name") or row.get("bom_code") or row.get("name")
        item_code = item.get("name") or rep
        description = _strip_html_text(item.get("description") or "")
        entry = {
            "bom": row.get("name"),
            "bom_code": row.get("bom_code") or row.get("name"),
            "bom_name": row.get("bom_name") or row.get("bom_code") or row.get("name"),
            "item_code": item_code,
            "item_name": item_name,
            "item_description": description,
            "description": description,
            "item_image": item.get("image") or "",
            "uom": _resolve_product_uom(
                bom_uom=row.get("uom"),
                accessory_uom=accessory_uom_by_set.get(row.get("default_accessory_set")),
                uom_master=uom_master,
            ),
            "product_type": row.get("product_type") or "",
            "product_type_code": pt.get("code") or "",
            "product_type_name": pt.get("name") or "",
            "brand": row.get("brand") or "",
            "brand_label": row.get("brand") or "",
            "profile_system": row.get("profile_system") or "",
            "profile_system_code": ps.get("code") or "",
            "profile_system_name": ps.get("name") or "",
            "accessory_set": row.get("default_accessory_set") or "",
            "accessory_set_code": acc.get("code") or "",
            "accessory_set_name": acc.get("name") or "",
            "accessory_brands": acc_brands,
            "accessory_brand": " · ".join(acc_brands),
            "accessory_brand_label": " · ".join(acc_brands),
            "current_version": row.get("current_version") or "",
            "version_name": version_names.get(str(row.get("current_version") or "").strip(), ""),
            "item_brand": item.get("brand") or "",
        }
        enriched.append(entry)
        _add_option(brand_options, seen["brand"], entry["brand"], entry["brand_label"])
        for ab in acc_brands:
            _add_option(accessory_brand_options, seen["acc"], ab, ab)
        _add_option(
            product_type_options, seen["pt"], entry["product_type"],
            entry["product_type_name"] or entry["product_type"],
        )
        _add_option(
            profile_options, seen["ps"], entry["profile_system"],
            entry["profile_system_name"] or entry["profile_system"],
        )

    def _matches(entry):
        if brand_filter and entry.get("brand") != brand_filter:
            return False
        if product_type_filter and entry.get("product_type") != product_type_filter:
            return False
        if profile_filter and entry.get("profile_system") != profile_filter:
            return False
        if accessory_brand_filter and accessory_brand_filter not in (entry.get("accessory_brands") or []):
            return False
        if keyword:
            haystack = _fold_text(" ".join(str(entry.get(k) or "") for k in (
                "bom_code", "bom_name", "item_code", "item_name", "item_description",
                "product_type_name", "profile_system_name", "brand", "accessory_brand",
                "accessory_set_name",
            )))
            if keyword not in haystack:
                return False
        return True

    filtered = [e for e in enriched if _matches(e)]
    total = len(filtered)
    start = (page_n - 1) * limit_n
    page_items = filtered[start:start + limit_n]
    return {
        "items": page_items,
        "total": total,
        "page": page_n,
        "page_size": limit_n,
        "has_more": start + len(page_items) < total,
        "filters": {
            "brands": brand_options,
            "accessory_brands": accessory_brand_options,
            "product_types": product_type_options,
            "profile_systems": profile_options,
        },
    }


@frappe.whitelist()
def get_bom_config(bom_code, bom_version="", profile_system="", accessory_set="", accessory_brand=""):
    """Cấu hình chi tiết của 1 BOM cho khối «Chi tiết sản phẩm».

    Trả thông tin sản phẩm/BOM + dòng công thức chi phí (từ snapshot version
    hoặc AL Cost Template) để màn hình hiển thị bảng «Cấu trúc chi phí».
    `selection_variables` bám bộ phụ kiện đang chọn (options lấy từ các dòng
    của bộ, `required` theo `AL Accessory Item.is_required`); mỗi dòng
    `cost_template_items` có `unit` (ĐVT đã chuẩn hoá, mặc định `VNĐ`) và
    `unit_is_currency` (1/0).
    """
    bom_code = str(bom_code or "").strip()
    if not bom_code:
        frappe.throw(_("Chưa chọn BOM. Chọn lại sản phẩm trong danh mục rồi thử lại."))
    _require_read("AL BOM")
    if not frappe.db.exists("AL BOM", bom_code):
        frappe.throw(
            _("Không tìm thấy BOM '{0}'. Sản phẩm có thể đã bị xoá hoặc đổi mã — chọn lại sản phẩm.").format(bom_code)
        )
    _require_doc_read("AL BOM", bom_code, "xem cấu hình BOM này")
    bom = _request_cache_obj(
        "bom_doc", bom_code, lambda: frappe.get_doc("AL BOM", bom_code))

    version_name = str(bom_version or "").strip() or (bom.get("current_version") or "")
    version_missing = not bool(version_name)
    version = None
    if version_name:
        try:
            if not frappe.db.exists("AL BOM Version", version_name):
                version_missing = True
            else:
                ver = _request_cache_obj(
                    "bom_version_doc", version_name,
                    lambda: frappe.get_doc("AL BOM Version", version_name))
                if ver.get("bom") != bom_code:
                    version_missing = True
                else:
                    _require_doc_read("AL BOM Version", version_name, "xem cấu hình phiên bản BOM này")
                    version = ver
        except frappe.PermissionError:
            raise
        except Exception:
            version_missing = True

    if version_missing:
        # Bản nháp có thể trỏ version cũ đã bị thay — rơi về version hiện tại.
        current = bom.get("current_version") or ""
        if current and current != version_name and frappe.db.exists("AL BOM Version", current):
            try:
                ver = _request_cache_obj(
                    "bom_version_doc", current,
                    lambda: frappe.get_doc("AL BOM Version", current))
                if ver.get("bom") == bom_code:
                    _require_doc_read("AL BOM Version", current, "xem cấu hình phiên bản BOM này")
                    version = ver
                    version_name = current
                    version_missing = False
            except frappe.PermissionError:
                raise
            except Exception:
                pass

    rep = str(bom.get("representative_item") or "").strip()
    item = {}
    if rep:
        try:
            item = frappe.db.get_value(
                "Item", rep,
                ["name", "item_name", "image", "stock_uom"], as_dict=True,
            ) or {}
        except Exception:
            item = {}

    def _doc_label(doctype, name, name_field):
        name = str(name or "").strip()
        if not name:
            return ""
        try:
            return frappe.db.get_value(doctype, name, name_field) or name
        except Exception:
            return name

    product_type_code = ""
    product_type_name = _doc_label("AL Product Type", bom.get("product_type"), "type_name")
    if bom.get("product_type"):
        try:
            product_type_code = frappe.db.get_value(
                "AL Product Type", bom.get("product_type"), "type_code"
            ) or bom.get("product_type")
        except Exception:
            product_type_code = bom.get("product_type")
    profile_code = ""
    profile_name = ""
    profile_system_variables = {}
    profile_ref = str(profile_system or "").strip() or str(bom.get("profile_system") or "").strip()
    if profile_ref:
        try:
            ps = frappe.get_doc("AL Profile System", profile_ref)
            profile_code = ps.get("system_code") or profile_ref
            profile_name = ps.get("system_name") or ""
            for row in (ps.get("system_variables") or []):
                var_name = row.get("variable") or ""
                val = row.get("value")
                if var_name and row.get("is_active") and val not in (None, ""):
                    profile_system_variables[var_name] = val
        except Exception:
            profile_code = profile_ref
    accessory_code = ""
    accessory_name = ""
    accessory_brand_value = str(accessory_brand or "").strip()
    selection_variables = []
    explicit_acc_ref = str(accessory_set or "").strip()
    default_acc_ref = str(
        bom.get("default_accessory_set") or bom.get("pk_set") or ""
    ).strip()
    # Bộ phụ kiện đang chọn (client truyền tên/mã đều resolve được) ưu tiên
    # hơn bộ mặc định của BOM; chỉ rơi về bộ mặc định khi client không chọn.
    acc_doc = (_resolve_accessory_set_doc(explicit_acc_ref)
               if explicit_acc_ref else _resolve_accessory_set_doc(default_acc_ref))
    acc_ref = (acc_doc.get("name") if acc_doc else "") or explicit_acc_ref or default_acc_ref
    acc_uom = ""
    if acc_doc:
        try:
            acc_uom = str(acc_doc.get("uom") or "").strip()
        except Exception:
            acc_uom = ""
    has_acc_brand = False
    try:
        _acc_meta = frappe.get_meta("AL Accessory Set")
        has_acc_brand = bool(hasattr(_acc_meta, "has_field")
                             and _acc_meta.has_field("brand"))
    except Exception:
        has_acc_brand = False

    group_order = []
    group_info = {}

    def _ingest_accessory_rows(acc_items):
        for acc_item in (acc_items or []):
            group = str(_accessory_row_value(
                acc_item, "selection_group", "") or "").strip()
            if not group:
                continue
            info = group_info.get(group)
            if info is None:
                info = {"values": [], "required": 0}
                group_info[group] = info
                group_order.append(group)
            value = str(_accessory_row_value(
                acc_item, "selection_value", "") or "").strip()
            if value and value not in info["values"]:
                info["values"].append(value)
            if cint(_accessory_row_value(acc_item, "is_required", 0) or 0):
                info["required"] = 1

    use_brand_groups = False
    if acc_doc:
        try:
            accessory_code = acc_doc.get("set_code") or acc_ref
            accessory_name = acc_doc.get("set_name") or ""
            acc_brand = (str(acc_doc.get("brand") or "").strip()
                         if has_acc_brand else "")
            if acc_brand and not accessory_brand_value:
                accessory_brand_value = acc_brand
            # Chọn tường minh một bộ ⇒ biến lựa chọn bám đúng bộ đó. Dùng bộ
            # mặc định của BOM mà lệch hãng đang lọc ⇒ lấy theo các bộ cùng hãng.
            if (not explicit_acc_ref and accessory_brand_value and acc_brand
                    and acc_brand != accessory_brand_value):
                use_brand_groups = True
            else:
                _ingest_accessory_rows(acc_doc.get("items") or [])
        except Exception:
            accessory_code = acc_ref
    else:
        accessory_code = acc_ref
        if accessory_brand_value:
            use_brand_groups = True

    if use_brand_groups and has_acc_brand and accessory_brand_value:
        try:
            brand_sets = frappe.get_all(
                "AL Accessory Set",
                filters={"brand": accessory_brand_value},
                pluck="name",
                limit_page_length=200,
            ) or []
            if brand_sets:
                item_fields = ["selection_group", "selection_value"]
                try:
                    if _meta_has_field("AL Accessory Item", "is_required"):
                        item_fields.append("is_required")
                except Exception:
                    pass
                acc_rows = frappe.get_all(
                    "AL Accessory Item",
                    filters={"parent": ["in", brand_sets],
                             "parenttype": "AL Accessory Set"},
                    fields=item_fields,
                    limit_page_length=2000,
                ) or []
                _ingest_accessory_rows(acc_rows)
        except Exception:
            pass

    if group_order:
        lib_rows = frappe.get_all(
            "AL Variable Library",
            filters={"name": ["in", group_order]},
            fields=["name", "var_label", "var_type", "select_options", "default_value",
                    "group_label", "link_doctype", "is_system", "is_input"],
            limit_page_length=len(group_order),
        ) or []
        lib_map = {r["name"]: r for r in lib_rows}
        config_links = _config_link_doctypes()
        for group in group_order:
            lib = lib_map.get(group) or {}
            info = group_info.get(group) or {}
            values = info.get("values") or []
            # Lựa chọn đi theo đúng các giá trị có trong bộ phụ kiện đang
            # chọn (đổi bộ ⇒ đổi danh sách lựa chọn), ⛔ cứng theo thư viện.
            select_options = ("\n".join(values) if values
                              else (lib.get("select_options") or ""))
            default_value = lib.get("default_value") or ""
            if values and default_value and default_value not in values:
                default_value = ""
            flags = variable_ui_flags(
                group,
                link_doctype=lib.get("link_doctype") or "",
                is_system=lib.get("is_system") or 0,
                is_input=lib.get("is_input"),
                group_label=lib.get("group_label") or _("Phụ kiện"),
                config_links=config_links,
                var_label=lib.get("var_label") or group,
                var_type=lib.get("var_type") or "Select",
            )
            selection_variables.append({
                "var_name": group,
                "var_label": lib.get("var_label") or group,
                "var_type": lib.get("var_type") or "Select",
                "select_options": select_options,
                "default_value": default_value,
                "group_label": lib.get("group_label") or _("Phụ kiện"),
                # Bắt buộc chỉ khi bộ phụ kiện đang chọn có ít nhất 1 dòng
                # cùng nhóm lựa chọn được đánh dấu is_required=1.
                "required": 1 if info.get("required") else 0,
                **flags,
            })
    vs_code = ""
    vs_name = ""
    if bom.get("variable_set"):
        try:
            vs = frappe.get_doc("AL Variable Set", bom.get("variable_set"))
            vs_code = vs.get("set_code") or bom.get("variable_set")
            vs_name = vs.get("set_name") or ""
        except Exception:
            vs_code = bom.get("variable_set")

    # Dòng công thức chi phí: snapshot của version → fallback template hiện tại.
    ct_items = []
    ct_code = ""
    ct_name = ""
    ct_unit_ref = ""
    if version:
        _snap_raw = version.get("cost_template_snapshot")
        snap = _request_cache_get(
            "bom_version_snapshot",
            str(version_name or version.get("name") or ""),
            lambda: _parse_json_arg_silent(_snap_raw, {}),
        )
        if isinstance(snap, dict):
            ct_code = snap.get("template_code") or ""
            ct_name = snap.get("template_name") or ""
            ct_unit_ref = (str(snap.get("template_code") or "").strip()
                           or str(bom.get("default_cost_template") or "").strip())
            snap_items = [x for x in (snap.get("items") or []) if isinstance(x, dict)]
            snap_items.sort(key=lambda x: _as_number(x.get("sort_order")) or 0)
            for item_row in snap_items:
                ct_items.append({
                    "line_code": item_row.get("line_code") or "",
                    "line_label": item_row.get("line_label") or "",
                    "unit": item_row.get("unit") or "",
                    "calc_formula": item_row.get("calc_formula") or "",
                    "cost_bucket": item_row.get("cost_bucket") or "",
                    "sort_order": cint(item_row.get("sort_order") or len(ct_items) + 1),
                    "is_final_price": 1 if item_row.get("is_final_price") else 0,
                    "is_pre_vat_price": 1 if item_row.get("is_pre_vat_price") else 0,
                    "is_subtotal": 1 if item_row.get("is_subtotal") else 0,
                    "show_on_quotation": 1 if item_row.get("show_on_quotation") else 0,
                })
    if not ct_items and bom.get("default_cost_template"):
        try:
            _ct_name = bom.get("default_cost_template")
            ct = _request_cache_obj(
                "cost_template_doc", _ct_name,
                lambda: frappe.get_doc("AL Cost Template", _ct_name))
            ct_code = ct.get("template_code") or ""
            ct_name = ct.get("template_name") or ""
            ct_unit_ref = str(_ct_name or "").strip()
            buckets = _bucket_names()
            rows = sorted(
                list(ct.get("items") or []),
                key=lambda r: cint(r.get("sort_order") or 0),
            )
            for r in rows:
                bucket = r.get("cost_bucket") or ""
                ct_items.append({
                    "line_code": r.get("line_code") or "",
                    "line_label": r.get("line_label") or "",
                    "unit": r.get("unit") or "",
                    "calc_formula": r.get("calc_formula") or "",
                    "cost_bucket": bucket,
                    "cost_bucket_label": buckets.get(bucket, ""),
                    "is_final_price": 1 if r.get("is_final_price") else 0,
                    "is_pre_vat_price": 1 if r.get("is_pre_vat_price") else 0,
                    "is_subtotal": 1 if r.get("is_subtotal") else 0,
                    "show_on_quotation": 1 if r.get("show_on_quotation") else 0,
                })
        except Exception:
            ct_items = []
    if bom.get("default_cost_template"):
        for label_key, field in (("code", "template_code"), ("name", "template_name")):
            if not (ct_code if label_key == "code" else ct_name):
                val = frappe.db.get_value("AL Cost Template", bom.get("default_cost_template"), field)
                if label_key == "code":
                    ct_code = val or bom.get("default_cost_template")
                else:
                    ct_name = val or ""

    # Bổ sung nhãn + vai trò từ metadata AL Cost Template Item/AL Cost Bucket.
    bucket_meta_map = _bucket_meta_by_code()
    doc_to_code = {}
    for info in bucket_meta_map.values():
        doc_to_code[str(info.get("name") or "")] = info.get("code") or ""
        doc_to_code[str(info.get("code") or "")] = info.get("code") or ""
    line_labels = _cost_line_labels()
    for item_row in ct_items:
        code = str(item_row.get("line_code") or "") if isinstance(item_row, dict) else ""
        if not isinstance(item_row, dict):
            continue
        if not item_row.get("line_label"):
            item_row["line_label"] = line_labels.get(code, "")
        bucket_code = doc_to_code.get(
            str(item_row.get("cost_bucket") or "").strip(),
            str(item_row.get("cost_bucket") or "").strip(),
        )
        if not item_row.get("cost_bucket_label"):
            item_row["cost_bucket_label"] = (bucket_meta_map.get(bucket_code) or {}).get("label") or ""
        item_row["summary_role"] = _summary_role_for_cost_line(
            item_row.get("line_label") or "", bucket_code,
            bool(item_row.get("is_final_price")), bool(item_row.get("is_pre_vat_price")),
            bucket_meta_map,
        )

    # Snapshot cũ thiếu `unit` ⇒ bù từ AL Cost Template Item hiện tại theo
    # line_code; vẫn trống thì suy theo nhãn khoản mục (dòng diện tích ⇒ m2),
    # còn lại coi là tiền (VNĐ). Chuẩn hoá SAU khi đã có nhãn để dùng được
    # nhãn suy từ metadata cho snapshot thiếu cả unit lẫn line_label.
    unit_map = {}
    if any(not str(item.get("unit") or "").strip() for item in ct_items):
        unit_map = _cost_template_unit_map(ct_unit_ref)
    for item_row in ct_items:
        if not isinstance(item_row, dict):
            continue
        raw_unit = str(item_row.get("unit") or "").strip()
        if not raw_unit:
            raw_unit = str(unit_map.get(
                str(item_row.get("line_code") or "").strip()) or "").strip()
        unit_value, unit_is_currency = _normalize_cost_template_unit(
            raw_unit, item_row.get("line_label") or "")
        item_row["unit"] = unit_value
        item_row["unit_is_currency"] = unit_is_currency

    return {
        "bom": bom.name,
        "bom_code": bom.get("bom_code") or bom.name,
        "bom_name": bom.get("bom_name") or "",
        "current_version": bom.get("current_version") or "",
        "version_name": version_name,
        "version_label": str(version.get("version_name") or "").strip() if version else "",
        "version_missing": version_missing,
        "item_code": item.get("name") or rep,
        "item_name": item.get("item_name") or bom.get("bom_name") or "",
        "item_image": item.get("image") or "",
        "uom": _resolve_product_uom(
            bom_uom=bom.get("uom"), accessory_uom=acc_uom),
        "product_type": bom.get("product_type") or "",
        "product_type_code": product_type_code,
        "product_type_name": product_type_name,
        "variable_set_code": vs_code,
        "variable_set_name": vs_name,
        "brand": bom.get("brand") or "",
        "profile_system": profile_ref,
        "profile_system_code": profile_code,
        "profile_system_name": profile_name,
        "accessory_set": acc_ref,
        "accessory_set_code": accessory_code,
        "accessory_set_name": accessory_name,
        "accessory_brand": accessory_brand_value,
        "cost_template": bom.get("default_cost_template") or "",
        "cost_template_code": ct_code,
        "cost_template_name": ct_name,
        "cost_template_items": ct_items,
        # Biến hệ thống lấy từ AL Profile System (bảng con system_variables) và
        # biến lựa chọn phụ kiện — để client tự điền mặc định, ⛔ bắt nhập lại.
        "profile_system_variables": profile_system_variables,
        "selection_variables": selection_variables,
        "variable_roles": enrich_variables_with_roles(selection_variables),
        "variable_keys": VARIABLE_KEYS,
        "color_doctype": _color_doctype(),
        "color_query": COLOR_STANDARD_QUERY,
    }


@frappe.whitelist()
def get_quote_defaults():
    """Giá trị mặc định động cho đầu báo giá (công ty, tiền tệ, bảng giá…).

    Mọi lựa chọn lấy từ dữ liệu/cấu hình thật:
      - Người lập phiếu: người dùng đang đăng nhập + field sẵn có trên Quotation.
      - Bảng giá: Selling Settings / mặc định bán hàng.
      - Loại tiền: mặc định người dùng / công ty.
      - VAT: danh sách Sales Taxes and Charges Template của công ty kèm thuế suất
        đọc từ dòng thuế (⛔ danh sách 0/5/8/10 cứng).
      - Điều khoản thanh toán: danh sách Payment Terms Template + nội dung.
      - Hiệu lực báo giá: CRM Settings.default_valid_till / quy tắc ERPNext.
    """
    currency = ""
    company = ""
    try:
        company = frappe.defaults.get_user_default("Company") or frappe.defaults.get_global_default("company") or ""
    except Exception:
        company = ""
    if company and not frappe.db.exists("Company", company):
        company = ""
    try:
        company_currency = frappe.db.get_value("Company", company, "default_currency") if company else ""
    except Exception:
        company_currency = ""
    try:
        currency = (
            frappe.defaults.get_user_default("currency")
            or company_currency
            or frappe.db.get_single_value("Global Defaults", "default_currency")
            or ""
        )
    except Exception:
        currency = company_currency or ""
    selling_price_list = ""
    try:
        from alumglass.engine.bom_orchestrator import _default_price_list
        selling_price_list = _default_price_list()
    except Exception:
        selling_price_list = ""
    if not selling_price_list:
        try:
            selling_price_list = frappe.db.get_single_value("Selling Settings", "selling_price_list") or ""
        except Exception:
            selling_price_list = ""
    if selling_price_list and not frappe.db.exists("Price List", selling_price_list):
        selling_price_list = ""

    prepared_by = ""
    try:
        prepared_by = str(frappe.session.user or "").strip()
    except Exception:
        prepared_by = ""
    prepared_by_field = _find_prepared_by_field()

    tax_templates = _tax_template_options(company)
    default_tax = next((t for t in tax_templates if t.get("is_default")), None)
    if not default_tax and tax_templates:
        default_tax = tax_templates[0]
    payment_terms_templates = _payment_terms_template_options()
    validity_days, validity_source = _default_validity_days()
    bucket_meta = _bucket_meta()

    return {
        "company": company,
        "currency": currency or company_currency or "",
        "company_currency": company_currency or "",
        "price_list": selling_price_list or "",
        "prepared_by": prepared_by,
        "prepared_by_name": _user_display(prepared_by),
        "prepared_by_field": prepared_by_field,
        "taxes_and_charges": (default_tax or {}).get("name") or "",
        "vat_rate": (default_tax or {}).get("rate") or 0,
        "tax_templates": tax_templates,
        "payment_terms_template": "",
        "payment_terms_templates": payment_terms_templates,
        "validity_days": validity_days,
        "validity_source": validity_source,
        "bucket_labels": _bucket_names(),
        "bucket_meta": bucket_meta,
        "cost_labels": _cost_line_labels(),
        "cost_roles": _cost_summary_roles(),
        "enum_labels": enum_label_catalog(),
        "supplier_locations": supplier_location_options(),
        "cut_angle_options": cut_angle_options(),
        "technical_param_keys": technical_param_keys(),
        "variable_keys": VARIABLE_KEYS,
        "color_options": _color_options(),
        "color_doctype": _color_doctype(),
        "color_query": COLOR_STANDARD_QUERY,
    }


@frappe.whitelist()
def get_bom_detail(bom_code, bom_version=""):
    """Toàn bộ định nghĩa vật tư của BOM (theo phiên bản đã chọn/snapshot).

    Cột dựng ĐỘNG từ metadata `AL Bom Item`: mọi trường có dữ liệu (bỏ trường
    trình bày HTML/section), kèm Link tới bản ghi (slug, item, rule, kính…).
    """
    bom_code = str(bom_code or "").strip()
    if not bom_code:
        frappe.throw(_("Chưa chọn BOM để xem chi tiết."))
    _require_read("AL BOM")
    if not frappe.db.exists("AL BOM", bom_code):
        frappe.throw(_("Không tìm thấy BOM '{0}'. Bản ghi có thể đã bị xoá.").format(bom_code))
    _require_doc_read("AL BOM", bom_code, "xem định nghĩa BOM này")
    bom = frappe.get_doc("AL BOM", bom_code)

    version_name = str(bom_version or "").strip() or str(bom.get("current_version") or "")
    version_missing = not bool(version_name)
    version = None
    if version_name:
        try:
            if not frappe.db.exists("AL BOM Version", version_name):
                version_missing = True
            else:
                ver = frappe.get_doc("AL BOM Version", version_name)
                if ver.get("bom") != bom_code:
                    version_missing = True
                    version = None
                else:
                    _require_doc_read("AL BOM Version", version_name, "xem định nghĩa phiên bản BOM này")
                    version = ver
        except frappe.PermissionError:
            raise
        except Exception:
            version_missing = True
    if version_missing and bom.get("current_version"):
        current = str(bom.get("current_version") or "")
        if current and current != version_name and frappe.db.exists("AL BOM Version", current):
            try:
                ver = frappe.get_doc("AL BOM Version", current)
                if ver.get("bom") == bom_code:
                    _require_doc_read("AL BOM Version", current, "xem định nghĩa phiên bản BOM này")
                    version = ver
                    version_name = current
                    version_missing = False
            except frappe.PermissionError:
                raise
            except Exception:
                pass

    rows = []
    source = "live"
    if version:
        snap = _parse_json_obj(version.get("bom_set_snapshot"))
        snap_items = snap.get("items") if isinstance(snap, dict) else None
        if not snap_items:
            snap_items = snap.get("bom_items") if isinstance(snap, dict) else None
        if isinstance(snap_items, list) and snap_items:
            rows = [dict(r) for r in snap_items if isinstance(r, dict)]
            source = "version"
    if not rows:
        try:
            rows = [r.as_dict() if hasattr(r, "as_dict") else dict(r) for r in (bom.get("items") or [])]
        except Exception:
            rows = []

    meta = frappe.get_meta("AL Bom Item")
    skip_types = {
        "HTML", "Section Break", "Column Break", "Tab Break", "Button",
        "Table", "Table MultiSelect",
    }
    skip_fields = {
        "name", "parent", "parenttype", "parentfield", "docstatus", "idx", "doctype",
    }
    core_fields = {"slug", "line_name", "category", "item_code", "qty", "calc_pattern", "cost_bucket"}
    columns = []
    for field in list(getattr(meta, "fields", None) or []):
        fieldname = getattr(field, "fieldname", None) or ""
        fieldtype = getattr(field, "fieldtype", None) or ""
        if not fieldname or fieldname in skip_fields or fieldtype in skip_types:
            continue
        has_value = any(
            row.get(fieldname) not in (None, "", [])
            for row in rows if isinstance(row, dict)
        )
        if not has_value and fieldname not in core_fields:
            continue
        columns.append({
            "fieldname": fieldname,
            "label": str(getattr(field, "label", None) or fieldname),
            "fieldtype": fieldtype,
            "options": str(getattr(field, "options", None) or ""),
            "precision": getattr(field, "precision", None),
        })
    # Nếu meta không đọc được field nào (site lạ) vẫn trả các cột lõi có dữ liệu.
    if not columns:
        keys = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            for key, val in row.items():
                if key in skip_fields or key in keys:
                    continue
                if val not in (None, "", []):
                    keys.append(key)
        columns = [
            {"fieldname": k, "label": k.replace("_", " ").title(), "fieldtype": "Data", "options": "", "precision": None}
            for k in keys
        ]
    # Tên người-đọc-được cho các cột Link (một truy vấn mỗi cột) — ⛔ hiện docname thô.
    link_display_maps = {}
    for col in columns:
        if col.get("fieldtype") == "Link" and col.get("options"):
            link_display_maps[col["fieldname"]] = _link_display_map(
                col["options"], [row.get(col["fieldname"]) for row in rows if isinstance(row, dict)]
            )
    # Tên dòng đích cho ô «Lấy dữ liệu từ dòng» (giá trị lưu là slug, ⛔ hiện slug thô).
    row_slug_labels = {}
    for idx, row in enumerate(rows, 1):
        if not isinstance(row, dict):
            continue
        slug = str(row.get("slug") or "").strip()
        if not slug or slug in row_slug_labels:
            continue
        label = str(
            row.get("line_name") or row.get("item_name") or row.get("item_code") or ""
        ).strip()
        row_slug_labels[slug] = label or _("Dòng {0}").format(idx)
    out_items = []
    for idx, row in enumerate(rows, 1):
        item = {"_idx": idx}
        for col in columns:
            val = row.get(col["fieldname"])
            if isinstance(val, (dict, list)):
                try:
                    val = json.dumps(val, ensure_ascii=False)
                except Exception:
                    val = str(val)
            item[col["fieldname"]] = val if val is not None else ""
        for fieldname, display_map in link_display_maps.items():
            raw_val = item.get(fieldname)
            item[fieldname + "__display"] = (
                display_map.get(str(raw_val or "").strip(), "") if raw_val not in (None, "") else ""
            )
        raw_row_slug = str(item.get("rule_input_row") or "").strip()
        if raw_row_slug:
            item["rule_input_row__display"] = row_slug_labels.get(
                raw_row_slug, _("Dòng không còn trong bộ")
            )
        out_items.append(item)

    return {
        "bom": bom.name,
        "bom_code": bom.get("bom_code") or bom.name,
        "bom_name": bom.get("bom_name") or "",
        "version_name": version_name,
        "version_docname": version_name,
        "version_label": str(version.get("version_name") or "").strip() if version else "",
        "current_version": bom.get("current_version") or "",
        "version_missing": version_missing,
        "source": source,
        "item_code": bom.get("representative_item") or "",
        "item_name": frappe.db.get_value("Item", bom.get("representative_item"), "item_name") if bom.get("representative_item") else "",
        "columns": columns,
        "items": out_items,
        "total": len(out_items),
    }


def _quotation_pricing_access(docstatus):
    """Nhãn + cờ sửa được của 1 Quotation theo docstatus (tiếng Việt).

    Chỉ báo giá NHÁP (docstatus 0) mới sửa/cập nhật được từ Pricing Center;
    báo giá đã submit chỉ xem; báo giá huỷ không đưa vào luồng.
    """
    ds = cint(docstatus)
    if ds == 0:
        return {
            "docstatus": 0,
            "status_label": _("Nháp"),
            "editable": True,
            "can_update": True,
            "is_submitted": False,
        }
    if ds == 1:
        return {
            "docstatus": 1,
            "status_label": _("Đã submit"),
            "editable": False,
            "can_update": False,
            "is_submitted": True,
        }
    return {
        "docstatus": ds,
        "status_label": _("Đã huỷ"),
        "editable": False,
        "can_update": False,
        "is_submitted": False,
    }


@frappe.whitelist()
def get_quotation_list(search="", limit=20, page=1):
    """Danh sách báo giá NHÁP/ĐÃ SUBMIT có dòng sản phẩm AlumGlass để tải lại."""
    _require_read("Quotation")
    keyword = _fold_text(str(search or "").strip()[:100])
    try:
        limit_n = max(1, min(50, int(limit or 20)))
    except (TypeError, ValueError):
        limit_n = 20
    try:
        page_n = max(1, int(page or 1))
    except (TypeError, ValueError):
        page_n = 1
    item_rows = []
    for field in ("al_bom", "al_bom_result"):
        try:
            item_rows.extend(frappe.get_all(
                "Quotation Item",
                filters={"parenttype": "Quotation", field: ["is", "set"]},
                fields=["parent"],
                limit_page_length=3000,
            ) or [])
        except Exception:
            continue
    names = []
    seen = set()
    for row in item_rows:
        parent = str(row.get("parent") or "").strip()
        if parent and parent not in seen:
            seen.add(parent)
            names.append(parent)
    if not names:
        return {"items": [], "total": 0, "page": page_n, "page_size": limit_n, "has_more": False}
    try:
        quotes = frappe.get_list(
            "Quotation",
            filters={"name": ["in", names], "docstatus": ["in", [0, 1]]},
            fields=[
                "name", "customer_name", "party_name", "transaction_date", "valid_till",
                "grand_total", "currency", "status", "company", "docstatus", "modified",
            ],
            order_by="modified desc",
            limit_page_length=1000,
        ) or []
    except Exception:
        quotes = []
    out = []
    for q in quotes:
        ds = cint(q.get("docstatus"))
        # Chỉ nháp/đã submit — không đưa báo giá đã huỷ vào danh sách tải lại.
        if ds not in (0, 1):
            continue
        customer = str(q.get("customer_name") or q.get("party_name") or "")
        haystack = _fold_text(" ".join(str(q.get(k) or "") for k in (
            "name", "customer_name", "party_name", "status", "company",
        )))
        if keyword and keyword not in haystack:
            continue
        access = _quotation_pricing_access(ds)
        out.append({
            "name": q.get("name"),
            "customer": q.get("party_name") or "",
            "customer_name": customer,
            "transaction_date": q.get("transaction_date") or "",
            "valid_till": q.get("valid_till") or "",
            "grand_total": _as_number(q.get("grand_total")) or 0.0,
            "currency": q.get("currency") or "",
            "status": q.get("status") or "",
            "company": q.get("company") or "",
            "docstatus": ds,
            "status_label": access["status_label"],
            "editable": access["editable"],
            "can_update": access["can_update"],
            "is_submitted": access["is_submitted"],
        })
    total = len(out)
    start = (page_n - 1) * limit_n
    return {
        "items": out[start:start + limit_n],
        "total": total,
        "page": page_n,
        "page_size": limit_n,
        "has_more": start + min(limit_n, max(total - start, 0)) < total,
    }


@frappe.whitelist()
def list_quotations_for_pricing(search="", limit=20, page=1):
    """Bí danh `get_quotation_list` (tên gọi theo yêu cầu luồng tải báo giá)."""
    return get_quotation_list(search=search, limit=limit, page=page)


@frappe.whitelist()
def load_quotation_for_pricing(quotation):
    """Tải lại 1 báo giá NHÁP/ĐÃ SUBMIT (đầu + dòng + kết quả đã tính)."""
    doc, prepared_field, rows = _resolve_quotation_payload(quotation)
    ds = cint(doc.get("docstatus"))
    if ds not in (0, 1):
        frappe.throw(_(
            "Báo giá '{0}' đã huỷ nên không tải để xem/sửa được. "
            "Chọn báo giá nháp hoặc đã submit khác."
        ).format(doc.name))
    access = _quotation_pricing_access(ds)
    quote_info = _quotation_quote_info(doc, prepared_field)
    quote_info.update({
        "status_label": access["status_label"],
        "editable": access["editable"],
        "can_update": access["can_update"],
        "is_submitted": access["is_submitted"],
    })
    payload = {
        "quotation": doc.name,
        "loaded_quotation": doc.name,
        "status": doc.get("status") or "",
        "quote_info": quote_info,
        "rows": rows,
    }
    payload.update(access)
    return payload


@frappe.whitelist()
def get_quotation_for_pricing(quotation):
    """Bí danh tương thích cho `load_quotation_for_pricing`."""
    return load_quotation_for_pricing(quotation)


@frappe.whitelist()
def export_quote_xlsx(quotation="", rows=None, quote_info=None):
    """Xuất Excel TỔNG HỢP toàn bộ báo giá (nhiều sản phẩm / nhiều sheet)."""
    qname = str(quotation or "").strip()
    if not qname:
        raw_rows = _parse_json_arg(rows, [], _("Danh sách dòng"))
        if isinstance(raw_rows, list) and any(
            isinstance(r, dict) and r.get("al_bom") for r in raw_rows
        ):
            _require_read("AL BOM")
    try:
        import openpyxl
    except Exception:
        frappe.throw(_("Máy chủ chưa cài thư viện xuất Excel. Báo quản trị cài đặt rồi thử lại."))
    info, rows_data = _resolve_quotation_preview_payload(qname, rows, quote_info)
    if not rows_data:
        frappe.throw(_("Chưa có sản phẩm nào trong báo giá để xuất Excel."))
    wb = openpyxl.Workbook()
    _xlsx_write_quote_sheets(wb, info, rows_data)
    # Chặn chèn công thức từ dữ liệu người dùng nhập.
    for sheet in wb.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                if isinstance(cell.value, str):
                    cell.data_type = "s"
    stream = BytesIO()
    wb.save(stream)
    base = re.sub(r"[^A-Za-z0-9_.-]+", "_", qname or str(info.get("quote_no") or "bao_gia"))[:80] or "bao_gia"
    frappe.response["filecontent"] = stream.getvalue()
    frappe.response["filename"] = "bao_gia_{0}.xlsx".format(base)
    frappe.response["filetype"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    frappe.response["type"] = "binary"


@frappe.whitelist()
def preview_bom_pricing(params=None, price_list="", currency=""):
    """Tính thử BOM theo bảng giá/loại tiền người dùng chọn (không ghi DB).

    Bọc `alumglass.api.preview_bom` nhưng nhận thêm 2 lựa chọn đầu báo giá;
    máy chủ tự kiểm tra hợp lệ rồi truyền làm bối cảnh giá cho engine (client
    ⛔ gửi trực tiếp các khoá `_price_list/_currency`).
    """
    try:
        from alumglass.api import (
            _enqueue_preview,
            _estimate_bom_line_count,
            _get_async_threshold,
            _normalize_bom_response,
            _parse_preview_params,
            _require_doc_read_permission,
            _require_quotation_permission,
        )
    except Exception:
        frappe.throw(_("Chưa nạp được bộ tính giá. Tải lại trang rồi thử lại."))
    parsed = _parse_preview_params(params)
    parent = str(parsed.get("parent") or "").strip()
    _require_quotation_permission(parent, ptype="read")
    try:
        from alumglass.engine.bom_orchestrator import assert_parent_editable
    except Exception:
        assert_parent_editable = None
    if assert_parent_editable:
        assert_parent_editable(parent)
    if "al_bom" in parsed:
        _require_doc_read_permission("AL BOM", parsed.get("al_bom"), " nên không xem trước được giá của mã BOM này")
    if "al_bom_version" in parsed:
        _require_doc_read_permission(
            "AL BOM Version", parsed.get("al_bom_version"),
            " nên không xem trước được giá của phiên bản BOM này",
        )
    engine_params = dict(parsed)
    engine_params["parent"] = parent
    engine_params["parenttype"] = "Quotation"
    engine_params["name"] = "new-preview-item"

    price_list = str(price_list or "").strip()
    currency = str(currency or "").strip()
    if price_list:
        if not frappe.db.exists("Price List", price_list):
            frappe.throw(_("Không tìm thấy bảng giá '{0}'. Chọn lại bảng giá rồi thử lại.").format(price_list))
        engine_params["_price_list"] = price_list
    if currency:
        if not frappe.db.exists("Currency", currency):
            frappe.throw(_("Không tìm thấy loại tiền '{0}'. Chọn lại loại tiền rồi thử lại.").format(currency))
        engine_params["_currency"] = currency
    try:
        company = _resolve_company()
    except Exception:
        company = ""
    if company:
        engine_params["_company"] = company

    line_count = _estimate_bom_line_count(engine_params)
    threshold = _get_async_threshold()
    try:
        if line_count <= threshold:
            from alumglass.engine.bom_orchestrator import BomOrchestrator
            result = BomOrchestrator(
                quotation_item_name=None, params=engine_params, persist=False,
            ).run()
            return _normalize_bom_response(result)
        return _enqueue_preview(engine_params, line_count)
    except Exception as exc:
        # Lỗi nghiệp vụ/quyền đã có câu tiếng Việt — giữ nguyên, ⛔ nuốt.
        try:
            pass_through = isinstance(exc, (frappe.PermissionError, frappe.ValidationError))
        except Exception:
            pass_through = False
        if pass_through:
            raise
        # Lỗi công thức/engine chưa lường trước: ghi log chẩn đoán, trả câu
        # người đọc được kèm lối xử lý thay vì traceback 500 ra màn hình.
        try:
            frappe.log_error(
                title="pricing_center: preview_bom_pricing lỗi",
                message=frappe.get_traceback())
        except Exception:
            pass
        message = ""
        try:
            from formula_builder.formula_utils.errors import (
                FormulaBudgetExceeded, FormulaZeroDivisionError)
            if isinstance(exc, FormulaZeroDivisionError):
                message = _(
                    "Công thức tính giá bị chia cho 0 — kiểm tra lại kích thước, "
                    "số lượng đầu vào rồi bấm «Tính lại»."
                )
            elif isinstance(exc, FormulaBudgetExceeded):
                message = _(
                    "Công thức tính giá quá phức tạp nên chưa tính được. "
                    "Nhờ quản trị rút gọn công thức rồi thử lại."
                )
        except Exception:
            message = ""
        if not message:
            try:
                from alumglass.api import _bom_error_message
                message = _bom_error_message(exc)
            except Exception:
                message = ""
        if not message:
            message = _(
                "Chưa tính được giá. Kiểm tra lại kích thước, tham số đầu vào "
                "rồi bấm «Tính lại»; nếu vẫn lỗi, báo quản trị."
            )
        frappe.throw(message, frappe.ValidationError)



def _batch_error_text(exc, fallback=""):
    """Câu lỗi người-đọc-được cho 1 dòng trong batch (⛔ traceback/mã thô)."""
    text = ""
    try:
        text = str(exc or "").strip()
    except Exception:
        text = ""
    if text:
        text = re.sub(r"<[^>]+>", " ", text)
        text = re.sub(r"\s+", " ", text).strip()
        if len(text) > 800:
            text = text[:800].rstrip() + "…"
        return text
    return fallback or _(
        "Chưa xử lý được yêu cầu này. Tải lại trang rồi thử lại."
    )


def _preview_exception_message(exc, log_title="pricing_center: preview_bom_pricing lỗi"):
    """Câu lỗi tiếng Việt từ exception engine/công thức (giữ hành vi cũ)."""
    try:
        frappe.log_error(
            title=log_title,
            message=frappe.get_traceback())
    except Exception:
        pass
    message = ""
    try:
        from formula_builder.formula_utils.errors import FormulaBudgetExceeded, FormulaZeroDivisionError
        if isinstance(exc, FormulaZeroDivisionError):
            message = _(
                "Công thức tính giá bị chia cho 0 — kiểm tra lại kích thước, "
                "số lượng đầu vào rồi bấm «Tính lại»."
            )
        elif isinstance(exc, FormulaBudgetExceeded):
            message = _(
                "Công thức tính giá quá phức tạp nên chưa tính được. "
                "Nhờ quản trị rút gọn công thức rồi thử lại."
            )
    except Exception:
        message = ""
    if not message:
        try:
            from alumglass.api import _bom_error_message
            message = _bom_error_message(exc)
        except Exception:
            message = ""
    if not message:
        message = _(
            "Chưa tính được giá. Kiểm tra lại kích thước, tham số đầu vào "
            "rồi bấm «Tính lại»; nếu vẫn lỗi, báo quản trị."
        )
    return message


def _load_variable_set_for_bom(**kwargs):
    """Điểm nối mỏng tới `alumglass.api.get_variable_set_for_bom` (dễ chặn test)."""
    from alumglass.api import get_variable_set_for_bom
    return get_variable_set_for_bom(**kwargs)


def _preview_assert_parent_editable(parent):
    """Điểm nối mỏng tới `bom_orchestrator.assert_parent_editable` (dễ chặn test)."""
    from alumglass.engine.bom_orchestrator import assert_parent_editable
    return assert_parent_editable(parent)


def _preview_api_deps():
    from alumglass.api import (
        _enqueue_preview,
        _estimate_bom_line_count,
        _get_async_threshold,
        _normalize_bom_response,
        _parse_preview_params,
        _require_doc_read_permission,
        _require_quotation_permission,
    )
    return {
        "_assert_parent_editable": _preview_assert_parent_editable,
        "_enqueue_preview": _enqueue_preview,
        "_estimate_bom_line_count": _estimate_bom_line_count,
        "_get_async_threshold": _get_async_threshold,
        "_normalize_bom_response": _normalize_bom_response,
        "_parse_preview_params": _parse_preview_params,
        "_require_doc_read_permission": _require_doc_read_permission,
        "_require_quotation_permission": _require_quotation_permission,
    }


def _run_preview_engine(engine_params, deps):
    """Chạy engine preview đồng bộ hoặc xếp hàng nền theo số dòng BOM."""
    line_count = deps["_estimate_bom_line_count"](engine_params)
    threshold = deps["_get_async_threshold"]()
    if line_count <= threshold:
        from alumglass.engine.bom_orchestrator import BomOrchestrator
        result = BomOrchestrator(
            quotation_item_name=None, params=engine_params, persist=False,
        ).run()
        return deps["_normalize_bom_response"](result)
    return deps["_enqueue_preview"](engine_params, line_count)


#: Số dòng tối đa nhận trong 1 request batch (chặn lạm dụng payload).
_PRICING_BATCH_MAX_ROWS = 100


@frappe.whitelist()
def get_pricing_rows_meta(rows=None):
    """Nạp meta/config/tham số hiển thị cho NHIỀU dòng trong 1 request.

    Mỗi phần tử đầu vào: `{key, al_bom, al_bom_version, al_bom_vars,
    item_code, item_name, profile_system, accessory_set, accessory_brand}`.
    Gọi lại đúng các hàm đơn (`get_variable_set_for_bom`, `get_bom_config`,
    `get_variable_groups`) để giữ nguyên cổng quyền + câu lỗi; gộp trùng theo
    cấu hình BOM và theo tập tên biến. Lỗi 1 dòng ⛔ làm hỏng cả batch — trả
    `error` riêng cho dòng đó để client thử lại đơn lẻ.
    """
    raw = _parse_json_arg(rows, [], _("Danh sách dòng"))
    if raw is None:
        raw = []
    if not isinstance(raw, list):
        frappe.throw(_("Danh sách dòng gửi lên không hợp lệ. Tải lại trang rồi thử lại."))
    if len(raw) > _PRICING_BATCH_MAX_ROWS:
        frappe.throw(_(
            "Chỉ nạp được tối đa {0} dòng một lượt. Chia nhỏ rồi thử lại."
        ).format(_PRICING_BATCH_MAX_ROWS))

    items = []
    metas = {}
    meta_errors = {}
    configs = {}
    var_meta = {}
    for idx, spec in enumerate(raw):
        if not isinstance(spec, dict):
            items.append({
                "key": str(idx),
                "error": _("Dữ liệu dòng gửi lên không hợp lệ. Tải lại trang rồi thử lại."),
            })
            continue
        key = str(spec.get("key") if spec.get("key") is not None else idx)
        bom = str(spec.get("al_bom") or "").strip()[:140]
        if not bom:
            items.append({
                "key": key,
                "error": _("Sản phẩm chưa gắn BOM. Chọn lại sản phẩm trong danh mục rồi thử lại."),
            })
            continue
        version = str(spec.get("al_bom_version") or "").strip()[:140]
        item_code = str(spec.get("item_code") or "").strip()[:140]
        item_name = str(spec.get("item_name") or "").strip()[:500]
        vars_obj = spec.get("al_bom_vars")
        if isinstance(vars_obj, str):
            try:
                vars_obj = json.loads(vars_obj) if vars_obj.strip() else {}
            except (TypeError, ValueError):
                vars_obj = {}
        if not isinstance(vars_obj, dict):
            vars_obj = {}
        profile = str(
            spec.get("profile_system")
            or vars_obj.get(VARIABLE_KEYS.get("profile_system", ""))
            or ""
        ).strip()[:140]
        accessory_set = str(
            spec.get("accessory_set")
            or vars_obj.get(VARIABLE_KEYS.get("accessory_set", ""))
            or vars_obj.get("accessory_set")
            or ""
        ).strip()[:140]
        accessory_brand = str(
            spec.get("accessory_brand")
            or vars_obj.get(VARIABLE_KEYS.get("accessory_brand", ""))
            or ""
        ).strip()[:140]
        if accessory_set:
            # Metadata biến phụ thuộc bộ phụ kiện đang chọn ⇒ đưa vào cả
            # al_bom_vars gửi nạp metadata lẫn khoá cache để bộ A/B ⛔ dùng
            # chung một bản meta.
            vars_obj = dict(vars_obj)
            acc_key = VARIABLE_KEYS.get("accessory_set") or "_accessory_set"
            if not vars_obj.get(acc_key) and not vars_obj.get("accessory_set"):
                vars_obj[acc_key] = accessory_set
        vars_json = json.dumps(vars_obj, sort_keys=True, ensure_ascii=False, default=str)

        meta_sig = json.dumps(
            [bom, version, vars_json, item_code, item_name, accessory_set],
            ensure_ascii=False)
        if meta_sig in meta_errors:
            items.append({"key": key, "error": meta_errors[meta_sig]})
            continue
        if meta_sig not in metas:
            params = {
                "al_bom": bom,
                "al_bom_version": version,
                "al_bom_vars": json.dumps(vars_obj, ensure_ascii=False, default=str),
                "item_code": item_code,
                "item_name": item_name,
                "parent": "new-pricing-center",
                "parenttype": "Quotation",
            }
            meta_res = None
            first_error = None
            try:
                meta_res = _load_variable_set_for_bom(
                    bom_code=bom,
                    quotation_item_name="",
                    params=json.dumps(params, ensure_ascii=False, default=str),
                ) or {}
            except Exception as exc:
                first_error = exc
                # Giữ đúng đường lùi của client: không có quyền tạo/tham số
                # theo params ⇒ thử lại KHÔNG params để vẫn xem được BOM.
                try:
                    meta_res = _load_variable_set_for_bom(bom_code=bom) or {}
                except Exception as exc2:
                    msg = _batch_error_text(
                        exc2,
                        _batch_error_text(
                            first_error,
                            _("Không tải được tham số của BOM. Kiểm tra quyền xem BOM rồi thử lại."),
                        ),
                    )
                    meta_errors[meta_sig] = msg
                    items.append({"key": key, "error": msg})
                    continue
            metas[meta_sig] = meta_res

        config_sig = json.dumps(
            [bom, version, profile, accessory_set, accessory_brand],
            ensure_ascii=False)
        if config_sig not in configs:
            try:
                configs[config_sig] = get_bom_config(
                    bom_code=bom,
                    bom_version=version,
                    profile_system=profile,
                    accessory_set=accessory_set,
                    accessory_brand=accessory_brand,
                ) or {}
            except Exception:
                # Cùng hành vi client: lỗi cấu hình chi tiết không chặn meta.
                configs[config_sig] = {}

        meta_res = metas.get(meta_sig) or {}
        config_res = configs.get(config_sig) or {}
        names = []
        seen_names = set()
        for v in (meta_res.get("variables") if isinstance(meta_res, dict) else None) or []:
            if isinstance(v, dict) and v.get("var_name"):
                nm = str(v.get("var_name"))
                if nm not in seen_names:
                    seen_names.add(nm)
                    names.append(nm)
        for v in (config_res.get("selection_variables")
                  if isinstance(config_res, dict) else None) or []:
            if isinstance(v, dict) and v.get("var_name"):
                nm = str(v.get("var_name"))
                if nm not in seen_names:
                    seen_names.add(nm)
                    names.append(nm)
        var_meta_key = ""
        if names:
            var_meta_key = json.dumps(sorted(names), ensure_ascii=False)
            if var_meta_key not in var_meta:
                try:
                    var_meta[var_meta_key] = get_variable_groups(
                        variable_names=json.dumps(names)) or {}
                except Exception:
                    var_meta[var_meta_key] = {}
        items.append({
            "key": key,
            "error": "",
            "meta_key": meta_sig,
            "config_key": config_sig,
            "var_meta_key": var_meta_key,
        })

    return {
        "items": items,
        "metas": metas,
        "configs": configs,
        "var_meta": var_meta,
        "color_doctype": _color_doctype(),
        "color_query": COLOR_STANDARD_QUERY,
    }


@frappe.whitelist()
def preview_bom_pricing_batch(rows=None, price_list="", currency=""):
    """Tính thử giá NHIỀU dòng trong 1 request (không ghi DB).

    Mỗi phần tử: `{key, params}` (params giống `preview_bom_pricing`). Kiểm
    quyền/bảng giá/loại tiền/công ty đúng như hàm đơn; trả `{results: [{key,
    result}|{key, error}]}` — lỗi 1 dòng ⛔ làm hỏng kết quả các dòng khác.
    """
    try:
        deps = _preview_api_deps()
    except Exception:
        frappe.throw(_("Chưa nạp được bộ tính giá. Tải lại trang rồi thử lại."))

    raw = _parse_json_arg(rows, [], _("Danh sách dòng"))
    if raw is None:
        raw = []
    if not isinstance(raw, list):
        frappe.throw(_("Danh sách dòng gửi lên không hợp lệ. Tải lại trang rồi thử lại."))
    if len(raw) > _PRICING_BATCH_MAX_ROWS:
        frappe.throw(_(
            "Chỉ tính được tối đa {0} dòng một lượt. Chia nhỏ rồi thử lại."
        ).format(_PRICING_BATCH_MAX_ROWS))

    price_list = str(price_list or "").strip()
    currency = str(currency or "").strip()
    if price_list and not frappe.db.exists("Price List", price_list):
        frappe.throw(_("Không tìm thấy bảng giá '{0}'. Chọn lại bảng giá rồi thử lại.").format(price_list))
    if currency and not frappe.db.exists("Currency", currency):
        frappe.throw(_("Không tìm thấy loại tiền '{0}'. Chọn lại loại tiền rồi thử lại.").format(currency))
    try:
        company = _resolve_company()
    except Exception:
        company = ""

    outcomes = {}
    results = []
    for idx, spec in enumerate(raw):
        if not isinstance(spec, dict):
            key = str(idx)
            results.append({
                "key": key,
                "error": _("Dữ liệu dòng gửi lên không hợp lệ. Tải lại trang rồi thử lại."),
            })
            continue
        key = str(spec.get("key") if spec.get("key") is not None else idx)
        try:
            parsed = deps["_parse_preview_params"](spec.get("params"))
        except Exception as exc:
            results.append({"key": key, "error": _batch_error_text(
                exc, _("Tham số tính giá không hợp lệ. Tải lại trang rồi thử lại."))})
            continue
        if not isinstance(parsed, dict):
            parsed = {}
        canonical = json.dumps(
            parsed, sort_keys=True, ensure_ascii=False, default=str)
        if canonical in outcomes:
            outcome = outcomes[canonical]
            results.append({
                "key": key,
                "result": outcome.get("result"),
                "error": outcome.get("error", ""),
            })
            continue
        outcome = {}
        try:
            parent = str(parsed.get("parent") or "").strip()
            deps["_require_quotation_permission"](parent, ptype="read")
            assert_editable = deps.get("_assert_parent_editable")
            if assert_editable:
                assert_editable(parent)
            if "al_bom" in parsed:
                deps["_require_doc_read_permission"](
                    "AL BOM", parsed.get("al_bom"),
                    " nên không xem trước được giá của mã BOM này")
            if "al_bom_version" in parsed:
                deps["_require_doc_read_permission"](
                    "AL BOM Version", parsed.get("al_bom_version"),
                    " nên không xem trước được giá của phiên bản BOM này")
            engine_params = dict(parsed)
            engine_params["parent"] = parent
            engine_params["parenttype"] = "Quotation"
            engine_params["name"] = "new-preview-item"
            if price_list:
                engine_params["_price_list"] = price_list
            if currency:
                engine_params["_currency"] = currency
            if company:
                engine_params["_company"] = company
            outcome["result"] = _run_preview_engine(engine_params, deps)
        except Exception as exc:
            try:
                pass_through = isinstance(
                    exc, (frappe.PermissionError, frappe.ValidationError))
            except Exception:
                pass_through = False
            if pass_through:
                outcome["error"] = _batch_error_text(exc)
            else:
                outcome["error"] = _preview_exception_message(
                    exc, "pricing_center: preview_bom_pricing_batch lỗi")
        outcomes[canonical] = outcome
        results.append({
            "key": key,
            "result": outcome.get("result"),
            "error": outcome.get("error", ""),
        })
    return {"results": results}


#: DocType màu chuẩn + endpoint tra cứu Link màu do máy chủ khai (client
#: Pricing Center đọc động, ⛔ viết cứng tên DocType/query trong JS).
COLOR_STANDARD_DOCTYPE = "AL Color Standard"
COLOR_STANDARD_QUERY = "alumglass.api.pricing_center.color_standard_query"


def _color_doctype():
    """DocType đích cho ô Link màu (toàn bộ màu chuẩn, ⛔ lọc đại diện)."""
    return COLOR_STANDARD_DOCTYPE


def _color_options():
    """Toàn bộ màu trong AL Color Standard (⛔ lọc màu đại diện) để ô chọn màu
    hiển thị tên đọc được; người dùng vẫn được nhập màu ngoài danh mục."""
    return _request_cache_get('color_options', "all", lambda: __color_options_build())


def __color_options_build():
    try:
        if not frappe.has_permission("AL Color Standard", "read"):
            return []
        meta = frappe.get_meta("AL Color Standard")
        if hasattr(meta, "has_field") and not meta.has_field("color_name"):
            return []
        rows = frappe.get_all(
            "AL Color Standard",
            fields=["name", "color_name"],
            limit_page_length=1000,
        )
    except Exception:
        return []
    out = []
    for row in rows or []:
        name = str((row or {}).get("name") or "").strip()
        if not name:
            continue
        label = str((row or {}).get("color_name") or "").strip()
        out.append({"value": name, "label": label})
    return out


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
    wanted = [
        "var_name", "var_label", "var_type", "group_label", "usage",
        "is_input", "is_system", "link_doctype",
    ]
    fields = ["name"] + [f for f in wanted if meta.has_field(f)]
    rows = frappe.get_all(
        "AL Variable Library",
        filters={"name": ["in", clean]},
        fields=fields,
        limit_page_length=500,
    )
    config_links = _config_link_doctypes()
    out = {}
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        name = str(row.get("name") or row.get("var_name") or "").strip()
        if not name:
            continue
        entry = {f: row.get(f) for f in fields if f != "name"}
        entry.update(variable_ui_flags(
            row.get("var_name") or name,
            link_doctype=row.get("link_doctype") or "",
            is_system=row.get("is_system") or 0,
            is_input=row.get("is_input"),
            group_label=row.get("group_label") or "",
            config_links=config_links,
            var_label=row.get("var_label") or "",
            var_type=row.get("var_type") or "",
        ))
        out[name] = entry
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
def _load_cost_line_labels(bom_code, bom_version):
    """Nhãn khoản mục chi phí: snapshot version BOM trước, rồi AL Cost Template Item."""
    version_name = bom_version
    if not version_name and bom_code:
        try:
            version_name = frappe.db.get_value("AL BOM", bom_code, "current_version")
        except Exception:
            version_name = ""
    snap = {}
    if version_name:
        try:
            snap_raw = frappe.get_cached_value("AL BOM Version", version_name, "cost_template_snapshot")
            snap = _parse_json_arg_silent(snap_raw, {})
        except Exception:
            snap = {}
    out = _cost_line_labels()
    for item in (snap.get("items") or []) if isinstance(snap, dict) else []:
        if not isinstance(item, dict):
            continue
        code = str(item.get("line_code") or "").strip()
        label = str(item.get("line_label") or "").strip()
        if code and label:
            out[code] = label
    return out


def _parse_json_arg_silent(value, default):
    try:
        return _parse_json_arg(value, default)
    except Exception:
        return default


def _bucket_names():
    return _request_cache_get('bucket_names', "all", lambda: __bucket_names_build())


def __bucket_names_build():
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
    bucket_meta_map = _bucket_meta_by_code()
    if isinstance(ct, dict):
        for key, value in ct.items():
            label = line_labels.get(key) or _xlsx_bucket_label(key, buckets, bucket_meta_map)
            ws3.append([label, _as_number(value) if _as_number(value) is not None else _cell_value(value)])
    # Giá bán chưa VAT / đã VAT lấy theo vai trò dòng trong mẫu tính giá (nếu thiếu trong ct).
    cost_roles = _cost_summary_roles()
    for role, total_key in (("sell_pre_vat", "gia_ban"), ("sell", "gia_vat")):
        code = next(
            (c for c, r in cost_roles.items() if r == role and c in line_labels and c not in ct),
            "",
        )
        if code:
            ws3.append([line_labels[code], totals[total_key]])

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
    if not isinstance(result, dict) or not result:
        result = _parse_json_arg(row.get("result_json"), None, _("Kết quả tính giá"))
    if not isinstance(result, dict) or not result:
        result = _parse_json_obj(row.get("al_bom_result"))
    return result if isinstance(result, dict) and result else None


def _save_quotation_from_rows(quotation=None, customer=None, transaction_date=None,
                              valid_till=None, note="", vat_rate=0, rows=None,
                              payment_terms="", project="", contact_person="",
                              contact_mobile="", contact_email="",
                              customer_address="", price_list="", currency="",
                              prepared_by="", taxes_and_charges="",
                              payment_terms_template=""):
    """Tạo mới hoặc cập nhật Quotation nháp từ các dòng đã tính giá.

    `quotation` rỗng ⇒ tạo Quotation mới. `quotation` có tên ⇒ cập nhật đúng
    phiếu đó (chỉ docstatus 0 — nháp), giữ nguyên `name`, thay toàn bộ dòng và
    tính lại thuế/tổng qua luồng Frappe chuẩn (`doc.save()`).
    """
    qname = str(quotation or "").strip()
    is_update = bool(qname)
    existing = None
    if is_update:
        if not frappe.db.exists("Quotation", qname):
            frappe.throw(_(
                "Không tìm thấy báo giá '{0}'. Có thể báo giá đã bị xoá — tải lại danh sách."
            ).format(qname))
        if not frappe.has_permission("Quotation", "write", doc=qname):
            frappe.throw(
                _("Bạn không có quyền sửa báo giá này. Liên hệ quản trị để được cấp quyền Báo giá."),
                frappe.PermissionError,
            )
        existing = frappe.get_doc("Quotation", qname)
        existing_ds = cint(existing.get("docstatus"))
        if existing_ds == 1:
            frappe.throw(_(
                "Báo giá '{0}' đã submit — không sửa được. Vui lòng tạo báo giá nháp mới."
            ).format(qname))
        if existing_ds != 0:
            frappe.throw(_(
                "Báo giá '{0}' đã huỷ — không sửa được. Vui lòng tạo báo giá nháp mới."
            ).format(qname))
    elif not frappe.has_permission("Quotation", "create"):
        frappe.throw(
            _("Bạn không có quyền tạo báo giá. Liên hệ quản trị để được cấp quyền Báo giá."),
            frappe.PermissionError,
        )

    customer = str(customer or "").strip()
    if not customer:
        frappe.throw(_("Chọn khách hàng trước khi tạo báo giá."))
    if not frappe.db.exists("Customer", customer):
        frappe.throw(_("Chưa tìm thấy khách hàng '{0}'. Chọn lại khách hàng trong danh mục rồi thử lại.").format(customer))

    note = _clean_text(note, 5000, _("Ghi chú báo giá"))
    payment_terms = _clean_text(payment_terms, 5000, _("Điều khoản thanh toán"))
    project = _clean_text(project, 140, _("Công trình"))
    contact_person = _clean_text(contact_person, 140, _("Người liên hệ"))
    contact_mobile = _clean_text(contact_mobile, 50, _("Điện thoại liên hệ"))
    contact_email = _clean_text(contact_email, 140, _("Email liên hệ"))
    customer_address = _clean_text(customer_address, 140, _("Địa chỉ"))
    price_list = _clean_text(price_list, 140, _("Bảng giá"))
    currency = _clean_text(currency, 10, _("Loại tiền"))
    prepared_by = _clean_text(prepared_by, 140, _("Người lập phiếu"))
    if not prepared_by:
        try:
            prepared_by = str(frappe.session.user or "").strip()
        except Exception:
            prepared_by = ""
    taxes_and_charges = _clean_text(taxes_and_charges, 140, _("Mẫu thuế VAT"))
    payment_terms_template = _clean_text(
        payment_terms_template, 140, _("Mẫu điều khoản thanh toán")
    )
    if prepared_by and not frappe.db.exists("User", prepared_by):
        frappe.throw(_(
            "Không tìm thấy người lập phiếu '{0}'. Chọn lại người lập phiếu rồi thử lại."
        ).format(prepared_by))
    if taxes_and_charges:
        tax_tpl = frappe.db.get_value(
            "Sales Taxes and Charges Template", taxes_and_charges,
            ["company", "disabled"], as_dict=True,
        )
        if not tax_tpl:
            frappe.throw(_(
                "Không tìm thấy mẫu thuế VAT '{0}'. Chọn lại mẫu thuế rồi thử lại."
            ).format(taxes_and_charges))
        if cint(tax_tpl.get("disabled")):
            frappe.throw(_(
                "Mẫu thuế VAT '{0}' đang bị tắt. Chọn mẫu khác rồi thử lại."
            ).format(taxes_and_charges))
    if payment_terms_template and not frappe.db.exists(
        "Payment Terms Template", payment_terms_template
    ):
        frappe.throw(_(
            "Không tìm thấy mẫu điều khoản thanh toán '{0}'. Chọn lại rồi thử lại."
        ).format(payment_terms_template))

    rows_list = _parse_json_arg(rows, [], _("Danh sách dòng"))
    if not isinstance(rows_list, list) or not rows_list:
        frappe.throw(_("Chưa có dòng sản phẩm nào trong bảng. Chọn tham số & tính giá để thêm dòng trước khi tạo báo giá."))
    if len(rows_list) > 200:
        frappe.throw(_("Báo giá có quá nhiều dòng (tối đa 200 dòng mỗi lần). Chia thành nhiều báo giá rồi thử lại."))

    # Nạp trước Item / UOM theo lô — ⛔ N+1 theo từng dòng.
    item_meta = frappe.get_meta("Item")
    item_fields = ["name", "item_name", "image"]
    for fname in ("stock_uom", "sales_uom"):
        if item_meta.has_field(fname):
            item_fields.append(fname)
    wanted_items = sorted({
        str(r.get("item_code") or "").strip()
        for r in rows_list
        if isinstance(r, dict) and str(r.get("item_code") or "").strip()
    })
    items_by_code = {}
    items_batch_ok = True
    if wanted_items:
        try:
            for it in frappe.get_all(
                "Item",
                filters={"name": ["in", wanted_items]},
                fields=item_fields,
                limit_page_length=len(wanted_items),
            ):
                items_by_code[it["name"]] = it
        except Exception:
            items_batch_ok = False
    bom_uoms = _bom_uom_map([
        r.get("al_bom") for r in rows_list if isinstance(r, dict)
    ])
    uom_master = _load_uom_master_cached()
    # Gồm cả ĐVT khai trên AL BOM: dòng cũ/payload thiếu uom sẽ đồng bộ về đó.
    wanted_uoms = sorted({
        str(r.get("uom") or "").strip()
        for r in rows_list
        if isinstance(r, dict) and str(r.get("uom") or "").strip()
    } | {
        str(u or "").strip() for u in (bom_uoms or {}).values() if str(u or "").strip()
    } | {DEFAULT_PRODUCT_UOM})
    existing_uoms = set()
    if wanted_uoms:
        try:
            existing_uoms = set(frappe.get_all(
                "UOM",
                filters={"name": ["in", wanted_uoms]},
                pluck="name",
                limit_page_length=len(wanted_uoms),
            ))
        except Exception:
            existing_uoms = set()
    if uom_master:
        existing_uoms.update(uom_master.values())
    var_types = _variable_type_map()
    if DEFAULT_PRODUCT_UOM not in existing_uoms and _ensure_uom_exists(DEFAULT_PRODUCT_UOM):
        existing_uoms.add(DEFAULT_PRODUCT_UOM)

    # Kiểm trạng thái từng dòng TRƯỚC khi tạo phiếu — liệt kê đúng dòng + lối xử lý.
    def _row_tag(idx, r):
        code = str(r.get("item_code") or r.get("product_code") or "").strip()
        name = str(r.get("item_name") or r.get("product_name") or "").strip()
        label = code or name or _("sản phẩm")
        if code and name and name != code:
            label = code + " — " + name
        return _("dòng {0} ({1})").format(idx, label)

    pending_bits = []
    pending_stale_only = True
    for index, row in enumerate(rows_list, 1):
        if not isinstance(row, dict):
            continue
        status_raw = str(row.get("calc_status") or row.get("status") or "").strip().lower()
        mapped_status = {
            "priced": "priced", "đã tính giá": "priced", "da tinh gia": "priced", "success": "priced",
            "unpriced": "unpriced", "chưa tính giá": "unpriced", "chua tinh gia": "unpriced",
            "error": "error", "cần kiểm tra": "error", "can kiem tra": "error", "failed": "error",
        }.get(status_raw, status_raw)
        if row.get("stale"):
            pending_bits.append(_("{0} đã đổi tham số nhưng chưa tính lại").format(_row_tag(index, row)))
            continue
        if mapped_status == "priced":
            continue
        pending_stale_only = False
        reason = _("đang lỗi cần kiểm tra") if mapped_status == "error" else _("chưa tính giá")
        pending_bits.append(_("{0} {1}").format(_row_tag(index, row), reason))
    if pending_bits:
        shown = ", ".join(pending_bits[:8])
        if len(pending_bits) > 8:
            shown += _(" … và {0} dòng khác").format(len(pending_bits) - 8)
        if pending_stale_only:
            frappe.throw(_(
                "Có sản phẩm đã đổi tham số nhưng chưa tính lại giá: {0}. "
                "Mở dòng đó rồi bấm «Tính lại» hoặc «Chọn tham số & tính giá» trước khi tạo báo giá."
            ).format(shown))
        frappe.throw(_(
            "Còn dòng cần kiểm tra trước khi tạo báo giá: {0}. "
            "Mở dòng đó rồi bấm «Tính lại» hoặc «Chọn tham số & tính giá», hoặc «Xoá sản phẩm» nếu không cần."
        ).format(shown))

    report_helpers = None
    try:
        report_helpers = _report_helpers()
        rows_list = report_helpers.enrich_rows_display(rows_list)
    except Exception:
        report_helpers = None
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
        item_info = items_by_code.get(item_code) or {}
        if (not items_batch_ok and not frappe.db.exists("Item", item_code)) or (items_batch_ok and item_code not in items_by_code):
            frappe.throw(_("Dòng {0}: không tìm thấy sản phẩm '{1}'. Kiểm tra lại BOM/sản phẩm rồi áp dụng lại.").format(index, item_code))
        qty = _as_number(row.get("qty"))
        if qty is None or qty <= 0:
            frappe.throw(_("Dòng {0}: số lượng phải lớn hơn 0. Sửa số lượng rồi thử lại.").format(index))
        al_bom = str(row.get("al_bom") or "").strip()
        if not al_bom:
            frappe.throw(_("Dòng {0} chưa chọn BOM. Mở «Chọn tham số & tính giá» chọn BOM rồi áp dụng lại.").format(index))
        al_bom_vars = row.get("al_bom_vars")
        if al_bom_vars in (None, ""):
            # Dòng tải lại từ Pricing Center có thể chỉ giữ object `vars`;
            # ưu tiên `al_bom_vars` nhưng vẫn nhận `vars` để ⛔ mất tham số.
            al_bom_vars = row.get("vars")
        if isinstance(al_bom_vars, (dict, list)):
            al_bom_vars = json.dumps(al_bom_vars, ensure_ascii=False)
        al_bom_vars = str(al_bom_vars or "{}")
        try:
            parsed_vars = json.loads(al_bom_vars)
            if not isinstance(parsed_vars, dict):
                raise ValueError("not dict")
        except Exception:
            frappe.throw(_("Dòng {0}: tham số BOM bị hỏng. Mở lại «Chọn tham số & tính giá» rồi áp dụng lại.").format(index))
        parsed_vars = _clean_numeric_vars(parsed_vars, var_types)
        al_bom_vars = json.dumps(parsed_vars, ensure_ascii=False)
        if len(al_bom_vars) > 512 * 1024:
            frappe.throw(_("Dòng {0}: tham số BOM quá lớn để lưu. Rút gọn biến mở rộng rồi thử lại.").format(index))
        # Sửa tay dòng vật tư: nhận dict hoặc chuỗi JSON (kể cả `al_line_edits`);
        # dữ liệu hỏng/quá lớn bị bỏ an toàn, ⛔ chặn lưu báo giá.
        if row.get("line_edits") not in (None, ""):
            line_edits = _normalize_line_edits(row.get("line_edits"))
        else:
            line_edits = _normalize_line_edits(row.get("al_line_edits"))

        totals = _preview_totals(result)
        unit_price = _as_number(row.get("price_before_vat"))
        if unit_price is None:
            unit_price = totals["gia_ban"]
        if unit_price is None or unit_price < 0:
            frappe.throw(_("Dòng {0}: đơn giá chưa hợp lệ. Bấm «Tính lại giá» rồi thử lại.").format(index))

        item_name = str(row.get("item_name") or row.get("product_name") or "").strip() or item_code
        params_text = _sanitize_params_text(row.get("params_text") or "")
        row_desc = _clean_text(
            row.get("description") or row.get("product_description") or "",
            5000, _("Diễn giải dòng {0}").format(index),
        )
        body_desc = row_desc
        if report_helpers:
            # Lưu đủ diễn giải theo mẫu thực tế (hệ profile, nhôm, màu, PKKK,
            # màu PK, kính, phụ kiện) vào mô tả; thông số tách dòng dưới.
            body_desc = report_helpers.compose_row_description(
                dict(row, description=row_desc, item_name=item_name, params_text=""),
                index - 1,
            )
        desc_parts = []
        if body_desc:
            desc_parts.append("<p>{0}</p>".format(escape_html(body_desc).replace("\n", "<br>")))
        if params_text and params_text.casefold() not in str(body_desc or "").casefold():
            desc_parts.append("<p><strong>Thông số:</strong> {0}</p>".format(
                escape_html(params_text).replace("\n", "<br>")
            ))
        # Mô tả in cho khách chỉ có tên sản phẩm/thông số đọc được; mã phiên
        # bản BOM nội bộ lưu ở al_bom_version/al_bom_vars, ⛔ lộ ra mô tả khách.
        bom_version = str(row.get("al_bom_version") or "").strip()
        description = "".join(desc_parts) or "<p>{0}</p>".format(escape_html(item_name))

        row_uom = _clean_text(row.get("uom") or "", 50, _("Đơn vị tính dòng {0}").format(index))
        bom_uom = str(bom_uoms.get(al_bom) or "").strip() or DEFAULT_PRODUCT_UOM
        row_uom = _resolve_product_uom(
            row_uom, bom_uom=bom_uom, uom_master=uom_master)
        if row_uom and row_uom not in existing_uoms and row_uom == DEFAULT_PRODUCT_UOM:
            if _ensure_uom_exists(row_uom):
                existing_uoms.add(row_uom)
        if row_uom and row_uom in existing_uoms:
            uom = row_uom
        else:
            uom = ""
            fallback_uom = bom_uom
            if fallback_uom in existing_uoms:
                uom = fallback_uom
            if not uom:
                for fname in ("stock_uom", "sales_uom"):
                    value = item_info.get(fname)
                    if value:
                        uom = value
                        break
            if not uom:
                uom = _resolve_item_uom(item_code)
        if not uom:
            frappe.throw(_(
                "Dòng {0}: sản phẩm '{1}' chưa có đơn vị tính. Nhờ quản trị khai Đơn vị tính mặc định "
                "cho sản phẩm rồi tạo lại báo giá."
            ).format(index, item_code))
        image_cleared = bool(
            row.get("image_cleared") or row.get("remove_image") or row.get("clear_image")
        )
        if image_cleared:
            # Người dùng bấm «Xoá ảnh» ở Pricing Center ⇒ lưu ảnh trống đúng ý,
            # ⛔ tự điền lại ảnh Item mặc định.
            row_image = ""
        else:
            raw_image = row.get("item_image") or row.get("image") or item_info.get("image")
            row_image = _safe_image_field(raw_image)
        customer_item_code = _clean_text(
            row.get("customer_product_code") or row.get("customer_item_code") or "",
            140, _("Mã sản phẩm khách hàng dòng {0}").format(index),
        )
        # Mã KH trống ⇒ lưu Mã SP làm Mã KH (nhất quán màn hình/báo cáo/Excel).
        if not customer_item_code:
            customer_item_code = item_code
        prepared.append({
            "item_code": item_code,
            "item_name": item_name,
            "description": description,
            "qty": qty,
            "uom": uom,
            "conversion_factor": 1,
            "rate": unit_price,
            "image": row_image,
            "customer_item_code": customer_item_code,
            "brand": _clean_text(row.get("brand") or "", 140, _("Hãng dòng {0}").format(index)),
            "al_bom": al_bom,
            "al_bom_version": bom_version,
            "al_bom_vars": al_bom_vars,
            "al_bom_result": json.dumps(result, ensure_ascii=False),
            "al_line_edits": json.dumps(line_edits, ensure_ascii=False),
            "al_calc_status": "Success",
            "al_calc_error": "",
            "al_gia_ban": totals["gia_ban"],
            "al_gia_vat": totals["gia_vat"],
        })

    company = ""
    if is_update:
        # Giữ đúng công ty của báo giá cũ để sửa nháp không đổi chủ thể kế toán.
        company = str(existing.get("company") or "").strip()
    if not company:
        company = _resolve_company()
    company_currency = frappe.db.get_value("Company", company, "default_currency") or "VND"
    if price_list:
        selling_price_list = price_list
    else:
        try:
            from alumglass.engine.bom_orchestrator import _default_price_list
            selling_price_list = _default_price_list()
        except Exception:
            selling_price_list = frappe.db.get_single_value("Selling Settings", "selling_price_list") or "Standard Selling"
    if not frappe.db.exists("Price List", selling_price_list):
        if price_list:
            frappe.throw(_(
                "Chưa tìm thấy bảng giá '{0}'. Chọn lại bảng giá trong danh mục rồi thử lại."
            ).format(selling_price_list))
        frappe.throw(_(
            "Chưa tìm thấy bảng giá bán mặc định '{0}'. Nhờ quản trị cấu hình Bảng giá bán mặc định trong Cài đặt bán hàng rồi thử lại."
        ).format(selling_price_list))

    quote_currency = currency or company_currency
    exchange_rate = 1.0
    if quote_currency != company_currency:
        if not frappe.db.exists("Currency", quote_currency):
            frappe.throw(_(
                "Tiền tệ '{0}' không tồn tại trong hệ thống. Chọn lại tiền tệ rồi thử lại."
            ).format(quote_currency))
        # Cần tỷ giá hợp lệ trước khi tạo — báo lỗi tiếng Việt thay vì để
        # ERPNext ném lỗi kỹ thuật lúc validate.
        try:
            from erpnext.setup.utils import get_exchange_rate
            exchange_rate = get_exchange_rate(
                company_currency, quote_currency,
                transaction_date=transaction_date or today(),
            )
        except Exception:
            exchange_rate = None
        if not exchange_rate or flt(exchange_rate) <= 0:
            frappe.throw(_(
                "Chưa có tỷ giá từ {0} sang {1}. Nhờ kế toán khai Tỷ giá tiền tệ rồi thử lại hoặc chọn tiền tệ {0}."
            ).format(company_currency, quote_currency))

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
    if taxes_and_charges:
        vat = _template_tax_rate(taxes_and_charges)
    elif vat < 0 or vat > 100:
        frappe.throw(_("Thuế VAT phải nằm trong khoảng 0 đến 100%. Sửa lại ô VAT rồi thử lại."))

    prepared_field = ""
    try:
        prepared_field = _find_prepared_by_field(frappe.get_meta("Quotation"))
    except Exception:
        prepared_field = ""

    doc = existing if is_update else frappe.new_doc("Quotation")
    doc.quotation_to = "Customer"
    doc.party_name = customer
    doc.company = company
    doc.transaction_date = trans_date
    if valid_date:
        doc.valid_till = valid_date
    elif is_update:
        doc.valid_till = None
    if doc.meta.has_field("order_type"):
        doc.order_type = "Sales"
    doc.selling_price_list = selling_price_list
    doc.ignore_pricing_rule = 1
    if doc.meta.has_field("currency"):
        doc.currency = quote_currency
        doc.conversion_rate = exchange_rate
    if prepared_by and prepared_field and doc.meta.has_field(prepared_field):
        doc.set(prepared_field, prepared_by)
    if payment_terms_template:
        doc.payment_terms_template = payment_terms_template
        template_terms = _payment_terms_template_text(payment_terms_template)
        if template_terms:
            payment_terms = template_terms
    elif is_update and doc.meta.has_field("payment_terms_template"):
        doc.payment_terms_template = None
    if doc.meta.has_field("project"):
        if project:
            if not frappe.db.exists("Project", project):
                frappe.throw(_(
                    "Không tìm thấy công trình '{0}'. Chọn lại công trình trong danh mục hoặc để trống rồi thử lại."
                ).format(project))
            doc.project = project
        elif is_update:
            doc.project = None
    if contact_person and doc.meta.has_field("contact_person"):
        if not frappe.db.exists("Contact", contact_person):
            frappe.throw(_(
                "Không tìm thấy người liên hệ '{0}'. Chọn lại người liên hệ hoặc để trống rồi thử lại."
            ).format(contact_person))
        doc.contact_person = contact_person
        try:
            contact = frappe.db.get_value(
                "Contact", contact_person,
                ["first_name", "last_name", "mobile_no", "phone", "email_id"],
                as_dict=True,
            ) or {}
        except Exception:
            contact = {}
        full_name = " ".join(x for x in (
            str(contact.get("first_name") or "").strip(),
            str(contact.get("last_name") or "").strip(),
        ) if x)
        if full_name and doc.meta.has_field("contact_display"):
            doc.contact_display = full_name
        if doc.meta.has_field("contact_mobile"):
            doc.contact_mobile = contact_mobile or contact.get("mobile_no") or contact.get("phone") or ""
        if doc.meta.has_field("contact_email"):
            doc.contact_email = contact_email or contact.get("email_id") or ""
    else:
        if is_update and doc.meta.has_field("contact_person"):
            doc.contact_person = None
            if doc.meta.has_field("contact_display"):
                doc.contact_display = ""
        if doc.meta.has_field("contact_mobile"):
            if contact_mobile or is_update:
                doc.contact_mobile = contact_mobile or ""
        if doc.meta.has_field("contact_email"):
            if contact_email or is_update:
                doc.contact_email = contact_email or ""
    if doc.meta.has_field("customer_address"):
        if customer_address:
            if not frappe.db.exists("Address", customer_address):
                frappe.throw(_(
                    "Không tìm thấy địa chỉ '{0}'. Chọn lại địa chỉ hoặc để trống rồi thử lại."
                ).format(customer_address))
            doc.customer_address = customer_address
            if doc.meta.has_field("address_display"):
                doc.address_display = _compose_address_display(customer_address) or customer_address
        elif is_update:
            doc.customer_address = None
            if doc.meta.has_field("address_display"):
                doc.address_display = ""
    note_text = str(note or "").strip()
    if doc.meta.has_field("terms"):
        terms_parts = []
        if payment_terms:
            terms_parts.append(
                "<p><strong>{0}</strong><br>{1}</p>".format(
                    escape_html(_("Điều khoản thanh toán")),
                    escape_html(payment_terms).replace("\n", "<br>"),
                )
            )
        if note_text:
            terms_parts.append("<p>{0}</p>".format(escape_html(note_text).replace("\n", "<br>")))
        if terms_parts or is_update:
            doc.terms = "".join(terms_parts)

    item_meta = frappe.get_meta("Quotation Item")
    if is_update:
        doc.set("items", [])
    for item in prepared:
        clean = {k: v for k, v in item.items() if item_meta.has_field(k)}
        doc.append("items", clean)

    if is_update:
        doc.set("taxes", [])

    if taxes_and_charges:
        tpl_doc = frappe.get_doc("Sales Taxes and Charges Template", taxes_and_charges)
        tpl_company = str(tpl_doc.get("company") or "").strip()
        if tpl_company and tpl_company != company:
            frappe.throw(_(
                "Mẫu thuế VAT '{0}' thuộc công ty '{1}', không dùng cho công ty '{2}'. "
                "Chọn mẫu thuế của đúng công ty rồi thử lại."
            ).format(taxes_and_charges, tpl_company, company))
        doc.taxes_and_charges = taxes_and_charges
        if doc.meta.has_field("tax_category") and tpl_doc.get("tax_category"):
            doc.tax_category = tpl_doc.get("tax_category")
        tax_meta = frappe.get_meta("Sales Taxes and Charges")
        for trow in (tpl_doc.get("taxes") or []):
            data = trow.as_dict() if hasattr(trow, "as_dict") else dict(trow)
            clean_tax = {}
            for fieldname in (
                "charge_type", "row_id", "account_head", "cost_center", "description",
                "included_in_print_rate", "rate", "account_currency",
            ):
                if tax_meta.has_field(fieldname) and data.get(fieldname) not in (None, ""):
                    clean_tax[fieldname] = data.get(fieldname)
            if not clean_tax.get("account_head"):
                frappe.throw(_(
                    "Mẫu thuế VAT '{0}' có dòng chưa chọn tài khoản thuế. Nhờ kế toán sửa mẫu thuế rồi thử lại."
                ).format(taxes_and_charges))
            doc.append("taxes", clean_tax)
    else:
        if is_update and doc.meta.has_field("taxes_and_charges"):
            doc.taxes_and_charges = None
        account_head, cost_center = _resolve_tax_account(company)
        if vat > 0:
            if not account_head:
                frappe.throw(_(
                    "Chưa tìm thấy tài khoản thuế GTGT của công ty {0}. Nhờ quản trị cấu hình mẫu thuế bán hàng mặc định, "
                    "hoặc chọn mẫu thuế VAT phù hợp rồi thử lại."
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
        if is_update:
            doc.save()
        else:
            doc.insert()
    except frappe.PermissionError:
        raise
    except frappe.ValidationError:
        # Lỗi nghiệp vụ Frappe đã có câu tiếng Việt kèm lý do (thiếu trường,
        # sai liên kết…) — giữ nguyên thay vì nuốt bằng câu chung.
        raise
    except Exception:
        frappe.log_error(
            message=frappe.get_traceback(),
            title=("pricing_center: cập nhật báo giá" if is_update
                   else "pricing_center: tạo báo giá"))
        if is_update:
            frappe.throw(_(
                "Chưa cập nhật được báo giá do dữ liệu chưa hợp lệ hoặc thiếu cấu hình kế toán. "
                "Kiểm tra lại khách hàng, công ty, bảng giá và thuế VAT rồi thử lại; nếu vẫn lỗi, báo quản trị."
            ))
        frappe.throw(_(
            "Chưa tạo được báo giá do dữ liệu chưa hợp lệ hoặc thiếu cấu hình kế toán. "
            "Kiểm tra lại khách hàng, công ty, bảng giá và thuế VAT rồi thử lại; nếu vẫn lỗi, báo quản trị."
        ))

    if (not is_update and prepared_by and not prepared_field
            and prepared_by != frappe.session.user):
        # Quotation chưa có field «Người lập phiếu» và người lập khác người
        # tạo: ghi chú nhật ký + owner để tải lại vẫn biết người lập.
        try:
            doc.add_comment(
                "Comment",
                text=_("Người lập phiếu: {0} ({1})").format(
                    _user_display(prepared_by), prepared_by
                ),
            )
        except Exception:
            pass
        try:
            frappe.db.set_value(
                "Quotation", doc.name, "owner", prepared_by, update_modified=False
            )
            doc.owner = prepared_by
        except Exception:
            pass

    message = (
        _("Đã cập nhật báo giá nháp {0}.").format(doc.name) if is_update
        else _("Đã tạo báo giá nháp {0}.").format(doc.name)
    )
    return {
        "quotation": doc.name,
        "updated": bool(is_update),
        "message": message,
        "prepared_by": prepared_by,
        "prepared_by_field": prepared_field,
        "taxes_and_charges": taxes_and_charges,
        "payment_terms_template": payment_terms_template,
    }


@frappe.whitelist()
def create_quotation_from_rows(customer=None, transaction_date=None, valid_till=None,
                               note="", vat_rate=0, rows=None, payment_terms="",
                               project="", contact_person="", contact_mobile="",
                               contact_email="", customer_address="", price_list="",
                               currency="", prepared_by="", taxes_and_charges="",
                               payment_terms_template=""):
    """Tạo Quotation nháp (docstatus 0) từ các dòng đã tính giá của Pricing Center.

    Quyền: cần `create` trên Quotation; `doc.insert()` chạy đầy đủ validate của
    ERPNext + `preview_guard` (dòng lệch tham số được tính lại server-side).
    Các trường thông tin báo giá là TUỲ CHỌN — gọi kiểu cũ chỉ với tham số lõi
    vẫn chạy như trước.
    """
    return _save_quotation_from_rows(
        None,
        customer=customer,
        transaction_date=transaction_date,
        valid_till=valid_till,
        note=note,
        vat_rate=vat_rate,
        rows=rows,
        payment_terms=payment_terms,
        project=project,
        contact_person=contact_person,
        contact_mobile=contact_mobile,
        contact_email=contact_email,
        customer_address=customer_address,
        price_list=price_list,
        currency=currency,
        prepared_by=prepared_by,
        taxes_and_charges=taxes_and_charges,
        payment_terms_template=payment_terms_template,
    )


@frappe.whitelist()
def update_quotation_from_rows(quotation=None, customer=None, transaction_date=None,
                               valid_till=None, note="", vat_rate=0, rows=None,
                               payment_terms="", project="", contact_person="",
                               contact_mobile="", contact_email="",
                               customer_address="", price_list="", currency="",
                               prepared_by="", taxes_and_charges="",
                               payment_terms_template=""):
    """Cập nhật lại chính Quotation NHÁP đã tải từ Pricing Center.

    Chặn khi báo giá đã submit/huỷ hoặc người dùng không có quyền `write`.
    Thay toàn bộ dòng hàng bằng dữ liệu mới, giữ nguyên tên phiếu, không tạo
    phiếu trùng; không tự submit.
    """
    qname = str(quotation or "").strip()
    if not qname:
        frappe.throw(_("Chưa chọn báo giá cần cập nhật."))
    return _save_quotation_from_rows(
        qname,
        customer=customer,
        transaction_date=transaction_date,
        valid_till=valid_till,
        note=note,
        vat_rate=vat_rate,
        rows=rows,
        payment_terms=payment_terms,
        project=project,
        contact_person=contact_person,
        contact_mobile=contact_mobile,
        contact_email=contact_email,
        customer_address=customer_address,
        price_list=price_list,
        currency=currency,
        prepared_by=prepared_by,
        taxes_and_charges=taxes_and_charges,
        payment_terms_template=payment_terms_template,
    )


# ══════════════════════════════════════════════════════════════════════════
# Truy vấn Link + tra cứu liên quan (2026-12-19)
# ══════════════════════════════════════════════════════════════════════════
_sanitize_search_inputs = getattr(
    frappe, "validate_and_sanitize_search_inputs", lambda fn: fn)


def _meta_has_field(doctype, fieldname):
    try:
        meta = frappe.get_meta(doctype)
        return bool(hasattr(meta, "has_field") and meta.has_field(fieldname))
    except Exception:
        return False


@frappe.whitelist()
@_sanitize_search_inputs
def glass_master_query(doctype, txt, searchfield, start, page_len, filters,
                       as_dict=False):
    """Server-side query cho ô Link «Mã kính thực tế» (AL Glass Master chuẩn).

    Tìm theo mã kính chuẩn/glass_code/tên kính; trả `(name, tên đọc được)` để
    control Link hiển thị tên kính, ⛔ phơi mã thô. Dùng chung cho Pricing
    Center và dialog Quotation (DEV1 gọi lại qua endpoint này).
    """
    _require_read("AL Glass Master")
    txt = str(txt or "").strip().lower()
    fields = ["name", "glass_name", "glass_code"]
    try:
        rows = frappe.get_all(
            "AL Glass Master",
            fields=fields,
            order_by="glass_name asc, name asc",
            limit_page_length=200,
        ) or []
    except Exception:
        try:
            rows = frappe.get_all(
                "AL Glass Master", fields=["name", "glass_name"],
                order_by="name asc", limit_page_length=200,
            ) or []
        except Exception:
            rows = []
    filtered = []
    seen = set()
    for row in rows:
        name = str(row.get("name") or row.get("glass_code") or "").strip()
        if not name or name in seen:
            continue
        label = str(row.get("glass_name") or row.get("glass_code")
                    or name).strip()
        code = str(row.get("glass_code") or name).strip()
        haystack = " ".join([name, label, code]).lower()
        if txt and txt not in haystack:
            continue
        seen.add(name)
        filtered.append((name, label))
    try:
        start_n = max(0, int(start or 0))
    except (TypeError, ValueError):
        start_n = 0
    try:
        page_n = max(1, int(page_len or 20))
    except (TypeError, ValueError):
        page_n = 20
    page = filtered[start_n:start_n + page_n]
    if as_dict:
        return [{"name": n, "label": l} for n, l in page]
    return page


@frappe.whitelist()
@_sanitize_search_inputs
def color_standard_query(doctype, txt, searchfield, start, page_len, filters,
                         as_dict=False):
    """Server-side query cho ô Link màu (toàn bộ AL Color Standard).

    Trả `(mã màu, tên màu)` để control Link hiện tên đọc được; ⛔ lọc màu đại
    diện, ⛔ dựng danh sách cứng phía JS. Tìm theo mã hoặc tên màu.
    """
    _require_read(COLOR_STANDARD_DOCTYPE)
    txt = str(txt or "").strip().lower()
    fields = ["name", "color_name"]
    if _meta_has_field(COLOR_STANDARD_DOCTYPE, "color_code"):
        fields.append("color_code")
    try:
        rows = frappe.get_all(
            COLOR_STANDARD_DOCTYPE,
            fields=fields,
            order_by="color_name asc, name asc",
            limit_page_length=2000,
        ) or []
    except Exception:
        try:
            rows = frappe.get_all(
                COLOR_STANDARD_DOCTYPE,
                fields=["name", "color_name"],
                order_by="name asc",
                limit_page_length=2000,
            ) or []
        except Exception:
            rows = []
    filtered = []
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            continue
        name = str(row.get("name") or row.get("color_code") or "").strip()
        if not name or name in seen:
            continue
        label = str(row.get("color_name") or row.get("color_code") or name).strip()
        code = str(row.get("color_code") or name).strip()
        haystack = " ".join([name, label, code]).lower()
        if txt and txt not in haystack:
            continue
        seen.add(name)
        filtered.append((name, label))
    try:
        start_n = max(0, int(start or 0))
    except (TypeError, ValueError):
        start_n = 0
    try:
        page_n = max(1, int(page_len or 20))
    except (TypeError, ValueError):
        page_n = 20
    page = filtered[start_n:start_n + page_n]
    if as_dict:
        return [{"name": n, "label": l} for n, l in page]
    return page


@frappe.whitelist()
@_sanitize_search_inputs
def accessory_set_query(doctype, txt, searchfield, start, page_len, filters,
                        as_dict=False):
    """Server-side query cho ô Link «Bộ phụ kiện», lọc theo hãng phụ kiện.

    Contract giống `erpnext.controllers.queries.item_query`. `filters.brand`
    (Link Brand) lọc đúng `AL Accessory Set.brand`; bỏ trống ⇒ mọi bộ đang
    dùng. Trả tuple `(name, tên bộ)` để control hiện tên người-đọc-được.
    """
    _require_read("AL Accessory Set")
    txt = str(txt or "").strip().lower()
    brand = ""
    if isinstance(filters, dict):
        brand = str(filters.get("brand") or "").strip()
    fields = ["name", "set_code", "set_name"]
    query_filters = {}
    has_brand = _meta_has_field("AL Accessory Set", "brand")
    if has_brand:
        fields.append("brand")
    if _meta_has_field("AL Accessory Set", "is_active"):
        query_filters["is_active"] = 1
    if brand and has_brand:
        query_filters["brand"] = brand
    try:
        rows = frappe.get_all(
            "AL Accessory Set",
            filters=query_filters,
            fields=fields,
            order_by="set_name asc, name asc",
            limit_page_length=200,
        ) or []
    except Exception:
        rows = []
    filtered = []
    for row in rows:
        name = str(row.get("name") or "").strip()
        label = str(row.get("set_name") or row.get("set_code") or name).strip()
        if not name:
            continue
        if txt and txt not in name.lower() and txt not in label.lower():
            continue
        filtered.append((name, label))
    try:
        start_n = max(0, int(start or 0))
    except (TypeError, ValueError):
        start_n = 0
    try:
        page_n = max(1, int(page_len or 20))
    except (TypeError, ValueError):
        page_n = 20
    page = filtered[start_n:start_n + page_n]
    if as_dict:
        return [{"name": n, "label": l} for n, l in page]
    return page


@frappe.whitelist()
def get_link_display_names(doctype, names=None):
    """Tra tên người-đọc-được cho các giá trị Link (ô biến Link, kính…).

    Chỉ đọc đúng DocType được hỏi sau khi kiểm quyền `read`; trả
    `{docname: tên hiển thị}` — mã không tra được bỏ khỏi kết quả để client
    tự rơi về giá trị gốc, ⛔ bịa tên.
    """
    dt = str(doctype or "").strip()
    if not dt:
        return {}
    try:
        if hasattr(frappe.db, "exists") and not frappe.db.exists("DocType", dt):
            return {}
    except Exception:
        pass
    _require_read(dt)
    parsed = _parse_json_arg(names, [], _("Danh sách bản ghi"))
    if isinstance(parsed, str):
        parsed = [parsed]
    if not isinstance(parsed, list):
        return {}
    clean = []
    seen = set()
    for name in parsed:
        value = str(name or "").strip()
        if value and value not in seen:
            seen.add(value)
            clean.append(value)
        if len(clean) >= 200:
            break
    if not clean:
        return {}
    return _link_display_map(dt, clean)


@frappe.whitelist()
def get_product_item_info(item_code, current_bom=""):
    """Thông tin Item + BOM gắn sản phẩm khi người dùng đổi «Mã SP».

    Trả thông tin để màn hình đồng bộ tên/ảnh/ĐVT/cấu hình liên quan mà vẫn
    giữ các phần người dùng đã sửa (Mã KH, diễn giải, tham số…). Sản phẩm
    gắn nhiều BOM mà không trùng BOM hiện tại ⇒ không tự đoán, trả `bom=""`
    kèm danh sách để người dùng chọn lại.
    """
    code = str(item_code or "").strip()
    if not code:
        frappe.throw(_("Chưa chọn mã sản phẩm. Chọn lại sản phẩm rồi thử lại."))
    _require_read("Item")
    _require_doc_read("Item", code, "xem thông tin sản phẩm này")
    item_fields = ["name", "item_name", "image", "stock_uom", "brand", "description"]
    try:
        item_meta = frappe.get_meta("Item")
        has_field = getattr(item_meta, "has_field", None)
        item_fields = [f for f in item_fields
                       if f == "name" or (callable(has_field) and has_field(f))]
    except Exception:
        pass
    try:
        rows = frappe.get_all(
            "Item", filters={"name": code}, fields=item_fields,
            limit_page_length=1) or []
    except Exception:
        rows = []
    if not rows:
        frappe.throw(_("Không tìm thấy sản phẩm '{0}'. Chọn lại mã sản phẩm rồi thử lại.").format(code))
    item = rows[0]
    description = _strip_html_text(item.get("description") or "")

    info = {
        "item_code": code,
        "item_name": str(item.get("item_name") or "").strip(),
        "item_image": _safe_image_field(item.get("image") or ""),
        "uom": DEFAULT_PRODUCT_UOM,
        "brand": str(item.get("brand") or "").strip(),
        "description": description,
        "bom": "",
        "bom_code": "",
        "bom_name": "",
        "current_version": "",
        "version_name": "",
        "product_type": "",
        "product_type_name": "",
        "profile_system": "",
        "profile_system_name": "",
        "accessory_set": "",
        "accessory_set_name": "",
        "accessory_brand": "",
        "boms": [],
    }

    _require_read("AL BOM")
    bom_fields = ["name", "bom_code", "bom_name", "representative_item",
                  "current_version", "product_type", "brand", "profile_system",
                  "default_accessory_set", "uom"]
    try:
        bom_meta = frappe.get_meta("AL BOM")
        has_field = getattr(bom_meta, "has_field", None)
        bom_fields = [f for f in bom_fields
                      if f == "name" or (callable(has_field) and has_field(f))]
    except Exception:
        pass
    bom_filters = {"representative_item": code}
    if _meta_has_field("AL BOM", "is_active"):
        bom_filters["is_active"] = 1
    try:
        boms = frappe.get_all(
            "AL BOM", filters=bom_filters, fields=bom_fields,
            order_by="bom_code asc, name asc", limit_page_length=50) or []
    except Exception:
        boms = []
    info["boms"] = [
        {"name": b.get("name"), "bom_code": b.get("bom_code") or b.get("name") or "",
         "bom_name": b.get("bom_name") or ""}
        for b in boms
    ]
    chosen = None
    current_bom = str(current_bom or "").strip()
    if current_bom:
        chosen = next((b for b in boms if b.get("name") == current_bom), None)
    if chosen is None and len(boms) == 1:
        chosen = boms[0]
    if chosen is not None:
        info["bom"] = chosen.get("name") or ""
        info["bom_code"] = chosen.get("bom_code") or chosen.get("name") or ""
        info["bom_name"] = chosen.get("bom_name") or ""
        info["current_version"] = chosen.get("current_version") or ""
        version = str(info["current_version"] or "").strip()
        if version:
            try:
                info["version_name"] = str(
                    frappe.db.get_value("AL BOM Version", version, "version_name") or ""
                ).strip()
            except Exception:
                info["version_name"] = ""
        pt_ref = str(chosen.get("product_type") or "").strip()
        info["product_type"] = pt_ref
        if pt_ref:
            try:
                info["product_type_name"] = str(
                    frappe.db.get_value("AL Product Type", pt_ref, "type_name") or ""
                ).strip()
            except Exception:
                info["product_type_name"] = ""
        ps_ref = str(chosen.get("profile_system") or "").strip()
        if ps_ref:
            try:
                info["profile_system_name"] = str(
                    frappe.db.get_value("AL Profile System", ps_ref, "system_name") or ""
                ).strip()
            except Exception:
                info["profile_system_name"] = ""
            info["profile_system"] = info["profile_system_name"] or ps_ref
        acc_uom = ""
        acc_ref = str(chosen.get("default_accessory_set") or "").strip()
        if acc_ref:
            try:
                acc = frappe.db.get_value(
                    "AL Accessory Set", acc_ref,
                    ["set_name", "brand", "uom"], as_dict=True) or {}
            except Exception:
                try:
                    acc = frappe.db.get_value(
                        "AL Accessory Set", acc_ref, ["set_name"], as_dict=True) or {}
                except Exception:
                    acc = {}
            info["accessory_set"] = str(acc.get("set_name") or acc_ref).strip()
            info["accessory_set_name"] = info["accessory_set"]
            info["accessory_brand"] = str(acc.get("brand") or "").strip()
            acc_uom = str(acc.get("uom") or "").strip()
        info["uom"] = _resolve_product_uom(
            bom_uom=chosen.get("uom"), accessory_uom=acc_uom)
        if not info["brand"]:
            info["brand"] = str(chosen.get("brand") or "").strip()
    return info
