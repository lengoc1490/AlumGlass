#!/usr/bin/env node
/**
 * Test Node thuần cho phần HIỂN THỊ số đo trong bảng "Chi tiết vật tư" của
 * alumglass/alumglass/doctype/overrides/quotation.js (hàm
 * `render_bom_result_display` + helper `alumglass.fmt_dimension`).
 *
 * KHÔNG cần site, KHÔNG cần npm/cài package — chạy:
 *     node alumglass/tests/js/test_quotation_display.js
 *
 * Yêu cầu Owner (2026-11-21): "cột rộng, cao nếu giá trị = 0 thì hiển thị -
 * tương tự như cột trọng lượng".
 *
 * Phủ:
 *   (1) fmt_dimension — mọi dạng "chưa có số đo" phải ra "—", số thật ra số đã
 *       format, NaN/chuỗi rác KHÔNG được in "NaN"
 *   (2) render_bom_result_display — 2 ô Rộng/Cao dùng helper đó; cột Số lượng /
 *       Đơn giá / Thành tiền / Trọng lượng KHÔNG bị đổi hành vi
 *
 * File quotation.js là doctype_js của Frappe (nạp trong trình duyệt) nên trước
 * khi require() ta stub môi trường Frappe tối thiểu, y như
 * test_quotation_glass_pick.js.
 */
"use strict";

const path = require("path");

// ── Stub môi trường Frappe tối thiểu ────────────────────────────────────
global.__ = function (s, args) {
    let out = String(s);
    if (args && args.length !== undefined) {
        out = out.replace(/\{(\d+)\}/g, function (m, i) {
            return args[Number(i)] === undefined ? m : String(args[Number(i)]);
        });
    }
    return out;
};
global.document = {};

// format_number: ngăn nghìn bằng dấu phẩy (locale en) — đủ để khẳng định
// "giá trị số thật đã được format" mà không phụ thuộc site.
global.format_number = function (value) {
    const n = Number(value);
    if (!isFinite(n)) return String(value);
    const rounded = Math.round(n * 100) / 100;
    const parts = String(rounded).split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return parts.join(".");
};
global.format_currency = function (value) {
    return global.format_number(value) + " đ";
};

global.frappe = {
    provide(ns) {
        const parts = String(ns).split(".");
        let obj = global;
        parts.forEach((p) => {
            if (!obj[p]) obj[p] = {};
            obj = obj[p];
        });
    },
    ui: { form: { on() {} } },
    utils: {},
    call() {},
    get_doc() { return {}; },
};
global.$ = function () {
    const jq = {
        length: 0,
        on() { return jq; }, off() { return jq; },
        find() { return jq; }, first() { return jq; },
        append() { return jq; }, prepend() { return jq; },
        attr() { return jq; }, css() { return jq; },
        text() { return jq; }, html() { return jq; },
        val() { return ""; }, empty() { return jq; },
    };
    return jq;
};

const alumglass = require(path.join(
    __dirname, "..", "..", "alumglass", "doctype", "overrides", "quotation.js"));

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

function eq(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error((msg || "không khớp") + "\n        thực tế: " + a + "\n        mong đợi: " + e);
}

function assert(cond, msg) {
    if (!cond) throw new Error(msg || "assert thất bại");
}

// ── Đọc bảng Chi tiết vật tư từ HTML renderer ──────────────────────────
// Dòng vật tư có class `al-bom-lines-group-row`; hàng đầu nhóm
// `al-bom-lines-group-head` (colspan 19 + ô tổng Thành tiền) không tính là
// dòng dữ liệu. 20 cột: 0 STT, 1 Nhóm, 2 Mã vật tư, 3 Tên vật tư,
// 4 Rộng, 5 Cao, 6 Dày, 7 SL, 8 Tổng SL, 9 Tổng Dài, 10 Trọng lượng, 11 KL,
// 12 ĐVT, 13 Màu sắc, 14 Nơi cấp, 15 Vị trí lắp đặt, 16 Góc cắt, 17 Ghi chú,
// 18 Đơn giá, 19 Thành tiền.
function lines_tbody(html) {
    const s = String(html);
    const m = /<table[^>]*al-bom-lines-table[^>]*>[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/.exec(s);
    return m ? m[1] : "";
}

function table_rows(bodyHtml) {
    const out = [];
    const re = /<tr\b([^>]*)>([\s\S]*?)<\/tr>/g;
    let m;
    while ((m = re.exec(String(bodyHtml || "")))) {
        out.push({
            attrs: m[1],
            html: m[0],
            inner: m[2],
            isGroupHead: /al-bom-lines-group-head/.test(m[1]),
            isLineRow: /al-bom-lines-group-row/.test(m[1]),
        });
    }
    return out;
}

function td_inners(rowHtml) {
    const out = [];
    const re = /<td\b[^>]*>([\s\S]*?)<\/td>/g;
    let m;
    while ((m = re.exec(String(rowHtml || "")))) out.push(m[1].trim());
    return out;
}

function strip_tags(s) {
    return String(s || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function row_cells(html, rowIndex) {
    const rows = table_rows(lines_tbody(html)).filter((r) => r.isLineRow);
    const row = rows[rowIndex || 0];
    if (!row) throw new Error("không tìm thấy dòng vật tư trong HTML");
    return td_inners(row.html).map(strip_tags);
}

function line_row_htmls(html) {
    return table_rows(lines_tbody(html)).filter((r) => r.isLineRow);
}

function group_head_htmls(html) {
    return table_rows(lines_tbody(html)).filter((r) => r.isGroupHead);
}

function render_lines(lines, opts) {
    return alumglass.render_bom_result_display(
        { summary: { calculated: false }, lines: lines, buckets: [], cost_template: [] },
        opts || { collapsible: false });
}

const fmt = alumglass.fmt_dimension;

// ═════════════════════════════════════════════════════════════════════════
// (1) fmt_dimension — "chưa có số đo" ⇒ "—"
// ═════════════════════════════════════════════════════════════════════════
check("(1a) số 0 (mọi dạng) → '—', ⛔ không in '0'", () => {
    eq(fmt(0), "—", "0 (number)");
    eq(fmt(0.0), "—", "0.0 (number)");
    eq(fmt("0"), "—", "chuỗi '0'");
    eq(fmt("0.0"), "—", "chuỗi '0.0'");
    eq(fmt("  0  "), "—", "chuỗi '  0  '");
    eq(fmt(-0), "—", "-0");
});

check("(1b) rỗng / null / undefined / khoảng trắng → '—'", () => {
    eq(fmt(null), "—");
    eq(fmt(undefined), "—");
    eq(fmt(""), "—");
    eq(fmt("  "), "—");
    eq(fmt("\t\n"), "—");
});

check("(1c) số đo thật → format_number (ngăn nghìn)", () => {
    eq(fmt(1200), "1,200");
    eq(fmt("1200"), "1,200", "chuỗi số cũng phải hiện số");
    eq(fmt(1200.5), "1,200.5");
    eq(fmt(" 900 "), "900", "bỏ khoảng trắng thừa");
    eq(fmt(1), "1");
});

check("(1d) giá trị không phải số → '—', ⛔ tuyệt đối không in 'NaN'", () => {
    eq(fmt("abc"), "—");
    eq(fmt(NaN), "—");
    eq(fmt("NaN"), "—");
    // Bất biến: đầu ra không bao giờ chứa 'NaN' / 'undefined' / 'null'
    ["abc", NaN, "NaN", undefined, null, Infinity, "  ", ""].forEach((v) => {
        const out = fmt(v);
        assert(out === "—", "giá trị rác " + JSON.stringify(String(v)) + " phải là '—', nhận " + JSON.stringify(out));
        assert(!/NaN|undefined|null/.test(out), "đầu ra chứa rác kỹ thuật: " + out);
    });
});

check("(1e) chỉ 0 mới bị coi là 'chưa có' — số khác 0 vẫn hiện đúng", () => {
    eq(fmt(-1), "-1");
    eq(fmt(0.01), "0.01");
});

// ═════════════════════════════════════════════════════════════════════════
// (2) render_bom_result_display — 2 ô Rộng/Cao
// ═════════════════════════════════════════════════════════════════════════
check("(2a) Rộng = 0, Cao = 0 → 2 ô hiện '—' (không in '0')", () => {
    const cells = row_cells(render_lines([{
        slug: "nep", item_code: "NEP-01", label: "Nẹp", width: 0, height: 0,
        qty: 4, total_qty: 12, unit: "m", unit_price: 1000, line_total: 12000,
    }]));
    eq(cells[4], "—", "ô Rộng (mm)");
    eq(cells[5], "—", "ô Cao (mm)");
});

check("(2b) có số đo thật → ô Rộng/Cao hiện số đã format", () => {
    const cells = row_cells(render_lines([{
        slug: "kinh", item_code: "KINH-01", label: "Kính", width: 1200, height: 900,
        qty: 1, total_qty: 1, unit: "m2", unit_price: 300000, line_total: 300000,
    }]));
    eq(cells[4], "1,200");
    eq(cells[5], "900");
});

check("(2c) chuỗi '0'/null/rỗng ở dữ liệu cũ → '—' (không lọt xuống format_number)", () => {
    const cells = row_cells(render_lines([{
        slug: "a", item_code: "A", label: "A", width: "0", height: null,
        qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]));
    eq(cells[4], "—", "Rộng '0'");
    eq(cells[5], "—", "Cao null");
    const cells2 = row_cells(render_lines([{
        slug: "b", item_code: "B", label: "B", width: "", height: "   ",
        qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]));
    eq(cells2[4], "—");
    eq(cells2[5], "—");
});

check("(2d) ô rác ('abc'/NaN) → '—', ⛔ không in 'NaN' ra màn hình", () => {
    const cells = row_cells(render_lines([{
        slug: "c", item_code: "C", label: "C", width: "abc", height: NaN,
        qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]));
    eq(cells[4], "—");
    eq(cells[5], "—");
});

// ═════════════════════════════════════════════════════════════════════════
// (3) KHÔNG hồi quy các cột khác
// ═════════════════════════════════════════════════════════════════════════
check("(3a) SL = 0 vẫn in '0'; Tổng SL = 0; KL trống/0 → '—' (quy ước Pricing Center)", () => {
    const cells = row_cells(render_lines([{
        slug: "d", item_code: "D", label: "D", width: 0, height: 0,
        qty: 0, total_qty: 0, unit: "cai", unit_price: 0, line_total: 0,
    }]));
    eq(cells[7], "0", "cột SL");
    eq(cells[8], "0", "cột Tổng SL");
    eq(cells[11], "—", "cột KL 0 → '—'");
});

check("(3b) Đơn giá / Thành tiền vẫn hiện '0 đ'", () => {
    const cells = row_cells(render_lines([{
        slug: "e", item_code: "E", label: "E", width: 0, height: 0,
        qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]));
    assert(cells[18].indexOf("0 đ") !== -1, "Đơn giá phải là '0 đ', nhận: " + cells[18]);
    assert(cells[19].indexOf("0 đ") !== -1, "Thành tiền phải là '0 đ', nhận: " + cells[19]);
});

check("(3c) Trọng lượng: 0 → '—', có giá trị → số trần (kg/m ghi ở cột/ghi chú)", () => {
    const zero = row_cells(render_lines([{
        slug: "f", item_code: "F", label: "F", width: 0, height: 0,
        qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
        has_weight: true, weight_per_unit: 0,
    }]));
    eq(zero[10], "—", "Trọng lượng 0");
    const heavy = row_cells(render_lines([{
        slug: "g", item_code: "G", label: "G", width: 0, height: 0,
        qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
        has_weight: true, weight_per_unit: 2.5,
    }]));
    eq(heavy[10], "2.5", "Trọng lượng hiện số trần như Pricing Center");
    assert(heavy[10].indexOf("kg/m") === -1, "⛔ lặp kg/m trong ô Trọng lượng");
});

// ═════════════════════════════════════════════════════════════════════════
// (4) Căn cứ chọn SỐ LƯỢNG theo quy tắc — `qty_rule_trace` ưu tiên hơn `rule_trace`
// ═════════════════════════════════════════════════════════════════════════
check("(4a) chỉ có rule_trace → vẫn hiện căn cứ (dữ liệu cũ)", () => {
    const html = render_lines([{
        slug: "nep", item_code: "NEP-01", label: "Nẹp",
        qty: 4, total_qty: 4, unit_price: 0, line_total: 0,
        rule_trace: "theo Độ dày kính 10 mm → Chọn nẹp",
    }]);
    assert(html.indexOf("al-bom-rule-trace") !== -1, "thiếu khối căn cứ");
    assert(html.indexOf("theo Độ dày kính 10 mm") !== -1, "thiếu nguyên văn rule_trace");
});

check("(4b) có qty_rule_trace → hiện căn cứ số lượng, ⛔ hiện chồng rule_trace", () => {
    const html = render_lines([{
        slug: "ban_le", item_code: "BAN-LE-01", label: "Bản lề",
        qty: 8, total_qty: 8, unit_price: 0, line_total: 0,
        qty_rule_trace: "Chọn số lượng theo quy tắc “Số bản lề theo chiều cao”: "
            + "Chiều cao = 3200 mm → 4 × số cánh 2 = 8.",
        rule_trace: "CĂN-CỨ-CHỌN-MÃ-CŨ",
    }]);
    assert(html.indexOf("Số bản lề theo chiều cao") !== -1, "thiếu qty_rule_trace");
    assert(html.indexOf("CĂN-CỨ-CHỌN-MÃ-CŨ") === -1,
        "⛔ được hiện chồng rule_trace khi đã có qty_rule_trace");
});

// ═════════════════════════════════════════════════════════════════════════
// (5) UX1 chấm CHẶN vòng 2 — cột Mã vật tư ⛔ slug; nút "?" phải còn khi
//     thiếu mã (đó là lúc người dùng cần nhất).
// ═════════════════════════════════════════════════════════════════════════
// HTML của ô Mã vật tư (cột 2 trong dòng vật tư đầu tiên, giữ nguyên thẻ con).
function code_cell_html(html) {
    const rows = line_row_htmls(html);
    if (!rows.length) throw new Error("không tìm thấy dòng vật tư trong HTML");
    return td_inners(rows[0].html)[2] || "";
}

function render_rule_lines(lines, opts) {
    return render_lines(lines, Object.assign({
        collapsible: false, quotation_item: "QI-1",
    }, opts || {}));
}

check("(5a) dòng Rule THIẾU mã ⇒ 'Chưa tra được mã', ⛔ slug ra cột Mã", () => {
    const html = render_rule_lines([{
        slug: "kinh_tren", item_code: "", label: "Kính trên",
        item_selection_mode: "Rule", rule_missing_reason: "no_source_row",
        width: 0, height: 0, qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]);
    const cell = code_cell_html(html);
    assert(cell.indexOf("Chưa tra được mã") !== -1,
        "cột Mã phải nói 'Chưa tra được mã', nhận: " + cell);
    // ⛔ slug ra CHỮ hiển thị; slug kỹ thuật chỉ được nằm trong `data-slug`
    // của link mở hộp giải thích (yêu cầu bấm Mã vật tư để xem cách tra cứu).
    assert(strip_tags(cell).indexOf("kinh_tren") === -1,
        "cột Mã ⛔ được phơi slug ra chữ hiển thị: " + cell);
    assert(cell.indexOf(">kinh_tren<") === -1, "⛔ slug trong text: " + cell);
    // `title` giải thích ngắn theo `rule_missing_reason` (server mới).
    assert(cell.indexOf("chưa được chọn") !== -1,
        "title phải giải thích lý do no_source_row, nhận: " + cell);
});

check("(5a2) bom_nocode_reason dùng ô «Lấy dữ liệu từ dòng», ⛔ câu cũ", () => {
    const noSource = alumglass.bom_nocode_reason("no_source_row");
    const gone = alumglass.bom_nocode_reason("row_gone");
    const noData = alumglass.bom_nocode_reason("row_no_data");
    for (const text of [noSource, gone, noData]) {
        assert(text.indexOf("chọn dòng lấy dữ liệu") === -1,
            "còn câu cũ 'chọn dòng lấy dữ liệu': " + text);
        assert(text.indexOf("Dòng lấy dữ liệu") === -1,
            "còn câu cũ 'Dòng lấy dữ liệu': " + text);
        assert(text.toLowerCase().indexOf("dòng nguồn") !== -1,
            "phải dùng cụm 'dòng nguồn': " + text);
    }
    for (const text of [noSource, gone]) {
        assert(text.indexOf("Lấy dữ liệu từ dòng") !== -1,
            "phải chỉ ô «Lấy dữ liệu từ dòng»: " + text);
    }
});

check("(5b) dòng Rule CÓ mã ⇒ giữ nguyên mã, ⛔ câu 'Chưa tra được mã'", () => {
    const html = render_rule_lines([{
        slug: "nep_tren", item_code: "NEP-20", label: "Nẹp trên",
        item_selection_mode: "Rule",
        width: 0, height: 0, qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]);
    const cell = code_cell_html(html);
    assert(cell.indexOf("NEP-20") !== -1, "phải giữ mã thật: " + cell);
    assert(cell.indexOf("Chưa tra được mã") === -1, "có mã thì ⛔ báo thiếu");
});

check("(5c) dòng KHÔNG phải Rule mà không có mã ⇒ giữ hành vi cũ (slug)", () => {
    const html = render_rule_lines([{
        slug: "canh_doc", item_code: "", label: "Cạnh đứng",
        width: 0, height: 0, qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]);
    const cell = code_cell_html(html);
    assert(cell.indexOf("canh_doc") !== -1, "hành vi cũ phải giữ: " + cell);
    assert(cell.indexOf("Chưa tra được mã") === -1);
});

check("(5d) nút '?' VẪN hiện khi dòng Rule thiếu mã", () => {
    const html = render_rule_lines([{
        slug: "kinh_tren", item_code: "", label: "Kính trên",
        item_selection_mode: "Rule", rule_missing_reason: "row_no_data",
        width: 0, height: 0, qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]);
    assert(html.indexOf("al-bom-explain-btn") !== -1,
        "thiếu mã càng phải có nút giải thích");
    assert(html.indexOf('data-item-code=""') !== -1,
        "data-item-code được phép rỗng khi chưa có mã");
    assert(html.indexOf('data-label="Kính trên"') !== -1,
        "data-label dùng nhãn người đọc");
});

check("(5e) tiêu đề/nhãn dòng KHÔNG lộ slug khi thiếu cả tên lẫn mã", () => {
    const html = render_rule_lines([{
        slug: "dong_bi_an", item_code: "", label: "",
        item_selection_mode: "Rule",
        width: 0, height: 0, qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]);
    const cell = code_cell_html(html);
    assert(strip_tags(cell).indexOf("dong_bi_an") === -1, "⛔ slug ra chữ: " + cell);
    assert(html.indexOf('data-label="dòng vật tư"') !== -1,
        "nhãn dự phòng phải là 'dòng vật tư'");
    // Slug vẫn được phép nằm trong `data-slug` (payload kỹ thuật của nút "?"/
    // link Mã vật tư), nhưng ⛔ trong cột Mã / nhãn hiển thị.
    assert(html.indexOf(">dong_bi_an<") === -1, "⛔ slug hiện thành chữ");
});

check("ĐỐI CHỨNG ÂM — (5) bản cũ `item_code || slug` phải bị bắt đỏ", () => {
    // Bản hỏng mô phỏng đúng lỗi UX1 chấm: rơi về slug khi thiếu mã.
    const broken_cell = (ln) => String(ln.item_code || ln.slug);
    const ln = {
        slug: "kinh_tren", item_code: "", label: "Kính trên",
        item_selection_mode: "Rule",
    };
    assert(broken_cell(ln) === "kinh_tren",
        "bản hỏng phải thật sự lộ slug để đối chứng có nghĩa");
    let threw = false;
    try {
        // Chạy đúng bộ kiểm (5a) trên bản hỏng.
        const cell = broken_cell(ln);
        assert(cell.indexOf("Chưa tra được mã") !== -1,
            "bản hỏng không thể nói 'Chưa tra được mã'");
    } catch (e) { threw = true; }
    assert(threw, "ĐỐI CHỨNG ÂM: bộ kiểm KHÔNG bắt được bản lộ slug");
});

// ═════════════════════════════════════════════════════════════════════════
// (6) UX1 chấm CHẶN vòng 3 — MAPPER THẬT `alumglass.raw_to_display`.
//     Đường dòng báo giá MỚI (`new-…`, nhánh fallback) đi qua mapper này.
//     Bản trước đặt `label = l.slug` và BỎ các cờ quy tắc ⇒ renderer không
//     biết dòng là Rule nên phơi slug ở cả cột Mã lẫn cột Tên.
// ═════════════════════════════════════════════════════════════════════════
function raw_rule_line(extra) {
    return Object.assign({
        slug: "kinh_tren",
        item_code: "",
        item_selection_mode: "Rule",
        rule_source_missing: 1,
        rule_missing_reason: "no_source_row",
        line_label: "Kính trên",
        width: 1000, height: 2000, qty: 1, unit_qty: 1, total_qty: 1,
        unit_price: 0, line_total: 0,
    }, extra || {});
}

/** Bộ kiểm dùng CHUNG cho (6a)/(6b) và đối chứng âm: mapper phải giữ cờ + nhãn. */
function testMappedRuleLine(display) {
    const ln = (display.lines || [])[0] || {};
    eq(ln.label, "Kính trên", "label phải là nhãn người đọc (line_label), ⛔ slug");
    eq(ln.item_selection_mode, "Rule", "thiếu pass-through item_selection_mode");
    eq(ln.rule_source_missing, 1, "thiếu pass-through rule_source_missing");
    eq(ln.rule_missing_reason, "no_source_row",
        "thiếu pass-through rule_missing_reason");
    eq(ln.line_label, "Kính trên", "thiếu pass-through line_label");
}

/** Render THẲNG display model (kết quả `raw_to_display`) — ⛔ bọc lại như render_lines. */
function render_display(display) {
    return alumglass.render_bom_result_display(display, { collapsible: false });
}

check("(6a) raw_to_display giữ cờ quy tắc + nhãn thật, ⛔ slug", () => {
    testMappedRuleLine(alumglass.raw_to_display({ lines: [raw_rule_line()] }));
});

check("(6b) render TỪ raw_to_display ⇒ 'Chưa tra được mã', ⛔ 'kinh_tren' ở đâu", () => {
    // ⛔ truyền `quotation_item`: nút "?" sẽ đặt slug vào `data-slug`, che mất
    // phép kiểm "⛔ slug ở bất kỳ đâu".
    const html = render_display(alumglass.raw_to_display({ lines: [raw_rule_line()] }));
    const cell = code_cell_html(html);
    assert(cell.indexOf("Chưa tra được mã") !== -1, "cột Mã phải nói trạng thái: " + cell);
    assert(cell.indexOf("no_source_row") === -1, "⛔ mã lý do ra màn hình: " + cell);
    assert(html.indexOf("kinh_tren") === -1, "⛔ slug ở bất kỳ đâu: " + html);
    assert(html.indexOf("Kính trên") !== -1, "phải hiện nhãn người đọc");
});

check("(6c) payload hình dạng get_result_display — rule_input_missing vẫn là dòng Rule", () => {
    // Quy tắc CHƯA khai gì: server chỉ đặt `rule_input_missing = 1` (không có
    // `rule_source_missing`) ⇒ vẫn phải nhận ra là dòng Rule, ⛔ rơi về slug.
    const html = render_lines([{
        slug: "kinh_tren", item_code: "", label: "",
        item_selection_mode: "Rule", rule_input_missing: 1,
        width: 0, height: 0, qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }], { collapsible: false, quotation_item: "QI-1" });
    const cell = code_cell_html(html);
    assert(cell.indexOf("Chưa tra được mã") !== -1,
        "rule_input_missing phải được nhận là dòng Rule: " + cell);
    assert(strip_tags(cell).indexOf("kinh_tren") === -1, "cột Mã ⛔ slug ra chữ: " + cell);
    assert(html.indexOf(">kinh_tren<") === -1, "nhãn hiển thị ⛔ slug: " + html);
    assert(html.indexOf("dòng vật tư") !== -1,
        "thiếu cả tên lẫn mã ⇒ nhãn 'dòng vật tư'");
});

check("(6d) dòng KHÔNG phải Rule qua mapper — cột Mã vẫn giữ slug (hành vi cũ)", () => {
    const html = render_display(alumglass.raw_to_display({
        lines: [{
            slug: "canh_doc", item_code: "", width: 0, height: 0,
            qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
        }],
    }));
    const cell = code_cell_html(html);
    assert(cell.indexOf("canh_doc") !== -1, "dòng không phải Rule giữ slug ở cột Mã: " + cell);
    assert(cell.indexOf("Chưa tra được mã") === -1, "⛔ báo thiếu cho dòng không Rule");
});

check("ĐỐI CHỨNG ÂM — (6) mapper cũ `label: slug` + bỏ cờ phải bị bắt đỏ", () => {
    // Bản hỏng đúng như trước sửa: label = slug, ⛔ pass cờ quy tắc.
    function brokenMapper(raw) {
        return {
            lines: (raw.lines || []).map((l) => ({
                slug: l.slug, label: l.slug, item_code: l.item_code,
                width: l.width, height: l.height, qty: l.qty, total_qty: l.total_qty,
                unit_price: l.unit_price, line_total: l.line_total,
            })),
        };
    }
    const broken = brokenMapper({ lines: [raw_rule_line()] });
    // Bản hỏng phải THẬT SỰ sai để đối chứng có nghĩa...
    eq(broken.lines[0].label, "kinh_tren", "bản hỏng phải thật sự lấy slug làm nhãn");
    assert(broken.lines[0].item_selection_mode === undefined,
        "bản hỏng phải thật sự bỏ cờ quy tắc");
    // ...và bộ kiểm (6a) phải báo đỏ trên nó.
    let threw = false;
    try {
        testMappedRuleLine(broken);
    } catch (e) { threw = true; }
    assert(threw, "ĐỐI CHỨNG ÂM: bộ kiểm KHÔNG bắt được mapper cũ");
});

// ═════════════════════════════════════════════════════════════════════════
// (7) Nhãn nhóm dùng chung + bảng Chi tiết vật tư đủ 20 cột + nhóm + STT
//     (yêu cầu Owner 2026-12-24)
// ═════════════════════════════════════════════════════════════════════════
check("(7a) resolve_bucket_label — ưu tiên nhãn người đọc, bỏ mã kỹ thuật, fallback", () => {
    eq(alumglass.resolve_bucket_label("VL_NHOM", {
        meta: [{ code: "VL_NHOM", label: "Vật liệu nhôm" }],
        labels: {},
    }), "Vật liệu nhôm", "meta.label được ưu tiên");
    eq(alumglass.resolve_bucket_label("VL_NHOM", {
        labels: { VL_NHOM: "Nhãn từ bucket_labels" },
    }), "Nhãn từ bucket_labels");
    eq(alumglass.resolve_bucket_label("VL_X", {
        bucket_name: "Nhãn người đọc của dòng",
    }), "Nhãn người đọc của dòng");
    // Nhãn trùng/chỉ là mã kỹ thuật ⇒ bỏ, fallback chính mã.
    eq(alumglass.resolve_bucket_label("VL_X", {
        bucket_name: "VL_X", labels: { VL_X: "VL_X" },
    }), "VL_X");
    eq(alumglass.resolve_bucket_label("VL_X", {
        meta: [{ code: "VL_X", label: "VL_KHAC" }], labels: {},
    }), "VL_X", "⛔ lấy nhãn giống mã kỹ thuật khác");
    eq(alumglass.resolve_bucket_label("VL_X", {
        meta: { VL_X: "Vật liệu lạ" },
    }), "Vật liệu lạ", "meta dạng map cũng đọc được");
    eq(alumglass.resolve_bucket_label("", {}), "Chưa phân nhóm");
    eq(alumglass.resolve_bucket_label(null, {}), "Chưa phân nhóm");
});

check("(7b) cost_display_unit — cùng quy tắc Pricing Center", () => {
    eq(alumglass.cost_display_unit({ unit: "m2" }, "X"), "m2");
    eq(alumglass.cost_display_unit({ unit: "VNĐ" }, "Y"), "VNĐ");
    eq(alumglass.cost_display_unit({ unit: "", line_label: "Tổng diện tích" }, "AREA"), "m2");
    eq(alumglass.cost_display_unit({ unit: "" }, "MONEY"), "VNĐ");
});

check("(7c) line_table_metrics — nhôm dạng dài/kính 2D/phụ kiện đếm + nhân row_qty", () => {
    const alu = alumglass.line_table_metrics({
        width: 6000, qty: 2, total_qty: 2, unit: "kg",
        weight_per_unit: 1.2, unit_price: 10, line_total: 20,
    }, 3, { is_aluminum: true, thickness_fallback: 1.4 });
    eq(alu.kind, "length");
    eq(alu.display_width, 6000, "nhôm dạng dài: Rộng = chiều dài");
    eq(alu.display_height, null);
    eq(alu.display_thickness, 1.4, "lấy độ dày nhôm dự phòng");
    eq(alu.sl, 2);
    eq(alu.total_sl, 6, "Tổng SL = SL × row_qty");
    eq(alu.total_length, 36, "Tổng Dài (m) = chiều dài × Tổng SL / 1000");
    eq(Math.round(alu.kl * 100) / 100, 43.2, "KL dài = Tổng Dài (m) × Trọng lượng");
    eq(alu.amount, 60, "Thành tiền = line_total × row_qty");

    const glass = alumglass.line_table_metrics({
        width: 1200, height: 2200, total_thick_mm: 10,
        qty: 2, total_qty: 2, unit: "m²", unit_price: 300, line_total: 600,
    }, 2, { is_glass: true });
    eq(glass.kind, "area");
    eq(glass.display_width, 1200);
    eq(glass.display_height, 2200);
    eq(glass.display_thickness, null, "kính 2D ⛔ điền Dày");
    eq(glass.total_sl, 4);
    eq(glass.total_length, null, "kính ⛔ có Tổng Dài");
    eq(Math.round(glass.kl * 100) / 100, 10.56,
        "KL kính = Rộng × Cao × Tổng SL / 1.000.000");
    eq(glass.amount, 1200);

    const acc = alumglass.line_table_metrics({
        qty: 4, total_qty: 4, unit: "Cái", unit_price: 10, line_total: 40,
    }, 2);
    eq(acc.kind, "count");
    eq(acc.display_width, null, "phụ kiện đếm ⛔ điền Rộng");
    eq(acc.display_height, null);
    eq(acc.total_sl, 8);
    eq(acc.total_length, null);
    eq(acc.kl, 8, "phụ kiện đếm: KL = Tổng SL");
    eq(acc.amount, 80);
});

check("(7d) Bảng Chi tiết vật tư đủ 20 cột đúng thứ tự, header căn giữa, cuộn ngang", () => {
    const html = render_lines([{
        slug: "a", item_code: "A", label: "A", cost_bucket: "VL_NHOM",
        qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]);
    const ths = [];
    const re = /<th\b([^>]*)>([\s\S]*?)<\/th>/g;
    let m;
    while ((m = re.exec(html))) {
        ths.push({
            attrs: m[1],
            raw: m[2],
            text: strip_tags(m[2].replace(/<span\b[\s\S]*?<\/span>/g, "")),
        });
    }
    eq(ths.map((t) => t.text), [
        "STT", "Nhóm", "Mã vật tư", "Tên vật tư",
        "Rộng (mm)", "Cao (mm)", "Dày (mm)",
        "SL", "Tổng SL", "Tổng Dài", "Trọng lượng", "KL", "ĐVT",
        "Màu sắc", "Nơi cấp", "Vị trí lắp đặt", "Góc cắt", "Ghi chú",
        "Đơn giá", "Thành tiền",
    ], "đủ 20 cột đúng thứ tự Pricing Center (luôn có 5 cột thông tin)");
    ths.forEach((t) => assert(/text-center/.test(t.attrs), "header phải căn giữa: " + t.text));
    // Đơn vị phụ + tooltip cột giống Pricing Center.
    assert(ths[9].raw.indexOf("m · vật tư dạng dài") !== -1,
        "cột Tổng Dài phải có dòng đơn vị m · vật tư dạng dài");
    assert(/title="[^"]*Rộng × Tổng SL/.test(ths[9].attrs), "thiếu title cột Tổng Dài");
    assert(ths[11].raw.indexOf("kg · SL") !== -1, "cột KL phải có đơn vị kg · SL");
    assert(/title="[^"]*1\.000\.000/.test(ths[11].attrs), "thiếu title cột KL");
    assert(/title="[^"]*1 bộ/.test(ths[7].attrs), "thiếu title cột SL");
    assert(/title="[^"]*số lượng dòng báo giá/.test(ths[8].attrs), "thiếu title cột Tổng SL");
    assert(/title="[^"]*kg\/m/.test(ths[10].attrs), "thiếu title cột Trọng lượng");
    assert(/min-width:\s*1700px/.test(html), "bảng phải đủ rộng ~1700px");
    assert(/overflow-x:\s*auto/.test(html), "bảng phải cuộn ngang");
    const cells = row_cells(html);
    eq(cells.length, 20, "dòng dữ liệu phải có đủ 20 ô");
});

check("(7e) Gom nhóm theo cost_bucket + STT liên tục + đầu nhóm hiện LABEL người đọc", () => {
    const display = {
        summary: { calculated: false },
        lines: [
            { slug: "a", item_code: "A", label: "A", cost_bucket: "NHOM_A",
                qty: 1, total_qty: 1, unit_price: 100, line_total: 100 },
            { slug: "b", item_code: "B", label: "B", cost_bucket: "NHOM_B",
                qty: 1, total_qty: 1, unit_price: 10, line_total: 10 },
            { slug: "c", item_code: "C", label: "C", cost_bucket: "NHOM_A",
                qty: 1, total_qty: 1, unit_price: 50, line_total: 50 },
            { slug: "d", item_code: "D", label: "D", cost_bucket: "",
                qty: 1, total_qty: 1, unit_price: 7, line_total: 7 },
        ],
        buckets: [],
        cost_template: [],
        bucket_labels: { NHOM_A: "Nhôm cửa đi" },
    };
    const html = alumglass.render_bom_result_display(display, {
        collapsible: false,
        row_qty: 2,
        bucket_meta: [{ code: "NHOM_B", label: "Vật tư phụ B" }],
    });
    const heads = group_head_htmls(html);
    eq(heads.length, 3, "3 nhóm theo thứ tự xuất hiện (A, B, chưa phân nhóm)");
    assert(strip_tags(heads[0].html).indexOf("Nhôm cửa đi") !== -1, "nhãn lấy từ bucket_labels");
    assert(strip_tags(heads[0].html).indexOf("NHOM_A") === -1,
        "đầu nhóm hiện nhãn người đọc, ⛔ mã kỹ thuật");
    assert(strip_tags(heads[1].html).indexOf("Vật tư phụ B") !== -1,
        "nhãn lấy từ bucket_meta của Pricing Center");
    assert(strip_tags(heads[2].html).indexOf("Chưa phân nhóm") !== -1);
    assert(heads[0].html.indexOf('colspan="19"') !== -1, "ô đầu hàng nhóm colspan 19");
    assert(heads[0].html.indexOf("al-bom-lines-group-total") !== -1,
        "ô tổng nằm ở cột Thành tiền cuối");
    assert(strip_tags(heads[0].html).indexOf("2 dòng vật tư") !== -1);
    // Tổng nhóm = cộng Thành tiền đã nhân row_qty: (100 + 50) × 2 = 300.
    assert(strip_tags(heads[0].html).indexOf("300 đ") !== -1,
        "tổng nhóm A = 300 đ: " + strip_tags(heads[0].html));
    assert(strip_tags(heads[1].html).indexOf("20 đ") !== -1, "tổng nhóm B = 10 × 2 = 20 đ");
    // Thứ tự dòng hiển thị: idx 0, 2 (nhóm A) → 1 (B) → 3 (chưa nhóm).
    const rows = line_row_htmls(html);
    eq(rows.map((r) => /data-line-idx="(\d+)"/.exec(r.attrs)[1]), ["0", "2", "1", "3"]);
    eq(rows.map((r) => row_cells(html, rows.indexOf(r))[0]), ["1", "2", "3", "4"],
        "STT liên tục 1..4 theo thứ tự hiển thị, hàng đầu nhóm không tính");
    // Cột Nhóm trong dòng vẫn là mã cost_bucket; `title` là nhãn người đọc.
    eq(row_cells(html, 0)[1], "NHOM_A");
    eq(row_cells(html, 2)[1], "NHOM_B");
    eq(row_cells(html, 3)[1], "Chưa phân nhóm");
    const lineRows = line_row_htmls(html);
    assert(lineRows[0].html.indexOf('title="Nhôm cửa đi"') !== -1,
        "ô Nhóm phải có title nhãn người đọc");
    assert(lineRows[2].html.indexOf('title="Vật tư phụ B"') !== -1,
        "ô Nhóm nhãn lấy từ bucket_meta");
    // Phạm vi: row_qty=2 ⇒ tiêu đề bảng ghi «cho 2 đơn vị» + ghi chú dưới bảng.
    assert(strip_tags(html).indexOf("cho 2 đơn vị") !== -1,
        "bảng Chi tiết phải ghi phạm vi cho 2 đơn vị");
    const note = /<div class="al-bom-lines-note"[^>]*>([\s\S]*?)<\/div>/.exec(html);
    assert(note, "thiếu ghi chú phạm vi dưới bảng Chi tiết");
    const noteText = strip_tags(note[1]);
    ["SL là số lượng theo BOM cho 1 bộ", "đang là 2", "cho 2 đơn vị",
     "Thanh tổng phía trên và bảng Tổng theo nhóm chi phí phía dưới đều tính cho 1 bộ"]
        .forEach((text) => assert(noteText.indexOf(text) !== -1,
            "ghi chú phạm vi thiếu «" + text + "»: " + noteText));
    assert(noteText.indexOf("phía trên tính cho 1 bộ") === -1,
        "ghi chú ⛔ nói bảng Tổng nhóm nằm phía trên (bảng nằm phía dưới)");
    assert(noteText.indexOf("Sửa được SL") === -1,
        "ghi chú dialog ⛔ chép vế sửa SL của Pricing Center");
    // Mã bucket lạ chưa có nhãn ⇒ hiện chính mã (không gộp «Chưa phân nhóm»).
    const fallback = render_lines([{
        slug: "x", item_code: "X", label: "X", cost_bucket: "NHOM_LA",
        qty: 1, total_qty: 1, unit_price: 1, line_total: 1,
    }]);
    assert(strip_tags(group_head_htmls(fallback)[0].html).indexOf("NHOM_LA") !== -1);
    assert(strip_tags(group_head_htmls(fallback)[0].html).indexOf("Chưa phân nhóm") === -1);
});

check("(7f) Cột tính toán của dòng: SL/Tổng SL/Tổng Dài/Trọng lượng/KL/Thành tiền × row_qty", () => {
    const html = render_lines([{
        slug: "alu", item_code: "ALU", label: "Nhôm", cost_bucket: "VL_NHOM",
        width: 6000, height: 0, total_thick_mm: 1.4,
        qty: 2, unit_qty: 1, total_qty: 2, unit: "kg",
        weight_per_unit: 1.2, unit_price: 10, line_total: 20,
    }], {
        collapsible: false, row_qty: 3,
        bucket_labels: { VL_NHOM: "Vật liệu nhôm" },
    });
    const cells = row_cells(html);
    eq(cells[4], "6,000", "Rộng = chiều dài");
    eq(cells[5], "—", "Cao trống");
    eq(cells[6], "1.4", "Dày");
    eq(cells[7], "2", "SL = line.qty");
    eq(cells[8], "6", "Tổng SL = SL × row_qty");
    eq(cells[9], "36", "Tổng Dài (m) = chiều dài × Tổng SL / 1000");
    eq(cells[10], "1.2", "Trọng lượng = weight_per_unit (số trần như Pricing Center)");
    eq(cells[11], "43.2", "KL = Tổng Dài (m) × Trọng lượng");
    assert(cells[19].indexOf("60 đ") !== -1, "Thành tiền = line_total × row_qty: " + cells[19]);

    // Kính 2D: không Dày, không Tổng Dài; KL theo diện tích; row_qty nhân.
    const glassHtml = render_lines([{
        slug: "k", item_code: "K", label: "Kính", cost_bucket: "VL_KINH",
        width: 1200, height: 2200, total_thick_mm: 10, is_glass_row: 1,
        qty: 2, unit_qty: 2, total_qty: 4, unit: "m2",
        unit_price: 300, line_total: 600,
    }], { collapsible: false, row_qty: 2, bucket_labels: { VL_KINH: "Vật liệu kính" } });
    const g = row_cells(glassHtml);
    eq(g[4], "1,200");
    eq(g[5], "2,200");
    eq(g[6], "—", "kính 2D ⛔ điền Dày");
    eq(g[7], "2");
    eq(g[8], "4", "Tổng SL = 2 × 2");
    eq(g[9], "—", "kính ⛔ Tổng Dài");
    eq(g[11], "10.56", "KL kính = 1200×2200×4/1e6");
    assert(g[19].indexOf("1,200 đ") !== -1, "Thành tiền = 600 × 2: " + g[19]);

    // Phụ kiện đếm: ⛔ Rộng/Cao/Dày, KL = Tổng SL.
    const accHtml = render_lines([{
        slug: "pk", item_code: "PK", label: "Bản lề", cost_bucket: "VL_PK",
        qty: 4, unit_qty: 4, total_qty: 4, unit: "Cái",
        unit_price: 10, line_total: 40,
    }], { collapsible: false, row_qty: 2, bucket_labels: { VL_PK: "Phụ kiện" } });
    const a = row_cells(accHtml);
    eq(a[4], "—");
    eq(a[5], "—");
    eq(a[6], "—");
    eq(a[8], "8", "Tổng SL = 4 × 2");
    eq(a[9], "—");
    eq(a[11], "8", "KL phụ kiện = Tổng SL");
    assert(a[19].indexOf("80 đ") !== -1, "Thành tiền = 40 × 2: " + a[19]);

    // Cờ nhôm lấy từ bucket_meta: dùng thickness_fallback cho Dày.
    const metaHtml = alumglass.render_bom_result_display({
        summary: { calculated: false },
        lines: [{
            slug: "alu2", item_code: "ALU2", label: "Nhôm", cost_bucket: "VL_NHOM",
            width: 6000, qty: 1, unit_qty: 1, total_qty: 1, unit: "kg",
            unit_price: 1, line_total: 1,
        }],
        buckets: [], cost_template: [],
        bucket_meta: [{ code: "VL_NHOM", label: "Vật liệu nhôm", is_aluminum: true }],
    }, { collapsible: false, thickness_fallback: 1.4 });
    eq(row_cells(metaHtml)[6], "1.4", "Dày nhôm lấy thickness_fallback từ bucket_meta");

    // Server trả `display.thickness_fallback` (BOMDialog/Preview toàn bộ):
    // renderer phải dùng khi opts KHÔNG truyền thickness_fallback.
    const displayFallbackHtml = alumglass.render_bom_result_display({
        summary: { calculated: false },
        lines: [{
            slug: "alu-db", item_code: "ALU-DB", label: "Nhôm", cost_bucket: "VL_NHOM",
            width: 6000, qty: 1, unit_qty: 1, total_qty: 1, unit: "kg",
            unit_price: 1, line_total: 1,
        }],
        buckets: [], cost_template: [],
        bucket_meta: [{ code: "VL_NHOM", label: "Vật liệu nhôm", is_aluminum: true }],
        thickness_fallback: 1.4,
    }, { collapsible: false });
    eq(row_cells(displayFallbackHtml)[6], "1.4",
        "display.thickness_fallback phải dùng khi opts không truyền");

    // Hồi quy 2026-12-24: đường display cũ trả `is_aluminum: 0` cho mọi dòng
    // ⇒ cờ 0 ⛔ được đè cờ nhôm của `bucket_meta` làm cột Dày trống.
    const zeroFlagHtml = alumglass.render_bom_result_display({
        summary: { calculated: false },
        lines: [{
            slug: "alu3", item_code: "ALU3", label: "Nhôm", cost_bucket: "VL_NHOM",
            is_aluminum: 0, width: 6000, qty: 1, unit_qty: 1, total_qty: 1, unit: "kg",
            unit_price: 1, line_total: 1,
        }],
        buckets: [], cost_template: [],
        bucket_meta: [{ code: "VL_NHOM", label: "Vật liệu nhôm", is_aluminum: true }],
    }, { collapsible: false, thickness_fallback: 1.4 });
    eq(row_cells(zeroFlagHtml)[6], "1.4",
        "is_aluminum=0 từ dòng ⛔ đè bucket_meta: Dày phải lấy thickness_fallback");

    // Đối chứng âm: không có metadata nhôm + cờ dòng 0 ⇒ không tự lấy độ dày.
    const noMetaAluHtml = alumglass.render_bom_result_display({
        summary: { calculated: false },
        lines: [{
            slug: "alu4", item_code: "ALU4", label: "Nhôm", cost_bucket: "VL_KHAC",
            is_aluminum: 0, width: 6000, qty: 1, unit_qty: 1, total_qty: 1, unit: "kg",
            unit_price: 1, line_total: 1,
        }],
        buckets: [], cost_template: [],
        bucket_meta: [],
    }, { collapsible: false, thickness_fallback: 1.4 });
    eq(row_cells(noMetaAluHtml)[6], "—",
        "thiếu cả cờ nhôm lẫn metadata nhôm ⇒ Dày để trống");
});

check("(7g) Bảng Tổng theo nhóm chi phí: STT · Mã nhóm · Diễn giải · Thành tiền / bộ · ĐVT VNĐ", () => {
    const html = alumglass.render_bom_result_display({
        summary: { calculated: true, line_count: 0 },
        lines: [],
        buckets: [
            { bucket_code: "VL_NHOM", bucket_name: "", value: 1250000 },
            { bucket_code: "AREA_LINE", bucket_name: "Diện tích tổng", value: 14.72 },
            { bucket_code: "NHOM_LA", bucket_name: "", value: 5 },
        ],
        cost_template: [],
        bucket_labels: { VL_NHOM: "Vật liệu nhôm" },
        bucket_meta: [{ code: "VL_NHOM", label: "Vật liệu nhôm" }],
    });
    const table = /<table[^>]*al-bom-buckets-table[^>]*>([\s\S]*?)<\/table>/.exec(html);
    assert(table, "thiếu bảng Tổng theo nhóm chi phí");
    const ths = [];
    const thRe = /<th\b[^>]*>([\s\S]*?)<\/th>/g;
    let m;
    while ((m = thRe.exec(table[1]))) ths.push(strip_tags(m[1]));
    eq(ths, ["STT", "Mã nhóm", "Diễn giải", "Thành tiền / bộ", "ĐVT"]);
    assert(strip_tags(html).indexOf("(cho 1 bộ)") !== -1,
        "tiêu đề bảng Tổng nhóm phải ghi rõ (cho 1 bộ)");
    assert(html.indexOf("al-bom-buckets-scope") === -1,
        "bỏ dòng small (cho 1 bộ) trong body bảng Tổng nhóm");
    eq((strip_tags(html).match(/\(cho 1 bộ\)/g) || []).length, 1,
        "dòng (cho 1 bộ) chỉ còn ở tiêu đề bảng Tổng nhóm");
    const rows = table_rows(table[1])
        .map((r) => td_inners(r.html).map(strip_tags))
        .filter((cells) => cells.length > 0);
    eq(rows.length, 3);
    eq(rows[0], ["1", "VL_NHOM", "Vật liệu nhôm", "1,250,000 đ", "VNĐ"]);
    // Buckets là tổng TIỀN theo nhóm ⇒ ĐVT luôn VNĐ (⛔ suy m2 từ tên nhóm).
    eq(rows[1], ["2", "AREA_LINE", "Diện tích tổng", "14.72 đ", "VNĐ"]);
    eq(rows[2], ["3", "NHOM_LA", "NHOM_LA", "5 đ", "VNĐ"], "nhóm lạ fallback mã");
});

check("(7h) raw_to_display: map bucket_name từ bucket_labels + giữ độ dày/cờ kính", () => {
    const disp = alumglass.raw_to_display({
        bucket_labels: { VL_KINH: "Vật liệu kính" },
        bucket_meta: [{ code: "VL_KINH", label: "Vật liệu kính", is_glass: true }],
        thickness_fallback: 1.4,
        lines: [{
            slug: "k", item_code: "K", cost_bucket: "VL_KINH",
            total_thick_mm: 10, glass_thick: 8, thickness: 10, thick: 10, depth: 10,
            is_glass_row: 1, is_representative_glass: 1,
            glass_master: "KINH-LOWE-24", glass_master_name: "Kính Low-E 24",
            width: 1200, height: 2200, qty: 1, unit_qty: 1, total_qty: 1,
            unit: "m2", unit_price: 1, line_total: 1,
        }],
        buckets: { VL_KINH: 100 },
    });
    const ln = disp.lines[0];
    eq(ln.bucket_name, "Vật liệu kính", "bucket_name lấy từ bucket_labels");
    eq(disp.buckets[0].bucket_name, "Vật liệu kính");
    eq(ln.total_thick_mm, 10);
    eq(ln.glass_thick, 8);
    eq(ln.thickness, 10);
    eq(ln.thick, 10);
    eq(ln.depth, 10);
    eq(ln.is_glass_row, 1);
    eq(ln.is_representative_glass, 1);
    eq(ln.glass_master, "KINH-LOWE-24");
    eq(ln.glass_master_name, "Kính Low-E 24");
    eq(disp.bucket_labels.VL_KINH, "Vật liệu kính");
    eq(disp.bucket_meta[0].is_glass, true);
    eq(disp.thickness_fallback, 1.4, "raw_to_display giữ thickness_fallback");
    // Thiếu map ⇒ fallback mã (hành vi cũ, ⛔ vỡ dữ liệu cũ).
    const old = alumglass.raw_to_display({
        lines: [{ slug: "x", cost_bucket: "VL_X", qty: 1, total_qty: 1 }],
        buckets: { VL_X: 5 },
    });
    eq(old.lines[0].bucket_name, "VL_X");
    eq(old.buckets[0].bucket_name, "VL_X");
});

check("(7i) Click Mã vật tư mở hộp giải thích khi giải thích được + data-* đầy đủ", () => {
    // Dòng đã lưu: luôn giải thích được; Mã vật tư là link kèm data-*.
    const saved = render_rule_lines([{
        slug: "kinh_tren", item_code: "KINH-01", label: "Kính trên",
        cost_bucket: "VL_KINH", qty: 1, total_qty: 1, unit_price: 1, line_total: 1,
    }], { explain_result_json: '{"lines":[]}', explain_parent: "QTN-1" });
    const cell = code_cell_html(saved);
    assert(cell.indexOf("al-bom-code-link") !== -1, "Mã vật tư phải là link: " + cell);
    assert(cell.indexOf('href="#"') !== -1);
    assert(/data-slug="kinh_tren"/.test(cell), "thiếu data-slug: " + cell);
    assert(/data-quotation-item="QI-1"/.test(cell), "thiếu data-quotation-item");
    assert(/data-explain-key="ex-\d+"/.test(cell), "thiếu data-explain-key của payload");
    assert(/data-item-code="KINH-01"/.test(cell));
    assert(/data-label="Kính trên"/.test(cell));
    assert(strip_tags(cell) === "KINH-01", "chữ hiển thị chỉ là mã, ⛔ slug");

    // Dòng Rule thiếu mã + có slug ⇒ trạng thái "Chưa tra được mã" cũng bấm được.
    const nocode = render_rule_lines([{
        slug: "kinh_tren", item_code: "", label: "Kính trên",
        item_selection_mode: "Rule", rule_missing_reason: "no_source_row",
        qty: 1, total_qty: 1, unit_price: 0, line_total: 0,
    }]);
    const nocodeCell = code_cell_html(nocode);
    assert(nocodeCell.indexOf("al-bom-code-link") !== -1
        && nocodeCell.indexOf("al-bom-nocode") !== -1,
        "trạng thái thiếu mã phải là link khi có slug: " + nocodeCell);
    assert(strip_tags(nocodeCell) === "Chưa tra được mã", "⛔ phơi slug");
    assert(/data-slug="kinh_tren"/.test(nocodeCell));

    // Dòng MỚI chưa có kết quả + parent ⇒ ⛔ giải thích được ⇒ chữ thường.
    const newRowPlain = render_lines([{
        slug: "kinh_tren", item_code: "KINH-01", label: "Kính trên",
        cost_bucket: "VL_KINH", qty: 1, total_qty: 1, unit_price: 1, line_total: 1,
    }], { collapsible: false, quotation_item: "" });
    assert(code_cell_html(newRowPlain).indexOf("al-bom-code-link") === -1,
        "dòng mới không có kết quả ⇒ ⛔ link giải thích");
    assert(strip_tags(code_cell_html(newRowPlain)) === "KINH-01");

    // Dòng mới CÓ kết quả + parent ⇒ link kèm explain-key.
    const newRowExplain = render_lines([{
        slug: "kinh_tren", item_code: "KINH-01", label: "Kính trên",
        cost_bucket: "VL_KINH", qty: 1, total_qty: 1, unit_price: 1, line_total: 1,
    }], {
        collapsible: false, quotation_item: "",
        explain_result_json: '{"lines":[]}', explain_parent: "QTN-1",
    });
    const newCell = code_cell_html(newRowExplain);
    assert(newCell.indexOf("al-bom-code-link") !== -1);
    assert(/data-explain-key="ex-\d+"/.test(newCell));

    // Dòng không có slug ⇒ giữ chữ thường, không link dù dòng đã lưu.
    const noSlug = render_rule_lines([{
        slug: "", item_code: "KINH-01", label: "Kính trên",
        cost_bucket: "VL_KINH", qty: 1, total_qty: 1, unit_price: 1, line_total: 1,
    }]);
    assert(code_cell_html(noSlug).indexOf("al-bom-code-link") === -1,
        "thiếu slug ⇒ ⛔ link");
    assert(strip_tags(code_cell_html(noSlug)) === "KINH-01");
    // Nút "?" hiện có vẫn còn (không phá hành vi cũ).
    assert(saved.indexOf("al-bom-explain-btn") !== -1, "nút ? phải còn");
    // Tooltip link Mã vật tư và nút "?" thống nhất nội dung.
    const tip = 'title="Xem cách tra cứu mã và vì sao ra số này"';
    assert(cell.indexOf(tip) !== -1, "link Mã vật tư thiếu tooltip thống nhất");
    assert(saved.split(tip).length - 1 >= 2,
        "cả link Mã vật tư và nút ? phải dùng chung tooltip");

    // Handler delegated bắt cả nút "?" lẫn link Mã vật tư.
    const fs = require("fs");
    const corePath = path.join(__dirname, "..", "..", "public", "js", "quotation_dialog_core.js");
    const coreSrc = fs.readFileSync(corePath, "utf8");
    assert(coreSrc.indexOf('.al-bom-explain-btn, .al-bom-code-link') !== -1,
        "click handler phải bắt cả .al-bom-code-link");
});

check("(7j) Phạm vi số liệu: thanh tổng & Tổng nhóm là 1 bộ; ghi chú Chi tiết theo row_qty", () => {
    const display = {
        summary: {
            calculated: true, line_count: 1,
            gia_ban: 100, gia_vat: 110, cost_total: 60, profit: 40,
            area_m2: 2.4, weight_kg: 5,
        },
        lines: [{
            slug: "a", item_code: "A", label: "A", cost_bucket: "VL_NHOM",
            qty: 1, unit_qty: 1, total_qty: 1, unit_price: 100, line_total: 100,
        }],
        buckets: [{ bucket_code: "VL_NHOM", bucket_name: "Vật liệu nhôm", value: 100 }],
        cost_template: [],
        bucket_labels: { VL_NHOM: "Vật liệu nhôm" },
    };
    const scopeLabels = [
        "Giá bán (chưa VAT / bộ)", "Giá bán (đã VAT / bộ)", "Tổng chi phí / bộ",
        "Lợi nhuận / bộ", "Diện tích (m²) / bộ", "Khối lượng (kg) / bộ",
    ];
    const one = alumglass.render_bom_result_display(display, {
        row_qty: 1,
    });
    const textOne = strip_tags(one);
    scopeLabels.forEach((label) => assert(textOne.indexOf(label) !== -1,
        "thiếu nhãn phạm vi «" + label + "»"));
    assert(textOne.indexOf("Thành tiền / bộ") !== -1, "cột bucket phải ghi / bộ");
    assert(textOne.indexOf("(cho 1 bộ)") !== -1, "tiêu đề bucket phải ghi (cho 1 bộ)");
    // row_qty = 1: ghi chú rút gọn, ⛔ lặp các vế phạm vi N (trùng số 1).
    assert(textOne.indexOf("đang là 1") === -1,
        "ghi chú row_qty=1 ⛔ ghi đang là 1");
    assert(textOne.indexOf("cho 1 đơn vị") === -1,
        "ghi chú row_qty=1 ⛔ ghi cho 1 đơn vị");
    assert(textOne.indexOf("Tổng SL = SL ×") === -1,
        "ghi chú row_qty=1 ⛔ nhắc phép nhân row_qty");
    ["SL là số lượng theo BOM cho 1 bộ",
     "Tổng Dài (m) chỉ dành cho vật tư dạng dài = chiều dài × Tổng SL / 1000; kính/tấm 2D để «—»",
     "KL: nhôm/VTP dạng dài = Tổng Dài (m) × Trọng lượng",
     "kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện/VTP đếm = Tổng SL",
     "Trọng lượng là kg/m với vật tư dạng dài",
     "Ô Tổng Dài và KL không kèm đơn vị; giá trị 0 hoặc trống hiển thị «—»",
     "Thanh tổng phía trên và bảng Tổng theo nhóm chi phí phía dưới tính cho 1 bộ"]
        .forEach((rule) => assert(textOne.indexOf(rule) !== -1,
            "ghi chú row_qty=1 mất quy tắc «" + rule + "»"));

    const two = alumglass.render_bom_result_display(display, {
        row_qty: 2,
    });
    const textTwo = strip_tags(two);
    scopeLabels.forEach((label) => assert(textTwo.indexOf(label) !== -1,
        "row_qty=2 vẫn giữ nhãn phạm vi «" + label + "»"));
    assert(textTwo.indexOf("đang là 2") !== -1, "ghi chú phải ghi đang là 2");
    assert(textTwo.indexOf("cho 2 đơn vị") !== -1, "ghi chú phải ghi cho 2 đơn vị");
    assert(textTwo.indexOf("Thanh tổng phía trên và bảng Tổng theo nhóm chi phí phía dưới đều tính cho 1 bộ") !== -1,
        "ghi chú phải nói rõ thanh tổng/Tổng nhóm tính cho 1 bộ");
    assert(/title="[^"]*cho 2 đơn vị/.test(two), "tooltip tổng nhóm ghi phạm vi 2 đơn vị");
    // Thành tiền dòng nhân row_qty; thanh tổng vẫn là số 1 bộ.
    assert(row_cells(two)[19].indexOf("200 đ") !== -1,
        "Thành tiền dòng = line_total × 2: " + row_cells(two)[19]);
    assert(textTwo.indexOf("Giá bán (chưa VAT / bộ): 100 đ") !== -1,
        "thanh tổng vẫn là giá cho 1 bộ");
});

console.log("\n" + "=".repeat(60));
console.log("  TOTAL: " + (passed + failed.length) + "  PASS: " + passed +
    "  FAIL: " + failed.length);
if (failed.length) {
    console.log("  FAILED: " + JSON.stringify(failed));
    process.exit(1);
}
console.log("  ALL TESTS PASSED");
