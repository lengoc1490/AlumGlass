// AL Cost Bucket — Client Script
// Module: AL Bom Engine
//
// Nhãn tiếng Việt cho ô "Vai trò nhóm" và "Cách tính": giá trị lưu trong DB
// giữ nguyên mã (LEAF/AGGREGATE, aggregate_from_items/formula/…) vì engine so
// khớp theo giá trị lưu; chỉ đổi nhãn hiển thị trên form.
(function () {
    "use strict";

    function _t(text) {
        return (typeof __ === "function") ? __(text) : String(text);
    }

    var BUCKET_ROLE_OPTIONS = [
        { value: "LEAF", label: "Từ dòng vật tư" },
        { value: "AGGREGATE", label: "Tổng hợp / công thức" },
    ];

    var SOURCE_TYPE_OPTIONS = [
        { value: "aggregate_from_items", label: "Cộng từ các dòng vật tư" },
        { value: "formula", label: "Công thức giá thành" },
        { value: "doctype_query", label: "Tra từ bảng dữ liệu khác" },
        { value: "custom_function", label: "Hàm tính riêng" },
        { value: "constant", label: "Số cố định" },
        { value: "pipeline", label: "Chuỗi bước tính" },
        { value: "conditional", label: "Tính theo điều kiện" },
        { value: "fallback_chain", label: "Thử lần lượt nhiều nguồn" },
    ];

    var OPTIONS_BY_FIELD = {
        bucket_role: BUCKET_ROLE_OPTIONS,
        source_type: SOURCE_TYPE_OPTIONS,
    };

    function optionsFor(fieldname) {
        return (OPTIONS_BY_FIELD[fieldname] || []).map(function (option) {
            return { value: option.value, label: _t(option.label) };
        });
    }

    function localizeEnums(frm) {
        if (!frm || typeof frm.set_df_property !== "function") return;
        Object.keys(OPTIONS_BY_FIELD).forEach(function (fieldname) {
            var field = frm.fields_dict && frm.fields_dict[fieldname];
            var df = field && field.df;
            if (!df || String(df.fieldtype || "") !== "Select") return;
            var options = optionsFor(fieldname);
            try {
                if (JSON.stringify(df.options) === JSON.stringify(options)) return;
            } catch (e) {
                // so sánh lỗi thì cứ đặt lại
            }
            try {
                frm.set_df_property(fieldname, "options", options);
                if (typeof frm.refresh_field === "function") {
                    frm.refresh_field(fieldname);
                }
            } catch (e) {
                // site cũ không nhận mảng options thì giữ nhãn gốc
            }
        });
    }

    if (typeof window !== "undefined") {
        window.AlumGlassCostBucket = {
            bucketRoleOptions: function () { return optionsFor("bucket_role"); },
            sourceTypeOptions: function () { return optionsFor("source_type"); },
            localizeEnums: localizeEnums,
        };
    }

    if (typeof frappe !== "undefined" && frappe.ui && frappe.ui.form
            && typeof frappe.ui.form.on === "function") {
        frappe.ui.form.on("AL Cost Bucket", {
            refresh: function (frm) { localizeEnums(frm); },
        });
    }
})();
