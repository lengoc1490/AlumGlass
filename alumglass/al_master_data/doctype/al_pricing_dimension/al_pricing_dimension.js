// AL Pricing Dimension — Client Script
// Module: AL Master Data
//
// Nhãn tiếng Việt cho ô "Kiểu dữ liệu": giá trị lưu trong DB giữ nguyên
// Link/Select/Data/Float/Int để engine so khớp; chỉ đổi nhãn hiển thị trên
// form (Frappe Select nhận options dạng {value, label}).
(function () {
    "use strict";

    function _t(text) {
        return (typeof __ === "function") ? __(text) : String(text);
    }

    var DIMENSION_TYPE_OPTIONS = [
        { value: "Link", label: "Liên kết" },
        { value: "Select", label: "Danh sách chọn" },
        { value: "Data", label: "Chữ" },
        { value: "Float", label: "Số lẻ" },
        { value: "Int", label: "Số nguyên" },
    ];

    function dimensionTypeOptions() {
        return DIMENSION_TYPE_OPTIONS.map(function (option) {
            return { value: option.value, label: _t(option.label) };
        });
    }

    function localizeEnums(frm) {
        if (!frm || typeof frm.set_df_property !== "function") return;
        var field = frm.fields_dict && frm.fields_dict.dimension_type;
        var df = field && field.df;
        if (!df || String(df.fieldtype || "") !== "Select") return;
        var options = dimensionTypeOptions();
        try {
            if (JSON.stringify(df.options) === JSON.stringify(options)) return;
        } catch (e) {
            // so sánh lỗi thì cứ đặt lại
        }
        try {
            frm.set_df_property("dimension_type", "options", options);
            if (typeof frm.refresh_field === "function") {
                frm.refresh_field("dimension_type");
            }
        } catch (e) {
            // site cũ không nhận mảng options thì giữ nhãn gốc
        }
    }

    if (typeof window !== "undefined") {
        window.AlumGlassPricingDimension = {
            dimensionTypeOptions: dimensionTypeOptions,
            localizeEnums: localizeEnums,
        };
    }

    if (typeof frappe !== "undefined" && frappe.ui && frappe.ui.form
            && typeof frappe.ui.form.on === "function") {
        frappe.ui.form.on("AL Pricing Dimension", {
            refresh: function (frm) { localizeEnums(frm); },
        });
    }
})();
