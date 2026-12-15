// AL Variable Library — ô "Default Value" hiện ĐÚNG KIỂU của biến.
//
// Vì sao: giá trị mặc định là thứ người dùng sẽ thấy/chọn về sau. Khai biến
// kiểu Select mà ô mặc định là chữ tự do ⇒ gõ vào một giá trị không có trong
// danh sách, hoặc sai chính tả, và lỗi chỉ lộ lúc tính BOM. Cùng quy tắc với
// bảng con AL Variable Set Item (xem public/js/al_variable_set_item.js):
//   Select → chọn trong danh sách đã khai · Link → chọn bản ghi của doctype
//   Float/Int/Currency/Percent → nhập số · Check → đánh dấu · còn lại → chữ.
//
// Danh sách lựa chọn Select giờ khai bằng BẢNG CON `select_option_rows`
// (AL Variable Library Option) — ô `select_options` chỉ là bản text tự đồng
// bộ khi Lưu. Trên form, `_want` đọc thẳng các dòng con (theo đúng thứ tự
// sort_order/idx) để ô mặc định đổi ngay khi người dùng thêm/xoá/sửa lựa chọn.

(function () {
    var VALUE_FIELD = "default_value";
    var PASSTHROUGH = {
        Float: "Float",
        Int: "Int",
        Currency: "Currency",
        Percent: "Percent",
        Check: "Check",
        Data: "Data",
    };

    // BỘ NHÃN CHUẨN dùng chung với hộp thoại Tham số BOM (pricing-center /
    // quotation_dialog_core) — giá trị LƯU trong DB giữ nguyên enum tiếng Anh
    // để tương thích dữ liệu và engine; chỉ đổi nhãn hiển thị trên form
    // (Frappe Select nhận options dạng {value, label}).
    var VAR_TYPE_OPTIONS = [
        { value: "Float", label: "Số lẻ" },
        { value: "Int", label: "Số nguyên" },
        { value: "Data", label: "Chữ" },
        { value: "Select", label: "Danh sách chọn" },
        { value: "Link", label: "Liên kết" },
        { value: "Check", label: "Có/Không" },
        { value: "Currency", label: "Tiền tệ" },
        { value: "Percent", label: "Phần trăm" },
    ];
    var VAR_TYPE_LABELS = {};
    VAR_TYPE_OPTIONS.forEach(function (option) {
        VAR_TYPE_LABELS[option.value] = option.label;
    });
    // Nhãn CŨ còn sót trong dữ liệu/câu chữ — vẫn nhận và quy về bộ chuẩn.
    var VAR_TYPE_ALIASES = {
        "Số thập phân": "Float",
        "Chọn danh sách": "Select",
        "Liên kết bảng dữ liệu": "Link",
        "Tiền": "Currency",
        "Đúng/Sai": "Check",
    };

    function _t(text) {
        return (typeof __ === "function") ? __(text) : String(text);
    }

    function varTypeOptions() {
        return VAR_TYPE_OPTIONS.map(function (option) {
            return { value: option.value, label: _t(option.label) };
        });
    }

    function varTypeKey(value) {
        var raw = String(value === null || value === undefined ? "" : value).trim();
        if (!raw) return "";
        if (VAR_TYPE_LABELS[raw]) return raw;
        return VAR_TYPE_ALIASES[raw] || "";
    }

    function varTypeLabel(value) {
        var raw = String(value === null || value === undefined ? "" : value).trim();
        if (!raw) return "";
        var key = varTypeKey(raw);
        return _t(key ? VAR_TYPE_LABELS[key] : raw);
    }

    /** Đổi ô "Kiểu dữ liệu" sang nhãn tiếng Việt; chạy trên refresh. */
    function _localize_var_types(frm) {
        if (!frm || typeof frm.set_df_property !== "function") return;
        var field = frm.fields_dict && frm.fields_dict.var_type;
        var df = field && field.df;
        if (!df || String(df.fieldtype || "") !== "Select") return;
        var options = varTypeOptions();
        try {
            if (JSON.stringify(df.options) === JSON.stringify(options)) return;
        } catch (e) {
            // so sánh lỗi thì cứ đặt lại
        }
        try {
            frm.set_df_property("var_type", "options", options);
            if (typeof frm.refresh_field === "function") {
                frm.refresh_field("var_type");
            }
        } catch (e) {
            // site cũ không nhận mảng options thì giữ nhãn gốc
        }
    }

    /** Giá trị các dòng lựa chọn theo đúng thứ tự khai báo (sort_order, rồi idx). */
    function orderedRowValues(rows) {
        var indexed = [];
        (Array.isArray(rows) ? rows : []).forEach(function (row, index) {
            var value = String((row && row.option_value) || "").trim();
            if (!value) return;
            var sort = parseInt((row && row.sort_order) || 0, 10);
            if (isNaN(sort)) sort = 0;
            indexed.push({ sort: sort, index: index, value: value });
        });
        indexed.sort(function (a, b) {
            return (a.sort - b.sort) || (a.index - b.index);
        });
        return indexed.map(function (item) { return item.value; });
    }

    /** Text lựa chọn đang có hiệu lực: ưu tiên bảng con, fallback text cũ. */
    function selectOptionsText(doc) {
        var rows = doc && doc.select_option_rows;
        if (Array.isArray(rows) && rows.length) {
            return orderedRowValues(rows).join("\n");
        }
        return String((doc && doc.select_options) || "").trim();
    }

    function _want(doc) {
        var type = String((doc && doc.var_type) || "").trim() || "Data";
        if (type === "Select") {
            var opts = selectOptionsText(doc);
            // Biến mới chưa khai lựa chọn ⇒ giữ ô chữ, nhưng PHẢI nói vì sao.
            if (!opts) {
                return {
                    type: "Data",
                    options: "",
                    hint: __("Kiểu là Danh sách chọn nhưng chưa có lựa chọn nào — ô này tạm là ô chữ tự do. Thêm lựa chọn trong bảng \"Lựa chọn\" để hiện danh sách chọn."),
                };
            }
            return { type: "Select", options: "\n" + opts, hint: "" };
        }
        if (type === "Link") {
            var link = String(doc.link_doctype || "").trim();
            if (!link) {
                return {
                    type: "Data",
                    options: "",
                    hint: __("Kiểu là Liên kết nhưng chưa khai \"Bảng dữ liệu liên kết\" — ô này tạm là ô chữ tự do. Chọn bảng dữ liệu đích để hiện ô chọn bản ghi."),
                };
            }
            return { type: "Link", options: link, hint: "" };
        }
        return { type: PASSTHROUGH[type] || "Data", options: "", hint: "" };
    }

    function _apply(frm) {
        var field = frm.fields_dict && frm.fields_dict[VALUE_FIELD];
        if (!field || !field.df) return;
        var want = _want(frm.doc);
        var cur = field.df;
        if (cur.fieldtype === want.type
            && String(cur.options || "") === want.options
            && String(cur.description || "") === (want.hint || "")) return;

        var df = Object.assign({}, cur, {
            fieldtype: want.type,
            options: want.options,
            description: want.hint || "",
        });
        try {
            if (frm.layout && frm.layout.replace_field) {
                frm.layout.replace_field(VALUE_FIELD, df);
                return;
            }
            frm.set_df_property(VALUE_FIELD, "fieldtype", want.type);
            frm.set_df_property(VALUE_FIELD, "options", want.options);
            // Đường dự phòng cũng phải giữ lời giải thích.
            frm.set_df_property(VALUE_FIELD, "description", want.hint || "");
            frm.refresh_field(VALUE_FIELD);
        } catch (e) {
            console.warn("[alumglass] không vẽ lại được ô giá trị mặc định", e);
            frappe.show_alert({
                message: __("Ô giá trị chưa đổi được kiểu — tải lại trang rồi thử lại."),
                indicator: "orange",
            }, 7);
        }
    }

    /**
     * Đổi kiểu mà giá trị mặc định không còn hợp ⇒ NÓI ra, ⛔ để nó âm thầm
     * thành 0/trống rồi mới lộ lúc tính giá.
     */
    function _guard_value(frm) {
        var type = String((frm.doc && frm.doc.var_type) || "").trim();
        var value = String((frm.doc && frm.doc.default_value) || "").trim();
        if (!value) return;

        var bad = "";
        if (type === "Check" && ["0", "1"].indexOf(value) === -1) {
            bad = __("Giá trị “{0}” không hợp kiểu Có/Không.", [value]);
        } else if (
            ["Float", "Int", "Currency", "Percent"].indexOf(type) !== -1
            && isNaN(parseFloat(value))
        ) {
            bad = __("Giá trị “{0}” không phải số.", [value]);
        } else if (type === "Select") {
            var opts = selectOptionsText(frm.doc).split("\n")
                .map(function (item) { return item.trim(); })
                .filter(function (item) { return item; });
            if (opts.length && opts.indexOf(value) === -1) {
                // Giữ giá trị (có thể là dữ liệu cũ) nhưng phải báo.
                frappe.show_alert({
                    message: __("Giá trị “{0}” không có trong danh sách lựa chọn — kiểm tra lại."),
                    indicator: "orange",
                }, 7);
            }
            return;
        }
        if (!bad) return;
        frm.set_value(VALUE_FIELD, "");
        frappe.show_alert({
            message: bad + " " + __("Đã để trống — nhập lại theo kiểu mới."),
            indicator: "orange",
        }, 7);
    }

    if (typeof window !== "undefined") {
        window.AlumGlassVariableLibrary = {
            orderedRowValues: orderedRowValues,
            selectOptionsText: selectOptionsText,
            varTypeOptions: varTypeOptions,
            varTypeLabel: varTypeLabel,
            varTypeKey: varTypeKey,
            localizeEnums: _localize_var_types,
            VAR_TYPE_OPTIONS: VAR_TYPE_OPTIONS,
        };
    }

    if (typeof frappe !== "undefined" && frappe.ui && frappe.ui.form) {
        frappe.ui.form.on("AL Variable Library", {
            refresh: function (frm) {
                _localize_var_types(frm);
                _apply(frm);
            },
            var_type: function (frm) {
                _apply(frm);
                _guard_value(frm);
            },
            select_options: function (frm) { _apply(frm); },
            link_doctype: function (frm) { _apply(frm); },
        });

        // Đổi bảng lựa chọn ⇒ cập nhật ngay ô giá trị mặc định (chưa cần Lưu).
        frappe.ui.form.on("AL Variable Library Option", {
            option_value: function (frm) { _apply(frm); },
            sort_order: function (frm) { _apply(frm); },
            select_option_rows_add: function (frm) { _apply(frm); },
            select_option_rows_remove: function (frm) { _apply(frm); },
        });
    }
})();
