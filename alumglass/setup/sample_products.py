"""Dữ liệu mẫu bổ sung 2026-12-19: kính đại diện, sản phẩm và đồng bộ BOM mẫu.

Nguồn duy nhất cho các nhóm dữ liệu (dùng chung giữa `sample_data_import`
khi nạp lại master data, `seed_demo_data` cho site mới và patch
`v1_0.sync_sample_master_data_20261219` cho site đã có):

  · 10 Item kính đại diện `KINH_01` … `KINH_10` (nhóm hàng `KINH`, tích
    `al_is_glass_representative`) — dùng cho ô «Kính đại diện» trên dòng BOM.
    Kèm đủ dữ liệu để engine tính được thật: 1 `AL Glass Master` cùng mã
    (độ dày + loại kính có trong `AL Glass Type`), gán `Item.al_glass_master`,
    và 1 `Item Price` còn hiệu lực ở bảng giá `Standard Selling` (VND).
  · 18 Item sản phẩm hoàn chỉnh (nhóm hàng `SAN_PHAM`, không giữ tồn kho) —
    mã theo đúng danh sách Owner gửi 2026-12-19.
  · Trỏ `AL BOM.representative_item` của các BOM mẫu đang có về đúng mã sản
    phẩm (và cập nhật `representative_item` trong snapshot phiên bản BOM).

Nguyên tắc: idempotent theo mã — chưa có thì tạo, lệch thì cập nhật, khớp
thì bỏ qua; ⛔ xoá dữ liệu khác; ⛔ ghi đè lựa chọn người dùng đã sửa trên
BOM mẫu (chỉ đổi khi giá trị đang là giá trị cũ / trống).
"""

import json

import frappe

GLASS_REPRESENTATIVE_GROUP = "KINH"
GLASS_REPRESENTATIVE_UOM = "m2"
PRODUCT_ITEM_GROUP = "SAN_PHAM"
PRODUCT_UOM = "Nos"
GLASS_REPRESENTATIVE_DEFAULT = "KINH_01"
GLASS_SAMPLE_PRICE_LIST = "Standard Selling"
GLASS_SAMPLE_CURRENCY = "VND"

#: (item_code, item_name) — Owner 2026-12-19: luôn đủ 2 chữ số.
GLASS_REPRESENTATIVE_ITEMS = tuple(
    ("KINH_%02d" % number, "Kính đại diện %02d" % number)
    for number in range(1, 11)
)

#: Loại kính mẫu dùng cho 10 kính đại diện (mã có trong `AL Glass Type` của
#: dữ liệu mẫu; nếu site còn thiếu thì tự tạo đúng tên chuẩn này).
GLASS_TYPE_LABELS = {
    "DON": "Kính dán",
    "CUONG_LUC": "Kính cường lực",
    "HOP": "Kính hộp",
    "LOWE": "Kính Low-E",
    "LAM": "Kính Lam",
}

#: 10 kính đại diện — bộ thông số kỹ thuật + giá mẫu để engine và Pricing
#: Center có số thật ngay sau migrate (không rơi về spec 0 / cảnh báo thiếu
#: giá). Giá theo m², đơn vị VND; KINH_01/KINH_02 giữ đúng mức DEV3 dùng ở
#: ví dụ test (300.000 / 250.000) để dữ liệu mẫu và test khớp nhau.
GLASS_REPRESENTATIVE_MASTERS = (
    {"glass_code": "KINH_01", "glass_name": "Kính đại diện 01",
     "total_thick_mm": 24.0, "glass_type": "LOWE", "price_list_rate": 300000.0},
    {"glass_code": "KINH_02", "glass_name": "Kính đại diện 02",
     "total_thick_mm": 8.0, "glass_type": "DON", "price_list_rate": 250000.0},
    {"glass_code": "KINH_03", "glass_name": "Kính đại diện 03",
     "total_thick_mm": 10.0, "glass_type": "CUONG_LUC", "price_list_rate": 350000.0},
    {"glass_code": "KINH_04", "glass_name": "Kính đại diện 04",
     "total_thick_mm": 12.0, "glass_type": "CUONG_LUC", "price_list_rate": 450000.0},
    {"glass_code": "KINH_05", "glass_name": "Kính đại diện 05",
     "total_thick_mm": 20.0, "glass_type": "HOP", "price_list_rate": 650000.0},
    {"glass_code": "KINH_06", "glass_name": "Kính đại diện 06",
     "total_thick_mm": 24.0, "glass_type": "HOP", "price_list_rate": 750000.0},
    {"glass_code": "KINH_07", "glass_name": "Kính đại diện 07",
     "total_thick_mm": 20.0, "glass_type": "LOWE", "price_list_rate": 550000.0},
    {"glass_code": "KINH_08", "glass_name": "Kính đại diện 08",
     "total_thick_mm": 10.0, "glass_type": "LAM", "price_list_rate": 400000.0},
    {"glass_code": "KINH_09", "glass_name": "Kính đại diện 09",
     "total_thick_mm": 10.0, "glass_type": "DON", "price_list_rate": 320000.0},
    {"glass_code": "KINH_10", "glass_name": "Kính đại diện 10",
     "total_thick_mm": 8.0, "glass_type": "CUONG_LUC", "price_list_rate": 280000.0},
)
GLASS_REPRESENTATIVE_MASTER_BY_CODE = {
    spec["glass_code"]: spec for spec in GLASS_REPRESENTATIVE_MASTERS
}

#: (item_code, item_name) — giữ ĐÚNG chuỗi mã Owner ghi, kể cả dấu `+` và
#: khoảng trắng. Lưu ý `CSMH-1 + FIX` đúng như Owner ghi (không có chữ C sau
#: `1`) — cần Owner xác nhận lại nếu về sau muốn đổi thành `CSMH-1C + FIX`.
PRODUCT_ITEMS = (
    ("CDMQ-1C", "Cửa đi mở quay 1 cánh"),
    ("CDMQ-2C", "Cửa đi mở quay 2 cánh"),
    ("CDMQ-4C", "Cửa đi mở quay 4 cánh"),
    ("CDMQ-1C + FIX", "Cửa đi mở quay 1 cánh + Vách kính cố định"),
    ("CDMQ-2C + FIX", "Cửa đi mở quay 2 cánh + Vách kính cố định"),
    ("CDMQ-4C + FIX", "Cửa đi mở quay 4 cánh + Vách kính cố định"),
    ("CSMQ-1C", "Cửa sổ mở quay 1 cánh"),
    ("CSMQ-1C + FIX", "Cửa sổ mở quay 1 cánh + Vách kính cố định"),
    ("CSMH-1C", "Cửa sổ mở hất 1 cánh"),
    ("CSMH-1 + FIX", "Cửa sổ mở hất 1 cánh + Vách kính cố định"),
    ("CDT-1C", "Cửa đi trượt 1 cánh"),
    ("CDT-2C", "Cửa đi trượt 2 cánh"),
    ("CDT-3C", "Cửa đi trượt 3 cánh"),
    ("CDT-4C", "Cửa đi trượt 4 cánh"),
    ("CST-1C", "Cửa sổ trượt 1 cánh"),
    ("CST-2C", "Cửa sổ trượt 2 cánh"),
    ("CST-3C", "Cửa sổ trượt 3 cánh"),
    ("CST-4C", "Cửa sổ trượt 4 cánh"),
)

#: BOM mẫu → mã sản phẩm đúng. `previous_values` là các giá trị cũ được phép
#: thay; giá trị người dùng đã tự sửa khác danh sách này thì giữ nguyên.
SAMPLE_BOM_PRODUCT_UPDATES = (
    {
        "bom_code": "BOM-CDMQ-2C",
        "representative_item": "CDMQ-2C + FIX",
        "previous_values": ("NHOM-XINGFA",),
    },
    {
        "bom_code": "BOM-CDMQ-2C-XF55",
        "representative_item": "CDMQ-2C + FIX",
        "previous_values": ("XF-C3328",),
    },
    {
        "bom_code": "BOM-CDMQ-4C",
        "representative_item": "CDMQ-4C + FIX",
        "previous_values": ("NHOM-XINGFA",),
    },
)

SAMPLE_BOM_REPRESENTATIVE_ITEMS = {
    spec["bom_code"]: spec["representative_item"]
    for spec in SAMPLE_BOM_PRODUCT_UPDATES
}


def _norm(value):
    if value is None:
        return ""
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return round(float(value), 6)
    return str(value).strip()


def _same(left, right):
    if isinstance(left, (int, float)) or isinstance(right, (int, float)):
        try:
            return abs(float(left or 0) - float(right or 0)) < 1e-6
        except (TypeError, ValueError):
            return _norm(left) == _norm(right)
    return _norm(left) == _norm(right)


def _insert(values):
    doc = frappe.get_doc(values)
    doc.flags.ignore_permissions = True
    doc.insert(ignore_permissions=True)
    return doc


def _item_has_field(fieldname):
    try:
        return bool(frappe.get_meta("Item").has_field(fieldname))
    except Exception:
        return False


def _ensure_item_group(name, is_group, description=None):
    """Tạo Item Group nền nếu thiếu; SAN_PHAM phải là nhóm lá (`is_group=0`)."""
    if frappe.db.exists("Item Group", name):
        if name == PRODUCT_ITEM_GROUP:
            current = frappe.db.get_value("Item Group", name, "is_group")
            if int(current or 0) != int(is_group):
                frappe.db.set_value(
                    "Item Group", name, "is_group", int(is_group),
                    update_modified=False)
                return "updated"
        return "exists"
    values = {
        "doctype": "Item Group",
        "item_group_name": name,
        "parent_item_group": "All Item Groups",
        "is_group": int(is_group),
    }
    if description:
        values["description"] = description
    _insert(values)
    return "created"


def _ensure_uom(uom):
    if frappe.db.exists("UOM", uom):
        return "exists"
    _insert({"doctype": "UOM", "uom_name": uom})
    return "created"


def _upsert_item(code, values, stats, extra_values=None):
    """Tạo/cập nhật 1 Item idempotent theo `item_code`."""
    payload = {
        "item_name": values["item_name"],
        "item_group": values["item_group"],
        "stock_uom": values["stock_uom"],
        "weight_per_unit": float(values.get("weight_per_unit") or 0),
        "is_stock_item": int(values.get("is_stock_item") or 0),
        "description": values.get("description") or "",
    }
    for fieldname, value in (extra_values or {}).items():
        if _item_has_field(fieldname):
            payload[fieldname] = value
    if frappe.db.exists("Item", code):
        current = frappe.db.get_value(
            "Item", code, list(payload.keys()), as_dict=True) or {}
        diff = {
            fieldname: value for fieldname, value in payload.items()
            if not _same(current.get(fieldname), value)
        }
        if diff:
            frappe.db.set_value("Item", code, diff, update_modified=False)
            stats["updated"].append(code)
        else:
            stats["skipped"].append(code)
        return
    doc_values = {"doctype": "Item", "item_code": code}
    doc_values.update(payload)
    _insert(doc_values)
    stats["created"].append(code)


def _ensure_items(entries, values_builder, stats, extra_builder=None):
    for code, _name in entries:
        _upsert_item(
            code, values_builder(code), stats,
            extra_values=extra_builder(code) if extra_builder else None)


def ensure_glass_types():
    """Đảm bảo các `AL Glass Type` mẫu của 10 kính đại diện đều có."""
    stats = {"created": [], "skipped": []}
    for code in sorted({
            spec["glass_type"] for spec in GLASS_REPRESENTATIVE_MASTERS}):
        if frappe.db.exists("AL Glass Type", code):
            stats["skipped"].append(code)
            continue
        _insert({
            "doctype": "AL Glass Type",
            "type_code": code,
            "type_name": GLASS_TYPE_LABELS.get(code, code),
        })
        stats["created"].append(code)
    return stats


def ensure_glass_representative_masters():
    """Tạo/cập nhật `AL Glass Master` cho từng mã kính đại diện.

    Gán `item_code` = `KINH_xx` để engine nạp đúng độ dày/loại kính khi dòng
    BOM dùng kính đại diện; đồng thời Item `KINH_xx` trỏ ngược
    `al_glass_master` về master cùng mã.
    """
    stats = {"created": [], "updated": [], "skipped": []}
    ensure_glass_types()
    for spec in GLASS_REPRESENTATIVE_MASTERS:
        code = spec["glass_code"]
        payload = {
            "glass_name": spec["glass_name"],
            "total_thick_mm": float(spec["total_thick_mm"]),
            "glass_type": spec["glass_type"],
            "item_code": code,
        }
        if frappe.db.exists("AL Glass Master", code):
            current = frappe.db.get_value(
                "AL Glass Master", code, list(payload.keys()), as_dict=True) or {}
            diff = {
                fieldname: value for fieldname, value in payload.items()
                if not _same(current.get(fieldname), value)
            }
            if diff:
                frappe.db.set_value("AL Glass Master", code, diff,
                                    update_modified=False)
                stats["updated"].append(code)
            else:
                stats["skipped"].append(code)
            continue
        doc_values = {"doctype": "AL Glass Master", "glass_code": code}
        doc_values.update(payload)
        _insert(doc_values)
        stats["created"].append(code)
    return stats


def ensure_glass_representative_items():
    """Tạo/cập nhật 10 Item kính đại diện `KINH_01` … `KINH_10`."""
    stats = {"created": [], "updated": [], "skipped": []}
    _ensure_item_group(GLASS_REPRESENTATIVE_GROUP, 0)
    _ensure_uom(GLASS_REPRESENTATIVE_UOM)
    names = dict(GLASS_REPRESENTATIVE_ITEMS)

    def _values(code):
        return {
            "item_name": names[code],
            "item_group": GLASS_REPRESENTATIVE_GROUP,
            "stock_uom": GLASS_REPRESENTATIVE_UOM,
            "weight_per_unit": 0.0,
            "is_stock_item": 1,
            "description": (
                "Kính đại diện — mã nhóm kính dùng để chọn kính theo vị trí "
                "khi lập báo giá (không phải mã kính chính xác)."),
        }

    _ensure_items(
        GLASS_REPRESENTATIVE_ITEMS, _values, stats,
        extra_builder=lambda code: {
            "al_is_glass_representative": 1,
            "al_glass_master": code,
        })
    return stats


def ensure_glass_representative_prices():
    """Tạo/cập nhật `Item Price` mẫu cho 10 kính đại diện.

    Dùng đúng bảng giá mẫu `Standard Selling` (VND) như các Item Price mẫu
    khác; chạy lại chỉ cập nhật dòng lệch, ⛔ tạo trùng.
    """
    stats = {"created": [], "updated": [], "skipped": []}
    for spec in GLASS_REPRESENTATIVE_MASTERS:
        code = spec["glass_code"]
        if not frappe.db.exists("Item", code):
            stats["skipped"].append(code)
            continue
        values = {
            "price_list_rate": float(spec["price_list_rate"]),
            "currency": GLASS_SAMPLE_CURRENCY,
            "buying": 0,
            "selling": 1,
        }
        existing = frappe.get_all(
            "Item Price",
            filters={"item_code": code, "price_list": GLASS_SAMPLE_PRICE_LIST},
            fields=["name", "price_list_rate", "currency", "buying", "selling"],
            limit=1,
        ) or []
        if existing:
            current = existing[0]
            diff = {
                fieldname: value for fieldname, value in values.items()
                if not _same(current.get(fieldname), value)
            }
            if diff:
                frappe.db.set_value(
                    "Item Price", current.get("name"), diff,
                    update_modified=False)
                stats["updated"].append(code)
            else:
                stats["skipped"].append(code)
            continue
        doc_values = {
            "doctype": "Item Price",
            "item_code": code,
            "price_list": GLASS_SAMPLE_PRICE_LIST,
        }
        doc_values.update(values)
        _insert(doc_values)
        stats["created"].append(code)
    return stats


def ensure_product_items():
    """Tạo/cập nhật 18 Item sản phẩm hoàn chỉnh (nhóm `SAN_PHAM`)."""
    stats = {"created": [], "updated": [], "skipped": []}
    _ensure_item_group(
        PRODUCT_ITEM_GROUP, 0, "Sản phẩm hoàn chỉnh — Item bán ra (mã sản phẩm) cho báo giá.")
    _ensure_uom(PRODUCT_UOM)
    names = dict(PRODUCT_ITEMS)

    def _values(code):
        return {
            "item_name": names[code],
            "item_group": PRODUCT_ITEM_GROUP,
            "stock_uom": PRODUCT_UOM,
            "weight_per_unit": 0.0,
            "is_stock_item": 0,
            "description": (
                "Sản phẩm hoàn chỉnh (mã sản phẩm) dùng cho báo giá — "
                "không giữ tồn kho."),
        }

    _ensure_items(PRODUCT_ITEMS, _values, stats)
    return stats


def ensure_all(commit=False):
    """Nạp/cập nhật toàn bộ dữ liệu mẫu bổ sung (idempotent)."""
    # Thứ tự: loại kính → Glass Master → Item (Link `al_glass_master`) →
    # Item Price. Giữ đúng thứ tự để Link hợp lệ trên Frappe thật.
    masters = ensure_glass_representative_masters()
    glass_items = ensure_glass_representative_items()
    glass_prices = ensure_glass_representative_prices()
    stats = {
        "item_group_san_pham": _ensure_item_group(
            PRODUCT_ITEM_GROUP, 0,
            "Sản phẩm hoàn chỉnh — Item bán ra (mã sản phẩm) cho báo giá."),
        "glass_representative_masters": masters,
        "glass_representatives": glass_items,
        "glass_representative_prices": glass_prices,
        "products": ensure_product_items(),
    }
    if commit:
        frappe.db.commit()
    return stats


def sync_sample_bom_representative_items(commit=False):
    """Trỏ các BOM mẫu đang có về đúng mã sản phẩm (idempotent).

    Chỉ sửa khi `representative_item` đang trống hoặc bằng giá trị cũ của
    mẫu; giá trị khác (người dùng tự chọn) giữ nguyên. Cập nhật luôn trường
    `representative_item` trong JSON `AL BOM Version.bom_set_snapshot` cùng
    điều kiện để bản chụp khớp BOM.
    """
    stats = {"updated": [], "skipped": []}
    for spec in SAMPLE_BOM_PRODUCT_UPDATES:
        bom_code = spec["bom_code"]
        new_item = spec["representative_item"]
        previous = tuple(spec.get("previous_values") or ())
        if not frappe.db.exists("AL BOM", bom_code):
            stats["skipped"].append("AL BOM:%s" % bom_code)
            continue
        if not frappe.db.exists("Item", new_item):
            stats["skipped"].append("AL BOM:%s" % bom_code)
            continue

        current = frappe.db.get_value(
            "AL BOM", bom_code, "representative_item")
        if current in (None, "") or current in previous:
            if current != new_item:
                frappe.db.set_value(
                    "AL BOM", bom_code, "representative_item", new_item,
                    update_modified=False)
                stats["updated"].append("AL BOM:%s" % bom_code)
            else:
                stats["skipped"].append("AL BOM:%s" % bom_code)
        else:
            stats["skipped"].append("AL BOM:%s" % bom_code)

        try:
            versions = frappe.get_all(
                "AL BOM Version",
                filters={"bom": bom_code},
                fields=["name", "bom_set_snapshot"],
            ) or []
        except Exception:
            versions = []
        for version in versions:
            raw = version.get("bom_set_snapshot")
            if not raw:
                continue
            try:
                snapshot = json.loads(raw) if isinstance(raw, str) else raw
            except (TypeError, ValueError):
                continue
            if not isinstance(snapshot, dict):
                continue
            if "representative_item" not in snapshot:
                continue
            snap_current = snapshot.get("representative_item")
            if snap_current not in (None, "") and snap_current not in previous:
                continue
            if snap_current == new_item:
                continue
            snapshot["representative_item"] = new_item
            frappe.db.set_value(
                "AL BOM Version", version.get("name"), "bom_set_snapshot",
                json.dumps(snapshot, ensure_ascii=False, indent=2),
                update_modified=False)
            stats["updated"].append(
                "AL BOM Version:%s" % version.get("name"))
    if commit:
        frappe.db.commit()
    return stats
