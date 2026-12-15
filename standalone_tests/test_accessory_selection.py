"""Standalone test — §12.2-12.7 bộ phụ kiện theo lựa chọn (Owner 2026-12-15).

Phủ:
  (1) Dữ liệu mẫu Draho: 14 dòng, 3 biến Select, 4 tổng tiền §12.5 + ràng buộc
      §12.7 (LHD63-L x 3 = 352.230; Đa điểm + 3D trừ LHD63-L = 820.710), giá seed
      dùng chung một nguồn.
  (2) Validate `AL Accessory Set`: thiếu 1 cột / biến không Select / giá trị
      ngoài danh sách ⇒ throw; cảnh báo option chưa có dòng, bộ/Bộ BOM chưa
      gắn bộ biến hoặc thiếu biến, slug trùng ⇒ một msgprint cam.
  (3) Engine `_load_accessories`: lọc khớp/không khớp, thiếu lựa chọn (chặn
      tính bằng lỗi structured + báo đúng câu), một cột trống, ghi trace.
  (4) Seed (`seed_demo_data`) tạo biến Select trong VS-CDMQ + bộ Draho 14 dòng
      và trỏ BS-CDMQ-2C.default_accessory_set; patch idempotent tạo đủ dữ liệu
      cho site cũ.

CÁCH CHẠY (không cần site):
    PYTHONPATH=/home/nxc/myfrappe/apps/formula_builder:/home/nxc/myfrappe/apps/alumglass \\
        python3 standalone_tests/test_accessory_selection.py
"""
import importlib
import importlib.util
import os
import sys
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
_APPS_ROOT = os.path.dirname(_REPO_ROOT)
for _path in (_HERE, _REPO_ROOT, os.path.join(_APPS_ROOT, "formula_builder")):
    if _path and os.path.isdir(_path) and _path not in sys.path:
        sys.path.insert(0, _path)

import test_phase_b_fbmax as base

STUB = base._STUB
FakeDoc = base.FakeDoc
BomOrchestrator = base.BomOrchestrator

from alumglass.al_bom_engine.doctype.al_accessory_set.al_accessory_set import (
    ALAccessorySet,
)
from alumglass.setup import accessory_draho as draho


# ═══════════════════════════════════════════════════════════════════
# (1) Dữ liệu mẫu Draho + giá §12.5 / §12.7
# ═══════════════════════════════════════════════════════════════════
def test_draho_du_14_dong_va_bien_select():
    assert len(draho.DRAHO_ACCESSORY_ROWS) == 14, len(draho.DRAHO_ACCESSORY_ROWS)
    rows = {row[0]: row for row in draho.DRAHO_ACCESSORY_ROWS}
    for slug in ("tay_nam_cua_di", "tay_nam_chu_d"):
        assert slug in rows, slug
    assert rows["tay_nam_cua_di"][1] == "MZS20"
    assert rows["tay_nam_chu_d"][1] == r"T-MLS03-L\LCNH02"
    assert rows["tay_nam_cua_di"][3:] == ("loai_tay_nam", "Tay nắm cửa đi")
    assert rows["tay_nam_chu_d"][3:] == ("loai_tay_nam", "Tay nắm chữ D")
    # Chữ A cố ý không có trong bộ; khóa sò chưa có mã/giá (chưa bịa).
    all_text = " ".join(str(cell) for row in draho.DRAHO_ACCESSORY_ROWS
                        for cell in row)
    assert "chữ A" not in all_text and "khóa sò" not in all_text.lower()
    # Mọi mã dòng có trong Item + Item Price; 3 biến Select đúng nhãn/options.
    row_codes = {row[1] for row in draho.DRAHO_ACCESSORY_ROWS}
    assert row_codes == {item[0] for item in draho.DRAHO_ITEMS}
    assert row_codes == set(draho.DRAHO_PRICES)
    assert len(draho.DRAHO_SLUGS) == 14
    specs = {spec["var_name"]: spec for spec in draho.SELECTION_VARIABLES}
    assert set(specs) == {"loai_khoa", "loai_ban_le", "loai_tay_nam"}
    assert specs["loai_khoa"]["var_label"] == "Loại khóa"
    assert specs["loai_khoa"]["select_options"] == (
        "Khóa đơn điểm\nKhóa đa điểm")
    assert specs["loai_ban_le"]["var_label"] == "Loại bản lề"
    assert specs["loai_ban_le"]["select_options"] == "Bản lề Cối\nBản lề 3D"
    assert specs["loai_tay_nam"]["var_label"] == "Loại tay nắm"
    assert specs["loai_tay_nam"]["select_options"] == (
        "Tay nắm cửa đi\nTay nắm chữ D")


def test_draho_bang_gia_thoa_tong_tien_12_5_va_12_7():
    # 5 dòng cố định = 121.360; thêm Tay nắm cửa đi MZS20 (khi chọn) = 301.360.
    fixed = 0
    for _slug, code, qty, group, _value in draho.DRAHO_ACCESSORY_ROWS:
        if not group and code != "MZS20":
            fixed += int(qty) * draho.DRAHO_PRICES[code]
    assert fixed == 121360, fixed
    always_with_handle = fixed + draho.DRAHO_PRICES["MZS20"]
    assert always_with_handle == 301360, always_with_handle

    assert draho.combo_total(
        "Khóa đơn điểm", "Bản lề Cối", "Tay nắm cửa đi") == 995900
    assert draho.combo_total(
        "Khóa đơn điểm", "Bản lề 3D", "Tay nắm cửa đi") == 1122860
    assert draho.combo_total(
        "Khóa đa điểm", "Bản lề Cối", "Tay nắm cửa đi") == 1045980
    assert draho.combo_total(
        "Khóa đa điểm", "Bản lề 3D", "Tay nắm cửa đi") == 1172940

    # §12.7
    assert 3 * draho.DRAHO_PRICES["LHD63-L"] == 352230
    assert draho.DRAHO_PRICES["LHD63-R"] == draho.DRAHO_PRICES["LHD63-L"]
    assert (draho.combo_total("Khóa đa điểm", "Bản lề 3D", "Tay nắm cửa đi")
            - 3 * draho.DRAHO_PRICES["LHD63-L"]) == 820710
    # Tay nắm chữ D chưa có giá spec — tạm bằng cửa đi, nêu rõ giả định.
    assert draho.DRAHO_PRICES[r"T-MLS03-L\LCNH02"] == draho.DRAHO_PRICES["MZS20"]
    assert draho.combo_total(
        "Khóa đơn điểm", "Bản lề Cối", "Tay nắm chữ D") == 995900


# ═══════════════════════════════════════════════════════════════════
# (2) Validate AL Accessory Set
# ═══════════════════════════════════════════════════════════════════
class _SetDoc:
    def __init__(self, rows, name="ACC-TEST", variable_set="VS-TEST"):
        self.name = name
        self.items = rows
        self.variable_set = variable_set

    def get(self, key, default=None):
        value = getattr(self, key, default)
        return default if value is None else value


def _row(idx, slug, item_code, group="", value=""):
    return {
        "idx": idx, "slug": slug, "item_code": item_code,
        "selection_group": group, "selection_value": value,
    }


def _setup_validation():
    base._reset_stub()
    STUB.msgprint = lambda *a, **k: MESSAGES.append((a, k))
    STUB.throw = lambda *a, **k: (_ for _ in ()).throw(
        RuntimeError(a[0] if a else "frappe.throw"))
    STUB.set_doc("AL Variable Library", "loai_khoa", {
        "var_name": "loai_khoa", "var_label": "Loại khóa",
        "var_type": "Select", "select_options": "Khóa đơn điểm\nKhóa đa điểm",
        "select_option_rows": [
            {"option_value": "Khóa đơn điểm", "sort_order": 10},
            {"option_value": "Khóa đa điểm", "sort_order": 20},
        ],
    })
    STUB.set_doc("AL Variable Library", "loai_ban_le", {
        "var_name": "loai_ban_le", "var_label": "Loại bản lề",
        "var_type": "Select", "select_options": "Bản lề Cối\nBản lề 3D",
    })
    STUB.set_doc("AL Variable Library", "loai_tay_nam", {
        "var_name": "loai_tay_nam", "var_label": "Loại tay nắm",
        "var_type": "Select",
        "select_options": "Tay nắm cửa đi\nTay nắm chữ D",
    })
    STUB.set_doc("AL Variable Library", "chieu_cao", {
        "var_name": "chieu_cao", "var_label": "Chiều cao",
        "var_type": "Float", "select_options": "",
    })
    STUB.set_doc("AL Variable Set", "VS-TEST", {
        "set_code": "VS-TEST",
        "items": [
            {"variable": "loai_khoa"},
            {"variable": "loai_ban_le"},
            {"variable": "loai_tay_nam"},
        ],
    })
    STUB.set_get_all("AL Bom Set", [
        {"name": "BS-1", "set_code": "BS-1", "set_name": "Bộ BOM 1",
         "default_accessory_set": "ACC-TEST", "variable_set": "VS-TEST"},
    ])
    return STUB


MESSAGES = []


def _assert_throw(fn, *needles):
    try:
        fn()
    except Exception as exc:
        message = str(exc)
        for needle in needles:
            assert needle in message, (needle, message)
        return message
    raise AssertionError("phải throw nhưng không throw")


def test_validate_thieu_mot_cot_throw_kem_dong():
    _setup_validation()
    doc = _SetDoc([_row(1, "tay_nam", "MZS20", "loai_khoa", "")])
    _assert_throw(lambda: ALAccessorySet._validate_selection_columns(doc),
                  "Dòng 1", "Lựa chọn", "cùng trống hoặc cùng điền")
    doc2 = _SetDoc([_row(2, "tay_nam", "MZS20", "", "Khóa đơn điểm")])
    _assert_throw(lambda: ALAccessorySet._validate_selection_columns(doc2),
                  "Dòng 2", "Nhóm lựa chọn")


def test_validate_bien_khong_ton_tai_hoac_khong_phai_select():
    _setup_validation()
    doc = _SetDoc([_row(1, "x", "MZS20", "khong_co", "A")])
    message = _assert_throw(
        lambda: ALAccessorySet._validate_selection_columns(doc),
        "Dòng 1", "MZS20", "biến ở ô «Nhóm lựa chọn» không còn trong Thư "
                           "viện biến", "mở bộ phụ kiện chọn lại biến")
    assert "khong_co" not in message, message
    doc2 = _SetDoc([_row(1, "x", "MZS20", "chieu_cao", "100")])
    message2 = _assert_throw(
        lambda: ALAccessorySet._validate_selection_columns(doc2),
        "Dòng 1", "biến «Chiều cao» không phải kiểu Danh sách chọn")
    assert "chieu_cao" not in message2, message2
    # Biến tồn tại nhưng thiếu nhãn: dùng câu chung, ⛔ phơi mã biến.
    doc3 = _SetDoc([_row(1, "x", "MZS20", "khong_nhan", "100")])
    STUB.set_doc("AL Variable Library", "khong_nhan", {
        "var_name": "khong_nhan", "var_label": "", "var_type": "Float",
        "select_options": "",
    })
    message3 = _assert_throw(
        lambda: ALAccessorySet._validate_selection_columns(doc3),
        "Dòng 1", "biến ở ô «Nhóm lựa chọn» không phải kiểu Danh sách chọn")
    assert "khong_nhan" not in message3, message3


def test_validate_gia_tri_ngoai_danh_sach_throw():
    _setup_validation()
    doc = _SetDoc([_row(1, "x", "MZS20", "loai_khoa", "Khóa ba điểm")])
    _assert_throw(
        lambda: ALAccessorySet._validate_selection_columns(doc),
        "Dòng 1", "Khóa ba điểm", "không nằm trong danh sách lựa chọn")


def test_validate_hop_le_khong_throw_va_khong_canh_bao():
    _setup_validation()
    MESSAGES.clear()
    doc = _SetDoc([
        _row(1, "k1", "MSC28/II", "loai_khoa", "Khóa đơn điểm"),
        _row(2, "k2", "MSC28/I", "loai_khoa", "Khóa đa điểm"),
        _row(3, "b1", "T-MJ06", "loai_ban_le", "Bản lề Cối"),
        _row(4, "b2", "LHD63-R", "loai_ban_le", "Bản lề 3D"),
        _row(5, "t1", "MZS20", "loai_tay_nam", "Tay nắm cửa đi"),
        _row(6, "t2", "T-MLS03-L\\LCNH02", "loai_tay_nam", "Tay nắm chữ D"),
        _row(7, "luon", "AMS26-9A"),
    ])
    ALAccessorySet._validate_selection_columns(doc)
    ALAccessorySet._warn_selection_configuration(doc)
    assert MESSAGES == [], MESSAGES


def test_canh_bao_lua_chon_chua_co_dong():
    _setup_validation()
    MESSAGES.clear()
    doc = _SetDoc([
        _row(1, "b1", "T-MJ06", "loai_ban_le", "Bản lề Cối"),
    ])
    ALAccessorySet._warn_selection_configuration(doc)
    assert len(MESSAGES) == 1, MESSAGES
    args, kwargs = MESSAGES[0]
    text = args[0]
    assert kwargs.get("indicator") == "orange", kwargs
    assert kwargs.get("title") == "Bộ phụ kiện — Cảnh báo lựa chọn phụ kiện", kwargs
    assert (
        "Biến «Loại bản lề» có lựa chọn «Bản lề 3D» nhưng bộ chưa có dòng nào "
        "— thêm dòng cho lựa chọn này hoặc bỏ lựa chọn khỏi biến."
    ) in text, text


def test_canh_bao_bien_select_chua_khai_lua_chon():
    _setup_validation()
    STUB.set_doc("AL Variable Library", "loai_khoa", {
        "var_name": "loai_khoa", "var_label": "Loại khóa",
        "var_type": "Select", "select_options": "",
    })
    MESSAGES.clear()
    doc = _SetDoc([_row(1, "k1", "MSC28/II", "loai_khoa", "")])
    ALAccessorySet._warn_selection_configuration(doc)
    assert len(MESSAGES) == 1, MESSAGES
    text = MESSAGES[0][0][0]
    assert (
        "Biến «Loại khóa» chưa khai lựa chọn nào — mở Thư viện biến thêm "
        "Lựa chọn rồi lưu lại bộ."
    ) in text, text


def test_canh_bao_khong_phoi_ma_bien_va_bo_bien():
    _setup_validation()
    STUB.set_doc("AL Variable Set", "VS-TEST", {
        "set_code": "VS-TEST", "set_name": "Bộ biến thử",
        "items": [{"variable": "loai_khoa"}],
    })
    MESSAGES.clear()
    doc = _SetDoc([_row(1, "b1", "T-MJ06", "loai_ban_le", "Bản lề Cối")],
                  variable_set="")
    ALAccessorySet._warn_selection_configuration(doc)
    text = MESSAGES[0][0][0]
    # Lỗi: biến lựa chọn chưa có dòng? Ở đây chỉ kiểm câu cảnh báo Bộ BOM.
    assert "loai_ban_le" not in text and "VS-TEST" not in text, text
    assert "Bộ BOM «Bộ BOM 1»" in text and "Mở Bộ BOM «Bộ BOM 1» chọn «Bộ biến» có biến này" in text, text
    assert "Bộ biến thử" in text, text


def test_canh_bao_bo_va_bom_set_thieu_bo_bien_hoac_thieu_bien():
    _setup_validation()
    MESSAGES.clear()
    doc = _SetDoc([_row(1, "k1", "MSC28/II", "loai_khoa", "Khóa đơn điểm")],
                  variable_set="")
    ALAccessorySet._warn_selection_configuration(doc)
    assert len(MESSAGES) == 1, MESSAGES
    text = MESSAGES[0][0][0]
    assert "chưa gắn «Bộ biến»" in text, text
    assert "Mở bộ phụ kiện chọn «Bộ biến»." in text, text
    assert MESSAGES[0][1].get("title") == "Bộ phụ kiện — Cảnh báo lựa chọn phụ kiện", MESSAGES[0][1]

    # Bộ BOM đang gắn bộ này nhưng variable_set trống / thiếu biến.
    _setup_validation()
    MESSAGES.clear()
    STUB.set_get_all("AL Bom Set", [
        {"name": "BS-1", "set_code": "BS-1", "set_name": "Bộ BOM 1",
         "default_accessory_set": "ACC-TEST", "variable_set": ""},
    ])
    doc = _SetDoc([_row(1, "k1", "MSC28/II", "loai_khoa", "Khóa đơn điểm")])
    ALAccessorySet._warn_selection_configuration(doc)
    text = MESSAGES[0][0][0]
    assert "Bộ BOM «Bộ BOM 1»" in text and "chưa chọn «Bộ biến»" in text, text
    assert "Mở Bộ BOM «Bộ BOM 1» chọn «Bộ biến» có biến này." in text, text

    _setup_validation()
    MESSAGES.clear()
    STUB.set_doc("AL Variable Set", "VS-TEST", {
        "set_code": "VS-TEST", "set_name": "Bộ biến thử",
        "items": [{"variable": "loai_khoa"}],
    })
    doc = _SetDoc([
        _row(1, "k1", "MSC28/II", "loai_khoa", "Khóa đơn điểm"),
        _row(2, "b1", "T-MJ06", "loai_ban_le", "Bản lề Cối"),
        _row(3, "b2", "LHD63-R", "loai_ban_le", "Bản lề 3D"),
    ])
    ALAccessorySet._warn_selection_configuration(doc)
    text = MESSAGES[0][0][0]
    assert "thiếu biến lựa chọn" in text and "Loại bản lề" in text, text
    assert "«Bộ biến thử»" in text and "VS-TEST" not in text, text
    assert "Mở Bộ BOM «Bộ BOM 1» chọn «Bộ biến» có biến này" in text, text


def test_canh_bao_slug_trung():
    _setup_validation()
    MESSAGES.clear()
    doc = _SetDoc([
        _row(1, "trung", "MSC28/II"),
        _row(2, "trung", "MSC28/I"),
    ])
    ALAccessorySet._warn_selection_configuration(doc)
    text = MESSAGES[0][0][0]
    assert "Mã dòng «trung» bị trùng" in text, text
    assert MESSAGES[0][1].get("indicator") == "orange", MESSAGES[0][1]


def test_validate_goi_ca_hai_buoc_kiem_lua_chon():
    called = []
    doc = ALAccessorySet.__new__(ALAccessorySet)
    object.__setattr__(doc, "_validate_item_formulas",
                       lambda: called.append("formula"))
    object.__setattr__(doc, "_validate_selection_columns",
                       lambda: called.append("selection"))
    object.__setattr__(doc, "_warn_selection_configuration",
                       lambda: called.append("warn"))
    object.__setattr__(doc, "_warn_lookup_rule_codes",
                       lambda: called.append("lookup"))
    ALAccessorySet.validate(doc)
    assert called == ["formula", "selection", "warn", "lookup"], called


# ═══════════════════════════════════════════════════════════════════
# (3) Engine `_load_accessories` lọc theo lựa chọn
# ═══════════════════════════════════════════════════════════════════
def _load_accessories(rows, inputs):
    base._reset_stub()
    STUB.set_doc("AL Accessory Set", "ACC-SEL", {
        "set_code": "ACC-SEL", "set_name": "Bộ PK thử",
        "items": rows,
    })
    STUB.set_doc("AL Variable Library", "loai_khoa", {
        "var_name": "loai_khoa", "var_label": "Loại khóa",
        "var_type": "Select", "select_options": "Khóa đơn điểm\nKhóa đa điểm",
    })
    STUB.set_doc("AL Variable Library", "loai_ban_le", {
        "var_name": "loai_ban_le", "var_label": "Loại bản lề",
        "var_type": "Select", "select_options": "Bản lề Cối\nBản lề 3D",
    })
    STUB.set_doc("AL Variable Library", "loai_tay_nam", {
        "var_name": "loai_tay_nam", "var_label": "Loại tay nắm",
        "var_type": "Select",
        "select_options": "Tay nắm cửa đi\nTay nắm chữ D",
    })
    orch = BomOrchestrator.__new__(BomOrchestrator)
    orch.bom_items = []
    orch.inputs = dict(inputs)
    orch.bom_engine_errors = {}
    orch.accessory_set_code = None
    bom_set = FakeDoc({"default_accessory_set": "ACC-SEL"}, "BS-SEL")
    orch._load_accessories(bom_set)
    return orch


def _acc_row(slug, item_code, group="", value="", qty=1):
    return {
        "slug": slug, "item_code": item_code, "qty": qty,
        "qty_formula": "", "selection_group": group,
        "selection_value": value,
    }


def test_engine_loc_khop_va_ghi_trace_dong_bi_bo():
    rows = [
        _acc_row("luon", "AMS26-9A"),
        _acc_row("khoa_don", "MSC28/II", "loai_khoa", "Khóa đơn điểm"),
        _acc_row("khoa_da", "MSC28/I", "loai_khoa", "Khóa đa điểm"),
        _acc_row("tay_chu_d", r"T-MLS03-L\LCNH02", "loai_tay_nam",
                 "Tay nắm chữ D"),
    ]
    orch = _load_accessories(rows, {
        "loai_khoa": "Khóa đơn điểm",
        "loai_tay_nam": "Tay nắm cửa đi",
    })
    slugs = [item["slug"] for item in orch.bom_items]
    assert slugs == ["luon", "khoa_don"], slugs
    assert orch.bom_engine_errors == {}, orch.bom_engine_errors
    trace = getattr(orch, "accessory_selection_trace", [])
    assert len(trace) == 2, trace
    joined = " | ".join(trace)
    assert "khoa_da" in joined and "Khóa đơn điểm" in joined and "Khóa đa điểm" in joined, joined
    assert "tay_chu_d" in joined and "Tay nắm cửa đi" in joined and "Tay nắm chữ D" in joined, joined


def test_engine_thieu_lua_chon_chan_tinh_va_khong_append():
    rows = [
        _acc_row("luon", "AMS26-9A"),
        _acc_row("khoa_don", "MSC28/II", "loai_khoa", "Khóa đơn điểm"),
        _acc_row("khoa_da", "MSC28/I", "loai_khoa", "Khóa đa điểm"),
    ]
    orch = _load_accessories(rows, {})
    slugs = [item["slug"] for item in orch.bom_items]
    assert slugs == ["luon"], slugs
    key = "phu_kien_thieu_lua_chon:ACC-SEL"
    assert key in orch.bom_engine_errors, orch.bom_engine_errors
    assert orch.bom_engine_errors[key] == (
        "Bộ phụ kiện «Bộ PK thử» cần chọn «Loại khóa» ở mục «Tham số phụ "
        "kiện» trước khi tính giá.")


def test_engine_gop_nhieu_nhom_thieu_thanh_mot_cau():
    rows = [
        _acc_row("khoa_don", "MSC28/II", "loai_khoa", "Khóa đơn điểm"),
        _acc_row("ban_le_coi", "T-MJ06", "loai_ban_le", "Bản lề Cối"),
        _acc_row("tay_nam", "MZS20", "loai_tay_nam", "Tay nắm cửa đi"),
    ]
    orch = _load_accessories(rows, {})
    assert orch.bom_items == []
    assert len(orch.bom_engine_errors) == 1, orch.bom_engine_errors
    key, message = next(iter(orch.bom_engine_errors.items()))
    assert key == "phu_kien_thieu_lua_chon:ACC-SEL", key
    assert message == (
        "Bộ phụ kiện «Bộ PK thử» cần chọn «Loại khóa», «Loại bản lề» (và "
        "«Loại tay nắm») ở mục «Tham số phụ kiện» trước khi tính giá."), message
    orch2 = _load_accessories([
        _acc_row("khoa_don", "MSC28/II", "loai_khoa", "Khóa đơn điểm"),
        _acc_row("ban_le_coi", "T-MJ06", "loai_ban_le", "Bản lề Cối"),
    ], {})
    message2 = orch2.bom_engine_errors["phu_kien_thieu_lua_chon:ACC-SEL"]
    assert message2 == (
        "Bộ phụ kiện «Bộ PK thử» cần chọn «Loại khóa» (và «Loại bản lề») ở "
        "mục «Tham số phụ kiện» trước khi tính giá."), message2


def test_engine_bien_khong_ton_tai_bao_theo_dong_hang():
    rows = [
        _acc_row("khoa_don", "MSC28/II", "khong_co", "A"),
    ]
    orch = _load_accessories(rows, {"khong_co": "A"})
    assert orch.bom_items == []
    key, message = next(iter(orch.bom_engine_errors.items()))
    assert key.startswith("phu_kien_nhom_khong_ton_tai:"), key
    assert message == (
        "Bộ phụ kiện «Bộ PK thử»: biến ở ô «Nhóm lựa chọn» của dòng "
        "«MSC28/II» không còn trong Thư viện biến — mở bộ phụ kiện chọn "
        "lại biến."), message
    assert "khong_co" not in message, message


def test_engine_mot_cot_trong_chan_tinh_va_bao_loi_ro():
    rows = [
        _acc_row("luon", "AMS26-9A"),
        _acc_row("thieu_value", "MSC28/II", "loai_khoa", ""),
        _acc_row("thieu_group", "MSC28/I", "", "Khóa đa điểm"),
    ]
    orch = _load_accessories(rows, {"loai_khoa": "Khóa đơn điểm"})
    slugs = [item["slug"] for item in orch.bom_items]
    assert slugs == ["luon"], slugs
    assert any("thieu_value" in k for k in orch.bom_engine_errors), orch.bom_engine_errors
    assert any("thieu_group" in k for k in orch.bom_engine_errors), orch.bom_engine_errors
    messages = " | ".join(orch.bom_engine_errors.values())
    assert "Nhóm lựa chọn" in messages and "Lựa chọn" in messages, messages
    assert all("__warn" not in k for k in orch.bom_engine_errors)


def test_engine_dong_khong_lua_chon_luon_duoc_tinh_du_inputs_rong():
    rows = [_acc_row("luon", "AMS26-9A")]
    orch = _load_accessories(rows, {})
    assert [item["slug"] for item in orch.bom_items] == ["luon"]
    assert orch.bom_engine_errors == {}


# ═══════════════════════════════════════════════════════════════════
# (4) Seed + patch idempotent
# ═══════════════════════════════════════════════════════════════════
class _PatchDoc(dict):
    """Tài liệu giả tối thiểu cho `accessory_draho` (insert/append/save)."""

    def __init__(self, store, values):
        super().__init__(values)
        self._store = store

    def append(self, field, row):
        self.setdefault(field, []).append(dict(row))

    def _key(self):
        doctype = self.get("doctype")
        if doctype == "Brand":
            return self.get("brand")
        if doctype == "UOM":
            return self.get("uom_name")
        if doctype == "Item Group":
            return self.get("item_group_name")
        if doctype == "AL Slug Library":
            return self.get("slug")
        if doctype == "AL Variable Library":
            return self.get("var_name")
        if doctype == "Item":
            return self.get("item_code")
        if doctype == "AL Accessory Set":
            return self.get("set_code")
        if doctype == "AL Bom Set":
            return self.get("set_code")
        if doctype == "AL Variable Set":
            return self.get("set_code")
        if doctype == "Item Price":
            return "%s|%s" % (self.get("item_code"), self.get("price_list"))
        return self.get("name")

    def insert(self, ignore_permissions=False):
        doctype = self.get("doctype")
        key = self._key()
        self["name"] = key
        self._store.setdefault(doctype, {})[key] = dict(self)
        return self

    def save(self, ignore_permissions=False):
        return self.insert(ignore_permissions=ignore_permissions)


class _PatchDB:
    def __init__(self, store):
        self.store = store

    def exists(self, doctype, filters=None):
        rows = self.store.get(doctype, {})
        if isinstance(filters, str):
            return filters in rows
        if isinstance(filters, dict):
            return any(all(rec.get(key) == val
                           for key, val in filters.items())
                       for rec in rows.values())
        return False

    def get_value(self, doctype, name, field):
        return (self.store.get(doctype, {}).get(name) or {}).get(field)

    def set_value(self, doctype, name, field, value, update_modified=True):
        rec = self.store.setdefault(doctype, {}).setdefault(
            name, {"name": name})
        rec[field] = value

    def sql(self, *args, **kwargs):
        return []

    def commit(self):
        pass


class _PatchFrappe:
    def __init__(self, store):
        self.store = store
        self.db = _PatchDB(store)

    def get_doc(self, *args):
        if len(args) == 1 and isinstance(args[0], dict):
            return _PatchDoc(self.store, dict(args[0]))
        doctype, name = args[0], args[1]
        rec = self.store.get(doctype, {}).get(name)
        if rec is None:
            raise Exception("không tìm thấy %s %s" % (doctype, name))
        return _PatchDoc(self.store, dict(rec))

    def commit(self):
        pass

    def sql(self, *args, **kwargs):
        pass


def _with_frappe(fake, fn):
    saved = sys.modules.get("frappe")
    saved_db = sys.modules.get("frappe.db")
    saved_utils = sys.modules.get("frappe.utils")
    utils = types.ModuleType("frappe.utils")
    utils.now = lambda: "2026-12-15 10:00:00"
    sys.modules["frappe"] = fake
    sys.modules["frappe.db"] = getattr(fake, "db", None)
    sys.modules["frappe.utils"] = utils
    try:
        return fn()
    finally:
        if saved is None:
            sys.modules.pop("frappe", None)
        else:
            sys.modules["frappe"] = saved
        if saved_db is None:
            sys.modules.pop("frappe.db", None)
        else:
            sys.modules["frappe.db"] = saved_db
        if saved_utils is None:
            sys.modules.pop("frappe.utils", None)
        else:
            sys.modules["frappe.utils"] = saved_utils


def _patch_store():
    return {
        "AL Variable Set": {"VS-CDMQ": {
            "name": "VS-CDMQ", "set_code": "VS-CDMQ",
            "items": [{"variable": "W_mm", "sort_order": 10,
                       "default_value": "2400"}],
        }},
        "AL Bom Set": {"BS-CDMQ-2C": {
            "name": "BS-CDMQ-2C", "set_code": "BS-CDMQ-2C",
            "default_accessory_set": "ACC-CDMQ-2C",
            "variable_set": "VS-CDMQ",
        }},
    }


def test_patch_tao_du_lieu_draho_va_idempotent():
    store = _patch_store()
    fake = _PatchFrappe(store)
    first = _with_frappe(fake, draho.ensure_all)

    assert "DRAHO" in store["Brand"], store.get("Brand")
    assert len(first["slugs"]) == 14
    slugs = {row["slug"] for row in store["AL Slug Library"].values()}
    assert {s[0] for s in draho.DRAHO_SLUGS} <= slugs

    vars_store = store["AL Variable Library"]
    assert set(vars_store) == {"loai_khoa", "loai_ban_le", "loai_tay_nam"}
    for name, spec in ((s["var_name"], s) for s in draho.SELECTION_VARIABLES):
        rec = vars_store[name]
        assert rec["var_type"] == "Select"
        assert rec["group_label"] == "Phụ kiện"
        assert rec["usage"] == "Người dùng nhập"
        assert rec["default_value"] == ""
        assert rec["select_options"] == spec["select_options"]

    vs_items = store["AL Variable Set"]["VS-CDMQ"]["items"]
    by_var = {row["variable"]: row for row in vs_items}
    assert set(by_var) == {
        "W_mm", "loai_khoa", "loai_ban_le", "loai_tay_nam"}, by_var
    for name in ("loai_khoa", "loai_ban_le", "loai_tay_nam"):
        assert by_var[name]["is_required"] == 1, by_var[name]
        assert by_var[name]["default_value"] == "", by_var[name]

    assert len(store["Item"]) == 14
    for rec in store["Item"].values():
        assert rec["brand"] == "DRAHO"
        assert rec["item_group"] == "ACCESSORY"
        assert rec["stock_uom"] == "Nos"
    assert r"T-MLS03-L\LCNH02" in store["Item"]

    prices = {rec["item_code"]: rec["price_list_rate"]
              for rec in store["Item Price"].values()}
    assert prices == draho.DRAHO_PRICES, prices

    acc = store["AL Accessory Set"]["ACC-CDMQ-2C-DRAHO"]
    assert acc["product_type"] == "DOOR"
    assert acc["variable_set"] == "VS-CDMQ"
    assert len(acc["items"]) == 14
    assert acc["items"][0]["selection_group"] == "loai_khoa"
    assert store["AL Bom Set"]["BS-CDMQ-2C"]["default_accessory_set"] == (
        "ACC-CDMQ-2C-DRAHO")

    second = _with_frappe(fake, draho.ensure_all)
    assert second["slugs"] == [] and second["variables"] == []
    assert second["variable_set_items"] == [] and second["items"] == []
    assert second["item_prices"] == [] and second["accessory_set"] is False
    assert second["assigned_bom_set"] is False
    assert len(store["AL Accessory Set"]) == 1
    assert len(store["Item"]) == 14
    assert len(store["Item Price"]) == 14
    assert len(store["AL Variable Set"]["VS-CDMQ"]["items"]) == 4


def test_patch_khong_ghi_de_bo_phu_kien_tuy_chinh():
    store = _patch_store()
    store["AL Bom Set"]["BS-CDMQ-2C"]["default_accessory_set"] = "ACC-TUY-CHINH"
    fake = _PatchFrappe(store)
    changed = _with_frappe(fake, draho.assign_default_accessory_set)
    assert changed is False
    assert store["AL Bom Set"]["BS-CDMQ-2C"]["default_accessory_set"] == (
        "ACC-TUY-CHINH")


def test_seed_tao_bien_select_va_bo_draho():
    store = {}
    fake = _PatchFrappe(store)
    spec = importlib.util.spec_from_file_location(
        "alumglass.setup.seed_demo_data_test",
        os.path.join(_REPO_ROOT, "alumglass", "setup", "seed_demo_data.py"))
    saved_seed = sys.modules.get("alumglass.setup.seed_demo_data_test")

    def _run():
        # Bảo đảm formula_handlers không còn giữ stub cũ khi nạp seed.
        if "alumglass.formula_handlers" not in sys.modules:
            importlib.import_module("alumglass.formula_handlers")
        module = importlib.util.module_from_spec(spec)
        sys.modules["alumglass.setup.seed_demo_data_test"] = module
        spec.loader.exec_module(module)
        module._brands()
        module._slug_library()
        module._variable_library()
        module._variable_set()
        module._items()
        module._item_prices()
        module._accessory_set_draho()
        module._bom_items_and_set()
        return module

    try:
        _with_frappe(fake, _run)
    finally:
        if saved_seed is None:
            sys.modules.pop("alumglass.setup.seed_demo_data_test", None)
        else:
            sys.modules["alumglass.setup.seed_demo_data_test"] = saved_seed

    for name in ("loai_khoa", "loai_ban_le", "loai_tay_nam"):
        rec = store["AL Variable Library"][name]
        assert rec["var_type"] == "Select"
        assert rec["usage"] == "Người dùng nhập"
        assert rec["group_label"] == "Phụ kiện"
        assert rec["default_value"] == ""
    vs_items = store["AL Variable Set"]["VS-CDMQ"]["items"]
    assert len(vs_items) == 14, len(vs_items)
    vs_vars = {row["variable"]: row for row in vs_items}
    for name in ("loai_khoa", "loai_ban_le", "loai_tay_nam"):
        assert vs_vars[name]["is_required"] == 1
        assert vs_vars[name]["default_value"] == ""

    acc = store["AL Accessory Set"]["ACC-CDMQ-2C-DRAHO"]
    assert len(acc["items"]) == 14, len(acc["items"])
    assert store["AL Bom Set"]["BS-CDMQ-2C"]["default_accessory_set"] == (
        "ACC-CDMQ-2C-DRAHO")
    prices = {rec["item_code"]: rec["price_list_rate"]
              for rec in store["Item Price"].values()}
    assert prices[r"T-MLS03-L\LCNH02"] == 180000
    assert prices["LHD63-L"] == 117410
    assert prices["MZS20"] == 180000
    assert "DRAHO" in store["Brand"]


# ═══════════════════════════════════════════════════════════════════
# (5) API whitelist `get_accessory_selection_variable`
# ═══════════════════════════════════════════════════════════════════
API = base.api


def _install_api_permission(denied):
    had_has = hasattr(STUB, "has_permission")
    old_has = getattr(STUB, "has_permission", None)
    had_throw = hasattr(STUB, "throw")
    old_throw = getattr(STUB, "throw", None)

    def _has_permission(doctype=None, ptype="read", doc=None, user=None,
                        verbose=False, throw=False, **kwargs):
        return (doctype, ptype, doc) not in denied

    def _throw(*args, **kwargs):
        exc_type = kwargs.get("exc")
        for arg in args[1:]:
            if isinstance(arg, type) and issubclass(arg, BaseException):
                exc_type = arg
        raise (exc_type or Exception)(args[0] if args else "frappe.throw")

    STUB.has_permission = _has_permission
    STUB.throw = _throw

    def restore():
        if had_has:
            STUB.has_permission = old_has
        else:
            delattr(STUB, "has_permission")
        if had_throw:
            STUB.throw = old_throw
        else:
            delattr(STUB, "throw")

    return restore


def test_api_get_accessory_selection_variable_bien_xoa_va_thieu_quyen():
    base._reset_stub()
    STUB.set_doc("AL Variable Library", "loai_khoa", {
        "var_name": "loai_khoa", "var_label": "Loại khóa",
        "var_type": "Select", "select_options": "Khóa đơn điểm\nKhóa đa điểm",
    })
    STUB.set_doc("AL Variable Library", "khong_nhan", {
        "var_name": "khong_nhan", "var_label": "", "var_type": "Select",
        "select_options": "",
    })
    denied = {("AL Variable Library", "read", "loai_khoa")}
    restore = _install_api_permission(denied)
    try:
        assert API.get_accessory_selection_variable("") == {}
        assert API.get_accessory_selection_variable("khong_ton_tai") == {}
        try:
            API.get_accessory_selection_variable("loai_khoa")
        except base.FakeFrappe.PermissionError as exc:
            message = str(exc)
            assert (
                "Bạn không có quyền xem danh sách lựa chọn của biến này — "
                "nhờ quản trị cấp quyền rồi chọn lại."
            ) in message, message
            assert "AL Variable Library" not in message, message
            assert "loai_khoa" not in message, message
        else:
            raise AssertionError("thiếu quyền đọc biến mà không bị chặn")
        denied.clear()
        info = API.get_accessory_selection_variable("loai_khoa")
        assert info == {
            "var_name": "loai_khoa",
            "var_label": "Loại khóa",
            "var_type": "Select",
            "select_options": "Khóa đơn điểm\nKhóa đa điểm",
        }, info
        no_label = API.get_accessory_selection_variable("khong_nhan")
        assert no_label["var_label"] == "", no_label
    finally:
        restore()


def test_validate_luu_bao_gia_chan_dong_con_loi_phu_kien():
    import json

    from alumglass.api import quotation_events

    class _Doc:
        def __init__(self, items):
            self.items = items

        def get(self, key, default=None):
            return self.items if key == "items" else default

    base._reset_stub()
    # Có lỗi phu_kien_ (thiếu lựa chọn / cấu hình lỗi) ⇒ chặn.
    bad = _Doc([
        {"item_code": "SP-01", "al_bom_result": '{"errors": {"bom_items": {}}}'},
        {"item_code": "SP-02", "al_bom_result": json.dumps({
            "errors": {"bom_items": {
                "phu_kien_thieu_lua_chon:ACC-X": "Bộ phụ kiện «X» cần chọn «Loại khóa» ở mục «Tham số phụ kiện» trước khi tính giá.",
            }},
        })},
    ])
    try:
        quotation_events.validate_accessory_selection_errors(bad)
    except Exception as exc:
        msg = str(exc)
        assert "Dòng 2 (SP-02)" in msg, msg
        assert "Tham số BOM" in msg and "Tham số phụ kiện" in msg, msg
        assert "phu_kien_" not in msg and "ACC-X" not in msg, msg
    else:
        raise AssertionError("còn lỗi phụ kiện mà không chặn Lưu")

    # Chỉ cảnh báo khác (không phu_kien_) hoặc dữ liệu hỏng ⇒ không chặn.
    ok = _Doc([
        {"item_code": "SP-03", "al_bom_result": json.dumps({
            "errors": {"bom_items": {"kinh_vuot_kho": "Kính vượt khổ"}},
        })},
        {"item_code": "SP-04", "al_bom_result": "{không phải json"},
        {"item_code": "SP-05"},
    ])
    quotation_events.validate_accessory_selection_errors(ok)


# ═══════════════════════════════════════════════════════════════════
# Runner
# ═══════════════════════════════════════════════════════════════════
def _main():
    import traceback
    funcs = [(name, obj) for name, obj in sorted(globals().items())
             if name.startswith("test_") and callable(obj)]
    passed, failed = 0, []
    for name, fn in funcs:
        try:
            fn()
            passed += 1
            print("  PASS  " + name)
        except Exception:
            failed.append(name)
            print("  FAIL  " + name)
            print("        " + traceback.format_exc().strip().replace(
                "\n", "\n        "))
    print("\n" + "=" * 60)
    print("  TOTAL: %d  PASS: %d  FAIL: %d" % (len(funcs), passed,
                                              len(failed)))
    if failed:
        print("  FAILED: %s" % (failed,))
        raise SystemExit(1)
    print("  ALL TESTS PASSED")


if __name__ == "__main__":
    _main()
