// AL Cost Bucket — Client Script (DANH SÁCH)
// Nhãn tiếng Việt cho cột "Vai trò nhóm" và "Cách tính" thay vì mã lưu trong
// DB. Đồng bộ chuỗi với al_cost_bucket.js.
(function () {
    "use strict";

    function _t(text) {
        return (typeof __ === "function") ? __(text) : String(text);
    }

    var BUCKET_ROLE_LABELS = {
        LEAF: "Từ dòng vật tư",
        AGGREGATE: "Tổng hợp / công thức",
    };

    var SOURCE_TYPE_LABELS = {
        aggregate_from_items: "Cộng từ các dòng vật tư",
        formula: "Công thức giá thành",
        doctype_query: "Tra từ bảng dữ liệu khác",
        custom_function: "Hàm tính riêng",
        constant: "Số cố định",
        pipeline: "Chuỗi bước tính",
        conditional: "Tính theo điều kiện",
        fallback_chain: "Thử lần lượt nhiều nguồn",
    };

    function labelFrom(map, value) {
        var raw = String(value === null || value === undefined ? "" : value).trim();
        if (!raw) return "";
        return _t(map[raw] || raw);
    }

    if (typeof frappe !== "undefined" && frappe.listview_settings) {
        frappe.listview_settings["AL Cost Bucket"] = Object.assign(
            frappe.listview_settings["AL Cost Bucket"] || {},
            {
                formatters: {
                    bucket_role: function (value) {
                        return labelFrom(BUCKET_ROLE_LABELS, value);
                    },
                    source_type: function (value) {
                        return labelFrom(SOURCE_TYPE_LABELS, value);
                    },
                },
            }
        );
    }
})();
