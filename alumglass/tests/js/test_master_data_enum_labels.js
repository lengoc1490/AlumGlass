#!/usr/bin/env node
/**
 * Test Node thuần cho nhãn tiếng Việt của các ô Select lưu mã kỹ thuật:
 *   - AL Variable Library: var_type (form + danh sách)
 *   - AL Pricing Dimension: dimension_type (form)
 *   - AL Cost Bucket: bucket_role, source_type (form + danh sách)
 *
 * Nguyên tắc: GIỮ nguyên giá trị lưu DB cho engine/công thức; chỉ đổi nhãn
 * hiển thị.
 *
 * Chạy:
 *     node alumglass/tests/js/test_master_data_enum_labels.js
 */
"use strict";

const path = require("path");
const ROOT = path.join(__dirname, "..", "..");

global.window = global;
global.__ = function (s) { return String(s); };

function load(rel) {
    return require(path.join(ROOT, rel));
}

load("al_master_data/doctype/al_variable_library/al_variable_library.js");
const lib = global.AlumGlassVariableLibrary;

load("al_master_data/doctype/al_pricing_dimension/al_pricing_dimension.js");
const dim = global.AlumGlassPricingDimension;

load("al_bom_engine/doctype/al_cost_bucket/al_cost_bucket.js");
const bucket = global.AlumGlassCostBucket;

// Nạp 2 tệp danh sách với stub frappe.listview_settings.
global.frappe = { listview_settings: {} };
load("al_master_data/doctype/al_variable_library/al_variable_library_list.js");
load("al_bom_engine/doctype/al_cost_bucket/al_cost_bucket_list.js");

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

function assert(cond, msg) {
    if (!cond) throw new Error(msg || "assert thất bại");
}

function fakeForm(fieldname, df) {
    const calls = [];
    const fields = {};
    fields[fieldname] = { df: Object.assign({ fieldname: fieldname, fieldtype: "Select" }, df) };
    return {
        fields_dict: fields,
        calls: calls,
        set_df_property: function (f, prop, value) {
            calls.push([f, prop, value]);
            if (this.fields_dict[f]) this.fields_dict[f].df[prop] = value;
        },
        refresh_field: function () {},
    };
}

check("var_type — giữ đủ value DB, nhãn chuẩn dùng chung với hộp thoại", () => {
    eq(lib.varTypeOptions().map((o) => o.value),
        ["Float", "Int", "Data", "Select", "Link", "Check", "Currency", "Percent"]);
    eq(lib.varTypeOptions().map((o) => o.label),
        ["Số lẻ", "Số nguyên", "Chữ", "Danh sách chọn", "Liên kết",
            "Có/Không", "Tiền tệ", "Phần trăm"]);
    eq(lib.varTypeLabel("Select"), "Danh sách chọn");
    eq(lib.varTypeLabel("Float"), "Số lẻ");
    eq(lib.varTypeLabel("Int"), "Số nguyên");
    eq(lib.varTypeLabel("Link"), "Liên kết");
    eq(lib.varTypeLabel("Check"), "Có/Không");
    eq(lib.varTypeLabel("Currency"), "Tiền tệ");
    eq(lib.varTypeLabel("Khác"), "Khác");
    // Nhãn CŨ vẫn được nhận và quy về nhãn chuẩn.
    eq(lib.varTypeLabel("Số thập phân"), "Số lẻ");
    eq(lib.varTypeLabel("Chọn danh sách"), "Danh sách chọn");
    eq(lib.varTypeLabel("Liên kết bảng dữ liệu"), "Liên kết");
    eq(lib.varTypeLabel("Tiền"), "Tiền tệ");
    eq(lib.varTypeLabel("Đúng/Sai"), "Có/Không");
    // Không còn nhãn tiếng Anh trần.
    lib.varTypeOptions().forEach((o) => {
        assert(o.label !== o.value, "nhãn chưa dịch cho " + o.value);
    });
});

check("var_type — form đặt options {value, label} đúng 1 lần", () => {
    const frm = fakeForm("var_type", { options: "Float\nInt" });
    lib.localizeEnums(frm);
    eq(frm.calls.length, 1);
    eq(frm.calls[0][0], "var_type");
    eq(frm.calls[0][1], "options");
    eq(frm.calls[0][2].length, 8);
    eq(frm.calls[0][2][3], { value: "Select", label: "Danh sách chọn" });
    lib.localizeEnums(frm);
    eq(frm.calls.length, 1);
});

check("dimension_type — giữ value DB, nhãn chuẩn dùng chung", () => {
    const opts = dim.dimensionTypeOptions();
    eq(opts.map((o) => o.value), ["Link", "Select", "Data", "Float", "Int"]);
    eq(opts.map((o) => o.label),
        ["Liên kết", "Danh sách chọn", "Chữ", "Số lẻ", "Số nguyên"]);
    for (const o of opts) assert(o.label !== o.value, "chưa dịch " + o.value);
});

check("dimension_type — localizeEnums đặt options vào form", () => {
    const frm = fakeForm("dimension_type", { options: "Link\nSelect" });
    dim.localizeEnums(frm);
    eq(frm.calls.length, 1);
    eq(frm.calls[0][0], "dimension_type");
    eq(frm.calls[0][1], "options");
    eq(frm.calls[0][2].length, 5);
    // Lần 2 cùng options ⇒ không gọi lại.
    dim.localizeEnums(frm);
    eq(frm.calls.length, 1);
});

check("bucket_role / source_type — giữ value DB, nhãn tiếng Việt", () => {
    eq(bucket.bucketRoleOptions().map((o) => o.value), ["LEAF", "AGGREGATE"]);
    eq(bucket.sourceTypeOptions().map((o) => o.value),
        ["aggregate_from_items", "formula", "doctype_query",
         "custom_function", "constant", "pipeline", "conditional",
         "fallback_chain"]);
    bucket.bucketRoleOptions().forEach((o) => assert(o.label !== o.value));
    bucket.sourceTypeOptions().forEach((o) => assert(o.label !== o.value));
});

check("localizeEnums của AL Cost Bucket đổi cả 2 ô Select", () => {
    const calls = [];
    const frm = {
        fields_dict: {
            bucket_role: { df: { fieldtype: "Select", options: "LEAF\nAGGREGATE" } },
            source_type: { df: { fieldtype: "Select", options: "formula\nconstant" } },
        },
        set_df_property: function (f, p, v) {
            calls.push(f);
            this.fields_dict[f].df[p] = v;
        },
        refresh_field: function () {},
    };
    bucket.localizeEnums(frm);
    eq(calls, ["bucket_role", "source_type"]);
});

check("formatters danh sách hiển thị nhãn tiếng Việt", () => {
    const libFmt = global.frappe.listview_settings["AL Variable Library"]
        .formatters.var_type;
    eq(libFmt("Select"), "Danh sách chọn");
    eq(libFmt("Float"), "Số lẻ");
    eq(libFmt("Check"), "Có/Không");
    eq(libFmt(""), "");
    // Nhãn CŨ trong dữ liệu vẫn quy về nhãn chuẩn như trên form.
    eq(libFmt("Số thập phân"), "Số lẻ");
    eq(libFmt("Chọn danh sách"), "Danh sách chọn");
    eq(libFmt("Liên kết bảng dữ liệu"), "Liên kết");
    eq(libFmt("Tiền"), "Tiền tệ");
    eq(libFmt("Đúng/Sai"), "Có/Không");
    const bucketFmt = global.frappe.listview_settings["AL Cost Bucket"]
        .formatters;
    eq(bucketFmt.bucket_role("LEAF"), "Từ dòng vật tư");
    eq(bucketFmt.bucket_role("AGGREGATE"), "Tổng hợp / công thức");
    eq(bucketFmt.source_type("aggregate_from_items"),
        "Cộng từ các dòng vật tư");
    eq(bucketFmt.source_type("constant"), "Số cố định");
});

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed
    + "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
