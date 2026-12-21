#!/usr/bin/env node
/**
 * Test tĩnh chống tái diễn HARDCODE trong `quotation_dialog_core.js`
 * (yêu cầu Owner 2026-12-21):
 *   - Không còn bảng/danh sách/nhãn/mã nghiệp vụ viết cứng: enum kỹ thuật,
 *     nhóm chi phí, màu/nơi cấp (CT/NM), mã kính mẫu, hãng/màu mẫu, khoá
 *     biến trong `al_bom_vars`, query kính đại diện theo Item cũ, bộ lọc màu
 *     đại diện.
 *   - Phân loại vùng biến CHỈ đọc metadata server (`zone`, `is_system`,
 *     `is_color_link`, `ui_role`) — thiếu metadata trả trung tính "input".
 *   - Luồng kính đại diện đọc `glass_groups`/`variable_keys`/`link_doctype`
 *     do server trả; chưa chọn có câu trạng thái rõ ràng.
 *
 * Chạy: node alumglass/tests/js/test_quotation_no_hardcode.js
 */
"use strict";

const fs = require("fs");
const path = require("path");

const CORE_JS = path.join(
    __dirname, "..", "..", "public", "js", "quotation_dialog_core.js");
const src = fs.readFileSync(CORE_JS, "utf8");

let passed = 0;
const failed = [];
function check(name, fn) {
    try {
        fn();
        passed += 1;
        console.log("  PASS  " + name);
    } catch (err) {
        failed.push(name);
        console.log("  FAIL  " + name);
        console.log("        " + (err && err.message ? err.message : err));
    }
}
function assert(cond, msg) {
    if (!cond) throw new Error(msg || "assert thất bại");
}
function noToken(token) {
    assert(src.indexOf(token) < 0, "còn chuỗi viết cứng: " + token);
}

check("(1) không còn enum/mã nghiệp vụ viết cứng", () => {
    ["POWDER_COATED", "ANODIZED", "WOOD_GRAIN", "IMPORT", "DOMESTIC",
        "VL_NHOM", "VL_KINH", "VL_PK", "VL_VTP",
        "Xingfa", "Technal", "Draho", "LOWE", "KINH_01", "KINH_1", "KINH-01",
        "Công ty", "Nhà máy", "\"CT\"", "\"NM\""].forEach(noToken);
});

check("(2) không còn khoá biến/map viết cứng trong al_bom_vars", () => {
    ["\"_brand\"", "\"_profile_system\"", "\"_accessory_set\"",
        "\"_accessory_brand\"", "\"_cost_template\"", "\"_bom_name\"",
        "\"_bom_set\"", "\"glass_master_map\"", "\"color_master_map\"",
        "\"glass_master\""].forEach(noToken);
});

check("(3) không còn query kính đại diện theo Item / bộ lọc màu đại diện", () => {
    ["glass_representative_item_query", "al_bom_item.glass_representative",
        "is_representative: 1", "is_representative: true"].forEach(noToken);
    assert(!/glass_representative[^\n]*query/i.test(src),
        "còn query kính đại diện cũ trong mã");
});

check("(4) không còn câu cảnh báo sai «không phải kính trong danh mục»", () => {
    noToken("không phải kính trong danh mục");
    assert(src.indexOf("Chưa chọn kính thực tế cho vị trí") >= 0,
        "phải có câu trạng thái chưa chọn kính thực tế");
});

check("(5) phân loại vùng biến chỉ đọc metadata, thiếu metadata trung tính", () => {
    const start = src.indexOf("alumglass.quotation.classify_variable_zone = function");
    assert(start >= 0, "thiếu hàm classify_variable_zone");
    const end = src.indexOf("\n};", start);
    const body = src.slice(start, end > start ? end : start + 900);
    ["group_label", "var_label", "phụ kiện", "Kích thước", "màu"].forEach((tok) => {
        assert(body.indexOf(tok) < 0,
            "classify_variable_zone còn đoán theo tên/nhãn: " + tok);
    });
    ["zone", "is_system", "is_color_link", "ui_role"].forEach((tok) => {
        assert(body.indexOf(tok) >= 0, "thiếu đọc metadata " + tok);
    });
    assert(body.indexOf("return \"input\"") >= 0, "thiếu nhánh trung tính input");
});

check("(6) dùng metadata server cho kính/màu/kích thước/khoá biến", () => {
    ["variable_keys(", "is_representative_glass", "link_doctype",
        "ui_role", "ui_unit", "glass_groups", "color_groups",
        "variable_roles"].forEach((tok) => {
        assert(src.indexOf(tok) >= 0, "thiếu đọc metadata: " + tok);
    });
    assert(!/\/mm\|/i.test(src) && !/rộng\|cao/i.test(src) && !/kích thước: /i.test(src),
        "còn đoán kích thước/đơn vị theo nhãn viết cứng");
});

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed +
    "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
