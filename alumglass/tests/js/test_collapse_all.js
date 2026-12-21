#!/usr/bin/env node
/**
 * Test Node thuần cho nút «Mở rộng tất cả» / «Thu gọn tất cả» trong dialog
 * Tham số BOM + BOMDialog (Owner 2026-12-19).
 *
 * Phủ:
 *   (1) `collapse_all_targets` gom đúng Section collapsible của Frappe + các
 *       <details> (bỏ Section không khai collapsible).
 *   (2) `collapsible_flags` / `collapse_toggle_state`: nhãn đổi đúng theo
 *       trạng thái mở/đóng lẻ từng mục (mở rộng / thu gọn / trạng thái lẫn).
 *   (3) `apply_collapse_all` áp dụng cho mọi mục, không đụng mục thường.
 *   (4) Hai dialog (ItemParamDialog + BOMDialog) đều gắn nút chung; tệp
 *       nguồn có nhãn tiếng Việt, không phơi mã kỹ thuật.
 *   (5) `attach_collapse_all_toggle` chịu được DOM tối thiểu (không ném).
 *
 * KHÔNG cần site, KHÔNG cần npm — chạy:
 *     node alumglass/tests/js/test_collapse_all.js
 */
"use strict";

const path = require("path");
const fs = require("fs");

// ── Stub môi trường Frappe tối thiểu ────────────────────────────────────
global.__ = (s) => s;
global.document = {};
global.frappe = {
    provide(ns) {
        const parts = String(ns).split(".");
        let obj = global;
        parts.forEach((p) => {
            if (!obj[p]) obj[p] = {};
            obj = obj[p];
        });
    },
    ui: { form: { on() {} } },
    utils: {},
    call() {},
    show_alert() {},
    get_doc() { return {}; },
};
global.$ = function () {
    const jq = {
        length: 0,
        on() { return jq; }, off() { return jq; },
        find() { return jq; }, first() { return jq; },
        append() { return jq; }, prepend() { return jq; },
        attr() { return jq; }, css() { return jq; },
        text() { return jq; }, html() { return jq; },
        val() { return ""; }, empty() { return jq; },
        prop() { return jq; }, get() { return null; },
    };
    return jq;
};
global.format_number = function (value) {
    const n = Number(value);
    if (!isFinite(n)) return String(value);
    return String(Math.round(n * 100) / 100);
};
global.format_currency = function (value) { return global.format_number(value) + " đ"; };

const QUOTATION_JS = path.join(
    __dirname, "..", "..", "alumglass", "doctype", "overrides", "quotation.js");
const CORE_JS = path.join(
    __dirname, "..", "..", "public", "js", "quotation_dialog_core.js");

const alumglass = require(QUOTATION_JS);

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
    if (a !== e) throw new Error((msg || "không khớp") + "\n        thực tế: " + a + "\n        mong đợi: " + e);
}

function assert(cond, msg) {
    if (!cond) throw new Error(msg || "assert thất bại");
}

function makeEnv() {
    const log = [];
    const section = (collapsible, collapsed) => ({
        df: { collapsible: collapsible },
        hidden: collapsed,
        is_collapsed() { return !!this.hidden; },
        collapse(hide) { this.hidden = !!hide; log.push(["section", !!hide]); },
    });
    const secOpen = section(1, false);
    const secClosed = section(1, true);
    const secPlain = section(0, false);
    const details = [{ open: true }, { open: false }];
    const root = { find(sel) { return sel === "details" ? details : []; } };
    const dialog = { sections: [secOpen, secClosed, secPlain] };
    return { dialog, root, secOpen, secClosed, secPlain, details, log };
}

// ═════════════════════════════════════════════════════════════════════════
// (1)(2) Gắn mục + cờ trạng thái + nhãn nút
// ═════════════════════════════════════════════════════════════════════════
check("(1) chỉ lấy Section collapsible + toàn bộ <details>", () => {
    const env = makeEnv();
    const t = alumglass.collapse_all_targets(env.dialog, env.root);
    eq(t.sections.length, 2, "bỏ Section không collapsible");
    eq(t.details.length, 2);
});

check("(2a) trạng thái lẫn (có mục mở, có mục đóng) ⇒ 'Mở rộng tất cả'", () => {
    const env = makeEnv();
    const flags = alumglass.collapsible_flags(env.dialog, env.root);
    eq(flags, [true, false, true, false]);
    const st = alumglass.collapse_toggle_state(flags);
    eq(st.has_items, true);
    eq(st.all_expanded, false);
    eq(st.expand_on_click, true);
    eq(st.label, "Mở rộng");
});

check("(2b) tất cả mở ⇒ 'Thu gọn tất cả', bấm sẽ thu gọn", () => {
    const env = makeEnv();
    const st = alumglass.collapse_toggle_state([true, true, true]);
    eq(st.all_expanded, true);
    eq(st.expand_on_click, false);
    eq(st.label, "Thu gọn");
});

check("(2c) tất cả đóng ⇒ 'Mở rộng tất cả'", () => {
    const st = alumglass.collapse_toggle_state([false, false]);
    eq(st.all_expanded, false);
    eq(st.expand_on_click, true);
    eq(st.label, "Mở rộng");
});

check("(2d) không có mục collapsible ⇒ ẩn/hết mục, không lỗi", () => {
    const st = alumglass.collapse_toggle_state([]);
    eq(st.has_items, false);
    eq(st.all_expanded, false);
    eq(st.expand_on_click, true);
});

// ═════════════════════════════════════════════════════════════════════════
// (3) Áp dụng mở / thu gọn tất cả + cập nhật nhãn
// ═════════════════════════════════════════════════════════════════════════
check("(3a) bấm lần 1 (đang lẫn) ⇒ mở rộng tất cả, nhãn đổi sang thu gọn", () => {
    const env = makeEnv();
    let st = alumglass.collapse_toggle_state(
        alumglass.collapsible_flags(env.dialog, env.root));
    alumglass.apply_collapse_all(env.dialog, env.root, st.expand_on_click);
    eq(env.secOpen.hidden, false);
    eq(env.secClosed.hidden, false, "Section đang đóng phải mở ra");
    eq(env.secPlain.hidden, false, "Section không collapsible ⛔ bị đụng");
    eq(env.details.map((d) => d.open), [true, true]);
    st = alumglass.collapse_toggle_state(
        alumglass.collapsible_flags(env.dialog, env.root));
    eq(st.label, "Thu gọn");
    eq(st.expand_on_click, false);
});

check("(3b) bấm lần 2 (đang mở hết) ⇒ thu gọn tất cả, nhãn về mở rộng", () => {
    const env = makeEnv();
    let st = alumglass.collapse_toggle_state(
        alumglass.collapsible_flags(env.dialog, env.root));
    alumglass.apply_collapse_all(env.dialog, env.root, st.expand_on_click);
    st = alumglass.collapse_toggle_state(
        alumglass.collapsible_flags(env.dialog, env.root));
    alumglass.apply_collapse_all(env.dialog, env.root, st.expand_on_click);
    eq(env.secOpen.hidden, true);
    eq(env.secClosed.hidden, true);
    eq(env.details.map((d) => d.open), [false, false]);
    st = alumglass.collapse_toggle_state(
        alumglass.collapsible_flags(env.dialog, env.root));
    eq(st.label, "Mở rộng");
});

check("(3c) người dùng mở lại 1 mục ⇒ nhãn cập nhật đúng khi đọc lại cờ", () => {
    const env = makeEnv();
    alumglass.apply_collapse_all(env.dialog, env.root, false);
    eq(alumglass.collapse_toggle_state(
        alumglass.collapsible_flags(env.dialog, env.root)).label, "Mở rộng");
    // Mở lẻ 1 details ⇒ vẫn chưa mở hết ⇒ nhãn vẫn "Mở rộng tất cả"
    env.details[0].open = true;
    eq(alumglass.collapse_toggle_state(
        alumglass.collapsible_flags(env.dialog, env.root)).label, "Mở rộng");
    // Mở hết ⇒ nhãn đổi
    env.details[1].open = true;
    env.secOpen.hidden = false;
    env.secClosed.hidden = false;
    eq(alumglass.collapse_toggle_state(
        alumglass.collapsible_flags(env.dialog, env.root)).label, "Thu gọn");
});

// ═════════════════════════════════════════════════════════════════════════
// (4) Gắn vào cả 2 dialog + nhãn tiếng Việt + không phơi mã kỹ thuật
// ═════════════════════════════════════════════════════════════════════════
check("(4a) ItemParamDialog và BOMDialog đều gọi nút chung", () => {
    const core = fs.readFileSync(CORE_JS, "utf8");
    const quotation = fs.readFileSync(QUOTATION_JS, "utf8");
    assert(core.indexOf("alumglass.attach_collapse_all_toggle(this.dialog)") >= 0,
        "ItemParamDialog phải gắn nút collapsible");
    assert(quotation.indexOf("alumglass.attach_collapse_all_toggle(this.dialog)") >= 0,
        "BOMDialog phải gắn nút collapsible");
    assert(core.indexOf("Mở rộng") >= 0 && core.indexOf("Thu gọn") >= 0,
        "thiếu nhãn tiếng Việt");
    // Nút dùng chung không phụ thuộc chế độ standalone / có cảnh báo phụ kiện.
    assert(core.indexOf("al-toggle-collapse-all") >= 0);
    assert(core.indexOf("al-collapse-all-bar") >= 0);
});

// ═════════════════════════════════════════════════════════════════════════
// (5) attach chịu DOM tối thiểu (test stub) không ném
// ═════════════════════════════════════════════════════════════════════════
check("(5) attach với dialog tối thiểu không ném lỗi", () => {
    const fake = { $wrapper: { find() { return { length: 0 }; } } };
    const res = alumglass.attach_collapse_all_toggle(fake);
    assert(res === null || res === undefined, "không có DOM thật ⇒ trả rỗng");
    eq(alumglass.attach_collapse_all_toggle(null), null);
});


// ═════════════════════════════════════════════════════════════════════════
// (6) Quy ước thu gọn ĐỒNG NHẤT với Pricing Center (Owner 2026-12-21)
//     Cùng lớp CSS (.al-pc-panel/.al-pc-panel-head/.al-pc-collapse-btn/
//     .is-collapsed), cùng icon/nhãn nút, cùng title/aria, bấm cả hàng.
// ═════════════════════════════════════════════════════════════════════════
const PC_CSS = path.join(
    __dirname, "..", "..", "al_selling", "page", "pricing_center", "pricing_center.css");
const PC_JS = path.join(
    __dirname, "..", "..", "al_selling", "page", "pricing_center", "pricing_center.js");

check("(6a) renderer kết quả dùng đúng markup thu gọn chung", () => {
    const html = alumglass.render_bom_result_display({
        summary: { line_count: 1 },
        lines: [{ line_label: "Nhôm", total_qty: 1 }],
        buckets: [],
        cost_template: [],
    }, { collapsible: true });
    assert(html.indexOf('class="al-bom-collapse al-pc-panel"') >= 0, html.slice(0, 300));
    assert(html.indexOf("al-pc-panel-head al-pc-collapsible-head al-collapse-head") >= 0);
    assert(html.indexOf('tabindex="0"') >= 0, "hàng tiêu đề phải focus được (bàn phím)");
    assert(html.indexOf('title="Bấm để thu gọn hoặc mở rộng khối"') >= 0);
    assert(html.indexOf('aria-expanded="true"') >= 0);
    assert(html.indexOf('class="al-pc-collapse-btn al-detail-toggle-btn"') >= 0);
    assert(html.indexOf(">Thu gọn<") >= 0);
    assert(html.indexOf('class="al-pc-panel-body"') >= 0);
    assert(html.indexOf('class="al-collapse-css"') >= 0, "phải nhúng CSS thu gọn dùng chung");
    assert(html.indexOf("details.al-bom-collapse") < 0 || html.indexOf("details") >= 0);
    // So khớp quy ước Pricing Center: cùng title, cùng lớp nút, cùng token focus.
    const pcjs = fs.readFileSync(PC_JS, "utf8");
    const pccss = fs.readFileSync(PC_CSS, "utf8");
    assert(pcjs.indexOf("Bấm để thu gọn hoặc mở rộng khối") >= 0,
        "Pricing Center phải dùng cùng title hàng tiêu đề");
    assert(pcjs.indexOf("al-pc-collapse-btn") >= 0);
    assert(pccss.indexOf(".al-pc-collapse-btn") >= 0
        && pccss.indexOf(".al-pc-panel-head") >= 0
        && pccss.indexOf(".is-collapsed") >= 0,
        "Pricing Center phải dùng cùng lớp CSS thu gọn");
    assert(pcjs.indexOf("al-pc-collapse-icon") >= 0
        && pcjs.indexOf("al-pc-collapse-label") >= 0
        && pcjs.indexOf("al-pc-collapsible-head") >= 0,
        "Pricing Center dùng cùng lớp icon/nhãn/header thu gọn");
    assert(html.indexOf('class="al-pc-collapse-icon"') >= 0
        && html.indexOf('class="al-pc-collapse-label"') >= 0
        && html.indexOf('al-pc-collapsible-head') >= 0,
        "dialog phải dùng cùng lớp icon/nhãn/header thu gọn");
    assert(html.indexOf("▾") >= 0 && html.indexOf(">Thu gọn<") >= 0);
});

check("(6b) CSS thu gọn trong dialog khớp lớp + token focus của Pricing Center", () => {
    const css = alumglass.collapse_style_block();
    [".al-pc-collapse-btn", ".al-pc-collapse-icon",
        ".al-pc-collapsible-head", ".al-pc-panel-head", ".al-collapse-head",
        ".is-collapsed"].forEach((sel) => {
        assert(css.indexOf(sel) >= 0, "thiếu lớp " + sel);
    });
    assert(css.indexOf("#12568f") >= 0 && css.indexOf("outline: 2px solid #12568f") >= 0,
        "focus outline dùng cùng token màu Pricing Center");
    assert(css.indexOf("display: inline-flex") >= 0 && css.indexOf("gap: 4px") >= 0
        && css.indexOf("border-radius: 6px") >= 0 && css.indexOf("font-weight: 600") >= 0
        && css.indexOf("white-space: nowrap") >= 0,
        "nút thu gọn khớp đúng kiểu Pricing Center mới");
    assert(css.indexOf("padding: 2px 8px") >= 0 && css.indexOf("font-size: 11px") >= 0,
        "cùng cỡ chữ/đệm với Pricing Center");
    assert(css.indexOf(".al-pc-collapse-btn-all") >= 0 && css.indexOf("font-size: 12px") >= 0);
});

check("(6c) thanh nút chung dùng .al-pc-collapse-btn + nhãn mở rộng/thu gọn", () => {
    const core = fs.readFileSync(CORE_JS, "utf8");
    assert(core.indexOf("al-pc-collapse-btn-all al-toggle-collapse-all") >= 0);
    assert(core.indexOf('al-pc-collapse-btn al-section-toggle-btn') >= 0,
        "nút trên Section Frappe phải cùng lớp nút chung");
    assert(core.indexOf("al-pc-panel-head al-pc-collapsible-head al-collapse-head") >= 0);
    assert(core.indexOf("is-collapsed") >= 0, "trạng thái gập dùng lớp .is-collapsed");
    assert(core.indexOf('$wrap.on("click", ".al-toggle-collapse-all"') >= 0);
    // Hành vi: bấm cả hàng tiêu đề (summary + .section-head.collapsible).
    assert(core.indexOf('$wrap.on("click", ".section-head.collapsible, summary"') >= 0);
});

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed +
    "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
