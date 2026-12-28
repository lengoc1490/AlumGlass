"""Dữ liệu mẫu bộ phụ kiện Draho theo lựa chọn (Owner 2026-12-15, §12.2-12.7).

Một nguồn duy nhất cho cả `seed_demo_data.seed_all()` (site mới) lẫn patch
`v1_0.seed_accessory_selection_draho` (site đã seed trước đây) — tránh hai bản
dữ liệu trôi lệch nhau.

GIÁ MẪU — suy ra từ tổng tiền §12.5 (bản gốc thiếu cột đơn giá từng mã):
  · 5 dòng cố định (không lựa chọn) = 121.360; chọn Tay nắm cửa đi thêm
    MZS20 = 301.360 (MZS20 là dòng theo lựa chọn, ⛔ phải dòng luôn có)
  · Đơn điểm + Bản lề Cối = 995.900 · Đơn điểm + Bản lề 3D = 1.122.860
  · Đa điểm + Bản lề Cối = 1.045.980 · Đa điểm + Bản lề 3D = 1.172.940
  · LHD63-L x 3 = 352.230 (đơn giá 117.410) ⇒ LHD63-R = LHD63-L = 117.410
  · Đa điểm + 3D trừ LHD63-L = 820.710
Các đơn giá dưới đây được chọn để thoả ĐỒNG THỜI mọi ràng buộc trên; không
phải bảng giá gốc của khách. Tay nắm chữ D (T-MLS03-L\\LCNH02) chưa có giá
trong spec — tạm đặt bằng Tay nắm cửa đi (180.000) để hai lựa chọn tay nắm
cùng tổng tiền khi các lựa chọn khác giữ nguyên.

Lưu ý dấu `\\` trong mã `T-MLS03-L\\LCNH02`: phải viết chuỗi thô (raw string)
`r"T-MLS03-L\\LCNH02"` trong Python để không bị hiểu thành ký tự thoát.
"""

DRAHO_BRAND = "DRAHO"
DRAHO_PRODUCT_TYPE = "DOOR"
DRAHO_VARIABLE_SET = "VS-CDMQ"
DRAHO_ACCESSORY_SET_CODE = "ACC-CDMQ-2C-DRAHO"
DRAHO_ACCESSORY_SET_NAME = "Bộ PK Cửa đi 2 cánh — Draho (theo lựa chọn)"
BOM_CODE = "BOM-CDMQ-2C"
OLD_ACCESSORY_SET_CODE = "ACC-CDMQ-2C"
PRICE_LIST = "Standard Selling"

#: Ba biến Select người dùng nhập (không default) — nhóm hiển thị «Phụ kiện»
#: để hộp thoại báo giá đưa vào vùng «Tham số phụ kiện».
SELECTION_VARIABLES = (
    {
        "var_name": "loai_khoa",
        "var_label": "Loại khóa",
        "select_options": "Khóa đơn điểm\nKhóa đa điểm",
        "description": "Loại khóa dùng cho bộ phụ kiện — người báo giá chọn khi tính giá.",
    },
    {
        "var_name": "loai_ban_le",
        "var_label": "Loại bản lề",
        "select_options": "Bản lề Cối\nBản lề 3D",
        "description": "Loại bản lề dùng cho bộ phụ kiện — người báo giá chọn khi tính giá.",
    },
    {
        "var_name": "loai_tay_nam",
        "var_label": "Loại tay nắm",
        "select_options": "Tay nắm cửa đi\nTay nắm chữ D",
        "description": "Loại tay nắm dùng cho bộ phụ kiện — người báo giá chọn khi tính giá.",
    },
)

#: slug mới trên AL Slug Library (category PK — phụ kiện).
DRAHO_SLUGS = (
    ("than_khoa_don", "Thân khóa đơn điểm", "PK"),
    ("than_khoa_da", "Thân khóa đa điểm", "PK"),
    ("diem_khoa_bien", "Điểm khóa biên", "PK"),
    ("vau_ham", "Vấu hàm", "PK"),
    ("ban_le_coi", "Bản lề cối", "PK"),
    ("ban_le_3d_r", "Bản lề 3D phải", "PK"),
    ("ban_le_3d_l", "Bản lề 3D trái", "PK"),
    ("tay_nam_cua_di", "Tay nắm cửa đi", "PK"),
    ("tay_nam_chu_d", "Tay nắm chữ D", "PK"),
    ("mieng_khoa", "Miếng khóa", "PK"),
    ("loi_khoa", "Lõi khóa", "PK"),
    ("chot_canh_phu_1", "Chốt cánh phụ 1", "PK"),
    ("chot_canh_phu_2", "Chốt cánh phụ 2", "PK"),
    ("ham_chot", "Hàm chốt", "PK"),
)

#: Item Draho — (mã, tên, nhóm hàng, hãng, đơn vị tính).
DRAHO_ITEMS = (
    ("MSC28/II", "Thân khóa đơn điểm Draho MSC28/II", "ACCESSORY", "DRAHO", "Nos"),
    ("MSC28/I", "Thân khóa đa điểm Draho MSC28/I", "ACCESSORY", "DRAHO", "Nos"),
    ("N40", "Điểm khóa biên Draho N40", "ACCESSORY", "DRAHO", "Nos"),
    ("SK37", "Vấu hàm Draho SK37", "ACCESSORY", "DRAHO", "Nos"),
    ("T-MJ06", "Bản lề cối Draho T-MJ06", "ACCESSORY", "DRAHO", "Nos"),
    ("LHD63-R", "Bản lề 3D phải Draho LHD63-R", "ACCESSORY", "DRAHO", "Nos"),
    ("LHD63-L", "Bản lề 3D trái Draho LHD63-L", "ACCESSORY", "DRAHO", "Nos"),
    ("MZS20", "Tay nắm cửa đi Draho MZS20", "ACCESSORY", "DRAHO", "Nos"),
    (r"T-MLS03-L\LCNH02", "Tay nắm chữ D Draho T-MLS03-L\\LCNH02",
     "ACCESSORY", "DRAHO", "Nos"),
    ("AMS26-9A", "Miếng khóa Draho AMS26-9A", "ACCESSORY", "DRAHO", "Nos"),
    ("KIL3247/T", "Lõi khóa Draho KIL3247/T", "ACCESSORY", "DRAHO", "Nos"),
    ("SCX500B", "Chốt cánh phụ 1 Draho SCX500B", "ACCESSORY", "DRAHO", "Nos"),
    ("SCX220B", "Chốt cánh phụ 2 Draho SCX220B", "ACCESSORY", "DRAHO", "Nos"),
    ("SK30A", "Hàm chốt Draho SK30A", "ACCESSORY", "DRAHO", "Nos"),
)

#: Đơn giá mẫu (VND) — xem giải thích đầu tệp.
DRAHO_PRICES = {
    "MSC28/II": 117040,
    "MSC28/I": 117040,
    "N40": 15000,
    "SK37": 10040,
    "T-MJ06": 96250,
    "LHD63-R": 117410,
    "LHD63-L": 117410,
    "MZS20": 180000,
    r"T-MLS03-L\LCNH02": 180000,
    "AMS26-9A": 40000,
    "KIL3247/T": 30000,
    "SCX500B": 21000,
    "SCX220B": 18000,
    "SK30A": 12360,
}

#: 14 dòng bộ phụ kiện (slug, mã hàng, số lượng, nhóm lựa chọn, lựa chọn).
#: Nhóm lựa chọn để trống = dòng luôn tính. Các dòng cùng nhóm đứng liền nhau để
#: lưới hiển thị theo nhóm.
DRAHO_ACCESSORY_ROWS = (
    ("than_khoa_don", "MSC28/II", 1, "loai_khoa", "Khóa đơn điểm"),
    ("than_khoa_da", "MSC28/I", 1, "loai_khoa", "Khóa đa điểm"),
    ("diem_khoa_bien", "N40", 2, "loai_khoa", "Khóa đa điểm"),
    ("vau_ham", "SK37", 2, "loai_khoa", "Khóa đa điểm"),
    ("ban_le_coi", "T-MJ06", 6, "loai_ban_le", "Bản lề Cối"),
    ("ban_le_3d_r", "LHD63-R", 3, "loai_ban_le", "Bản lề 3D"),
    ("ban_le_3d_l", "LHD63-L", 3, "loai_ban_le", "Bản lề 3D"),
    ("tay_nam_cua_di", "MZS20", 1, "loai_tay_nam", "Tay nắm cửa đi"),
    ("tay_nam_chu_d", r"T-MLS03-L\LCNH02", 1, "loai_tay_nam",
     "Tay nắm chữ D"),
    ("mieng_khoa", "AMS26-9A", 1, "", ""),
    ("loi_khoa", "KIL3247/T", 1, "", ""),
    ("chot_canh_phu_1", "SCX500B", 1, "", ""),
    ("chot_canh_phu_2", "SCX220B", 1, "", ""),
    ("ham_chot", "SK30A", 1, "", ""),
)


def combo_total(loai_khoa="Khóa đơn điểm", loai_ban_le="Bản lề Cối",
                loai_tay_nam="Tay nắm cửa đi"):
    """Tổng tiền (VND) một tổ hợp lựa chọn, tính từ chính bảng dữ liệu mẫu.

    Hàm THUẦN (không chạm DB) — test đối chiếu §12.5 dùng chính công thức này,
    ⛔ chép tay bảng giá sang test.
    """
    chosen = {
        "loai_khoa": loai_khoa,
        "loai_ban_le": loai_ban_le,
        "loai_tay_nam": loai_tay_nam,
    }
    total = 0
    for _slug, item_code, qty, group, value in DRAHO_ACCESSORY_ROWS:
        if group and chosen.get(group) != value:
            continue
        total += int(qty) * int(DRAHO_PRICES[item_code])
    return total


def _fr():
    import frappe
    return frappe


def _insert(fr, values):
    doc = fr.get_doc(values)
    doc.insert(ignore_permissions=True)
    return doc


def ensure_master_data():
    """Tạo Hãng DRAHO, nhóm hàng ACCESSORY, đơn vị Nos nếu còn thiếu."""
    fr = _fr()
    created = {}
    if not fr.db.exists("Brand", DRAHO_BRAND):
        _insert(fr, {"doctype": "Brand", "brand": DRAHO_BRAND})
        created["brand"] = True
    if not fr.db.exists("Item Group", "ACCESSORY"):
        _insert(fr, {
            "doctype": "Item Group",
            "item_group_name": "ACCESSORY",
            "parent_item_group": "All Item Groups",
            "is_group": 0,
        })
        created["item_group"] = True
    if not fr.db.exists("UOM", "Nos"):
        _insert(fr, {"doctype": "UOM", "uom_name": "Nos"})
        created["uom"] = True
    from alumglass.setup.product_uom import ensure_product_uom
    if ensure_product_uom():
        created["product_uom"] = True
    return created


def ensure_slugs():
    """Thêm các mã dòng mới vào AL Slug Library (idempotent)."""
    fr = _fr()
    created = []
    for slug, label, category in DRAHO_SLUGS:
        if fr.db.exists("AL Slug Library", slug):
            continue
        _insert(fr, {
            "doctype": "AL Slug Library",
            "slug": slug,
            "label": label,
            "category": category,
        })
        created.append(slug)
    return created


def ensure_variables():
    """Thêm 3 biến Select «Loại khóa / Loại bản lề / Loại tay nắm» (idempotent)."""
    fr = _fr()
    created = []
    for spec in SELECTION_VARIABLES:
        name = spec["var_name"]
        if fr.db.exists("AL Variable Library", name):
            continue
        _insert(fr, {
            "doctype": "AL Variable Library",
            "var_name": name,
            "var_label": spec["var_label"],
            "var_type": "Select",
            "select_options": spec["select_options"],
            "default_value": "",
            "group_label": "Phụ kiện",
            "usage": "Người dùng nhập",
            "is_system": 0,
            "is_input": 1,
            "description": spec["description"],
        })
        created.append(name)
    return created


def ensure_variable_set_items():
    """Gắn 3 biến lựa chọn vào bộ biến `VS-CDMQ` (bắt buộc, không default)."""
    fr = _fr()
    if not fr.db.exists("AL Variable Set", DRAHO_VARIABLE_SET):
        return []
    doc = fr.get_doc("AL Variable Set", DRAHO_VARIABLE_SET)
    existing = set()
    next_sort = 110
    for row in (doc.get("items") or []):
        getter = getattr(row, "get", None)
        var_name = (getter("variable", "") if callable(getter)
                    else getattr(row, "variable", ""))
        if var_name:
            existing.add(var_name)
        try:
            sort_order = int((getter("sort_order", 0) if callable(getter)
                              else getattr(row, "sort_order", 0)) or 0)
            next_sort = max(next_sort, sort_order)
        except (TypeError, ValueError):
            pass
    added = []
    for spec in SELECTION_VARIABLES:
        name = spec["var_name"]
        if name in existing:
            continue
        next_sort += 10
        doc.append("items", {
            "variable": name,
            "var_label": spec["var_label"],
            "var_type": "Select",
            "select_options": spec["select_options"],
            "default_value": "",
            "sort_order": next_sort,
            "is_required": 1,
        })
        added.append(name)
    if added:
        doc.save(ignore_permissions=True)
    return added


def ensure_items():
    """Tạo Item Draho (nhóm ACCESSORY, hãng DRAHO, đơn vị Nos) nếu chưa có."""
    fr = _fr()
    created = []
    for code, item_name, item_group, brand, uom in DRAHO_ITEMS:
        if fr.db.exists("Item", code):
            continue
        _insert(fr, {
            "doctype": "Item",
            "item_code": code,
            "item_name": item_name,
            "item_group": item_group,
            "brand": brand,
            "stock_uom": uom,
            "weight_per_unit": 0,
            "is_stock_item": 1,
        })
        created.append(code)
    return created


def ensure_item_prices():
    """Tạo dòng giá Standard Selling cho từng mã Draho nếu chưa có."""
    fr = _fr()
    created = []
    for code, _name, _group, _brand, _uom in DRAHO_ITEMS:
        exists = fr.db.exists("Item Price", {
            "item_code": code,
            "price_list": PRICE_LIST,
        })
        if exists:
            continue
        _insert(fr, {
            "doctype": "Item Price",
            "item_code": code,
            "price_list": PRICE_LIST,
            "price_list_rate": DRAHO_PRICES[code],
            "currency": "VND",
            "buying": 0,
            "selling": 1,
        })
        created.append(code)
    return created


def ensure_accessory_set():
    """Tạo bộ phụ kiện mẫu `ACC-CDMQ-2C-DRAHO` (14 dòng) nếu chưa có."""
    fr = _fr()
    if fr.db.exists("AL Accessory Set", DRAHO_ACCESSORY_SET_CODE):
        return False
    doc = fr.get_doc({
        "doctype": "AL Accessory Set",
        "set_code": DRAHO_ACCESSORY_SET_CODE,
        "set_name": DRAHO_ACCESSORY_SET_NAME,
        "product_type": DRAHO_PRODUCT_TYPE,
        "variable_set": DRAHO_VARIABLE_SET,
        "uom": "Bộ",
    })
    item_uoms = {row[0]: row[4] for row in DRAHO_ITEMS}
    for slug, item_code, qty, group, value in DRAHO_ACCESSORY_ROWS:
        doc.append("items", {
            "slug": slug,
            "item_code": item_code,
            "qty": qty,
            "selection_group": group,
            "selection_value": value,
            "is_required": 0,
            "uom": item_uoms.get(item_code) or "Nos",
        })
    doc.insert(ignore_permissions=True)
    return True


def assign_default_accessory_set():
    """Trỏ AL BOM BOM-CDMQ-2C sang bộ Draho nếu đang để bộ cũ hoặc trống.

    AL Bom Set đã gộp vào AL BOM — `default_accessory_set` nằm ngay trên BOM.
    """
    fr = _fr()
    if not fr.db.exists("AL BOM", BOM_CODE):
        return False
    current = fr.db.get_value(
        "AL BOM", BOM_CODE, "default_accessory_set")
    if current not in (None, "", OLD_ACCESSORY_SET_CODE):
        return False
    fr.db.set_value(
        "AL BOM", BOM_CODE, "default_accessory_set",
        DRAHO_ACCESSORY_SET_CODE, update_modified=False)
    return True


def ensure_all():
    """Chạy toàn bộ bước tạo dữ liệu mẫu Draho (idempotent)."""
    return {
        "master_data": ensure_master_data(),
        "slugs": ensure_slugs(),
        "variables": ensure_variables(),
        "variable_set_items": ensure_variable_set_items(),
        "items": ensure_items(),
        "item_prices": ensure_item_prices(),
        "accessory_set": ensure_accessory_set(),
        "assigned_bom": assign_default_accessory_set(),
    }
