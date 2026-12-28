// ═══════════════════════════════════════════════════════════════════════════
// AlumGlass — LÕI dùng chung của dialog Tham số BOM (ItemParamDialog)
// ═══════════════════════════════════════════════════════════════════════════
// Tách khỏi quotation.js để trang Tính giá nhanh (pricing-center) dùng lại
// CÙNG một dialog, không nhân đôi logic. Nạp toàn trang qua app_include_js
// (hooks.py) — quotation.js là doctype_js không phục vụ được qua /assets.
// File này chỉ định nghĩa helper hiển thị + `alumglass.quotation.ItemParamDialog`;
// `frappe.ui.form.on` của Quotation và BOMDialog vẫn nằm ở quotation.js.
// ═══════════════════════════════════════════════════════════════════════════

frappe.provide("alumglass");
frappe.provide("alumglass.quotation");

// Dấu phiên bản của tệp này — để kiểm nhanh trên site xem trình duyệt đã nạp
// bản mới chưa (gõ `alumglass.__build__` trong Console). Frappe nhúng tệp này
// vào form meta (`__js`) rồi CACHE ở Redis khi site tắt developer mode ⇒ kéo mã
// mới + `bench restart` KHÔNG đủ; `bench migrate` xoá cache qua
// `alumglass.setup.cache_bust.after_migrate`. Xem docs/ops/cap-nhat-ma-va-cache.md.
alumglass.__build__ = "2026-12-26a";
console.info("AlumGlass quotation.js build", alumglass.__build__);

// ĐVT sản phẩm AlumGlass: giữ ĐVT hợp lệ người dùng chọn; rỗng hoặc ĐVT cũ
// của hàng bán (Nos/nos/NOS/kg chữ thường) ⇒ lấy AL BOM.uom, chưa khai ⇒
// «Bộ». `m`, `m2`, `m²`, `Kg`… là UOM hợp lệ — so khớp chính xác hoa/thường.
alumglass.DEFAULT_PRODUCT_UOM = "Bộ";
alumglass.LEGACY_PRODUCT_UOMS = new Set(["", "Nos", "nos", "NOS", "kg"]);
alumglass.product_uom = function (value, bom_uom) {
    const raw = String(value === null || value === undefined ? "" : value).trim();
    if (raw && !alumglass.LEGACY_PRODUCT_UOMS.has(raw)) return raw;
    const bom = String(bom_uom === null || bom_uom === undefined ? "" : bom_uom).trim();
    if (bom && !alumglass.LEGACY_PRODUCT_UOMS.has(bom)) return bom;
    return alumglass.DEFAULT_PRODUCT_UOM;
};

// ═══════════════════════════════════════════════════════════════════════════
// Hiển thị SỐ ĐO (Rộng/Cao) — thống nhất với cột Trọng lượng
// ─────────────────────────────────────────────────────────────────────────
// Rộng/Cao = 0 nghĩa là dòng vật tư KHÔNG khai số đo (nẹp, phụ kiện, keo...),
// không phải "kích thước bằng 0 mm". In "0" ra màn hình khiến người đọc báo
// giá tưởng đó là số đo thật. Vì vậy 0 bị coi như "chưa có" → "—", đúng như
// cột Trọng lượng đang làm (`weight_per_unit > 0` mới in số).
//   undefined / null / "" / "   " / 0 / "0" / "0.0" / NaN / "abc"  →  "—"
//   còn lại                                                        →  format_number()
// Hàm THUẦN (không đụng DOM) nên test được bằng Node:
//   node alumglass/tests/js/test_quotation_display.js
alumglass.fmt_dimension = function (value) {
    if (value === undefined || value === null) return "—";
    const s = String(value).trim();
    if (s === "") return "—";
    const n = Number(s);
    // NaN/Infinity hoặc 0 → coi như chưa khai số đo (⛔ không in "NaN"/"0")
    if (!isFinite(n) || n === 0) return "—";
    return format_number(n);
};

// ═══════════════════════════════════════════════════════════════════════════
// Nhãn nhóm chi phí (cost_bucket) + số liệu dòng vật tư — DÙNG CHUNG cho
// Pricing Center và dialog Tham số BOM (ItemParamDialog). Các hàm THUẦN, test
// được bằng Node (`test_quotation_display.js`).
// ═══════════════════════════════════════════════════════════════════════════
// Giá trị trông như mã kỹ thuật (mã in hoa có gạch dưới/gạch nối/số) — ⛔ dùng làm nhãn
// người đọc dù metadata lỡ mang mã/danh nghĩa kỹ thuật.
alumglass._is_code_like_label = function (value) {
    const text = String(value === null || value === undefined ? "" : value).trim();
    if (!text) return false;
    if (/[^\x00-\x7f]/.test(text) || text.indexOf(" ") >= 0) return false;
    if (!/[A-Za-z]/.test(text)) return false;
    return text === text.toUpperCase() || /[_\-\d]/.test(text);
};

// Nhãn người đọc của một nhóm chi phí. Thứ tự ưu tiên: `meta[].label` (metadata
// AL Cost Bucket) → `labels[code]` (`bucket_labels` máy chủ trả) → `bucket_name`
// của dòng. Bỏ ứng viên giống mã kỹ thuật; không có nhãn ⇒ chính mã; không có
// mã ⇒ "Chưa phân nhóm". `meta` nhận mảng `bucket_meta` hoặc map code → entry.
alumglass.resolve_bucket_label = function (code, opts) {
    const clean = String(code === null || code === undefined ? "" : code).trim();
    if (!clean) return __("Chưa phân nhóm");
    const o = opts || {};
    const labels = (o.labels && typeof o.labels === "object") ? o.labels : {};
    const meta = o.meta;
    const metaEntry = alumglass._bucket_meta_entry(meta, clean);
    const candidates = [
        metaEntry && metaEntry.label,
        labels[clean],
        labels[clean.toUpperCase()],
        o.bucket_name,
    ];
    for (let i = 0; i < candidates.length; i += 1) {
        const label = String(candidates[i] === null || candidates[i] === undefined
            ? "" : candidates[i]).trim();
        if (label && !alumglass._is_code_like_label(label)) return label;
    }
    return clean;
};

// Metadata của 1 nhóm chi phí trong `bucket_meta` (mảng hoặc map) — so khớp mã
// nhóm (`code`) lẫn tên bản ghi (`name`), chịu cả `bucket_code`.
alumglass._bucket_meta_entry = function (meta, code) {
    const clean = String(code === null || code === undefined ? "" : code).trim();
    if (!clean || !meta) return null;
    const matches = (item) => {
        if (!item || typeof item !== "object") return false;
        return String(item.code || item.bucket_code || "").trim() === clean
            || String(item.name || "").trim() === clean;
    };
    if (Array.isArray(meta)) {
        for (let i = 0; i < meta.length; i += 1) {
            if (matches(meta[i])) return meta[i];
        }
        return null;
    }
    if (typeof meta === "object") {
        if (meta[clean] !== undefined) {
            const direct = meta[clean];
            if (direct && typeof direct === "object") return direct;
            if (typeof direct === "string") return { label: direct };
        }
        const keys = Object.keys(meta);
        for (let i = 0; i < keys.length; i += 1) {
            const item = meta[keys[i]];
            if (typeof item === "string") {
                if (String(keys[i]).trim() === clean) return { label: item };
                continue;
            }
            if (matches(item)) return item;
        }
    }
    return null;
};

// ĐVT hiển thị của một khoản chi phí — cùng quy tắc Pricing Center
// (`cost_item_unit`): lấy `unit` máy chủ trả; thiếu `unit` thì dòng diện tích
// (`is_area` / nhãn có "diện tích"/"area") ⇒ `m2`, còn lại ⇒ `VNĐ`.
alumglass.cost_display_unit = function (item, code) {
    const it = item || {};
    const raw = String(it.unit === undefined || it.unit === null ? "" : it.unit).trim();
    if (raw) return raw;
    const label = String(it.line_label || it.label || it.cost_bucket_label || "").trim();
    if (it.is_area || /diện tích|dien tich|\barea\b/i.test(label)) return "m2";
    return "VNĐ";
};

alumglass._table_num = function (value) {
    if (value === null || value === undefined || value === "") return 0;
    const n = Number(String(value).replace(",", "."));
    return isFinite(n) ? n : 0;
};

alumglass._table_round = function (value, digits) {
    const f = Math.pow(10, digits === undefined ? 2 : digits);
    return Math.round(alumglass._table_num(value) * f) / f;
};

alumglass._table_has_value = function (value) {
    return value !== null && value !== undefined && String(value).trim() !== "";
};

// Số liệu 1 dòng vật tư cho bảng "Chi tiết vật tư" của dialog — CÙNG quy tắc
// với `logic.line_metrics` của Pricing Center (xem pricing_center.js §1375):
//   · Nhôm/VTP dạng dài (1D): Rộng = chiều dài, Dày điền nếu có (hoặc lấy
//     `thickness_fallback` của bucket nhôm); Tổng Dài (m) = Rộng × Tổng SL / 1000.
//   · Kính/tấm 2D: Rộng × Cao, KHÔNG điền Dày; ⛔ không có Tổng Dài.
//   · KL: dài = Tổng Dài (m) × Trọng lượng; kính = Rộng×Cao×Tổng SL/1e6;
//     phụ kiện/VTP đếm = Tổng SL.
//   · Thành tiền (`amount`) = line_total × rowQty (số lượng báo giá).
alumglass.line_table_metrics = function (line, rowQty, opts) {
    const l = line || {};
    const o = opts || {};
    const rq = alumglass._table_num(rowQty) > 0 ? alumglass._table_num(rowQty) : 1;
    const width = alumglass._table_num(l.width);
    const height = alumglass._table_num(l.height);
    let thickness = null;
    ["total_thick_mm", "glass_thick", "thickness", "thick", "depth"].some((k) => {
        const n = alumglass._table_num(l[k]);
        if (n > 0) { thickness = n; return true; }
        return false;
    });
    const is_aluminum = !!o.is_aluminum;
    if (thickness === null && is_aluminum && alumglass._table_has_value(o.thickness_fallback)) {
        const t = alumglass._table_num(o.thickness_fallback);
        if (t > 0) thickness = t;
    }
    const sl = l.qty !== undefined && l.qty !== null && String(l.qty).trim() !== ""
        ? alumglass._table_num(l.qty)
        : (alumglass._table_num(l.unit_qty) === 1 ? 1 : 0);
    const total_sl = sl * rq;
    const unit = String(l.unit || "").trim().toLowerCase();
    const is_area = width > 0 && height > 0;
    let kind = is_area ? "area" : "count";
    if (!is_area && (width > 0 || height > 0 || unit === "m" || unit === "mm" || unit === "kg"
        || (is_aluminum && (!alumglass._table_has_value(l.qty) || total_sl > 0)))) {
        kind = "length";
    }
    const weight = alumglass._table_num(l.weight_per_unit);
    const length_per_unit = width > 0 ? width : (height > 0 ? height : null);
    let total_length = null;
    let kl = null;
    if (kind === "area") {
        kl = width * height / 1000000 * total_sl;
        if (!(kl > 0)) kl = null;
        total_length = null;
    } else if (kind === "length") {
        total_length = (length_per_unit !== null && total_sl > 0)
            ? length_per_unit * total_sl / 1000 : null;
        if (total_length !== null && weight > 0) {
            kl = total_length * weight;
            if (!(kl > 0)) kl = null;
        }
    } else {
        kl = total_sl > 0 ? total_sl : null;
        total_length = null;
    }
    const unit_price = alumglass._table_num(l.unit_price);
    let total_qty = alumglass._table_num(l.total_qty);
    if (!alumglass._table_has_value(l.total_qty)) {
        const unit_qty = alumglass._table_has_value(l.unit_qty)
            ? alumglass._table_num(l.unit_qty) : 1;
        total_qty = sl * unit_qty;
    }
    const line_total = l.line_total !== undefined && l.line_total !== null
        && String(l.line_total).trim() !== ""
        ? alumglass._table_num(l.line_total) : total_qty * unit_price;
    const is_glass_bucket = !!(o.is_glass || l.is_glass_row || l.is_glass || l.glass_master);
    const display_width = kind === "area" ? (width > 0 ? width : null)
        : (kind === "length" ? length_per_unit : null);
    const display_height = kind === "area" ? (height > 0 ? height : null) : null;
    const display_thickness = (kind === "area" || is_glass_bucket) ? null : thickness;
    return {
        kind: kind,
        sl: sl,
        total_sl: total_sl,
        width: width > 0 ? width : null,
        height: height > 0 ? height : null,
        thickness: thickness,
        display_width: display_width,
        display_height: display_height,
        display_thickness: display_thickness,
        length: kind === "length" ? length_per_unit : null,
        total_length: total_length,
        total_length_kind: kind === "length" ? "length" : null,
        weight_per_unit: weight > 0 ? weight : null,
        kl: kl,
        unit: String(l.unit || ""),
        unit_price: unit_price,
        amount_set: line_total,
        amount: alumglass._table_round(line_total * rq, 4),
    };
};

// Gom dòng vật tư theo `cost_bucket` (thứ tự xuất hiện) cho bảng Chi tiết vật
// tư của dialog: nhãn nhóm người đọc, STT liên tục 1..n theo thứ tự dòng đang
// hiển thị (hàng tiêu đề nhóm không chiếm số), tổng Thành tiền từng nhóm.
alumglass.line_table_groups = function (lines, rowQty, opts) {
    const list = Array.isArray(lines) ? lines : [];
    const o = opts || {};
    const lineOpts = typeof o.line_opts === "function"
        ? o.line_opts : function () { return o.line_opts || {}; };
    const groups = [];
    const byKey = {};
    list.forEach((line, idx) => {
        if (!line || typeof line !== "object") return;
        const code = String(line.cost_bucket === undefined || line.cost_bucket === null
            ? "" : line.cost_bucket).trim();
        const key = code || "__ungrouped__";
        if (!byKey[key]) {
            byKey[key] = {
                key: key,
                code: code,
                label: "",
                total: 0,
                rows: [],
            };
            groups.push(byKey[key]);
        }
        const grp = byKey[key];
        const m = alumglass.line_table_metrics(line, rowQty, lineOpts(line));
        grp.rows.push({ line: line, idx: idx, metrics: m, stt: 0 });
        grp.total = alumglass._table_round(grp.total + alumglass._table_num(m.amount), 4);
    });
    // Nhãn nhóm + STT chỉ chốt SAU khi gom đủ dòng: một dòng sau có thể mang
    // `bucket_name` người đọc; STT phải theo đúng thứ tự dòng ĐANG HIỂN THỊ
    // (theo nhóm) chứ ⛔ theo thứ tự gốc trước khi gom nhóm.
    let visibleCounter = 0;
    groups.forEach((grp) => {
        let bucketName = "";
        grp.rows.some((row) => {
            const candidate = String((row.line && row.line.bucket_name) || "").trim();
            if (candidate) { bucketName = candidate; return true; }
            return false;
        });
        grp.label = alumglass.resolve_bucket_label(grp.code, {
            labels: o.bucket_labels || {},
            meta: o.bucket_meta || null,
            bucket_name: bucketName,
        });
        grp.bucket_name = bucketName;
        grp.rows.forEach((row) => {
            visibleCounter += 1;
            row.stt = visibleCounter;
        });
    });
    return groups;
};

// ═══════════════════════════════════════════════════════════════════════════
// Kiểu dữ liệu của biến mở rộng — chỉ hiển thị NHÃN TIẾNG VIỆT cho người dùng;
// giá trị nội bộ (engine/validator) vẫn dùng mã chuẩn Data/Float/Int/...
// Chấp nhận CẢ nhãn tiếng Việt lẫn mã cũ khi đọc lại file Excel/al_bom_vars.
// ═══════════════════════════════════════════════════════════════════════════
alumglass.VAR_TYPE_LABELS = {
    Data: "Chữ",
    Float: "Số lẻ",
    Int: "Số nguyên",
    Select: "Danh sách chọn",
    Link: "Liên kết",
    Check: "Có/Không",
    Currency: "Tiền tệ",
    Percent: "Phần trăm",
};
alumglass.VAR_TYPE_OPTIONS = Object.keys(alumglass.VAR_TYPE_LABELS)
    .map(function (code) { return alumglass.VAR_TYPE_LABELS[code]; });

alumglass._fold_text = function (value) {
    let text = String(value === undefined || value === null ? "" : value).trim().toLowerCase();
    try {
        text = text.normalize("NFD").replace(/[̀-ͯ]/g, "");
    } catch (e) { /* trình duyệt cũ không có normalize */ }
    return text.replace(/đ/g, "d");
};

alumglass._VAR_TYPE_ALIASES = {
    data: "Data", "du lieu": "Data", "van ban": "Data", chu: "Data", "noi dung": "Data",
    float: "Float", "so le": "Float", "so thuc": "Float",
    // Nhãn cũ của màn Thư viện biến — vẫn nhận khi đọc Excel/al_bom_vars cũ.
    "so thap phan": "Float",
    int: "Int", "so nguyen": "Int",
    select: "Select", "danh sach chon": "Select", "lua chon": "Select",
    "chon danh sach": "Select",
    link: "Link", "lien ket": "Link", "lien ket bang du lieu": "Link",
    check: "Check", "co/khong": "Check", "dung/sai": "Check",
    currency: "Currency", "tien te": "Currency", tien: "Currency",
    percent: "Percent", "phan tram": "Percent",
};

// Trả mã chuẩn (Data/Float/...) hoặc "" nếu không nhận dạng được.
alumglass.normalize_var_type = function (value) {
    const key = alumglass._fold_text(value);
    if (!key) return "";
    return alumglass._VAR_TYPE_ALIASES[key] || "";
};

// Trả nhãn tiếng Việt người đọc được cho 1 kiểu (nhận cả mã cũ lẫn nhãn).
alumglass.var_type_label = function (value) {
    const code = alumglass.normalize_var_type(value);
    return __(alumglass.VAR_TYPE_LABELS[code] || alumglass.VAR_TYPE_LABELS.Data);
};

// ═══════════════════════════════════════════════════════════════════════════
// "Chưa tra được mã" — câu giải thích NGẮN cho `title` của cột Mã vật tư.
// Đọc `rule_missing_reason` server trả (additive: dữ liệu cũ không có ⇒ câu
// chung). ⛔ mã kỹ thuật (`row_gone`, `items.x.y`) trong câu người dùng đọc.
// ═══════════════════════════════════════════════════════════════════════════
alumglass.bom_nocode_reason = function (reason) {
    const r = String(reason || "").trim();
    if (r === "no_source_row") {
        return __("Quy tắc cần dữ liệu từ một dòng khác nhưng dòng đó chưa được chọn — mở dòng này trong bộ BOM, chọn dòng nguồn ở ô «Lấy dữ liệu từ dòng» rồi lưu lại.");
    }
    if (r === "row_gone") {
        return __("Dòng nguồn của quy tắc đã bị xoá — mở dòng này trong bộ BOM, chọn lại dòng nguồn ở ô «Lấy dữ liệu từ dòng» rồi lưu lại.");
    }
    if (r === "row_no_data") {
        return __("Dòng nguồn chưa có số liệu quy tắc cần — nhập số liệu cho dòng đó rồi tính lại.");
    }
    if (r === "no_global_value") {
        return __("Lượt tính chưa có giá trị cho dữ liệu quy tắc đọc — kiểm tra tham số báo giá (chiều cao, số cánh…).");
    }
    return __("Quy tắc chưa ra được mã vật tư cho dòng này — bấm «?» để xem căn cứ.");
};

// ═══════════════════════════════════════════════════════════════════════════
// Nhãn người đọc cho MỘT dòng vật tư — dùng chung cho cột "Tên vật tư",
// tiêu đề dialog và aria. Thứ tự: tên dòng theo quy tắc (`line_label`) → tên
// vật tư (`item_name`) → mã → tên dòng BOM (`line_name`); ⛔ slug kỹ thuật
// (`kinh_tren`). Dữ liệu CŨ có thể đã ghi slug vào `label` ⇒ bỏ qua đúng giá
// trị trùng slug rồi mới rơi xuống "dòng vật tư" (⛔ hiện ô trống).
// ═══════════════════════════════════════════════════════════════════════════
alumglass.line_display_label = function (line) {
    const ln = line || {};
    const slug = String(ln.slug || "").trim();
    const candidates = [ln.label, ln.line_label, ln.item_name, ln.item_code, ln.line_name];
    for (let i = 0; i < candidates.length; i += 1) {
        const text = String(candidates[i] == null ? "" : candidates[i]).trim();
        if (!text) continue;
        if (slug && text === slug) continue; // slug cũ ⇒ ⛔ dùng làm nhãn
        return text;
    }
    return __("dòng vật tư");
};

// ═══════════════════════════════════════════════════════════════════════════
// Renderer dùng CHUNG cho kết quả BOM (V6 Phase 2 — A4 + B)
// ─────────────────────────────────────────────────────────────────────────────
// Nguồn dữ liệu: display model từ `alumglass.api.get_result_display` —
//   server đã resolve label + công thức + trace. ItemParamDialog (preview)
//   và BOMDialog (🖥️) cùng gọi renderer này → KHÔNG duplicate code render.
//
// opts:
//   collapsible : wrap mỗi phần trong <details> (mặc định true)
//   show_trace  : hiện trace (formula → thay biến → kết quả) mỗi dòng cost_template
//   compact     : font nhỏ hơn cho preview inline (mặc định false)
//   title       : tiêu đề in đậm đầu render (tuỳ chọn)
//   quotation_item : tên dòng Quotation Item đang xem — có giá trị thì mỗi
//                    dòng vật tư hiện nút "Vì sao ra số này?" (bấm mở dialog
//                    giải thích 6 bước); không có thì ẩn nút, không lỗi.
// ═══════════════════════════════════════════════════════════════════════════
// Khối CSS thu gọn dùng chung (renderer kết quả + dialog) — cùng lớp/token
// với Pricing Center: `.al-pc-collapse-btn`, `.al-pc-panel-head`, `.is-collapsed`.
alumglass.collapse_style_block = function () {
    return `<style class="al-collapse-css">
        .al-pc-collapse-btn { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; border: 1px solid #c9d4dc; border-radius: 6px; background: #fff; color: #12568f; font-size: 11px; font-weight: 600; line-height: 1.4; padding: 2px 8px; white-space: nowrap; cursor: pointer; }
        .al-pc-collapse-btn:hover { background: #eef6fe; }
        .al-pc-collapse-btn:focus-visible { outline: 2px solid #12568f; outline-offset: 2px; }
        .al-pc-collapse-icon { font-size: 12px; line-height: 1; }
        .al-pc-collapse-btn-all { padding: 4px 10px; font-size: 12px; }
        .al-pc-collapsible-head { cursor: pointer; }
        .al-pc-collapsible-head:focus-visible { outline: 2px solid #12568f; outline-offset: 2px; }
        .al-pc-panel-head, .al-collapse-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; cursor: pointer; }
        .al-bom-collapse > summary { list-style: none; }
        .al-bom-collapse > summary::-webkit-details-marker { display: none; }
        .al-bom-collapse.is-collapsed .al-pc-panel-body { display: none; }
        .al-bom-collapse.is-collapsed > summary { border-bottom: 0; }
        details.al-bom-collapse .al-collapse-title { font-weight: 600; color: #1e293b; padding: 6px 8px; background: #f1f5f9; border-radius: 4px; flex: 1 1 auto; }
        .section-head.collapsible { cursor: pointer; }
        .section-head.collapsible .al-pc-collapse-btn { margin-left: auto; }
        .section-head.collapsible:focus-visible { outline: 2px solid #12568f; outline-offset: 2px; }
    </style>`;
};

alumglass.render_bom_result_display = function (display, opts) {
    opts = opts || {};
    display = display || {};
    const summary = display.summary || {};
    const lines = display.lines || [];
    const buckets = display.buckets || [];
    const cost_template = display.cost_template || [];

    const fs = opts.compact ? "11px" : "12px";
    // Ngữ cảnh bảng Chi tiết vật tư: số lượng báo giá nhân Thành tiền/Tổng SL,
    // độ dày nhôm dự phòng + metadata AL Cost Bucket (nhãn nhóm, cờ nhôm/kính)
    // lấy từ `display` (máy chủ trả) hoặc `opts` (caller truyền đè). Thiếu hết
    // ⇒ trung tính (row_qty = 1, không nhãn/cờ).
    const tableRowQty = alumglass._table_num(opts.row_qty) > 0
        ? alumglass._table_num(opts.row_qty) : 1;
    const displayLabels = (display.bucket_labels && typeof display.bucket_labels === "object")
        ? display.bucket_labels : {};
    const optsLabels = (opts.bucket_labels && typeof opts.bucket_labels === "object")
        ? opts.bucket_labels : {};
    const tableBucketLabels = Object.assign({}, displayLabels, optsLabels);
    const displayMeta = Array.isArray(display.bucket_meta) ? display.bucket_meta : [];
    const optsMeta = opts.bucket_meta;
    const optsMetaHasRows = optsMeta && (Array.isArray(optsMeta)
        ? optsMeta.length > 0 : (typeof optsMeta === "object" && Object.keys(optsMeta).length > 0));
    const tableBucketMeta = optsMetaHasRows ? optsMeta : displayMeta;
    const tableThicknessFallback = alumglass._table_has_value(opts.thickness_fallback)
        ? opts.thickness_fallback : display.thickness_fallback;
    // Kết quả đang hiển thị (nếu caller truyền) → mỗi nút "Vì sao ra số này?"
    // giải thích đúng kết quả này thay vì bản (có thể CŨ) trong DB. Dòng MỚI
    // chưa có tên cũng nhờ vậy mở được nút.
    const explainKey = alumglass.register_explain_payload(
        opts.explain_result_json, opts.explain_parent);
    // Nút "Vì sao ra số này?" chỉ hiện khi THẬT SỰ giải thích được: dòng đã lưu
    // (server đọc DB theo tên) HOẶC dòng mới có cả kết quả lẫn báo giá cha để
    // kiểm quyền. Chế độ độc lập (trang Tính giá nhanh) không có báo giá cha ⇒
    // ẩn nút thay vì bấm vào im lặng.
    const explainQuotationItem = String(opts.quotation_item || "");
    const isSavedExplainRow = !!explainQuotationItem
        && explainQuotationItem.indexOf("new-") !== 0;
    const canExplainRow = isSavedExplainRow
        || (!!explainKey && !!String(opts.explain_parent || ""));
    const wrap = (title, body) => {
        if (opts.collapsible === false) {
            return `<div style="margin:8px 0;">${body}</div>`;
        }
        // Cùng quy ước thu gọn với trang Pricing Center: hàng tiêu đề bấm được
        // cả hàng, nút `.al-pc-collapse-btn` (Thu gọn/Mở rộng), khối `.is-collapsed`.
        return `<details class="al-bom-collapse al-pc-panel" style="margin:6px 0;" open>
            <summary class="al-pc-panel-head al-pc-collapsible-head al-collapse-head" tabindex="0"
                title="${alumglass.esc(__("Bấm để thu gọn hoặc mở rộng khối"))}"
                aria-expanded="true">
                <span class="al-collapse-title" style="font-size:${fs};">${title}</span>
                <button type="button" class="al-pc-collapse-btn al-detail-toggle-btn"
                    aria-expanded="true" title="${alumglass.esc(__("Thu gọn"))}" tabindex="-1"><span class="al-pc-collapse-icon" aria-hidden="true">▾</span><span class="al-pc-collapse-label">${alumglass.esc(__("Thu gọn"))}</span></button>
            </summary>
            <div class="al-pc-panel-body" style="padding:6px 4px;">${body}</div>
        </details>`;
    };

    let html = `<div class="al-bom-display" style="font-size:${fs};line-height:1.45;">`;
    if (opts.collapsible !== false) {
        html += alumglass.collapse_style_block();
    }
    if (opts.title) {
        html += `<h3 style="margin-top:0;margin-bottom:8px;color:#0f172a;font-size:14px;">${alumglass.esc(opts.title)}</h3>`;
    }

    // ── Summary bar ─────────────────────────────────────────────────
    // Nhãn phải khớp ĐÚNG số đang in: `gia_vat` là GIÁ BÁN ĐÃ VAT (⛔ không
    // phải tiền thuế VAT) — trước đây ghi nhãn "VAT" cho số tiền đã gồm VAT.
    if (summary.calculated) {
        const summaryNumber = (value) => {
            if (value === undefined || value === null || String(value).trim() === "") return null;
            const n = Number(value);
            return isFinite(n) ? n : null;
        };
        const costValue = (keys) => {
            const list = Array.isArray(cost_template) ? cost_template : [];
            for (let i = 0; i < list.length; i += 1) {
                const it = list[i] || {};
                const code = String(it.line_code || "").toUpperCase();
                if (keys.indexOf(code) !== -1) {
                    const v = summaryNumber(it.value);
                    if (v !== null) return v;
                }
            }
            return null;
        };
        let cost_total = summaryNumber(summary.cost_total);
        if (cost_total === null) cost_total = costValue(["TONG_CHI_PHI", "GIA_THANH", "TOTAL_COST"]);
        let profit = summaryNumber(summary.profit);
        if (profit === null) profit = costValue(["LOI_NHUAN", "PROFIT"]);
        const lineHasWeight = (ln) => {
            const w = summaryNumber(ln && ln.weight_per_unit);
            const hasW = ln && (ln.has_weight === undefined ? (w || 0) > 0 : !!ln.has_weight);
            return !!(hasW && w !== null && w > 0);
        };
        let weight_kg = summaryNumber(summary.weight_kg);
        // Có dòng vật tư nhưng KHÔNG dòng nào khai trọng lượng ⇒ ẩn hẳn ô
        // Khối lượng thay vì in "0 kg" như dữ liệu thật.
        if (weight_kg === 0 && !lines.some(lineHasWeight)) weight_kg = null;
        if (weight_kg === null && lines.length) {
            let sum = 0;
            let any = false;
            lines.forEach(function (ln) {
                const w = summaryNumber(ln && ln.weight_per_unit);
                const hasW = ln && (ln.has_weight === undefined ? (w || 0) > 0 : !!ln.has_weight);
                if (!hasW || w === null || w <= 0) return;
                const qty = summaryNumber(ln.total_qty) !== null
                    ? summaryNumber(ln.total_qty)
                    : (summaryNumber(ln.qty) !== null ? summaryNumber(ln.qty) : 0);
                sum += qty * w;
                any = true;
            });
            if (any) weight_kg = Math.round(sum * 100) / 100;
        }
        let area_m2 = summaryNumber(summary.area_m2);
        if (area_m2 === null && lines.length) {
            let sum = 0;
            let any = false;
            lines.forEach(function (ln) {
                const unit = String((ln && ln.unit) || "").trim().toLowerCase();
                if (unit !== "m2" && unit !== "m²") return;
                const qty = summaryNumber(ln.total_qty);
                if (qty === null) return;
                sum += qty;
                any = true;
            });
            if (any) area_m2 = Math.round(sum * 100) / 100;
        }
        // Summary/buckets từ engine là số cho 1 bộ; bảng Chi tiết vật tư nhân
        // số lượng dòng báo giá (`row_qty`) ⇒ ghi rõ phạm vi «/ bộ» trên nhãn.
        const bits = [
            `<span><strong>${__("Giá bán (chưa VAT / bộ)")}:</strong>
                <span style="color:#b45309;font-weight:700;">${format_currency(summary.gia_ban || 0)}</span></span>`,
            `<span><strong>${__("Giá bán (đã VAT / bộ)")}:</strong> ${format_currency(summary.gia_vat || 0)}</span>`,
        ];
        if (cost_total !== null) {
            bits.push(`<span><strong>${__("Tổng chi phí / bộ")}:</strong> ${format_currency(cost_total)}</span>`);
        }
        if (profit !== null) {
            bits.push(`<span><strong>${__("Lợi nhuận / bộ")}:</strong> ${format_currency(profit)}</span>`);
        }
        if (area_m2 !== null) {
            bits.push(`<span><strong>${__("Diện tích (m²) / bộ")}:</strong> ${format_number(area_m2)}</span>`);
        }
        if (weight_kg !== null) {
            bits.push(`<span><strong>${__("Khối lượng (kg) / bộ")}:</strong> ${format_number(weight_kg)}</span>`);
        }
        bits.push(`<span><strong>${__("Số dòng vật tư")}:</strong> ${summary.line_count || 0}</span>`);
        html += `<div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:8px;
            padding:8px 10px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;">
            ${bits.join("")}
        </div>`;
    }

    // ── Chi tiết vật tư (lines) ─────────────────────────────────────
    // Đủ 20 cột như tab Chi tiết vật tư của Pricing Center + STT liên tục;
    // gom nhóm động theo `cost_bucket` (thứ tự xuất hiện), đầu nhóm hiện NHÃN
    // người đọc + số dòng + tổng Thành tiền. Cột Nhóm trong từng dòng vẫn là
    // mã `cost_bucket` để đối chiếu với Cấu trúc/Phân tích chi phí.
    if (lines.length) {
        const groups = alumglass.line_table_groups(lines, tableRowQty, {
            bucket_labels: tableBucketLabels,
            bucket_meta: tableBucketMeta,
            line_opts: function (line) {
                const metaEntry = alumglass._bucket_meta_entry(tableBucketMeta, line.cost_bucket);
                return {
                    bucket: line.cost_bucket,
                    // OR đủ nguồn cờ: cờ 0 từ server (mặc định cũ) ⛔ được đè
                    // `bucket_meta[].is_aluminum` làm mất độ dày nhôm dự phòng.
                    is_aluminum: !!line.is_aluminum
                        || !!(metaEntry && metaEntry.is_aluminum) || !!opts.is_aluminum,
                    is_glass: !!(metaEntry && metaEntry.is_glass)
                        || !!line.is_glass_row || !!line.is_glass
                        || !!line.glass_master || !!line.glass_master_name,
                    thickness_fallback: tableThicknessFallback,
                };
            },
        });
        let body = `<div style="overflow-x:auto;">
            <table class="table table-condensed table-bordered al-bom-lines-table" style="margin:0;font-size:${fs};min-width:1700px;">
            <thead style="background:#f1f5f9;"><tr>
                <th class="text-center">${__("STT")}</th>
                <th class="text-center">${__("Nhóm")}</th>
                <th class="text-center">${__("Mã vật tư")}</th>
                <th class="text-center">${__("Tên vật tư")}</th>
                <th class="text-center">${__("Rộng (mm)")}</th>
                <th class="text-center">${__("Cao (mm)")}</th>
                <th class="text-center">${__("Dày (mm)")}</th>
                <th class="text-center" title="${alumglass.esc(__("SL là số lượng theo cấu hình BOM cho 1 bộ."))}">${__("SL")}</th>
                <th class="text-center" title="${alumglass.esc(__("Tổng SL = SL × số lượng dòng báo giá."))}">${__("Tổng SL")}</th>
                <th class="text-center" title="${alumglass.esc(__("Vật tư dạng dài: Tổng Dài (m) = Rộng × Tổng SL / 1000. Kính/tấm 2D không có Tổng Dài."))}">${__("Tổng Dài")}<span style="display:block;font-weight:400;font-size:10px;color:#64748b;">${__("m · vật tư dạng dài")}</span></th>
                <th class="text-center" title="${alumglass.esc(__("Trọng lượng đơn vị (kg/m) của vật tư dạng dài."))}">${__("Trọng lượng")}</th>
                <th class="text-center" title="${alumglass.esc(__("KL: nhôm/VTP dạng dài = Tổng Dài (m) × Trọng lượng; kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện/VTP đếm = Tổng SL. Không kèm đơn vị trong ô."))}">${__("KL")}<span style="display:block;font-weight:400;font-size:10px;color:#64748b;">${__("kg · SL")}</span></th>
                <th class="text-center" title="${alumglass.esc(__("ĐVT của dòng vật tư (nhôm Kg, kính m2, phụ kiện theo mã hàng) — khác ĐVT sản phẩm báo giá (mặc định Bộ)."))}">${__("ĐVT")}</th>
                <th class="text-center">${__("Màu sắc")}</th>
                <th class="text-center">${__("Nơi cấp")}</th>
                <th class="text-center">${__("Vị trí lắp đặt")}</th>
                <th class="text-center">${__("Góc cắt")}</th>
                <th class="text-center">${__("Ghi chú")}</th>
                <th class="text-center">${__("Đơn giá")}</th>
                <th class="text-center">${__("Thành tiền")}</th>
            </tr></thead><tbody>`;
        const dim = (val) => alumglass.fmt_dimension(
            val === null || val === undefined ? null : alumglass._table_round(val, 3));
        groups.forEach(function (grp) {
            body += `<tr class="al-bom-lines-group-head" data-group-code="${alumglass.esc(grp.code || "")}">
                <td colspan="19" class="al-bom-lines-group-label" style="background:#f1f6fb;">
                    <b>${alumglass.esc(grp.label)}</b>
                    <span class="al-bom-lines-group-count" style="font-weight:400;color:#64748b;margin-left:6px;">${alumglass.esc(__("{0} dòng vật tư", [grp.rows.length]))}</span>
                </td>
                <td class="text-right al-bom-lines-group-total" title="${alumglass.esc(__("Tổng Thành tiền nhóm cho {0} đơn vị", [format_number(tableRowQty)]))}" style="background:#f1f6fb;font-weight:700;white-space:nowrap;color:#12568f;"><b>${format_currency(grp.total || 0)}</b></td>
            </tr>`;
            grp.rows.forEach(function (row) {
                const ln = row.line;
                const m = row.metrics;
                const lineTrace = (opts.show_trace && ln.trace)
                    ? `<details style="margin-top:3px;"><summary style="cursor:pointer;font-size:10px;color:#64748b;">${__("Xem cách tính")}</summary>
                        <div style="font-size:10px;color:#475569;background:#f8fafc;padding:4px 6px;border-radius:4px;
                            word-break:break-all;font-family:monospace;">${alumglass.esc(alumglass.format_trace(ln.trace))}</div></details>`
                    : "";
                // Căn cứ CHỌN MÃ ngay dưới tên vật tư (thiết kế tra-cuu-quy-tac
                // §3.5): dòng nẹp/keo đọc được "tra độ dày kính … → quy tắc …"
                // mà không phải bấm nút "?". `rule_trace` do SERVER dựng sẵn
                // bằng nhãn nghiệp vụ ⇒ ⛔ không tự ghép lại từ rule_code /
                // items.<slug> ở client. Tối đa 2 dòng, hover xem đầy đủ.
                const ruleTraceText = ln.qty_rule_trace || ln.rule_trace || "";
                const ruleTrace = ruleTraceText
                    ? `<div class="al-bom-rule-trace" title="${alumglass.esc(ruleTraceText)}"
                            style="margin-top:2px;font-size:10px;color:#94a3b8;line-height:1.35;
                            display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;
                            overflow:hidden;word-break:break-word;">${alumglass.esc(ruleTraceText)}</div>`
                    : "";
                // Nhãn người đọc cho mọi bề mặt (cột Tên, tiêu đề dialog, aria):
                // ⛔ slug. Dòng chưa có tên lẫn mã ⇒ "dòng vật tư".
                const lineLabel = alumglass.line_display_label(ln);
                // Dòng CHỌN MÃ THEO QUY TẮC mà chưa ra mã ⇒ nói ĐÚNG trạng
                // thái ("Chưa tra được mã"), ⛔ phơi slug kỹ thuật ra chữ hiển
                // thị. Dòng không phải Rule giữ hành vi cũ (slug nếu có).
                const isRuleLine = (ln.item_selection_mode === "Rule")
                    || !!ln.rule_source_missing
                    || !!ln.rule_input_missing;
                const hasCode = !!String(ln.item_code || "").trim();
                const explainable = !!(canExplainRow && ln.slug);
                const explainAttrs = `data-quotation-item="${alumglass.esc(opts.quotation_item || "")}"`
                    + ` data-explain-key="${alumglass.esc(explainKey || "")}"`
                    + ` data-slug="${alumglass.esc(ln.slug)}"`
                    + ` data-item-code="${alumglass.esc(ln.item_code || "")}"`
                    + ` data-label="${alumglass.esc(lineLabel)}"`;
                const codeLinkStyle = "color:#12568f;text-decoration:underline;cursor:pointer;white-space:nowrap;";
                // Tooltip thống nhất cho link Mã vật tư + nút «?» (cùng hành động
                // mở bảng giải thích tra cứu mã & vì sao ra số).
                const codeExplainTitle = alumglass.esc(__("Xem cách tra cứu mã và vì sao ra số này"));
                let codeCell;
                if (hasCode) {
                    codeCell = explainable
                        ? `<a href="#" class="al-bom-code-link" style="${codeLinkStyle}" title="${codeExplainTitle}" ${explainAttrs}>${alumglass.esc(ln.item_code)}</a>`
                        : alumglass.esc(ln.item_code);
                } else if (isRuleLine) {
                    const reason = alumglass.esc(alumglass.bom_nocode_reason(ln.rule_missing_reason));
                    codeCell = explainable
                        ? `<a href="#" class="al-bom-code-link al-bom-nocode" title="${reason} — ${codeExplainTitle}" style="color:#b45309;font-weight:600;text-decoration:underline;cursor:pointer;white-space:nowrap;" ${explainAttrs}>${__("Chưa tra được mã")}</a>`
                        : `<span class="al-bom-nocode" title="${reason}" style="color:#b45309;font-weight:600;">${__("Chưa tra được mã")}</span>`;
                } else {
                    const plain = ln.slug || "—";
                    codeCell = explainable
                        ? `<a href="#" class="al-bom-code-link" style="${codeLinkStyle}" title="${codeExplainTitle}" ${explainAttrs}>${alumglass.esc(plain)}</a>`
                        : alumglass.esc(plain);
                }
                const explainBtn = explainable
                    ? `<button type="button" class="btn btn-xs btn-default al-bom-explain-btn"
                            style="font-size:16px;line-height:1;padding:0 4px;margin-left:6px;vertical-align:middle;color:#94a3b8;border:none;background:transparent;"
                            title="${codeExplainTitle}"
                            aria-label="${codeExplainTitle}"
                            ${explainAttrs}>?</button>`
                    : "";
                // Trọng lượng hiện SỐ TRẦN như Pricing Center (kg/m đã ghi ở
                // ngữ cảnh cột/ghi chú dưới bảng, ⛔ lặp đơn vị sai loại vật tư).
                const weightHtml = (m.weight_per_unit !== null && m.weight_per_unit > 0)
                    ? alumglass.esc(format_number(alumglass._table_round(m.weight_per_unit, 3)))
                    : "—";
                const totalLenText = (m.total_length !== null && m.total_length !== undefined
                    && alumglass._table_num(m.total_length) > 0)
                    ? alumglass.esc(format_number(alumglass._table_round(m.total_length, 3))) : "—";
                const klText = (m.kl !== null && m.kl !== undefined && alumglass._table_num(m.kl) > 0)
                    ? alumglass.esc(format_number(alumglass._table_round(m.kl, 2))) : "—";
                const unit = m.unit || ln.unit || "—";
                body += `<tr class="al-bom-lines-group-row" data-line-idx="${row.idx}">
                    <td class="text-center" data-line-stt>${row.stt}</td>
                    <td class="text-center" title="${alumglass.esc(grp.label)}" style="font-size:10px;color:#64748b;">${alumglass.esc(ln.cost_bucket || __("Chưa phân nhóm"))}</td>
                    <td style="color:#64748b;white-space:nowrap;">${codeCell}</td>
                    <td><strong>${alumglass.esc(lineLabel)}</strong>${explainBtn}${ruleTrace}${lineTrace}</td>
                    <td class="text-center">${dim(m.display_width)}</td>
                    <td class="text-center">${dim(m.display_height)}</td>
                    <td class="text-center">${dim(m.display_thickness)}</td>
                    <td class="text-center">${alumglass.esc(format_number(m.sl))}</td>
                    <td class="text-center">${alumglass.esc(format_number(alumglass._table_round(m.total_sl, 3)))}</td>
                    <td class="text-center">${totalLenText}</td>
                    <td class="text-center">${weightHtml}</td>
                    <td class="text-center"><b>${klText}</b></td>
                    <td class="text-center">${alumglass.esc(unit)}</td>
                    <td style="white-space:nowrap;">${ln.color ? alumglass.esc(ln.color) : "—"}</td>
                    <td style="font-size:11px;">${ln.supplier_location ? alumglass.esc(ln.supplier_location) : "—"}</td>
                    <td style="font-size:11px;">${ln.install_position ? alumglass.esc(ln.install_position) : "—"}</td>
                    <td class="text-center">${ln.cut_angle ? alumglass.esc(ln.cut_angle) : "—"}</td>
                    <td style="font-size:11px;color:#64748b;">${ln.note ? alumglass.esc(ln.note) : "—"}</td>
                    <td class="text-right">${format_currency(m.unit_price || 0)}</td>
                    <td class="text-right"><strong>${format_currency(m.amount || 0)}</strong></td>
                </tr>`;
            });
        });
        body += `</tbody></table></div>`;
        // Ghi rõ phạm vi số liệu: thanh tổng + Tổng nhóm là 1 bộ; bảng Chi
        // tiết nhân số lượng dòng báo giá (row_qty) cho Tổng SL/Thành tiền/KL.
        // Khi N = 1 thì bỏ các vế phạm vi N (trùng số 1 nhiều lần) cho gọn.
        const scopeRules = __(
            "Tổng Dài (m) chỉ dành cho vật tư dạng dài = chiều dài × Tổng SL / 1000; kính/tấm 2D để «—». "
            + "KL: nhôm/VTP dạng dài = Tổng Dài (m) × Trọng lượng; "
            + "kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện/VTP đếm = Tổng SL. "
            + "Trọng lượng là kg/m với vật tư dạng dài. "
            + "Ô Tổng Dài và KL không kèm đơn vị; giá trị 0 hoặc trống hiển thị «—». "
            + "ĐVT cột này là ĐVT của dòng vật tư (nhôm Kg, kính m2, phụ kiện theo mã hàng) "
            + "— khác ĐVT sản phẩm báo giá (mặc định Bộ).");
        let scopeNote;
        if (tableRowQty === 1) {
            scopeNote = __("SL là số lượng theo BOM cho 1 bộ. ") + scopeRules
                + __(" Thanh tổng phía trên và bảng Tổng theo nhóm chi phí phía dưới tính cho 1 bộ.");
        } else {
            scopeNote = __(
                "SL là số lượng theo BOM cho 1 bộ; Tổng SL = SL × số lượng dòng báo giá (đang là {0}). "
                + "Thành tiền từng dòng và tổng đầu nhóm tính cho {0} đơn vị. ",
                [format_number(tableRowQty)]) + scopeRules
                + __(" Thanh tổng phía trên và bảng Tổng theo nhóm chi phí phía dưới đều tính cho 1 bộ.");
        }
        body += `<div class="al-bom-lines-note" style="margin-top:4px;font-size:10.5px;color:#64748b;line-height:1.4;">${alumglass.esc(scopeNote)}</div>`;
        const linesTitle = tableRowQty !== 1
            ? `${__("Chi tiết vật tư")} <span style="font-weight:400;color:#94a3b8;">(${lines.length} dòng · cho ${format_number(tableRowQty)} đơn vị)</span>`
            : `${__("Chi tiết vật tư")} <span style="font-weight:400;color:#94a3b8;">(${lines.length} dòng)</span>`;
        html += wrap(linesTitle, body);
    }

    // ── Tổng theo nhóm chi phí (buckets) ────────────────────────────
    // STT · Mã nhóm · Diễn giải (nhãn người đọc) · Thành tiền / bộ · ĐVT.
    if (buckets.length) {
        let body = `<table class="table table-condensed table-bordered al-bom-buckets-table" style="margin:0;font-size:${fs};">
            <thead style="background:#f1f5f9;"><tr>
                <th class="text-center">${__("STT")}</th>
                <th class="text-center">${__("Mã nhóm")}</th>
                <th class="text-center">${__("Diễn giải")}</th>
                <th class="text-center">${__("Thành tiền / bộ")}</th>
                <th class="text-center">${__("ĐVT")}</th>
            </tr></thead><tbody>`;
        buckets.forEach(function (b, idx) {
            const code = String(b.bucket_code === undefined || b.bucket_code === null
                ? "" : b.bucket_code).trim();
            const label = alumglass.resolve_bucket_label(code, {
                labels: tableBucketLabels,
                meta: tableBucketMeta,
                bucket_name: b.bucket_name || "",
            });
            // Buckets từ engine là tổng TIỀN theo nhóm ⇒ ĐVT luôn VNĐ, ⛔ suy
            // `m2` từ tên nhóm (dòng diện tích ở Cấu trúc chi phí vẫn m2).
            const unit = "VNĐ";
            body += `<tr>
                <td class="text-center">${idx + 1}</td>
                <td class="text-center"><code>${alumglass.esc(code || "—")}</code></td>
                <td>${alumglass.esc(label)}</td>
                <td class="text-right">${format_currency(b.value || 0)}</td>
                <td class="text-center">${alumglass.esc(unit)}</td>
            </tr>`;
        });
        body += `</tbody></table>`;
        const bucketTitle = `${__("Tổng theo nhóm chi phí")} <span style="font-weight:400;color:#94a3b8;">${__("(cho 1 bộ)")}</span>`;
        html += wrap(bucketTitle, body);
    }

    // ── Chi phí chế tạo (cost_template) ─────────────────────────────
    // V6 P7 (Phase 3): cột Diễn giải = trace (server nâng cấp "8% × TONG_VL
    // (1,000,000) = 80,000"); cột ĐVT cho từng khoản mục. Diễn giải luôn hiện.
    if (cost_template.length) {
        let body = `<div style="overflow-x:auto;">
            <table class="table table-condensed table-bordered" style="margin:0;font-size:${fs};min-width:680px;">
            <thead style="background:#f1f5f9;"><tr>
                <th style="width:22%;">${__("Khoản mục")}</th>
                <th style="width:24%;">${__("Công thức")}</th>
                <th>${__("Diễn giải")}</th>
                <th class="text-right">${__("Giá trị")}</th>
                <th class="text-center" style="width:60px;">${__("ĐVT")}</th>
            </tr></thead><tbody>`;
        cost_template.forEach(function (c) {
            const bold = c.is_subtotal;
            const name = alumglass.esc(c.line_label || c.line_code);
            const formula = c.calc_formula ? `<code style="font-size:10px;background:#f8fafc;padding:1px 4px;border-radius:3px;color:#334155;">${alumglass.esc(c.calc_formula)}</code>` : "";
            const diengiai = c.trace
                ? `<span style="font-size:10px;color:#475569;font-family:monospace;word-break:break-all;">${alumglass.esc(alumglass.format_trace(c.trace))} <strong>= ${format_number(c.value || 0)}</strong></span>`
                : `<span style="color:#94a3b8;">—</span>`;
            const ctUnit = c.unit ? alumglass.esc(c.unit) : "—";
            body += `<tr class="${bold ? "font-weight-bold" : ""}"
                style="${bold ? "background:#fef3c7;" : ""}">
                <td>${bold ? "━━ " : ""}${name}</td>
                <td>${formula}</td>
                <td>${diengiai}</td>
                <td class="text-right">${format_currency(c.value || 0)}</td>
                <td class="text-center">${ctUnit}</td>
            </tr>`;
        });
        body += `</tbody></table></div>`;
        html += wrap(__("Chi phí chế tạo"), body);
    }

    // ── Chưa tính ───────────────────────────────────────────────────
    if (!summary.calculated && !lines.length && !cost_template.length) {
        html += `<p class="text-muted" style="margin:8px 0;">${__("Chưa có kết quả tính giá cho sản phẩm này.")}</p>`;
    }

    html += `</div>`;
    return html;
};

// Helper escape dùng chung (tránh XSS khi render label từ DB)
alumglass.esc = function (s) {
    return String(s == null ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};

// ═══════════════════════════════════════════════════════════════════════════
// Nút «Mở rộng tất cả» / «Thu gọn tất cả» cho mọi mục collapsible của dialog
// ═══════════════════════════════════════════════════════════════════════════
// Áp dụng chung cho dialog Tham số BOM (ItemParamDialog — Section collapsible
// của Frappe + các <details> trong kết quả) và BOMDialog (kết quả tính giá —
// các <details class="al-bom-collapse">). Một nút duy nhất ở đầu dialog; nhãn
// đổi theo trạng thái thực tế và tự cập nhật khi người dùng mở/đóng lẻ.
// Hàm tách thuần để test Node không cần DOM.
alumglass.collapse_all_targets = function (dialog, root) {
    const sections = [];
    const dialog_sections = dialog && Array.isArray(dialog.sections) ? dialog.sections : [];
    dialog_sections.forEach(function (section) {
        if (section && section.df && section.df.collapsible
            && typeof section.collapse === "function") {
            sections.push(section);
        }
    });
    let details = [];
    let $root = root;
    if (!$root && dialog && dialog.$wrapper && typeof $ === "function") {
        try { $root = $(dialog.$wrapper); } catch (e) { $root = null; }
    }
    try {
        if ($root && typeof $root.find === "function") {
            const found = $root.find("details");
            if (found) {
                if (typeof found.toArray === "function") {
                    details = found.toArray();
                } else if (typeof found.length === "number" && found.length > 0) {
                    details = Array.prototype.slice.call(found);
                }
            }
        }
    } catch (e) { details = []; }
    return { sections: sections, details: details };
};

alumglass.collapsible_flags = function (dialog, root) {
    const targets = alumglass.collapse_all_targets(dialog, root);
    const flags = [];
    targets.sections.forEach(function (section) {
        let collapsed = false;
        try {
            if (typeof section.is_collapsed === "function") {
                collapsed = !!section.is_collapsed();
            } else if (section.body && typeof section.body.hasClass === "function") {
                collapsed = section.body.hasClass("hide");
            }
        } catch (e) { collapsed = false; }
        flags.push(!collapsed);
    });
    targets.details.forEach(function (detail) {
        flags.push(!!(detail && detail.open));
    });
    return flags;
};

alumglass.collapse_toggle_state = function (flags) {
    const list = Array.isArray(flags) ? flags.map(function (f) { return !!f; }) : [];
    const has_items = list.length > 0;
    const all_expanded = has_items && list.every(function (f) { return f; });
    return {
        has_items: has_items,
        all_expanded: all_expanded,
        any_expanded: list.some(function (f) { return f; }),
        label: has_items
            ? (all_expanded ? __("Thu gọn") : __("Mở rộng"))
            : __("Mở rộng"),
        expand_on_click: has_items ? !all_expanded : true,
    };
};

alumglass.apply_collapse_all = function (dialog, root, expand) {
    const targets = alumglass.collapse_all_targets(dialog, root);
    targets.sections.forEach(function (section) {
        try { section.collapse(!expand); } catch (e) { /* bỏ qua lỗi 1 mục */ }
    });
    targets.details.forEach(function (detail) {
        try {
            if (!detail) return;
            detail.open = !!expand;
            // Môi trường không tự phát `toggle` (DOM giả trong test) ⇒ phát
            // thủ công để trạng thái nút đồng bộ.
            if (typeof detail.dispatchEvent === "function" && typeof Event === "function") {
                detail.dispatchEvent(new Event("toggle"));
            }
        } catch (e) { /* bỏ qua lỗi 1 mục */ }
    });
    return targets;
};

alumglass.attach_collapse_all_toggle = function (dialog) {
    if (!dialog || !dialog.$wrapper || typeof $ !== "function") return null;
    if (dialog.__al_collapse_toggle) {
        try { dialog.__al_collapse_toggle.update(); } catch (e) { /* bỏ qua */ }
        return dialog.__al_collapse_toggle;
    }
    let $wrap = null;
    try { $wrap = $(dialog.$wrapper); } catch (e) { return null; }
    if (!$wrap || !$wrap.length || typeof $wrap.find !== "function") return null;

    let $host = null;
    try {
        $host = $wrap.find(".modal-body");
        if (!$host || !$host.length) $host = $wrap;
    } catch (e) { return null; }
    if (!$host || !$host.length) return null;

    const bar_html = `<div class="al-collapse-all-bar" style="display:flex;justify-content:flex-end;align-items:center;gap:8px;margin:0 0 8px;padding:2px 0;">
        <button type="button" class="al-pc-collapse-btn al-pc-collapse-btn-all al-toggle-collapse-all" aria-label="${alumglass.esc(__("Mở rộng"))}"><span class="al-pc-collapse-icon" aria-hidden="true">▸</span><span class="al-pc-collapse-label">${alumglass.esc(__("Mở rộng"))}</span></button>
    </div>`;
    try {
        $host.prepend(bar_html);
    } catch (e) { return null; }
    let $bar = null;
    let $button = null;
    try {
        $bar = $wrap.find(".al-collapse-all-bar");
        $button = $wrap.find(".al-toggle-collapse-all");
    } catch (e) { return null; }
    if (!$button || !$button.length) return null;

    let pending = null;
    let observer = null;

    const ensure_section_toggle_buttons = function () {
        try {
            const $heads = $wrap.find(".section-head.collapsible");
            if (!$heads || !$heads.length || typeof $heads.each !== "function") return;
            $heads.each(function () {
                const $head = $(this);
                if ($head.attr("data-al-collapse-head") === "1") return;
                $head.attr("data-al-collapse-head", "1");
                $head.attr("title", __("Bấm để thu gọn hoặc mở rộng khối"));
                $head.addClass && $head.addClass("al-pc-collapsible-head");
                if (!$head.find(".al-pc-collapse-btn").length) {
                    $head.append('<button type="button" class="al-pc-collapse-btn al-section-toggle-btn" aria-expanded="true" title="'
                        + alumglass.esc(__("Thu gọn")) + '" tabindex="-1"><span class="al-pc-collapse-icon" aria-hidden="true">▾</span><span class="al-pc-collapse-label">'
                        + alumglass.esc(__("Thu gọn")) + '</span></button>');
                }
            });
        } catch (e) { /* DOM tối thiểu — bỏ qua */ }
    };

    const sync_toggle_labels = function (targets) {
        try {
            (targets.details || []).forEach(function (detail) {
                if (!detail) return;
                const open = !!detail.open;
                if (detail.classList) detail.classList.toggle("is-collapsed", !open);
                else detail.className = String(detail.className || "").replace(/\bis-collapsed\b/g, "").trim()
                    + (open ? "" : " is-collapsed");
                if (typeof detail.querySelectorAll === "function") {
                    const btns = detail.querySelectorAll(".al-pc-collapse-btn");
                    Array.prototype.forEach.call(btns || [], function (btn) {
                        if (!btn) return;
                        if (btn.classList) btn.classList.toggle("is-collapsed", !open);
                        if (btn.setAttribute) {
                            btn.setAttribute("aria-expanded", open ? "true" : "false");
                            btn.setAttribute("title", open ? __("Thu gọn") : __("Mở rộng"));
                        }
                        if (typeof btn.querySelector === "function") {
                            const icon = btn.querySelector(".al-pc-collapse-icon");
                            if (icon) icon.textContent = open ? "▾" : "▸";
                            const lbl = btn.querySelector(".al-pc-collapse-label");
                            if (lbl) lbl.textContent = open ? __("Thu gọn") : __("Mở rộng");
                        } else if (btn.textContent !== undefined) {
                            btn.textContent = open ? __("Thu gọn") : __("Mở rộng");
                        }
                    });
                    const summ = detail.querySelector ? detail.querySelector("summary") : null;
                    if (summ && summ.setAttribute) summ.setAttribute("aria-expanded", open ? "true" : "false");
                }
            });
        } catch (e) { /* chỉ là nhãn — ⛔ làm hỏng dialog */ }
        try {
            const $heads = $wrap.find(".section-head.collapsible");
            if ($heads && $heads.length && typeof $heads.each === "function") {
                $heads.each(function () {
                    const $head = $(this);
                    const $body = $head.next(".section-body");
                    const collapsed = ($body && $body.length && typeof $body.hasClass === "function")
                        ? $body.hasClass("hide")
                        : ($head.closest(".form-section").hasClass("hide"));
                    $head.attr("aria-expanded", collapsed ? "false" : "true");
                    $head.find(".al-pc-collapse-btn").each(function () {
                        const $btn = $(this);
                        $btn.toggleClass && $btn.toggleClass("is-collapsed", !!collapsed);
                        $btn.attr("aria-expanded", collapsed ? "false" : "true");
                        $btn.attr("title", collapsed ? __("Mở rộng") : __("Thu gọn"));
                        $btn.find(".al-pc-collapse-icon").text(collapsed ? "▸" : "▾");
                        $btn.find(".al-pc-collapse-label").text(collapsed ? __("Mở rộng") : __("Thu gọn"));
                    });
                });
            }
        } catch (e) { /* DOM tối thiểu — bỏ qua */ }
    };

    const update = function () {
        if (!dialog || !dialog.$wrapper) return null;
        ensure_section_toggle_buttons();
        const flags = alumglass.collapsible_flags(dialog, dialog.$wrapper);
        const state = alumglass.collapse_toggle_state(flags);
        sync_toggle_labels(alumglass.collapse_all_targets(dialog, dialog.$wrapper));
        try {
            if ($bar && $bar.length && typeof $bar.css === "function") {
                $bar.css("display", state.has_items ? "flex" : "none");
            }
            if ($button && $button.length) {
                if (typeof $button.find === "function") {
                    $button.find(".al-pc-collapse-icon").text(state.expand_on_click ? "▸" : "▾");
                    $button.find(".al-pc-collapse-label").text(state.label);
                } else if (typeof $button.text === "function") {
                    $button.text(state.label);
                }
                if ($button.toggleClass) $button.toggleClass("is-collapsed", !state.expand_on_click);
                if (typeof $button.attr === "function") {
                    $button.attr("aria-label", state.label);
                    $button.attr("title", state.label);
                }
                $button.prop && $button.prop("disabled", !state.has_items);
            }
        } catch (e) { /* chỉ là nhãn — ⛔ làm hỏng dialog */ }
        return state;
    };

    const schedule_update = function () {
        if (pending) return;
        pending = setTimeout(function () {
            pending = null;
            update();
        }, 30);
    };

    const toggle = function () {
        const flags = alumglass.collapsible_flags(dialog, dialog.$wrapper);
        const state = alumglass.collapse_toggle_state(flags);
        if (!state.has_items) return state;
        alumglass.apply_collapse_all(dialog, dialog.$wrapper, state.expand_on_click);
        return update();
    };

    try {
        $wrap.on("click", ".al-toggle-collapse-all", function (e) {
            if (e && typeof e.preventDefault === "function") e.preventDefault();
            if (e && typeof e.stopPropagation === "function") e.stopPropagation();
            toggle();
        });
        // Mở/đóng lẻ từng mục (section hoặc <details>) ⇒ đồng bộ nhãn nút.
        $wrap.on("click", ".section-head.collapsible, summary", function () {
            setTimeout(function () { update(); }, 0);
        });
    } catch (e) { /* jQuery tối thiểu trong test — bỏ qua */ }

    let root_el = null;
    try {
        root_el = ($wrap.get && $wrap.get(0)) || $wrap[0] || null;
    } catch (e) { root_el = null; }
    if (root_el && typeof MutationObserver === "function") {
        try {
            observer = new MutationObserver(schedule_update);
            observer.observe(root_el, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ["open", "class"],
            });
        } catch (e) { observer = null; }
    }
    if (root_el && typeof root_el.addEventListener === "function") {
        try { root_el.addEventListener("toggle", schedule_update, true); } catch (e) { /* bỏ qua */ }
    }
    if (observer || root_el) {
        try {
            $wrap.on("hidden.bs.modal", function () {
                if (observer) {
                    try { observer.disconnect(); } catch (e) { /* bỏ qua */ }
                    observer = null;
                }
                if (pending) {
                    clearTimeout(pending);
                    pending = null;
                }
            });
        } catch (e) { /* bỏ qua */ }
    }

    const controller = {
        update: update,
        toggle: toggle,
        schedule_update: schedule_update,
    };
    dialog.__al_collapse_toggle = controller;
    update();
    return controller;
};

// Formatter diễn giải (trace) — nâng cấp readability phần "Diễn giải":
//   - `TOKEN=value` → `TOKEN(value)` (trace cũ dạng `NC_SX_PCT=0.08`)
//   - Giá trị % dạng 0.08 → `8%` (tránh hiểu nhầm "0.08%").
// Forward-compatible: nếu server (DEV1) đã trả trace dạng đẹp
// ("8% × TONG_VL(1,000,000) = 80,000") thì các regex không đụng tới.
alumglass.format_trace = function (trace) {
    if (!trace) return "";
    let t = String(trace);
    // `TOKEN=value` (giá trị số, không phải dấu so sánh) → `TOKEN(value)`
    t = t.replace(/\b([A-Za-z_][A-Za-z0-9_]*)=(-?[0-9]*\.?[0-9]+)\b/g, "$1($2)");
    // Giá trị % dạng thập phân < 1 → phần trăm nguyên (0.08 → 8%)
    t = t.replace(/\b([A-Za-z_][A-Za-z0-9_]*?)\s*\(\s*(-?0\.\d+)\s*\)/g, function (m, token, val) {
        const v = parseFloat(val);
        if (v > 0 && v < 1) {
            const pct = Math.round(v * 10000) / 100;
            return token + "(" + pct + "%)";
        }
        return m;
    });
    // Số lớn thêm dấu phân cách nghìn (1000000 → 1,000,000) — chỉ áp trong
    // ngoặc `TOKEN(1000000)`; không đụng `%` (đã chuyển ở bước trên).
    t = t.replace(/\(\s*(-?[0-9]+(?:\.[0-9]+)?)\s*\)/g, function (m, val) {
        const num = Number(val);
        if (!isNaN(num)) return "(" + format_number(num) + ")";
        return m;
    });
    return t;
};

// ═══════════════════════════════════════════════════════════════════════════
// "Vì sao ra số này?" — giải thích 1 dòng vật tư bằng ngôn ngữ người dùng
// ─────────────────────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════
// Nút nhỏ cạnh tên vật tư (render trong bảng "Chi tiết vật tư" ở trên).
// Bấm → dialog gọi server lấy chuỗi bước: chọn mã vật tư → ... → thành tiền.
//
// Nguyên tắc hiển thị (bar User Delight):
//   - ⛔ không phơi tên hàm/API, mã lỗi, stack ra màn hình
//   - lỗi mạng/API → 1 câu đơn giản + nút "Thử lại"
//   - bước thiếu dữ liệu → nhãn xám "Chưa lưu dữ liệu cho bước này"
//   - luôn có lối thoát: nút "Đóng" + nút X chuẩn của Frappe
// ═══════════════════════════════════════════════════════════════════════════

// Kho tạm kết quả ĐANG HIỂN THỊ theo từng lần render (`explain-key` → payload).
// Vì sao cần: preview ⛔ không ghi DB nên `al_bom_result` trong DB có thể CŨ
// hơn (hoặc chưa có) kết quả người dùng đang thấy. Nút "Vì sao ra số này?"
// phải giải thích CHÍNH kết quả đó ⇒ client gửi `result_json` của dòng.
// ⛔ Không nhét JSON vào `data-*` (attribute phình to, dễ vỡ khi có ngoặc kép).
alumglass._explain_payloads = {};
alumglass._explain_seq = 0;

// Đăng ký payload của 1 lần render → trả khoá gắn vào nút. Không có
// `result_json` ⇒ trả "" (nút dùng đường cũ: server đọc DB theo tên dòng).
alumglass.register_explain_payload = function (result_json, parent) {
    if (!result_json) return "";
    // Nhận cả chuỗi JSON (thường) lẫn object (caller lỡ truyền response thô)
    // — luôn chuẩn hoá về CHUỖI vì `explain_bom_line_args` so/ép chuỗi.
    const payload_json = (typeof result_json === "string")
        ? result_json : JSON.stringify(result_json);
    const key = "ex-" + (++alumglass._explain_seq);
    alumglass._explain_payloads[key] = {
        result_json: payload_json,
        parent: parent || "",
    };
    // Renderer chạy lại nhiều lần (mỗi lần sửa tham số) ⇒ dọn khoá cũ để
    // không giữ JSON của cả phiên trong bộ nhớ. Giữ 100 lượt gần nhất.
    const keys = Object.keys(alumglass._explain_payloads);
    if (keys.length > 100) {
        keys.slice(0, keys.length - 100).forEach(function (k) {
            delete alumglass._explain_payloads[k];
        });
    }
    return key;
};

// Tham số gửi `explain_bom_line` (THUẦN — test bằng Node).
//   - dòng ĐÃ LƯU: `quotation_item_name` để server kiểm quyền + đọc DB;
//   - dòng MỚI (`new-…`/rỗng): chỉ giải thích được khi có `result_json`
//     trong tay, và PHẢI kèm `parent` để server kiểm quyền trên báo giá cha.
// Trả null = thiếu định danh, ⛔ không gọi server.
alumglass.explain_bom_line_args = function (opts) {
    opts = opts || {};
    const slug = String(opts.slug || "");
    const name = String(opts.quotation_item || "");
    const result_json = opts.result_json ? String(opts.result_json) : "";
    const parent = String(opts.parent || "");
    if (!slug) return null;
    const is_new = !name || name.indexOf("new-") === 0;
    if (is_new && (!result_json || !parent)) return null;
    const args = { quotation_item_name: name, slug: slug };
    if (result_json) args.result_json = result_json;
    if (is_new) args.parent = parent;
    return args;
};

alumglass.explain_bom_line_dialog = function (opts) {
    opts = opts || {};
    const quotation_item = opts.quotation_item || "";
    const slug = opts.slug || "";
    // Tham số dựng 1 lần: dialog có thể mở từ DÒNG MỚI (chưa có trong DB) —
    // khi đó `result_json` + `parent` là nguồn DUY NHẤT để giải thích.
    const call_args = alumglass.explain_bom_line_args({
        quotation_item: quotation_item,
        slug: slug,
        result_json: opts.result_json || "",
        parent: opts.parent || "",
    });
    // Thiếu dữ liệu định danh dòng → không mở dialog (nút đã ẩn ở renderer,
    // đây là chốt chặn thứ hai). Báo câu rõ thay vì im lặng nếu lời gọi lạ.
    if (!call_args) {
        if (typeof frappe.show_alert === "function") {
            frappe.show_alert({
                message: __("Dòng này chưa được lưu nên chưa có kết quả để giải thích. Áp dụng và lưu dòng trước rồi bấm lại."),
                indicator: "orange",
            }, 7);
        }
        return;
    }

    // B3 — slug là khoá kỹ thuật: dùng làm tiêu đề khi thiếu nhãn sẽ phơi
    // `kinh_tren` cho người dùng. Thiếu hết thì gọi chung "dòng vật tư".
    const titleName = opts.label || opts.item_code || __("dòng vật tư");
    const dlg = new frappe.ui.Dialog({
        title: __("Vì sao ra số này? — {0}", [titleName]),
        size: "large",
        fields: [{ fieldtype: "HTML", fieldname: "explain_area" }],
        primary_action_label: __("Đóng"),
        primary_action: function () { dlg.hide(); },
    });

    const $area = () => {
        const field = dlg.fields_dict && dlg.fields_dict.explain_area;
        return field ? field.$wrapper : $();
    };
    const setArea = (html) => { $area().html(html); };

    function showLoading() {
        setArea(`<div style="padding:24px 12px;text-align:center;color:#64748b;">
            <i class="fa fa-spinner fa-spin" style="font-size:18px;color:#f59e0b;"></i>
            <p style="margin-top:10px;font-size:13px;">${__("Đang lấy căn cứ…")}</p>
        </div>`);
    }

    // Lỗi mạng/API: câu đơn giản + hành động "Thử lại" (không phơi exception).
    function showRetryableError() {
        setArea(`<div style="padding:16px 12px;text-align:center;">
            <p style="color:#b45309;font-size:13px;margin-bottom:12px;">${__("Chưa lấy được căn cứ cho dòng này. Thử lại sau.")}</p>
            <button type="button" class="btn btn-sm btn-default al-bom-explain-retry">${__("Thử lại")}</button>
        </div>`);
        $area().find(".al-bom-explain-retry").on("click", function () {
            showLoading();
            load();
        });
    }

    // B8 — lỗi quyền KHÔNG phải lỗi mạng: câu riêng, không nút "Thử lại"
    // (bấm lại cũng bị chặn), ⛔ không in `r.exc`.
    function showPermissionError() {
        setArea(`<div style="padding:16px 12px;text-align:center;">
            <p style="color:#b45309;font-size:13px;margin:0;">${__("Bạn không có quyền xem dòng này của báo giá. Liên hệ quản trị viên.")}</p>
        </div>`);
    }

    // Server trả lời nhưng dòng không còn dữ liệu → nói trạng thái, không hứa
    // "thử lại" (bấm lại cũng không khác gì).
    function showNoData(message) {
        setArea(`<div style="padding:16px 12px;text-align:center;">
            <p class="text-muted" style="margin:0;font-size:13px;">${alumglass.esc(message || __("Dòng này chưa có dữ liệu căn cứ để giải thích."))}</p>
        </div>`);
    }

    function showResult(msg) {
        const steps = Array.isArray(msg.steps) ? msg.steps : [];
        const missing = Array.isArray(msg.missing) ? msg.missing : [];
        // `missing` có thể là số bước, khoá, hoặc object {step|key} → gom hết
        // về 1 tập chuỗi để so khớp an toàn.
        const missingSet = {};
        missing.forEach(function (m) {
            if (m && typeof m === "object") {
                if (m.step !== undefined && m.step !== null) missingSet[String(m.step)] = true;
                if (m.key !== undefined && m.key !== null) missingSet[String(m.key)] = true;
            } else if (m !== undefined && m !== null) {
                missingSet[String(m)] = true;
            }
        });
        const stepMissing = function (s) {
            if (!s) return false;
            if (s.step !== undefined && s.step !== null && missingSet[String(s.step)]) return true;
            if (s.key !== undefined && s.key !== null && missingSet[String(s.key)]) return true;
            return false;
        };

        let html = `<div style="max-height:60vh;overflow:auto;padding:2px 2px 0;">`;
        // Tên vật tư đã nằm ở TIÊU ĐỀ dialog + footer "Mã vật tư" — ⛔ không
        // lặp lần thứ ba ở đầu thân.
        // Thành tiền = 0 vì THIẾU GIÁ (engine tạm tính 0 đ) — khác hẳn "0 vì
        // chưa có số lượng". Con số 0 trên màn hình trông y số thật, nên phải
        // chặn ở tầng cao nhất: banner đậm hơn `hint`, đặt TRÊN CÙNG.
        // Chỉ đọc cờ server (`warn_zero_price`), ⛔ không tự suy từ chuỗi.
        if (msg.warn_zero_price) {
            html += `<p style="margin:0 0 12px;padding:10px 12px;background:#fef2f2;border:1px solid #fca5a5;
                border-left:4px solid #b45309;border-radius:4px;color:#991b1b;font-weight:600;font-size:13px;">
                ⚠ ${alumglass.esc(__("Dòng này đang thiếu giá — đừng chốt báo giá."))}</p>`;
        }
        // B7 — báo giá tính trước bản vá: 1 dòng hướng dẫn ở đầu, không lặp
        // theo từng bước.
        if (msg.hint) {
            html += `<p style="margin:0 0 12px;padding:8px 10px;background:#fffbeb;border:1px solid #fde68a;
                border-radius:4px;color:#92400e;font-size:12px;">${alumglass.esc(msg.hint)}</p>`;
        }
        if (!steps.length) {
            html += `<p class="text-muted" style="font-size:13px;">${__("Chưa có dữ liệu căn cứ cho dòng này.")}</p>`;
        } else {
            html += `<ol style="list-style:none;margin:0;padding:0;">`;
            steps.forEach(function (s, i) {
                const num = (s && s.step !== undefined && s.step !== null) ? s.step : (i + 1);
                const title = alumglass.esc((s && s.title) || "");
                const detail = (s && s.detail) ? alumglass.esc(s.detail) : "";
                const miss = stepMissing(s);
                // `severity: "warning"` = có số liệu nhưng CHƯA ĐÚNG (vd tạm
                // tính 0 đ) — khác `missing` (chưa lưu dữ liệu, tô xám). Tô
                // hổ phách + tiền tố ⚠ để người dùng không đọc nhầm là số thật.
                const isWarn = !!(s && s.severity === "warning");
                const titleColor = isWarn ? "#b45309" : "#1e293b";
                const detailHtml = miss
                    ? `<div style="color:#94a3b8;font-size:12px;margin-top:2px;">${detail ? detail : __("Chưa lưu dữ liệu cho bước này")}</div>`
                    : (detail
                        ? (isWarn
                            ? `<div style="color:#b45309;font-size:12px;margin-top:2px;white-space:pre-wrap;word-break:break-word;background:#fffbeb;border:1px solid #fde68a;border-radius:4px;padding:4px 6px;">⚠ ${detail}</div>`
                            : `<div style="color:#475569;font-size:12px;margin-top:2px;white-space:pre-wrap;word-break:break-word;">${detail}</div>`)
                        : "");
                html += `<li style="margin-bottom:12px;padding-left:4px;">
                    <div style="font-weight:600;color:${titleColor};font-size:13px;">${alumglass.esc(num)}. ${title}</div>
                    ${detailHtml}
                </li>`;
            });
            html += `</ol>`;
        }
        html += `<div style="margin-top:14px;padding:10px 12px;background:#f8fafc;border-top:1px solid #e2e8f0;
                display:flex;gap:16px;flex-wrap:wrap;justify-content:space-between;">
            <span style="font-size:13px;"><strong>${__("Mã vật tư")}:</strong> ${alumglass.esc(msg.item_code || msg.label || "—")}</span>
            <span style="font-size:13px;"><strong>${__("Thành tiền")}:</strong>
                <strong style="color:#b45309;">${format_currency(msg.line_total || 0)}</strong></span>
        </div>`;
        html += `</div>`;
        setArea(html);
    }

    function load() {
        frappe.call({
            method: "alumglass.api.explain_bom_line",
            args: call_args,
            callback: function (r) {
                const msg = r && r.message;
                if (msg && msg.success) {
                    showResult(msg);
                } else {
                    // Server xác nhận không có dữ liệu cho dòng → trạng thái,
                    // không phải lỗi mạng.
                    // B6 — server có thể kèm `detail` (giải thích thêm);
                    // hiện câu đó màu xám, không có thì câu chung.
                    showNoData((msg && (msg.detail || msg.message)) || "");
                }
            },
            // B8 — phân biệt LỖI QUYỀN với lỗi mạng/API. ⛔ tuyệt đối không
            // render err/stack — chỉ câu người-đọc-được (+ nút Thử lại cho
            // lỗi thật).
            error: function (r) {
                const status = r && (r.http_status_code || r.status);
                const excType = r && r.exc_type;
                if (excType === "PermissionError" || status === 403
                        || status === 401) {
                    showPermissionError();
                } else {
                    showRetryableError();
                }
            },
        });
    }

    dlg.show();
    showLoading();
    load();
};

// Gắn handler 1 LẦN cho cả trang (delegated): renderer được gọi lại nhiều lần
// (đổi tham số, preview lại, mở nhiều dialog) mà ⛔ không nhân đôi handler.
if (!alumglass._bom_explain_bound) {
    alumglass._bom_explain_bound = true;
    // Bắt cả nút "?" lẫn link Mã vật tư (`.al-bom-code-link`) — cùng mở hộp
    // giải thích quy luật tra cứu mã của đúng dòng/kết quả đang hiển thị.
    $(document).on("click", ".al-bom-explain-btn, .al-bom-code-link", function (e) {
        e.preventDefault();
        e.stopPropagation();
        const $btn = $(this);
        const quotation_item = $btn.attr("data-quotation-item");
        const slug = $btn.attr("data-slug");
        if (!slug) return;
        // Kết quả ĐANG HIỂN THỊ (nếu có) — giải thích đúng cái người dùng thấy,
        // kể cả dòng MỚI chưa từng được ghi xuống DB.
        const key = $btn.attr("data-explain-key") || "";
        const payload = key ? (alumglass._explain_payloads || {})[key] : null;
        alumglass.explain_bom_line_dialog({
            quotation_item: quotation_item || "",
            parent: (payload && payload.parent) || "",
            result_json: (payload && payload.result_json) || "",
            slug: slug,
            item_code: $btn.attr("data-item-code") || "",
            label: $btn.attr("data-label") || "",
        });
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// F2/D2 — Lỗi & cảnh báo tính giá hiển thị cho NGƯỜI DÙNG
// ─────────────────────────────────────────────────────────────────────────
// Engine gom lỗi/cảnh báo vào `errors: {bom_items: {<khoá>: <câu>},
// cost_template: {<khoá>: <câu>}}`; server lưu kèm trong `al_bom_result` và
// `get_result_display` trả lại. Trước đây frontend KHÔNG đọc trường này ⇒
// cảnh báo "kính VƯỢT khổ tối đa" bị chôn, báo giá quá khổ vẫn ra giá bình
// thường. Ngoài ra `al_calc_error` có thể là stack trace (dữ liệu CŨ đã lưu
// trong DB) → ⛔ tuyệt đối không render thẳng ra màn hình người dùng.
// ═══════════════════════════════════════════════════════════════════════════

// Chuỗi có phải stack trace kỹ thuật? (Python traceback / JS stack)
alumglass.is_error_trace = function (s) {
    const t = String(s == null ? "" : s);
    if (!t) return false;
    if (/traceback \(most recent call last\)/i.test(t)) return true;
    if (/File ".*", line \d+/.test(t)) return true;
    if (/(^|\n)\s*at [\w$.<>]+ \(/.test(t)) return true;
    // Traceback bị cắt cụt phần đầu → nhận diện theo số dòng dấu hiệu
    const hits = t.split("\n").filter((l) => /^\s*(raise |File "|at )/.test(l)).length;
    return hits >= 2;
};

// Làm sạch 1 chuỗi lỗi (`al_calc_error` / `data.error`):
//   - câu tiếng Việt ngắn do server mới trả → dùng nguyên văn (cắt nếu quá dài)
//   - stack trace (bản cũ đã lưu trong DB) → thay bằng câu tiếng Việt ngắn;
//     trace GIỮ LẠI ở `trace` để nhét vào khối <details> ẩn + log console.
alumglass.sanitize_calc_error = function (error) {
    // `frappe.call` trả err dạng chuỗi HOẶC object (response lỗi) → rút câu
    // người-đọc-được, ⛔ không để lọt "[object Object]" ra màn hình.
    let raw = "";
    if (typeof error === "string") {
        raw = error.trim();
    } else if (error && typeof error === "object" && typeof error.message === "string") {
        raw = error.message.trim();
    } else if (error !== undefined && error !== null) {
        raw = String(error).trim();
    }
    if (!raw || raw === "[object Object]") return { message: "", trace: "" };
    if (alumglass.is_error_trace(raw)) {
        try { console.error("[AlumGlass] al_calc_error (stack trace):\n" + raw); } catch (e) { /* ignore */ }
        return {
            message: __("Tính giá thất bại. Vui lòng thử lại hoặc báo quản trị."),
            trace: raw,
        };
    }
    return { message: raw.length > 500 ? raw.slice(0, 500) + "…" : raw, trace: "" };
};

// Câu server trả về có phải câu NGƯỜI ĐỌC ĐƯỢC? (⛔ loại "KeyError: 'X'",
// "Formula 'TONG_VL' returned error (on_error=null → None)", tên hàm, mã trần)
alumglass.is_human_message = function (text) {
    const t = (text === undefined || text === null) ? "" : String(text).trim();
    if (!t) return false;
    if (alumglass.is_error_trace(t)) return false;
    // Dấu hiệu rác kỹ thuật (tên exception, giá trị null của engine)
    if (/error|exception|traceback|\bNone\b|\bnull\b/i.test(t)) return false;
    if (/^[A-Za-z0-9_.\-]+$/.test(t)) return false;      // 1 token: khoá/mã
    if (/_/.test(t) && !/\s/.test(t)) return false;       // snake_case
    // Câu tiếng Việt có dấu → chắc chắn đọc được
    if (/[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i.test(t)) return true;
    // Không dấu: chỉ nhận câu dài nhiều từ (VD câu tiếng Anh đơn giản)
    return t.length >= 20 && t.split(/\s+/).length >= 3;
};

// Dịch 1 khoá lỗi kỹ thuật → câu NGƯỜI ĐỌC ĐƯỢC (⛔ không bao giờ trả khoá thô).
// `group` = "bom_items" | "cost_template" — chỉ dùng cho câu chung khi không
// nhận dạng được (để user biết lỗi nằm ở vật tư hay ở khoản mục chi phí).
alumglass.calc_error_message = function (key, raw, group) {
    const k = String(key || "");
    const text = (raw === undefined || raw === null) ? "" : String(raw).trim();
    // Server trả câu tiếng Việt đọc được (VD cảnh báo vượt khổ kính kèm số đo
    // thực tế) → dùng nguyên văn; đây là trường hợp phổ biến.
    if (text && text !== k && alumglass.is_human_message(text)) {
        return text.length > 500 ? text.slice(0, 500) + "…" : text;
    }
    // Không có câu giải thích (hoặc câu là rác kỹ thuật) → dịch theo khoá đã biết.
    if (k.indexOf("__max_area_exceeded") !== -1) {
        return __("Diện tích kính '{0}' VƯỢT khổ tối đa của kính đang chọn — kiểm tra lại kích thước hoặc đổi cấu hình (chia khung / ghép kính) trước khi chốt báo giá.", [k.split("__")[0]]);
    }
    // Khoá lạ → câu chung, ⛔ KHÔNG phơi khoá kỹ thuật ra màn hình.
    return group === "cost_template"
        ? __("Một khoản mục chi phí không tính được (chi tiết đã ghi vào nhật ký hệ thống cho quản trị). Kiểm tra lại Công thức chi phí rồi tính giá lại.")
        : __("Một dòng vật tư trong BOM không tính được (chi tiết đã ghi vào nhật ký hệ thống cho quản trị). Kiểm tra lại tham số và cấu hình BOM rồi tính giá lại.");
};

// Cảnh báo (giá vẫn dùng được nhưng phải xác nhận lại) vs lỗi (không tin được).
alumglass.calc_error_severity = function (key, raw) {
    const k = String(key || "");
    const text = String(raw == null ? "" : raw);
    if (k.indexOf("__max_area_exceeded") !== -1) return "warning";
    if (/__warn/i.test(k) || /^\s*(cảnh báo|warning)/i.test(text)) return "warning";
    return "error";
};

// Chuẩn hoá `errors` → [{key, message, severity}] (đã dịch, đã làm sạch).
// Chịu được dữ liệu thiếu/bất thường (undefined, mảng, chuỗi) — không throw.
alumglass.collect_calc_errors = function (errors) {
    const out = [];
    if (!errors) return out;
    const push = (key, raw, group) => {
        out.push({
            key: String(key),
            message: alumglass.calc_error_message(key, raw, group),
            severity: alumglass.calc_error_severity(key, raw),
        });
    };
    const walk = (group, groupName) => {
        if (!group) return;
        if (Array.isArray(group)) {
            group.forEach((m, i) => push("item_" + i, m, groupName));
            return;
        }
        if (typeof group === "object") {
            Object.keys(group).forEach((k) => push(k, group[k], groupName));
            return;
        }
        push("", group, groupName);   // chuỗi trần (dữ liệu cũ / bất thường)
    };
    walk(errors.bom_items, "bom_items");
    walk(errors.cost_template, "cost_template");
    // Hình dạng khác (không có 2 nhóm con) → coi mỗi giá trị là 1 mục
    if (!out.length) {
        if (typeof errors === "string" || Array.isArray(errors)) {
            walk(errors, "");
        } else if (typeof errors === "object") {
            Object.keys(errors).forEach((k) => walk(errors[k], ""));
        }
    }
    return out;
};

// Banner lỗi/cảnh báo dán NGAY TRÊN bảng kết quả tính giá — người dùng vẫn
// thấy sau khi đã đóng popup (cảnh báo vượt khổ kính là rủi ro tiền thật).
alumglass.calc_errors_banner = function (errors) {
    const items = alumglass.collect_calc_errors(errors);
    if (!items.length) return "";
    const has_error = items.some((i) => i.severity === "error");
    const bg = has_error ? "#fef2f2" : "#fffbeb";
    const border = has_error ? "#fecaca" : "#fde68a";
    const color = has_error ? "#991b1b" : "#854d0e";
    const body = items.map((i) => `<li style="margin-bottom:3px;">${i.severity === "warning" ? "⚠️" : "⛔"} ${alumglass.esc(i.message)}</li>`).join("");
    return `<div style="margin:0 0 8px;padding:8px 10px;background:${bg};border:1px solid ${border};
        border-radius:6px;color:${color};font-size:12px;text-align:left;">
        <strong>${has_error
            ? __("Tính giá có lỗi — cần xử lý trước khi chốt báo giá")
            : __("Cảnh báo tính giá — cần xác nhận lại trước khi chốt báo giá")}</strong>
        <ul style="padding-left:18px;margin:6px 0 0;">${body}</ul>
    </div>`;
};

// Popup lỗi/cảnh báo (frappe.msgprint: cam = cảnh báo, đỏ = lỗi).
// `opts.dedupe_key`: chống popup lặp y hệt — auto-preview chạy lại sau MỖI lần
// đổi tham số, popup lặp sẽ che form; `opts.force` = user chủ động bấm tính.
alumglass.notify_calc_errors = function (errors, opts) {
    opts = opts || {};
    const items = alumglass.collect_calc_errors(errors);
    if (!items.length) return;
    const sig = items.map((i) => i.severity + ":" + i.message).join("§");
    if (opts.dedupe_key) {
        alumglass._calc_err_sig = alumglass._calc_err_sig || {};
        if (!opts.force && alumglass._calc_err_sig[opts.dedupe_key] === sig) return;
        alumglass._calc_err_sig[opts.dedupe_key] = sig;
    }
    const has_error = items.some((i) => i.severity === "error");
    const body = items.map((i) => `<li style="margin-bottom:4px;">${i.severity === "warning" ? "⚠️" : "⛔"} ${alumglass.esc(i.message)}</li>`).join("");
    frappe.msgprint({
        title: has_error
            ? __("Tính giá có lỗi — cần xử lý trước khi chốt báo giá")
            : __("Cảnh báo tính giá — cần xác nhận lại trước khi chốt báo giá"),
        message: `<ul style="padding-left:18px;margin:0;">${body}</ul>`,
        indicator: has_error ? "red" : "orange",
    });
};

// Chuyển raw al_bom_result → display model tối thiểu (không trace).
// Dùng làm FALLBACK khi get_result_display không trả được label (không có API/
// lỗi mạng) — renderer chung vẫn là nơi duy nhất render HTML.
//
// ⚠ Từ 2026-11-25d: `label` lấy NHÃN NGƯỜI ĐỌC (`line_label` → `item_name` →
// `item_code`), ⛔ KHÔNG lấy `slug` — trước đây cột Tên hiện slug
// (`kinh_tren`) ở đúng đường dòng báo giá MỚI. Các cờ trạng thái quy tắc
// (`item_selection_mode`, `rule_*_missing`, `rule_missing_reason`) PHẢI đi
// qua nguyên vẹn, nếu không renderer không biết dòng là Rule để nói
// "Chưa tra được mã" thay vì phơi slug.
alumglass.raw_to_display = function (raw) {
    raw = raw || {};
    const bucketLabels = (raw.bucket_labels && typeof raw.bucket_labels === "object")
        ? raw.bucket_labels : {};
    const bucketMeta = Array.isArray(raw.bucket_meta) ? raw.bucket_meta : [];
    // bucket_code → nhãn người đọc từ map máy chủ trả (`bucket_labels`); thiếu
    // nhãn ⇒ fallback mã (hành vi cũ). Dùng chung quy tắc resolve_bucket_label.
    const bucket_name_for = (code, fallback) => {
        const clean = String(code === undefined || code === null ? "" : code).trim();
        if (!clean) return "";
        return alumglass.resolve_bucket_label(clean, {
            labels: bucketLabels,
            meta: bucketMeta,
            bucket_name: fallback || "",
        });
    };
    const lines = (raw.lines || []).map(function (l) {
        return {
            slug: l.slug,
            label: l.line_label || l.item_name || l.item_code || "",
            // Tên người đọc khác (dòng BOM đặt tên / tên vật tư) — pass-through
            // để `alumglass.line_display_label` có nguồn dự phòng.
            line_label: l.line_label || "",
            item_name: l.item_name || "",
            line_name: l.line_name || "",
            item_code: l.item_code,
            // Trạng thái chọn mã theo quy tắc — giữ nguyên giá trị server trả.
            item_selection_mode: l.item_selection_mode || "",
            rule_source_missing: l.rule_source_missing,
            rule_input_missing: l.rule_input_missing,
            rule_missing_reason: l.rule_missing_reason || "",
            width: l.width, height: l.height, qty: l.qty, unit_qty: l.unit_qty,
            total_qty: l.total_qty, unit_price: l.unit_price, line_total: l.line_total,
            cost_bucket: l.cost_bucket,
            bucket_name: bucket_name_for(l.cost_bucket, l.bucket_name),
            // Độ dày (nhiều tên field theo lịch sử) + cờ kính/dữ liệu kính —
            // nhánh fallback/dòng mới phải có Dày + cờ kính như đường display.
            total_thick_mm: l.total_thick_mm, glass_thick: l.glass_thick,
            thickness: l.thickness, thick: l.thick, depth: l.depth,
            is_glass_row: l.is_glass_row,
            is_representative_glass: l.is_representative_glass,
            glass_master: l.glass_master, glass_master_name: l.glass_master_name,
            is_aluminum: l.is_aluminum,
            // V6 P7 (Phase 3): pass-through Trọng lượng/Khối lượng/ĐVT + trace line
            weight_per_unit: l.weight_per_unit, unit: l.unit, has_weight: l.has_weight,
            trace: l.trace,
            // Q2: pass-through màu sắc/nơi cấp vật tư/vị trí lắp đặt/góc cắt/ghi chú
            color: l.color, supplier_location: l.supplier_location,
            install_position: l.install_position, cut_angle: l.cut_angle, note: l.note,
            // Căn cứ chọn mã / căn cứ giá — nhánh fallback cũng phải giữ để khối
            // "Căn cứ" và nút "Vì sao ra số này?" không trống khi API display lỗi.
            rule_trace: l.rule_trace,
            qty_rule_trace: l.qty_rule_trace,
            price_trace: l.price_trace,
        };
    });
    const buckets = Object.entries(raw.buckets || {}).map(function (kv) {
        return {
            bucket_code: kv[0],
            bucket_name: bucket_name_for(kv[0], ""),
            value: kv[1],
        };
    });
    const ct = Object.entries(raw.cost_template || {}).map(function (kv) {
        const code = kv[0];
        return {
            line_code: code, line_label: code, calc_formula: "", value: kv[1],
            is_subtotal: code.indexOf("TONG_") === 0 || code.indexOf("GIA_") === 0
                || code === "PROFIT" || code.indexOf("VAT") === 0,
            bucket_code: "", bucket_name: "", trace: "",
            unit: (raw.cost_template_units || {})[code] || "",
        };
    });
    const ct_map = raw.cost_template || {};
    const totals = alumglass.quotation.extract_preview_totals
        ? alumglass.quotation.extract_preview_totals(raw)
        : {};
    let area_m2 = null;
    {
        let sum = 0;
        let any = false;
        (raw.lines || []).forEach(function (ln) {
            const unit = String((ln && ln.unit) || "").trim().toLowerCase();
            if (unit !== "m2" && unit !== "m²") return;
            const qty = Number(ln && ln.total_qty);
            if (!isFinite(qty)) return;
            sum += qty;
            any = true;
        });
        if (any) area_m2 = Math.round(sum * 100) / 100;
    }
    const hasNumber = (v) => v !== undefined && v !== null && String(v).trim() !== ""
        && isFinite(Number(v));
    const has_cost = hasNumber(raw.tong_chi_phi) || hasNumber(ct_map.TONG_CHI_PHI)
        || hasNumber(ct_map.GIA_THANH) || hasNumber(ct_map.TOTAL_COST);
    const has_profit = hasNumber(raw.loi_nhuan) || hasNumber(ct_map.LOI_NHUAN)
        || hasNumber(ct_map.PROFIT);
    return {
        summary: {
            gia_vat: raw.gia_vat || 0,
            gia_ban: totals.has_prices ? totals.gia_ban : (ct_map.GIA_BAN || 0),
            cost_total: has_cost && totals.cost_total !== undefined ? totals.cost_total : null,
            profit: has_profit && totals.profit !== undefined ? totals.profit : null,
            weight_kg: lines.length && totals.weight_kg !== undefined ? totals.weight_kg : null,
            area_m2: area_m2,
            line_count: lines.length,
            calculated: !!(lines.length || ct.length),
        },
        lines: lines,
        buckets: buckets,
        cost_template: ct,
        // Metadata nhóm chi phí máy chủ kèm kết quả (nhãn người đọc + cờ
        // nhôm/kính) — renderer dùng cho đầu nhóm + cột kích thước/Dày.
        bucket_labels: bucketLabels,
        bucket_meta: bucketMeta,
        // Độ dày nhôm dự phòng server tính từ bộ biến BOM (BOMDialog/Preview
        // toàn bộ/đường raw) — renderer dùng khi dòng thiếu độ dày.
        thickness_fallback: raw.thickness_fallback,
    };
};

// ═══════════════════════════════════════════════════════════════════════════
// LỊCH SỬ (vì sao từng có `_sync_row_to_db`): `frappe.model.set_value()` chỉ
// cập nhật doc TRÊN TRÌNH DUYỆT; server cũ đọc `al_bom_vars` bằng
// `frappe.get_doc("Quotation Item", name)` nên phải ghi DB trước mỗi lượt
// tính. Cách đó làm mỗi lần gõ phím (auto-preview 700 ms) save cả Quotation.
//
// TỪ PHASE 1 (Owner chốt 2026-11-21): `alumglass.api.preview_bom(params)` nhận
// THAM SỐ trong request, engine dựng dòng từ params ⇒ ⛔ không cần ghi DB, và
// ⛔ tuyệt đối không được ghi DB ở đường preview. Hai helper dưới đây để lại
// (deprecated) cho lời gọi bên ngoài app; ⛔ đừng thêm caller mới.
// ─────────────────────────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════
// ⛔ DEPRECATED (phase 1 "Preview không ghi DB", Owner chốt 2026-11-21):
// mọi đường PREVIEW đã chuyển sang `alumglass.api.preview_bom(params)` —
// engine nhận tham số từ `params`, ⛔ không đọc `al_bom_vars` từ DB nữa.
// Hai hàm dưới đây KHÔNG còn caller trong app; giữ lại tạm để script/MCP
// bên ngoài (nếu có) không vỡ, sẽ xoá ở phase 3. ⛔ Đừng thêm caller mới.
// ─────────────────────────────────────────────────────────────────────────
// `_persist_row`: ghi các field chỉ định xuống DB cho 1 dòng Quotation Item.
// ⛔ DEPRECATED — không dùng trong luồng chạy; xoá ở phase 3.
//   - Dòng đã tồn tại trong DB (tên không phải "new-..."): ghi thẳng bằng
//     `frappe.client.set_value`. LƯU Ý: với doctype child table, API này của
//     Frappe load CẢ chứng từ cha rồi `doc.save()` → `modified` của cha trong
//     DB bị tăng nhưng form đang mở trên trình duyệt không hề được cập nhật.
//     Vì vậy sau khi ghi phải đồng bộ lại `frm.doc.modified` — nếu không lần
//     "Save" chứng từ sau đó báo TimestampMismatchError ("has been modified
//     after you have opened it"). Xem fix chi tiết trong branch bên dưới.
//   - Dòng MỚI thêm, chưa từng lưu (__islocal, tên dạng "new-quotation-item-N"):
//     Frappe chỉ cấp `name` thật cho child row SAU KHI cha được lưu → bắt
//     buộc phải `frm.save()` toàn bộ chứng từ (save sẽ refresh doc → sentinel
//     `modified` tự khớp), rồi tìm lại dòng theo idx.
// Trả về Promise<{name, doc_saved}>:
//   name      = tên THẬT của dòng sau khi đã đảm bảo tồn tại trong DB
//   doc_saved = true khi cả chứng từ Quotation đã được LƯU THẬT (dòng mới
//               buộc phải `frm.save()`) — nơi gọi dùng cờ này để ⛔ không báo
//               "bấm Lưu" khi báo giá đã lưu rồi.
alumglass.quotation._persist_row = function (frm, cdt, cdn, fields) {
    fields = fields || {};
    const is_local = !cdn || cdn.indexOf("new-") === 0
        || (frappe.get_doc(cdt, cdn) || {}).__islocal;

    if (!is_local) {
        return new Promise((resolve, reject) => {
            frappe.call({
                method: "frappe.client.set_value",
                args: { doctype: cdt, name: cdn, fieldname: fields },
                callback: (r) => {
                    // ── Fix TimestampMismatchError ──────────────────────────
                    // `frappe.client.set_value` với doctype child table thực chất
                    // load + save CẢ chứng từ cha (get_doc(parent).save()) → cột
                    // `modified` của cha trong DB đã tăng lên giá trị mới, nhưng
                    // `frm.doc` trên trình duyệt vẫn giữ `modified` cũ (từ lúc mở
                    // form). Khi user bấm "Save" Quotation, server so sánh
                    // modified nhận từ client với modified trong DB → lệch nhau →
                    // ném TimestampMismatchError.
                    // → Cập nhật `frm.doc.modified` về giá trị server vừa trả
                    // (chỉ tăng, không tụt — tránh 2 request đồng thời trả về
                    // theo thứ tự ngược). Response `r.message` chính là doc cha
                    // (as_dict) nên `modified`/`modified_by` lấy từ đó là khớp DB.
                    const res = (r && r.message) || {};
                    if (frm && frm.doc && res.modified
                        && (!frm.doc.modified || String(res.modified) > String(frm.doc.modified))) {
                        frm.doc.modified = res.modified;
                        if (res.modified_by) frm.doc.modified_by = res.modified_by;
                    }
                    resolve({ name: cdn, doc_saved: false });
                },
                error: (err) => reject(err),
            });
        });
    }

    // Dòng mới — chưa có trong DB → phải lưu cả chứng từ Quotation trước.
    const localRow = frappe.get_doc(cdt, cdn) || {};
    const idx = localRow.idx;
    return frm.save().then(() => {
        const rows = (frm.doc && frm.doc.items) || [];
        let row = rows.find(r => r.name === cdn);
        if (!row && idx) row = rows.find(r => r.idx === idx);
        return { name: row ? row.name : cdn, doc_saved: true };
    });
};

// `_sync_row_to_db`: đọc trạng thái HIỆN TẠI của dòng trong bộ nhớ trình
// duyệt (đã được `frappe.model.set_value` cập nhật trước đó, ví dụ trong
// `_save()`) rồi ghi các field then chốt cho việc tính giá xuống DB.
// Trả về Promise<{name, doc_saved}> như `_persist_row` — nơi gọi chỉ cần tên
// dòng thì đọc `.name` (xem `_run_preview`, `_calc_all_items`).
// ⛔ DEPRECATED — xem khối comment ngay trên `_persist_row`.
// ⛔ DEPRECATED — không dùng trong luồng chạy; xoá ở phase 3.
alumglass.quotation._sync_row_to_db = function (frm, cdt, cdn) {
    const row = frappe.get_doc(cdt, cdn) || {};
    const fields = {
        al_bom: row.al_bom || "",
        al_bom_version: row.al_bom_version || "",
        al_bom_vars: row.al_bom_vars || "{}",
        item_code: row.item_code || "",
        item_name: row.item_name || "",
    };
    return alumglass.quotation._persist_row(frm, cdt, cdn, fields);
};

// ═══════════════════════════════════════════════════════════════════════════
// Ghi KẾT QUẢ tính giá xuống dòng Quotation Item — MỘT bản dùng chung
// ─────────────────────────────────────────────────────────────────────────
// Máy chủ ghi kết quả THẲNG vào DB ở `BomOrchestrator.b7_save_results`
// (`al_gia_vat`, `al_gia_ban`, `al_bom_result`, `rate`) nhưng client phải ghi
// LẠI đúng bộ đó vào dòng trong `frm.doc.items` — nếu không, lần Lưu báo giá
// gửi nguyên doc và dòng mang giá trị CŨ/rỗng GHI ĐÈ kết quả vừa tính.
//
// Trước đây dialog (`ItemParamDialog._write_result_to_row`) và đường "Tính
// giá" hàng loạt (`_calc_all_items`) mỗi bên có một bản ghi riêng: bulk còn
// đoán giá từ `cost_template` và KHÔNG ghi `al_bom_result`/trạng thái xuống
// dòng ⇒ cùng lớp lỗi trên vẫn còn. Nay cả hai đi qua `_apply_result_to_row`.
//
// Hàm này ⛔ KHÔNG gọi `frappe.db.*`, ⛔ KHÔNG `frm.save()` — DB chỉ ghi khi
// người dùng bấm Lưu báo giá.
// ═══════════════════════════════════════════════════════════════════════════

// Nhớ các OBJECT dòng đã nhận kết quả PREVIEW trong phiên này — client-only,
// ⛔ không ghi field nào xuống DB. Cần để MỞ LẠI dialog vẫn biết "kết quả này
// chưa lưu" (nếu chỉ để cờ trên dialog instance thì đóng/mở là mất). Lưu bằng
// WeakSet để ⛔ giữ object sống và tự nhả khi dòng bị thay.
alumglass.quotation._previewed_rows = new WeakSet();

// Dấu vân tay của lượt preview này: dòng đã nhận kết quả chưa lưu?
//
// So sánh NỘI DUNG chứ ⛔ chỉ tin dấu WeakSet: `frappe.model.sync` cập nhật
// TẠI CHỖ nên object dòng giữ nguyên identity sau khi Lưu báo giá ⇒ chỉ dựa
// vào WeakSet thì banner "giá vừa tính chưa được lưu" nằm mãi trên báo giá
// vừa lưu (UX1 bắt 2026-11-21). Mỗi lượt preview ghi kèm
// `row.__al_preview_json` (KHÔNG enumerable ⇒ ⛔ lọt vào payload Lưu);
// dòng bị thay `al_bom_result` (Lưu xong / nạp lại) thì dấu hết nghĩa.
alumglass.quotation._is_preview_unsaved = function (row) {
    if (!row) return false;
    const set = alumglass.quotation._previewed_rows;
    if (!set) return false;
    try {
        if (!set.has(row)) return false;
    } catch (e) {
        return false;
    }
    // Object cũ chưa gắn `__al_preview_json` ⇒ chỉ còn dấu WeakSet để dựa vào.
    if (row.__al_preview_json === undefined) return true;
    const norm = (v) => (v === undefined || v === null ? "" : String(v));
    return norm(row.al_bom_result) === norm(row.__al_preview_json);
};

// Xoá MỌI dấu "chưa lưu" — gọi khi báo giá đã LƯU xong (`after_save`).
// Phải xoá cả `__al_preview_json` trên từng dòng: đổi mỗi WeakSet là chưa đủ
// nếu dấu nội dung còn nằm trên object.
alumglass.quotation._clear_preview_marks = function (frm) {
    alumglass.quotation._previewed_rows = new WeakSet();
    const rows = (frm && frm.doc && frm.doc.items) || [];
    rows.forEach((row) => {
        if (!row) return;
        try { delete row.__al_preview_json; } catch (e) { /* bỏ qua */ }
    });
};

// ── Dấu "kết quả trên dòng KHÔNG còn khớp tham số hiện tại" ───────────────
// Người dùng đổi BOM / BOM Version / biến / cấu hình ⇒ `al_bom_result` đang
// nằm trên dòng là kết quả của bộ tham số CŨ, còn `al_calc_status` vẫn
// "Success" ⇒ mở lại dialog là thấy số CŨ (lỗi Owner 2026-11-23).
// Cờ `__al_result_stale` client-only, KHÔNG enumerable (cùng kiểu
// `__al_preview_json` — ⛔ lọt vào payload Lưu báo giá).
// ⛔ TUYỆT ĐỐI không xoá `al_bom_result` khi đánh dấu: kết quả cũ còn cần để
// so sánh sau khi tính lại xong và để ⛔ đánh rơi dữ liệu người dùng đã có.
alumglass.quotation._mark_row_result_stale = function (row) {
    if (!row) return false;
    try {
        Object.defineProperty(row, "__al_result_stale", {
            value: true,
            configurable: true,
            writable: true,
            enumerable: false,
        });
        return true;
    } catch (e) {
        return false;
    }
};

alumglass.quotation._clear_row_result_stale = function (row) {
    if (!row) return;
    try { delete row.__al_result_stale; } catch (e) { /* bỏ qua */ }
};

alumglass.quotation._is_row_result_stale = function (row) {
    return !!(row && row.__al_result_stale);
};

// Báo giá còn dòng nào mang kết quả preview CHƯA lưu? (dùng cho cảnh báo in)
alumglass.quotation._has_unsaved_preview = function (frm) {
    const rows = (frm && frm.doc && frm.doc.items) || [];
    return rows.some((row) => alumglass.quotation._is_preview_unsaved(row));
};

// Dòng CHƯA LƯU? Frappe ⛔ có property `is_new` trên dòng con (chỉ có HÀM
// `frm.is_new()`); dòng mới nhận diện bằng tên `new-…` + cờ `__islocal`.
// ⛔ dùng `row.is_new` một mình: luôn undefined ⇒ lọc "dòng mới" thành no-op.
alumglass.quotation._row_is_new = function (row) {
    if (!row) return true;
    const name = String(row.name || "");
    return !name || name.indexOf("new-") === 0 || !!row.__islocal || !!row.is_new;
};

// Dò dòng Quotation Item trong `frm.doc.items`: theo `name`, không thấy thì
// theo `idx` của object gợi ý (dòng mới chưa có `name` thật).
alumglass.quotation._find_row_in_form = function (frm, cdt, cdn, hint) {
    const rows = (frm && frm.doc && frm.doc.items) || [];
    let row = cdn ? rows.find((r) => r && r.name === cdn) : null;
    if (!row && hint && hint.idx) row = rows.find((r) => r && r.idx === hint.idx);
    return row || null;
};

// Ghi 1 field vào DANH SÁCH object đích (đã dedupe theo identity).
// Bản trong `locals` đi qua `frappe.model.set_value` (API chuẩn: bắn sự kiện
// change, đánh dấu `__unsaved`); các object khác gán thẳng. Bỏ qua object
// đang ĐÃ mang đúng giá trị. Trả true nếu có object được ghi.
alumglass.quotation._write_field_to_targets = function (cdt, cdn, targets, fieldname, value, localsDoc) {
    const norm = (v) => String(v === undefined || v === null ? "" : v);
    const desired = norm(value);
    const canSetValue = !!(frappe.model && typeof frappe.model.set_value === "function");
    let wrote = false;
    targets.forEach((target) => {
        if (!target || norm(target[fieldname]) === desired) return;
        if (target === localsDoc && canSetValue) {
            frappe.model.set_value(cdt, cdn, fieldname, value);
        } else {
            target[fieldname] = value;
        }
        wrote = true;
    });
    return wrote;
};

// F3/F3b — nhận diện lỗi lựa chọn phụ kiện dùng CHUNG cho mọi đường ghi
// kết quả (dialog sync/async, bulk sync/async) và guard nút Áp dụng.
// Trả null nếu không có lỗi `phu_kien_*`; ngược lại:
//   { missingText, messages, configError }
// `missingText` chỉ có khi lỗi thuộc `phu_kien_thieu_lua_chon` (cần chọn ở
// mục «Tham số phụ kiện»); các lỗi cấu hình bộ (`thieu_cot`, `khong_ton_tai`,
// `khong_phai_select`...) đi nhánh cấu hình lỗi.
alumglass.quotation._accessory_selection_issue = function (result) {
    const errors = result && result.errors && result.errors.bom_items;
    if (!errors) return null;
    const entries = Array.isArray(errors)
        ? errors.map((value, index) => ["item_" + index, value])
        : (typeof errors === "object"
            ? Object.keys(errors).map((key) => [key, errors[key]])
            : []);
    let hasAccessoryError = false;
    let missingText = "";
    const messages = [];
    entries.forEach(([key, raw]) => {
        const k = String(key);
        if (k.indexOf("phu_kien_") !== 0) return;
        hasAccessoryError = true;
        const text = String(raw == null ? "" : raw).trim();
        if (text) messages.push(text);
        if (missingText) return;
        if (k.indexOf("phu_kien_thieu_lua_chon") === 0) {
            const match = text.match(/cần chọn\s+(.+?)\s+ở mục «Tham số phụ kiện»/);
            if (match && match[1]) missingText = match[1].trim();
        }
    });
    if (!hasAccessoryError) return null;
    return {
        missingText: missingText,
        messages: messages,
        configError: !missingText,
    };
};

// Câu lỗi "còn thiếu lựa chọn phụ kiện ở mục «Tham số phụ kiện»" — dùng cho
// cả `al_calc_error` đã lưu trên dòng lẫn message trong `errors.bom_items`.
// Nhận diện theo nội dung để chịu được dữ liệu cũ/chuỗi đã dịch.
alumglass.quotation.is_accessory_missing_selection_message = function (text) {
    const t = String(text == null ? "" : text).trim();
    if (!t) return false;
    return /ở mục «Tham số phụ kiện»\s+trước khi tính giá/i.test(t)
        || /cần chọn\s+.+?\s+ở mục\s*«?\s*Tham số phụ kiện/i.test(t)
        || /bộ phụ kiện đang thiếu lựa chọn/i.test(t);
};

alumglass.quotation._is_accessory_missing_selection_key = function (key) {
    return String(key || "").indexOf("phu_kien_thieu_lua_chon") === 0;
};

// Tách nhóm lỗi THIẾU LỰA CHỌN phụ kiện khỏi cục `errors` để mở lại dialog
// không dội cảnh báo đỏ (người dùng mới chỉ chưa chọn ở mục «Tham số phụ
// kiện» — không phải bộ phụ kiện cấu hình lỗi). Giữ nguyên mọi lỗi khác,
// kể cả lỗi cấu hình bộ phụ kiện (`thieu_cot`, `khong_ton_tai`, ...).
// Trả { errors, removed, missingText } — `missingText` là phần tên ô đã nêu
// trong câu lỗi gốc (VD «Loại khóa» (và «Loại bản lề»)).
alumglass.quotation.split_accessory_missing_selection_errors = function (errors) {
    if (!errors) return { errors: errors, removed: false, missingText: "" };
    let removed = false;
    let missingText = "";
    const noteMissingText = (raw) => {
        if (missingText) return;
        const text = String(raw == null ? "" : raw);
        const match = text.match(/cần chọn\s+(.+?)\s+ở mục «Tham số phụ kiện»/);
        if (match && match[1]) missingText = match[1].trim();
    };
    const isMissingMessage = (raw) => {
        const text = String(raw == null ? "" : raw);
        if (!alumglass.quotation.is_accessory_missing_selection_message(text)) return false;
        removed = true;
        noteMissingText(text);
        return true;
    };
    const filterGroup = (group) => {
        if (!group) return group;
        if (Array.isArray(group)) {
            const kept = group.filter((raw) => !isMissingMessage(raw));
            return removed ? kept : group;
        }
        if (typeof group !== "object") return group;
        const kept = {};
        Object.keys(group).forEach((key) => {
            if (alumglass.quotation._is_accessory_missing_selection_key(key)) {
                removed = true;
                noteMissingText(group[key]);
                return;
            }
            kept[key] = group[key];
        });
        return kept;
    };
    let out = errors;
    if (Array.isArray(errors)) {
        out = errors.filter((raw) => !isMissingMessage(raw));
    } else if (typeof errors === "string") {
        out = isMissingMessage(errors) ? "" : errors;
    } else if (typeof errors === "object") {
        out = Object.assign({}, errors);
        if (errors.bom_items !== undefined) {
            out.bom_items = filterGroup(errors.bom_items);
        } else {
            Object.keys(out).forEach((key) => {
                if (alumglass.quotation._is_accessory_missing_selection_key(key)) {
                    removed = true;
                    noteMissingText(out[key]);
                    delete out[key];
                }
            });
        }
    }
    if (!removed) return { errors: errors, removed: false, missingText: "" };
    return { errors: out, removed: true, missingText: missingText };
};

// ── Nhận diện lỗi/cảnh báo do THIẾU DỮ LIỆU NGƯỜI DÙNG CHƯA NHẬP ──────
// Yêu cầu Owner 2026-12-21: dialog chỉ cảnh báo thiếu biến / chưa chọn kính /
// mã kính sai / thiếu lựa chọn phụ kiện SAU KHI người dùng bấm nút tính
// toán/áp dụng. Trước đó các cảnh báo này phải ẩn (trạng thái trung tính) để
// không dội cảnh báo lúc mở dialog hay auto-preview nền.
// ⛔ KHÔNG gộp lỗi cấu hình (phu_kien_nhom_khong_ton_tai, vượt khổ kính, lỗi
// hệ thống/API…) vào đây — những lỗi đó vẫn báo ngay.
alumglass.quotation.is_missing_data_error_key = function (key) {
    const k = String(key === undefined || key === null ? "" : key);
    return /^(chua_chon_kinh|kinh_khong_hop_le|phu_kien_thieu_lua_chon|bien_chua_co_o_buoc|bien_he_chua_co_nguon)(:|$)/.test(k);
};

alumglass.quotation.is_missing_data_error_text = function (text) {
    const t = String(text === undefined || text === null ? "" : text).trim();
    if (!t) return false;
    if (alumglass.quotation.is_accessory_missing_selection_message(t)) return true;
    return /^Chưa chọn kính thực tế cho vị trí/i.test(t)
        || /mã kính.*(không|chưa) có trong danh mục kính chuẩn/i.test(t)
        || /Không tìm thấy mã kính .* trong danh mục kính chuẩn/i.test(t)
        || /^Chưa có giá trị cho biến /i.test(t)
        || /^Công thức đang dùng tên /i.test(t)
        || /^Thiếu giá trị cho biến /i.test(t)
        || /chưa chọn kính thực tế/i.test(t);
};

alumglass.quotation.is_missing_data_error = function (key, raw) {
    return alumglass.quotation.is_missing_data_error_key(key)
        || alumglass.quotation.is_missing_data_error_text(raw);
};

// Tách các lỗi thiếu dữ liệu khỏi cục `errors` (giữ nguyên lỗi cấu hình/hệ
// thống). Trả `{ errors, removed }` — `errors` là cục đã lọc (null/"" nếu hết).
alumglass.quotation.split_missing_data_errors = function (errors) {
    if (!errors) return { errors: errors, removed: false };
    let removed = false;
    const isMissing = (key, raw) => alumglass.quotation.is_missing_data_error(key, raw);
    const filterGroup = (group) => {
        if (!group) return group;
        if (Array.isArray(group)) {
            let changed = false;
            const kept = group.filter((raw) => {
                if (isMissing("", raw)) { removed = true; changed = true; return false; }
                return true;
            });
            return changed ? kept : group;
        }
        if (typeof group !== "object") {
            if (isMissing("", group)) { removed = true; return ""; }
            return group;
        }
        let changed = false;
        const kept = {};
        Object.keys(group).forEach((key) => {
            const raw = group[key];
            if (isMissing(key, raw)) { removed = true; changed = true; return; }
            kept[key] = raw;
        });
        return changed ? kept : group;
    };
    let out = errors;
    if (Array.isArray(errors)) {
        out = filterGroup(errors);
    } else if (typeof errors === "string") {
        if (isMissing("", errors)) { removed = true; out = ""; }
    } else if (typeof errors === "object") {
        let changed = false;
        const built = {};
        Object.keys(errors).forEach((key) => {
            const val = errors[key];
            if (key === "bom_items" || key === "cost_template") {
                const kept = filterGroup(val);
                if (kept !== val) changed = true;
                built[key] = kept;
            } else if (isMissing(key, val)) {
                removed = true; changed = true;
            } else {
                built[key] = val;
            }
        });
        out = changed ? built : errors;
    }
    if (!removed) return { errors: errors, removed: false };
    return { errors: out, removed: true };
};

// Danh sách câu người-đọc-được của các lỗi thiếu dữ liệu trong `errors`.
// Dùng cho guard áp dụng / thông báo cho người dùng biết cần nhập gì.
alumglass.quotation.missing_data_errors = function (errors) {
    const out = [];
    if (!errors) return out;
    const push = (key, raw, group) => {
        if (!alumglass.quotation.is_missing_data_error(key, raw)) return;
        out.push({
            key: String(key === undefined || key === null ? "" : key),
            message: alumglass.calc_error_message(key, raw, group),
        });
    };
    const walkGroup = (group, groupName) => {
        if (!group) return;
        if (Array.isArray(group)) {
            group.forEach((raw, i) => push("item_" + i, raw, groupName));
            return;
        }
        if (typeof group === "object") {
            Object.keys(group).forEach((key) => push(key, group[key], groupName));
            return;
        }
        push("", group, groupName);
    };
    if (typeof errors === "object" && !Array.isArray(errors)
        && (errors.bom_items !== undefined || errors.cost_template !== undefined)) {
        walkGroup(errors.bom_items, "bom_items");
        walkGroup(errors.cost_template, "cost_template");
    } else {
        walkGroup(errors, "");
    }
    return out;
};

// Cục kết quả có lỗi CẤU HÌNH bộ phụ kiện khác (không phải thiếu lựa chọn)?
alumglass.quotation.result_has_accessory_config_error = function (result) {
    const errors = result && result.errors && result.errors.bom_items;
    if (!errors || typeof errors !== "object" || Array.isArray(errors)) return false;
    return Object.keys(errors).some((key) => {
        const k = String(key || "");
        return k.indexOf("phu_kien_") === 0
            && !alumglass.quotation._is_accessory_missing_selection_key(k);
    });
};

// Cục kết quả có lỗi THIẾU LỰA CHỌN phụ kiện (theo khoá hoặc theo câu)?
alumglass.quotation.result_has_accessory_missing_selection = function (result) {
    const errors = result && result.errors && result.errors.bom_items;
    if (!errors) return false;
    if (Array.isArray(errors)) {
        return errors.some((raw) => alumglass.quotation
            .is_accessory_missing_selection_message(raw));
    }
    if (typeof errors !== "object") return false;
    return Object.keys(errors).some((key) => alumglass.quotation
        ._is_accessory_missing_selection_key(key)
        || alumglass.quotation.is_accessory_missing_selection_message(errors[key]));
};

// Rút tên ô cần chọn từ câu lỗi engine (VD: «Loại khóa» (và «Loại bản lề»)).
alumglass.quotation.accessory_missing_text_from_error = function (error) {
    const match = String(error == null ? "" : error)
        .match(/cần chọn\s+(.+?)\s+ở mục «Tham số phụ kiện»/);
    return match && match[1] ? match[1].trim() : "";
};

// Lời nhắc TRUNG TÍNH (xám nhạt, ⛔ đỏ, ⛔ icon ⛔) dùng chung cho dialog
// Tham số BOM và dialog Kết quả tính giá khi còn thiếu lựa chọn phụ kiện.
alumglass.quotation.accessory_missing_hint_html = function (namesText) {
    const text = namesText
        ? __("Chọn {0} ở mục «Tham số phụ kiện» để tính giá.", [namesText])
        : __("Chọn các lựa chọn phụ kiện ở mục «Tham số phụ kiện» để tính giá.");
    return `<div class="al-zone-hint al-missing-accessory-hint" style="padding:12px;text-align:center;color:#64748b;background:#f8fafc;border:1px dashed #d1d5db;border-radius:6px;">
        <span style="font-size:13px;">${alumglass.esc(text)}</span>
    </div>`;
};

alumglass.quotation._accessory_selection_block_message = function (result) {
    const issue = alumglass.quotation._accessory_selection_issue(result);
    if (!issue) return "";
    if (issue.missingText) {
        return __("Chưa áp dụng được — bộ phụ kiện đang thiếu lựa chọn. Mở mục «Tham số phụ kiện», chọn {0} rồi tính lại.", [issue.missingText]);
    }
    return __("Chưa áp dụng được — bộ phụ kiện đang cấu hình lỗi. Mở bộ phụ kiện sửa dòng được báo (hoặc chọn lại biến) rồi tính lại.");
};

alumglass.quotation._accessory_selection_row_error = function (result) {
    const issue = alumglass.quotation._accessory_selection_issue(result);
    if (!issue) return "";
    if (issue.messages.length) return issue.messages[0];
    return alumglass.quotation._accessory_selection_block_message(result) || "";
};

// Áp một kết quả tính giá (hoặc CHỈ trạng thái) xuống dòng Quotation Item.
//
//   frm, cdt, cdn : báo giá đang mở + dòng đích
//   result        : response máy chủ của lượt tính vừa xong (buckets /
//                   cost_template / lines / gia_ban / gia_vat). `null` ⇒ CHỈ
//                   ghi trạng thái/lỗi/job, ⛔ không xoá kết quả cũ, ⛔ không ghi giá.
//   opts          : { status = "Success", error = "", job_id = "",
//                     row = dòng Quotation Item trong frm.doc.items (tuỳ chọn),
//                     child_doc = object dòng của dialog (tuỳ chọn) }
//                   `row`/`child_doc` giúp ghi đúng cả khi dòng chưa có `name`.
//
// Trả true nếu có ghi kết quả, false nếu chỉ ghi trạng thái.
alumglass.quotation._apply_result_to_row = function (frm, cdt, cdn, result, opts) {
    opts = opts || {};
    const hint = opts.row || opts.child_doc || null;
    cdt = cdt || (hint && hint.doctype) || "Quotation Item";
    cdn = cdn || (hint && hint.name) || "";
    const status = opts.status || "Success";
    const job_id = opts.job_id === undefined ? "" : opts.job_id;
    const error = opts.error === undefined ? "" : opts.error;
    // Kết quả còn lỗi lựa chọn phụ kiện ⇒ ⛔ ghi giá/rate thành Success; chuyển
    // trạng thái dòng sang Failed kèm câu lỗi để người dùng thấy khi mở lại.
    const accessoryIssue = result
        ? alumglass.quotation._accessory_selection_issue(result) : null;
    const accessoryBlocked = !!(accessoryIssue && status === "Success");
    const effectiveStatus = accessoryBlocked ? "Failed" : status;
    const effectiveError = accessoryBlocked
        ? alumglass.quotation._accessory_selection_row_error(result)
        : error;

    // Ba nơi có thể là BA OBJECT KHÁC NHAU và cả ba đều phải nhận giá trị:
    //   · bản trong `locals` — `frappe.get_doc(cdt, cdn)` (nguồn dialog mở lại),
    //   · dòng trong `frm.doc.items` — nguồn lưới + lần Lưu báo giá sau,
    //   · object dòng của dialog (`opts.child_doc`) — trạng thái nội bộ dialog.
    // Ghi vào CẢ BA + dedupe (trùng object ⛔ không ghi lặp).
    const targets = [];
    const add = (obj) => { if (obj && targets.indexOf(obj) < 0) targets.push(obj); };
    let localsDoc = null;
    if (cdn && typeof frappe.get_doc === "function") {
        try { localsDoc = frappe.get_doc(cdt, cdn) || null; } catch (e) { localsDoc = null; }
    }
    add(localsDoc);
    add(opts.row || null);
    add(alumglass.quotation._find_row_in_form(frm, cdt, cdn, hint));
    add(opts.child_doc || null);

    const write = (fieldname, value) => alumglass.quotation._write_field_to_targets(
        cdt, cdn, targets, fieldname, value, localsDoc);

    if (!result) {
        write("al_calc_status", status);
        write("al_calc_error", status === "Success" ? "" : error);
        write("al_calc_job_id", job_id);
        return false;
    }

    // `al_gia_ban` = giá TRƯỚC VAT, `al_gia_vat` = giá CÓ VAT.
    // Ưu tiên giá MÁY CHỦ đã tính (`_resolve_pre_vat_price` /
    // `_resolve_final_price` — `b7_save_results` lưu cùng khoá `gia_ban` /
    // `gia_vat` trong response), rồi mới rơi về dòng GIA_BAN / GIA_VAT của
    // cost template (response bản cũ chưa có 2 khoá trên). ⛔ KHÔNG tự bịa
    // `GIA_BAN * (1 + thuế)`: thuế suất có thể không nằm trong response.
    // ⛔ KHÔNG dùng `GIA_VAT || 0`: 0 là giá THẬT (miễn phí/hàng tặng) và `||`
    // biến 0 thành falsy ⇒ ghi đè bằng số khác hoặc mất giá.
    const blank = (v) => v === undefined || v === null || String(v).trim() === "";
    const num = (v) => {
        if (blank(v)) return null;
        const n = Number(v);
        return isFinite(n) ? n : null;
    };
    const pick = (primary, fallback) => (num(primary) !== null ? num(primary) : num(fallback));
    const ct = result.cost_template || {};
    const gia_ban = pick(result.gia_ban, ct.GIA_BAN);
    const gia_vat = pick(result.gia_vat, pick(result.GIA_VAT, ct.GIA_VAT));

    write("al_bom_result", JSON.stringify(result));
    write("al_calc_status", effectiveStatus);
    write("al_calc_error", effectiveStatus === "Failed" ? effectiveError : "");
    write("al_calc_job_id", job_id);
    // Ghi dấu "kết quả này CHƯA lưu DB" lên chính các object dòng (client-only)
    // — mở lại dialog trong phiên vẫn hiện nhắc, và ⛔ cần thêm field DB.
    // `__al_preview_json` = NỘI DUNG đã ghi: dùng để so sánh khi đọc lại dấu
    // (xem `_is_preview_unsaved`). Định nghĩa ⛔ enumerable để `JSON.stringify`
    // của payload Lưu báo giá ⛔ mang theo bản sao JSON này.
    if (effectiveStatus === "Success") {
        const result_json = JSON.stringify(result);
        targets.forEach((target) => {
            try {
                alumglass.quotation._previewed_rows.add(target);
                Object.defineProperty(target, "__al_preview_json", {
                    value: result_json,
                    configurable: true,
                    writable: true,
                    enumerable: false,
                });
                // Kết quả MỚI đã ghi ⇒ dấu "cũ" (`__al_result_stale`) hết hiệu
                // lực. Xoá Ở ĐÂY (không phải ở chỗ gọi) để mọi đường ghi kết
                // quả — dialog, realtime, "Tính giá" hàng loạt, "Áp dụng vào
                // dòng" — đều tự xoá cờ.
                alumglass.quotation._clear_row_result_stale(target);
            } catch (e) { /* bỏ qua */ }
        });
    }
    // Còn lỗi phụ kiện ⇒ ⛔ ghi al_gia_ban/al_gia_vat/rate (kể cả giá trị cũ
    // đang có trên dòng được giữ nguyên — trạng thái Failed nói rõ chưa tin).
    if (!accessoryIssue) {
        if (gia_ban !== null) write("al_gia_ban", gia_ban);
        if (gia_vat !== null) write("al_gia_vat", gia_vat);
        // `rate` = giá trước VAT — CÙNG giá trị máy chủ ghi trong `b7_save_results`.
        // Chỉ ghi khi > 0 (0 thường là "chưa có giá" — ⛔ không xoá đơn giá người
        // dùng đã nhập tay).
        if (gia_ban !== null && gia_ban > 0) write("rate", gia_ban);
    }
    return true;
};

// Tính LẠI TỔNG TIỀN báo giá trên client sau khi `rate` của dòng đổi.
//
// Vì sao cần: trước đây server (B7) ghi cả tổng tiền cha xuống DB nên màn
// hình ít nhất mở lại là thấy đúng. Nay preview ⛔ không ghi DB, mà
// `frappe.model.set_value("rate")` KHÔNG kéo theo `calculate_taxes_and_totals`
// (ERPNext không có handler `rate`) ⇒ không gọi hàm này thì tổng trên màn
// hình giữ số CŨ trong khi giá dòng đã mới.
//
// Gọi MỘT lần mỗi lô (dialog: sau khi có kết quả; bulk: ở `finish()`), ⛔ không
// gọi trong vòng lặp từng dòng. Thiếu controller (môi trường test / form chưa
// có cscript) ⇒ bỏ qua im lặng: lần Lưu báo giá server vẫn tính lại tổng.
alumglass.quotation._refresh_totals = function (frm) {
    if (!frm) return;
    try {
        const cscript = frm.cscript;
        if (cscript && typeof cscript.calculate_taxes_and_totals === "function") {
            cscript.calculate_taxes_and_totals();
        } else if (typeof frm.calculate_taxes_and_totals === "function") {
            frm.calculate_taxes_and_totals();
        }
    } catch (e) {
        // Không có controller tính thuế ⇒ để lần Lưu báo giá tính lại.
    }
    ["items", "total", "grand_total"].forEach((f) => {
        try {
            if (typeof frm.refresh_field === "function") frm.refresh_field(f);
        } catch (e) { /* field không có trên form ⇒ bỏ qua */ }
    });
};

// Toast báo KẾT QUẢ PREVIEW — LUÔN xanh dương, ⛔ xanh lá (UX1 2026-11-21).
// Vì sao: trong sản phẩm này xanh lá = đã GHI DB thật; preview ⛔ ghi gì nên
// xanh lá khiến người dùng tưởng báo giá đã mang giá mới. Câu phải nói rõ
// "chưa lưu" + việc cần làm; câu dài ⇒ để 7 giây cho đọc kịp.
alumglass.quotation._show_preview_toast = function (message) {
    frappe.show_alert({ message: message, indicator: "blue" }, 7);
};

// Tham số `preview_bom` cho 1 dòng ĐANG NẰM TRÊN FORM (không đọc DB).
// Dùng cho nút 🖥️ ngoài lưới / trong form con của dòng. ⛔ Không gửi tiền
// tệ/bảng giá/khách hàng — server luôn lấy từ Quotation cha trong DB.
alumglass.quotation._row_preview_params = function (frm, row) {
    row = row || {};
    const params = {
        al_bom: row.al_bom || "",
        al_bom_version: row.al_bom_version || "",
        al_bom_vars: row.al_bom_vars || "{}",
        item_code: row.item_code || "",
        item_name: row.item_name || "",
        parent: (frm && frm.doc && frm.doc.name) || "",
        parenttype: "Quotation",
    };
    ["qty", "uom"].forEach((fieldname) => {
        if (row[fieldname] !== undefined && row[fieldname] !== null) {
            params[fieldname] = row[fieldname];
        }
    });
    return params;
};

// ═══════════════════════════════════════════════════════════════════════════
// Kính theo vị trí — mã NHÌN THẤY ĐƯỢC + giá ngay cạnh ô chọn (Pha 3)
// ─────────────────────────────────────────────────────────────────────────
// Bối cảnh: mỗi vị trí kính có 1 ô Link → AL Glass Master. Engine tra giá
// theo `bản đồ kính theo vị trí[rep]` (kính người dùng CHỌN cho báo giá này); chưa
// chọn thì tra theo mã CỐ ĐỊNH của BOM. Trước đây ô hiện TRỐNG khi rep là
// khoá tổng hợp theo slug (dòng BOM không khai `default_glass_master`) — dù
// engine vẫn đang tra giá theo một mã ⇒ người dùng không biết hệ thống dùng
// mã nào, và không đổi được mã ngay trên dialog.
//
// Server (`get_variable_set_for_bom`) trả thêm cho mỗi `glass_groups[i]`:
//   saved            mã đã lưu trong bản đồ kính theo vị trí ("" nếu chưa chọn)
//   effective_code   mã engine SẼ dùng cho báo giá này
//   effective_source "saved" | "override" | "bom_default" | "item_code" | "none"
//   effective_name   tên kính / tên vật tư
//   price, price_list, has_price, price_approx
// Đổi mã trên dialog → API `get_glass_master_price` trả giá của mã mới.
//
// Toàn bộ hàm trong namespace này là THUẦN (không đụng DOM/frappe) để test
// bằng Node thuần:  node alumglass/tests/js/test_quotation_glass_pick.js
// ═══════════════════════════════════════════════════════════════════════════
alumglass.glass_pick = {
    PRICE_METHOD: "alumglass.api.get_glass_master_price",
    DEBOUNCE_MS: 300,
    // Câu cảnh báo khi bấm Lưu mà KHÔNG tính lại được giá kính. Phải nêu đúng
    // việc người dùng làm được: mở lại bảng tham số rồi bấm "Preview tính
    // giá" — mở lại KHÔNG tự tính (mã kính đã sync xuống DB nên trông như
    // "đã áp dụng", panel còn hiện kết quả cũ).
    RECALC_FAILED_MESSAGE: __("Chưa tính lại được giá kính — dòng đang giữ giá cũ."
        + " Mở lại bảng tham số rồi bấm \"Preview tính giá\" để tính lại."),
};

// Giá trị đầu tiên có nội dung (bỏ qua "", null, undefined, khoảng trắng).
alumglass.glass_pick._first_non_empty = function () {
    for (let i = 0; i < arguments.length; i += 1) {
        const v = arguments[i];
        if (v !== undefined && v !== null && String(v).trim() !== "") return String(v);
    }
    return "";
};

// Kính đại diện: mã kính đại diện trên BOM chỉ là mã đại diện cho một vị trí kính;
// người dùng CHỌN mã kính thực tế (mã chuẩn trong AL Glass Master) cho vị trí
// đó. Cờ do server trả (`is_representative_glass`, `link_doctype`), client
// chỉ đọc — ⛔ hardcode danh sách mã.
alumglass.glass_pick.is_representative = function (group) {
    const g = group || {};
    const flag = g.is_representative_glass;
    if (flag === true || flag === 1 || flag === "1") return true;
    return String(g.link_doctype || "") === "Item";
};

// DocType đích của ô chọn kính thực tế: đọc `link_doctype` server trả; mọi
// trường hợp khác (kể cả server cũ trả "Item" cho kính đại diện) đều chọn
// mã kính chuẩn trong AL Glass Master.
alumglass.glass_pick.link_doctype = function (group) {
    const g = group || {};
    const link = String(g.link_doctype || "").trim();
    if (link && link !== "Item") return link;
    return "AL Glass Master";
};

// Mã có phải mã ĐẠI DIỆN / giữ chỗ của chính vị trí không (không phải mã
// kính thực tế người dùng chọn) — nhận từ metadata nhóm, ⛔ đoán theo chuỗi.
alumglass.glass_pick.is_placeholder_code = function (group, code) {
    const g = group || {};
    const c = String(code === undefined || code === null ? "" : code).trim();
    if (!c) return false;
    const candidates = [g.rep, g.default, g.item_code, g.bom_item_code]
        .map(function (v) { return String(v === undefined || v === null ? "" : v).trim(); })
        .filter(Boolean);
    if (!candidates.length) return false;
    if (candidates.indexOf(c) < 0) return false;
    // Nhóm KHÔNG phải kính đại diện thì mã mặc định trên BOM vẫn là kính thật.
    return alumglass.glass_pick.is_representative(g);
};

// Mã kính THỰC TẾ engine đã tính cho nhóm (bỏ qua mã đại diện giữ chỗ).
alumglass.glass_pick.applied_code = function (group) {
    const g = group || {};
    const saved = alumglass.glass_pick._first_non_empty(g.saved);
    const eff = alumglass.glass_pick._first_non_empty(g.effective_code, g.default);
    const pick = alumglass.glass_pick;
    if (pick.is_representative(g)) {
        if (saved && !pick.is_placeholder_code(g, saved)) return saved;
        // Server có thể tính kính thực tế từ override/saved; chỉ bỏ khi mã
        // đúng là mã đại diện giữ chỗ hoặc server báo không hợp lệ trong danh mục.
        if (eff && !pick.is_placeholder_code(g, eff)
            && g.effective_is_glass_master !== false) {
            return eff;
        }
        return "";
    }
    return eff;
};

// Nhãn hiển thị cho 1 mã kính: ưu tiên tên đọc được từ `glass_options` server
// trả, rồi `effective_name` khi đúng mã đang dùng; thiếu tên mới rơi về mã.
alumglass.glass_pick.option_label = function (group, value) {
    const g = group || {};
    const code = String(value === undefined || value === null ? "" : value).trim();
    if (!code) return "";
    const options = Array.isArray(g.glass_options) ? g.glass_options : [];
    for (let i = 0; i < options.length; i += 1) {
        const opt = options[i] || {};
        const val = String(opt.value === undefined || opt.value === null ? "" : opt.value).trim();
        if (val === code && String(opt.label || "").trim()) return String(opt.label).trim();
    }
    const eff = String(g.effective_code || "").trim();
    if (eff && eff === code && String(g.effective_name || "").trim()) {
        return String(g.effective_name).trim();
    }
    return code;
};

// Nhãn đọc được cho 1 vị trí kính từ metadata nhóm (label server trả); thiếu
// / trùng mã đại diện thì dùng nhãn trung tính theo thứ tự — ⛔ phơi mã thô.
alumglass.glass_pick.group_label = function (group, index) {
    const g = group || {};
    const rep = String(g.rep || "").trim();
    const dflt = String(g.default || "").trim();
    const candidates = [g.label, g.line_label, g.line_name, g.position_label];
    for (let i = 0; i < candidates.length; i += 1) {
        const text = String(candidates[i] === undefined || candidates[i] === null
            ? "" : candidates[i]).trim();
        if (!text) continue;
        if (rep && text === rep) continue;
        if (dflt && text === dflt && text === rep) continue;
        return text;
    }
    const n = Number(index);
    return __("Vị trí kính {0}", [isFinite(n) && n >= 0 ? (n + 1) : 1]);
};

// Tham số gửi `get_variable_set_for_bom`.
// Dòng ĐÃ LƯU → gửi `quotation_item_name` để server kiểm quyền trên báo giá.
// Dòng CHƯA lưu (`new-...`) → ⛔ không gửi: server kiểm quyền trên dòng
// không tồn tại sẽ lỗi.
// `params` (TUỲ CHỌN — phase 1.5) = tham số dòng ĐANG NẰM TRÊN DIALOG
// (al_bom, al_bom_version, al_bom_vars, item_code, item_name, parent).
// Preview ⛔ không ghi DB nữa nên thiếu params thì server đọc `al_bom_vars`
// CŨ/rỗng trong DB ⇒ biến & mã kính hiện sai trạng thái. ⛔ Không truyền ⇒
// args y như trước (không có key `params`).
alumglass.glass_pick.build_variable_set_args = function (bom_code, row_name, params) {
    const args = { bom_code: bom_code };
    const name = String(row_name || "");
    if (name && name.indexOf("new-") !== 0) {
        args.quotation_item_name = name;
    }
    if (params) {
        args.params = typeof params === "string" ? params : JSON.stringify(params);
    }
    return args;
};

// Mã khởi tạo cho ô Link + nguồn của mã đó.
// `savedFallback` = mã đã lưu do CLIENT biết (bản đồ kính của báo giá
// đang mở, rồi tới biến global `glass_master` cũ) — dùng để chạy được cả khi
// server chưa kịp trả `saved`.
// Trả:
//   code            mã engine đang dùng (LUÔN hiển thị được cho người dùng)
//   source          saved | pending | override | bom_default | item_code | none
//   set_value       có được nhét vào control Link hay không
//   is_glass_master mã có thật trong AL Glass Master hay không
// `effective_is_glass_master === false` = mã giữ chỗ trên BOM
// KHÔNG tồn tại trong danh mục → control phải để TRỐNG (nhét vào sẽ như dữ
// liệu hỏng), nhưng vẫn HIỆN mã đó ở dòng trạng thái. Thiếu cờ (server cũ)
// → giữ hành vi cũ, ⛔ không tự suy.
//
// `source:"pending"` = mã CLIENT biết KHÁC mã server đã tính (VD vừa bấm Lưu
// nhưng preview chưa chạy). Lúc đó giá server trả là giá của MÃ CŨ ⇒ ⛔ không
// được vẽ, phải lấy lại giá (xem `price_for_initial`).
alumglass.glass_pick.initial = function (group, savedFallback) {
    const g = group || {};
    const pick = alumglass.glass_pick;
    const serverSaved = pick._first_non_empty(g.saved);
    // Giá trị CLIENT biết (map kính đang mở của dòng) thắng giá trị server
    // đọc được — hai bên lệch nhau nghĩa là thay đổi chưa xuống DB/preview.
    const clientSaved = pick._first_non_empty(savedFallback);
    const saved = clientSaved || serverSaved;
    if (pick.is_representative(g)) {
        // Kính đại diện: ô chỉ chứa mã kính THỰC TẾ người dùng đã chọn.
        // Chưa chọn (hoặc dữ liệu cũ lưu nhầm mã đại diện) ⇒ ô TRỐNG + trạng
        // thái «Chưa chọn kính thực tế…», ⛔ nhét mã đại diện vào ô Link.
        if (saved && !pick.is_placeholder_code(g, saved)) {
            if (g.invalid_selection === true) {
                return {
                    code: saved,
                    source: "invalid",
                    set_value: true,
                    is_glass_master: false,
                    message: String(g.status_message || g.price_note || "").trim(),
                };
            }
            const hasServerState = ("saved" in g) || ("effective_code" in g);
            const serverEffective = pick._first_non_empty(g.effective_code, g.saved);
            const serverEffectiveIsPlaceholder = pick.is_placeholder_code(g, serverEffective);
            const pending = hasServerState
                && (serverEffectiveIsPlaceholder || saved !== serverEffective);
            return {
                code: saved,
                source: pending ? "pending" : "saved",
                set_value: true,
                is_glass_master: true,
            };
        }
        // Server đã tính mã thực tế từ override/nguồn khác (không phải mã đại
        // diện) ⇒ hiện đúng mã đó thay vì nói "chưa chọn".
        const eff = pick._first_non_empty(g.effective_code);
        if (eff && !pick.is_placeholder_code(g, eff)
            && g.effective_is_glass_master !== false) {
            return {
                code: eff,
                source: "saved",
                set_value: true,
                is_glass_master: true,
            };
        }
        return {
            code: "",
            source: "unselected",
            set_value: false,
            is_glass_master: false,
        };
    }
    if (saved) {
        const hasServerState = ("saved" in g) || ("effective_code" in g);
        const serverEffective = pick._first_non_empty(
            g.effective_code, g.default, serverSaved);
        const pending = hasServerState && saved !== serverEffective;
        return {
            code: saved,
            source: pending ? "pending" : "saved",
            set_value: true,
            is_glass_master: true,
        };
    }
    const code = pick._first_non_empty(g.effective_code, g.default);
    if (!code) {
        return { code: "", source: g.effective_source || "none", set_value: false, is_glass_master: true };
    }
    const isMaster = g.effective_is_glass_master !== false;
    return {
        code: code,
        source: g.effective_source || "bom_default",
        set_value: isMaster,
        is_glass_master: isMaster,
    };
};

// Ghép nhãn "Tên (MÃ)" — thiếu tên thì chỉ mã, thiếu mã thì chỉ tên.
alumglass.glass_pick.code_label = function (code, name) {
    const c = code ? String(code) : "";
    const n = name ? String(name) : "";
    if (n && c) return n + " (" + c + ")";
    return c || n;
};

// Câu trạng thái người-đọc-được. `tone`: ok | warn | muted (trung tính).
// opts.code / opts.name / opts.is_glass_master:
//   - name: tên kính server trả (`effective_name`) → hiện TÊN, không chỉ mã
//   - is_glass_master === false: mã giữ chỗ KHÔNG có trong danh mục kính
// Lời khuyên được GỘP vào câu trạng thái (không còn dòng hint riêng).
alumglass.glass_pick.status = function (source, opts) {
    const o = opts || {};
    const pick = alumglass.glass_pick;
    const label = pick.code_label(o.code, o.name);
    if (source === "invalid") {
        return {
            text: o.message ? String(o.message)
                : __("Mã kính chưa có trong danh mục kính chuẩn. Chọn lại mã kính khác cho vị trí này."),
            tone: "warn",
        };
    }
    if (source === "unselected"
        || (source === "none" && o.is_representative_glass)) {
        const at = String(o.label || o.position || "").trim();
        return {
            text: at
                ? __("Chưa chọn kính thực tế cho vị trí «{0}». Chọn mã kính chuẩn trong danh mục kính để tra giá, keo, nẹp liên quan.", [at])
                : __("Chưa chọn kính thực tế cho vị trí này — chọn mã kính chuẩn trong danh mục kính để tra giá, keo, nẹp liên quan."),
            tone: "warn",
        };
    }
    if (o.is_glass_master === false && o.code && !o.is_representative_glass) {
        return {
            text: __("Mã kính «{0}» chưa có trong danh mục kính chuẩn. Chọn lại mã kính khác cho vị trí này.", [o.code]),
            tone: "warn",
        };
    }
    switch (source) {
        case "saved":
            return {
                text: label ? (__("Đã chọn: ") + label) : __("Đã chọn cho báo giá này"),
                tone: "ok",
            };
        case "applied":
            return {
                text: label ? (__("Đã áp dụng: ") + label) : __("Đã áp dụng"),
                tone: "ok",
            };
        case "override":
        case "pending":
            return { text: __("Đang áp dụng kính mới — tự tính lại giá sau giây lát"), tone: "warn" };
        case "bom_default":
        case "item_code":
            return {
                text: (label ? (__("Đang dùng mã cố định trên BOM: ") + label)
                    : __("Đang dùng mã cố định trên BOM"))
                    + " · " + __("Đổi được nếu khách chọn kính khác."),
                tone: "muted",
            };
        case "none":
        default:
            return { text: __("Chưa có mã kính — chọn kính cho vị trí này"), tone: "muted" };
    }
};

// Trạng thái này có phải "thiếu dữ liệu người dùng chưa chọn/nhập" không
// (chưa chọn kính thực tế / mã kính không có trong danh mục)? Dùng để ẩn
// cảnh báo màu vàng của ô kính cho tới khi người dùng bấm tính/áp dụng.
alumglass.glass_pick.is_missing_selection = function (source, opts) {
    const o = opts || {};
    if (source === "invalid" || source === "unselected") return true;
    if (source === "none" && (!o.code || o.is_representative_glass)) return true;
    if (o.is_glass_master === false && o.code && !o.is_representative_glass) return true;
    return false;
};

// Phần thông tin giá của 1 phần tử glass_groups (để vẽ lại khi bỏ chọn mã).
alumglass.glass_pick.group_price = function (group) {
    const g = group || {};
    return {
        has_price: g.has_price,
        price: g.price,
        price_list: g.price_list,
        price_approx: g.price_approx,
    };
};

// Giá được vẽ NGAY khi mở dialog: chỉ dùng giá của nhóm khi mã hiển thị ĐÚNG
// là mã server đã tính (`effective_code`/`default`). Mã khác ⇒ trả null =
// "phải gọi API lấy giá", ⛔ tuyệt đối không vẽ giá của mã cũ cạnh mã mới.
alumglass.glass_pick.price_for_initial = function (initCode, group) {
    const g = group || {};
    const serverCode = alumglass.glass_pick.applied_code(g);
    if (!initCode) return {};
    if (String(initCode) === serverCode) return alumglass.glass_pick.group_price(g);
    return null;
};

// Xoá trắng ô kính → hiện lại mã engine VẪN đang dùng: mã giữ chỗ (nếu có),
// không thì mã mặc định khai trên BOM. Không có gì ⇒ "chưa có mã".
alumglass.glass_pick.fallback_after_clear = function (group, placeholderCode) {
    const g = group || {};
    const pick = alumglass.glass_pick;
    if (pick.is_representative(g)) {
        // Xoá trắng ô kính đại diện = người dùng chưa chọn kính thực tế cho vị
        // trí ⇒ để TRỐNG + trạng thái «Chưa chọn kính thực tế…».
        return { code: "", source: "unselected", is_glass_master: false };
    }
    const placeholder = pick._first_non_empty(placeholderCode);
    if (placeholder) {
        return { code: placeholder, source: g.effective_source || "bom_default", is_glass_master: false };
    }
    const def = pick._first_non_empty(g.default);
    if (def) return { code: def, source: "bom_default", is_glass_master: true };
    return { code: "", source: "none", is_glass_master: true };
};

// ── CHỮ KÝ lựa chọn kính — nguồn sự thật DUY NHẤT cho "giá đã theo kính nào"
// Thay cho các cờ rời trước đây (`source === override`, `_glass_pending_recalc`,
// `_glass_changed_after_preview`): mỗi lần đổi/xoá kính đều làm chữ ký đổi,
// nên chỉ cần so chữ ký hiện tại với chữ ký của lần tính giá THÀNH CÔNG gần
// nhất là biết rate có còn khớp mã đang hiện hay không.
//
// `entries` = mảng [{ rep, code }] (dialog truyền thẳng `_glass_controls` —
// mỗi entry có `rep` và mã đang hiện ở ô là `display_code`). Trả chuỗi JSON
// ổn định của các cặp [rep, mã]:
//   - sắp theo `rep` ⇒ thứ tự phần tử đầu vào KHÔNG làm đổi chữ ký
//   - mã rỗng VẪN ghi "" ⇒ phân biệt "vị trí chưa chọn kính" ([rep, ""])
//     với "không có vị trí kính nào" ([])
alumglass.glass_pick.glass_signature = function (entries) {
    const list = Array.isArray(entries) ? entries : [];
    const pairs = [];
    list.forEach(function (e) {
        if (!e || e.rep === undefined || e.rep === null) return;
        const raw = (e.code !== undefined && e.code !== null) ? e.code : e.display_code;
        pairs.push([
            String(e.rep),
            String(raw === undefined || raw === null ? "" : raw).trim(),
        ]);
    });
    pairs.sort(function (a, b) {
        if (a[0] < b[0]) return -1;
        if (a[0] > b[0]) return 1;
        return 0;
    });
    return JSON.stringify(pairs);
};

// Chữ ký hiện tại KHÁC chữ ký của lần tính giá thành công gần nhất?
// Đây là quyết định của nút 💾 Lưu: true ⇒ phải tính lại rồi mới đóng,
// false ⇒ đóng ngay. Phủ cả 2 đường lỗi cũ: xoá trắng ô (kính quay về mã
// mặc định) và đổi kính trong lúc một lượt tính giá đang chạy.
alumglass.glass_pick.needs_recalc = function (currentSig, appliedSig) {
    const norm = (v) => String(v === undefined || v === null ? "" : v);
    return norm(currentSig) !== norm(appliedSig);
};

// Lượt tính giá vừa xong có quyền gắn "Đã áp dụng" không? Chỉ đúng khi chữ
// ký HIỆN TẠI trùng chữ ký đã CHỤP lúc lượt đó bắt đầu — đổi kính giữa lúc
// tính thì kết quả vừa về là của mã CŨ, gắn "Đã áp dụng" là nói dối và còn
// chặn nút Lưu tính lại.
alumglass.glass_pick.should_mark_applied = function (currentSig, capturedSig) {
    return !alumglass.glass_pick.needs_recalc(currentSig, capturedSig);
};

// 300000 → "300.000 đ" (dấu chấm ngăn nghìn, hậu tố đ theo cách đọc VN).
alumglass.glass_pick.format_price = function (value) {
    const n = Number(value);
    const safe = isFinite(n) ? n : 0;
    const rounded = Math.round(safe);
    const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return (rounded < 0 ? "-" : "") + digits + " đ";
};

// Câu giá hiển thị dưới ô kính.
//   info = kết quả `normalize_price_response` HOẶC phần tử glass_groups
//   ({price, price_list, has_price, price_approx}) HOẶC {state:"loading"|...}
// Trả "" khi server CHƯA trả thông tin giá nào (bản API cũ) — ⛔ không bịa
// "Chưa có giá" khi thực ra chỉ là chưa có dữ liệu.
alumglass.glass_pick.price_text = function (info) {
    const d = info || {};
    const state = d.state || "";
    if (state === "loading") return __("Đang lấy giá...");
    if (state === "error") return __("Chưa lấy được giá, thử lại");
    if (state === "invalid") return d.message ? String(d.message) : __("Mã kính chưa có trong danh mục kính chuẩn. Chọn lại mã kính khác cho vị trí này.");
    if (state === "unsaved") {
        return d.standalone
            ? __("Giá sẽ hiện khi bấm «Preview tính giá».")
            : __("Giá hiện sau khi lưu dòng và hệ thống tính lại.");
    }

    const hasInfo = d.has_price !== undefined || d.price !== undefined || d.price_list !== undefined;
    if (!hasInfo) return "";
    // ⛔ Không suy "có giá" từ price > 0: giá 0 có thể là giá thật.
    const hasPrice = d.has_price !== undefined ? d.has_price === true
        : (d.price !== undefined && d.price !== null);
    if (!hasPrice) {
        const list = alumglass.glass_pick._first_non_empty(d.price_list);
        return list
            ? __("Chưa có giá trong bảng giá ") + list
            : __("Chưa có giá — kiểm tra bảng giá đang áp dụng");
    }
    const amount = alumglass.glass_pick.format_price(d.price);
    const approx = d.approx === true || d.price_approx === true;
    return approx
        ? __("Giá: ") + "≈ " + amount + " " + __("(giá chốt khi tính lại xong)")
        : __("Giá: ") + amount;
};

// Chuẩn hoá phản hồi `get_glass_master_price` về 1 dạng duy nhất để UI dùng.
// `resp` có thể là object kết quả trực tiếp, hoặc `r` của frappe.call
// ({message: {...}}). Không bao giờ throw.
alumglass.glass_pick.normalize_price_response = function (resp, requestedCode) {
    let data = resp;
    if (data && typeof data === "object" && data.success === undefined
        && data.message && typeof data.message === "object") {
        data = data.message;
    }
    const code = requestedCode || "";
    if (!data || typeof data !== "object") {
        return { ok: false, state: "error", code: code, has_price: false };
    }
    if (data.success === false) {
        // Server kèm câu tiếng Việt đọc được + lối xử lý → hiện nguyên văn.
        // Thiếu câu người-đọc-được thì tự dựng câu có lối xử lý (⛔ mã lỗi thô).
        const msg = alumglass.is_human_message(data.message)
            ? String(data.message).trim() : "";
        const fallback = __("Không tìm thấy mã kính «{0}» trong danh mục kính chuẩn. Kiểm tra lại mã hoặc chọn lại mã kính thực tế cho vị trí này rồi thử lại.", [code || "—"]);
        return {
            ok: false,
            state: "invalid",
            code: data.code || code,
            message: msg || fallback,
            has_price: false,
        };
    }
    // Không phải payload của API (VD object lỗi mạng / _server_messages của
    // frappe.call) → "Chưa lấy được giá, thử lại", ⛔ không đoán là "không có giá".
    if (data.success !== true
        && data.has_price === undefined
        && data.price === undefined
        && data.price_list === undefined) {
        return { ok: false, state: "error", code: code, has_price: false };
    }
    const hasPrice = data.has_price === true;
    return {
        ok: true,
        state: hasPrice ? "ok" : "no_price",
        code: data.code || code,
        name: data.name || "",
        price: Number(data.price) || 0,
        price_list: data.price_list || "",
        has_price: hasPrice,
        approx: data.approx === true,
        note: data.note || "",
    };
};

// Bộ hẹn giờ gọi API giá sau khi người dùng đổi mã kính (mặc định 300ms).
// `timers` inject được để test bằng đồng hồ giả; `call` inject được để test
// mà không cần frappe. Chỉ lần gõ CUỐI được gọi (debounce) và kết quả về
// MUỘN của lần trước bị bỏ (chống race).
// `params` (TUỲ CHỌN — phase 1.5): object hoặc HÀM trả object tham số dòng
// đang nằm trên dialog. Truyền hàm để mỗi lượt gọi lấy trạng thái MỚI NHẤT
// (requester sống suốt dialog, tham số đổi sau mỗi lần sửa). Server dùng nó
// tra giá theo biến người dùng đang sửa thay vì `al_bom_vars` cũ trong DB.
alumglass.glass_pick.make_price_requester = function (opts) {
    opts = opts || {};
    const timers = opts.timers || {
        setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
        clearTimeout: function (id) { return clearTimeout(id); },
    };
    const delay = (opts.delay === undefined || opts.delay === null)
        ? alumglass.glass_pick.DEBOUNCE_MS : opts.delay;
    const call = opts.call || function (method, args, callback, on_error) {
        frappe.call({ method: method, args: args, callback: callback, error: on_error });
    };
    let timer = null;
    let seq = 0;
    return {
        request: function (code, on_result) {
            if (timer !== null) { timers.clearTimeout(timer); timer = null; }
            timer = timers.setTimeout(function () {
                timer = null;
                const mine = ++seq;
                // Lỗi mạng / lỗi server không có payload giá → câu chung cho
                // người dùng, ⛔ không phơi exception.
                const fail = function () {
                    if (mine !== seq) return;
                    if (typeof on_result === "function") {
                        on_result({ ok: false, state: "error", code: code, has_price: false });
                    }
                };
                const args = {
                    quotation_item_name: opts.quotation_item_name || "",
                    glass_code: code,
                };
                const extra = (typeof opts.params === "function")
                    ? opts.params() : (opts.params || null);
                if (extra) {
                    args.params = typeof extra === "string" ? extra : JSON.stringify(extra);
                }
                call(alumglass.glass_pick.PRICE_METHOD, args,
                    function (resp) {
                        if (mine !== seq) return;   // kết quả cũ về sau → bỏ
                        const out = alumglass.glass_pick.normalize_price_response(resp, code);
                        if (typeof on_result === "function") on_result(out);
                    }, fail);
            }, delay);
        },
        cancel: function () {
            if (timer !== null) { timers.clearTimeout(timer); timer = null; }
        },
    };
};

// ═══════════════════════════════════════════════════════════════════════════
// Khoá kỹ thuật trong `al_bom_vars` + phân loại vùng biến (đọc metadata server)
// ═══════════════════════════════════════════════════════════════════════════
// Máy chủ trả `variable_keys` trong `get_variable_set_for_bom` (map kính/màu,
// khoá override cấu hình). Client chỉ đọc các khoá này — ⛔ tự viết tên biến
// cứng trong JS.
alumglass.quotation.variable_keys = function (meta) {
    const keys = (meta && typeof meta === "object" && meta.variable_keys) || {};
    const out = {};
    [
        "brand", "profile_system", "accessory_set", "accessory_brand",
        "cost_template", "glass_override", "glass_map", "color_map",
        "extra_vars", "bom_name", "bom_set",
    ].forEach(function (name) {
        out[name] = String(keys[name] === undefined || keys[name] === null
            ? "" : keys[name]).trim();
    });
    return out;
};

alumglass.quotation.variable_key = function (meta, name) {
    const keys = alumglass.quotation.variable_keys(meta);
    return keys[String(name || "").trim()] || "";
};

// Bảng vai trò hiển thị server trả (`variable_roles`): Rộng/Cao/Vị trí lắp/
// Độ dày/Màu. Client chỉ đọc — thiếu metadata trả rỗng trung tính.
alumglass.quotation.variable_roles = function (meta) {
    const src = (meta && typeof meta === "object" && meta.variable_roles) || {};
    const roleName = function (name) {
        const v = src[name];
        if (v && typeof v === "object") return String(v.var_name || "").trim();
        return String(v || "").trim();
    };
    const names = function (list) {
        return (Array.isArray(list) ? list : [])
            .map(function (x) { return String(x || "").trim(); })
            .filter(Boolean);
    };
    return {
        width: roleName("width"),
        height: roleName("height"),
        install_condition: roleName("install_condition"),
        install_height: roleName("install_height"),
        thickness: roleName("thickness"),
        color: roleName("color"),
        color_vars: names(src.color_vars),
        size_vars: names(src.size_vars),
    };
};

// Phân loại biến vào các vùng của dialog tham số — CHỈ đọc metadata server
// (`zone`, `ui_role`, `is_system`, `is_color_link` do AL Variable Library
// quyết định). Thiếu metadata ⇒ vùng trung tính "input", ⛔ đoán theo tên/nhãn.
alumglass.quotation.classify_variable_zone = function (v, var_meta) {
    v = v || {};
    const m = (var_meta && var_meta[v.var_name]) || {};
    const src = Object.assign({}, m, v);
    if (src.is_system || m.is_system) return "system";
    const zone = String(src.zone || "").trim();
    if (zone === "system" || zone === "color" || zone === "accessory" || zone === "size") {
        return zone;
    }
    if (src.is_color_link) return "color";
    const role = String(src.ui_role || "").trim();
    if (role === "width" || role === "height") return "size";
    return "input";
};

// Gom biến thành từng vùng; giữ đúng thứ tự gốc trong từng vùng.
// `hidden`: biến đã có ô chọn riêng (cờ `is_hidden` server trả cho biến màu /
// cấu hình nội bộ) — ⛔ hiện trùng nhưng vẫn giữ trong al_bom_vars nếu đã đặt.
alumglass.quotation.group_variables_for_dialog = function (vars, bom_meta, var_meta) {
    const out = { size: [], accessory: [], color: [], input: [], system: [], hidden: [] };
    (vars || []).forEach((v) => {
        if (!v || !v.var_name) return;
        const m = (var_meta && var_meta[v.var_name]) || {};
        const merged = Object.assign({}, m, v);
        if (!merged.is_system && merged.is_hidden) {
            out.hidden.push(v);
            return;
        }
        const zone = alumglass.quotation.classify_variable_zone(v, var_meta);
        (out[zone] || out.input).push(v);
    });
    return out;
};

// Tên tệp Excel tính toán tiếng Việt (client đặt — server chỉ trả blob).
alumglass.quotation.build_calc_filename = function (label, dateText) {
    const safe = String(label || __("sản phẩm")).replace(/[\\/:*?"<>|]+/g, " ").trim() || __("sản phẩm");
    const stamp = dateText || (typeof frappe !== "undefined" && frappe.datetime
        && frappe.datetime.get_today ? frappe.datetime.get_today() : new Date().toISOString().slice(0, 10));
    return `Tính toán ${safe} ${stamp}.xlsx`.replace(/\s+/g, " ");
};

// Đọc giá/khối lượng từ response `preview_bom` — dùng chung cho dialog và
// trang Tính giá nhanh. Khối lượng là suy ra best-effort: Σ(total_qty ×
// weight_per_unit) trên các dòng có cân (kg/m × m); server chưa trả tổng kg sẵn.
alumglass.quotation.extract_preview_totals = function (result) {
    const r = result || {};
    const blank = (v) => v === undefined || v === null || String(v).trim() === "";
    const num = (v) => {
        if (blank(v)) return null;
        const n = Number(v);
        return isFinite(n) ? n : null;
    };
    const pick = (a, b) => (num(a) !== null ? num(a) : num(b));
    const ct = r.cost_template || {};
    const gia_ban = pick(r.gia_ban, ct.GIA_BAN);
    const gia_vat = pick(r.gia_vat, pick(r.GIA_VAT, ct.GIA_VAT));
    const direct_weight = pick(r.total_weight, pick(r.weight_kg, r.weight));
    let weight_kg = direct_weight;
    if (weight_kg === null) {
        weight_kg = 0;
        (r.lines || []).forEach((ln) => {
            const w = num(ln && ln.weight_per_unit);
            const hasW = ln && (ln.has_weight === undefined ? (w || 0) > 0 : !!ln.has_weight);
            if (!hasW || w === null || w <= 0) return;
            const qty = num(ln.total_qty) !== null ? num(ln.total_qty)
                : (num(ln.qty) !== null ? num(ln.qty) : 0);
            weight_kg += qty * w;
        });
        weight_kg = Math.round(weight_kg * 100) / 100;
    }
    const cost_total = pick(r.tong_chi_phi, pick(ct.TONG_CHI_PHI, pick(ct.GIA_THANH, ct.TOTAL_COST)));
    const profit = pick(r.loi_nhuan, ct.LOI_NHUAN);
    return {
        gia_ban: gia_ban === null ? 0 : gia_ban,
        gia_vat: gia_vat === null ? (gia_ban === null ? 0 : gia_ban) : gia_vat,
        has_prices: gia_ban !== null,
        weight_kg: weight_kg === null ? 0 : weight_kg,
        cost_total: cost_total === null ? 0 : cost_total,
        profit: profit === null ? 0 : profit,
        line_count: Array.isArray(r.lines) ? r.lines.length : 0,
    };
};

// ═══════════════════════════════════════════════════════════════════════════
// ItemParamDialog — dialog tham số BOM cho 1 dòng Quotation Item
// ═══════════════════════════════════════════════════════════════════════════
alumglass.quotation.ItemParamDialog = class ItemParamDialog {
    constructor(frm, child_doc, options) {
        this.frm = frm;
        // Chế độ độc lập (trang Tính giá nhanh): không có form Quotation cha,
        // không ghi dòng Quotation Item; kết quả trả qua `options.onApply`.
        this.options = options || {};
        this.standalone = !!this.options.standalone;
        this.parent_name = this.options.parentName
            || (frm && frm.doc && frm.doc.name) || (this.standalone ? "new-pricing-center" : "");
        this.child_doc = child_doc || {};
        if (this.standalone && !this.child_doc.name) this.child_doc.name = "new-pricing-center";
        this._var_meta = null;
        this._var_meta_key = "";
        this._var_meta_pending = "";
        this._excel_io = null;
        this.dialog = null;
        this._var_controls = [];    // [{ var_name, ctrl }] — controls biến động
        this._glass_controls = [];  // [{ rep, ctrl, group, source, $status, $price }]
        this._color_controls = []; // [{ rep, ctrl }] — selector màu per-line (color_groups, Q2)
        this._glass_pending_recalc = false; // có mã kính khác mã server đã tính
        this._current_vars = [];    // Variable Set đang hiển thị
        this._realtime_handler = null;
        this._preview_seq = 0;      // Chống race: preview cũ trả về SAU preview mới → bỏ qua
        this._debounced_auto_preview = null;
        this._auto_preview_timer = null;    // timer debounce (huỷ được)
        this._preview_inflight = false;      // đang có 1 lượt tính giá chạy dở
        // Chữ ký lựa chọn kính (xem alumglass.glass_pick.glass_signature):
        //   _preview_signature         chụp lúc 1 lượt tính giá BẮT ĐẦU
        //   _glass_applied_signature   chữ ký của lần tính giá THÀNH CÔNG gần nhất
        // So 2 chữ ký này thay cho cờ rời → tự phủ cả ca xoá trắng ô kính lẫn
        // ca đổi kính trong lúc lượt tính giá đang chạy.
        this._preview_signature = null;
        this._glass_applied_signature = null;
        this._preview_waiters = [];  // chờ preview xong (nút 💾 Lưu)
        // Chỉ bật auto-preview SAU KHI dialog đã nạp xong lần đầu — tránh việc
        // set giá trị mặc định lúc mở dialog (set_value lập trình cũng kích hoạt
        // onchange) tự động bắn 1 preview thừa ngay khi vừa mở dialog.
        this._dialog_ready = false;
        // Dialog đang MỞ (visible). Auto-preview chỉ được chạy khi dialog mở —
        // debounce còn treo mà dialog đã đóng KHÔNG được âm thầm ghi DB, nếu không
        // `modified` của chứng từ cha trên server bị đẩy lên (mà form không hay
        // biết) → lần "Save" chứng từ sau báo TimestampMismatchError.
        this._dialog_open = false;
        // Response máy chủ của lượt tính giá THÀNH CÔNG gần nhất trong phiên
        // dialog này — nút 💾 Lưu dùng lại để ghi đủ bộ kết quả xuống dòng mà
        // ⛔ không phải tính lại.
        this._last_result = null;
        // ⚠ `al_calc_status`/`al_calc_job_id` của preview chỉ sống trong BỘ NHỚ
        // client (`child_doc`/dòng trên form) — phase 1 ⛔ ghi DB, đóng form là
        // mất. Mở lại dialog trong cùng phiên vẫn thấy đúng trạng thái.
        this._preview_unsaved = false;
        // ── BOM Version: chống ghi đè muộn (lỗi Owner 2026-11-23) ──
        // `default` của field `al_bom_version` dựng từ `child_doc` lúc `show()`,
        // nhưng dialog còn chờ `_load_variable_set()` (gọi server) mới dựng
        // xong. Trong lúc chờ, dòng trên form có thể đã nhận version mới hơn
        // (Lưu trước, realtime, form con…). `_seed_version_from_row()` đọc lại
        // dòng SAU khi nạp xong và chốt giá trị — chỉ 1 lần mỗi lần mở dialog.
        this._version_seeded = false;
        // Người dùng đã TỰ sửa ô BOM Version trong phiên này chưa. ⛔ Không
        // được đè lên lựa chọn tay của người dùng.
        this._version_user_edited = false;
        // Giá trị hệ thống (default lúc dựng field / lần seed) đã đặt — dùng để
        // phân biệt `set_value` lập trình với thao tác thật của người dùng,
        // vì Frappe bắn `onchange` cho CẢ HAI (xem `_on_version_change`).
        this._version_default = (child_doc && child_doc.al_bom_version) || "";
        this._version_programmatic_value = undefined;
        // Người dùng đã ĐỔI BOM trong phiên dialog này chưa. Bật ⇒
        // `_seed_version_from_row()` ⛔ được chốt version theo dòng (dòng còn
        // mang version của BOM CŨ, ghi đè lựa chọn BOM MỚI của người dùng).
        // CHỈ bật khi BOM trên dialog khác BOM đang giữ của dòng — xem
        // `_on_bom_change`.
        this._bom_changed_in_session = false;
        // Đang ĐIỀN LẬP TRÌNH các field cấu hình (`_render_bom_info`) — bật để
        // `_on_param_edited()` ⛔ đánh dấu "kết quả CŨ" cho lượt `set_value`
        // không phải do người dùng.
        this._programmatic_param_set = false;
        // Chống race của `_load_variable_set`: mỗi lượt nạp tăng seq; lượt CŨ
        // trả về sau (chọn BOM1 rồi BOM2) bị bỏ, ⛔ ghi đè trạng thái BOM2.
        this._variable_set_seq = 0;
        // Timer dựng panel preview lúc mở dialog (300ms) — huỷ khi dialog đóng
        // để ⛔ gắn listener realtime SAU khi listener đã bị dọn (rò + toast lạ).
        this._preview_panel_timer = null;
        // Cờ "người dùng đã chủ động bấm tính toán/áp dụng" (yêu cầu Owner
        // 2026-12-21). Trước khi cờ bật: KHÔNG hiện cảnh báo thiếu biến /
        // chưa chọn kính / mã kính sai / thiếu lựa chọn phụ kiện; trạng thái
        // giữ trung tính (không đỏ/vàng, không banner lỗi, không chặn).
        // Bật khi bấm «Preview tính giá» (manual) hoặc «Áp dụng vào dòng».
        this._calc_attempted = false;
    }

    show() {
        // Mở lại dialog (instance mới hoặc gọi lại show()) ⇒ ngữ cảnh mới:
        // tắt cờ cho tới khi người dùng bấm tính/áp dụng lần nữa.
        this._calc_attempted = false;
        // NGUỒN SỰ THẬT = dòng THẬT trên báo giá. Dòng trên phiếu có thể được
        // mở dialog bằng một bản sao KHÁC: nút trong form con của dòng truyền
        // `frappe.get_doc("Quotation Item", cdn)` (bản trong `locals`), trong
        // khi lần Lưu trước chỉ ghi vào dòng của `frm.doc.items` ⇒ bản sao kia
        // vẫn mang giá trị CŨ và dialog dựng field theo nó (lỗi Owner gặp
        // 2026-11-23: dòng đã đổi BOM Version mà mở lại dialog vẫn thấy bản
        // cũ). Đồng bộ TRƯỚC khi dựng fields (`default` của BOM/BOM Version,
        // `_parse_existing` – biến, kính, màu, extra_vars… đều đọc
        // `this.child_doc`).
        // `_resolve_row_object()` dò theo 3 lớp — xem comment ở hàm đó. Không
        // tìm thấy dòng tương ứng (mở ngoài ngữ cảnh báo giá) → giữ `child_doc`,
        // ⛔ không ném.
        const gridRow = this._resolve_row_object();
        if (gridRow) {
            // Dòng mới vừa được lưu: Frappe đổi tên `new-…` → tên thật trong
            // `frm.doc.items`, object dialog còn giữ tên cũ ⇒ lần mở SAU dò
            // theo tên sẽ trượt. Đồng bộ tên trước khi thay object.
            this._sync_child_doc_name(gridRow);
            this.child_doc = gridRow;
        }
        this._render_dialog();
        // Chốt version NGAY sau khi dựng xong (lượt ĐỒNG BỘ): dialog phải hiện
        // đúng version của dòng, ⛔ phụ thuộc `default` của field và ⛔ phụ
        // thuộc lượt nạp Variable Set (mạng). Lượt này ⛔ đặt `_version_seeded`
        // nên lượt async trong `_render_dialog` vẫn chạy — bảo vệ ca "dòng đổi
        // version trong lúc chờ server".
        this._seed_version_from_row({ sync: true });
        // Ép LỚP HIỂN THỊ khớp dòng: `set_value` của control có thể bị nuốt
        // (`inside_change_event` / `is_value_same` — base_control.js:216-231)
        // ⇒ giá trị model đúng mà ô vẫn hiện version CŨ. Chỉ sửa hiển thị
        // (`set_input` + `ctrl.value`), ⛔ ghi model, ⛔ ghi dòng.
        this._force_display_row_version();
    }

    // ── Đọc Variable Set từ BOM → Bom Set → Variable Set ──────────
    async _load_variable_set() {
        // Mỗi lượt nạp một seq riêng. Người dùng chọn BOM2 trong lúc lượt nạp
        // BOM1 còn chờ ⇒ lượt BOM1 trả về SAU bị coi là cũ (resolve `null`),
        // ⛔ ghi đè biến/kính/version của BOM2 (lỗi Owner 2026-11-23).
        const seq = ++this._variable_set_seq;
        const bom = this.child_doc.al_bom;
        if (!bom) { this._bom_meta = null; return []; }

        // Gửi kèm tên dòng (nếu dòng đã lưu) — server kiểm quyền + đọc trạng
        // thái kính của báo giá. Dòng `new-...` thì KHÔNG gửi tên (xem
        // build_variable_set_args).
        // Phase 1.5: gửi THÊM `params` = trạng thái dòng ĐANG MỞ (biến, kính,
        // BOM/Version trên form). Preview ⛔ không ghi DB nữa ⇒ thiếu params
        // thì server đọc `al_bom_vars` cũ/rỗng và dialog hiện biến & mã kính
        // ĐÃ LƯU thay vì trạng thái người dùng đang thấy.
        const args = alumglass.glass_pick.build_variable_set_args(
            bom, (this.child_doc && this.child_doc.name) || "",
            this._dialog_state_params());

        return new Promise(resolve => {
            frappe.call({
                method: "alumglass.api.get_variable_set_for_bom",
                args: args,
                callback: r => {
                    // Lượt nạp cũ (BOM đã bị đổi) ⇒ bỏ, ⛔ đụng `_bom_meta`.
                    if (seq !== this._variable_set_seq) { resolve(null); return; }
                    this._bom_meta = r.message || null;
                    if (r.message?.variables) {
                        resolve(r.message.variables);
                    } else {
                        resolve([]);
                    }
                },
                error: () => {
                    if (seq !== this._variable_set_seq) { resolve(null); return; }
                    this._bom_meta = null; resolve([]);
                },
            });
        });
    }

    // `default` cho field BOM Version lúc DỰNG dialog.
    // Nguồn chính là `child_doc` (đã được `show()` đồng bộ với dòng thật).
    // Nếu dòng THẬT lúc này vẫn mang version KHÁC `child_doc` (bản sao trong
    // `locals` cũ, dòng vừa được ghi ở đường khác…) thì in cảnh báo ra
    // Console để lần sau khỏi phải đoán — ⛔ KHÔNG hiện cho người dùng; việc
    // CHỐT giá trị nằm ở `_seed_version_from_row()` sau khi nạp xong.
    _version_default_for_field() {
        const dialogVersion = (this.child_doc && this.child_doc.al_bom_version) || "";
        try {
            const row = this._resolve_row_object();
            const rowVersion = (row && row.al_bom_version) || "";
            if (row && String(rowVersion) !== String(dialogVersion)) {
                console.warn("[alumglass] version lệch khi mở dialog",
                    { dialog: dialogVersion, row: rowVersion });
            }
        } catch (e) { /* chỉ là chẩn đoán — ⛔ được làm hỏng dialog */ }
        this._version_default = dialogVersion;
        return dialogVersion;
    }

    // ── Fields cố định của dialog (BOM + vùng biến + extra_vars + preview) ──
    // Vùng biến động là 1 HTML container → re-render khi đổi BOM mà KHÔNG
    // phải tạo lại dialog (fix lỗi render liên tục).
    // V6 Phase 1: thêm header ảnh + mã sản phẩm, các field cấu hình editable
    // (override cấu hình lưu vào al_bom_vars theo khoá server khai trong
    // variable_keys — engine đọc ở Phase 4). AL Bom Set đã gộp vào AL BOM
    // nên không còn ô "Bộ cấu hình" riêng.
    _build_dialog_fields() {
        // 9 vùng đúng thứ tự mockup `quotation-item-param-dialog` (và
        // `pricing-center`): Sản phẩm → Chọn BOM → Cấu hình BOM → Kích thước
        // → Kính → Phụ kiện → Màu sắc → Hệ thống → Đầu vào → Mở rộng → Preview.
        // Section Break `collapsible` để thu gọn nhóm; mặc định mở các nhóm chính.
        const section = (label, opts) => Object.assign(
            { fieldtype: "Section Break", label: __(label), collapsible: 1, collapsed: 0 },
            opts || {});
        return [
            // (1) Sản phẩm & hình ảnh
            { fieldtype: "Section Break", label: __("Sản phẩm & hình ảnh") },
            { fieldname: "product_header", fieldtype: "HTML", label: "" },

            // (2) Chọn BOM
            section("Chọn BOM"),
            {
                fieldname: "al_bom", fieldtype: "Link", label: __("BOM"),
                options: "AL BOM", default: this.child_doc.al_bom || "", reqd: 1,
                onchange: () => this._on_bom_change(),
            },
            {
                fieldname: "al_bom_name", fieldtype: "Data", label: __("Tên BOM"),
                onchange: () => this._on_param_edited(),
            },
            { fieldname: "col_bom_1", fieldtype: "Column Break" },
            {
                fieldname: "al_bom_version", fieldtype: "Link", label: __("Phiên bản BOM"),
                options: "AL BOM Version",
                default: this._version_default_for_field(),
                get_query: () => {
                    const bom = this.dialog?.get_value("al_bom");
                    if (bom) return { filters: { bom: bom } };
                    return {};
                },
                onchange: () => this._on_version_change(),
            },
            {
                fieldname: "al_brand", fieldtype: "Link", label: __("Hãng nhôm"),
                options: "Brand",
                onchange: () => this._on_param_edited(),
            },

            // (3) Cấu hình BOM
            section("Cấu hình BOM"),
            {
                fieldname: "al_accessory_brand", fieldtype: "Link", label: __("Hãng phụ kiện"),
                options: "Brand",
                onchange: () => this._on_param_edited(),
            },
            {
                fieldname: "al_accessory_set", fieldtype: "Link", label: __("Bộ phụ kiện"),
                options: "AL Accessory Set",
                get_query: () => {
                    const brand = this._dialog_field_value("al_accessory_brand")
                        || (this._bom_meta && this._bom_meta.accessory_brand) || "";
                    return {
                        query: "alumglass.api.pricing_center.accessory_set_query",
                        filters: { brand: brand },
                    };
                },
                get_display: (val) => {
                    const code = String(val || "").trim();
                    if (!code) return "";
                    const meta = this._bom_meta || {};
                    if (meta.accessory_set_code && String(meta.accessory_set_code) === code
                        && meta.accessory_set_name) {
                        return String(meta.accessory_set_name);
                    }
                    return code;
                },
                onchange: () => this._on_param_edited(),
            },
            { fieldname: "col_cfg_1", fieldtype: "Column Break" },
            {
                fieldname: "al_profile_system", fieldtype: "Link", label: __("Hệ nhôm"),
                options: "AL Profile System",
                onchange: () => this._on_param_edited(),
            },
            {
                fieldname: "al_cost_template", fieldtype: "Link", label: __("Mẫu tính giá"),
                options: "AL Cost Template",
                onchange: () => this._on_param_edited(),
            },

            // (4) Tham số kích thước
            section("Tham số kích thước"),
            { fieldname: "size_vars_container", fieldtype: "HTML", label: "" },

            // (5) Tham số kính theo từng vị trí
            section("Tham số kính (theo vị trí)"),
            { fieldname: "glass_vars_container", fieldtype: "HTML", label: "" },

            // (6) Tham số phụ kiện
            section("Tham số phụ kiện", { collapsed: 1 }),
            { fieldname: "accessory_vars_container", fieldtype: "HTML", label: "" },

            // Màu sắc theo vị trí (mục 6b của mockup)
            section("Màu sắc theo vị trí", { collapsed: 1 }),
            { fieldname: "color_vars_container", fieldtype: "HTML", label: "" },

            // (7a) Biến hệ thống — giữ nút khôi phục mặc định
            section("Biến hệ thống (tự động)", { collapsed: 1 }),
            { fieldname: "system_vars_container", fieldtype: "HTML", label: "" },

            // (7b) Biến đầu vào
            section("Biến đầu vào", { collapsed: 1 }),
            { fieldname: "input_vars_container", fieldtype: "HTML", label: "" },

            // (8) Biến mở rộng + tải mẫu Excel biến
            section("Biến mở rộng (tùy chọn)", { collapsed: 1 }),
            {
                fieldname: "extra_vars", fieldtype: "Table",
                label: __("Biến mở rộng (tùy chọn)"),
                fields: [
                    {
                        fieldname: "var_name", fieldtype: "Link", in_list_view: 1, label: __("Tên biến"),
                        options: "AL Variable Library",
                        get_query: () => ({ filters: { is_system: 0 } }),
                    },
                    {
                        fieldname: "var_type", fieldtype: "Select", in_list_view: 1, label: __("Kiểu"),
                        // Hiển thị nhãn tiếng Việt; `_collect_vars` và validator server
                        // chuẩn hoá lại về mã nội bộ (Data/Float/...) khi lưu/nạp Excel.
                        options: alumglass.VAR_TYPE_OPTIONS,
                    },
                    { fieldname: "var_value", fieldtype: "Data", in_list_view: 1, label: __("Giá trị") },
                ],
            },
            { fieldname: "upload_section", fieldtype: "HTML", label: __("Nhập / xuất Excel") },

            // (9) Kết quả Preview + tải Excel tính toán
            section("Kết quả Preview"),
            { fieldname: "preview_html", fieldtype: "HTML", label: "" },
        ];
    }

    // ── Render dialog ───────────────────────────────────────────────
    _render_dialog() {
        this.dialog = new frappe.ui.Dialog({
            title: __("Tham số BOM — ") + (this.child_doc.item_name || this.child_doc.item_code || __("Sản phẩm mới")),
            fields: this._build_dialog_fields(),
            size: "large",
            primary_action_label: this.standalone
                ? __("Áp dụng vào dòng đang tính")
                : __("Áp dụng vào dòng"),
            primary_action: () => this._on_primary_action(),
            secondary_action_label: __("Preview tính giá"),
            secondary_action: () => {
                this._save();  // Lưu trước khi preview
                this._run_preview(true);  // manual → cho phép cuộn tới kết quả
            },
        });
        this.dialog.show();
        this._dialog_open = true;
        this.dialog.$wrapper.find(".modal-dialog").css("max-width", "min(1100px, 96vw)");
        this._inject_dialog_styles();
        if (typeof alumglass.attach_collapse_all_toggle === "function") {
            alumglass.attach_collapse_all_toggle(this.dialog);
        }
        if (typeof this.dialog.add_custom_action === "function") {
            // "Tải mẫu Excel biến" chỉ còn MỘT nút — nằm trong thanh nhập/xuất Excel
            // của mục Biến mở rộng (xem `excel_io.attach` bên dưới), tránh trùng nút.
            this.dialog.add_custom_action(__("Tải Excel tính toán"), () => this._download_calc_excel());
        }

        // Dialog đóng → đánh dấu đã đóng (chặn auto-preview treo còn chạy) +
        // huỷ timer dựng panel (nếu chưa chạy) + cleanup realtime listener
        // (tránh leak và tránh gắn listener mới sau khi đã dọn).
        $(this.dialog.$wrapper).on("hidden.bs.modal", () => {
            this._dialog_open = false;
            if (this._preview_panel_timer) {
                clearTimeout(this._preview_panel_timer);
                this._preview_panel_timer = null;
            }
            this._cleanup_realtime();
        });

        // Nạp extra vars từ al_bom_vars hiện có (Table field chuẩn Frappe)
        this._populate_extra_vars();
        this._setup_extra_vars_autofill();

        // Load Variable Set → render vùng biến động (KHÔNG recreate dialog)
        // Mở dialog → giữ override đã lưu trong al_bom_vars (nếu có)
        this._load_variable_set().then(vars => {
            // Lượt nạp đã bị thay (người dùng đổi BOM trong lúc chờ) ⇒ bỏ
            // nguyên lượt, ⛔ ghi đè biến/kính/version của BOM mới.
            if (vars === null) return;
            this._current_vars = vars;
            this._render_vars_container(vars);
            this._render_bom_info(true);
            // Nạp xong biến/kính → chốt lại BOM Version theo dòng THẬT (dòng
            // có thể đã nhận version mới hơn trong lúc chờ server trả về).
            // Chỉ chạy 1 lần/lần mở; ⛔ đè lên lựa chọn tay của người dùng.
            this._seed_version_from_row();
            // Nạp xong lần đầu — từ giờ mọi thay đổi (kính, biến, cấu hình...)
            // sẽ tự động lên lịch tính lại giá.
            setTimeout(() => {
                this._dialog_ready = true;
                // Dòng đang có mã kính KHÁC mã server đã tính (vừa Lưu mà
                // preview chưa chạy) → tính lại ngay để rate khớp mã đang hiện.
                if (this._glass_pending_recalc) {
                    this._glass_pending_recalc = false;
                    this._schedule_auto_preview();
                }
                // Dòng còn mang kết quả CŨ (tham số đã đổi mà lượt tính lại
                // chưa chạy — VD người dùng đóng cửa sổ trong 700ms) ⇒ tự
                // tính lại; người dùng ⛔ phải bấm gì thêm.
                if (this._has_stale_result()) {
                    this._schedule_auto_preview();
                }
            }, 50);
        });
        

        this._excel_io = alumglass.excel_io.attach(this.dialog, {
            section: "upload_section",
            table: "extra_vars",
            // Biến mở rộng là biến trong Thư viện biến (AL Variable Library) —
            // trước đây gắn nhầm "Purchase Receipt" (sai doctype/quyền).
            doctype: "AL Variable Library",
            title: __("Biến mở rộng"),
            key: "var_name",
            validator: "alumglass.api.pricing_center.validate_extra_var_row",
            // Khai cột tường minh để file mẫu/hướng dẫn dùng nhãn tiếng Việt
            // giống hộp thoại, không in mã kiểu tiếng Anh hay tên trường.
            columns: [
                {
                    fieldname: "var_name", label: __("Tên biến"), fieldtype: __("Liên kết"),
                    // Options chỉ để in cột "Kiểu dữ liệu" ở sheet Hướng dẫn ⇒ dùng
                    // nhãn người đọc được, ⛔ phơi tên DocType nội bộ.
                    options: __("Thư viện biến"), width: 24,
                    guide: __("Mã biến trong Thư viện biến của hệ thống."),
                },
                {
                    fieldname: "var_type", label: __("Kiểu"), fieldtype: __("Danh sách chọn"),
                    options: alumglass.VAR_TYPE_OPTIONS.join(", "), width: 22,
                    guide: __("Chọn kiểu: {0}.", [alumglass.VAR_TYPE_OPTIONS.join(", ")]),
                },
                {
                    fieldname: "var_value", label: __("Giá trị"), fieldtype: __("Chữ"), width: 26,
                    guide: __("Giá trị theo đúng kiểu đã chọn; với Có/Không hãy ghi Có hoặc Không."),
                },
            ],
            // Server chuẩn hoá về mã nội bộ; bảng trên hộp thoại hiển thị nhãn Việt.
            map_row: (row) => {
                const out = Object.assign({}, row || {});
                out.var_type = alumglass.var_type_label(out.var_type);
                return out;
            },
            labels: {
                template: __("Tải mẫu Excel biến"),
                choose: __("Nạp file biến"),
                export: __("Xuất bảng biến"),
                guide: __("Tải mẫu, điền Tên biến (mã biến trong Thư viện biến) và Giá trị, chọn Kiểu theo danh sách tiếng Việt rồi nạp lại."),
            },
            export: { enabled: true, filename: "bien_mo_rong" },
        });

        this._preview_panel_timer = setTimeout(() => {
            this._preview_panel_timer = null;
            this._render_preview_panel();
        }, 300);
    }

    // ── Cập nhật thông tin sản phẩm khi đổi BOM ──
    // V6 Phase 1: các field cấu hình giờ EDITABLE — populate default từ BOM,
    // user đổi → override lưu vào al_bom_vars (Phase 4 engine đọc). Header
    // sản phẩm (ảnh + mã sp) render từ Item qua representative_item.
    // Khi mở dialog (preserveExisting=true) → ưu tiên override đã lưu trong
    // al_bom_vars; khi ĐỔI BOM → reset về default của BOM mới.
    _render_bom_info(preserveExisting) {
        if (!this.dialog) return;
        const m = this._bom_meta || null;
        const existing = preserveExisting ? this._parse_existing() : {};
        const set = (fieldname, value) => {
            const ctrl = this.dialog.fields_dict[fieldname];
            if (!ctrl || !ctrl.set_value) return;
            // Đây là ĐIỀN GIÁ TRỊ LẬP TRÌNH khi dựng/nạp lại vùng cấu hình,
            // KHÔNG phải người dùng sửa. Frappe bắn `df.onchange` cho cả
            // `set_value` ⇒ phải chặn `_on_param_edited()` đánh dấu "kết quả
            // CŨ" oan (mở dialog sạch lại tự tính lại giá).
            this._programmatic_param_set = true;
            try {
                ctrl.set_value(value);
            } finally {
                this._programmatic_param_set = false;
            }
        };
        const keys = alumglass.quotation.variable_keys(m);
        const existingValue = (keyName) => (keys[keyName] && existing[keys[keyName]])
            ? existing[keys[keyName]] : "";
        if (!m || !m.bom_code) {
            set("al_bom_name", existingValue("bom_name"));
            set("al_accessory_brand", existingValue("accessory_brand"));
            set("al_accessory_set", existingValue("accessory_set"));
            set("al_profile_system", existingValue("profile_system"));
            set("al_cost_template", existingValue("cost_template"));
            set("al_brand", existingValue("brand"));
            this._render_product_header(null);
            return;
        }
        // Editable fields — giá trị Link = code (autoname field:code nên name==code)
        set("al_bom_name", existingValue("bom_name") || m.bom_name || "");
        set("al_accessory_brand", existingValue("accessory_brand") || m.accessory_brand || "");
        set("al_accessory_set", existingValue("accessory_set") || m.accessory_set_code || "");
        set("al_profile_system", existingValue("profile_system") || m.profile_system_code || "");
        set("al_cost_template", existingValue("cost_template") || m.cost_template_code || m.cost_template || "");
        set("al_brand", existingValue("brand") || m.brand || "");
        this._render_product_header(m);
    }

    // CSS nhỏ cho lưới tham số co giãn theo màn hình (dialog rộng, hẹp không vỡ).
    _inject_dialog_styles() {
        try {
            if (!this.dialog || !this.dialog.$wrapper) return;
            if (this.dialog.$wrapper.find("style.al-param-dialog-css").length) return;
            this.dialog.$wrapper.prepend(`<style class="al-param-dialog-css">
                .al-var-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 12px; margin-bottom: 8px; }
                @media (max-width: 768px) { .al-var-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
                @media (max-width: 520px) { .al-var-grid { grid-template-columns: 1fr; } }
                .al-zone-hint { padding: 8px 10px; color: #64748b; background: #f8fafc; border: 1px dashed #d1d5db; border-radius: 6px; font-size: 12px; }
                /* Quy ước thu gọn dùng chung với Pricing Center (cùng lớp/token) */
                .al-pc-collapse-btn { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; border: 1px solid #c9d4dc; border-radius: 6px; background: #fff; color: #12568f; font-size: 11px; font-weight: 600; line-height: 1.4; padding: 2px 8px; white-space: nowrap; cursor: pointer; }
                .al-pc-collapse-btn:hover { background: #eef6fe; }
                .al-pc-collapse-btn:focus-visible { outline: 2px solid #12568f; outline-offset: 2px; }
                .al-pc-collapse-icon { font-size: 12px; line-height: 1; }
                .al-pc-collapse-btn-all { padding: 4px 10px; font-size: 12px; }
                .al-pc-collapsible-head { cursor: pointer; }
                .al-pc-collapsible-head:focus-visible { outline: 2px solid #12568f; outline-offset: 2px; }
                .al-pc-panel-head, .al-collapse-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; cursor: pointer; }
                .al-bom-collapse > summary { list-style: none; }
                .al-bom-collapse > summary::-webkit-details-marker { display: none; }
                .al-bom-collapse.is-collapsed .al-pc-panel-body { display: none; }
                .al-bom-collapse.is-collapsed > summary { border-bottom: 0; }
                details.al-bom-collapse .al-collapse-title { font-weight: 600; color: #1e293b; padding: 6px 8px; background: #f1f5f9; border-radius: 4px; flex: 1 1 auto; }
                .section-head.collapsible { cursor: pointer; }
                .section-head.collapsible .al-pc-collapse-btn { margin-left: auto; }
                .section-head.collapsible:focus-visible { outline: 2px solid #12568f; outline-offset: 2px; }
                .al-collapse-all-bar .al-pc-collapse-btn { min-width: 96px; }
            </style>`);
        } catch (e) { /* chỉ là trang trí — ⛔ được làm hỏng dialog */ }
    }

    // Tải Excel kết quả tính toán preview hiện tại (nút ở footer dialog).
    _download_calc_excel() {
        const result = this._last_result || (() => {
            try { return JSON.parse(this.child_doc.al_bom_result || "null"); } catch (e) { return null; }
        })();
        if (!result || (!result.lines && !result.cost_template)) {
            frappe.show_alert({
                message: __("Chưa có kết quả tính giá — bấm 'Preview tính giá' trước khi tải Excel."),
                indicator: "orange",
            }, 7);
            return Promise.resolve();
        }
        const values = this._collect_row_values();
        const meta = this._bom_meta || {};
        const filename = alumglass.quotation.build_calc_filename(
            values.item_name || meta.item_name || values.item_code || meta.item_code || "");
        const fd = new FormData();
        fd.append("result", JSON.stringify(result));
        fd.append("bom_code", values.al_bom || meta.bom_code || "");
        fd.append("bom_version", values.al_bom_version || "");
        fd.append("item_code", values.item_code || meta.item_code || "");
        fd.append("item_name", values.item_name || meta.item_name || "");
        fd.append("al_bom_vars", values.al_bom_vars || "{}");
        const headers = {};
        if (frappe.csrf_token) headers["X-Frappe-CSRF-Token"] = frappe.csrf_token;
        return fetch("/api/method/alumglass.api.pricing_center.export_calculation_xlsx", {
            method: "POST", headers: headers, body: fd, credentials: "same-origin",
        }).then((resp) => {
            const ct = (resp.headers && resp.headers.get && resp.headers.get("content-type")) || "";
            if (!resp.ok || ct.indexOf("application/json") >= 0) {
                return resp.text().then((txt) => {
                    let msg = __("Không tải được Excel tính toán. Vui lòng thử lại.");
                    try {
                        const data = JSON.parse(txt);
                        if (data && data._server_messages) {
                            const arr = JSON.parse(data._server_messages);
                            const first = arr && arr[0] ? JSON.parse(arr[0]) : null;
                            if (first && first.message) msg = first.message;
                        } else if (data && data.exc_type) {
                            msg = __("Không tải được Excel tính toán. Vui lòng thử lại.");
                        }
                    } catch (e) { /* giữ câu mặc định */ }
                    frappe.show_alert({ message: msg, indicator: "red" }, 7);
                });
            }
            return resp.blob().then((blob) => {
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url; a.download = filename;
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            });
        }).catch(() => {
            frappe.show_alert({
                message: __("Không kết nối được máy chủ để tải Excel. Kiểm tra mạng rồi thử lại."),
                indicator: "red",
            }, 7);
        });
    }

    // ── Header sản phẩm: ảnh + mã sp (A1) ──
    _render_product_header(m) {
        if (!this.dialog) return;
        const ctrl = this.dialog.fields_dict["product_header"];
        if (!ctrl) return;
        const has = m && (m.item_code || m.item_image || m.item_name);
        if (!has) {
            ctrl.set_value(`<div style="display:flex;align-items:center;gap:12px;padding:8px 0;color:#94a3b8;font-size:12.5px;">
                <div style="flex-shrink:0;width:64px;height:64px;border:1px dashed #cbd5e1;border-radius:6px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:10.5px;line-height:1.2;background:#f8fafc;color:#94a3b8;">${__("Chưa có ảnh")}</div>
                <span>${__("Chưa chọn sản phẩm — chọn BOM để xem ảnh và mã sản phẩm")}</span>
            </div>`);
            return;
        }
        const img = m.item_image
            ? `<div style="flex-shrink:0;width:64px;height:64px;border:1px solid #e5e7eb;border-radius:6px;overflow:hidden;background:#f8fafc;">
                <img src="${this._esc_html(m.item_image)}" style="width:100%;height:100%;object-fit:contain;" alt=""></div>`
            : `<div style="flex-shrink:0;width:64px;height:64px;border:1px dashed #cbd5e1;border-radius:6px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:10.5px;line-height:1.2;background:#f8fafc;color:#94a3b8;">${__("Chưa có ảnh")}</div>`;
        const itemCode = m.item_code || "";
        const itemName = m.item_name || "";
        ctrl.set_value(`<div style="display:flex;align-items:center;gap:12px;padding:8px 0;">
            ${img}
            <div style="min-width:0;">
                <div style="font-weight:600;font-size:13px;color:#1e293b;">${this._esc_html(itemName) || "—"}</div>
                <div style="font-size:12px;color:#64748b;">${__("Mã sản phẩm")}: <strong>${this._esc_html(itemCode) || "—"}</strong></div>
            </div>
        </div>`);
    }

    // ── Auto-fill var_type (và options) khi chọn var_name từ Library ──
    _setup_extra_vars_autofill() {
        if (!this.dialog) return;
        const table_field = this.dialog.fields_dict["extra_vars"];
        if (!table_field || !table_field.grid) return;
        const grid = table_field.grid;

        const self = this;
        // Event delegation — bắt cả row mới thêm sau khi refresh
        $(grid.wrapper)
            .off("change.autofill awesomplete-selectcomplete.autofill", "[data-fieldname='var_name']")
            .on("change.autofill awesomplete-selectcomplete.autofill", "[data-fieldname='var_name']", function () {
                const $row = $(this).closest(".grid-row");
                const idx = parseInt($row.attr("data-idx") || "0", 10);
                if (!idx) return;
                const row_doc = (table_field.df.data || [])[idx - 1];
                if (!row_doc || !row_doc.var_name) return;

                frappe.db.get_value("AL Variable Library", row_doc.var_name,
                    ["var_type", "select_options", "link_doctype"], (r) => {
                        if (!r) return;
                        const grid_row = (grid.grid_rows || []).find(gr => gr.idx === idx);
                        const type_ctrl = grid_row && grid_row.fields_dict && grid_row.fields_dict.var_type;
                        const type_label = alumglass.var_type_label(r.var_type || "Data");
                        if (type_ctrl && type_ctrl.set_value) {
                            type_ctrl.set_value(type_label);
                        } else {
                            row_doc.var_type = type_label;
                            if (grid.refresh_row) grid.refresh_row(idx);
                        }
                        // Lưu options phụ vào row (Select/Link dùng lại khi save/preview)
                        row_doc.select_options = r.select_options || "";
                        row_doc.link_doctype = r.link_doctype || "";
                        self._on_param_edited();
                    });
            });

        // Auto-preview khi sửa bất kỳ ô nào trong bảng "Biến mở rộng"
        // (tên biến, kiểu, hoặc giá trị) — event delegation để bắt cả dòng
        // thêm sau. Không cần chờ blur ra khỏi bảng như trước.
        $(grid.wrapper)
            .off("change.al_autopreview awesomplete-selectcomplete.al_autopreview", ".grid-row [data-fieldname]")
            .on("change.al_autopreview awesomplete-selectcomplete.al_autopreview", ".grid-row [data-fieldname]", function () {
                self._on_param_edited();
            });
    }

    // ── Map Variable Set item → Frappe form field ─────────────────
    // Q1b/V6 P10: Pricing Dimension KHÔNG required — user để trống → engine
    // bỏ qua dimension đó khi match giá composite. KHÔNG hardcode tên biến
    // nữa — đọc cờ `is_pricing_dimension` server trả về (từ AL Variable
    // Dimension Mapping, xem api/__init__.py get_bom_meta mục 2c). Áp dụng
    // như nhau cho dimension nhôm lẫn kính, không cần sửa file này khi thêm
    // dimension mới.
    _var_to_field(v, current_val) {
        const optional = !!v.is_pricing_dimension;
        const baseLabel = String(v.var_label || __("Thông số chưa đặt tên")).trim();
        const varName = String(v.var_name || "").trim();
        const safeName = varName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const hasName = !!varName && new RegExp("(^|[^A-Za-z0-9_])" + safeName
            + "($|[^A-Za-z0-9_])").test(baseLabel);
        const showName = varName && baseLabel !== varName && !hasName;
        const base = {
            fieldname: "al_var_" + v.var_name,
            label: __(baseLabel) + (showName ? " [" + varName + "]" : ""),
            default: current_val !== undefined ? current_val : v.default_value,
            reqd: optional ? 0 : (v.is_required || 0),
        };

        switch (v.var_type) {
            case "Float":
                return { ...base, fieldtype: "Float", precision: "1" };
            case "Int":
                return { ...base, fieldtype: "Int" };
            case "Data":
                return { ...base, fieldtype: "Data" };
            case "Select":
                // Q1b: select không bắt buộc → thêm option rỗng "" (bỏ trống được)
                return {
                    ...base,
                    fieldtype: "Select",
                    options: (base.reqd ? "" : "\n") + (v.select_options || ""),
                };
            case "Link":
                return { ...base, fieldtype: "Link", options: v.link_doctype || "" };
            case "Check":
                return { ...base, fieldtype: "Check" };
            case "Currency":
                return { ...base, fieldtype: "Currency" };
            default:
                return { ...base, fieldtype: "Data" };
        }
    }

    // Container của từng vùng biến (HTML field trong _build_dialog_fields).
    _zone_container(fieldname) {
        if (!this.dialog || !this.dialog.fields_dict) return $();
        const field = this.dialog.fields_dict[fieldname];
        return field && field.$wrapper ? field.$wrapper : $();
    }

    // Lấy metadata nhóm biến (group_label/usage/is_system) từ AL Variable
    // Library qua API mới của pricing_center — KHÔNG bắt buộc sửa api/__init__.py.
    // Gọi SAU khi đã vẽ (metadata về muộn), trả về rồi vẽ lại giữ nguyên giá
    // trị người dùng đang nhập. Test Node stub _render_vars_container nên
    // không làm tăng số lượt frappe.call trong các ca đếm lượt gọi.
    _ensure_variable_meta(vars) {
        const names = (vars || []).map(v => v && v.var_name).filter(Boolean);
        if (!names.length) return;
        const key = names.slice().sort().join("|");
        if (this._var_meta_key === key || this._var_meta_pending === key) return;
        if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
        this._var_meta_pending = key;
        const self = this;
        const seq = this._variable_set_seq;
        frappe.call({
            method: "alumglass.api.pricing_center.get_variable_groups",
            args: { variable_names: JSON.stringify(names) },
            callback: (r) => {
                if (seq !== self._variable_set_seq) return;
                self._var_meta_pending = "";
                self._var_meta = (r && r.message) || {};
                self._var_meta_key = key;
                if (self._dialog_open && self._current_vars) {
                    self._render_vars_container(self._current_vars, true);
                }
            },
            error: () => { self._var_meta_pending = ""; },
        });
    }

    // ── Render vùng biến động vào 9 vùng của dialog ──────────────────
    _render_vars_container(vars, preserve_live) {
        const zoneNames = [
            "size_vars_container", "glass_vars_container", "accessory_vars_container",
            "color_vars_container", "system_vars_container", "input_vars_container",
        ];
        const hasAnyZone = zoneNames.some(fn => this._zone_container(fn).length > 0);
        if (!hasAnyZone) return;

        // Chụp giá trị đang nhập TRƯỚC khi xoá control (khi vẽ lại do metadata
        // về muộn) để không mất tham số người dùng vừa gõ.
        const live = { vars: {}, glass: {}, color: {} };
        if (preserve_live) {
            (this._var_controls || []).forEach(({ var_name, ctrl }) => {
                try { live.vars[var_name] = ctrl.get_value(); } catch (e) { /* bỏ qua */ }
            });
            (this._glass_controls || []).forEach(({ rep, ctrl }) => {
                try { live.glass[rep] = ctrl.get_value(); } catch (e) { /* bỏ qua */ }
            });
            (this._color_controls || []).forEach(({ rep, ctrl }) => {
                try { live.color[rep] = ctrl.get_value(); } catch (e) { /* bỏ qua */ }
            });
        }

        // Hủy controls cũ (khi đổi BOM → re-render)
        this._var_controls = [];
        this._glass_controls = [];
        this._glass_pending_recalc = false;
        this._color_controls = [];
        this._glass_applied_signature = alumglass.glass_pick.glass_signature([]);
        zoneNames.forEach((fn) => this._zone_container(fn).empty());

        const existing = this._parse_existing();
        const varKeys = alumglass.quotation.variable_keys(this._bom_meta);
        if (preserve_live) {
            Object.keys(live.vars).forEach((k) => { existing[k] = live.vars[k]; });
            if (Object.keys(live.glass).length && varKeys.glass_map) {
                existing[varKeys.glass_map] = Object.assign(
                    {}, existing[varKeys.glass_map] || {}, live.glass);
            }
            if (Object.keys(live.color).length && varKeys.color_map) {
                existing[varKeys.color_map] = Object.assign(
                    {}, existing[varKeys.color_map] || {}, live.color);
            }
        }

        const glassGroups = (this._bom_meta && Array.isArray(this._bom_meta.glass_groups))
            ? this._bom_meta.glass_groups : [];
        const hasGlassGroups = glassGroups.length > 0;
        const colorGroups = (this._bom_meta && Array.isArray(this._bom_meta.color_groups))
            ? this._bom_meta.color_groups : [];
        const hasColorGroups = colorGroups.length > 0;

        const groups = alumglass.quotation.group_variables_for_dialog(
            vars || [], this._bom_meta, this._var_meta);

        // Lấy metadata nhóm biến (nếu chưa có) — vẽ trước bằng fallback.
        this._ensure_variable_meta(vars);

        // Chưa có Variable Set / chưa chọn BOM → hướng dẫn (dùng bảng Biến mở rộng)
        if (!(vars && vars.length) && !hasGlassGroups && !hasColorGroups) {
            const hasBom = !!this.child_doc.al_bom;
            this._zone_container("input_vars_container").html(`<div class="al-zone-hint" style="padding:16px;text-align:center;">
                <p style="margin:0 0 4px;font-size:14px;">${hasBom ? __("BOM này chưa có bộ tham số.") : __("Chọn BOM ở trên để bắt đầu")}</p>
                <p style="margin:0;font-size:12px;">${hasBom ? __("Dùng bảng 'Biến mở rộng' bên dưới để thêm tham số.") : __("Hệ thống sẽ tự sinh các ô tham số từ bộ tham số của BOM.")}</p>
            </div>`);
            return;
        }

        // Vẽ 1 nhóm biến thành lưới control.
        const renderVarGrid = ($container, list, emptyHint) => {
            if (!$container || !$container.length) return;
            if (!list || !list.length) {
                $container.html(`<div class="al-zone-hint">${emptyHint}</div>`);
                return;
            }
            const $grid = $('<div class="al-var-grid"></div>');
            $container.empty().append($grid);
            list.forEach(v => {
                const val = existing[v.var_name] !== undefined ? existing[v.var_name] : v.default_value;
                const df = this._var_to_field(v, val);
                if (df) this._make_var_control($grid, v, df);
            });
        };

        // (4) Tham số kích thước
        renderVarGrid(this._zone_container("size_vars_container"), groups.size,
            __("Chưa có tham số kích thước riêng cho BOM này."));

        // (5) Kính theo vị trí (glass_groups) — N selector Link → AL Glass Master
        const $glassZone = this._zone_container("glass_vars_container");
        if (hasGlassGroups) {
            const glassMap = (varKeys.glass_map && existing[varKeys.glass_map]) || {};
            this._glass_pending_recalc = false;
            const appliedEntries = [];
            const $grid = $('<div class="al-var-grid"></div>');
            $glassZone.empty().append($grid);
            glassGroups.forEach((g, glassIndex) => {
                const rep = g.rep || "";
                if (!rep) return;
                const isRepGlass = alumglass.glass_pick.is_representative(g);
                const globalGlass = (!isRepGlass && varKeys.glass_override)
                    ? (existing[varKeys.glass_override] || "") : "";
                const savedChoice = glassMap[rep] || g.saved || globalGlass || "";
                const init = alumglass.glass_pick.initial(g, savedChoice);
                if (init.source === "pending") this._glass_pending_recalc = true;
                const groupLabel = alumglass.glass_pick.group_label(g, glassIndex);
                // Ô chọn mã kính THỰC TẾ (AL Glass Master) — bỏ hẳn query kính
                // đại diện theo Item cũ: BOM chỉ cho biết vị trí, mã thật do
                // người dùng chọn để engine tra keo/nẹp/giá.
                const df = {
                    fieldname: "al_glass_" + String(rep).replace(/[^A-Za-z0-9_]/g, "_"),
                    fieldtype: "Link",
                    options: alumglass.glass_pick.link_doctype(g),
                    label: groupLabel,
                    default: init.set_value ? init.code : "",
                    get_display: (val) => alumglass.glass_pick.option_label(g, val),
                };
                const $cell = $('<div style="min-width:0;"></div>');
                $grid.append($cell);
                const ctrl = frappe.ui.form.make_control({ df, parent: $cell[0], only_input: false });
                ctrl.make_input();
                ctrl.refresh();
                if (init.set_value && init.code !== "") ctrl.set_value(init.code);
                let priceForInitial = alumglass.glass_pick.price_for_initial(init.code, g);
                if (init.source === "invalid") {
                    priceForInitial = {
                        state: "invalid",
                        message: init.message || String(g.status_message || g.price_note || "").trim(),
                    };
                }
                const initLabel = alumglass.glass_pick.option_label(g, init.code);
                const initName = (initLabel && initLabel !== String(init.code || "").trim())
                    ? initLabel : "";
                const entry = {
                    rep, ctrl, group: g, label: groupLabel,
                    source: init.source,
                    display_code: init.code,
                    display_name: initName,
                    price_info: {},
                    placeholder_code: init.is_glass_master === false ? init.code : "",
                    is_glass_master: init.is_glass_master,
                    is_representative_glass: isRepGlass,
                    status_message: init.message || "",
                };
                this._glass_controls.push(entry);
                appliedEntries.push({
                    rep,
                    code: alumglass.glass_pick.applied_code(g),
                });
                entry.$status = $('<div class="al-glass-status" style="margin-top:2px;font-size:11px;line-height:1.35;"></div>');
                entry.$price = $('<div class="al-glass-price" style="margin-top:1px;font-size:11px;line-height:1.35;"></div>');
                $cell.append(entry.$status).append(entry.$price);
                if (init.set_value && priceForInitial === null) {
                    this._fetch_glass_price(entry, init.code, init.source);
                } else {
                    this._render_glass_state(entry, { source: init.source, price: priceForInitial });
                }
            });
            this._glass_applied_signature = alumglass.glass_pick.glass_signature(appliedEntries);
        } else {
            $glassZone.html(`<div class="al-zone-hint">${__("Chọn BOM có cấu hình kính theo vị trí để chọn loại kính cho từng vị trí.")}</div>`);
        }

        // (6) Tham số phụ kiện (nhóm biến phụ kiện nếu metadata có)
        renderVarGrid(this._zone_container("accessory_vars_container"), groups.accessory,
            __("Chưa có tham số phụ kiện riêng — bộ phụ kiện chọn ở mục «Cấu hình BOM», hoặc thêm biến nhóm Phụ kiện trong Thư viện biến."));

        // Màu sắc theo vị trí (color_groups) + biến nhóm màu (nếu có)
        const $colorZone = this._zone_container("color_vars_container");
        if (hasColorGroups) {
            const colorMap = (varKeys.color_map && existing[varKeys.color_map]) || {};
            const colorVarNames = (this._current_vars || []).filter((v) => v
                && (v.is_color_link || v.ui_role === "color" || v.zone === "color"))
                .map((v) => v.var_name).filter(Boolean);
            const byCategory = {};
            const catOrder = [];
            colorGroups.forEach(g => {
                const key = g.category_label || __("Khác");
                if (!byCategory[key]) { byCategory[key] = []; catOrder.push(key); }
                byCategory[key].push(g);
            });
            $colorZone.empty();
            catOrder.forEach(catLabel => {
                $colorZone.append(`<div style="font-size:11px;color:#64748b;font-weight:600;
                    margin:4px 0 4px;text-transform:uppercase;letter-spacing:.02em;">${alumglass.esc(catLabel)}</div>`);
                const $subGrid = $('<div class="al-var-grid"></div>');
                $colorZone.append($subGrid);
                byCategory[catLabel].forEach((g, colorIndex) => {
                    const rep = g.rep || "";
                    if (!rep) return;
                    let globalColor = "";
                    for (let ci = 0; ci < colorVarNames.length; ci += 1) {
                        const v = existing[colorVarNames[ci]];
                        if (v !== undefined && v !== null && String(v).trim() !== "") {
                            globalColor = String(v).trim();
                            break;
                        }
                    }
                    // Màu: KHÔNG lọc màu đại diện — cho chọn/nhập tự do mọi màu
                    // trong danh mục (bỏ bộ lọc màu đại diện cũ).
                    const current = colorMap[rep] || g.saved || g.effective_code
                        || globalColor || g.default || "";
                    const colorLabel = String(g.label || g.category_label
                        || __("Màu {0}", [colorIndex + 1]));
                    const colorDoctype = String((this._bom_meta && this._bom_meta.color_doctype)
                        || "AL Color Standard");
                    const colorQuery = String((this._bom_meta && this._bom_meta.color_query) || "");
                    const df = {
                        fieldname: "al_color_" + String(rep).replace(/[^A-Za-z0-9_]/g, "_"),
                        fieldtype: "Link",
                        options: colorDoctype,
                        label: colorLabel,
                        default: current,
                    };
                    if (colorQuery) df.get_query = () => ({ query: colorQuery });
                    const $cell = $('<div style="min-width:0;"></div>');
                    $subGrid.append($cell);
                    const ctrl = frappe.ui.form.make_control({ df, parent: $cell[0], only_input: false });
                    ctrl.make_input();
                    ctrl.refresh();
                    if (current !== undefined && current !== null && current !== "") ctrl.set_value(current);
                    this._color_controls.push({ rep, ctrl });
                });
            });
            if (groups.color.length) {
                const $grid = $('<div class="al-var-grid"></div>');
                $colorZone.append($grid);
                groups.color.forEach(v => {
                    const val = existing[v.var_name] !== undefined ? existing[v.var_name] : v.default_value;
                    const df = this._var_to_field(v, val);
                    if (df) this._make_var_control($grid, v, df);
                });
            }
        } else if (groups.color.length) {
            renderVarGrid($colorZone, groups.color, "");
        } else {
            $colorZone.html(`<div class="al-zone-hint">${__("BOM chưa khai màu theo vị trí.")}</div>`);
        }

        // (7a) Biến hệ thống (hiển thị cho phép chỉnh sửa) + nút khôi phục mặc định
        const $sysZone = this._zone_container("system_vars_container");
        renderVarGrid($sysZone, groups.system,
            __("BOM này không dùng biến hệ thống."));
        if (groups.system.length) {
            const self = this;
            const $reset = $(`<button class="btn btn-xs btn-default" style="margin-top:6px;">
                ↺ ${__("Khôi phục mặc định biến hệ thống")}</button>`);
            $reset.on("click", function () {
                groups.system.forEach(v => {
                    const item = self._var_controls.find(c => c.var_name === v.var_name);
                    if (item && item.ctrl && item.ctrl.set_value) {
                        item.ctrl.set_value(v.default_value != null ? v.default_value : "");
                    }
                });
                frappe.show_alert({ message: __("Đã khôi phục mặc định biến hệ thống"), indicator: "green" });
            });
            $sysZone.append($reset);
        }

        // (7b) Biến đầu vào còn lại
        renderVarGrid(this._zone_container("input_vars_container"), groups.input,
            __("Chưa có biến đầu vào khác cho BOM này."));

        // Gắn auto-preview cho MỌI control vừa tạo ở trên (kính + màu + biến).
        this._bind_auto_preview_listeners();

        // Có mã kính khác mã server đã tính (VD vừa Lưu) → tự tính lại giá.
        if (this._glass_pending_recalc && this._dialog_ready) {
            this._glass_pending_recalc = false;
            this._schedule_auto_preview();
        }
    }

    // ── Tạo 1 control biến động bằng make_control (pattern eupapp) ──
    _make_var_control($grid, v, df) {
        const $cell = $('<div style="min-width:0;"></div>');
        $grid.append($cell);

        const ctrl = frappe.ui.form.make_control({
            df: df,
            parent: $cell[0],
            only_input: false,
        });
        ctrl.make_input();
        ctrl.refresh();

        // Set giá trị hiện tại sau khi render
        const val = df.default;
        if (val !== undefined && val !== null && val !== "") {
            ctrl.set_value(val);
        }

        this._var_controls.push({ var_name: v.var_name, ctrl });
    }

    // ── Nạp extra_vars từ al_bom_vars hiện có vào Table field ──────
    _populate_extra_vars() {
        if (!this.dialog) return;
        const table_field = this.dialog.fields_dict["extra_vars"];
        if (!table_field) return;

        const existing = this._parse_existing();
        const keys = alumglass.quotation.variable_keys(this._bom_meta);
        const extraKey = keys.extra_vars || "extra_vars";
        const extra = existing[extraKey] && typeof existing[extraKey] === "object"
            ? existing[extraKey] : {};

        const rows = Object.entries(extra).map(([key, val]) => ({
            var_name: key,
            var_type: this._guess_var_type(val),
            var_value: typeof val === "boolean" ? (val ? "1" : "0")
                : (val === undefined || val === null ? "" : String(val)),
        }));

        table_field.df.data = rows;
        if (table_field.grid) table_field.grid.refresh();
    }

    // ── Đoán kiểu biến mở rộng khi đọc lại từ al_bom_vars ─────────
    // Trả NHÃN tiếng Việt (giá trị hiển thị trong cột Kiểu của bảng).
    _guess_var_type(val) {
        if (typeof val === "boolean") return alumglass.var_type_label("Check");
        if (typeof val === "number") {
            return alumglass.var_type_label(Number.isInteger(val) ? "Int" : "Float");
        }
        return alumglass.var_type_label("Data");
    }

    // ── Chuẩn hoá giá trị Link BOM để so sánh ──────────────────────
    // `undefined`/`null` → "" (rỗng), còn lại `String()`. Giữ nguyên hoa/
    // thường vì name của Link `AL BOM` phân biệt hoa/thường như dữ liệu.
    _norm_bom(value) {
        return value === undefined || value === null ? "" : String(value);
    }

    // ── Đổi BOM: re-render vùng biến trong dialog CŨ (không recreate) ──
    _on_bom_change() {
        const bom = this.dialog?.get_value("al_bom");
        if (!bom) return;
        // BOM trên dialog TRÙNG BOM đang giữ của dòng ⇒ ⛔ phải là thao tác
        // đổi BOM: không đánh dấu "đã đổi", không lấy `current_version` đè
        // version của dòng, không nạp lại biến. (Frappe ⛔ bắn `onchange` khi
        // áp `default` — `FieldGroup.make` dùng `set_input`, xem
        // `field_group.js:24-33` + `data.js:244` — nhưng `set_value` lập trình
        // và vài đường khác thì CÓ bắn, nên vẫn phải chặn tại đây.)
        const bomNorm = this._norm_bom(bom);
        if (bomNorm === this._norm_bom(this.child_doc && this.child_doc.al_bom)) return;
        // Đánh dấu người dùng ĐÃ đổi BOM: từ đây `_seed_version_from_row()`
        // ⛔ được chốt version theo dòng (dòng còn mang version BOM CŨ).
        this._bom_changed_in_session = true;
        // Đổi BOM/sản phẩm ⇒ ngữ cảnh tham số mới: tắt cờ "đã bấm tính" để
        // dialog sạch cảnh báo lại cho tới lượt bấm tính/áp dụng kế tiếp.
        this._calc_attempted = false;
        // Kết quả đang nằm trên dòng là của BOM CŨ ⇒ đánh dấu CŨ (⛔ xoá
        // `al_bom_result`). Đặt TRƯỚC lượt nạp mạng: người dùng đóng cửa sổ
        // ngay sau khi đổi BOM vẫn ⛔ thấy số của BOM cũ ở lần mở sau.
        this._mark_result_stale();
        // Tự động set version mới nhất
        frappe.db.get_value("AL BOM", bom, "current_version", r => {
            // Callback của BOM CŨ về SAU (chọn nhanh A→B→A) ⇒ ⛔ được đè lên
            // version của BOM đang chọn: ô `al_bom` trên dialog đã khác `bom`
            // của lượt gọi này. Cùng kiểu chống race như `_load_variable_set`
            // (`_variable_set_seq`). Không có guard: version của B hiện trên
            // dialog trong khi ô BOM hiện A — sai thầm lặng (UX1 2026-11-23).
            if (this._norm_bom(this.dialog?.get_value("al_bom"))
                !== this._norm_bom(bom)) return;
            if (r?.current_version) this.dialog?.set_value("al_bom_version", r.current_version);
        });
        this.child_doc.al_bom = bom;
        this.child_doc.uom = "";
        // Chỉ re-render vùng biến + thông tin BOM — dialog giữ nguyên vị trí/kích thước,
        // không giật, không tạo dialog mới, không reset preview.
        // Đổi BOM → reset về default của BOM mới (bỏ override cũ cho dòng này)
        this._load_variable_set().then(vars => {
            // Lượt nạp đã cũ (người dùng đổi BOM lần nữa) ⇒ bỏ.
            if (vars === null) return;
            // Đổi BOM ⇒ ĐVT sản phẩm theo AL BOM.uom mới (chưa khai ⇒ Bộ).
            this.child_doc.uom = alumglass.product_uom(
                "", this._bom_meta && this._bom_meta.uom);
            this._current_vars = vars;
            this._render_vars_container(vars);
            this._render_bom_info(false);
            this._schedule_auto_preview();
        });
    }

    // ── HTML container chứa vùng biến động ─────────────────────────
    _vars_container() {
        if (!this.dialog) return $();
        const field = this.dialog.fields_dict["vars_container"];
        return field ? field.$wrapper : $();
    }

    // ═══════════════════════════════════════════════════════════════
    // Auto-preview khi đổi tham số (fix gap: dialog KHÔNG tự tính lại
    // giá khi đổi field — trước đây chỉ tính khi bấm nút "🖥️ Preview").
    // Gắn vào: control kính per-line (_glass_controls), control biến
    // (_var_controls), bảng biến mở rộng (extra_vars), field cấu hình
    // (BOM Version/Bom Set/Accessory Set/Profile System/Cost Template/
    // Hãng nhôm — xem onchange trong _build_dialog_fields) và _on_bom_change.
    // Debounce 700ms để tránh gọi server liên tục khi đang gõ số; `_preview_seq`
    // (dùng trong _run_preview/_exec_calculate_bom) đảm bảo kết quả preview CŨ
    // trả về SAU không đè lên kết quả MỚI hơn.
    // ═══════════════════════════════════════════════════════════════
    _schedule_auto_preview() {
        if (!this._dialog_ready || !this.dialog || !this._dialog_open) return;
        this._mark_preview_stale();
        if (!this._debounced_auto_preview) {
            // Debounce tự viết — `frappe.utils.debounce` không huỷ được timer
            // đang treo; nút 💾 Lưu cần huỷ để KHÔNG tính giá 2 lần.
            this._debounced_auto_preview = () => {
                if (this._auto_preview_timer) clearTimeout(this._auto_preview_timer);
                this._auto_preview_timer = setTimeout(() => {
                    this._auto_preview_timer = null;
                    if (this.dialog && this._dialog_open) this._run_preview();
                }, 700);
            };
        }
        this._debounced_auto_preview();
    }

    // ── Người dùng sửa 1 THAM SỐ tính giá (kính/biến/cấu hình/extra vars) ──
    // Một cửa duy nhất cho mọi onchange tham số: đánh dấu kết quả đã lưu trên
    // dòng là CŨ rồi mới lên lịch tính lại. Tách khỏi
    // `_schedule_auto_preview()` vì hàm đó còn được gọi ở các đường KHÔNG
    // phải sửa tham số (mở dialog, chờ kính) — đánh dấu ở đó sẽ báo "cũ" sai.
    _on_param_edited() {
        // `set_value` LẬP TRÌNH (dựng lại vùng cấu hình ở `_render_bom_info`)
        // cũng bắn `onchange` — ⛔ phải thao tác người dùng, ⛔ đánh dấu "cũ".
        if (this._programmatic_param_set) return;
        this._mark_result_stale();
        this._schedule_auto_preview();
    }

    // Đánh dấu kết quả trên DÒNG là cũ. Ghi lên MỌI object của cùng dòng
    // (bản trong `locals` / dòng lưới `frm.doc.items` / `child_doc` của
    // dialog) để mở lại dialog bằng đường nào cũng thấy cờ — mở lại bằng nút
    // form con truyền bản trong `locals`, mở bằng nút trên lưới đọc
    // `frm.doc.items`.
    // ⛔ KHÔNG xoá `al_bom_result`, ⛔ KHÔNG ghi DB.
    _mark_result_stale() {
        const src = this.child_doc || {};
        const cdt = src.doctype || "Quotation Item";
        const cdn = src.name;
        const targets = [];
        const add = (obj) => { if (obj && targets.indexOf(obj) < 0) targets.push(obj); };
        if (cdt && cdn && typeof frappe.get_doc === "function") {
            try { add(frappe.get_doc(cdt, cdn)); } catch (e) { /* bỏ qua */ }
        }
        add(this._find_form_row());
        add(src);
        let any = false;
        targets.forEach((target) => {
            if (alumglass.quotation._mark_row_result_stale(target)) any = true;
        });
        return any;
    }

    // Dòng của dialog còn mang kết quả CŨ (tham số đã đổi, chưa tính lại)?
    // Hỏi cả `child_doc` lẫn dòng THẬT trên form — hai object có thể khác nhau
    // (form con truyền bản trong `locals`).
    _is_result_stale() {
        if (alumglass.quotation._is_row_result_stale(this.child_doc)) return true;
        return alumglass.quotation._is_row_result_stale(this._find_form_row());
    }

    // Có kết quả CŨ đang nằm trên dòng ở trạng thái "Success" — tức là mở
    // panel ra sẽ thấy SỐ CŨ trông y như số thật. Chỉ ca này mới cần tự tính
    // lại khi dialog mở xong; dòng chưa từng có kết quả thì cờ "cũ" vô nghĩa
    // (panel đang hiện lời mời bấm Preview) — ⛔ tự bắn lượt tính giá thừa.
    _has_stale_result() {
        if (!this._is_result_stale()) return false;
        const row = this.child_doc || {};
        return row.al_calc_status === "Success" && !!row.al_bom_result;
    }

    // Báo hiệu "đang chờ tính lại" ngay lập tức (trước khi debounce chạy) mà
    // KHÔNG xoá kết quả preview cũ đang hiển thị — tránh cảm giác dialog "đứng".
    _mark_preview_stale() {
        const $container = this._preview_container();
        if (!$container.length) return;
        // Panel đã hiện ô xám "đang tính lại" (`.al-preview-pending` do
        // `_preview_stale_html` dựng) ⇒ trạng thái đã được nói đúng, đã kèm
        // lối xử lý. Chèn thêm badge ở đây thành HAI dòng ⏳ chồng nhau,
        // hai màu, hai câu khác nhau (UX1 2026-11-23).
        if ($container.find(".al-preview-pending").length) return;
        if ($container.find(".al-preview-stale-badge").length) return;
        // Màu TRUNG TÍNH (xám/xanh nhạt) — đây chỉ là "đang tính lại", ⛔ phải
        // cảnh báo vàng (yêu cầu Owner 2026-12-21: trước khi bấm tính giữ
        // trạng thái không đỏ/vàng).
        $container.prepend(`<div class="al-preview-stale-badge" style="margin-bottom:6px;padding:5px 8px;
            background:#f1f5f9;border:1px solid #cbd5e1;border-radius:4px;font-size:11.5px;color:#475569;">
            ⏳ ${__("Tham số vừa đổi — đang tự động tính lại giá...")}</div>`);
    }

    // Gắn listener auto-preview cho TẤT CẢ control biến + kính hiện có.
    // Gọi lại mỗi lần _render_vars_container chạy (kể cả sau khi đổi BOM) vì
    // controls cũ đã bị huỷ và tạo lại từ đầu.
    _bind_auto_preview_listeners() {
        const self = this;
        const bind = (ctrl) => {
            if (!ctrl || !ctrl.$input) return;
            ctrl.$input
                .off("change.al_autopreview awesomplete-selectcomplete.al_autopreview")
                .on("change.al_autopreview awesomplete-selectcomplete.al_autopreview",
                    () => self._on_param_edited());
        };
        this._var_controls.forEach(({ ctrl }) => bind(ctrl));
        this._glass_controls.forEach(({ ctrl }) => bind(ctrl));
        this._color_controls.forEach(({ ctrl }) => bind(ctrl));
        // Pha 3: đổi mã kính → lấy giá của mã MỚI sau 300ms (khác auto-preview
        // 700ms ở trên: cái đó tính lại cả báo giá). Bind lại sau mỗi lần
        // re-render vùng biến vì controls cũ đã bị huỷ.
        this._glass_controls.forEach(entry => this._bind_glass_price_listener(entry));
    }

    // ── Vẽ lại trạng thái + giá dưới 1 ô kính ────────────────────
    // `state` = { source, price } — price nhận cả dạng phần tử glass_groups
    // lẫn kết quả normalize_price_response. Bỏ `price` ⇒ giữ giá đang hiện.
    _render_glass_state(entry, state) {
        if (!entry) return;
        const pick = alumglass.glass_pick;
        state = state || {};
        const source = state.source || entry.source || "none";
        entry.source = source;
        if (state.price !== undefined) entry.price_info = state.price;
        const info = entry.price_info || {};
        // 1 dòng trạng thái (kèm TÊN kính + lời khuyên đã gộp trong câu).
        const invalidMsg = (info.state === "invalid")
            ? (info.message || pick.price_text(info)) : "";
        const st = invalidMsg
            ? pick.status("invalid", { message: invalidMsg })
            : pick.status(source, {
                code: entry.display_code || "",
                name: entry.display_name || "",
                label: entry.label || "",
                is_glass_master: entry.is_glass_master !== false,
                is_representative_glass: entry.is_representative_glass === true,
            });
        const warningsAllowed = this._calc_attempted === true;
        const missingSelection = !!invalidMsg || pick.is_missing_selection(source, {
            code: entry.display_code || "",
            is_glass_master: entry.is_glass_master !== false,
            is_representative_glass: entry.is_representative_glass === true,
        });
        const toneColor = { ok: "#15803d", warn: "#a16207", muted: "#64748b" }[st.tone] || "#64748b";
        if (entry.$status && entry.$status.length) {
            if (!warningsAllowed && missingSelection) {
                // Chưa bấm tính/áp dụng ⇒ KHÔNG nhắc thiếu/chọn sai kính; để
                // trạng thái trung tính (trống, ⛔ màu vàng/đỏ).
                entry.$status.css("color", "#64748b").text("");
            } else if (!warningsAllowed && st.tone === "warn") {
                // Trạng thái "đang áp dụng" — chỉ là thông tin, dùng màu trung
                // tính thay vì vàng cảnh báo.
                entry.$status.css("color", "#64748b").text(st.text);
            } else {
                entry.$status.css("color", toneColor).text(st.text);
            }
        }
        if (entry.$price && entry.$price.length) {
            const approx = info.approx === true || info.price_approx === true;
            let color = "#334155";
            if (info.state === "error" || info.state === "invalid" || info.state === "unsaved") {
                color = "#b45309";
            } else if (info.state === "loading") {
                color = "#64748b";
            } else if (info.has_price === true) {
                color = approx ? "#a16207" : "#1e293b";
            } else if (info.has_price === false) {
                color = "#b45309";
            }
            // Trước khi bấm tính/áp dụng: giấu cảnh báo/giá lỗi (mã sai, lỗi
            // API/mạng, kính chưa có giá) — chỉ hiện giá hợp lệ/trạng thái
            // trung tính; sau khi bấm mới hiện đầy đủ.
            const hidePrice = !warningsAllowed && (
                info.state === "invalid"
                || info.state === "error"
                || info.has_price === false
            );
            entry.$price.text(hidePrice ? "" : pick.price_text(info))
                .css("color", hidePrice ? "#64748b" : color);
            // Lỗi → dòng giá BẤM ĐƯỢC để thử lại (chọn lại đúng mã cũ không
            // bắn `change`, nên không có chỗ nào khác để thử).
            entry.$price.off("click.al_glassretry");
            if (info.state === "error" && !hidePrice) {
                entry.$price
                    .css({ cursor: "pointer", "text-decoration": "underline" })
                    .attr("title", __("Bấm để thử lại"))
                    .on("click.al_glassretry", () => this._retry_glass_price(entry));
            } else {
                entry.$price.css({ cursor: "", "text-decoration": "" }).removeAttr("title");
            }
        }
    }

    // ── Lấy giá cho 1 mã kính (dùng chung mọi nhánh) ──────────────
    _fetch_glass_price(entry, code, sourceWhenDone) {
        if (!entry || !code) return;
        this._render_glass_state(entry, { source: sourceWhenDone, price: { state: "loading" } });
        const requester = this._glass_price_requester_instance(entry);
        if (!requester) {
            // Dòng chưa lưu (name dạng "new-...") → server chưa có dòng để tra.
            this._render_glass_state(entry, { source: sourceWhenDone, price: { state: "unsaved", standalone: this.standalone } });
            return;
        }
        requester.request(code, (info) => {
            // Người dùng đã đổi sang mã khác trong lúc chờ → bỏ kết quả cũ.
            // So với ĐÚNG mã đã hỏi (server có thể trả mã chuẩn khác mã gõ
            // vào khi người dùng nhập alias/bí danh của cùng 1 kính).
            const current = String(entry.display_code || "").trim();
            if (current !== String(code || "").trim()) return;
            if (info.ok && info.name) entry.display_name = info.name;
            this._render_glass_state(entry, { source: sourceWhenDone, price: info });
        });
    }

    _retry_glass_price(entry) {
        if (!entry) return;
        const code = String((entry.ctrl && entry.ctrl.get_value()) || entry.display_code || "").trim();
        if (!code) return;
        this._fetch_glass_price(entry, code, entry.source || "override");
    }

    // ── Đổi mã kính trên dialog → lấy giá mã mới ──────────────────
    _on_glass_code_change(entry) {
        if (!entry || !entry.ctrl) return;
        const code = String(entry.ctrl.get_value() || "").trim();
        const pick = alumglass.glass_pick;
        if (!code) {
            // Xoá trắng: kính đại diện ⇒ chưa chọn kính thực tế (để trống + nhắc
            // chọn); nhóm cố định cũ giữ mã mặc định của BOM như trước.
            const fb = pick.fallback_after_clear(entry.group, entry.placeholder_code);
            entry.display_code = fb.code;
            const g = entry.group || {};
            const serverCode = pick.applied_code(g);
            entry.display_name = (fb.code && serverCode === fb.code) ? (g.effective_name || "") : "";
            entry.is_glass_master = fb.is_glass_master;
            if (fb.code && fb.is_glass_master) entry.ctrl.set_value(fb.code);
            const price = pick.price_for_initial(fb.code, entry.group);
            if (price === null) {
                this._fetch_glass_price(entry, fb.code, fb.source);
            } else {
                this._render_glass_state(entry, { source: fb.source, price: price });
            }
            return;
        }
        // Mã người dùng nhập/chọn — kiểm & lấy giá qua server (mã không có
        // trong danh mục kính sẽ trả câu tiếng Việt kèm lối xử lý).
        entry.display_code = code;
        const pickedLabel = pick.option_label(entry.group, code);
        entry.display_name = (pickedLabel && pickedLabel !== code) ? pickedLabel : "";
        entry.is_glass_master = true;
        this._fetch_glass_price(entry, code, "override");
    }

    // Mỗi Ô KÍNH có bộ hẹn giờ riêng — dùng chung 1 requester thì 2 ô cùng
    // lấy giá sẽ huỷ lẫn nhau (ô trước treo ở "Đang lấy giá..." mãi mãi).
    _glass_price_requester_instance(entry) {
        if (!entry) return null;
        const name = (this.child_doc && this.child_doc.name) || "";
        if (!name || name.indexOf("new-") === 0) return null;
        if (!entry._price_requester) {
            entry._price_requester = alumglass.glass_pick.make_price_requester({
                quotation_item_name: name,
                // Phase 1.5: trạng thái dialog tại THỜI ĐIỂM hỏi giá (hàm —
                // requester sống suốt dialog, biến/tham số đổi liên tục).
                // Server tra giá theo biến người dùng đang sửa thay vì bản
                // `al_bom_vars` cũ trong DB (preview ⛔ không ghi DB).
                params: () => this._dialog_state_params(),
            });
        }
        return entry._price_requester;
    }

    // Bind "đổi mã kính" với namespace riêng — re-render bind lại không nhân
    // đôi handler. Chọn từ autocomplete thường bắn cả `change` lẫn
    // `awesomplete-selectcomplete`; debounce gộp thành 1 lần gọi.
    _bind_glass_price_listener(entry) {
        if (!entry || !entry.ctrl || !entry.ctrl.$input) return;
        const self = this;
        entry.ctrl.$input
            .off("change.al_glassprice awesomplete-selectcomplete.al_glassprice")
            .on("change.al_glassprice awesomplete-selectcomplete.al_glassprice",
                function () { self._on_glass_code_change(entry); });
    }

    // Huỷ lượt auto-preview đang chờ (timer 700ms).
    _cancel_auto_preview() {
        if (this._auto_preview_timer) {
            clearTimeout(this._auto_preview_timer);
            this._auto_preview_timer = null;
        }
    }

    // Chữ ký lựa chọn kính ĐANG HIỆN trên dialog (mã hiện ở từng ô Link).
    // Xem `alumglass.glass_pick.glass_signature`.
    _glass_current_signature() {
        return alumglass.glass_pick.glass_signature(this._glass_controls || []);
    }

    // "Đã áp dụng": preview tính giá xong → hết trạng thái chờ.
    // `capturedSig` = chữ ký đã CHỤP lúc lượt tính giá đó bắt đầu. Chỉ gắn
    // nhãn khi chữ ký hiện tại vẫn ĐÚNG là chữ ký đó — người dùng đổi kính
    // giữa lúc tính thì kết quả vừa về là của mã CŨ, gắn "Đã áp dụng" sẽ
    // khiến nút 💾 Lưu đóng dialog với giá cũ.
    // Không có ngoại lệ "không rõ chữ ký": mọi lượt đều phải chụp được chữ
    // ký (job nền mở lại từ phiên trước chụp lúc gắn lại listener — xem
    // `_render_preview_panel`). Thiếu tham số ⇒ ⛔ không gắn.
    // Trả true = đã gắn nhãn (rate khớp mã đang hiện), false = chưa.
    _mark_glass_applied(capturedSig) {
        const current = this._glass_current_signature();
        if (!alumglass.glass_pick.should_mark_applied(current, capturedSig)) return false;
        this._glass_applied_signature = current;
        (this._glass_controls || []).forEach(entry => {
            if (entry.source !== "override" && entry.source !== "pending") return;
            entry.source = "applied";
            // Không truyền price → giữ nguyên dòng giá đang hiện.
            this._render_glass_state(entry, {});
        });
        return true;
    }

    // Lượt tính giá vừa xong → chốt trạng thái kính rồi đánh thức chỗ đang
    // chờ (nút 💾 Lưu). Kính đã đổi giữa lượt ⇒ ⛔ không đánh thức mà tính
    // lại NGAY cho mã mới (không chờ debounce 700ms), giữ "Đang áp dụng…".
    // Trả true khi đã chốt xong (rate khớp mã đang hiện).
    _finish_preview_with_glass(capturedSig) {
        if (this._mark_glass_applied(capturedSig)) {
            this._finish_preview_waiters();
            return true;
        }
        this._cancel_auto_preview();
        if (this.dialog && this._dialog_open) {
            this._run_preview(false);
            return false;
        }
        // Dialog đã đóng → không chạy lại được; mở khoá chỗ chờ để nút Lưu thoát.
        this._finish_preview_waiters();
        return false;
    }

    // Có mã kính vừa đổi/xoá mà preview CHƯA chạy xong? (rate còn theo mã cũ)
    // So chữ ký hiện tại với chữ ký của lần tính giá THÀNH CÔNG gần nhất —
    // phủ cả xoá trắng ô kính lẫn đổi kính trong lúc preview đang chạy.
    _needs_glass_recalc() {
        if (!this._glass_controls || !this._glass_controls.length) return false;
        return alumglass.glass_pick.needs_recalc(
            this._glass_current_signature(), this._glass_applied_signature);
    }

    // Chạy preview NGAY (bỏ qua debounce) và chờ xong (tối đa `maxMs`) — dùng
    // cho nút 💾 Lưu: đóng dialog chỉ sau khi rate đã theo mã kính vừa chọn.
    // `skipRun` = đã có lượt tính giá đang chạy dở → chỉ CHỜ, không bắn thêm
    // request thứ 2 cho cùng một thay đổi.
    // ⛔ KHÔNG còn `skipSync`: nút 💾 Lưu chỉ sửa dòng trên FORM, và preview
    // cũng ⛔ không ghi DB ⇒ không có gì phải đồng bộ trước.
    _preview_and_wait(maxMs, skipRun) {
        return new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve();
            };
            const timer = setTimeout(() => {
                // Quá hạn (server treo) → mở khoá để lần Lưu sau không chờ vô ích.
                this._preview_inflight = false;
                finish();
            }, maxMs || 20000);
            this._preview_waiters = this._preview_waiters || [];
            this._preview_waiters.push(finish);
            if (!skipRun) this._run_preview(false);
        });
    }

    // Preview kết thúc (thành công HAY lỗi) → đánh thức mọi chỗ đang chờ.
    _finish_preview_waiters() {
        this._preview_inflight = false;
        const list = this._preview_waiters || [];
        this._preview_waiters = [];
        list.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
    }

    // Báo "tính lại không xong" bằng câu người-đọc-được (⛔ không phơi lỗi
    // kỹ thuật). Câu nằm ở `glass_pick.RECALC_FAILED_MESSAGE` để test được.
    _alert_recalc_failed() {
        frappe.show_alert({
            message: alumglass.glass_pick.RECALC_FAILED_MESSAGE,
            indicator: "orange",
        }, 10);
    }

    // Nút 💾 Lưu: cập nhật dòng Quotation Item TRÊN FORM + đánh dấu báo giá
    // "có thay đổi". ⛔ KHÔNG ghi DB — DB chỉ được ghi khi người dùng bấm
    // Lưu Quotation (yêu cầu Owner 2026-11-21:
    // "lưu dialog phải ghi xuống dòng quotation item, lưu phiếu mới lưu vào db").
    // Ngoại lệ DUY NHẤT là nhánh cần tính lại giá kính: server đọc
    // `al_bom_vars` từ DB nên `_run_preview` vẫn sync dòng xuống DB trước khi
    // gọi engine (yêu cầu kỹ thuật của engine, không phải "lưu báo giá").
    // BOM đang chọn trên dialog để Áp dụng — rỗng ⇒ chặn (⛔ lặng lẽ giữ BOM
    // cũ khi người dùng vừa xoá trắng ô BOM).
    // Trả `null` khi dialog KHÔNG có ô BOM đọc được (object giả/đã đóng) để
    // bên gọi giữ hành vi cũ; trả chuỗi (kể cả "") khi đọc được ô thật.
    _bom_for_apply() {
        const dlg = this.dialog;
        if (!dlg) return null;
        const hasField = !!(dlg.fields_dict && dlg.fields_dict.al_bom)
            || typeof dlg.get_value === "function";
        if (!hasField) return null;
        const val = this._dialog_field_value("al_bom");
        if (val === undefined) return null;
        return String(val || "").trim();
    }

    // Bật/tắt trạng thái bận của nút chính; nhớ nhãn gốc để MỌI nhánh (thành
    // công/thất bại) đều khôi phục được — tránh nút kẹt "Đang tính giá...".
    _set_primary_busy(busy) {
        const $btn = (this.dialog && typeof this.dialog.get_primary_btn === "function")
            ? this.dialog.get_primary_btn() : null;
        if (!$btn || !$btn.length) {
            this._primary_waiting = !!busy;
            return $btn;
        }
        if (busy) {
            this._primary_waiting = true;
            if (this._primary_label_original === undefined) {
                this._primary_label_original = $btn.text();
            }
            $btn.prop("disabled", true).text(__("Đang tính giá..."));
        } else {
            this._primary_waiting = false;
            const original = this._primary_label_original !== undefined
                ? this._primary_label_original
                : (this.standalone
                    ? __("Áp dụng vào dòng đang tính")
                    : __("Áp dụng vào dòng"));
            this._primary_label_original = undefined;
            $btn.prop("disabled", false).text(original);
        }
        return $btn;
    }

    // Preview kết thúc khi KHÔNG có nút chính nào đang chờ (vd bấm «Preview
    // tính giá» thủ công) ⇒ vẫn nhả trạng thái bận phòng nút kẹt từ lượt trước.
    _clear_primary_busy_if_idle() {
        if (!this._primary_waiting) this._set_primary_busy(false);
    }

    // F3 — kết quả tính giá gần nhất còn lỗi lựa chọn phụ kiện (khoá
    // `phu_kien_*` trong `errors.bom_items`) ⇒ chặn "Áp dụng vào dòng" để
    // ⛔ ghi giá thiếu phụ kiện xuống dòng; người dùng sửa ở mục «Tham số
    // phụ kiện» rồi tính lại.
    _accessory_selection_block_message(result) {
        return alumglass.quotation._accessory_selection_block_message(result) || null;
    }

    _accessory_selection_result_for_guard() {
        if (this._last_result) return this._last_result;
        const raw = this.child_doc && this.child_doc.al_bom_result;
        if (!raw) return null;
        if (typeof raw === "object") return raw;
        try { return JSON.parse(raw); } catch (e) { return null; }
    }

    _block_accessory_apply(result) {
        const message = this._accessory_selection_block_message(
            result || this._accessory_selection_result_for_guard());
        if (!message) return false;
        frappe.show_alert({ message: message, indicator: "orange" }, 8);
        return true;
    }

    // Các biến phụ kiện BẮT BUỘC đang để trống trên dialog (nhóm «Phụ kiện»,
    // `is_required`, không phải biến hệ thống). Dùng để:
    //   · KHÔNG tự chạy auto-preview khi còn thiếu lựa chọn (mở dialog không
    //     dội cảnh báo đỏ; người dùng chỉ chọn ở mục «Tham số phụ kiện»),
    //   · CHẶN nút «Áp dụng vào dòng» ngay từ đầu kèm lời hướng dẫn cam.
    // `_current_vars` rỗng (chưa nạp Variable Set) ⇒ trả [] để ⛔ chặn oan;
    // nơi khác (guard F3 theo kết quả đã lưu) vẫn phụ trách chặn.
    _missing_accessory_selections() {
        const vars = this._current_vars || [];
        if (!vars.length) return [];
        const varMeta = this._var_meta || {};
        const ctrlByVar = {};
        (this._var_controls || []).forEach(({ var_name, ctrl }) => {
            if (var_name) ctrlByVar[var_name] = ctrl;
        });
        let collected = null;
        const valueOf = (var_name) => {
            const ctrl = ctrlByVar[var_name];
            if (ctrl && typeof ctrl.get_value === "function") {
                try { return ctrl.get_value(); } catch (e) { /* coi như trống */ }
            }
            // Không có control đọc được ⇒ thử giá trị đã thu thập từ dialog.
            if (collected === null) {
                try { collected = this._collect_vars() || {}; } catch (e) { collected = {}; }
            }
            return collected[var_name];
        };
        const missing = [];
        const seen = {};
        // Chỉ xét biến THUỘC VÙNG hiển thị «Tham số phụ kiện» (bỏ biến ẩn như
        // `accessory_set`/`glass_master` — chúng không có ô chọn ở vùng này).
        const accessoryVars = alumglass.quotation.group_variables_for_dialog(
            vars, this._bom_meta || null, varMeta).accessory || [];
        accessoryVars.forEach((v) => {
            if (!v || !v.var_name || seen[v.var_name]) return;
            seen[v.var_name] = true;
            const required = v.is_required === true || Number(v.is_required) === 1;
            if (!required) return;
            const zone = alumglass.quotation.classify_variable_zone(v, varMeta);
            if (zone !== "accessory") return;
            const val = valueOf(v.var_name);
            if (val === undefined || val === null || String(val).trim() === "") {
                missing.push(v);
            }
        });
        return missing;
    }

    // Nhãn các ô còn thiếu → «Loại khóa», «Loại bản lề» và «Loại tay nắm».
    _missing_accessory_names_text(missing) {
        const labels = (missing || []).map((v) => String(
            (v && (v.var_label || v.var_name)) || "").trim()).filter(Boolean);
        return this._quoted_names_text(labels);
    }

    _quoted_names_text(labels) {
        const list = (labels || []).map((label) => String(label || "").trim()).filter(Boolean);
        if (!list.length) return "";
        const quoted = list.map((label) => "«" + label + "»");
        if (quoted.length === 1) return quoted[0];
        if (quoted.length === 2) return quoted[0] + " và " + quoted[1];
        return quoted.slice(0, -1).join(", ") + " và " + quoted[quoted.length - 1];
    }

    // Bật cờ "người dùng đã bấm tính toán/áp dụng" rồi vẽ lại trạng thái các ô
    // kính để cảnh báo thiếu/chọn sai hiện ra (trước đó đã bị ẩn — yêu cầu
    // Owner 2026-12-21). Idempotent.
    _mark_calc_attempted() {
        if (this._calc_attempted === true) return;
        this._calc_attempted = true;
        (this._glass_controls || []).forEach((entry) => {
            if (!entry) return;
            try {
                this._render_glass_state(entry, { source: entry.source });
            } catch (e) { /* trang trí — ⛔ làm hỏng thao tác */ }
        });
    }

    // Các biến BẮT BUỘC (không phải phụ kiện — nhánh phụ kiện có guard riêng)
    // đang để trống trên dialog. Chỉ xét biến có ô nhập thật (`_var_controls`)
    // để ⛔ báo oan biến ẩn/không render.
    _missing_required_variables() {
        const vars = this._current_vars || [];
        if (!vars.length) return [];
        const varMeta = this._var_meta || {};
        const ctrlByVar = {};
        (this._var_controls || []).forEach(({ var_name, ctrl }) => {
            if (var_name) ctrlByVar[var_name] = ctrl;
        });
        const missing = [];
        const seen = {};
        vars.forEach((v) => {
            if (!v || !v.var_name || seen[v.var_name]) return;
            seen[v.var_name] = true;
            if (v.is_pricing_dimension) return;
            const required = v.is_required === true || Number(v.is_required) === 1;
            if (!required) return;
            const zone = alumglass.quotation.classify_variable_zone(v, varMeta);
            if (zone === "accessory" || zone === "system") return;
            const ctrl = ctrlByVar[v.var_name];
            if (!ctrl) return;
            let val;
            try { val = typeof ctrl.get_value === "function" ? ctrl.get_value() : undefined; }
            catch (e) { val = undefined; }
            if (val === undefined || val === null || String(val).trim() === "") {
                missing.push(v);
            }
        });
        return missing;
    }

    // Các ô kính đang thiếu kính thực tế hoặc mã kính không hợp lệ.
    // Trả [{ entry, kind: "missing" | "invalid", label }].
    _glass_input_issues() {
        const pick = alumglass.glass_pick;
        const out = [];
        (this._glass_controls || []).forEach((entry, idx) => {
            if (!entry) return;
            const group = entry.group || {};
            let code = "";
            try {
                code = String((entry.ctrl && typeof entry.ctrl.get_value === "function"
                    && entry.ctrl.get_value()) || "").trim();
            } catch (e) { code = ""; }
            if (!code) code = String(entry.display_code || "").trim();
            const isRep = entry.is_representative_glass === true
                || pick.is_representative(group);
            const info = entry.price_info || {};
            const label = String(entry.label || "").trim()
                || pick.group_label(group, idx);
            if (isRep && !code) {
                out.push({ entry, kind: "missing", label });
                return;
            }
            const invalid = entry.source === "invalid"
                || info.state === "invalid"
                || (entry.is_glass_master === false && !!code && !isRep);
            if (code && invalid) {
                out.push({ entry, kind: "invalid", label });
            }
        });
        return out;
    }

    // Mô tả các thông tin còn thiếu (biến bắt buộc + kính) dạng câu ngắn
    // người-đọc-được, dùng chung cho cảnh báo khi bấm tính/áp dụng.
    _missing_input_parts() {
        const parts = [];
        const vars = this._missing_required_variables();
        if (vars.length) {
            parts.push(__("nhập {0}", [this._missing_accessory_names_text(vars)]));
        }
        const glass = this._glass_input_issues();
        const missingGlass = glass.filter((i) => i.kind === "missing")
            .map((i) => i.label);
        const invalidGlass = glass.filter((i) => i.kind === "invalid")
            .map((i) => i.label);
        if (missingGlass.length) {
            parts.push(__("chọn kính thực tế cho vị trí {0}", [
                this._quoted_names_text(missingGlass)]));
        }
        if (invalidGlass.length) {
            parts.push(__("chọn lại mã kính hợp lệ cho vị trí {0}", [
                this._quoted_names_text(invalidGlass)]));
        }
        return parts;
    }

    // Chặn «Áp dụng vào dòng» khi còn biến bắt buộc/kính chưa nhập (kèm tên
    // ô cần nhập). Nhánh phụ kiện có guard riêng chạy trước để giữ nguyên câu.
    _block_missing_inputs_apply() {
        const parts = this._missing_input_parts();
        if (!parts.length) return false;
        frappe.show_alert({
            message: __("Chưa áp dụng được — còn thiếu thông tin: {0}. Bổ sung rồi bấm lại.", [parts.join("; ")]),
            indicator: "orange",
        }, 8);
        return true;
    }

    // Cảnh báo (không chặn) khi bấm «Preview tính giá» mà còn thiếu thông tin
    // bắt buộc — người dùng thấy ngay cần nhập gì; vẫn gọi server như cũ để
    // các cảnh báo engine (nếu có) hiện đầy đủ.
    _warn_missing_inputs_for_preview() {
        const parts = this._missing_input_parts();
        if (!parts.length) return false;
        frappe.show_alert({
            message: __("Còn thiếu thông tin: {0}. Bổ sung để kết quả tính giá chính xác.", [parts.join("; ")]),
            indicator: "orange",
        }, 8);
        return true;
    }

    // Cục kết quả tính giá có lỗi THIẾU DỮ LIỆU (ngoài nhóm phụ kiện đã có
    // guard riêng) ⇒ chặn áp dụng và báo câu người-đọc-được.
    _block_missing_data_result(result) {
        if (!result || !result.errors) return false;
        if (alumglass.quotation.result_has_accessory_config_error(result)) return false;
        const list = alumglass.quotation.missing_data_errors(result.errors);
        if (!list.length) return false;
        const text = list.map((i) => i.message).filter(Boolean).join(" ");
        if (!text) return false;
        frappe.show_alert({
            message: __("Chưa áp dụng được — còn thiếu thông tin: {0}", [text]),
            indicator: "orange",
        }, 8);
        return true;
    }

    // Lời nhắc TRUNG TÍNH (xám nhạt, ⛔ đỏ, ⛔ icon ⛔) khi còn thiếu lựa
    // chọn phụ kiện — dùng cho panel preview lúc mở dialog / auto-preview
    // bị hoãn vì thiếu lựa chọn.
    _missing_accessory_hint_html(namesText) {
        return alumglass.quotation.accessory_missing_hint_html(namesText);
    }

    // Chặn «Áp dụng vào dòng» khi còn thiếu lựa chọn phụ kiện — cùng câu cam
    // như guard F3 (nêu tên các ô còn thiếu).
    _block_missing_accessory_apply(missing) {
        const namesText = this._missing_accessory_names_text(missing);
        if (!namesText) return false;
        frappe.show_alert({
            message: __("Chưa áp dụng được — bộ phụ kiện đang thiếu lựa chọn. Mở mục «Tham số phụ kiện», chọn {0} rồi tính lại.", [namesText]),
            indicator: "orange",
        }, 8);
        return true;
    }

    // Dòng đang mang trạng thái Failed CÓ PHẢI chỉ vì thiếu lựa chọn phụ
    // kiện không? (Nếu còn lỗi cấu hình bộ phụ kiện khác ⇒ false để vẫn hiện
    // khung đỏ như cũ.)
    _saved_missing_selection_failure() {
        const error = String((this.child_doc && this.child_doc.al_calc_error) || "");
        const raw = this.child_doc && this.child_doc.al_bom_result;
        let result = null;
        if (raw) {
            if (typeof raw === "object") {
                result = raw;
            } else {
                try { result = JSON.parse(raw); } catch (e) { result = null; }
            }
        }
        if (result && alumglass.quotation.result_has_accessory_config_error(result)) {
            return false;
        }
        if (alumglass.quotation.is_accessory_missing_selection_message(error)) return true;
        return !!(result
            && alumglass.quotation.result_has_accessory_missing_selection(result));
    }

    _saved_missing_selection_text() {
        const error = String((this.child_doc && this.child_doc.al_calc_error) || "");
        const fromError = alumglass.quotation.accessory_missing_text_from_error(error);
        if (fromError) return fromError;
        const raw = this.child_doc && this.child_doc.al_bom_result;
        let result = null;
        if (raw) {
            if (typeof raw === "object") {
                result = raw;
            } else {
                try { result = JSON.parse(raw); } catch (e) { result = null; }
            }
        }
        if (!result) return "";
        const split = alumglass.quotation.split_accessory_missing_selection_errors(
            result.errors || null);
        return split.removed ? (split.missingText || "") : "";
    }

    // Trạng thái Failed đã lưu trên dòng có phải chỉ vì THIẾU DỮ LIỆU NGƯỜI
    // DÙNG CHƯA NHẬP (chưa chọn kính / mã kính sai / thiếu biến / thiếu lựa
    // chọn phụ kiện) không? Trước khi bấm tính/áp dụng thì ẩn cảnh báo này.
    // Lỗi cấu hình bộ phụ kiện / lỗi hệ thống trả false để vẫn hiện ngay.
    _saved_failure_is_missing_data() {
        const error = String((this.child_doc && this.child_doc.al_calc_error) || "");
        const raw = this.child_doc && this.child_doc.al_bom_result;
        let result = null;
        if (raw) {
            if (typeof raw === "object") {
                result = raw;
            } else {
                try { result = JSON.parse(raw); } catch (e) { result = null; }
            }
        }
        if (result && alumglass.quotation.result_has_accessory_config_error(result)) {
            return false;
        }
        if (error && alumglass.quotation.is_missing_data_error_text(error)) return true;
        if (!result || !result.errors) return false;
        return alumglass.quotation.missing_data_errors(result.errors).length > 0;
    }

    _on_primary_action() {
        if (this.standalone) return this._on_primary_action_standalone();
        // Người dùng đã chủ động bấm «Áp dụng vào dòng» ⇒ bật cờ cho phép
        // hiện đầy đủ cảnh báo thiếu biến / chưa chọn kính / mã kính sai.
        this._mark_calc_attempted();
        const bom = this._bom_for_apply();
        if (bom !== null && !bom) {
            frappe.show_alert({
                message: __("Chọn BOM cho dòng này trước khi áp dụng."),
                indicator: "orange",
            }, 7);
            return Promise.resolve();
        }
        // Còn biến bắt buộc / kính chưa nhập ⇒ chặn NGAY kèm tên cần nhập
        // (không ghi dòng, không gọi preview, không đóng dialog).
        if (this._block_missing_inputs_apply()) {
            return Promise.resolve();
        }
        // Còn thiếu lựa chọn phụ kiện bắt buộc ⇒ chặn NGAY (không ghi dòng,
        // không gọi preview, không đóng dialog). Auto-preview cũng đã được
        // hoãn khi thiếu, nên guard theo kết quả cũ bên dưới không còn cơ hội
        // chạy — kiểm ở đây là chốt chính.
        const missingAccessory = this._missing_accessory_selections();
        if (missingAccessory.length
                && this._block_missing_accessory_apply(missingAccessory)) {
            return Promise.resolve();
        }
        // `_save()` CHỈ ghi (form, không DB) và trả thông tin dòng vừa ghi.
        // Thông báo do CHÍNH HÀM NÀY bắn SAU `dialog.hide()` ở cả hai nhánh:
        // bắn trong lúc modal còn mở thì toast bị che, và nhánh phải chờ
        // preview (tới 20s) thì toast 7s hết hạn trước khi người dùng thấy.
        // Các đường gọi `_save()` khác (auto-preview, Preview tính giá)
        // ⛔ không báo — chúng không gọi hàm này.
        // Đọc dấu "kết quả trên dòng đang CŨ" TRƯỚC `_save()`: `_save()` ghi
        // tham số mới xuống dòng, và đường ghi kết quả xoá dấu — đọc sau sẽ
        // mất dấu đúng lúc cần nhất.
        const wasStale = this._is_result_stale();
        // F3: kết quả hiện có còn lỗi lựa chọn phụ kiện ⇒ chặn TRƯỚC khi ghi
        // tham số/kết quả xuống dòng. Kết quả đã cũ thì để lượt tính lại bên
        // dưới quyết định (sửa lựa chọn xong bấm Áp dụng phải tính lại được).
        if (!wasStale
                && this._block_accessory_apply(this._accessory_selection_result_for_guard())) {
            return Promise.resolve();
        }
        if (!wasStale
                && this._block_missing_data_result(this._accessory_selection_result_for_guard())) {
            return Promise.resolve();
        }
        const saved = this._save({ notify: true }) || {};
        // `_save()` ghi qua `frappe.model.set_value`; object trong
        // `frm.doc.items` có thể là object KHÁC ⇒ ghi lại tường minh để lưới
        // và lần Lưu báo giá sau chắc chắn mang tham số vừa sửa. `_save()` đã
        // gọi hàm này; gọi lại là idempotent (cùng nguồn giá trị từ dialog).
        // Kết quả tính giá đang có trong phiên này (nếu đã có lượt tính xong)
        // cũng phải được ghi ĐỦ bộ CÙNG LƯỢT (idempotent — giá trị đã đúng thì
        // `_write_row_field` bỏ qua): thiếu bước này, Lưu báo giá sẽ gửi doc
        // lên với kết quả cũ/rỗng và ghi đè kết quả vừa tính.
        // ⛔ GHI LẠI `_last_result` KHI DÒNG ĐANG ĐÁNH DẤU CŨ: `_last_result`
        // là kết quả của bộ tham số CŨ, còn dòng vừa nhận tham số MỚI. Ghi nó
        // xuống sẽ (a) xoá dấu cũ (mọi đường ghi kết quả đều xoá) và (b) làm
        // số cũ trông y như số thật ở lần mở lại dialog — đúng lỗi Owner
        // 2026-11-23 đi qua cửa "Áp dụng vào dòng". Dòng cũ sẽ được tính lại
        // ngay bên dưới (`mustRecalc`).
        if (this._last_result && !wasStale) this._write_result_to_row(this._last_result, {});
        this._apply_row_to_form();
        // Kiểm hậu điều kiện SAU khi đã ghi xuống dòng (chỉ Console): bấm
        // "Áp dụng" xong mà version trên dialog vẫn khác version đã ghi ⇒ có
        // đường khác đang đè. ⛔ ném, ⛔ chặn thao tác.
        this._warn_version_mismatch();
        // Đánh dấu báo giá có thay đổi + vẽ lại lưới (nút Lưu của form bật).
        if (this.frm) {
            if (typeof this.frm.dirty === "function") this.frm.dirty();
            if (this.frm.refresh_field) this.frm.refresh_field("items");
        }

        const current = this._glass_current_signature();
        // Lượt đang chạy đã chụp ĐÚNG lựa chọn kính HIỆN TẠI chưa? Khác chữ ký
        // nghĩa là kết quả sắp về là của mã CŨ ⇒ phải chạy lượt mới — kể cả khi
        // lựa chọn hiện tại trùng bản đã áp dụng (người dùng đổi đi rồi đổi lại
        // trong lúc lượt cũ đang chạy: rate sắp bị ghi đè bằng mã trung gian).
        const staleInflight = !!(this._glass_controls && this._glass_controls.length)
            && this._preview_inflight
            && alumglass.glass_pick.needs_recalc(current, this._preview_signature);
        // Chốt NGAY — `_needs_glass_recalc()` đọc chữ ký lựa chọn kính HIỆN TẠI.
        // Dòng đang mang kết quả CŨ (tham số vừa đổi) cũng phải tính lại TRƯỚC
        // khi đóng dialog, kể cả khi lựa chọn kính không đổi (ca đổi BOM
        // Version / biến): đóng luôn sẽ để số cũ nằm trên dòng.
        const mustRecalc = wasStale || this._needs_glass_recalc() || staleInflight;

        const self = this;
        if (!mustRecalc) {
            // Không có gì phải tính lại ⇒ đóng NGAY, ⛔ không chờ mạng.
            if (self.dialog) self.dialog.hide();
            // Preview ⛔ KHÔNG ghi DB (phase 1) ⇒ lúc nào cũng còn "chưa lưu
            // vào báo giá", kể cả dòng mới (dòng mới cũng chỉ nằm trên form).
            self._notify_params_applied(saved);
            return Promise.resolve();
        }
        // Huỷ timer auto-preview 700ms đang treo (nếu có) — ta tính giá NGAY,
        // chạy thêm lần nữa là tính 2 lần cho cùng một thay đổi.
        self._cancel_auto_preview();
        const waitOnly = self._preview_inflight && !staleInflight;
        self._set_primary_busy(true);
        // Thứ tự: dòng trên form → preview (params đi kèm request) → đóng.
        // ⛔ Không đồng bộ DB trước: engine nhận tham số từ params.
        return self._preview_and_wait(20000, waitOnly).then(() => {
            // Preview tính lại THẤT BẠI ⇒ chỉ toast cam bên dưới, ⛔ không báo
            // thêm "đã áp dụng" (người dùng sẽ tưởng giá đã đúng tham số mới).
            // Dòng vẫn mang dấu CŨ sau lượt chờ = tính lại không xong (server
            // lỗi / quá 20s / kết quả không về) ⇒ cùng cách xử lý như kính.
            if ((wasStale && self._is_result_stale()) || self._needs_glass_recalc()) {
                // Tính lại KHÔNG xong (server lỗi / quá 20s) ⇒ đóng im lặng sẽ
                // khiến người dùng tưởng giá đã theo tham số mới. Nói rõ trạng
                // thái + đúng việc cần làm (mở lại rồi bấm "Preview tính giá").
                // Dấu cũ GIỮ NGUYÊN trên dòng — lần mở lại vẫn thấy panel ⏳,
                // ⛔ hiện số cũ như số thật.
                self._set_primary_busy(false);
                if (self.dialog) self.dialog.hide();
                self._alert_recalc_failed();
                return;
            }
            if (self._block_accessory_apply(self._accessory_selection_result_for_guard())
                || self._block_missing_data_result(self._accessory_selection_result_for_guard())) {
                self._set_primary_busy(false);
                return;
            }
            self._set_primary_busy(false);
            if (self.dialog) self.dialog.hide();
            // Báo SAU khi đóng — nhánh này có thể đã chờ preview tới 20s nên
            // toast bắn sớm sẽ hết hạn trước khi người dùng thấy.
            // Preview ⛔ không ghi DB ⇒ luôn nhắc "bấm Lưu báo giá".
            self._notify_params_applied(saved);
        }).catch((err) => {
            self._set_primary_busy(false);
            console.error(err);
            self._alert_recalc_failed();
        });
    }

    // Chế độ độc lập: chốt BOM → (tính lại nếu cần) → trả kết quả cho trang
    // Tính giá nhanh qua `options.onApply`, KHÔNG đụng form Quotation hay DB.
    _on_primary_action_standalone() {
        const self = this;
        const failure_message = __("Chưa tính được giá cho tham số hiện tại. Xem thông báo trong mục Kết quả Preview. Sửa tham số được chỉ ra rồi bấm «Áp dụng vào dòng đang tính» lại.");
        this._mark_calc_attempted();
        const bomField = this._bom_for_apply();
        const bom = bomField === null
            ? String((this.child_doc && this.child_doc.al_bom) || "").trim()
            : bomField;
        if (!bom) {
            frappe.show_alert({
                message: __("Chọn BOM cho dòng này trước khi áp dụng."),
                indicator: "orange",
            }, 7);
            return Promise.resolve();
        }
        if (this._block_missing_inputs_apply()) {
            return Promise.resolve();
        }
        const missingAccessory = this._missing_accessory_selections();
        if (missingAccessory.length
                && this._block_missing_accessory_apply(missingAccessory)) {
            return Promise.resolve();
        }
        const wasStale = this._is_result_stale();
        if (!wasStale
                && this._block_accessory_apply(this._accessory_selection_result_for_guard())) {
            return Promise.resolve();
        }
        if (!wasStale
                && this._block_missing_data_result(this._accessory_selection_result_for_guard())) {
            return Promise.resolve();
        }
        const saved = this._save({ notify: true }) || {};
        const current = this._glass_current_signature();
        const staleInflight = !!(this._glass_controls && this._glass_controls.length)
            && this._preview_inflight
            && alumglass.glass_pick.needs_recalc(current, this._preview_signature);
        const hasFresh = !!this._last_result
            && !wasStale
            && !this._needs_glass_recalc()
            && this.child_doc.al_calc_status === "Success";
        const mustPreview = !hasFresh || staleInflight;

        const finish = () => {
            // Mọi nhánh (thành công/thất bại) phải khôi phục nút chính: nếu
            // không, lỗi tính giá xong người dùng kẹt với nút disabled.
            this._set_primary_busy(false);
            const result = this._last_result;
            if (!result || this.child_doc.al_calc_status !== "Success"
                || (wasStale && this._is_result_stale()) || this._needs_glass_recalc()) {
                frappe.show_alert({
                    message: failure_message,
                    indicator: "red",
                }, 8);
                return;
            }
            if (this._block_accessory_apply(result)) return;
            if (this._block_missing_data_result(result)) return;
            const payload = this._build_apply_payload(saved, result);
            if (typeof this.options.onApply === "function") {
                try { this.options.onApply(payload); } catch (e) { console.error(e); }
            }
            if (this.dialog) this.dialog.hide();
        };

        if (!mustPreview) {
            finish();
            return Promise.resolve();
        }
        this._cancel_auto_preview();
        const waitOnly = this._preview_inflight && !staleInflight;
        this._set_primary_busy(true);
        return this._preview_and_wait(20000, waitOnly).then(finish).catch((err) => {
            this._set_primary_busy(false);
            console.error(err);
            frappe.show_alert({ message: failure_message, indicator: "red" }, 8);
        });
    }

    // Gói kết quả cho trang Tính giá nhanh (chỉ dữ liệu người-đọc-được + tham
    // số khớp cấu trúc Quotation Item để lưu báo giá sau này).
    _build_apply_payload(saved, result) {
        saved = saved || {};
        const values = this._collect_row_values();
        const vars = this._collect_vars();
        const meta = this._bom_meta || {};
        const keys = alumglass.quotation.variable_keys(meta);
        const totals = alumglass.quotation.extract_preview_totals(result);
        const sizes = [];
        const varMeta = this._var_meta || {};
        const roles = alumglass.quotation.variable_roles(meta);
        const roleSizeNames = {};
        roles.size_vars.concat([roles.width, roles.height]).forEach((name) => {
            if (name) roleSizeNames[name] = 1;
        });
        const fieldByVar = {};
        this._var_controls.forEach(({ var_name, ctrl }) => { fieldByVar[var_name] = ctrl; });
        (this._current_vars || []).forEach((v) => {
            const isSizeZone = alumglass.quotation.classify_variable_zone(v, varMeta) === "size";
            const isSizeRole = !!(v && v.var_name && roleSizeNames[v.var_name]);
            if (!isSizeZone && !isSizeRole) return;
            const ctrl = fieldByVar[v.var_name];
            let val;
            try { val = ctrl ? ctrl.get_value() : vars[v.var_name]; } catch (e) { val = vars[v.var_name]; }
            if (val === undefined || val === null || String(val).trim() === "") return;
            sizes.push({
                var_name: v.var_name,
                ui_role: v.ui_role || "",
                label: v.var_label || v.var_name,
                value: val,
                // Đơn vị đọc từ metadata server (ui_unit), ⛔ đoán theo nhãn/tên.
                unit: String(v.ui_unit || v.unit || "").trim(),
            });
        });
        let paramsText = sizes.map(s => `${s.label}: ${s.value}${s.unit ? " " + s.unit : ""}`).join(" · ");
        if (!paramsText) {
            const labelByVar = {};
            (this._current_vars || []).forEach((v) => {
                if (v && v.var_name) labelByVar[v.var_name] = v.var_label || "";
            });
            const reserved = {};
            Object.keys(keys).forEach((k) => { if (keys[k]) reserved[keys[k]] = 1; });
            reserved[keys.extra_vars || "extra_vars"] = 1;
            const keysWithLabel = Object.keys(vars).filter(k => !reserved[k]
                && !k.startsWith("_") && labelByVar[k]);
            paramsText = keysWithLabel.slice(0, 4)
                .map(k => `${labelByVar[k]}: ${vars[k]}`).join(" · ");
        }
        const glassMap = (keys.glass_map && vars[keys.glass_map]) || {};
        const colorMap = (keys.color_map && vars[keys.color_map]) || {};
        const glassSummaryParts = [];
        const seenGlass = {};
        (meta.glass_groups || []).forEach((g) => {
            if (!g) return;
            const pick = alumglass.glass_pick;
            const code = glassMap[g.rep] || pick.applied_code(g);
            if (!code) return;
            if (pick.is_representative(g) && pick.is_placeholder_code(g, code)) return;
            if (seenGlass[code]) return;
            seenGlass[code] = 1;
            const label = pick.option_label(g, code);
            const effectiveName = (String(g.effective_code || "") === String(code))
                ? (g.effective_name || "") : "";
            const name = effectiveName || ((label && label !== code) ? label : "");
            glassSummaryParts.push(pick.code_label(code, name));
        });
        return {
            item_code: values.item_code || meta.item_code || "",
            item_name: values.item_name || meta.item_name || meta.bom_name || values.al_bom || "",
            item_image: meta.item_image || "",
            product_code: values.item_code || meta.item_code || "",
            al_bom: values.al_bom || "",
            al_bom_version: values.al_bom_version || "",
            al_bom_vars: saved.vars_json || JSON.stringify(vars),
            vars,
            bom_meta: meta,
            qty: Number(this.child_doc.qty) > 0 ? Number(this.child_doc.qty) : 1,
            params_text: paramsText,
            sizes,
            glass_count: Object.keys(glassMap).length,
            color_count: Object.keys(colorMap).length,
            glass_summary: glassSummaryParts.join(", "),
            uom: values.uom || alumglass.product_uom("", meta.uom),
            accessory_brand: values.al_bom ? (this._dialog_field_value("al_accessory_brand") || meta.accessory_brand || "") : "",
            accessory_set: values.al_bom ? (this._dialog_field_value("al_accessory_set") || meta.accessory_set_code || meta.accessory_set_name || "") : "",
            profile_system: this._dialog_field_value("al_profile_system") || meta.profile_system_name || meta.profile_system_code || "",
            cost_template: this._dialog_field_value("al_cost_template") || meta.cost_template_name || meta.cost_template_code || "",
            result,
            result_json: JSON.stringify(result || {}),
            totals,
            unit_price: totals.gia_vat,
            price_before_vat: totals.gia_ban,
        };
    }

    // ── Nguồn giá trị của dòng: DIALOG là số một ───────────────────
    // Đọc giá trị hiện tại của 1 field NGAY TRÊN DIALOG (nguồn sự thật khi
    // người dùng vừa sửa). Chịu được cả 3 tình huống thực tế:
    //   - dialog chưa/không có `get_value` (object giả, dialog đã đóng);
    //   - field KHÔNG nằm trong dialog (Frappe ném TypeError cho fieldname lạ);
    //   - `get_value` ném lỗi ⇒ đọc thẳng `fields_dict[fn].get_value()`.
    // Trả `undefined` = "không đọc được" — bên gọi phải rơi về nguồn khác,
    // ⛔ tuyệt đối không coi "không đọc được" là "rỗng" (sẽ xoá mất giá trị).
    _dialog_field_value(fieldname) {
        const dlg = this.dialog;
        if (!dlg) return undefined;
        let val;
        if (typeof dlg.get_value === "function") {
            try { val = dlg.get_value(fieldname); } catch (e) { val = undefined; }
        }
        if ((val === undefined || val === null) && dlg.fields_dict && dlg.fields_dict[fieldname]
            && typeof dlg.fields_dict[fieldname].get_value === "function") {
            try { val = dlg.fields_dict[fieldname].get_value(); } catch (e) { val = undefined; }
        }
        return val;
    }

    // Cập nhật TÊN THẬT vào object dòng đang giữ (`this.child_doc`).
    //
    // Dòng mới thêm có tên `new-…`; sau khi Lưu báo giá, Frappe đổi tên trong
    // `frm.doc.items` sang tên thật nhưng object dialog (nhất là bản trong
    // `locals` do form con truyền vào) vẫn mang tên cũ. Giữ nguyên ⇒ lần mở
    // sau `_resolve_row_object()` dò theo tên TRƯỢT, chỉ còn khớp `idx` (dễ
    // trúng nhầm dòng khi lưới đổi thứ tự). Đồng bộ ngay khi đã tìm ra dòng thật.
    _sync_child_doc_name(row) {
        if (!row || !row.name || !this.child_doc) return row;
        if (this.child_doc.name !== row.name) this.child_doc.name = row.name;
        return row;
    }

    // Dòng THẬT tương ứng với dialog — theo ĐÚNG thứ tự các lớp:
    //   1. `this.frm.doc.items` — đường chuẩn: dialog mở từ form báo giá.
    //      Dò theo `name`, không thấy thì theo `idx` (dòng mới chưa có tên).
    //      ĐÂY LÀ LỚP DUY NHẤT được khớp `idx`, và chỉ khi chính form đó là
    //      BÁO GIÁ (hoặc form con của dòng báo giá) + cùng phiếu cha (xem
    //      `find_in`/`from_frm`).
    //   2. `cur_frm.doc.items` — form báo giá ĐANG MỞ trên Desk. Cần khi `frm`
    //      truyền vào không mang `items` (vd form con), vẫn phải lấy dòng mới
    //      nhất thay vì bản sao trong `locals`.
    //   2b. `frappe.container.page.frm` — form đang mở trong container. Một số
    //      đường mở form (điều hướng qua container, mở lại tab) KHÔNG gán
    //      `cur_frm`, nhưng form vẫn nằm ở đây.
    //   2c. `frappe.views.formview["Quotation"|"Sales Order"].frm` — form đang
    //      giữ trong bộ nhớ view (tab nền, form vừa mở lại).
    //   2d. Quét MỌI `frappe.views.formview` đang mở — lớp cuối trước khi chịu
    //      thua, phòng khi view giữ dưới khoá doctype khác (bản dịch tên, tên
    //      khác hoa/thường).
    //   3. `this.frm.doc` CHÍNH LÀ dòng (`doctype === "Quotation Item"`) —
    //      đường `frappe.get_doc("Quotation Item", cdn)` của form con. CHỈ
    //      nhận khi TÊN KHỚP `child_doc.name`; đây ⛔ không phải bản sao mà là
    //      chính dòng cần hiển thị.
    // ⚠ Thứ tự các lớp giữ NGUYÊN. Các lớp (2) → (2d) chỉ nhận form BÁO GIÁ
    // và ⛔ bao giờ khớp theo `idx`: `idx` là số thứ tự TRONG BẢNG của từng
    // chứng từ, nên một Sales Order / báo giá KHÁC đang mở cũng có dòng `idx`
    // trùng — khớp `idx` ở đó là trả về dòng của CHỨNG TỪ KHÁC, rồi
    // `_write_row_field` / `_apply_row_to_form` / `_sync_child_doc_name` ghi
    // chéo sang chứng từ đó (lỗi 2026-11-23).
    // Không lớp nào khớp (mở ngoài ngữ cảnh báo giá) → null; nơi gọi giữ
    // `child_doc` như cũ và ⛔ không ném.
    // Mọi lớp đều phòng thủ (`try/catch` + kiểm `items` là MẢNG): object giả
    // trong test, form đã đóng, `doc` chưa nạp, `views` chưa tồn tại… đều chỉ
    // trả null, ⛔ được làm hỏng việc mở dialog.
    _resolve_row_object() {
        // Chế độ độc lập (trang Tính giá nhanh) — ⛔ dò form Quotation nào.
        if (this.standalone) return null;
        const src = this.child_doc || {};
        // Dòng hợp lệ phải là `Quotation Item`. Object giả trong test/harness
        // có thể KHÔNG khai `doctype` ⇒ vẫn chấp nhận; khai mà khác ⇒ dòng
        // của chứng từ khác, ⛔ nhận.
        const is_row = (r) => !!r && (!r.doctype || r.doctype === "Quotation Item");
        // Tên THẬT mới dùng để khớp: dòng mới `new-…` chưa được Frappe đặt tên
        // (sau khi Lưu mới thành tên thật — xem `_sync_child_doc_name`).
        const real_name = (src.name && !String(src.name).startsWith("new-"))
            ? src.name : null;
        // Khớp dòng trong bảng: theo TÊN THẬT trước; theo `idx` CHỈ khi bên
        // gọi cho phép (`allow_idx === true`) — xem cảnh báo ở đầu hàm.
        const find_in = (rows, allow_idx) => {
            if (!Array.isArray(rows) || !rows.length) return null;
            let row = real_name
                ? rows.find(r => is_row(r) && r.name === real_name)
                : null;
            if (!row && allow_idx === true && src.idx) {
                row = rows.find(r => is_row(r) && r.idx === src.idx);
            }
            return row || null;
        };
        // Đọc bảng dòng của 1 form bất kỳ — sai kiểu/thiếu `doc` ⇒ null.
        //   · `quotation_only`: form phải là BÁO GIÁ (`doc.doctype`) — form
        //     Đơn bán hàng hay chứng từ khác ⛔ bao giờ chứa dòng `Quotation
        //     Item`, đọc vào chỉ để trả nhầm.
        //   · `allow_idx`: xem `find_in`; kèm điều kiện CÙNG PHIẾU CHA — dòng
        //     khai `parent` thì `doc.name` phải đúng phiếu đó (chống ghi chéo
        //     chứng từ).
        const from_frm = (frm, opts) => {
            opts = opts || {};
            try {
                const doc = frm && frm.doc;
                if (!doc) return null;
                if (opts.quotation_only && doc.doctype !== "Quotation") return null;
                let allowIdx = opts.allow_idx === true;
                if (allowIdx && src.parent && doc.name !== src.parent) allowIdx = false;
                return find_in(doc.items, allowIdx);
            } catch (e) {
                return null;
            }
        };

        // (1) form đang mở dialog — lớp DUY NHẤT được khớp theo `idx` (dòng mới
        // chưa có tên thật), và chỉ khi chính form đó là báo giá / form con của
        // dòng báo giá.
        let own = null;
        try {
            const ownDoc = this.frm && this.frm.doc;
            const ownDt = ownDoc && ownDoc.doctype;
            own = from_frm(this.frm, {
                allow_idx: ownDt === "Quotation" || ownDt === "Quotation Item",
            });
        } catch (e) { own = null; }
        if (own) return own;

        // (2) form báo giá đang mở trên Desk
        let live = null;
        try {
            if (typeof cur_frm !== "undefined") {
                live = from_frm(cur_frm, { quotation_only: true });
            }
        } catch (e) { live = null; }
        if (live) return live;

        // (2b) form đang mở trong container
        let containerRow = null;
        try {
            containerRow = from_frm(frappe.container && frappe.container.page
                && frappe.container.page.frm, { quotation_only: true });
        } catch (e) { containerRow = null; }
        if (containerRow) return containerRow;

        // (2c) form view theo doctype — danh sách giữ nguyên nhưng CHỈ nhận
        // form báo giá: dòng `Quotation Item` ⛔ thuộc Đơn bán hàng.
        let viewRow = null;
        try {
            const views = frappe.views && frappe.views.formview;
            const dts = ["Quotation", "Sales Order"];
            for (let i = 0; i < dts.length && !viewRow; i += 1) {
                const fv = views && views[dts[i]];
                viewRow = from_frm(fv && fv.frm, { quotation_only: true });
            }
        } catch (e) { viewRow = null; }
        if (viewRow) return viewRow;

        // (2d) quét MỌI form view đang mở — vẫn chỉ nhận form báo giá (khoá
        // của view có thể khác chuỗi "Quotation", nhưng `doc.doctype` thì không)
        let scanned = null;
        try {
            const views = frappe.views && frappe.views.formview;
            if (views && typeof views === "object") {
                const keys = Object.keys(views);
                for (let i = 0; i < keys.length && !scanned; i += 1) {
                    const fv = views[keys[i]];
                    scanned = from_frm(fv && fv.frm, { quotation_only: true });
                }
            }
        } catch (e) { scanned = null; }
        if (scanned) return scanned;

        // (3) `this.frm.doc` chính là dòng cần hiển thị
        try {
            const doc = this.frm && this.frm.doc;
            if (doc && doc.doctype === "Quotation Item" && src.name
                && doc.name === src.name) {
                return doc;
            }
        } catch (e) { /* form giả/đã đóng — coi như không có */ }

        return null;
    }

    // Dòng tương ứng trong báo giá — giữ tên cũ cho nơi gọi hiện có
    // (`_collect_row_values`, `_write_row_field`, `_apply_row_to_form`).
    // Dùng CHUNG `_resolve_row_object()` để `show()` và các đường ghi
    // ⛔ không lệch nhau.
    _find_form_row() {
        return this._resolve_row_object();
    }

    // ── Chốt BOM Version SAU khi nạp xong biến/kính ─────────────────
    // Dialog dựng field với `default` = `child_doc.al_bom_version` NGAY lúc
    // `show()`, nhưng phần biến/kính còn chờ `_load_variable_set()` (gọi
    // server). Trong khoảng chờ đó dòng THẬT có thể đã mang version mới hơn
    // (`_write_row_field` của lượt Lưu trước, realtime, form khác ghi…) ⇒
    // người dùng mở lại thấy version CŨ (lỗi Owner 2026-11-23). Hàm này đọc
    // lại dòng một lần nữa NGAY TRƯỚC khi dialog coi như nạp xong và chốt
    // giá trị.
    // Quy ước:
    //   · mỗi lần mở dialog chốt HAI lượt: 1 lượt ĐỒNG BỘ ngay sau
    //     `_render_dialog()` (`{ sync: true }`) và 1 lượt async sau khi nạp
    //     xong Variable Set. Lượt sync ⛔ đặt `_version_seeded` để lượt async
    //     vẫn chạy — bảo vệ ca "dòng đổi version trong lúc chờ server";
    //   · người dùng ĐÃ tự sửa ô này ⇒ ⛔ không đè, chỉ cảnh báo Console;
    //   · người dùng ĐÃ đổi BOM THẬT ⇒ ⛔ chốt version của dòng (version đang
    //     hiện là của BOM mới);
    //   · không tìm thấy dòng / giá trị đã khớp ⇒ không làm gì;
    //   · cuối lượt chốt THẬT ⇒ `_warn_version_mismatch()` (chỉ Console).
    // Trả true nếu có ghi giá trị.
    _seed_version_from_row(opts) {
        const sync = !!(opts && opts.sync);
        const seededBefore = this._version_seeded;
        const wrote = this._seed_row_version_values(sync);
        // Kiểm hậu điều kiện ở ĐÚNG một chỗ cho mọi nhánh return phía trên.
        // Bỏ qua khi lượt gọi bị `_version_seeded` chặn (đã chốt rồi — không
        // phải lỗi mới) trừ lượt sync lúc mở dialog.
        if (sync || this._version_seeded !== seededBefore) this._warn_version_mismatch();
        return wrote;
    }

    // Phần lõi của `_seed_version_from_row` — tách ra để mọi nhánh return đều
    // đi qua phần kiểm hậu điều kiện của wrapper.
    _seed_row_version_values(sync) {
        const markSeeded = () => { if (!sync) this._version_seeded = true; };
        if (!sync && this._version_seeded) return false;
        // Chưa có dialog thì ⛔ đánh dấu "đã seed" — lượt gọi sau (khi dialog
        // đã dựng) vẫn phải chạy được.
        if (!this.dialog) return false;
        // Người dùng đã ĐỔI BOM trong phiên này ⇒ version đang hiện là của BOM
        // MỚI, còn dòng vẫn mang version BOM CŨ ⇒ ⛔ được chốt theo dòng.
        // Cờ này CHỈ bật khi BOM trên dialog KHÁC BOM của dòng (xem
        // `_on_bom_change`), nên ca "mở lại dialog" ⛔ bao giờ rơi vào đây.
        if (this._bom_changed_in_session) {
            markSeeded();
            return false;
        }
        // Ô BOM trên dialog khác BOM của object dòng (người dùng vừa đổi, dòng
        // chưa đồng bộ) ⇒ cũng ⛔ được chốt version theo dòng.
        if (this._norm_bom(this._dialog_field_value("al_bom"))
            !== this._norm_bom(this.child_doc && this.child_doc.al_bom)) {
            markSeeded();
            return false;
        }
        markSeeded();
        const row = this._resolve_row_object();
        if (!row) return false;
        const rowVersion = row.al_bom_version || "";
        const norm = (v) => (v === undefined || v === null ? "" : String(v));
        const current = this._dialog_field_value("al_bom_version");
        // Không đọc được giá trị dialog (object giả, field chưa dựng) coi như
        // rỗng — vẫn so được với dòng.
        if (norm(current) === norm(rowVersion)) return false;
        if (this._version_user_edited) {
            console.warn("[alumglass] dialog version khác dòng — giữ lựa chọn người dùng");
            return false;
        }
        // Ghi nhận đây là giá trị HỆ THỐNG đặt để `onchange` của field không
        // hiểu nhầm thành thao tác người dùng (Frappe bắn onchange cho cả
        // `set_value` lập trình).
        this._version_default = rowVersion;
        this._version_programmatic_value = rowVersion;
        this.dialog.set_value("al_bom_version", rowVersion);
        return true;
    }

    // Ép Ô HIỂN THỊ `al_bom_version` khớp version của DÒNG.
    //
    // Vì sao cần dù đã có `_seed_version_from_row`: `dialog.set_value()` đi
    // qua `BaseControl.set_value` — gặp `inside_change_event` (control đang
    // trong 1 lượt change khác) hoặc `is_value_same` thì THOÁT SỚM, không ghi
    // vào input (base_control.js:216-231). Khi đó model/`this.value` đã đúng
    // nhưng người dùng vẫn thấy version CŨ trên ô.
    // Chỉ sửa LỚP HIỂN THỊ: `ctrl.set_input()` (ghi phần hiển thị) + gán
    // `ctrl.value` (giá trị control đọc ra) — ⛔ ghi model, ⛔ ghi dòng, ⛔ ghi DB.
    // Bỏ qua khi người dùng đang có lựa chọn RIÊNG (đã đổi BOM / tự sửa
    // version): lúc đó version trên dialog KHÁC dòng là ĐÚNG ý người dùng.
    // Trả true nếu có ép.
    _force_display_row_version() {
        try {
            if (!this.dialog) return false;
            if (this._bom_changed_in_session || this._version_user_edited) return false;
            const row = this._resolve_row_object();
            if (!row) return false;
            const rowVersion = (row.al_bom_version === undefined || row.al_bom_version === null)
                ? "" : String(row.al_bom_version);
            const shown = this._dialog_field_value("al_bom_version");
            // Không đọc được ô (dialog giả, field chưa dựng) ⇒ ⛔ kết luận
            // lệch — ép mù sẽ đè lên giá trị đúng.
            if (shown === undefined) return false;
            const norm = (v) => (v === undefined || v === null ? "" : String(v));
            if (norm(shown) === norm(rowVersion)) return false;
            const ctrl = this.dialog.fields_dict && this.dialog.fields_dict["al_bom_version"];
            if (!ctrl) return false;
            if (typeof ctrl.set_input === "function") ctrl.set_input(rowVersion);
            ctrl.value = rowVersion;
            console.warn("[alumglass] phải ép hiển thị version",
                { dialog: shown, row: rowVersion });
            return true;
        } catch (e) {
            // Chỉ là lớp hiển thị — ⛔ được làm hỏng việc mở dialog.
            return false;
        }
    }

    // Chẩn đoán SAU khi chốt version (chỉ Console, ⛔ hiện cho người dùng):
    // nếu ô BOM Version trên dialog vẫn khác version của dòng thì có đường
    // khác đang ghi đè (realtime, form con, server trả version khác…) — ghi
    // lại để lần sau khỏi phải đoán. Không ném, không sửa gì.
    _warn_version_mismatch() {
        try {
            if (!this.dialog) return;
            const row = this._resolve_row_object();
            if (!row) return;
            // Lệch CÓ CHỦ ĐÍCH: người dùng đã đổi BOM / tự sửa version — đã
            // có cảnh báo riêng ở `_seed_row_version_values`/`_on_version_change`,
            // ⛔ báo trùng.
            if (this._bom_changed_in_session || this._version_user_edited) return;
            const dialogVersion = this._dialog_field_value("al_bom_version");
            // Không đọc được (object giả) hoặc đang trống ⇒ ⛔ kết luận lệch:
            // ô trống có thể là dialog chưa dựng xong field.
            if (!dialogVersion) return;
            const rowVersion = row.al_bom_version;
            const norm = (v) => (v === undefined || v === null ? "" : String(v));
            if (norm(dialogVersion) !== norm(rowVersion)) {
                console.warn("[alumglass] version vẫn lệch sau khi chốt",
                    { dialog: dialogVersion, row: rowVersion });
            }
        } catch (e) { /* chỉ là chẩn đoán — ⛔ được làm hỏng dialog */ }
    }

    // ── onchange của field BOM Version ─────────────────────────────
    // `set_value` lập trình (default lúc mở dialog, seed, đổi BOM) CŨNG bắn
    // onchange — nên chỉ đánh dấu "người dùng đã sửa" khi giá trị hiện tại
    // KHÁC giá trị hệ thống vừa đặt (`_version_default` / lần seed gần nhất).
    // Nhờ vậy `_seed_version_from_row()` không đè lựa chọn tay của người dùng,
    // mà cũng không tự khoá mình vì lượt set mặc định lúc dựng field.
    // Người dùng chọn version THẬT ⇒ ghi NGAY xuống dòng (xem
    // `_write_version_down`): trước đây version chỉ xuống dòng khi bấm
    // **Áp dụng vào dòng** hoặc khi auto-preview (700ms) tình cờ chạy — đóng
    // cửa sổ trong 700ms là mất thay đổi, im lặng (UX1 2026-11-23).
    _on_version_change() {
        const norm = (v) => (v === undefined || v === null ? "" : String(v));
        const systemValues = [norm(this._version_default)];
        if (this._version_programmatic_value !== undefined) {
            systemValues.push(norm(this._version_programmatic_value));
        }
        const current = this._dialog_field_value("al_bom_version");
        if (systemValues.indexOf(norm(current)) < 0) {
            this._version_user_edited = true;
            this._write_version_down(current);
            // Version vừa đổi ⇒ kết quả trên dòng là của version CŨ. Đánh dấu
            // ngay (⛔ chờ auto-preview 700ms): đóng cửa sổ rồi mở lại trong
            // khoảng đó vẫn ⛔ được thấy giá của version cũ.
            this._mark_result_stale();
        }
        this._schedule_auto_preview();
    }

    // Ghi BOM Version người dùng vừa chọn xuống DÒNG trên phiếu (form, ⛔ DB) —
    // cùng cơ chế "dialog ghi xuống dòng, DB chỉ ghi khi bấm Lưu báo giá".
    // Bỏ qua khi không đọc được giá trị (field chưa dựng) hoặc dòng chưa có
    // tên. Trả true nếu có ghi.
    _write_version_down(value) {
        if (value === undefined) return false;
        const src = this.child_doc || {};
        const cdt = src.doctype || "Quotation Item";
        const cdn = src.name;
        if (!cdn) return false;
        const wrote = this._write_row_field(cdt, cdn, "al_bom_version", value);
        // `_apply_row_to_form` ghi nốt các object còn lại (lưới/locals) và các
        // field then chốt từ CÙNG nguồn dialog — idempotent.
        this._apply_row_to_form();
        // Đánh dấu phiếu có thay đổi: nếu chỉ sửa object dòng mà không bật cờ,
        // người dùng đóng cửa sổ rồi rời trang sẽ mất thay đổi mà ⛔ được cảnh
        // báo (nút Lưu không bật).
        if (this.frm) {
            if (this.frm.doc) this.frm.doc.__unsaved = 1;
            if (typeof this.frm.dirty === "function") this.frm.dirty();
            if (this.frm.refresh_field) this.frm.refresh_field("items");
        }
        return wrote;
    }

    // Gom 5 field then chốt của dòng. Thứ tự nguồn cho từng field:
    //   DIALOG → `extra` (mã sản phẩm đại diện của BOM) → `child_doc` →
    //   dòng đang có trên phiếu (GIỮ giá trị cũ) → "".
    // Nhờ vậy dialog đọc không ra ⛔ không xoá mất giá trị dòng đang có.
    // Ngoại lệ DUY NHẤT: `al_bom_vars` — luôn ghi theo biến vừa thu thập.
    _collect_row_values() {
        const src = this.child_doc || {};
        const existing = this._find_form_row() || {};
        const blank = (v) => v === undefined || v === null || String(v).trim() === "";
        const keep = (fieldname, extra) => {
            let v = this._dialog_field_value(fieldname);
            if (blank(v)) v = extra;
            if (blank(v)) v = src[fieldname];
            if (blank(v)) v = existing[fieldname];
            return blank(v) ? "" : v;
        };
        const bom = keep("al_bom");
        // item_code/item_name: mã sản phẩm THẬT của BOM (A8) — chỉ áp khi đã
        // có BOM, ⛔ không clobber item người dùng tự nhập.
        const meta = bom ? (this._bom_meta || null) : null;
        const currentUom = !blank(src.uom) ? src.uom : existing.uom;
        return {
            al_bom: bom,
            al_bom_version: keep("al_bom_version"),
            al_bom_vars: blank(src.al_bom_vars)
                ? (blank(existing.al_bom_vars) ? "{}" : existing.al_bom_vars)
                : src.al_bom_vars,
            item_code: keep("item_code", meta && meta.item_code),
            item_name: keep("item_name", meta && meta.item_name),
            uom: alumglass.product_uom(currentUom, meta && meta.uom),
        };
    }

    // Ghi 1 field xuống dòng. Ba nơi có thể là BA OBJECT KHÁC NHAU và cả ba
    // đều phải nhận giá trị:
    //   · bản trong `locals` — `frappe.get_doc(cdt, cdn)` (nguồn dialog mở
    //     lại bằng nút form con của dòng),
    //   · dòng trong `frm.doc.items` — nguồn lưới + lần Lưu báo giá sau,
    //   · `this.child_doc` — trạng thái nội bộ của dialog.
    // Ghi qua `frappe.model.set_value` cho bản trong `locals` (API chuẩn: bắn
    // sự kiện change, đánh dấu `__unsaved`), các object khác gán thẳng —
    // dedupe theo identity để TRÙNG object thì ⛔ không ghi lặp. Object nào
    // ĐÃ mang đúng giá trị thì bỏ qua (⛔ không bắn change handler vô ích —
    // item_code có handler reset giá). Trả true nếu có ghi.
    // Logic ghi nằm ở `_write_field_to_targets` (dùng chung với "Tính giá"
    // hàng loạt) — ở đây chỉ gom đủ 3 object đích của dialog.
    _write_row_field(cdt, cdn, fieldname, value) {
        // Chế độ độc lập: chỉ ghi object dòng tạm trong bộ nhớ, ⛔ đụng form/DB.
        if (this.standalone) {
            if (this.child_doc) this.child_doc[fieldname] = value;
            return true;
        }
        const targets = [];
        const add = (obj) => { if (obj && targets.indexOf(obj) < 0) targets.push(obj); };
        // `frappe.get_doc` trả bản trong `locals` — kể cả dòng `new-…` (dòng
        // mới cũng có mặt trong `locals`, `set_value` vẫn chạy đúng).
        const localsDoc = (cdt && cdn) ? (frappe.get_doc(cdt, cdn) || null) : null;
        add(localsDoc);
        add(this._find_form_row());
        add(this.child_doc);
        // Ghi qua hàm dùng chung với đường "Tính giá" hàng loạt — ⛔ không có
        // bản sao thứ hai của logic ghi field.
        return alumglass.quotation._write_field_to_targets(
            cdt, cdn, targets, fieldname, value, localsDoc);
    }

    // Ghi các field then chốt của dialog vào dòng Quotation Item NẰM TRONG
    // `frm.doc.items` (bộ nhớ trình duyệt) — KHÔNG ghi DB.
    // Giá trị đọc từ CHÍNH DIALOG (`_collect_row_values`), ⛔ không chỉ từ
    // `this.child_doc`: dialog có thể mở trên `innerFrm` và `child_doc` là
    // object cũ/khác ⇒ dòng lưới giữ giá trị cũ (lỗi "đổi BOM Version mà
    // dòng không đổi"). Ghi vào CẢ HAI object, mỗi object đúng 1 lần.
    _apply_row_to_form() {
        const src = this.child_doc || {};
        if (this.standalone) {
            const values = this._collect_row_values();
            Object.keys(values).forEach((field) => { src[field] = values[field]; });
            return [src];
        }
        const cdt = src.doctype || "Quotation Item";
        const cdn = src.name;
        const idx = src.idx;
        const values = this._collect_row_values();
        // Hai object có thể TRÙNG nhau → chỉ ghi 1 lần.
        const targets = [];
        const add = (row) => { if (row && targets.indexOf(row) < 0) targets.push(row); };
        if (cdn && !String(cdn).startsWith("new-") && !src.__islocal) {
            add(frappe.get_doc(cdt, cdn));
        }
        add(this._find_form_row());
        targets.forEach((target) => {
            Object.keys(values).forEach((field) => { target[field] = values[field]; });
        });
        return targets;
    }

    // ── Ghi KẾT QUẢ tính giá xuống dòng Quotation Item ─────────────
    // Máy chủ ghi kết quả THẲNG vào DB ở `BomOrchestrator.b7_save_results`
    // (`al_gia_vat`, `al_gia_ban`, `al_bom_result`, `rate`) nhưng trước đây
    // client chỉ cập nhật `child_doc` + bản trong `locals`, ⛔ KHÔNG cập nhật
    // dòng trong `frm.doc.items`. Người dùng bấm Lưu báo giá → Frappe gửi
    // nguyên doc → dòng mang giá trị CŨ/rỗng GHI ĐÈ kết quả vừa tính (mở lại
    // dialog thấy số cũ / mất kết quả). Hàm này ghi ĐỦ bộ field xuống cả 3
    // nơi qua `_apply_result_to_row` (hàm dùng chung ở mức module, cũng là
    // đường "Tính giá" hàng loạt dùng), ⛔ không gọi `frappe.db.*`,
    // ⛔ không `frm.save()` — DB chỉ ghi khi Lưu báo giá.
    //
    // `result` = response máy chủ của lượt tính vừa xong (buckets /
    // cost_template / lines). `result` rỗng (null) + `extra.status` ⇒ CHỈ ghi
    // trạng thái/lỗi/job — ⛔ không xoá kết quả cũ, ⛔ không ghi giá.
    // `extra`: { status = "Success", error = "", job_id = "" }.
    // Trả true nếu có ghi kết quả, false nếu chỉ ghi trạng thái.
    _write_result_to_row(result, extra) {
        const src = this.child_doc || {};
        extra = extra || {};
        if (this.standalone) {
            const status = extra.status || "Success";
            if (!result) {
                src.al_calc_status = status;
                src.al_calc_error = status === "Success" ? "" : (extra.error || "");
                src.al_calc_job_id = extra.job_id || "";
                return false;
            }
            const totals = alumglass.quotation.extract_preview_totals(result);
            const accessoryIssue = alumglass.quotation._accessory_selection_issue(result);
            const accessoryBlocked = !!(accessoryIssue && status === "Success");
            const effectiveStatus = accessoryBlocked ? "Failed" : status;
            const effectiveError = accessoryBlocked
                ? alumglass.quotation._accessory_selection_row_error(result)
                : (extra.error || "");
            src.al_bom_result = JSON.stringify(result);
            src.al_calc_status = effectiveStatus;
            src.al_calc_error = effectiveStatus === "Failed" ? effectiveError : "";
            src.al_calc_job_id = extra.job_id || "";
            // Lỗi phụ kiện ⇒ ⛔ ghi al_gia_ban/al_gia_vat/rate.
            if (!accessoryIssue) {
                src.al_gia_ban = totals.gia_ban;
                src.al_gia_vat = totals.gia_vat;
                if (totals.gia_ban > 0) src.rate = totals.gia_ban;
            }
            try { alumglass.quotation._clear_row_result_stale(src); } catch (e) { /* bỏ qua */ }
            this._last_result = result;
            return true;
        }
        const cdt = src.doctype || "Quotation Item";
        const cdn = src.name;
        // MỘT nguồn ghi duy nhất cho cả dialog và "Tính giá" hàng loạt —
        // xem `alumglass.quotation._apply_result_to_row`.
        const applied = alumglass.quotation._apply_result_to_row(
            this.frm, cdt, cdn, result, {
                status: extra.status,
                error: extra.error,
                job_id: extra.job_id,
                child_doc: this.child_doc,
            });
        // Giữ lại để nút 💾 Lưu ghi lại đủ bộ (idempotent) mà ⛔ không tính lại.
        if (result) this._last_result = result;
        return applied;
    }

    // ── Preview Panel ──────────────────────────────────────────────
    _render_preview_panel() {
        // Dialog đã đóng (X/Esc/click nền) ⇒ ⛔ dựng panel/gắn listener nữa:
        // handler đóng đã dọn listener, gắn lại sau đó là rò + toast lạ.
        if (this._dialog_open === false) return;
        const $container = this._preview_container();
        if (!$container.length) return;

        // Mở lại panel → đọc trạng thái đã lưu trên item, không gọi lại API
        const status = this.child_doc.al_calc_status;
        // Kết quả preview còn trên dòng nhưng CHƯA lưu DB ⇒ mở lại dialog vẫn
        // phải nhắc (cờ bám object dòng, xem `_previewed_rows`).
        this._preview_unsaved = alumglass.quotation._is_preview_unsaved(this.child_doc);

        if (status === "Success" && this.child_doc.al_bom_result) {
            // Dòng còn dấu CŨ (`__al_result_stale` — tham số vừa đổi, chưa
            // tính lại) ⇒ TUYỆT ĐỐI ⛔ dựng bảng từ `al_bom_result` cũ: số cũ
            // trông y như số thật của tham số mới (lỗi Owner 2026-11-23).
            // Nói đúng trạng thái + lối xử lý, màu TRUNG TÍNH (⛔ đỏ — ⛔
            // phải lỗi).
            if (this._is_result_stale()) {
                $container.html(this._preview_stale_html());
                return;
            }
            // Mở lại dialog ⇒ dựng display từ KẾT QUẢ TRÊN DÒNG (nguồn sự thật
            // là dòng Quotation Item), ⛔ không đọc lại DB: dòng có thể đang
            // mang kết quả MỚI hơn bản trong DB (vừa tính xong, chưa Lưu báo
            // giá). Dòng rỗng ⇒ `_render_display_model` tự rơi về đường đọc DB.
            // Field JSON có thể là object (tuỳ bản Frappe/nguồn dựng doc) ⇒
            // chuẩn hoá về chuỗi; chuỗi rỗng thì ⛔ không gửi tham số.
            const rowResult = this.child_doc.al_bom_result;
            const rowResultJson = typeof rowResult === "string"
                ? rowResult : JSON.stringify(rowResult);
            this._render_display_model(
                $container, this.child_doc.name, false, rowResultJson);
            return;
        }

        if (status === "Queued" || status === "Running") {
            const job_id = this.child_doc.al_calc_job_id;
            // Trạng thái tự giải thích + LỐI XỬ LÝ: dòng còn "Queued" từ lần mở
            // form trước (worker chết/treo) → user biết phải bấm tính lại thay
            // vì ngồi chờ mãi một kết quả không bao giờ tới.
            $container.html(this._preview_progress_html(
                __("BOM đang xếp hàng tính trong nền. Kết quả chỉ nhận được khi cửa sổ này còn mở — nếu không thấy, bấm «Preview tính giá» để tính lại.")
            ));
            // Job nền nhận THAM SỐ trong payload (⛔ không đọc DB) ⇒ lựa chọn
            // kính đang hiện khi mở lại chính là lựa chọn của job. Chụp chữ ký
            // NGAY ĐÂY làm chữ ký của job: người dùng đổi kính sau đó thì chữ
            // ký lệch ⇒ kết quả cũ về muộn không được gắn "Đã áp dụng".
            if (job_id) this._listen_realtime(job_id, $container, this._glass_current_signature());
            return;
        }

        if (status === "Failed") {
            // Chưa bấm tính/áp dụng ⇒ MỌI lỗi đã lưu (thiếu dữ liệu, cấu hình
            // bộ phụ kiện hay lỗi hệ thống) đều giữ panel trung tính: không
            // khung đỏ, không câu lỗi, không toast. Trạng thái Failed/câu lỗi
            // trên dòng vẫn giữ nguyên để guard lưu/áp dụng chặn khi cần.
            if (this._calc_attempted !== true) {
                $container.html(this._idle_preview_html());
                return;
            }
            // Đã bấm tính/áp dụng: lỗi thiếu lựa chọn phụ kiện hiện lời nhắc
            // TRUNG TÍNH thay khung đỏ; lỗi khác hiện khung đỏ như cũ.
            if (this._saved_missing_selection_failure()) {
                $container.html(this._missing_accessory_hint_html(
                    this._saved_missing_selection_text()));
                return;
            }
            $container.html(this._preview_error_html(this.child_doc.al_calc_error || ""));
            return;
        }

        $container.html(this._idle_preview_html());
    }

    // Trạng thái trung tính khi chưa có kết quả / chưa bấm tính.
    _idle_preview_html() {
        return `<div style="padding:12px;text-align:center;color:#94a3b8;background:#f8fafc;border:1px dashed #d1d5db;border-radius:6px;">
            <span style="font-size:13px;">${__("Nhấn nút «Preview tính giá» để xem kết quả")}</span>
        </div>`;
    }

    // ── Realtime cho async BOM (lọc theo job_id) ───────────────────
    // `capturedSig` = chữ ký lựa chọn kính lúc job được gửi đi (xem
    // `_finish_preview_with_glass`): kết quả nền về muộn mà người dùng đã đổi
    // kính thì ⛔ không được gắn "Đã áp dụng".
    _listen_realtime(job_id, $container, capturedSig) {
        // Dialog đã đóng ⇒ ⛔ gắn listener (handler đóng đã dọn; gắn lại là rò).
        if (this._dialog_open === false) return;
        this._cleanup_realtime();
        const self = this;
        this._realtime_handler = function (data) {
            if (!data || data.job_id !== job_id) return;
            self._cleanup_realtime();
            // Instance đã đóng giữa lúc job chạy ⇒ ⛔ ghi kết quả (dialog mới
            // trên cùng dòng có thể đang sở hữu giá trị đúng), chỉ mở khoá chỗ chờ.
            if (self._dialog_open === false) {
                self._finish_preview_waiters();
                self._clear_primary_busy_if_idle();
                return;
            }
            if (!$container || !$container.length) $container = self._preview_container();

            if (data.status === "Success") {
                // Kết quả job nền về → ghi ĐỦ bộ xuống dòng TRÊN FORM
                // (al_bom_result, al_gia_ban, al_gia_vat, rate, trạng thái).
                // Server ⛔ không ghi DB cho preview nên đây là nguồn duy nhất;
                // lần Lưu báo giá sau đọc từ dòng này.
                const accessoryIssue = alumglass.quotation._accessory_selection_issue(data.result || null);
                self._write_result_to_row(data.result || null, {
                    status: "Success", job_id: job_id,
                });
                self._preview_unsaved = !accessoryIssue;
                alumglass.quotation._refresh_totals(self.frm);
                // Kết quả mới vừa về → chỉ cho cảnh báo thiếu dữ liệu hiện ngay
                // khi người dùng ĐÃ bấm tính/áp dụng (tránh dội cảnh báo từ
                // auto-preview nền lúc mới mở dialog).
                // Truyền chính kết quả vừa nhận: dòng mới (`new-…`) chưa có
                // trong DB nên ⛔ được để client gọi API đọc DB.
                self._render_display_model(
                    $container, self.child_doc.name, self._calc_attempted === true,
                    data.result ? JSON.stringify(data.result) : null);
                // Kính đã đổi giữa lúc job chạy ⇒ ⛔ không gắn "Đã áp dụng"
                // (kết quả là của mã cũ) mà tính lại NGAY cho mã mới.
                const applied = self._finish_preview_with_glass(capturedSig);
                if (applied && !accessoryIssue) {
                    // Preview ⛔ ghi DB ⇒ XANH DƯƠNG + nói rõ chưa lưu
                    // (xanh lá = đã ghi thật trong sản phẩm này).
                    alumglass.quotation._show_preview_toast(
                        __("Tính giá xong — chưa lưu vào báo giá."));
                }
                self._clear_primary_busy_if_idle();
            } else {
                // Trạng thái hỏng phải nằm TRÊN DÒNG (⛔ không chỉ `child_doc`):
                // mở lại dialog / Lưu báo giá sau đọc từ dòng.
                self._write_result_to_row(null, {
                    status: "Failed", error: data.error || "", job_id: job_id,
                });
                $container.html(self._calc_attempted === true
                    ? self._preview_error_html(data.error || "")
                    : self._idle_preview_html());
                self._finish_preview_waiters();
                self._clear_primary_busy_if_idle();
            }
        };
        frappe.realtime.on("alumglass_bom_calc_done", this._realtime_handler);
    }

    _cleanup_realtime() {
        if (this._realtime_handler) {
            frappe.realtime.off("alumglass_bom_calc_done", this._realtime_handler);
            this._realtime_handler = null;
        }
    }

    _preview_container() {
        if (!this.dialog) return $();
        const field = this.dialog.fields_dict["preview_html"];
        return field ? field.$wrapper : $();
    }

    // Trạng thái "kết quả trên dòng đã CŨ" — thay cho bảng số ở
    // `_render_preview_panel` khi tham số vừa đổi mà chưa tính lại.
    // Màu TRUNG TÍNH (xám/xanh nhạt): đây ⛔ phải lỗi, chỉ là "đang chờ số
    // mới"; dùng đỏ sẽ làm người dùng tưởng hỏng. Luôn kèm LỐI XỬ LÝ.
    _preview_stale_html() {
        return `<div class="al-preview-pending" style="padding:14px;text-align:center;color:#334155;
            background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;">
            <span style="font-size:13px;">⏳ ${__("Tham số vừa đổi — đang tính lại giá. Chờ vài giây, hoặc bấm")}
            <b>${__("Preview tính giá")}</b>.</span>
        </div>`;
    }

    _preview_progress_html(message) {
        return `<div style="padding:20px;text-align:center;color:#64748b;">
            <i class="fa fa-spinner fa-spin" style="font-size:18px;color:#f59e0b;"></i>
            <p style="margin-top:10px;font-size:13px;">${message || __("Đang tính BOM trong nền...")}</p>
        </div>`;
    }

    // D2: `al_calc_error` có thể là stack trace (bản CŨ đã lưu trong DB) →
    // chỉ hiện câu tiếng Việt ngắn + lối xử lý; trace đẩy vào khối <details>
    // ẩn (còn để chẩn đoán), ⛔ không phơi ra màn hình.
    _preview_error_html(error) {
        const info = alumglass.sanitize_calc_error(error);
        const safe_error = info.message ? this._esc_html(info.message) : "";
        const trace_html = info.trace
            ? `<details style="margin-top:8px;text-align:left;"><summary style="cursor:pointer;font-size:11px;color:#94a3b8;">${__("Chi tiết kỹ thuật (gửi cho quản trị khi cần)")}</summary>
                <pre style="font-size:11px;max-height:200px;overflow:auto;">${this._esc_html(info.trace)}</pre></details>`
            : "";
        // Câu lỗi (VD "Kết quả tính giá lưu trên dòng này bị hỏng… Bấm 'Preview
        // tính giá' để tính lại.") đã có lối xử lý ⇒ ⛔ in thêm câu hướng dẫn
        // y hệt ngay bên dưới (lặp 2 lần liền nhau).
        const already_hints = /preview\s*tính\s*giá/i.test(info.message || "");
        const hint_html = already_hints
            ? `<p style="margin:6px 0 0;color:#64748b;font-size:12px;">${__("Nếu vẫn lỗi, báo quản trị.")}</p>`
            : `<p style="margin:6px 0 0;color:#64748b;font-size:12px;">${__("Bấm nút «Preview tính giá» để thử lại. Nếu vẫn lỗi, báo quản trị.")}</p>`;
        return `<div style="padding:12px;color:#ef4444;text-align:center;">
            ❌ ${__("Tính giá thất bại")}
            ${safe_error ? `<p style="margin-top:8px;">${safe_error}</p>` : ""}
            ${hint_html}
            ${trace_html}
        </div>`;
    }

    // `manual` = true khi user bấm nút "🖥️ Preview tính giá" (mong đợi dialog
    // cuộn xuống xem kết quả ngay). `manual` = false/undefined khi được gọi
    // tự động từ `_schedule_auto_preview()` (đổi kính/tham số) — KHÔNG được
    // cuộn dialog, để con trỏ/vị trí đang nhập của user đứng nguyên, cho phép
    // gõ tiếp các trường khác trong lúc kết quả tự tính lại ở nền.
    //
    // ⛔ KHÔNG ghi DB (phase 1 "Preview không ghi DB"): tham số đi lên server
    // trong `params` của `preview_bom`; engine dựng dòng từ params thay vì đọc
    // DB. Vì vậy đường này ⛔ KHÔNG còn `_sync_row_to_db`/`frm.save()` — trước
    // đây mỗi lần gõ phím (auto-preview 700 ms) là một lượt save cả Quotation.
    _run_preview(manual) {
        // Người dùng chủ động bấm «Preview tính giá» ⇒ bật cờ hiện cảnh báo
        // thiếu dữ liệu và nhắc ngay các ô còn thiếu (vẫn gọi server như cũ
        // để cảnh báo engine hiện đầy đủ).
        if (manual === true) {
            this._mark_calc_attempted();
            this._warn_missing_inputs_for_preview();
        }
        // Auto-preview (⛔ manual) khi còn thiếu lựa chọn phụ kiện bắt buộc ⇒
        // HOÃN lượt tính: ⛔ gọi API, ⛔ ghi dòng, ⛔ popup/banner đỏ.
        // Trước khi người dùng bấm tính/áp dụng: giữ panel trung tính (⛔ nhắc
        // thiếu lựa chọn); sau khi đã bật cờ mới hiện lời nhắc trung tính như
        // cũ. Người dùng chọn đủ lựa chọn thì auto-preview chạy bình thường.
        // Bấm «Preview tính giá» (manual=true) vẫn gọi server và hiện lỗi.
        if (manual !== true) {
            const missingAccessory = this._missing_accessory_selections();
            if (missingAccessory.length) {
                this._cancel_auto_preview();
                this._preview_seq += 1;   // vô hiệu kết quả của lượt cũ nếu còn về
                this._preview_inflight = false;
                const $idle = this._preview_container();
                if ($idle.length) {
                    $idle.html(this._calc_attempted
                        ? this._missing_accessory_hint_html(
                            this._missing_accessory_names_text(missingAccessory))
                        : this._idle_preview_html());
                }
                this._finish_preview_waiters();
                this._clear_primary_busy_if_idle();
                return;
            }
        }
        // Đánh dấu đang tính — nút 💾 Lưu sẽ CHỜ lượt này thay vì bắn thêm.
        // Lượt này chụp tham số NGAY BÂY GIỜ (qua _save bên dưới) → chụp luôn
        // chữ ký lựa chọn kính để lúc kết quả về biết mình tính cho mã nào.
        this._preview_inflight = true;
        const capturedSig = this._glass_current_signature();
        this._preview_signature = capturedSig;
        // Hiển thị trạng thái loading (thay luôn badge "đang chờ" nếu có)
        const $container = this._preview_container();
        if ($container.length) {
            $container.html(this._preview_progress_html(__("Đang tính toán...")));
            if (manual && $container[0]
                && typeof $container[0].scrollIntoView === "function") {
                $container[0].scrollIntoView({ behavior: "smooth", block: "center" });
            }
        }

        // Lưu tham số vào model TRÊN TRÌNH DUYỆT trước (vars, bản đồ kính/màu...)
        const saved = this._save() || {};

        // Nếu chưa có BOM, báo lỗi. Đọc qua helper chịu lỗi: `get_value` của
        // Frappe ném TypeError nếu fieldname lạ, ⛔ không để nó làm chết Lưu.
        const bom = this._dialog_field_value("al_bom") || this.child_doc.al_bom;
        if (!bom) {
            if ($container.length) {
                $container.html(this._calc_attempted
                    ? this._preview_error_html(__("Chọn BOM trước khi bấm «Preview tính giá»."))
                    : this._idle_preview_html());
            }
            this._finish_preview_waiters();
            return;
        }

        // seq tăng mỗi lần gọi preview — nếu 1 preview cũ hơn trả về SAU 1
        // preview mới hơn (VD user đổi kính liên tục), kết quả cũ bị bỏ qua.
        const seq = ++this._preview_seq;
        this._exec_calculate_bom($container, seq, manual, capturedSig,
            this._preview_params(saved));
    }

    // Tham số gửi `preview_bom` — CHỈ những gì dialog đang thấy.
    // `saved.vars_json` là `al_bom_vars` vừa thu thập trong `_save()` (nguồn
    // DUY NHẤT đúng: biến gõ trong dialog, chưa cần ghi DB).
    // `parent` để server kiểm quyền + tra tiền tệ/bảng giá từ Quotation CHA
    // trong DB — ⛔ KHÔNG gửi tiền tệ/bảng giá/khách hàng từ client.
    _preview_params(saved) {
        saved = saved || {};
        const values = this._collect_row_values();
        const row = this._find_form_row() || this.child_doc || {};
        const params = {
            al_bom: values.al_bom || "",
            al_bom_version: values.al_bom_version || "",
            al_bom_vars: saved.vars_json || values.al_bom_vars || "{}",
            item_code: values.item_code || "",
            item_name: values.item_name || "",
            parent: this.parent_name
                || (this.frm && this.frm.doc && this.frm.doc.name) || "",
            parenttype: "Quotation",
        };
        if (row.qty !== undefined && row.qty !== null) params.qty = row.qty;
        params.uom = values.uom || alumglass.product_uom(row.uom, this._bom_meta && this._bom_meta.uom);
        return params;
    }

    // Gọi API PREVIEW (`preview_bom`) — ⛔ KHÔNG ghi DB, ⛔ không cần đồng bộ
    // dòng xuống DB trước (tham số đi trong `params`).
    // Tách riêng để `_run_preview` giữ ngắn gọn + tái dùng seq-guard.
    // `manual` (xem `_run_preview`) chỉ dùng để quyết định CÓ popup lỗi-cảnh báo.
    // `capturedSig` = chữ ký lựa chọn kính lúc lượt này bắt đầu — kết quả về
    // chỉ được gắn "Đã áp dụng" nếu chữ ký hiện tại vẫn đúng là nó.
    // `params` = tham số của lượt này (mặc định dựng từ trạng thái dialog).
    _exec_calculate_bom($container, seq, manual, capturedSig, params) {
        const self = this;
        if (!$container || !$container.length) $container = this._preview_container();
        params = params || this._preview_params({});
        const cdn = (this.child_doc && this.child_doc.name) || "";
        // Dòng MỚI chưa có trong DB ⇒ ⛔ gửi tên (server sẽ tra DB và ném lỗi).
        const is_local = !cdn || String(cdn).indexOf("new-") === 0;

        frappe.call({
            method: "alumglass.api.preview_bom",
            args: {
                quotation_item_name: is_local ? "" : cdn,
                params: JSON.stringify(params),
            },
            callback: (r) => {
                if (seq !== self._preview_seq) return; // stale — có preview mới hơn đã chạy
                // Instance đã đóng (người dùng đóng dialog khi preview đang chạy)
                // ⇒ ⛔ ghi kết quả: dialog MỚI trên cùng dòng có thể đã tính ra
                // số đúng, kết quả cũ về muộn sẽ ghi đè (giá sai được Lưu).
                if (self._dialog_open === false) {
                    self._finish_preview_waiters();
                    self._clear_primary_busy_if_idle();
                    return;
                }
                if (!$container.length) {
                    // Dialog đã đóng/không còn panel preview → đừng treo chỗ chờ.
                    self._finish_preview_waiters();
                    self._clear_primary_busy_if_idle();
                    return;
                }
                if (r.message) {
                    if (r.message.async) {
                        // BOM lớn — job đã enqueue (⛔ server không ghi status/job
                        // id xuống DB; trạng thái chỉ nằm trên dòng TRONG PHIÊN
                        // này, đóng tab là mất — Owner chốt 2026-11-21).
                        $container.html(self._preview_progress_html(
                            r.message.message || __("Đang tính BOM lớn trong nền — có thể mất vài phút...")
                        ));
                        self._write_result_to_row(null, {
                            status: "Queued", job_id: r.message.job_id || "",
                        });
                        self._listen_realtime(r.message.job_id, $container, capturedSig);
                    } else {
                        // Kết quả đồng bộ — ghi ĐỦ bộ xuống dòng TRÊN FORM
                        // (al_bom_result + al_gia_ban + al_gia_vat + rate + trạng
                        // thái); DB chỉ đổi khi người dùng bấm Lưu báo giá.
                        const accessoryIssue = alumglass.quotation._accessory_selection_issue(r.message);
                        self._write_result_to_row(r.message, { status: "Success" });
                        self._preview_unsaved = !accessoryIssue;
                        // `rate` vừa đổi ⇒ tổng tiền trên màn hình phải tính lại
                        // (server không còn ghi tổng giúp).
                        alumglass.quotation._refresh_totals(self.frm);
                        self._render_display_model(
                            $container, is_local ? "" : cdn, manual,
                            JSON.stringify(r.message));
                        // Tính xong → trạng thái kính "Đang áp dụng" → "Đã áp dụng"
                        // (chỉ khi kính chưa bị đổi giữa lúc tính — xem hàm).
                        self._finish_preview_with_glass(capturedSig);
                        // Preview thủ công thành công ⇒ nhả trạng thái bận nếu
                        // không còn lượt Áp dụng nào đang chờ (tránh nút kẹt).
                        self._clear_primary_busy_if_idle();
                    }
                } else {
                    $container.html(self._calc_attempted
                        ? self._preview_error_html(__("Không có kết quả. Kiểm tra lại tham số đầu vào."))
                        : self._idle_preview_html());
                    self._finish_preview_waiters();
                    self._clear_primary_busy_if_idle();
                }
            },
            error: (err) => {
                if (seq !== self._preview_seq) return;
                // Instance đã đóng ⇒ ⛔ vẽ lỗi lên dialog đã đóng; chỉ mở khoá.
                if (self._dialog_open === false) {
                    self._finish_preview_waiters();
                    self._clear_primary_busy_if_idle();
                    return;
                }
                if ($container.length) {
                    // Lỗi mạng/hệ thống lúc tự preview (chưa bấm tính/áp dụng)
                    // ⇒ giữ trung tính, ⛔ dội khung đỏ; bấm Preview mới báo.
                    if (manual === true || self._calc_attempted === true) {
                        // Đưa nguyên err (không String() trước) để sanitize rút câu
                        // người-đọc-được từ object response lỗi.
                        $container.html(self._preview_error_html(err));
                    } else {
                        $container.html(self._idle_preview_html());
                    }
                }
                self._finish_preview_waiters();
                self._clear_primary_busy_if_idle();
            },
        });
    }

    // Mở lại dialog / hiển thị kết quả cũ (⛔ force_notify) ⇒ chưa bấm tính/
    // áp dụng thì ẩn TOÀN BỘ lỗi/cảnh báo (thiếu dữ liệu, cấu hình bộ phụ
    // kiện, kính vượt khổ, lỗi công thức…) khỏi banner/popup; chỉ trả bảng
    // kết quả trung tính. Vừa tính xong / bấm «Preview tính giá»
    // (`force_notify=true`) hoặc đã bật cờ (`_calc_attempted`) ⇒ hiện đầy đủ
    // (riêng nhóm thiếu lựa chọn phụ kiện thay bằng lời nhắc trung tính).
    _split_calc_errors_for_display(errors, force_notify) {
        const allow = force_notify === true || this._calc_attempted === true;
        if (!allow) return { errors: [], hint: "" };
        if (force_notify) return { errors: errors, hint: "" };
        const split = alumglass.quotation.split_accessory_missing_selection_errors(errors);
        if (!split.removed) return { errors: errors, hint: "" };
        return {
            errors: split.errors,
            hint: this._missing_accessory_hint_html(split.missingText || ""),
        };
    }

    // Tuỳ chọn bảng "Chi tiết vật tư" của dialog: số lượng báo giá (nhân Tổng
    // SL / Thành tiền), độ dày nhôm dự phòng (biến vai trò thickness) và
    // metadata nhóm chi phí server trả trong `_bom_meta` (nếu có). Thiếu hết
    // ⇒ trung tính (row_qty = 1, không dày dự phòng).
    _line_table_opts() {
        const meta = this._bom_meta || {};
        const roles = alumglass.quotation.variable_roles(meta);
        let vars = {};
        try { vars = this._collect_vars() || {}; } catch (e) { vars = {}; }
        const thicknessVar = roles.thickness || "";
        let thickness = thicknessVar ? vars[thicknessVar] : "";
        if (thicknessVar && (thickness === undefined || thickness === null
                || String(thickness).trim() === "")) {
            let existing = {};
            try { existing = this._parse_existing() || {}; } catch (e) { existing = {}; }
            if (existing[thicknessVar] !== undefined && existing[thicknessVar] !== null
                    && String(existing[thicknessVar]).trim() !== "") {
                thickness = existing[thicknessVar];
            }
        }
        const childQty = Number(this.child_doc && this.child_doc.qty);
        return {
            row_qty: childQty > 0 ? childQty : 1,
            thickness_fallback: thickness,
            bucket_meta: Array.isArray(meta.bucket_meta) ? meta.bucket_meta : [],
            bucket_labels: (meta.bucket_labels && typeof meta.bucket_labels === "object")
                ? meta.bucket_labels : {},
        };
    }

    // Render preview TỐI ƯU: lấy display model (label + công thức) từ server
    // rồi render qua `alumglass.render_bom_result_display` — renderer dùng chung.
    // `force_notify` = user vừa chủ động bấm tính / vừa có kết quả mới về → luôn
    // popup lỗi-cảnh báo; mở lại panel xem kết quả CŨ thì chỉ hiện banner.
    // `result_json` (tuỳ chọn) = chuỗi `al_bom_result` ĐANG NẰM TRÊN DÒNG — khi
    // có, server dựng display từ chính chuỗi đó thay vì đọc DB (mở lại dialog
    // phải thấy đúng kết quả của dòng, kể cả khi dòng mới hơn bản trong DB).
    // Rỗng ⇒ giữ nguyên đường đọc DB cũ.
    _render_display_model($container, qi_name, force_notify, result_json) {
        const self = this;
        if (!$container || !$container.length) $container = this._preview_container();
        if (!$container.length) return;

        // Dòng MỚI (`new-…`) chưa có trong DB ⇒ server không có gì để tra
        // quyền / cost template, và API đọc DB sẽ ném "không tìm thấy dòng".
        // Dựng bảng NGAY từ kết quả trong tay, cùng renderer dùng chung.
        const is_local = !qi_name || String(qi_name).indexOf("new-") === 0;
        if (is_local) {
            this._render_result_json($container, result_json, force_notify);
            return;
        }

        // Dòng Quotation Item đang mở — cần cho nút "Vì sao ra số này?" của
        // từng dòng vật tư (dialog giải thích cần biết tra ở dòng nào).
        const qi_ref = (this.child_doc && this.child_doc.name) || qi_name;

        const args = { quotation_item_name: qi_name };
        if (result_json) args.result_json = result_json;

        frappe.call({
            method: "alumglass.api.get_result_display",
            args: args,
            callback: (r) => {
                if (!$container || !$container.length) return;
                if (r.message && r.message.summary && r.message.summary.calculated) {
                    // F2: `errors` (kính VƯỢT khổ tối đa, lỗi công thức...) nay
                    // được dán ngay TRÊN bảng kết quả + popup một lần — trước
                    // đây frontend bỏ qua hoàn toàn nên báo giá sai không ai biết.
                    const shown = self._split_calc_errors_for_display(
                        r.message.errors, force_notify);
                    $container.html(self._unsaved_banner()
                        + shown.hint
                        + alumglass.calc_errors_banner(shown.errors)
                        + alumglass.render_bom_result_display(r.message, Object.assign({
                            compact: true, show_trace: false,
                            quotation_item: qi_ref,
                            // Kết quả vừa tính (chưa/không lưu DB) ⇒ nút
                            // "Vì sao ra số này?" giải thích CHÍNH kết quả này.
                            explain_result_json: result_json || "",
                            explain_parent: (self.frm && self.frm.doc && self.frm.doc.name) || "",
                        }, self._line_table_opts())));
                    alumglass.notify_calc_errors(shown.errors, {
                        dedupe_key: qi_name, force: !!force_notify,
                    });
                    return;
                }
                // Server trả display trống (chưa tính / chưa lưu) — fallback raw nếu có
                self._render_result_json($container, result_json, force_notify);
            },
            error: (err) => {
                if ($container && $container.length) {
                    // Lỗi nạp bảng kết quả lúc tự preview (chưa bấm tính) ⇒
                    // trung tính; bấm Preview mới hiện lỗi đỏ.
                    if (force_notify === true || self._calc_attempted === true) {
                        $container.html(self._preview_error_html(err));
                    } else {
                        $container.html(self._idle_preview_html());
                    }
                }
            },
        });
    }

    // Render kết quả THÔ (response engine) bằng renderer dùng chung.
    // Dùng cho: dòng MỚI (chưa có tên trong DB) và khi server không dựng
    // được display model. `result_json` = chuỗi JSON client vừa nhận.
    _render_result_json($container, result_json, force_notify) {
        if (!$container || !$container.length) return;
        let raw = null;
        try { raw = JSON.parse(result_json || "{}"); } catch (e) { raw = null; }
        if (!raw || (!raw.lines && !raw.cost_template)) {
            $container.html(this._preview_progress_html(__("Đang tải kết quả...")));
            return;
        }
        const is_local = !this.child_doc || !this.child_doc.name
            || String(this.child_doc.name).indexOf("new-") === 0;
        const qi_ref = is_local ? "" : (this.child_doc && this.child_doc.name) || "";
        const shown = this._split_calc_errors_for_display(raw.errors, force_notify);
        $container.html(this._unsaved_banner()
            + shown.hint
            + alumglass.calc_errors_banner(shown.errors)
            + alumglass.render_bom_result_display(
                alumglass.raw_to_display(raw), Object.assign({
                    compact: true, show_trace: false,
                    quotation_item: qi_ref,
                    // Dòng MỚI: không có dòng trong DB ⇒ nguồn DUY NHẤT để
                    // giải thích là kết quả đang hiển thị (`result_json`).
                    explain_result_json: result_json || "",
                    explain_parent: (this.frm && this.frm.doc && this.frm.doc.name) || "",
                }, this._line_table_opts())));
        alumglass.notify_calc_errors(shown.errors, {
            dedupe_key: (this.child_doc && this.child_doc.name) || "preview-local",
            force: !!force_notify,
        });
    }

    // Chỉ báo "kết quả CHƯA lưu" — bắt buộc phải có cùng phase 1 (design §5.3):
    // preview ⛔ không ghi DB, người dùng có thể tưởng giá đã lưu và gửi khách
    // bản in mang giá CŨ. Câu chữ: người-đọc-được, nêu đúng việc cần làm VÀ
    // hậu quả nếu bỏ qua (UX1 2026-11-21 — câu cũ thiếu vế hậu quả).
    _unsaved_banner() {
        if (!this._preview_unsaved) return "";
        // Chế độ trang Tính giá nhanh khác chế độ báo giá: nút thật và nơi
        // chứa kết quả khác hẳn ⇒ câu phải theo đúng chế độ đang chạy.
        const message = this.standalone
            ? __("Kết quả tính giá chưa được áp dụng vào sản phẩm này. Bấm «Áp dụng vào dòng đang tính» để cập nhật giá, rồi «Lưu nháp trang» nếu muốn giữ khi mở lại trang.")
            : __("Bấm «Áp dụng vào dòng», rồi đóng hộp thoại và bấm Lưu báo giá.");
        return `<div class="al-preview-unsaved" style="margin-bottom:6px;padding:6px 8px;
            background:#eef2ff;border:1px solid #c7d2fe;border-radius:4px;font-size:12px;color:#3730a3;">
            💾 ${message}</div>`;
    }

    // Fallback đồng bộ (giữ chân cho code cũ): render raw qua renderer dùng chung.
    _build_preview_html(data) {
        return alumglass.render_bom_result_display(
            alumglass.raw_to_display(data), Object.assign({
                compact: true, show_trace: false,
                quotation_item: (this.child_doc && this.child_doc.name) || "",
            }, this._line_table_opts()));
    }

    // ── Parse existing al_bom_vars JSON ────────────────────────────
    _parse_existing() {
        try { return JSON.parse(this.child_doc.al_bom_vars || "{}"); } catch (e) { return {}; }
    }

    // ── Escape helper ─────────────────────────────────────────────
    _esc_html(str) {
        return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    // ── Thu thập `al_bom_vars` từ TRẠNG THÁI HIỆN TẠI của dialog ────
    // THUẦN ĐỌC: ⛔ không ghi dòng/DB. Tách khỏi `_save()` để đường hỏi giá
    // kính (phase 1.5) gửi server đúng biến người dùng đang sửa — preview
    // không còn ghi DB trước khi hỏi giá.
    _collect_vars() {
        const vars = {};

        // ── Thu thập biến từ controls động (Variable Set) ─────────
        this._var_controls.forEach(({ var_name, ctrl }) => {
            let val = ctrl.get_value();
            if (val !== undefined && val !== null && val !== "") {
                vars[var_name] = val;
            }
        });

        const keys = alumglass.quotation.variable_keys(this._bom_meta);

        // ── Map kính theo vị trí (khoá do server khai trong variable_keys) ──
        if (this._glass_controls && this._glass_controls.length && keys.glass_map) {
            const glassMap = {};
            let anySet = false;
            this._glass_controls.forEach(({ rep, ctrl }) => {
                const v = ctrl.get_value();
                if (v !== undefined && v !== null && String(v).trim() !== "") {
                    glassMap[rep] = String(v).trim();
                    anySet = true;
                }
            });
            if (anySet) vars[keys.glass_map] = glassMap;
        }

        // ── Map màu theo vị trí (khoá server khai trong variable_keys) ──────
        if (this._color_controls && this._color_controls.length && keys.color_map) {
            const colorMap = {};
            let anyColorSet = false;
            this._color_controls.forEach(({ rep, ctrl }) => {
                const v = ctrl.get_value();
                if (v !== undefined && v !== null && String(v).trim() !== "") {
                    colorMap[rep] = String(v).trim();
                    anyColorSet = true;
                }
            });
            if (anyColorSet) vars[keys.color_map] = colorMap;
        }

        // ── Thu thập extra vars từ Table field chuẩn Frappe ────────
        const extraKey = keys.extra_vars || "extra_vars";
        vars[extraKey] = {};
        const extra_rows = (this.dialog && this.dialog.fields_dict?.["extra_vars"]?.df.data) || [];
        (extra_rows || []).forEach(row => {
            if (row.var_name && row.var_name.trim()) {
                const var_type = alumglass.normalize_var_type(row.var_type);
                let val = row.var_value;
                if (var_type === "Float" || var_type === "Int") {
                    val = parseFloat(val);
                    if (isNaN(val)) val = 0;
                } else if (var_type === "Check") {
                    val = val === "true" || val === "1" || val === true;
                }
                vars[extraKey][row.var_name.trim()] = val;
            }
        });

        // ── Override cấu hình (V6 Phase 1: editable fields) ─────────
        // Lưu vào al_bom_vars dạng override keys để engine đọc (Phase 4).
        // Chỉ lưu khi user đổi khác default BOM — tránh nhiễu al_bom_vars.
        const dlg = this.dialog;
        if (dlg) {
            const over = this._collect_overrides();
            Object.keys(over).forEach(k => { vars[k] = over[k]; });
        }
        return vars;
    }

    // ── Tham số dòng ĐANG NẰM TRÊN DIALOG (phase 1.5) ──────────────
    // Cùng whitelist với `preview_bom`. Dùng cho các API CHỈ ĐỌC cần biết
    // trạng thái người dùng đang thấy (`get_variable_set_for_bom`,
    // `get_glass_master_price`) — preview ⛔ không ghi DB nên server đọc DB
    // sẽ ra bản CŨ/rỗng.
    // Nguồn `al_bom_vars`:
    //   · dialog đã dựng vùng biến/kính (_var_controls/_glass_controls) ⇒
    //     `_collect_vars()` — biến người dùng ĐANG sửa;
    //   · còn lại (vd vừa mở dialog, chưa dựng) ⇒ chuỗi trên DÒNG đang mở.
    // ⛔ Không gửi tiền tệ/bảng giá/khách hàng — server luôn đọc từ cha trong DB.
    _dialog_state_params() {
        const values = this._collect_row_values();
        let vars_json = values.al_bom_vars || "{}";
        const collected = (this._var_controls && this._var_controls.length)
            || (this._glass_controls && this._glass_controls.length);
        if (collected) {
            try {
                vars_json = JSON.stringify(this._collect_vars());
            } catch (e) {
                vars_json = values.al_bom_vars || "{}";
            }
        }
        return {
            al_bom: values.al_bom || "",
            al_bom_version: values.al_bom_version || "",
            al_bom_vars: vars_json,
            item_code: values.item_code || "",
            item_name: values.item_name || "",
            uom: values.uom,
            parent: this.parent_name
                || (this.frm && this.frm.doc && this.frm.doc.name) || "",
            parenttype: "Quotation",
        };
    }

    _save(opts) {
        const vars = this._collect_vars();

        // ── Lưu vào Quotation Item ─────────────────────────────────
        // ⛔ KHÔNG ghi DB ở đây: chỉ cập nhật dòng TRÊN PHIẾU (bộ nhớ trình
        // duyệt) + đánh dấu phiếu "có thay đổi". DB chỉ ghi khi người dùng
        // bấm Lưu báo giá (yêu cầu Owner 2026-11-21). Ngoại lệ duy nhất là
        // nhánh cần engine tính giá — `_run_preview` tự sync trước khi gọi
        // server, không phải việc của hàm này.
        const cdt = this.child_doc.doctype || "Quotation Item";
        const cdn = this.child_doc.name;
        const vars_json = JSON.stringify(vars, null, 2);
        if (cdn) {
            // `al_bom_vars` LUÔN ghi (nguồn: biến vừa thu thập từ dialog).
            this._write_row_field(cdt, cdn, "al_bom_vars", vars_json);
            // 4 field còn lại: đọc từ CHÍNH DIALOG (`_collect_row_values`
            // rơi về `child_doc`/dòng hiện có khi dialog không trả giá trị).
            // Đây là chỗ sửa lỗi "đổi BOM Version trong dialog mà dòng vẫn
            // giữ giá trị cũ": trước đây chỉ đọc `dialog.get_value` và bỏ qua
            // khi rỗng, còn `_apply_row_to_form` lại chép `child_doc` cũ đè
            // lên dòng lưới.
            const values = this._collect_row_values();
            ["al_bom", "al_bom_version", "item_code", "item_name", "uom"].forEach((fn) => {
                this._write_row_field(cdt, cdn, fn, values[fn]);
            });
        }
        // Ghi thẳng xuống object dòng trong `frm.doc.items` (lưới + lần Lưu
        // phiếu sau đọc từ đây) — idempotent với `_write_row_field`. Gọi NGOÀI
        // khối `if (cdn)`: dòng chưa có `name` thật vẫn phải nhận giá trị
        // (dò theo `idx`).
        this._apply_row_to_form();

        // Chẩn đoán (chỉ Console, ⛔ ném): ghi xong mà version TRÊN DIALOG vẫn
        // khác version của dòng trên lưới ⇒ có đường khác đang đè giá trị vừa
        // ghi. Bỏ qua ô trống/không đọc được (ô trống ≠ bằng chứng lệch).
        try {
            const dialogVersion = this._dialog_field_value("al_bom_version");
            const row = this._find_form_row();
            if (dialogVersion && row) {
                const norm = (v) => (v === undefined || v === null ? "" : String(v));
                if (norm(dialogVersion) !== norm(row.al_bom_version)) {
                    console.warn("[alumglass] ghi version xong vẫn lệch",
                        { dialog: dialogVersion, row: row.al_bom_version });
                }
            }
        } catch (e) { /* chỉ là chẩn đoán — ⛔ được làm hỏng việc lưu */ }

        // Phiếu phải mang cờ "có thay đổi" để nút Lưu của form bật — kể cả khi
        // chỉ có `al_bom_vars` đổi (giá trị mới giống hệt giá trị cũ).
        if (this.frm && this.frm.doc && !this.frm.doc.__unsaved) {
            this.frm.doc.__unsaved = 1;
        }

        // ⛔ KHÔNG tự bắn thông báo: toast bắn khi dialog còn mở sẽ bị modal
        // che, và nhánh chờ preview (tới 20s) làm toast 7s hết hạn trước khi
        // người dùng đọc. Trả thông tin để `_on_primary_action` báo SAU
        // `dialog.hide()`. `opts.notify` giữ lại cho tương thích lời gọi cũ
        // nhưng không còn tác dụng — mọi đường gọi `_save()` đều im lặng.
        return {
            row_name: cdn || "",
            // `al_bom_vars` vừa thu thập — `_run_preview` gửi nguyên chuỗi này
            // trong `params` của `preview_bom` (engine ⛔ không đọc DB nữa).
            vars_json: vars_json,
            is_new: !!(
                String(cdn || "").indexOf("new-") === 0
                || (this.child_doc && this.child_doc.__islocal)
            ),
        };
    }

    // Thông báo trạng thái của nút 💾 Lưu — gọi SAU khi dialog đóng.
    // Màu XANH DƯƠNG, ⛔ không xanh lá: trong app này xanh lá nghĩa là đã xong
    // thật (đã ghi DB), còn ở đây mới chỉ sửa dòng trên form.
    // Từ phase 1 "Preview không ghi DB" (Owner chốt 2026-11-21) MỌI đường lưu
    // của dialog đều chỉ ghi dòng trên form — kể cả dòng mới (⛔ không còn
    // `frm.save()` ngầm) ⇒ chỉ còn 2 câu, theo dòng cũ/mới.
    // Câu dài hơn 100 ký tự ⇒ để 7 giây cho người dùng đọc kịp.
    _notify_params_applied(info) {
        info = info || {};
        const message = info.is_new
            ? __("Đã thêm dòng vào phiếu — chưa lưu vào báo giá. Bấm nút Lưu trên báo giá để lưu.")
            : __("Đã áp dụng tham số vào dòng này — chưa lưu vào báo giá. Bấm nút Lưu trên báo giá để lưu.");
        frappe.show_alert({ message: message, indicator: "blue" }, 7);
    }

    // ── Override keys từ các field cấu hình editable (V6 Phase 1) ──
    // Chỉ ghi khi user đổi khác default (lấy từ _bom_meta) — engine Phase 4
    // đọc khoá override theo metadata `variable_keys` server trả.
    _collect_overrides() {
        const out = {};
        const dlg = this.dialog;
        if (!dlg) return out;
        const m = this._bom_meta || null;

        const valOf = fieldname => this._dialog_field_value(fieldname);
        const defOf = fieldname => (m && m[fieldname] != null) ? m[fieldname] : "";

        const keys = alumglass.quotation.variable_keys(m);
        const overrides = [
            [keys.accessory_brand, "al_accessory_brand", "accessory_brand"],
            [keys.accessory_set, "al_accessory_set", "accessory_set_code"],
            [keys.profile_system, "al_profile_system", "profile_system_code"],
            [keys.cost_template, "al_cost_template", "cost_template_code"],
            [keys.bom_name, "al_bom_name", "bom_name"],
            [keys.brand, "al_brand", "brand"],
        ];
        overrides.forEach(([key, fieldname, metaKey]) => {
            if (!key) return;
            const v = valOf(fieldname);
            const def = defOf(metaKey);
            if (v !== undefined && v !== null && String(v).trim() !== "" && String(v) !== String(def || "")) {
                out[key] = v;
            }
        });
        return out;
    }
};
