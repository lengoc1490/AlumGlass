#!/usr/bin/env node
/**
 * Test Node thuần cho phần thứ tự lựa chọn Select của
 * alumglass/al_master_data/doctype/al_variable_library/al_variable_library.js
 *
 * Chạy:
 *     node alumglass/tests/js/test_variable_library_options.js
 */
"use strict";

const path = require("path");

global.window = {};
global.__ = function (s) { return String(s); };

require(path.join(
    __dirname, "..", "..", "al_master_data", "doctype", "al_variable_library",
    "al_variable_library.js"));
const api = global.window.AlumGlassVariableLibrary;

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

function eq(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error((msg || "không khớp")
        + "\n        thực tế: " + a + "\n        mong đợi: " + e);
}

check("orderedRowValues — sort_order rồi thứ tự dòng, bỏ rỗng", () => {
    eq(api.orderedRowValues([
        { option_value: "C", sort_order: 30 },
        { option_value: "A", sort_order: 10 },
        { option_value: "B", sort_order: 0 },
        { option_value: "  " },
    ]), ["B", "A", "C"]);
    eq(api.orderedRowValues([
        { option_value: " Đỏ " }, { option_value: "Xanh" },
    ]), ["Đỏ", "Xanh"]);
});

check("selectOptionsText — ưu tiên bảng con theo đúng thứ tự khai", () => {
    eq(api.selectOptionsText({
        select_options: "CŨ\nXANH",
        select_option_rows: [
            { option_value: "DOMESTIC", sort_order: 20 },
            { option_value: "IMPORT", sort_order: 10 },
        ],
    }), "IMPORT\nDOMESTIC");
    // Chưa có dòng con (dữ liệu cũ) ⇒ đọc text đã đồng bộ.
    eq(api.selectOptionsText({ select_options: "A\nB", select_option_rows: [] }),
        "A\nB");
});

check("nhãn kiểu dữ liệu — bộ chuẩn + nhận nhãn cũ", () => {
    eq(api.varTypeOptions().map((o) => o.label), [
        "Số lẻ", "Số nguyên", "Chữ", "Danh sách chọn", "Liên kết",
        "Có/Không", "Tiền tệ", "Phần trăm",
    ]);
    eq(api.varTypeLabel("Float"), "Số lẻ");
    eq(api.varTypeLabel("Select"), "Danh sách chọn");
    eq(api.varTypeLabel("Số thập phân"), "Số lẻ");
    eq(api.varTypeLabel("Chọn danh sách"), "Danh sách chọn");
    eq(api.varTypeLabel("Liên kết bảng dữ liệu"), "Liên kết");
    eq(api.varTypeLabel("Tiền"), "Tiền tệ");
    eq(api.varTypeLabel("Đúng/Sai"), "Có/Không");
});

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed
    + "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
