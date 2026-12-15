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

const meta_df = { options: "" };
const gridField = { df: { options: "" } };
const gridFormProps = [];
const gridRow = {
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
const directField = { df: { options: "" } };
const frm = {
    fields_dict: {
        items: { grid: { grid_rows_by_docname: { row1: gridRow } } },
        selection_value: directField,
    },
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
                return meta_df;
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

function resetRow(row) {
    sandbox.locals[CD] = { row1: Object.assign({
        name: "row1", parentfield: "items",
        selection_group: "", selection_value: "",
    }, row || {}) };
    apiCalls.length = 0;
    alerts.length = 0;
    setValueCalls.length = 0;
    formProps.length = 0;
    setQueryCalls.length = 0;
    gridFormProps.length = 0;
    gridRow.gridRefresh.length = 0;
    pendingCalls = [];
    apiErrors = {};
    meta_df.options = "";
    gridField.df.options = "";
    directField.df.options = "";
    // Xoá cache để mỗi ca gọi API đúng như người dùng thật.
    Object.keys(sandbox._AL_ACCESSORY_VAR_CACHE).forEach((key) => {
        delete sandbox._AL_ACCESSORY_VAR_CACHE[key];
    });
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

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length)
    + "  PASS: " + passed + "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
