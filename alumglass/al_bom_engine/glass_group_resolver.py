"""Glass group rep resolver — DÙNG CHUNG giữa api.get_variable_set_for_bom
(dựng dialog "Kính theo vị trí") và engine.BomOrchestrator (đọc lại lựa chọn
kính user đã lưu). Tách riêng để 2 nơi KHÔNG BAO GIỜ lệch công thức tính khoá
`rep` — nếu lệch, `glass_master_map` lưu từ dialog sẽ không khớp key khi
engine tra cứu lúc tính giá → chọn kính không có tác dụng (tái phát y hệt bug
glass_master_map trước đây).

Mô hình dữ liệu (từ 2026-12-21):
- Dòng kính trong BOM có thể mang một **mã kính đại diện** (`KINH-01`…): mã
  này CHỈ là khoá nhóm để dialog render một trường chọn kính cho mỗi mã đại
  diện có trong BOM. Nó KHÔNG phải một AL Glass Master và không có giá.
- Người dùng chọn **mã kính thực tế** trong AL Glass Master (mã chuẩn
  `glass_code`, KHÔNG có mã đại diện). Lựa chọn lưu ở `glass_master_map` theo
  khoá `rep` = mã đại diện của dòng.
- Từ mã kính thực tế đó mới tra AL Glass Master để lấy thông số kính, Item
  code dùng tính giá (`AL Glass Master.item_code`) và tra keo/nẹp/NVL theo
  rule engine.
- Dữ liệu cũ có thể lưu lựa chọn theo khoá `__slug__<slug>`: đọc dự phòng để
  không mất lựa chọn đã nhập trước khi đổi mô hình.
"""
import frappe

# Đủ dùng cho cả dialog (mã/tên/thông số) lẫn engine (item_code để tra giá).
GLASS_MASTER_FIELDS = [
    "name", "glass_code", "glass_name", "total_thick_mm",
    "glass_type", "max_area_m2", "item_code",
]


def _clean_code(value):
    return str(value or "").strip()


def fetch_glass_category_codes(category_codes):
    """{category} có requires_glass_master=1 — NGUỒN DUY NHẤT nhận diện
    "category kính" (thay hardcode "KINH"). Dùng chung bom_orchestrator.py
    (2 chỗ) + api/__init__.py (glass_groups) — 3 nơi KHÔNG bao giờ lệch.
    """
    if not category_codes:
        return set()
    return {
        mc["name"] for mc in frappe.get_all(
            "AL Material Category",
            filters={"name": ("in", list(set(category_codes))),
                     "requires_glass_master": 1},
            fields=["name"],
        )
    }


def is_representative_glass(item):
    """Dòng BOM có tích «Kính đại diện» hay không (chấp nhận bool/0-1/chuỗi)."""
    if not isinstance(item, dict):
        try:
            item = item or {}
            value = item.get("is_representative_glass")
        except Exception:
            value = getattr(item, "is_representative_glass", 0)
    else:
        value = item.get("is_representative_glass")
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    return str(value or "").strip().lower() in ("1", "true", "yes", "on")


def glass_group_rep(item):
    """Rep key nhóm/chọn kính theo vị trí cho 1 dòng AL Bom Item (category=KINH).

    - Dòng «Kính đại diện» (`is_representative_glass = 1`): rep = CHÍNH
      `item_code` của dòng (VD `KINH-01`). Nhờ vậy BOM có bao nhiêu mã kính
      đại diện thì dialog render bấy nhiêu trường, và mọi dòng dùng cùng mã đại
      diện dùng chung một lựa chọn kính thực tế. KHÔNG fallback
      `default_glass_master` cho dòng đại diện vì mã đại diện mới là định danh
      người dùng chọn.
    - Dòng thường có `default_glass_master`: rep = mã AL Glass Master thật đã
      cấu hình sẵn (is_real_master=True) — giữ tương thích hành vi cũ.
    - Còn lại: rep = `__slug__<slug>` — mỗi vị trí một lựa chọn độc lập.

    Returns:
        (rep: str, is_real_master: bool)
    """
    if is_representative_glass(item):
        rep = _clean_code((item or {}).get("item_code"))
        if rep:
            return rep, False
        # Dòng đại diện thiếu item_code (dữ liệu lỗi) vẫn cần khoá riêng theo
        # vị trí để không gộp chung thành một trường vô danh.
        slug = (item or {}).get("slug") or ""
        return "__slug__%s" % slug, False

    rep = _clean_code((item or {}).get("default_glass_master"))
    if rep:
        return rep, True
    slug = (item or {}).get("slug") or ""
    return "__slug__%s" % slug, False


def glass_rep_candidates(item):
    """Các khoá có thể chứa lựa chọn kính của dòng (ưu tiên rep hiện tại).

    Thêm khoá cũ `__slug__<slug>` để đọc dự phòng `glass_master_map` đã lưu
    theo mô hình trước 2026-12-21 (khi dòng đại diện dùng slug làm rep).
    """
    rep, _ = glass_group_rep(item)
    keys = [rep] if rep else []
    slug = _clean_code((item or {}).get("slug"))
    if slug:
        legacy = "__slug__%s" % slug
        if legacy not in keys:
            keys.append(legacy)
        if slug not in keys:
            keys.append(slug)
    return keys


def saved_glass_selection(item, glass_map):
    """Mã kính người dùng đã chọn cho dòng (tra theo rep, rồi khoá cũ)."""
    if not isinstance(glass_map, dict):
        return ""
    for key in glass_rep_candidates(item):
        code = _clean_code(glass_map.get(key))
        if code:
            return code
    return ""


def glass_default_code(item):
    """Mã kính mặc định của dòng BOM khi chưa chọn theo vị trí.

    LUÔN rỗng: dòng kính đại diện KHÔNG còn coi `item_code` (KINH-xx) là mã
    kính thật để tra giá — người dùng phải chọn mã kính thực tế trong AL Glass
    Master. Dòng thường đã có `default_glass_master` xử lý qua `glass_group_rep`.
    """
    return ""


def _index_glass_master(by_name, alias, rec):
    """Đưa một bản ghi AL Glass Master vào 2 bảng tra (mã chuẩn + bí danh)."""
    if not isinstance(rec, dict):
        return
    name = _clean_code(rec.get("name")) or _clean_code(rec.get("glass_code"))
    if not name:
        return
    spec = dict(rec)
    spec["name"] = name
    if not _clean_code(spec.get("glass_code")):
        spec["glass_code"] = name
    by_name[name] = spec
    alias[name] = name
    for key in (spec.get("glass_code"), spec.get("item_code")):
        key = _clean_code(key)
        if key:
            alias.setdefault(key, name)
            alias.setdefault(key.lower(), name)
    alias.setdefault(name.lower(), name)


def index_glass_masters(records):
    """Dựng `(by_name, alias)` từ danh sách bản ghi AL Glass Master đã đọc."""
    by_name, alias = {}, {}
    for rec in (records or []):
        _index_glass_master(by_name, alias, rec)
    return by_name, alias


def fetch_glass_masters(codes):
    """Nạp batch AL Glass Master theo danh sách mã người dùng/BOM đưa vào.

    Trả `(by_name, alias)`:
    - `by_name`: mã chuẩn (name = glass_code) → spec đầy đủ (`GLASS_MASTER_FIELDS`)
    - `alias`: mọi cách viết khớp (name, glass_code, item_code, không phân biệt
      hoa thường) → mã chuẩn trong `by_name`.

    Tra lần lượt theo `name` (chuẩn Frappe Link), rồi `glass_code`, rồi
    `item_code` để không bỏ sót dữ liệu cũ đặt tên bản ghi khác mã chuẩn.
    """
    wanted = []
    for code in (codes or []):
        code = _clean_code(code)
        if code and code not in wanted:
            wanted.append(code)
    by_name, alias = {}, {}
    if not wanted:
        return by_name, alias

    queries = [
        "name",
        "glass_code",
        "item_code",
    ]
    for idx, field in enumerate(queries):
        if idx == 0:
            remaining = list(wanted)
        else:
            remaining = [c for c in wanted if c not in alias]
        if not remaining:
            break
        try:
            rows = frappe.get_all(
                "AL Glass Master",
                filters={field: ("in", remaining)},
                fields=GLASS_MASTER_FIELDS,
            ) or []
        except Exception:
            # Site dữ liệu cũ chưa có cột (vd item_code) — bỏ qua lượt đó,
            # vẫn tra được bằng các cột còn lại.
            rows = []
        for rec in rows:
            _index_glass_master(by_name, alias, rec)
    return by_name, alias


def lookup_glass_master(code, by_name, alias):
    """Trả spec AL Glass Master khớp `code` (hoặc None).

    Ưu tiên khớp đúng mã chuẩn, rồi bí danh (glass_code/item_code), cuối cùng
    so không phân biệt hoa thường để người dùng gõ sai hoa thường vẫn chọn
    đúng mã thật.
    """
    code = _clean_code(code)
    if not code:
        return None
    canonical = alias.get(code)
    if canonical and canonical in by_name:
        return by_name[canonical]
    lower = code.lower()
    canonical = alias.get(lower)
    if canonical and canonical in by_name:
        return by_name[canonical]
    if code in by_name:
        return by_name[code]
    for name, spec in by_name.items():
        if name.lower() == lower:
            return spec
    return None


def glass_master_price_code(spec, fallback=""):
    """Mã Item dùng tra giá cho một bản ghi AL Glass Master.

    Ưu tiên `AL Glass Master.item_code` (mã Item kính thực tế); dữ liệu/test
    thiếu `item_code` thì dùng chính mã kính chuẩn (tương thích cũ).
    """
    if isinstance(spec, dict):
        return (_clean_code(spec.get("item_code"))
                or _clean_code(spec.get("name"))
                or _clean_code(spec.get("glass_code"))
                or _clean_code(fallback))
    return _clean_code(spec) or _clean_code(fallback)
