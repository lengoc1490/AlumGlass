#!/usr/bin/env node
/**
 * Test Node thuần cho resolver liên kết biến công thức của AlumGlass
 * (`alumglass/public/js/formula_setup.js` → `alumglass.FormulaLinks`) +
 * tích hợp với `FormulaLinks` dùng chung của formula_builder.
 *
 * KHÔNG cần site — chạy:
 *     node alumglass/tests/js/test_formula_links.js
 *
 * Yêu cầu Owner mục 11 (công thức động):
 *   • Biến ánh xạ tới bản ghi (cost bucket, biến thư viện, global var, ...)
 *     ⇒ bấm mở bản ghi.
 *   • Biến không có bản ghi đích (binding, field không phải Link, ...) ⇒
 *     KHÔNG hiện link, vẫn giữ tooltip.
 *   • Ví dụ `OH_QLY_PCT * (TONG_VL + TONG_NC)`.
 */
"use strict";

const path = require("path");

global.window = global;
global.document = {};
global.__ = function (text) { return String(text); };
global.$ = function () {
    return { on() { return this; }, off() { return this; }, html() { return this; } };
};

const METAS = {};
global.frappe = {
    provide: function (ns) {
        let cur = global;
        String(ns).split(".").forEach(function (part) {
            if (!cur[part]) cur[part] = {};
            cur = cur[part];
        });
        return cur;
    },
    call: function () { return Promise.resolve({ message: {} }); },
    get_meta: function (doctype) { return METAS[doctype] || { fields: [] }; },
    router: {
        slug: function (doctype) {
            return String(doctype || "").toLowerCase().replace(/\s+/g, "-");
        },
    },
};

// Nạp module dùng chung của formula_builder TRƯỚC để FormulaLinks có thật.
const FB_LINKS_PATH = path.join(
    __dirname, "..", "..", "..", "..", "formula_builder", "formula_builder",
    "public", "js", "formula_builder_links.js");
const FL = require(FB_LINKS_PATH);

// Stub phần còn lại của formula_builder mà formula_setup.js cần khi nạp.
global.formula_builder = global.formula_builder || {};
global.formula_builder.formula = global.formula_builder.formula || {};
global.formula_builder.formula._ContextBuilder = {
    build: function (params) {
        const vars = (params && params.liveCtx && params.liveCtx.variables) || [];
        return { allItems: vars.map(v => Object.assign({ insert: v.name }, v)) };
    },
};
global.formula_builder.formula.FunctionRegistry = {
    __alumglassRuleFunctions: true,
    register: function () {},
    registerAll: function () {},
    addSnippet: function () {},
};
FL._resetResolvers();

require(path.join(__dirname, "..", "..", "public", "js", "formula_setup.js"));

const AL = global.alumglass;
const resolver = AL && AL.FormulaLinks;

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
    if (a !== e) {
        throw new Error((msg || "không khớp") + "\n        thực tế: " + a + "\n        mong đợi: " + e);
    }
}

function assert(cond, msg) {
    if (!cond) throw new Error(msg || "assert thất bại");
}

// ── Resolver alumglass ──────────────────────────────────────────────────
check("resolver đã đăng ký vào FormulaLinks chung", () => {
    assert(resolver && typeof resolver.buildTarget === "function", "thiếu alumglass.FormulaLinks");
    const t = FL.resolve({
        name: "OH_QLY_PCT",
        source_kind: "cost_bucket",
        source_ref: "OH_QLY_PCT",
    }, {});
    assert(t, "FormulaLinks.resolve phải gọi được resolver alumglass");
    eq(t.doctype, "AL Cost Bucket");
    eq(t.name, "OH_QLY_PCT");
});

check("cost_bucket → AL Cost Bucket (autoname = bucket_code)", () => {
    const t = resolver.buildTarget({ name: "TONG_VL", source_kind: "cost_bucket", source_ref: "TONG_VL" }, {});
    eq(t.doctype, "AL Cost Bucket");
    eq(t.name, "TONG_VL");
});

check("cost_bucket: nhãn là tên nhóm chi phí, không phơi mã bucket/DocType", () => {
    const t = resolver.buildTarget({
        name: "TONG_VL",
        label: "TONG_VL — Tổng vật liệu",
        source_kind: "cost_bucket",
        source_ref: "TONG_VL",
        description: "Cost Bucket (LEAF) · giá trị được tính khi engine chạy",
    }, {});
    eq(t.label, "Tổng vật liệu");
    assert(!t.label.includes("TONG_VL"), "nhãn không chứa mã bucket");
    assert(!t.description.includes("AL Cost Bucket") && !t.description.includes("Cost Bucket"),
        "mô tả không phơi tên DocType");
    // Không có nhãn ⇒ fallback có nghĩa, không lấy mã bucket/tên DocType.
    const noLabel = resolver.buildTarget(
        { name: "TONG_VL", source_kind: "cost_bucket", source_ref: "TONG_VL" }, {});
    eq(noLabel.label, "Nhóm chi phí");
    assert(!noLabel.label.includes("TONG_VL") && !noLabel.label.includes("AL Cost Bucket"),
        "fallback không phơi mã/tên DocType");
});

check("biến thư viện (system/user/row_literal/common_var) → AL Variable Library", () => {
    ["variable_library_system", "variable_library_user", "row_literal", "common_var"].forEach(function (kind) {
        const t = resolver.buildTarget({ name: "OFFSET_DO_NGANG", source_kind: kind, source_ref: "OFFSET_DO_NGANG" }, {});
        assert(t, "kind " + kind + " phải có đích");
        eq(t.doctype, "AL Variable Library");
        eq(t.name, "OFFSET_DO_NGANG");
        assert(!t.label.includes("AL Variable Library") && !t.description.includes("AL Variable Library"),
            "nhãn/mô tả không phơi tên DocType");
    });
    const lib = resolver.buildTarget({
        name: "OFFSET_FIXED",
        label: "OFFSET_FIXED — Độ lệch cố định",
        source_kind: "variable_library_system",
        source_ref: "OFFSET_FIXED",
        description: "Khoảng cách cố định giữa cánh và khung",
    }, {});
    eq(lib.label, "Độ lệch cố định");
    eq(lib.description, "Khoảng cách cố định giữa cánh và khung");
    assert(!lib.label.includes("OFFSET_FIXED"), "nhãn dùng tên biến, không dùng mã");
});

check("formula_global / legacy source_type → Formula Global Variable (bỏ dấu $)", () => {
    const t1 = resolver.buildTarget({ name: "VAT_RATE", source_kind: "formula_global", source_ref: "VAT_RATE" }, {});
    eq(t1.doctype, "Formula Global Variable");
    eq(t1.name, "VAT_RATE");
    const t2 = resolver.buildTarget({ name: "$VAT_RATE", source_type: "formula_global_var" }, {});
    eq(t2.doctype, "Formula Global Variable");
    eq(t2.name, "VAT_RATE");
});

check("variable_set → AL Variable Set (autoname = set_code)", () => {
    const t = resolver.buildTarget({ name: "W_mm", source_kind: "variable_set", source_ref: "SET-CUA" }, {});
    eq(t.doctype, "AL Variable Set");
    eq(t.name, "SET-CUA");
});

check("cost_template_line → mở chứng từ AL Cost Template đang mở; doctype khác ⇒ null", () => {
    const t = resolver.buildTarget(
        { name: "VL", label: "VL — Tổng vật liệu", source_kind: "cost_template_line", source_ref: "VL" },
        { current_doctype: "AL Cost Template", current_docname: "CT-1" });
    eq(t.doctype, "AL Cost Template");
    eq(t.name, "CT-1");
    eq(t.label, "Tổng vật liệu");
    eq(t.description, "Dòng trong mẫu tính giá");
    assert(!t.description.includes("CT-1") && !t.description.includes("AL Cost Template"),
        "mô tả không phơi tên DocType/mã bản ghi");
    eq(resolver.buildTarget(
        { name: "VL", source_kind: "cost_template_line", source_ref: "VL" },
        { current_doctype: "AL BOM", current_docname: "BOM-1" }), null);
});

check("fvb_scope / kind lạ / không có tên ⇒ không link (null)", () => {
    eq(resolver.buildTarget({ name: "TONG_NC", source_kind: "fvb_scope", source_ref: "TONG_NC" }, {}), null);
    eq(resolver.buildTarget({ name: "X", source_kind: "unknown", source_ref: "X" }, {}), null);
    eq(resolver.buildTarget({ name: "", source_kind: "cost_bucket", source_ref: "" }, {}), null);
});

check("doctype_field: field Link có giá trị ⇒ link bản ghi; rỗng / không Link ⇒ null", () => {
    METAS["AL Quotation"] = {
        fields: [
            { fieldname: "customer", fieldtype: "Link", options: "Customer" },
            { fieldname: "title", fieldtype: "Data" },
        ],
    };
    const ctx = { current_doctype: "AL Quotation", current_docname: "QTN-1" };
    const t = resolver.buildTarget(
        { name: "customer", label: "Khách hàng", source_kind: "doctype_field",
          source_ref: "customer", value: "CUST-01" }, ctx);
    eq(t.doctype, "Customer");
    eq(t.name, "CUST-01");
    eq(t.label, "Khách hàng");
    eq(t.description, "Trường dữ liệu của sản phẩm");
    assert(!t.description.includes("customer") && !t.description.includes("Link"),
        "mô tả không phơi fieldname/kỹ thuật thô");
    eq(resolver.buildTarget(
        { name: "customer", source_kind: "doctype_field", source_ref: "customer", value: "" }, ctx), null);
    eq(resolver.buildTarget(
        { name: "title", source_kind: "doctype_field", source_ref: "title", value: "abc" }, ctx), null);
});

check("doctype_field của dòng bảng con: xét meta bảng con", () => {
    METAS["AL BOM"] = {
        fields: [
            { fieldname: "items", fieldtype: "Table", options: "AL Bom Item" },
        ],
    };
    METAS["AL Bom Item"] = {
        fields: [
            { fieldname: "item_rule", fieldtype: "Link", options: "AL Rule" },
        ],
    };
    const t = resolver.buildTarget(
        { name: "item_rule", source_kind: "doctype_field", source_ref: "item_rule", value: "RULE-1" },
        { current_doctype: "AL BOM", child_table: "items", current_docname: "BOM-1" });
    eq(t.doctype, "AL Rule");
    eq(t.name, "RULE-1");
});

// ── Đích: formula_setup patch giữ metadata biến ────────────────────────
check("patch _ContextBuilder giữ source_kind/source_ref/link từ context", () => {
    AL.FormulaContext._cache["AL Cost Template::CT-1::items"] = {
        ts: Date.now(),
        data: {
            variables: [
                {
                    name: "TONG_VL", label: "TONG_VL — Tổng VL", value: 100,
                    type: "Float", source: "local", source_type: "cost_bucket",
                    source_kind: "cost_bucket", source_ref: "TONG_VL",
                    group: "Cost Bucket", value_source: "AL Cost Bucket",
                },
                {
                    name: "TONG_NC", label: "TONG_NC", value: 20,
                    type: "Float", source: "local", source_type: "fvb_scope",
                    source_kind: "fvb_scope", source_ref: "TONG_NC",
                },
            ],
            references: [],
        },
    };
    const CB = global.formula_builder.formula._ContextBuilder;
    // CB.build đã được formula_setup bọc: nó chép context vào liveCtx rồi gọi
    // stub gốc (stub gốc dựng allItems từ liveCtx.variables).
    assert(CB.__alumglassPatched === true, "formula_setup phải vá _ContextBuilder");
    const out = CB.build({
        frm: { doctype: "AL Cost Template", docname: "CT-1", doc: {} },
        childTableField: "items",
        fieldname: "calc_formula",
    });
    const vl = (out && out.allItems || []).find(i => i.name === "TONG_VL");
    assert(vl, "phải có biến TONG_VL trong output");
    eq(vl.source_kind, "cost_bucket");
    eq(vl.source_ref, "TONG_VL");
});

// ── Tích hợp: ví dụ OH_QLY_PCT * (TONG_VL + TONG_NC) ───────────────────
function chipTitle(html, varName) {
    const m = html.match(new RegExp('<span[^>]*data-afb-var="' + varName + '"[^>]*>'));
    assert(m, "không thấy chip " + varName);
    const t = m[0].match(/\stitle="([^"]*)"/);
    return t ? t[1] : "";
}

check("tích hợp: OH_QLY_PCT * (TONG_VL + TONG_NC) — link cost bucket, không link biến không đích, giữ tooltip", () => {
    const ctx = {
        current_doctype: "AL Cost Template",
        current_docname: "CT-1",
        allItems: [
            {
                name: "OH_QLY_PCT", insert: "OH_QLY_PCT",
                label: "OH_QLY_PCT — Chi phí quản lý",
                source_kind: "cost_bucket", source_ref: "OH_QLY_PCT",
                value_source: "Tính tự động khi chạy",
            },
            {
                name: "TONG_VL", insert: "TONG_VL",
                label: "TONG_VL — Tổng vật liệu",
                source_kind: "cost_bucket", source_ref: "TONG_VL",
                value_source: "Tính tự động khi chạy",
            },
            {
                name: "TONG_NC", insert: "TONG_NC",
                label: "TONG_NC — Tổng nhân công",
                source_kind: "fvb_scope", source_ref: "TONG_NC",
                value_source: "Formula Variable Binding",
            },
        ],
    };
    const html = FL.render("OH_QLY_PCT * (TONG_VL + TONG_NC)", { ctx });
    const oh = html.match(/<span[^>]*data-afb-var="OH_QLY_PCT"[^>]*>/)[0];
    const vl = html.match(/<span[^>]*data-afb-var="TONG_VL"[^>]*>/)[0];
    const nc = html.match(/<span[^>]*data-afb-var="TONG_NC"[^>]*>/)[0];
    assert(oh.includes("afb-fl-link") && oh.includes('data-afb-target='), "OH_QLY_PCT phải link AL Cost Bucket");
    assert(vl.includes("afb-fl-link") && vl.includes('data-afb-target='), "TONG_VL phải link AL Cost Bucket");
    assert(!nc.includes("afb-fl-link"), "TONG_NC không có bản ghi đích ⇒ không được là link");
    assert(nc.includes("title="), "TONG_NC vẫn phải giữ tooltip");

    // Tooltip người dùng thấy: nhãn tên nhóm chi phí, không phơi DocType/mã.
    const ohTitle = chipTitle(html, "OH_QLY_PCT");
    const vlTitle = chipTitle(html, "TONG_VL");
    assert(ohTitle.includes("Mở Chi phí quản lý"), "tooltip phải nêu tên nhóm chi phí");
    assert(vlTitle.includes("Mở Tổng vật liệu"), "tooltip phải nêu tên nhóm chi phí");
    assert(!ohTitle.includes("AL Cost Bucket") && !vlTitle.includes("AL Cost Bucket"),
        "tooltip không được phơi tên DocType");
    assert(!ohTitle.includes("Mở OH_QLY_PCT") && !vlTitle.includes("Mở TONG_VL"),
        "tooltip không được phơi mã bucket ở đích mở");

    // Hover có link / không link; nhãn link dùng tên người đọc.
    const hoverVl = FL.hoverLinkContents(ctx.allItems[1], ctx);
    assert(hoverVl.length && hoverVl[0].value.includes("command:formula_builder.openFormulaLink"),
        "hover TONG_VL phải có link command");
    assert(hoverVl[0].value.includes("↗ Mở Tổng vật liệu"), "hover dùng tên nhóm chi phí");
    assert(!hoverVl[0].value.includes("AL Cost Bucket") && !hoverVl[0].value.includes("TONG_VL"),
        "hover không phơi tên DocType/mã bucket");
    eq(FL.hoverLinkContents(ctx.allItems[2], ctx), []);
});

// ── Tương tác mới: con trỏ link + Ctrl/Cmd+click mở tab mới ────────────
check("tích hợp: rê chuột/con trỏ trên token cost bucket là link, token fvb_scope thì không", () => {
    const ctx = {
        current_doctype: "AL Cost Template",
        current_docname: "CT-1",
        allItems: [
            {
                name: "TONG_VL", insert: "TONG_VL",
                label: "TONG_VL — Tổng vật liệu",
                source_kind: "cost_bucket", source_ref: "TONG_VL",
            },
            {
                name: "TONG_NC", insert: "TONG_NC",
                label: "TONG_NC — Tổng nhân công",
                source_kind: "fvb_scope", source_ref: "TONG_NC",
            },
        ],
    };
    const line = "TONG_VL + TONG_NC";
    const model = { getLineContent: () => line };
    const hitLink = FL.resolveAtPosition(model, { lineNumber: 1, column: 3 }, ctx);
    eq(hitLink.token, "TONG_VL");
    eq(hitLink.target.doctype, "AL Cost Bucket");
    eq(hitLink.target.name, "TONG_VL");
    const hitNo = FL.resolveAtPosition(model,
        { lineNumber: 1, column: line.indexOf("TONG_NC") + 2 }, ctx);
    eq(hitNo.token, "TONG_NC");
    eq(hitNo.target, null);
});

check("tích hợp: Ctrl/Cmd+click token cost bucket mở tab mới, không đổi route", () => {
    const routes = [];
    const opened = [];
    const oldSetRoute = global.frappe.set_route;
    const oldOpen = global.open;
    global.frappe.set_route = function () { routes.push(Array.prototype.slice.call(arguments)); };
    global.open = function () { opened.push(Array.prototype.slice.call(arguments)); return {}; };
    const ctx = {
        current_doctype: "AL Cost Template",
        current_docname: "CT-1",
        allItems: [{
            name: "TONG_VL", insert: "TONG_VL",
            label: "TONG_VL — Tổng vật liệu",
            source_kind: "cost_bucket", source_ref: "TONG_VL",
        }],
    };
    let downHandler = null;
    const editor = {
        getModel: () => ({ getLineContent: () => "TONG_VL + 1" }),
        onMouseDown: (fn) => { downHandler = fn; return { dispose() {} }; },
        onMouseMove: () => ({ dispose() {} }),
        onMouseLeave: () => ({ dispose() {} }),
        getDomNode: () => null,
    };
    const handle = FL.attachEditor(editor, () => ctx);
    downHandler({
        event: { ctrlKey: true, metaKey: false, preventDefault() {}, stopPropagation() {} },
        target: { position: { lineNumber: 1, column: 3 } },
    });
    eq(routes, [], "không được điều hướng trang hiện tại");
    eq(opened, [["/app/al-cost-bucket/TONG_VL", "_blank", "noopener"]]);
    handle.dispose();
    global.frappe.set_route = oldSetRoute;
    global.open = oldOpen;
});

check("menu chuột phải trong editor có thêm Cắt/Sao chép/Dán/Chọn tất cả", () => {
    const target = { doctype: "AL Cost Bucket", name: "TONG_VL", label: "Tổng vật liệu" };
    const editor = {
        getSelection: () => ({ isEmpty: () => false }),
        getValue: () => "TONG_VL + 1",
        getAction: () => ({ run: () => true }),
    };
    const items = FL.buildContextMenuItems(target, { editor, inEditor: true });
    eq(items.map(i => i.id), [
        "open-new-tab", "copy-link", "cut", "copy", "paste", "select-all",
    ]);
    // Ngoài editor (tooltip/chip) giữ menu cũ 2 mục.
    eq(FL.buildContextMenuItems(target).map(i => i.id), ["open-new-tab", "copy-link"]);
});

if (failed.length) {
    console.log("\n" + failed.length + " FAIL / " + (passed + failed.length) + " test");
    process.exit(1);
}
console.log("\n" + passed + " PASS");
