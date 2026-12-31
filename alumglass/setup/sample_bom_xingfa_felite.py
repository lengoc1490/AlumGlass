"""Tạo bộ mẫu BOM hệ Xingfa từ ``bom-xingfa-felite.md`` (idempotent).

Dữ liệu đọc từ bản đóng gói ``sample_bom_xingfa_felite_data.json`` (sinh lại
bằng ``sample_bom_xingfa_parser.dump_data()``) gồm 30 BOM, 23 bộ phụ kiện,
30 bộ biến, 2 quy tắc nẹp kính và các mã Item mẫu còn thiếu.

Nguyên tắc:
  · Mã Item dùng đúng như tài liệu. Mã chưa có trong master data mẫu được
    tạo Item tối thiểu (nhóm/hãng/ĐVT) để BOM không treo Link; ⛔ bịa giá.
  · BOM nằm trong danh sách mẫu được cập nhật theo tài liệu; phiên bản mẫu
    hiện tại đã xuất bản nhưng snapshot bị dọn trống mã vật tư (patch dọn
    master data) hoặc lệch BOM thì tạo phiên bản kế tiếp (v1.1, …) và gán
    làm phiên bản hiện tại, giữ nguyên bản đã xuất bản cũ.
  · Chạy lại lần 2 không tạo trùng, không đổi gì ⇒ trả về ``skipped``.
"""

import json

import frappe

from alumglass.setup import product_uom
from alumglass.setup import sample_bom_example as base
from alumglass.setup import sample_bom_xingfa_parser as parser
from alumglass.setup import sample_products

COST_TEMPLATE = base.COST_TEMPLATE
VERSION_NAME = "v1.0"
PRODUCT_UOM = product_uom.DEFAULT_PRODUCT_UOM

PRODUCT_TYPE_SPECS = {
    "FIXED": "Vách kính cố định",
    "LOUVER": "Louver",
    "CURTAIN_WALL": "Vách dựng",
}
PROFILE_SYSTEM_SPECS = {
    "XF93": "Xingfa hệ 93 cửa lùa",
    "XF55-LUA": "Xingfa hệ 55 cửa lùa",
}
BRAND_LABELS = {"DRAHO": "Draho", "CMECH": "Cmech", "XINGFA": "Xingfa"}

#: Biến mới cần cho các BOM Xingfa (ngoài 2 biến lựa chọn đã có).
EXTRA_VARIABLE_SPECS = {
    "so_do_ngang": {
        "var_label": "Số đố ngang", "var_type": "Int",
        "default_value": "0",
    },
    "so_do_doc": {
        "var_label": "Số đố đứng", "var_type": "Int",
        "default_value": "0",
    },
    "buoc_lam": {
        "var_label": "Bước lam (mm)", "var_type": "Float",
        "default_value": "50",
    },
    "nguong_cua": {
        "var_label": "Có ngưỡng cửa", "var_type": "Select",
        "select_options": "Yes\nNo", "default_value": "No",
    },
}

#: Biến theo dòng của quy tắc nẹp (đã có từ dữ liệu mẫu; chỉ tạo bù).
ROW_LITERAL_TOTAL_THICK = {
    "var_name": "total_thick_mm", "var_label": "Độ dày kính",
    "var_type": "Float", "group_label": "Row Literals",
    "usage": "Từng dòng", "source_doctype": "AL Glass Master",
    "source_field": "total_thick_mm", "sort_order": 65,
}

REQUIRED_GROUPS = (
    ("NHOM_PROFILE", "All Item Groups", 1),
    ("NHOM_XINGFA", "NHOM_PROFILE", 0),
    ("KINH", "All Item Groups", 0),
    ("VTP", "All Item Groups", 0),
    ("ACCESSORY", "All Item Groups", 0),
    ("SAN_PHAM", "All Item Groups", 0),
)


def _load():
    return parser.load_data()


def _norm(value):
    if value is None:
        return ""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return round(float(value), 6)
    return str(value).strip()


def _row_value(row, key, default=""):
    if isinstance(row, dict):
        value = row.get(key, default)
    else:
        value = getattr(row, key, default)
    return default if value is None else value


def _item_has_field(fieldname):
    try:
        return bool(frappe.get_meta("Item").has_field(fieldname))
    except Exception:
        return False


def _ensure_group(name, parent, is_group):
    if base._exists("Item Group", name):
        return
    base._insert({
        "doctype": "Item Group",
        "item_group_name": name,
        "parent_item_group": parent,
        "is_group": int(is_group),
    })


def _ensure_brand(name):
    if base._exists("Brand", name):
        return
    base._insert({"doctype": "Brand", "brand": name})


def _ensure_uom(name):
    if base._exists("UOM", name):
        return
    base._insert({"doctype": "UOM", "uom_name": name})


def _ensure_base(stats):
    base._ensure_calc_methods(stats)
    base._ensure_cost_buckets(stats)
    base._ensure_material_categories(stats)
    base._ensure_item_groups_uoms_brands(stats)
    base._ensure_cost_template(stats)
    for name, parent, is_group in REQUIRED_GROUPS:
        _ensure_group(name, parent, is_group)
    for name in ("XINGFA", "DRAHO", "CMECH"):
        _ensure_brand(name)
    for name in ("Bộ", "Kg", "m", "m2", "Nos"):
        _ensure_uom(name)
    for code, label in PRODUCT_TYPE_SPECS.items():
        if base._exists("AL Product Type", code):
            continue
        base._insert({
            "doctype": "AL Product Type",
            "type_code": code,
            "type_name": label,
        })
        base._mark(stats, "created", "AL Product Type:%s" % code)
    for code, label in PROFILE_SYSTEM_SPECS.items():
        if base._exists("AL Profile System", code):
            continue
        base._insert({
            "doctype": "AL Profile System",
            "system_code": code,
            "system_name": label,
            "brand": "XINGFA",
            "is_active": 1,
        })
        base._mark(stats, "created", "AL Profile System:%s" % code)


def _options_of(doc):
    rows = doc.get("select_option_rows") or []
    values = [_norm(row.get("option_value")) for row in rows]
    values = [value for value in values if value]
    if values:
        return values
    return [_norm(line) for line in str(doc.get("select_options") or "")
            .splitlines() if _norm(line)]


def _ensure_variables(data, stats):
    wanted = {}
    for bom in data["boms"]:
        for var in bom["variables"]:
            name = var["var_name"]
            entry = wanted.setdefault(name, {
                "var_label": var["var_label"],
                "var_type": var["var_type"],
                "options": [],
                "default_value": var["default_value"],
            })
            for option in str(var.get("select_options") or "").splitlines():
                option = _norm(option)
                if option and option not in entry["options"]:
                    entry["options"].append(option)
    for name, spec in EXTRA_VARIABLE_SPECS.items():
        entry = wanted.setdefault(name, {
            "var_label": spec["var_label"],
            "var_type": spec["var_type"],
            "options": [], "default_value": spec["default_value"],
        })
        for option in str(spec.get("select_options") or "").splitlines():
            option = _norm(option)
            if option and option not in entry["options"]:
                entry["options"].append(option)

    if not base._exists("AL Variable Library", "total_thick_mm"):
        values = dict(ROW_LITERAL_TOTAL_THICK)
        values.update({"doctype": "AL Variable Library", "is_active": 1,
                       "is_system": 0, "is_input": 0})
        base._insert(values)
        base._mark(stats, "created", "AL Variable Library:total_thick_mm")

    for name, spec in wanted.items():
        options = spec["options"]
        is_select = spec["var_type"] == "Select"
        extra = EXTRA_VARIABLE_SPECS.get(name) or {}
        default_value = extra.get("default_value", spec["default_value"])
        group = "Phụ kiện" if name in ("loai_khoa", "loai_ban_le") \
            else "Thông số nhập"
        if not base._exists("AL Variable Library", name):
            values = {
                "doctype": "AL Variable Library",
                "var_name": name,
                "var_label": spec["var_label"],
                "var_type": spec["var_type"],
                "group_label": group,
                "default_value": "" if is_select else default_value,
                "is_system": 0,
                "is_input": 1,
                "is_active": 1,
                "usage": "Người dùng nhập",
                "description": "Biến mẫu BOM hệ Xingfa (bom-xingfa-felite.md).",
            }
            if is_select:
                values["select_options"] = "\n".join(options)
            doc = frappe.get_doc(values)
            if is_select:
                for position, option in enumerate(options, start=1):
                    doc.append("select_option_rows", {
                        "option_value": option,
                        "sort_order": position * 10,
                    })
            doc.flags.ignore_permissions = True
            doc.insert(ignore_permissions=True)
            base._mark(stats, "created", "AL Variable Library:%s" % name)
            continue
        if not is_select:
            continue
        doc = frappe.get_doc("AL Variable Library", name)
        current = _options_of(doc)
        merged = list(current)
        for option in options:
            if option not in merged:
                merged.append(option)
        if merged != current:
            doc.set("select_option_rows", [])
            for position, option in enumerate(merged, start=1):
                doc.append("select_option_rows", {
                    "option_value": option,
                    "sort_order": position * 10,
                })
            doc.select_options = "\n".join(merged)
            doc.flags.ignore_permissions = True
            doc.save(ignore_permissions=True)
            base._mark(stats, "updated", "AL Variable Library:%s" % name)


def _ensure_rules(data, stats):
    for spec in data.get("rules") or []:
        code = spec["rule_code"]
        rows = spec.get("rows") or []
        if base._exists("AL Rule", code):
            doc = frappe.get_doc("AL Rule", code)
            current = [
                (_norm(r.get("from_value")), _norm(r.get("to_value")),
                 _norm(r.get("result_item")))
                for r in (doc.get("threshold_rows") or [])
            ]
            desired = [
                (_norm(r["from_value"]), _norm(r["to_value"]),
                 _norm(r["result_item"]))
                for r in rows
            ]
            if current == desired:
                continue
            doc.set("threshold_rows", [])
            for row in rows:
                doc.append("threshold_rows", {
                    "from_value": row["from_value"],
                    "to_value": row["to_value"],
                    "result_item": row["result_item"],
                })
            doc.flags.ignore_permissions = True
            doc.save(ignore_permissions=True)
            base._mark(stats, "updated", "AL Rule:%s" % code)
            continue
        doc = frappe.get_doc({
            "doctype": "AL Rule",
            "rule_code": code,
            "rule_name": spec["rule_name"],
            "rule_type": spec["rule_type"],
            "result_type": spec["result_type"],
            "input_variable": spec.get("input_variable") or None,
            "input_scope": spec.get("input_scope") or "ROW",
            "input_label": spec.get("input_label") or "",
            "input_unit": spec.get("input_unit") or "",
            "is_active": 1,
        })
        for row in rows:
            doc.append("threshold_rows", {
                "from_value": row["from_value"],
                "to_value": row["to_value"],
                "result_item": row["result_item"],
            })
        doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)
        base._mark(stats, "created", "AL Rule:%s" % code)


def _ensure_slugs(data, stats):
    entries = {}
    for bom in data["boms"]:
        for row in bom["rows"]:
            if row["slug"] not in entries:
                entries[row["slug"]] = (
                    row["line_name"] or row["slug"], row["category"] or "PK")
    for acc in data["accessory_sets"]:
        for row in acc["rows"]:
            slug = row["slug"]
            if slug in entries:
                continue
            label = _norm(row.get("item_name"))
            if not label or label.startswith("#"):
                label = slug.replace("_", " ").strip().capitalize()
            entries[slug] = (label, "PK")
    for slug, (label, category) in entries.items():
        if base._exists("AL Slug Library", slug):
            continue
        base._insert({
            "doctype": "AL Slug Library",
            "slug": slug,
            "label": label or slug,
            "category": category,
            "is_active": 1,
        })
        base._mark(stats, "created", "AL Slug Library:%s" % slug)


def _item_names(data):
    names = {}
    categories = {}
    for bom in data["boms"]:
        for row in bom["rows"]:
            code = row.get("item_code") or row.get("item_rule") or ""
            if row["item_selection_mode"] == "Fixed" and row["item_code"]:
                names.setdefault(row["item_code"], row["line_name"])
                categories.setdefault(row["item_code"], row["category"])
    for acc in data["accessory_sets"]:
        for row in acc["rows"]:
            code = row["item_code"]
            if code not in names:
                label = _norm(row.get("item_name"))
                names[code] = label if label and not label.startswith("#") \
                    else code
                categories[code] = "PK"
    for rule in data.get("rules") or []:
        for row in rule.get("rows") or []:
            code = row.get("result_item")
            if code:
                names.setdefault(code, "Nẹp kính Xingfa")
                categories.setdefault(code, "NHOM")
    return names, categories


def _ensure_items(data, stats):
    sample_products.ensure_glass_representative_items()
    has_category = _item_has_field("al_material_category")
    names, categories = _item_names(data)

    # 30 Item sản phẩm đại diện cho 30 BOM.
    for bom in data["boms"]:
        code = bom["representative_item"]
        if base._exists("Item", code):
            continue
        base._insert({
            "doctype": "Item",
            "item_code": code,
            "item_name": bom["bom_name"],
            "item_group": "SAN_PHAM",
            "stock_uom": PRODUCT_UOM,
            "weight_per_unit": 0.0,
            "is_stock_item": 0,
            "description": (
                "Sản phẩm hoàn chỉnh cho BOM mẫu %s — hệ Xingfa "
                "(bom-xingfa-felite.md)." % bom["bom_code"]),
        })
        base._mark(stats, "created", "Item:%s" % code)

    acc_brand = {}
    for acc in data["accessory_sets"]:
        for row in acc["rows"]:
            acc_brand.setdefault(row["item_code"], acc.get("brand") or "DRAHO")

    for code, name in sorted(names.items()):
        if base._exists("Item", code):
            continue
        category = categories.get(code) or "VTP"
        if category == "NHOM":
            values = {
                "item_group": "NHOM_XINGFA",
                "brand": "XINGFA",
                "stock_uom": "Kg",
                "is_stock_item": 1,
                "material_category": "NHOM",
                "description": (
                    "Mã Xingfa bổ sung từ bom-xingfa-felite.md (chưa có "
                    "trong mau_data.md) — cần cập nhật tỷ trọng kg/m và "
                    "bảng giá."),
            }
        elif category == "PK":
            values = {
                "item_group": "ACCESSORY",
                "brand": acc_brand.get(code) or "DRAHO",
                "stock_uom": "Nos",
                "is_stock_item": 1,
                "material_category": "PK",
                "description": (
                    "Phụ kiện bổ sung từ bom-xingfa-felite.md (chưa có "
                    "trong dữ liệu phụ kiện mẫu)."),
            }
        else:
            values = {
                "item_group": "VTP",
                "brand": None,
                "stock_uom": "Nos",
                "is_stock_item": 1,
                "material_category": "VTP",
                "description": (
                    "Vật tư phụ bổ sung từ bom-xingfa-felite.md."),
            }
        payload = {
            "doctype": "Item",
            "item_code": code,
            "item_name": name or code,
            "item_group": values["item_group"],
            "stock_uom": values["stock_uom"],
            "weight_per_unit": 0.0,
            "is_stock_item": values["is_stock_item"],
            "description": values["description"],
        }
        if values.get("brand"):
            payload["brand"] = values["brand"]
        if has_category:
            payload["al_material_category"] = values["material_category"]
        base._insert(payload)
        base._mark(stats, "created", "Item:%s" % code)


def _option_text(options):
    return "\n".join(option for option in options if option)


def _ensure_variable_sets(data, stats):
    spec_by_set = {}
    for bom in data["boms"]:
        spec_by_set.setdefault(bom["variable_set"], bom)
    for set_code, bom in spec_by_set.items():
        variables = bom["variables"]
        if base._exists("AL Variable Set", set_code):
            doc = frappe.get_doc("AL Variable Set", set_code)
            changed = False
            if not _norm(doc.get("product_type")):
                doc.set("product_type", bom["product_type"])
                changed = True
            existing = {
                _norm(row.get("variable")): row
                for row in (doc.get("items") or [])
            }
            next_sort = max(
                [int(row.get("sort_order") or 0)
                 for row in (doc.get("items") or [])] or [0])
            for var in variables:
                name = var["var_name"]
                row = existing.get(name)
                if row is not None:
                    desired_label = var["var_label"]
                    if _norm(row.get("var_label")) != desired_label:
                        row.set("var_label", desired_label)
                        changed = True
                    if _norm(row.get("var_type")) != var["var_type"]:
                        row.set("var_type", var["var_type"])
                        changed = True
                    if var["var_type"] == "Select":
                        options = _option_text(
                            var.get("select_options", "").splitlines())
                        if _norm(row.get("select_options")) != options:
                            row.set("select_options", options)
                            changed = True
                    else:
                        if _norm(row.get("default_value")) != _norm(
                                var["default_value"]):
                            row.set("default_value", var["default_value"])
                            changed = True
                    continue
                next_sort += 10
                values = {
                    "variable": name,
                    "var_label": var["var_label"],
                    "var_type": var["var_type"],
                    "select_options": (
                        _option_text(var.get("select_options", "").splitlines())
                        if var["var_type"] == "Select" else ""),
                    "default_value": var["default_value"],
                    "sort_order": next_sort,
                    "is_required": 1 if name in (
                        "W_mm", "H_mm", "loai_khoa", "loai_ban_le") else 0,
                }
                doc.append("items", values)
                changed = True
            if changed:
                doc.flags.ignore_permissions = True
                doc.save(ignore_permissions=True)
                base._mark(stats, "updated", "AL Variable Set:%s" % set_code)
            continue
        doc = frappe.get_doc({
            "doctype": "AL Variable Set",
            "set_code": set_code,
            "set_name": "Bộ biến %s" % bom["representative_item"],
            "product_type": bom["product_type"],
            "is_active": 1,
        })
        sort_order = 0
        for var in variables:
            sort_order += 10
            doc.append("items", {
                "variable": var["var_name"],
                "var_label": var["var_label"],
                "var_type": var["var_type"],
                "select_options": (
                    _option_text(var.get("select_options", "").splitlines())
                    if var["var_type"] == "Select" else ""),
                "default_value": var["default_value"],
                "sort_order": sort_order,
                "is_required": 1 if var["var_name"] in (
                    "W_mm", "H_mm", "loai_khoa", "loai_ban_le") else 0,
            })
        doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)
        base._mark(stats, "created", "AL Variable Set:%s" % set_code)


def _accessory_row_signature(rows):
    return [
        (_norm(_row_value(row, "slug")),
         _norm(_row_value(row, "item_code")),
         _norm(_row_value(row, "qty")),
         _norm(_row_value(row, "selection_group")),
         _norm(_row_value(row, "selection_value")),
         int(_row_value(row, "is_required", 0) or 0))
        for row in rows or []
    ]


def _ensure_accessory_sets(data, stats):
    bom_by_acc = {
        bom["default_accessory_set"]: bom for bom in data["boms"]
        if bom.get("default_accessory_set")
    }
    uom_master = product_uom.load_uom_master()
    for acc in data["accessory_sets"]:
        code = acc["set_code"]
        bom = bom_by_acc.get(code) or {}
        brand = acc.get("brand") or "DRAHO"
        brand_label = BRAND_LABELS.get(brand, brand)
        set_name = "Bộ PK %s — %s" % (bom.get("bom_name") or code, brand_label)
        desired_rows = acc["rows"]
        if base._exists("AL Accessory Set", code):
            doc = frappe.get_doc("AL Accessory Set", code)
            changed = False
            header = {
                "product_type": acc.get("product_type") or None,
                "variable_set": acc.get("variable_set") or None,
                "brand": brand,
                "category": "PK",
                "is_active": 1,
            }
            for field, value in header.items():
                if _norm(doc.get(field)) != _norm(value):
                    doc.set(field, value)
                    changed = True
            if not _norm(doc.get("uom")):
                doc.set("uom", PRODUCT_UOM)
                changed = True
            if _accessory_row_signature(doc.get("items")) != \
                    _accessory_row_signature(desired_rows):
                doc.set("items", [])
                for row in desired_rows:
                    uom = product_uom.resolve_line_uom(
                        "", row["item_code"], "COUNT", default="Nos",
                        uom_master=uom_master)
                    doc.append("items", {
                        "slug": row["slug"],
                        "item_code": row["item_code"],
                        "qty": float(row.get("qty") or 0),
                        "selection_group": row.get("selection_group") or "",
                        "selection_value": row.get("selection_value") or "",
                        "is_required": int(row.get("is_required") or 0),
                        "calc_pattern": "COUNT",
                        "cost_bucket": "VL_PK",
                        "uom": uom,
                    })
                changed = True
            if changed:
                doc.flags.ignore_permissions = True
                doc.save(ignore_permissions=True)
                base._mark(stats, "updated", "AL Accessory Set:%s" % code)
            continue
        doc = frappe.get_doc({
            "doctype": "AL Accessory Set",
            "set_code": code,
            "set_name": set_name,
            "uom": PRODUCT_UOM,
            "category": "PK",
            "brand": brand,
            "product_type": acc.get("product_type") or None,
            "variable_set": acc.get("variable_set") or None,
            "is_active": 1,
        })
        for row in desired_rows:
            uom = product_uom.resolve_line_uom(
                "", row["item_code"], "COUNT", default="Nos",
                uom_master=uom_master)
            doc.append("items", {
                "slug": row["slug"],
                "item_code": row["item_code"],
                "qty": float(row.get("qty") or 0),
                "selection_group": row.get("selection_group") or "",
                "selection_value": row.get("selection_value") or "",
                "is_required": int(row.get("is_required") or 0),
                "calc_pattern": "COUNT",
                "cost_bucket": "VL_PK",
                "uom": uom,
            })
        doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)
        base._mark(stats, "created", "AL Accessory Set:%s" % code)


def _glass_categories():
    try:
        return set(frappe.get_all(
            "AL Material Category",
            filters={"requires_glass_master": 1},
            pluck="name",
        ) or [])
    except Exception:
        return {"KINH"}


def _bom_item_rows(bom, glass_categories, uom_master):
    base_code = ""
    for row in bom["rows"]:
        if row["item_selection_mode"] == "Fixed" and \
                row["category"] == "NHOM" and row.get("item_code"):
            base_code = row["item_code"]
            break
    out = []
    for row in bom["rows"]:
        is_rule = row["item_selection_mode"] == "Rule"
        item_code = None if is_rule else (row.get("item_code") or None)
        price_base = None
        if row["category"] == "NHOM":
            price_base = base_code if is_rule else (item_code or base_code)
        values = {
            "slug": row["slug"],
            "category": row["category"],
            "line_name": row["line_name"],
            "is_glass_category": 1 if row["category"] in glass_categories else 0,
            "is_active": 1,
            "show_condition": row.get("show_condition") or "",
            "item_selection_mode": row["item_selection_mode"],
            "item_code": item_code,
            "is_representative_glass": int(
                row.get("is_representative_glass") or 0),
            "item_rule": (row.get("item_rule") or None) if is_rule else None,
            "rule_input_row": (row.get("rule_input_row") or None)
            if is_rule else None,
            "width": row.get("width") or "",
            "height": row.get("height") or "",
            "qty": row.get("qty") or "",
            "calc_pattern": row.get("calc_pattern") or None,
            "cost_bucket": row.get("cost_bucket") or None,
            "price_base_item": price_base,
            "uom": product_uom.resolve_line_uom(
                row["category"], item_code or "", row.get("calc_pattern") or "",
                default="", uom_master=uom_master),
        }
        out.append(values)
    return out


_ITEM_SIG_FIELDS = (
    "slug", "category", "line_name", "is_glass_category",
    "item_selection_mode", "item_code", "is_representative_glass",
    "item_rule", "rule_input_row", "width", "height", "qty",
    "show_condition", "calc_pattern", "cost_bucket", "price_base_item", "uom",
)


def _item_signature(rows):
    return [
        tuple(_norm(_row_value(row, field)) for field in _ITEM_SIG_FIELDS)
        for row in rows or []
    ]


def _ensure_boms(data, stats):
    glass_categories = _glass_categories()
    uom_master = product_uom.load_uom_master()
    for bom in data["boms"]:
        code = bom["bom_code"]
        desired_rows = _bom_item_rows(bom, glass_categories, uom_master)
        if base._exists("AL BOM", code):
            doc = frappe.get_doc("AL BOM", code)
            changed = False
            header = {
                "bom_name": bom["bom_name"],
                "product_type": bom["product_type"],
                "brand": bom["brand"],
                "representative_item": bom["representative_item"],
                "profile_system": bom["profile_system"],
                "variable_set": bom["variable_set"],
                "default_accessory_set": bom.get("default_accessory_set") or None,
                "default_cost_template": COST_TEMPLATE,
                "is_active": 1,
            }
            for field, value in header.items():
                if _norm(doc.get(field)) != _norm(value):
                    doc.set(field, value)
                    changed = True
            if not _norm(doc.get("uom")):
                doc.set("uom", PRODUCT_UOM)
                changed = True
            if _item_signature(doc.get("items")) != _item_signature(desired_rows):
                doc.set("items", [])
                for row in desired_rows:
                    doc.append("items", row)
                changed = True
            if changed:
                doc.flags.ignore_permissions = True
                doc.save(ignore_permissions=True)
                base._clear_doc_cache("AL BOM", code)
                base._mark(stats, "updated", "AL BOM:%s" % code)
            continue
        doc = frappe.get_doc({
            "doctype": "AL BOM",
            "bom_code": code,
            "bom_name": bom["bom_name"],
            "uom": PRODUCT_UOM,
            "product_type": bom["product_type"],
            "brand": bom["brand"],
            "representative_item": bom["representative_item"],
            "profile_system": bom["profile_system"],
            "variable_set": bom["variable_set"],
            "default_accessory_set": bom.get("default_accessory_set") or None,
            "default_cost_template": COST_TEMPLATE,
            "is_active": 1,
        })
        for row in desired_rows:
            doc.append("items", row)
        doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)
        base._clear_doc_cache("AL BOM", code)
        base._mark(stats, "created", "AL BOM:%s" % code)


def _snapshot_items(raw):
    if not raw:
        return []
    try:
        parsed = json.loads(raw) if isinstance(raw, str) else raw
    except (TypeError, ValueError):
        return []
    if not isinstance(parsed, dict):
        return []
    items = parsed.get("items")
    return items if isinstance(items, list) else []


def _snapshot_matches(raw, desired_rows):
    items = _snapshot_items(raw)
    if not items:
        return False
    if len(items) != len(desired_rows):
        return False
    for snap, desired in zip(items, desired_rows):
        if _norm(snap.get("slug")) != _norm(desired.get("slug")):
            return False
        for field in ("item_code", "item_rule", "rule_input_row",
                      "item_selection_mode", "qty", "width", "height",
                      "calc_pattern", "cost_bucket", "uom"):
            if _norm(snap.get(field)) != _norm(desired.get(field)):
                return False
    return True


def _next_version_name(bom_code):
    existing = {
        _norm(row.get("version_name"))
        for row in (frappe.get_all(
            "AL BOM Version", filters={"bom": bom_code},
            fields=["version_name"]) or [])
    }
    if not existing:
        return VERSION_NAME
    index = 1
    while "v1.%d" % index in existing:
        index += 1
    return "v1.%d" % index


def _ensure_versions(data, stats):
    glass_categories = _glass_categories()
    uom_master = product_uom.load_uom_master()
    for bom in data["boms"]:
        code = bom["bom_code"]
        desired_rows = _bom_item_rows(bom, glass_categories, uom_master)
        current_version = frappe.db.get_value(
            "AL BOM", code, "current_version")
        if current_version:
            raw_snapshot = frappe.db.get_value(
                "AL BOM Version", current_version, "bom_set_snapshot")
            state = frappe.db.get_value(
                "AL BOM Version", current_version, "workflow_state")
            if state == "Published" and _snapshot_matches(
                    raw_snapshot, desired_rows):
                base._mark(stats, "skipped",
                           "AL BOM Version:%s" % current_version)
                continue
        version_name = _next_version_name(code)
        base.ensure_bom_version(
            bom_code=code, version_name=version_name,
            cost_template=COST_TEMPLATE, stats=stats)


def seed_sample_bom_xingfa_felite(commit=False):
    """Tạo/cập nhật bộ mẫu BOM hệ Xingfa (idempotent). Trả thống kê."""
    data = _load()
    stats = {"created": [], "updated": [], "skipped": []}
    _ensure_base(stats)
    _ensure_variables(data, stats)
    _ensure_rules(data, stats)
    _ensure_slugs(data, stats)
    _ensure_items(data, stats)
    _ensure_variable_sets(data, stats)
    _ensure_accessory_sets(data, stats)
    _ensure_boms(data, stats)
    _ensure_versions(data, stats)
    if commit:
        frappe.db.commit()
    return stats
