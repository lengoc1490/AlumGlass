// AL Accessory Item — Client Script (dòng con của AL Accessory Set)
// Module: AL Bom Engine
//
// ⚠ NẠP QUA `app_include_js`, KHÔNG qua `doctype_js` — xem giải thích ở
// public/js/al_bom_item.js (doctype con không được eval `__js` trong lưới).
//
// `qty_formula` là CHỖ CÔNG THỨC BẢN LỀ (thiết kế §3.3): người dựng báo giá
// phải gõ `lookup_rule('RULE-BANLE-QTY', H_mm) * n_panel`. Tệp này gắn nút
// "🧩 Chọn công thức" ngay dưới ô đó; toàn bộ hộp thoại nằm trong
// public/js/rule_helper.js (dùng chung với AL Bom Item.qty).
//
// Site chưa migrate (thiếu field HTML) ⇒ wrapper rỗng, bỏ qua, không lỗi.

var _AL_ACCESSORY_VAR_CACHE = {};

// §12.2 — ô «Lựa chọn» lấy danh sách từ biến ở ô «Nhóm lựa chọn» (biến kiểu
// Danh sách chọn trong Thư viện biến), ⛔ gõ tay. Gọi API whitelist nhỏ
// (`get_accessory_selection_variable`) rồi đổi options của ĐÚNG dòng; giá trị
// hiện tại không còn trong danh sách thì xoá; biến không phải Select thì báo
// và bỏ nhóm/giá trị của dòng. Lỗi mạng/API giữ nguyên ô để người dùng thử lại.
function _al_accessory_selection_norm(text) {
    return String(text == null ? "" : text)
        .split(/\r?\n/)
        .map(function (line) { return line.trim(); })
        .filter(function (line) { return !!line; })
        .join("\n");
}

function _al_accessory_selection_label_phrase(label) {
    var text = String(label == null ? "" : label).trim();
    return text ? ("«" + text + "»") : "ở ô «Nhóm lựa chọn»";
}

function _al_accessory_selection_alert(message) {
    try {
        if (typeof frappe !== "undefined" && typeof frappe.show_alert === "function") {
            frappe.show_alert({ message: message, indicator: "orange" }, 7);
        } else if (typeof frappe !== "undefined" && typeof frappe.msgprint === "function") {
            frappe.msgprint({ message: message, indicator: "orange" });
        }
    } catch (e) { /* báo không được cũng ⛔ làm vỡ form */ }
}

function _al_accessory_selection_row(cdt, cdn) {
    var store = (typeof locals !== "undefined") ? locals
        : (typeof window !== "undefined" ? window.locals : null);
    var doctype = cdt || "AL Accessory Item";
    return (store && store[doctype] && store[doctype][cdn]) || null;
}

function _al_accessory_selection_grid_row(frm, cdn) {
    var table = frm && frm.fields_dict && frm.fields_dict.items;
    var grid = table && table.grid;
    return (grid && grid.grid_rows_by_docname
        && grid.grid_rows_by_docname[cdn]) || null;
}

function _al_accessory_selection_apply_options(frm, cdt, cdn, options) {
    try {
        if (typeof frappe !== "undefined" && frappe.meta
                && typeof frappe.meta.get_docfield === "function") {
            var meta_df = frappe.meta.get_docfield(cdt, "selection_value", cdn);
            if (meta_df) meta_df.options = options;
        }
    } catch (e) { /* bỏ qua — vẫn còn đường form bên dưới */ }

    var grid_row = _al_accessory_selection_grid_row(frm, cdn);
    if (grid_row) {
        var grid_form = grid_row.grid_form;
        var field = grid_form && grid_form.fields_dict
            && grid_form.fields_dict.selection_value;
        if (field) {
            if (field.df) field.df.options = options;
            try {
                if (typeof grid_form.set_df_property === "function") {
                    grid_form.set_df_property("selection_value", "options", options);
                }
                if (typeof grid_form.refresh_field === "function") {
                    grid_form.refresh_field("selection_value");
                }
            } catch (e) { /* lưới chưa dựng xong — refresh sau sẽ đọc meta */ }
        }
        if (typeof grid_row.refresh_field === "function") {
            try { grid_row.refresh_field("selection_value"); } catch (e) { /* bỏ qua */ }
        }
    }

    // Đường chuẩn Frappe cho ô của dòng con trong lưới:
    // set_df_property(table_field_của_cha, property, value, docname, field_con, cdn).
    try {
        if (frm && frm.fields_dict && frm.fields_dict.items
                && typeof frm.set_df_property === "function") {
            frm.set_df_property("items", "options", options, cdn,
                "selection_value", cdn);
        }
    } catch (e) { /* bỏ qua — meta dòng đã cập nhật ở trên */ }
}

// F7 — dropdown «Nhóm lựa chọn» chỉ mời biến kiểu Danh sách chọn. Đặt 1 lần
// cho bảng con của form cha (lặp lại vô hại vì ghi đè cùng hàm).
function _al_accessory_selection_setup_group_query(frm, table) {
    if (!frm || typeof frm.set_query !== "function") return;
    table = table || "items";
    var field = frm.fields_dict && frm.fields_dict[table];
    if (!field || !field.grid) return;
    try {
        frm.set_query("selection_group", table, function () {
            return { filters: { var_type: "Select" } };
        });
    } catch (e) {
        console.warn("[AlumGlass] không đặt được bộ lọc nhóm lựa chọn:", e);
    }
}

function _al_accessory_selection_set_value(cdt, cdn, fieldname, value) {
    var row = _al_accessory_selection_row(cdt, cdn);
    if (row && String(row[fieldname] == null ? "" : row[fieldname])
            === String(value == null ? "" : value)) {
        return;
    }
    try {
        if (typeof frappe !== "undefined" && frappe.model
                && typeof frappe.model.set_value === "function") {
            frappe.model.set_value(cdt, cdn, fieldname, value);
            return;
        }
    } catch (e) { /* rơi xuống ghi thẳng locals */ }
    if (row) row[fieldname] = value;
}

function _al_accessory_selection_notify_invalid(label) {
    var message = __("Biến {0} không phải kiểu Danh sách chọn nên không dùng làm nhóm lựa chọn được. Đã bỏ nhóm lựa chọn của dòng.")
        .replace("{0}", _al_accessory_selection_label_phrase(label));
    _al_accessory_selection_alert(message);
}

function _al_accessory_selection_notify_fetch_error(label) {
    var message = __("Chưa tải được danh sách lựa chọn của biến {0} — kiểm tra kết nối rồi thử lại.")
        .replace("{0}", _al_accessory_selection_label_phrase(label));
    _al_accessory_selection_alert(message);
}

// F10 — đọc câu người đọc được từ lỗi máy chủ Frappe. Ưu tiên câu quyền
// dành riêng cho người dùng; chỉ trả "" khi lỗi không kèm câu đọc được
// (lúc đó mới dùng câu kiểm tra kết nối).
function _al_accessory_selection_strip_html(text) {
    return String(text == null ? "" : text)
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        // ⛔ giải mã &lt;/&gt; về thẻ thật: câu máy chủ hiện qua show_alert
        // (chèn HTML) nên giải mã ngược lại sẽ mở đường chèn thẻ.
        .replace(/\s+/g, " ")
        .trim();
}

function _al_accessory_selection_error_text(err) {
    var permission_msg = __("Bạn không có quyền xem danh sách lựa chọn của biến này — nhờ quản trị cấp quyền rồi chọn lại.");
    var raw = [];
    if (err && typeof err === "object") {
        if (Array.isArray(err._server_messages)) {
            err._server_messages.forEach(function (item) {
                try {
                    var parsed = JSON.parse(item);
                    if (parsed && parsed.message) raw.push(parsed.message);
                } catch (e) {
                    if (typeof item === "string") raw.push(item);
                }
            });
        } else if (typeof err._server_messages === "string") {
            try {
                var list = JSON.parse(err._server_messages);
                if (Array.isArray(list)) {
                    list.forEach(function (item) {
                        try {
                            var parsed = JSON.parse(item);
                            if (parsed && parsed.message) raw.push(parsed.message);
                        } catch (e) {
                            if (typeof item === "string") raw.push(item);
                        }
                    });
                }
            } catch (e) { /* bỏ qua */ }
        }
        if (typeof err.message === "string") raw.push(err.message);
        if (typeof err.exc === "string") raw.push(err.exc);
    } else if (typeof err === "string") {
        raw.push(err);
    }
    var joined = raw.join("\n");
    if (joined.indexOf("PermissionError") !== -1 || joined.indexOf("không có quyền") !== -1) {
        return permission_msg;
    }
    for (var i = 0; i < raw.length; i++) {
        var text = _al_accessory_selection_strip_html(raw[i]);
        // Bỏ tiền tố mã lỗi Python kiểu "frappe.exceptions.ValidationError: ..."
        text = text.replace(/^[A-Za-z_][\w.]*Error:\s*/, "").trim();
        if (!text) continue;
        if (text.indexOf("Traceback (most recent call last)") !== -1) continue;
        return text;
    }
    return "";
}

function _al_accessory_selection_notify_missing_variable() {
    _al_accessory_selection_alert(__("Biến ở ô «Nhóm lựa chọn» không còn trong Thư viện biến — mở bộ phụ kiện chọn lại biến đã khai."));
}

function _al_accessory_selection_notify_no_options(label) {
    var message = __("Biến {0} chưa khai lựa chọn nào trong Thư viện biến — mở biến, thêm bảng «Lựa chọn» rồi chọn lại.")
        .replace("{0}", _al_accessory_selection_label_phrase(label));
    _al_accessory_selection_alert(message);
}

function _al_accessory_selection_fetch(group, done) {
    if (Object.prototype.hasOwnProperty.call(_AL_ACCESSORY_VAR_CACHE, group)) {
        done(_AL_ACCESSORY_VAR_CACHE[group], "ok");
        return;
    }
    if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
        done(null, "transport");
        return;
    }
    try {
        frappe.call({
            method: "alumglass.api.get_accessory_selection_variable",
            args: { variable: group },
            callback: function (r) {
                var info = (r && r.message) || null;
                if (info && typeof info === "object"
                        && Object.keys(info).length > 0) {
                    // F11: chỉ cache khi biến Select đã có lựa chọn — chưa khai
                    // lựa chọn thì lần chọn lại phải gọi API tươi để nạp options
                    // ngay khi người dùng vừa bổ sung ở Thư viện biến.
                    var options = _al_accessory_selection_norm(info.select_options);
                    if (info.var_type && options) {
                        _AL_ACCESSORY_VAR_CACHE[group] = info;
                    }
                    done(info, "ok");
                    return;
                }
                done(null, "empty");
            },
            error: function (err) {
                done(null, "transport", _al_accessory_selection_error_text(err));
            },
        });
    } catch (e) {
        done(null, "transport");
    }
}

function _al_accessory_item_sync_selection(frm, cdt, cdn) {
    var row = _al_accessory_selection_row(cdt, cdn);
    if (!row) return;
    _al_accessory_selection_setup_group_query(frm, row.parentfield || "items");
    var group = String(row.selection_group == null ? "" : row.selection_group).trim();
    if (!group) {
        _al_accessory_selection_apply_options(frm, cdt, cdn, "");
        if (row.selection_value) {
            _al_accessory_selection_set_value(cdt, cdn, "selection_value", "");
        }
        return;
    }
    _al_accessory_selection_fetch(group, function (info, state, serverMessage) {
        var current = _al_accessory_selection_row(cdt, cdn);
        if (!current) return;
        var now_group = String(current.selection_group == null ? ""
            : current.selection_group).trim();
        // Người dùng đã đổi sang nhóm khác trong lúc chờ API — bỏ kết quả cũ.
        if (now_group !== group) return;
        if (state === "transport") {
            // Lỗi đường truyền/quyền/máy chủ: giữ nguyên nhóm + giá trị + options
            // để người dùng thử lại, ⛔ xoá dữ liệu đang có. Có câu đọc được từ
            // máy chủ (vd. chưa có quyền) thì báo đúng câu đó.
            if (serverMessage) {
                _al_accessory_selection_alert(serverMessage);
            } else {
                _al_accessory_selection_notify_fetch_error("");
            }
            return;
        }
        var label = (info && info.var_label) ? String(info.var_label).trim() : "";
        if (state === "empty" || !info) {
            _al_accessory_selection_apply_options(frm, cdt, cdn, "");
            _al_accessory_selection_notify_missing_variable();
            _al_accessory_selection_set_value(cdt, cdn, "selection_value", "");
            _al_accessory_selection_set_value(cdt, cdn, "selection_group", "");
            return;
        }
        if (String(info.var_type || "") !== "Select") {
            _al_accessory_selection_apply_options(frm, cdt, cdn, "");
            _al_accessory_selection_notify_invalid(label);
            _al_accessory_selection_set_value(cdt, cdn, "selection_value", "");
            _al_accessory_selection_set_value(cdt, cdn, "selection_group", "");
            return;
        }
        var options = _al_accessory_selection_norm(info.select_options);
        _al_accessory_selection_apply_options(frm, cdt, cdn, options);
        var allowed = options ? options.split("\n")
            .filter(function (item) { return !!item; }) : [];
        if (!allowed.length) {
            _al_accessory_selection_notify_no_options(label);
            return;
        }
        var value = String(current.selection_value == null ? ""
            : current.selection_value).trim();
        if (value && allowed.indexOf(value) === -1) {
            _al_accessory_selection_set_value(cdt, cdn, "selection_value", "");
        }
    });
}

frappe.ui.form.on("AL Accessory Set", {
    refresh: function (frm) {
        _al_accessory_selection_setup_group_query(frm, "items");
    },
});

frappe.ui.form.on("AL Accessory Item", {
    form_render: function (frm, cdt, cdn) {
        _al_accessory_item_render(frm, cdt, cdn, 0);
        _al_accessory_item_sync_selection(frm, cdt, cdn);
    },
    refresh: function (frm, cdt, cdn) {
        _al_accessory_item_render(frm, cdt, cdn, 0);
        _al_accessory_item_sync_selection(frm, cdt, cdn);
    },
    // Công thức đổi (gõ tay / chèn từ hộp thoại) ⇒ câu giải thích thường trực
    // phải cập nhật ngay, ⛔ để câu cũ nói sai công thức mới.
    qty_formula: function (frm, cdt, cdn) {
        _al_accessory_item_render(frm, cdt, cdn, 0);
    },
    selection_group: function (frm, cdt, cdn) {
        _al_accessory_item_sync_selection(frm, cdt, cdn);
    },
});

/**
 * Câu giải thích THƯỜNG TRỰC dưới nút "Chọn công thức": sau khi hộp thoại
 * đóng, đây là chỗ DUY NHẤT nói ô `qty_formula` đang tính gì (UX1 #3).
 * Dùng `describeFormula` của rule_helper — nhãn người đọc, ⛔ mã biến/mã quy
 * tắc trong câu. Công thức lạ ⇒ "Công thức tự nhập", ⛔ đoán số.
 */
function _al_accessory_item_formula_html(helper, value, opts) {
    var info = typeof helper.describeFormula === "function"
        ? helper.describeFormula(value, opts)
        : { text: __("Công thức tự nhập"), linkable: false, rule_code: "" };
    var html = '<div class="al-formula-desc" style="font-size:11px;color:#475569;'
        + 'margin-top:3px;line-height:1.45;">'
        + helper.escapeHtml(info.text) + "</div>";
    if (info.linkable) {
        // Mã quy tắc CHỈ nằm trong route của nút — ⛔ hiện trong câu.
        html += '<button type="button" class="btn btn-xs btn-default" '
            + 'data-role="open-rule" data-rule-code="'
            + helper.escapeHtml(info.rule_code) + '" style="margin-top:3px;">'
            + helper.escapeHtml(__("Xem quy tắc")) + "</button>";
    }
    return html;
}

function _al_accessory_item_line_name(helper, row, items) {
    if (!row) return "";
    if (typeof helper.rowDisplayName === "function") {
        var index = (typeof helper.rowIndexBySlug === "function")
            ? helper.rowIndexBySlug(items, row.slug) : -1;
        return helper.rowDisplayName(row, index);
    }
    // Trình duyệt còn cache helper CŨ ⇒ để trống, ⛔ slug.
    return row.line_name || "";
}

function _al_accessory_item_render(frm, cdt, cdn, attempt) {
    if (!frm || !cdt || !cdn || !window.AlumGlassRuleHelper) return;
    var row = locals[cdt] && locals[cdt][cdn];
    if (!row) return;
    var table = row.parentfield || "items";
    var $wrap = window.AlumGlassRuleHelper.rowFieldWrapper(
        frm, table, cdn, "qty_formula_helper_html");
    if (!$wrap.length) {
        // Dòng thu gọn / site chưa migrate — thử lại vài nhịp rồi bỏ.
        if (attempt < 3) {
            setTimeout(function () {
                _al_accessory_item_render(frm, cdt, cdn, attempt + 1);
            }, 150);
        }
        return;
    }

    var helper = window.AlumGlassRuleHelper;
    var formulaMeta = {
        variables: (typeof helper.cachedInputVariables === "function")
            ? helper.cachedInputVariables() : [],
        field_meta: (typeof helper.cachedInputFields === "function")
            ? helper.cachedInputFields("AL Accessory Item") : [],
    };
    $wrap.html(
        '<div style="margin:4px 0 2px;">'
        + '<button type="button" class="btn btn-xs btn-default" data-role="open-insert">'
        + "🧩 " + __("Chọn công thức") + "</button>"
        + _al_accessory_item_formula_html(helper, row.qty_formula, formulaMeta)
        + "</div>"
    );
    $wrap.off(".alrule");
    $wrap.on("click.alrule", "[data-role='open-insert']", function () {
        var row = locals["AL Accessory Item"] && locals["AL Accessory Item"][cdn];
        window.AlumGlassRuleHelper.openInsert({
            frm: frm,
            child_table: table,
            cdn: cdn,
            fieldname: "qty_formula",
            // AL Accessory Item KHÔNG có cột Rộng/Cao ⇒ ⛔ mời `items.<dòng>.width/height`
            // (chèn vào là Lưu báo "Biến …height chưa được khai báo"). Chỉ còn
            // biến chứng từ: H_mm, n_panel, …
            item_fields: [],
            line_label: _al_accessory_item_line_name(
                window.AlumGlassRuleHelper, row,
                (frm.doc && frm.doc[table]) || []),
        });
    });
    $wrap.on("click.alrule", "[data-role='open-rule']", function () {
        var code = String($(this).attr("data-rule-code") || "");
        var url = helper.ruleFormRoute ? helper.ruleFormRoute(code) : "";
        if (url) window.open(url, "_blank");
    });
}
