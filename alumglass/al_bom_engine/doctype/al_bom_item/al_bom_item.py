import json

import frappe
from frappe.model.document import Document

# ── Field công thức trên AL Bom Item (Small Text, dùng Formula Builder) ──
# Đồng bộ TAY với public/js/formula_setup.js -> "AL BOM" refresh
# (formulaFields list) — JS không đọc được Python nên khai báo ở cả 2 nơi.
# FORMULA_FIELDS = field thực sự tham gia DAG cross-row (items.slug.field)
# — dùng làm cross_row_fields khi build known_names (al_bom.py).
FORMULA_FIELDS = ("width", "height", "qty", "show_condition")
# Synthetic field engine B3 (bom_orchestrator.b3_build_formulas) LUÔN tạo cho
# MỌI dòng — đây là HỢP ĐỒNG ENGINE, ⛔ KHÔNG phải cấu hình người dùng có thể
# tắt (khác row literal: admin tắt dòng trong AL Variable Library thì engine vẫn
# tạo). Khai ở đây để validate `items.<slug>.<field>` không chặn oan; xem
# al_bom._cross_row_known_fields().
ENGINE_SYNTHETIC_FIELDS = ("unit_qty", "total_qty", "line_total")

#: Mã kính đại diện mặc định khi tạo dòng BOM kính (Owner 2026-12-19;
#: 2026-12-21 đổi sang dấu gạch nối `KINH-01`). Dùng làm dự phòng khi site
#: chưa có Item nào mang cờ `al_is_glass_representative = 1`.
GLASS_REPRESENTATIVE_DEFAULT = "KINH-01"


def get_default_glass_representative_code():
    """Mã kính đại diện mặc định, suy động từ Item đang bật cờ.

    Lấy Item đầu tiên (`order_by name`) có `al_is_glass_representative = 1`
    và đang dùng; chưa có Item nào (site mới/chưa nạp mẫu) thì trả hằng
    `GLASS_REPRESENTATIVE_DEFAULT`.
    """
    try:
        if frappe.get_meta("Item").has_field("al_is_glass_representative"):
            rows = frappe.get_all(
                "Item",
                filters={
                    "al_is_glass_representative": 1,
                    "disabled": 0,
                },
                fields=["name"],
                order_by="name",
                limit=1,
            ) or []
            if rows and rows[0].get("name"):
                return rows[0]["name"]
    except Exception:
        pass
    return GLASS_REPRESENTATIVE_DEFAULT

#: Chuẩn hoá Nơi cấp (`supplier_location`) về 2 lựa chọn lưu DB.
#: Owner 2026-12-21: CT — Công trình; NM — Nhà máy.
SUPPLIER_LOCATION_ALIASES = {
    "ct": "CT",
    "nm": "NM",
    "công trình": "CT",
    "công ty": "CT",
    "nhà máy": "NM",
}


def canonical_supplier_location(value):
    """Trả mã `CT`/`NM` chuẩn cho giá trị Nơi cấp; rỗng/giá trị lạ trả về
    như cũ (đã bỏ khoảng trắng thừa)."""
    raw = _text(value)
    if not raw:
        return ""
    return SUPPLIER_LOCATION_ALIASES.get(raw.casefold(), raw)


def normalize_supplier_locations():
    """Chuẩn hoá `AL Bom Item.supplier_location` về `CT`/`NM` (idempotent).

    Chạy một lần sau khi đổi field từ Data sang Select: giá trị cũ viết đầy
    đủ ("Công trình"/"Công ty"/"Nhà máy") hoặc khác hoa-thường được đưa về
    đúng mã lưu. Giá trị trống giữ trống. Giá trị lạ **giữ nguyên** và trả
    trong `unknown` để người phụ trách xem lại (Select sẽ chặn lưu nếu còn
    giá trị ngoài CT/NM). Chỉ ghi dòng lệch.
    """
    stats = {"updated": [], "unknown": []}
    try:
        rows = frappe.get_all(
            "AL Bom Item",
            fields=["name", "supplier_location"],
        ) or []
    except Exception:
        return stats
    for row in rows:
        name = row.get("name")
        original = row.get("supplier_location")
        raw = _text(original)
        if not raw:
            continue
        canonical = canonical_supplier_location(raw)
        if canonical not in ("CT", "NM"):
            stats["unknown"].append({"name": name, "value": raw})
            continue
        if original == canonical:
            continue
        frappe.db.set_value(
            "AL Bom Item", name, "supplier_location", canonical,
            update_modified=False)
        stats["updated"].append(name)
    return stats


def _row_get(row, key, default=None):
    """Đọc 1 field của dòng (Document hoặc dict) — None coi như rỗng."""
    if row is None:
        return default
    getter = getattr(row, "get", None)
    if callable(getter):
        value = getter(key, default)
    else:
        value = getattr(row, key, default)
    return default if value is None else value


def _row_set(row, key, value):
    """Ghi 1 field của dòng (Document hoặc dict)."""
    if isinstance(row, dict):
        row[key] = value
        return
    setter = getattr(row, "set", None)
    if callable(setter):
        setter(key, value)
        return
    # Stub test cũ chỉ có `get`/`__getattr__` — ghi thuộc tính vẫn đủ để đọc lại.
    try:
        setattr(row, key, value)
    except Exception:
        row[key] = value


def _text(value):
    return str(value if value is not None else "").strip()


def _truthy(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    return _text(value).lower() in ("1", "true", "yes", "on")


def resolve_row_slug_defaults(items):
    """Tự điền `category` / `line_name` từ `slug` (một truy vấn, không N+1)."""
    rows = list(items or [])
    if not rows:
        return
    wanted = set()
    for item in rows:
        slug = _text(_row_get(item, "slug"))
        if slug and (not _text(_row_get(item, "category"))
                     or not _text(_row_get(item, "line_name"))):
            wanted.add(slug)
    if not wanted:
        return
    try:
        slug_rows = frappe.get_all(
            "AL Slug Library",
            filters={"name": ["in", sorted(wanted)]},
            fields=["name", "category", "label"],
        ) or []
    except Exception:
        return
    meta = {_text(row.get("name")): row for row in slug_rows}
    for item in rows:
        info = meta.get(_text(_row_get(item, "slug")))
        if not info:
            continue
        if not _text(_row_get(item, "category")) and info.get("category"):
            _row_set(item, "category", info.get("category"))
        if not _text(_row_get(item, "line_name")) and info.get("label"):
            _row_set(item, "line_name", info.get("label"))


def _glass_category_codes(categories):
    """Tập category kính — nguồn duy nhất `requires_glass_master = 1`."""
    codes = {_text(code) for code in (categories or ()) if _text(code)}
    if not codes:
        return set()
    try:
        from alumglass.al_bom_engine.glass_group_resolver import fetch_glass_category_codes
        return set(fetch_glass_category_codes(codes) or ())
    except Exception:
        return set()


def apply_glass_representative_defaults(items):
    """Mặc định mã kính đại diện (và tích «Kính đại diện») cho dòng BOM kính.

    Nhận diện dòng kính qua `AL Material Category.requires_glass_master = 1`
    của `category` (tự điền từ `slug` nếu còn trống). Luôn ghi cờ
    `is_glass_category` cho từng dòng để form chỉ hiện ô «Kính đại diện» ở
    dòng kính (xem `depends_on` trong JSON DocType). Chỉ mặc định mã kính
    đại diện (suy động từ Item bật cờ, dự phòng `KINH-01`) cho dòng `Fixed`
    đang trống mã hàng — dòng đã có mã chính xác (vd `KINH-LOWE-24`) giữ
    nguyên, ⛔ tự đổi sang mã đại diện.
    """
    rows = list(items or [])
    if not rows:
        return
    resolve_row_slug_defaults(rows)
    categories = {
        _text(_row_get(item, "category")) for item in rows
        if _text(_row_get(item, "category"))
    }
    glass_categories = _glass_category_codes(categories)
    default_code = None
    for item in rows:
        category = _text(_row_get(item, "category"))
        is_glass = category in glass_categories
        _row_set(item, "is_glass_category", 1 if is_glass else 0)
        if not is_glass:
            continue
        if _text(_row_get(item, "item_selection_mode", "Fixed")) != "Fixed":
            continue
        if _text(_row_get(item, "item_code")):
            continue
        if default_code is None:
            default_code = get_default_glass_representative_code()
        _row_set(item, "item_code", default_code)
        _row_set(item, "is_representative_glass", 1)


def assert_representative_glass_items(items):
    """Kiểm dòng tích «Kính đại diện»: chỉ dòng kính + đúng mã kính đại diện.

    Hai cổng, đều tra theo lô (⛔ N+1):
      1. Dòng phải thuộc nhóm kính (`requires_glass_master = 1`) — chặn tích
         nhầm trên dòng nhôm/phụ kiện, kèm câu nói rõ dòng nào và việc cần làm.
      2. Mã hàng phải là Item có `al_is_glass_representative = 1`.
    """
    checked = [
        item for item in (items or [])
        if _truthy(_row_get(item, "is_representative_glass"))
    ]
    if not checked:
        return
    resolve_row_slug_defaults(checked)
    categories = {
        _text(_row_get(item, "category")) for item in checked
        if _text(_row_get(item, "category"))
    }
    glass_categories = _glass_category_codes(categories)
    for item in checked:
        if _text(_row_get(item, "category")) in glass_categories:
            continue
        label = _row_display_label(item)
        frappe.throw(
            f"Dòng '{label}': chỉ dòng thuộc nhóm vật tư kính mới dùng được "
            f"«Kính đại diện». Bỏ tích «Kính đại diện» (hoặc chọn lại Mã "
            f"dòng thuộc nhóm kính) rồi lưu."
        )
    codes = sorted({
        _text(_row_get(item, "item_code")) for item in checked
        if _text(_row_get(item, "item_code"))
    })
    item_meta = {}
    if codes:
        try:
            rows = frappe.get_all(
                "Item",
                filters={"name": ["in", codes]},
                fields=["name", "al_is_glass_representative"],
            ) or []
            item_meta = {
                _text(row.get("name")): _truthy(
                    row.get("al_is_glass_representative"))
                for row in rows
            }
        except Exception:
            item_meta = {}
    for item in checked:
        code = _text(_row_get(item, "item_code"))
        if not code:
            continue
        if item_meta.get(code):
            continue
        label = _row_display_label(item)
        frappe.throw(
            f"Dòng '{label}': mã hàng \"{code}\" không phải kính đại diện. "
            f"Chọn lại mã trong danh sách kính đại diện (bật «Kính đại diện» "
            f"để lọc), hoặc bỏ tích «Kính đại diện» nếu muốn dùng mã kính "
            f"chính xác."
        )


def backfill_glass_category_flags():
    """Gán `is_glass_category` cho dòng BOM đã lưu (một lần sau migrate).

    Dòng cũ chưa có cờ này sẽ bị ẩn ô «Kính đại diện» trên form dù là dòng
    kính. Tính theo lô từ `AL Material Category.requires_glass_master = 1`;
    chỉ ghi dòng lệch, chạy lại không đổi gì.
    """
    stats = {"updated": [], "skipped": []}
    try:
        rows = frappe.get_all(
            "AL Bom Item",
            fields=["name", "slug", "category", "is_glass_category"],
        ) or []
    except Exception:
        return stats
    if not rows:
        return stats
    resolve_row_slug_defaults(rows)
    categories = {
        _text(row.get("category")) for row in rows
        if _text(row.get("category"))
    }
    glass_categories = _glass_category_codes(categories)
    for row in rows:
        wanted = 1 if _text(row.get("category")) in glass_categories else 0
        if int(row.get("is_glass_category") or 0) == wanted:
            stats["skipped"].append(row.get("name"))
            continue
        frappe.db.set_value(
            "AL Bom Item", row.get("name"), "is_glass_category", wanted,
            update_modified=False)
        stats["updated"].append(row.get("name"))
    return stats


def _row_display_label(row):
    """Nhãn dòng người đọc được: tên dòng, thiếu thì mã dòng, cuối cùng là số thứ tự."""
    for key in ("line_name", "slug", "idx"):
        try:
            value = row.get(key)
        except Exception:
            value = getattr(row, key, None)
        text = "" if value is None else str(value).strip()
        if text:
            return text
    return "dòng chưa đặt tên"


def _category_display_label(cat_doc, fallback=""):
    """Tên nhóm vật tư người đọc được, fallback mã nhóm khi chưa đặt tên."""
    for key in ("category_name", "category_code"):
        value = getattr(cat_doc, key, None)
        if value in (None, "") and hasattr(cat_doc, "get"):
            try:
                value = cat_doc.get(key)
            except Exception:
                value = None
        text = "" if value is None else str(value).strip()
        if text:
            return text
    return str(fallback or "").strip()


def _parse_input_vars(raw):
    """Parse input_vars (JSON string hoặc dict/list) → dict.

    AL Bom Item `input_vars` là JSON object {biến phụ: giá trị}.
    AL Quantity Calc Method `input_vars` là JSON list tên biến phụ.
    """
    if raw is None:
        return {}
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, list):
        return {v: "" for v in raw if isinstance(v, str)}
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except (ValueError, TypeError):
            return {}
        if isinstance(parsed, dict):
            return parsed
        if isinstance(parsed, list):
            return {v: "" for v in parsed if isinstance(v, str)}
    return {}


def backfill_input_vars(doc, method=None):
    """doc_events hook — validate/backfill `input_vars` khi save AL Bom Item.

    Phase 1d: với mỗi calc_pattern, đọc `input_vars` (danh sách biến phụ) từ
    AL Quantity Calc Method → đảm bảo `input_vars` của line có đủ key (backfill
    key thiếu = "" để engine dùng fallback). Không xoá biến user đã nhập (engine
    chỉ dùng biến thuộc danh sách pattern → biến lạ bị bỏ qua an toàn).
    """
    if not doc.get("calc_pattern"):
        return
    try:
        pattern = frappe.get_cached_doc(
            "AL Quantity Calc Method", doc.get("calc_pattern"))
    except frappe.DoesNotExistError:
        return
    pattern_vars = _parse_input_vars(pattern.get("input_vars") or [])
    if not pattern_vars:
        return

    current = _parse_input_vars(doc.get("input_vars"))
    changed = False
    for v in pattern_vars:
        if v not in current:
            current[v] = ""
            changed = True
    if changed:
        doc.set("input_vars", json.dumps(current))


def assert_item_rules_hop_le(items):
    """Chặn dòng `mode=Rule` trỏ vào quy tắc SAI LOẠI / không tồn tại.

    VÌ SAO là hàm MODULE-LEVEL dùng chung: Frappe v14 **không** gọi
    `validate()` của dòng con khi lưu chứng từ cha (xem chú thích ở
    `ALBOM.validate` — cùng lý do với `backfill_input_vars`), nên lối đi
    THẬT là `ALBOM.validate()`. Vẫn giữ lời gọi trong `ALBomItem.validate`
    phòng khi Frappe đổi hành vi; cả hai đi qua ĐÚNG hàm này để câu chữ ⛔ bị
    chép làm hai bản rồi trôi lệch.

    Tra `AL Rule` MỘT LƯỢT cho mọi mã cần kiểm (⛔ N+1 theo từng dòng).

    `items`: danh sách dòng (nhận cả `self` của `ALBomItem`).
    """
    targets = []
    for item in (items or []):
        if (item.get("item_selection_mode") or "") != "Rule":
            continue
        rule_code = item.get("item_rule")
        if rule_code:
            targets.append((item, rule_code))
    if not targets:
        return

    codes = sorted({code for _item, code in targets})
    rule_meta = {
        row.get("name"): row
        for row in (frappe.get_all(
            "AL Rule", filters={"name": ["in", codes]},
            fields=["name", "result_type", "rule_name", "is_active"]) or [])
    }

    for item, rule_code in targets:
        row_label = _row_display_label(item)
        meta = rule_meta.get(rule_code) or {}
        if not meta:
            frappe.throw(
                f"Dòng '{row_label}': không tìm thấy quy tắc '{rule_code}' — "
                f"chọn lại quy tắc chọn mã vật tư."
            )
        # Nhãn người-đọc-được: tên quy tắc, fallback mã khi chưa đặt tên.
        rule_label = meta.get("rule_name") or rule_code
        if (meta.get("result_type") or "") != "ITEM":
            frappe.throw(
                f"Dòng '{row_label}': quy tắc \"{rule_label}\" là quy tắc "
                f"tính giá trị, không dùng để chọn mã vật tư. Mở dòng này → "
                f"ô \"Quy tắc chọn mã\": chọn quy tắc có Loại kết quả = "
                f"Mã vật tư."
            )
        active = meta.get("is_active")
        if active is not None and (active == 0 or str(active).strip().lower()
                                   in ("0", "false")):
            frappe.throw(
                f"Dòng '{row_label}': quy tắc \"{rule_label}\" đang tắt nên "
                f"không chọn được mã vật tư. Bật lại quy tắc hoặc chọn quy "
                f"tắc đang dùng."
            )


class ALBomItem(Document):
    """Dòng vật tư thống nhất - Doctype TRUNG TÂM của hệ thống AlumGlass.

    Mỗi dòng đại diện 1 thành phần trong BOM sản phẩm.
    Validation DATA-DRIVEN dựa trên flags của AL Material Category.
    Hỗ trợ: NHOM, KINH, THEP, INOX, VTP, PK, NHUA, GO...
    """

    def validate(self):
        # Phase 1d: backfill input_vars theo calc_pattern (chạy trước khi
        # category check để luôn đồng bộ kể cả line chưa đủ thông tin).
        backfill_input_vars(self)
        # Dòng mới có thể chưa có category (form chỉ chọn slug) ⇒ điền từ
        # slug rồi mới kiểm nhóm + áp mặc định KINH-01 cho dòng kính.
        apply_glass_representative_defaults([self])
        if self.supplier_location:
            self.supplier_location = canonical_supplier_location(
                self.supplier_location)
        if not self.category:
            return
        cat = frappe.get_cached_doc("AL Material Category", self.category)
        row_label = _row_display_label(self)
        cat_label = _category_display_label(cat, self.category)

        # 1. Mã hàng bắt buộc khi mode=Fixed
        if cat.requires_item_code and self.item_selection_mode == "Fixed":
            if not self.item_code:
                frappe.throw(
                    f"Dòng '{row_label}': nhóm vật tư \"{cat_label}\" bắt "
                    f"buộc có Mã hàng khi Cách chọn mã là Mã cố định — chọn "
                    f"mã hàng cho dòng này."
                )

        # 2. Price Base Item đại diện để tra giá composite key
        # Bỏ điều kiện `price_type == "Item Price"`: engine KHÔNG đọc price_type
        # khi tra giá — nó luôn lấy giá theo price_base_item, và khi ô này trống
        # thì lặng lẽ lùi về tra theo item_code (bom_orchestrator.py:1057), làm
        # mất phụ phí composite (màu/xuất xứ/độ dày/bề mặt) gắn trên mã đại diện
        # ⇒ tính thiếu tiền mà không có cảnh báo. Điều kiện cũ cho phép lách cổng
        # này bằng cách đổi price_type sang Rule/Fixed — 2 giá trị chưa từng có
        # mã nào xử lý.
        if cat.requires_price_base_item:
            if not self.price_base_item:
                frappe.throw(
                    f"Dòng '{row_label}': nhóm vật tư \"{cat_label}\" bắt "
                    f"buộc chọn Mã hàng đại diện tra giá. Chọn mã hàng đại "
                    f"diện dùng chung cho dòng nhôm (nơi gắn bảng giá theo "
                    f"màu, xuất xứ, độ dày, bề mặt) — không phải mã hàng của "
                    f"chính dòng này; các dòng nhôm khác trong bộ thường dùng "
                    f"đúng mã đó."
                )

        # 3. Glass Master cho dòng KINH — KHÔNG bắt buộc nữa (V6 P11).
        # `default_glass_master` chỉ là mã MẶC ĐỊNH. Khi để trống, kính thực tế
        # được user chọn theo TỪNG vị trí trong dialog "Kính theo vị trí"
        # (glass_groups → glass_master_map) lúc lập báo giá/sản xuất — engine
        # đọc lại ở B2 (bom_orchestrator) để lấy glass_thick/glass_type.
        # Không thể set cứng 1 mã trong AL BOM vì số loại kính thực tế quá
        # lớn; ép buộc mã mặc định sẽ chặn save cấu hình dòng kính "chọn sau".
        # An toàn: user KHÔNG chọn trong dialog → glass_thick=0/glass_type=""
        # hiển thị rõ ở kết quả (bắt lỗi được, không âm thầm sai).

        # 4. Dòng tích «Kính đại diện» phải trỏ mã kính đại diện
        assert_representative_glass_items([self])

        # 5. Qty Formula
        if not self.qty:
            frappe.throw(
                f"Dòng '{row_label}': Công thức số lượng là bắt buộc — nhập "
                f"công thức ở ô \"Công thức số lượng\".")

        # 6. Rule Mode validation
        if self.item_selection_mode == "Rule":
            if not self.item_rule:
                frappe.throw(
                    f"Dòng '{row_label}': Quy tắc chọn mã là bắt buộc khi "
                    f"Cách chọn mã = Theo quy tắc"
                )
            # `AL Rule` gộp 2 loại rule; ô Quy tắc chọn mã chỉ dùng được rule
            # trả MÃ VẬT TƯ (result_type = ITEM) và đang bật. Chặn ngay lúc
            # Lưu, nói rõ tên quy tắc + việc cần làm.
            #
            # ⚠ Frappe v14 KHÔNG gọi validate() dòng con khi lưu cha ⇒ trên
            # thực tế cổng này chạy ở `ALBOM.validate()`. Giữ lời gọi ở đây
            # phòng khi Frappe đổi hành vi; cả hai đi qua CÙNG hàm
            # `assert_item_rules_hop_le` để câu chữ ⛔ trôi lệch.
            assert_item_rules_hop_le([self])

    def before_save(self):
        """Tự động fill category & line_name từ Slug Library."""
        if self.slug:
            try:
                slug_doc = frappe.get_cached_doc("AL Slug Library", self.slug)
                if not self.category:
                    self.category = slug_doc.category
                if not self.line_name:
                    self.line_name = slug_doc.label
            except frappe.DoesNotExistError:
                pass


@frappe.whitelist()
def get_slug_info(slug):
    """Trả về thông tin Slug để client tự fill."""
    if not slug:
        return {}
    doc = frappe.get_cached_doc("AL Slug Library", slug)
    is_glass = 1 if _glass_category_codes([doc.category]) else 0
    return {
        "category": doc.category,
        "line_name": doc.label,
        "is_glass": is_glass,
        "glass_representative_default": (
            get_default_glass_representative_code() if is_glass else ""),
    }


#: Decorator lọc đầu vào có sẵn trên Frappe thật; fallback no-op cho bản stub
#: test cũ (chưa khai decorator này) — ⛔ làm yếu bảo mật trên site thật.
_sanitize_search_inputs = getattr(
    frappe, "validate_and_sanitize_search_inputs", lambda fn: fn)


@frappe.whitelist()
@_sanitize_search_inputs
def glass_representative_item_query(doctype, txt, searchfield, start, page_len,
                                    filters, as_dict=False):
    """Server-side query cho ô «Mã hàng» khi dòng BOM tích «Kính đại diện».

    Chỉ trả Item có `al_is_glass_representative = 1` (các mã `KINH-01` …
    `KINH-10`). Contract giống `erpnext.controllers.queries.item_query`:
    `(doctype, txt, searchfield, start, page_len, filters, as_dict)`.
    """
    txt = (txt or "").strip()
    try:
        if not frappe.get_meta("Item").has_field("al_is_glass_representative"):
            return []
    except Exception:
        pass
    # Lọc `txt` TRONG CÂU SQL trước LIMIT — nếu lọc sau thì danh mục vượt
    # page_len sẽ không bao giờ tìm thấy mã nằm ngoài trang đầu.
    query_kwargs = {}
    if txt:
        pattern = "%" + txt + "%"
        query_kwargs["or_filters"] = [
            ["name", "like", pattern],
            ["item_name", "like", pattern],
        ]
    items = frappe.get_all(
        "Item",
        filters={
            "al_is_glass_representative": 1,
            "disabled": 0,
            "has_variants": 0,
        },
        fields=["name", "item_name"],
        order_by="name",
        limit_start=max(int(start or 0), 0),
        limit_page_length=page_len,
        **query_kwargs,
    ) or []
    rows = [
        {"name": row.get("name"), "item_name": row.get("item_name") or ""}
        for row in items
    ]
    if as_dict:
        return rows
    return [(row["name"], row["item_name"]) for row in rows]


@frappe.whitelist()
def get_category_requirements(category_code):
    """Trả về requirement flags cho client-side validation."""
    if not category_code:
        return {}
    cat = frappe.get_cached_doc("AL Material Category", category_code)
    return {
        "requires_item_code": cat.requires_item_code,
        "requires_price_base_item": cat.requires_price_base_item,
        "requires_glass_master": cat.requires_glass_master,
        "has_weight": cat.has_weight,
        "has_dimensions": cat.has_dimensions,
        "default_calc_pattern": cat.default_calc_pattern,
        "default_cost_bucket": cat.default_cost_bucket,
    }
