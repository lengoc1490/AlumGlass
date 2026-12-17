# -*- coding: utf-8 -*-
"""Test THUẦN cho nhãn/mô tả master data và cấu hình enum AL Rule.

Kiểm các yêu cầu UX1 (2026-12-15):
  1. Mô tả trên form nghiệp vụ không phơi tên hàm, mã biến, khoá JSON hay mã
     enum kỹ thuật (R2).
  2. Nhãn form master data là tiếng Việt có dấu (Y15).
  3. AL Variable Library Option đã bỏ `option_label` (Y11).
  4. AL Rule đã bỏ bộ lọc nhanh cho 2 trường enum (Y13) nhưng giữ giá trị DB.

Chạy:
    python3 alumglass/tests/test_master_data_descriptions.py
"""
import json
import os
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
_MASTER = os.path.join(_APP_ROOT, "alumglass", "al_master_data", "doctype")
_BOM = os.path.join(_APP_ROOT, "alumglass", "al_bom_engine", "doctype")
_RULES = os.path.join(_APP_ROOT, "alumglass", "al_formula_rules", "doctype")


def _load(*parts):
    with open(os.path.join(*parts), encoding="utf-8") as handle:
        return json.load(handle)


def _fields_by_name(data):
    return {f.get("fieldname"): f for f in data.get("fields", [])}


class TestDescriptionsKhongPhoKyThuat(unittest.TestCase):
    def test_material_category(self):
        fields = _fields_by_name(_load(
            _MASTER, "al_material_category", "al_material_category.json"))
        banned = (
            "AL Bom Item.validate", "get_category_requirements",
            "glass_group_resolver", "fetch_glass_category_codes",
            "get_available_patterns", "ctx_inject_prefix",
            "CTX Inject Prefix", "weight_per_unit",
            "LENGTH_TO_WEIGHT", "AREA_TO_WEIGHT", "VOLUME_M3",
            "LENGTH_ONLY", "PERIMETER_M", "COUNT, SET",
        )
        for name in ("requires_item_code", "requires_price_base_item",
                     "requires_glass_master", "requires_ctx_inject_prefix",
                     "has_weight", "has_dimensions"):
            desc = fields[name].get("description") or ""
            for token in banned:
                self.assertNotIn(token, desc,
                                 "%s còn phơi mã kỹ thuật %r" % (name, token))

    def test_color_standard(self):
        fields = _fields_by_name(_load(
            _MASTER, "al_color_standard", "al_color_standard.json"))
        desc = fields["is_representative"]["description"]
        self.assertNotIn("is_representative = 1", desc)
        self.assertNotIn("selector", desc.lower())
        self.assertEqual(fields["is_representative"]["label"], "Màu đại diện")

    def test_pricing_dimension(self):
        fields = _fields_by_name(_load(
            _MASTER, "al_pricing_dimension", "al_pricing_dimension.json"))
        desc = fields["represents_color"]["description"]
        self.assertNotIn("_color_variable_for_category", desc)
        self.assertNotIn('dimension_code = "MAU_SAC"', desc)
        # Giá trị options giữ nguyên cho consumer code; nhãn đổi tiếng Việt.
        self.assertEqual(fields["dimension_type"]["options"],
                         "Link\nSelect\nData\nFloat\nInt")
        self.assertEqual(fields["dimension_type"]["label"], "Kiểu dữ liệu")
        self.assertEqual(fields["dimension_name"]["label"], "Tên chiều giá")

    def test_variable_dimension_mapping(self):
        fields = _fields_by_name(_load(
            _MASTER, "al_variable_dimension_mapping",
            "al_variable_dimension_mapping.json"))
        combined = " ".join((f.get("description") or "")
                            for f in fields.values())
        for token in ("custom_fieldname", "không cần sửa code",
                      "AL Variable Library", "is_active=1", "record"):
            self.assertNotIn(token, combined,
                             "còn phơi kỹ thuật %r" % token)

    def test_cost_bucket(self):
        fields = _fields_by_name(_load(
            _BOM, "al_cost_bucket", "al_cost_bucket.json"))
        combined = " ".join((f.get("description") or "")
                            for f in fields.values())
        for token in ("line_total", "source_config", "rows_source",
                      "key_field", "contract của Formula Builder",
                      "AL Cost Bucket.validate", "aggregate_from_items"):
            self.assertNotIn(token, combined,
                             "mô tả AL Cost Bucket còn phơi %r" % token)
        # Giá trị enum giữ nguyên cho engine; form/list đổi nhãn bằng JS.
        self.assertEqual(fields["bucket_role"]["options"], "LEAF\nAGGREGATE")
        self.assertIn("aggregate_from_items",
                      fields["source_type"]["options"])

    def test_formula_field(self):
        fields = _fields_by_name(_load(
            _MASTER, "al_formula_field", "al_formula_field.json"))
        self.assertEqual(fields["target_doctype"]["label"], "Bảng dữ liệu")
        self.assertEqual(fields["child_table"]["label"], "Bảng con")
        self.assertEqual(fields["fieldname"]["label"], "Tên ô dữ liệu")
        self.assertEqual(fields["editor_widgets"]["label"],
                         "Tuỳ chọn khung soạn công thức")
        self.assertNotIn("từ khoá dành riêng",
                         fields["target_doctype"]["description"])
        for name in ("section_1", "editor_widgets", "sort_order", "is_active"):
            desc = fields[name].get("description") or ""
            for token in ("Formula Builder", "fieldname", "engine",
                          "autocomplete", "Monaco"):
                self.assertNotIn(token, desc,
                                 "%s còn phơi %r" % (name, token))

    def test_formula_field_widget_khong_lo_cot_ma(self):
        fields = _fields_by_name(_load(
            _MASTER, "al_formula_field_widget",
            "al_formula_field_widget.json"))
        widget = fields["widget"]
        self.assertFalse(widget.get("in_list_view"),
                         "cột mã tuỳ chọn vẫn hiện trên lưới")
        self.assertEqual(widget.get("columns") or 0, 0)
        visible = [name for name, field in fields.items()
                   if field.get("in_list_view")]
        self.assertEqual(sorted(visible),
                         ["description", "enabled", "value", "widget_label"])
        for name, label in {
            "widget_label": "Tên tuỳ chọn",
            "description": "Giải thích",
            "enabled": "Bật?",
            "value": "Giá trị",
        }.items():
            self.assertEqual(fields[name]["label"], label)

    def test_widget_registry_khong_phoi_ky_thuat(self):
        # Đọc trực tiếp hằng số FORMULA_WIDGETS bằng AST để không cần site.
        import ast
        path = os.path.join(_APP_ROOT, "alumglass", "api", "formula_registry.py")
        with open(path, encoding="utf-8") as handle:
            tree = ast.parse(handle.read())
        widget_descs = {}
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if getattr(target, "id", "") == "FORMULA_WIDGETS":
                        for elt in node.value.elts:
                            item = {}
                            for key, val in zip(elt.keys, elt.values):
                                if isinstance(val, ast.Constant):
                                    item[key.value] = val.value
                            if "widget" in item:
                                widget_descs[item["widget"]] = item.get(
                                    "description", "")
        self.assertIn("height", widget_descs)
        # Ngôn ngữ công thức không còn là tuỳ chọn trong bảng người dùng sửa.
        self.assertNotIn("language", widget_descs)
        banned = ("Monaco", "formula-builder", "python", "(CSS)",
                  "patchField", "initGridField", "Formula Builder")
        for widget, desc in widget_descs.items():
            for token in banned:
                self.assertNotIn(token, desc,
                                 "widget %s còn phơi %r" % (widget, token))
            self.assertTrue(desc.strip(), "widget %s chưa có mô tả" % widget)

    def test_product_type_va_profile_system_nhan_tieng_viet(self):
        pt = _fields_by_name(_load(
            _MASTER, "al_product_type", "al_product_type.json"))
        self.assertEqual(pt["nc_ld_rate"]["label"], "NC LĐ (%)")
        self.assertEqual(pt["default_warranty_policy"]["label"],
                         "Chính sách bảo hành mặc định")
        self.assertNotIn("NC_SX_PCT", pt["nc_pct"]["description"])

        ps = _fields_by_name(_load(
            _MASTER, "al_profile_system", "al_profile_system.json"))
        self.assertEqual(ps["system_variables"]["label"], "Biến hệ thống")
        self.assertEqual(ps["is_active"]["label"], "Đang dùng?")

    def test_bom_set_va_accessory_nhan_tieng_viet(self):
        bs = _fields_by_name(_load(_BOM, "al_bom", "al_bom.json"))
        for name, label in {
            "section_0": "Thông tin cơ bản",
            "bom_code": "Mã BOM",
            "bom_name": "Tên BOM",
            "representative_item": "Mã sản phẩm",
            "product_type": "Loại sản phẩm",
            "brand": "Nhãn hàng",
            "profile_system": "Hệ nhôm",
            "variable_set": "Bộ biến",
            "default_accessory_set": "Bộ phụ kiện mặc định",
            "variable_profile": "Hồ sơ biến",
            "section_items": "Dòng vật tư",
            "items": "Dòng vật tư",
        }.items():
            self.assertEqual(bs[name]["label"], label)
        bs_text = " ".join((f.get("description") or "")
                           for f in bs.values())
        for token in ("SAN_PHAM", "Bom identity", "autocomplete",
                      "validate", "Bom Item", "Item Group",
                      "item_code + brand", "AL Profile System"):
            self.assertNotIn(token, bs_text)

        acs = _fields_by_name(_load(
            _BOM, "al_accessory_set", "al_accessory_set.json"))
        for name, label in {
            "section_0": "Thông tin cơ bản",
            "set_code": "Mã bộ phụ kiện",
            "set_name": "Tên bộ phụ kiện",
            "category": "Nhóm vật tư",
            "cost_bucket": "Nhóm chi phí",
            "product_type": "Loại sản phẩm",
            "variable_set": "Bộ biến",
            "is_active": "Đang dùng?",
            "variable_profile": "Hồ sơ biến",
            "items": "Phụ kiện",
        }.items():
            self.assertEqual(acs[name]["label"], label)
        acs_text = " ".join((f.get("description") or "")
                            for f in acs.values())
        for token in ("SAN_PHAM", "autocomplete", "validate",
                      "qty_formula", "Item Group"):
            self.assertNotIn(token, acs_text)

    def test_accessory_item_nhan_va_mo_ta_tieng_viet(self):
        fields = _fields_by_name(_load(
            _BOM, "al_accessory_item", "al_accessory_item.json"))
        for name, label in {
            "slug": "Mã dòng",
            "item_code": "Mã hàng",
            "qty": "Số lượng cố định",
            "qty_formula": "Công thức số lượng",
            "calc_pattern": "Phương pháp tính số lượng",
            "cost_bucket": "Nhóm chi phí",
            "unit_price": "Đơn giá",
            "section_color": "Màu & thông tin thêm",
            "default_color": "Màu đại diện mặc định",
            "supplier_location": "Nơi cấp vật tư",
            "install_position": "Vị trí lắp đặt",
            "note": "Ghi chú",
        }.items():
            self.assertEqual(fields[name]["label"], label)
        text = " ".join((f.get("description") or "")
                        for f in fields.values())
        for token in ("qty_formula", "Variable Set", "COUNT",
                      "hardcode", "V6 P10", "VL_PK", "selector",
                      "Mau dai dien"):
            self.assertNotIn(token, text)

    def test_cost_template_va_glass_master_nhan_tieng_viet(self):
        ct = _fields_by_name(_load(
            _BOM, "al_cost_template", "al_cost_template.json"))
        for name, label in {
            "section_0": "Thông tin cơ bản",
            "template_code": "Mã công thức chi phí",
            "template_name": "Tên công thức chi phí",
            "product_type": "Loại sản phẩm",
            "is_active": "Đang dùng?",
            "variable_profile": "Hồ sơ biến",
            "items": "Dòng công thức",
        }.items():
            self.assertEqual(ct[name]["label"], label)
        ct_text = " ".join((f.get("description") or "")
                           for f in ct.values())
        for token in ("autocomplete", "validate"):
            self.assertNotIn(token, ct_text)

        gm = _fields_by_name(_load(
            _MASTER, "al_glass_master", "al_glass_master.json"))
        for name, label in {
            "glass_code": "Mã kính",
            "glass_name": "Tên kính",
            "total_thick_mm": "Độ dày tổng (mm)",
            "glass_type": "Loại kính",
            "item_code": "Mã hàng",
            "weight_kg_per_m2": "Trọng lượng (kg/m²)",
            "section_1": "Thông số kỹ thuật (nâng cao)",
            "u_value": "Hệ số truyền nhiệt U",
            "shgc": "Hệ số nhiệt mặt trời",
            "vlt": "Độ truyền sáng",
            "max_area_m2": "Diện tích tối đa an toàn (m²)",
        }.items():
            self.assertEqual(gm[name]["label"], label)
        self.assertNotIn("al_weight_per_m",
                         gm["weight_kg_per_m2"]["description"])
        self.assertNotIn("Item.al_",
                         gm["weight_kg_per_m2"]["description"])

    def test_bom_item_khong_phoi_ma_cot_json(self):
        fields = _fields_by_name(_load(
            _BOM, "al_bom_item", "al_bom_item.json"))
        for name in ("slug", "width", "calc_pattern", "input_vars",
                     "category", "line_name", "item_rule"):
            desc = fields[name].get("description") or ""
            for token in ("items.", "<mã dòng>", "COUNT", "JSON",
                          "piece_length", "spacing", "Slug Library",
                          "AL Rule"):
                self.assertNotIn(token, desc,
                                 "%s còn phơi %r" % (name, token))

    def test_cost_bucket_khong_phoi_json_va_khoa_ky_thuat(self):
        fields = _fields_by_name(_load(
            _BOM, "al_cost_bucket", "al_cost_bucket.json"))
        for name in ("source_config", "depends_on"):
            desc = fields[name].get("description") or ""
            self.assertNotIn("JSON", desc)
            self.assertNotIn("[\\", desc)
            self.assertNotIn("[\"", desc)
            self.assertNotIn("Cấu hình chi tiết cho cách tính, viết dạng",
                             desc)

    def test_variable_cross_row_va_profile_nhan_tieng_viet(self):
        cr = _fields_by_name(_load(
            _MASTER, "al_variable_cross_row", "al_variable_cross_row.json"))
        for name, label in {
            "table_field": "Bảng con",
            "id_field": "Ô định danh dòng",
            "label_field": "Ô nhãn dòng",
            "fields": "Danh sách ô dữ liệu",
        }.items():
            self.assertEqual(cr[name]["label"], label)
        cr_text = " ".join((f.get("description") or "")
                           for f in cr.values())
        for token in ("Child table", "slug", "line_name", "items.<",
                      '["width"'):
            self.assertNotIn(token, cr_text)

        vp = _fields_by_name(_load(
            _MASTER, "al_variable_profile", "al_variable_profile.json"))
        self.assertEqual(vp["rules"]["label"], "Luật lọc biến")
        self.assertNotEqual(vp["cross_row"]["label"], "Cross Row")
        vp_text = " ".join((f.get("description") or "")
                           for f in vp.values())
        for token in ("INCLUDE_ALL", "EXCLUDE_ALL", "items.<slug>",
                      "child table", "default_action"):
            self.assertNotIn(token, vp_text)

    def test_variable_profile_rule_nhan_va_mo_ta_tieng_viet(self):
        fields = _fields_by_name(_load(
            _MASTER, "al_variable_profile_rule",
            "al_variable_profile_rule.json"))
        for name, label in {
            "category_tag": "Nhóm của nguồn",
            "source_type": "Kiểu nguồn liên kết",
            "section_field": "Lọc theo ô đang sửa",
            "only_fields": "Chỉ hiện ở ô dữ liệu",
        }.items():
            self.assertEqual(fields[name]["label"], label)
        for name in ("source_kind", "source_ref", "group_label",
                     "name_regex", "category_tag", "source_type",
                     "only_fields", "require_value"):
            desc = fields[name].get("description") or ""
            for token in ("adapter", "autocomplete", "re.search",
                          "Python", "fvb_scope",
                          "Formula Variable Binding", "AUTO",
                          '["qty"'):
                self.assertNotIn(token, desc,
                                 "%s còn phơi %r" % (name, token))

    def test_variable_library_khong_con_ten_man_ky_thuat(self):
        fields = _fields_by_name(_load(
            _MASTER, "al_variable_library", "al_variable_library.json"))
        for name in ("usage", "group_label", "is_system", "var_name",
                     "sort_order", "source_doctype", "source_field",
                     "default_value", "link_doctype"):
            desc = fields[name].get("description") or ""
            for token in ("Row Literals", "Variable Set", "W_mm",
                          "H_mm", "NC_SX_PCT", "OFFSET_FRAME",
                          "AL Profile System", "AL Product Type",
                          "AL Glass Master"):
                self.assertNotIn(token, desc,
                                 "%s còn phơi %r" % (name, token))

    def test_variable_set_va_alert_config_nhan_tieng_viet(self):
        vs = _fields_by_name(_load(
            _MASTER, "al_variable_set", "al_variable_set.json"))
        for name, label in {
            "section_0": "Thông tin cơ bản",
            "set_code": "Mã bộ biến",
            "set_name": "Tên bộ biến",
            "product_type": "Loại sản phẩm",
            "is_active": "Đang dùng?",
            "section_1": "Các biến",
            "items": "Danh sách biến",
        }.items():
            self.assertEqual(vs[name]["label"], label)

        alert = _fields_by_name(_load(
            _APP_ROOT, "alumglass", "al_ai_intelligence", "doctype",
            "al_alert_config", "al_alert_config.json"))
        self.assertEqual(alert["variable_profile"]["label"], "Hồ sơ biến")
        self.assertEqual(alert["recipients"]["label"], "Người nhận")
        for token in ("autocomplete", "validate",
                      "Trigger Condition", "FB formula"):
            self.assertNotIn(token,
                             alert["variable_profile"]["description"])
            self.assertNotIn(token,
                             alert["trigger_condition"]["label"])

    def test_nhan_master_data_la_tieng_viet_co_dau(self):
        """Mọi nhãn người dùng thấy trong 2 module đều tiếng Việt có dấu."""
        allowed_ascii = {"BOM", "NC SX (%)"}
        targets = [
            (_MASTER, name) for name in (
                "al_color_standard", "al_material_category",
                "al_pricing_dimension", "al_variable_dimension_mapping",
                "al_product_type", "al_slug_library",
                "al_profile_system", "al_profile_system_variable",
                "al_glass_type", "al_glass_master",
                "al_variable_library_option",
                "al_formula_field", "al_formula_field_widget",
                "al_variable_set_item",
            )] + [
            (_BOM, name) for name in (
                "al_bom", "al_bom_version", "al_bom_change_log",
                "al_design_revision", "configsnapshot",
                "al_cost_template_item",
            )]
        for base, slug in targets:
            data = _load(base, slug, slug + ".json")
            for field in data.get("fields", []):
                label = (field.get("label") or "").strip()
                if not label or label in allowed_ascii:
                    continue
                if not any("À" <= ch <= "ỹ" for ch in label):
                    self.fail("nhãn chưa tiếng Việt: %s.%s = %r"
                              % (data.get("name"), field.get("fieldname"),
                                 label))


class TestVariableLibraryOption(unittest.TestCase):
    def test_da_bo_option_label(self):
        data = _load(_MASTER, "al_variable_library_option",
                     "al_variable_library_option.json")
        names = {f.get("fieldname") for f in data.get("fields", [])}
        self.assertNotIn("option_label", names)
        self.assertNotIn("option_label", data.get("field_order", []))
        self.assertIn("option_value", names)

    def test_is_system_mo_ta_trung_thuc_hop_tham_so_bom(self):
        fields = _fields_by_name(_load(
            _MASTER, "al_variable_library", "al_variable_library.json"))
        desc = fields["is_system"]["description"]
        self.assertIn("Biến hệ thống (tự động)", desc)
        self.assertNotIn("không hiện trong hộp Tham số BOM", desc)
        # Giữ nguyên giá trị lưu DB; form đổi nhãn bằng JS.
        self.assertEqual(
            fields["var_type"]["options"],
            "Float\nInt\nData\nSelect\nLink\nCheck\nCurrency\nPercent")


class TestAlRuleBoLocNhanh(unittest.TestCase):
    def test_bo_standard_filter_cho_rule_type_result_type(self):
        fields = _fields_by_name(_load(
            _RULES, "al_rule", "al_rule.json"))
        for name in ("rule_type", "result_type"):
            self.assertFalse(fields[name].get("in_standard_filter"),
                             "%s vẫn còn in_standard_filter" % name)
        # Vẫn giữ giá trị DB cho công thức/engine.
        self.assertEqual(fields["rule_type"]["options"],
                         "CONSTANT\nTHRESHOLD\nLOOKUP")
        self.assertEqual(fields["result_type"]["options"], "NUMBER\nITEM")

    def test_mo_ta_tra_theo_khong_phoi_ten_bang_du_lieu(self):
        fields = _fields_by_name(_load(
            _RULES, "al_rule", "al_rule.json"))
        desc = fields["input_variable"]["description"]
        self.assertNotIn("AL Variable Library", desc)
        self.assertIn("Thư viện biến", desc)


if __name__ == "__main__":
    unittest.main(verbosity=2)
