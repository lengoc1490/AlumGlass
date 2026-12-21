#!/usr/bin/env node
/**
 * Test Node thuần cho bộ lọc ô «Màu đại diện mặc định» (`default_color`) trên
 * dòng BOM / phụ kiện (Owner 2026-12-21 — không lọc cờ "Màu đại diện"):
 *   · AL BOM (AL Bom Item): KHÔNG đặt get_query lọc
 *     `is_representative: 1` cho `default_color`;
 *   · AL Accessory Set (AL Accessory Item): tương tự không lọc.
 *
 * Chạy:
 *     node alumglass/tests/js/test_al_bom_item_color_filter.js
 */
"use strict";

const path = require("path");

const EVENTS = {};
global.__ = function (s) { return String(s); };
global.window = global;
global.$ = function () { return { each() {}, find() {}, on() {} }; };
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
    msgprint() {},
    call() {},
};

require(path.join(__dirname, "..", "..", "al_bom_engine", "doctype",
    "al_bom", "al_bom.js"));
require(path.join(__dirname, "..", "..", "al_bom_engine", "doctype",
    "al_accessory_set", "al_accessory_set.js"));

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

function ok(cond, msg) {
    if (!cond) throw new Error(msg || "điều kiện không đúng");
}

function queriesOf(frm) {
    const queries = [];
    frm.set_query = function (fieldname, parentfield, fn) {
        queries.push({ fieldname, parentfield, fn });
    };
    return queries;
}

check("AL BOM — default_color không còn lọc is_representative", () => {
    const frm = {
        doc: { items: [] },
        is_new: () => true,
        fields_dict: {},
        set_df_property() {},
    };
    const queries = queriesOf(frm);
    EVENTS["AL BOM"].refresh(frm);
    const colorQuery = queries.find((q) => q.fieldname === "default_color");
    ok(!colorQuery, "vẫn còn set_query cho default_color");
    ok(queries.some((q) => q.fieldname === "representative_item"),
        "mất set_query representative_item");
    ok(queries.some((q) => q.fieldname === "item_rule"),
        "mất set_query item_rule");
});

check("AL Accessory Set — default_color không còn lọc is_representative", () => {
    const frm = {
        doc: { items: [] },
        fields_dict: {},
        set_df_property() {},
    };
    const queries = queriesOf(frm);
    EVENTS["AL Accessory Set"].refresh(frm);
    const colorQuery = queries.find((q) => q.fieldname === "default_color");
    ok(!colorQuery, "vẫn còn set_query cho default_color");
    ok(queries.some((q) => q.fieldname === "item_code"),
        "mất set_query item_code");
});

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed
    + "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
