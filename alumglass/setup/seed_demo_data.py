"""Seed A-Z AlumGlass v28.7 — Cửa đi 2 cánh CDMQ-2C-TRANSOM"""
import json

import frappe

from alumglass.formula_handlers import CALC_EXPR
from alumglass.setup.accessory_draho import (
    DRAHO_ACCESSORY_ROWS,
    DRAHO_ACCESSORY_SET_CODE,
    DRAHO_ACCESSORY_SET_NAME,
    DRAHO_BRAND,
    DRAHO_ITEMS,
    DRAHO_PRICES,
    DRAHO_PRODUCT_TYPE,
    DRAHO_SLUGS,
    DRAHO_VARIABLE_SET,
    SELECTION_VARIABLES,
)
from alumglass.setup.sample_products import (
    SAMPLE_BOM_REPRESENTATIVE_ITEMS,
    ensure_all as ensure_sample_products,
)

def seed_all():
    _uoms(); _global_vars(); _seed_async_threshold(); _item_groups(); _brands(); _color_standards()
    _profile_systems(); _glass_types(); _glass_masters(); _calc_methods()
    _cost_buckets(); _product_type(); _material_categories(); _slug_library()
    _variable_library();
    _variable_set(); _calc_rules(); _items(); _sample_products(); _item_prices()
    _dynamic_item_rules(); _pricing_dimensions(); _variable_dimension_mapping()
    _cost_template()
    _accessory_set(); _accessory_set_draho(); _bom_items_and_set(); _bom(); _bom_version()
    # CDMQ-4C: seed sản phẩm phức tạp (4 cánh + 2 transom + sidelite).
    # ★ 2026-08-18 FIX: trước đây seed_cdmq_4c() KHÔNG được gọi trong seed_all()
    # → run_test.test_cdmq_4c() lỗi "AL BOM BOM-CDMQ-4C not found" trên site mới.
    # Phải chạy SAU _cost_template/_dynamic_item_rules/_items/_item_prices
    # (4C tham chiếu CT-01-STANDARD + RULE-NEP/KEO + items).
    seed_cdmq_4c()
    frappe.db.commit(); print("Seed A-Z complete ✓")

def _ex(dt,k): return frappe.db.exists(dt,k)
def _ins(doc): doc.insert(ignore_permissions=True)

def _row_uom(category="", item_code="", calc_pattern="", default="Nos"):
    from alumglass.setup.product_uom import resolve_line_uom
    return resolve_line_uom(category, item_code, calc_pattern, default=default)

def _uoms():
    for u in ["Kg","m2","m","Nos","Bộ"]:
        if not _ex("UOM",u): _ins(frappe.get_doc({"doctype":"UOM","uom_name":u}))

def _global_vars():
    # Phase 0b: lưu PHẦN TRĂM NGUYÊN (10/3/3) — engine chia 100 → 0.10/0.03/0.03.
    for v,val in [("VAT_RATE",10),("OH_VC_PCT",3),("OH_QLY_PCT",3)]:
        if not _ex("Formula Global Variable",v): _ins(frappe.get_doc({"doctype":"Formula Global Variable","var_name":v,"constant_value":str(val),"value_source":"CONSTANT","var_type":"Float"}))

def _seed_async_threshold():
    """P2 — Global Variable `ASYNC_BOM_THRESHOLD` (mặc định 150 dòng BOM).

    BOM có nhiều hơn N dòng (đếm từ bom_set_snapshot của version pin) sẽ tính
    qua background job (queue long) thay vì đồng bộ trong request — tránh
    timeout khi báo giá công trình lớn. Admin chỉnh trực tiếp trên UI Formula
    Global Variable, 0 dòng code. Idempotent.
    """
    if _ex("Formula Global Variable", "ASYNC_BOM_THRESHOLD"):
        return
    _ins(frappe.get_doc({
        "doctype": "Formula Global Variable",
        "var_name": "ASYNC_BOM_THRESHOLD",
        "label": "Async BOM Threshold (dòng)",
        "var_type": "Int",
        "value_source": "CONSTANT",
        "constant_value": "150",
        "is_active": 1,
        "description": "Số dòng BOM tối đa tính đồng bộ trong request. Vượt ngưỡng này → "
                       "tính qua background job (queue long, timeout 600s) + đẩy kết quả "
                       "về client qua realtime 'alumglass_bom_calc_done'. 0/trống = mọi "
                       "BOM chạy sync.",
    }))

def _item_groups():
    for n,p,ig in [("NHOM_PROFILE","",1),("NHOM_XINGFA","NHOM_PROFILE",0),("NHOM_ALUMIL","NHOM_PROFILE",0),("KINH","",0),("VTP","",0),("ACCESSORY","",0)]:
        if not _ex("Item Group",n): _ins(frappe.get_doc({"doctype":"Item Group","item_group_name":n,"parent_item_group":p or "All Item Groups","is_group":ig}))
    # SAN_PHAM: nhóm LÁ cho SẢN PHẨM HOÀN CHỈNH (Item bán ra) — Item sản phẩm
    # thuộc TRỰC TIẾP nhóm này nên is_group=0 (ERPNext lọc Item Group theo
    # is_group=0). Item Group name = "SAN_PHAM" (code dùng trong get_query
    # filter), tên tiếng Việt đặt trong description.
    if not _ex("Item Group", "SAN_PHAM"):
        _ins(frappe.get_doc({
            "doctype": "Item Group",
            "item_group_name": "SAN_PHAM",
            "parent_item_group": "All Item Groups",
            "is_group": 0,
            "description": "Sản phẩm hoàn chỉnh — Item bán ra (mã sản phẩm) cho quotation.",
        }))
    elif int(frappe.db.get_value("Item Group", "SAN_PHAM", "is_group") or 0):
        frappe.db.set_value("Item Group", "SAN_PHAM", "is_group", 0,
                            update_modified=False)

def _brands():
    for b in ["XINGFA","ALUMIL","KINLONG",DRAHO_BRAND]:
        if not _ex("Brand",b): _ins(frappe.get_doc({"doctype":"Brand","brand":b}))

def _color_standards():
    for c,n in [("WHITE","Trắng"),("DARK","Đen"),("GRAY","Ghi"),("GO","Vân gỗ")]:
        if not _ex("AL Color Standard",c): _ins(frappe.get_doc({"doctype":"AL Color Standard","color_code":c,"color_name":n}))

def _profile_systems():
    for c,n,b,fr,gl,fi,cb in [("XINGFA_55","Xingfa hệ 55","XINGFA",48,90,50,48),("ALUMIL_M9560","Alumil M9560","ALUMIL",44,86,46,44)]:
        if not _ex("AL Profile System",c):
            doc = frappe.get_doc({"doctype":"AL Profile System","system_code":c,"system_name":n,"brand":b})
            for var_name, val in [("OFFSET_FRAME",fr),("OFFSET_GLASS",gl),("OFFSET_FIXED",fi),("OFFSET_DO_NGANG",cb)]:
                doc.append("system_variables", {"variable": var_name, "value": str(val), "is_active": 1})
            _ins(doc)

def _glass_types():
    for c,n in [("DON","Kính dán"),("CUONG_LUC","Kính cường lực"),("HOP","Kính hộp"),("LOWE","Kính Low-E"),("LAM","Kính Lam")]:
        if not _ex("AL Glass Type",c): _ins(frappe.get_doc({"doctype":"AL Glass Type","type_code":c,"type_name":n}))

def _glass_masters():
    for c,n,t,g in [("KINH-LOWE-24","Kính Low-E 24mm",24,"LOWE"),("KINH-DON-8","Kính dán 8mm",8,"DON")]:
        if not _ex("AL Glass Master",c): _ins(frappe.get_doc({"doctype":"AL Glass Master","glass_code":c,"glass_name":n,"total_thick_mm":t,"glass_type":g,"item_code":c}))

# 12 pattern chuẩn theo v28.md §C.4 (Phase 1a) + 2 alias legacy (backward-compat).
# (code, tên tiếng Việt, calc_formula hiển thị, calc_fn, input_vars, output_unit, group, sort_order)
_CALC_PATTERNS = [
    # ── A-Tuyến tính ──
    ("LENGTH_TO_WEIGHT", "Tính kg theo mét dài", "(Dài mm / 1000) × TLR",
     "lambda w,h,tlr,**kw: (w/1000)*tlr", ["width", "weight_per_unit"], "kg", "A-Tuyến tính", 10),
    ("LENGTH_M", "Tính mét dài", "Dài mm / 1000",
     "lambda w,h,tlr,**kw: w/1000", ["width"], "m", "A-Tuyến tính", 20),
    ("HEIGHT_M", "Tính mét cao", "Cao mm / 1000",
     "lambda w,h,tlr,**kw: h/1000", ["height"], "m", "A-Tuyến tính", 30),
    ("LENGTH_TO_PIECES", "Cắt thanh thành đoạn", "(Dài mm / 1000) / Dài mỗi đoạn",
     "lambda w,h,tlr,**kw: (w/1000)/kw.get('piece_length',1)", ["width", "piece_length"], "cái", "A-Tuyến tính", 40),
    # ── B-Diện tích ──
    ("AREA_M2", "Tính diện tích m2", "(Dài mm / 1000) × (Cao mm / 1000)",
     "lambda w,h,tlr,**kw: (w/1000)*(h/1000)", ["width", "height"], "m2", "B-Diện tích", 50),
    ("AREA_TO_WEIGHT", "Tính kg từ diện tích", "(Dài/1000) × (Cao/1000) × TLR",
     "lambda w,h,tlr,**kw: (w/1000)*(h/1000)*tlr", ["width", "height", "weight_per_unit"], "kg", "B-Diện tích", 60),
    # ── C-Chu vi ──
    ("PERIMETER_M", "Tính chu vi mét", "2 × (Dài + Cao) / 1000",
     "lambda w,h,tlr,**kw: 2*(w+h)/1000", ["width", "height"], "m", "C-Chu vi", 70),
    # ── D-Thể tích ──
    ("VOLUME_M3", "Tính thể tích m3", "(Dài/1000) × (Cao/1000) × (Dày/1000)",
     "lambda w,h,tlr,**kw: (w/1000)*(h/1000)*kw.get('depth',0)/1000", ["width", "height", "depth"], "m3", "D-Thể tích", 80),
    # ── E-Đếm / Bộ ──
    ("COUNT", "Đếm số cái", "1",
     "lambda w,h,tlr,**kw: 1", [], "cái", "E-Đếm", 90),
    ("SET", "Đếm số bộ", "1",
     "lambda w,h,tlr,**kw: 1", [], "bộ", "E-Đếm", 100),
    ("COUNT_PER_LENGTH", "Số cái theo khoảng cách", "(Dài/1000) / Khoảng cách",
     "lambda w,h,tlr,**kw: (w/1000)/kw.get('spacing',1)", ["width", "spacing"], "cái", "E-Đếm", 110),
    ("COUNT_PER_AREA", "Số cái theo diện tích", "(Dài/1000) × (Cao/1000) / DT mỗi cái",
     "lambda w,h,tlr,**kw: (w/1000)*(h/1000)/kw.get('area_per_piece',1)", ["width", "height", "area_per_piece"], "cái", "E-Đếm", 120),
    # ── Alias legacy — Bom Item seed vẫn reference AREA / LENGTH_ONLY (backward-compat) ──
    ("AREA", "Diện tích m2 (legacy)", "(Dài mm / 1000) × (Cao mm / 1000)",
     "lambda w,h,tlr,**kw: (w/1000)*(h/1000)", ["width", "height"], "m2", "B-Diện tích", 200),
    ("LENGTH_ONLY", "Mét dài (legacy)", "Dài mm / 1000",
     "lambda w,h,tlr,**kw: w/1000", ["width"], "m", "A-Tuyến tính", 210),
]


def _calc_methods():
    """Pre-seed AL Quantity Calc Method: 12 pattern chuẩn (v28.md §C.4) + 2 alias legacy.

    - `calc_pattern_name` tiếng Việt, `group` theo matrix (A-Tuyến tính / B-Diện tích /
      C-Chu vi / D-Thể tích / E-Đếm), `calc_formula` hiển thị cho user, `input_vars`
      (biến phụ theo pattern — [] = không biến phụ), `output_unit`, `sort_order`.
    - `calc_fn` điền sẵn → hybrid DB-first; rỗng → fallback PATTERN_FORMULAS.
    - UPSERT idempotent: tạo nếu chưa có, cập nhật metadata nếu đã có (không tạo
      duplicate, không đổi hành vi — 12 pattern giữ nguyên calc_fn như cũ).
    - Alias legacy AREA/LENGTH_ONLY giữ record → Bom Item seed reference vẫn resolve
      (golden-safe), đồng thời vẫn có sẵn trong PATTERN_FORMULAS (formula_handlers).
    """
    for c, name, formula, fn, input_vars, unit, group, sort_order in _CALC_PATTERNS:
        fields = {
            "calc_pattern_name": name,
            "calc_formula": formula,
            # B7/Đ5: biểu thức Formula Builder là NGUỒN CHÍNH; `calc_fn` giữ làm
            # đường lùi. Hai vế lấy từ cùng một bảng (formula_handlers.CALC_EXPR)
            # để không trôi khỏi nhau.
            "calc_expr": CALC_EXPR.get(c, ""),
            "calc_fn": fn,
            "output_unit": unit,
            "group": group,
            "sort_order": sort_order,
        }
        # input_vars là JSON field — get_valid_dict Frappe v14 chặn list (chỉ chấp nhận
        # dict được serialize, list thì throw). Truyền/set dạng JSON STRING để save được;
        # khi load Frappe parse về list → so sánh list với list ở dưới.
        input_vars_json = json.dumps(input_vars)
        if _ex("AL Quantity Calc Method", c):
            doc = frappe.get_doc("AL Quantity Calc Method", c)
            changed = doc.get("input_vars") != input_vars
            for f, v in fields.items():
                if doc.get(f) != v:
                    doc.set(f, v)
                    changed = True
            if changed:
                doc.set("input_vars", input_vars_json)
                doc.save(ignore_permissions=True)
        else:
            _ins(frappe.get_doc({"doctype": "AL Quantity Calc Method",
                                 "calc_pattern_code": c, "input_vars": input_vars_json,
                                 **fields}))

def _cost_buckets():
    bkts=[("VL_NHOM","Vật liệu nhôm","LEAF","TONG_VL"),("VL_KINH","Vật liệu kính","LEAF","TONG_VL"),("VL_VTP","Vật tư phụ","LEAF","TONG_VL"),("VL_PK","Phụ kiện","LEAF","TONG_VL"),("TONG_VL","Tổng vật liệu","AGGREGATE",""),("NC_SX","Nhân công SX","LEAF","TONG_NC"),("NC_LD","Nhân công LĐ","LEAF","TONG_NC"),("TONG_NC","Tổng nhân công","AGGREGATE",""),("OH_VC","Overhead VC","LEAF","TONG_OH"),("OH_QLY","Overhead QL","LEAF","TONG_OH"),("TONG_OH","Tổng overhead","AGGREGATE",""),("GIA_THANH","Giá thành","AGGREGATE",""),("GIA_BAN","Giá bán chưa VAT","AGGREGATE",""),("GIA_VAT","Giá bán có VAT","AGGREGATE","")]
    for c,n,r,p in bkts:
        if not _ex("AL Cost Bucket",c): _ins(frappe.get_doc({"doctype":"AL Cost Bucket","bucket_code":c,"bucket_name":n,"bucket_role":r,"source_type":"aggregate_from_items" if r=="LEAF" and c.startswith("VL_") else "formula"}))
    for c,n,r,p in bkts:
        if p: frappe.db.set_value("AL Cost Bucket",c,"parent_bucket",p)
    frappe.db.commit()

def _product_type():
    # Phase 0b: lưu PHẦN TRĂM NGUYÊN (8/12/16) — engine chia 100 → 0.08/0.12/0.16.
    if not _ex("AL Product Type","DOOR"): _ins(frappe.get_doc({"doctype":"AL Product Type","type_code":"DOOR","type_name":"Cửa đi","nc_pct":8,"nc_ld_rate":12,"profit_margin":16}))

def _material_categories():
    for c,n,calc,bkt,ri,rpbi,rgm,rctx,hw,hd in [("NHOM","Nhôm","LENGTH_TO_WEIGHT","VL_NHOM",1,1,0,0,1,1),("KINH","Kính","AREA","VL_KINH",1,0,1,1,0,1),("VTP","Vật tư phụ","LENGTH_ONLY","VL_VTP",1,0,0,0,0,1),("PK","Phụ kiện","COUNT","VL_PK",1,0,0,0,0,0)]:
        if not _ex("AL Material Category",c): _ins(frappe.get_doc({"doctype":"AL Material Category","category_code":c,"category_name":n,"default_calc_pattern":calc,"default_cost_bucket":bkt,"requires_item_code":ri,"requires_price_base_item":rpbi,"requires_glass_master":rgm,"requires_ctx_inject_prefix":rctx,"has_weight":hw,"has_dimensions":hd}))

def _slug_library():
    for s,l,c in [("khung_ngang_tren","Khung ngang trên","NHOM"),("khung_ngang_duoi","Khung ngang dưới","NHOM"),("khung_dung","Khung đứng","NHOM"),("do_ngang","Đố ngang","NHOM"),("canh_ngang","Cánh ngang","NHOM"),("canh_dung","Cánh đứng","NHOM"),("kinh_tren","Kính cố định trên","KINH"),("kinh_duoi","Kính cánh dưới","KINH"),("nep_kinh_tren","Nẹp kính trên","NHOM"),("nep_kinh_duoi","Nẹp kính dưới","NHOM"),("keo_tren","Keo dán kính trên","VTP"),("keo_duoi","Keo dán kính dưới","VTP"),("gioang","Gioăng","VTP"),("vit","Vít","VTP"),("tay_nam","Tay nắm","PK"),("khoa","Khóa","PK"),("ban_le","Bản lề","PK"),
        # CDMQ-4C: 4 cánh + 2 transom + sidelite
        ("khung_dung_trai","Khung đứng trái","NHOM"),("khung_dung_phai","Khung đứng phải","NHOM"),("do_ngang_tren","Đố ngang trên","NHOM"),("do_ngang_duoi","Đố ngang dưới","NHOM"),("canh_dung_c1","Cánh đứng cánh 1","NHOM"),("canh_dung_c2","Cánh đứng cánh 2","NHOM"),("canh_dung_c3","Cánh đứng cánh 3","NHOM"),("canh_dung_c4","Cánh đứng cánh 4","NHOM"),("canh_ngang_c1","Cánh ngang cánh 1","NHOM"),("canh_ngang_c2","Cánh ngang cánh 2","NHOM"),("canh_ngang_c3","Cánh ngang cánh 3","NHOM"),("canh_ngang_c4","Cánh ngang cánh 4","NHOM"),("kinh_fixed_top","Kính cố định trên","KINH"),("kinh_fixed_bottom","Kính cố định dưới","KINH"),("kinh_canh","Kính cánh","KINH"),("kinh_sidelite","Kính vách bên","KINH"),("nep_kinh_top","Nẹp kính ô trên","NHOM"),("nep_kinh_bottom","Nẹp kính ô dưới","NHOM"),("nep_kinh_canh","Nẹp kính cánh","NHOM"),("nep_kinh_sidelite","Nẹp kính vách","NHOM"),("keo_top","Keo ô kính trên","VTP"),("keo_bottom","Keo ô kính dưới","VTP"),("keo_canh","Keo kính cánh","VTP"),("keo_sidelite","Keo kính vách","VTP")]:
        if not _ex("AL Slug Library",s): _ins(frappe.get_doc({"doctype":"AL Slug Library","slug":s,"label":l,"category":c}))
    # Mã dòng phụ kiện Draho theo lựa chọn (§12.2) — dùng chung với patch cũ.
    for s,l,c in DRAHO_SLUGS:
        if not _ex("AL Slug Library",s): _ins(frappe.get_doc({"doctype":"AL Slug Library","slug":s,"label":l,"category":c}))


def _variable_library():
    """Thư viện biến tập trung — định nghĩa 1 lần, dùng nhiều nơi."""
    # Format: (var_name, var_label, var_type, link_doctype, select_options, default_value, category, is_system, source_doctype, source_field)
    libs = [
        # Kích thước
        ("W_mm", "Chiều rộng (mm)", "Float", "", "", "2400", "Kích thước", 0, "", ""),
        ("H_mm", "Chiều cao (mm)", "Float", "", "", "2600", "Kích thước", 0, "", ""),
        ("TransomHeight_mm", "Cao ô kính cố định (mm)", "Float", "", "", "600", "Kích thước", 0, "", ""),
        # Thông số nhập cho CDMQ-4C (dùng chung W_mm, H_mm cho cửa chính)
        ("TransomHeightTop", "Cao ô kính trên (mm)", "Float", "", "", "600", "Thông số nhập", 0, "", ""),
        ("TransomHeightBottom", "Cao ô kính dưới (mm)", "Float", "", "", "400", "Thông số nhập", 0, "", ""),
        ("SideLiteWidth", "Rộng vách kính (mm)", "Float", "", "", "800", "Thông số nhập", 0, "", ""),
        ("SideLiteHeight", "Cao vách kính (mm)", "Float", "", "", "2800", "Thông số nhập", 0, "", ""),
        # Cấu hình
        ("n_panel", "Số cánh", "Int", "", "", "2", "Cấu hình", 0, "", ""),
        ("glass_master", "Loại kính", "Link", "AL Glass Master", "", "", "Cấu hình", 0, "", ""),
        ("accessory_set", "Bộ phụ kiện", "Link", "AL Accessory Set", "", "", "Cấu hình", 0, "", ""),
        # Màu sắc & Xuất xứ
        ("aluminum_color", "Màu nhôm", "Link", "AL Color Standard", "", "WHITE", "Màu sắc", 0, "", ""),
        ("aluminum_origin", "Xuất xứ nhôm", "Select", "", "IMPORT\nDOMESTIC", "IMPORT", "Xuất xứ", 0, "", ""),
        # Kỹ thuật
        ("aluminum_thickness", "Độ dày nhôm (micron)", "Float", "", "", "20", "Kỹ thuật", 0, "", ""),
        ("aluminum_surface", "Bề mặt hoàn thiện", "Select", "", "POWDER_COATED\nANODIZED\nWOOD_GRAIN", "POWDER_COATED", "Kỹ thuật", 0, "", ""),
        # Thi công
        ("installation_height_m", "Chiều cao lắp đặt (m)", "Float", "", "", "3", "Thi công", 0, "", ""),
        # System variables — resolve tự động từ source_doctype.source_field
        # Phase 0b: default_value lưu PHẦN TRĂM NGUYÊN (8/12/16/10/3/3) —
        # engine chia 100 → 0.08/0.12/0.16/0.10/0.03/0.03 trước khi dùng.
        # 4 biến offset: nguồn giá trị là bảng con AL Profile System.system_variables
        # theo từng hệ nhôm → giữ source_doctype để máy dò ra hệ profile, để trống
        # source_field vì không còn cột offset_* trên AL Profile System.
        ("OFFSET_FRAME", "Khe hở khung-cánh", "Float", "", "", "", "System", 1, "AL Profile System", ""),
        ("OFFSET_GLASS", "Khe hở cánh-kính", "Float", "", "", "", "System", 1, "AL Profile System", ""),
        ("OFFSET_FIXED", "Khe hở khung-kính cố định", "Float", "", "", "", "System", 1, "AL Profile System", ""),
        ("OFFSET_DO_NGANG", "Khe hở đố ngang", "Float", "", "", "", "System", 1, "AL Profile System", ""),
        ("NC_SX_PCT", "% Nhân công SX", "Float", "", "", "", "System", 1, "AL Product Type", "nc_pct"),
        ("NC_LD_PCT", "% Nhân công LĐ", "Float", "", "", "", "System", 1, "AL Product Type", "nc_ld_rate"),
        ("PROFIT_MARGIN", "% Lợi nhuận", "Float", "", "", "", "System", 1, "AL Product Type", "profit_margin"),
        ("VAT_RATE", "Thuế VAT", "Float", "", "", "10", "System", 1, "", ""),
        ("OH_VC_PCT", "% VC overhead", "Float", "", "", "3", "System", 1, "", ""),
        ("OH_QLY_PCT", "% QL overhead", "Float", "", "", "3", "System", 1, "", ""),
    ]
    for vn, vl, vt, lk, so, dv, cat, sys, sdt, sf in libs:
        if _ex("AL Variable Library", vn): continue
        _ins(frappe.get_doc({
            "doctype": "AL Variable Library", "var_name": vn, "var_label": vl,
            "var_type": vt, "link_doctype": lk or None, "select_options": so or None,
            "default_value": dv, "group_label": cat, "is_system": sys,
            # B3c: ô "Dùng ở" là nguồn của `is_input`/nhóm — khai tường
            # minh để biến người dùng nhập hiện đúng nhóm gợi ý (⛔ phó mặc
            # cho giá trị suy ra: dòng không `is_input` sẽ thành "Toàn đơn").
            "usage": "Toàn đơn" if sys else "Người dùng nhập",
            "source_doctype": sdt or None, "source_field": sf or None,
        }))
    # Biến Select cho bộ phụ kiện theo lựa chọn (§12.3) — nhãn «Phụ kiện» để
    # hộp thoại báo giá đưa vào vùng «Tham số phụ kiện».
    for spec in SELECTION_VARIABLES:
        vn = spec["var_name"]
        if _ex("AL Variable Library", vn): continue
        _ins(frappe.get_doc({
            "doctype": "AL Variable Library", "var_name": vn,
            "var_label": spec["var_label"], "var_type": "Select",
            "select_options": spec["select_options"], "default_value": "",
            "group_label": "Phụ kiện", "is_system": 0, "is_input": 1,
            "usage": "Người dùng nhập", "description": spec["description"],
        }))

def _variable_set():
    if _ex("AL Variable Set","VS-CDMQ"): return
    doc=frappe.get_doc({"doctype":"AL Variable Set","set_code":"VS-CDMQ","set_name":"Cửa đi 2 cánh mở quay + ô kính","product_type":"DOOR"})
    selection_items = [
        (spec["var_name"], "", 120 + index * 10, 1)
        for index, spec in enumerate(SELECTION_VARIABLES)
    ]
    for vn,dv,sr,rq in [("W_mm","2400",10,1),("H_mm","2600",20,1),("TransomHeight_mm","600",30,0),("n_panel","2",40,1),("aluminum_color","WHITE",50,1),("aluminum_origin","IMPORT",60,1),("aluminum_thickness","20",70,0),("aluminum_surface","POWDER_COATED",80,0),("glass_master","",90,0),("accessory_set","",100,0),("installation_height_m","3",110,0)] + selection_items:
        doc.append("items",{"variable":vn,"default_value":dv,"sort_order":sr,"is_required":rq})
    _ins(doc)

def _calc_rules():
    # CHẶNG 2A/2B: rule số tạo bằng doctype CHUẨN `AL Rule` (result_type=NUMBER),
    # ⛔ tạo trùng ở 2 doctype rule cũ (đã deprecated, chỉ giữ để rollback).
    # Patch migrate_rules_to_al_rule chép dữ liệu cũ sang; từ chặng 2B engine
    # đọc `AL Rule`.
    # Offset CONSTANT rules (backward compat)
    for c,n,t,v in [("OFFSET-FRAME","Khe hở khung-cánh","CONSTANT",48),("OFFSET-GLASS","Khe hở cánh-kính","CONSTANT",90),("OFFSET-FIXED","Khe hở khung-kính","CONSTANT",50),("OFFSET-DO-NGANG","Khe hở đố ngang","CONSTANT",48)]:
        if not _ex("AL Rule",c): _ins(frappe.get_doc({"doctype":"AL Rule","rule_code":c,"rule_name":n,"rule_type":t,"result_type":"NUMBER","constant_value":v}))

    # RULE-BANLE-QTY: Số bản lề theo chiều cao cửa
    # ★ 2026-08-18 FIX (golden CDMQ-2C): tier 2101-2700 = 4 (không phải 3).
    # Golden test run_test.expect GIA_VAT=22,717,289 ⇔ VL_PK=2,000,000 ⇔
    # ban_le qty=8 (H_mm=2600 → 4 bản lề/cánh × 2 cánh). Tier cũ (3) ra 6
    # bản lề → VL_PK=1,640,000 → lệch golden 581,540. Kế hoạch (KE_HOACH_
    # TRIEN_KHAI_CHI_TIET.md §VL_PK: 2000000) + ví dụ MultiTableFormulaBuilder
    # (assert accessories__ban_le__qty == 8) cùng khớp 8 bản lề.
    if not _ex("AL Rule","RULE-BANLE-QTY"):
        doc = frappe.get_doc({"doctype":"AL Rule","rule_code":"RULE-BANLE-QTY","rule_name":"Số bản lề theo chiều cao","rule_type":"THRESHOLD","result_type":"NUMBER","input_variable":"H_mm","input_scope":"GLOBAL","input_label":"Chiều cao","input_unit":"mm"})
        for f,t,v in [(0,2100,2),(2101,2700,4),(2701,99999,4)]:
            doc.append("threshold_rows",{"from_value":f,"to_value":t,"result_value":v})
        _ins(doc)

    # RULE-HEIGHT-MULT: Hệ số nhân công theo độ cao lắp đặt
    if not _ex("AL Rule","RULE-HEIGHT-MULT"):
        doc = frappe.get_doc({"doctype":"AL Rule","rule_code":"RULE-HEIGHT-MULT","rule_name":"Hệ số NC theo độ cao","rule_type":"THRESHOLD","result_type":"NUMBER","input_variable":"installation_height_m","input_scope":"GLOBAL","input_label":"Cao lắp đặt","input_unit":"m"})
        for f,t,v in [(0,10,1.0),(10.1,30,1.2),(30.1,60,1.5),(60.1,999,2.0)]:
            doc.append("threshold_rows",{"from_value":f,"to_value":t,"result_value":v})
        _ins(doc)

def _items():
    for c,n,ig,b,u,w in [("NHOM-XINGFA","Nhôm Xingfa (đại diện)","NHOM_XINGFA","XINGFA","Kg",0),("XF55-KB-20","Khung bao H55 2.0mm","NHOM_XINGFA","XINGFA","Kg",1.257),("XF55-CANH-20","Cánh mở quay 2.0mm","NHOM_XINGFA","XINGFA","Kg",1.350),("C3211-20","Nẹp kính >16mm","NHOM_XINGFA","XINGFA","Kg",0.312),("C3210-20","Nẹp kính 11-16mm","NHOM_XINGFA","XINGFA","Kg",0.245),("C3209-20","Nẹp kính <=10.38mm","NHOM_XINGFA","XINGFA","Kg",0.198),("KINH-LOWE-24","Kính Low-E 24mm","KINH","","m2",0),("KINH-DON-8","Kính dán 8mm","KINH","","m2",0),("KEO-TT-01","Keo trung tính","VTP","","m",0),("KEO-TT-02","Keo thường","VTP","","m",0),("GIO-EPDM-55","Gioăng EPDM 55","VTP","","m",0),("VIT-TK-35X16","Vít tự khoan 3.5x16","VTP","","Nos",0),("KL-MZS20","Tay nắm Kinlong MZS20","ACCESSORY","KINLONG","Nos",0),("KL-KHOA-01","Khóa Kinlong 01","ACCESSORY","KINLONG","Nos",0),("KL-T-MJ06","Bản lề cối MJ06","ACCESSORY","KINLONG","Nos",0)]:
        if not _ex("Item",c): _ins(frappe.get_doc({"doctype":"Item","item_code":c,"item_name":n,"item_group":ig,"brand":b or None,"stock_uom":u,"weight_per_unit":w,"is_stock_item":1}))
    # Phụ kiện Draho — mã lấy từ file, hãng DRAHO, nhóm ACCESSORY, đơn vị Nos.
    for c,n,ig,b,u in DRAHO_ITEMS:
        if not _ex("Item",c): _ins(frappe.get_doc({"doctype":"Item","item_code":c,"item_name":n,"item_group":ig,"brand":b or None,"stock_uom":u,"weight_per_unit":0,"is_stock_item":1}))

def _sample_products():
    """10 kính đại diện KINH-01..10 (chỉ Item, không Glass Master/Item Price)
    + 18 Item sản phẩm mẫu; dọn bản ghi mẫu cũ nếu còn (idempotent)."""
    ensure_sample_products()


def _item_prices():
    codes = ["NHOM-XINGFA","XF55-KB-20","XF55-CANH-20","C3211-20","C3210-20","C3209-20","KINH-LOWE-24","KINH-DON-8","KEO-TT-01","KEO-TT-02","GIO-EPDM-55","VIT-TK-35X16","KL-MZS20","KL-KHOA-01","KL-T-MJ06"] + [row[0] for row in DRAHO_ITEMS]
    for c in codes:
        frappe.db.sql("DELETE FROM `tabItem Price` WHERE item_code=%s",(c,))
    frappe.db.commit()
    prices = [("NHOM-XINGFA",113000),("XF55-KB-20",113000),("XF55-CANH-20",113000),("C3211-20",113000),("C3210-20",113000),("C3209-20",113000),("KINH-LOWE-24",1150000),("KINH-DON-8",550000),("KEO-TT-01",45000),("KEO-TT-02",30000),("GIO-EPDM-55",1250),("VIT-TK-35X16",850),("KL-MZS20",210000),("KL-KHOA-01",350000),("KL-T-MJ06",180000)] + [(row[0], DRAHO_PRICES[row[0]]) for row in DRAHO_ITEMS]
    for c,r in prices:
        _ins(frappe.get_doc({"doctype":"Item Price","item_code":c,"price_list":"Standard Selling","price_list_rate":r,"currency":"VND","buying":0,"selling":1}))

def _dynamic_item_rules():
    # CHẶNG 2A/2B: rule chọn mã tạo bằng `AL Rule` (result_type=ITEM), ⛔ tạo
    # trùng ở 2 doctype rule cũ (đã deprecated, chỉ giữ để rollback). Dòng con
    # dùng `result_item`.
    if not _ex("AL Rule","RULE-NEP-GLASSTHICK"):
        doc=frappe.get_doc({"doctype":"AL Rule","rule_code":"RULE-NEP-GLASSTHICK","rule_name":"Chọn nẹp theo độ dày kính","rule_type":"THRESHOLD","result_type":"ITEM","input_variable":"total_thick_mm","input_scope":"ROW","input_label":"Độ dày kính","input_unit":"mm"})
        for f,t,i in [(0,10.38,"C3209-20"),(10.39,16,"C3210-20"),(16.01,999,"C3211-20")]: doc.append("threshold_rows",{"from_value":f,"to_value":t,"result_item":i})
        _ins(doc)
    if not _ex("AL Rule","RULE-KEO-GLASSTYPE"):
        doc=frappe.get_doc({"doctype":"AL Rule","rule_code":"RULE-KEO-GLASSTYPE","rule_name":"Chọn keo theo loại kính","rule_type":"LOOKUP","result_type":"ITEM","input_variable":"glass_type","input_scope":"ROW","input_label":"Loại kính"})
        for k,i in [("LOWE","KEO-TT-01"),("DON","KEO-TT-02")]: doc.append("lookup_rows",{"key_field":k,"result_item":i})
        _ins(doc)

def _pricing_dimensions():
    for c,n,t,lk,so in [("MAU_SAC","Màu sắc","Link","AL Color Standard",""),("XUAT_XU","Xuất xứ","Select","","IMPORT\\nDOMESTIC"),("DO_DAY","Độ dày","Int","",""),("BE_MAT","Bề mặt","Select","","POWDER_COATED\\nANODIZED\\nWOOD_GRAIN")]:
        if not _ex("AL Pricing Dimension",c): _ins(frappe.get_doc({"doctype":"AL Pricing Dimension","dimension_code":c,"dimension_name":n,"dimension_type":t,"link_doctype":lk or None,"select_options":so or None}))

def _variable_dimension_mapping():
    """Map input variable → pricing dimension → composite key cho tra giá Item Price."""
    for vn, pd, mc in [("aluminum_color","MAU_SAC","NHOM"),("aluminum_origin","XUAT_XU","NHOM"),("aluminum_thickness","DO_DAY","NHOM"),("aluminum_surface","BE_MAT","NHOM")]:
        if not _ex("AL Variable Dimension Mapping",{"variable_name":vn,"pricing_dimension":pd}):
            _ins(frappe.get_doc({"doctype":"AL Variable Dimension Mapping","variable_name":vn,"pricing_dimension":pd,"material_category":mc}))

def _cost_template():
    if _ex("AL Cost Template","CT-01-STANDARD"): return
    doc=frappe.get_doc({"doctype":"AL Cost Template","template_code":"CT-01-STANDARD","template_name":"Cost Template Chuẩn"})
    for c,f,b,st,unit in [("TONG_VL","VL_NHOM + VL_KINH + VL_VTP + VL_PK","TONG_VL",1,""),("TONG_M2","(W_mm/1000)*(H_mm/1000)","",0,"m2"),("NC_SX","NC_SX_PCT * TONG_VL","NC_SX",0,""),("NC_LD","NC_LD_PCT * TONG_VL * lookup_rule('RULE-HEIGHT-MULT', installation_height_m)","NC_LD",0,""),("TONG_NC","NC_SX + NC_LD","TONG_NC",1,""),("OH_VC","OH_VC_PCT * TONG_VL","OH_VC",0,""),("OH_QLY","OH_QLY_PCT * (TONG_VL + TONG_NC)","OH_QLY",0,""),("TONG_OH","OH_VC + OH_QLY","TONG_OH",1,""),("GIA_THANH","TONG_VL + TONG_NC + TONG_OH","GIA_THANH",1,""),("PROFIT","PROFIT_MARGIN * GIA_THANH","",0,""),("GIA_BAN","GIA_THANH + PROFIT","GIA_BAN",1,""),("DON_GIA_M2","safe_div(GIA_BAN, TONG_M2, 0)","",0,""),("VAT","VAT_RATE * GIA_BAN","",0,""),("GIA_VAT","GIA_BAN + VAT","GIA_VAT",1,"")]:
        doc.append("items",{"line_code":c,"calc_formula":f,"unit":unit or None,"cost_bucket":b or None,"is_subtotal":st})
    _ins(doc)

def _accessory_set():
    """Bộ phụ kiện mẫu ACC-CDMQ-2C"""
    if _ex("AL Accessory Set","ACC-CDMQ-2C"): return
    doc=frappe.get_doc({"doctype":"AL Accessory Set","set_code":"ACC-CDMQ-2C","set_name":"Bộ PK Cửa đi 2 cánh mở quay","product_type":"DOOR","variable_set":"VS-CDMQ","uom":"Bộ"})
    # Sử dụng lookup_rule("RULE-BANLE-QTY", H_mm) để tra số bản lề theo chiều cao
    for s,ic,q,qf in [("tay_nam","KL-MZS20",1,""),("khoa","KL-KHOA-01",1,""),("ban_le","KL-T-MJ06",0,"lookup_rule('RULE-BANLE-QTY', H_mm) * n_panel")]:
        doc.append("items",{"slug":s,"item_code":ic,"qty":q,"qty_formula":qf,"is_required":0,"uom":_row_uom("",ic,default="Nos")})
    _ins(doc)

def _accessory_set_draho():
    """Bộ phụ kiện mẫu Draho theo lựa chọn (§12.4) — 14 dòng."""
    if _ex("AL Accessory Set", DRAHO_ACCESSORY_SET_CODE): return
    doc = frappe.get_doc({
        "doctype": "AL Accessory Set",
        "set_code": DRAHO_ACCESSORY_SET_CODE,
        "set_name": DRAHO_ACCESSORY_SET_NAME,
        "product_type": DRAHO_PRODUCT_TYPE,
        "variable_set": DRAHO_VARIABLE_SET,
        "uom": "Bộ",
    })
    for slug, item_code, qty, group, value in DRAHO_ACCESSORY_ROWS:
        doc.append("items", {
            "slug": slug, "item_code": item_code, "qty": qty,
            "selection_group": group, "selection_value": value,
            "is_required": 0,
            "uom": _row_uom("", item_code, default="Nos"),
        })
    _ins(doc)

def _glass_category_flag(cat, cache):
    """Cờ ẩn `is_glass_category` cho dòng BOM mẫu (theo requires_glass_master)."""
    if not cat:
        return 0
    if cat not in cache:
        cache[cat] = 1 if frappe.db.get_value(
            "AL Material Category", cat, "requires_glass_master") else 0
    return cache[cat]

def _bom_items_and_set():
    # AL Bom Set đã gộp vào AL BOM — tạo thẳng AL BOM kèm các dòng vật tư.
    if _ex("AL BOM","BOM-CDMQ-2C"): return
    doc=frappe.get_doc({"doctype":"AL BOM","bom_code":"BOM-CDMQ-2C","bom_name":"Cửa đi 2 cánh mở quay + ô kính","product_type":"DOOR","brand":"XINGFA","representative_item":SAMPLE_BOM_REPRESENTATIVE_ITEMS["BOM-CDMQ-2C"],"profile_system":"XINGFA_55","variable_set":"VS-CDMQ","default_accessory_set":DRAHO_ACCESSORY_SET_CODE,"default_cost_template":"CT-01-STANDARD","uom":"Bộ"})
    items=[("khung_ngang_tren","Fixed","XF55-KB-20","W_mm","","1","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),("khung_ngang_duoi","Fixed","XF55-KB-20","W_mm","","1","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),("khung_dung","Fixed","XF55-KB-20","H_mm","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),("do_ngang","Fixed","XF55-KB-20","W_mm - 2*OFFSET_DO_NGANG","","1","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),("canh_ngang","Fixed","XF55-CANH-20","safe_div(W_mm, n_panel, 0) - OFFSET_FRAME","","2*n_panel","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),("canh_dung","Fixed","XF55-CANH-20","(H_mm-TransomHeight_mm) - OFFSET_FRAME","","2*n_panel","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),("kinh_tren","Fixed","KINH-LOWE-24","W_mm - 2*OFFSET_FIXED","TransomHeight_mm - OFFSET_FIXED","1","AREA","VL_KINH","Fixed",""),("kinh_duoi","Fixed","KINH-LOWE-24","safe_div(W_mm, n_panel, 0) - OFFSET_GLASS","(H_mm-TransomHeight_mm) - OFFSET_GLASS","n_panel","AREA","VL_KINH","Fixed",""),("nep_kinh_tren","Rule","","2*(items.kinh_tren.width + items.kinh_tren.height)","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),("nep_kinh_duoi","Rule","","2*(items.kinh_duoi.width + items.kinh_duoi.height)","","2*n_panel","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),("keo_tren","Rule","","2*(items.kinh_tren.width + items.kinh_tren.height)","","1","LENGTH_ONLY","VL_VTP","Fixed",""),("keo_duoi","Rule","","2*(items.kinh_duoi.width + items.kinh_duoi.height)","","n_panel","LENGTH_ONLY","VL_VTP","Fixed",""),("gioang","Fixed","GIO-EPDM-55","items.khung_ngang_tren.width + items.khung_ngang_duoi.width + 2*items.khung_dung.width","","1","LENGTH_ONLY","VL_VTP","Fixed",""),("vit","Fixed","VIT-TK-35X16","","","10*n_panel + 8","COUNT","VL_VTP","Fixed","")]
    glass_flags = {}
    for s,mode,ic,w,h,q,calc,bkt,ptype,pbi in items:
        cat=frappe.db.get_value("AL Slug Library",s,"category")
        row={"slug":s,"category":cat,"item_selection_mode":mode,"item_code":ic or None,"width":w or None,"height":h or None,"qty":q,"calc_pattern":calc,"cost_bucket":bkt,"price_base_item":pbi or None,"is_glass_category":_glass_category_flag(cat,glass_flags),"uom":_row_uom(cat,ic,calc,default="")}
        if mode=="Rule":
            row["item_rule"]="RULE-NEP-GLASSTHICK" if "nep" in s else "RULE-KEO-GLASSTYPE"
            row["rule_input_row"]="kinh_tren" if "tren" in s else "kinh_duoi"
        if s in ("kinh_tren","kinh_duoi"): row["default_glass_master"]="KINH-LOWE-24"
        doc.append("items",row)
    _ins(doc)

def _bom():
    # Giữ tên hàm cho tương thích danh sách seed; BOM đã tạo kèm dòng ở trên.
    if not _ex("AL BOM","BOM-CDMQ-2C"):
        _ins(frappe.get_doc({"doctype":"AL BOM","bom_code":"BOM-CDMQ-2C","bom_name":"Cửa đi 2 cánh mở quay + ô kính","product_type":"DOOR","brand":"XINGFA","representative_item":SAMPLE_BOM_REPRESENTATIVE_ITEMS["BOM-CDMQ-2C"],"profile_system":"XINGFA_55","variable_set":"VS-CDMQ","default_accessory_set":DRAHO_ACCESSORY_SET_CODE,"default_cost_template":"CT-01-STANDARD","uom":"Bộ"}))

def _bom_version():
    # Tạo version qua helper chung: đi đúng workflow (không insert thẳng
    # Published), chụp snapshot sạch khoá legacy và gán AL BOM.current_version.
    from alumglass.setup.sample_bom_example import _ensure_bom_version
    stats = {"created": [], "updated": [], "skipped": []}
    _ensure_bom_version(
        stats, bom_code="BOM-CDMQ-2C", version_name="v1.0",
        cost_template="CT-01-STANDARD")


# ═══════════════════════════════════════════════════════════════════════
# CDMQ-4C: Cửa đi 4 cánh + 2 transom + sidelite (sản phẩm PHỨC TẠP)
# ═══════════════════════════════════════════════════════════════════════

def seed_cdmq_4c():
    """Seed sản phẩm phức tạp: Cửa đi 4 cánh + 2 ô kính cố định + vách kính bên.
    Demo các tính năng: system vars, cross-row ref, dynamic item rule,
    lookup_rule, cost template chain.
    """
    _variable_set_4c()
    _accessory_set_4c()
    _bom_items_and_set_4c()
    _bom_4c()
    _bom_version_4c()
    frappe.db.commit()
    print("Seed CDMQ-4C complete ✓")
    print("  BOM: BOM-CDMQ-4C | VS-CDMQ-4C | ACC-CDMQ-4C")
    print("  24 Bom Items | 4 Cost Buckets | 14 Cost Template lines")

def _variable_set_4c():
    if _ex("AL Variable Set","VS-CDMQ-4C"): return
    doc = frappe.get_doc({"doctype":"AL Variable Set","set_code":"VS-CDMQ-4C",
        "set_name":"Cửa đi 4 cánh mở quay + 2 ô kính + vách","product_type":"DOOR"})
    for vn,dv,sr,rq in [
        ("W_mm","3600",10,1),("H_mm","3200",20,1),
        ("TransomHeightTop","600",30,1),("TransomHeightBottom","400",40,1),
        ("n_panel","4",50,1),
        ("SideLiteWidth","800",60,0),("SideLiteHeight","2800",70,0),
        ("aluminum_color","DARK",80,1),("aluminum_origin","IMPORT",90,1),
        ("aluminum_thickness","20",100,0),("aluminum_surface","POWDER_COATED",110,0),
        ("installation_height_m","15",120,0),("glass_master","KINH-LOWE-24",130,0),
        ("accessory_set","ACC-CDMQ-4C",140,0),
    ]:
        doc.append("items",{"variable":vn,"default_value":dv,"sort_order":sr,"is_required":rq})
    _ins(doc)

def _accessory_set_4c():
    if _ex("AL Accessory Set","ACC-CDMQ-4C"): return
    doc = frappe.get_doc({"doctype":"AL Accessory Set","set_code":"ACC-CDMQ-4C",
        "set_name":"Bộ PK Cửa đi 4 cánh","product_type":"DOOR","variable_set":"VS-CDMQ-4C","uom":"Bộ"})
    # ★ lookup_rule: số bản lề theo chiều cao (H_mm=3200 > 2700 → 4 bản lề/cánh)
    for s,ic,q,qf in [
        ("tay_nam","KL-MZS20",4,""),
        ("khoa","KL-KHOA-01",1,""),
        ("ban_le","KL-T-MJ06",0,"lookup_rule('RULE-BANLE-QTY', H_mm) * n_panel"),
    ]:
        doc.append("items",{"slug":s,"item_code":ic,"qty":q,"qty_formula":qf,"is_required":0,"uom":_row_uom("",ic,default="Nos")})
    _ins(doc)

def _bom_items_and_set_4c():
    # AL Bom Set đã gộp vào AL BOM — tạo thẳng AL BOM kèm các dòng vật tư.
    if _ex("AL BOM","BOM-CDMQ-4C"): return
    doc = frappe.get_doc({"doctype":"AL BOM","bom_code":"BOM-CDMQ-4C",
        "bom_name":"Cửa đi 4 cánh mở quay + 2 ô kính + vách kính",
        "product_type":"DOOR","brand":"XINGFA",
        "representative_item":SAMPLE_BOM_REPRESENTATIVE_ITEMS["BOM-CDMQ-4C"],
        "profile_system":"XINGFA_55",
        "variable_set":"VS-CDMQ-4C",
        "default_accessory_set":"ACC-CDMQ-4C",
        "default_cost_template":"CT-01-STANDARD",
        "uom":"Bộ"})

    # Định nghĩa 24 Bom Items
    # Format: (slug, mode, item_code, width, height, qty, calc_pattern, cost_bucket, price_type, price_base_item)
    items = [
        # ── KHUNG BAO (4 dòng) ────────────────────────────────────
        ("khung_ngang_tren","Fixed","XF55-KB-20","W_mm","","1","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("khung_ngang_duoi","Fixed","XF55-KB-20","W_mm","","1","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("khung_dung_trai","Fixed","XF55-KB-20","H_mm","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("khung_dung_phai","Fixed","XF55-KB-20","H_mm","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        # ── ĐỐ NGANG (2 dòng) ─────────────────────────────────────
        ("do_ngang_tren","Fixed","XF55-KB-20","W_mm - 2*OFFSET_DO_NGANG","","1","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("do_ngang_duoi","Fixed","XF55-KB-20","W_mm - 2*OFFSET_DO_NGANG","","1","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        # ── CÁNH ĐỨNG (4 cánh) ────────────────────────────────────
        ("canh_dung_c1","Fixed","XF55-CANH-20","(H_mm - TransomHeightTop - TransomHeightBottom) - OFFSET_FRAME","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("canh_dung_c2","Fixed","XF55-CANH-20","(H_mm - TransomHeightTop - TransomHeightBottom) - OFFSET_FRAME","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("canh_dung_c3","Fixed","XF55-CANH-20","(H_mm - TransomHeightTop - TransomHeightBottom) - OFFSET_FRAME","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("canh_dung_c4","Fixed","XF55-CANH-20","(H_mm - TransomHeightTop - TransomHeightBottom) - OFFSET_FRAME","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        # ── CÁNH NGANG (4 cánh) ────────────────────────────────────
        ("canh_ngang_c1","Fixed","XF55-CANH-20","safe_div(W_mm, n_panel, 0) - OFFSET_FRAME","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("canh_ngang_c2","Fixed","XF55-CANH-20","safe_div(W_mm, n_panel, 0) - OFFSET_FRAME","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("canh_ngang_c3","Fixed","XF55-CANH-20","safe_div(W_mm, n_panel, 0) - OFFSET_FRAME","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("canh_ngang_c4","Fixed","XF55-CANH-20","safe_div(W_mm, n_panel, 0) - OFFSET_FRAME","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        # ── KÍNH (4 dòng) ─────────────────────────────────────────
        ("kinh_fixed_top","Fixed","KINH-LOWE-24","W_mm - 2*OFFSET_FIXED","TransomHeightTop - OFFSET_FIXED","1","AREA","VL_KINH","Fixed",""),
        ("kinh_fixed_bottom","Fixed","KINH-LOWE-24","W_mm - 2*OFFSET_FIXED","TransomHeightBottom - OFFSET_FIXED","1","AREA","VL_KINH","Fixed",""),
        ("kinh_canh","Fixed","KINH-LOWE-24","safe_div(W_mm, n_panel, 0) - OFFSET_GLASS","(H_mm - TransomHeightTop - TransomHeightBottom) - OFFSET_GLASS","n_panel","AREA","VL_KINH","Fixed",""),
        ("kinh_sidelite","Fixed","KINH-LOWE-24","SideLiteWidth - 2*OFFSET_FIXED","SideLiteHeight - 2*OFFSET_FIXED","1","AREA","VL_KINH","Fixed",""),
        # ── NẸP KÍNH (2 dòng — Rule-based: chọn nẹp theo glass_thick) ──
        ("nep_kinh_canh","Rule","","2*(items.kinh_canh.width + items.kinh_canh.height)","","2*n_panel","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        ("nep_kinh_sidelite","Rule","","2*(items.kinh_sidelite.width + items.kinh_sidelite.height)","","2","LENGTH_TO_WEIGHT","VL_NHOM","Item Price","NHOM-XINGFA"),
        # ── KEO (2 dòng — Rule-based: chọn keo theo glass_type) ──
        ("keo_canh","Rule","","2*(items.kinh_canh.width + items.kinh_canh.height)","","n_panel","LENGTH_ONLY","VL_VTP","Fixed",""),
        ("keo_sidelite","Rule","","2*(items.kinh_sidelite.width + items.kinh_sidelite.height)","","1","LENGTH_ONLY","VL_VTP","Fixed",""),
    ]

    glass_flags = {}
    for s,mode,ic,w,h,q,calc,bkt,ptype,pbi in items:
        cat = frappe.db.get_value("AL Slug Library",s,"category")
        row = {"slug":s,"category":cat,"item_selection_mode":mode,
            "item_code":ic or None,"width":w or None,"height":h or None,
            "qty":q,"calc_pattern":calc,"cost_bucket":bkt,
            "price_base_item":pbi or None,
            "is_glass_category":_glass_category_flag(cat,glass_flags),
            "uom":_row_uom(cat,ic,calc,default="")}
        if mode == "Rule":
            row["item_rule"] = "RULE-NEP-GLASSTHICK" if "nep" in s else "RULE-KEO-GLASSTYPE"
            row["rule_input_row"] = "kinh_canh" if "canh" in s else "kinh_sidelite"
        if s in ("kinh_fixed_top","kinh_fixed_bottom","kinh_canh","kinh_sidelite"):
            row["default_glass_master"] = "KINH-LOWE-24"
        doc.append("items",row)

    # Thêm gioăng + vít (Fixed, không formula complex)
    for s,ic,w,h,q,calc,bkt,ptype,pbi in [
        ("gioang","GIO-EPDM-55","items.khung_ngang_tren.width + items.khung_ngang_duoi.width + 2*items.khung_dung_trai.width","","1","LENGTH_ONLY","VL_VTP","Fixed",""),
        ("vit","VIT-TK-35X16","","","15*n_panel + 20","COUNT","VL_VTP","Fixed",""),
    ]:
        cat = frappe.db.get_value("AL Slug Library",s,"category")
        doc.append("items",{"slug":s,"category":cat,"item_selection_mode":"Fixed",
            "item_code":ic,"width":w or None,"height":h or None,
            "qty":q,"calc_pattern":calc,"cost_bucket":bkt,
            "price_base_item":pbi or None,
            "is_glass_category":_glass_category_flag(cat,glass_flags),
            "uom":_row_uom(cat,ic,calc,default="")})
    _ins(doc)

def _bom_4c():
    # Giữ tên hàm cho tương thích danh sách seed; BOM đã tạo kèm dòng ở trên.
    if not _ex("AL BOM","BOM-CDMQ-4C"):
        _ins(frappe.get_doc({"doctype":"AL BOM","bom_code":"BOM-CDMQ-4C",
            "bom_name":"Cửa đi 4 cánh mở quay + 2 ô kính + vách kính",
            "product_type":"DOOR","brand":"XINGFA",
            "representative_item":SAMPLE_BOM_REPRESENTATIVE_ITEMS["BOM-CDMQ-4C"],
            "profile_system":"XINGFA_55",
            "variable_set":"VS-CDMQ-4C",
            "default_accessory_set":"ACC-CDMQ-4C",
            "default_cost_template":"CT-01-STANDARD",
            "uom":"Bộ"}))

def _bom_version_4c():
    from alumglass.setup.sample_bom_example import _ensure_bom_version
    stats = {"created": [], "updated": [], "skipped": []}
    _ensure_bom_version(
        stats, bom_code="BOM-CDMQ-4C", version_name="v1.0",
        cost_template="CT-01-STANDARD")


def cleanup_cdmq_4c():
    """Xóa toàn bộ records CDMQ-4C để re-seed."""
    import frappe
    # Xóa theo thứ tự: Version → BOM → Variable Set → Accessory Set
    for dt, filters in [
        ("AL BOM Version", {"bom": "BOM-CDMQ-4C"}),
        ("AL BOM", {"bom_code": "BOM-CDMQ-4C"}),
        ("AL Variable Set", {"set_code": "VS-CDMQ-4C"}),
        ("AL Accessory Set", {"set_code": "ACC-CDMQ-4C"}),
    ]:
        for name in frappe.db.get_all(dt, filters=filters, pluck="name"):
            try:
                frappe.delete_doc(dt, name, force=True, ignore_permissions=True)
                print(f"  Deleted {dt}: {name}")
            except Exception as e:
                print(f"  Skip {dt}: {e}")
    frappe.db.commit()
    print("Cleanup CDMQ-4C complete")
