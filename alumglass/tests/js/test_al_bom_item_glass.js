#!/usr/bin/env node
/**
 * Test Node thuần cho `public/js/al_bom_item.js` — phần «Kính đại diện»
 * (Owner 2026-12-19):
 *   · tích «Kính đại diện» ⇒ ô «Mã hàng» chỉ mời Item kính đại diện;
 *   · bỏ tích ⇒ trả bộ lọc rỗng (hành vi cũ, mã chính xác);
 *   · chọn slug dòng kính mới ⇒ mặc định KINH-01 + tích «Kính đại diện»;
 *     dòng đã lưu / dòng không phải kính giữ nguyên.
 *
 * Chạy:
 *     node alumglass/tests/js/test_al_bom_item_glass.js
 */
"use strict";

const path = require("path");

const EVENTS = {};
let setValueCalls = [];
let slugInfoResponses = {};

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
    model: {
        set_value(cdt, cdn, fieldname, value) {
            setValueCalls.push({ cdt, cdn, fieldname, value });
            const row = global.locals[cdt] && global.locals[cdt][cdn];
            if (row) row[fieldname] = value;
        },
    },
    call(opts) {
        const response = slugInfoResponses[opts.args && opts.args.slug];
        if (response && typeof opts.callback === "function") {
            opts.callback({ message: response });
        }
    },
    show_alert() {},
};

require(path.join(__dirname, "..", "..", "public", "js", "al_bom_item.js"));

let passed = 0;
const failed = [];

function check(name, fn) {
    try {
        setValueCalls = [];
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

function _queryFor(row) {
    const queries = [];
    const frm = {
        doc: { items: [row] },
        fields_dict: { items: { grid: {} } },
        set_query(fieldname, parentfield, fn) {
            queries.push({ fieldname, parentfield, fn });
        },
        set_df_property() {},
    };
    global.locals = { "AL Bom Item": { row1: row } };
    EVENTS["AL Bom Item"].refresh(frm, "AL Bom Item", "row1");
    const call = queries.find((q) => q.fieldname === "item_code");
    if (!call) throw new Error("thiếu set_query cho item_code");
    return { call, result: call.fn(frm.doc, "AL Bom Item", "row1") };
}

check("tích Kính đại diện — item_code lọc query kính đại diện", () => {
    const row = {
        name: "row1", parentfield: "items", item_selection_mode: "Fixed",
        is_representative_glass: 1, item_code: "KINH-01",
    };
    const { call, result } = _queryFor(row);
    eq(call.parentfield, "items");
    eq(result, {
        query: "alumglass.al_bom_engine.doctype.al_bom_item."
            + "al_bom_item.glass_representative_item_query",
    });
});

check("không tích — giữ bộ lọc rỗng (chọn mã chính xác)", () => {
    const row = {
        name: "row1", parentfield: "items", item_selection_mode: "Fixed",
        is_representative_glass: 0, item_code: "KINH-LOWE-24",
    };
    const { result } = _queryFor(row);
    eq(result, {});
});

check("slug dòng kính mới ⇒ mặc định KINH-01 + tích", () => {
    slugInfoResponses = {
        kinh_tren: { category: "KINH", line_name: "Kính trên", is_glass: 1 },
    };
    const row = {
        name: "new-1", parentfield: "items", slug: "kinh_tren",
        item_selection_mode: "Fixed", item_code: "",
    };
    global.locals = { "AL Bom Item": { row1: row } };
    EVENTS["AL Bom Item"].slug({ doc: { items: [row] } },
        "AL Bom Item", "row1");
    eq(row.item_code, "KINH-01");
    eq(row.is_representative_glass, 1);
    eq(row.is_glass_category, 1);
    eq(row.category, "KINH");
    eq(row.line_name, "Kính trên");
});

check("slug dòng kính mới dùng mã đại diện động server trả", () => {
    slugInfoResponses = {
        kinh_tren: {
            category: "KINH", line_name: "Kính trên", is_glass: 1,
            glass_representative_default: "KINH-05",
        },
    };
    const row = {
        name: "new-4", parentfield: "items", slug: "kinh_tren",
        item_selection_mode: "Fixed", item_code: "",
    };
    global.locals = { "AL Bom Item": { row1: row } };
    EVENTS["AL Bom Item"].slug({ doc: { items: [row] } },
        "AL Bom Item", "row1");
    eq(row.item_code, "KINH-05");
    eq(row.is_representative_glass, 1);
});

check("slug dòng kính đã lưu / đã có mã — không ghi đè", () => {
    slugInfoResponses = {
        kinh_tren: { category: "KINH", line_name: "Kính trên", is_glass: 1 },
    };
    const existing = {
        name: "row-db", parentfield: "items", slug: "kinh_tren",
        item_selection_mode: "Fixed", item_code: "KINH-02",
    };
    global.locals = { "AL Bom Item": { row1: existing } };
    EVENTS["AL Bom Item"].slug({ doc: { items: [existing] } },
        "AL Bom Item", "row1");
    eq(existing.item_code, "KINH-02");

    const newWithCode = {
        name: "new-2", parentfield: "items", slug: "kinh_tren",
        item_selection_mode: "Fixed", item_code: "KINH-LOWE-24",
    };
    global.locals = { "AL Bom Item": { row1: newWithCode } };
    EVENTS["AL Bom Item"].slug({ doc: { items: [newWithCode] } },
        "AL Bom Item", "row1");
    eq(newWithCode.item_code, "KINH-LOWE-24");
});

check("slug dòng không phải kính — không điền kính đại diện", () => {
    slugInfoResponses = {
        khung: { category: "NHOM", line_name: "Khung", is_glass: 0 },
    };
    const row = {
        name: "new-3", parentfield: "items", slug: "khung",
        item_selection_mode: "Fixed", item_code: "",
    };
    global.locals = { "AL Bom Item": { row1: row } };
    EVENTS["AL Bom Item"].slug({ doc: { items: [row] } },
        "AL Bom Item", "row1");
    eq(row.item_code, "");
    eq(row.category, "NHOM");
    eq(row.is_glass_category, 0);
});

check("đổi slug sang dòng không kính ⇒ bỏ tích Kính đại diện đã ẩn", () => {
    slugInfoResponses = {
        khung: { category: "NHOM", line_name: "Khung", is_glass: 0 },
    };
    const row = {
        name: "row1", parentfield: "items", slug: "khung",
        item_selection_mode: "Fixed", item_code: "KINH-01",
        category: "KINH", is_glass_category: 1,
        is_representative_glass: 1,
    };
    global.locals = { "AL Bom Item": { row1: row } };
    EVENTS["AL Bom Item"].slug({ doc: { items: [row] } },
        "AL Bom Item", "row1");
    eq(row.is_glass_category, 0);
    eq(row.is_representative_glass, 0);
    eq(row.item_code, "KINH-01");
});

check("tích Kính đại diện khi mã trống ⇒ điền KINH-01", () => {
    const row = {
        name: "row1", parentfield: "items", item_selection_mode: "Fixed",
        is_representative_glass: 1, item_code: "",
    };
    global.locals = { "AL Bom Item": { row1: row } };
    EVENTS["AL Bom Item"].is_representative_glass(
        { doc: { items: [row] } }, "AL Bom Item", "row1");
    eq(row.item_code, "KINH-01");
});

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed
    + "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
