"""Dữ liệu mẫu bổ sung 2026-12-19: kính đại diện, sản phẩm và đồng bộ BOM mẫu.

Nguồn duy nhất cho các nhóm dữ liệu (dùng chung giữa `sample_data_import`
khi nạp lại master data, `seed_demo_data` cho site mới và patch
`v1_0.sync_sample_master_data_20261219` cho site đã có):

  · 10 Item kính đại diện `KINH-01` … `KINH-10` (nhóm hàng `KINH`, tích
    `al_is_glass_representative`) — dùng cho ô «Kính đại diện» trên dòng BOM.
    Theo Owner 2026-12-21, đây **chỉ là mã đại diện** theo vị trí, ⛔ không
    phải mã kính thật: ⛔ tạo `AL Glass Master` cùng mã, ⛔ gán
    `Item.al_glass_master`, ⛔ tạo `Item Price` mẫu cho `KINH-xx`. `AL Glass
    Master` chỉ chứa mã kính chuẩn (`KINH-LOWE-24`, `KINH-DON-8`…); lúc tính
    giá người dùng nhập mã kính thực tế rồi hệ thống tra `AL Glass Master`
    theo mã thực tế đó.
    Hàm `cleanup_glass_representative_artifacts` dọn các bản ghi mẫu cũ
    (`AL Glass Master` + `Item Price` `KINH-xx`, gỡ `Item.al_glass_master`)
    nếu site đã lỡ tạo từ bản trước. Hàm
    `migrate_legacy_glass_representative_items` đổi mã Item mẫu cũ
    `KINH_01`…`KINH_10` (bản trước dùng gạch dưới) sang `KINH-01`…`KINH-10`.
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
GLASS_REPRESENTATIVE_DEFAULT = "KINH-01"
#: Bảng giá mẫu từng dùng cho `Item Price` kính đại diện (bản 2026-12-19) —
#: giữ để dọn đúng các bản ghi mẫu cũ, ⛔ tạo lại.
GLASS_SAMPLE_PRICE_LIST = "Standard Selling"

#: (item_code, item_name) — Owner 2026-12-19: luôn đủ 2 chữ số.
#: 2026-12-21 (Owner): mã dùng dấu gạch nối `KINH-01`…`KINH-10`.
GLASS_REPRESENTATIVE_ITEMS = tuple(
    ("KINH-%02d" % number, "Kính đại diện %02d" % number)
    for number in range(1, 11)
)

#: Mã Item kính đại diện bản cũ (`KINH_01`…`KINH_10`, gạch dưới) — chỉ giữ
#: để dọn/đổi tên dữ liệu mẫu cũ trên site đã chạy bản trước, ⛔ sinh mã mới.
GLASS_REPRESENTATIVE_LEGACY_ITEMS = tuple(
    ("KINH_%02d" % number, "Kính đại diện %02d" % number)
    for number in range(1, 11)
)

#: Loại kính mẫu chuẩn (mã có trong `AL Glass Type` của dữ liệu mẫu; nếu site
#: còn thiếu thì tự tạo đúng tên chuẩn này).
GLASS_TYPE_CODES = ("DON", "CUONG_LUC", "HOP", "LOWE", "LAM")
GLASS_TYPE_LABELS = {
    "DON": "Kính dán",
    "CUONG_LUC": "Kính cường lực",
    "HOP": "Kính hộp",
    "LOWE": "Kính Low-E",
    "LAM": "Kính Lam",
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
    """Đảm bảo các `AL Glass Type` mẫu đều có."""
    stats = {"created": [], "skipped": []}
    for code in sorted(GLASS_TYPE_CODES):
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


def cleanup_glass_representative_artifacts():
    """Dọn bản ghi mẫu cũ của kính đại diện (idempotent).

    Bản 2026-12-19 tạo `AL Glass Master` và `Item Price` mẫu cho `KINH-01` …
    `KINH-10` (và bản trước nữa dùng mã cũ `KINH_01` … `KINH_10`) và gán
    `Item.al_glass_master`. Owner chốt 2026-12-21: `AL Glass Master` chỉ chứa
    mã kính chuẩn, còn `KINH-xx` chỉ là Item kính đại diện nên:
      · gỡ `Item.al_glass_master` của đúng 10 Item `KINH-xx` (kể cả mã cũ
        `KINH_0x`) để trống;
      · xoá đúng các `AL Glass Master` mang mã `KINH-xx` (kể cả mã cũ);
      · xoá đúng `Item Price` mẫu (`Standard Selling`) của `KINH-xx`
        (kể cả mã cũ).

    ⛔ Không đụng `AL Glass Master`/`Item Price` mã khác (vd `KINH-LOWE-24`,
    `KINH-DON-8`) hay bảng giá khác; bản ghi không tồn tại thì bỏ qua. Chạy
    lại không còn gì để xoá → trả danh sách rỗng.
    """
    codes = [code for code, _name in GLASS_REPRESENTATIVE_ITEMS]
    codes += [code for code, _name in GLASS_REPRESENTATIVE_LEGACY_ITEMS]
    stats = {"masters_deleted": [], "prices_deleted": [], "items_cleared": []}

    # 1. Gỡ Link `Item.al_glass_master` trước khi xoá Glass Master để tránh
    #    ràng buộc Link / link treo.
    if codes and _item_has_field("al_glass_master"):
        try:
            item_rows = frappe.get_all(
                "Item",
                filters={"name": ["in", codes]},
                fields=["name", "al_glass_master"],
            ) or []
        except Exception:
            item_rows = []
        for row in item_rows:
            code = row.get("name")
            if not code or not str(row.get("al_glass_master") or "").strip():
                continue
            frappe.db.set_value(
                "Item", code, "al_glass_master", "", update_modified=False)
            stats["items_cleared"].append(code)

    # 2. Xoá đúng các `AL Glass Master` mã đại diện (10 mã mẫu).
    try:
        masters = frappe.get_all(
            "AL Glass Master",
            filters={"name": ["in", codes]},
            fields=["name", "glass_code"],
        ) or []
    except Exception:
        masters = []
    for row in masters:
        name = row.get("name")
        if not name:
            continue
        try:
            frappe.delete_doc(
                "AL Glass Master", name, force=1, ignore_permissions=True)
        except Exception:
            continue
        stats["masters_deleted"].append(name)

    # 3. Xoá đúng `Item Price` mẫu (`Standard Selling`) của 10 mã đại diện.
    try:
        prices = frappe.get_all(
            "Item Price",
            filters={
                "item_code": ["in", codes],
                "price_list": GLASS_SAMPLE_PRICE_LIST,
            },
            fields=["name", "item_code"],
        ) or []
    except Exception:
        prices = []
    for row in prices:
        name = row.get("name")
        if not name:
            continue
        try:
            frappe.delete_doc(
                "Item Price", name, force=1, ignore_permissions=True)
        except Exception:
            continue
        stats["prices_deleted"].append(name)
    return stats


def _is_legacy_glass_representative_sample(row, old_code, legacy_names):
    """Item cũ có đúng dấu hiệu dữ liệu mẫu do module này tạo hay không.

    Chỉ coi là dữ liệu mẫu khi đủ cả 4: đúng mã cũ `KINH_0x`, nhóm `KINH`,
    `al_is_glass_representative = 1`, tên `Kính đại diện 0x`. Item người dùng
    tự tạo/đổi tên giữ nguyên (trả `False`).
    """
    if not row or not old_code:
        return False
    return (
        str(row.get("item_group") or "").strip() == GLASS_REPRESENTATIVE_GROUP
        and int(row.get("al_is_glass_representative") or 0) == 1
        and str(row.get("item_name") or "").strip() == legacy_names.get(old_code)
    )


def migrate_legacy_glass_representative_items():
    """Đổi mã Item kính đại diện cũ `KINH_01`…`KINH_10` → `KINH-01`…`KINH-10`.

    Idempotent; chỉ đụng Item đúng dấu hiệu dữ liệu mẫu (xem
    `_is_legacy_glass_representative_sample`) — Item khác giữ nguyên và ghi
    vào `legacy_skipped` để người phụ trách xem lại.

    Đổi bằng `frappe.rename_doc` để giữ tham chiếu (vd `AL Bom Item.item_code`)
    sang mã mới; nếu mã mới đã tồn tại thì gộp bản cũ vào bản mới
    (`merge=True`). Không đổi được thì thử xoá Item mẫu cũ để
    `ensure_glass_representative_items` tạo lại mã mới; không xoá được thì
    giữ nguyên và ghi vào `legacy_skipped` (chạy lại sau).
    """
    stats = {"renamed": [], "merged": [], "deleted": [], "legacy_skipped": []}
    legacy_names = dict(GLASS_REPRESENTATIVE_LEGACY_ITEMS)
    new_by_old = {
        old: new for (old, _n), (new, _nn) in zip(
            GLASS_REPRESENTATIVE_LEGACY_ITEMS,
            GLASS_REPRESENTATIVE_ITEMS)
    }
    legacy_codes = list(new_by_old.keys())
    if not legacy_codes:
        return stats
    if not _item_has_field("al_is_glass_representative"):
        # Chưa có cờ kính đại diện ⇒ chưa thể là Item mẫu do bản cũ tạo.
        return stats
    try:
        rows = frappe.get_all(
            "Item",
            filters={"name": ["in", legacy_codes]},
            fields=["name", "item_name", "item_group",
                    "al_is_glass_representative"],
        ) or []
    except Exception:
        return stats

    rename_doc = getattr(frappe, "rename_doc", None)
    for row in rows:
        old_code = row.get("name")
        new_code = new_by_old.get(old_code)
        if not old_code or not new_code:
            continue
        if not _is_legacy_glass_representative_sample(
                row, old_code, legacy_names):
            stats["legacy_skipped"].append(old_code)
            continue
        target_exists = bool(frappe.db.exists("Item", new_code))
        if callable(rename_doc):
            try:
                # Gộp bản cũ vào mã mới nếu mã mới đã có; Frappe tự cập nhật
                # các Link/child table trỏ tới Item cũ.
                rename_doc(
                    "Item", old_code, new_code, force=1,
                    merge=target_exists, ignore_permissions=True)
                stats["merged" if target_exists else "renamed"].append(
                    old_code)
                continue
            except Exception:
                pass
        try:
            frappe.delete_doc(
                "Item", old_code, force=1, ignore_permissions=True)
        except Exception:
            stats["legacy_skipped"].append(old_code)
            continue
        stats["deleted"].append(old_code)
    return stats


def ensure_glass_representative_items():
    """Tạo/cập nhật 10 Item kính đại diện `KINH-01` … `KINH-10`.

    Chỉ là mã đại diện theo vị trí: `al_is_glass_representative = 1`,
    `Item.al_glass_master` để trống (⛔ đính kèm Glass Master mặc định).
    """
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
                "khi lập báo giá (không phải mã kính chính xác, không gắn "
                "Glass Master)."),
        }

    _ensure_items(
        GLASS_REPRESENTATIVE_ITEMS, _values, stats,
        extra_builder=lambda code: {
            "al_is_glass_representative": 1,
            "al_glass_master": "",
        })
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
    """Nạp/cập nhật toàn bộ dữ liệu mẫu bổ sung (idempotent).

    Thứ tự: dọn bản ghi mẫu cũ (gỡ link Item → xoá Glass Master/Item Price
    `KINH-xx`, kể cả mã cũ `KINH_0x`) → đổi mã Item mẫu cũ `KINH_0x` sang
    `KINH-0x` → loại kính → 10 Item kính đại diện (không Glass Master/Item
    Price) → 18 Item sản phẩm.
    """
    cleanup = cleanup_glass_representative_artifacts()
    legacy_migration = migrate_legacy_glass_representative_items()
    ensure_glass_types()
    glass_items = ensure_glass_representative_items()
    stats = {
        "item_group_san_pham": _ensure_item_group(
            PRODUCT_ITEM_GROUP, 0,
            "Sản phẩm hoàn chỉnh — Item bán ra (mã sản phẩm) cho báo giá."),
        "glass_representative_cleanup": cleanup,
        "glass_legacy_migration": legacy_migration,
        "glass_representatives": glass_items,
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
