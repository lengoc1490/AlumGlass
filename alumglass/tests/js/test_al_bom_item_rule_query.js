#!/usr/bin/env node
/**
 * Test Node thuần cho `public/js/al_bom_item.js`:
 * ô "Quy tắc chọn mã" (item_rule) phải lọc chỉ mời AL Rule đang bật có
 * Loại kết quả = Mã vật tư (Y14).
 *
 * Chạy:
 *     node alumglass/tests/js/test_al_bom_item_rule_query.js
 */
"use strict";

const path = require("path");

const EVENTS = {};
global.__ = function (s) { return String(s); };
global.window = global;
global.frappe = {
    ui: {
        form: {
            on(doctype, handlers) {
                EVENTS[doctype] = Object.assign(EVENTS[doctype] || {}, handlers);
            },
        },
    },
    utils: { escape_html: (s) => String(s) },
    show_alert() {},
};

require(path.join(__dirname, "..", "..", "public", "js", "al_bom_item.js"));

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

check("item_rule — đặt get_query lọc result_type=ITEM, is_active=1", () => {
    const queries = [];
    const frm = {
        doc: { items: [{ slug: "nep", parentfield: "items", item_rule: "" }] },
        fields_dict: { items: { grid: {} } },
        set_query(fieldname, parentfield, fn) {
            queries.push([fieldname, parentfield, fn()]);
        },
        set_df_property() {},
    };
    global.locals = {
        "AL Bom Item": { row1: { parentfield: "items", item_selection_mode: "Rule" } },
    };
    const handler = EVENTS["AL Bom Item"] && EVENTS["AL Bom Item"].refresh;
    if (typeof handler !== "function") throw new Error("thiếu handler refresh");
    handler(frm, "AL Bom Item", "row1");
    const call = queries.find((q) => q[0] === "item_rule");
    if (!call) throw new Error("không đặt get_query cho item_rule");
    eq(call[1], "items");
    eq(call[2], { filters: { result_type: "ITEM", is_active: 1 } });
});

check("dòng nguồn đã xoá — nhãn người đọc, không phơi mã dòng", () => {
    const optionCalls = [];
    const frm = {
        doc: {
            items: [{
                slug: "kinh_tren", line_name: "Kính trên",
                parentfield: "items",
            }],
        },
        fields_dict: { items: { grid: {} } },
        set_query() {},
        set_df_property(table, prop, value, cdn, fieldname) {
            optionCalls.push({ table, prop, value, cdn, fieldname });
        },
    };
    global.locals = {
        "AL Bom Item": {
            row3: {
                parentfield: "items",
                item_selection_mode: "Fixed",
                rule_input_row: "da_xoa_khoi_bo",
            },
        },
    };
    const handler = EVENTS["AL Bom Item"].refresh;
    handler(frm, "AL Bom Item", "row3");
    const call = optionCalls.find((c) => c.fieldname === "rule_input_row");
    if (!call) throw new Error("không cập nhật danh sách dòng nguồn");
    const option = (call.value || []).find((o) => o.value === "da_xoa_khoi_bo");
    if (!option) throw new Error("mất giá trị dòng nguồn đang lưu");
    eq(option.label, "Dòng đã bị xoá (cần chọn lại)");
    if (String(option.label).indexOf("da_xoa_khoi_bo") !== -1) {
        throw new Error("nhãn còn phơi mã dòng: " + option.label);
    }
});

check("thiếu helper quy tắc vẫn đặt được query và không ném lỗi", () => {
    const queries = [];
    const frm = {
        doc: { items: [] },
        fields_dict: { items: { grid: {} } },
        set_query(fieldname, parentfield, fn) {
            queries.push([fieldname, parentfield, fn()]);
        },
        set_df_property() {},
    };
    global.locals = {
        "AL Bom Item": { row2: { parentfield: "items", item_selection_mode: "Fixed" } },
    };
    const handler = EVENTS["AL Bom Item"].refresh;
    handler(frm, "AL Bom Item", "row2");
    eq(queries.filter((q) => q[0] === "item_rule").length, 1);
});

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed
    + "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
