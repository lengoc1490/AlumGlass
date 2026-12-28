"""Ví dụ AL BOM đầy đủ trên master data mới nạp từ 2 tệp markdown.

Vì sao có module này: yêu cầu "Tạo ví dụ đầy đủ như ví dụ BOM đã có, sử dụng
master data mới import" sau khi `clean_master_data_for_reseed` dọn Item/Item
Group/Item Price và `import_sample_master_data` nạp lại theo `mau_data.md` +
`mau_bo_phu_kien.md`. Ví dụ cũ (`BOM-CDMQ-2C`, `BOM-CDMQ-4C`) vẫn được giữ
nguyên — Owner dặn không xoá/không ghi đè; module chỉ TẠO BỘ MỚI
`BOM-CDMQ-2C-XF55`.

Ví dụ mới dùng đúng mã mới:
  · Item nhôm Xingfa hệ XF55: `XF-C3328` (khung), `XF-C3203` (đố cố định),
    `XF-C3303` (cánh mở ngoài), `XF-C3304` (cánh ngang dưới);
  · Nẹp kính chọn mã bằng 2 quy tắc mới `RULE-NEP-XF55-N1` /
    `RULE-NEP-XF55-N2` (ngưỡng theo `total_thick_mm`), nguồn là dòng kính;
  · Bộ phụ kiện Draho mới `ACC-CDMQ-2C-DRAHO` (13 dòng, có lựa chọn
    `loai_khoa` / `loai_ban_le`) gắn qua `default_accessory_set`;
  · Bộ biến `VS-CDMQ` (đồng bộ dòng đã có theo `AL Variable Library` hiện
    tại + bổ sung biến còn thiếu một cách idempotent; gỡ dòng `loai_tay_nam`
    khỏi bộ biến nếu không còn bộ phụ kiện nào dùng — giữ nguyên bản ghi
    `AL Variable Library` `loai_tay_nam`);
  · Hệ nhôm `XF55`, mẫu chi phí `CT-01-STANDARD`, phiên bản `v1.0` ở trạng
    thái Published để quotation dùng được ngay.

Dữ liệu BỔ SUNG NGOÀI 2 TỆP MẪU (tối thiểu để ví dụ chạy trọn vòng tính giá;
ghi rõ trong `docs/usage/vi-du-bom-mau-moi.vi.md`):
  · Item kính/keo/gioăng/vít của seed ví dụ cũ (`KINH-LOWE-24`, `KINH-DON-8`,
    `KEO-TT-01`, `KEO-TT-02`, `GIO-EPDM-55`, `VIT-TK-35X16`) + Item Price ví
    dụ; riêng 2 tệp mẫu không có mã kính/keo/gioăng/vít.
  · Item Price 113.000 đ/kg cho các mã nhôm ví dụ dùng (2 tệp mẫu chỉ có
    kg/m, không có giá nhôm).
  · Offset hệ `XF55` (48/90/50/48) trong `system_variables`, % của `DOOR`
    (8/12/16), hằng số VAT/OH (10/3/3), quy tắc số lượng `RULE-HEIGHT-MULT`
    và quy tắc chọn keo `RULE-KEO-GLASSTYPE` — 2 tệp mẫu không có các cấu
    hình này.
  · Các AL Material Category / AL Quantity Calc Method / AL Slug Library
    nền của ví dụ (chỉ tạo nếu site chưa có).

Idempotent: mọi bước tạo nếu thiếu, chạy lại không nhân đôi và không ghi đè
cấu hình người dùng đã sửa (riêng dòng của bộ biến `VS-CDMQ` được đồng bộ
lại theo `AL Variable Library` hiện tại nhưng giữ `default_value` người dùng
đã đặt khác rỗng). Không chạm 2 BOM mẫu cũ. Không tự commit — gọi
`commit=True` hoặc để patch gọi `frappe.db.commit()`.
"""

import json
import re

import frappe
from frappe.utils import now

PRICE_LIST = "Standard Selling"
CURRENCY = "VND"

BOM_CODE = "BOM-CDMQ-2C-XF55"
BOM_NAME = "Cửa đi 2 cánh mở quay — Xingfa 55 (dữ liệu mẫu mới)"
VERSION_NAME = "v1.0"

#: Mã các BOM thuộc phạm vi dữ liệu mẫu (gồm ví dụ mới và 2 BOM seed cũ
#: được giữ lại). Dùng chung với `legacy_bom_cleanup` để xác định BOM mẫu khi
#: dọn phiên bản cũ — nguồn sự thật vẫn là hằng số ở module này và
#: `sample_products.SAMPLE_BOM_REPRESENTATIVE_ITEMS`.
SAMPLE_BOM_CODES = ("BOM-CDMQ-2C", "BOM-CDMQ-2C-XF55", "BOM-CDMQ-4C")

#: Khoá JSON của bản chụp cũ (đã gỡ khỏi `AL Bom Item`): dấu hiệu định dạng
#: snapshot cũ cần dọn; bản chụp mới không còn 2 khoá này.
LEGACY_SNAPSHOT_KEYS = ("rule_input_expr", "item_condition_formula")
PROFILE_SYSTEM = "XF55"
VARIABLE_SET = "VS-CDMQ"
ACCESSORY_SET = "ACC-CDMQ-2C-DRAHO"
COST_TEMPLATE = "CT-01-STANDARD"
#: Owner 2026-12-19: BOM mẫu 2 cánh (+ ô kính cố định) gắn sản phẩm
#: `CDMQ-2C + FIX` thay cho Item nhôm đại diện cũ `XF-C3328`.
REPRESENTATIVE_ITEM = "CDMQ-2C + FIX"
GLASS_MASTER_CODE = "KINH-LOWE-24"

RULE_NEP_TOP = "RULE-NEP-XF55-N1"
RULE_NEP_BOTTOM = "RULE-NEP-XF55-N2"
RULE_KEO = "RULE-KEO-GLASSTYPE"
RULE_HEIGHT = "RULE-HEIGHT-MULT"

#: Item nhôm mới bắt buộc phải có (do `import_sample_master_data` nạp từ
#: `mau_data.md`) — module chỉ bổ sung Item Price ví dụ, ⛔ tự tạo Item nhôm
#: vì sẽ mất tỷ trọng kg/m thật.
REQUIRED_ALUMINUM_ITEMS = (
    "XF-C3328",  # khung cửa đi mở quay 2.0mm
    "XF-C3203",  # đố cố định 1.4mm
    "XF-C3303",  # cánh cửa đi mở ngoài 2.0mm
    "XF-C3304",  # cánh cửa đi ngang dưới 2.0mm
    # 7 mã nẹp kính mà RULE-NEP-XF55-N1 / N2 có thể trả về
    "XF-C3296",
    "XF-C3225",
    "XF-C3291",
    "XF-C3246",
    "XF-C3295",
    "XF-C3236",
    "XF-C3286",
)

#: Giá nhôm ví dụ (đ/kg) — 2 tệp mẫu KHÔNG có giá nhôm; mau_data.md ghi rõ
#: seed demo cũ dùng 113.000 đ/kg làm ví dụ. Chỉ gán cho các mã nhôm ví dụ
#: dùng, ⛔ không bịa giá cho 139 mã nhôm mẫu khác.
EXAMPLE_ALUMINUM_RATE = 113000
EXAMPLE_ALUMINUM_PRICES = {
    code: EXAMPLE_ALUMINUM_RATE for code in REQUIRED_ALUMINUM_ITEMS
}

#: Item phụ trợ bổ sung ngoài 2 tệp mẫu (khôi phục mã ví dụ của seed cũ).
SUPPORTING_ITEM_SPECS = (
    {
        "item_code": "KINH-LOWE-24",
        "item_name": "Kính Low-E 24mm",
        "item_group": "KINH",
        "stock_uom": "m2",
        "weight_per_unit": 0.0,
        "material_category": "KINH",
    },
    {
        "item_code": "KINH-DON-8",
        "item_name": "Kính dán 8mm",
        "item_group": "KINH",
        "stock_uom": "m2",
        "weight_per_unit": 0.0,
        "material_category": "KINH",
    },
    {
        "item_code": "KEO-TT-01",
        "item_name": "Keo trung tính",
        "item_group": "VTP",
        "stock_uom": "m",
        "weight_per_unit": 0.0,
        "material_category": "VTP",
    },
    {
        "item_code": "KEO-TT-02",
        "item_name": "Keo thường",
        "item_group": "VTP",
        "stock_uom": "m",
        "weight_per_unit": 0.0,
        "material_category": "VTP",
    },
    {
        "item_code": "GIO-EPDM-55",
        "item_name": "Gioăng EPDM 55",
        "item_group": "VTP",
        "stock_uom": "m",
        "weight_per_unit": 0.0,
        "material_category": "VTP",
    },
    {
        "item_code": "VIT-TK-35X16",
        "item_name": "Vít tự khoan 3.5x16",
        "item_group": "VTP",
        "stock_uom": "Nos",
        "weight_per_unit": 0.0,
        "material_category": "VTP",
    },
)

#: Giá ví dụ cho Item phụ trợ (cùng mức seed demo cũ; ⛔ phải giá khách).
SUPPORTING_ITEM_PRICES = {
    "KINH-LOWE-24": 1150000,
    "KINH-DON-8": 550000,
    "KEO-TT-01": 45000,
    "KEO-TT-02": 30000,
    "GIO-EPDM-55": 1250,
    "VIT-TK-35X16": 850,
}

GLASS_TYPE_SPECS = (
    ("LOWE", "Kính Low-E"),
    ("DON", "Kính dán"),
)

COLOR_STANDARD_SPECS = (
    ("WHITE", "Trắng"),
    ("DARK", "Đen"),
)

#: Bản ghi kính mẫu — `item_code` trỏ Item phụ trợ ở trên (bản cũ có thể đã
#: bị dọn trống `item_code`; module gán lại khi đang trống).
GLASS_MASTER_SPECS = (
    {
        "glass_code": "KINH-LOWE-24",
        "glass_name": "Kính Low-E 24mm",
        "total_thick_mm": 24,
        "glass_type": "LOWE",
        "item_code": "KINH-LOWE-24",
    },
    {
        "glass_code": "KINH-DON-8",
        "glass_name": "Kính dán 8mm",
        "total_thick_mm": 8,
        "glass_type": "DON",
        "item_code": "KINH-DON-8",
    },
)

PROFILE_SYSTEM_VARIABLES = (
    ("OFFSET_FRAME", "48"),
    ("OFFSET_GLASS", "90"),
    ("OFFSET_FIXED", "50"),
    ("OFFSET_DO_NGANG", "48"),
)

PRODUCT_TYPE_PERCENTS = (
    ("nc_pct", 8),
    ("nc_ld_rate", 12),
    ("profit_margin", 16),
)

GLOBAL_VARIABLE_SPECS = (
    ("VAT_RATE", "Thuế VAT", 10),
    ("OH_VC_PCT", "% VC overhead", 3),
    ("OH_QLY_PCT", "% QL overhead", 3),
)

CALC_METHOD_SPECS = (
    {
        "calc_pattern_code": "LENGTH_TO_WEIGHT",
        "calc_pattern_name": "Tính kg theo mét dài",
        "calc_formula": "(Dài mm / 1000) x TLR",
        "calc_expr": "(w/1000)*tlr",
        "calc_fn": "lambda w,h,tlr,**kw: (w/1000)*tlr",
        "input_vars": ["width", "weight_per_unit"],
        "output_unit": "kg",
        "group": "A-Tuyến tính",
        "sort_order": 10,
    },
    {
        "calc_pattern_code": "AREA",
        "calc_pattern_name": "Diện tích m2 (legacy)",
        "calc_formula": "(Dài mm / 1000) x (Cao mm / 1000)",
        "calc_expr": "(w/1000)*(h/1000)",
        "calc_fn": "lambda w,h,tlr,**kw: (w/1000)*(h/1000)",
        "input_vars": ["width", "height"],
        "output_unit": "m2",
        "group": "B-Diện tích",
        "sort_order": 200,
    },
    {
        "calc_pattern_code": "LENGTH_ONLY",
        "calc_pattern_name": "Mét dài (legacy)",
        "calc_formula": "Dài mm / 1000",
        "calc_expr": "w/1000",
        "calc_fn": "lambda w,h,tlr,**kw: w/1000",
        "input_vars": ["width"],
        "output_unit": "m",
        "group": "A-Tuyến tính",
        "sort_order": 210,
    },
    {
        "calc_pattern_code": "COUNT",
        "calc_pattern_name": "Đếm số cái",
        "calc_formula": "1",
        "calc_expr": "1",
        "calc_fn": "lambda w,h,tlr,**kw: 1",
        "input_vars": [],
        "output_unit": "cái",
        "group": "E-Đếm",
        "sort_order": 90,
    },
)

#: (mã, tên, vai trò, bucket cha, kiểu nguồn) — theo seed chuẩn.
COST_BUCKET_SPECS = (
    ("VL_NHOM", "Vật liệu nhôm", "LEAF", "TONG_VL",
     "aggregate_from_items"),
    ("VL_KINH", "Vật liệu kính", "LEAF", "TONG_VL",
     "aggregate_from_items"),
    ("VL_VTP", "Vật tư phụ", "LEAF", "TONG_VL",
     "aggregate_from_items"),
    ("VL_PK", "Phụ kiện", "LEAF", "TONG_VL", "aggregate_from_items"),
    ("TONG_VL", "Tổng vật liệu", "AGGREGATE", "", "formula"),
    ("NC_SX", "Nhân công SX", "LEAF", "TONG_NC", "formula"),
    ("NC_LD", "Nhân công LĐ", "LEAF", "TONG_NC", "formula"),
    ("TONG_NC", "Tổng nhân công", "AGGREGATE", "", "formula"),
    ("OH_VC", "Overhead VC", "LEAF", "TONG_OH", "formula"),
    ("OH_QLY", "Overhead QL", "LEAF", "TONG_OH", "formula"),
    ("TONG_OH", "Tổng overhead", "AGGREGATE", "", "formula"),
    ("GIA_THANH", "Giá thành", "AGGREGATE", "", "formula"),
    ("GIA_BAN", "Giá bán chưa VAT", "AGGREGATE", "", "formula"),
    ("GIA_VAT", "Giá bán có VAT", "AGGREGATE", "", "formula"),
)

#: danh mục vật liệu nền cho ví dụ (chỉ tạo nếu chưa có).
#: (mã, tên, pattern mặc định, bucket, requires_item_code,
#:  requires_price_base_item, requires_glass_master,
#:  requires_ctx_inject_prefix, has_weight, has_dimensions)
MATERIAL_CATEGORY_SPECS = (
    ("NHOM", "Nhôm", "LENGTH_TO_WEIGHT", "VL_NHOM", 1, 1, 0, 0, 1, 1),
    ("KINH", "Kính", "AREA", "VL_KINH", 1, 0, 1, 1, 0, 1),
    ("VTP", "Vật tư phụ", "LENGTH_ONLY", "VL_VTP", 1, 0, 0, 0, 0, 1),
    ("PK", "Phụ kiện", "COUNT", "VL_PK", 1, 0, 0, 0, 0, 0),
)

ITEM_GROUP_SPECS = (
    ("KINH", "All Item Groups", 0),
    ("VTP", "All Item Groups", 0),
)

UOM_SPECS = ("Kg", "m", "m2", "Nos", "Bộ")

BRAND_SPECS = ("XINGFA",)

#: (slug, nhãn, mã danh mục vật liệu) — slug dòng của ví dụ; chỉ tạo nếu thiếu.
SLUG_SPECS = (
    ("khung_ngang_tren", "Khung ngang trên", "NHOM"),
    ("khung_ngang_duoi", "Khung ngang dưới", "NHOM"),
    ("khung_dung", "Khung đứng", "NHOM"),
    ("do_ngang", "Đố ngang", "NHOM"),
    ("canh_ngang", "Cánh ngang", "NHOM"),
    ("canh_dung", "Cánh đứng", "NHOM"),
    ("kinh_tren", "Kính cố định trên", "KINH"),
    ("kinh_duoi", "Kính cánh dưới", "KINH"),
    ("nep_kinh_tren", "Nẹp kính trên", "NHOM"),
    ("nep_kinh_duoi", "Nẹp kính dưới", "NHOM"),
    ("keo_tren", "Keo dán kính trên", "VTP"),
    ("keo_duoi", "Keo dán kính dưới", "VTP"),
    ("gioang", "Gioăng", "VTP"),
    ("vit", "Vít", "VTP"),
)

#: Biến hệ thống cần cho công thức ví dụ. OFFSET_* lấy từ bảng con
#: `AL Profile System.system_variables` (source_field để trống);
#: NC_*/PROFIT lấy từ `AL Product Type`; VAT/OH là hằng số toàn cục.
SYSTEM_VARIABLE_SPECS = (
    {
        "var_name": "OFFSET_FRAME", "var_label": "Khe hở khung-cánh",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "AL Profile System", "source_field": "",
        "default_value": "",
    },
    {
        "var_name": "OFFSET_GLASS", "var_label": "Khe hở cánh-kính",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "AL Profile System", "source_field": "",
        "default_value": "",
    },
    {
        "var_name": "OFFSET_FIXED", "var_label": "Khe hở khung-kính cố định",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "AL Profile System", "source_field": "",
        "default_value": "",
    },
    {
        "var_name": "OFFSET_DO_NGANG", "var_label": "Khe hở đố ngang",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "AL Profile System", "source_field": "",
        "default_value": "",
    },
    {
        "var_name": "NC_SX_PCT", "var_label": "% Nhân công SX",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "AL Product Type", "source_field": "nc_pct",
        "default_value": "",
    },
    {
        "var_name": "NC_LD_PCT", "var_label": "% Nhân công LĐ",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "AL Product Type", "source_field": "nc_ld_rate",
        "default_value": "",
    },
    {
        "var_name": "PROFIT_MARGIN", "var_label": "% Lợi nhuận",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "AL Product Type",
        "source_field": "profit_margin", "default_value": "",
    },
    {
        "var_name": "VAT_RATE", "var_label": "Thuế VAT",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "", "source_field": "", "default_value": "10",
    },
    {
        "var_name": "OH_VC_PCT", "var_label": "% VC overhead",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "", "source_field": "", "default_value": "3",
    },
    {
        "var_name": "OH_QLY_PCT", "var_label": "% QL overhead",
        "var_type": "Float", "group_label": "System",
        "source_doctype": "", "source_field": "", "default_value": "3",
    },
)

#: Biến người dùng nhập (bổ sung cùng bộ với seed cũ để hộp thoại báo giá có
#: đủ tham số như ví dụ cũ). Chỉ tạo nếu Library chưa có.
USER_VARIABLE_SPECS = (
    {
        "var_name": "W_mm", "var_label": "Chiều rộng (mm)",
        "var_type": "Float", "group_label": "Thông số nhập",
        "default_value": "2400",
    },
    {
        "var_name": "H_mm", "var_label": "Chiều cao (mm)",
        "var_type": "Float", "group_label": "Thông số nhập",
        "default_value": "2600",
    },
    {
        "var_name": "TransomHeight_mm", "var_label": "Cao ô kính cố định (mm)",
        "var_type": "Float", "group_label": "Thông số nhập",
        "default_value": "600",
    },
    # Bốn biến kích thước của ví dụ CDMQ-4C (cửa 4 cánh + 2 ô kính +
    # vách bên). BOM-CDMQ-4C dùng các biến này trong công thức chiều cao
    # kính; thiếu chúng trong Thư viện biến ⇒ dialog không có ô nhập ⇒
    # FormulaEngine trả 0 cho chiều cao kính.
    {
        "var_name": "TransomHeightTop", "var_label": "Cao ô kính trên (mm)",
        "var_type": "Float", "group_label": "Thông số nhập",
        "default_value": "600",
    },
    {
        "var_name": "TransomHeightBottom",
        "var_label": "Cao ô kính dưới (mm)",
        "var_type": "Float", "group_label": "Thông số nhập",
        "default_value": "400",
    },
    {
        "var_name": "SideLiteWidth", "var_label": "Rộng vách kính (mm)",
        "var_type": "Float", "group_label": "Thông số nhập",
        "default_value": "800",
    },
    {
        "var_name": "SideLiteHeight", "var_label": "Cao vách kính (mm)",
        "var_type": "Float", "group_label": "Thông số nhập",
        "default_value": "2800",
    },
    {
        "var_name": "n_panel", "var_label": "Số cánh",
        "var_type": "Int", "group_label": "Thông số nhập",
        "default_value": "2",
    },
    {
        "var_name": "aluminum_color", "var_label": "Màu nhôm",
        "var_type": "Link", "link_doctype": "AL Color Standard",
        "group_label": "Màu sắc", "default_value": "WHITE",
    },
    {
        "var_name": "aluminum_origin", "var_label": "Xuất xứ nhôm",
        "var_type": "Select", "select_options": "IMPORT\nDOMESTIC",
        "group_label": "Xuất xứ", "default_value": "IMPORT",
    },
    {
        "var_name": "aluminum_thickness", "var_label": "Độ dày nhôm (micron)",
        "var_type": "Float", "group_label": "Kỹ thuật",
        "default_value": "20",
    },
    {
        "var_name": "aluminum_surface", "var_label": "Bề mặt hoàn thiện",
        "var_type": "Select",
        "select_options": "POWDER_COATED\nANODIZED\nWOOD_GRAIN",
        "group_label": "Kỹ thuật", "default_value": "POWDER_COATED",
    },
    {
        "var_name": "installation_height_m",
        "var_label": "Chiều cao lắp đặt (m)", "var_type": "Float",
        "group_label": "Thi công", "default_value": "3",
    },
    {
        "var_name": "glass_master", "var_label": "Loại kính",
        "var_type": "Link", "link_doctype": "AL Glass Master",
        "group_label": "Cấu hình", "default_value": "",
    },
    {
        "var_name": "accessory_set", "var_label": "Bộ phụ kiện",
        "var_type": "Link", "link_doctype": "AL Accessory Set",
        "group_label": "Cấu hình", "default_value": "",
    },
)

ROW_LITERAL_VARIABLE_SPECS = (
    {
        "var_name": "total_thick_mm", "var_label": "Độ dày kính",
        "var_type": "Float", "group_label": "Row Literals",
        "source_doctype": "AL Glass Master",
        "source_field": "total_thick_mm", "sort_order": 65,
    },
    {
        "var_name": "glass_type", "var_label": "Loại kính",
        "var_type": "Data", "group_label": "Row Literals",
        "source_doctype": "AL Glass Master",
        "source_field": "glass_type", "sort_order": 80,
    },
)

#: Thứ tự biến cần có trong bộ biến `VS-CDMQ` (khớp ví dụ cũ + 2 biến lựa
#: chọn phụ kiện của dữ liệu mới).
VARIABLE_SET_ORDER = (
    "W_mm",
    "H_mm",
    "TransomHeight_mm",
    "n_panel",
    "aluminum_color",
    "aluminum_origin",
    "aluminum_thickness",
    "aluminum_surface",
    "glass_master",
    "accessory_set",
    "installation_height_m",
    "loai_khoa",
    "loai_ban_le",
)

VARIABLE_SET_REQUIRED = frozenset({
    "W_mm", "H_mm", "n_panel", "loai_khoa", "loai_ban_le",
})

VARIABLE_SET_DEFAULTS = {
    "W_mm": "2400",
    "H_mm": "2600",
    "TransomHeight_mm": "600",
    "n_panel": "2",
    "aluminum_color": "WHITE",
    "aluminum_origin": "IMPORT",
    "aluminum_thickness": "20",
    "aluminum_surface": "POWDER_COATED",
    "installation_height_m": "3",
    "glass_master": "",
    "accessory_set": "",
}

#: Dòng AL Bom Item của ví dụ 2C. Đuôi `_tren/_duoi` dùng chung công thức
#: cross-row với ví dụ cũ để engine chạy đúng chuỗi giá.
BOM_ROWS = (
    {
        "slug": "khung_ngang_tren", "line_name": "Khung ngang trên",
        "category": "NHOM", "mode": "Fixed", "item_code": "XF-C3328",
        "width": "W_mm", "height": "", "qty": "1",
        "calc_pattern": "LENGTH_TO_WEIGHT", "cost_bucket": "VL_NHOM",
        "price_base_item": "XF-C3328",
    },
    {
        "slug": "khung_ngang_duoi", "line_name": "Khung ngang dưới",
        "category": "NHOM", "mode": "Fixed", "item_code": "XF-C3328",
        "width": "W_mm", "height": "", "qty": "1",
        "calc_pattern": "LENGTH_TO_WEIGHT", "cost_bucket": "VL_NHOM",
        "price_base_item": "XF-C3328",
    },
    {
        "slug": "khung_dung", "line_name": "Khung đứng",
        "category": "NHOM", "mode": "Fixed", "item_code": "XF-C3328",
        "width": "H_mm", "height": "", "qty": "2",
        "calc_pattern": "LENGTH_TO_WEIGHT", "cost_bucket": "VL_NHOM",
        "price_base_item": "XF-C3328",
    },
    {
        "slug": "do_ngang", "line_name": "Đố ngang",
        "category": "NHOM", "mode": "Fixed", "item_code": "XF-C3203",
        "width": "W_mm - 2*OFFSET_DO_NGANG", "height": "", "qty": "1",
        "calc_pattern": "LENGTH_TO_WEIGHT", "cost_bucket": "VL_NHOM",
        "price_base_item": "XF-C3328",
    },
    {
        "slug": "canh_ngang", "line_name": "Cánh ngang",
        "category": "NHOM", "mode": "Fixed", "item_code": "XF-C3304",
        "width": "safe_div(W_mm, n_panel, 0) - OFFSET_FRAME",
        "height": "", "qty": "2*n_panel",
        "calc_pattern": "LENGTH_TO_WEIGHT", "cost_bucket": "VL_NHOM",
        "price_base_item": "XF-C3328",
    },
    {
        "slug": "canh_dung", "line_name": "Cánh đứng",
        "category": "NHOM", "mode": "Fixed", "item_code": "XF-C3303",
        "width": "(H_mm - TransomHeight_mm) - OFFSET_FRAME",
        "height": "", "qty": "2*n_panel",
        "calc_pattern": "LENGTH_TO_WEIGHT", "cost_bucket": "VL_NHOM",
        "price_base_item": "XF-C3328",
    },
    {
        "slug": "kinh_tren", "line_name": "Kính cố định trên",
        "category": "KINH", "mode": "Fixed", "item_code": "KINH-LOWE-24",
        "width": "W_mm - 2*OFFSET_FIXED",
        "height": "TransomHeight_mm - OFFSET_FIXED", "qty": "1",
        "calc_pattern": "AREA", "cost_bucket": "VL_KINH",
        "price_base_item": "",
        "default_glass_master": GLASS_MASTER_CODE,
    },
    {
        "slug": "kinh_duoi", "line_name": "Kính cánh dưới",
        "category": "KINH", "mode": "Fixed", "item_code": "KINH-LOWE-24",
        "width": "safe_div(W_mm, n_panel, 0) - OFFSET_GLASS",
        "height": "(H_mm - TransomHeight_mm) - OFFSET_GLASS",
        "qty": "n_panel",
        "calc_pattern": "AREA", "cost_bucket": "VL_KINH",
        "price_base_item": "",
        "default_glass_master": GLASS_MASTER_CODE,
    },
    {
        "slug": "nep_kinh_tren", "line_name": "Nẹp kính trên",
        "category": "NHOM", "mode": "Rule",
        "item_rule": RULE_NEP_TOP, "rule_input_row": "kinh_tren",
        "width": "2*(items.kinh_tren.width + items.kinh_tren.height)",
        "height": "", "qty": "2",
        "calc_pattern": "LENGTH_TO_WEIGHT", "cost_bucket": "VL_NHOM",
        "price_base_item": "XF-C3328",
    },
    {
        "slug": "nep_kinh_duoi", "line_name": "Nẹp kính dưới",
        "category": "NHOM", "mode": "Rule",
        "item_rule": RULE_NEP_BOTTOM, "rule_input_row": "kinh_duoi",
        "width": "2*(items.kinh_duoi.width + items.kinh_duoi.height)",
        "height": "", "qty": "2*n_panel",
        "calc_pattern": "LENGTH_TO_WEIGHT", "cost_bucket": "VL_NHOM",
        "price_base_item": "XF-C3328",
    },
    {
        "slug": "keo_tren", "line_name": "Keo dán kính trên",
        "category": "VTP", "mode": "Rule",
        "item_rule": RULE_KEO, "rule_input_row": "kinh_tren",
        "width": "2*(items.kinh_tren.width + items.kinh_tren.height)",
        "height": "", "qty": "1",
        "calc_pattern": "LENGTH_ONLY", "cost_bucket": "VL_VTP",
        "price_base_item": "",
    },
    {
        "slug": "keo_duoi", "line_name": "Keo dán kính dưới",
        "category": "VTP", "mode": "Rule",
        "item_rule": RULE_KEO, "rule_input_row": "kinh_duoi",
        "width": "2*(items.kinh_duoi.width + items.kinh_duoi.height)",
        "height": "", "qty": "n_panel",
        "calc_pattern": "LENGTH_ONLY", "cost_bucket": "VL_VTP",
        "price_base_item": "",
    },
    {
        "slug": "gioang", "line_name": "Gioăng",
        "category": "VTP", "mode": "Fixed", "item_code": "GIO-EPDM-55",
        "width": ("items.khung_ngang_tren.width "
                  "+ items.khung_ngang_duoi.width "
                  "+ 2*items.khung_dung.width"),
        "height": "", "qty": "1",
        "calc_pattern": "LENGTH_ONLY", "cost_bucket": "VL_VTP",
        "price_base_item": "",
    },
    {
        "slug": "vit", "line_name": "Vít",
        "category": "VTP", "mode": "Fixed", "item_code": "VIT-TK-35X16",
        "width": "", "height": "", "qty": "10*n_panel + 8",
        "calc_pattern": "COUNT", "cost_bucket": "VL_VTP",
        "price_base_item": "",
    },
)

#: (line_code, nhãn, công thức, cost_bucket, is_subtotal, is_final_price,
#:  is_pre_vat_price, unit) — 14 dòng chuẩn, sửa sẵn chia-cho-0 như patch
#: v28_13. `unit` để trống = hiển thị VNĐ; dòng diện tích ghi `m2`.
COST_TEMPLATE_LINES = (
    ("TONG_VL", "Tổng vật liệu",
     "VL_NHOM + VL_KINH + VL_VTP + VL_PK", "TONG_VL", 1, 0, 0, ""),
    ("TONG_M2", "Tổng diện tích",
     "(W_mm/1000)*(H_mm/1000)", "", 0, 0, 0, "m2"),
    ("NC_SX", "Nhân công sản xuất",
     "NC_SX_PCT * TONG_VL", "NC_SX", 0, 0, 0, ""),
    ("NC_LD", "Nhân công lắp đặt",
     "NC_LD_PCT * TONG_VL * lookup_rule('RULE-HEIGHT-MULT', "
     "installation_height_m)", "NC_LD", 0, 0, 0, ""),
    ("TONG_NC", "Tổng nhân công",
     "NC_SX + NC_LD", "TONG_NC", 1, 0, 0, ""),
    ("OH_VC", "Overhead vận chuyển",
     "OH_VC_PCT * TONG_VL", "OH_VC", 0, 0, 0, ""),
    ("OH_QLY", "Overhead quản lý",
     "OH_QLY_PCT * (TONG_VL + TONG_NC)", "OH_QLY", 0, 0, 0, ""),
    ("TONG_OH", "Tổng overhead",
     "OH_VC + OH_QLY", "TONG_OH", 1, 0, 0, ""),
    ("GIA_THANH", "Giá thành",
     "TONG_VL + TONG_NC + TONG_OH", "GIA_THANH", 1, 0, 0, ""),
    ("PROFIT", "Lợi nhuận",
     "PROFIT_MARGIN * GIA_THANH", "", 0, 0, 0, ""),
    ("GIA_BAN", "Giá bán chưa VAT",
     "GIA_THANH + PROFIT", "GIA_BAN", 1, 0, 1, ""),
    ("DON_GIA_M2", "Đơn giá m2",
     "safe_div(GIA_BAN, TONG_M2, 0)", "", 0, 0, 0, ""),
    ("VAT", "Thuế VAT",
     "VAT_RATE * GIA_BAN", "", 0, 0, 0, ""),
    ("GIA_VAT", "Giá bán có VAT",
     "GIA_BAN + VAT", "GIA_VAT", 1, 1, 0, ""),
)

HEIGHT_RULE_THRESHOLDS = (
    (0, 10, 1.0),
    (10.1, 30, 1.2),
    (30.1, 60, 1.5),
    (60.1, 999, 2.0),
)

KEO_RULE_LOOKUPS = (
    ("LOWE", "KEO-TT-01"),
    ("DON", "KEO-TT-02"),
)


# ═══════════════════════════════════════════════════════════════════
# Tiện ích
# ═══════════════════════════════════════════════════════════════════
def _mark(stats, action, key):
    stats[action].append(key)


def _insert(values):
    doc = frappe.get_doc(values)
    doc.flags.ignore_permissions = True
    doc.insert(ignore_permissions=True)
    return doc


def _exists(doctype, name):
    return bool(frappe.db.exists(doctype, name))


def _clear_doc_cache(doctype, name):
    """Xoá cache document trước khi snapshot đọc lại bản vừa ghi."""
    try:
        if hasattr(frappe, "clear_document_cache"):
            frappe.clear_document_cache(doctype, name)
    except Exception:
        pass


def _select_options_text(var_doc):
    rows = var_doc.get("select_option_rows") or []
    values = [
        str(row.get("option_value") or "").strip() for row in rows
    ]
    values = [value for value in values if value]
    if values:
        return "\n".join(values)
    return str(var_doc.get("select_options") or "")


def _item_has_category_field():
    try:
        return bool(frappe.get_meta("Item").has_field("al_material_category"))
    except Exception:
        return False


def _validate_sample_master_data():
    """Chặn sớm khi chưa nạp dữ liệu mẫu mới (thay vì tạo Ví dụ trên dữ liệu dở)."""
    missing = []
    for doctype, name in (
        ("AL Profile System", PROFILE_SYSTEM),
        ("AL Rule", RULE_NEP_TOP),
        ("AL Rule", RULE_NEP_BOTTOM),
        ("AL Accessory Set", ACCESSORY_SET),
        ("AL Variable Library", "loai_khoa"),
        ("AL Variable Library", "loai_ban_le"),
        ("Item Group", "NHOM_XINGFA"),
    ):
        if not _exists(doctype, name):
            missing.append("%s '%s'" % (doctype, name))
    for code in REQUIRED_ALUMINUM_ITEMS:
        if not _exists("Item", code):
            missing.append("Item '%s'" % code)
    if missing:
        frappe.throw(
            "Chưa có dữ liệu mẫu mới (thiếu %s). Chạy trước patch "
            "alumglass.patches.v1_0.import_sample_master_data (nạp "
            "mau_data.md + mau_bo_phu_kien.md) rồi chạy lại ví dụ BOM."
            % ", ".join(missing[:8])
        )


# ═══════════════════════════════════════════════════════════════════
# 1. Dữ liệu nền (chỉ tạo nếu thiếu)
# ═══════════════════════════════════════════════════════════════════
def _ensure_calc_methods(stats):
    for spec in CALC_METHOD_SPECS:
        code = spec["calc_pattern_code"]
        if _exists("AL Quantity Calc Method", code):
            continue
        values = dict(spec)
        values["doctype"] = "AL Quantity Calc Method"
        values["input_vars"] = json.dumps(spec["input_vars"])
        _insert(values)
        _mark(stats, "created", "AL Quantity Calc Method:%s" % code)


def _ensure_cost_buckets(stats):
    for code, name, role, _parent, source_type in COST_BUCKET_SPECS:
        if _exists("AL Cost Bucket", code):
            continue
        _insert({
            "doctype": "AL Cost Bucket",
            "bucket_code": code,
            "bucket_name": name,
            "bucket_role": role,
            "source_type": source_type,
            "is_active": 1,
        })
        _mark(stats, "created", "AL Cost Bucket:%s" % code)
    for code, _name, _role, parent, _source_type in COST_BUCKET_SPECS:
        if not parent or not _exists("AL Cost Bucket", code):
            continue
        current = frappe.db.get_value("AL Cost Bucket", code, "parent_bucket")
        if not current and _exists("AL Cost Bucket", parent):
            frappe.db.set_value("AL Cost Bucket", code, "parent_bucket",
                                parent, update_modified=False)


def _ensure_material_categories(stats):
    for (code, name, calc, bucket, ri, rpbi, rgm, rctx, hw,
         hd) in MATERIAL_CATEGORY_SPECS:
        if _exists("AL Material Category", code):
            continue
        if not _exists("AL Quantity Calc Method", calc):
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
            "is_active": 1,
        })
        _mark(stats, "created", "AL Material Category:%s" % code)


def _ensure_item_groups_uoms_brands(stats):
    for name, parent, is_group in ITEM_GROUP_SPECS:
        if _exists("Item Group", name):
            continue
        _insert({
            "doctype": "Item Group",
            "item_group_name": name,
            "parent_item_group": parent,
            "is_group": is_group,
        })
        _mark(stats, "created", "Item Group:%s" % name)
    for uom in UOM_SPECS:
        if _exists("UOM", uom):
            continue
        _insert({"doctype": "UOM", "uom_name": uom})
        _mark(stats, "created", "UOM:%s" % uom)
    for brand in BRAND_SPECS:
        if _exists("Brand", brand):
            continue
        _insert({"doctype": "Brand", "brand": brand})
        _mark(stats, "created", "Brand:%s" % brand)


def _ensure_colors_and_glass_types(stats):
    for code, name in COLOR_STANDARD_SPECS:
        if _exists("AL Color Standard", code):
            continue
        _insert({
            "doctype": "AL Color Standard",
            "color_code": code,
            "color_name": name,
        })
        _mark(stats, "created", "AL Color Standard:%s" % code)
    for code, name in GLASS_TYPE_SPECS:
        if _exists("AL Glass Type", code):
            continue
        _insert({
            "doctype": "AL Glass Type",
            "type_code": code,
            "type_name": name,
        })
        _mark(stats, "created", "AL Glass Type:%s" % code)


def _ensure_slugs(stats):
    for slug, label, category in SLUG_SPECS:
        if _exists("AL Slug Library", slug):
            continue
        _insert({
            "doctype": "AL Slug Library",
            "slug": slug,
            "label": label,
            "category": category,
            "is_active": 1,
        })
        _mark(stats, "created", "AL Slug Library:%s" % slug)


# ═══════════════════════════════════════════════════════════════════
# 2. Item + kính mẫu + Item Price ví dụ
# ═══════════════════════════════════════════════════════════════════
def _ensure_supporting_items(stats):
    has_category = _item_has_category_field()
    for spec in SUPPORTING_ITEM_SPECS:
        code = spec["item_code"]
        if _exists("Item", code):
            continue
        values = {
            "doctype": "Item",
            "item_code": code,
            "item_name": spec["item_name"],
            "item_group": spec["item_group"],
            "stock_uom": spec["stock_uom"],
            "weight_per_unit": float(spec.get("weight_per_unit") or 0),
            "is_stock_item": 1,
            "description": (
                "Bổ sung ngoài 2 tệp mẫu (khôi phục mã ví dụ của seed cũ) — "
                "chỉ phục vụ ví dụ BOM mới; không phải dữ liệu khách."
            ),
        }
        if has_category and spec.get("material_category"):
            values["al_material_category"] = spec["material_category"]
        _insert(values)
        _mark(stats, "created", "Item:%s" % code)


def _ensure_glass_masters(stats):
    for spec in GLASS_MASTER_SPECS:
        code = spec["glass_code"]
        if not _exists("AL Glass Master", code):
            values = dict(spec)
            values["doctype"] = "AL Glass Master"
            _insert(values)
            _mark(stats, "created", "AL Glass Master:%s" % code)
            continue
        # Bản cũ sau khi dọn master data có thể còn nhưng `item_code` trống.
        current = frappe.db.get_value("AL Glass Master", code, "item_code")
        if not current and _exists("Item", spec["item_code"]):
            frappe.db.set_value("AL Glass Master", code, "item_code",
                                spec["item_code"], update_modified=False)
            _mark(stats, "updated", "AL Glass Master:%s.item_code" % code)


def _ensure_item_prices(stats):
    prices = {}
    prices.update(EXAMPLE_ALUMINUM_PRICES)
    prices.update(SUPPORTING_ITEM_PRICES)
    for code, rate in prices.items():
        if not _exists("Item", code):
            continue
        existing = frappe.get_all(
            "Item Price",
            filters={"item_code": code, "price_list": PRICE_LIST},
            fields=["name"],
            limit=1,
        ) or []
        if existing:
            continue
        _insert({
            "doctype": "Item Price",
            "item_code": code,
            "price_list": PRICE_LIST,
            "price_list_rate": rate,
            "currency": CURRENCY,
            "buying": 0,
            "selling": 1,
        })
        _mark(stats, "created", "Item Price:%s" % code)


# ═══════════════════════════════════════════════════════════════════
# 3. Thư viện biến + hệ nhôm + sản phẩm + hằng số
# ═══════════════════════════════════════════════════════════════════
def _ensure_variables(stats):
    for spec in SYSTEM_VARIABLE_SPECS:
        name = spec["var_name"]
        if _exists("AL Variable Library", name):
            continue
        _insert({
            "doctype": "AL Variable Library",
            "var_name": name,
            "var_label": spec["var_label"],
            "var_type": spec["var_type"],
            "group_label": spec.get("group_label") or "System",
            "default_value": spec.get("default_value") or "",
            "is_system": 1,
            "is_input": 0,
            "is_active": 1,
            "usage": "Toàn đơn",
            "source_doctype": spec.get("source_doctype") or None,
            "source_field": spec.get("source_field") or None,
        })
        _mark(stats, "created", "AL Variable Library:%s" % name)

    for spec in USER_VARIABLE_SPECS:
        name = spec["var_name"]
        if _exists("AL Variable Library", name):
            continue
        _insert({
            "doctype": "AL Variable Library",
            "var_name": name,
            "var_label": spec["var_label"],
            "var_type": spec["var_type"],
            "link_doctype": spec.get("link_doctype") or None,
            "select_options": spec.get("select_options") or None,
            "default_value": spec.get("default_value") or "",
            "group_label": spec.get("group_label") or "Thông số nhập",
            "is_system": 0,
            "is_input": 1,
            "is_active": 1,
            "usage": "Người dùng nhập",
            "description": "Biến người dùng nhập của ví dụ BOM mới.",
        })
        _mark(stats, "created", "AL Variable Library:%s" % name)

    for spec in ROW_LITERAL_VARIABLE_SPECS:
        name = spec["var_name"]
        if _exists("AL Variable Library", name):
            continue
        _insert({
            "doctype": "AL Variable Library",
            "var_name": name,
            "var_label": spec["var_label"],
            "var_type": spec["var_type"],
            "group_label": "Row Literals",
            "sort_order": spec.get("sort_order") or 0,
            "is_system": 0,
            "is_input": 0,
            "is_active": 1,
            "usage": "Từng dòng",
            "source_doctype": spec.get("source_doctype") or None,
            "source_field": spec.get("source_field") or None,
        })
        _mark(stats, "created", "AL Variable Library:%s" % name)

    # Biến lựa chọn phụ kiện do `import_sample_master_data` tạo; thiếu ⇒
    # không đoán lại options ở đây (nguồn sự thật là mau_bo_phu_kien.md).
    for name in ("loai_khoa", "loai_ban_le"):
        if not _exists("AL Variable Library", name):
            frappe.throw(
                "Thiếu biến lựa chọn '%s' — chạy trước patch "
                "alumglass.patches.v1_0.import_sample_master_data." % name
            )


def _ensure_profile_system(stats):
    doc = frappe.get_doc("AL Profile System", PROFILE_SYSTEM)
    existing = {
        row.get("variable") for row in (doc.get("system_variables") or [])
    }
    changed = False
    for var_name, value in PROFILE_SYSTEM_VARIABLES:
        if var_name in existing:
            continue
        doc.append("system_variables", {
            "variable": var_name,
            "value": value,
            "is_active": 1,
        })
        changed = True
    if changed:
        doc.flags.ignore_permissions = True
        doc.save(ignore_permissions=True)
        _mark(stats, "updated", "AL Profile System:%s" % PROFILE_SYSTEM)


def _ensure_product_type(stats):
    if not _exists("AL Product Type", "DOOR"):
        _insert({
            "doctype": "AL Product Type",
            "type_code": "DOOR",
            "type_name": "Cửa đi",
        })
        _mark(stats, "created", "AL Product Type:DOOR")
    doc = frappe.get_doc("AL Product Type", "DOOR")
    updates = {}
    for field, value in PRODUCT_TYPE_PERCENTS:
        if not doc.get(field):
            updates[field] = value
    if updates:
        frappe.db.set_value("AL Product Type", "DOOR", updates,
                            update_modified=False)
        _mark(stats, "updated", "AL Product Type:DOOR")


def _ensure_global_variables(stats):
    for var_name, label, value in GLOBAL_VARIABLE_SPECS:
        if _exists("Formula Global Variable", var_name):
            continue
        _insert({
            "doctype": "Formula Global Variable",
            "var_name": var_name,
            "label": label,
            "var_type": "Float",
            "value_source": "CONSTANT",
            "constant_value": str(value),
            "is_active": 1,
        })
        _mark(stats, "created", "Formula Global Variable:%s" % var_name)


# ═══════════════════════════════════════════════════════════════════
# 4. AL Rule bổ sung + AL Variable Set + AL Cost Template
# ═══════════════════════════════════════════════════════════════════
def _ensure_supporting_rules(stats):
    if not _exists("AL Rule", RULE_HEIGHT):
        doc = frappe.get_doc({
            "doctype": "AL Rule",
            "rule_code": RULE_HEIGHT,
            "rule_name": "Hệ số NC theo độ cao",
            "rule_type": "THRESHOLD",
            "result_type": "NUMBER",
            "input_variable": "installation_height_m",
            "input_scope": "GLOBAL",
            "input_label": "Cao lắp đặt",
            "input_unit": "m",
            "is_active": 1,
        })
        for from_value, to_value, result_value in HEIGHT_RULE_THRESHOLDS:
            doc.append("threshold_rows", {
                "from_value": from_value,
                "to_value": to_value,
                "result_value": result_value,
            })
        doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)
        _mark(stats, "created", "AL Rule:%s" % RULE_HEIGHT)

    if not _exists("AL Rule", RULE_KEO):
        doc = frappe.get_doc({
            "doctype": "AL Rule",
            "rule_code": RULE_KEO,
            "rule_name": "Chọn keo theo loại kính",
            "rule_type": "LOOKUP",
            "result_type": "ITEM",
            "input_variable": "glass_type",
            "input_scope": "ROW",
            "input_label": "Loại kính",
            "is_active": 1,
        })
        for key_field, result_item in KEO_RULE_LOOKUPS:
            doc.append("lookup_rows", {
                "key_field": key_field,
                "result_item": result_item,
            })
        doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)
        _mark(stats, "created", "AL Rule:%s" % RULE_KEO)


def _variable_set_row(variable, var_doc, sort_order):
    return {
        "variable": variable,
        "var_label": var_doc.get("var_label") or variable,
        "var_type": var_doc.get("var_type") or "Float",
        "link_doctype": var_doc.get("link_doctype") or "",
        "select_options": _select_options_text(var_doc),
        "default_value": VARIABLE_SET_DEFAULTS.get(
            variable, var_doc.get("default_value") or ""),
        "sort_order": sort_order,
        "is_required": 1 if variable in VARIABLE_SET_REQUIRED else 0,
    }


def _row_get(row, fieldname):
    return row.get(fieldname) if hasattr(row, "get") else getattr(row, fieldname, None)


def _row_set(row, fieldname, value):
    """Ghi 1 field lên dòng con — chịu được cả dict (stub test) lẫn Document."""
    if isinstance(row, dict):
        row[fieldname] = value
    else:
        row.set(fieldname, value)


def _accessory_sets_using_variable(variable):
    """Có `AL Accessory Set` nào còn dòng phụ kiện dùng biến ``variable`` không?

    Đọc 1 lượt bảng con `AL Accessory Item` (⛔ N+1 theo từng bộ): dòng được
    coi là dùng biến nếu `selection_group` bằng tên biến hoặc `qty_formula`
    nhắc tới biến đó. Không đọc được ⇒ trả True (giữ dòng lại, chỉ hạ
    `is_required=0` — an toàn hơn là xoá nhầm lựa chọn đang có người dùng).
    """
    if not variable:
        return False
    try:
        rows = frappe.get_all(
            "AL Accessory Item",
            filters={"parenttype": "AL Accessory Set"},
            fields=["name", "selection_group", "qty_formula"],
        ) or []
    except Exception:
        return True
    pattern = re.compile(r"\b%s\b" % re.escape(variable))
    for row in rows:
        if str(row.get("selection_group") or "").strip() == variable:
            return True
        formula = str(row.get("qty_formula") or "")
        if formula and pattern.search(formula):
            return True
    return False


def _sync_variable_set_row(row, variable, var_doc):
    """Đồng bộ dòng đã có của `VS-CDMQ` theo Library + cấu hình mẫu.

    Cập nhật `var_label`/`var_type`/`select_options`/`link_doctype` theo
    `AL Variable Library` hiện tại và `is_required` theo `VARIABLE_SET_REQUIRED`
    (với biến thuộc `VARIABLE_SET_ORDER`). `default_value` CHỈ điền khi dòng
    đang trống — ⛔ ghi đè giá trị người dùng đã đặt. Trả True nếu có đổi.
    """
    changed = False
    desired = {
        "var_label": var_doc.get("var_label") or variable,
        "var_type": var_doc.get("var_type") or "Float",
        "link_doctype": var_doc.get("link_doctype") or "",
        "select_options": _select_options_text(var_doc),
    }
    for fieldname, value in desired.items():
        if str(_row_get(row, fieldname) or "") != str(value or ""):
            _row_set(row, fieldname, value)
            changed = True
    if variable in VARIABLE_SET_ORDER:
        required = 1 if variable in VARIABLE_SET_REQUIRED else 0
        if int(_row_get(row, "is_required") or 0) != required:
            _row_set(row, "is_required", required)
            changed = True
    current_default = str(_row_get(row, "default_value") or "").strip()
    if not current_default:
        desired_default = VARIABLE_SET_DEFAULTS.get(
            variable, var_doc.get("default_value") or "")
        if str(_row_get(row, "default_value") or "") != str(desired_default or ""):
            _row_set(row, "default_value", desired_default)
            changed = True
    return changed


def _ensure_variable_set(stats):
    if not _exists("AL Variable Set", VARIABLE_SET):
        doc = frappe.get_doc({
            "doctype": "AL Variable Set",
            "set_code": VARIABLE_SET,
            "set_name": "Bộ biến CDMQ-2C",
            "product_type": "DOOR",
            "is_active": 1,
        })
        sort_order = 0
        for variable in VARIABLE_SET_ORDER:
            if not _exists("AL Variable Library", variable):
                continue
            sort_order += 10
            var_doc = frappe.get_doc("AL Variable Library", variable)
            doc.append("items", _variable_set_row(
                variable, var_doc, sort_order))
        doc.flags.ignore_permissions = True
        doc.insert(ignore_permissions=True)
        _mark(stats, "created", "AL Variable Set:%s" % VARIABLE_SET)
        return

    doc = frappe.get_doc("AL Variable Set", VARIABLE_SET)
    items = list(doc.get("items") or [])
    changed = False
    if not doc.get("product_type"):
        doc.set("product_type", "DOOR")
        changed = True

    # Biến `loai_tay_nam` của bộ phụ kiện cũ: mẫu mới không dùng nữa. Gỡ khỏi
    # bộ biến nếu không còn bộ phụ kiện nào dùng; nếu còn dùng thì chỉ hạ
    # `is_required=0`. ⛔ KHÔNG xoá bản ghi `AL Variable Library`.
    loai_tay_nam_row = any(
        str(_row_get(row, "variable") or "").strip() == "loai_tay_nam"
        for row in items
    )
    keep_loai_tay_nam = True
    if loai_tay_nam_row:
        keep_loai_tay_nam = _accessory_sets_using_variable("loai_tay_nam")

    kept = []
    for row in items:
        variable = str(_row_get(row, "variable") or "").strip()
        if variable == "loai_tay_nam" and not keep_loai_tay_nam:
            changed = True
            continue
        if variable and _exists("AL Variable Library", variable):
            var_doc = frappe.get_doc("AL Variable Library", variable)
            if _sync_variable_set_row(row, variable, var_doc):
                changed = True
        if variable == "loai_tay_nam":
            if int(_row_get(row, "is_required") or 0) != 0:
                _row_set(row, "is_required", 0)
                changed = True
        kept.append(row)

    if not keep_loai_tay_nam and loai_tay_nam_row:
        doc.set("items", kept)

    existing = {
        str(_row_get(row, "variable") or "").strip() for row in kept
    }
    next_sort = max(
        [int(_row_get(row, "sort_order") or 0) for row in kept] or [0]
    )
    for variable in VARIABLE_SET_ORDER:
        if variable in existing:
            continue
        if not _exists("AL Variable Library", variable):
            continue
        next_sort += 10
        var_doc = frappe.get_doc("AL Variable Library", variable)
        doc.append("items", _variable_set_row(variable, var_doc, next_sort))
        existing.add(variable)
        changed = True
    if changed:
        doc.flags.ignore_permissions = True
        doc.save(ignore_permissions=True)
        _mark(stats, "updated", "AL Variable Set:%s" % VARIABLE_SET)


def _ensure_cost_template(stats):
    if _exists("AL Cost Template", COST_TEMPLATE):
        return
    doc = frappe.get_doc({
        "doctype": "AL Cost Template",
        "template_code": COST_TEMPLATE,
        "template_name": "Cost Template Chuẩn",
        "is_active": 1,
    })
    for (line_code, label, formula, cost_bucket, is_subtotal,
         is_final_price, is_pre_vat_price, unit) in COST_TEMPLATE_LINES:
        doc.append("items", {
            "line_code": line_code,
            "line_label": label,
            "unit": unit or None,
            "calc_formula": formula,
            "cost_bucket": cost_bucket or None,
            "is_subtotal": is_subtotal,
            "is_final_price": is_final_price,
            "is_pre_vat_price": is_pre_vat_price,
        })
    doc.flags.ignore_permissions = True
    doc.insert(ignore_permissions=True)
    _mark(stats, "created", "AL Cost Template:%s" % COST_TEMPLATE)


# ═══════════════════════════════════════════════════════════════════
# 5. AL BOM + AL BOM Version
# ═══════════════════════════════════════════════════════════════════
def _bom_item_row(spec, glass_categories=None):
    from alumglass.setup.product_uom import resolve_line_uom
    row = {
        "slug": spec["slug"],
        "category": spec["category"],
        "line_name": spec.get("line_name") or spec["slug"],
        "is_glass_category": 1 if (
            glass_categories and spec.get("category") in glass_categories
        ) else 0,
        "is_active": 1,
        "show_condition": "",
        "item_selection_mode": spec["mode"],
        "item_code": spec.get("item_code") or None,
        "item_rule": spec.get("item_rule") or None,
        "rule_input_row": spec.get("rule_input_row") or None,
        "width": spec.get("width") or "",
        "height": spec.get("height") or "",
        "qty": spec.get("qty") or "",
        "calc_pattern": spec.get("calc_pattern") or None,
        "uom": resolve_line_uom(
            spec.get("category"), spec.get("item_code"),
            spec.get("calc_pattern"), default=""),
        "cost_bucket": spec.get("cost_bucket") or None,
        "price_base_item": spec.get("price_base_item") or None,
        "default_glass_master": spec.get("default_glass_master") or None,
    }
    return row


def _ensure_bom(stats):
    existing = frappe.db.get_value(
        "AL BOM", {"bom_code": BOM_CODE}, "name")
    if existing:
        _mark(stats, "skipped", "AL BOM:%s" % BOM_CODE)
        return
    doc = frappe.get_doc({
        "doctype": "AL BOM",
        "bom_code": BOM_CODE,
        "bom_name": BOM_NAME,
        "product_type": "DOOR",
        "brand": "XINGFA",
        "representative_item": REPRESENTATIVE_ITEM,
        "profile_system": PROFILE_SYSTEM,
        "variable_set": VARIABLE_SET,
        "default_accessory_set": ACCESSORY_SET,
        "default_cost_template": COST_TEMPLATE,
        "uom": "Bộ",
        "is_active": 1,
    })
    glass_categories = set(frappe.get_all(
        "AL Material Category",
        filters={"requires_glass_master": 1},
        pluck="name",
    ) or [])
    for spec in BOM_ROWS:
        doc.append("items", _bom_item_row(spec, glass_categories))
    doc.flags.ignore_permissions = True
    doc.insert(ignore_permissions=True)
    _clear_doc_cache("AL BOM", doc.name)
    _mark(stats, "created", "AL BOM:%s" % BOM_CODE)


def _initial_workflow_state(workflow_name):
    rows = frappe.get_all(
        "Workflow Document State",
        filters={"parent": workflow_name},
        fields=["state"],
        order_by="idx asc",
        limit=1,
    ) or []
    return rows[0]["state"] if rows else "Draft"


def strip_legacy_snapshot_keys(value, keys=LEGACY_SNAPSHOT_KEYS):
    """Bỏ các khoá legacy (vd `rule_input_expr`) khỏi JSON snapshot.

    Trả ``(giá trị mới, có_đổi)``; đệ quy dict/list. Chạy lại khi đã sạch
    trả ``có_đổi=False``.
    """
    legacy = set(keys or ())
    if not legacy:
        return value, False

    def _walk(node):
        changed = False
        if isinstance(node, dict):
            out = {}
            for key, val in node.items():
                if key in legacy:
                    changed = True
                    continue
                new_val, sub_changed = _walk(val)
                out[key] = new_val
                changed = changed or sub_changed
            return out, changed
        if isinstance(node, list):
            out = []
            for entry in node:
                new_entry, sub_changed = _walk(entry)
                out.append(new_entry)
                changed = changed or sub_changed
            return out, changed
        return node, False

    return _walk(value)


def strip_legacy_keys_from_snapshot(raw):
    """Xoá khoá legacy khỏi chuỗi JSON snapshot AL BOM Version.

    Trả ``(chuỗi_mới, có_đổi)``. Rỗng/JSON hỏng trả nguyên trạng để không
    làm mất dữ liệu cũ ngoài ý muốn.
    """
    if not raw:
        return raw, False
    try:
        parsed = json.loads(raw) if isinstance(raw, str) else raw
    except (TypeError, ValueError):
        return raw, False
    cleaned, changed = strip_legacy_snapshot_keys(parsed)
    if not changed:
        return raw, False
    return json.dumps(cleaned, ensure_ascii=False, indent=2, default=str), True


def _ensure_bom_version(stats, bom_code=None, version_name=None,
                        cost_template=None):
    """Tạo/xuất bản 1 `AL BOM Version` cho BOM (idempotent).

    Mặc định là ví dụ `BOM-CDMQ-2C-XF55` / `v1.0` (tương thích chữ ký cũ
    `_ensure_bom_version(stats)`); tham số hoá để patch dọn phiên bản cũ tạo
    lại phiên bản mới cho cả các BOM mẫu khác. Trả tên bản ghi version (hoặc
    `None` khi BOM chưa tồn tại).
    """
    bom_code = bom_code or BOM_CODE
    version_name = version_name or VERSION_NAME
    try:
        if not frappe.db.exists("AL BOM", bom_code):
            _mark(stats, "skipped", "AL BOM:%s" % bom_code)
            return None
    except Exception:
        pass
    if not cost_template:
        try:
            cost_template = (
                frappe.db.get_value("AL BOM", bom_code, "default_cost_template")
                or COST_TEMPLATE)
        except Exception:
            cost_template = COST_TEMPLATE

    existing_name = frappe.db.get_value(
        "AL BOM Version",
        {"bom": bom_code, "version_name": version_name},
        "name",
    )
    if existing_name:
        # Rerun sau khi seed dở dang (version Draft, BOM chưa có current_version)
        # ⇒ xuất bản nốt để quotation dùng được; còn lại giữ nguyên bản admin sửa.
        current_version = frappe.db.get_value(
            "AL BOM", bom_code, "current_version")
        state = frappe.db.get_value(
            "AL BOM Version", existing_name, "workflow_state")
        if state == "Draft" and not current_version:
            frappe.db.set_value(
                "AL BOM Version", existing_name, "workflow_state", "Published",
                update_modified=False)
            frappe.db.set_value(
                "AL BOM", bom_code, "current_version", existing_name,
                update_modified=False)
            _mark(stats, "updated", "AL BOM Version:%s" % existing_name)
        elif not current_version and state == "Published":
            frappe.db.set_value(
                "AL BOM", bom_code, "current_version", existing_name,
                update_modified=False)
            _mark(stats, "updated", "AL BOM:%s.current_version" % bom_code)
        else:
            _mark(stats, "skipped", "AL BOM Version:%s" % existing_name)
        return existing_name

    workflow_name = frappe.db.get_value(
        "Workflow",
        {"document_type": "AL BOM Version", "is_active": 1},
        "name",
    )
    values = {
        "doctype": "AL BOM Version",
        "bom": bom_code,
        "version_name": version_name,
        "valid_from": now(),
    }
    if workflow_name:
        # Workflow đang bật chặn insert thẳng vào Published — tạo ở trạng thái
        # đầu cho before_insert chụp snapshot, rồi ghi thẳng Published (patch
        # chạy quyền Administrator) và gán current_version như on_update.
        values["workflow_state"] = _initial_workflow_state(workflow_name)
    else:
        values["workflow_state"] = "Published"
    _clear_doc_cache("AL BOM", bom_code)
    _clear_doc_cache("AL Cost Template", cost_template)
    doc = frappe.get_doc(values)
    doc.flags.ignore_permissions = True
    doc.insert(ignore_permissions=True)

    # Bản chụp vừa sinh từ AL Bom Item hiện tại đã sạch khoá legacy; vẫn lọc
    # phòng hờ nếu site còn field/cột cũ (vd Custom Field sót) để snapshot
    # mới không mang `rule_input_expr`.
    try:
        raw_snapshot = doc.get("bom_set_snapshot") if hasattr(doc, "get") \
            else None
        cleaned, changed = strip_legacy_keys_from_snapshot(raw_snapshot)
        if changed:
            frappe.db.set_value(
                "AL BOM Version", doc.name, "bom_set_snapshot", cleaned,
                update_modified=False)
    except Exception:
        pass

    if workflow_name:
        frappe.db.set_value(
            "AL BOM Version", doc.name, "workflow_state", "Published",
            update_modified=False)
    frappe.db.set_value(
        "AL BOM", bom_code, "current_version", doc.name,
        update_modified=False)
    _clear_doc_cache("AL BOM Version", doc.name)
    _clear_doc_cache("AL BOM", bom_code)
    _mark(stats, "created", "AL BOM Version:%s" % doc.name)
    return doc.name


def ensure_bom_version(bom_code=None, version_name=None, cost_template=None,
                       stats=None):
    """Điểm vào công khai để tạo/xuất bản 1 phiên bản BOM mẫu (idempotent)."""
    stats = stats if stats is not None else {
        "created": [], "updated": [], "skipped": []}
    return _ensure_bom_version(
        stats, bom_code=bom_code, version_name=version_name,
        cost_template=cost_template)


# ═══════════════════════════════════════════════════════════════════
# Điểm vào
# ═══════════════════════════════════════════════════════════════════
def seed_sample_bom_example(commit=False):
    """Tạo/cập nhật ví dụ AL BOM 2C trên master data mới (idempotent).

    Trả `{created, updated, skipped}` để patch/báo cáo log lại. Không tự
    commit trừ khi `commit=True`.
    """
    _validate_sample_master_data()
    stats = {"created": [], "updated": [], "skipped": []}
    _ensure_calc_methods(stats)
    _ensure_cost_buckets(stats)
    _ensure_material_categories(stats)
    _ensure_item_groups_uoms_brands(stats)
    _ensure_colors_and_glass_types(stats)
    _ensure_supporting_items(stats)
    _ensure_glass_masters(stats)
    _ensure_slugs(stats)
    _ensure_variables(stats)
    _ensure_item_prices(stats)
    _ensure_profile_system(stats)
    _ensure_product_type(stats)
    _ensure_global_variables(stats)
    _ensure_supporting_rules(stats)
    _ensure_variable_set(stats)
    _ensure_cost_template(stats)
    _ensure_bom(stats)
    _ensure_bom_version(stats)
    if commit:
        frappe.db.commit()
    return stats
