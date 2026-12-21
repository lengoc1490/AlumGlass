// AL Bom Item — Client Script (dòng con của AL BOM)
// Module: AL Bom Engine
//
// ⚠ NẠP QUA `app_include_js`, KHÔNG qua `doctype_js`: đây là doctype CON,
// Frappe v14 chỉ eval `__js` của doctype đang mở form — dòng con dùng chung
// script_manager của form CHA nên `doctype_js` cho doctype con không chạy.
// Tệp này chỉ ĐĂNG KÝ handler `frappe.ui.form.on("AL Bom Item", …)`.
//
// MÔ HÌNH CHỌN MÃ (Owner chốt 2026-12-15):
//   · Cách chọn mã: `Fixed` = Mã cố định | `Rule` = Theo quy tắc (bỏ Formula).
//   · Quy tắc tự khai dữ liệu tra (`AL Rule.input_variable` + `input_scope`):
//       - ROW    ⇒ dòng BOM chọn DÒNG NGUỒN ở ô hiển thị `rule_input_row`
//                  ("Lấy dữ liệu từ dòng"); danh sách dòng lấy từ chính bộ BOM.
//       - GLOBAL ⇒ quy tắc tự lấy thông số lượt tính, không cần chọn dòng.
//       - chưa khai ⇒ cảnh báo mở quy tắc khai "Tra theo".
//   · Khối `rule_help_html`: câu quy tắc + điều kiện tra + nút Xem quy tắc /
//     Thử tra. Không còn ô/popup biểu thức cũ.
//
// RÀNG BUỘC
//   - Dòng CHƯA LƯU (cdn `new-…`) vẫn render bình thường (không đọc DB).
//   - Chưa có `item_rule` ⇒ ⛔ gọi API quy tắc.
//   - Site chưa migrate (thiếu field mô tả / `input_variable`) ⇒ vẫn chạy,
//     hiện câu hướng dẫn cấu hình quy tắc, ⛔ làm vỡ form.
//   - ⛔ phơi `rule_code` / `items.…` ra câu người dùng.
// ═══════════════════════════════════════════════════════════════════════════

frappe.ui.form.on("AL Bom Item", {
    form_render: function (frm, cdt, cdn) {
        _al_bom_item_render(frm, cdt, cdn, 0);
    },
    refresh: function (frm, cdt, cdn) {
        _al_bom_item_render(frm, cdt, cdn, 0);
    },
    item_selection_mode: function (frm, cdt, cdn) {
        _al_bom_item_render(frm, cdt, cdn, 0);
    },
    item_rule: function (frm, cdt, cdn) {
        _al_bom_item_render(frm, cdt, cdn, 0);
    },
    rule_input_row: function (frm, cdt, cdn) {
        _al_bom_item_render(frm, cdt, cdn, 0);
    },
    slug: function (frm, cdt, cdn) {
        _al_bom_item_handle_slug(frm, cdt, cdn);
    },
    is_representative_glass: function (frm, cdt, cdn) {
        _al_bom_item_handle_representative_glass(frm, cdt, cdn);
    },
});

//: Mã kính đại diện mặc định khi tạo dòng BOM kính — chỉ là dự phòng khi
//: server chưa trả `glass_representative_default` (đồng bộ với
//: `al_bom_item.GLASS_REPRESENTATIVE_DEFAULT`).
var AL_BOM_ITEM_GLASS_DEFAULT = "KINH-01";

/** Dòng con chưa lưu (name trống hoặc `new-…`). */
function _al_bom_item_is_new_row(row) {
    var name = String((row && row.name) || "");
    return !name || name.indexOf("new-") === 0;
}

/**
 * Ô «Mã hàng» của dòng BOM:
 *   · tích «Kính đại diện» ⇒ chỉ mời Item kính đại diện (`KINH-01`…);
 *   · không tích ⇒ hành vi cũ (chọn mã vật tư chính xác).
 * Đặt 1 lần cho bảng con của form cha (lặp lại vô hại).
 */
function _al_bom_item_setup_item_query(frm, table) {
    if (!frm || typeof frm.set_query !== "function") return;
    var field = frm.fields_dict && frm.fields_dict[table];
    if (!field || !field.grid) return;
    try {
        frm.set_query("item_code", table, function (doc, cdt, cdn) {
            var row = null;
            if (cdt && cdn && typeof locals !== "undefined"
                    && locals[cdt] && locals[cdt][cdn]) {
                row = locals[cdt][cdn];
            }
            if (row && Number(row.is_representative_glass || 0)) {
                return {
                    query: "alumglass.al_bom_engine.doctype.al_bom_item."
                        + "al_bom_item.glass_representative_item_query",
                };
            }
            return {};
        });
    } catch (e) {
        console.warn("[AlumGlass] không đặt được bộ lọc mã hàng:", e);
    }
}

/** Mặc định mã kính đại diện + tích «Kính đại diện» cho dòng kính mới. */
function _al_bom_item_apply_glass_default(cdt, cdn, info) {
    var row = (typeof locals !== "undefined" && locals[cdt])
        ? locals[cdt][cdn] : null;
    if (!row || !info || !Number(info.is_glass || 0)) return false;
    if (String(row.item_selection_mode || "Fixed") !== "Fixed") return false;
    if (!_al_bom_item_is_new_row(row)) return false;
    if (String(row.item_code || "").trim()) return false;
    var defaultCode = String(info.glass_representative_default || "").trim()
        || AL_BOM_ITEM_GLASS_DEFAULT;
    frappe.model.set_value(cdt, cdn, "is_representative_glass", 1);
    frappe.model.set_value(cdt, cdn, "item_code", defaultCode);
    return true;
}

/** Chọn slug ⇒ hỏi nhóm vật tư (biết có phải dòng kính) rồi áp mặc định. */
function _al_bom_item_handle_slug(frm, cdt, cdn) {
    var row = (typeof locals !== "undefined" && locals[cdt])
        ? locals[cdt][cdn] : null;
    if (!row || !row.slug) return;
    if (typeof frappe.call !== "function") return;
    var slug = row.slug;
    frappe.call({
        method: "alumglass.al_bom_engine.doctype.al_bom_item."
            + "al_bom_item.get_slug_info",
        args: { slug: slug },
        callback: function (r) {
            var current = (typeof locals !== "undefined" && locals[cdt])
                ? locals[cdt][cdn] : null;
            if (!current || current.slug !== slug) return;
            var info = (r && r.message) || {};
            var isGlass = Number(info.is_glass || 0) ? 1 : 0;
            frappe.model.set_value(cdt, cdn, "is_glass_category", isGlass);
            if (info.category && !String(current.category || "").trim()) {
                frappe.model.set_value(cdt, cdn, "category", info.category);
            }
            if (info.line_name && !String(current.line_name || "").trim()) {
                frappe.model.set_value(cdt, cdn, "line_name", info.line_name);
            }
            // Đổi sang dòng không phải kính mà vẫn còn tích ẩn ⇒ bỏ tích để
            // người dùng không bị kẹt với ô «Kính đại diện» đã ẩn.
            if (!isGlass && Number(current.is_representative_glass || 0)) {
                frappe.model.set_value(
                    cdt, cdn, "is_representative_glass", 0);
            }
            _al_bom_item_apply_glass_default(cdt, cdn, info);
        },
    });
}

/** Tích «Kính đại diện» khi ô mã hàng còn trống ⇒ điền mã kính đại diện mặc định. */
function _al_bom_item_handle_representative_glass(frm, cdt, cdn) {
    var row = (typeof locals !== "undefined" && locals[cdt])
        ? locals[cdt][cdn] : null;
    if (!row) return;
    if (Number(row.is_representative_glass || 0)
            && !String(row.item_code || "").trim()) {
        frappe.model.set_value(cdt, cdn, "item_code",
            AL_BOM_ITEM_GLASS_DEFAULT);
    }
}

/**
 * Nhãn tiếng Việt cho ô "Cách chọn mã" — giá trị lưu DB giữ nguyên enum
 * `Fixed` / `Rule` để tương thích dữ liệu và engine.
 */
function _al_bom_item_mode_options() {
    return [
        { value: "Fixed", label: __("Mã cố định") },
        { value: "Rule", label: __("Theo quy tắc") },
    ];
}

/**
 * Danh sách chọn cho ô "Lấy dữ liệu từ dòng" — mọi dòng có mã trong bộ.
 * Giá trị lưu = slug; nhãn người-đọc = tên dòng (⛔ slug trần).
 */
function _al_bom_item_row_source_options(items, helper) {
    var out = [{ value: "", label: __("— Chọn dòng —") }];
    var seen = {};
    (Array.isArray(items) ? items : []).forEach(function (row, index) {
        if (!row) return;
        var slug = String(row.slug || "").trim();
        if (!slug || seen[slug]) return;
        seen[slug] = true;
        var label = "";
        if (helper && typeof helper.rowDisplayName === "function") {
            label = helper.rowDisplayName(row, index);
        } else {
            label = String(row.line_name || "").trim()
                || (__("Dòng chưa đặt tên") + " (" + __("Dòng") + " "
                    + (index + 1) + ")");
        }
        out.push({ value: slug, label: label });
    });
    return out;
}

function _al_bom_item_grid_row(frm, table, cdn) {
    var field = frm && frm.fields_dict && frm.fields_dict[table];
    var grid = field && field.grid;
    if (!grid) return null;
    if (typeof grid.get_row === "function") return grid.get_row(cdn);
    return (grid.grid_rows_by_docname || {})[cdn] || null;
}

/**
 * Cập nhật danh sách chọn cho 1 field Select trong dòng đang mở rộng.
 * Thử cả đường lưới (df dùng chung) lẫn `frm.set_df_property` (refresh ô
 * của đúng dòng) — Frappe đổi API giữa các bản nên bọc lỗi từng đường.
 */
function _al_bom_item_set_options(frm, table, cdn, fieldname, options) {
    var field = frm && frm.fields_dict && frm.fields_dict[table];
    var grid = field && field.grid;
    if (grid && typeof grid.update_docfield_property === "function") {
        try {
            grid.update_docfield_property(fieldname, "options", options);
        } catch (e) { /* rơi xuống đường dưới */ }
    }
    try {
        if (frm && typeof frm.set_df_property === "function") {
            frm.set_df_property(table, "options", options, cdn, fieldname, cdn);
        }
    } catch (e) { /* bỏ qua — control sẽ đọc df mới ở lần vẽ sau */ }
}

function _al_bom_item_apply_select_options(frm, table, cdn, row) {
    _al_bom_item_set_options(frm, table, cdn, "item_selection_mode",
        _al_bom_item_mode_options());
    var items = (frm.doc && frm.doc[table]) || [];
    var rowOptions = _al_bom_item_row_source_options(
        items, window.AlumGlassRuleHelper);
    // Giá trị đang lưu mà không còn trong danh sách (dòng nguồn đã xoá):
    // vẫn giữ option để control không tự xoá trắng giá trị cũ, nhưng nhãn
    // cho người đọc thấy cần chọn lại — ⛔ phơi mã dòng.
    var current = String((row && row.rule_input_row) || "").trim();
    if (current && !rowOptions.some(function (o) { return o.value === current; })) {
        rowOptions.push({
            value: current,
            label: __("Dòng đã bị xoá (cần chọn lại)"),
        });
    }
    _al_bom_item_set_options(frm, table, cdn, "rule_input_row", rowOptions);
}

// Token chống vẽ đè: metadata quy tắc về muộn cho dòng đã đổi cấu hình.
// Dùng WeakMap theo OBJECT dòng — ⛔ gắn thuộc tính lạ lên doc (doc bị gửi
// lên server khi Lưu).
var _al_bom_item_tokens = typeof WeakMap === "function" ? new WeakMap() : null;

function _al_bom_item_next_token(row) {
    if (!_al_bom_item_tokens) return 1;
    var next = (_al_bom_item_tokens.get(row) || 0) + 1;
    _al_bom_item_tokens.set(row, next);
    return next;
}

function _al_bom_item_token(row) {
    return _al_bom_item_tokens ? (_al_bom_item_tokens.get(row) || 0) : 1;
}

/**
 * Ô "Quy tắc chọn mã" chỉ mời quy tắc chọn mã vật tư đang bật.
 * Đặt 1 lần cho bảng con của form cha (lặp lại vô hại vì ghi đè cùng hàm).
 */
function _al_bom_item_setup_rule_query(frm, table) {
    if (!frm || typeof frm.set_query !== "function") return;
    var field = frm.fields_dict && frm.fields_dict[table];
    if (!field || !field.grid) return;
    try {
        frm.set_query("item_rule", table, function () {
            return { filters: { result_type: "ITEM", is_active: 1 } };
        });
    } catch (e) {
        console.warn("[AlumGlass] không đặt được bộ lọc quy tắc chọn mã:", e);
    }
}

/**
 * Vẽ lại các vùng hỗ trợ của 1 dòng. `attempt` = số lần đã thử (grid form có
 * thể chưa dựng xong ngay sau form_render ⇒ thử lại có giới hạn).
 */
function _al_bom_item_render(frm, cdt, cdn, attempt) {
    if (!frm || !cdt || !cdn) return;
    var row = locals[cdt] && locals[cdt][cdn];
    if (!row) return;
    var table = row.parentfield || "items";
    var helper = window.AlumGlassRuleHelper;

    _al_bom_item_setup_rule_query(frm, table);
    _al_bom_item_setup_item_query(frm, table);
    _al_bom_item_apply_select_options(frm, table, cdn, row);
    if (!helper) return;

    // Biến "Tra theo" do engine TỰ TÍNH cần danh mục biến (cờ `computed`);
    // chưa có thì nạp nền rồi vẽ lại đúng 1 lượt.
    _al_bom_item_ensure_input_vars(function () {
        _al_bom_item_render(frm, table, cdn, 0);
    });

    var $qtyHelper = helper.rowFieldWrapper(frm, table, cdn, "qty_helper_html");
    var $ruleHelp = helper.rowFieldWrapper(frm, table, cdn, "rule_help_html");

    if (!$qtyHelper.length && !$ruleHelp.length) {
        // Ô HTML chưa có trong form (dòng thu gọn / site chưa migrate) —
        // thử lại vài nhịp rồi bỏ, KHÔNG ném lỗi.
        if (attempt < 3) {
            setTimeout(function () {
                _al_bom_item_render(frm, cdt, cdn, attempt + 1);
            }, 150);
        }
        return;
    }

    if ($qtyHelper.length) _al_bom_item_render_qty_button(frm, table, cdn, $qtyHelper);
    if ($ruleHelp.length) _al_bom_item_render_rule_help(frm, table, cdn, row, $ruleHelp);
}

function _al_bom_item_render_qty_button(frm, table, cdn, $wrap) {
    var html = '<div style="margin:4px 0 2px;">'
        + '<button type="button" class="btn btn-xs btn-default" data-role="open-insert">'
        + "🧩 " + __("Chọn công thức") + "</button></div>";
    $wrap.html(html);
    $wrap.off(".alrule");
    $wrap.on("click.alrule", "[data-role='open-insert']", function () {
        var row = locals["AL Bom Item"] && locals["AL Bom Item"][cdn];
        var items = (frm.doc && frm.doc[table]) || [];
        window.AlumGlassRuleHelper.openInsert({
            frm: frm,
            child_table: table,
            cdn: cdn,
            fieldname: "qty",
            item_fields: ["width", "height"],
            line_label: _al_bom_item_line_name(
                window.AlumGlassRuleHelper, row, items),
        });
    });
}

/** Câu hướng dẫn khi thiếu cấu hình — nói ĐÚNG ô cần sửa. */
function _al_bom_item_hint(text) {
    return '<div style="font-size:12px;color:#b45309;line-height:1.5;">'
        + text + "</div>";
}

function _al_bom_item_buttons(buttons) {
    var html = '<div style="margin-top:4px;">';
    buttons.forEach(function (button) {
        var cls = button.primary ? "btn btn-xs btn-warning" : "btn btn-xs btn-default";
        html += '<button type="button" class="' + cls + '" '
            + 'data-role="' + button.role + '" style="margin-right:4px;"'
            + (button.disabled ? " disabled" : "") + ">"
            + button.label + "</button>";
    });
    return html + "</div>";
}

/**
 * Nhãn dòng người-đọc — có helper mới thì dùng (fallback "Dòng chưa đặt tên
 * (Dòng N)"); trình duyệt còn cache `rule_helper.js` CŨ (thiếu hàm) thì để
 * trống, ⛔ rơi về slug.
 */
function _al_bom_item_line_name(helper, row, items) {
    if (!row) return "";
    if (helper && typeof helper.rowDisplayName === "function") {
        var index = (typeof helper.rowIndexBySlug === "function")
            ? helper.rowIndexBySlug(items, row.slug) : -1;
        return helper.rowDisplayName(row, index);
    }
    return row.line_name || "";
}

/**
 * Danh mục biến "Tra theo" (cờ `computed`) chưa có ⇒ nạp MỘT lần rồi vẽ
 * lại, để biến engine tự tính liệt kê được mọi dòng BOM (#4). Lỗi ⇒ thôi,
 * giữ hành vi cũ (⛔ chặn người dùng).
 */
var _al_bom_item_input_vars_requested = false;
function _al_bom_item_ensure_input_vars(callback) {
    var helper = window.AlumGlassRuleHelper;
    if (!helper || typeof helper.fetchInputVariables !== "function") return;
    if (typeof helper.cachedInputVariables === "function"
            && helper.cachedInputVariables().length) return;
    if (_al_bom_item_input_vars_requested) return;
    _al_bom_item_input_vars_requested = true;
    helper.fetchInputVariables().then(function () {
        if (typeof callback === "function") callback();
    }).catch(function () { /* giữ hành vi cũ */ });
}

/**
 * Câu khi quy tắc ROW CHƯA chọn dòng nguồn — nói thẳng hậu quả (dòng chưa có
 * mã vật tư) + việc cần làm. THUẦN (test bằng Node).
 */
function _al_bom_item_pick_row_hint(label, hasOptions) {
    if (hasOptions) {
        return __("Quy tắc khai tra theo <b>{0}</b> — chưa chọn dòng ở ô <b>Lấy dữ liệu từ dòng</b> nên dòng này <b>chưa có mã vật tư</b>. Chọn dòng chứa dữ liệu.", [label]);
    }
    return __("Quy tắc khai tra theo <b>{0}</b> nhưng bộ này chưa có dòng nào chứa dữ liệu đó nên dòng này <b>chưa có mã vật tư</b> — nhập số liệu cho dòng nguồn (ví dụ dòng kính) trước, rồi chọn dòng ở ô <b>Lấy dữ liệu từ dòng</b>.", [label]);
}

/**
 * Câu khi dòng nguồn ĐÃ chọn nhưng KHÔNG đọc được dữ liệu — nêu rõ thiếu cái
 * gì, làm gì, và hậu quả. `lineName` rỗng = dòng đã bị xoá khỏi bộ. THUẦN.
 */
function _al_bom_item_source_missing_hint(lineName, label) {
    if (lineName) {
        return __("Dòng <b>“{0}”</b> chưa có <b>{1}</b> — nhập số liệu cho dòng đó, hoặc chọn dòng khác ở ô <b>Lấy dữ liệu từ dòng</b>. Dòng này sẽ không ra mã vật tư.", [lineName, label]);
    }
    return __("Dòng nguồn đã chọn không còn trong bộ này — chọn lại ở ô <b>Lấy dữ liệu từ dòng</b>.");
}

/**
 * Khối "Điều kiện tra" NGAY DƯỚI câu quy tắc (Owner 2026-11-25): người dựng
 * báo giá thấy quy tắc tra theo cái gì, mấy điều kiện, phạm vi nào — ⛔ phải
 * mở tài liệu quy tắc.
 *
 * Vẽ NGAY bằng mã vật tư (⛔ chờ API), rồi tra TÊN của mã và vẽ lại. Lỗi /
 * không có quyền ⇒ khối trống, ⛔ làm vỡ form. Lượt về muộn (dòng đã đổi
 * quy tắc) ⇒ bỏ qua.
 */
function _al_bom_item_paint_conditions(meta, $slot, isStale) {
    if (!$slot || !$slot.length) return;
    var helper = window.AlumGlassRuleHelper;
    if (!helper || typeof helper.ruleConditionPreviewHtml !== "function") return;
    if (!meta) {
        $slot.empty();
        return;
    }

    function paint(names) {
        var html = "";
        if (helper.isRuleActive(meta) === false) {
            html += '<div style="font-size:11px;color:#b45309;margin-top:2px;">⚠ '
                + helper.escapeHtml(__("Quy tắc đang tắt nên các điều kiện dưới đây chưa áp dụng."))
                + "</div>";
        }
        html += helper.ruleConditionPreviewHtml(meta, {
            max: 3,
            item_names: names || {},
            heading: "compact",
        });
        $slot.html(html);
    }

    var codes = (typeof helper.ruleConditionItemCodes === "function")
        ? helper.ruleConditionItemCodes(meta) : [];
    var known = (typeof helper.cachedItemNames === "function")
        ? helper.cachedItemNames(codes) : {};
    paint(known);

    var missing = codes.filter(function (code) {
        return known[code] === undefined;
    });
    if (!missing.length || typeof helper.fetchItemNames !== "function") return;
    helper.fetchItemNames(codes).then(function (names) {
        if (isStale()) return;
        paint(names);
    }).catch(function () { /* giữ mã vật tư */ });
}

function _al_bom_item_render_rule_help(frm, table, cdn, row, $wrap) {
    var helper = window.AlumGlassRuleHelper;

    if (row.item_selection_mode !== "Rule") {
        $wrap.empty().off(".alrule");
        return;
    }

    var ruleCode = String(row.item_rule || "").trim();
    var items = (frm.doc && frm.doc[table]) || [];

    var viewButton = { role: "view-rule", label: __("Xem quy tắc"), disabled: !ruleCode };
    var tryButton = { role: "try-rule", label: __("Thử tra"), disabled: !ruleCode };

    function setContent(html, handlers) {
        $wrap.html(html).off(".alrule");
        Object.keys(handlers || {}).forEach(function (role) {
            $wrap.on("click.alrule", "[data-role='" + role + "']", handlers[role]);
        });
    }

    if (!ruleCode) {
        setContent(_al_bom_item_hint(
            __("Chưa chọn quy tắc cho dòng này. Chọn quy tắc ở ô <b>Quy tắc chọn mã</b> phía trên.")
        ));
        return;
    }

    var token = _al_bom_item_next_token(row);
    setContent('<div style="font-size:12px;color:#94a3b8;">'
        + helper.escapeHtml(__("Đang đọc thông tin quy tắc…")) + "</div>");

    function isStale() {
        return _al_bom_item_token(row) !== token || row.item_rule !== ruleCode;
    }

    function openRule() {
        _al_bom_item_open_rule(ruleCode);
    }

    function openTry(meta, label, variable, rowSlug, inputLabel) {
        var samplePromise;
        if (rowSlug && variable) {
            samplePromise = helper.fetchOptionSample({
                value: helper.ruleRowOptionExpr(rowSlug, variable),
                label: label,
                sample_value: null,
            }, items);
        } else {
            samplePromise = helper.fetchVariableSample(frm, table, variable);
        }
        samplePromise.then(function (sample) {
            helper.openRulePreview({
                rule_code: ruleCode,
                input_value: sample,
                input_label: inputLabel || label,
                rule_name: String((meta && meta.rule_name) || ""),
                global_value_missing: !rowSlug && (sample === null
                    || sample === undefined || sample === ""),
                variable_label: label,
            });
        });
    }

    function paintGlobal(meta) {
        var variable = helper.ruleInputVariable(meta);
        var label = helper.ruleInputLabel(meta);
        var html = '<div style="font-size:12px;color:#0f172a;line-height:1.5;">'
            + helper.ruleGlobalSentenceHtml(meta) + "</div>"
            + '<div data-role="conditions"></div>'
            + '<div style="font-size:11px;color:#64748b;margin-top:2px;">'
            + helper.escapeHtml(__("Quy tắc tự lấy giá trị khi tính — dòng này không cần chọn dòng nguồn."))
            + "</div>"
            + '<div data-role="global-value" style="margin-top:4px;"></div>'
            + _al_bom_item_buttons([viewButton, tryButton]);

        setContent(html, {
            "view-rule": openRule,
            "try-rule": function () {
                openTry(meta, label, variable, "", label);
            },
        });
        _al_bom_item_paint_conditions(
            meta, $wrap.find("[data-role='conditions']"), isStale);

        helper.fetchVariableSample(frm, table, variable).then(function (sample) {
            if (isStale()) return;
            if (sample === null || sample === undefined || sample === "") {
                var missingHtml = (typeof helper.variableMissingNoticeHtml === "function")
                    ? helper.variableMissingNoticeHtml(label)
                    : _al_bom_item_hint(__("Chưa có {0} cho lượt tính này — kiểm tra tham số báo giá rồi tính lại.", [helper.escapeHtml(label)]));
                $wrap.find("[data-role='global-value']").html(missingHtml);
            }
        });
    }

    function paintRow(meta) {
        var variable = helper.ruleInputVariable(meta);
        var label = helper.ruleInputLabel(meta);
        var inputVariables = (typeof helper.cachedInputVariables === "function")
            ? helper.cachedInputVariables() : [];
        var computed = (typeof helper.ruleInputVariableComputed === "function")
            && helper.ruleInputVariableComputed(inputVariables, variable) === true;
        var options = helper.buildRuleRowOptions(meta, items, { variables: inputVariables });
        var rowSlug = String(row.rule_input_row || "").trim();
        var refRow = rowSlug ? helper.findRowBySlug(items, rowSlug) : null;
        var escape = helper.escapeHtml;

        // Cập nhật danh sách chọn theo quy tắc (chỉ dòng có dữ liệu cần).
        if (options.length) {
            var selectOptions = [{ value: "", label: __("— Chọn dòng —") }];
            options.forEach(function (option) {
                selectOptions.push({ value: option.slug, label: option.line_name });
            });
            if (rowSlug && !options.some(function (o) { return o.slug === rowSlug; })) {
                selectOptions.push({
                    value: rowSlug,
                    label: _al_bom_item_line_name(helper, refRow, items)
                        || __("Dòng đã bị xoá (cần chọn lại)"),
                });
            }
            _al_bom_item_set_options(frm, table, cdn, "rule_input_row", selectOptions);
        }

        if (!rowSlug) {
            var hint = _al_bom_item_pick_row_hint(escape(label), options.length > 0);
            setContent(_al_bom_item_hint(hint)
                + '<div data-role="conditions"></div>'
                + _al_bom_item_buttons([viewButton]), {
                "view-rule": openRule,
            });
            _al_bom_item_paint_conditions(
                meta, $wrap.find("[data-role='conditions']"), isStale);
            return;
        }
        if (!refRow || (!computed && !helper.rowSupportsVariable(refRow, variable))) {
            var refName = refRow
                ? _al_bom_item_line_name(helper, refRow, items)
                : "";
            setContent(_al_bom_item_hint(
                _al_bom_item_source_missing_hint(escape(refName), escape(label))
            ) + '<div data-role="conditions"></div>'
                + _al_bom_item_buttons([viewButton]), {
                "view-rule": openRule,
            });
            _al_bom_item_paint_conditions(
                meta, $wrap.find("[data-role='conditions']"), isStale);
            return;
        }

        var lineName = _al_bom_item_line_name(helper, refRow, items);
        var html = '<div style="font-size:12px;color:#0f172a;line-height:1.5;">'
            + helper.ruleRowSentenceHtml(meta, lineName)
            + '<span data-role="current"></span></div>'
            + '<div data-role="conditions"></div>'
            + _al_bom_item_buttons([viewButton, tryButton]);

        setContent(html, {
            "view-rule": openRule,
            "try-rule": function () {
                openTry(meta, label, variable, rowSlug, label);
            },
        });
        _al_bom_item_paint_conditions(
            meta, $wrap.find("[data-role='conditions']"), isStale);

        helper.fetchOptionSample({
            value: helper.ruleRowOptionExpr(rowSlug, variable),
            label: label,
            sample_value: null,
        }, items).then(function (sample) {
            if (isStale() || sample === null || sample === undefined || sample === "") return;
            return helper.callPreviewRule(ruleCode, sample).then(function (resp) {
                if (isStale()) return;
                var result = "";
                if (resp && !helper.isPreviewError(resp) && resp.success !== false) {
                    result = helper.resultText(resp);
                }
                $wrap.find("[data-role='current']").html(
                    helper.ruleCurrentValueHtml(sample, result));
            });
        });
    }

    function paintMissingDeclared(meta) {
        var html = _al_bom_item_hint(
            __("Quy tắc này chưa khai <b>Tra theo</b> dữ liệu nào nên dòng sẽ không chọn được mã vật tư. Bấm <b>Xem quy tắc</b>, chọn dữ liệu đem tra rồi lưu lại quy tắc.")
        ) + '<div data-role="conditions"></div>'
            + _al_bom_item_buttons([viewButton, tryButton]);
        setContent(html, {
            "view-rule": openRule,
            "try-rule": function () {
                openTry(meta || {}, __("giá trị đem tra"), "", "", __("giá trị đem tra"));
            },
        });
        _al_bom_item_paint_conditions(
            meta, $wrap.find("[data-role='conditions']"), isStale);
    }

    helper.fetchRuleForCode(ruleCode).then(function (meta) {
        if (isStale()) return;
        var variable = helper.ruleInputVariable(meta);
        var scope = helper.ruleInputScope(meta);
        if (meta && variable && scope === "GLOBAL") paintGlobal(meta);
        else if (meta && variable && scope === "ROW") paintRow(meta);
        else paintMissingDeclared(meta);
    });
}

function _al_bom_item_open_rule(ruleCode) {
    if (!ruleCode) return;
    var url = "";
    var helper = window.AlumGlassRuleHelper;
    if (helper && typeof helper.ruleFormRoute === "function") {
        url = helper.ruleFormRoute(ruleCode);
    }
    if (!url) url = "/app/al-rule/" + encodeURIComponent(ruleCode);
    window.open(url, "_blank");
}
