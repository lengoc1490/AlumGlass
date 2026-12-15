// AL Variable Library — nhãn tiếng Việt cho cột Kiểu dữ liệu ở danh sách.
//
// Giá trị lưu trong DB vốn là tiếng Anh (Float/Int/Select/Link/…). Form đã
// đổi nhãn bằng options dạng {value, label}; danh sách dùng formatters để
// người dùng không thấy mã kỹ thuật. Đồng bộ chuỗi với al_variable_library.js.
(function () {
    "use strict";

    function _t(text) {
        return (typeof __ === "function") ? __(text) : String(text);
    }

    var VAR_TYPE_LABELS = {
        Float: "Số lẻ",
        Int: "Số nguyên",
        Data: "Chữ",
        Select: "Danh sách chọn",
        Link: "Liên kết",
        Check: "Có/Không",
        Currency: "Tiền tệ",
        Percent: "Phần trăm",
    };
    // Nhãn CŨ còn sót trong dữ liệu — nhận và quy về bộ chuẩn (khớp form).
    var VAR_TYPE_ALIASES = {
        "Số thập phân": "Float",
        "Chọn danh sách": "Select",
        "Liên kết bảng dữ liệu": "Link",
        "Tiền": "Currency",
        "Đúng/Sai": "Check",
    };

    function varTypeCell(value) {
        var raw = String(value === null || value === undefined ? "" : value).trim();
        if (!raw) return "";
        if (VAR_TYPE_LABELS[raw]) return _t(VAR_TYPE_LABELS[raw]);
        var key = VAR_TYPE_ALIASES[raw];
        return _t(key ? VAR_TYPE_LABELS[key] : raw);
    }

    if (typeof frappe !== "undefined" && frappe.listview_settings) {
        frappe.listview_settings["AL Variable Library"] = Object.assign(
            frappe.listview_settings["AL Variable Library"] || {},
            {
                formatters: {
                    var_type: function (value) { return varTypeCell(value); },
                },
            }
        );
    }
})();
