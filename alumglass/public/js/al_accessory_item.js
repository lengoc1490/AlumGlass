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
// Các lượt chờ API theo tên biến — nhiều dòng cùng nhóm chỉ gọi máy chủ MỘT
// lần rồi chia kết quả cho tất cả dòng đang chờ.
var _AL_ACCESSORY_VAR_PENDING = {};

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

// Cảnh báo chế độ THỤ ĐỘNG (mở form, lưới vẽ lại, thêm/chép dòng): gom các
// dòng cùng vấn đề thành MỘT thông báo ngắn gọn, ⛔ bật một lần cho mỗi dòng.
var _AL_ACCESSORY_PASSIVE_WARN = {};
var _AL_ACCESSORY_PASSIVE_WARN_ORDER = [];
var _AL_ACCESSORY_PASSIVE_WARN_TIMER = null;
// Đủ để các lượt nạp đầu form (nhiều biến gọi song song) rơi vào cùng một bản gom.
var _AL_ACCESSORY_PASSIVE_WARN_DELAY = 80;

function _al_accessory_selection_escape(value) {
    return String(value == null ? "" : value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// Nhãn dòng người đọc được — ưu tiên Mã hàng, rồi Mã dòng; ⛔ phơi cdn kỹ thuật.
function _al_accessory_selection_row_label(row) {
    if (!row) return "";
    var item_code = String(row.item_code == null ? "" : row.item_code).trim();
    if (item_code) return item_code;
    var slug = String(row.slug == null ? "" : row.slug).trim();
    if (slug) return slug;
    var idx = Number(row.idx);
    if (isFinite(idx) && idx > 0) return __("dòng {0}").replace("{0}", idx);
    return __("dòng chưa có mã");
}

function _al_accessory_selection_passive_warn(kind, ctx) {
    ctx = ctx || {};
    var label = String(ctx.label == null ? "" : ctx.label).trim();
    var server_message = String(
        ctx.server_message == null ? "" : ctx.server_message);
    var key = kind + "\u0001" + label + "\u0001" + server_message;
    var entry = _AL_ACCESSORY_PASSIVE_WARN[key];
    if (!entry) {
        entry = {
            kind: kind, label: label, server_message: server_message,
            rows: [], seen: {},
        };
        _AL_ACCESSORY_PASSIVE_WARN[key] = entry;
        _AL_ACCESSORY_PASSIVE_WARN_ORDER.push(key);
    }
    var row_label = _al_accessory_selection_row_label(ctx.row);
    var row_key = String(
        (ctx.row && (ctx.row.name || ctx.row.idx)) || row_label || "");
    if (row_label && row_key && !entry.seen[row_key]) {
        entry.seen[row_key] = true;
        entry.rows.push(row_label);
    }
    if (!_AL_ACCESSORY_PASSIVE_WARN_TIMER && typeof setTimeout === "function") {
        _AL_ACCESSORY_PASSIVE_WARN_TIMER = setTimeout(function () {
            _AL_ACCESSORY_PASSIVE_WARN_TIMER = null;
            _al_accessory_selection_passive_flush();
        }, _AL_ACCESSORY_PASSIVE_WARN_DELAY);
    }
}

function _al_accessory_selection_passive_rows_text(rows) {
    var list = rows || [];
    var text = list.slice(0, 5).map(function (row_label) {
        return _al_accessory_selection_escape(row_label);
    }).join(", ");
    if (list.length > 5) {
        text += " " + __("và {0} dòng khác").replace("{0}", list.length - 5);
    }
    return text;
}

function _al_accessory_selection_passive_issue_text(entry) {
    var rows_text = _al_accessory_selection_passive_rows_text(entry.rows);
    var prefix = rows_text
        ? __("Dòng {0}: ").replace("{0}", rows_text) : "";
    if (entry.kind === "missing_var") {
        return prefix + __("biến ở ô «Nhóm lựa chọn» không còn trong Thư viện biến — mở bộ phụ kiện chọn lại biến đã khai.");
    }
    var label_html = _al_accessory_selection_escape(entry.label);
    var phrase = label_html
        ? ("«" + label_html + "»") : __("ở ô «Nhóm lựa chọn»");
    if (entry.kind === "not_select") {
        return prefix + __("biến {0} không phải kiểu Danh sách chọn — mở bộ phụ kiện chọn lại nhóm lựa chọn.")
            .replace("{0}", phrase);
    }
    if (entry.kind === "no_options") {
        return prefix + __("biến {0} chưa khai lựa chọn nào trong Thư viện biến — mở biến, thêm bảng «Lựa chọn».")
            .replace("{0}", phrase);
    }
    if (entry.kind === "value_invalid") {
        return prefix + __("giá trị lựa chọn không còn trong danh sách của biến {0} — chọn lại giá trị đúng.")
            .replace("{0}", phrase);
    }
    if (entry.kind === "transport") {
        if (entry.server_message) {
            return prefix + _al_accessory_selection_escape(entry.server_message);
        }
        return prefix + __("chưa tải được danh sách lựa chọn của biến {0} — kiểm tra kết nối rồi thử lại.")
            .replace("{0}", phrase);
    }
    return "";
}

function _al_accessory_selection_passive_flush() {
    if (_AL_ACCESSORY_PASSIVE_WARN_TIMER && typeof clearTimeout === "function") {
        clearTimeout(_AL_ACCESSORY_PASSIVE_WARN_TIMER);
    }
    _AL_ACCESSORY_PASSIVE_WARN_TIMER = null;
    var keys = _AL_ACCESSORY_PASSIVE_WARN_ORDER.slice();
    var issues = _AL_ACCESSORY_PASSIVE_WARN;
    _AL_ACCESSORY_PASSIVE_WARN = {};
    _AL_ACCESSORY_PASSIVE_WARN_ORDER = [];
    if (!keys.length) return;
    var sections = [];
    keys.forEach(function (key) {
        var entry = issues[key];
        if (!entry) return;
        var text = _al_accessory_selection_passive_issue_text(entry);
        if (text) sections.push(text);
    });
    if (!sections.length) return;
    var message = __("Dữ liệu phụ kiện được giữ nguyên. Kiểm tra lại:") + "<br>"
        + sections.join("<br>");
    _al_accessory_selection_alert(message);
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

function _al_accessory_selection_inline_control(grid_row) {
    if (!grid_row) return null;
    try {
        var control = grid_row.on_grid_fields_dict
            && grid_row.on_grid_fields_dict.selection_value;
        if (control) return control;
    } catch (e) { /* rơi xuống cột của lưới */ }
    try {
        var column = grid_row.columns && grid_row.columns.selection_value;
        if (column && column.field) return column.field;
    } catch (e) { /* lưới chưa dựng xong */ }
    return null;
}

// Đặt options lên ĐÚNG control Select rồi vẽ lại — control trong lưới được
// dựng MỘT LẦN lúc dòng chuyển sang sửa trực tiếp, nên chỉ sửa metadata thì
// dropdown đang mở vẫn giữ danh sách cũ.
function _al_accessory_selection_refresh_control(control, options) {
    if (!control) return;
    try {
        if (control.df) control.df.options = options;
    } catch (e) { /* bỏ qua */ }
    try {
        if (typeof control.refresh === "function") {
            control.refresh();
        } else if (typeof control.set_options === "function") {
            control.set_options();
        }
    } catch (e) { /* control chưa sẵn sàng — lần vẽ sau đọc df mới */ }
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
        // Frappe v16 tách bản docfield của dòng khỏi bản meta dùng chung; v14
        // khi người dùng tự chọn cột thì cột lưới giữ bản df riêng ⇒ sửa cả hai.
        try {
            var row_fields = grid_row.docfields || [];
            for (var i = 0; i < row_fields.length; i++) {
                if (row_fields[i] && row_fields[i].fieldname === "selection_value") {
                    row_fields[i].options = options;
                    break;
                }
            }
        } catch (e) { /* bỏ qua */ }
        try {
            var column = grid_row.columns && grid_row.columns.selection_value;
            if (column && column.df) column.df.options = options;
        } catch (e) { /* bỏ qua */ }

        var grid_form = grid_row.grid_form;
        var field = grid_form && grid_form.fields_dict
            && grid_form.fields_dict.selection_value;
        if (field) {
            _al_accessory_selection_refresh_control(field, options);
            try {
                if (typeof grid_form.set_df_property === "function") {
                    grid_form.set_df_property("selection_value", "options", options);
                }
                if (typeof grid_form.refresh_field === "function") {
                    grid_form.refresh_field("selection_value");
                }
            } catch (e) { /* lưới chưa dựng xong — refresh sau sẽ đọc meta */ }
        }

        // Ô chọn sửa trực tiếp trong lưới (không mở form dòng).
        var inline_field = _al_accessory_selection_inline_control(grid_row);
        if (inline_field) {
            _al_accessory_selection_refresh_control(inline_field, options);
        }
        if (typeof grid_row.set_field_property === "function") {
            try {
                grid_row.set_field_property("selection_value", "options", options);
            } catch (e) { /* Frappe cũ — các đường trên đã đủ */ }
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

function _al_accessory_selection_resolve_pending(group, info, state, serverMessage) {
    var waiters = _AL_ACCESSORY_VAR_PENDING[group];
    delete _AL_ACCESSORY_VAR_PENDING[group];
    (waiters || []).forEach(function (done) {
        try {
            done(info, state, serverMessage);
        } catch (e) { /* một dòng lỗi ⛔ kéo các dòng khác */ }
    });
}

function _al_accessory_selection_fetch(group, done) {
    if (Object.prototype.hasOwnProperty.call(_AL_ACCESSORY_VAR_CACHE, group)) {
        done(_AL_ACCESSORY_VAR_CACHE[group], "ok");
        return;
    }
    if (Object.prototype.hasOwnProperty.call(_AL_ACCESSORY_VAR_PENDING, group)) {
        _AL_ACCESSORY_VAR_PENDING[group].push(done);
        return;
    }
    _AL_ACCESSORY_VAR_PENDING[group] = [done];
    if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
        _al_accessory_selection_resolve_pending(group, null, "transport");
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
                    _al_accessory_selection_resolve_pending(group, info, "ok");
                    return;
                }
                _al_accessory_selection_resolve_pending(group, null, "empty");
            },
            error: function (err) {
                _al_accessory_selection_resolve_pending(
                    group, null, "transport",
                    _al_accessory_selection_error_text(err));
            },
        });
    } catch (e) {
        _al_accessory_selection_resolve_pending(group, null, "transport");
    }
}

// `opts.passive` = chế độ THỤ ĐỘNG (mở form, lưới vẽ lại, thêm/chép dòng):
// chỉ nạp options cho ô «Lựa chọn», TUYỆT ĐỐI ⛔ xoá/ghi đè nhóm hay giá trị
// đang có — dữ liệu cũ sai lệch chỉ được cảnh báo gợi ý. Chỉ khi người dùng
// chủ động đổi «Nhóm lựa chọn» mới xoá/đổi ô «Lựa chọn» như trước.
function _al_accessory_item_sync_selection(frm, cdt, cdn, opts) {
    opts = opts || {};
    var passive = !!opts.passive;
    var row = _al_accessory_selection_row(cdt, cdn);
    if (!row) return;
    if (!opts.skip_query_setup) {
        _al_accessory_selection_setup_group_query(frm, row.parentfield || "items");
    }
    var group = String(row.selection_group == null ? "" : row.selection_group).trim();
    if (!group) {
        _al_accessory_selection_apply_options(frm, cdt, cdn, "");
        if (!passive && row.selection_value) {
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
            if (passive) {
                _al_accessory_selection_passive_warn("transport", {
                    row: current, server_message: serverMessage || "",
                });
            } else if (serverMessage) {
                _al_accessory_selection_alert(serverMessage);
            } else {
                _al_accessory_selection_notify_fetch_error("");
            }
            return;
        }
        var label = (info && info.var_label) ? String(info.var_label).trim() : "";
        if (state === "empty" || !info) {
            _al_accessory_selection_apply_options(frm, cdt, cdn, "");
            if (passive) {
                _al_accessory_selection_passive_warn("missing_var", {
                    row: current,
                });
            } else {
                _al_accessory_selection_notify_missing_variable();
                _al_accessory_selection_set_value(cdt, cdn, "selection_value", "");
                _al_accessory_selection_set_value(cdt, cdn, "selection_group", "");
            }
            return;
        }
        if (String(info.var_type || "") !== "Select") {
            _al_accessory_selection_apply_options(frm, cdt, cdn, "");
            if (passive) {
                _al_accessory_selection_passive_warn("not_select", {
                    row: current, label: label,
                });
            } else {
                _al_accessory_selection_notify_invalid(label);
                _al_accessory_selection_set_value(cdt, cdn, "selection_value", "");
                _al_accessory_selection_set_value(cdt, cdn, "selection_group", "");
            }
            return;
        }
        var options = _al_accessory_selection_norm(info.select_options);
        _al_accessory_selection_apply_options(frm, cdt, cdn, options);
        var allowed = options ? options.split("\n")
            .filter(function (item) { return !!item; }) : [];
        if (!allowed.length) {
            if (passive) {
                _al_accessory_selection_passive_warn("no_options", {
                    row: current, label: label,
                });
            } else {
                _al_accessory_selection_notify_no_options(label);
            }
            return;
        }
        var value = String(current.selection_value == null ? ""
            : current.selection_value).trim();
        if (value && allowed.indexOf(value) === -1) {
            if (passive) {
                _al_accessory_selection_passive_warn("value_invalid", {
                    row: current, label: label, value: value,
                });
            } else {
                _al_accessory_selection_set_value(cdt, cdn, "selection_value", "");
            }
        }
    });
}

// Nạp options «Lựa chọn» cho MỌI dòng đã có của bảng con — khi mở form có sẵn
// các dòng cũ, hàng lưới đã dựng xong trước handler refresh của form cha nên
// phải nạp lại theo đúng «Nhóm lựa chọn» của từng dòng.
function _al_accessory_selection_sync_rows(frm, table) {
    if (!frm || !frm.doc) return;
    var rows = frm.doc[table || "items"] || [];
    for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (!row) continue;
        _al_accessory_item_sync_selection(
            frm, row.doctype || "AL Accessory Item", row.name,
            { skip_query_setup: true, passive: true });
    }
}

// Hàng lưới dựng muộn (đổi trang, thêm dòng mới…) phải nhận options ngay sau
// khi dựng xong — không phụ thuộc người dùng mở form dòng.
function _al_accessory_selection_bind_row_render(frm) {
    var wrapper = frm && frm.$wrapper;
    if (!wrapper || typeof wrapper.off !== "function"
            || typeof wrapper.on !== "function") return;
    wrapper.off("grid-row-render.alacc").on("grid-row-render.alacc",
        function (event, grid_row) {
            var doc = grid_row && grid_row.doc;
            if (!doc || doc.doctype !== "AL Accessory Item"
                    || doc.parenttype !== "AL Accessory Set") return;
            _al_accessory_item_sync_selection(
                frm, doc.doctype, doc.name,
                { skip_query_setup: true, passive: true });
        });
}

frappe.ui.form.on("AL Accessory Set", {
    refresh: function (frm) {
        _al_accessory_selection_setup_group_query(frm, "items");
        _al_accessory_selection_bind_row_render(frm);
        _al_accessory_selection_sync_rows(frm, "items");
    },
    items_add: function (frm, cdt, cdn) {
        // Dòng vừa thêm/chép có thể đã mang sẵn «Nhóm lựa chọn» — nạp ngay
        // options; hàng lưới dựng sau sẽ nhận lại qua sự kiện grid-row-render.
        _al_accessory_item_sync_selection(
            frm, cdt || "AL Accessory Item", cdn,
            { skip_query_setup: true, passive: true });
    },
});

frappe.ui.form.on("AL Accessory Item", {
    form_render: function (frm, cdt, cdn) {
        _al_accessory_item_render(frm, cdt, cdn, 0);
        _al_accessory_item_sync_selection(
            frm, cdt, cdn, { passive: true });
    },
    refresh: function (frm, cdt, cdn) {
        _al_accessory_item_render(frm, cdt, cdn, 0);
        _al_accessory_item_sync_selection(
            frm, cdt, cdn, { passive: true });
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
