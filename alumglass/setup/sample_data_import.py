"""Nạp lại master data mẫu AlumGlass từ 2 tệp markdown (idempotent).

Nguồn sự thật:
  · ``mau_data.md``        — Brand/Item Group/UOM, AL Profile System,
                             Item nhôm + phụ kiện Draho, Item Price, AL Rule
                             nẹp kính, AL Slug Library, AL Accessory Set.
  · ``mau_bo_phu_kien.md`` — 59 bộ phụ kiện theo hãng, biến lựa chọn, bộ biến.

Nguyên tắc:
  · Chỉ ghi vào field CÓ THẬT của DocType hiện có; cột mẫu không có field
    tương ứng thì bỏ qua (xem ``FIELD_MAPPING_NOTES``), ⛔ thêm field mới.
  · Upsert theo mã (set_code / item_code / slug / rule_code / var_name):
    chưa có thì tạo, có rồi thì cập nhật nếu lệch, khớp rồi thì bỏ qua
    ⇒ chạy lại migrate/bench execute không nhân đôi, không đổi ngày sửa oan.
  · ⛔ Không bịa giá cho dữ liệu khách: Item Price từ 2 tệp chỉ tạo từ cột
    giá có thật (90 mã Draho trong mau_data + 13 mã có cột "Đơn giá" ở mục
    2.1 của tệp bộ phụ kiện). Riêng 10 kính đại diện `KINH-01`…`KINH-10` là
    dữ liệu mẫu bổ sung của Owner 2026-12-19 (`sample_products.py`) — chỉ là
    Item mã đại diện; ⛔ kèm `AL Glass Master`/`Item Price` cùng mã và để
    trống `Item.al_glass_master` (Owner 2026-12-21).
  · Ngày hiệu lực Item Price lấy từ cột ``valid_from`` nếu có; bỏ trống thì
    không ép ngày.
"""

import frappe

from alumglass.setup import sample_data_parser as parser
from alumglass.setup import sample_products

PRICE_LIST = "Standard Selling"
CURRENCY = "VND"

#: Nhãn/nhóm nền cần có để dữ liệu mẫu nối đúng vào hệ thống.
BASE_BRANDS = ("XINGFA", "DONGA", "DRAHO", "CMECH", "KINLONG")

#: (item_group_name, parent_item_group, is_group) — thứ tự cha trước con.
BASE_ITEM_GROUPS = (
    ("NHOM_PROFILE", "All Item Groups", 1),
    ("NHOM_XINGFA", "NHOM_PROFILE", 0),
    ("NHOM_DONGA", "NHOM_PROFILE", 0),
    ("NHOM_ALUMIL", "NHOM_PROFILE", 0),
    ("KINH", "All Item Groups", 0),
    ("VTP", "All Item Groups", 0),
    ("ACCESSORY", "All Item Groups", 0),
    # SAN_PHAM là nhóm LÁ (is_group=0) vì Item sản phẩm thuộc TRỰC TIẾP nhóm
    # này; ERPNext lọc Item Group theo `is_group=0` nên để is_group=1 sẽ
    # không chọn được SAN_PHAM trên form Item.
    ("SAN_PHAM", "All Item Groups", 0),
)

BASE_UOMS = ("Kg", "m", "m2", "Nos", "Set", "Bộ")
BASE_PRODUCT_TYPES = {
    "DOOR": "Cửa đi",
    "WINDOW": "Cửa sổ",
    "RAILING": "Lan can",
}

#: Danh mục vật liệu tối thiểu cho slug/Item mẫu (nếu site chưa có).
BASE_MATERIAL_CATEGORIES = (
    ("NHOM", "Nhôm", "LENGTH_TO_WEIGHT", "VL_NHOM", 1, 1, 0, 0, 1, 1),
    ("PK", "Phụ kiện", "COUNT", "VL_PK", 1, 0, 0, 0, 0, 0),
)

#: Biến nền cho bộ biến mới (khớp cách đặt của seed hiện có).
BASE_VARIABLE_SPECS = {
    "W_mm": {
        "var_label": "Chiều rộng (mm)", "var_type": "Float",
        "default_value": "2400", "group_label": "Thông số nhập",
        "usage": "Người dùng nhập", "is_required": 1,
    },
    "H_mm": {
        "var_label": "Chiều cao (mm)", "var_type": "Float",
        "default_value": "2600", "group_label": "Thông số nhập",
        "usage": "Người dùng nhập", "is_required": 1,
    },
    "n_panel": {
        "var_label": "Số cánh", "var_type": "Int",
        "default_value": "2", "group_label": "Thông số nhập",
        "usage": "Người dùng nhập", "is_required": 1,
    },
    # Bốn biến kích thước của CDMQ-4C — có trong Thư viện biến để dialog
    # Tham số BOM nhập được các tham số mà BOM-CDMQ-4C dùng trong công thức.
    "TransomHeightTop": {
        "var_label": "Cao ô kính trên (mm)", "var_type": "Float",
        "default_value": "600", "group_label": "Thông số nhập",
        "usage": "Người dùng nhập", "is_required": 0,
    },
    "TransomHeightBottom": {
        "var_label": "Cao ô kính dưới (mm)", "var_type": "Float",
        "default_value": "400", "group_label": "Thông số nhập",
        "usage": "Người dùng nhập", "is_required": 0,
    },
    "SideLiteWidth": {
        "var_label": "Rộng vách kính (mm)", "var_type": "Float",
        "default_value": "800", "group_label": "Thông số nhập",
        "usage": "Người dùng nhập", "is_required": 0,
    },
    "SideLiteHeight": {
        "var_label": "Cao vách kính (mm)", "var_type": "Float",
        "default_value": "2800", "group_label": "Thông số nhập",
        "usage": "Người dùng nhập", "is_required": 0,
    },
}

#: Biến theo dòng cho AL Rule nẹp kính (mục 6.2) — thường đã có từ danh mục
#: biến; chỉ tạo bù nếu site chưa chạy patch danh mục.
ROW_GLASS_VARIABLE = {
    "var_name": "total_thick_mm",
    "var_label": "Độ dày kính",
    "var_type": "Float",
    "group_label": "Row Literals",
    "usage": "Từng dòng",
    "source_doctype": "AL Glass Master",
    "source_field": "total_thick_mm",
    "sort_order": 65,
}

#: Ghi chú mapping cột mẫu → field DocType (dùng trong báo cáo / tài liệu).
FIELD_MAPPING_NOTES = {
    "mau_data.items": {
        "columns": ("item_code", "item_name", "item_group", "brand",
                    "stock_uom", "weight_per_unit", "is_stock_item",
                    "description"),
        "doctype": "Item",
        "skipped": (),
    },
    "mau_data.item_prices": {
        "columns": ("item_code", "price_list", "price_list_rate", "currency",
                    "valid_from", "buying", "selling"),
        "doctype": "Item Price",
        "skipped": (),
    },
    "mau_data.rules": {
        "columns": ("rule_code", "from_value", "to_value", "result_item"),
        "doctype": "AL Rule",
        "skipped": ("Nguồn (cột ghi chú mô tả khoảng độ dày, không phải field)",),
    },
    "mau_data.quote_accessory_rows": {
        "columns": ("slug", "item_code", "qty", "selection_group",
                    "selection_value", "unit_price"),
        "doctype": "AL Accessory Item",
        "skipped": ("# (số thứ tự)", "Tên (không có field item_name trên dòng)",
                    "Đơn giá/Thành tiền chỉ dùng kiểm tổng — Đơn giá đã map "
                    "vào unit_price, Thành tiền bỏ"),
    },
    "mau_bo_phu_kien.accessory_rows": {
        "columns": ("slug", "item_code", "qty", "selection_group",
                    "selection_value"),
        "doctype": "AL Accessory Item",
        "skipped": ("# (số thứ tự)", "Tên vật tư (sheet Phu Kien) — không có "
                    "field item_name trên dòng phụ kiện; tên dùng để tạo Item"),
    },
    "mau_bo_phu_kien.accessory_sets": {
        "columns": ("set_code", "set_name", "product_type", "variable_set",
                    "brand"),
        "doctype": "AL Accessory Set",
        "skipped": (),
    },
    "mau_bo_phu_kien.selection_variables": {
        "columns": ("var_name", "var_label", "var_type", "select_options"),
        "doctype": "AL Variable Library",
        "skipped": (),
    },
}


def _norm(value):
    """Chuẩn hoá để so sánh giá trị cũ/mới (tránh ghi lại khi không đổi)."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return round(float(value), 6)
    return str(value).strip()


def _same(a, b):
    if isinstance(b, (int, float)) or isinstance(a, (int, float)):
        try:
            return abs(float(a or 0) - float(b or 0)) < 1e-6
        except (TypeError, ValueError):
            return _norm(a) == _norm(b)
    return _norm(a) == _norm(b)


def _insert(values):
    doc = frappe.get_doc(values)
    doc.flags.ignore_permissions = True
    doc.insert(ignore_permissions=True)
    return doc


def _log_stats(title, stats):
    frappe.logger("alumglass.sample_data_import").info(
        "%s: %s", title, stats)
    print("  · %s: %s" % (title, stats))


# ═══════════════════════════════════════════════════════════════════
# 1. Dữ liệu nền
# ═══════════════════════════════════════════════════════════════════
def ensure_brands(md, bo):
    created = []
    brands = list(BASE_BRANDS) + list(md.get("brands") or [])
    brands += [spec["brand"] for spec in (bo.get("items") or [])
               if spec.get("brand")]
    brands += [spec.get("brand") for spec in (bo.get("sets") or [])
               if spec.get("brand")]
    brands += [spec.get("brand") for spec in (md.get("accessory_sets") or [])
               if spec.get("brand")]
    for brand in dict.fromkeys(brands):
        if not brand or frappe.db.exists("Brand", brand):
            continue
        _insert({"doctype": "Brand", "brand": brand})
        created.append(brand)
    return created


def ensure_item_groups(md):
    """Tạo lại các Item Group nền + nhóm mẫu sau khi dọn sạch."""
    created = []
    groups = list(BASE_ITEM_GROUPS)
    for name in (md.get("item_groups") or []):
        if name in {row[0] for row in groups}:
            continue
        parent = (md.get("item_group_parent") or {}).get(name,
                                                          "NHOM_PROFILE")
        groups.append((name, parent or "NHOM_PROFILE", 0))
    for name, parent, is_group in groups:
        if frappe.db.exists("Item Group", name):
            # SAN_PHAM từng tạo với is_group=1; sửa về nhóm lá để Item
            # sản phẩm thuộc trực tiếp được.
            if name == "SAN_PHAM":
                current = frappe.db.get_value("Item Group", name, "is_group")
                if int(current or 0) != int(is_group):
                    frappe.db.set_value(
                        "Item Group", name, "is_group", int(is_group),
                        update_modified=False)
            continue
        _insert({
            "doctype": "Item Group",
            "item_group_name": name,
            "parent_item_group": parent or "All Item Groups",
            "is_group": int(is_group),
        })
        created.append(name)
    return created


def ensure_uoms(md):
    created = []
    for uom in dict.fromkeys(list(BASE_UOMS) + list(md.get("uoms") or [])):
        if not uom or frappe.db.exists("UOM", uom):
            continue
        _insert({"doctype": "UOM", "uom_name": uom})
        created.append(uom)
    return created


def ensure_product_types(md, bo):
    created = []
    wanted = set(BASE_PRODUCT_TYPES)
    wanted.update(spec["product_type"] for spec in (md.get("accessory_sets") or []))
    wanted.update(spec["product_type"] for spec in (bo.get("sets") or []))
    for code in sorted(code for code in wanted if code):
        if frappe.db.exists("AL Product Type", code):
            continue
        _insert({
            "doctype": "AL Product Type",
            "type_code": code,
            "type_name": BASE_PRODUCT_TYPES.get(code, code),
        })
        created.append(code)
    return created


def ensure_material_categories():
    """Bảo đảm có `NHOM`/`PK` cho slug/Item mẫu; thiếu phụ thuộc thì bỏ qua."""
    created = []
    for (code, name, calc, bucket, ri, rpbi, rgm, rctx, hw, hd) in (
            BASE_MATERIAL_CATEGORIES):
        if frappe.db.exists("AL Material Category", code):
            continue
        if not frappe.db.exists("AL Quantity Calc Method", calc):
            continue
        if bucket and not frappe.db.exists("AL Cost Bucket", bucket):
            continue
        _insert({
            "doctype": "AL Material Category",
            "category_code": code,
            "category_name": name,
            "default_calc_pattern": calc,
            "default_cost_bucket": bucket,
            "requires_item_code": ri,
            "requires_price_base_item": rpbi,
            "requires_glass_master": rgm,
            "requires_ctx_inject_prefix": rctx,
            "has_weight": hw,
            "has_dimensions": hd,
        })
        created.append(code)
    return created


# ═══════════════════════════════════════════════════════════════════
# 2. Biến + bộ biến
# ═══════════════════════════════════════════════════════════════════
def _option_values_of(var_doc):
    rows = list(var_doc.get("select_option_rows") or [])
    values = []
    for row in rows:
        value = (row.get("option_value") or "").strip()
        if value and value not in values:
            values.append(value)
    if not values:
        for line in str(var_doc.get("select_options") or "").splitlines():
            value = line.strip()
            if value and value not in values:
                values.append(value)
    return values


def ensure_variables(bo):
    """Tạo/cập nhật biến lựa chọn + biến nền cần cho bộ biến."""
    stats = {"created": [], "updated": []}

    def _ensure_basic(var_name, spec):
        if frappe.db.exists("AL Variable Library", var_name):
            return
        spec = dict(spec)
        spec.pop("is_required", None)
        spec.update({"doctype": "AL Variable Library",
                     "var_name": var_name, "is_system": 0, "is_active": 1})
        if spec.get("usage") == "Người dùng nhập":
            spec["is_input"] = 1
        _insert(spec)
        stats["created"].append(var_name)

    for var_name, spec in BASE_VARIABLE_SPECS.items():
        _ensure_basic(var_name, spec)
    _ensure_basic(ROW_GLASS_VARIABLE["var_name"], ROW_GLASS_VARIABLE)

    for var_name, spec in (bo.get("selection_variables") or {}).items():
        desired_options = list(spec.get("select_options_list") or [])
        if frappe.db.exists("AL Variable Library", var_name):
            doc = frappe.get_doc("AL Variable Library", var_name)
            current_options = _option_values_of(doc)
            merged = list(current_options)
            for option in desired_options:
                if option not in merged:
                    merged.append(option)
            changed = False
            if doc.var_label != spec["var_label"]:
                doc.var_label = spec["var_label"]
                changed = True
            if doc.var_type != "Select":
                doc.var_type = "Select"
                changed = True
            if not (doc.group_label or "").strip():
                doc.group_label = "Phụ kiện"
                changed = True
            if doc.usage != "Người dùng nhập":
                doc.usage = "Người dùng nhập"
                changed = True
            if doc.is_system:
                doc.is_system = 0
                changed = True
            if merged != current_options:
                doc.set("select_option_rows", [])
                for position, option in enumerate(merged, start=1):
                    doc.append("select_option_rows", {
                        "option_value": option,
                        "sort_order": position * 10,
                    })
                doc.select_options = "\n".join(merged)
                changed = True
            if changed:
                doc.flags.ignore_permissions = True
                doc.save(ignore_permissions=True)
                stats["updated"].append(var_name)
        else:
            doc = frappe.get_doc({
                "doctype": "AL Variable Library",
                "var_name": var_name,
                "var_label": spec["var_label"],
                "var_type": "Select",
                "group_label": "Phụ kiện",
                "usage": "Người dùng nhập",
                "is_input": 1,
                "is_system": 0,
                "is_active": 1,
                "default_value": "",
                "description": "Lựa chọn phụ kiện — người báo giá chọn khi tính giá.",
            })
            for position, option in enumerate(desired_options, start=1):
                doc.append("select_option_rows", {
                    "option_value": option,
                    "sort_order": position * 10,
                })
            doc.select_options = "\n".join(desired_options)
            doc.flags.ignore_permissions = True
            doc.insert(ignore_permissions=True)
            stats["created"].append(var_name)
    return stats


def _variable_row_spec(var_name, bo_vars):
    if var_name in BASE_VARIABLE_SPECS:
        spec = BASE_VARIABLE_SPECS[var_name]
        return {"var_label": spec["var_label"],
                "var_type": spec["var_type"],
                "select_options": "",
                "default_value": spec["default_value"],
                "is_required": spec["is_required"]}
    spec = (bo_vars.get(var_name) or {})
    return {
        "var_label": spec.get("var_label", var_name),
        "var_type": "Select",
        "select_options": spec.get("select_options", ""),
        "default_value": "",
        "is_required": 1,
    }


def ensure_variable_sets(bo):
    """Tạo/cập nhật các `AL Variable Set` theo bảng từng sản phẩm."""
    stats = {"created": [], "updated": []}
    bo_vars = bo.get("selection_variables") or {}
    for meta in (bo.get("variable_sets") or []):
        code = meta["set_code"]
        variable_names = ["W_mm", "H_mm", "n_panel"]
        for name in meta.get("selection_variables") or []:
            if name not in variable_names:
                variable_names.append(name)
        if frappe.db.exists("AL Variable Set", code):
            doc = frappe.get_doc("AL Variable Set", code)
            changed = False
            if not (doc.product_type or "").strip() and meta.get("product_type"):
                doc.product_type = meta["product_type"]
                changed = True
            if not (doc.set_name or "").strip():
                doc.set_name = meta["set_name"]
                changed = True
            existing = {row.variable for row in (doc.items or [])}
            next_sort = max(
                [int(row.sort_order or 0) for row in (doc.items or [])] or [0])
            added = []
            for name in variable_names:
                if not name or name in existing:
                    continue
                if not frappe.db.exists("AL Variable Library", name):
                    continue
                next_sort += 10
                row_spec = _variable_row_spec(name, bo_vars)
                doc.append("items", {
                    "variable": name,
                    "var_label": row_spec["var_label"],
                    "var_type": row_spec["var_type"],
                    "select_options": row_spec["select_options"],
                    "default_value": row_spec["default_value"],
                    "sort_order": next_sort,
                    "is_required": row_spec["is_required"],
                })
                added.append(name)
                changed = True
            if changed:
                doc.flags.ignore_permissions = True
                doc.save(ignore_permissions=True)
                stats["updated"].append(code)
        else:
            doc = frappe.get_doc({
                "doctype": "AL Variable Set",
                "set_code": code,
                "set_name": meta["set_name"],
                "product_type": meta.get("product_type") or None,
                "is_active": 1,
            })
            sort_order = 0
            for name in variable_names:
                if not name or not frappe.db.exists("AL Variable Library", name):
                    continue
                if any(row.variable == name for row in doc.items):
                    continue
                sort_order += 10
                row_spec = _variable_row_spec(name, bo_vars)
                doc.append("items", {
                    "variable": name,
                    "var_label": row_spec["var_label"],
                    "var_type": row_spec["var_type"],
                    "select_options": row_spec["select_options"],
                    "default_value": row_spec["default_value"],
                    "sort_order": sort_order,
                    "is_required": row_spec["is_required"],
                })
            doc.flags.ignore_permissions = True
            doc.insert(ignore_permissions=True)
            stats["created"].append(code)
    return stats


# ═══════════════════════════════════════════════════════════════════
# 3. Hệ nhôm + Slug
# ═══════════════════════════════════════════════════════════════════
def ensure_profile_systems(md):
    stats = {"created": [], "updated": []}
    for spec in (md.get("profile_systems") or []):
        code = spec["system_code"]
        if frappe.db.exists("AL Profile System", code):
            current = frappe.db.get_value(
                "AL Profile System", code,
                ["system_name", "brand"], as_dict=True) or {}
            diff = {}
            for field in ("system_name", "brand"):
                if _norm(current.get(field)) != _norm(spec.get(field)):
                    diff[field] = spec.get(field)
            if diff:
                frappe.db.set_value("AL Profile System", code, diff,
                                    update_modified=False)
                stats["updated"].append(code)
        else:
            _insert({
                "doctype": "AL Profile System",
                "system_code": code,
                "system_name": spec["system_name"],
                "brand": spec["brand"],
                "is_active": 1,
            })
            stats["created"].append(code)
    return stats


def ensure_slugs(md, bo):
    """Tạo/cập nhật AL Slug Library; nhãn slug khai tường minh trong
    ``mau_data.md`` (mục 7.3) thắng nhãn suy từ tên vật tư của tệp bộ."""
    stats = {"created": [], "updated": []}
    merged = {}
    order = []
    for entry in (bo.get("slugs") or []):
        if entry["slug"] not in merged:
            merged[entry["slug"]] = dict(entry)
            order.append(entry["slug"])
    for entry in (md.get("slugs") or []):
        if entry["slug"] not in merged:
            order.append(entry["slug"])
        merged[entry["slug"]] = dict(entry)
    for slug in order:
        entry = merged[slug]
        category = entry.get("category") or "PK"
        label = entry.get("label") or slug
        if frappe.db.exists("AL Slug Library", slug):
            current = frappe.db.get_value(
                "AL Slug Library", slug, ["label", "category"],
                as_dict=True) or {}
            diff = {}
            if _norm(current.get("label")) != _norm(label):
                diff["label"] = label
            if _norm(current.get("category")) != _norm(category):
                diff["category"] = category
            if diff:
                frappe.db.set_value("AL Slug Library", slug, diff,
                                    update_modified=False)
                stats["updated"].append(slug)
        else:
            _insert({
                "doctype": "AL Slug Library",
                "slug": slug,
                "label": label,
                "category": category,
            })
            stats["created"].append(slug)
    return stats


# ═══════════════════════════════════════════════════════════════════
# 4. Item + Item Price
# ═══════════════════════════════════════════════════════════════════
_GROUP_TO_MATERIAL_CATEGORY = {
    "NHOM_XINGFA": "NHOM",
    "NHOM_DONGA": "NHOM",
    "NHOM_ALUMIL": "NHOM",
    "ACCESSORY": "PK",
}


def ensure_items(md, bo):
    stats = {"created": [], "updated": []}
    item_meta = frappe.get_meta("Item")
    has_al_category = item_meta.has_field("al_material_category")
    merged = {}
    for spec in (md.get("items") or []):
        merged[spec["item_code"]] = dict(spec)
    for spec in (bo.get("items") or []):
        if spec["item_code"] in merged:
            continue
        merged[spec["item_code"]] = {
            "item_code": spec["item_code"],
            "item_name": spec["item_name"] or spec["item_code"],
            "item_group": "ACCESSORY",
            "brand": spec["brand"],
            "stock_uom": "Nos",
            "weight_per_unit": 0.0,
            "is_stock_item": 1,
            "description": "Nguồn: mau_bo_phu_kien.md; hãng: %s; mã gốc %s"
                           % (spec["brand"], spec["item_code"]),
        }
    for code, spec in merged.items():
        values = {
            "item_name": spec["item_name"],
            "item_group": spec["item_group"],
            "brand": spec["brand"] or None,
            "stock_uom": spec["stock_uom"],
            "weight_per_unit": float(spec.get("weight_per_unit") or 0),
            "is_stock_item": int(spec.get("is_stock_item") or 0),
            "description": spec.get("description") or "",
        }
        if has_al_category:
            category = _GROUP_TO_MATERIAL_CATEGORY.get(spec["item_group"])
            if category and frappe.db.exists("AL Material Category", category):
                values["al_material_category"] = category
        if frappe.db.exists("Item", code):
            current = frappe.db.get_value(
                "Item", code, list(values.keys()), as_dict=True) or {}
            diff = {field: value for field, value in values.items()
                    if not _same(current.get(field), value)}
            if diff:
                frappe.db.set_value("Item", code, diff, update_modified=False)
                stats["updated"].append(code)
        else:
            doc_values = {"doctype": "Item", "item_code": code}
            doc_values.update(values)
            _insert(doc_values)
            stats["created"].append(code)
    return stats


def ensure_item_prices(md, bo):
    stats = {"created": [], "updated": []}
    merged = {}
    for spec in list(md.get("item_prices") or []) + list(
            bo.get("item_prices") or []):
        key = (spec["item_code"], spec.get("price_list") or PRICE_LIST)
        if key in merged:
            continue
        merged[key] = spec
    for (item_code, price_list), spec in merged.items():
        if not frappe.db.exists("Item", item_code):
            continue
        values = {
            "price_list_rate": float(spec.get("price_list_rate") or 0),
            "currency": spec.get("currency") or CURRENCY,
            "buying": int(spec.get("buying") or 0),
            "selling": int(spec.get("selling") or 1),
        }
        valid_from = (spec.get("valid_from") or "").strip()
        if valid_from:
            values["valid_from"] = valid_from
        existing = frappe.get_all(
            "Item Price",
            filters={"item_code": item_code, "price_list": price_list},
            fields=["name", "price_list_rate", "currency", "valid_from",
                    "buying", "selling"],
            limit=1,
        )
        if existing:
            current = existing[0]
            diff = {field: value for field, value in values.items()
                    if not _same(current.get(field), value)}
            if diff:
                frappe.db.set_value("Item Price", current["name"], diff,
                                    update_modified=False)
                stats["updated"].append(item_code)
        else:
            doc_values = {
                "doctype": "Item Price",
                "item_code": item_code,
                "price_list": price_list,
            }
            doc_values.update(values)
            _insert(doc_values)
            stats["created"].append(item_code)
    return stats


# ═══════════════════════════════════════════════════════════════════
# 5. AL Rule nẹp kính
# ═══════════════════════════════════════════════════════════════════
def _row_field(row, key, default=""):
    if isinstance(row, dict):
        return row.get(key, default)
    return getattr(row, key, default)


def _threshold_signature(rows):
    result = []
    for row in rows or []:
        result.append((
            _norm(_row_field(row, "from_value", 0)),
            _norm(_row_field(row, "to_value", 0)),
            _norm(_row_field(row, "result_item", "")),
        ))
    return result


def ensure_rules(md):
    stats = {"created": [], "updated": []}
    for spec in (md.get("rules") or []):
        code = spec["rule_code"]
        header = {
            "rule_name": spec["rule_name"],
            "rule_type": spec["rule_type"],
            "result_type": spec["result_type"],
            "input_variable": spec.get("input_variable") or None,
            "input_scope": spec.get("input_scope") or "ROW",
            "input_label": spec.get("input_label") or "",
            "input_unit": spec.get("input_unit") or "",
            "is_active": 1,
        }
        desired_rows = _threshold_signature(spec.get("rows") or [])
        if frappe.db.exists("AL Rule", code):
            doc = frappe.get_doc("AL Rule", code)
            changed = False
            for field, value in header.items():
                if not _same(doc.get(field), value):
                    doc.set(field, value)
                    changed = True
            if _threshold_signature(doc.get("threshold_rows")) != desired_rows:
                doc.set("threshold_rows", [])
                for row in (spec.get("rows") or []):
                    doc.append("threshold_rows", {
                        "from_value": row["from_value"],
                        "to_value": row["to_value"],
                        "result_item": row["result_item"],
                    })
                changed = True
            if changed:
                doc.flags.ignore_permissions = True
                doc.save(ignore_permissions=True)
                stats["updated"].append(code)
        else:
            doc = frappe.get_doc({"doctype": "AL Rule", "rule_code": code})
            for field, value in header.items():
                doc.set(field, value)
            for row in (spec.get("rows") or []):
                doc.append("threshold_rows", {
                    "from_value": row["from_value"],
                    "to_value": row["to_value"],
                    "result_item": row["result_item"],
                })
            doc.flags.ignore_permissions = True
            doc.insert(ignore_permissions=True)
            stats["created"].append(code)
    return stats


# ═══════════════════════════════════════════════════════════════════
# 6. AL Accessory Set
# ═══════════════════════════════════════════════════════════════════
def _accessory_row_signature(rows):
    signature = []
    for row in rows or []:
        signature.append((
            _norm(_row_field(row, "slug", "")),
            _norm(_row_field(row, "item_code", "")),
            _norm(_row_field(row, "qty", 0)),
            _norm(_row_field(row, "selection_group", "")),
            _norm(_row_field(row, "selection_value", "")),
            _norm(int(_row_field(row, "is_required", 0) or 0)),
            _norm(_row_field(row, "unit_price", 0)),
            _norm(_row_field(row, "uom", "")),
        ))
    return signature


def _accessory_row_uom(row, stock_uoms, calc_units=None, uom_master=None):
    from alumglass.setup.product_uom import normalize_uom, resolve_line_uom
    explicit = normalize_uom(row.get("uom"), uom_master)
    if explicit:
        return explicit
    code = str(row.get("item_code") or "").strip()
    pattern = str(row.get("calc_pattern") or "").strip()
    return resolve_line_uom(
        "", code, pattern, default="Nos",
        item_uom=(stock_uoms or {}).get(code, ""),
        pattern_uom=(calc_units or {}).get(pattern, "") if pattern else "",
        uom_master=uom_master,
    )


def _fetch_uom_field(doctype, names, field):
    wanted = sorted({str(n or "").strip() for n in (names or [])} - {""})
    if not wanted:
        return {}
    try:
        rows = frappe.get_all(
            doctype, filters={"name": ["in", wanted]},
            fields=["name", field], limit_page_length=len(wanted)) or []
    except Exception:
        return {}
    return {
        r.get("name"): str(r.get(field) or "").strip()
        for r in rows if isinstance(r, dict) and r.get("name")
    }


def ensure_accessory_sets(md, bo):
    stats = {"created": [], "updated": []}
    has_category = frappe.db.exists("AL Material Category", "PK")
    merged = {}
    for spec in list(md.get("accessory_sets") or []) + list(
            bo.get("sets") or []):
        merged.setdefault(spec["set_code"], spec)
    codes = set()
    patterns = set()
    for spec in merged.values():
        for row in (spec.get("rows") or []):
            code = str(row.get("item_code") or "").strip()
            if code:
                codes.add(code)
            pattern = str(row.get("calc_pattern") or "").strip()
            if pattern:
                patterns.add(pattern)
    stock_uoms = _fetch_uom_field("Item", codes, "stock_uom")
    calc_units = _fetch_uom_field(
        "AL Quantity Calc Method", patterns, "output_unit")
    from alumglass.setup.product_uom import load_uom_master
    uom_master = load_uom_master()
    for set_code, spec in merged.items():
        header = {
            "set_name": spec["set_name"],
            "product_type": spec.get("product_type") or None,
            "variable_set": spec.get("variable_set") or None,
            "brand": spec.get("brand") or None,
            "is_active": 1,
        }
        if has_category:
            header["category"] = "PK"
        desired_rows = _accessory_row_signature(spec.get("rows") or [])
        if frappe.db.exists("AL Accessory Set", set_code):
            doc = frappe.get_doc("AL Accessory Set", set_code)
            changed = False
            for field, value in header.items():
                if not _same(doc.get(field), value):
                    doc.set(field, value)
                    changed = True
            if not str(doc.get("uom") or "").strip():
                doc.set("uom", "Bộ")
                changed = True
            if _accessory_row_signature(doc.get("items")) != desired_rows:
                doc.set("items", [])
                for row in (spec.get("rows") or []):
                    values = {
                        "slug": row["slug"],
                        "item_code": row["item_code"],
                        "qty": float(row.get("qty") or 0),
                        "selection_group": row.get("selection_group") or "",
                        "selection_value": row.get("selection_value") or "",
                        "is_required": int(row.get("is_required") or 0),
                        "uom": _accessory_row_uom(
                            row, stock_uoms, calc_units, uom_master),
                    }
                    if row.get("unit_price") is not None:
                        values["unit_price"] = float(row["unit_price"])
                    doc.append("items", values)
                changed = True
            if changed:
                doc.flags.ignore_permissions = True
                doc.save(ignore_permissions=True)
                stats["updated"].append(set_code)
        else:
            doc = frappe.get_doc({
                "doctype": "AL Accessory Set",
                "set_code": set_code,
            })
            for field, value in header.items():
                doc.set(field, value)
            doc.set("uom", "Bộ")
            for row in (spec.get("rows") or []):
                values = {
                    "slug": row["slug"],
                    "item_code": row["item_code"],
                    "qty": float(row.get("qty") or 0),
                    "selection_group": row.get("selection_group") or "",
                    "selection_value": row.get("selection_value") or "",
                    "is_required": int(row.get("is_required") or 0),
                    "uom": _accessory_row_uom(
                        row, stock_uoms, calc_units, uom_master),
                }
                if row.get("unit_price") is not None:
                    values["unit_price"] = float(row["unit_price"])
                doc.append("items", values)
            doc.flags.ignore_permissions = True
            doc.insert(ignore_permissions=True)
            stats["created"].append(set_code)
    return stats


def ensure_accessory_set_brands(md=None, bo=None):
    """Gán hãng phụ kiện cho các bộ phụ kiện mẫu đã có (idempotent).

    Dùng cho patch chạy sau khi thêm field `AL Accessory Set.brand`: chỉ
    điền khi ô đang trống — ⛔ ghi đè hãng người dùng đã tự sửa. Trả thống
    kê `{created_brands, updated, skipped}` để patch log.
    """
    if md is None or bo is None:
        parsed = parser.parse_all()
        md = md if md is not None else parsed["mau_data"]
        bo = bo if bo is not None else parsed["bo_phu_kien"]
    brands_created = ensure_brands(md, bo)
    stats = {"created_brands": brands_created, "updated": [], "skipped": []}
    try:
        if not frappe.get_meta("AL Accessory Set").has_field("brand"):
            return stats
    except Exception:
        pass
    merged = {}
    for spec in list(md.get("accessory_sets") or []) + list(
            bo.get("sets") or []):
        merged.setdefault(spec["set_code"], spec)
    for set_code, spec in merged.items():
        brand = spec.get("brand") or None
        if not brand or not frappe.db.exists("AL Accessory Set", set_code):
            continue
        current = frappe.db.get_value("AL Accessory Set", set_code, "brand")
        if current:
            stats["skipped"].append(set_code)
            continue
        frappe.db.set_value("AL Accessory Set", set_code, "brand", brand,
                            update_modified=False)
        stats["updated"].append(set_code)
    return stats


# ═══════════════════════════════════════════════════════════════════
# 7. Điểm vào
# ═══════════════════════════════════════════════════════════════════
#: Thứ tự các bước (phụ thuộc: Item Group/Brand/UOM → biến → bộ biến →
#: slug → hệ nhôm → Item → Item Price → Rule → Accessory Set → bổ sung).
IMPORT_STEPS = (
    "brands", "item_groups", "uoms", "product_types", "material_categories",
    "variables", "variable_sets", "profile_systems", "slugs", "items",
    "item_prices", "rules", "accessory_sets", "sample_products",
)


def import_sample_data(commit=False, mau_data_path=None, bo_path=None):
    """Chạy toàn bộ nạp dữ liệu mẫu (idempotent)."""
    parsed = parser.parse_all(mau_data_path, bo_path)
    md = parsed["mau_data"]
    bo = parsed["bo_phu_kien"]

    stats = {}
    stats["brands"] = ensure_brands(md, bo)
    stats["item_groups"] = ensure_item_groups(md)
    stats["uoms"] = ensure_uoms(md)
    stats["product_types"] = ensure_product_types(md, bo)
    stats["material_categories"] = ensure_material_categories()
    stats["variables"] = ensure_variables(bo)
    stats["variable_sets"] = ensure_variable_sets(bo)
    stats["profile_systems"] = ensure_profile_systems(md)
    stats["slugs"] = ensure_slugs(md, bo)
    stats["items"] = ensure_items(md, bo)
    stats["item_prices"] = ensure_item_prices(md, bo)
    stats["rules"] = ensure_rules(md)
    stats["accessory_sets"] = ensure_accessory_sets(md, bo)
    stats["sample_products"] = sample_products.ensure_all()

    _log_stats("Nạp dữ liệu mẫu", {
        key: value for key, value in stats.items()
        if isinstance(value, dict)
    })
    if commit:
        frappe.db.commit()
    return stats
