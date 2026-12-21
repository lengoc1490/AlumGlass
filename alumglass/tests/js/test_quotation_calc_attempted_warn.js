#!/usr/bin/env node
/**
 * Test Node thuần cho yêu cầu Owner 2026-12-21: hộp thoại Quotation (ItemParamDialog
 * và BOMDialog) KHÔNG hiển thị cảnh báo thiếu biến / chưa chọn kính thực tế /
 * mã kính sai / thiếu lựa chọn phụ kiện khi mở dialog, khi đổi tham số hay khi
 * auto-preview nền. Chỉ khi người dùng bấm nút tính toán/áp dụng mới bật cờ
 * `_calc_attempted` và hiện đầy đủ cảnh báo để người dùng nhập.
 *
 * Phủ:
 *   (1) Phân loại lỗi thiếu dữ liệu (key/câu) + tách khỏi lỗi cấu hình/hệ thống.
 *   (2) Ô kính trạng thái chưa chọn / mã sai: ẩn trước khi bấm tính, hiện sau
 *       khi bật cờ; lỗi API thật (state=error) vẫn hiện ngay.
 *   (3) Biến bắt buộc trống: mở dialog không cảnh báo; bấm «Áp dụng» mới cảnh
 *       báo kèm tên biến; điền đủ + bấm lại thì hết cảnh báo. «Preview tính
 *       giá» cũng bật cờ + nhắc tên biến.
 *   (4) Kính chưa chọn / mã kính sai: bấm «Áp dụng» chặn kèm câu hướng dẫn;
 *       chọn mã hợp lệ thì hết chặn.
 *   (5) Lỗi đã lưu / lỗi auto-preview (thiếu dữ liệu, cấu hình hay hệ
 *       thống) đều giữ trung tính trước khi bấm tính; sau khi bấm mới hiện.
 *   (6) Đổi BOM/sản phẩm ⇒ reset cờ `_calc_attempted`.
 *   (7) BOMDialog: lỗi thiếu dữ liệu ẩn khi mở; bấm «Áp dụng vào dòng» mới
 *       hiện banner cảnh báo và chặn áp dụng.
 *
 * KHÔNG cần site, KHÔNG cần npm — chạy:
 *     node alumglass/tests/js/test_quotation_calc_attempted_warn.js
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
const DIALOG_INSTANCES = [];

function fakeWrapper() {
    const jq = {
        length: 1,
        _html: "",
        html(v) { if (v === undefined) return this._html; this._html = String(v); return this; },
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

function makeEl() {
    const el = {
        length: 1,
        _text: "",
        _color: "",
        _attrs: {},
        _handlers: {},
        html(v) { if (v === undefined) return this._html || ""; this._html = String(v); return this; },
        css(k, v) {
            if (v === undefined) {
                if (k && typeof k === "object") Object.assign(this, k);
                return this;
            }
            if (k === "color") this._color = v;
            return this;
        },
        text(v) { if (v === undefined) return this._text; this._text = String(v); return this; },
        attr(k, v) { if (v === undefined) return this._attrs[k]; this._attrs[k] = v; return this; },
        removeAttr(k) { delete this._attrs[k]; return this; },
        on(ev, fn) { this._handlers[ev] = fn; return this; },
        off() { return this; },
        prepend() { return this; },
        append() { return this; },
        find() { return { length: 0 }; },
        empty() { return this; },
    };
    return el;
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
                    make_input() {}, refresh() {},
                    set_value() {}, get_value() { return ""; },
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
    call() {},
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
    const jq = makeEmptyJq();
    jq.length = 0;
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
const pick = alumglass.glass_pick;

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
function checkAsync(name, fn) { asyncChecks.push({ name, fn }); }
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

function withAlertSpy() {
    const old = global.frappe.show_alert;
    const list = [];
    global.frappe.show_alert = (payload) => { list.push(payload); };
    return { alerts: list, restore() { global.frappe.show_alert = old; } };
}
function withMsgprintSpy() {
    const old = global.frappe.msgprint;
    const list = [];
    global.frappe.msgprint = (payload) => { list.push(payload); };
    return { msgs: list, restore() { global.frappe.msgprint = old; } };
}
function makeContainer() {
    return {
        length: 1,
        _html: "",
        html(v) { if (v === undefined) return this._html; this._html = String(v); return this; },
        prepend(v) { this._html = String(v) + this._html; return this; },
        find() { return { length: 0 }; },
        on() { return this; }, off() { return this; }, empty() { return this; },
    };
}
function makeCtrl(value) {
    let v = value;
    return {
        get_value() { return v; },
        set_value(next) { v = next; },
    };
}

const SIZE_VAR = {
    var_name: "chieu_cao", var_label: "Chiều cao", var_type: "Float",
    zone: "size", is_required: 1, default_value: "",
};

// Dialog giả tối thiểu cho các hành động của ItemParamDialog.
function makeDialog(opts) {
    opts = opts || {};
    const D = quotation.quotation.ItemParamDialog.prototype;
    const dlg = Object.create(D);
    dlg.standalone = false;
    dlg.frm = opts.frm || {
        doc: { name: "QTN-1", doctype: "Quotation", items: [] },
        dirty() {}, refresh_field() {},
    };
    dlg.child_doc = opts.child_doc || {
        name: "QTN-ITEM-1", doctype: "Quotation Item", idx: 1,
        al_bom: "BOM-1", al_bom_version: "V1", al_calc_status: "Success",
    };
    dlg.dialog = opts.dialog || {
        hide() { dlg.hidden = (dlg.hidden || 0) + 1; },
        fields_dict: { extra_vars: { df: { data: [] } } },
        get_primary_btn() { return { length: 0 }; },
    };
    dlg.hidden = 0;
    dlg._dialog_open = true;
    dlg._calc_attempted = opts.attempted === true;
    dlg._current_vars = opts.vars || [];
    dlg._var_meta = opts.var_meta || {};
    dlg._var_controls = opts.var_controls || [];
    dlg._glass_controls = opts.glass_controls || [];
    dlg._color_controls = [];
    dlg._preview_seq = 0;
    dlg._preview_waiters = [];
    dlg._preview_inflight = false;
    dlg._last_result = null;
    dlg._primary_waiting = false;
    dlg._bom_for_apply = () => (opts.bom === undefined ? "BOM-1" : opts.bom);
    dlg._dialog_field_value = opts.dialog_field_value
        || ((f) => (f === "al_bom" ? "BOM-1" : (f === "al_bom_version" ? "V1" : "")));
    dlg._is_result_stale = () => false;
    dlg._needs_glass_recalc = () => false;
    dlg._warn_version_mismatch = () => {};
    dlg._apply_row_to_form = () => [];
    dlg._notify_params_applied = () => {};
    dlg._save_calls = 0;
    dlg._save = opts.save || (() => {
        dlg._save_calls += 1;
        return { vars_json: "{}", row_name: dlg.child_doc.name, is_new: false };
    });
    dlg._preview_container = () => (dgOptsContainer(dlg));
    return dlg;
}
function dgOptsContainer(dlg) {
    if (!dlg.$container) dlg.$container = makeContainer();
    return dlg.$container;
}

// ═════════════════════════════════════════════════════════════════════════
// (1) Phân loại lỗi thiếu dữ liệu
// ═════════════════════════════════════════════════════════════════════════
check("(1a) khoá thiếu dữ liệu nhận diện đúng; khoá cấu hình/hệ thống KHÔNG bị gộp", () => {
    const q = quotation.quotation;
    ["chua_chon_kinh:kinh_canh", "kinh_khong_hop_le:kinh_canh",
        "phu_kien_thieu_lua_chon:ACC-1", "bien_chua_co_o_buoc:X:b2",
        "bien_he_chua_co_nguon:OFFSET_FRAME"].forEach((key) => {
        eq(q.is_missing_data_error_key(key), true, "phải là thiếu dữ liệu: " + key);
    });
    ["phu_kien_nhom_khong_ton_tai:ACC-1:loai_khoa",
        "formula_fields_fallback_registry", "kinh__max_area_exceeded"].forEach((key) => {
        eq(q.is_missing_data_error_key(key), false, "⛔ gộp lỗi cấu hình/hệ thống: " + key);
    });
});

check("(1b) câu thiếu dữ liệu nhận diện đúng; câu lỗi hệ thống KHÔNG bị gộp", () => {
    const q = quotation.quotation;
    [
        "Chưa chọn kính thực tế cho vị trí “Kính cánh đi” nên đang tạm tính 0. Mở bảng tham số → phần kính theo vị trí, chọn kính thực tế rồi bấm Tính lại.",
        "Mã kính đã chọn cho vị trí “Kính cánh đi” không có trong danh mục kính chuẩn nên chưa tính được giá.",
        "Chưa có giá trị cho biến “Chiều cao” (chieu_cao) nên ô này chưa tính được.",
        "Thiếu giá trị cho biến “Hệ số” nên giá có thể sai.",
        "Bộ phụ kiện «X» cần chọn «Loại khóa» ở mục «Tham số phụ kiện» trước khi tính giá.",
    ].forEach((text) => {
        eq(q.is_missing_data_error_text(text), true, "phải là thiếu dữ liệu: " + text);
    });
    ["Máy chủ không phản hồi", "Tính giá thất bại. Vui lòng thử lại hoặc báo quản trị."]
        .forEach((text) => {
            eq(q.is_missing_data_error_text(text), false, "⛔ gộp lỗi hệ thống: " + text);
        });
});

check("(1c) split_missing_data_errors chỉ bỏ lỗi thiếu dữ liệu, giữ lỗi cấu hình", () => {
    const q = quotation.quotation;
    const errors = {
        bom_items: {
            "chua_chon_kinh:kinh_canh": "Chưa chọn kính thực tế cho vị trí “Kính cánh đi”.",
            "phu_kien_nhom_khong_ton_tai:ACC-1:loai_khoa": "Biến nhóm lựa chọn không còn.",
        },
        cost_template: {
            GIA_BAN: "Chưa có giá trị cho biến “Hệ số” nên ô này chưa tính được.",
            GIA_VAT: "Công thức chia cho 0.",
        },
    };
    const res = q.split_missing_data_errors(errors);
    eq(res.removed, true);
    eq(Object.keys(res.errors.bom_items), ["phu_kien_nhom_khong_ton_tai:ACC-1:loai_khoa"]);
    eq(Object.keys(res.errors.cost_template), ["GIA_VAT"]);
    const list = q.missing_data_errors(errors);
    eq(list.length, 2, "gom đúng 2 câu thiếu dữ liệu");
    assert(list.some((i) => i.message.indexOf("Chưa chọn kính thực tế") >= 0), JSON.stringify(list));
    assert(list.some((i) => i.message.indexOf("Chưa có giá trị cho biến") >= 0), JSON.stringify(list));
});

check("(1d) pick.is_missing_selection phân biệt chưa chọn/chọn sai với đã chọn", () => {
    eq(pick.is_missing_selection("unselected", {}), true);
    eq(pick.is_missing_selection("invalid", {}), true);
    eq(pick.is_missing_selection("none", { is_representative_glass: true, code: "" }), true);
    eq(pick.is_missing_selection("none", { code: "" }), true);
    eq(pick.is_missing_selection("none", { code: "GM-01" }), false);
    eq(pick.is_missing_selection("saved", { code: "GM-01" }), false);
    eq(pick.is_missing_selection("applied", { code: "GM-01" }), false);
    eq(pick.is_missing_selection("override", { code: "GM-01" }), false);
    eq(pick.is_missing_selection("override", {
        code: "KINH-01", is_glass_master: false, is_representative_glass: false,
    }), true, "mã giữ chỗ ⛔ có trong danh mục kính chuẩn");
});

// ═════════════════════════════════════════════════════════════════════════
// (2) Trạng thái ô kính trước/sau khi bấm tính
// ═════════════════════════════════════════════════════════════════════════
function makeGlassEntry(opts) {
    opts = opts || {};
    const group = Object.assign({
        rep: "KINH-99", label: "Kính cánh đi", is_representative_glass: true,
        link_doctype: "AL Glass Master", effective_is_glass_master: false,
    }, opts.group || {});
    const entry = {
        rep: group.rep,
        label: group.label,
        group: group,
        ctrl: makeCtrl(opts.value === undefined ? "" : opts.value),
        source: opts.source || "unselected",
        display_code: opts.display_code === undefined ? "" : opts.display_code,
        display_name: "",
        is_glass_master: opts.is_glass_master === true,
        is_representative_glass: true,
        placeholder_code: "",
        price_info: opts.price_info || {},
        $status: makeEl(),
        $price: makeEl(),
    };
    return entry;
}

check("(2a) mở dialog: ô kính chưa chọn / mã sai KHÔNG hiện cảnh báo vàng/đỏ", () => {
    const dlg = makeDialog({ attempted: false });
    // 1) chưa chọn kính thực tế
    const un = makeGlassEntry({ source: "unselected", display_code: "" });
    dlg._render_glass_state(un, { source: "unselected", price: {} });
    eq(un.$status._text, "", "chưa chọn kính ⇒ ⛔ dội cảnh báo khi mở dialog");
    assert(un.$status._color !== "#a16207" && un.$status._color !== "#b45309",
        "⛔ màu vàng/đỏ: " + un.$status._color);
    eq(un.$price._text, "", "không hiện câu cảnh báo giá");

    // 2) server báo mã kính không hợp lệ (invalid_selection)
    const inv = makeGlassEntry({
        source: "invalid", display_code: "KHONG-CO", is_glass_master: false,
        price_info: { state: "invalid", message: "Mã kính «KHONG-CO» chưa có trong danh mục kính chuẩn." },
    });
    dlg._render_glass_state(inv, {
        source: "invalid",
        price: { state: "invalid", message: "Mã kính «KHONG-CO» chưa có trong danh mục kính chuẩn." },
    });
    eq(inv.$status._text, "", "mã kính sai ⇒ ẩn cảnh báo trước khi bấm tính");
    eq(inv.$price._text, "", "mã kính sai ⇒ ẩn câu lỗi giá trước khi bấm tính");

    // 3) kính đã chọn hợp lệ vẫn hiện trạng thái bình thường (không phải cảnh báo)
    const ok = makeGlassEntry({
        source: "saved", value: "GM-01", display_code: "GM-01", is_glass_master: true,
        price_info: { has_price: true, price: 300000 },
    });
    dlg._render_glass_state(ok, {
        source: "saved",
        price: { has_price: true, price: 300000 },
    });
    assert(ok.$status._text.indexOf("Đã chọn") >= 0, ok.$status._text);
    assert(ok.$price._text.indexOf("300.000") >= 0, ok.$price._text);
});

check("(2b) lỗi API/mạng ô kính (state=error) chưa bấm tính ⇒ trung tính; bấm tính mới hiện", () => {
    const dlg = makeDialog({ attempted: false });
    const entry = makeGlassEntry({
        source: "saved", value: "GM-01", display_code: "GM-01", is_glass_master: true,
        price_info: { state: "error" },
    });
    dlg._render_glass_state(entry, { source: "saved", price: { state: "error" } });
    eq(entry.$price._text, "", "chưa bấm tính ⛔ hiện lỗi mạng/API ngay");
    dlg._mark_calc_attempted();
    dlg._render_glass_state(entry, { source: "saved", price: { state: "error" } });
    assert(entry.$price._text.indexOf("Chưa lấy được giá") >= 0,
        "sau khi bấm tính phải hiện lỗi mạng/API: " + entry.$price._text);
});

check("(2c) SAU khi bấm tính/áp dụng: ô kính chưa chọn / mã sai mới hiện cảnh báo", () => {
    const dlg = makeDialog({ attempted: false });
    const entry = makeGlassEntry({ source: "unselected", display_code: "" });
    dlg._glass_controls = [entry];
    dlg._render_glass_state(entry, { source: "unselected", price: {} });
    eq(entry.$status._text, "", "điều kiện ban đầu: chưa có cảnh báo");
    dlg._mark_calc_attempted();
    eq(dlg._calc_attempted, true);
    assert(entry.$status._text.indexOf("Chưa chọn kính thực tế") >= 0,
        "sau khi bấm tính mới hiện cảnh báo: " + entry.$status._text);
    eq(entry.$status._color, "#a16207", "màu cảnh báo vàng");
});

// ═════════════════════════════════════════════════════════════════════════
// (3) Biến bắt buộc thiếu: chỉ cảnh báo khi bấm tính/áp dụng
// ═════════════════════════════════════════════════════════════════════════
checkAsync("(3a) mở dialog thiếu biến bắt buộc ⇒ im lặng; bấm «Áp dụng» mới cảnh báo, không áp dụng", async () => {
    const ctrl = makeCtrl("");
    const dlg = makeDialog({
        vars: [SIZE_VAR],
        var_controls: [{ var_name: SIZE_VAR.var_name, ctrl }],
    });
    // Chưa bấm gì ⇒ không có cảnh báo nào.
    eq(dlg._missing_required_variables().map((v) => v.var_name), ["chieu_cao"]);
    eq(ALERTS.length, 0, "chưa bấm tính ⇒ không cảnh báo");

    const alerts = withAlertSpy();
    try {
        await dlg._on_primary_action();
        await flush();
    } finally { alerts.restore(); }

    eq(dlg._calc_attempted, true, "bấm Áp dụng ⇒ bật cờ");
    eq(dlg._save_calls, 0, "⛔ ghi dòng khi còn thiếu biến bắt buộc");
    eq(dlg.hidden, 0, "dialog ở lại để người dùng nhập");
    eq(alerts.alerts.length, 1);
    eq(alerts.alerts[0].indicator, "orange");
    assert(alerts.alerts[0].message.indexOf("Chưa áp dụng được") >= 0, alerts.alerts[0].message);
    assert(alerts.alerts[0].message.indexOf("Chiều cao") >= 0,
        "phải nêu tên biến còn thiếu: " + alerts.alerts[0].message);
});

checkAsync("(3b) điền đủ biến + bấm «Áp dụng» ⇒ hết cảnh báo, áp dụng bình thường", async () => {
    const ctrl = makeCtrl("1200");
    const dlg = makeDialog({
        vars: [SIZE_VAR],
        var_controls: [{ var_name: SIZE_VAR.var_name, ctrl }],
        attempted: true,
    });
    eq(dlg._missing_required_variables(), [], "đã có giá trị ⇒ không còn thiếu");
    const alerts = withAlertSpy();
    try {
        await dlg._on_primary_action();
        await flush();
    } finally { alerts.restore(); }
    eq(dlg._save_calls, 1, "đủ thông tin ⇒ ghi dòng");
    eq(dlg.hidden, 1, "áp dụng xong mới đóng dialog");
    assert(!alerts.alerts.some((a) => String(a.message).indexOf("Chưa áp dụng được") >= 0),
        "⛔ còn cảnh báo thiếu thông tin: " + JSON.stringify(alerts.alerts));
});

check("(3c) «Preview tính giá» khi thiếu biến bắt buộc ⇒ bật cờ, nhắc tên biến, VẪN gọi engine", () => {
    const ctrl = makeCtrl("");
    const dlg = makeDialog({
        vars: [SIZE_VAR],
        var_controls: [{ var_name: SIZE_VAR.var_name, ctrl }],
    });
    dlg.child_doc.al_bom = "BOM-1";
    let execCalls = 0;
    dlg._exec_calculate_bom = function () { execCalls += 1; };
    dlg._preview_params = () => ({ al_bom: "BOM-1" });
    dlg._dialog_field_value = (f) => (f === "al_bom" ? "BOM-1" : "");
    const alerts = withAlertSpy();
    let err = null;
    try {
        dlg._run_preview(true);
    } catch (e) {
        err = e;
    }
    try {
        if (err) throw err;
        eq(dlg._calc_attempted, true, "Preview chủ động ⇒ bật cờ");
        eq(execCalls, 1, "Preview vẫn gọi engine như cũ");
        eq(alerts.alerts.length, 1, "phải nhắc biến còn thiếu");
        eq(alerts.alerts[0].indicator, "orange");
        assert(alerts.alerts[0].message.indexOf("Chiều cao") >= 0, alerts.alerts[0].message);
    } finally {
        alerts.restore();
    }
});

// ═════════════════════════════════════════════════════════════════════════
// (4) Kính chưa chọn / mã kính sai khi bấm «Áp dụng»
// ═════════════════════════════════════════════════════════════════════════
checkAsync("(4a) kính đại diện chưa chọn ⇒ «Áp dụng» chặn kèm câu hướng dẫn, không ghi dòng", async () => {
    const entry = makeGlassEntry({ source: "unselected", display_code: "" });
    const dlg = makeDialog({ glass_controls: [entry] });
    const alerts = withAlertSpy();
    try {
        await dlg._on_primary_action();
        await flush();
    } finally { alerts.restore(); }
    eq(dlg._calc_attempted, true);
    eq(dlg._save_calls, 0, "⛔ ghi dòng khi chưa chọn kính thực tế");
    eq(dlg.hidden, 0, "dialog ở lại để người dùng chọn kính");
    eq(alerts.alerts.length, 1);
    eq(alerts.alerts[0].indicator, "orange");
    assert(alerts.alerts[0].message.indexOf("Kính cánh đi") >= 0,
        "phải nêu vị trí kính: " + alerts.alerts[0].message);
    assert(alerts.alerts[0].message.indexOf("chọn kính thực tế") >= 0,
        alerts.alerts[0].message);
});

checkAsync("(4b) chọn kính thực tế hợp lệ rồi «Áp dụng» ⇒ hết chặn", async () => {
    const entry = makeGlassEntry({
        source: "override", value: "GM-01", display_code: "GM-01",
        is_glass_master: true, price_info: { state: "ok", has_price: true, price: 300000 },
    });
    const dlg = makeDialog({ glass_controls: [entry], attempted: true });
    eq(dlg._glass_input_issues(), [], "chọn kính hợp lệ ⇒ không còn lỗi");
    const alerts = withAlertSpy();
    try {
        await dlg._on_primary_action();
        await flush();
    } finally { alerts.restore(); }
    eq(dlg._save_calls, 1);
    eq(dlg.hidden, 1);
    assert(!alerts.alerts.some((a) => String(a.message).indexOf("Chưa áp dụng được") >= 0),
        JSON.stringify(alerts.alerts));
});

checkAsync("(4c) mã kính sai (không có trong danh mục) ⇒ «Áp dụng» chặn kèm hướng dẫn chọn lại", async () => {
    const entry = makeGlassEntry({
        source: "invalid", value: "KHONG-CO", display_code: "KHONG-CO",
        is_glass_master: false,
        price_info: { state: "invalid", message: "Mã kính «KHONG-CO» chưa có trong danh mục kính chuẩn." },
    });
    const dlg = makeDialog({ glass_controls: [entry] });
    const alerts = withAlertSpy();
    try {
        await dlg._on_primary_action();
        await flush();
    } finally { alerts.restore(); }
    eq(dlg._save_calls, 0);
    eq(dlg.hidden, 0);
    eq(alerts.alerts.length, 1);
    assert(alerts.alerts[0].message.indexOf("Kính cánh đi") >= 0, alerts.alerts[0].message);
    assert(alerts.alerts[0].message.indexOf("chọn lại mã kính") >= 0,
        alerts.alerts[0].message);
    // Bản thân ô kính cũng đã hiện cảnh báo vàng sau khi bấm.
    assert(entry.$status._text.length > 0, "ô kính phải hiện cảnh báo sau khi bấm tính");
});

// ═════════════════════════════════════════════════════════════════════════
// (5) Auto-preview nền trả lỗi thiếu dữ liệu ⇒ ẩn trước khi bấm tính
// ═════════════════════════════════════════════════════════════════════════
const RESULT_MISSING_VAR = {
    buckets: {}, cost_template: { GIA_BAN: 0, GIA_VAT: 0 },
    lines: [{ slug: "canh", line_total: 0 }],
    errors: {
        bom_items: {
            "chua_chon_kinh:kinh_canh": "Chưa chọn kính thực tế cho vị trí “Kính cánh đi” nên đang tạm tính 0.",
            "canh__cong_thuc": "Chưa có giá trị cho biến “Chiều cao” (chieu_cao) nên ô này chưa tính được.",
        },
    },
};

check("(5a) auto-preview nền (chưa bấm tính) ⇒ KHÔNG banner/popup lỗi thiếu biến/chưa chọn kính", () => {
    alumglass._calc_err_sig = {};
    const dlg = makeDialog();
    const container = makeContainer();
    const msgs = withMsgprintSpy();
    try {
        dlg._render_result_json(container, JSON.stringify(RESULT_MISSING_VAR), false);
    } finally { msgs.restore(); }
    eq(container._html.indexOf("Tính giá có lỗi"), -1,
        "⛔ banner lỗi khi chưa bấm tính: " + container._html);
    eq(container._html.indexOf("Chưa chọn kính thực tế"), -1,
        "⛔ câu thiếu kính lọt ra: " + container._html);
    eq(container._html.indexOf("Chưa có giá trị cho biến"), -1,
        "⛔ câu thiếu biến lọt ra: " + container._html);
    eq(msgs.msgs.length, 0, "⛔ popup khi auto-preview nền");
});

check("(5b) SAU khi bật cờ tính: cùng kết quả đó hiện đầy đủ cảnh báo", () => {
    alumglass._calc_err_sig = {};
    const dlg = makeDialog({ attempted: true });
    const container = makeContainer();
    const msgs = withMsgprintSpy();
    try {
        dlg._render_result_json(container, JSON.stringify(RESULT_MISSING_VAR), false);
    } finally { msgs.restore(); }
    assert(container._html.indexOf("Tính giá có lỗi") >= 0, container._html);
    assert(container._html.indexOf("Chưa chọn kính thực tế") >= 0, container._html);
    assert(container._html.indexOf("Chưa có giá trị cho biến") >= 0, container._html);
    eq(msgs.msgs.length, 1, "sau khi bấm tính ⇒ có popup cảnh báo");
});

check("(5c) lỗi hệ thống đã lưu khi mở dialog, chưa bấm tính ⇒ trung tính; bật cờ mới hiện khung đỏ", () => {
    const row = {
        name: "QTN-ITEM-ERR-5C", doctype: "Quotation Item", idx: 1,
        al_calc_status: "Failed",
        al_calc_error: "Máy chủ không phản hồi",
        al_bom_result: "",
    };
    const dlg = makeDialog({ child_doc: row });
    dlg._preview_error_html = quotation.quotation.ItemParamDialog.prototype._preview_error_html;
    const msgs = withMsgprintSpy();
    try { dlg._render_preview_panel(); } finally { msgs.restore(); }
    const html = dlg.$container._html;
    assert(html.indexOf("Tính giá thất bại") < 0,
        "⛔ khung đỏ khi mở dialog chưa bấm tính: " + html);
    assert(html.indexOf("Máy chủ không phản hồi") < 0,
        "⛔ câu lỗi hệ thống lộ trước khi bấm tính: " + html);
    assert(html.indexOf("Nhấn nút «Preview tính giá»") >= 0,
        "panel phải giữ trung tính: " + html);
    eq(msgs.msgs.length, 0, "⛔ popup lỗi khi mở dialog");

    // ĐỐI CHỨNG DƯƠNG: đã bấm tính/áp dụng ⇒ mới hiện khung đỏ.
    dlg._mark_calc_attempted();
    dlg._render_preview_panel();
    const html2 = dlg.$container._html;
    assert(html2.indexOf("Tính giá thất bại") >= 0, html2);
    assert(html2.indexOf("Máy chủ không phản hồi") >= 0, html2);
});

check("(5d) Failed do thiếu kính/biến đã lưu, chưa bấm tính ⇒ panel trung tính", () => {
    const row = {
        name: "QTN-ITEM-MISS-5D", doctype: "Quotation Item", idx: 1,
        al_calc_status: "Failed",
        al_calc_error: RESULT_MISSING_VAR.errors.bom_items["chua_chon_kinh:kinh_canh"],
        al_bom_result: JSON.stringify(RESULT_MISSING_VAR),
    };
    const dlg = makeDialog({ child_doc: row });
    dlg._render_preview_panel();
    const html = dlg.$container._html;
    assert(html.indexOf("Tính giá thất bại") < 0, "⛔ khung đỏ khi mở dialog: " + html);
    assert(html.indexOf("Chưa chọn kính thực tế") < 0, html);
    assert(html.indexOf("Nhấn nút «Preview tính giá»") >= 0, html);
});

check("(5e) auto-preview lỗi mạng/hệ thống chưa bấm tính ⇒ trung tính; bấm tính mới khung đỏ", () => {
    const origCall = global.frappe.call;
    global.frappe.call = function (opts) {
        if (opts && typeof opts.error === "function") opts.error(new Error("Máy chủ không phản hồi"));
    };
    try {
        const dlg = makeDialog({ attempted: false });
        dlg._preview_seq = 1;
        dlg.$container = makeContainer();
        dlg._exec_calculate_bom(dlg.$container, 1, false, "", { al_bom: "BOM-1" });
        assert(dlg.$container._html.indexOf("Tính giá thất bại") < 0,
            "auto-preview lỗi mạng ⛔ khung đỏ: " + dlg.$container._html);
        assert(dlg.$container._html.indexOf("Nhấn nút «Preview tính giá»") >= 0,
            "phải giữ trạng thái trung tính: " + dlg.$container._html);

        const dlg2 = makeDialog({ attempted: true });
        dlg2._preview_seq = 2;
        dlg2.$container = makeContainer();
        dlg2._exec_calculate_bom(dlg2.$container, 2, false, "", { al_bom: "BOM-1" });
        assert(dlg2.$container._html.indexOf("Tính giá thất bại") >= 0,
            "sau khi bấm tính phải hiện khung đỏ: " + dlg2.$container._html);
    } finally {
        if (origCall === undefined) delete global.frappe.call;
        else global.frappe.call = origCall;
    }
});

check("(5f) _render_display_model lỗi mạng lúc tự preview ⇒ trung tính; khi bấm tính mới báo đỏ", () => {
    const origCall = global.frappe.call;
    global.frappe.call = function (opts) {
        if (opts && typeof opts.error === "function") opts.error(new Error("Máy chủ không phản hồi"));
    };
    try {
        const dlg = makeDialog({ attempted: false });
        dlg.$container = makeContainer();
        dlg._render_display_model(dlg.$container, "QTN-ITEM-1", false, "{}");
        assert(dlg.$container._html.indexOf("Tính giá thất bại") < 0,
            "tự preview lỗi mạng ⛔ khung đỏ: " + dlg.$container._html);
        assert(dlg.$container._html.indexOf("Nhấn nút «Preview tính giá»") >= 0,
            dlg.$container._html);

        const dlg2 = makeDialog({ attempted: true });
        dlg2.$container = makeContainer();
        dlg2._render_display_model(dlg2.$container, "QTN-ITEM-1", true, "{}");
        assert(dlg2.$container._html.indexOf("Tính giá thất bại") >= 0,
            "bấm tính phải hiện khung đỏ: " + dlg2.$container._html);
    } finally {
        if (origCall === undefined) delete global.frappe.call;
        else global.frappe.call = origCall;
    }
});

// ═════════════════════════════════════════════════════════════════════════
// (6) Reset cờ khi đổi BOM/sản phẩm
// ═════════════════════════════════════════════════════════════════════════
checkAsync("(5g) dòng Failed lỗi hệ thống: bấm «Preview tính giá» mới gọi API và hiện khung đỏ", async () => {
    const row = {
        name: "QTN-ITEM-ERR-5G", doctype: "Quotation Item", idx: 1,
        al_calc_status: "Failed",
        al_calc_error: "Máy chủ không phản hồi",
        al_bom_result: "",
    };
    const dlg = makeDialog({ child_doc: row });
    dlg._preview_params = () => ({ al_bom: "BOM-1" });
    const origCall = global.frappe.call;
    global.frappe.call = function (opts) {
        if (opts && typeof opts.error === "function") opts.error(new Error("Máy chủ không phản hồi"));
    };
    const msgs = withMsgprintSpy();
    try {
        // Mở dialog trước: panel trung tính, chưa gọi API.
        dlg._render_preview_panel();
        assert(dlg.$container._html.indexOf("Tính giá thất bại") < 0,
            "mở dialog ⛔ khung đỏ: " + dlg.$container._html);
        // Bấm «Preview tính giá» (manual=true) ⇒ mới gọi API và hiện lỗi đỏ.
        dlg._run_preview(true);
        await flush();
    } finally {
        if (origCall === undefined) delete global.frappe.call;
        else global.frappe.call = origCall;
        msgs.restore();
    }
    eq(dlg._calc_attempted, true, "bấm Preview ⇒ bật cờ");
    assert(dlg.$container._html.indexOf("Tính giá thất bại") >= 0,
        "bấm Preview lỗi hệ thống phải hiện khung đỏ: " + dlg.$container._html);
    assert(dlg.$container._html.indexOf("Máy chủ không phản hồi") >= 0,
        dlg.$container._html);
});

check("(6a) đổi BOM thật ⇒ reset `_calc_attempted`; chọn lại đúng BOM cũ thì giữ nguyên", () => {
    const dlg = makeDialog({ attempted: true });
    dlg.child_doc.al_bom = "BOM-1";
    dlg._mark_result_stale = () => {};
    dlg._load_variable_set = () => Promise.resolve([]);
    dlg._render_vars_container = () => {};
    dlg._render_bom_info = () => {};
    dlg._schedule_auto_preview = () => {};
    dlg.dialog = {
        get_value(f) { return f === "al_bom" ? "BOM-2" : ""; },
        set_value() {},
    };
    dlg._on_bom_change();
    eq(dlg._calc_attempted, false, "đổi BOM ⇒ tắt cờ cho ngữ cảnh mới");
    eq(dlg.child_doc.al_bom, "BOM-2");

    // Cùng BOM đang giữ ⇒ không phải đổi BOM, không reset cờ.
    const dlg2 = makeDialog({ attempted: true });
    dlg2.child_doc.al_bom = "BOM-1";
    dlg2._mark_result_stale = () => {};
    dlg2.dialog = { get_value(f) { return f === "al_bom" ? "BOM-1" : ""; } };
    dlg2._on_bom_change();
    eq(dlg2._calc_attempted, true, "cùng BOM ⇒ ⛔ reset oan");
});

// ═════════════════════════════════════════════════════════════════════════
// (7) BOMDialog: mở ẩn cảnh báo thiếu dữ liệu; bấm «Áp dụng» mới hiện + chặn
// ═════════════════════════════════════════════════════════════════════════
check("(7a) BOMDialog mở với lỗi thiếu kính/biến ⇒ không banner/popup", () => {
    const bom = new quotation.BOMDialog(
        "new-bom-missing-7a", { al_bom: "BOM-1" }, null);
    bom.dialog = new global.frappe.ui.Dialog({
        fields: [{ fieldname: "result_html", fieldtype: "HTML" }],
    });
    bom._dialog_open = true;
    const msgs = withMsgprintSpy();
    try { bom.render_results(RESULT_MISSING_VAR); } finally { msgs.restore(); }
    const html = String(bom.dialog.values["result_html"] || "");
    eq(html.indexOf("Tính giá có lỗi"), -1, "⛔ banner khi mở: " + html);
    eq(html.indexOf("Chưa chọn kính thực tế"), -1, html);
    eq(html.indexOf("Chưa có giá trị cho biến"), -1, html);
    eq(msgs.msgs.length, 0, "⛔ popup khi mở");
});

check("(7b) BOMDialog bấm «Áp dụng vào dòng» khi còn thiếu dữ liệu ⇒ bật cờ, hiện banner, chặn áp dụng", () => {
    const row = {
        name: "new-bom-apply-7b", doctype: "Quotation Item", idx: 1,
        al_bom: "BOM-1", al_calc_status: "Success", al_bom_result: '{"lines":[]}',
    };
    const frm = { doc: { items: [row] }, dirty() {}, refresh_field() {} };
    const bom = new quotation.BOMDialog(row.name, { al_bom: "BOM-1" }, frm);
    bom.dialog = new global.frappe.ui.Dialog({
        fields: [{ fieldname: "result_html", fieldtype: "HTML" }],
    });
    bom._dialog_open = true;
    bom._result = RESULT_MISSING_VAR;
    let applied = 0;
    const origApply = quotation.quotation._apply_result_to_row;
    quotation.quotation._apply_result_to_row = function () { applied += 1; };
    const msgs = withMsgprintSpy();
    try {
        bom._apply_to_form_row();
    } finally {
        quotation.quotation._apply_result_to_row = origApply;
        msgs.restore();
    }
    eq(bom._calc_attempted, true, "bấm Áp dụng ⇒ bật cờ");
    eq(applied, 0, "⛔ áp dụng kết quả còn lỗi thiếu dữ liệu");
    eq(bom.dialog.hidden, 0, "dialog ở lại để người dùng chữa thông tin");
    const html = String(bom.dialog.values["result_html"] || "");
    assert(html.indexOf("Tính giá có lỗi") >= 0,
        "phải hiện banner cảnh báo đầy đủ: " + html);
    assert(html.indexOf("Chưa chọn kính thực tế") >= 0, html);
    assert(html.indexOf("Chưa có giá trị cho biến") >= 0, html);
});

// ── Tổng kết ─────────────────────────────────────────────────────────────
function printSummary() {
    console.log("\n" + "=".repeat(60));
    console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed +
        "  FAIL: " + failed.length);
    if (failed.length) {
        console.log("  FAILED: " + JSON.stringify(failed));
        process.exit(1);
    }
    console.log("  ALL TESTS PASSED");
}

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
    printSummary();
})();
