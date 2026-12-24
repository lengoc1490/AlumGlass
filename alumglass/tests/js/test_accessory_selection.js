#!/usr/bin/env node
/**
 * Test Node thuần cho §12.2–12.6 — ô «Lựa chọn» trên AL Accessory Item
 * (alumglass/public/js/al_accessory_item.js):
 *   · đổi «Nhóm lựa chọn» gọi API whitelist, lấy danh sách lựa chọn của biến
 *   · load dòng có sẵn nhóm ⇒ set options ngay
 *   · giá trị hiện tại không còn trong danh sách ⇒ xoá
 *   · biến không phải Select ⇒ báo và xoá nhóm/giá trị
 *   · bỏ trống nhóm ⇒ xoá options + giá trị, không gọi API
 *   · đổi nhóm khi API cũ chưa trả ⇒ bỏ kết quả cũ (không đè nhóm mới)
 *   · lỗi mạng/exception ⇒ báo cam, giữ nguyên nhóm/giá trị/options
 *   · API trả {} (biến đã xoá) ⇒ báo rồi mới bỏ nhóm + giá trị
 *   · biến Select chưa khai lựa chọn ⇒ báo, không xoá giá trị cũ im lặng
 *   · dropdown «Nhóm lựa chọn» chỉ lọc biến Select (cả form cha)
 *   · chọn được ngay trên lưới: cập nhật cột lưới + control Select đang mở
 *   · mở form có dòng cũ ⇒ refresh form cha nạp options từng dòng theo nhóm
 *   · thêm dòng mới (items_add) / hàng lưới dựng muộn (grid-row-render)
 *   · nhiều dòng cùng nhóm đang chờ API ⇒ gộp một lượt gọi máy chủ
 *
 * KHÔNG cần site, KHÔNG cần npm — chạy:
 *     node alumglass/tests/js/test_accessory_selection.js
 */
"use strict";

const path = require("path");
const vm = require("vm");

function translate(text) {
    let out = String(text);
    const args = Array.prototype.slice.call(arguments, 1);
    args.forEach((value, index) => {
        out = out.split("{" + index + "}").join(String(value));
    });
    return out;
}

const REGISTERED = {};
const apiCalls = [];
const alerts = [];
const setValueCalls = [];
const formProps = [];
const setQueryCalls = [];
let apiResponses = {};
let apiErrors = {};
let pendingCalls = [];

function makeJq() {
    const jq = {
        length: 0,
        on() { return jq; }, off() { return jq; },
        find() { return jq; }, first() { return jq; },
        append() { return jq; }, prepend() { return jq; },
        attr() { return ""; }, css() { return jq; }, prop() { return jq; },
        text() { return jq; }, html() { return jq; },
        val() { return ""; }, empty() { return jq; }, toggle() { return jq; },
    };
    return jq;
}

const metaRow1 = { options: "" };
const metaRow2 = { options: "" };
const metaMap = { row1: metaRow1, row2: metaRow2 };
const meta_df = metaRow1;
const gridField = { df: { options: "" } };
const gridFormProps = [];
function makeInlineField() {
    return {
        df: { options: "" },
        refreshCount: 0,
        refresh() { this.refreshCount += 1; },
    };
}
const inlineField = makeInlineField();
const inlineField2 = makeInlineField();
const columnRow1 = { df: { options: "" }, field: inlineField };
const columnRow2 = { df: { options: "" }, field: inlineField2 };
const gridRow = {
    docfields: [{ fieldname: "selection_value", options: "" }],
    columns: { selection_value: columnRow1 },
    on_grid_fields_dict: { selection_value: inlineField },
    gridFormProps,
    setFieldProps: [],
    set_field_property(field, prop, value) {
        this.setFieldProps.push([field, prop, value]);
    },
    grid_form: {
        fields_dict: { selection_value: gridField },
        set_df_property(field, prop, value) {
            gridFormProps.push([field, prop, value]);
        },
        refresh_field() {},
    },
    gridRefresh: [],
    refresh_field(field) { this.gridRefresh.push(field); },
};
const gridField2 = { df: { options: "" } };
const gridFormProps2 = [];
const gridRow2 = {
    docfields: [{ fieldname: "selection_value", options: "" }],
    columns: { selection_value: columnRow2 },
    on_grid_fields_dict: { selection_value: inlineField2 },
    setFieldProps: [],
    set_field_property(field, prop, value) {
        this.setFieldProps.push([field, prop, value]);
    },
    grid_form: {
        fields_dict: { selection_value: gridField2 },
        set_df_property(field, prop, value) {
            gridFormProps2.push([field, prop, value]);
        },
        refresh_field() {},
    },
    gridRefresh: [],
    refresh_field(field) { this.gridRefresh.push(field); },
};
const directField = { df: { options: "" } };
const wrapperHandlers = {};
const frmWrapper = {
    off(name) { delete wrapperHandlers[name]; return frmWrapper; },
    on(name, fn) { wrapperHandlers[name] = fn; return frmWrapper; },
    trigger(name, arg) {
        Object.keys(wrapperHandlers).forEach((key) => {
            if (key === name || key.split(".")[0] === name) {
                wrapperHandlers[key]({}, arg);
            }
        });
    },
};
const frm = {
    fields_dict: {
        items: {
            grid: {
                grid_rows_by_docname: { row1: gridRow, row2: gridRow2 },
            },
        },
        selection_value: directField,
    },
    $wrapper: frmWrapper,
    set_df_property(...args) { formProps.push(args); },
    set_query(field, table, fn) { setQueryCalls.push([field, table, fn]); },
    refresh_field() {},
};

const sandbox = {
    __: translate,
    $: makeJq,
    window: null,
    locals: { "AL Accessory Item": {} },
    setTimeout: setTimeout,
    console: console,
    WeakMap: WeakMap,
    frappe: {
        ui: {
            form: {
                on(doctype, handlers) {
                    REGISTERED[doctype] = Object.assign(
                        {}, REGISTERED[doctype] || {}, handlers);
                },
            },
        },
        meta: {
            get_docfield(doctype, fieldname, cdn) {
                return metaMap[cdn] || metaRow1;
            },
        },
        model: {
            set_value(cdt, cdn, field, value) {
                setValueCalls.push([cdt, cdn, field, value]);
                const row = sandbox.locals[cdt] && sandbox.locals[cdt][cdn];
                if (row) row[field] = value;
            },
        },
        call(opts) {
            apiCalls.push(opts);
            if (opts._manual) {
                pendingCalls.push(opts);
                return;
            }
            const response = apiResponses[opts.args.variable];
            if (response === undefined) {
                if (opts.error) opts.error(apiErrors[opts.args.variable]);
                return;
            }
            opts.callback({ message: response });
        },
        show_alert(payload) { alerts.push(payload); },
        msgprint(payload) { alerts.push(payload); },
    },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

const file = path.join(__dirname, "..", "..", "public", "js",
    "al_accessory_item.js");
vm.runInNewContext(require("fs").readFileSync(file, "utf8"), sandbox, {
    filename: file,
});

const CD = "AL Accessory Item";
const sync = sandbox._al_accessory_item_sync_selection;

function resetRow(row, extraRows) {
    const base = Object.assign({
        name: "row1", doctype: CD, parenttype: "AL Accessory Set",
        parentfield: "items", selection_group: "", selection_value: "",
    }, row || {});
    sandbox.locals[CD] = { row1: base };
    sandbox.locals[CD].row2 = Object.assign({
        name: "row2", doctype: CD, parenttype: "AL Accessory Set",
        parentfield: "items", selection_group: "", selection_value: "",
    }, (extraRows && extraRows.row2) || {});
    frm.doc = {
        items: [
            sandbox.locals[CD].row1,
            ...(extraRows && extraRows.row2 ? [sandbox.locals[CD].row2] : []),
        ],
    };
    apiCalls.length = 0;
    alerts.length = 0;
    setValueCalls.length = 0;
    formProps.length = 0;
    setQueryCalls.length = 0;
    gridFormProps.length = 0;
    gridFormProps2.length = 0;
    gridRow.gridRefresh.length = 0;
    gridRow2.gridRefresh.length = 0;
    gridRow.setFieldProps.length = 0;
    gridRow2.setFieldProps.length = 0;
    gridRow.docfields[0].options = "";
    gridRow2.docfields[0].options = "";
    pendingCalls = [];
    apiErrors = {};
    metaRow1.options = "";
    metaRow2.options = "";
    gridField.df.options = "";
    gridField2.df.options = "";
    directField.df.options = "";
    inlineField.df.options = "";
    inlineField2.df.options = "";
    inlineField.refreshCount = 0;
    inlineField2.refreshCount = 0;
    columnRow1.df.options = "";
    columnRow2.df.options = "";
    Object.keys(wrapperHandlers).forEach((key) => {
        delete wrapperHandlers[key];
    });
    // Xoá cache/pending để mỗi ca gọi API đúng như người dùng thật.
    Object.keys(sandbox._AL_ACCESSORY_VAR_CACHE).forEach((key) => {
        delete sandbox._AL_ACCESSORY_VAR_CACHE[key];
    });
    Object.keys(sandbox._AL_ACCESSORY_VAR_PENDING).forEach((key) => {
        delete sandbox._AL_ACCESSORY_VAR_PENDING[key];
    });
    // Dọn bộ gom cảnh báo thụ động của ca trước.
    if (sandbox._AL_ACCESSORY_PASSIVE_WARN_TIMER) {
        clearTimeout(sandbox._AL_ACCESSORY_PASSIVE_WARN_TIMER);
        sandbox._AL_ACCESSORY_PASSIVE_WARN_TIMER = null;
    }
    Object.keys(sandbox._AL_ACCESSORY_PASSIVE_WARN).forEach((key) => {
        delete sandbox._AL_ACCESSORY_PASSIVE_WARN[key];
    });
    sandbox._AL_ACCESSORY_PASSIVE_WARN_ORDER.length = 0;
}

// Xả ngay cảnh báo thụ động đang gom (thay cho hẹn giờ 80ms khi chạy test).
function flushPassiveWarn() {
    sandbox._al_accessory_selection_passive_flush();
}

apiResponses = {
    loai_khoa: {
        var_name: "loai_khoa", var_label: "Loại khóa", var_type: "Select",
        select_options: "Khóa đơn điểm\nKhóa đa điểm",
    },
    loai_ban_le: {
        var_name: "loai_ban_le", var_label: "Loại bản lề",
        var_type: "Select", select_options: "Bản lề Cối\nBản lề 3D",
    },
    chieu_cao: {
        var_name: "chieu_cao", var_label: "Chiều cao", var_type: "Float",
        select_options: "",
    },
    khong_nhan: {
        var_name: "khong_nhan", var_type: "Float", select_options: "",
    },
    chua_co_lua_chon: {
        var_name: "chua_co_lua_chon", var_label: "Loại khóa",
        var_type: "Select", select_options: "",
    },
    bien_xoa: {},
};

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
        throw new Error((msg || "không khớp")
            + "\n        thực tế: " + a + "\n        mong đợi: " + e);
    }
}

check("đổi Nhóm lựa chọn sang biến Select ⇒ gọi API và set options đúng dòng", () => {
    resetRow({ selection_group: "loai_khoa", selection_value: "" });
    sync(frm, CD, "row1");
    eq(apiCalls.length, 1);
    eq(apiCalls[0].method, "alumglass.api.get_accessory_selection_variable");
    eq(apiCalls[0].args, { variable: "loai_khoa" });
    eq(meta_df.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(gridField.df.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(formProps, [["items", "options", "Khóa đơn điểm\nKhóa đa điểm",
        "row1", "selection_value", "row1"]]);
    eq(alerts.length, 0);
    eq(setValueCalls.length, 0);
});

check("load dòng có sẵn nhóm ⇒ set options ngay, giữ giá trị hợp lệ", () => {
    resetRow({ selection_group: "loai_khoa",
        selection_value: "Khóa đa điểm" });
    REGISTERED[CD].form_render(frm, CD, "row1");
    eq(meta_df.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa đa điểm");
    eq(setValueCalls.length, 0);
});

check("giá trị hiện tại không còn trong danh sách ⇒ xoá", () => {
    resetRow({ selection_group: "loai_khoa",
        selection_value: "Khóa ba điểm" });
    sync(frm, CD, "row1");
    eq(sandbox.locals[CD].row1.selection_value, "");
    eq(setValueCalls, [[CD, "row1", "selection_value", ""]]);
    eq(sandbox.locals[CD].row1.selection_group, "loai_khoa");
});

check("biến không phải Select ⇒ báo và xoá nhóm + giá trị, options rỗng", () => {
    resetRow({ selection_group: "chieu_cao", selection_value: "100" });
    sync(frm, CD, "row1");
    eq(meta_df.options, "");
    eq(alerts.length, 1);
    eq(alerts[0].indicator, "orange");
    if (alerts[0].message.indexOf("Biến «Chiều cao» không phải kiểu Danh sách chọn") !== 0) {
        throw new Error("câu báo sai: " + alerts[0].message);
    }
    eq(sandbox.locals[CD].row1.selection_value, "");
    eq(sandbox.locals[CD].row1.selection_group, "");
});

check("bỏ trống nhóm ⇒ xoá options + giá trị, không gọi API", () => {
    resetRow({ selection_group: "", selection_value: "Khóa đơn điểm" });
    sync(frm, CD, "row1");
    eq(apiCalls.length, 0);
    eq(meta_df.options, "");
    eq(sandbox.locals[CD].row1.selection_value, "");
    eq(sandbox.locals[CD].row1.selection_group, "");
    eq(alerts.length, 0);
});

check("F1 — lỗi truyền API ⇒ báo cam, giữ nguyên nhóm/giá trị/options", () => {
    resetRow({ selection_group: "mat_mang",
        selection_value: "Khóa đơn điểm" });
    meta_df.options = "(giữ)";
    gridField.df.options = "(giữ)";
    directField.df.options = "(giữ)";
    sync(frm, CD, "row1");
    eq(apiCalls.length, 1, "chỉ gọi API một lần — ⛔ tự lặp");
    eq(alerts.length, 1);
    eq(alerts[0].indicator, "orange");
    eq(alerts[0].message,
        "Chưa tải được danh sách lựa chọn của biến ở ô «Nhóm lựa chọn» — kiểm tra kết nối rồi thử lại.");
    eq(sandbox.locals[CD].row1.selection_group, "mat_mang");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa đơn điểm");
    eq(meta_df.options, "(giữ)");
    eq(formProps.length, 0);
    eq(setValueCalls.length, 0);
    if (sandbox._AL_ACCESSORY_VAR_CACHE.mat_mang) {
        throw new Error("lỗi mạng ⛔ được ghi nhớ vào cache");
    }
});

check("F1 — API ném exception ⇒ báo cam, giữ nguyên nhóm/giá trị", () => {
    resetRow({ selection_group: "mat_mang2",
        selection_value: "Khóa đơn điểm" });
    const realCall = sandbox.frappe.call;
    sandbox.frappe.call = function () {
        apiCalls.push({ args: { variable: "mat_mang2" } });
        throw new Error("mất mạng");
    };
    try {
        sync(frm, CD, "row1");
    } finally {
        sandbox.frappe.call = realCall;
    }
    eq(alerts.length, 1);
    eq(alerts[0].indicator, "orange");
    eq(sandbox.locals[CD].row1.selection_group, "mat_mang2");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa đơn điểm");
    eq(setValueCalls.length, 0);
});

check("F1 — API trả {} (biến đã xoá) ⇒ báo rồi mới bỏ nhóm + giá trị", () => {
    resetRow({ selection_group: "bien_xoa",
        selection_value: "Khóa đơn điểm" });
    sync(frm, CD, "row1");
    eq(alerts.length, 1);
    eq(alerts[0].indicator, "orange");
    eq(alerts[0].message,
        "Biến ở ô «Nhóm lựa chọn» không còn trong Thư viện biến — mở bộ phụ kiện chọn lại biến đã khai.");
    eq(sandbox.locals[CD].row1.selection_value, "");
    eq(sandbox.locals[CD].row1.selection_group, "");
    eq(meta_df.options, "");
    eq(setValueCalls, [[CD, "row1", "selection_value", ""],
        [CD, "row1", "selection_group", ""]]);
});

check("F1 — biến không Select thiếu nhãn ⇒ câu chung, ⛔ phơi tên biến", () => {
    resetRow({ selection_group: "khong_nhan", selection_value: "100" });
    sync(frm, CD, "row1");
    eq(alerts.length, 1);
    eq(alerts[0].message,
        "Biến ở ô «Nhóm lựa chọn» không phải kiểu Danh sách chọn nên không dùng làm nhóm lựa chọn được. Đã bỏ nhóm lựa chọn của dòng.");
    if (alerts[0].message.indexOf("khong_nhan") >= 0) {
        throw new Error("câu báo phơi tên biến: " + alerts[0].message);
    }
    eq(sandbox.locals[CD].row1.selection_value, "");
    eq(sandbox.locals[CD].row1.selection_group, "");
});

check("F6 — biến Select chưa khai lựa chọn ⇒ báo, giữ giá trị cũ", () => {
    resetRow({ selection_group: "chua_co_lua_chon",
        selection_value: "Khóa cũ" });
    sync(frm, CD, "row1");
    eq(alerts.length, 1);
    eq(alerts[0].indicator, "orange");
    eq(alerts[0].message,
        "Biến «Loại khóa» chưa khai lựa chọn nào trong Thư viện biến — mở biến, thêm bảng «Lựa chọn» rồi chọn lại.");
    eq(meta_df.options, "");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa cũ",
        "⛔ xoá giá trị cũ im lặng");
    eq(setValueCalls.length, 0);
});

check("F7 — lọc «Nhóm lựa chọn» chỉ biến Select (dòng + form cha)", () => {
    resetRow({ selection_group: "loai_khoa", selection_value: "" });
    sync(frm, CD, "row1");
    const call = setQueryCalls[setQueryCalls.length - 1];
    if (!call) throw new Error("chưa gọi frm.set_query cho selection_group");
    eq(call[0], "selection_group");
    eq(call[1], "items");
    eq(call[2](), { filters: { var_type: "Select" } });
    setQueryCalls.length = 0;
    REGISTERED["AL Accessory Set"].refresh(frm);
    eq(setQueryCalls.length, 1);
    eq(setQueryCalls[0][0], "selection_group");
    eq(setQueryCalls[0][1], "items");
    eq(setQueryCalls[0][2](), { filters: { var_type: "Select" } });
});

check("đổi nhóm lúc API cũ chưa trả ⇒ bỏ kết quả cũ, không đè nhóm mới", () => {
    resetRow({ selection_group: "loai_khoa", selection_value: "" });
    apiCalls.length = 0;
    // Bắt frappe.call giữ callback lại để mô phỏng mạng chậm.
    const realCall = sandbox.frappe.call;
    pendingCalls = [];
    sandbox.frappe.call = function (opts) {
        apiCalls.push(opts);
        pendingCalls.push(opts);
    };
    try {
        sync(frm, CD, "row1");
        eq(pendingCalls.length, 1);
        // Người dùng đổi sang nhóm khác trước khi API đầu trả về.
        sandbox.locals[CD].row1.selection_group = "loai_ban_le";
        // API cũ trả về.
        pendingCalls[0].callback({ message: apiResponses.loai_khoa });
        eq(meta_df.options, "");
        eq(sandbox.locals[CD].row1.selection_group, "loai_ban_le");
    } finally {
        sandbox.frappe.call = realCall;
    }
});

check("đăng ký handler selection_group + form_render + refresh", () => {
    const handlers = REGISTERED[CD];
    if (!handlers) throw new Error("chưa đăng ký handler cho AL Accessory Item");
    ["form_render", "refresh", "selection_group", "qty_formula"].forEach((name) => {
        if (typeof handlers[name] !== "function") {
            throw new Error("thiếu handler " + name);
        }
    });
});

check("cache biến theo tên ⇒ đổi lại cùng nhóm không gọi API lần hai", () => {
    resetRow({ selection_group: "loai_khoa", selection_value: "" });
    sync(frm, CD, "row1");
    eq(apiCalls.length, 1);
    sync(frm, CD, "row1");
    eq(apiCalls.length, 1);
});

check("F10 — lỗi PermissionError từ máy chủ ⇒ hiện câu quyền, giữ nguyên nhóm/giá trị/options", () => {
    resetRow({ selection_group: "bi_chan_quyen",
        selection_value: "Khóa đơn điểm" });
    meta_df.options = "(giữ)";
    gridField.df.options = "(giữ)";
    directField.df.options = "(giữ)";
    apiErrors.bi_chan_quyen = {
        exc: "frappe.exceptions.PermissionError: Bạn không có quyền xem danh sách lựa chọn của biến này — nhờ quản trị cấp quyền rồi chọn lại.",
        _server_messages: JSON.stringify([
            JSON.stringify({ message: "<p>Bạn không có quyền xem danh sách lựa chọn của biến này — nhờ quản trị cấp quyền rồi chọn lại.</p>" }),
        ]),
    };
    sync(frm, CD, "row1");
    eq(alerts.length, 1);
    eq(alerts[0].indicator, "orange");
    eq(alerts[0].message,
        "Bạn không có quyền xem danh sách lựa chọn của biến này — nhờ quản trị cấp quyền rồi chọn lại.");
    if (alerts[0].message.indexOf("kiểm tra kết nối") >= 0) {
        throw new Error("lỗi quyền bị báo nhầm thành lỗi kết nối: " + alerts[0].message);
    }
    eq(sandbox.locals[CD].row1.selection_group, "bi_chan_quyen");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa đơn điểm");
    eq(meta_df.options, "(giữ)");
    eq(formProps.length, 0);
    eq(setValueCalls.length, 0);
});

check("F10 — câu lỗi máy chủ khác (đọc được) ⇒ hiện đúng câu đó, không nói kiểm tra kết nối", () => {
    resetRow({ selection_group: "loi_may_chu",
        selection_value: "Khóa đơn điểm" });
    apiErrors.loi_may_chu = {
        _server_messages: JSON.stringify([
            JSON.stringify({ message: "<p>Máy chủ đang bảo trì — thử lại sau ít phút.</p>" }),
        ]),
    };
    sync(frm, CD, "row1");
    eq(alerts.length, 1);
    eq(alerts[0].message, "Máy chủ đang bảo trì — thử lại sau ít phút.");
    eq(sandbox.locals[CD].row1.selection_group, "loi_may_chu");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa đơn điểm");
});

check("F11 — biến chưa có lựa chọn không cache ⇒ chọn lại gọi API tươi và nạp dropdown", () => {
    resetRow({ selection_group: "bien_cho_lua_chon", selection_value: "" });
    apiResponses.bien_cho_lua_chon = {
        var_name: "bien_cho_lua_chon", var_label: "Loại khóa",
        var_type: "Select", select_options: "",
    };
    sync(frm, CD, "row1");
    eq(apiCalls.length, 1);
    eq(alerts.length, 1);
    eq(alerts[0].message,
        "Biến «Loại khóa» chưa khai lựa chọn nào trong Thư viện biến — mở biến, thêm bảng «Lựa chọn» rồi chọn lại.");
    eq(meta_df.options, "");
    if (sandbox._AL_ACCESSORY_VAR_CACHE.bien_cho_lua_chon) {
        throw new Error("biến chưa có lựa chọn ⛔ được ghi vào cache");
    }
    // Người dùng bổ sung lựa chọn ở Thư viện biến rồi chọn lại cùng biến.
    apiResponses.bien_cho_lua_chon = {
        var_name: "bien_cho_lua_chon", var_label: "Loại khóa",
        var_type: "Select", select_options: "Khóa đơn điểm\nKhóa đa điểm",
    };
    sync(frm, CD, "row1");
    eq(apiCalls.length, 2);
    eq(meta_df.options, "Khóa đơn điểm\nKhóa đa điểm");
});

check("lưới sửa trực tiếp — options vào cột lưới + control Select đang mở", () => {
    resetRow({ selection_group: "loai_khoa", selection_value: "" });
    sync(frm, CD, "row1");
    eq(columnRow1.df.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(inlineField.df.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(gridRow.docfields[0].options, "Khóa đơn điểm\nKhóa đa điểm");
    if (inlineField.refreshCount < 1) {
        throw new Error("control Select trong lưới chưa được vẽ lại");
    }
    eq(alerts.length, 0);
    eq(setValueCalls.length, 0);
});

check("mở form có dòng cũ ⇒ refresh nạp options, giữ giá trị hợp lệ", () => {
    resetRow({ selection_group: "loai_khoa",
        selection_value: "Khóa đa điểm" });
    REGISTERED["AL Accessory Set"].refresh(frm);
    eq(apiCalls.length, 1);
    eq(apiCalls[0].args, { variable: "loai_khoa" });
    eq(metaRow1.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(columnRow1.df.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(inlineField.df.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa đa điểm");
    eq(setValueCalls.length, 0);
    eq(alerts.length, 0);
});

check("refresh nhiều dòng khác nhóm ⇒ options riêng từng dòng, không lẫn", () => {
    resetRow({ selection_group: "loai_khoa",
        selection_value: "Khóa đơn điểm" }, {
        row2: { selection_group: "loai_ban_le",
            selection_value: "Bản lề 3D" },
    });
    REGISTERED["AL Accessory Set"].refresh(frm);
    eq(apiCalls.length, 2);
    eq(metaRow1.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(metaRow2.options, "Bản lề Cối\nBản lề 3D");
    eq(inlineField.df.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(inlineField2.df.options, "Bản lề Cối\nBản lề 3D");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa đơn điểm");
    eq(sandbox.locals[CD].row2.selection_value, "Bản lề 3D");
    eq(setValueCalls.length, 0);
    eq(alerts.length, 0);
});

check("thêm dòng mới (items_add) ⇒ nạp options ngay theo nhóm dòng mới", () => {
    resetRow({}, { row2: { selection_group: "loai_ban_le",
        selection_value: "" } });
    REGISTERED["AL Accessory Set"].items_add(frm, CD, "row2");
    eq(apiCalls.length, 1);
    eq(apiCalls[0].args, { variable: "loai_ban_le" });
    eq(metaRow2.options, "Bản lề Cối\nBản lề 3D");
    eq(columnRow2.df.options, "Bản lề Cối\nBản lề 3D");
    eq(inlineField2.df.options, "Bản lề Cối\nBản lề 3D");
    eq(alerts.length, 0);
});

check("hàng lưới dựng muộn (grid-row-render) ⇒ nhận options ngay", () => {
    resetRow({ selection_group: "loai_khoa", selection_value: "" });
    REGISTERED["AL Accessory Set"].refresh(frm);
    sandbox.locals[CD].row2.selection_group = "loai_ban_le";
    frm.$wrapper.trigger("grid-row-render",
        { doc: sandbox.locals[CD].row2 });
    eq(apiCalls.length, 2);
    eq(metaRow2.options, "Bản lề Cối\nBản lề 3D");
    eq(inlineField2.df.options, "Bản lề Cối\nBản lề 3D");
    eq(alerts.length, 0);
});

check("nhiều dòng cùng nhóm đang chờ API ⇒ chỉ gọi máy chủ một lần", () => {
    resetRow({ selection_group: "loai_khoa", selection_value: "" }, {
        row2: { selection_group: "loai_khoa", selection_value: "" },
    });
    const realCall = sandbox.frappe.call;
    pendingCalls = [];
    sandbox.frappe.call = function (opts) {
        apiCalls.push(opts);
        pendingCalls.push(opts);
    };
    try {
        sync(frm, CD, "row1");
        sync(frm, CD, "row2");
        eq(apiCalls.length, 1);
        eq(pendingCalls.length, 1);
        pendingCalls[0].callback({ message: apiResponses.loai_khoa });
        eq(metaRow1.options, "Khóa đơn điểm\nKhóa đa điểm");
        eq(metaRow2.options, "Khóa đơn điểm\nKhóa đa điểm");
        eq(inlineField.df.options, "Khóa đơn điểm\nKhóa đa điểm");
        eq(inlineField2.df.options, "Khóa đơn điểm\nKhóa đa điểm");
        eq(alerts.length, 0);
    } finally {
        sandbox.frappe.call = realCall;
    }
});

check("đăng ký handler form cha: refresh + items_add", () => {
    const handlers = REGISTERED["AL Accessory Set"];
    if (!handlers) throw new Error("chưa đăng ký handler cho AL Accessory Set");
    ["refresh", "items_add"].forEach((name) => {
        if (typeof handlers[name] !== "function") {
            throw new Error("thiếu handler " + name);
        }
    });
});

// ── Chế độ THỤ ĐỘNG (UX1 chặn): mở form/lưới vẽ lại/thêm dòng ⛔ được xoá
//    dữ liệu cũ và ⛔ bật cảnh báo lặp cho từng dòng ──────────────────────
check("thụ động — mở form dòng cũ có biến đã xoá ⇒ giữ nguyên, gộp cảnh báo nêu tên dòng", () => {
    resetRow({
        item_code: "PK-A", selection_group: "bien_xoa",
        selection_value: "Khóa đơn điểm",
    }, {
        row2: {
            item_code: "PK-B", selection_group: "bien_xoa",
            selection_value: "Khóa đơn điểm",
        },
    });
    REGISTERED["AL Accessory Set"].refresh(frm);
    flushPassiveWarn();
    eq(sandbox.locals[CD].row1.selection_group, "bien_xoa",
        "⛔ tự xoá nhóm của dòng cũ");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa đơn điểm",
        "⛔ tự xoá giá trị của dòng cũ");
    eq(sandbox.locals[CD].row2.selection_group, "bien_xoa");
    eq(sandbox.locals[CD].row2.selection_value, "Khóa đơn điểm");
    eq(setValueCalls.length, 0, "chế độ thụ động ⛔ gọi set_value");
    eq(alerts.length, 1, "phải gộp thành MỘT cảnh báo cho cả hai dòng");
    eq(alerts[0].indicator, "orange");
    if (alerts[0].message.indexOf("PK-A") < 0
            || alerts[0].message.indexOf("PK-B") < 0) {
        throw new Error("cảnh báo phải nêu tên dòng: " + alerts[0].message);
    }
    if (alerts[0].message.indexOf("không còn trong Thư viện biến") < 0
            || alerts[0].message.indexOf("giữ nguyên") < 0) {
        throw new Error("câu cảnh báo chưa rõ: " + alerts[0].message);
    }
    if (alerts[0].message.indexOf("bien_xoa") >= 0) {
        throw new Error("⛔ phơi mã biến thô: " + alerts[0].message);
    }
});

check("thụ động — giá trị lạ + biến chưa khai lựa chọn ⇒ giữ nguyên, gộp chung một cảnh báo", () => {
    resetRow({
        item_code: "PK-A", selection_group: "loai_khoa",
        selection_value: "Khóa ba điểm",
    }, {
        row2: {
            item_code: "PK-B", selection_group: "chua_co_lua_chon",
            selection_value: "Khóa cũ",
        },
    });
    REGISTERED["AL Accessory Set"].refresh(frm);
    flushPassiveWarn();
    eq(metaRow1.options, "Khóa đơn điểm\nKhóa đa điểm",
        "dòng biến Select vẫn phải nạp options");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa ba điểm",
        "giá trị lạ phải được giữ nguyên ở chế độ thụ động");
    eq(sandbox.locals[CD].row1.selection_group, "loai_khoa");
    eq(sandbox.locals[CD].row2.selection_value, "Khóa cũ");
    eq(sandbox.locals[CD].row2.selection_group, "chua_co_lua_chon");
    eq(setValueCalls.length, 0, "chế độ thụ động ⛔ gọi set_value");
    eq(alerts.length, 1, "hai vấn đề của hai dòng phải gộp một cảnh báo");
    const msg = alerts[0].message;
    if (msg.indexOf("PK-A") < 0 || msg.indexOf("PK-B") < 0) {
        throw new Error("cảnh báo phải nêu tên dòng: " + msg);
    }
    if (msg.indexOf("giá trị lựa chọn không còn trong danh sách") < 0
            || msg.indexOf("chưa khai lựa chọn nào") < 0) {
        throw new Error("cảnh báo thiếu vấn đề: " + msg);
    }
});

check("thụ động — biến không phải Select ⇒ giữ nguyên nhóm/giá trị, ⛔ set_value", () => {
    resetRow({
        item_code: "PK-C", selection_group: "chieu_cao",
        selection_value: "100",
    });
    REGISTERED["AL Accessory Set"].refresh(frm);
    flushPassiveWarn();
    eq(sandbox.locals[CD].row1.selection_group, "chieu_cao",
        "⛔ xoá nhóm khi mở form");
    eq(sandbox.locals[CD].row1.selection_value, "100",
        "⛔ xoá giá trị khi mở form");
    eq(setValueCalls.length, 0);
    eq(alerts.length, 1);
    if (alerts[0].message.indexOf("PK-C") < 0
            || alerts[0].message.indexOf("không phải kiểu Danh sách chọn") < 0) {
        throw new Error("cảnh báo sai: " + alerts[0].message);
    }
    if (alerts[0].message.indexOf("chieu_cao") >= 0) {
        throw new Error("⛔ phơi mã biến thô: " + alerts[0].message);
    }
});

check("thụ động — mở form có dòng hợp lệ + dòng lỗi ⇒ dòng hợp lệ vẫn nạp options", () => {
    resetRow({
        item_code: "PK-OK", selection_group: "loai_khoa",
        selection_value: "Khóa đơn điểm",
    }, {
        row2: {
            item_code: "PK-LOI", selection_group: "loai_ban_le",
            selection_value: "Bản lề lạ",
        },
    });
    REGISTERED["AL Accessory Set"].refresh(frm);
    flushPassiveWarn();
    eq(metaRow1.options, "Khóa đơn điểm\nKhóa đa điểm");
    eq(metaRow2.options, "Bản lề Cối\nBản lề 3D");
    eq(sandbox.locals[CD].row2.selection_value, "Bản lề lạ",
        "giá trị lạ phải được giữ nguyên");
    eq(setValueCalls.length, 0);
    eq(alerts.length, 1);
    if (alerts[0].message.indexOf("PK-LOI") < 0
            || alerts[0].message.indexOf("PK-OK") >= 0) {
        throw new Error("chỉ dòng lỗi được nêu tên: " + alerts[0].message);
    }
});

check("thụ động — items_add dòng chép có biến đã xoá ⇒ giữ dữ liệu dòng chép", () => {
    resetRow({
        item_code: "PK-GOC", selection_group: "loai_khoa",
        selection_value: "Khóa đơn điểm",
    }, {
        row2: {
            item_code: "PK-CHEP", selection_group: "bien_xoa",
            selection_value: "Khóa đơn điểm",
        },
    });
    REGISTERED["AL Accessory Set"].items_add(frm, CD, "row2");
    flushPassiveWarn();
    eq(sandbox.locals[CD].row2.selection_group, "bien_xoa",
        "⛔ xoá nhóm của dòng chép");
    eq(sandbox.locals[CD].row2.selection_value, "Khóa đơn điểm",
        "⛔ xoá giá trị của dòng chép");
    eq(setValueCalls.length, 0);
    eq(alerts.length, 1);
    if (alerts[0].message.indexOf("PK-CHEP") < 0) {
        throw new Error("cảnh báo phải nêu tên dòng chép: " + alerts[0].message);
    }
});

check("thụ động — grid-row-render dòng có giá trị lạ ⇒ giữ nguyên, ⛔ set_value", () => {
    resetRow({
        item_code: "PK-GOC", selection_group: "loai_khoa",
        selection_value: "",
    });
    REGISTERED["AL Accessory Set"].refresh(frm);
    flushPassiveWarn();
    alerts.length = 0;
    sandbox.locals[CD].row2.item_code = "PK-VE";
    sandbox.locals[CD].row2.selection_group = "loai_ban_le";
    sandbox.locals[CD].row2.selection_value = "Bản lề lạ";
    frm.$wrapper.trigger("grid-row-render",
        { doc: sandbox.locals[CD].row2 });
    flushPassiveWarn();
    eq(metaRow2.options, "Bản lề Cối\nBản lề 3D");
    eq(sandbox.locals[CD].row2.selection_value, "Bản lề lạ");
    eq(setValueCalls.length, 0);
    eq(alerts.length, 1);
});

check("chủ động — đổi Nhóm lựa chọn sang biến đã xoá ⇒ vẫn xoá nhóm + giá trị như cũ", () => {
    resetRow({
        item_code: "PK-A", selection_group: "loai_khoa",
        selection_value: "Khóa đơn điểm",
    });
    REGISTERED[CD].selection_group(frm, CD, "row1");
    // Đổi sang nhóm khác: người dùng chủ động ⇒ được phép xoá dữ liệu cũ.
    sandbox.locals[CD].row1.selection_group = "bien_xoa";
    REGISTERED[CD].selection_group(frm, CD, "row1");
    eq(sandbox.locals[CD].row1.selection_group, "");
    eq(sandbox.locals[CD].row1.selection_value, "");
    eq(alerts.length, 1);
    if (alerts[0].message.indexOf("không còn trong Thư viện biến") < 0) {
        throw new Error("câu báo sai: " + alerts[0].message);
    }
    eq(setValueCalls, [
        [CD, "row1", "selection_value", ""],
        [CD, "row1", "selection_group", ""],
    ]);
});

check("chủ động — đổi sang nhóm khác có giá trị lạ ⇒ xoá giá trị, giữ nhóm; chọn lại nhóm cũ giá trị hợp lệ thì giữ", () => {
    resetRow({
        item_code: "PK-A", selection_group: "loai_khoa",
        selection_value: "Khóa ba điểm",
    });
    REGISTERED[CD].selection_group(frm, CD, "row1");
    eq(sandbox.locals[CD].row1.selection_group, "loai_khoa");
    eq(sandbox.locals[CD].row1.selection_value, "");
    eq(setValueCalls, [[CD, "row1", "selection_value", ""]]);

    resetRow({
        item_code: "PK-B", selection_group: "loai_khoa",
        selection_value: "Khóa đơn điểm",
    });
    REGISTERED[CD].selection_group(frm, CD, "row1");
    eq(sandbox.locals[CD].row1.selection_value, "Khóa đơn điểm",
        "chọn lại đúng nhóm cũ, giá trị còn hợp lệ thì ⛔ xoá");
    eq(setValueCalls.length, 0);
});

check("chủ động — xoá trống Nhóm lựa chọn ⇒ xoá ô Lựa chọn như cũ", () => {
    resetRow({
        item_code: "PK-A", selection_group: "",
        selection_value: "Khóa đơn điểm",
    });
    REGISTERED[CD].selection_group(frm, CD, "row1");
    eq(apiCalls.length, 0);
    eq(sandbox.locals[CD].row1.selection_value, "");
    eq(setValueCalls, [[CD, "row1", "selection_value", ""]]);
    eq(alerts.length, 0);
});

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length)
    + "  PASS: " + passed + "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
