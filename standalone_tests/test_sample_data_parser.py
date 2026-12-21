"""Test độc lập cho parser 2 tệp dữ liệu mẫu AlumGlass.

Không cần bench/site — chỉ đọc ``mau_data.md`` và ``mau_bo_phu_kien.md`` ở
thư mục gốc app và đối chiếu số liệu/khóa dữ liệu đã phân tích.

CÁCH CHẠY:
    python3 standalone_tests/test_sample_data_parser.py
"""

import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
for _path in (_HERE, _REPO_ROOT):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from alumglass.setup import sample_data_parser as parser

EXPECTED_ITEM_COLUMNS = {
    "item_code", "item_name", "item_group", "brand", "stock_uom",
    "weight_per_unit", "is_stock_item", "description",
}
EXPECTED_PRICE_COLUMNS = {
    "item_code", "price_list", "price_list_rate", "currency", "valid_from",
    "buying", "selling",
}
EXPECTED_SLUG_COLUMNS = {"slug", "label", "category"}
EXPECTED_BO_ROW_COLUMNS = {
    "slug", "item_code", "qty", "selection_group", "selection_value",
    "item_name",
}
EXPECTED_QUOTE_ROW_COLUMNS = {
    "slug", "item_code", "item_name", "qty", "selection_group",
    "selection_value", "unit_price",
}
EXPECTED_RULE_COLUMNS = {
    "rule_code", "rule_name", "rule_type", "result_type", "input_variable",
    "input_scope", "input_label", "input_unit", "rows",
}


def _parse():
    md = parser.parse_mau_data()
    bo = parser.parse_bo_phu_kien()
    return md, bo


def test_mau_data_counts_and_columns():
    md = parser.parse_mau_data()
    items = md["items"]
    assert len(items) == 259, len(items)
    by_group = {}
    for item in items:
        by_group[item["item_group"]] = by_group.get(item["item_group"], 0) + 1
    assert by_group == {
        "NHOM_XINGFA": 139,
        "NHOM_DONGA": 30,
        "ACCESSORY": 90,
    }, by_group
    assert len({item["item_code"] for item in items}) == 259
    assert all(set(item) == EXPECTED_ITEM_COLUMNS for item in items)

    assert len(md["item_prices"]) == 90
    assert all(set(price) == EXPECTED_PRICE_COLUMNS
               for price in md["item_prices"])
    assert len(md["slugs"]) == 32
    assert all(set(slug) == EXPECTED_SLUG_COLUMNS for slug in md["slugs"])

    assert md["brands"] == ["XINGFA", "DONGA", "DRAHO"]
    assert md["item_groups"] == ["NHOM_XINGFA", "ACCESSORY", "NHOM_DONGA"]
    assert md["item_group_parent"] == {"NHOM_DONGA": "NHOM_PROFILE"}
    assert md["uoms"] == ["Kg", "m", "m2", "Nos", "Set"]

    assert len(md["xingfa_systems"]) == 6
    assert len(md["donga_systems"]) == 46
    assert len({row["system_code"] for row in md["profile_systems"]}) == 52
    assert [row["system_code"] for row in md["xingfa_systems"]] == [
        "XF55", "XF55-100", "XF100", "XF-P176", "XF63", "XF65"]
    assert {row["brand"] for row in md["donga_systems"]} == {"DONGA"}
    donga_codes = [row["system_code"] for row in md["donga_systems"]]
    assert donga_codes[:3] == ["DY-56", "DY-55-WIN-100", "DY-160"]
    assert "TU-VACH-NGAN" in donga_codes
    assert "LA-CHOP" in donga_codes


def test_mau_data_sample_values():
    md = parser.parse_mau_data()
    items = {item["item_code"]: item for item in md["items"]}
    xf = items["XF-C3328"]
    assert xf["item_name"] == "Khung cửa đi mở quay 2.0mm"
    assert xf["item_group"] == "NHOM_XINGFA"
    assert xf["brand"] == "XINGFA"
    assert xf["stock_uom"] == "Kg"
    assert abs(xf["weight_per_unit"] - 1.257) < 1e-9
    assert xf["is_stock_item"] == 1

    dy = items["DY330028200"]
    assert dy["item_group"] == "NHOM_DONGA"
    assert dy["brand"] == "DONGA"
    assert abs(dy["weight_per_unit"] - 1.238) < 1e-9

    dh = items["DH-PM-23"]
    assert dh["item_group"] == "ACCESSORY"
    assert dh["brand"] == "DRAHO"
    assert dh["stock_uom"] == "Set"

    prices = {price["item_code"]: price for price in md["item_prices"]}
    assert prices["DH-PM-23"]["price_list"] == "Standard Selling"
    assert prices["DH-PM-23"]["price_list_rate"] == 119300
    assert prices["DH-PM-23"]["currency"] == "VND"
    assert prices["DH-PM-23"]["valid_from"] == "2023-05-22"
    assert prices["DH-F58A-F57EU30"]["price_list_rate"] == 65035
    assert abs(prices["DH-LHLS1-K24.5G29.5J140L4"]["price_list_rate"]
               - 44456.2) < 1e-9

    slugs = {slug["slug"]: slug for slug in md["slugs"]}
    assert slugs["tay_nam"] == {
        "slug": "tay_nam", "label": "Tay nắm", "category": "PK"}
    assert len(slugs) == 32


def test_mau_data_rules_and_quote_accessory_sets():
    md = parser.parse_mau_data()
    rules = {rule["rule_code"]: rule for rule in md["rules"]}
    assert list(rules) == ["RULE-NEP-XF55-N1", "RULE-NEP-XF55-N2"]
    n1 = rules["RULE-NEP-XF55-N1"]
    assert set(n1) == EXPECTED_RULE_COLUMNS
    assert n1["rule_type"] == "THRESHOLD"
    assert n1["result_type"] == "ITEM"
    assert n1["input_variable"] == "total_thick_mm"
    assert n1["input_scope"] == "ROW"
    assert len(n1["rows"]) == 4
    assert n1["rows"][0] == {
        "from_value": 5.0, "to_value": 8.99, "result_item": "XF-C3296"}
    # Rule ITEM chỉ gán cột kết quả đúng loại — ⛔ kèm result_value.
    for rule in md["rules"]:
        assert rule["result_type"] == "ITEM", rule
        for row in rule["rows"]:
            assert "result_value" not in row, row
    assert n1["rows"][-1]["result_item"] == "XF-C3246"
    n2 = rules["RULE-NEP-XF55-N2"]
    assert len(n2["rows"]) == 3
    assert [row["result_item"] for row in n2["rows"]] == [
        "XF-C3295", "XF-C3236", "XF-C3286"]
    item_codes = {item["item_code"] for item in md["items"]}
    for rule in md["rules"]:
        for row in rule["rows"]:
            assert row["result_item"] in item_codes, row

    sets = {spec["set_code"]: spec for spec in md["accessory_sets"]}
    assert list(sets) == [
        "ACC-CDMQ-2C-DRAHO-2305",
        "ACC-CSL-2C-DRAHO-2305",
        "ACC-CSMQ-1C-DRAHO-2305",
    ]
    assert [len(sets[code]["rows"]) for code in sets] == [13, 12, 8]
    for spec in sets.values():
        for row in spec["rows"]:
            assert set(row) == EXPECTED_QUOTE_ROW_COLUMNS
            assert row["item_code"] in item_codes, row
            assert row["slug"] in {s["slug"] for s in md["slugs"]}, row
    cd = sets["ACC-CDMQ-2C-DRAHO-2305"]
    assert cd["product_type"] == "DOOR"
    assert cd["variable_set"] == "VS-CDMQ"
    first = cd["rows"][0]
    assert first["slug"] == "tay_nam"
    assert first["item_code"] == "DH-PM-23"
    assert first["qty"] == 1
    assert first["selection_group"] == ""
    assert first["unit_price"] == 119300
    row_choice = next(row for row in cd["rows"]
                      if row["slug"] == "than_khoa_don_diem")
    assert row_choice["selection_group"] == "loai_khoa"
    assert row_choice["selection_value"] == "Khóa đơn điểm"

    csq = sets["ACC-CSMQ-1C-DRAHO-2305"]
    assert csq["variable_set"] == "VS-CSMQ-1C"
    assert any(row["selection_group"] == "loai_ban_le"
               and row["selection_value"] == "Chữ A"
               for row in csq["rows"])


def test_bo_selection_variables():
    bo = parser.parse_bo_phu_kien()
    vars_ = bo["selection_variables"]
    assert set(vars_) == {"loai_khoa", "loai_ban_le"}
    assert vars_["loai_khoa"]["var_label"] == "Loại khóa"
    assert vars_["loai_khoa"]["var_type"] == "Select"
    assert vars_["loai_khoa"]["select_options_list"] == [
        "Khóa đơn điểm", "Khóa đa điểm", "Khóa chữ D", "Khóa chữ P",
        "Khóa tự động sập", "Khóa sò"]
    assert vars_["loai_ban_le"]["var_label"] == "Loại bản lề"
    assert vars_["loai_ban_le"]["select_options_list"] == [
        "Bản lề Cối", "Bản lề 3D", "Chữ A"]


def test_bo_sets_counts_and_values():
    bo = parser.parse_bo_phu_kien()
    assert len(bo["products"]) == 25
    assert len(bo["sets"]) == 59
    assert len({spec["set_code"] for spec in bo["sets"]}) == 59
    assert sum(len(spec["rows"]) for spec in bo["sets"]) == 692
    assert len(bo["items"]) == 123
    assert len(bo["slugs"]) == 149
    assert len(bo["variable_sets"]) == 25
    assert len(bo["item_prices"]) == 13
    assert bo["item_prices"][0]["item_code"] == "MSC28/II"
    assert bo["item_prices"][0]["price_list_rate"] == 117040

    sets = {spec["set_code"]: spec for spec in bo["sets"]}
    expected_counts = {
        "ACC-CDMQ-1C-DRAHO": 9,
        "ACC-CDMQ-1C-CMECH-FE": 12,
        "ACC-CDMQ-1C-4CKhoa-DRAHO": 9,
        "ACC-CDMQ-2C-DRAHO": 13,
        "ACC-CDMQ-2C-CMECH-FE": 17,
        "ACC-CDMQ-2C-CMECH-FEP": 16,
        "ACC-CSMH-1C-LK-DRAHO": 11,
        "ACC-CSMH-1C-DRAHO": 11,
        "ACC-CSMQ-1C-DRAHO": 10,
        "ACC-CDL-2C-DRAHO": 12,
        "ACC-CDL-3C-2R-DRAHO": 12,
        "ACC-CSL-2C-DRAHO": 5,
        "ACC-CDMQ-1C-NVS-DRAHO": 5,
        "ACC-CDGT-2C-CMECH": 10,
        "ACC-CDGT-4C-CMECH": 10,
        "ACC-CW-CS-DRAHO": 9,
        "ACC-CTL-ADG-2CN-KINLONG": 6,
        "ACC-LC-TD-01-KINLONG": 2,
    }
    for set_code, count in expected_counts.items():
        assert set_code in sets, set_code
        assert len(sets[set_code]["rows"]) == count, (
            set_code, len(sets[set_code]["rows"]), count)

    copied = sets["ACC-CDMQ-1C-4CKhoa-DRAHO"]
    assert copied.get("copied_from") == "ACC-CDMQ-1C-DRAHO"
    assert copied["rows"][0]["item_code"] == "MSC28/II"
    assert sets["ACC-CDGT-4C-CMECH"].get("copied_from") == \
        "ACC-CDGT-2C-CMECH"

    cmcq2 = sets["ACC-CDMQ-2C-DRAHO"]
    assert cmcq2["set_name"] == "Bộ PK Cửa đi mở quay 2 cánh — Draho"
    assert cmcq2["product_type"] == "DOOR"
    assert cmcq2["variable_set"] == "VS-CDMQ"
    assert cmcq2["rows"][4] == {
        "slug": "ban_le_coi",
        "item_code": "T-MJ06",
        "qty": 6,
        "selection_group": "loai_ban_le",
        "selection_value": "Bản lề Cối",
        "item_name": "Bản lề cối cửa đi (100kg)",
    }
    assert cmcq2["rows"][12]["selection_group"] == ""

    # Cột dòng đúng bộ khóa; không còn cột lạ nào từ bảng markdown.
    for spec in bo["sets"]:
        assert set(spec) >= {"set_code", "set_name", "product_type",
                             "variable_set", "rows", "brand"}
        for row in spec["rows"]:
            assert set(row) == EXPECTED_BO_ROW_COLUMNS, row

    # Mã Item suy từ dòng; hãng đúng; tên rỗng thay bằng mã.
    items = {item["item_code"]: item for item in bo["items"]}
    assert items["MSC28/II"]["item_name"] == "Thân khóa cửa đi đơn điểm"
    assert items["MSC28/II"]["brand"] == "DRAHO"
    assert items["D030041"]["brand"] == "CMECH"
    assert items["HD205"]["brand"] == "KINLONG"
    assert all(item["item_name"] for item in bo["items"])
    assert all(item["brand"] in {"DRAHO", "CMECH", "KINLONG"}
               for item in bo["items"])

    # Giá trị lựa chọn đều nằm trong options của biến.
    options = {
        "loai_khoa": set(bo["selection_variables"]["loai_khoa"]
                         ["select_options_list"]),
        "loai_ban_le": set(bo["selection_variables"]["loai_ban_le"]
                           ["select_options_list"]),
    }
    for spec in bo["sets"]:
        slugs = [row["slug"] for row in spec["rows"]]
        assert len(slugs) == len(set(slugs)), (
            spec["set_code"], "slug trùng trong bộ")
        for row in spec["rows"]:
            if row["selection_group"]:
                assert row["selection_group"] in options, spec["set_code"]
                assert row["selection_value"] in options[
                    row["selection_group"]], (spec["set_code"], row)
                assert row["item_code"] in items, row
            else:
                assert row["selection_value"] == ""
            assert row["slug"] in {s["slug"] for s in bo["slugs"]}
    for slug in {s["slug"] for s in bo["slugs"]}:
        assert slug in {s["slug"] for s in bo["slugs"]}


def test_bo_set_brands():
    """Cột Hãng của bảng bộ → `brand` đúng hãng (Owner 2026-12-19)."""
    bo = parser.parse_bo_phu_kien()
    expected_by_label = {
        "Draho": "DRAHO",
        "Cmech · Felite": "CMECH",
        "Cmech · Felite+": "CMECH",
        "Cmech": "CMECH",
        "Kinlong": "KINLONG",
    }
    for spec in bo["sets"]:
        assert spec.get("brand"), spec["set_code"]
        assert spec["brand"] == expected_by_label[spec["brand_label"]], (
            spec["set_code"], spec["brand_label"], spec["brand"])
    md = parser.parse_mau_data()
    for spec in md["accessory_sets"]:
        assert spec.get("brand") == "DRAHO", spec["set_code"]


def test_parse_idempotent():
    md1, bo1 = _parse()
    md2, bo2 = _parse()
    assert md1 == md2
    assert bo1 == bo2


def test_duplicate_content_sections_reuse_rows():
    bo = parser.parse_bo_phu_kien()
    sets = {spec["set_code"]: spec for spec in bo["sets"]}
    pairs = [
        ("ACC-CDMQ-1C-4CKhoa-DRAHO", "ACC-CDMQ-1C-DRAHO"),
        ("ACC-CSMH-1C-CMECH-FE", "ACC-CSMH-1C-LK-CMECH-FE"),
        ("ACC-CSMQ-1C-CMECH-FEP", "ACC-CSMQ-1C-LK-CMECH-FEP"),
        ("ACC-CDL-3C-2R-CMECH-FE", "ACC-CDL-3C-3R-CMECH-FE"),
        ("ACC-CDGT-9C-CMECH", "ACC-CDGT-2C-CMECH"),
    ]
    for target, source in pairs:
        assert sets[target]["rows"] == sets[source]["rows"], (target, source)


def main():
    tests = [
        test_mau_data_counts_and_columns,
        test_mau_data_sample_values,
        test_mau_data_rules_and_quote_accessory_sets,
        test_bo_selection_variables,
        test_bo_sets_counts_and_values,
        test_duplicate_content_sections_reuse_rows,
        test_bo_set_brands,
        test_parse_idempotent,
    ]
    for test in tests:
        test()
        print("OK  %s" % test.__name__)
    print("Tất cả %d test parser dữ liệu mẫu đạt." % len(tests))


if __name__ == "__main__":
    main()
