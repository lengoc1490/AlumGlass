#!/usr/bin/env node
/**
 * Test Node thuần cho `alumglass/al_master_data/doctype/al_formula_field/al_formula_field.js`
 * (ô Fieldname dạng Select nạp động + bảng tuỳ chọn khung soạn công thức).
 *
 * Không cần site — chạy:
 *     node alumglass/tests/js/test_formula_field_options.js
 */
"use strict";

const path = require("path");
const MODULE_PATH = path.join(
    __dirname, "..", "..", "al_master_data", "doctype", "al_formula_field", "al_formula_field.js");

const WIDGET_CATALOG = [
    {
        widget: "height",
        widget_label: "Chiều cao khung công thức",
        widget_type: "Text",
        description: "Chiều cao khung soạn công thức.",
        default_value: "70px",
    },
    {
        widget: "show_toolbar",
        widget_label: "Hiện thanh công cụ",
        widget_type: "Boolean",
        description: "Hiện thanh công cụ nhỏ.",
        default_value: "",
    },
    {
        widget: "show_preview",
        widget_label: "Hiện thanh xem kết quả",
        widget_type: "Boolean",
        description: "Hiện thanh xem kết quả.",
        default_value: "",
    },
];

const handlers = {};
const alerts = [];
let msgprintCall = null;
let fieldOptionsHandler = null;
let fieldOptionsCalls = 0;
let widgetHandler = function () {
    return Promise.resolve({ message: WIDGET_CATALOG });
};
let widgetCalls = 0;

global.__ = function (s) { return String(s); };
global.frappe = {
    ui: {
        form: {
            on: function (doctype, map) {
                handlers[doctype] = Object.assign(handlers[doctype] || {}, map);
            },
        },
    },
    call: function (opts) {
        if (String(opts.method || "").indexOf("get_formula_field_widgets") !== -1) {
            widgetCalls += 1;
            return widgetHandler(opts);
        }
        fieldOptionsCalls += 1;
        return fieldOptionsHandler(opts);
    },
    show_alert: function (opts) { alerts.push(opts); },
    msgprint: function (opts) {
        msgprintCall = opts;
        return { hide: function () {} };
    },
    throw: function (message) {
        throw new Error(message);
    },
};

const api = require(MODULE_PATH);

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
function checkAsync(name, fn) { asyncChecks.push([name, fn]); }

function eq(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) {
        throw new Error((msg || "không khớp")
            + "\n        thực tế: " + a + "\n        mong đợi: " + e);
    }
}

function settle() {
    return new Promise(function (resolve) { setImmediate(resolve); });
}

function fakeFrm(doc) {
    const calls = [];
    return {
        doc: doc,
        calls: calls,
        fields_dict: {},
        set_df_property: function (field, prop, value) {
            calls.push([field, prop, value]);
        },
        refresh_field: function () {},
        set_value: function (field, value) {
            this.doc[field] = value;
            calls.push(["set_value", field, value]);
        },
        add_child: function (table, row) {
            if (!Array.isArray(this.doc[table])) this.doc[table] = [];
            this.doc[table].push(Object.assign({}, row));
            calls.push(["add_child", table]);
        },
    };
}

check("mergeOptions — nối xuống dòng, bỏ rỗng, bỏ trùng, giữ thứ tự", () => {
    eq(api.mergeOptions(["width", " height ", "", "width", "qty"]),
        "width\nheight\nqty");
    eq(api.mergeOptions(null), "");
    eq(api.mergeOptions([]), "");
});

check("isValidOption — rỗng hợp lệ; giá trị ngoài danh sách không hợp lệ", () => {
    eq(api.isValidOption(["width", "height"], "width"), true);
    eq(api.isValidOption(["width"], " height "), false);
    eq(api.isValidOption(["width"], ""), true);
    eq(api.isValidOption([], undefined), true);
    eq(api.isValidOption([], "width"), false);
});

check("errorMessage — lấy câu tiếng Việt từ _server_messages", () => {
    const error = {
        _server_messages: JSON.stringify([
            JSON.stringify({ message: "Không có bảng con \"abc\" trên bảng dữ liệu." }),
        ]),
    };
    eq(api.errorMessage(error),
        "Không có bảng con \"abc\" trên bảng dữ liệu.");
    // jqXHR lỗi HTTP: thông điệp nằm ở responseJSON._server_messages.
    const httpError = {
        responseJSON: {
            _server_messages: JSON.stringify([
                JSON.stringify({ message: "Bảng dữ liệu không tồn tại — chọn lại." }),
            ]),
        },
    };
    eq(api.errorMessage(httpError),
        "Bảng dữ liệu không tồn tại — chọn lại.");
    // Không có câu của máy chủ ⇒ câu hướng dẫn chung, ⛔ phơi mã kỹ thuật.
    const fallback = api.errorMessage({});
    if (!fallback || fallback.indexOf("Không lấy được") === -1) {
        throw new Error("câu dự phòng không đúng: " + fallback);
    }
});

check("widgetRowsFromCatalog — đủ danh mục, mặc định chưa bật, giữ giá trị gợi ý", () => {
    const rows = api.widgetRowsFromCatalog(WIDGET_CATALOG);
    eq(rows.map((r) => r.widget),
        ["height", "show_toolbar", "show_preview"]);
    eq(rows.map((r) => r.enabled), [0, 0, 0]);
    eq(rows.map((r) => r.value),
        ["70px", "", ""]);
    eq(rows.map((r) => r.widget_label),
        ["Chiều cao khung công thức", "Hiện thanh công cụ", "Hiện thanh xem kết quả"]);
});

check("nextWidgetRow — chọn tuỳ chọn kế tiếp chưa có trong bảng", () => {
    const row = api.nextWidgetRow(
        WIDGET_CATALOG,
        [{ widget: "height" }, { widget: "" }]);
    eq(row && row.widget, "show_toolbar");
    eq(row && row.value, "");
    eq(api.nextWidgetRow(WIDGET_CATALOG,
        [{ widget: "height" }, { widget: "show_toolbar" }, { widget: "show_preview" }]),
    null);
});

checkAsync("ensureWidgets — form mới nạp đủ dòng widget từ danh mục", async () => {
    const frm = fakeFrm({
        target_doctype: "", child_table: "", editor_widgets: [],
    });
    const loaded = await api.ensureWidgets(frm);
    eq(loaded, true);
    eq(frm.doc.editor_widgets.length, WIDGET_CATALOG.length);
    eq(frm.doc.editor_widgets.map((r) => r.widget_label),
        ["Chiều cao khung công thức", "Hiện thanh công cụ", "Hiện thanh xem kết quả"]);
});

checkAsync("ensureWidgets — bản ghi đã có dòng thì giữ nguyên, không ghi đè", async () => {
    const existing = [{ widget: "height", enabled: 1, value: "99px" }];
    const frm = fakeFrm({
        target_doctype: "AL Bom Set", child_table: "items",
        editor_widgets: existing,
    });
    const loaded = await api.ensureWidgets(frm);
    eq(loaded, false);
    eq(frm.doc.editor_widgets, existing);
});

checkAsync("editor_widgets_add — Thêm dòng gán tuỳ chọn kế tiếp, không bắt chọn mã", async () => {
    const frm = fakeFrm({
        editor_widgets: [{ widget: "height" }, { widget: "show_toolbar" }],
    });
    global.locals = { "AL Formula Field": { new1: {} } };
    const picked = await api.handleWidgetRowAdd(frm, "AL Formula Field", "new1");
    eq(picked && picked.widget, "show_preview");
    eq(global.locals["AL Formula Field"].new1.widget_label, "Hiện thanh xem kết quả");
    eq(global.locals["AL Formula Field"].new1.widget_type, "Boolean");
});

checkAsync("editor_widgets_add — thêm khi đã đủ danh mục thì gỡ dòng, báo người dùng", async () => {
    const rows = WIDGET_CATALOG.map((w) => ({ widget: w.widget }));
    const frm = fakeFrm({ editor_widgets: rows });
    global.locals = { "AL Formula Field": { new2: { name: "new2" } } };
    const picked = await api.handleWidgetRowAdd(frm, "AL Formula Field", "new2");
    eq(picked, null);
    eq(frm.doc.editor_widgets.length, WIDGET_CATALOG.length);
});

checkAsync("lỗi nạp danh mục widget — báo cam kèm nút Thử lại, chặn lưu khi bảng rỗng", async () => {
    api._resetWidgetCatalogCache();
    widgetHandler = function () { return Promise.reject(new Error("mất mạng")); };
    const frm = fakeFrm({
        target_doctype: "", child_table: "", editor_widgets: [],
    });
    msgprintCall = null;
    const loaded = await api.ensureWidgets(frm);
    eq(loaded, false);
    eq(frm.doc.editor_widgets.length, 0);
    if (!msgprintCall
            || msgprintCall.title.indexOf("tuỳ chọn khung soạn") === -1) {
        throw new Error("không hiện hộp báo lỗi nạp danh mục tuỳ chọn");
    }
    eq(msgprintCall.indicator, "orange");
    eq(msgprintCall.primary_action && msgprintCall.primary_action.label, "Thử lại");
    if (!msgprintCall.message
            || msgprintCall.message.indexOf("Không lấy được danh sách tuỳ chọn") === -1) {
        throw new Error("câu báo lỗi không rõ: " + msgprintCall.message);
    }
    // Bảng còn rỗng vì nạp lỗi ⇒ chặn Lưu kèm câu hướng dẫn thử lại.
    let blocked = null;
    try {
        handlers["AL Formula Field"].validate(frm);
    } catch (err) {
        blocked = err;
    }
    if (!blocked || blocked.message.indexOf("chưa thể lưu") === -1) {
        throw new Error("không chặn lưu khi bảng tuỳ chọn rỗng vì nạp lỗi");
    }

    // Bấm Thử lại: lần này API trả danh mục ⇒ nạp đủ dòng, hết bị chặn lưu.
    widgetHandler = function () {
        return Promise.resolve({ message: WIDGET_CATALOG });
    };
    msgprintCall.primary_action.action();
    await settle();
    await settle();
    eq(frm.doc.editor_widgets.length, WIDGET_CATALOG.length);
    eq(api.widgetLoadBlockMessage(frm), "");
    handlers["AL Formula Field"].validate(frm);
});

checkAsync("Thêm dòng lỗi nạp danh mục — giữ dòng, báo cam kèm Thử lại, thử lại gán được", async () => {
    api._resetWidgetCatalogCache();
    widgetHandler = function () { return Promise.reject({}); };
    const row = { name: "new3" };
    const frm = fakeFrm({ editor_widgets: [row] });
    let removed = 0;
    frm.fields_dict = {
        editor_widgets: {
            grid: {
                grid_rows_by_docname: {
                    new3: { remove: function () { removed += 1; } },
                },
            },
        },
    };
    global.locals = { "AL Formula Field": { new3: row } };
    msgprintCall = null;
    const picked = await api.handleWidgetRowAdd(frm, "AL Formula Field", "new3");
    eq(picked, null);
    eq(removed, 0, "dòng vừa thêm bị gỡ âm thầm khi lỗi mạng");
    eq(frm.doc.editor_widgets.length, 1);
    if (!msgprintCall || msgprintCall.title.indexOf("tuỳ chọn khung soạn") === -1) {
        throw new Error("không hiện hộp báo lỗi khi thêm dòng");
    }
    eq(msgprintCall.primary_action && msgprintCall.primary_action.label, "Thử lại");

    widgetHandler = function () {
        return Promise.resolve({ message: WIDGET_CATALOG });
    };
    msgprintCall.primary_action.action();
    await settle();
    await settle();
    eq(row.widget, "height");
    eq(row.widget_label, "Chiều cao khung công thức");
    eq(frm.doc.editor_widgets.length, 1);
});

checkAsync("lỗi mạng — không xoá fieldname, không đổi options, hiện nút Thử lại", async () => {
    const frm = fakeFrm({
        target_doctype: "AL Bom Set",
        child_table: "items",
        fieldname: "width",
        editor_widgets: [{ widget: "height" }],
    });
    frm.__al_formula_field_key = "BÁO-GIÁ-CŨ::items";
    fieldOptionsHandler = function () {
        return Promise.reject({
            responseJSON: {
                _server_messages: JSON.stringify([
                    JSON.stringify({ message: "Không có bảng con \"items\" trên bảng dữ liệu." }),
                ]),
            },
        });
    };
    msgprintCall = null;
    alerts.length = 0;
    handlers["AL Formula Field"].target_doctype(frm);
    await settle();
    await settle();
    eq(frm.doc.fieldname, "width");
    eq(frm.calls.filter((c) => c[0] === "fieldname" && c[1] === "options"), []);
    eq(frm.calls.filter((c) => c[0] === "set_value"), []);
    if (!msgprintCall || msgprintCall.title.indexOf("Không tải được") === -1) {
        throw new Error("không hiện hộp báo lỗi tải danh sách");
    }
    eq(msgprintCall.message, "Không có bảng con \"items\" trên bảng dữ liệu.");
    eq(msgprintCall.primary_action && msgprintCall.primary_action.label, "Thử lại");

    // Bấm Thử lại: lần này máy chủ trả danh sách hợp lệ.
    fieldOptionsHandler = function () {
        return Promise.resolve({ message: ["width", "height"] });
    };
    msgprintCall.primary_action.action();
    await settle();
    await settle();
    eq(frm.doc.fieldname, "width");
    const optionCalls = frm.calls.filter((c) => c[0] === "fieldname" && c[1] === "options");
    eq(optionCalls.length, 1);
    eq(optionCalls[0][2], "width\nheight");
});

checkAsync("đổi bảng dữ liệu — xoá fieldname khi máy chủ trả danh sách hợp lệ không chứa nó", async () => {
    const frm = fakeFrm({
        target_doctype: "AL Bom Set",
        child_table: "items",
        fieldname: "old_field",
        editor_widgets: [{ widget: "height" }],
    });
    frm.__al_formula_field_key = "BÁO-GIÁ-CŨ::items";
    fieldOptionsHandler = function () {
        return Promise.resolve({ message: ["width", "height"] });
    };
    alerts.length = 0;
    handlers["AL Formula Field"].target_doctype(frm);
    await settle();
    await settle();
    eq(frm.doc.fieldname, "");
    if (!alerts.length || alerts[0].message.indexOf("old_field") === -1) {
        throw new Error("thiếu thông báo xoá ô dữ liệu cũ");
    }
});

(async function runAsync() {
    for (const [name, fn] of asyncChecks) {
        try {
            await fn();
            passed += 1;
            console.log("  PASS  " + name);
        } catch (err) {
            failed.push(name);
            console.log("  FAIL  " + name);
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
