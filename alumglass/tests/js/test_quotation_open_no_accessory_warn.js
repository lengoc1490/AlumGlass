#!/usr/bin/env node
/**
 * Test Node thuần cho yêu cầu Owner 2026-12-15e + 2026-12-21:
 *   · 2026-12-15e: MỞ dialog Tham số BOM KHÔNG được cảnh báo thiếu lựa chọn
 *     phụ kiện (chỉ hiện khi người dùng chủ động bấm tính/áp dụng).
 *   · 2026-12-21: TRƯỚC KHI người dùng bấm nút tính toán/áp dụng, dialog
 *     KHÔNG hiển thị cảnh báo thiếu biến / chưa chọn kính / mã kính sai /
 *     thiếu lựa chọn phụ kiện — giữ trạng thái trung tính (không đỏ/vàng,
 *     không banner lỗi, không popup). Chỉ sau khi bấm «Preview tính giá» /
 *     «Áp dụng vào dòng» mới hiện đầy đủ cảnh báo — kể cả lỗi cấu hình bộ
 *     phụ kiện và lỗi hệ thống/API đã lưu hoặc tự preview.
 *
 * Phủ:
 *   (1) `_missing_accessory_selections` nhận đúng biến phụ kiện bắt buộc
 *       đang trống (bỏ biến không bắt buộc / không phải phụ kiện / hệ thống).
 *   (2) Auto-preview (`_run_preview(false)`) khi thiếu lựa chọn ⇒ KHÔNG gọi
 *       API preview_bom, KHÔNG ghi dòng, KHÔNG msgprint/banner đỏ; panel giữ
 *       trạng thái trung tính, ⛔ dội lời nhắc thiếu lựa chọn. Chọn đủ ⇒ chạy
 *       bình thường.
 *   (3) «Áp dụng vào dòng» (thường + standalone, kể cả kết quả cũ wasStale)
 *       khi còn thiếu ⇒ chặn kèm toast cam, không ghi dòng, không đóng dialog.
 *   (4) «Preview tính giá» (manual=true) khi còn thiếu ⇒ VẪN gọi API và hiện
 *       cảnh báo đỏ (banner + popup).
 *   (5) `_render_preview_panel` với Failed (mọi loại lỗi): chưa bấm tính ⇒
 *       trung tính; sau khi bật cờ ⇒ lời nhắc/khung đỏ như cũ. Trạng thái
 *       Failed/câu lỗi trên dòng giữ nguyên.
 *   (6) `_render_display_model` / `_render_result_json` mở dialog (force=false,
 *       chưa bấm tính) ⇒ ẩn TOÀN BỘ lỗi khỏi banner/msgprint; sau khi bật cờ
 *       hoặc force=true mới cảnh báo đầy đủ.
 *
 * KHÔNG cần site, KHÔNG cần npm — chạy:
 *     node alumglass/tests/js/test_quotation_open_no_accessory_warn.js
 */
"use strict";

const path = require("path");

global.__ = function (s, args) {
    let out = String(s);
    if (args && args.length !== undefined) {
        out = out.replace(/\{(\d+)\}/g, (m, i) => (
            args[Number(i)] === undefined ? m : String(args[Number(i)])));
    }
    return out;
};
global.document = {};

const ALERTS = [];
const MSGPRINT = [];
let CALL_HANDLER = null;
const CALLS = [];
const DIALOG_INSTANCES = [];

function fakeWrapper() {
    const jq = {
        length: 1,
        _html: "",
        html(v) {
            if (v === undefined) return this._html;
            this._html = String(v);
            return this;
        },
        on() { return jq; }, off() { return jq; },
        find() { return makeEmptyJq(); }, first() { return jq; },
        append() { return jq; }, prepend() { return jq; },
        attr() { return ""; }, css() { return jq; },
        text() { return jq; }, val() { return ""; }, empty() { return jq; },
    };
    return jq;
}

function makeEmptyJq() {
    const jq = {
        length: 0,
        on() { return jq; }, off() { return jq; },
        find() { return jq; }, first() { return jq; },
        append() { return jq; }, prepend() { return jq; },
        attr() { return ""; }, css() { return jq; },
        text() { return jq; }, html() { return jq; },
        val() { return ""; }, empty() { return jq; },
    };
    return jq;
}

global.frappe = {
    provide(ns) {
        const parts = String(ns).split(".");
        let obj = global;
        parts.forEach((p) => {
            if (!obj[p]) obj[p] = {};
            obj = obj[p];
        });
    },
    ui: {
        form: {
            on() {},
            make_control() {
                return {
                    $input: { on() { return this; }, off() { return this; } },
                    make_input() {},
                    refresh() {},
                    set_value() {},
                    get_value() { return ""; },
                };
            },
        },
        Dialog: function (opts) {
            this.opts = opts || {};
            this.values = {};
            this.hidden = 0;
            this.shown = 0;
            this.primary_disabled = false;
            this.fields_dict = {};
            (this.opts.fields || []).forEach((f) => {
                this.fields_dict[f.fieldname] = { $wrapper: fakeWrapper() };
            });
            this.$wrapper = fakeWrapper();
            DIALOG_INSTANCES.push(this);
        },
    },
    utils: {
        escape_html(s) {
            return String(s === undefined || s === null ? "" : s)
                .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        },
    },
    db: { get_value() {}, set_value() {} },
    show_alert(payload) { ALERTS.push(payload); },
    msgprint(payload) { MSGPRINT.push(payload); },
    call(opts) {
        CALLS.push(opts);
        if (CALL_HANDLER) return CALL_HANDLER(opts);
        return undefined;
    },
    get_doc() { return {}; },
    realtime: { on() {}, off() {} },
};
global.frappe.ui.Dialog.prototype.show = function () { this.shown += 1; };
global.frappe.ui.Dialog.prototype.hide = function () { this.hidden += 1; };
global.frappe.ui.Dialog.prototype.set_value = function (f, v) { this.values[f] = v; };
global.frappe.ui.Dialog.prototype.disable_primary_action = function () { this.primary_disabled = true; };
global.frappe.ui.Dialog.prototype.enable_primary_action = function () { this.primary_disabled = false; };
global.frappe.ui.Dialog.prototype.add_custom_action = function () {};
global.frappe.ui.Dialog.prototype.set_primary_action = function () {};

global.$ = function () {
    const jq = {
        length: 0,
        on() { return jq; }, off() { return jq; },
        find() { return jq; }, first() { return jq; },
        append() { return jq; }, prepend() { return jq; },
        attr() { return ""; }, css() { return jq; },
        text() { return jq; }, html() { return jq; },
        val() { return ""; }, empty() { return jq; },
    };
    return jq;
};
global.format_number = function (value) {
    const n = Number(value);
    if (!isFinite(n)) return String(value);
    const rounded = Math.round(n * 100) / 100;
    const parts = String(rounded).split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return parts.join(".");
};
global.format_currency = function (value) {
    return global.format_number(value) + " đ";
};

const quotation = require(path.join(
    __dirname, "..", "..", "alumglass", "doctype", "overrides", "quotation.js"));
const alumglass = quotation;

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

const asyncChecks = [];
function checkAsync(name, fn) { asyncChecks.push({ name: name, fn: fn }); }
function flush() { return new Promise((resolve) => setTimeout(resolve, 0)); }

function eq(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) {
        throw new Error((msg || "không khớp")
            + "\n        thực tế: " + a + "\n        mong đợi: " + e);
    }
}

function assert(cond, msg) {
    if (!cond) throw new Error(msg || "assert thất bại");
}

// ── Giả lập dialog/container/control ──────────────────────────────────────
const ACCESSORY_VARS = [
    { var_name: "loai_khoa", var_label: "Loại khóa", var_type: "Select",
        group_label: "Phụ kiện", zone: "accessory",
        is_required: 1, select_options: "Khóa đơn điểm\nKhóa đa điểm" },
    { var_name: "loai_ban_le", var_label: "Loại bản lề", var_type: "Select",
        group_label: "Phụ kiện", zone: "accessory",
        is_required: 1, select_options: "Bản lề Cối\nBản lề 3D" },
    { var_name: "loai_tay_nam", var_label: "Loại tay nắm", var_type: "Select",
        group_label: "Phụ kiện", zone: "accessory",
        is_required: 1, select_options: "Tay nắm cửa đi\nTay nắm chữ D" },
];

function makeContainer() {
    return {
        length: 1,
        _html: "",
        html(v) {
            if (v === undefined) return this._html;
            this._html = String(v);
            return this;
        },
        prepend(v) { this._html = String(v) + this._html; return this; },
        find() { return { length: 0 }; },
        on() { return this; }, off() { return this; }, empty() { return this; },
    };
}

function makeCtrl(value) {
    return { get_value: () => value };
}

function makeAccessoryDialog(opts) {
    opts = opts || {};
    const D = quotation.quotation.ItemParamDialog.prototype;
    const dlg = Object.create(D);
    const container = opts.container || makeContainer();
    dlg.standalone = !!opts.standalone;
    dlg.frm = opts.frm || { doc: { name: "QTN-1", items: [] }, dirty() {}, refresh_field() {} };
    dlg.child_doc = opts.child_doc || {
        name: "new-open-no-warn-1", doctype: "Quotation Item", idx: 1,
        al_bom: "BOM-1", al_calc_status: "Success",
    };
    dlg.hidden = 0;
    dlg.dialog = opts.dialog || {
        hide() { dlg.hidden += 1; },
        fields_dict: { extra_vars: { df: { data: [] } } },
        get_primary_btn() { return { length: 0 }; },
    };
    dlg._dialog_open = opts.dialog_open === undefined ? true : opts.dialog_open;
    dlg._current_vars = opts.vars || ACCESSORY_VARS;
    dlg._var_meta = opts.var_meta || {};
    const values = opts.values || {};
    const controlVars = opts.vars || ACCESSORY_VARS;
    dlg._var_controls = opts.controls || controlVars.map((v) => ({
        var_name: v.var_name,
        ctrl: makeCtrl(values[v.var_name] === undefined ? "" : values[v.var_name]),
    }));
    dlg._glass_controls = [];
    dlg._color_controls = [];
    dlg._calc_attempted = false;
    dlg._preview_seq = 0;
    dlg._preview_waiters = [];
    dlg._preview_inflight = false;
    dlg._last_result = null;
    dlg._primary_waiting = false;
    dlg._bom_for_apply = () => "BOM-1";
    dlg._dialog_field_value = opts.dialog_field_value
        || ((f) => (f === "al_bom" ? "BOM-1" : ""));
    dlg._preview_container = () => container;
    dlg.$container = container;
    dlg._save_calls = 0;
    dlg._save = opts.save || (() => {
        dlg._save_calls += 1;
        return { vars_json: "{}", row_name: dlg.child_doc.name, is_new: true };
    });
    return dlg;
}

function withCallSpy(handler) {
    const old = global.frappe.call;
    const calls = [];
    global.frappe.call = (opts) => {
        calls.push(opts);
        if (handler) return handler(opts);
        return undefined;
    };
    return { calls: calls, restore() { global.frappe.call = old; } };
}

function withAlertSpy() {
    const old = global.frappe.show_alert;
    const list = [];
    global.frappe.show_alert = (payload) => { list.push(payload); };
    return {
        alerts: list,
        restore() { global.frappe.show_alert = old; },
    };
}

function withMsgprintSpy() {
    const old = global.frappe.msgprint;
    const list = [];
    global.frappe.msgprint = (payload) => { list.push(payload); };
    return {
        msgs: list,
        restore() { global.frappe.msgprint = old; },
    };
}

const RESULT_MISSING = {
    buckets: {},
    cost_template: { GIA_BAN: 0, GIA_VAT: 0 },
    lines: [{ slug: "pk", line_total: 0 }],
    errors: {
        bom_items: {
            "phu_kien_thieu_lua_chon:ACC-CDMQ-2C-DRAHO":
                "Bộ phụ kiện «Bộ PK Cửa đi 2 cánh — Draho (theo lựa chọn)» cần chọn «Loại khóa» (và «Loại bản lề») ở mục «Tham số phụ kiện» trước khi tính giá.",
        },
    },
};

const RESULT_CONFIG = {
    buckets: {},
    cost_template: { GIA_BAN: 0, GIA_VAT: 0 },
    lines: [{ slug: "pk", line_total: 0 }],
    errors: {
        bom_items: {
            "phu_kien_nhom_khong_ton_tai:ACC-X:loai_khoa":
                "Bộ phụ kiện «X»: biến ở ô «Nhóm lựa chọn» của dòng «Khóa» không còn trong Thư viện biến — mở bộ phụ kiện chọn lại biến.",
        },
    },
};

// ═════════════════════════════════════════════════════════════════════════
// (1) Helper nhận diện biến phụ kiện bắt buộc đang trống
// ═════════════════════════════════════════════════════════════════════════
check("(1a) thiếu cả 3 biến phụ kiện bắt buộc ⇒ trả đúng 3 biến", () => {
    const dlg = makeAccessoryDialog({ values: {} });
    const missing = dlg._missing_accessory_selections();
    eq(missing.map((v) => v.var_name), ["loai_khoa", "loai_ban_le", "loai_tay_nam"]);
});

check("(1b) chọn 1 biến ⇒ chỉ còn 2 biến thiếu; đủ cả 3 ⇒ rỗng", () => {
    const dlg1 = makeAccessoryDialog({ values: { loai_khoa: "Khóa đơn điểm" } });
    eq(dlg1._missing_accessory_selections().map((v) => v.var_name),
        ["loai_ban_le", "loai_tay_nam"]);
    const dlg2 = makeAccessoryDialog({ values: {
        loai_khoa: "Khóa đơn điểm",
        loai_ban_le: "Bản lề Cối",
        loai_tay_nam: "Tay nắm cửa đi",
    } });
    eq(dlg2._missing_accessory_selections(), []);
});

check("(1c) bỏ qua biến không bắt buộc / không phải phụ kiện / biến hệ thống", () => {
    const vars = [
        { var_name: "loai_khoa", var_label: "Loại khóa", is_required: 1, zone: "accessory" },
        { var_name: "ghi_chu_pk", var_label: "Ghi chú phụ kiện", is_required: 0, zone: "accessory" },
        { var_name: "chieu_cao", var_label: "Chiều cao", is_required: 1, zone: "size" },
        { var_name: "he_thong", var_label: "Hệ thống", is_required: 1, zone: "accessory", is_system: 1 },
    ];
    const dlg = makeAccessoryDialog({
        vars: vars,
        controls: vars.map((v) => ({ var_name: v.var_name, ctrl: makeCtrl("") })),
    });
    eq(dlg._missing_accessory_selections().map((v) => v.var_name), ["loai_khoa"]);
});

check("(1d) `_current_vars` rỗng ⇒ không xác định (rỗng), ⛔ chặn oan", () => {
    const dlg = makeAccessoryDialog({ vars: [], values: {} });
    eq(dlg._missing_accessory_selections(), []);
});

check("(1e) phân loại vùng CHỈ theo metadata: thiếu metadata ⇒ trung tính, ⛔ đoán theo tên/nhãn", () => {
    const withMeta = [
        { var_name: "loai_khoa", var_label: "Loại khóa", is_required: 1, zone: "accessory" },
        { var_name: "loai_ban_le", var_label: "Loại bản lề", is_required: 1, zone: "accessory" },
        { var_name: "loai_tay_nam", var_label: "Loại tay nắm", is_required: 1, zone: "accessory" },
    ];
    withMeta.forEach((v) => {
        eq(alumglass.quotation.classify_variable_zone(v, {}), "accessory",
            "zone metadata của " + v.var_label + " phải là vùng phụ kiện");
    });
    const dlg = makeAccessoryDialog({ vars: withMeta, values: {}, var_meta: {} });
    eq(dlg._missing_accessory_selections().map((v) => v.var_name),
        ["loai_khoa", "loai_ban_le", "loai_tay_nam"]);
    // Thiếu metadata ⇒ vùng trung tính "input", ⛔ đoán theo tên biến/nhãn.
    const bare = [
        { var_name: "loai_khoa", var_label: "Loại khóa", is_required: 1 },
    ];
    eq(alumglass.quotation.classify_variable_zone(bare[0], {}), "input");
    const dlgBare = makeAccessoryDialog({ vars: bare, values: {}, var_meta: {} });
    eq(dlgBare._missing_accessory_selections(), [],
        "thiếu metadata ⇒ ⛔ chặn oan như biến phụ kiện");
});

check("(1f) `_on_version_change` lúc mở vẫn đi qua guard hoãn auto-preview", () => {
    const vars = [
        { var_name: "loai_khoa", var_label: "Loại khóa", is_required: 1, zone: "accessory" },
        { var_name: "loai_ban_le", var_label: "Loại bản lề", is_required: 1, zone: "accessory" },
    ];
    const dlg = makeAccessoryDialog({
        vars: vars,
        values: {},
        var_meta: {},
        dialog_field_value: (f) => (f === "al_bom" ? "BOM-1"
            : (f === "al_bom_version" ? "V1" : "")),
    });
    dlg._dialog_ready = true;
    dlg._version_default = "V1";
    const call = withCallSpy();
    const alerts = withAlertSpy();
    const msgs = withMsgprintSpy();
    const realSet = global.setTimeout;
    const realClear = global.clearTimeout;
    let timers = [];
    global.setTimeout = (fn) => { timers.push(fn); return timers.length; };
    global.clearTimeout = () => {};
    try {
        dlg._on_version_change();
        let guard = 0;
        while (timers.length && guard++ < 10) {
            const fn = timers.shift();
            fn();
        }
    } finally {
        global.setTimeout = realSet;
        global.clearTimeout = realClear;
        call.restore(); alerts.restore(); msgs.restore();
    }
    eq(call.calls.length, 0, "⛔ gọi preview_bom khi mở do onchange version");
    eq(dlg._save_calls, 0, "⛔ ghi dòng");
    eq(alerts.alerts.length, 0, "⛔ toast/cảnh báo");
    eq(msgs.msgs.length, 0, "⛔ popup");
    eq(dlg._calc_attempted, false, "cờ tính phải còn TẮT — người dùng chưa bấm tính");
    assert(dlg.$container._html.indexOf("al-missing-accessory-hint") < 0,
        "chưa bấm tính ⇒ ⛔ nhắc thiếu lựa chọn: " + dlg.$container._html);
    assert(dlg.$container._html.indexOf("Nhấn nút «Preview tính giá»") >= 0,
        "panel giữ trạng thái trung tính: " + dlg.$container._html);
});

// ═════════════════════════════════════════════════════════════════════════
// (2) Auto-preview (manual=false) khi thiếu lựa chọn
// ═════════════════════════════════════════════════════════════════════════
check("(2a) thiếu lựa chọn ⇒ KHÔNG gọi preview_bom, KHÔNG ghi dòng, KHÔNG popup đỏ", () => {
    const dlg = makeAccessoryDialog({ values: {} });
    const row = dlg.child_doc;
    const call = withCallSpy();
    const alerts = withAlertSpy();
    const msgs = withMsgprintSpy();
    const before = JSON.stringify(row);
    let writeCalls = 0;
    dlg._write_result_to_row = () => { writeCalls += 1; return true; };
    let waiterDone = 0;
    dlg._preview_waiters.push(() => { waiterDone += 1; });
    dlg._preview_inflight = true;
    try {
        dlg._run_preview(false);
    } finally { call.restore(); alerts.restore(); msgs.restore(); }

    eq(call.calls.length, 0, "⛔ gọi API preview_bom");
    eq(dlg._save_calls, 0, "⛔ ghi tham số xuống dòng");
    eq(writeCalls, 0, "⛔ ghi kết quả/trạng thái xuống dòng");
    eq(JSON.stringify(row), before, "dòng phải giữ nguyên");
    eq(alerts.alerts.length, 0, "⛔ toast/cảnh báo lúc mở dialog");
    eq(msgs.msgs.length, 0, "⛔ popup msgprint");
    eq(waiterDone, 1, "phải đánh thức chỗ đang chờ");
    eq(dlg._preview_inflight, false, "không để trạng thái đang tính treo");
    eq(dlg._calc_attempted, false, "chưa bấm tính ⇒ cờ vẫn tắt");
    const html = dlg.$container._html;
    assert(html.indexOf("al-missing-accessory-hint") < 0,
        "chưa bấm tính ⇒ ⛔ nhắc thiếu lựa chọn phụ kiện: " + html);
    assert(html.indexOf("Loại khóa") < 0 && html.indexOf("Loại tay nắm") < 0,
        "chưa bấm tính ⇒ ⛔ nêu tên ô còn thiếu: " + html);
    assert(html.indexOf("⛔") < 0, "⛔ icon đỏ");
    assert(html.indexOf("Tính giá thất bại") < 0, "⛔ khung đỏ lỗi");
    assert(html.indexOf("Nhấn nút «Preview tính giá»") >= 0,
        "panel phải giữ trạng thái trung tính: " + html);
});

check("(2b) chỉ còn thiếu 1 biến ⇒ cũng hoãn auto-preview, panel giữ trung tính", () => {
    const dlg = makeAccessoryDialog({ values: {
        loai_khoa: "Khóa đơn điểm",
        loai_ban_le: "Bản lề Cối",
    } });
    const call = withCallSpy();
    try { dlg._run_preview(false); } finally { call.restore(); }
    eq(call.calls.length, 0);
    const html = dlg.$container._html;
    assert(html.indexOf("al-missing-accessory-hint") < 0, html);
    assert(html.indexOf("Loại tay nắm") < 0, "chưa bấm tính ⇒ ⛔ nêu ô thiếu: " + html);
});

check("(2d) SAU khi bật cờ tính ⇒ auto-preview hoãn vẫn nhắc trung tính đúng tên ô", () => {
    const dlg = makeAccessoryDialog({ values: {} });
    dlg._calc_attempted = true;
    const call = withCallSpy();
    try { dlg._run_preview(false); } finally { call.restore(); }
    eq(call.calls.length, 0);
    const html = dlg.$container._html;
    assert(html.indexOf("al-missing-accessory-hint") >= 0, html);
    assert(html.indexOf("Loại khóa") >= 0 && html.indexOf("Loại bản lề") >= 0
        && html.indexOf("Loại tay nắm") >= 0, "nêu tên ô còn thiếu: " + html);
    assert(html.indexOf("⛔") < 0, "vẫn là nhắc trung tính");
});

check("(2c) chọn đủ 3 biến ⇒ auto-preview gọi API bình thường", () => {
    const dlg = makeAccessoryDialog({ values: {
        loai_khoa: "Khóa đơn điểm",
        loai_ban_le: "Bản lề Cối",
        loai_tay_nam: "Tay nắm cửa đi",
    } });
    let execCalls = [];
    dlg._exec_calculate_bom = function () {
        execCalls.push(Array.prototype.slice.call(arguments));
    };
    dlg._preview_params = () => ({ al_bom: "BOM-1" });
    const call = withCallSpy();
    try { dlg._run_preview(false); } finally { call.restore(); }
    eq(dlg._save_calls, 1, "chọn đủ ⇒ chạy lượt lưu tham số + tính lại");
    eq(execCalls.length, 1, "phải gọi _exec_calculate_bom");
    eq(execCalls[0][2], false, "giữ manual=false (auto-preview)");
});

// ═════════════════════════════════════════════════════════════════════════
// (3) «Áp dụng vào dòng» khi còn thiếu lựa chọn
// ═════════════════════════════════════════════════════════════════════════
checkAsync("(3a) Áp dụng thường khi thiếu ⇒ chặn kèm toast cam, ⛔ ghi dòng/đóng dialog", async () => {
    const row = {
        name: "QTN-ITEM-OPEN-3A", doctype: "Quotation Item", idx: 1,
        al_bom: "BOM-1", al_calc_status: "Success",
        __al_result_stale: true,   // kể cả kết quả cũ: vẫn chặn ngay từ đầu
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    const alerts = withAlertSpy();
    try { await dlg._on_primary_action(); await flush(); }
    finally { alerts.restore(); }
    eq(dlg._save_calls, 0, "⛔ ghi tham số xuống dòng");
    eq(dlg.hidden, 0, "dialog phải ở lại để chọn lựa chọn");
    eq(alerts.alerts.length, 1, "đúng 1 toast hướng dẫn");
    eq(alerts.alerts[0].indicator, "orange");
    assert(alerts.alerts[0].message.indexOf("Chưa áp dụng được — bộ phụ kiện đang thiếu lựa chọn") >= 0,
        alerts.alerts[0].message);
    assert(alerts.alerts[0].message.indexOf("Loại khóa") >= 0
        && alerts.alerts[0].message.indexOf("Loại bản lề") >= 0
        && alerts.alerts[0].message.indexOf("Loại tay nắm") >= 0,
        "phải nêu tên các ô còn thiếu: " + alerts.alerts[0].message);
});

checkAsync("(3b) Tính giá nhanh (standalone) khi thiếu ⇒ chặn, ⛔ onApply, ⛔ đóng dialog", async () => {
    const dlg = makeAccessoryDialog({
        standalone: true,
        values: {},
        child_doc: {
            name: "new-pricing-center", doctype: "Quotation Item",
            al_bom: "BOM-1", al_calc_status: "Success",
        },
    });
    let applied = 0;
    dlg.options = { onApply() { applied += 1; } };
    const alerts = withAlertSpy();
    try { await dlg._on_primary_action(); await flush(); }
    finally { alerts.restore(); }
    eq(applied, 0, "⛔ đẩy payload thiếu lựa chọn sang trang Tính giá nhanh");
    eq(dlg._save_calls, 0);
    eq(dlg.hidden, 0);
    eq(alerts.alerts.length, 1);
    eq(alerts.alerts[0].indicator, "orange");
    assert(alerts.alerts[0].message.indexOf("thiếu lựa chọn") >= 0, alerts.alerts[0].message);
});

// ═════════════════════════════════════════════════════════════════════════
// (4) «Preview tính giá» (manual=true) vẫn gọi API và hiện cảnh báo đỏ
// ═════════════════════════════════════════════════════════════════════════
checkAsync("(4a) Preview thủ công khi thiếu ⇒ VẪN gọi preview_bom + cảnh báo đỏ", async () => {
    alumglass._calc_err_sig = {};
    const row = {
        name: "new-manual-missing-1", doctype: "Quotation Item", idx: 1,
        al_bom: "BOM-1", al_calc_status: "Success",
    };
    const dlg = makeAccessoryDialog({
        standalone: true,
        child_doc: row,
        values: {},
    });
    dlg._preview_params = () => ({ al_bom: "BOM-1" });
    const call = withCallSpy((opts) => {
        if (opts.method === "alumglass.api.preview_bom") {
            opts.callback({ message: RESULT_MISSING });
        }
    });
    const msgs = withMsgprintSpy();
    try { dlg._run_preview(true); await flush(); }
    finally { call.restore(); msgs.restore(); }

    eq(call.calls.length, 1, "Preview chủ động vẫn gọi server");
    eq(call.calls[0].method, "alumglass.api.preview_bom");
    eq(dlg.$container._html.indexOf("⛔") >= 0, true,
        "manual ⇒ vẫn hiện banner đỏ có lỗi");
    assert(dlg.$container._html.indexOf("cần chọn") >= 0,
        "banner nêu câu thiếu lựa chọn: " + dlg.$container._html);
    eq(msgs.msgs.length, 1, "manual ⇒ vẫn popup cảnh báo");
    eq(msgs.msgs[0].indicator, "red");
});

// ═════════════════════════════════════════════════════════════════════════
// (5) `_render_preview_panel` khi mở lại dialog
// ═════════════════════════════════════════════════════════════════════════
check("(5a) Failed do thiếu lựa chọn, CHƯA bấm tính ⇒ panel trung tính, giữ trạng thái dòng", () => {
    const row = {
        name: "QTN-ITEM-OPEN-5A", doctype: "Quotation Item", idx: 1,
        al_calc_status: "Failed",
        al_calc_error: RESULT_MISSING.errors.bom_items["phu_kien_thieu_lua_chon:ACC-CDMQ-2C-DRAHO"],
        al_bom_result: JSON.stringify(RESULT_MISSING),
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    let errorHtmlCalls = 0;
    dlg._preview_error_html = function () { errorHtmlCalls += 1; return "RED-ERROR"; };
    dlg._render_preview_panel();
    const html = dlg.$container._html;
    eq(errorHtmlCalls, 0, "⛔ gọi khung đỏ _preview_error_html");
    assert(html.indexOf("⛔") < 0 && html.indexOf("❌") < 0, "không icon đỏ: " + html);
    assert(html.indexOf("al-missing-accessory-hint") < 0,
        "chưa bấm tính ⇒ ⛔ dội lời nhắc thiếu lựa chọn: " + html);
    assert(html.indexOf("Nhấn nút «Preview tính giá»") >= 0,
        "panel giữ trạng thái trung tính: " + html);
    eq(row.al_calc_status, "Failed", "trạng thái Failed trên dòng GIỮ NGUYÊN");
    assert(row.al_calc_error.indexOf("cần chọn") >= 0, "câu lỗi trên dòng giữ nguyên");

    // ĐỐI CHỨNG DƯƠNG: sau khi người dùng bấm tính ⇒ mới hiện lời nhắc trung tính.
    dlg._calc_attempted = true;
    dlg._render_preview_panel();
    const html2 = dlg.$container._html;
    assert(html2.indexOf("al-missing-accessory-hint") >= 0, html2);
    assert(html2.indexOf("Loại khóa") >= 0 && html2.indexOf("Loại bản lề") >= 0, html2);
});

check("(5b) Failed chỉ có al_bom_result errors phu_kien_thieu_lua_chon*: chưa bấm tính ⇒ trung tính", () => {
    const row = {
        name: "QTN-ITEM-OPEN-5B", doctype: "Quotation Item", idx: 1,
        al_calc_status: "Failed", al_calc_error: "",
        al_bom_result: JSON.stringify(RESULT_MISSING),
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    dlg._render_preview_panel();
    const html = dlg.$container._html;
    assert(html.indexOf("al-missing-accessory-hint") < 0, html);
    assert(html.indexOf("⛔") < 0 && html.indexOf("❌") < 0, html);
    eq(row.al_calc_status, "Failed");
});

check("(5c) Failed do CẤU HÌNH bộ phụ kiện: chưa bấm tính ⇒ trung tính; bật cờ mới khung đỏ", () => {
    const row = {
        name: "QTN-ITEM-OPEN-5C", doctype: "Quotation Item", idx: 1,
        al_calc_status: "Failed",
        al_calc_error: RESULT_CONFIG.errors.bom_items["phu_kien_nhom_khong_ton_tai:ACC-X:loai_khoa"],
        al_bom_result: JSON.stringify(RESULT_CONFIG),
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    const msgs = withMsgprintSpy();
    try { dlg._render_preview_panel(); } finally { msgs.restore(); }
    const html = dlg.$container._html;
    assert(html.indexOf("Tính giá thất bại") < 0,
        "⛔ khung đỏ lỗi cấu hình khi mở dialog: " + html);
    assert(html.indexOf("❌") < 0 && html.indexOf("⛔") < 0,
        "⛔ icon lỗi khi mở dialog: " + html);
    assert(html.indexOf("không còn trong Thư viện biến") < 0,
        "⛔ câu lỗi cấu hình lộ trước khi bấm tính: " + html);
    assert(html.indexOf("Nhấn nút «Preview tính giá»") >= 0,
        "panel phải giữ trung tính: " + html);
    eq(msgs.msgs.length, 0, "⛔ popup lỗi cấu hình khi mở dialog");

    // ĐỐI CHỨNG DƯƠNG: đã bấm tính/áp dụng ⇒ khung đỏ + câu lỗi cấu hình.
    dlg._calc_attempted = true;
    dlg._render_preview_panel();
    const html2 = dlg.$container._html;
    assert(html2.indexOf("Tính giá thất bại") >= 0, html2);
    assert(html2.indexOf("❌") >= 0, "lỗi cấu hình phải khung đỏ: " + html2);
    assert(html2.indexOf("không còn trong Thư viện biến") >= 0, html2);
});

// ═════════════════════════════════════════════════════════════════════════
// (6) Banner/notify khi hiển thị kết quả (mở dialog vs vừa tính)
// ═════════════════════════════════════════════════════════════════════════
check("(6a) _render_result_json mở dialog (force=false, chưa bấm tính) ẩn lỗi thiếu dữ liệu", () => {
    alumglass._calc_err_sig = {};
    const row = {
        name: "new-open-display-6a", doctype: "Quotation Item",
        al_calc_status: "Success", al_bom_result: JSON.stringify(RESULT_MISSING),
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    const container = makeContainer();
    const msgs = withMsgprintSpy();
    try {
        dlg._render_result_json(container, JSON.stringify(RESULT_MISSING), false);
    } finally { msgs.restore(); }
    const html = container._html;
    assert(html.indexOf("al-missing-accessory-hint") < 0,
        "chưa bấm tính ⇒ ⛔ lời nhắc thiếu lựa chọn: " + html);
    assert(html.indexOf("Tính giá có lỗi") < 0, "⛔ banner đỏ khi mở dialog: " + html);
    assert(html.indexOf("⛔") < 0, "⛔ icon đỏ: " + html);
    eq(msgs.msgs.length, 0, "⛔ popup khi mở dialog");

    // ĐỐI CHỨNG DƯƠNG: đã bật cờ ⇒ hiện lời nhắc trung tính như cũ.
    dlg._calc_attempted = true;
    dlg._render_result_json(container, JSON.stringify(RESULT_MISSING), false);
    assert(container._html.indexOf("al-missing-accessory-hint") >= 0, container._html);
});

check("(6b) _render_result_json vừa tính (force=true) vẫn giữ cảnh báo như cũ", () => {
    alumglass._calc_err_sig = {};
    const row = {
        name: "new-manual-display-6b", doctype: "Quotation Item",
        al_calc_status: "Success", al_bom_result: JSON.stringify(RESULT_MISSING),
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    const container = makeContainer();
    const msgs = withMsgprintSpy();
    try {
        dlg._render_result_json(container, JSON.stringify(RESULT_MISSING), true);
    } finally { msgs.restore(); }
    const html = container._html;
    assert(html.indexOf("Tính giá có lỗi") >= 0, html);
    assert(html.indexOf("⛔") >= 0, "force ⇒ giữ cảnh báo");
    eq(msgs.msgs.length, 1);
    eq(msgs.msgs[0].indicator, "red");
});

check("(6c) lỗi cấu hình phụ kiện khi mở dialog: chưa bấm tính ⇒ ẩn; bật cờ mới banner + popup", () => {
    alumglass._calc_err_sig = {};
    const row = {
        name: "new-open-display-6c", doctype: "Quotation Item",
        al_calc_status: "Success", al_bom_result: JSON.stringify(RESULT_CONFIG),
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    const container = makeContainer();
    const msgs = withMsgprintSpy();
    try {
        dlg._render_result_json(container, JSON.stringify(RESULT_CONFIG), false);
        const html = container._html;
        assert(html.indexOf("Tính giá có lỗi") < 0,
            "⛔ banner lỗi cấu hình khi mở dialog: " + html);
        assert(html.indexOf("không còn trong Thư viện biến") < 0,
            "⛔ câu lỗi cấu hình lộ trước khi bấm tính: " + html);
        eq(msgs.msgs.length, 0, "⛔ popup lỗi cấu hình khi mở dialog");

        // ĐỐI CHỨNG DƯƠNG: đã bấm tính/áp dụng ⇒ banner + popup đỏ.
        dlg._calc_attempted = true;
        dlg._render_result_json(container, JSON.stringify(RESULT_CONFIG), false);
        const html2 = container._html;
        assert(html2.indexOf("Tính giá có lỗi") >= 0, "lỗi cấu hình phải banner: " + html2);
        assert(html2.indexOf("không còn trong Thư viện biến") >= 0, html2);
        eq(msgs.msgs.length, 1, "lỗi cấu hình phải báo popup");
        eq(msgs.msgs[0].indicator, "red");
    } finally { msgs.restore(); }
});

check("(6d) _render_display_model (dòng đã lưu) mở dialog ⇒ lọc thiếu lựa chọn", () => {
    alumglass._calc_err_sig = {};
    const row = {
        name: "QTN-ITEM-OPEN-6D", doctype: "Quotation Item", idx: 1,
        al_calc_status: "Success", al_bom_result: JSON.stringify(RESULT_MISSING),
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    const container = makeContainer();
    const msgs = withMsgprintSpy();
    const call = withCallSpy((opts) => {
        if (opts.method === "alumglass.api.get_result_display") {
            opts.callback({ message: {
                summary: { calculated: true, gia_ban: 0, gia_vat: 0, line_count: 1 },
                lines: [], buckets: [], cost_template: [],
                errors: RESULT_MISSING.errors,
            } });
        }
    });
    try {
        dlg._render_display_model(container, row.name, false, JSON.stringify(RESULT_MISSING));
    } finally { call.restore(); msgs.restore(); }
    const html = container._html;
    assert(html.indexOf("al-missing-accessory-hint") < 0,
        "chưa bấm tính ⇒ ⛔ lời nhắc thiếu lựa chọn: " + html);
    assert(html.indexOf("Tính giá có lỗi") < 0, "⛔ banner đỏ khi mở lại dialog: " + html);
    eq(msgs.msgs.length, 0, "⛔ popup khi mở lại dialog");
});

check("(6e) trộn thiếu lựa chọn + lỗi cấu hình: chưa bấm tính ⇒ ẩn hết; bật cờ ⇒ chỉ còn lỗi cấu hình", () => {
    alumglass._calc_err_sig = {};
    const raw = {
        buckets: {}, cost_template: { GIA_BAN: 0, GIA_VAT: 0 },
        lines: [{ slug: "pk", line_total: 0 }],
        errors: { bom_items: Object.assign({},
            RESULT_MISSING.errors.bom_items, RESULT_CONFIG.errors.bom_items) },
    };
    const row = {
        name: "new-open-mixed-6e", doctype: "Quotation Item",
        al_calc_status: "Success", al_bom_result: JSON.stringify(raw),
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    const container = makeContainer();
    const msgs = withMsgprintSpy();
    try {
        dlg._render_result_json(container, JSON.stringify(raw), false);
        const html = container._html;
        assert(html.indexOf("al-missing-accessory-hint") < 0,
            "chưa bấm tính ⇒ ⛔ lời nhắc thiếu lựa chọn: " + html);
        assert(html.indexOf("Tính giá có lỗi") < 0,
            "⛔ banner lỗi cấu hình trước khi bấm tính: " + html);
        assert(html.indexOf("không còn trong Thư viện biến") < 0, html);
        assert(html.indexOf("cần chọn «Loại khóa»") < 0, html);
        eq(msgs.msgs.length, 0, "⛔ popup trước khi bấm tính");

        // ĐỐI CHỨNG DƯƠNG: bật cờ ⇒ lỗi cấu hình hiện, nhóm thiếu lựa chọn
        // không lọt vào banner/popup đỏ.
        dlg._calc_attempted = true;
        dlg._render_result_json(container, JSON.stringify(raw), false);
        const html2 = container._html;
        assert(html2.indexOf("Tính giá có lỗi") >= 0, "lỗi cấu hình phải còn banner: " + html2);
        assert(html2.indexOf("không còn trong Thư viện biến") >= 0, html2);
        assert(html2.indexOf("cần chọn «Loại khóa»") < 0,
            "nhóm thiếu lựa chọn ⛔ lọt vào banner đỏ: " + html2);
        eq(msgs.msgs.length, 1);
        assert(String(msgs.msgs[0].message).indexOf("cần chọn «Loại khóa»") < 0,
            "popup ⛔ chứa lỗi thiếu lựa chọn");
    } finally { msgs.restore(); }
});

check("(6f) _render_display_model lỗi cấu hình: chưa bấm tính ⇒ ẩn banner/popup; bật cờ mới hiện", () => {
    alumglass._calc_err_sig = {};
    const row = {
        name: "QTN-ITEM-OPEN-6F", doctype: "Quotation Item", idx: 1,
        al_calc_status: "Success", al_bom_result: JSON.stringify(RESULT_CONFIG),
    };
    const dlg = makeAccessoryDialog({ child_doc: row, values: {} });
    const container = makeContainer();
    const msgs = withMsgprintSpy();
    const call = withCallSpy((opts) => {
        if (opts.method === "alumglass.api.get_result_display") {
            opts.callback({ message: {
                summary: { calculated: true, gia_ban: 0, gia_vat: 0, line_count: 1 },
                lines: [], buckets: [], cost_template: [],
                errors: RESULT_CONFIG.errors,
            } });
        }
    });
    try {
        dlg._render_display_model(container, row.name, false, JSON.stringify(RESULT_CONFIG));
        const html = container._html;
        assert(html.indexOf("Tính giá có lỗi") < 0,
            "⛔ banner lỗi cấu hình khi mở lại dialog: " + html);
        assert(html.indexOf("không còn trong Thư viện biến") < 0, html);
        eq(msgs.msgs.length, 0, "⛔ popup lỗi cấu hình khi mở lại dialog");

        // ĐỐI CHỨNG DƯƠNG: đã bấm tính/áp dụng ⇒ banner + popup đỏ.
        dlg._calc_attempted = true;
        dlg._render_display_model(container, row.name, false, JSON.stringify(RESULT_CONFIG));
        const html2 = container._html;
        assert(html2.indexOf("Tính giá có lỗi") >= 0, "lỗi cấu hình phải banner: " + html2);
        assert(html2.indexOf("không còn trong Thư viện biến") >= 0, html2);
        eq(msgs.msgs.length, 1, "lỗi cấu hình phải popup");
        eq(msgs.msgs[0].indicator, "red");
    } finally { call.restore(); msgs.restore(); }
});

// ═════════════════════════════════════════════════════════════════════════
// (7) BOMDialog ("Kết quả tính giá") — mở dialog không dội cảnh báo đỏ
// ═════════════════════════════════════════════════════════════════════════
const MISSING_MSG = RESULT_MISSING.errors.bom_items[
    "phu_kien_thieu_lua_chon:ACC-CDMQ-2C-DRAHO"];

function makeBomDialogForTest(name) {
    const bom = new quotation.BOMDialog(
        name || "new-bom-dialog-1", { al_bom: "BOM-1" }, null);
    bom.dialog = new global.frappe.ui.Dialog({
        fields: [{ fieldname: "result_html", fieldtype: "HTML" }],
    });
    bom._dialog_open = true;
    return bom;
}

function withRealtime(fn) {
    const old = global.frappe.realtime;
    const handlers = {};
    global.frappe.realtime = {
        on(event, handler) { handlers[event] = handler; },
        off(event) { delete handlers[event]; },
    };
    try { return fn(handlers); } finally { global.frappe.realtime = old; }
}

check("(7a) BOMDialog render_results raw chỉ lỗi thiếu lựa chọn: chưa bấm áp dụng ⇒ ẩn cảnh báo", () => {
    const bom = makeBomDialogForTest("new-bom-raw-7a");
    const msgs = withMsgprintSpy();
    try { bom.render_results(RESULT_MISSING); } finally { msgs.restore(); }
    const html = String(bom.dialog.values["result_html"] || "");
    assert(html.indexOf("al-missing-accessory-hint") < 0,
        "chưa bấm áp dụng ⇒ ⛔ hint thiếu lựa chọn: " + html);
    assert(html.indexOf("Tính giá có lỗi") < 0, "⛔ banner đỏ: " + html);
    assert(html.indexOf("alert-danger") < 0, "⛔ khung đỏ: " + html);
    assert(html.indexOf("⛔") < 0, "⛔ icon đỏ: " + html);
    eq(msgs.msgs.length, 0, "⛔ popup đỏ");

    // ĐỐI CHỨNG DƯƠNG: sau khi bấm áp dụng ⇒ hint trung tính hiện lại.
    bom._calc_attempted = true;
    bom.render_results(RESULT_MISSING);
    const html2 = String(bom.dialog.values["result_html"] || "");
    assert(html2.indexOf("al-missing-accessory-hint") >= 0, html2);
    assert(html2.indexOf("Tính giá có lỗi") < 0, html2);
});

check("(7b) BOMDialog show() với params tính ra lỗi thiếu lựa chọn: chưa bấm áp dụng ⇒ ẩn, ⛔ popup", () => {
    DIALOG_INSTANCES.length = 0;
    const bom = new quotation.BOMDialog(
        "new-bom-open-7b", { al_bom: "BOM-1" }, null);
    const call = withCallSpy((opts) => {
        if (opts.method === "alumglass.api.preview_bom") {
            opts.callback({ message: RESULT_MISSING });
        }
    });
    const msgs = withMsgprintSpy();
    try { bom.show(); } finally { call.restore(); msgs.restore(); }
    eq(call.calls.length, 1);
    const dlg = DIALOG_INSTANCES[DIALOG_INSTANCES.length - 1];
    const html = String((dlg && dlg.values["result_html"]) || "");
    assert(html.indexOf("al-missing-accessory-hint") < 0,
        "chưa bấm áp dụng ⇒ ⛔ hint: " + html);
    assert(html.indexOf("Tính giá có lỗi") < 0, "⛔ banner đỏ khi mở dialog: " + html);
    assert(html.indexOf("⛔") < 0, "⛔ icon đỏ: " + html);
    eq(msgs.msgs.length, 0, "⛔ popup khi mở dialog");
});

check("(7c) BOMDialog dòng đã lưu (get_result_display) lỗi thiếu lựa chọn: chưa bấm ⇒ ẩn, ⛔ popup", () => {
    alumglass._calc_err_sig = {};
    const bom = makeBomDialogForTest("QTN-ITEM-BOM-7C");
    const msgs = withMsgprintSpy();
    const call = withCallSpy((opts) => {
        if (opts.method === "alumglass.api.get_result_display") {
            opts.callback({ message: {
                summary: { calculated: true, gia_ban: 0, gia_vat: 0, line_count: 1 },
                lines: [], buckets: [], cost_template: [],
                errors: RESULT_MISSING.errors,
            } });
        }
    });
    try { bom.render_results(RESULT_MISSING); }
    finally { call.restore(); msgs.restore(); }
    const html = String(bom.dialog.values["result_html"] || "");
    assert(html.indexOf("al-missing-accessory-hint") < 0, html);
    assert(html.indexOf("Tính giá có lỗi") < 0, "⛔ banner đỏ: " + html);
    eq(msgs.msgs.length, 0, "⛔ popup đỏ");
});

check("(7d) BOMDialog lỗi cấu hình phụ kiện: chưa bấm áp dụng ⇒ ẩn; bật cờ mới banner + popup đỏ", () => {
    alumglass._calc_err_sig = {};
    const bom = makeBomDialogForTest("QTN-ITEM-BOM-7D");
    const msgs = withMsgprintSpy();
    const call = withCallSpy((opts) => {
        if (opts.method === "alumglass.api.get_result_display") {
            opts.callback({ message: {
                summary: { calculated: true, gia_ban: 0, gia_vat: 0, line_count: 1 },
                lines: [], buckets: [], cost_template: [],
                errors: RESULT_CONFIG.errors,
            } });
        }
    });
    try {
        bom.render_results(RESULT_CONFIG);
        const html0 = String(bom.dialog.values["result_html"] || "");
        assert(html0.indexOf("Tính giá có lỗi") < 0,
            "⛔ banner đỏ trước khi bấm áp dụng: " + html0);
        assert(html0.indexOf("không còn trong Thư viện biến") < 0, html0);
        eq(msgs.msgs.length, 0, "⛔ popup trước khi bấm áp dụng");

        // ĐỐI CHỨNG DƯƠNG: đã bấm áp dụng ⇒ banner + popup đỏ.
        bom._calc_attempted = true;
        bom.render_results(RESULT_CONFIG);
        const html = String(bom.dialog.values["result_html"] || "");
        assert(html.indexOf("Tính giá có lỗi") >= 0, "phải còn banner đỏ: " + html);
        assert(html.indexOf("không còn trong Thư viện biến") >= 0, html);
        assert(html.indexOf("⛔") >= 0, "phải còn icon lỗi");
        eq(msgs.msgs.length, 1);
        eq(msgs.msgs[0].indicator, "red");
    } finally { call.restore(); msgs.restore(); }
});

check("(7e) BOMDialog render_results raw trộn lỗi: chưa bấm ⇒ ẩn; bật cờ ⇒ giữ banner lỗi cấu hình", () => {
    const raw = {
        buckets: {}, cost_template: { GIA_BAN: 0, GIA_VAT: 0 },
        lines: [{ slug: "pk", line_total: 0 }],
        errors: { bom_items: Object.assign({},
            RESULT_MISSING.errors.bom_items, RESULT_CONFIG.errors.bom_items) },
    };
    const bom = makeBomDialogForTest("new-bom-mixed-7e");
    const msgs = withMsgprintSpy();
    try {
        bom.render_results(raw);
        const html = String(bom.dialog.values["result_html"] || "");
        assert(html.indexOf("al-missing-accessory-hint") < 0,
            "chưa bấm áp dụng ⇒ ⛔ hint thiếu lựa chọn: " + html);
        assert(html.indexOf("Tính giá có lỗi") < 0,
            "⛔ banner lỗi cấu hình trước khi bấm áp dụng: " + html);
        assert(html.indexOf("không còn trong Thư viện biến") < 0, html);
        assert(html.indexOf("cần chọn «Loại khóa»") < 0, html);
        eq(msgs.msgs.length, 0, "⛔ popup trước khi bấm áp dụng");

        // ĐỐI CHỨNG DƯƠNG: bật cờ ⇒ lỗi cấu hình hiện banner, nhóm thiếu lựa
        // chọn không lọt vào banner đỏ.
        bom._calc_attempted = true;
        bom.render_results(raw);
        const html2 = String(bom.dialog.values["result_html"] || "");
        assert(html2.indexOf("al-missing-accessory-hint") >= 0, html2);
        assert(html2.indexOf("Tính giá có lỗi") >= 0, "lỗi cấu hình phải banner: " + html2);
        assert(html2.indexOf("không còn trong Thư viện biến") >= 0, html2);
        assert(html2.indexOf("cần chọn «Loại khóa»") < 0,
            "nhóm thiếu lựa chọn ⛔ lọt vào banner đỏ: " + html2);
    } finally { msgs.restore(); }
});

check("(7f) BOMDialog async realtime chỉ lỗi thiếu lựa chọn ⇒ hint, ⛔ popup đỏ/⛔ toast xong", () => {
    const bom = makeBomDialogForTest("new-bom-realtime-7f");
    const alerts = withAlertSpy();
    const msgs = withMsgprintSpy();
    try {
        withRealtime((handlers) => {
            bom._listen_realtime("JOB-7F");
            assert(typeof handlers["alumglass_bom_calc_done"] === "function",
                "phải đăng ký realtime");
            handlers["alumglass_bom_calc_done"]({
                job_id: "JOB-7F", status: "Success", result: RESULT_MISSING,
            });
        });
    } finally { alerts.restore(); msgs.restore(); }
    const html = String(bom.dialog.values["result_html"] || "");
    assert(html.indexOf("al-missing-accessory-hint") < 0,
        "chưa bấm áp dụng ⇒ ⛔ hint thiếu lựa chọn: " + html);
    assert(html.indexOf("Tính giá có lỗi") < 0, "⛔ banner đỏ: " + html);
    eq(msgs.msgs.length, 0, "⛔ popup đỏ async");
    assert(!alerts.alerts.some((a) => String(a.message).indexOf("Tính giá xong") >= 0),
        "⛔ báo 'Tính giá xong' khi còn thiếu lựa chọn: " + JSON.stringify(alerts.alerts));
});

check("(7g) BOMDialog _load_existing_state Failed: mọi loại lỗi chưa bấm áp dụng ⇒ trung tính", () => {
    const oldDb = global.frappe.db;
    const makeBom = (r) => {
        global.frappe.db = {
            get_value(dt, name, fields, cb) { cb(r); },
        };
        DIALOG_INSTANCES.length = 0;
        const bom = new quotation.BOMDialog("QTN-ITEM-BOM-7G", null, null);
        bom.show();
        return bom.dialog;
    };
    try {
        const dlgMissing = makeBom({
            al_calc_status: "Failed", al_calc_job_id: "",
            al_calc_error: MISSING_MSG,
            al_bom_result: JSON.stringify(RESULT_MISSING),
        });
        const html1 = String(dlgMissing.values["result_html"] || "");
        assert(html1.indexOf("al-missing-accessory-hint") < 0,
            "chưa bấm áp dụng ⇒ ⛔ hint thiếu lựa chọn: " + html1);
        assert(html1.indexOf("alert-danger") < 0 && html1.indexOf("Tính giá thất bại") < 0,
            "lỗi thiếu lựa chọn ⛔ hiện khung đỏ: " + html1);
        assert(html1.indexOf("Chưa có kết quả tính giá") >= 0,
            "phải giữ trạng thái trung tính: " + html1);

        const dlgConfig = makeBom({
            al_calc_status: "Failed", al_calc_job_id: "",
            al_calc_error: RESULT_CONFIG.errors.bom_items[
                "phu_kien_nhom_khong_ton_tai:ACC-X:loai_khoa"],
            al_bom_result: JSON.stringify(RESULT_CONFIG),
        });
        const html2 = String(dlgConfig.values["result_html"] || "");
        assert(html2.indexOf("alert-danger") < 0 && html2.indexOf("Tính giá thất bại") < 0,
            "lỗi cấu hình ⛔ hiện khung đỏ trước khi bấm áp dụng: " + html2);
        assert(html2.indexOf("không còn trong Thư viện biến") < 0,
            "⛔ câu lỗi cấu hình lộ trước khi bấm áp dụng: " + html2);
        assert(html2.indexOf("Chưa có kết quả tính giá") >= 0,
            "lỗi cấu hình phải giữ trạng thái trung tính: " + html2);

        const dlgSystem = makeBom({
            al_calc_status: "Failed", al_calc_job_id: "",
            al_calc_error: "Máy chủ không phản hồi", al_bom_result: "",
        });
        const html3 = String(dlgSystem.values["result_html"] || "");
        assert(html3.indexOf("alert-danger") < 0 && html3.indexOf("Tính giá thất bại") < 0,
            "lỗi hệ thống ⛔ hiện khung đỏ trước khi bấm áp dụng: " + html3);
        assert(html3.indexOf("Máy chủ không phản hồi") < 0, html3);
        assert(html3.indexOf("Chưa có kết quả tính giá") >= 0, html3);
    } finally { global.frappe.db = oldDb; }
});

check("(7h) BOMDialog _render_error: chưa bấm ⇒ trung tính (mọi lỗi); sau khi bật ⇒ hint/khung đỏ", () => {
    const bom = makeBomDialogForTest("QTN-ITEM-BOM-7H");
    bom._render_error(MISSING_MSG);
    const html = String(bom.dialog.values["result_html"] || "");
    assert(html.indexOf("al-missing-accessory-hint") < 0,
        "chưa bấm áp dụng ⇒ ⛔ hint: " + html);
    assert(html.indexOf("Loại khóa") < 0, html);
    assert(html.indexOf("alert-danger") < 0 && html.indexOf("Tính giá thất bại") < 0, html);
    assert(html.indexOf("Chưa có kết quả tính giá") >= 0, html);

    // ĐỐI CHỨNG DƯƠNG: đã bật cờ ⇒ hint trung tính như cũ.
    bom._calc_attempted = true;
    bom._render_error(MISSING_MSG);
    const htmlAttempt = String(bom.dialog.values["result_html"] || "");
    assert(htmlAttempt.indexOf("al-missing-accessory-hint") >= 0, htmlAttempt);
    assert(htmlAttempt.indexOf("Loại khóa") >= 0, htmlAttempt);
    assert(htmlAttempt.indexOf("alert-danger") < 0
        && htmlAttempt.indexOf("Tính giá thất bại") < 0, htmlAttempt);

    // Lỗi hệ thống/API: chưa bấm ⇒ trung tính, ⛔ khung đỏ; sau khi bật ⇒ khung đỏ.
    const bom2 = makeBomDialogForTest("QTN-ITEM-BOM-7H2");
    bom2._render_error("Máy chủ không phản hồi");
    const html2 = String(bom2.dialog.values["result_html"] || "");
    assert(html2.indexOf("alert-danger") < 0 && html2.indexOf("Tính giá thất bại") < 0,
        "lỗi hệ thống ⛔ khung đỏ trước khi bấm: " + html2);
    assert(html2.indexOf("Máy chủ không phản hồi") < 0, html2);
    assert(html2.indexOf("Chưa có kết quả tính giá") >= 0, html2);

    bom2._calc_attempted = true;
    bom2._render_error("Máy chủ không phản hồi");
    const html2b = String(bom2.dialog.values["result_html"] || "");
    assert(html2b.indexOf("alert-danger") >= 0 && html2b.indexOf("Tính giá thất bại") >= 0, html2b);
});

check("(7i) BOMDialog _apply_to_form_row vẫn chặn khi còn lỗi phụ kiện (toast cam)", () => {
    const row = {
        name: "new-bom-apply-7i", doctype: "Quotation Item", idx: 1,
        al_bom: "BOM-1", al_calc_status: "Success", al_bom_result: '{"lines":[]}',
    };
    const frm = {
        doc: { items: [row] }, dirty() {}, refresh_field() {},
    };
    const bom = new quotation.BOMDialog(
        row.name, { al_bom: "BOM-1" }, frm);
    bom.dialog = new global.frappe.ui.Dialog({
        fields: [{ fieldname: "result_html", fieldtype: "HTML" }],
    });
    bom._dialog_open = true;
    bom._result = RESULT_MISSING;
    const alerts = withAlertSpy();
    try { bom._apply_to_form_row(); } finally { alerts.restore(); }
    eq(alerts.alerts.length, 1, JSON.stringify(alerts.alerts));
    eq(alerts.alerts[0].indicator, "orange");
    assert(String(alerts.alerts[0].message).indexOf("thiếu lựa chọn") >= 0,
        alerts.alerts[0].message);
    eq(bom.dialog.hidden, 0, "⛔ đóng dialog khi chưa áp dụng được");
    eq(row.al_bom_result, '{"lines":[]}', "⛔ ghi kết quả thiếu phụ kiện xuống dòng");
});

checkAsync("(7j) nút «Tính giá» toàn bộ (_calc_all_items) vẫn báo lỗi đỏ như cũ", async () => {
    const row = {
        name: "new-bulk-all-7j", doctype: "Quotation Item", idx: 1,
        al_bom: "BOM-1", al_bom_version: "V1", al_bom_vars: "{}",
        item_code: "SP-01", item_name: "Sản phẩm",
    };
    const frm = {
        doc: { name: "QTN-7J", items: [row] },
        dirty() {}, refresh_field() {},
    };
    const oldGetDoc = global.frappe.get_doc;
    global.frappe.get_doc = () => row;
    const alerts = withAlertSpy();
    const msgs = withMsgprintSpy();
    const call = withCallSpy((opts) => {
        if (opts.method === "alumglass.api.preview_bom") {
            opts.callback({ message: RESULT_MISSING });
        }
    });
    try {
        alumglass.quotation._calc_all_items(frm);
        await flush();
    } finally {
        global.frappe.get_doc = oldGetDoc;
        call.restore(); alerts.restore(); msgs.restore();
    }
    eq(msgs.msgs.length, 1, "Tính giá toàn bộ vẫn popup cảnh báo: " + JSON.stringify(msgs.msgs));
    eq(msgs.msgs[0].indicator, "red");
    assert(String(msgs.msgs[0].title).indexOf("Tính giá có lỗi") >= 0, msgs.msgs[0].title);
    assert(String(msgs.msgs[0].message).indexOf("cần chọn") >= 0, msgs.msgs[0].message);
    const redAlert = alerts.alerts.find((a) => a.indicator === "red");
    assert(redAlert, "phải có toast đỏ ở tổng kết: " + JSON.stringify(alerts.alerts));
});

(async () => {
    for (const c of asyncChecks) {
        try {
            await c.fn();
            passed += 1;
            console.log("  PASS  " + c.name);
        } catch (err) {
            failed.push(c.name);
            console.log("  FAIL  " + c.name);
            console.log("        " + (err && err.message ? err.message : err));
        }
    }
    console.log("\n" + "=".repeat(60));
    console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed
        + "  FAIL: " + failed.length);
    if (failed.length) {
        console.log("  FAILED: " + JSON.stringify(failed));
        process.exit(1);
    }
    console.log("  ALL TESTS PASSED");
})();
