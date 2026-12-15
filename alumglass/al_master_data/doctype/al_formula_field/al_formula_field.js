// AL Formula Field — Client Script
// Module: AL Master Data
//
// Ô Fieldname phải là danh sách field CHO CHỌN của đúng Doctype / bảng con,
// không tự gõ: mỗi lần đổi Doctype hoặc Child table, gọi API
// `alumglass.api.formula_registry.get_formula_field_options` để nạp lại
// options; giá trị đang có không còn hợp lệ thì xoá kèm lời báo.
//
// Bảng "Tuỳ chọn khung soạn công thức" (editor_widgets) được nạp đủ danh mục
// từ API `get_formula_field_widgets` khi mở form mới (hoặc khi bảng đang
// rỗng): người dùng chỉ còn tích "Bật?" và nhập "Giá trị", không phải chọn
// mã tuỳ chọn. Bản ghi đã có dòng thì giữ nguyên.
//
// Khi nạp danh mục tuỳ chọn khung soạn công thức bị lỗi mạng/máy chủ, form
// hiện hộp báo cam kèm nút "Thử lại" (không im lặng để bảng trống); bảng vẫn
// rỗng + nạp lỗi thì chặn Lưu để tránh lưu bản ghi thiếu cấu hình. Bấm "Thêm
// dòng" mà lỗi thì giữ dòng lại, không gỡ âm thầm.
//
// HÀM THUẦN (test Node: alumglass/tests/js/test_formula_field_options.js):
//   mergeOptions · isValidOption · errorMessage · widgetRowsFromCatalog ·
//   nextWidgetRow · ensureWidgets · handleWidgetRowAdd · widgetLoadBlockMessage
// Xuất qua `window.AlumGlassFormulaField` để test gọi được không cần site.

(function () {
    "use strict";

    var API = "alumglass.api.formula_registry.get_formula_field_options";
    var WIDGETS_API = "alumglass.api.formula_registry.get_formula_field_widgets";
    var WIDGET_TABLE = "editor_widgets";

    function _t(text) {
        return (typeof __ === "function") ? __(text) : String(text);
    }

    /** Options cho ô Select: mỗi field một dòng; rỗng khi chưa có danh sách. */
    function mergeOptions(fieldnames) {
        var list = Array.isArray(fieldnames) ? fieldnames : [];
        var clean = [];
        list.forEach(function (name) {
            var text = String(name === null || name === undefined ? "" : name).trim();
            if (text && clean.indexOf(text) === -1) clean.push(text);
        });
        return clean.join("\n");
    }

    function isValidOption(fieldnames, value) {
        var text = String(value === null || value === undefined ? "" : value).trim();
        if (!text) return true; // rỗng = chưa chọn, không cảnh báo
        var list = Array.isArray(fieldnames) ? fieldnames : [];
        return list.indexOf(text) !== -1;
    }

    /** Câu lỗi thân thiện từ phản hồi frappe.call; không phơi mã kỹ thuật.
     *
     * frappe.call trả jqXHR khi lỗi HTTP: thông điệp server nằm ở
     * `error.responseJSON._server_messages`; một số đường cũ đặt thẳng
     * `error._server_messages`. Đọc cả hai.
     */
    function errorMessage(error, fallback) {
        var raw = error && (error._server_messages
            || (error.responseJSON && error.responseJSON._server_messages));
        if (raw) {
            try {
                var list = (typeof raw === "string") ? JSON.parse(raw) : raw;
                if (Array.isArray(list) && list.length) {
                    var first = list[0];
                    var parsed = (typeof first === "string") ? JSON.parse(first) : first;
                    if (parsed && parsed.message) return String(parsed.message);
                }
            } catch (e) {
                // để câu chung bên dưới
            }
        }
        return _t(fallback
            || "Không lấy được danh sách ô dữ liệu hợp lệ cho bảng dữ liệu / bảng con đã chọn. Kiểm tra lại kết nối hoặc bảng dữ liệu / bảng con rồi bấm Thử lại.");
    }

    /** Câu lỗi thân thiện khi nạp danh mục tuỳ chọn khung soạn công thức lỗi. */
    function widgetErrorMessage(error) {
        return errorMessage(error,
            "Không lấy được danh sách tuỳ chọn khung soạn công thức. Kiểm tra kết nối mạng rồi bấm Thử lại.");
    }

    /** Chuẩn hoá danh mục widget trả từ API (bỏ dòng rỗng/trùng). */
    function _cleanCatalog(catalog) {
        var list = Array.isArray(catalog) ? catalog
            : (catalog && Array.isArray(catalog.widgets) ? catalog.widgets : []);
        var out = [];
        var seen = {};
        list.forEach(function (item) {
            if (!item || typeof item !== "object") return;
            var key = String(item.widget || "").trim();
            if (!key || seen[key]) return;
            seen[key] = true;
            var defaultText = item.default_value !== undefined
                ? item.default_value
                : (item.default !== undefined ? item.default : "");
            out.push({
                widget: key,
                widget_label: String(item.widget_label || ""),
                widget_type: String(item.widget_type || "Text"),
                description: String(item.description || ""),
                default_value: String(defaultText === null || defaultText === undefined
                    ? "" : defaultText),
            });
        });
        return out;
    }

    /** Các dòng bảng widget đầy đủ từ danh mục (mặc định chưa tích Bật?). */
    function widgetRowsFromCatalog(catalog) {
        return _cleanCatalog(catalog).map(function (item) {
            var isBoolean = item.widget_type === "Boolean";
            return {
                widget: item.widget,
                widget_label: item.widget_label,
                widget_type: item.widget_type,
                description: item.description,
                enabled: 0,
                value: isBoolean ? "" : item.default_value,
            };
        });
    }

    /** Dòng widget kế tiếp CHƯA có trong bảng (bỏ qua chính dòng đang thêm). */
    function nextWidgetRow(catalog, rows, excludeRow) {
        var clean = _cleanCatalog(catalog);
        var used = {};
        (Array.isArray(rows) ? rows : []).forEach(function (row) {
            if (!row || row === excludeRow) return;
            var key = String(row.widget || "").trim();
            if (key) used[key] = true;
        });
        for (var i = 0; i < clean.length; i += 1) {
            var item = clean[i];
            if (used[item.widget]) continue;
            var isBoolean = item.widget_type === "Boolean";
            return {
                widget: item.widget,
                widget_label: item.widget_label,
                widget_type: item.widget_type,
                description: item.description,
                enabled: 0,
                value: isBoolean ? "" : item.default_value,
            };
        }
        return null;
    }

    var _widgetCatalogCache = null;

    /** Xoá cache danh mục widget — chỉ dùng cho test Node. */
    function _resetWidgetCatalogCache() {
        _widgetCatalogCache = null;
    }

    function _fetchWidgetCatalog() {
        if (_widgetCatalogCache) return Promise.resolve(_widgetCatalogCache);
        if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
            return Promise.resolve([]);
        }
        return Promise.resolve(frappe.call({ method: WIDGETS_API }))
            .then(function (response) {
                var catalog = _cleanCatalog(response && response.message);
                if (catalog.length) _widgetCatalogCache = catalog;
                return catalog;
            });
    }

    /** Nạp đủ dòng widget cho form mới / bảng đang rỗng; giữ nguyên dòng cũ. */
    function ensureWidgets(frm) {
        if (!frm || !frm.doc) return Promise.resolve(false);
        var rows = frm.doc[WIDGET_TABLE] || [];
        if (rows.length) return Promise.resolve(false);
        return _fetchWidgetCatalog().then(function (catalog) {
            if (!catalog.length) return false;
            var current = frm.doc[WIDGET_TABLE] || [];
            if (current.length) return false; // người dùng vừa thêm dòng — không ghi đè
            widgetRowsFromCatalog(catalog).forEach(function (row) {
                if (typeof frm.add_child === "function") {
                    frm.add_child(WIDGET_TABLE, row);
                } else {
                    frm.doc[WIDGET_TABLE] = frm.doc[WIDGET_TABLE] || [];
                    frm.doc[WIDGET_TABLE].push(row);
                }
            });
            frm.__al_widget_catalog_failed = false;
            if (typeof frm.refresh_field === "function") frm.refresh_field(WIDGET_TABLE);
            return true;
        }).catch(function (error) {
            if (typeof console !== "undefined" && console.warn) {
                console.warn("[AlumGlass] không nạp được danh mục tuỳ chọn:", error);
            }
            _showWidgetLoadError(frm, error, function () {
                ensureWidgets(frm);
            });
            return false;
        });
    }

    function _removeWidgetRow(frm, cdn) {
        try {
            var field = frm.fields_dict && frm.fields_dict[WIDGET_TABLE];
            var grid = field && field.grid;
            if (grid && grid.grid_rows_by_docname
                    && grid.grid_rows_by_docname[cdn]
                    && typeof grid.grid_rows_by_docname[cdn].remove === "function") {
                grid.grid_rows_by_docname[cdn].remove();
                return;
            }
        } catch (e) {
            // rơi xuống đường tự lọc mảng
        }
        try {
            var rows = frm.doc[WIDGET_TABLE] || [];
            for (var i = rows.length - 1; i >= 0; i -= 1) {
                if (rows[i] && rows[i].name === cdn) rows.splice(i, 1);
            }
            if (typeof frm.refresh_field === "function") frm.refresh_field(WIDGET_TABLE);
        } catch (e) {
            // không còn dòng để gỡ
        }
    }

    /** Người dùng bấm "Thêm dòng" ⇒ gán tuỳ chọn kế tiếp chưa có vào dòng. */
    function handleWidgetRowAdd(frm, cdt, cdn) {
        var row = (typeof locals !== "undefined" && locals[cdt])
            ? locals[cdt][cdn] : null;
        if (!frm || !row) return Promise.resolve(null);
        return _fetchWidgetCatalog().then(function (catalog) {
            frm.__al_widget_catalog_failed = false;
            var rows = (frm.doc && frm.doc[WIDGET_TABLE]) || [];
            var next = nextWidgetRow(catalog, rows, row);
            if (!next) {
                _removeWidgetRow(frm, cdn);
                if (typeof frappe !== "undefined" && typeof frappe.show_alert === "function") {
                    frappe.show_alert({
                        message: _t("Bảng đã có đủ các tuỳ chọn trong danh mục — không cần thêm dòng mới."),
                        indicator: "orange",
                    }, 6);
                }
                return null;
            }
            row.widget = next.widget;
            row.widget_label = next.widget_label;
            row.widget_type = next.widget_type;
            row.description = next.description;
            row.enabled = next.enabled;
            row.value = next.value;
            if (typeof frm.refresh_field === "function") frm.refresh_field(WIDGET_TABLE);
            return next;
        }).catch(function (error) {
            // Không gỡ dòng vừa thêm: người dùng giữ nguyên chỗ đã tạo và bấm
            // "Thử lại" để gán tuỳ chọn kế tiếp.
            if (typeof console !== "undefined" && console.warn) {
                console.warn("[AlumGlass] không gán được tuỳ chọn cho dòng mới:", error);
            }
            _showWidgetLoadError(frm, error, function () {
                handleWidgetRowAdd(frm, cdt, cdn);
            });
            return null;
        });
    }

    /** Câu chặn Lưu khi bảng tuỳ chọn rỗng vì nạp danh mục lỗi. */
    function widgetLoadBlockMessage(frm) {
        if (!frm || !frm.__al_widget_catalog_failed) return "";
        var rows = (frm.doc && frm.doc[WIDGET_TABLE]) || [];
        if (rows.length) return "";
        return _t("Chưa tải được danh sách tuỳ chọn khung soạn công thức nên chưa thể lưu để tránh thiếu cấu hình. Bấm Thử lại trong hộp báo (hoặc tải lại phiếu) để nạp danh mục rồi lưu lại.");
    }

    var AlumGlassFormulaField = {
        mergeOptions: mergeOptions,
        isValidOption: isValidOption,
        errorMessage: errorMessage,
        widgetErrorMessage: widgetErrorMessage,
        widgetRowsFromCatalog: widgetRowsFromCatalog,
        nextWidgetRow: nextWidgetRow,
        ensureWidgets: ensureWidgets,
        handleWidgetRowAdd: handleWidgetRowAdd,
        widgetLoadBlockMessage: widgetLoadBlockMessage,
        _resetWidgetCatalogCache: _resetWidgetCatalogCache,
    };
    if (typeof window !== "undefined") window.AlumGlassFormulaField = AlumGlassFormulaField;
    if (typeof module !== "undefined" && module.exports) module.exports = AlumGlassFormulaField;

    // ── Phần giao diện — chỉ chạy trên Desk ────────────────────────────────
    function _setOptions(frm, fieldnames) {
        try {
            frm.set_df_property("fieldname", "options", mergeOptions(fieldnames));
            if (typeof frm.refresh_field === "function") frm.refresh_field("fieldname");
        } catch (e) {
            console.warn("[AlumGlass] không đặt được danh sách ô dữ liệu:", e);
        }
    }

    function _clearIfInvalid(frm, fieldnames) {
        var current = String((frm.doc && frm.doc.fieldname) || "").trim();
        if (!current || isValidOption(fieldnames, current)) return;
        frm.set_value("fieldname", "");
        frappe.show_alert({
            message: _t("Ô dữ liệu «{0}» không còn hợp lệ với bảng dữ liệu / bảng con mới nên đã được xoá. Chọn lại ô dữ liệu từ danh sách.").replace("{0}", current),
            indicator: "orange",
        }, 7);
    }

    function _showRetryError(title, message, retry) {
        if (typeof frappe !== "undefined" && typeof frappe.msgprint === "function") {
            var dialog = frappe.msgprint({
                title: title,
                message: message,
                indicator: "orange",
                primary_action: {
                    label: _t("Thử lại"),
                    action: function () {
                        if (dialog && typeof dialog.hide === "function") dialog.hide();
                        if (typeof retry === "function") retry();
                    },
                },
            });
            return dialog;
        }
        if (typeof frappe !== "undefined" && typeof frappe.show_alert === "function") {
            frappe.show_alert({ message: message, indicator: "orange" }, 7);
        }
        return null;
    }

    function _showLoadError(frm, error) {
        _showRetryError(
            _t("Không tải được danh sách ô dữ liệu"),
            errorMessage(error),
            function () { _loadFieldOptions(frm, true); }
        );
    }

    function _showWidgetLoadError(frm, error, retry) {
        if (frm) frm.__al_widget_catalog_failed = true;
        _showRetryError(
            _t("Không tải được tuỳ chọn khung soạn công thức"),
            widgetErrorMessage(error),
            retry || function () { ensureWidgets(frm); }
        );
    }

    function _loadFieldOptions(frm, force) {
        if (!frm || !frm.doc) return;
        var doctype = String(frm.doc.target_doctype || "").trim();
        var child = String(frm.doc.child_table || "").trim();
        var key = doctype + "::" + child;
        var previousKey = frm.__al_formula_field_key;
        if (!force && previousKey === key) return;
        // Chỉ xoá ô dữ liệu khi bảng dữ liệu / bảng con THỰC SỰ đổi.
        var changed = previousKey !== undefined && previousKey !== key;
        frm.__al_formula_field_key = key;

        if (!doctype) {
            _setOptions(frm, []);
            if (changed) _clearIfInvalid(frm, []);
            return;
        }
        if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;

        frappe.call({
            method: API,
            args: { target_doctype: doctype, child_table: child },
        }).then(function (response) {
            if (frm.__al_formula_field_key !== key) return; // đã đổi lựa chọn khác
            var message = response && response.message;
            var names = Array.isArray(message) ? message
                : (message && Array.isArray(message.fieldnames) ? message.fieldnames : []);
            _setOptions(frm, names);
            if (changed) _clearIfInvalid(frm, names);
            if (!names.length && typeof frappe.show_alert === "function") {
                frappe.show_alert({
                    message: _t("Không tìm thấy ô dữ liệu nào nhận công thức trên lựa chọn này. Kiểm tra lại bảng dữ liệu / bảng con."),
                    indicator: "orange",
                }, 7);
            }
        }).catch(function (error) {
            if (frm.__al_formula_field_key !== key) return;
            // Lỗi mạng/máy chủ: GIỮ options và fieldname người dùng đã chọn;
            // trả khoá về lựa chọn trước để lần mở lại/thử lại gọi lại API.
            frm.__al_formula_field_key = previousKey;
            _showLoadError(frm, error);
        });
    }

    function _register(frappe) {
        frappe.ui.form.on("AL Formula Field", {
            refresh: function (frm) {
                _loadFieldOptions(frm, false);
                ensureWidgets(frm);
            },
            target_doctype: function (frm) {
                _loadFieldOptions(frm, true);
            },
            child_table: function (frm) {
                _loadFieldOptions(frm, true);
            },
            editor_widgets_add: function (frm, cdt, cdn) {
                handleWidgetRowAdd(frm, cdt, cdn);
            },
            validate: function (frm) {
                var message = widgetLoadBlockMessage(frm);
                if (message && typeof frappe !== "undefined"
                        && typeof frappe.throw === "function") {
                    frappe.throw(message);
                }
            },
        });
    }

    if (typeof frappe !== "undefined" && frappe.ui && frappe.ui.form
            && typeof frappe.ui.form.on === "function") {
        _register(frappe);
    }
})();
