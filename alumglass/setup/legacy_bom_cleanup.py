"""Dọn `AL BOM Version` cũ của dữ liệu mẫu + đồng bộ data test Quotation.

Yêu cầu Owner 2026-12-21:
  · Xoá hết các bản `AL BOM Version` cũ thuộc phạm vi mẫu/legacy của các
    BOM mẫu (`BOM-CDMQ-2C`, `BOM-CDMQ-2C-XF55`, `BOM-CDMQ-4C` — xem
    `sample_bom_example.SAMPLE_BOM_CODES` + `sample_products`) kể cả bản
    Published/Draft/Retired.
  · BOM ngoài mẫu: CHỈ xoá version có snapshot chứa khoá legacy
    `rule_input_expr` (định dạng cũ); không đụng version không legacy. BOM
    đó được trả `current_version` về version còn lại mới hơn (nếu có), còn
    không thì để trống.
  · Trước khi xoá: gỡ `AL BOM.current_version` trỏ tới version sắp xoá.
  · Sau khi xoá: tạo lại version mẫu mới từ `AL BOM` + `AL Cost Template`
    hiện tại (snapshot sạch khoá legacy, mã sản phẩm mới như
    `CDMQ-2C + FIX` / `CDMQ-4C + FIX`), xuất bản Published và gán
    `current_version`.
  · Quotation Item đang trỏ `al_bom_version` đã xoá: trỏ lại version mẫu mới
    của BOM tương ứng; dữ liệu test Quotation (khách/tên chứa "test") được
    cập nhật item_code/tên theo mã sản phẩm mới, dọn `glass_master_map` trỏ
    mã kính cũ, và xoá kết quả tính cũ để tránh lệch dữ liệu. Không đổi
    `rate`/`amount`/tổng tiền kế toán của Quotation.

Idempotent: chạy lại lần 2 không xoá version mới vừa tạo (snapshot sạch,
đúng schema hiện tại) và không tạo trùng. Mọi thao tác đều bọc try/except để
không chặn `migrate` khi thiếu DocType/cột.
"""

import json
import re

import frappe

from alumglass.setup import sample_bom_example

#: Khoá legacy trong snapshot `bom_set_snapshot` (đã gỡ khỏi AL Bom Item).
LEGACY_SNAPSHOT_KEY = "rule_input_expr"
LEGACY_SNAPSHOT_KEYS = ("rule_input_expr", "item_condition_formula")

FALLBACK_SAMPLE_BOM_CODES = (
    "BOM-CDMQ-2C", "BOM-CDMQ-2C-XF55", "BOM-CDMQ-4C")
FALLBACK_SAMPLE_BOM_REPS = {
    "BOM-CDMQ-2C": "CDMQ-2C + FIX",
    "BOM-CDMQ-2C-XF55": "CDMQ-2C + FIX",
    "BOM-CDMQ-4C": "CDMQ-4C + FIX",
}

#: Giá trị `representative_item` cũ của BOM mẫu (trước 2026-12-19).
OLD_REPRESENTATIVE_VALUES = ("NHOM-XINGFA", "XF-C3328")

#: Mã Item kính đại diện cũ (gạch dưới) / Glass Master mẫu cũ cần dọn.
OLD_GLASS_UNDERSCORE_RE = re.compile(r"^KINH_(0[1-9]|10)$")
OLD_GLASS_MASTER_RE = re.compile(
    r"^(KINH_(0[1-9]|10)|KINH-(0[1-9]|10))$")

#: Field schema mới của AL Bom Item phải có trong snapshot mới.
NEW_SNAPSHOT_ITEM_KEYS = ("is_glass_category", "is_representative_glass")

#: Field dùng so khớp dòng snapshot với dòng AL Bom Item hiện tại.
ITEM_SIGNATURE_FIELDS = (
    "slug", "line_name", "category", "is_glass_category",
    "item_selection_mode", "item_code", "is_representative_glass",
    "item_rule", "rule_input_row", "width", "height", "qty",
    "calc_pattern", "input_vars", "cost_bucket", "price_base_item",
    "default_glass_master", "default_color", "supplier_location",
    "install_position", "cut_angle", "note",
)

#: Mã sản phẩm cũ của dòng test Quotation → mã mới theo danh sách Owner.
OLD_PRODUCT_ITEM_MAP = {
    "CDMQ-2C": "CDMQ-2C + FIX",
    "CDMQ-4C": "CDMQ-4C + FIX",
    "NHOM-XINGFA": "CDMQ-2C + FIX",
    "XF-C3328": "CDMQ-2C + FIX",
}

#: Field kết quả tính BOM trên Quotation Item cần xoá khi đổi version để
#: tránh giữ số cũ lệch data (⛔ không đổi rate/amount/tổng tiền Quotation).
RESULT_RESET_FIELDS = {
    "al_bom_result": "",
    "al_gia_ban": 0,
    "al_gia_vat": 0,
    "al_calc_status": "",
    "al_calc_job_id": "",
    "al_calc_error": "",
}

#: Field của Quotation Item dùng khi quét lại tham chiếu.
QUOTATION_ITEM_FIELDS = (
    "name", "parent", "parenttype", "item_code", "item_name", "al_bom",
    "al_bom_version", "al_bom_vars", "al_bom_result", "al_gia_ban",
    "al_gia_vat", "al_calc_status", "al_calc_job_id", "al_calc_error",
)


def _logger():
    try:
        return frappe.logger("alumglass.legacy_bom_cleanup")
    except Exception:
        return None


def _log(level, message, *args):
    logger = _logger()
    if not logger:
        return
    try:
        getattr(logger, level)(message, *args)
    except Exception:
        pass


def _table_exists(doctype):
    try:
        if hasattr(frappe.db, "table_exists"):
            return bool(frappe.db.table_exists(doctype))
    except Exception:
        pass
    return True


def _has_column(doctype, fieldname):
    try:
        if hasattr(frappe.db, "has_column"):
            return bool(frappe.db.has_column(doctype, fieldname))
    except Exception:
        pass
    return True


def _available_fields(doctype, fields):
    return [field for field in fields if _has_column(doctype, field)]


def _get_all(doctype, fields=None, filters=None):
    try:
        if not _table_exists(doctype):
            return []
        kwargs = {}
        if fields:
            kwargs["fields"] = fields
        if filters:
            kwargs["filters"] = filters
        return frappe.get_all(doctype, **kwargs) or []
    except Exception as exc:  # bảng/cột thiếu thì bỏ qua
        _log("warning", "bỏ qua %s: %s", doctype, exc)
        return []


def _get_value(doctype, filters, fieldname):
    try:
        return frappe.db.get_value(doctype, filters, fieldname)
    except Exception:
        return None


def _set_value(doctype, name, values):
    try:
        frappe.db.set_value(doctype, name, values, update_modified=False)
        return True
    except Exception as exc:
        _log("warning", "không ghi được %s %s: %s", doctype, name, exc)
        return False


def _exists(doctype, name):
    try:
        return bool(frappe.db.exists(doctype, name))
    except Exception:
        return False


def sample_bom_codes():
    """Mã các BOM mẫu — lấy từ `sample_bom_example` + `sample_products`."""
    codes = []
    try:
        for code in getattr(sample_bom_example, "SAMPLE_BOM_CODES", ()) or ():
            if code and code not in codes:
                codes.append(code)
    except Exception:
        pass
    try:
        codes_value = getattr(sample_bom_example, "BOM_CODE", None)
        if codes_value and codes_value not in codes:
            codes.append(codes_value)
    except Exception:
        pass
    try:
        from alumglass.setup import sample_products
        for code in (sample_products.SAMPLE_BOM_REPRESENTATIVE_ITEMS
                     or {}):
            if code and code not in codes:
                codes.append(code)
    except Exception:
        pass
    for code in FALLBACK_SAMPLE_BOM_CODES:
        if code not in codes:
            codes.append(code)
    return tuple(codes)


def sample_bom_representative_items():
    """Bảng BOM mẫu → mã sản phẩm mới (nếu có)."""
    mapping = dict(FALLBACK_SAMPLE_BOM_REPS)
    try:
        from alumglass.setup import sample_products
        mapping.update(sample_products.SAMPLE_BOM_REPRESENTATIVE_ITEMS or {})
    except Exception:
        pass
    return mapping


def _product_item_names():
    names = {}
    try:
        from alumglass.setup import sample_products
        names.update(dict(sample_products.PRODUCT_ITEMS or ()))
    except Exception:
        pass
    return names


def _known_sample_item_names():
    """Mã Item mẫu mới (sản phẩm + kính đại diện) → tên Item."""
    names = dict(_product_item_names())
    try:
        from alumglass.setup import sample_products
        names.update(dict(getattr(
            sample_products, "GLASS_REPRESENTATIVE_ITEMS", ()) or ()))
    except Exception:
        pass
    return names


# ═══════════════════════════════════════════════════════════════════
# Đọc / so snapshot
# ═══════════════════════════════════════════════════════════════════
def _parse_snapshot(raw):
    if not raw:
        return None
    try:
        return json.loads(raw) if isinstance(raw, str) else raw
    except (TypeError, ValueError):
        return None


def _contains_key(node, keys):
    if isinstance(node, dict):
        if any(key in node for key in keys):
            return True
        return any(_contains_key(value, keys) for value in node.values())
    if isinstance(node, list):
        return any(_contains_key(entry, keys) for entry in node)
    return False


def snapshot_has_legacy_key(raw, keys=(LEGACY_SNAPSHOT_KEY,)):
    """Snapshot JSON có chứa khoá legacy (vd `rule_input_expr`) không?

    JSON hỏng: lùi về tìm chuỗi khoá có dấu ngoặc kép để tránh đụng nhầm
    giá trị chữ.
    """
    if not raw:
        return False
    parsed = _parse_snapshot(raw)
    if parsed is not None:
        return _contains_key(parsed, tuple(keys or ()))
    text = str(raw)
    return any(('"%s"' % key) in text for key in (keys or ()))


def _normalise_value(value):
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, bool):
        return str(int(value))
    return str(value).strip()


def _items_signature(items):
    if not isinstance(items, list):
        return None
    out = []
    for item in items:
        if not isinstance(item, dict):
            return None
        if item.get("is_active") in (0, False):
            continue
        out.append(tuple(
            _normalise_value(item.get(field))
            for field in ITEM_SIGNATURE_FIELDS))
    # `get_all` không đảm bảo thứ tự dòng ⇒ so theo tập đã sắp xếp để không
    # đánh oan bản version mới là legacy.
    return sorted(out)


def _current_bom_items_signature(bom_code):
    if not _table_exists("AL Bom Item"):
        return None
    fields = _available_fields(
        "AL Bom Item", [*ITEM_SIGNATURE_FIELDS, "is_active"])
    if "slug" not in fields:
        return None
    rows = _get_all(
        "AL Bom Item",
        fields=fields,
        filters={"parent": bom_code, "parenttype": "AL BOM"},
    )
    if not rows:
        return None
    active = [
        row for row in rows
        if "is_active" not in row or row.get("is_active") in (1, True, None, "")
    ]
    return _items_signature(active)


def _item_has_old_marker(item):
    if not isinstance(item, dict):
        return False
    item_code = str(item.get("item_code") or "").strip()
    default_glass = str(item.get("default_glass_master") or "").strip()
    if item_code and OLD_GLASS_UNDERSCORE_RE.match(item_code):
        return True
    if default_glass and OLD_GLASS_MASTER_RE.match(default_glass):
        return True
    return False


def is_legacy_sample_version(version_row, bom_code=None):
    """Version của BOM mẫu có phải bản cũ/legacy cần xoá không?

    Dấu hiệu: snapshot rỗng/hỏng; có khoá legacy (`rule_input_expr` /
    `item_condition_formula`); thiếu field schema mới; `representative_item`
    trống/giá trị cũ (`NHOM-XINGFA`, `XF-C3328`); trỏ mã kính cũ; hoặc dòng
    snapshot khác dòng `AL Bom Item` hiện tại của BOM.
    """
    raw = version_row.get("bom_set_snapshot")
    if not raw:
        return True
    parsed = _parse_snapshot(raw)
    if parsed is None or not isinstance(parsed, dict):
        return True
    if _contains_key(parsed, LEGACY_SNAPSHOT_KEYS):
        return True
    rep = str(parsed.get("representative_item") or "").strip()
    if not rep or rep in OLD_REPRESENTATIVE_VALUES:
        return True
    items = parsed.get("items")
    if items is None:
        return True
    if not isinstance(items, list):
        return True
    for item in items:
        if not isinstance(item, dict):
            return True
        if any(key not in item for key in NEW_SNAPSHOT_ITEM_KEYS):
            return True
        if _item_has_old_marker(item):
            return True
    bom_code = bom_code or version_row.get("bom")
    current_sig = _current_bom_items_signature(bom_code) if bom_code else None
    snapshot_sig = _items_signature(items)
    if current_sig is not None and snapshot_sig is not None \
            and current_sig != snapshot_sig:
        return True
    return False


# ═══════════════════════════════════════════════════════════════════
# Version: xoá cũ + tạo lại mẫu + trả current_version
# ═══════════════════════════════════════════════════════════════════
def _version_rows():
    fields = _available_fields(
        "AL BOM Version",
        ["name", "bom", "version_name", "workflow_state",
         "bom_set_snapshot", "creation", "modified"])
    if "name" not in fields:
        return []
    rows = _get_all("AL BOM Version", fields=fields)
    return [dict(row) for row in rows if row.get("name")]


def _bom_rows():
    fields = _available_fields(
        "AL BOM",
        ["name", "bom_code", "current_version", "default_cost_template",
         "representative_item"])
    if "name" not in fields:
        return {}
    rows = _get_all("AL BOM", fields=fields)
    out = {}
    for row in rows:
        name = row.get("name") or row.get("bom_code")
        if name:
            out[name] = dict(row)
    return out


def _get_versions_for_bom(bom_code):
    fields = _available_fields(
        "AL BOM Version",
        ["name", "bom", "version_name", "workflow_state",
         "bom_set_snapshot", "creation", "modified"])
    if "name" not in fields:
        return []
    rows = _get_all("AL BOM Version", fields=fields,
                    filters={"bom": bom_code})
    return [dict(row) for row in rows if row.get("name")]


def _newest_version(rows):
    if not rows:
        return None
    return max(
        rows,
        key=lambda row: (
            str(row.get("creation") or ""),
            str(row.get("modified") or ""),
            1 if row.get("workflow_state") == "Published" else 0,
            str(row.get("name") or ""),
        ),
    )


def _next_version_name(existing_names, default="v1.0"):
    if default not in existing_names:
        return default
    major = 1
    for name in existing_names:
        try:
            value = int(str(name).replace("v", "").split(".")[0])
            major = max(major, value + 1)
        except (TypeError, ValueError):
            continue
    return "v%s.0" % major


def _repoint_other_versions_current_version(bom_rows, affected_boms,
                                            excluded_names):
    """BOM ngoài mẫu: trả `current_version` về version còn lại mới hơn.

    `affected_boms`: các mã BOM ngoài mẫu vừa bị xoá mất current_version.
    `excluded_names`: version đã/sắp xoá (kể cả xoá lỗi) — không chọn lại.
    """
    updated = []
    for bom_code in affected_boms:
        bom_row = bom_rows.get(bom_code)
        if not bom_row:
            continue
        remaining = [
            row for row in _get_versions_for_bom(bom_code)
            if row.get("name") not in excluded_names
        ]
        newest = _newest_version(remaining)
        target = newest.get("name") if newest else ""
        if bom_row.get("current_version") != target:
            if _set_value("AL BOM", bom_code, {"current_version": target}):
                bom_row["current_version"] = target
                updated.append({
                    "bom": bom_code,
                    "from": "",
                    "to": target or "",
                })
    return updated


def _find_bom_row(bom_rows, bom_code):
    row = bom_rows.get(bom_code)
    if row:
        return row
    for candidate in bom_rows.values():
        if candidate.get("bom_code") == bom_code:
            return candidate
    return None


def _recreate_sample_versions(sample_codes, bom_rows, deleted_names,
                              remaining_versions):
    """Tạo lại version mẫu mới (idempotent) + gán current_version."""
    stats = {"created": [], "updated": [], "skipped": []}
    version_by_bom = {}
    created_names = []
    for bom_code in sample_codes:
        bom_row = _find_bom_row(bom_rows, bom_code)
        if not bom_row:
            continue
        bom_name = bom_row.get("name") or bom_code
        remaining = [
            row for row in remaining_versions
            if row.get("bom") == bom_name
            and row.get("name") not in deleted_names
        ]
        existing_names = {row.get("name") for row in remaining}
        chosen = _newest_version(remaining)
        if chosen:
            version_name = chosen.get("version_name") or "v1.0"
        else:
            version_name = _next_version_name(
                {row.get("version_name") for row in remaining_versions
                 if row.get("bom") == bom_name})
        cost_template = bom_row.get("default_cost_template") or None
        name = sample_bom_example._ensure_bom_version(
            stats,
            bom_code=bom_name,
            version_name=version_name,
            cost_template=cost_template,
        )
        if not name and chosen:
            name = chosen.get("name")
        if name:
            version_by_bom[bom_name] = name
            if name not in existing_names:
                created_names.append(name)
        # Đảm bảo current_version trỏ version vừa có (kể cả khi helper bỏ qua
        # nhánh đã có Published nhưng current_version còn trống).
        if name:
            current = bom_row.get("current_version")
            if not current:
                _set_value("AL BOM", bom_name, {"current_version": name})
                bom_row["current_version"] = name
    return version_by_bom, stats, created_names


def delete_legacy_bom_versions():
    """Xoá version legacy/mẫu cũ; trả thông tin cho bước tạo lại."""
    sample_codes = set(sample_bom_codes())
    bom_rows = _bom_rows()
    sample_bom_names = set(sample_codes)
    for bom_name, bom_row in bom_rows.items():
        if bom_row.get("bom_code") in sample_codes:
            sample_bom_names.add(bom_name)
    versions = _version_rows()
    to_delete = []
    sample_legacy = []
    non_sample_legacy = []
    for row in versions:
        bom = str(row.get("bom") or "").strip()
        raw = row.get("bom_set_snapshot")
        if bom in sample_bom_names:
            if is_legacy_sample_version(row, bom):
                to_delete.append(row)
                sample_legacy.append(row)
        elif snapshot_has_legacy_key(raw, (LEGACY_SNAPSHOT_KEY,)):
            to_delete.append(row)
            non_sample_legacy.append(row)

    delete_names = {row.get("name") for row in to_delete}
    cleared_current = []
    non_sample_current_affected = set()

    # Gỡ `current_version` trỏ tới version sắp xoá TRƯỚC khi xoá.
    for row in to_delete:
        bom_name = row.get("bom")
        bom_row = bom_rows.get(bom_name)
        if not bom_row:
            continue
        if bom_row.get("current_version") == row.get("name"):
            if _set_value("AL BOM", bom_name, {"current_version": ""}):
                bom_row["current_version"] = ""
                cleared_current.append(bom_name)
                if bom_name not in sample_bom_names:
                    non_sample_current_affected.add(bom_name)

    deleted = []
    failed = []
    deleted_version_bom = {}
    for row in to_delete:
        name = row.get("name")
        try:
            frappe.delete_doc(
                "AL BOM Version", name, force=True, ignore_permissions=True)
        except Exception as exc:
            failed.append({"name": name, "error": str(exc)})
            _log("warning", "không xoá được AL BOM Version %s: %s",
                 name, exc)
            continue
        deleted.append(name)
        deleted_version_bom[name] = row.get("bom")

    deleted_set = set(deleted)
    failed_names = {entry.get("name") for entry in failed}
    excluded_names = set(delete_names) | failed_names
    other_current_updated = _repoint_other_versions_current_version(
        bom_rows, sorted(non_sample_current_affected), excluded_names)

    # Đồng bộ `representative_item` BOM mẫu sang mã sản phẩm mới trước khi
    # chụp snapshot mới (chỉ đổi khi đang trống/giá trị cũ).
    try:
        from alumglass.setup import sample_products
        sample_products.sync_sample_bom_representative_items()
    except Exception as exc:
        _log("warning", "không đồng bộ được representative_item BOM mẫu: %s",
             exc)
    # Phòng hờ: nếu thiếu Item mới (fake test / site chưa nạp) thì
    # `sync_sample_bom_representative_items` bỏ qua; vẫn trỏ BOM mẫu đang
    # trống/giá trị cũ về mã mới để snapshot mới không mang giá trị cũ.
    reps = sample_bom_representative_items()
    for bom_name, bom_row in bom_rows.items():
        code = bom_row.get("bom_code") or bom_name
        new_rep = reps.get(code)
        if not new_rep:
            continue
        current_rep = bom_row.get("representative_item")
        if current_rep in (None, "") or \
                current_rep in OLD_REPRESENTATIVE_VALUES:
            if current_rep != new_rep and _set_value(
                    "AL BOM", bom_name, {"representative_item": new_rep}):
                bom_row["representative_item"] = new_rep

    # Đọc lại AL BOM sau khi đồng bộ để snapshot dùng đúng mã mới.
    bom_rows_after = _bom_rows()
    if bom_rows_after:
        bom_rows = bom_rows_after
    remaining_versions = _version_rows()
    new_version_by_bom, version_stats, created_names = (
        _recreate_sample_versions(
            sample_bom_codes(), bom_rows, excluded_names,
            remaining_versions))

    return {
        "deleted_sample": [row.get("name") for row in sample_legacy
                           if row.get("name") in deleted_set],
        "deleted_non_sample": [row.get("name") for row in non_sample_legacy
                               if row.get("name") in deleted_set],
        "delete_failed": failed,
        "current_version_cleared": cleared_current,
        "other_current_version_updated": other_current_updated,
        "recreated_versions": created_names,
        "version_stats": version_stats,
        "deleted_version_bom": deleted_version_bom,
        "new_version_by_bom": new_version_by_bom,
        "bom_rows": bom_rows,
    }


# ═══════════════════════════════════════════════════════════════════
# Quotation: trỏ lại version mới + sửa data test theo dữ liệu mới
# ═══════════════════════════════════════════════════════════════════
def _glass_master_codes():
    codes = set()
    for row in _get_all("AL Glass Master", fields=["name"]):
        if row.get("name"):
            codes.add(str(row.get("name")))
    return codes


def _is_test_name(*values):
    for value in values:
        if "test" in str(value or "").lower():
            return True
    return False


def normalize_test_bom_vars(data, valid_glass_masters=None):
    """Chuẩn hoá `al_bom_vars` của data test Quotation theo dữ liệu mới.

    · Đổi khoá kính đại diện cũ `KINH_0x` → `KINH-0x` (gạch nối).
    · Bỏ ánh xạ `glass_master_map` trỏ mã Glass Master cũ (`KINH_0x` /
      `KINH-0x` không còn trong `AL Glass Master`).
    · Xoá `glass_master` top-level cũ nếu trỏ Glass Master cũ.
    Trả ``(dict_mới, có_đổi)``.
    """
    if not isinstance(data, dict):
        return data, False
    valid = set(valid_glass_masters or ())

    def _old_master(code):
        text = str(code or "").strip()
        if not text or not OLD_GLASS_MASTER_RE.match(text):
            return False
        return not valid or text not in valid

    changed = False
    out = {}
    for key, value in data.items():
        new_key = key
        if isinstance(key, str) and OLD_GLASS_UNDERSCORE_RE.match(key):
            new_key = key.replace("_", "-")
            changed = True
        out[new_key] = value

    if isinstance(out.get("glass_master_map"), dict):
        new_map = {}
        for rep, code in (out.get("glass_master_map") or {}).items():
            new_rep = rep
            if isinstance(rep, str) and OLD_GLASS_UNDERSCORE_RE.match(rep):
                new_rep = rep.replace("_", "-")
                changed = True
            new_code = code
            if isinstance(code, str) and _old_master(code):
                new_code = ""
                changed = True
            if new_code in ("", None):
                if rep in (out.get("glass_master_map") or {}):
                    changed = True
                continue
            new_map[new_rep] = new_code
        if new_map != out.get("glass_master_map"):
            changed = True
        out["glass_master_map"] = new_map

    if isinstance(out.get("glass_master"), str) \
            and _old_master(out.get("glass_master")):
        out["glass_master"] = ""
        changed = True

    extra = out.get("extra_vars")
    if isinstance(extra, dict):
        new_extra = dict(extra)
        extra_changed = False
        for key in list(new_extra.keys()):
            if isinstance(key, str) and OLD_GLASS_UNDERSCORE_RE.match(key):
                new_extra[key.replace("_", "-")] = new_extra.pop(key)
                extra_changed = True
        if isinstance(new_extra.get("glass_master"), str) \
                and _old_master(new_extra.get("glass_master")):
            new_extra["glass_master"] = ""
            extra_changed = True
        if extra_changed:
            out["extra_vars"] = new_extra
            changed = True

    return out, changed


def _target_product_item(row, bom_code, rep_by_bom):
    old_item = str(row.get("item_code") or "").strip()
    if not old_item:
        return None
    bom_rep = rep_by_bom.get(bom_code) if bom_code else None
    if old_item in OLD_PRODUCT_ITEM_MAP:
        target = bom_rep or OLD_PRODUCT_ITEM_MAP[old_item]
        if target and target != old_item:
            return target
    if OLD_GLASS_UNDERSCORE_RE.match(old_item):
        return old_item.replace("_", "-")
    return None


def _item_name_of(code):
    try:
        name = frappe.db.get_value("Item", code, "item_name")
        if name:
            return name
    except Exception:
        pass
    return _known_sample_item_names().get(code)


def sync_quotation_items(deleted_version_bom, new_version_by_bom,
                         bom_rows=None, sample_codes=None):
    """Cập nhật Quotation Item đang trỏ version đã xoá + data test mới."""
    stats = {
        "repointed": [],
        "version_cleared": [],
        "test_items_updated": [],
        "vars_cleaned": [],
        "results_cleared": [],
        "errors": [],
    }
    if not _table_exists("Quotation Item"):
        return stats
    fields = _available_fields("Quotation Item", QUOTATION_ITEM_FIELDS)
    if "name" not in fields:
        return stats
    item_rows = _get_all("Quotation Item", fields=fields)
    if not item_rows:
        return stats

    # Danh sách Quotation để nhận diện dữ liệu test.
    test_parents = set()
    qtn_rows = _get_all(
        "Quotation",
        fields=_available_fields(
            "Quotation", ["name", "party_name", "customer_name"]),
    )
    for qtn in qtn_rows:
        if _is_test_name(qtn.get("name"), qtn.get("party_name"),
                         qtn.get("customer_name")):
            test_parents.add(qtn.get("name"))

    # Tập version còn tồn tại sau bước xoá/tạo lại.
    remaining_version_names = {
        row.get("name") for row in _version_rows() if row.get("name")
    }
    sample_set = set(sample_codes or sample_bom_codes())
    rep_by_bom = sample_bom_representative_items()
    valid_glass = _glass_master_codes()
    bom_rows = bom_rows or _bom_rows()

    deleted_names = set((deleted_version_bom or {}).keys())

    def _resolve_bom_name(key):
        if not key:
            return ""
        if key in bom_rows:
            return key
        for bom_name_value, bom_row_value in bom_rows.items():
            if bom_row_value.get("bom_code") == key:
                return bom_name_value
        return key

    # Mọi version mẫu hiện có (để trỏ lại khi dòng còn treo version cũ đã
    # xoá từ lần chạy trước).
    for row in item_rows:
        name = row.get("name")
        if not name:
            continue
        old_version = str(row.get("al_bom_version") or "").strip()
        row_bom = str(row.get("al_bom") or "").strip()
        version_bom = (deleted_version_bom or {}).get(old_version)
        target_bom = row_bom or version_bom or ""
        target_bom_name = _resolve_bom_name(target_bom)
        is_test = (row.get("parent") in test_parents
                   or _is_test_name(row.get("item_name"))
                   or _is_test_name(name))

        changes = {}
        repointed = False
        dangling = bool(old_version) and old_version not in remaining_version_names
        if old_version and (old_version in deleted_names or dangling):
            target_version = (new_version_by_bom or {}).get(target_bom)
            if not target_version:
                target_version = (new_version_by_bom or {}).get(
                    target_bom_name)
            if not target_version and target_bom_name in bom_rows:
                target_version = bom_rows[target_bom_name].get(
                    "current_version")
            if not target_version and (
                    target_bom in sample_set
                    or target_bom_name in sample_set):
                target_version = _get_value(
                    "AL BOM", target_bom_name, "current_version")
            if target_version:
                if target_version != old_version:
                    changes["al_bom_version"] = target_version
                    stats["repointed"].append(name)
                    repointed = True
            else:
                changes["al_bom_version"] = ""
                stats["version_cleared"].append(name)
                repointed = True
            if target_bom and not row_bom:
                changes["al_bom"] = target_bom

        if is_test:
            target_bom = changes.get("al_bom") or target_bom
            code_for_rep = (
                (bom_rows.get(target_bom_name) or {}).get("bom_code")
                or target_bom)
            new_item = _target_product_item(row, code_for_rep, rep_by_bom)
            # Mã đích là mã mẫu mới đã biết (PRODUCT_ITEMS / kính đại diện)
            # ⇒ cập nhật kể cả khi bản ghi Item chưa có trong DB (test thuần);
            # ngoài danh sách mẫu phải chắc Item tồn tại mới đổi Link.
            if new_item and (new_item in _known_sample_item_names()
                             or _exists("Item", new_item)):
                if new_item != row.get("item_code"):
                    changes["item_code"] = new_item
                    new_name = _item_name_of(new_item)
                    if new_name:
                        changes["item_name"] = new_name
            if row.get("al_bom_vars") and "al_bom_vars" in fields:
                try:
                    parsed_vars = json.loads(row.get("al_bom_vars"))
                except (TypeError, ValueError):
                    parsed_vars = None
                if isinstance(parsed_vars, dict):
                    cleaned, changed = normalize_test_bom_vars(
                        parsed_vars, valid_glass)
                    if changed:
                        changes["al_bom_vars"] = json.dumps(
                            cleaned, ensure_ascii=False)
                        stats["vars_cleaned"].append(name)
            if changes:
                stats["test_items_updated"].append(name)

        if repointed:
            if is_test:
                # Dữ liệu test: xoá kết quả cũ để lần tính sau ra theo data
                # mới; không đổi rate/amount/tổng tiền kế toán.
                reset_fields = RESULT_RESET_FIELDS
            else:
                # Chứng từ thật: giữ kết quả đã gửi khách; chỉ gỡ trạng thái
                # lỗi/đang tính để trung tính.
                reset_fields = {
                    "al_calc_status": "",
                    "al_calc_job_id": "",
                    "al_calc_error": "",
                }
            for field, value in reset_fields.items():
                if field in fields:
                    changes[field] = value
            if changes:
                stats["results_cleared"].append(name)

        if changes:
            if not _set_value("Quotation Item", name, changes):
                stats["errors"].append(name)
    return stats


# ═══════════════════════════════════════════════════════════════════
# Điểm vào
# ═══════════════════════════════════════════════════════════════════
def cleanup_legacy_bom_versions(commit=False):
    """Chạy toàn bộ dọn version BOM cũ + sửa data test Quotation.

    Trả dict thống kê để patch in log. Idempotent; không chặn migrate khi
    thiếu DocType/cột.
    """
    stats = {
        "deleted_sample": [],
        "deleted_non_sample": [],
        "delete_failed": [],
        "current_version_cleared": [],
        "other_current_version_updated": [],
        "recreated_versions": [],
        "version_stats": {"created": [], "updated": [], "skipped": []},
        "quotation": {
            "repointed": [],
            "version_cleared": [],
            "test_items_updated": [],
            "vars_cleaned": [],
            "results_cleared": [],
            "errors": [],
        },
    }
    try:
        deleted = delete_legacy_bom_versions()
        stats.update({
            "deleted_sample": deleted.get("deleted_sample") or [],
            "deleted_non_sample": deleted.get("deleted_non_sample") or [],
            "delete_failed": deleted.get("delete_failed") or [],
            "current_version_cleared":
                deleted.get("current_version_cleared") or [],
            "other_current_version_updated":
                deleted.get("other_current_version_updated") or [],
            "recreated_versions": deleted.get("recreated_versions") or [],
            "version_stats": deleted.get("version_stats") or stats[
                "version_stats"],
        })
        stats["quotation"] = sync_quotation_items(
            deleted.get("deleted_version_bom") or {},
            deleted.get("new_version_by_bom") or {},
            bom_rows=deleted.get("bom_rows") or {},
            sample_codes=sample_bom_codes(),
        )
    except Exception as exc:  # không chặn migrate
        _log("error", "cleanup_legacy_bom_versions lỗi: %s", exc)
        stats.setdefault("errors", []).append(str(exc))

    log = _logger()
    if log:
        try:
            log.info("legacy_bom_cleanup: %s", {
                key: stats.get(key) for key in (
                    "deleted_sample", "deleted_non_sample",
                    "current_version_cleared", "recreated_versions")})
        except Exception:
            pass
    if commit:
        try:
            frappe.db.commit()
        except Exception:
            pass
    return stats


def refresh_sample_data(commit=False):
    """Helper tiện dụng cho Owner chạy lại dữ liệu mẫu trên site dev.

    Thứ tự: Item mẫu/kính đại diện/sản phẩm (`sample_products.ensure_all`)
    → đồng bộ `representative_item` BOM mẫu → seed ví dụ
    `BOM-CDMQ-2C-XF55` (`sample_bom_example.seed_sample_bom_example`) →
    dọn version BOM cũ + sửa data test Quotation.
    """
    result = {}
    from alumglass.setup import sample_products
    result["sample_products"] = sample_products.ensure_all()
    result["bom_representative"] = (
        sample_products.sync_sample_bom_representative_items())
    result["sample_bom_example"] = sample_bom_example.seed_sample_bom_example()
    result["legacy_bom_cleanup"] = cleanup_legacy_bom_versions(commit=False)
    if commit:
        try:
            frappe.db.commit()
        except Exception:
            pass
    return result
