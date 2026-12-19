// Trang "Tính giá & lập báo giá" (pricing-center) — theo mockup
// `mau_mockup_baogia.html`.
//
// Luồng: thêm sản phẩm từ danh mục BOM → chọn thẻ sản phẩm → nhập tham số /
// kính / màu / biến hệ thống ngay khối Chi tiết → "Tính lại" (preview BOM) hoặc
// mở hộp thoại dùng chung `alumglass.quotation.ItemParamDialog` (standalone) để
// chọn đủ cấu hình → lưu nháp / tạo Quotation nháp → xem & in 6 báo cáo.
//
// Hàm logic thuần (không chạm DOM) nằm ở `frappe.pricing_center.logic` để test
// Node. Mã định danh tiếng Anh; chữ người dùng thấy luôn có dấu.

frappe.provide("frappe.pricing_center");

frappe.pricing_center.DRAFT_KEY = "alumglass_pricing_center_draft_v1";

(function (ns) {
	"use strict";

	// ══════════════════════════════════════════════════════════════════
	// Logic thuần — test Node (test_pricing_center.js)
	// ══════════════════════════════════════════════════════════════════
	function _num(value) {
		if (value === null || value === undefined || value === "") return 0;
		const n = Number(String(value).replace(",", "."));
		return isFinite(n) ? n : 0;
	}

	function _round(value, digits) {
		const f = Math.pow(10, digits === undefined ? 2 : digits);
		return Math.round(_num(value) * f) / f;
	}

	function _has_value(value) {
		return value !== null && value !== undefined && String(value).trim() !== "";
	}

	function _parse_vars(raw) {
		if (raw && typeof raw === "object" && !Array.isArray(raw)) return Object.assign({}, raw);
		if (typeof raw === "string" && raw.trim()) {
			try {
				const parsed = JSON.parse(raw);
				if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
					return Object.assign({}, parsed);
				}
			} catch (e) { /* tham số hỏng ⇒ coi như rỗng */ }
		}
		return {};
	}

	const ENUM_LABELS = {
		IMPORT: "Nhập khẩu",
		DOMESTIC: "Trong nước",
		POWDER_COATED: "Sơn tĩnh điện",
		ANODIZED: "Anodized",
		WOOD_GRAIN: "Vân gỗ",
		// Đồng bộ nhãn ô «Cách chọn mã» của AL Bom Item (al_bom_item.js);
		// giá trị lưu DB giữ nguyên enum Fixed/Rule.
		FIXED: "Mã cố định",
		RULE: "Theo quy tắc",
	};

	const TECHNICAL_PARAM_KEYS = [
		"glass_master", "glass_master_map", "color_master_map", "aluminum_color",
		"accessory_set", "extra_vars", "brand", "profile_system", "cost_template",
	];

	const INTERNAL_LINK_DOCTYPES = [
		"AL Glass Master", "AL Accessory Set", "AL Profile System", "AL Cost Template", "Brand",
	];

	const STATUS_LABELS = {
		priced: "Đã tính giá",
		unpriced: "Chưa tính giá",
		error: "Cần kiểm tra",
	};

	const KNOWN_COST_LABELS = {
		GIA_BAN: "Giá bán chưa VAT",
		GIA_VAT: "Giá bán đã VAT",
		GIA_THANH: "Tổng chi phí",
		TONG_CHI_PHI: "Tổng chi phí",
		LOI_NHUAN: "Lợi nhuận",
		PROFIT: "Lợi nhuận",
		TONG_VL: "Vật liệu",
		TONG_NC: "Nhân công",
		TONG_OH: "Chi phí chung",
		TONG_MAY: "Máy",
		MAY: "Máy",
		VAT: "Thuế GTGT",
		THUE: "Thuế",
	};

	const KNOWN_BUCKET_LABELS = {
		VL_NHOM: "Vật liệu nhôm",
		VL_KINH: "Vật liệu kính",
		VL_PK: "Phụ kiện",
		VL_VTP: "Vật tư phụ",
		NC: "Nhân công",
		OH: "Chi phí chung",
		MAY: "Máy",
	};

	// Có lỗi/cảnh báo trong `result.errors`? Chịu cả dạng object lồng
	// ({bom_items: {...}, cost_template: {...}}), mảng hay chuỗi.
	function _has_issues(errors) {
		if (!errors) return false;
		if (Array.isArray(errors)) return errors.some((item) => _has_issues(item));
		if (typeof errors === "string") return errors.trim() !== "";
		if (typeof errors === "object") {
			return Object.keys(errors).some((key) => _has_issues(errors[key]));
		}
		return false;
	}

	function _unique_texts(list) {
		const seen = {};
		const out = [];
		(list || []).forEach((item) => {
			const text = String(item || "").trim();
			if (!text || seen[text]) return;
			seen[text] = true;
			out.push(text);
		});
		return out;
	}

	// Rút câu người đọc được từ `errors` — ưu tiên bộ dịch dùng chung của lõi
	// dialog (nếu đã nạp), không phơi khoá kỹ thuật/traceback.
	function _issue_messages(errors) {
		if (!_has_issues(errors)) return [];
		try {
			if (alumglass.quotation && typeof alumglass.collect_calc_errors === "function") {
				const items = alumglass.collect_calc_errors(errors) || [];
				const messages = items
					.map((it) => (it && it.message ? String(it.message) : ""))
					.filter(Boolean);
				if (messages.length) return _unique_texts(messages);
			}
		} catch (e) { /* rơi về cách đọc thô bên dưới */ }
		const out = [];
		const pick = (value) => {
			if (value === null || value === undefined) return;
			if (typeof value === "string") {
				const text = value.trim();
				if (!text) return;
				if (/_/.test(text) && !/\s/.test(text)) return; // mã khoá kỹ thuật
				if (/traceback|exception|error:/i.test(text)) return;
				out.push(text);
			} else if (Array.isArray(value)) {
				value.forEach(pick);
			} else if (typeof value === "object") {
				if (typeof value.message === "string") pick(value.message);
				else if (typeof value.msg === "string") pick(value.msg);
				else Object.keys(value).forEach((key) => pick(value[key]));
			}
		};
		pick(errors);
		return _unique_texts(out);
	}

	function _issue_note(errors) {
		const messages = _issue_messages(errors);
		if (!messages.length) {
			return __("Kết quả tính giá có lỗi hoặc cảnh báo. Sửa tham số rồi tính lại.");
		}
		return __("Cần kiểm tra: {0} Sửa tham số rồi tính lại.",
			[messages.slice(0, 3).join(" · ")]);
	}

	function _clear_price_fields(row) {
		row.unit_price = 0;
		row.amount = 0;
		row.price_before_vat = 0;
		return row;
	}

	function _iso_add_days(date_text, days) {
		const text = String(date_text || "").trim();
		const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
		if (!m) return "";
		const base = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
		if (!isFinite(base.getTime())) return "";
		base.setUTCDate(base.getUTCDate() + Math.round(_num(days)));
		const pad = (n) => (n < 10 ? "0" + n : String(n));
		return base.getUTCFullYear() + "-" + pad(base.getUTCMonth() + 1) + "-" + pad(base.getUTCDate());
	}

	const logic = {
		STATUS_LABELS: STATUS_LABELS,
		KNOWN_COST_LABELS: KNOWN_COST_LABELS,
		KNOWN_BUCKET_LABELS: KNOWN_BUCKET_LABELS,

		format_money: function (value) {
			const n = _num(value);
			if (typeof format_currency === "function") return format_currency(n);
			return n.toLocaleString("vi-VN") + " đ";
		},

		format_number: function (value, digits) {
			const n = _num(value);
			if (typeof format_number === "function") return format_number(n, null, digits);
			return n.toLocaleString("vi-VN");
		},

		// Khoá cache meta của 1 dòng (BOM + phiên bản + tham số).
		meta_key_for_row: function (row) {
			if (!row) return "";
			return [row.al_bom || "", row.al_bom_version || "", row.al_bom_vars || "{}"].join("|");
		},

		// Các dòng cần nạp meta/config (chưa có trong cache) — dùng cho thêm
		// hàng loạt, tải lại báo giá và «Tính lại tất cả».
		rows_needing_meta: function (rows, cache) {
			const c = cache || {};
			return (Array.isArray(rows) ? rows : []).filter((row) => {
				if (!row || !row.al_bom) return false;
				return !c[logic.meta_key_for_row(row)];
			});
		},

		// Ký hiệu + màu phân tích chi phí: đủ cho mọi số dòng (⛔ cắt ở 8).
		cost_symbol: function (idx) {
			const marks = ["●", "▲", "■", "◆", "★", "▼", "⬟", "✦", "✚", "◉", "◈", "⬢", "✖", "◐", "⬤", "⬣"];
			const colors = [
				"#1a6db8", "#2f9e6e", "#d48a17", "#7a5bb5", "#16858d", "#c0504d",
				"#5b7c99", "#8a9a4b", "#b8578a", "#4f6d2f", "#a65d1f", "#3f5fbf",
			];
			const i = Math.max(0, Math.floor(_num(idx)));
			const round = Math.floor(i / marks.length);
			const mark = round === 0 ? marks[i % marks.length] : marks[i % marks.length] + String(round + 1);
			const color = i < colors.length
				? colors[i]
				: "hsl(" + ((i * 137.508) % 360).toFixed(1) + ", 58%, 42%)";
			return { mark: mark, color: color };
		},

		catalog_item_key: function (item, idx) {
			return String((item && (item.bom || item.item_code)) || (idx === undefined ? "" : idx));
		},

		// Nhãn phiên bản BOM người-đọc-được; ⛔ trả docname kỹ thuật thô.
		row_version_label: function (row, config) {
			const r = row || {};
			const cfg = config || {};
			const label = String(r.al_bom_version_name || r.version_name || cfg.version_label || "").trim();
			if (label) return label;
			if (r.al_bom_version || cfg.current_version) return __("Phiên bản chưa đặt tên");
			return "";
		},

		status_label: function (code) {
			return __(STATUS_LABELS[code] || STATUS_LABELS.unpriced);
		},

		status_class: function (code) {
			return code === "priced" ? "al-pc-badge-priced"
				: (code === "error" ? "al-pc-badge-error" : "al-pc-badge-unpriced");
		},

		// Nhãn tham số nhanh: chỉ thêm "(mm)" khi nhãn CHƯA có đơn vị nào, tránh
		// lặp kiểu "Chiều rộng (mm) (mm)" hoặc gắn nhầm mm cho ô đã là (m).
		quick_param_label: function (raw_label) {
			const label = String(raw_label || "").trim();
			if (!label) return "";
			const has_unit = /\([^)]*\)\s*$/.test(label)
				|| /\b(mm|cm|m|m2|m²)\b/i.test(label)
				|| /%/.test(label);
			const hint_mm = !has_unit
				&& /rộng|cao|chiều|width|height|transom|side|lite/i.test(label)
				&& !/cánh|panel|số lượng|count/i.test(label);
			return __(label) + (hint_mm ? " (mm)" : "");
		},

		// Thời điểm khôi phục nháp: "HH:MM ngày DD/MM/YYYY" (rỗng nếu thiếu/hỏng).
		draft_time_text: function (saved_at) {
			if (!saved_at) return "";
			const d = new Date(saved_at);
			if (!isFinite(d.getTime())) return "";
			const pad = (n) => (n < 10 ? "0" + n : String(n));
			const time = pad(d.getHours()) + ":" + pad(d.getMinutes());
			const date = pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear();
			return __("{0} ngày {1}", [time, date]);
		},

		// Cộng ngày vào ngày ISO YYYY-MM-DD (không lệch múi giờ).
		add_days: function (date_text, days) {
			return _iso_add_days(date_text, days);
		},

		valid_till_from: function (quote_date, days) {
			const n = _num(days);
			if (n <= 0) return "";
			return _iso_add_days(quote_date, n);
		},

		// Chuẩn hoá 1 dòng từ payload dialog áp dụng vào bảng.
		row_from_apply: function (payload, opts) {
			const p = payload || {};
			const o = opts || {};
			const base_qty = _num(p.qty) > 0 ? _num(p.qty) : 1;
			const qty = _num(o.qty !== undefined ? o.qty : p.qty) > 0 ? _num(o.qty !== undefined ? o.qty : p.qty) : 1;
			const totals = p.totals || {};
			const unit = _round(p.price_before_vat !== undefined ? p.price_before_vat : totals.gia_ban, 4);
			const weight = _round(_num(totals.weight_kg) * qty / base_qty, 2);
			const result = p.result || null;
			const has_result = !!(result && (Array.isArray(result.lines) ? result.lines.length : result.lines)
				|| (result && result.cost_template));
			let status = "priced";
			let note = "";
			if (result && _has_issues(result.errors)) {
				// Có lỗi/cảnh báo (kể cả khi kết quả rỗng vì thiếu tham số) ⇒
				// ⛔ đánh dấu "Đã tính giá"; nêu lý do để sửa.
				status = "error";
				note = _issue_note(result.errors);
			} else if (!has_result) {
				status = "error";
				note = __("Chưa có kết quả tính giá — mở «Chọn tham số & tính giá» rồi bấm «Preview tính giá».");
			} else if (unit <= 0) {
				status = "error";
				note = __("Chưa có giá bán cho sản phẩm này. Kiểm tra bảng giá / mẫu tính giá rồi thử lại.");
			}
			const priced = status === "priced";
			const product_name = p.item_name || p.product_name || p.al_bom || __("Sản phẩm");
			const vars = _parse_vars(p.vars !== undefined ? p.vars : p.al_bom_vars);
			const apply_vars = (p.bom_meta && Array.isArray(p.bom_meta.variables))
				? p.bom_meta.variables : (Array.isArray(p.variables) ? p.variables : []);
			let params_text = p.params_text || "";
			if (apply_vars.length) {
				params_text = logic.params_text_from_vars(vars, apply_vars, o.color_names || {});
			} else {
				params_text = logic.sanitize_params_text(params_text, apply_vars, o.color_names || {});
			}
			const desc_raw = o.description !== undefined ? o.description
				: (p.description !== undefined ? p.description : product_name);
			const row = {
				id: o.id || p.id || ("row-" + Date.now() + "-" + Math.floor(Math.random() * 100000)),
				product_name: product_name,
				item_code: p.product_code || p.item_code || "",
				params_text: params_text,
				qty: qty,
				weight_kg: weight,
				unit_price: priced ? unit : 0,
				amount: priced ? _round(unit * qty, 2) : 0,
				calc_status: status,
				note: note,
				stale: false,
				al_bom: p.al_bom || "",
				al_bom_version: p.al_bom_version || "",
				al_bom_vars: p.al_bom_vars || "{}",
				al_bom_result: p.result_json || (result ? JSON.stringify(result) : ""),
				result: result,
				product_code: p.product_code || p.item_code || "",
				item_image: o.item_image !== undefined ? o.item_image : (p.item_image || ""),
				al_bom_name: p.al_bom_name || (p.bom_meta && p.bom_meta.bom_name) || p.al_bom || "",
				bom_code: p.bom_code || (p.bom_meta && p.bom_meta.bom_code) || p.al_bom || "",
				customer_product_code: o.customer_product_code !== undefined
					? o.customer_product_code : (p.customer_product_code || ""),
				customer_product_code_auto: o.customer_product_code_auto !== undefined
					? !!o.customer_product_code_auto
					: !String(o.customer_product_code !== undefined
						? o.customer_product_code : (p.customer_product_code || "")).trim(),
				description: String(desc_raw === undefined || desc_raw === null ? "" : desc_raw),
				price_before_vat: priced ? unit : 0,
				uom: p.uom || "",
				brand: (p.bom_meta && p.bom_meta.brand) || p.brand || "",
				profile_system: p.profile_system || (p.bom_meta && (p.bom_meta.profile_system_name || p.bom_meta.profile_system_code)) || "",
				accessory_set: p.accessory_set || (p.bom_meta && (p.bom_meta.accessory_set_name || p.bom_meta.accessory_set_code)) || "",
				product_type: p.product_type || (p.bom_meta && p.bom_meta.product_type_name) || "",
				cost_template: p.cost_template || (p.bom_meta && (p.bom_meta.cost_template_name || p.bom_meta.cost_template)) || "",
				glass_summary: p.glass_summary || "",
				sizes: p.sizes || [],
				vars: vars,
			};
			return row;
		},

		// Dòng nháp ban đầu khi thêm 1 BOM từ danh mục (chưa tính giá).
		row_from_catalog: function (meta, config, opts) {
			const m = meta || {};
			const cfg = config || {};
			const o = opts || {};
			const bom = String(o.bom || m.bom || m.bom_set || cfg.bom || "").trim();
			const bom_code = String(o.bom_code || m.bom_code || m.bom_set_code || cfg.bom_code || bom).trim();
			const item_code = String(o.item_code || m.item_code || cfg.item_code || "").trim();
			const product_name = String(
				o.item_name || m.item_name || cfg.item_name || m.bom_name || cfg.bom_name || bom_code || __("Sản phẩm")
			).trim();
			const default_desc = String(
				o.description !== undefined ? o.description
					: (m.item_description || m.description || product_name)
			).trim() || product_name;
			const qty = _num(o.qty) > 0 ? _num(o.qty) : 1;
			const vars = {};
			const sizes = [];
			if (_has_value(o.width) || _has_value(o.height)) {
				const guessed = logic.guess_size_vars(m.variables || cfg.variables || [], o.width, o.height);
				if (guessed.width_var && _has_value(o.width)) {
					vars[guessed.width_var] = _num(o.width) || o.width;
					sizes.push({ var_name: guessed.width_var, label: __("Chiều rộng"), value: o.width, unit: "mm" });
				}
				if (guessed.height_var && _has_value(o.height)) {
					vars[guessed.height_var] = _num(o.height) || o.height;
					sizes.push({ var_name: guessed.height_var, label: __("Chiều cao"), value: o.height, unit: "mm" });
				}
			}
			const glass_summary = Array.isArray(m.glass_groups)
				? m.glass_groups.map((g) => (g && (g.effective_name || g.effective_code || g.default)) || "")
					.filter(Boolean).join(", ")
				: "";
			return {
				id: o.id || ("row-" + Date.now() + "-" + Math.floor(Math.random() * 100000)),
				product_name: product_name,
				item_code: item_code,
				product_code: item_code,
				customer_product_code: String(o.customer_product_code || ""),
				customer_product_code_auto: !String(o.customer_product_code || "").trim(),
				description: default_desc,
				params_text: String(o.params_text || ""),
				qty: qty,
				weight_kg: 0,
				unit_price: 0,
				amount: 0,
				price_before_vat: 0,
				calc_status: "unpriced",
				note: "",
				stale: false,
				al_bom: bom,
				al_bom_version: String(o.version || cfg.current_version || m.current_version || ""),
				al_bom_version_name: String(o.version_name || m.version_name || m.version_label || ""),
				al_bom_vars: JSON.stringify(vars),
				al_bom_result: "",
				result: null,
				item_image: String(o.image !== undefined ? o.image : (m.item_image || cfg.item_image || "")),
				al_bom_name: m.bom_name || cfg.bom_name || "",
				bom_code: bom_code,
				uom: String(o.uom || m.uom || cfg.uom || ""),
				brand: m.brand || cfg.brand || "",
				profile_system: m.profile_system_name || m.profile_system_code || cfg.profile_system_name || "",
				accessory_set: m.accessory_set_name || m.accessory_set_code || cfg.accessory_set_name || "",
				accessory_brand: m.accessory_brand || "",
				product_type: m.product_type_name || cfg.product_type_name || "",
				item_description: String(m.item_description || m.description || ""),
				cost_template: m.cost_template_name || m.cost_template || cfg.cost_template_name || "",
				glass_summary: glass_summary,
				sizes: sizes,
				vars: vars,
			};
		},

		// Đoán tên biến chiều rộng/cao từ danh sách biến của BOM.
		guess_size_vars: function (variables, width, height) {
			const list = Array.isArray(variables) ? variables : [];
			const out = { width_var: "", height_var: "" };
			const text_of = (v) => {
				const raw_name = String((v && v.var_name) || "").trim();
				const raw_label = String((v && v.var_label) || "").trim();
				return {
					name: raw_name,
					text: (raw_name.replace(/_/g, " ") + " " + raw_label).toLowerCase(),
				};
			};
			const is_width = (text) => /(^|\s)(w|width)(\s|$)|rộng|width|chieu rong/.test(text)
				&& !/cao|height/.test(text);
			const is_height = (text) => /(^|\s)(h|height)(\s|$)|cao|height|chieu cao/.test(text);
			list.forEach((v) => {
				if (!v || !v.var_name) return;
				const info = text_of(v);
				const type = String(v.var_type || "");
				const numeric = !type || /^(Float|Int|Currency|Percent)$/i.test(type);
				if (!numeric) return;
				if (!out.width_var && is_width(info.text)) out.width_var = info.name;
				if (!out.height_var && is_height(info.text)) out.height_var = info.name;
			});
			return out;
		},

		// Dòng sau khi "Tính lại giá" từ kết quả preview_bom.
		row_with_result: function (row, result, opts) {
			const o = opts || {};
			const next = Object.assign({}, row || {});
			next.stale = false;
			if (o.vars && typeof o.vars === "object") {
				next.vars = Object.assign({}, o.vars);
				next.al_bom_vars = JSON.stringify(o.vars);
			}
			if (o.params_text !== undefined) next.params_text = o.params_text;
			if (o.error) {
				next.calc_status = "error";
				next.note = o.error;
				_clear_price_fields(next);
				next.result = null;
				next.al_bom_result = "";
				next.weight_kg = 0;
				return next;
			}
			if (!result || result.async) {
				next.calc_status = "error";
				next.note = result && result.async
					? __("BOM lớn đang tính trong nền — mở «Chọn tham số & tính giá» để tính xong rồi áp dụng lại.")
					: __("Không có kết quả tính giá. Kiểm tra tham số rồi bấm «Tính lại».");
				_clear_price_fields(next);
				next.result = null;
				next.al_bom_result = "";
				next.weight_kg = 0;
				return next;
			}
			const extracted = (alumglass.quotation && alumglass.quotation.extract_preview_totals)
				? alumglass.quotation.extract_preview_totals(result)
				: { gia_ban: _num(result.gia_ban), weight_kg: 0 };
			const unit = _round(extracted.gia_ban, 4);
			next.result = result;
			next.al_bom_result = JSON.stringify(result);
			next.weight_kg = _round(extracted.weight_kg, 2);
			if (_has_issues(result.errors)) {
				next.calc_status = "error";
				next.note = _issue_note(result.errors);
				_clear_price_fields(next);
			} else if (unit > 0) {
				next.calc_status = "priced";
				next.note = "";
				next.price_before_vat = unit;
				next.unit_price = unit;
				next.amount = _round(unit * _num(next.qty), 2);
			} else {
				next.calc_status = "error";
				next.note = __("Chưa có giá bán cho sản phẩm này. Kiểm tra bảng giá / mẫu tính giá rồi thử lại.");
				_clear_price_fields(next);
			}
			return next;
		},

		// Tổng tiền: CHỈ cộng dòng "Đã tính giá"; dòng lỗi/chưa tính để riêng
		// (`unpriced_count`) để ⛔ cộng tiền cũ/lỗi vào tổng.
		// Dòng tính theo giá CHƯA VAT; VAT cộng trên tổng tiền hàng.
		// VAT ngoài khoảng 0–100: ⛔ âm thầm kẹp — báo lỗi ở ô VAT
		// (`vat_error`) và không cộng VAT cho tới khi sửa đúng.
		compute_totals: function (rows, vat_rate) {
			const list = Array.isArray(rows) ? rows : [];
			let total_qty = 0, total_weight = 0, total_amount = 0;
			let priced_count = 0, unpriced_count = 0, error_count = 0, stale_count = 0;
			list.forEach((row) => {
				const r = row || {};
				if (r.calc_status === "priced" && !r.stale) {
					total_qty += _num(r.qty);
					total_weight += _num(r.weight_kg);
					total_amount += _num(r.amount);
					priced_count += 1;
				} else if (r.stale) {
					// Dòng đã tính giá nhưng vừa đổi tham số ⇒ giá cũ không còn
					// dùng được, ⛔ cộng vào tổng.
					stale_count += 1;
				} else {
					unpriced_count += 1;
					if (r.calc_status === "error") error_count += 1;
				}
			});
			const missing_rate = vat_rate === null || vat_rate === undefined
				|| String(vat_rate).trim() === "";
			const raw_rate = _num(vat_rate);
			const vat_valid = !missing_rate && raw_rate >= 0 && raw_rate <= 100;
			const rate = raw_rate;
			const vat_amount = vat_valid ? _round(total_amount * raw_rate / 100, 2) : 0;
			return {
				total_qty: _round(total_qty, 2),
				total_weight: _round(total_weight, 2),
				total_amount: _round(total_amount, 2),
				vat_rate: rate,
				vat_valid: vat_valid,
				vat_amount: vat_amount,
				grand_total: _round(total_amount + vat_amount, 2),
				priced_count: priced_count,
				unpriced_count: unpriced_count,
				error_count: error_count,
				stale_count: stale_count,
				row_count: list.length,
			};
		},

		// Câu lỗi ô VAT — dùng chung cho màn hình và lúc tạo báo giá; khớp câu
		// máy chủ kiểm (0..100) thay vì âm thầm kẹp hiển thị.
		vat_error: function (vat_rate) {
			const raw = _num(vat_rate);
			if (raw < 0 || raw > 100) {
				return __("Thuế VAT phải nằm trong khoảng 0 đến 100%. Sửa lại ô VAT rồi thử lại.");
			}
			return "";
		},

		// Dòng đang chờ tính lại sau khi người dùng đổi tham số/cấu hình.
		row_stale: function (row) {
			return !!(row && row.stale);
		},

		// Thuế suất có giá trị dùng được? Thiếu (null/rỗng) coi như chưa chọn mẫu
		// VAT — hiển thị "—", ⛔ tự mặc định 0% hay 10%.
		vat_valid_rate: function (vat_rate) {
			if (vat_rate === null || vat_rate === undefined || String(vat_rate).trim() === "") {
				return false;
			}
			const raw = _num(vat_rate);
			return raw >= 0 && raw <= 100;
		},

		// Tiền VAT và tổng sau VAT của 1 dòng (chỉ dòng đã tính giá).
		row_vat_amount: function (row, vat_rate) {
			if (!row || row.calc_status !== "priced") return 0;
			if (!logic.vat_valid_rate(vat_rate)) return 0;
			const rate = _num(vat_rate);
			return _round(_num(row.amount) * rate / 100, 2);
		},

		row_grand_total: function (row, vat_rate) {
			return _round(_num(row && row.amount) + logic.row_vat_amount(row, vat_rate), 2);
		},

		// Kích thước đọc được: ưu tiên danh sách sizes, rồi biến W/H, rồi params_text.
		row_dimensions_text: function (row) {
			const r = row || {};
			const sizes = Array.isArray(r.sizes) ? r.sizes : [];
			let width = null, height = null, unit = "";
			sizes.forEach((item) => {
				if (!item || typeof item !== "object") return;
				const key = (
					String(item.var_name || "") + " " + String(item.label || item.var_label || "")
				).toLowerCase();
				const val = item.value;
				if (!_has_value(val)) return;
				if (/rộng|width|(^|\s)w(\s|$)|^w_/.test(key) && !/cao|height/.test(key)) {
					if (width === null) { width = val; unit = unit || String(item.unit || ""); }
				} else if (/cao|height|(^|\s)h(\s|$)|^h_/.test(key)) {
					if (height === null) { height = val; unit = unit || String(item.unit || ""); }
				}
			});
			if (width !== null && height !== null) {
				const suffix = /^(mm|cm|m)$/i.test(unit) ? " " + unit : "";
				return String(width) + " × " + String(height) + suffix;
			}
			const vars = _parse_vars(r.vars !== undefined ? r.vars : r.al_bom_vars);
			const wv = vars.W_mm !== undefined ? vars.W_mm : (vars.width !== undefined ? vars.width : vars.w);
			const hv = vars.H_mm !== undefined ? vars.H_mm : (vars.height !== undefined ? vars.height : vars.h);
			if (_has_value(wv) && _has_value(hv)) return String(wv) + " × " + String(hv) + " mm";
			const params = String(r.params_text || "").trim();
			return logic.sanitize_params_text(params, null, {});
		},

		// Kích thước Rộng/Cao của dòng (từ sizes, biến kích thước hoặc params_text).
		row_size_values: function (row, variables) {
			const r = row || {};
			const sizes = Array.isArray(r.sizes) ? r.sizes : [];
			let width = "", height = "";
			sizes.forEach((item) => {
				if (!item || typeof item !== "object") return;
				const key = (
					String(item.var_name || "") + " " + String(item.label || item.var_label || "")
				).toLowerCase();
				const val = item.value;
				if (!_has_value(val)) return;
				if (!width && /rộng|width|(^|\s)w(\s|$)|^w_/.test(key) && !/cao|height/.test(key)) {
					width = String(val);
				} else if (!height && /cao|height|(^|\s)h(\s|$)|^h_/.test(key)) {
					height = String(val);
				}
			});
			const vars = _parse_vars(r.vars !== undefined ? r.vars : r.al_bom_vars);
			if ((!width || !height) && Array.isArray(variables) && variables.length) {
				const guessed = logic.guess_size_vars(variables);
				if (!width && guessed.width_var && _has_value(vars[guessed.width_var])) {
					width = String(vars[guessed.width_var]);
				}
				if (!height && guessed.height_var && _has_value(vars[guessed.height_var])) {
					height = String(vars[guessed.height_var]);
				}
			}
			if (!width) {
				["W_mm", "width", "w"].some((k) => {
					if (_has_value(vars[k])) { width = String(vars[k]); return true; }
					return false;
				});
			}
			if (!height) {
				["H_mm", "height", "h"].some((k) => {
					if (_has_value(vars[k])) { height = String(vars[k]); return true; }
					return false;
				});
			}
			if ((!width || !height) && r.params_text) {
				const text = String(r.params_text);
				const m = /(\d+(?:[.,]\d+)?)\s*(?:mm)?\s*[x×]\s*(\d+(?:[.,]\d+)?)/i.exec(text);
				if (m) {
					if (!width) width = m[1];
					if (!height) height = m[2];
				}
				if (!width) {
					const mw = /(?:rộng|chiều rộng|width)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i.exec(text);
					if (mw) width = mw[1];
				}
				if (!height) {
					const mh = /(?:cao|chiều cao|height)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i.exec(text);
					if (mh) height = mh[1];
				}
			}
			return { width: width, height: height };
		},

		// Gộp giá trị mặc định của biến/BOM vào vars dòng (⛔ ghi đè giá trị người dùng đã nhập).
		merge_variable_defaults: function (vars, variables, defaults) {
			const out = Object.assign({}, vars || {});
			const extra = defaults && typeof defaults === "object" ? defaults : {};
			const set_missing = (name, val) => {
				if (!name || _has_value(out[name])) return;
				if (_has_value(val)) out[name] = val;
			};
			Object.keys(extra).forEach((k) => set_missing(k, extra[k]));
			const list = Array.isArray(variables) ? variables : [];
			list.forEach((v) => {
				if (!v || !v.var_name) return;
				const name = String(v.var_name);
				set_missing(name, v.default_value);
				if (!_has_value(out[name]) && String(v.var_type || "") === "Select") {
					const opts = String(v.select_options || "").split(/\r?\n/)
						.map((x) => x.trim()).filter(Boolean);
					if (opts.length) out[name] = opts[0];
				}
			});
			return out;
		},

		// Gộp mặc định biến từ cấu hình BOM (hệ nhôm + lựa chọn phụ kiện) và
		// metadata biến — ⛔ ghi đè giá trị người dùng đã chọn.
		vars_with_config_defaults: function (vars, meta, config) {
			const variables = (meta && Array.isArray(meta.variables)) ? meta.variables : [];
			const cfg = config || {};
			const defaults = {};
			if (cfg.profile_system_variables && typeof cfg.profile_system_variables === "object") {
				Object.assign(defaults, cfg.profile_system_variables);
			}
			const selection = Array.isArray(cfg.selection_variables) ? cfg.selection_variables : [];
			selection.forEach((sv) => {
				if (!sv || !sv.var_name) return;
				const name = String(sv.var_name);
				if (_has_value(sv.default_value)) {
					if (!_has_value(defaults[name])) defaults[name] = sv.default_value;
					return;
				}
				if (_has_value(defaults[name])) return;
				const opts = String(sv.select_options || "").split(/\r?\n/)
					.map((x) => x.trim()).filter(Boolean);
				if (opts.length) defaults[name] = opts[0];
			});
			return logic.merge_variable_defaults(vars, variables, defaults);
		},

		// Đủ giá trị đầu vào để tính tự động? (biến bắt buộc + biến nhập không có mặc định)
		vars_ready: function (variables, vars) {
			const v = vars || {};
			const list = Array.isArray(variables) ? variables : [];
			const skip = {
				glass_master: 1, accessory_set: 1, extra_vars: 1,
				glass_master_map: 1, color_master_map: 1,
			};
			let any_required = false;
			for (let i = 0; i < list.length; i += 1) {
				const item = list[i];
				if (!item || !item.var_name) continue;
				const name = String(item.var_name);
				if (item.is_system || name.indexOf("_") === 0 || skip[name]) continue;
				if (item.is_required) any_required = true;
				if (item.is_required && !_has_value(v[name])) return false;
			}
			if (any_required) return true;
			for (let i = 0; i < list.length; i += 1) {
				const item = list[i];
				if (!item || !item.var_name) continue;
				const name = String(item.var_name);
				if (item.is_system || name.indexOf("_") === 0 || skip[name]) continue;
				if (String(item.link_doctype || "") && INTERNAL_LINK_DOCTYPES.indexOf(String(item.link_doctype)) >= 0) continue;
				if (!_has_value(v[name]) && !_has_value(item.default_value)
					&& String(item.var_type || "") !== "Select") return false;
			}
			return true;
		},

		// Mã KH hiệu lực: không nhập thì dùng luôn Mã SP (Owner 2026-12-19).
		effective_customer_code: function (row) {
			const r = row || {};
			const own = String(r.customer_product_code || r.customer_item_code || "").trim();
			if (own) return own;
			return String(r.item_code || r.product_code || "").trim();
		},

		// Mã KH người dùng tự nhập hay do hệ thống điền hộ bằng Mã SP?
		// Chỉ giữ Mã KH khi đổi Mã SP nếu đây là giá trị người dùng nhập khác Mã SP cũ.
		customer_code_is_manual: function (row) {
			const r = row || {};
			if (r.customer_product_code_auto) return false;
			const own = String(r.customer_product_code || r.customer_item_code || "").trim();
			const code = String(r.item_code || r.product_code || "").trim();
			return !!own && own !== code;
		},

		// Các lựa chọn «Nơi cấp»: giữ nguyên giá trị lạ ngoài CT/NM để không mất dữ liệu.
		supplier_location_values: function (value) {
			const val = String(value === null || value === undefined ? "" : value).trim();
			const values = ["", "CT", "NM"];
			if (val && val !== "CT" && val !== "NM") values.push(val);
			return values;
		},

		// Tên kính người-đọc-được từ nhóm kính (options/effective_name), ⛔ rơi về mã thô.
		glass_display_name: function (group, code) {
			const g = group || {};
			const val = String(code === null || code === undefined ? "" : code).trim();
			if (!val) return "";
			const options = Array.isArray(g.glass_options) ? g.glass_options : [];
			for (let i = 0; i < options.length; i += 1) {
				const opt = options[i] || {};
				if (String(opt.value || "") === val && String(opt.label || "").trim()) {
					return String(opt.label).trim();
				}
			}
			if (g.effective_code === val && String(g.effective_name || "").trim()) {
				return String(g.effective_name).trim();
			}
			if (g.default === val && String(g.default_name || "").trim()) {
				return String(g.default_name).trim();
			}
			return "";
		},

		glass_missing_price_message: function (name, priceList) {
			const label = String(name || "").trim() || __("kính đã chọn");
			const pl = String(priceList || "").trim();
			if (pl) {
				return __("Kính «{0}» chưa có giá trong bảng giá «{1}». Chọn kính khác cho vị trí này hoặc nhập giá cho «{0}» trong bảng giá rồi bấm «Tính lại».", [label, pl]);
			}
			return __("Kính «{0}» chưa có giá trong bảng giá. Chọn kính khác cho vị trí này hoặc nhập giá cho «{0}» trong bảng giá rồi bấm «Tính lại».", [label]);
		},

		// Tên màu: khi chưa tải xong tên thì hiện trạng thái đang tải, ⛔ "Màu chưa đặt tên".
		color_display_while_loading: function (code, names, pending) {
			const clean = String(code === null || code === undefined ? "" : code).trim();
			if (!clean) return "";
			const map = names && typeof names === "object" ? names : {};
			if (Object.prototype.hasOwnProperty.call(map, clean)) {
				return this.color_display_label(clean, map);
			}
			return __("Đang tải tên màu…");
		},

		// Số liệu 1 dòng vật tư: SL, Tổng SL, Rộng/Cao/Dày, Tổng Dài, KL, thành tiền.
		// Quy ước hiển thị (Owner 2026-12-19):
		//   · Nhôm (1D): toàn bộ chiều dài điền cột Rộng, độ dày (nếu có) điền cột Dày.
		//   · Kính/tấm 2D: điền Rộng × Cao, KHÔNG điền Dày.
		//   · Tổng Dài = Rộng × Tổng SL (loại dài); với tấm 2D là tổng diện tích (m²).
		line_metrics: function (line, rowQty, opts) {
			const l = line || {};
			const o = opts || {};
			const rq = _num(rowQty) > 0 ? _num(rowQty) : 1;
			const width = _num(l.width);
			const height = _num(l.height);
			let thickness = null;
			["total_thick_mm", "glass_thick", "thickness", "thick", "depth"].some((k) => {
				const n = _num(l[k]);
				if (n > 0) { thickness = n; return true; }
				return false;
			});
			const bucket = String(l.cost_bucket || o.bucket || "").toUpperCase();
			const is_aluminum = o.is_aluminum !== undefined
				? !!o.is_aluminum
				: /(^|_)NHOM($|_)|ALUMIN/.test(bucket);
			if (thickness === null && is_aluminum && _has_value(o.aluminum_thickness)) {
				const t = _num(o.aluminum_thickness);
				if (t > 0) thickness = t;
			}
			const sl = l.qty !== undefined && l.qty !== null && String(l.qty).trim() !== ""
				? _num(l.qty) : (_num(l.unit_qty) === 1 ? 1 : 0);
			const total_sl = sl * rq;
			const unit = String(l.unit || "").toLowerCase();
			const is_area = width > 0 && height > 0;
			let kind = is_area ? "area" : "count";
			if (!is_area && (width > 0 || height > 0 || unit === "m" || unit === "kg"
				|| (is_aluminum && (!_has_value(l.qty) || total_sl > 0)))) {
				kind = "length";
			}
			const weight = _num(l.weight_per_unit);
			let kl = null;
			if (kind === "area") {
				kl = width * height / 1000000 * total_sl;
			} else if (kind === "length") {
				const len = width > 0 ? width : height;
				kl = weight > 0 ? len * total_sl / 1000 * weight : null;
			}
			const unit_price = _num(l.unit_price);
			let total_qty = _num(l.total_qty);
			if (!_has_value(l.total_qty)) {
				const unit_qty = _has_value(l.unit_qty) ? _num(l.unit_qty) : 1;
				total_qty = sl * unit_qty;
			}
			let line_total = l.line_total !== undefined && l.line_total !== null && String(l.line_total).trim() !== ""
				? _num(l.line_total) : total_qty * unit_price;
			const length_per_unit = width > 0 ? width : (height > 0 ? height : null);
			const is_glass_bucket = o.is_glass !== undefined
				? !!o.is_glass : /(^|_)KINH($|_)/.test(bucket);
			const display_width = kind === "area" ? (width > 0 ? width : null)
				: (kind === "length" ? length_per_unit : null);
			const display_height = kind === "area" ? (height > 0 ? height : null) : null;
			const display_thickness = (kind === "area" || is_glass_bucket) ? null : thickness;
			let total_length = null;
			if (kind === "length" && length_per_unit !== null) {
				total_length = length_per_unit * total_sl;
			} else if (kind === "area") {
				// Tấm 2D (kính): tổng diện tích theo m² (giữ cách tính KL hiện có).
				total_length = width * height / 1000000 * total_sl;
			}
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
				length: kind === "area" ? null : length_per_unit,
				total_length: total_length,
				total_length_kind: kind === "area" ? "area" : (kind === "length" ? "length" : null),
				weight_per_unit: weight > 0 ? weight : null,
				kl: kl,
				unit: String(l.unit || ""),
				unit_price: unit_price,
				amount_set: line_total,
				amount: _round(line_total * rq, 4),
			};
		},

		// Sửa cột nhập liệu của 1 dòng vật tư (SL/màu/nơi cấp/vị trí/góc cắt/ghi chú).
		apply_line_edit: function (row, lineIndex, field, value) {
			const r = Object.assign({}, row || {});
			const result = r.result && typeof r.result === "object"
				? Object.assign({}, r.result) : _parse_vars(r.al_bom_result);
			const lines = Array.isArray(result.lines)
				? result.lines.map((ln) => (ln && typeof ln === "object" ? Object.assign({}, ln) : ln))
				: [];
			const idx = Number(lineIndex);
			if (!(idx >= 0) || !lines[idx] || typeof lines[idx] !== "object") return r;
			const allowed = ["qty", "color", "supplier_location", "install_position", "cut_angle", "note"];
			if (allowed.indexOf(field) < 0) return r;
			const line = lines[idx];
			if (field === "qty") {
				const old_qty = _num(line.qty);
				const qty = Math.max(0, _num(value));
				let unit_qty = _has_value(line.unit_qty) ? _num(line.unit_qty) : null;
				if (unit_qty === null && old_qty > 0 && _has_value(line.total_qty)) {
					unit_qty = _num(line.total_qty) / old_qty;
				}
				if (unit_qty === null) unit_qty = 1;
				line.qty = qty;
				line.unit_qty = _has_value(line.unit_qty) ? unit_qty : line.unit_qty;
				line.total_qty = _round(unit_qty * qty, 6);
				line.line_total = _round(_num(line.total_qty) * _num(line.unit_price), 4);
			} else {
				line[field] = String(value === null || value === undefined ? "" : value).trim();
			}
			result.lines = lines;
			r.result = result;
			r.al_bom_result = JSON.stringify(result);
			return r;
		},

		// Dòng thông tin lien kết của 1 sản phẩm trong danh mục (mỗi phần 1 dòng,
		// đều là Link tới bản ghi để mở tab mới / chuột phải như link ERPNext).
		catalog_link_rows: function (item) {
			const it = item || {};
			const rows = [];
			const add = (label, doctype, name, text) => {
				const val = String(name || "").trim();
				if (!val) return;
				rows.push({
					label: label,
					doctype: doctype,
					name: val,
					text: String(text || val).trim() || val,
				});
			};
			add(__("Mã SP"), "Item", it.item_code, it.item_code);
			add(__("Tên SP"), "Item", it.item_code, it.item_name || it.item_code);
			add(__("Hãng nhôm"), "Brand", it.brand, it.brand_label || it.brand);
			add(__("Hệ nhôm"), "AL Profile System", it.profile_system,
				it.profile_system_name || it.profile_system_code || it.profile_system);
			const accBrands = Array.isArray(it.accessory_brands) && it.accessory_brands.length
				? it.accessory_brands : (it.accessory_brand ? [it.accessory_brand] : []);
			accBrands.forEach((b) => add(__("Hãng phụ kiện"), "Brand", b, b));
			add(__("Bộ phụ kiện"), "AL Accessory Set", it.accessory_set,
				it.accessory_set_name || it.accessory_set_code || it.accessory_set);
			add(__("BOM"), "AL BOM", it.bom, it.bom_code || it.bom_name || it.bom);
			const ver = String(it.current_version || "").trim();
			const verName = String(it.version_name || it.current_version_name || "").trim();
			if (ver && verName) {
				add(__("Phiên bản"), "AL BOM Version", ver, verName);
			} else if (ver || verName) {
				// Thiếu tên phiên bản ⇒ chỉ hiện chữ đọc được, ⛔ không link mã thô.
				rows.push({
					label: __("Phiên bản"),
					doctype: "",
					name: "",
					text: verName || __("Phiên bản chưa đặt tên"),
				});
			}
			return rows;
		},

		// Đảo trạng thái đóng/mở của 1 nhóm (collapsible) trên map lưu theo khoá.
		toggle_collapsed: function (map, key) {
			const m = map && typeof map === "object" ? map : {};
			const k = String(key || "");
			const next = !m[k];
			m[k] = next;
			return next;
		},

		// Diễn giải tổng hợp đầy đủ cho bảng Tổng hợp báo giá.
		row_summary_text: function (row) {
			const r = row || {};
			const parts = [];
			const push = (text) => {
				const clean = String(text || "").trim();
				if (!clean) return;
				const low = clean.casefold ? clean.casefold() : clean.toLowerCase();
				for (let i = 0; i < parts.length; i += 1) {
					const prevLow = parts[i].toLowerCase();
					if (prevLow.indexOf(low) >= 0) return;
					if (low.indexOf(prevLow) >= 0) { parts[i] = clean; return; }
				}
				parts.push(clean);
			};
			push(r.product_name || r.item_name || "");
			push(r.description || "");
			let glassText = String(r.glass_summary || "").trim();
			if (!glassText && r.result && Array.isArray(r.result.lines)) {
				const seenGlass = {};
				const glassNames = [];
				r.result.lines.forEach((ln) => {
					if (!ln || typeof ln !== "object") return;
					const isGlass = ln.is_glass_row || ln.glass_master || ln.glass_type
						|| _num(ln.glass_thick) > 0 || _num(ln.total_thick_mm) > 0;
					if (!isGlass) return;
					const nm = String(ln.glass_master || ln.glass_type || ln.item_name || ln.item_code || "").trim();
					if (!nm || seenGlass[nm]) return;
					seenGlass[nm] = 1;
					glassNames.push(nm);
				});
				glassText = glassNames.join(", ");
			}
			push(glassText ? __("Kính: {0}", [glassText]) : "");
			push(r.accessory_set ? __("Phụ kiện: {0}", [r.accessory_set]) : "");
			push(r.params_text || "");
			return parts.join(" · ");
		},

		template_rate: function (templates, name) {
			const list = Array.isArray(templates) ? templates : [];
			const target = String(name || "").trim();
			if (!target) return null;
			const hit = list.find((t) => t && String(t.name || "") === target);
			if (!hit) return null;
			const rate = _num(hit.rate);
			return isFinite(rate) ? rate : null;
		},

		// Tóm tắt nhóm chi phí từ kết quả engine (đồng bộ báo cáo phía máy chủ).
		// `labels` (code → nhãn) do máy chủ trả; ưu tiên khớp nhãn trước mã cứng.
		summarize_cost: function (result, labels) {
			const r = result || {};
			const ct = r.cost_template && typeof r.cost_template === "object" ? r.cost_template : {};
			const buckets = r.buckets && typeof r.buckets === "object" ? r.buckets : {};
			const labelMap = labels && typeof labels === "object" ? labels : {};
			const pick = (keys) => {
				for (let i = 0; i < keys.length; i += 1) {
					const val = ct[keys[i]];
					if (val !== undefined && val !== null && String(val).trim() !== "" && isFinite(Number(val))) {
						return Number(val);
					}
				}
				return null;
			};
			const pick_by_label = (pattern) => {
				const keys = Object.keys(ct);
				for (let i = 0; i < keys.length; i += 1) {
					const k = keys[i];
					const label = String(labelMap[k] || labelMap[String(k).toUpperCase()] || "");
					if (!label || !pattern.test(label)) continue;
					const val = ct[k];
					if (val !== undefined && val !== null && String(val).trim() !== "" && isFinite(Number(val))) {
						return Number(val);
					}
				}
				return null;
			};
			const sum_by = (test) => Object.keys(buckets).reduce(
				(acc, k) => acc + (test(String(k).toUpperCase()) ? _num(buckets[k]) : 0), 0
			);
			let material = pick(["TONG_VL"]);
			if (material === null) material = pick_by_label(/vật liệu/i);
			if (material === null) material = sum_by((k) => k.indexOf("VL_") === 0);
			let labor = pick(["TONG_NC"]);
			if (labor === null) labor = pick_by_label(/nhân công/i);
			if (labor === null) labor = sum_by((k) => k.indexOf("NC_") === 0 || k === "NC");
			let machine = pick(["TONG_MAY", "MAY"]);
			if (machine === null) machine = pick_by_label(/\bmáy\b/i);
			if (machine === null) machine = sum_by((k) => /^(MAY|MACHINE)/.test(k));
			let overhead = pick(["TONG_OH"]);
			if (overhead === null) overhead = pick_by_label(/chi phí chung|chi phí khác/i);
			if (overhead === null) overhead = sum_by((k) => k.indexOf("OH_") === 0 || k === "OH");
			let cost = pick(["GIA_THANH", "TONG_CHI_PHI", "TOTAL_COST"]);
			if (cost === null) cost = pick_by_label(/tổng chi phí|giá thành/i);
			if (cost === null) cost = material + labor + machine + overhead;
			let sell = r.gia_ban !== undefined && r.gia_ban !== null && String(r.gia_ban).trim() !== ""
				? _num(r.gia_ban) : pick(["GIA_BAN", "GIA_VAT"]);
			if (sell === null) sell = pick_by_label(/giá bán/i);
			if (sell === null) sell = cost;
			let profit = pick(["PROFIT", "LOI_NHUAN"]);
			if (profit === null) profit = pick_by_label(/lợi nhuận/i);
			if (profit === null) profit = sell - cost;
			const hasMachineLabel = Object.keys(ct).some((k) => /\bmáy\b/i.test(
				String(labelMap[k] || labelMap[String(k).toUpperCase()] || "")
			));
			return {
				material: material,
				labor: labor,
				machine: machine,
				overhead: overhead,
				cost: cost,
				profit: profit,
				sell: sell,
				has_machine: machine > 0 || hasMachineLabel
					|| ct.TONG_MAY !== undefined || ct.MAY !== undefined,
			};
		},

		// Điều kiện chặn trước khi tạo báo giá — câu chữ đúng mockup.
		validate_before_create: function (state) {
			const s = state || {};
			if (!String(s.customer || "").trim()) {
				return __("Chọn khách hàng trước khi tạo báo giá.");
			}
			const vatMsg = logic.vat_error(s.vat_rate);
			if (vatMsg) return vatMsg;
			const rows = Array.isArray(s.rows) ? s.rows : [];
			if (!rows.length) {
				return __("Chưa có dòng sản phẩm nào trong bảng — bấm «+ Thêm dòng vào bảng» để thêm dòng trước khi tạo báo giá.");
			}
			const tagged = rows.map((r, idx) => ({ row: r || {}, idx: idx + 1 }));
			const errors = tagged.filter((it) => it.row.calc_status === "error");
			const unpriced = tagged.filter((it) => it.row.calc_status !== "priced" && it.row.calc_status !== "error");
			const fmt = (list) => list.map((it) => logic.row_tag(it.idx, it.row)).join(", ");
			if (errors.length && unpriced.length) {
				return __("Còn dòng cần kiểm tra: dòng {0} đang lỗi; dòng {1} chưa tính giá — mở từng dòng rồi bấm «Tính lại» hoặc «Chọn tham số & tính giá», hoặc «Xoá sản phẩm» nếu không cần.", [
					fmt(errors), fmt(unpriced),
				]);
			}
			if (errors.length) {
				return __("Dòng {0} đang lỗi tính giá — mở dòng đó rồi bấm «Tính lại» hoặc «Chọn tham số & tính giá», hoặc «Xoá sản phẩm» nếu không cần.", [
					fmt(errors),
				]);
			}
			if (unpriced.length) {
				return __("Dòng {0} chưa tính giá — mở dòng đó rồi bấm «Tính lại» hoặc «Chọn tham số & tính giá», hoặc «Xoá sản phẩm» nếu không cần.", [
					fmt(unpriced),
				]);
			}
			const stale = tagged.filter((it) => it.row.stale);
			if (stale.length) {
				return __("Sản phẩm ở dòng {0} đã đổi tham số nhưng chưa tính lại giá — mở dòng đó rồi bấm «Tính lại» trước khi tạo báo giá.", [
					fmt(stale),
				]);
			}
			if (!String(s.quote_date || "").trim()) {
				return __("Chọn ngày báo giá trước khi tạo báo giá.");
			}
			if (s.valid_till && s.quote_date && String(s.valid_till) < String(s.quote_date)) {
				return __("Ngày hiệu lực không được trước ngày báo giá. Chọn lại ngày hiệu lực rồi thử lại.");
			}
			return "";
		},

		row_tag: function (index, row) {
			const r = row || {};
			const code = String(r.item_code || r.product_code || "").trim();
			const name = String(r.product_name || r.description || r.item_name || "").trim();
			const label = code && name && name !== code ? code + " — " + name : (code || name || __("sản phẩm"));
			return __("{0} ({1})", [index, label]);
		},

		// Chặn mở báo cáo/in khi còn dòng chưa tính giá/đang lỗi/đã đổi tham số.
		validate_before_report: function (state) {
			const s = state || {};
			const rows = Array.isArray(s.rows) ? s.rows : [];
			const issues = [];
			rows.forEach((r, idx) => {
				const row = r || {};
				const tag = logic.row_tag(idx + 1, row);
				if (row.calc_status === "error") issues.push(__("dòng {0} đang lỗi tính giá", [tag]));
				else if (row.calc_status !== "priced") issues.push(__("dòng {0} chưa tính giá", [tag]));
				else if (row.stale) issues.push(__("dòng {0} đã đổi tham số cần tính lại", [tag]));
			});
			if (!issues.length) return "";
			return __("Chưa thể mở báo cáo: {0}. Mở từng dòng rồi bấm «Tính lại» hoặc «Chọn tham số & tính giá», hoặc «Xoá sản phẩm» nếu không cần.", [
				issues.join("; "),
			]);
		},

		build_create_payload: function (state) {
			const s = state || {};
			return {
				customer: String(s.customer || "").trim(),
				transaction_date: s.quote_date || "",
				valid_till: s.valid_till || "",
				note: s.note || "",
				vat_rate: _num(s.vat_rate),
				payment_terms: s.payment_terms || "",
				project: s.project || "",
				contact_person: s.contact_person || "",
				contact_mobile: s.contact_mobile || "",
				contact_email: s.contact_email || "",
				customer_address: s.customer_address || "",
				price_list: s.price_list || "",
				currency: s.currency || "",
				currency_touched: !!s.currency_touched,
				prepared_by: s.prepared_by || "",
				taxes_and_charges: s.taxes_and_charges || "",
				payment_terms_template: s.payment_terms_template || "",
				rows: (s.rows || []).map((r) => {
					const vars = r.vars && typeof r.vars === "object" ? r.vars : _parse_vars(r.al_bom_vars);
					return {
						item_code: r.item_code || r.product_code || "",
						item_name: r.product_name || "",
						product_code: r.product_code || r.item_code || "",
						customer_product_code: logic.effective_customer_code(r),
						description: r.description || "",
						params_text: logic.sanitize_params_text(r.params_text || "", (s.meta && s.meta.variables) || null, s.color_names || {}),
						dimensions: logic.row_dimensions_text(r),
						sizes: Array.isArray(r.sizes) ? r.sizes : [],
						qty: _num(r.qty),
						uom: r.uom || "",
						unit_price: _num(r.unit_price),
						price_before_vat: _num(r.price_before_vat !== undefined ? r.price_before_vat : r.unit_price),
						weight_kg: _num(r.weight_kg),
						amount: _num(r.amount),
						calc_status: r.calc_status || "unpriced",
						stale: !!r.stale,
						note: r.note || "",
						al_bom: r.al_bom || "",
						al_bom_version: r.al_bom_version || "",
						al_bom_vars: JSON.stringify(vars),
						al_bom_result: r.al_bom_result || "",
						result: r.result || null,
						item_image: r.item_image || "",
						image: r.item_image || "",
						brand: r.brand || "",
						accessory_brand: r.accessory_brand || "",
					};
				}),
			};
		},

		// Thông tin đầu báo giá cho bản in / báo cáo (chỉ chữ đọc được).
		quote_info_from_state: function (state) {
			const s = state || {};
			return {
				quote_no: s.quote_number || "",
				quote_date: s.quote_date || "",
				valid_till: s.valid_till || "",
				customer: s.customer_display || s.customer_name || s.customer || "",
				contact: s.contact_display || "",
				phone: s.contact_mobile || "",
				email: s.contact_email || "",
				project: s.project_display || s.project || "",
				address: s.address_display || s.customer_address || "",
				payment_terms: s.payment_terms || "",
				payment_terms_template: s.payment_terms_template || "",
				note: s.note || "",
				vat_rate: _num(s.vat_rate),
				taxes_and_charges: s.taxes_and_charges || "",
				currency: s.currency || "",
				price_list: s.price_list || "",
				prepared_by: s.prepared_by || "",
				prepared_by_name: s.prepared_by_name || s.prepared_by || "",
			};
		},

		build_report_payload: function (state) {
			const payload = logic.build_create_payload(state);
			return {
				quote_info: logic.quote_info_from_state(state),
				rows: payload.rows,
			};
		},

		serialize_draft: function (state, options) {
			const s = state || {};
			const o = options || {};
			const draft_rows = (s.rows || []).map((r) => {
				if (!o.compact || !r || typeof r !== "object") return r;
				const copy = Object.assign({}, r);
				delete copy.result;
				delete copy.al_bom_result;
				delete copy.result_json;
				return copy;
			});
			return JSON.stringify({
				version: 1,
				saved_at: new Date().toISOString(),
				bom: s.bom || "",
				bomVersion: s.bomVersion || "",
				quickValues: s.quickValues || {},
				qty: _num(s.qty) || 1,
				color: s.color || "",
				rows: draft_rows,
				active_id: s.active_id || "",
				applied: s.applied || null,
				customer: s.customer || "",
				customer_name: s.customer_name || "",
				contact_person: s.contact_person || "",
				contact_display: s.contact_display || "",
				contact_mobile: s.contact_mobile || "",
				contact_email: s.contact_email || "",
				quote_date: s.quote_date || "",
				validity_days: _num(s.validity_days) || 0,
				valid_till: s.valid_till || "",
				valid_till_touched: !!s.valid_till_touched,
				project: s.project || "",
				project_display: s.project_display || "",
				customer_address: s.customer_address || "",
				address_display: s.address_display || "",
				price_list: s.price_list || "",
				currency: s.currency || "",
				currency_touched: !!s.currency_touched,
				prepared_by: s.prepared_by || "",
				prepared_by_name: s.prepared_by_name || "",
				taxes_and_charges: s.taxes_and_charges || "",
				payment_terms_template: s.payment_terms_template || "",
				payment_terms: s.payment_terms || "",
				note: s.note || "",
				vat_rate: _num(s.vat_rate),
			});
		},

		normalize_draft: function (raw) {
			let data = raw;
			if (typeof raw === "string") {
				try { data = JSON.parse(raw); } catch (e) { data = null; }
			}
			if (!data || typeof data !== "object") return null;
			return {
				version: 1,
				saved_at: String(data.saved_at || ""),
				bom: String(data.bom || ""),
				bomVersion: String(data.bomVersion || ""),
				quickValues: (data.quickValues && typeof data.quickValues === "object") ? data.quickValues : {},
				qty: _num(data.qty) > 0 ? _num(data.qty) : 1,
				color: String(data.color || ""),
				rows: Array.isArray(data.rows) ? data.rows.filter(r => r && typeof r === "object") : [],
				active_id: String(data.active_id || ""),
				applied: (data.applied && typeof data.applied === "object") ? data.applied : null,
				customer: String(data.customer || ""),
				customer_name: String(data.customer_name || ""),
				contact_person: String(data.contact_person || ""),
				contact_display: String(data.contact_display || ""),
				contact_mobile: String(data.contact_mobile || ""),
				contact_email: String(data.contact_email || ""),
				quote_date: String(data.quote_date || ""),
				validity_days: _num(data.validity_days) > 0 ? _num(data.validity_days) : 0,
				valid_till: String(data.valid_till || ""),
				valid_till_touched: !!data.valid_till_touched,
				project: String(data.project || ""),
				project_display: String(data.project_display || ""),
				customer_address: String(data.customer_address || ""),
				address_display: String(data.address_display || ""),
				price_list: String(data.price_list || ""),
				currency: String(data.currency || ""),
				currency_touched: !!data.currency_touched,
				prepared_by: String(data.prepared_by || ""),
				prepared_by_name: String(data.prepared_by_name || ""),
				taxes_and_charges: String(data.taxes_and_charges || ""),
				payment_terms_template: String(data.payment_terms_template || ""),
				payment_terms: String(data.payment_terms || ""),
				note: String(data.note || ""),
				// Nháp cũ thiếu thuế suất ⇒ để trống (null), ⛔ tự đoán 10%.
				vat_rate: data.vat_rate === undefined || data.vat_rate === null || data.vat_rate === ""
					? null : _num(data.vat_rate),
			};
		},

		// Câu lỗi máy chủ an toàn (⛔ phơi traceback/mã kỹ thuật).
		server_error_message: function (err, fallback) {
			const fb = fallback || __("Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.");
			if (!err) return fb;
			let message = "";
			try {
				const payload = (err && err.responseJSON && typeof err.responseJSON === "object")
					? err.responseJSON : (err || {});
				const rawMsgs = payload._server_messages || err._server_messages;
				if (rawMsgs) {
					const arr = typeof rawMsgs === "string" ? JSON.parse(rawMsgs) : rawMsgs;
					const first = Array.isArray(arr) && arr[0]
						? (typeof arr[0] === "string" ? JSON.parse(arr[0]) : arr[0]) : null;
					if (first && first.message) message = String(first.message);
				} else if (payload.message && typeof payload.message === "string") {
					message = payload.message;
				} else if (payload.exc_type || payload.exc) {
					return fb;
				}
			} catch (e) { message = ""; }
			message = String(message || "").replace(/<[^>]*>/g, "").trim();
			if (!message || /traceback|frappe\.|Traceback|Error:|Exception/i.test(message)) {
				return fb;
			}
			return message;
		},

		safe_image_url: function (url) {
			const u = String(url || "").trim();
			if (!u) return "";
			if (/^(https?:)?\/\//i.test(u) || u.indexOf("/") === 0) return u;
			return "/" + u.replace(/^\.?\//, "");
		},

		// ── Tham số nhanh vs kết quả đã áp dụng (giữ tương thích test cũ) ──
		_normalize_quick_value: function (value) {
			if (value === null || value === undefined) return "";
			const text = String(value).trim();
			if (!text) return "";
			if (/^-?\d+([.,]\d+)?$/.test(text)) {
				const n = Number(text.replace(",", "."));
				if (isFinite(n)) return String(n);
			}
			return text;
		},

		quick_snapshot: function (params) {
			const p = params || {};
			const size_vars = p.size_vars || {};
			const size = {};
			Object.keys(size_vars).sort().forEach((name) => {
				const value = logic._normalize_quick_value(size_vars[name]);
				if (value !== "") size[name] = value;
			});
			const q = _num(p.qty);
			return {
				size: size,
				qty: q > 0 ? q : 1,
				color: String(p.color === null || p.color === undefined ? "" : p.color).trim(),
			};
		},

		quick_snapshot_key: function (snapshot) {
			const snap = snapshot && snapshot.size ? snapshot : logic.quick_snapshot(snapshot);
			const keys = Object.keys(snap.size || {}).sort();
			return JSON.stringify({
				size: keys.map((name) => [name, snap.size[name]]),
				qty: _num(snap.qty) > 0 ? _num(snap.qty) : 1,
				color: String(snap.color || "").trim(),
			});
		},

		snapshot_from_state: function (state, size_var_names) {
			const st = state || {};
			const names = Array.isArray(size_var_names)
				? size_var_names
				: Object.keys(st.quickValues || {});
			const size_vars = {};
			names.forEach((name) => {
				const ctrl = st.quickControls && st.quickControls[name];
				let val;
				if (ctrl && typeof ctrl.get_value === "function") {
					try { val = ctrl.get_value(); } catch (e) { val = ""; }
				} else if (st.quickValues) {
					val = st.quickValues[name];
				}
				size_vars[name] = val === undefined || val === null ? "" : val;
			});
			return logic.quick_snapshot({ size_vars: size_vars, qty: st.qty, color: st.color });
		},

		attach_quick_snapshot: function (applied, snapshot) {
			if (!applied) return applied;
			const snap = snapshot && snapshot.size ? snapshot : logic.quick_snapshot(snapshot);
			applied._quick_key = logic.quick_snapshot_key(snap);
			return applied;
		},

		applied_has_issues: function (applied) {
			const p = applied || {};
			return !!(p.result && _has_issues(p.result.errors));
		},

		applied_matches_current: function (applied, snapshot) {
			if (!applied) return false;
			if (logic.applied_has_issues(applied)) return false;
			return !logic.applied_is_stale(applied, snapshot);
		},

		applied_is_stale: function (applied, snapshot) {
			if (!applied) return false;
			const snap = snapshot && snapshot.size ? snapshot : logic.quick_snapshot(snapshot);
			const currentKey = logic.quick_snapshot_key(snap);
			if (applied._quick_key) return applied._quick_key !== currentKey;
			const vars = (applied.vars && typeof applied.vars === "object") ? applied.vars : {};
			const size_vars = {};
			Object.keys(snap.size || {}).forEach((name) => { size_vars[name] = vars[name]; });
			const appliedKey = logic.quick_snapshot_key(logic.quick_snapshot({
				size_vars: size_vars,
				qty: applied.qty,
				color: vars.aluminum_color,
			}));
			return appliedKey !== currentKey;
		},

		vars_from_applied: function (applied) {
			if (!applied) return {};
			if (applied.vars && typeof applied.vars === "object" && !Array.isArray(applied.vars)) {
				return Object.assign({}, applied.vars);
			}
			if (typeof applied.al_bom_vars === "string" && applied.al_bom_vars.trim()) {
				try {
					const parsed = JSON.parse(applied.al_bom_vars);
					if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
						return Object.assign({}, parsed);
					}
				} catch (e) { /* tham số hỏng ⇒ coi như rỗng */ }
			}
			return {};
		},

		merge_quick_params_into_vars: function (base_vars, quick) {
			const vars = Object.assign({}, base_vars || {});
			const q = quick || {};
			const size_vars = q.size_vars || {};
			Object.keys(size_vars).forEach((name) => {
				const raw = size_vars[name];
				const text = raw === null || raw === undefined ? "" : String(raw).trim();
				if (text === "") delete vars[name];
				else vars[name] = raw;
			});
			const color = String(q.color === null || q.color === undefined ? "" : q.color).trim();
			if (color !== "") vars.aluminum_color = color;
			else delete vars.aluminum_color;
			if (!vars.extra_vars || typeof vars.extra_vars !== "object" || Array.isArray(vars.extra_vars)) {
				vars.extra_vars = {};
			}
			return vars;
		},

		build_quick_dialog_vars: function (applied, quick) {
			return logic.merge_quick_params_into_vars(logic.vars_from_applied(applied), quick);
		},

		add_row_block_reason: function (applied, snapshot) {
			if (!applied) {
				return __("Chưa có kết quả tính giá — bấm «Chọn tham số & tính giá» để chọn tham số và tính giá trước.");
			}
			if (logic.applied_has_issues(applied)) {
				return __("Kết quả tính giá hiện tại cần kiểm tra nên chưa thêm dòng được. Sửa tham số rồi bấm «Tính lại theo tham số mới» hoặc mở «Chọn tham số & tính giá» để áp dụng lại.");
			}
			if (logic.applied_is_stale(applied, snapshot)) {
				return __("Tham số đã đổi — chưa tính lại giá. Bấm «Tính lại theo tham số mới» để tính theo tham số mới, hoặc mở «Chọn tham số & tính giá» rồi áp dụng lại trước khi thêm dòng.");
			}
			return "";
		},

		applied_from_preview: function (applied, result, snapshot, opts) {
			const o = opts || {};
			const next = Object.assign({}, applied || {});
			const r = result || {};
			const extracted = (alumglass.quotation && alumglass.quotation.extract_preview_totals)
				? alumglass.quotation.extract_preview_totals(r)
				: { gia_ban: _num(r.gia_ban), weight_kg: _num(r.weight_kg) };
			const q = _num(o.qty !== undefined ? o.qty : next.qty);
			const qty = q > 0 ? q : 1;
			if (o.vars && typeof o.vars === "object") {
				next.vars = o.vars;
				next.al_bom_vars = JSON.stringify(o.vars);
			}
			if (o.params_text !== undefined) next.params_text = o.params_text;
			const gia_ban = _num(extracted.gia_ban);
			const gia_vat = extracted.gia_vat !== undefined && extracted.gia_vat !== null
				? _num(extracted.gia_vat) : gia_ban;
			next.qty = qty;
			next.result = r;
			next.result_json = JSON.stringify(r);
			next.totals = {
				gia_ban: gia_ban,
				gia_vat: gia_vat,
				weight_kg: _num(extracted.weight_kg),
			};
			next.price_before_vat = gia_ban;
			next.unit_price = gia_vat;
			const snap = snapshot && snapshot.size ? snapshot : logic.quick_snapshot(snapshot || {});
			logic.attach_quick_snapshot(next, snap);
			return next;
		},

		ENUM_LABELS: ENUM_LABELS,

		enum_display_label: function (value) {
			const text = String(value === null || value === undefined ? "" : value).trim();
			if (!text) return "";
			const mapped = ENUM_LABELS[text.toUpperCase()];
			if (mapped) return __(mapped);
			if (/[^\x00-\x7f]/.test(text) || text.indexOf(" ") >= 0) return text;
			if (/^[A-Z0-9_\-]+$/.test(text)) {
				const words = text.split(/[_\-]+/).filter(Boolean);
				if (!words.length) return text;
				const human = words.join(" ").toLowerCase();
				return human.charAt(0).toUpperCase() + human.slice(1);
			}
			return text;
		},

		color_display_label: function (code, names) {
			const clean = String(code === null || code === undefined ? "" : code).trim();
			if (!clean) return "";
			const map = names || {};
			const name = map[clean] ? String(map[clean]).trim() : "";
			if (name) return name;
			if (/[^\x00-\x7f]/.test(clean) || clean.indexOf(" ") >= 0) return clean;
			return __("Màu chưa đặt tên");
		},

		sanitize_params_text: function (text, variables, colorNames) {
			const raw = String(text || "").trim();
			if (!raw) return "";
			const meta = Array.isArray(variables) ? variables : [];
			const byKey = {};
			meta.forEach((v) => {
				if (!v) return;
				const name = String(v.var_name || "").trim().toLowerCase();
				const label = String(v.var_label || "").trim().toLowerCase();
				if (name) byKey[name] = v;
				if (label) byKey[label] = v;
			});
			const sanitize_value = (value, var_def, keyText) => {
				let out = String(value === null || value === undefined ? "" : value).trim();
				if (!out) return "";
				if (var_def && String(var_def.var_type || "") === "Select") {
					return logic.enum_display_label(out);
				}
				if (var_def && String(var_def.link_doctype || "") === "AL Color Standard") {
					return logic.color_display_label(out, colorNames || {});
				}
				Object.keys(ENUM_LABELS).forEach((code) => {
					const re = new RegExp("(?<![A-Za-z0-9_])" + code + "(?![A-Za-z0-9_])", "g");
					out = out.replace(re, __(ENUM_LABELS[code]));
				});
				if (/màu/i.test(String(keyText || "")) && /^[A-Z0-9_\-]+$/.test(out)) {
					return logic.color_display_label(out, colorNames || {});
				}
				return out;
			};
			const parts = raw.split(/\s*[·\n]\s*/).map((part) => part.trim()).filter(Boolean);
			const out = [];
			parts.forEach((part) => {
				let key = "";
				let value = "";
				if (part.indexOf(":") >= 0) {
					const pos = part.indexOf(":");
					key = part.slice(0, pos).trim();
					value = part.slice(pos + 1).trim();
				} else {
					value = part;
				}
				const clean_key = key.toLowerCase().replace(/ /g, "_");
				if (clean_key && (clean_key.indexOf("_") === 0
					|| TECHNICAL_PARAM_KEYS.indexOf(clean_key) >= 0 || /_map$/.test(clean_key))) {
					return;
				}
				const var_def = key ? byKey[clean_key] : null;
				if (var_def && TECHNICAL_PARAM_KEYS.indexOf(String(var_def.var_name || "")) >= 0) return;
				const shown = sanitize_value(value, var_def, key);
				if (!shown) return;
				const shown_key = var_def && var_def.var_label ? String(var_def.var_label) : key;
				out.push(shown_key ? shown_key + ": " + shown : shown);
			});
			return out.join(" · ");
		},

		params_text_from_vars: function (vars, variables, colorNames) {
			const v = vars || {};
			const meta = Array.isArray(variables) ? variables : [];
			const parts = [];
			meta.forEach((var_def) => {
				if (!var_def || !var_def.var_name || parts.length >= 6) return;
				if (var_def.is_system) return;
				const name = String(var_def.var_name);
				if (name.indexOf("_") === 0 || TECHNICAL_PARAM_KEYS.indexOf(name) >= 0) return;
				if (INTERNAL_LINK_DOCTYPES.indexOf(String(var_def.link_doctype || "")) >= 0) return;
				const raw = v[name];
				if (raw === undefined || raw === null || typeof raw === "object") return;
				if (String(raw).trim() === "") return;
				const label = String(var_def.var_label || name).trim();
				let display = String(raw);
				if (String(var_def.var_type || "") === "Select") {
					display = logic.enum_display_label(raw);
				} else if (String(var_def.var_type || "") === "Check" || typeof raw === "boolean") {
					display = (raw === true || raw === 1 || String(raw).toLowerCase() === "true" || String(raw) === "1")
						? __("Có") : __("Không");
				} else if (String(var_def.link_doctype || "") === "AL Color Standard") {
					display = logic.color_display_label(raw, colorNames || {});
				} else if (Object.keys(ENUM_LABELS).indexOf(String(raw).toUpperCase()) >= 0) {
					display = logic.enum_display_label(raw);
				}
				parts.push(label + ": " + display);
			});
			return parts.join(" · ");
		},

		applied_params_text: function (applied, variables, colorNames) {
			const p = applied || {};
			const text = String(p.params_text || "").trim();
			if (text) return logic.sanitize_params_text(text, variables, colorNames || {});
			return logic.params_text_from_vars(p.vars || {}, variables, colorNames || {});
		},
	};
	ns.logic = logic;

	// ══════════════════════════════════════════════════════════════════
	// Tiện ích DOM
	// ══════════════════════════════════════════════════════════════════
	const REPORT_OPTIONS = [
		{ type: "print", label: "Bản in báo giá khách hàng" },
		{ type: "materials", label: "Tổng hợp chi tiết vật tư" },
		{ type: "cost", label: "Phân tích nhóm chi phí" },
		{ type: "aluminum", label: "Tổng hợp nhôm (danh sách cắt)" },
		{ type: "glass", label: "Tổng hợp kính (danh sách cắt)" },
		{ type: "hardware", label: "Tổng hợp phụ kiện & vật tư phụ" },
	];

	function esc(value) {
		return String(value === null || value === undefined ? "" : value)
			.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
	}

	function today_str() {
		if (frappe.datetime && frappe.datetime.get_today) return frappe.datetime.get_today();
		return new Date().toISOString().slice(0, 10);
	}

	// Tên người-đọc-được cho ô Link: lấy từ df.get_display/display_map của
	// từng ô (state hoặc metadata máy chủ), ⛔ hiện docname thô làm chữ.
	function link_display_for(ctrl, value) {
		const val = String(value === undefined || value === null ? "" : value);
		if (!val) return "";
		const df = (ctrl && ctrl.df) || {};
		try {
			if (typeof df.get_display === "function") {
				const out = df.get_display(val);
				if (_has_value(out)) return String(out);
			}
		} catch (e) { /* rơi về fallback */ }
		if (df.display_map && typeof df.display_map === "object" && _has_value(df.display_map[val])) {
			return String(df.display_map[val]);
		}
		if (ctrl && ctrl.title_value_map && typeof ctrl.title_value_map === "object") {
			const keys = Object.keys(ctrl.title_value_map);
			for (let i = 0; i < keys.length; i += 1) {
				if (ctrl.title_value_map[keys[i]] === val) return keys[i];
			}
		}
		return val;
	}

	function apply_link_display(ctrl, value, fallbackText) {
		if (!ctrl || !ctrl.$input || !ctrl.df || ctrl.df.fieldtype !== "Link") return;
		const val = String(value === undefined || value === null ? "" : value);
		if (!val) {
			ctrl.$input.attr("title", "");
			return;
		}
		let display = link_display_for(ctrl, val);
		if (display === val && _has_value(fallbackText) && String(fallbackText) !== val) {
			display = String(fallbackText);
		}
		// Giữ map hiển thị → docname để get_value() vẫn trả đúng mã gửi máy chủ.
		ctrl.title_value_map = ctrl.title_value_map || {};
		ctrl.title_value_map[display] = val;
		if (ctrl.set_input_value) ctrl.set_input_value(display);
		else ctrl.$input.val(display);
		ctrl.$input.attr("title", display);
	}

	function make_control(parent, df, onchange) {
		const ctrl = frappe.ui.form.make_control({ df: df, parent: parent[0], only_input: false });
		ctrl.make_input();
		ctrl.refresh();
		if (ctrl.$input) {
			if (df && df.fieldtype === "Link") {
				apply_link_display(ctrl, ctrl.get_value ? (ctrl.get_value() || "") : "", ctrl.$input.val());
			}
			if (onchange) {
				const wrapped = function (e) {
					if (df && df.fieldtype === "Link") {
						apply_link_display(ctrl, ctrl.get_value ? (ctrl.get_value() || "") : "", ctrl.$input.val());
					}
					return onchange.call(this, e);
				};
				ctrl.$input.on("change", wrapped);
				// Ô Link chỉ bắn change sau khi chọn xong gợi ý.
				ctrl.$input.on("awesomplete-selectcomplete", wrapped);
			}
		}
		return ctrl;
	}

	function set_control(ctrl, value) {
		if (!ctrl || !ctrl.set_value) return;
		const val = value === undefined || value === null ? "" : value;
		try { ctrl.set_value(val); } catch (e) { /* bỏ qua */ }
		if (ctrl.$input && ctrl.df && ctrl.df.fieldtype === "Link") {
			apply_link_display(ctrl, val);
		}
	}

	function link_display_lookup(state, doctype, val) {
		const key = String(doctype || "") + ":" + String(val || "");
		const map = (state && state.link_display) || {};
		return _has_value(map[key]) ? String(map[key]) : "";
	}

	// Tra tên người-đọc-được cho giá trị Link (⛔ hiện docname thô nếu tra được).
	function resolve_link_display(state, doctype, val, ctrl) {
		const value = String(val || "").trim();
		if (!value || !doctype || typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		state.link_display = state.link_display || {};
		const key = doctype + ":" + value;
		if (_has_value(state.link_display[key])) {
			if (ctrl && ctrl.$input) apply_link_display(ctrl, value, state.link_display[key]);
			return;
		}
		const pending = state.link_display_pending = state.link_display_pending || {};
		if (pending[key]) return;
		pending[key] = true;
		frappe.call({
			method: "alumglass.api.pricing_center.get_link_display_names",
			args: { doctype: doctype, names: JSON.stringify([value]) },
			callback: (r) => {
				delete pending[key];
				const res = (r && r.message) || {};
				const label = String(res[value] || "").trim();
				if (label) state.link_display[key] = label;
				if (ctrl && ctrl.$input) {
					const cur = ctrl.get_value ? (ctrl.get_value() || "") : value;
					if (String(cur) === value) apply_link_display(ctrl, value, label);
				}
			},
			error: () => { delete pending[key]; },
		});
	}

	function brand_display(state, val) {
		const value = String(val || "").trim();
		if (!value) return "";
		const labels = state.brand_labels || {};
		return String(labels[value] || value);
	}

	function accessory_brand_value(state, row) {
		const vv = row ? row_vars(row) : {};
		return String(
			vv._accessory_brand
			|| (row && row.accessory_brand)
			|| (state.bomConfig && state.bomConfig.accessory_brand)
			|| (state.meta && state.meta.accessory_brand)
			|| ""
		).trim();
	}

	function sync_tile_input(state, rowId, field, value) {
		if (!state || !state.page || !state.page.main) return;
		const $input = $(state.page.main).find('[data-tile-field="' + field + '"][data-row-id="' + rowId + '"]');
		if ($input.length && $input.val() !== String(value === undefined || value === null ? "" : value)) {
			$input.val(String(value === undefined || value === null ? "" : value));
		}
	}

	// Xoá kết quả tính giá cũ + cấu hình BOM của dòng khi đổi sản phẩm/BOM.
	function reset_row_calc_for_product(row) {
		if (!row) return;
		row.calc_status = "unpriced";
		row.note = "";
		row.stale = false;
		row.result = null;
		row.al_bom_result = "";
		row.unit_price = 0;
		row.price_before_vat = 0;
		row.amount = 0;
		row.weight_kg = 0;
		row.params_text = "";
		row.al_bom = "";
		row.bom_code = "";
		row.al_bom_name = "";
		row.al_bom_version = "";
		row.al_bom_version_name = "";
	}

	// Đổi Mã SP ở khối chi tiết: cập nhật thông tin Item + BOM mặc định.
	// Giữ Mã KH/diễn giải người dùng tự nhập; xoá override cấu hình của sản
	// phẩm cũ; sản phẩm không có BOM ⇒ báo rõ thay vì giữ BOM cũ.
	function change_row_item(state, row, nextCode) {
		const code = String(nextCode || "").trim();
		if (!row || !code) return;
		const oldCode = row.item_code || row.product_code || "";
		if (code === oldCode) return;
		const previousName = String(row.product_name || "").trim();
		const keepCustomer = logic.customer_code_is_manual(row);
		const keptCustomerCode = keepCustomer ? String(row.customer_product_code || row.customer_item_code || "").trim() : "";
		row.item_code = code;
		row.product_code = code;
		row.customer_product_code = keptCustomerCode;
		row.customer_product_code_auto = !keepCustomer;
		sync_tile_input(state, row.id, "customer_product_code", logic.effective_customer_code(row));
		// Xoá các override cấu hình thuộc sản phẩm cũ để nạp mặc định theo sản phẩm mới.
		const vv = row_vars(row);
		["_brand", "_profile_system", "_accessory_set", "_accessory_brand", "_cost_template",
			"glass_master", "glass_master_map", "color_master_map"].forEach((key) => { delete vv[key]; });
		save_row_vars(row, vv);
		row.glass_summary = "";
		row.brand = "";
		row.profile_system = "";
		row.accessory_set = "";
		row.accessory_brand = "";
		row.cost_template = "";
		const applyInfo = (info) => {
			const data = info || {};
			const itemName = String(data.item_name || "").trim();
			if (itemName) row.product_name = itemName;
			if (data.item_image !== undefined) row.item_image = data.item_image || "";
			if (data.uom) row.uom = data.uom;
			const fallbackDesc = !row.description || row.description === oldCode || row.description === previousName;
			if (fallbackDesc) {
				row.description = String(data.description || itemName || row.description || "").trim();
			}
			row.brand = data.brand || "";
			row.profile_system = data.profile_system || "";
			row.accessory_set = data.accessory_set || "";
			row.accessory_brand = data.accessory_brand || "";
			const label = itemName || __("sản phẩm này");
			const bomList = Array.isArray(data.boms) ? data.boms : [];
			if (!data.bom) {
				reset_row_calc_for_product(row);
				if (bomList.length > 1) {
					notify(__("Sản phẩm «{0}» có nhiều BOM — chọn BOM thủ công trong khối Chi tiết rồi tính lại.", [label]), "orange");
				} else {
					notify(__("Sản phẩm «{0}» chưa gắn BOM — chọn sản phẩm khác hoặc tạo BOM.", [label]), "orange");
				}
				touch(state);
				render_tiles(state);
				render_summary(state);
				render_detail_header(state);
				render_detail(state);
				return;
			}
			row.al_bom = data.bom;
			row.bom_code = data.bom_code || data.bom;
			row.al_bom_name = data.bom_name || "";
			row.al_bom_version = data.current_version || "";
			row.al_bom_version_name = data.version_name || "";
			row.calc_status = "unpriced";
			row.note = "";
			row.stale = false;
			row.result = null;
			row.al_bom_result = "";
			row.unit_price = 0;
			row.price_before_vat = 0;
			row.amount = 0;
			row.weight_kg = 0;
			row.params_text = "";
			if (data.product_type !== undefined) row.product_type = data.product_type_name || data.product_type || "";
			touch(state);
			render_tiles(state);
			render_summary(state);
			render_detail_header(state);
			render_header(state);
			reload_active_meta(state, row);
		};
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			applyInfo(null);
			return;
		}
		frappe.call({
			method: "alumglass.api.pricing_center.get_product_item_info",
			args: { item_code: code, current_bom: row.al_bom || "" },
			callback: (r) => applyInfo((r && r.message) || {}),
			error: (err) => {
				notify(logic.server_error_message(err,
					__("Không lấy được thông tin sản phẩm «{0}». Chọn lại sản phẩm rồi thử lại.", [code])), "orange");
				mark_row_stale(state, row);
			},
		});
	}

	function notify(message, indicator) {
		if (typeof frappe.show_alert === "function") {
			frappe.show_alert({ message: message, indicator: indicator || "blue" }, 6);
		}
	}

	function confirm_action(question, on_yes) {
		if (typeof frappe.confirm === "function") {
			frappe.confirm(question, on_yes);
		} else if (typeof window !== "undefined" && typeof window.confirm === "function"
			&& window.confirm(question)) {
			on_yes();
		}
	}

	function touch(state) {
		if (state) state.dirty = true;
	}

	function row_by_id(state, id) {
		return (state.rows || []).find((r) => r && r.id === id) || null;
	}

	function active_row(state) {
		if (!state || !state.rows || !state.rows.length) return null;
		let row = state.active_id ? row_by_id(state, state.active_id) : null;
		if (!row) {
			row = state.rows[0];
			state.active_id = row.id;
		}
		return row;
	}

	function row_vars(row) {
		if (!row) return {};
		const vars = _parse_vars(row.vars !== undefined ? row.vars : row.al_bom_vars);
		row.vars = vars;
		row.al_bom_vars = JSON.stringify(vars);
		return vars;
	}

	function save_row_vars(row, vars) {
		if (!row) return;
		row.vars = vars && typeof vars === "object" ? vars : {};
		row.al_bom_vars = JSON.stringify(row.vars);
	}

	function collect_color_codes(state) {
		const found = {};
		(state.rows || []).forEach((row) => {
			if (!row) return;
			const vars = row_vars(row);
			["aluminum_color", "color_glass"].forEach((key) => {
				const val = String(vars[key] || "").trim();
				if (val) found[val] = true;
			});
			if (vars.color_master_map && typeof vars.color_master_map === "object") {
				Object.keys(vars.color_master_map).forEach((key) => {
					const val = String(vars.color_master_map[key] || "").trim();
					if (val) found[val] = true;
				});
			}
			const result = row.result && typeof row.result === "object" ? row.result : null;
			(result && Array.isArray(result.lines) ? result.lines : []).forEach((line) => {
				const val = String((line && line.color) || "").trim();
				if (val) found[val] = true;
			});
		});
		return Object.keys(found);
	}

	function update_color_notes(state) {
		$(state.page.main).find("[data-color-note]").each(function () {
			const code = String($(this).attr("data-color-code") || "");
			$(this).text(code
				? __("Màu: {0}", [logic.color_display_label(code, state.color_names || {})])
				: __("Chưa chọn màu"));
		});
	}

	function ensure_color_names(state) {
		const codes = collect_color_codes(state);
		if (!codes.length) return;
		const loaded = state.color_names || {};
		const pending = state.color_pending || {};
		const missing = codes.filter((c) => !(c in loaded) && !pending[c]);
		if (!missing.length) return;
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		missing.forEach((c) => { pending[c] = true; });
		state.color_pending = pending;
		frappe.call({
			method: "alumglass.api.pricing_center.get_color_names",
			args: { codes: JSON.stringify(missing) },
			callback: (r) => {
				const res = (r && r.message) || {};
				state.color_names = Object.assign({}, state.color_names || {});
				missing.forEach((c) => {
					delete pending[c];
					state.color_names[c] = String(res[c] || "");
				});
				update_color_notes(state);
				if (state.detail_tab === "lines") render_detail_tabs(state);
				render_tiles(state);
			},
			error: () => {
				state.color_names = Object.assign({}, state.color_names || {});
				missing.forEach((c) => {
					delete pending[c];
					if (!(c in state.color_names)) state.color_names[c] = "";
				});
				update_color_notes(state);
			},
		});
	}

	function row_status_code(row) {
		if (!row) return "unpriced";
		if (row.stale) return "stale";
		return row.calc_status || "unpriced";
	}

	function row_status_text(row) {
		if (!row) return __("Chưa tính giá");
		if (row.stale) return __("Tham số đã đổi — cần tính lại");
		return logic.status_label(row.calc_status || "unpriced");
	}

	function row_status_badge_class(row) {
		if (!row) return "al-pc-badge-unpriced";
		if (row.stale) return "al-pc-badge-stale";
		return logic.status_class(row.calc_status || "unpriced");
	}

	// ══════════════════════════════════════════════════════════════════
	// Trạng thái trang
	// ══════════════════════════════════════════════════════════════════
	function new_state(page) {
		const today = today_str();
		return {
			page: page,
			bom: "",
			bomVersion: "",
			uom: "",
			meta: null,
			bomConfig: null,
			var_meta: null,
			meta_cache: {},
			meta_loading_key: "",
			meta_error: "",
			color_names: {},
			color_pending: {},
			color_options: [],
			bucket_labels: {},
			cost_labels: {},
			rows: [],
			active_id: "",
			active_busy: false,
			detail_tab: "lines",
			detail_controls: {},
			detail_seq: 0,
			// Trạng thái đóng/mở các khối/nhóm (collapsible) đang xem.
			collapsed_panels: {},
			collapsed_groups: {},
			link_display: {},
			customer: "",
			customer_name: "",
			customer_display: "",
			contact_person: "",
			contact_display: "",
			contact_mobile: "",
			contact_email: "",
			prepared_by: "",
			prepared_by_name: "",
			prepared_by_field: "",
			quote_date: today,
			validity_days: 0,
			validity_source: "",
			valid_till: "",
			valid_till_touched: false,
			project: "",
			project_display: "",
			customer_address: "",
			address_display: "",
			company: "",
			price_list: "",
			currency: "",
			currency_touched: false,
			taxes_and_charges: "",
			tax_templates: [],
			payment_terms_template: "",
			payment_terms_templates: [],
			payment_terms: "",
			note: "",
			vat_rate: null,
			quote_number: "",
			quote_display: __("Nháp — chưa lưu"),
			created_quotation: "",
			loaded_quotation: "",
			loaded_banner: "",
			bucket_meta: [],
			recalc_total: 0,
			recalc_done: 0,
			controls: {},
			catalog: [],
			catalog_loading: false,
			catalog_search: "",
			catalog_seq: 0,
			catalog_page: 1,
			catalog_total: 0,
			catalog_has_more: false,
			catalog_filters: { brands: [], accessory_brands: [], product_types: [], profile_systems: [] },
			catalog_filter_values: { brand: "", accessory_brand: "", product_type: "", profile_system: "" },
			catalog_selected: {},
			quotation_list: [],
			quotation_seq: 0,
			modal: null,
			modal_report_type: "",
			modal_busy: false,
			auto_timers: {},
			all_collapsed: false,
			draft_loaded: false,
			dirty: false,
			busy: false,
			recalc_busy: false,
			recalc_loading: false,
		};
	}

	function mount(state) {
		const $main = $(state.page.main);
		$main.html(`
			<div class="al-pc-shell">
				<div class="al-pc-pagehead">
					<div class="al-pc-pagehead-main">
						<div class="al-pc-eyebrow">${esc(__("TÍNH GIÁ SẢN PHẨM"))}</div>
						<h1 class="al-pc-title">${esc(__("Tính giá & lập báo giá"))}</h1>
						<div class="al-pc-pagehead-sub" data-role="header_sub"></div>
					</div>
					<div class="al-pc-head-actions">
						<span class="al-pc-badge al-pc-badge-unpriced" data-role="quote_state_pill">${esc(__("Nháp — chưa lưu"))}</span>
						<button type="button" class="btn btn-sm btn-default" data-action="toggle-all">${esc(__("Thu gọn"))}</button>
						<button type="button" class="btn btn-sm btn-default" data-action="reset-page">${esc(__("Làm mới"))}</button>
						<button type="button" class="btn btn-sm btn-default" data-action="open-quotation-picker">${esc(__("Tải báo giá"))}</button>
						<button type="button" class="btn btn-sm btn-default" data-action="export-quote">${esc(__("Xuất Excel"))}</button>
						<div class="al-pc-menu-wrap">
							<button type="button" class="btn btn-sm btn-default" data-action="toggle-report-menu">${esc(__("Báo cáo"))} ▾</button>
							<div class="al-pc-menu" data-role="report_menu" hidden>
								${REPORT_OPTIONS.map((opt) => `<button type="button" data-report="${esc(opt.type)}">${esc(__(opt.label))}</button>`).join("")}
							</div>
						</div>
						<button type="button" class="btn btn-sm btn-default" data-action="save-draft">${esc(__("Lưu nháp"))}</button>
						<button type="button" class="btn btn-sm btn-primary" data-action="create-quote">${esc(__("Tạo báo giá"))}</button>
					</div>
				</div>
				<div data-role="draft_banner"></div>

				<section class="al-pc-card" data-block="quote">
					<div class="al-pc-card-head">
						<div>
							<h3>${esc(__("Khách hàng & thông tin báo giá"))}</h3>
							<div class="al-pc-card-sub">${esc(__("Thông tin in trên báo giá gửi khách. Các ô có dấu * là bắt buộc."))}</div>
						</div>
						<button type="button" class="al-pc-toggle" data-toggle-block="quote">${esc(__("Thu gọn"))}</button>
					</div>
					<div class="al-pc-card-body" data-body="quote">
						<div class="al-pc-form-grid" data-role="quote_fields"></div>
					</div>
				</section>

				<section class="al-pc-card" data-block="products">
					<div class="al-pc-card-head">
						<div>
							<h3>${esc(__("Sản phẩm trong báo giá"))} <span class="al-pc-count" data-role="product_count">0</span></h3>
							<div class="al-pc-card-sub">${esc(__("Bấm thẻ sản phẩm để xem và sửa tham số chi tiết."))}</div>
						</div>
						<div class="al-pc-head-actions">
							<button type="button" class="btn btn-xs btn-default" data-action="recalc-all">${esc(__("Tính lại tất cả"))}</button>
							<button type="button" class="btn btn-sm btn-primary" data-action="open-catalog">${esc(__("+ Thêm sản phẩm"))}</button>
						</div>
					</div>
					<div class="al-pc-card-body" data-body="products">
						<div class="al-pc-tiles" data-role="product_grid"></div>
						<div class="al-pc-add-line">
							<button type="button" class="btn btn-sm btn-default" data-action="open-catalog">${esc(__("+ Thêm dòng vào bảng"))}</button>
						</div>
					</div>
				</section>

				<section class="al-pc-card" data-block="detail">
					<div data-role="detail_root"></div>
				</section>

				<section class="al-pc-card" data-block="summary">
					<div class="al-pc-card-head">
						<div>
							<h3>${esc(__("Tổng hợp báo giá"))}</h3>
							<div class="al-pc-card-sub">${esc(__("Chỉ cộng các sản phẩm đã tính giá. Dòng chưa tính/cần kiểm tra được tách riêng."))}</div>
						</div>
						<button type="button" class="al-pc-toggle" data-toggle-block="summary">${esc(__("Thu gọn"))}</button>
					</div>
					<div class="al-pc-card-body" data-body="summary">
						<div data-role="summary_root"></div>
					</div>
				</section>

				<div class="al-pc-bottom">
					<div class="al-pc-bottom-totals" data-role="bottom_totals"></div>
					<div class="al-pc-bottom-actions">
						<button type="button" class="btn btn-sm btn-default" data-action="open-catalog">${esc(__("+ Thêm dòng vào bảng"))}</button>
						<button type="button" class="btn btn-sm btn-default" data-action="save-draft">${esc(__("Lưu nháp trang"))}</button>
						<button type="button" class="btn btn-sm btn-primary" data-action="create-quote">${esc(__("Tạo báo giá"))}</button>
					</div>
				</div>

				<div class="al-pc-modal-backdrop" data-role="modal" hidden>
					<div class="al-pc-modal" role="dialog" aria-modal="true">
						<div class="al-pc-modal-head">
							<h3 data-role="modal_title"></h3>
							<button type="button" class="al-pc-modal-x" data-modal-action="close" aria-label="${esc(__("Đóng"))}">×</button>
						</div>
						<div class="al-pc-modal-body" data-role="modal_body"></div>
						<div class="al-pc-modal-foot" data-role="modal_foot"></div>
					</div>
				</div>
			</div>
		`);

		render_quote_fields(state);
		bind_events(state);
		render_all(state);
		load_quote_defaults(state);
	}

	function tax_template_label(state, name) {
		const clean = String(name || "").trim();
		if (!clean) return "";
		const hit = (state && state.tax_templates || []).find((t) => t && String(t.name || "") === clean);
		if (!hit) return clean;
		const label = String(hit.label || "").trim();
		return label && label !== hit.name ? label : clean;
	}

	function payment_terms_template_label(state, name) {
		const clean = String(name || "").trim();
		if (!clean) return "";
		const hit = (state && state.payment_terms_templates || []).find((t) => t && String(t.name || "") === clean);
		if (!hit) return clean;
		const label = String(hit.label || "").trim();
		return label && label !== hit.name ? label : clean;
	}

	function tax_note_text(state) {
		const name = String(state.taxes_and_charges || "");
		if (!name) return __("Chưa chọn mẫu thuế VAT — báo giá sẽ không cộng thuế GTGT.");
		const hit = (state.tax_templates || []).find((t) => t && String(t.name || "") === name);
		const rateText = logic.vat_valid_rate(state.vat_rate)
			? logic.format_number(_num(state.vat_rate), 2) + "%" : "—";
		if (!hit) return __("Mẫu VAT: {0} · Thuế suất: {1}", [name, rateText]);
		const label = tax_template_label(state, name);
		return __("Mẫu VAT: {0} · Thuế suất: {1}", [label, rateText]);
	}

	function payment_terms_note_text(state) {
		const name = String(state.payment_terms_template || "");
		if (!name) {
			return state.payment_terms
				? __("Điều khoản đã lưu: {0}", [state.payment_terms])
				: __("Chọn mẫu điều khoản thanh toán.");
		}
		const hit = (state.payment_terms_templates || []).find((t) => t && String(t.name || "") === name);
		const text = hit && hit.terms_text ? hit.terms_text : state.payment_terms;
		const label = payment_terms_template_label(state, name);
		return text ? __("{0} — {1}", [label, text]) : __("Mẫu đã chọn: {0}", [label]);
	}

	function validity_note_text(state) {
		if (state.valid_till_touched) return __("Hiệu lực đã chỉnh tay — sửa trực tiếp ô ngày nếu cần.");
		if (_num(state.validity_days) > 0) {
			const source = state.validity_source ? __(" ({0})", [state.validity_source]) : "";
			return __("Mặc định {0} ngày theo cấu hình{1}.", [logic.format_number(state.validity_days, 0), source]);
		}
		return __("Chọn ngày hiệu lực báo giá trực tiếp.");
	}

	function refresh_quote_notes(state) {
		const $main = $(state.page.main);
		$main.find('[data-role="tax_note"]').text(tax_note_text(state));
		$main.find('[data-role="payment_terms_note"]').text(payment_terms_note_text(state));
		$main.find('[data-role="validity_note"]').text(validity_note_text(state));
		render_vat_error(state);
	}

	function set_tax_template_control(state, value) {
		const ctrl = state.controls && state.controls.taxes_and_charges;
		set_control(ctrl, value || "");
		refresh_quote_notes(state);
	}

	function set_payment_terms_control(state, value) {
		const ctrl = state.controls && state.controls.payment_terms_template;
		set_control(ctrl, value || "");
		refresh_quote_notes(state);
	}

	function set_validity_control(state, days) {
		const n = _num(days) > 0 ? Math.round(_num(days)) : 0;
		state.validity_days = n;
		if (!state.valid_till_touched) {
			state.valid_till = n > 0 ? logic.valid_till_from(state.quote_date, n) : (state.valid_till || "");
			set_control(state.controls && state.controls.valid_till, state.valid_till);
		}
		refresh_quote_notes(state);
	}

	function render_quote_fields(state) {
		const $main = $(state.page.main);
		const $grid = $main.find('[data-role="quote_fields"]');
		$grid.empty();
		state.controls = {};

		const add_cell = (span) => $('<div class="al-pc-fg ' + (span || "") + '"></div>').appendTo($grid);

		// Khách hàng
		const $cust = add_cell("al-pc-span-2");
		state.controls.customer = make_control($cust, {
			fieldname: "customer", fieldtype: "Link", options: "Customer",
			label: __("Khách hàng *"), reqd: 1,
			get_query: () => ({ filters: { disabled: 0 } }),
			get_display: () => state.customer_display || state.customer_name || state.customer || "",
		}, () => {
			const val = state.controls.customer.get_value() || "";
			state.customer = val;
			state.customer_display = "";
			state.customer_name = "";
			touch(state);
			if (val && frappe.db && frappe.db.get_value) {
				frappe.db.get_value("Customer", val, ["customer_name"], (r) => {
					if (state.customer !== val) return;
					const name = (r && r.customer_name) || "";
					state.customer_name = name;
					state.customer_display = name || val;
					apply_link_display(state.controls.customer, val, name);
					render_summary(state);
					render_totals_bar(state);
				});
			}
			render_summary(state);
		});

		// Người liên hệ
		const $contact = add_cell();
		state.controls.contact_person = make_control($contact, {
			fieldname: "contact_person", fieldtype: "Link", options: "Contact",
			label: __("Người liên hệ"),
			get_display: () => state.contact_display || state.contact_person || "",
		}, () => {
			const val = state.controls.contact_person.get_value() || "";
			state.contact_person = val;
			touch(state);
			if (!val) {
				state.contact_display = "";
				render_summary(state);
				return;
			}
			if (frappe.db && frappe.db.get_value) {
				frappe.db.get_value("Contact", val,
					["first_name", "last_name", "mobile_no", "phone", "email_id"], (r) => {
						if (state.contact_person !== val) return;
						const row = r || {};
						const full = [row.first_name || "", row.last_name || ""].join(" ").trim() || val;
						state.contact_display = full;
						apply_link_display(state.controls.contact_person, val, full);
						if (!state.contact_mobile && (row.mobile_no || row.phone)) {
							state.contact_mobile = row.mobile_no || row.phone || "";
							set_control(state.controls.contact_mobile, state.contact_mobile);
						}
						if (!state.contact_email && row.email_id) {
							state.contact_email = row.email_id;
							set_control(state.controls.contact_email, state.contact_email);
						}
						render_summary(state);
					});
			}
			render_summary(state);
		});

		// Điện thoại
		const $phone = add_cell();
		state.controls.contact_mobile = make_control($phone, {
			fieldname: "contact_mobile", fieldtype: "Data", label: __("Điện thoại"),
		}, () => {
			state.contact_mobile = state.controls.contact_mobile.get_value() || "";
			touch(state);
		});

		// Email
		const $email = add_cell();
		state.controls.contact_email = make_control($email, {
			fieldname: "contact_email", fieldtype: "Data", label: __("Email"),
		}, () => {
			state.contact_email = state.controls.contact_email.get_value() || "";
			touch(state);
		});

		// Người lập phiếu — Link User (hiển thị đúng tên bản ghi User)
		const $prep = add_cell();
		state.controls.prepared_by = make_control($prep, {
			fieldname: "prepared_by", fieldtype: "Link", options: "User",
			label: __("Người lập phiếu"),
			get_query: () => ({ filters: { enabled: 1, user_type: "System User" } }),
			get_display: () => state.prepared_by_name || state.prepared_by || "",
		}, () => {
			state.prepared_by = state.controls.prepared_by.get_value() || "";
			state.prepared_by_name = state.prepared_by;
			touch(state);
			if (state.prepared_by && frappe.db && frappe.db.get_value) {
				frappe.db.get_value("User", state.prepared_by, "full_name", (r) => {
					if (state.prepared_by !== (state.controls.prepared_by.get_value() || "")) return;
					state.prepared_by_name = (r && r.full_name) || state.prepared_by;
					apply_link_display(state.controls.prepared_by, state.prepared_by, state.prepared_by_name);
					render_summary(state);
				});
			}
		});

		// Ngày báo giá
		const $date = add_cell();
		state.controls.quote_date = make_control($date, {
			fieldname: "quote_date", fieldtype: "Date", label: __("Ngày báo giá *"),
			default: state.quote_date,
		}, () => {
			state.quote_date = state.controls.quote_date.get_value() || "";
			if (!state.valid_till_touched && _num(state.validity_days) > 0) {
				state.valid_till = logic.valid_till_from(state.quote_date, state.validity_days);
				set_control(state.controls.valid_till, state.valid_till);
			}
			refresh_quote_notes(state);
			touch(state);
			render_summary(state);
		});

		// Hiệu lực báo giá — Date chọn trực tiếp, mặc định đọc từ cấu hình
		const $valid = add_cell();
		state.controls.valid_till = make_control($valid, {
			fieldname: "valid_till", fieldtype: "Date", label: __("Hiệu lực báo giá đến"),
			default: state.valid_till,
		}, () => {
			state.valid_till = state.controls.valid_till.get_value() || "";
			state.valid_till_touched = true;
			refresh_quote_notes(state);
			touch(state);
			render_summary(state);
		});
		$valid.append(`<div class="al-pc-field-note" data-role="validity_note"></div>`);

		// Công trình
		const $project = add_cell("al-pc-span-2");
		state.controls.project = make_control($project, {
			fieldname: "project", fieldtype: "Link", options: "Project",
			label: __("Công trình"),
			get_display: () => state.project_display || state.project || "",
		}, () => {
			const val = state.controls.project.get_value() || "";
			state.project = val;
			state.project_display = "";
			touch(state);
			if (val && frappe.db && frappe.db.get_value) {
				frappe.db.get_value("Project", val, ["project_name"], (r) => {
					if (state.project !== val) return;
					state.project_display = (r && r.project_name) || val;
					apply_link_display(state.controls.project, val, state.project_display);
					render_summary(state);
				});
			}
			render_summary(state);
		});

		// Địa chỉ công trình
		const $address = add_cell("al-pc-span-2");
		state.controls.customer_address = make_control($address, {
			fieldname: "customer_address", fieldtype: "Link", options: "Address",
			label: __("Địa chỉ công trình"),
			get_display: () => state.address_display || state.customer_address || "",
		}, () => {
			const val = state.controls.customer_address.get_value() || "";
			state.customer_address = val;
			state.address_display = "";
			touch(state);
			if (val && frappe.db && frappe.db.get_value) {
				frappe.db.get_value("Address", val,
					["address_line1", "address_line2", "city", "state", "pincode", "country"], (r) => {
						if (state.customer_address !== val) return;
						const a = r || {};
						const parts = [
							a.address_line1 || "",
							a.address_line2 || "",
							[a.city || "", a.state || ""].filter(Boolean).join(", "),
							[a.pincode || "", a.country || ""].filter(Boolean).join(" "),
						].filter((x) => String(x).trim() !== "");
						state.address_display = parts.join(", ") || val;
						apply_link_display(state.controls.customer_address, val, state.address_display);
						render_summary(state);
					});
			}
			render_summary(state);
		});

		// Bảng giá — Link Price List
		const $pl = add_cell();
		state.controls.price_list = make_control($pl, {
			fieldname: "price_list", fieldtype: "Link", options: "Price List",
			label: __("Bảng giá"),
			get_query: () => ({ filters: { selling: 1, enabled: 1 } }),
		}, () => {
			state.price_list = state.controls.price_list.get_value() || "";
			touch(state);
			if (state.price_list && !state.currency_touched && frappe.db && frappe.db.get_value) {
				frappe.db.get_value("Price List", state.price_list, "currency", (r) => {
					const cur = (r && r.currency) || "";
					if (cur && state.price_list && !state.currency_touched) {
						state.currency = cur;
						set_control(state.controls.currency, cur);
						render_summary(state);
					}
				});
			}
			render_summary(state);
		});

		// Loại tiền — Link Currency
		const $cur = add_cell();
		state.controls.currency = make_control($cur, {
			fieldname: "currency", fieldtype: "Link", options: "Currency",
			label: __("Loại tiền"),
		}, () => {
			state.currency = state.controls.currency.get_value() || "";
			state.currency_touched = true;
			touch(state);
			render_summary(state);
		});

		// VAT — Link mẫu thuế bán hàng, thuế suất đọc động
		const $tax = add_cell("al-pc-span-2");
		state.controls.taxes_and_charges = make_control($tax, {
			fieldname: "taxes_and_charges", fieldtype: "Link",
			options: "Sales Taxes and Charges Template",
			label: __("Mẫu thuế VAT"),
			get_query: () => {
				const filters = { disabled: 0 };
				if (state.company) filters.company = state.company;
				return { filters: filters };
			},
			get_display: (val) => tax_template_label(state, val),
		}, () => {
			state.taxes_and_charges = state.controls.taxes_and_charges.get_value() || "";
			const rate = logic.template_rate(state.tax_templates, state.taxes_and_charges);
			state.vat_rate = rate !== null ? rate : null;
			touch(state);
			refresh_quote_notes(state);
			render_summary(state);
			render_totals_bar(state);
			render_detail_header(state);
			render_tiles(state);
		});
		$tax.append(`<div class="al-pc-field-note" data-role="tax_note"></div>
			<div class="al-pc-field-error" data-role="vat_error"></div>`);

		// Điều khoản thanh toán — Link Payment Terms Template
		const $terms = add_cell("al-pc-span-2");
		state.controls.payment_terms_template = make_control($terms, {
			fieldname: "payment_terms_template", fieldtype: "Link",
			options: "Payment Terms Template",
			label: __("Điều khoản thanh toán"),
			get_display: (val) => payment_terms_template_label(state, val),
		}, () => {
			state.payment_terms_template = state.controls.payment_terms_template.get_value() || "";
			const hit = (state.payment_terms_templates || [])
				.find((t) => t && String(t.name || "") === state.payment_terms_template);
			state.payment_terms = hit ? String(hit.terms_text || "") : "";
			touch(state);
			refresh_quote_notes(state);
			render_summary(state);
		});
		state.controls.payment_terms = state.controls.payment_terms_template;
		$terms.append(`<div class="al-pc-field-note" data-role="payment_terms_note"></div>`);

		// Trạng thái báo giá
		const $status = add_cell();
		state.controls.quote_status = make_control($status, {
			fieldname: "quote_status", fieldtype: "Data", label: __("Trạng thái báo giá"),
			read_only: 1,
		});

		// Ghi chú
		const $note = $('<div class="al-pc-fg al-pc-span-full"></div>').appendTo($grid);
		$note.append(`<label class="control-label">${esc(__("Ghi chú"))}</label>
			<textarea class="form-control" data-role="quote_note" rows="2" placeholder="${esc(__("Ghi chú thêm cho báo giá (không bắt buộc)"))}"></textarea>`);
		$note.find('[data-role="quote_note"]').on("input", function () {
			state.note = $(this).val() || "";
			touch(state);
		});

		// Đặt giá trị hiển thị ban đầu.
		set_control(state.controls.customer, state.customer);
		set_control(state.controls.contact_person, state.contact_person);
		set_control(state.controls.contact_mobile, state.contact_mobile);
		set_control(state.controls.contact_email, state.contact_email);
		set_control(state.controls.prepared_by, state.prepared_by);
		set_control(state.controls.quote_date, state.quote_date);
		set_control(state.controls.valid_till, state.valid_till);
		set_control(state.controls.project, state.project);
		set_control(state.controls.customer_address, state.customer_address);
		set_control(state.controls.price_list, state.price_list);
		set_control(state.controls.currency, state.currency);
		state.controls.vat_rate = null;
		set_control(state.controls.taxes_and_charges, state.taxes_and_charges);
		set_control(state.controls.payment_terms_template, state.payment_terms_template);
		set_control(state.controls.quote_status, state.quote_display);
		$grid.find('[data-role="quote_note"]').val(state.note || "");
		refresh_quote_notes(state);
	}

	function set_vat_control(state, value) {
		state.vat_rate = _num(value);
		state.controls && (state.controls.vat_rate = null);
		refresh_quote_notes(state);
	}

	function sync_vat_rate(state) {
		const val = state.controls && state.controls.taxes_and_charges
			? state.controls.taxes_and_charges.get_value() : state.taxes_and_charges;
		if (val !== undefined && val !== null) state.taxes_and_charges = String(val).trim();
		const rate = logic.template_rate(state.tax_templates, state.taxes_and_charges);
		if (rate !== null) state.vat_rate = rate;
		if (state.vat_rate === null || state.vat_rate === undefined
			|| String(state.vat_rate).trim() === "") return null;
		return _num(state.vat_rate);
	}

	function sync_quote_state_from_controls(state) {
		const c = state.controls || {};
		if (c.customer && c.customer.get_value) state.customer = c.customer.get_value() || "";
		if (c.contact_person && c.contact_person.get_value) state.contact_person = c.contact_person.get_value() || "";
		if (c.contact_mobile && c.contact_mobile.get_value) state.contact_mobile = c.contact_mobile.get_value() || "";
		if (c.contact_email && c.contact_email.get_value) state.contact_email = c.contact_email.get_value() || "";
		if (c.prepared_by && c.prepared_by.get_value) state.prepared_by = c.prepared_by.get_value() || "";
		if (c.quote_date && c.quote_date.get_value) state.quote_date = c.quote_date.get_value() || "";
		if (c.valid_till && c.valid_till.get_value) state.valid_till = c.valid_till.get_value() || "";
		if (c.project && c.project.get_value) state.project = c.project.get_value() || "";
		if (c.customer_address && c.customer_address.get_value) state.customer_address = c.customer_address.get_value() || "";
		if (c.price_list && c.price_list.get_value) state.price_list = c.price_list.get_value() || "";
		if (c.currency && c.currency.get_value) state.currency = c.currency.get_value() || "";
		if (c.taxes_and_charges && c.taxes_and_charges.get_value) {
			state.taxes_and_charges = c.taxes_and_charges.get_value() || "";
		}
		if (c.payment_terms_template && c.payment_terms_template.get_value) {
			state.payment_terms_template = c.payment_terms_template.get_value() || "";
		}
		state.vat_rate = sync_vat_rate(state);
		const $note = $(state.page.main).find('[data-role="quote_note"]');
		if ($note.length) state.note = $note.val() || "";
	}

	function load_quote_defaults(state) {
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		frappe.call({
			method: "alumglass.api.pricing_center.get_quote_defaults",
			callback: (r) => {
				const d = (r && r.message) || {};
				if (d.company) state.company = d.company;
				if (d.price_list && !state.price_list) {
					state.price_list = d.price_list;
					set_control(state.controls.price_list, state.price_list);
				}
				if (d.currency && !state.currency) {
					state.currency = d.currency;
					set_control(state.controls.currency, state.currency);
				}
				if (d.prepared_by && !state.prepared_by) {
					state.prepared_by = d.prepared_by;
					state.prepared_by_name = d.prepared_by_name || d.prepared_by;
					set_control(state.controls.prepared_by, state.prepared_by);
				}
				if (d.prepared_by_field) state.prepared_by_field = d.prepared_by_field;
				if (Array.isArray(d.tax_templates)) {
					state.tax_templates = d.tax_templates;
					if (!state.taxes_and_charges && d.taxes_and_charges) {
						state.taxes_and_charges = d.taxes_and_charges;
						state.vat_rate = _num(d.vat_rate);
						set_tax_template_control(state, state.taxes_and_charges);
					}
				}
				if (Array.isArray(d.payment_terms_templates)) {
					state.payment_terms_templates = d.payment_terms_templates;
					if (state.controls && state.controls.payment_terms_template && state.payment_terms_template) {
						apply_link_display(state.controls.payment_terms_template, state.payment_terms_template);
					}
					refresh_quote_notes(state);
				}
				if (d.tax_templates && Array.isArray(d.tax_templates) && state.controls && state.controls.taxes_and_charges) {
					apply_link_display(state.controls.taxes_and_charges, state.taxes_and_charges);
				}
				if (!state.valid_till_touched && _num(d.validity_days) > 0) {
					const prevDays = _num(state.validity_days);
					const prevAuto = prevDays > 0
						? logic.valid_till_from(state.quote_date, prevDays) : "";
					state.validity_days = _num(d.validity_days);
					state.validity_source = d.validity_source || "";
					if (!state.valid_till || (prevAuto && state.valid_till === prevAuto)) {
						state.valid_till = logic.valid_till_from(state.quote_date, state.validity_days);
					}
					set_control(state.controls.valid_till, state.valid_till);
				}
				if (d.bucket_labels && typeof d.bucket_labels === "object") {
					state.bucket_labels = Object.assign({}, state.bucket_labels || {}, d.bucket_labels);
					if ((state.rows || []).length) render_detail_tabs(state);
				}
				if (Array.isArray(d.bucket_meta)) state.bucket_meta = d.bucket_meta;
				if (d.cost_labels && typeof d.cost_labels === "object") {
					state.cost_labels = Object.assign({}, state.cost_labels || {}, d.cost_labels);
					if ((state.rows || []).length) render_detail_tabs(state);
				}
				if (Array.isArray(d.color_options) && d.color_options.length) {
					state.color_options = d.color_options;
					const names = Object.assign({}, state.color_names || {});
					d.color_options.forEach((opt) => {
						if (opt && opt.value && !(opt.value in names)) {
							names[opt.value] = String(opt.label || "");
						}
					});
					state.color_names = names;
					if ((state.rows || []).length && state.meta) render_detail_body(state);
				}
				ensure_color_names(state);
				refresh_quote_notes(state);
				render_summary(state);
				render_totals_bar(state);
				maybe_auto_recalc_all(state);
			},
			error: () => { /* defaults không bắt buộc — máy chủ sẽ kiểm lại lúc tạo */ },
		});
	}

	function render_all(state) {
		render_header(state);
		render_tiles(state);
		render_detail(state);
		render_summary(state);
		render_totals_bar(state);
	}

	// ══════════════════════════════════════════════════════════════════
	// Đầu trang + thẻ sản phẩm
	// ══════════════════════════════════════════════════════════════════
	function render_header(state) {
		const $main = $(state.page.main);
		const rows = state.rows || [];
		const t = logic.compute_totals(rows, state.vat_rate);
		let sub = "";
		if (!rows.length) {
			sub = __("Chưa có sản phẩm nào — bấm «+ Thêm sản phẩm» để chọn BOM và tính giá.");
		} else {
			const parts = [__("{0} sản phẩm", [rows.length])];
			parts.push(__("{0} đã tính giá", [t.priced_count]));
			if (t.unpriced_count > t.error_count) {
				parts.push(__("{0} chưa tính giá", [t.unpriced_count - t.error_count]));
			}
			if (t.error_count) parts.push(__("{0} cần kiểm tra", [t.error_count]));
			if (t.stale_count) parts.push(__("{0} cần tính lại", [t.stale_count]));
			sub = parts.join(" · ");
		}
		$main.find('[data-role="header_sub"]').text(sub);
		$main.find('[data-role="quote_state_pill"]').text(state.quote_display || __("Nháp — chưa lưu"));
		sync_create_quote_buttons(state);
	}

	function sync_create_quote_buttons(state) {
		const $btns = $(state.page.main).find('[data-action="create-quote"]');
		const blocked = !!(state.busy || state.created_quotation);
		$btns.prop("disabled", blocked);
		$btns.each(function () {
			const $btn = $(this);
			if (state.busy) {
				$btn.text(__("Đang tạo báo giá…"));
			} else if (state.created_quotation) {
				$btn.text(__("Đã tạo {0}", [state.created_quotation]));
			} else {
				$btn.text(state.loaded_quotation ? __("Tạo báo giá mới") : __("Tạo báo giá"));
			}
		});
	}

	function tileColorText(state, row) {
		if (!row) return "";
		const vars = row_vars(row);
		let code = String(vars.aluminum_color || vars.color_glass || "").trim();
		if (!code && vars.color_master_map && typeof vars.color_master_map === "object") {
			const keys = Object.keys(vars.color_master_map);
			if (keys.length) code = String(vars.color_master_map[keys[0]] || "").trim();
		}
		if (!code) {
			const result = row.result && typeof row.result === "object" ? row.result : null;
			const line = result && Array.isArray(result.lines) ? result.lines.find((x) => x && x.color) : null;
			if (line) code = String(line.color || "").trim();
		}
		return code ? logic.color_display_label(code, (state && state.color_names) || {}) : "";
	}

	function tile_image_html(row, cls) {
		const url = logic.safe_image_url(row && row.item_image);
		if (url) return `<img class="${esc(cls || "")}" src="${esc(url)}" alt="">`;
		return `<div class="al-pc-img-placeholder ${esc(cls || "")}">${esc(__("Chưa có ảnh"))}</div>`;
	}

	function route_slug(doctype) {
		return String(doctype || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
	}

	function record_link_html(doctype, name, label, extra_cls) {
		const value = String(name || "").trim();
		if (!value) return "—";
		const text = String(label || value).trim() || value;
		const href = "/app/" + route_slug(doctype) + "/" + encodeURIComponent(value);
		// `title` là nhãn người-đọc-được; docname chỉ nằm trong href/data.
		// Bấm trái mở cùng thẻ như link bản ghi Desk; chuột phải/Ctrl+bấm mở thẻ mới.
		return `<a class="al-pc-rec-link ${esc(extra_cls || "")}" data-tile-link="1" data-docname="${esc(value)}" href="${esc(href)}" title="${esc(text)}">${esc(text)}</a>`;
	}

	function render_tiles(state) {
		const $main = $(state.page.main);
		const $grid = $main.find('[data-role="product_grid"]');
		const rows = state.rows || [];
		$main.find('[data-role="product_count"]').text(String(rows.length));
		if (!rows.length) {
			$grid.html(`<div class="al-pc-empty">${esc(__("Chưa có sản phẩm nào trong báo giá. Bấm «+ Thêm sản phẩm» để chọn BOM từ danh mục."))}</div>`);
			return;
		}
		const activeId = (active_row(state) || {}).id;
		const html = rows.map((row) => {
			const priced = row.calc_status === "priced" && !row.stale;
			const image = tile_image_html(row, "al-pc-tile-img");
			const code = row.item_code || row.product_code || "—";
			const pname = String(row.product_name || "").trim();
			const rawDesc = String(row.description || "").trim();
			// Thẻ tách 2 dòng: Mã SP (Link Item) và diễn giải (Item Name, sửa được).
			const desc = rawDesc || pname || code || "—";
			const customerCode = logic.effective_customer_code(row);
			const sizeInfo = logic.row_size_values(row);
			const dims = (sizeInfo.width || sizeInfo.height)
				? [sizeInfo.width || "—", sizeInfo.height || "—"].join(" × ") + " mm"
				: (logic.row_dimensions_text(row) || "—");
			const statusText = row_status_text(row);
			const badge = row_status_badge_class(row);
			const priceHtml = priced ? esc(logic.format_money(row.unit_price)) : "—";
			const totalHtml = priced ? esc(logic.format_money(row.amount)) : "—";
			const qtyText = logic.format_number(row.qty) + (row.uom ? " " + row.uom : "");
			const bomValue = row.al_bom || "";
			const bomLabel = row.bom_code || row.al_bom || "";
			const versionValue = row.al_bom_version || "";
			const cachedMeta = state.meta_cache && state.meta_cache[meta_key_for(row)];
			const versionLabel = versionValue
				? logic.row_version_label(row, cachedMeta && cachedMeta.config) : "";
			const brandValue = row.brand || "";
			return `
				<div class="al-pc-tile ${row.id === activeId ? "is-active" : ""}" data-tile-id="${esc(row.id)}" role="button" tabindex="0" aria-pressed="${row.id === activeId ? "true" : "false"}">
					<div class="al-pc-tile-media">
						${image}
						<button type="button" class="al-pc-tile-imgbtn" data-tile-action="change-image" data-row-id="${esc(row.id)}" title="${esc(__("Đổi ảnh sản phẩm"))}">${esc(__("Ảnh"))}</button>
					</div>
					<div class="al-pc-tile-main">
						<div class="al-pc-tile-top">
							<span class="al-pc-tile-code" title="${esc(pname || code)}">${esc(pname || code)}</span>
							<span class="al-pc-badge ${esc(badge)}">${esc(statusText)}</span>
							<button type="button" class="al-pc-tile-x" data-tile-action="delete-row" data-row-id="${esc(row.id)}" title="${esc(__("Xoá sản phẩm khỏi báo giá"))}" aria-label="${esc(__("Xoá sản phẩm"))}">×</button>
						</div>
						<div class="al-pc-tile-row">
							<span class="al-pc-tile-row-label">${esc(__("Mã SP"))}</span>
							<b>${record_link_html("Item", code === "—" ? "" : code, code)}</b>
						</div>
						<div class="al-pc-tile-row">
							<span class="al-pc-tile-row-label">${esc(__("Diễn giải"))}</span>
							<b class="al-pc-tile-desc" title="${esc(desc)}">${esc(desc)}</b>
							<button type="button" class="al-pc-link-btn" data-tile-action="edit-desc" data-row-id="${esc(row.id)}">${esc(__("Sửa mô tả"))}</button>
						</div>
						<div class="al-pc-tile-fields">
							<div class="al-pc-tile-field"><span>${esc(__("Mã KH"))}</span>
								<input type="text" class="form-control input-sm al-pc-tile-input" data-tile-field="customer_product_code" data-row-id="${esc(row.id)}" value="${esc(customerCode)}" placeholder="${esc(__("Mặc định = Mã SP"))}" title="${esc(__("Mã sản phẩm theo khách hàng"))}">
							</div>
							<div class="al-pc-tile-field"><span>${esc(__("Kích thước"))}</span><b>${esc(dims)}</b></div>
							<div class="al-pc-tile-field"><span>${esc(__("Số lượng"))}</span><b>${esc(qtyText)}</b></div>
							<div class="al-pc-tile-field"><span>${esc(__("Đơn giá"))}</span><b>${priceHtml}</b></div>
							<div class="al-pc-tile-field"><span>${esc(__("Thành tiền"))}</span><b>${totalHtml}</b></div>
							<div class="al-pc-tile-field"><span>${esc(__("BOM"))}</span><b>${record_link_html("AL BOM", bomValue, bomLabel)}</b></div>
							<div class="al-pc-tile-field"><span>${esc(__("Phiên bản BOM"))}</span><b>${record_link_html("AL BOM Version", versionValue, versionLabel)}</b></div>
							<div class="al-pc-tile-field"><span>${esc(__("Hãng nhôm"))}</span><b>${record_link_html("Brand", brandValue, brandValue)}</b></div>
						</div>
					</div>
				</div>`;
		}).join("");
		$grid.html(html);
	}

	// ══════════════════════════════════════════════════════════════════
	// Khối Chi tiết sản phẩm
	// ══════════════════════════════════════════════════════════════════
	function meta_key_for(row) {
		return logic.meta_key_for_row(row);
	}

	function render_detail(state) {
		const $root = $(state.page.main).find('[data-role="detail_root"]');
		const row = active_row(state);
		if (!row) {
			$root.html(`
				<div class="al-pc-detail-empty">
					<h3>${esc(__("Chi tiết sản phẩm"))}</h3>
					<p>${esc(__("Chưa có sản phẩm nào được chọn. Thêm sản phẩm từ danh mục BOM để nhập tham số và tính giá chi tiết."))}</p>
					<button type="button" class="btn btn-sm btn-primary" data-action="open-catalog">${esc(__("+ Thêm sản phẩm"))}</button>
				</div>`);
			return;
		}
		$root.html(`<div data-role="detail_header"></div><div class="al-pc-detail-body" data-role="detail_body"></div>`);
		render_detail_header(state);
		ensure_row_meta(state, row);
	}

	function render_detail_header(state) {
		const $main = $(state.page.main);
		const $box = $main.find('[data-role="detail_header"]');
		if (!$box.length) return;
		const row = active_row(state);
		if (!row) {
			$box.empty();
			return;
		}
		const priced = row.calc_status === "priced" && !row.stale;
		const vatRate = _num(state.vat_rate);
		const vatOk = logic.vat_valid_rate(state.vat_rate);
		const unitVat = priced && vatOk ? _round(_num(row.unit_price) * (1 + vatRate / 100), 2) : 0;
		const rowVat = logic.row_vat_amount(row, state.vat_rate);
		const rowGrand = logic.row_grand_total(row, state.vat_rate);
		const statusText = row_status_text(row);
		const badgeClass = row_status_badge_class(row);
		let alertHtml = "";
		if (row.stale) {
			alertHtml += `<div class="al-pc-alert al-pc-alert-stale">
				<span>${esc(__("Tham số đã thay đổi — bấm «Tính lại» để cập nhật giá cho sản phẩm này."))}</span>
				<button type="button" class="btn btn-xs btn-primary" data-detail-action="recalc">${esc(__("Tính lại"))}</button>
			</div>`;
		} else if (row.calc_status === "error" && row.note) {
			alertHtml += `<div class="al-pc-alert al-pc-alert-error">
				<span>${esc(row.note)}</span>
				<button type="button" class="btn btn-xs btn-default" data-detail-action="open-dialog">${esc(__("Chọn tham số & tính giá"))}</button>
			</div>`;
		} else if (row.calc_status !== "priced" && row.note) {
			alertHtml += `<div class="al-pc-alert al-pc-alert-stale"><span>${esc(row.note)}</span></div>`;
		}
		if (state.bomConfig && state.bomConfig.version_missing) {
			alertHtml += `<div class="al-pc-alert al-pc-alert-stale">
				<span>${esc(__("BOM chưa có phiên bản xuất bản hoặc phiên bản đã chọn không còn — đang dùng cấu hình hiện hành. Kiểm tra lại phiên bản BOM trước khi gửi khách."))}</span>
			</div>`;
		}
		const bomLabel = row.bom_code || row.al_bom || "—";
		const verCached = state.meta_cache && state.meta_cache[meta_key_for(row)];
		const verLabel = row.al_bom_version
			? logic.row_version_label(row, verCached && verCached.config) : "";
		$box.html(`
			<div class="al-pc-detail-head">
				<div class="al-pc-detail-media">
					${tile_image_html(row, "al-pc-detail-img")}
					<div class="al-pc-detail-img-actions">
						<button type="button" class="al-pc-link-btn" data-detail-action="change-image">${esc(__("Đổi ảnh"))}</button>
						${row.item_image ? `<button type="button" class="al-pc-link-btn" data-detail-action="clear-image">${esc(__("Xoá ảnh"))}</button>` : ""}
					</div>
				</div>
				<div class="al-pc-detail-info">
					<div class="al-pc-detail-titleline">
						<h2>${esc(row.product_name || row.description || "—")}</h2>
						<span class="al-pc-badge ${esc(badgeClass)}">${esc(statusText)}</span>
					</div>
					<div class="al-pc-detail-subline">
						<span>${esc(__("Mã SP"))}: <b>${record_link_html("Item", row.item_code || row.product_code, row.product_name || row.item_code || row.product_code || "—")}</b></span>
						<span>${esc(__("Mã KH"))}: <b>${esc(logic.effective_customer_code(row) || "—")}</b></span>
						<span>${esc(__("BOM"))}: <b>${record_link_html("AL BOM", row.al_bom, bomLabel)}</b>${row.al_bom_version ? " · " + record_link_html("AL BOM Version", row.al_bom_version, verLabel) : ""}</span>
					</div>
					<div class="al-pc-pricebar">
						<div class="al-pc-price-main">
							<div class="al-pc-price-label">${esc(__("Giá bán mỗi bộ (chưa VAT)"))}</div>
							<div class="al-pc-price-value">${priced ? esc(logic.format_money(row.unit_price)) : "—"}</div>
							<div class="al-pc-price-sub">${priced && vatOk
								? esc(__("Đã gồm VAT ({0}%): {1}", [logic.format_number(vatRate), logic.format_money(unitVat)]))
								: esc(__("Giá sẽ hiển thị sau khi tính"))}</div>
						</div>
						<div class="al-pc-metrics">
							<div class="al-pc-metric"><span>${esc(__("Số lượng"))}</span><b>${esc(logic.format_number(row.qty))}</b></div>
							<div class="al-pc-metric"><span>${esc(__("Thành tiền chưa VAT"))}</span><b>${priced ? esc(logic.format_money(row.amount)) : "—"}</b></div>
							<div class="al-pc-metric"><span>${esc(__("VAT"))}</span><b>${priced ? esc(logic.format_money(rowVat)) : "—"}</b></div>
							<div class="al-pc-metric"><span>${esc(__("Tổng sau VAT"))}</span><b>${priced ? esc(logic.format_money(rowGrand)) : "—"}</b></div>
						</div>
						<div class="al-pc-detail-actions">
							<button type="button" class="btn btn-sm btn-primary" data-detail-action="recalc" ${state.active_busy ? "disabled" : ""}>${state.active_busy ? esc(__("Đang tính...")) : esc(__("Tính lại"))}</button>
							<button type="button" class="btn btn-sm btn-default" data-detail-action="open-dialog" ${state.active_busy ? "disabled" : ""}>${esc(__("Chọn tham số & tính giá"))}</button>
							<button type="button" class="btn btn-sm btn-default" data-detail-action="copy-price" ${priced ? "" : "disabled"}>${esc(__("Sao chép giá"))}</button>
							<button type="button" class="btn btn-sm btn-default" data-detail-action="show-bom-detail">${esc(__("Xem BOM"))}</button>
							<button type="button" class="btn btn-xs btn-default" data-detail-action="delete-row">${esc(__("Xoá sản phẩm"))}</button>
						</div>
					</div>
					${alertHtml}
				</div>
			</div>`);
	}

	function render_detail_loading(state) {
		const $body = $(state.page.main).find('[data-role="detail_body"]');
		if (!$body.length) return;
		$body.html(`<div class="al-pc-empty">${esc(__("Đang tải cấu hình BOM, tham số và bảng giá…"))}</div>`);
	}

	function render_detail_error(state) {
		const $body = $(state.page.main).find('[data-role="detail_body"]');
		if (!$body.length) return;
		$body.html(`<div class="al-pc-alert al-pc-alert-error">
			<span>${esc(state.meta_error || __("Không tải được cấu hình BOM."))}</span>
			<button type="button" class="btn btn-xs btn-default" data-detail-action="retry-meta">${esc(__("Thử lại"))}</button>
		</div>`);
	}

	function ensure_row_meta(state, row) {
		if (!row || !row.al_bom) {
			const $body = $(state.page.main).find('[data-role="detail_body"]');
			if ($body.length) {
				$body.html(`<div class="al-pc-empty">${esc(__("Sản phẩm chưa gắn BOM. Xoá sản phẩm này và thêm lại từ danh mục BOM."))}</div>`);
			}
			return;
		}
		const key = meta_key_for(row);
		if (state.meta_cache && state.meta_cache[key]) {
			const cached = state.meta_cache[key];
			state.meta = cached.meta || {};
			state.bomConfig = cached.config || {};
			state.var_meta = cached.var_meta || {};
			state.meta_loading_key = "";
			state.meta_error = "";
			fill_row_from_meta(row, state.meta, state.bomConfig);
			if (state.bomConfig && state.bomConfig.version_label) {
				row.al_bom_version_name = state.bomConfig.version_label;
			}
			apply_row_var_defaults(state, row, state.meta, state.bomConfig);
			const next_key = meta_key_for(row);
			state.meta_key = next_key;
			if (next_key !== key) {
				state.meta_cache[next_key] = cached;
				state.meta_cache[key] = cached;
				fill_row_from_meta(row, state.meta, state.bomConfig);
			}
			render_detail_body(state);
			render_detail_header(state);
			render_tiles(state);
			render_summary(state);
			render_totals_bar(state);
			render_header(state);
			maybe_auto_recalc_row(state, row);
			return;
		}
		if (state.meta_loading_key === key) return;
		state.meta_loading_key = key;
		state.meta_key = key;
		state.meta_error = "";
		const seq = (state.meta_seq || 0) + 1;
		state.meta_seq = seq;
		state.meta = null;
		state.bomConfig = null;
		state.var_meta = null;
		render_detail_loading(state);
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			state.meta_loading_key = "";
			state.meta_error = __("Chưa kết nối được máy chủ. Tải lại trang rồi thử lại.");
			render_detail_error(state);
			return;
		}
		let pending = 2;
		let meta_res = null;
		let config_res = null;
		let failed = "";
		let target_key = key;
		const finish_pair = () => {
			pending -= 1;
			if (pending > 0) return;
			if (seq !== state.meta_seq || state.meta_loading_key !== key) return;
			const current = row_by_id(state, row.id);
			if (!current || meta_key_for(current) !== key) return;
			if (failed || !meta_res) {
				state.meta_loading_key = "";
				state.meta_error = failed || __("Không tải được cấu hình BOM. Kiểm tra quyền xem BOM rồi thử lại.");
				render_detail_error(state);
				return;
			}
			// Version trống (nháp cũ) ⇒ gắn version hiện tại của BOM để tính/lưu đúng bản.
			if (!current.al_bom_version && config_res && config_res.current_version) {
				current.al_bom_version = config_res.current_version;
				target_key = meta_key_for(current);
			}
			const names = ((meta_res && Array.isArray(meta_res.variables)) ? meta_res.variables : [])
				.map((v) => v && v.var_name).filter(Boolean);
			const selNames = ((config_res && Array.isArray(config_res.selection_variables)) ? config_res.selection_variables : [])
				.map((v) => v && v.var_name).filter(Boolean);
			selNames.forEach((n) => { if (names.indexOf(n) < 0) names.push(n); });
			const finish_meta = (var_meta) => {
				if (seq !== state.meta_seq) return;
				const latest_row = row_by_id(state, row.id);
				if (!latest_row || meta_key_for(latest_row) !== target_key) return;
				const merged_meta = merge_config_into_meta(meta_res || {}, config_res || {});
				const entry = {
					meta: merged_meta,
					config: config_res || {},
					var_meta: var_meta || {},
				};
				state.meta_cache[key] = entry;
				state.meta_cache[target_key] = entry;
				state.meta_loading_key = "";
				state.meta = entry.meta;
				state.bomConfig = entry.config;
				state.var_meta = entry.var_meta;
				fill_row_from_meta(latest_row, entry.meta, entry.config);
				if (entry.config.version_label) {
					latest_row.al_bom_version_name = entry.config.version_label;
				}
				apply_row_var_defaults(state, latest_row, entry.meta, entry.config);
				const next_key = meta_key_for(latest_row);
				state.meta_cache[next_key] = entry;
				state.meta_key = next_key;
				state.meta_loading_key = "";
				render_detail_body(state);
				render_detail_header(state);
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				render_header(state);
				maybe_auto_recalc_row(state, latest_row);
			};
			if (!names.length) {
				finish_meta({});
				return;
			}
			frappe.call({
				method: "alumglass.api.pricing_center.get_variable_groups",
				args: { variable_names: JSON.stringify(names) },
				callback: (r2) => finish_meta((r2 && r2.message) || {}),
				error: () => finish_meta({}),
			});
		};
		const params = {
			al_bom: row.al_bom,
			al_bom_version: row.al_bom_version || "",
			al_bom_vars: row.al_bom_vars || "{}",
			item_code: row.item_code || "",
			item_name: row.product_name || "",
			parent: "new-pricing-center",
			parenttype: "Quotation",
		};
		// Gọi kèm `params` để có giá kính theo vị trí đã chọn. Vai trò chỉ xem
		// (không có quyền tạo Báo giá) sẽ bị cổng quyền chặn ⇒ thử lại KHÔNG
		// params để vẫn hiển thị được tham số/BOM.
		const call_meta = (with_params) => {
			frappe.call({
				method: "alumglass.api.get_variable_set_for_bom",
				args: with_params ? {
					bom_code: row.al_bom,
					quotation_item_name: "",
					params: JSON.stringify(params),
				} : { bom_code: row.al_bom },
				callback: (r) => {
					meta_res = (r && r.message) || {};
					finish_pair();
				},
				error: (err) => {
					if (with_params) {
						call_meta(false);
						return;
					}
					failed = logic.server_error_message(err,
						__("Không tải được tham số của BOM. Kiểm tra quyền xem BOM rồi thử lại."));
					finish_pair();
				},
			});
		};
		call_meta(true);
		frappe.call({
			method: "alumglass.api.pricing_center.get_bom_config",
			args: {
				bom_code: row.al_bom,
				bom_version: row.al_bom_version || "",
				profile_system: row_vars(row)._profile_system || "",
				accessory_set: row_vars(row)._accessory_set || "",
				accessory_brand: accessory_brand_value(state, row),
			},
			callback: (r) => {
				config_res = (r && r.message) || {};
				finish_pair();
			},
			error: (err) => {
				// Cấu hình chi tiết lỗi không chặn phần tham số — ghi nhận rỗng.
				config_res = {};
				finish_pair();
			},
		});
	}

	// Nạp meta/config cho 1 dòng bất kỳ (không đụng khối Chi tiết đang mở) và
	// ghi đủ `state.meta_cache` + áp tham số mặc định. Dùng khi thêm hàng loạt,
	// tải lại báo giá nhiều dòng và «Tính lại tất cả» để ⛔ gửi params thiếu meta.
	function fetch_row_meta(state, row, done) {
		const callback = typeof done === "function" ? done : function () {};
		if (!row || !row.al_bom) { callback(null); return; }
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			callback(null);
			return;
		}
		const key = meta_key_for(row);
		if (state.meta_cache && state.meta_cache[key]) {
			const cached = state.meta_cache[key];
			fill_row_from_meta(row, cached.meta || {}, cached.config || {});
			if (cached.config && cached.config.version_label) {
				row.al_bom_version_name = cached.config.version_label;
			}
			apply_row_var_defaults(state, row, cached.meta || {}, cached.config || {});
			state.meta_cache[meta_key_for(row)] = cached;
			callback(cached);
			return;
		}
		let pending = 2;
		let meta_res = null;
		let config_res = null;
		let failed = "";
		const finish_pair = () => {
			pending -= 1;
			if (pending > 0) return;
			if (failed || !meta_res) { callback(null); return; }
			let target_key = key;
			const current_row = row_by_id(state, row.id) || row;
			if (!current_row.al_bom_version && config_res && config_res.current_version) {
				current_row.al_bom_version = config_res.current_version;
				target_key = meta_key_for(current_row);
			}
			const names = ((meta_res && Array.isArray(meta_res.variables)) ? meta_res.variables : [])
				.map((v) => v && v.var_name).filter(Boolean);
			const selNames = ((config_res && Array.isArray(config_res.selection_variables))
				? config_res.selection_variables : [])
				.map((v) => v && v.var_name).filter(Boolean);
			selNames.forEach((n) => { if (names.indexOf(n) < 0) names.push(n); });
			const finish_meta = (var_meta) => {
				const latest_row = row_by_id(state, row.id) || row;
				if (!latest_row) { callback(null); return; }
				const entry = {
					meta: merge_config_into_meta(meta_res || {}, config_res || {}),
					config: config_res || {},
					var_meta: var_meta || {},
				};
				state.meta_cache = state.meta_cache || {};
				state.meta_cache[key] = entry;
				state.meta_cache[target_key] = entry;
				fill_row_from_meta(latest_row, entry.meta, entry.config);
				if (entry.config.version_label) {
					latest_row.al_bom_version_name = entry.config.version_label;
				}
				apply_row_var_defaults(state, latest_row, entry.meta, entry.config);
				state.meta_cache[meta_key_for(latest_row)] = entry;
				callback(entry);
			};
			if (!names.length) { finish_meta({}); return; }
			frappe.call({
				method: "alumglass.api.pricing_center.get_variable_groups",
				args: { variable_names: JSON.stringify(names) },
				callback: (r2) => finish_meta((r2 && r2.message) || {}),
				error: () => finish_meta({}),
			});
		};
		const params = {
			al_bom: row.al_bom,
			al_bom_version: row.al_bom_version || "",
			al_bom_vars: row.al_bom_vars || "{}",
			item_code: row.item_code || "",
			item_name: row.product_name || "",
			parent: "new-pricing-center",
			parenttype: "Quotation",
		};
		const call_meta = (with_params) => {
			frappe.call({
				method: "alumglass.api.get_variable_set_for_bom",
				args: with_params ? {
					bom_code: row.al_bom,
					quotation_item_name: "",
					params: JSON.stringify(params),
				} : { bom_code: row.al_bom },
				callback: (r) => {
					meta_res = (r && r.message) || {};
					finish_pair();
				},
				error: (err) => {
					if (with_params) { call_meta(false); return; }
					failed = logic.server_error_message(err, "");
					finish_pair();
				},
			});
		};
		call_meta(true);
		frappe.call({
			method: "alumglass.api.pricing_center.get_bom_config",
			args: {
				bom_code: row.al_bom,
				bom_version: row.al_bom_version || "",
				profile_system: row_vars(row)._profile_system || "",
				accessory_set: row_vars(row)._accessory_set || "",
				accessory_brand: accessory_brand_value(state, row),
			},
			callback: (r) => {
				config_res = (r && r.message) || {};
				finish_pair();
			},
			error: () => {
				config_res = {};
				finish_pair();
			},
		});
	}

	// Nạp meta cho MỌI dòng cần thiết một lượt (song song), gọi `done(số dòng nạp xong)`.
	function preload_rows_meta(state, rows, done) {
		const list = Array.isArray(rows) ? rows : [];
		const total = list.length;
		const pending = logic.rows_needing_meta(list, state.meta_cache || {});
		if (!pending.length) {
			if (typeof done === "function") done(total);
			return;
		}
		let remaining = pending.length;
		let loaded = 0;
		pending.forEach((row) => {
			fetch_row_meta(state, row, (entry) => {
				if (entry) loaded += 1;
				remaining -= 1;
				if (remaining <= 0 && typeof done === "function") {
					// Số dòng đã có meta = dòng đã có sẵn cache + dòng nạp xong.
					done(total - pending.length + loaded);
				}
			});
		});
	}

	// ══════════════════════════════════════════════════════════════════
	// Nội dung Chi tiết sản phẩm
	// ══════════════════════════════════════════════════════════════════
	function classify_var_zone(v, var_meta) {
		try {
			if (alumglass.quotation && typeof alumglass.quotation.classify_variable_zone === "function") {
				return alumglass.quotation.classify_variable_zone(v, var_meta);
			}
		} catch (e) { /* rơi về phân loại tối giản */ }
		const name = String((v && v.var_name) || "");
		const meta = (var_meta && var_meta[name]) || v || {};
		if (v.is_system || meta.is_system) return "system";
		const group = String(v.group_label || meta.group_label || "").toLowerCase();
		if (group.indexOf("kích thước") >= 0) return "size";
		if (group.indexOf("phụ kiện") >= 0) return "accessory";
		if (group.indexOf("màu") >= 0) return "color";
		if (/^(w|h|width|height)_/.test(name) || /rộng|cao/.test(String(v.var_label || ""))) return "size";
		return "input";
	}

	function is_hidden_var(name) {
		return [
			"glass_master", "aluminum_color", "accessory_set", "_accessory_set",
			"_brand", "_profile_system", "_cost_template", "_bom_name", "_bom_set",
		].indexOf(String(name || "")) >= 0;
	}

	function select_display_config(v, currentValue) {
		const codes = String((v && v.select_options) || "").split(/\r?\n/)
			.map((x) => x.trim()).filter(Boolean);
		const current = String(currentValue === undefined || currentValue === null ? "" : currentValue).trim();
		if (current && codes.indexOf(current) < 0) codes.push(current);
		const labelToCode = {};
		const codeToLabel = {};
		const used = {};
		codes.forEach((code) => {
			let label = logic.enum_display_label(code) || code;
			if (used[label] && used[label] !== code) {
				let n = 2;
				while (used[label + " (" + n + ")"]) n += 1;
				label = label + " (" + n + ")";
			}
			used[label] = code;
			labelToCode[label] = code;
			codeToLabel[code] = label;
		});
		return {
			options: Object.keys(labelToCode).join("\n"),
			toCode: (label) => (labelToCode[label] !== undefined ? labelToCode[label] : label),
			toLabel: (code) => (codeToLabel[code] !== undefined ? codeToLabel[code] : logic.enum_display_label(code)),
		};
	}

	function color_options_config(options, currentValue, colorNames) {
		const list = Array.isArray(options) ? options : [];
		const labelToCode = {};
		const codeToLabel = {};
		const used = {};
		const add = (value, rawLabel) => {
			if (!value) return;
			let label = String(rawLabel || "").trim() || __("Màu chưa đặt tên");
			if (used[label] && used[label] !== value) {
				let n = 2;
				while (used[label + " (" + n + ")"]) n += 1;
				label = label + " (" + n + ")";
			}
			used[label] = value;
			labelToCode[label] = value;
			codeToLabel[value] = label;
		};
		list.forEach((opt) => {
			if (opt && opt.value) add(String(opt.value), opt.label);
		});
		const current = String(currentValue === undefined || currentValue === null ? "" : currentValue).trim();
		if (current && codeToLabel[current] === undefined) {
			const nm = (colorNames || {})[current];
			add(current, nm || __("Màu chưa đặt tên"));
		}
		return {
			options: Object.keys(labelToCode).join("\n"),
			toCode: (label) => (labelToCode[label] !== undefined ? labelToCode[label] : label),
			toLabel: (code) => (codeToLabel[code] !== undefined ? codeToLabel[code] : logic.color_display_label(code, colorNames || {})),
		};
	}

	function create_var_control(state, row, $cell, v, val, is_system) {
		// Ô Select hiển thị option đầu tiên khi chưa có giá trị ⇒ phải ghi đúng
		// giá trị đang thấy vào vars, tránh "thấy một đằng, gửi một nẻo".
		if (String(v && v.var_type || "") === "Select" && !_has_value(val)) {
			const opts = String(v.select_options || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
			if (opts.length) {
				val = opts[0];
				const vv = row_vars(row);
				if (!_has_value(vv[v.var_name])) {
					vv[v.var_name] = val;
					save_row_vars(row, vv);
					row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
				}
			}
		}
		let df = var_field_df(v, val);
		let selCfg = null;
		if (String(v.var_type || "") === "Select") {
			selCfg = select_display_config(v, val);
			df = Object.assign({}, df, { options: selCfg.options });
		}
		const linkDoctype = String(v.link_doctype || "");
		const isLinkVar = String(v.var_type || "") === "Link" && !!linkDoctype;
		if (isLinkVar) {
			df = Object.assign({}, df, {
				get_display: (raw) => link_display_lookup(state, linkDoctype, raw) || String(raw || ""),
			});
		}
		let ctrlRef = null;
		const ctrl = make_control($cell, df, () => {
			if (selCfg) {
				const raw = selCfg.toCode(ctrlRef.get_value());
				on_row_param_change(state, row, v.var_name, ctrlRef, is_system, raw);
			} else {
				on_row_param_change(state, row, v.var_name, ctrlRef, is_system);
			}
			if (isLinkVar) resolve_link_display(state, linkDoctype, ctrlRef.get_value(), ctrlRef);
		});
		ctrlRef = ctrl;
		if (selCfg) {
			ctrl.__al_select = selCfg;
			set_control(ctrl, selCfg.toLabel(val));
		} else if (_has_value(val)) {
			set_control(ctrl, val);
		}
		if (isLinkVar) {
			if (ctrl.$input) {
				ctrl.$input.attr("title", __("Chọn {0} — gõ để tìm; bấm nút mở bên phải ô để xem bản ghi.", [v.var_label || v.var_name]));
			}
			resolve_link_display(state, linkDoctype, ctrl.get_value ? ctrl.get_value() : val, ctrl);
		}
		if (df.description) {
			$cell.append(`<div class="al-pc-field-note">${esc(df.description)}</div>`);
		}
		return ctrl;
	}

	function var_field_df(v, value) {
		const type = String((v && v.var_type) || "Data");
		const label = logic.quick_param_label((v && (v.var_label || v.var_name)) || "");
		const defaultVal = value === undefined || value === null ? "" : value;
		const reqd = v && v.is_required ? 1 : 0;
		const base = {
			fieldname: "al_var_" + String(v.var_name).replace(/[^A-Za-z0-9_]/g, "_"),
			label: label,
			reqd: reqd,
			description: String((v && v.description) || ""),
		};
		if (type === "Float" || type === "Int" || type === "Currency" || type === "Percent") {
			return Object.assign({}, base, {
				fieldtype: type === "Int" ? "Int" : type,
				default: defaultVal,
			});
		}
		if (type === "Select") {
			let options = String(v.select_options || "");
			const valText = String(defaultVal === "" ? "" : defaultVal);
			if (valText && options.split("\n").indexOf(valText) < 0) {
				options = [valText, options].filter(Boolean).join("\n");
			}
			return Object.assign({}, base, {
				fieldtype: "Select",
				options: options,
				default: defaultVal,
			});
		}
		if (type === "Link" && v.link_doctype) {
			return Object.assign({}, base, {
				fieldtype: "Link",
				options: v.link_doctype,
				default: defaultVal,
			});
		}
		if (type === "Check") {
			return Object.assign({}, base, {
				fieldtype: "Check",
				default: (defaultVal === true || defaultVal === 1 || String(defaultVal) === "1") ? 1 : 0,
			});
		}
		return Object.assign({}, base, {
			fieldtype: "Data",
			default: defaultVal,
		});
	}

	// Bù các trường định danh còn trống của dòng từ metadata/cấu hình BOM.
	function fill_row_from_meta(row, meta, config) {
		if (!row) return;
		const mm = meta || {};
		const cfg = config || {};
		if (!row.item_code) row.item_code = cfg.item_code || mm.item_code || "";
		if (!row.product_code) row.product_code = row.item_code || "";
		if (!row.product_name) {
			row.product_name = cfg.item_name || mm.item_name
				|| cfg.bom_name || mm.bom_name || row.item_code || __("Sản phẩm");
		}
		if (!row.description) row.description = row.product_name;
		if (!row.uom) row.uom = cfg.uom || mm.uom || "";
		if (!row.item_image) row.item_image = cfg.item_image || mm.item_image || "";
		if (!row.bom_code) row.bom_code = cfg.bom_code || mm.bom_code || row.al_bom || "";
		if (!row.al_bom_name) row.al_bom_name = cfg.bom_name || mm.bom_name || "";
		if (!row.product_type) row.product_type = cfg.product_type_name || "";
		if (!row.brand) row.brand = cfg.brand || mm.brand || "";
		if (!row.profile_system) {
			row.profile_system = cfg.profile_system_name || cfg.profile_system_code
				|| mm.profile_system_name || mm.profile_system_code || "";
		}
		if (!row.accessory_set) {
			row.accessory_set = cfg.accessory_set_name || cfg.accessory_set_code
				|| mm.accessory_set_name || mm.accessory_set_code || "";
		}
		if (!row.accessory_brand) {
			row.accessory_brand = cfg.accessory_brand || mm.accessory_brand || "";
		}
		if (!row.glass_summary && Array.isArray(mm.glass_groups)) {
			row.glass_summary = mm.glass_groups
				.map((g) => (g && (g.effective_name || g.effective_code || g.default)) || "")
				.filter(Boolean).join(", ");
		}
	}

	// Bổ sung biến lựa chọn phụ kiện (từ bộ phụ kiện mặc định) vào danh sách
	// biến hiển thị của BOM nếu Bộ biến chưa khai — đúng tham số engine yêu cầu.
	function merge_config_into_meta(meta, config) {
		const base = Object.assign({}, meta || {});
		const vars = Array.isArray(base.variables) ? base.variables.slice() : [];
		const have = {};
		vars.forEach((v) => { if (v && v.var_name) have[String(v.var_name)] = 1; });
		const selection = Array.isArray(config && config.selection_variables) ? config.selection_variables : [];
		selection.forEach((sv) => {
			if (!sv || !sv.var_name) return;
			const name = String(sv.var_name);
			if (have[name]) return;
			have[name] = 1;
			vars.push({
				var_name: name,
				var_label: sv.var_label || name,
				var_type: sv.var_type || "Select",
				select_options: sv.select_options || "",
				default_value: sv.default_value || "",
				group_label: sv.group_label || __("Phụ kiện"),
				description: "",
				is_system: 0,
				is_required: sv.required ? 1 : 0,
				link_doctype: "",
			});
		});
		base.variables = vars;
		return base;
	}

	function apply_row_var_defaults(state, row, meta, config) {
		if (!row) return false;
		const variables = (meta && Array.isArray(meta.variables)) ? meta.variables : [];
		const before = JSON.stringify(row_vars(row));
		const vars = logic.vars_with_config_defaults(row_vars(row), meta, config);
		const after = JSON.stringify(vars);
		if (after !== before) save_row_vars(row, vars);
		if (after !== before || !row.params_text) {
			row.params_text = logic.params_text_from_vars(vars, variables, state.color_names || {});
		}
		return after !== before;
	}

	function mark_row_stale(state, row) {
		if (!row) return;
		if (row.calc_status === "priced" || row.result) row.stale = true;
		touch(state);
		render_detail_header(state);
		render_tiles(state);
		render_header(state);
		render_summary(state);
		render_totals_bar(state);
		render_detail_tabs(state);
		schedule_auto_recalc(state, row);
	}

	// Tự tính lại khi đủ tham số sau khi người dùng đổi biến/cấu hình (gộp
	// nhịp gõ, tính nền không bật popup). Thiếu biến bắt buộc thì chờ.
	function schedule_auto_recalc(state, row) {
		if (!row || !row.id || !row.al_bom) return;
		if (typeof setTimeout !== "function" || typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		state.auto_timers = state.auto_timers || {};
		if (state.auto_timers[row.id]) clearTimeout(state.auto_timers[row.id]);
		state.auto_timers[row.id] = setTimeout(() => {
			delete state.auto_timers[row.id];
			const current = row_by_id(state, row.id);
			if (!current || !current.al_bom || state.recalc_busy) return;
			const cached = state.meta_cache && state.meta_cache[meta_key_for(current)];
			if (!cached) return;
			const variables = cached.meta && Array.isArray(cached.meta.variables) ? cached.meta.variables : [];
			if (!logic.vars_ready(variables, row_vars(current))) return;
			if (current._auto_calc_key === meta_key_for(current)) return;
			recalc_row(state, current.id, { quiet: true, background: true });
		}, 450);
	}

	function on_row_param_change(state, row, name, ctrl, is_system, rawValue) {
		const vars = row_vars(row);
		const value = rawValue !== undefined ? rawValue : (ctrl && ctrl.get_value ? ctrl.get_value() : "");
		if (value === undefined || value === null || String(value).trim() === "") {
			delete vars[name];
		} else {
			vars[name] = value;
		}
		save_row_vars(row, vars);
		row.params_text = logic.params_text_from_vars(vars, (state.meta && state.meta.variables) || [], state.color_names || {});
		mark_row_stale(state, row);
	}

	function render_detail_body(state) {
		const $body = $(state.page.main).find('[data-role="detail_body"]');
		if (!$body.length) return;
		const row = active_row(state);
		if (!row || !state.meta) {
			$body.empty();
			return;
		}
		const meta = state.meta || {};
		const config = state.bomConfig || {};
		const vars = row_vars(row);
		const hadFocusId = (typeof document !== "undefined" && document.activeElement
			&& document.activeElement.id) || "";
		state.detail_controls = {};

		const panelsCollapsed = state.collapsed_panels || {};
		const toggleLabel = (key) => (panelsCollapsed[key] ? __("Mở rộng") : __("Thu gọn"));
		const toggleBtn = (key) => `<button type="button" class="al-pc-collapse-btn" data-detail-toggle="${esc(key)}" aria-expanded="${panelsCollapsed[key] ? "false" : "true"}">${esc(toggleLabel(key))}</button>`;
		$body.html(`
			<div class="al-pc-detail-grid">
				<section class="al-pc-panel ${panelsCollapsed.cfg ? "is-collapsed" : ""}" data-panel="cfg">
					<div class="al-pc-panel-head" tabindex="0" data-detail-toggle-head="cfg" aria-expanded="${panelsCollapsed.cfg ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<h4>${esc(__("Chọn BOM & cấu hình"))}</h4>
						<span class="al-pc-panel-actions">
							<button type="button" class="btn btn-xs btn-default" data-detail-action="show-bom-detail">${esc(__("Xem định nghĩa BOM"))}</button>
							<button type="button" class="btn btn-xs btn-default" data-detail-action="open-dialog">${esc(__("Đổi cấu hình đầy đủ…"))}</button>
							${toggleBtn("cfg")}
						</span>
					</div>
					<div class="al-pc-panel-body">
						<div class="al-pc-form-grid" data-role="cfg_fields"></div>
						<div class="al-pc-kv-grid" data-role="cfg_info"></div>
					</div>
				</section>
				<section class="al-pc-panel ${panelsCollapsed.input ? "is-collapsed" : ""}" data-panel="input">
					<div class="al-pc-panel-head" tabindex="0" data-detail-toggle-head="input" aria-expanded="${panelsCollapsed.input ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<h4>${esc(__("Tham số sản phẩm · Biến đầu vào"))}</h4>
						${toggleBtn("input")}
					</div>
					<div class="al-pc-panel-body">
						<div class="al-pc-form-grid" data-role="input_fields"></div>
						<div data-role="extra_vars"></div>
					</div>
				</section>
				<section class="al-pc-panel ${panelsCollapsed.system ? "is-collapsed" : ""}" data-panel="system">
					<div class="al-pc-panel-head" tabindex="0" data-detail-toggle-head="system" aria-expanded="${panelsCollapsed.system ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<h4>${esc(__("Biến hệ thống (tự động)"))}</h4>
						<span class="al-pc-panel-actions">
							<button type="button" class="btn btn-xs btn-default" data-detail-action="reset-system">${esc(__("Khôi phục mặc định"))}</button>
							${toggleBtn("system")}
						</span>
					</div>
					<div class="al-pc-panel-body">
						<div class="al-pc-card-sub">${esc(__("Giá trị lấy theo cấu hình BOM / hệ nhôm. Sửa được nếu cần — bấm «Tính lại» sau khi sửa."))}</div>
						<div class="al-pc-form-grid" data-role="system_fields"></div>
					</div>
				</section>
				<section class="al-pc-panel ${panelsCollapsed.glass ? "is-collapsed" : ""}" data-panel="glass">
					<div class="al-pc-panel-head" tabindex="0" data-detail-toggle-head="glass" aria-expanded="${panelsCollapsed.glass ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<h4>${esc(__("Kính theo vị trí"))}</h4>
						${toggleBtn("glass")}
					</div>
					<div class="al-pc-panel-body">
						<div class="al-pc-form-grid" data-role="glass_fields"></div>
					</div>
				</section>
				<section class="al-pc-panel ${panelsCollapsed.color ? "is-collapsed" : ""}" data-panel="color">
					<div class="al-pc-panel-head" tabindex="0" data-detail-toggle-head="color" aria-expanded="${panelsCollapsed.color ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<h4>${esc(__("Màu sắc theo nhóm"))}</h4>
						${toggleBtn("color")}
					</div>
					<div class="al-pc-panel-body">
						<div class="al-pc-form-grid" data-role="color_fields"></div>
					</div>
				</section>
				<section class="al-pc-panel al-pc-span-full ${panelsCollapsed.tables ? "is-collapsed" : ""}" data-panel="tables">
					<div class="al-pc-panel-head" tabindex="0" data-detail-toggle-head="tables" aria-expanded="${panelsCollapsed.tables ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<h4>${esc(__("Chi tiết vật tư & chi phí"))}</h4>
						<span class="al-pc-panel-actions">
							<span class="al-pc-card-sub">${esc(__("Số liệu theo 1 bộ sản phẩm — bảng Tổng hợp nhân theo số lượng."))}</span>
							${toggleBtn("tables")}
						</span>
					</div>
					<div class="al-pc-panel-body">
						<div class="al-pc-tabs" data-role="detail_tabs"></div>
					</div>
				</section>
			</div>`);

		// ── Cấu hình BOM ─────────────────────────────────────────────
		const $cfg = $body.find('[data-role="cfg_fields"]');
		const add_cfg_cell = (span) => $('<div class="al-pc-fg ' + (span || "") + '"></div>').appendTo($cfg);

		// Mã SP (Link Item lọc theo nhóm sản phẩm) — đổi mã thì đồng bộ lại
		// tên/ảnh/BOM/cấu hình liên quan, giữ nguyên các phần người dùng đã sửa.
		const $itemCell = add_cfg_cell();
		const itemCurrent = row.item_code || row.product_code || meta.item_code || config.item_code || "";
		const itemCtrl = make_control($itemCell, {
			fieldname: "row_item_code", fieldtype: "Link", options: "Item",
			label: __("Mã sản phẩm"), default: itemCurrent,
			get_query: () => ({ query: "alumglass.api.product_item_query" }),
			get_display: (val) => (val === itemCurrent ? (row.product_name || meta.item_name || val) : val),
		}, () => {
			const nextCode = itemCtrl.get_value() || "";
			if (!nextCode || nextCode === row.item_code) return;
			change_row_item(state, row, nextCode);
		});
		set_control(itemCtrl, itemCurrent);
		state.detail_controls.item_code = itemCtrl;

		// Mã KH + diễn giải (ô chữ thuần, cập nhật ngay lên thẻ sản phẩm).
		// Mã KH để trống ⇒ hiển thị/gửi bằng Mã SP (logic.effective_customer_code).
		const $custCode = add_cfg_cell();
		const custValue = String(row.customer_product_code || "");
		$custCode.append(`<label class="control-label">${esc(__("Mã sản phẩm khách hàng"))}</label>
			<input type="text" class="form-control" data-detail-field="customer_product_code" value="${esc(custValue || logic.effective_customer_code(row))}" placeholder="${esc(__("Mặc định = Mã SP"))}">`);
		$custCode.find("input").on("input", function () {
			const typed = $(this).val() || "";
			row.customer_product_code = typed === itemCurrent ? "" : typed;
			row.customer_product_code_auto = !row.customer_product_code;
			sync_tile_input(state, row.id, "customer_product_code", logic.effective_customer_code(row));
			touch(state);
			render_detail_header(state);
			render_summary(state);
			render_totals_bar(state);
		});

		const $desc = add_cfg_cell();
		$desc.append(`<label class="control-label">${esc(__("Diễn giải / mô tả sản phẩm"))}</label>
			<input type="text" class="form-control" data-detail-field="description" value="${esc(row.description || "")}" placeholder="${esc(__("Mô tả in trên báo giá"))}">`);
		$desc.find("input").on("input", function () {
			row.description = $(this).val() || "";
			touch(state);
			render_tiles(state);
			render_summary(state);
			render_detail_header(state);
		});

		const $qtyCell = add_cfg_cell();
		const qtyCtrl = make_control($qtyCell, {
			fieldname: "row_qty", fieldtype: "Float", precision: "0", label: __("Số lượng"),
			default: _num(row.qty) > 0 ? _num(row.qty) : 1,
		}, () => {
			const nextQty = _num(qtyCtrl.get_value());
			if (nextQty <= 0) {
				notify(__("Số lượng phải lớn hơn 0. Nhập lại số lượng rồi thử lại."), "orange");
				set_control(qtyCtrl, row.qty);
				return;
			}
			const oldQty = _num(row.qty) > 0 ? _num(row.qty) : 1;
			const unitWeight = _num(row.weight_kg) / oldQty;
			row.qty = nextQty;
			row.weight_kg = _round(unitWeight * nextQty, 2);
			if (row.calc_status === "priced") {
				row.amount = _round(_num(row.unit_price) * nextQty, 2);
			}
			touch(state);
			render_detail_header(state);
			render_tiles(state);
			render_summary(state);
			render_totals_bar(state);
			render_header(state);
			render_detail_tabs(state);
		});
		set_control(qtyCtrl, _num(row.qty) > 0 ? _num(row.qty) : 1);
		state.detail_controls.qty = qtyCtrl;

		// BOM
		const $bomCell = add_cfg_cell();
		const bomCtrl = make_control($bomCell, {
			fieldname: "row_al_bom", fieldtype: "Link", options: "AL BOM", label: __("BOM sản phẩm"),
			default: row.al_bom || "",
			get_display: (val) => (val === row.al_bom
				? (row.bom_code || row.al_bom_name || meta.bom_name || val) : val),
		}, () => {
			const nextBom = bomCtrl.get_value() || "";
			if (!nextBom || nextBom === row.al_bom) return;
			change_row_bom(state, row, nextBom);
		});
		set_control(bomCtrl, row.al_bom || "");
		state.detail_controls.bom = bomCtrl;

		// Phiên bản BOM
		const $verCell = add_cfg_cell();
		const currentVersion = row.al_bom_version || config.current_version || "";
		const verCtrl = make_control($verCell, {
			fieldname: "row_al_bom_version", fieldtype: "Link", options: "AL BOM Version",
			label: __("Phiên bản BOM"),
			get_query: () => ({ filters: { bom: row.al_bom || "" } }),
			default: currentVersion,
			get_display: (val) => (val === row.al_bom_version
				? (logic.row_version_label(row, config) || val) : val),
		}, () => {
			const nextVer = verCtrl.get_value() || "";
			if (nextVer === row.al_bom_version) return;
			row.al_bom_version = nextVer;
			mark_row_stale(state, row);
			reload_active_meta(state, row);
		});
		set_control(verCtrl, currentVersion);
		state.detail_controls.version = verCtrl;

		// Hãng nhôm
		const $brandCell = add_cfg_cell();
		const brandBase = meta.brand || config.brand || "";
		const brandCtrl = make_control($brandCell, {
			fieldname: "row_brand", fieldtype: "Link", options: "Brand", label: __("Hãng nhôm"),
			default: vars._brand || brandBase || "",
			get_display: (val) => (val === brandBase ? (meta.brand || config.brand || val) : val),
		}, () => {
			const val = brandCtrl.get_value() || "";
			const vv = row_vars(row);
			if (val && val !== brandBase) vv._brand = val; else delete vv._brand;
			save_row_vars(row, vv);
			row.brand = val || brandBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			mark_row_stale(state, row);
		});
		set_control(brandCtrl, vars._brand || brandBase || "");
		state.detail_controls.brand = brandCtrl;

		// Hệ nhôm
		const $profileCell = add_cfg_cell();
		const profileBase = config.profile_system || meta.profile_system_code || "";
		const profileCtrl = make_control($profileCell, {
			fieldname: "row_profile_system", fieldtype: "Link", options: "AL Profile System",
			label: __("Hệ nhôm"), default: vars._profile_system || profileBase || "",
			get_display: (val) => (val === profileBase
				? (config.profile_system_name || meta.profile_system_name || val) : val),
		}, () => {
			const val = profileCtrl.get_value() || "";
			const vv = row_vars(row);
			if (val && val !== profileBase) vv._profile_system = val; else delete vv._profile_system;
			save_row_vars(row, vv);
			row.profile_system = val || meta.profile_system_name || profileBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			mark_row_stale(state, row);
			reload_active_meta(state, row);
		});
		set_control(profileCtrl, vars._profile_system || profileBase || "");
		state.detail_controls.profile_system = profileCtrl;

		// Hãng phụ kiện — lọc danh sách bộ phụ kiện theo hãng (AL Accessory Set.brand).
		const $accBrandCell = add_cfg_cell();
		const accBrandBase = config.accessory_brand || meta.accessory_brand || row.accessory_brand || "";
		const accBrandCurrent = vars._accessory_brand || accBrandBase || "";
		const accBrandCtrl = make_control($accBrandCell, {
			fieldname: "row_accessory_brand", fieldtype: "Link", options: "Brand",
			label: __("Hãng phụ kiện"), default: accBrandCurrent,
			get_display: (val) => brand_display(state, val),
		}, () => {
			const val = accBrandCtrl.get_value() || "";
			const vv = row_vars(row);
			if (val && val !== accBrandBase) vv._accessory_brand = val; else delete vv._accessory_brand;
			save_row_vars(row, vv);
			row.accessory_brand = val || accBrandBase || "";
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			mark_row_stale(state, row);
			reload_active_meta(state, row);
		});
		set_control(accBrandCtrl, accBrandCurrent);
		if (accBrandCtrl.$input) {
			accBrandCtrl.$input.attr("title", __("Chọn hãng phụ kiện để lọc danh sách bộ phụ kiện phù hợp."));
		}
		state.detail_controls.accessory_brand = accBrandCtrl;

		// Bộ phụ kiện (danh sách lọc theo hãng phụ kiện đang chọn nếu có).
		const $accCell = add_cfg_cell();
		const accBase = config.accessory_set || meta.accessory_set_code || "";
		const accCtrl = make_control($accCell, {
			fieldname: "row_accessory_set", fieldtype: "Link", options: "AL Accessory Set",
			label: __("Bộ phụ kiện"), default: vars._accessory_set || accBase || "",
			get_query: () => ({
				query: "alumglass.api.pricing_center.accessory_set_query",
				filters: { brand: accessory_brand_value(state, row) },
			}),
			get_display: (val) => (val === accBase
				? (config.accessory_set_name || meta.accessory_set_name || val) : val),
		}, () => {
			const val = accCtrl.get_value() || "";
			const vv = row_vars(row);
			if (val && val !== accBase) vv._accessory_set = val; else delete vv._accessory_set;
			save_row_vars(row, vv);
			row.accessory_set = val || meta.accessory_set_name || accBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			mark_row_stale(state, row);
			reload_active_meta(state, row);
		});
		set_control(accCtrl, vars._accessory_set || accBase || "");
		if (accCtrl.$input) {
			accCtrl.$input.attr("title", __("Bộ phụ kiện dùng cho sản phẩm; danh sách lọc theo hãng phụ kiện."));
		}
		state.detail_controls.accessory_set = accCtrl;

		// Mẫu tính giá
		const $ctCell = add_cfg_cell();
		const ctBase = meta.cost_template || config.cost_template || "";
		const ctCtrl = make_control($ctCell, {
			fieldname: "row_cost_template", fieldtype: "Link", options: "AL Cost Template",
			label: __("Mẫu tính giá"), default: vars._cost_template || ctBase || "",
			get_display: (val) => (val === ctBase
				? (config.cost_template_name || meta.cost_template_name || val) : val),
		}, () => {
			const val = ctCtrl.get_value() || "";
			const vv = row_vars(row);
			if (val && val !== ctBase) vv._cost_template = val; else delete vv._cost_template;
			save_row_vars(row, vv);
			row.cost_template = val || meta.cost_template_name || ctBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			mark_row_stale(state, row);
		});
		set_control(ctCtrl, vars._cost_template || ctBase || "");
		state.detail_controls.cost_template = ctCtrl;

		// ĐVT
		const $uomCell = add_cfg_cell();
		const uomCtrl = make_control($uomCell, {
			fieldname: "row_uom", fieldtype: "Link", options: "UOM", label: __("Đơn vị tính"),
			default: row.uom || meta.uom || config.uom || "",
		}, () => {
			row.uom = uomCtrl.get_value() || "";
			touch(state);
		});
		set_control(uomCtrl, row.uom || meta.uom || config.uom || "");
		state.detail_controls.uom = uomCtrl;

		// Thông tin chỉ đọc
		const infoRows = [
			[__("BOM"), [meta.bom_code || config.bom_code || row.bom_code || "—", meta.bom_name || config.bom_name || ""].filter(Boolean).join(" · ")],
			[__("Loại sản phẩm"), config.product_type_name || row.product_type || "—"],
			[__("Bộ biến"), [meta.variable_set_code || config.variable_set_code || "", meta.variable_set_name || config.variable_set_name || ""].filter(Boolean).join(" · ") || "—"],
			[__("Mã sản phẩm"), row.item_code || meta.item_code || config.item_code || "—"],
		];
		$body.find('[data-role="cfg_info"]').html(infoRows.map((pair) => `
			<div class="al-pc-kv"><span>${esc(pair[0])}</span><b>${esc(pair[1])}</b></div>`).join(""));

		// ── Tham số đầu vào + phụ kiện ───────────────────────────────
		const allVars = Array.isArray(meta.variables) ? meta.variables : [];
		const varMeta = state.var_meta || {};
		const inputVars = [];
		const systemVars = [];
		const colorVars = [];
		allVars.forEach((v) => {
			if (!v || !v.var_name || is_hidden_var(v.var_name)) return;
			const zone = classify_var_zone(v, varMeta);
			if (zone === "system") systemVars.push(v);
			else if (zone === "color") colorVars.push(v);
			else inputVars.push(v);
		});

		const $inputFields = $body.find('[data-role="input_fields"]');
		if (!inputVars.length) {
			$inputFields.html(`<div class="al-pc-empty al-pc-span-full">${esc(__("BOM này chưa khai tham số đầu vào."))}</div>`);
		} else {
			const groupOrder = [];
			const grouped = {};
			inputVars.forEach((v) => {
				const label = String(v.group_label || (state.var_meta && state.var_meta[v.var_name] && state.var_meta[v.var_name].group_label) || __("Thông số sản phẩm")).trim();
				const key = label || __("Thông số sản phẩm");
				if (!grouped[key]) { grouped[key] = []; groupOrder.push(key); }
				grouped[key].push(v);
			});
			const groupCollapsed = state.collapsed_groups || {};
			groupOrder.forEach((groupLabel) => {
				const gkey = "input:" + groupLabel;
				const gOpen = !groupCollapsed[gkey];
				$inputFields.append(`<div class="al-pc-var-group-head al-pc-span-full" tabindex="0" data-group-toggle-head="${esc(gkey)}" aria-expanded="${gOpen ? "true" : "false"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng nhóm"))}">
					<button type="button" class="al-pc-group-toggle" data-group-toggle="${esc(gkey)}" aria-expanded="${gOpen ? "true" : "false"}">${esc(gOpen ? "▾" : "▸")}</button>
					<span class="al-pc-var-group-title">${esc(__(groupLabel))}</span>
				</div>`);
				const $groupGrid = $('<div class="al-pc-form-grid al-pc-span-full al-pc-group-body' + (gOpen ? "" : " is-collapsed") + '"></div>').appendTo($inputFields);
				grouped[groupLabel].forEach((v) => {
					const $cell = $('<div class="al-pc-fg"></div>').appendTo($groupGrid);
					const val = _has_value(vars[v.var_name]) ? vars[v.var_name] : v.default_value;
					const ctrl = create_var_control(state, row, $cell, v, val, false);
					state.detail_controls["var:" + v.var_name] = ctrl;
				});
			});
		}

		// ── Biến hệ thống ────────────────────────────────────────────
		const $sysFields = $body.find('[data-role="system_fields"]');
		if (!systemVars.length) {
			$sysFields.html(`<div class="al-pc-empty al-pc-span-full">${esc(__("BOM này không dùng biến hệ thống."))}</div>`);
		} else {
			systemVars.forEach((v) => {
				const $cell = $('<div class="al-pc-fg"></div>').appendTo($sysFields);
				const val = vars[v.var_name] !== undefined ? vars[v.var_name] : v.default_value;
				const ctrl = create_var_control(state, row, $cell, v, val, true);
				state.detail_controls["sys:" + v.var_name] = ctrl;
			});
		}
		state.detail_system_vars = systemVars;

		// ── Kính theo vị trí ─────────────────────────────────────────
		const $glassFields = $body.find('[data-role="glass_fields"]');
		const glassGroups = Array.isArray(meta.glass_groups) ? meta.glass_groups : [];
		if (!glassGroups.length) {
			$glassFields.html(`<div class="al-pc-empty al-pc-span-full">${esc(__("BOM này chưa khai kính theo vị trí."))}</div>`);
		} else {
			const glassMap = (vars.glass_master_map && typeof vars.glass_master_map === "object")
				? vars.glass_master_map : {};
			glassGroups.forEach((g, idx) => {
				if (!g || !g.rep) return;
				const rep = g.rep;
				const isRepGlass = !!g.is_representative_glass;
				const options = Array.isArray(g.glass_options) ? g.glass_options : [];
				const labelByCode = {};
				options.forEach((opt) => {
					if (opt && opt.value) labelByCode[String(opt.value)] = String(opt.label || opt.value);
				});
				const labelFor = (val) => labelByCode[String(val || "")]
					|| (val && g.effective_code === val && g.effective_name ? g.effective_name : "")
					|| String(val || "");
				const current = glassMap[rep] || g.saved
					|| (isRepGlass ? (g.default || g.effective_code || "") : (g.effective_code || g.default || ""));
				const $cell = $('<div class="al-pc-fg"></div>').appendTo($glassFields);
				const noteId = "al-pc-glass-note-" + idx;
				const fieldname = "al_glass_" + String(rep).replace(/[^A-Za-z0-9_]/g, "_");
				const glassDf = {
					fieldname: fieldname,
					fieldtype: "Link",
					options: isRepGlass ? "Item" : "AL Glass Master",
					label: __(g.label || g.section_label || (isRepGlass ? "Kính đại diện" : "Kính")),
					default: current,
					description: isRepGlass
						? __("Chọn kính đại diện cho vị trí này — giá tra theo mã kính thực tế đã chọn.")
						: __("Chọn mã kính cho vị trí này — giá tra theo mã kính đã chọn."),
					get_display: (val) => labelFor(val),
				};
				if (isRepGlass) {
					glassDf.get_query = () => ({
						query: "alumglass.al_bom_engine.doctype.al_bom_item.al_bom_item.glass_representative_item_query",
					});
				}
				const ctrl = make_control($cell, glassDf, () => {
					const val = ctrl.get_value() || "";
					const vv = row_vars(row);
					const map = (vv.glass_master_map && typeof vv.glass_master_map === "object")
						? Object.assign({}, vv.glass_master_map) : {};
					if (val) map[rep] = val; else delete map[rep];
					if (Object.keys(map).length) vv.glass_master_map = map;
					else delete vv.glass_master_map;
					save_row_vars(row, vv);
					row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
					const $note = $("#" + noteId);
					if (!val) {
						apply_glass_note($note, glass_group_note_info(g, ""));
					} else {
						apply_glass_note($note, { text: __("Đang tra giá kính…"), warning: false });
						fetch_glass_price(state, row, val, $note, g);
					}
					mark_row_stale(state, row);
				});
				set_control(ctrl, current || "");
				if (ctrl.$input) {
					ctrl.$input.attr("title", __("Chọn kính theo vị trí; bấm để chọn từ danh mục kính."));
				}
				const noteInfo = glass_group_note_info(g, current);
				$cell.append(`<div class="al-pc-field-note${noteInfo.warning ? " is-warning" : ""}" id="${esc(noteId)}" role="status">${esc(noteInfo.text)}</div>`);
				state.detail_controls["glass:" + rep] = ctrl;
			});
		}

		// ── Màu sắc theo nhóm ────────────────────────────────────────
		const $colorFields = $body.find('[data-role="color_fields"]');
		const colorGroups = Array.isArray(meta.color_groups) ? meta.color_groups : [];
		if (!colorGroups.length && !colorVars.length) {
			$colorFields.html(`<div class="al-pc-empty al-pc-span-full">${esc(__("BOM này chưa khai màu theo vị trí."))}</div>`);
		} else {
			const colorMap = (vars.color_master_map && typeof vars.color_master_map === "object")
				? vars.color_master_map : {};
			colorGroups.forEach((g) => {
				if (!g || !g.rep) return;
				const rep = g.rep;
				const current = colorMap[rep] || g.saved || g.default || g.effective_code || "";
				const $cell = $('<div class="al-pc-fg"></div>').appendTo($colorFields);
				const prefix = g.category_label ? g.category_label + " · " : "";
				const noteId = "al-pc-color-note-" + String(rep).replace(/[^A-Za-z0-9_]/g, "_");
				const colorOptsCfg = (state.color_options || []).length
					? color_options_config(state.color_options, current, state.color_names || {}) : null;
				let ctrl = null;
				const onColorChange = (rawVal) => {
					const val = rawVal || "";
					const vv = row_vars(row);
					const map = (vv.color_master_map && typeof vv.color_master_map === "object")
						? Object.assign({}, vv.color_master_map) : {};
					if (val) map[rep] = val; else delete map[rep];
					if (Object.keys(map).length) vv.color_master_map = map;
					else delete vv.color_master_map;
					save_row_vars(row, vv);
					row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
					const $note = $("#" + noteId);
					$note.attr("data-color-code", val || "").text(val
						? __("Màu: {0}", [logic.color_display_label(val, state.color_names || {})])
						: __("Chưa chọn màu"));
					mark_row_stale(state, row);
					ensure_color_names(state);
				};
				if (colorOptsCfg) {
					ctrl = make_control($cell, {
						fieldname: "al_color_" + String(rep).replace(/[^A-Za-z0-9_]/g, "_"),
						fieldtype: "Select", options: colorOptsCfg.options,
						label: prefix + __(g.label || rep),
						default: colorOptsCfg.toLabel(current),
					}, () => {
						onColorChange(colorOptsCfg.toCode(ctrl.get_value()));
					});
					ctrl.__al_select = colorOptsCfg;
					set_control(ctrl, colorOptsCfg.toLabel(current));
				} else {
					ctrl = make_control($cell, {
						fieldname: "al_color_" + String(rep).replace(/[^A-Za-z0-9_]/g, "_"),
						fieldtype: "Link", options: "AL Color Standard",
						label: prefix + __(g.label || rep),
						get_query: () => ({ filters: { is_representative: 1 } }),
						default: current,
					}, () => {
						onColorChange(ctrl.get_value() || "");
					});
					set_control(ctrl, current || "");
				}
				$cell.append(`<div class="al-pc-field-note" id="${esc(noteId)}" data-color-note="1" data-color-code="${esc(current || "")}">${esc(current ? __("Màu: {0}", [logic.color_display_label(current, state.color_names || {})]) : __("Chưa chọn màu"))}</div>`);
				state.detail_controls["color:" + rep] = ctrl;
			});
			colorVars.forEach((v) => {
				const $cell = $('<div class="al-pc-fg"></div>').appendTo($colorFields);
				const val = _has_value(vars[v.var_name]) ? vars[v.var_name] : v.default_value;
				const ctrl = create_var_control(state, row, $cell, v, val, false);
				state.detail_controls["var:" + v.var_name] = ctrl;
			});
		}

		// ── Biến mở rộng ─────────────────────────────────────────────
		render_extra_vars(state, row, vars);
		ensure_color_names(state);

		// ── Bảng tab vật tư / chi phí ────────────────────────────────
		render_detail_tabs(state);

		// Giữ tiêu điểm nếu người dùng đang gõ dở (chỉ khi trùng fieldname).
		if (hadFocusId && typeof document !== "undefined" && document.getElementById) {
			const el = document.getElementById(hadFocusId);
			if (el && typeof el.focus === "function") {
				try { el.focus(); } catch (e) { /* bỏ qua */ }
			}
		}
		render_detail_header(state);
	}

	function glass_group_note_info(group, code) {
		const rawCode = String(code || "").trim();
		if (!rawCode) {
			return {
				text: __("Chưa chọn kính cho vị trí này — bấm «Tính lại» để dùng mặc định của BOM."),
				warning: false,
			};
		}
		const g = group || {};
		const name = logic.glass_display_name(g, rawCode) || __("kính đã chọn");
		const is_current = (g.effective_code && g.effective_code === rawCode)
			|| (!g.effective_code && g.default && g.default === rawCode);
		if (is_current) {
			if (!g.has_price && g.price_approx) {
				return {
					text: __("Đang dùng: {0} · giá kính sẽ tra khi tính toán.", [name]),
					warning: false,
				};
			}
			if (g.has_price) {
				return {
					text: __("Đang dùng: {0} · giá {1}", [name, logic.format_money(g.price)]),
					warning: false,
				};
			}
			return {
				text: "⚠ " + logic.glass_missing_price_message(name, g.price_list || ""),
				warning: true,
			};
		}
		return {
			text: __("Đã chọn: {0} — bấm «Tính lại» để cập nhật giá.", [name]),
			warning: false,
		};
	}

	function glass_group_note(group, code) {
		return glass_group_note_info(group, code).text;
	}

	function apply_glass_note($note, info) {
		if (!$note || !$note.length) return;
		const text = info && info.text ? String(info.text) : "";
		$note.removeClass("is-error is-warning")
			.toggleClass("is-warning", !!(info && info.warning))
			.text(text);
	}

	function fetch_glass_price(state, row, glassCode, $note, group) {
		if (!glassCode || typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		const params = {
			al_bom: row.al_bom,
			al_bom_version: row.al_bom_version || "",
			al_bom_vars: row.al_bom_vars || "{}",
			item_code: row.item_code || "",
			item_name: row.product_name || "",
			parent: "new-pricing-center",
			parenttype: "Quotation",
		};
		frappe.call({
			method: "alumglass.api.get_glass_master_price",
			args: {
				quotation_item_name: "",
				glass_code: glassCode,
				params: JSON.stringify(params),
			},
			callback: (r) => {
				if (!document.body.contains($note[0])) return;
				const d = (r && r.message) || {};
				const name = String(d.name || "").trim()
					|| logic.glass_display_name(group, glassCode)
					|| __("kính đã chọn");
				if (d.success && d.has_price) {
					apply_glass_note($note, {
						text: __("Đang dùng: {0} · giá {1}", [name, logic.format_money(d.price)]),
						warning: false,
					});
				} else if (d.success) {
					const priceList = d.price_list || (group && group.price_list) || "";
					apply_glass_note($note, {
						text: "⚠ " + logic.glass_missing_price_message(name, priceList),
						warning: true,
					});
				} else {
					apply_glass_note($note, {
						text: __("⚠ Chưa tra được kính «{0}». Chọn lại kính cho vị trí này rồi thử lại.", [name]),
						warning: true,
					});
				}
			},
			error: () => {
				if (!document.body.contains($note[0])) return;
				apply_glass_note($note, {
					text: __("⚠ Chưa tra được giá kính do mất kết nối — kiểm tra mạng rồi bấm «Tính lại»."),
					warning: true,
				});
			},
		});
	}

	function render_extra_vars(state, row, vars) {
		const $box = $(state.page.main).find('[data-role="extra_vars"]');
		if (!$box.length) return;
		const extra = (vars.extra_vars && typeof vars.extra_vars === "object" && !Array.isArray(vars.extra_vars))
			? vars.extra_vars : {};
		const keys = Object.keys(extra);
		const rows = keys.map((key) => `
			<div class="al-pc-extra-row" data-extra-key="${esc(key)}">
				<span class="al-pc-extra-name">${esc(key)}</span>
				<input type="text" class="form-control input-sm" data-extra-value="${esc(key)}" value="${esc(extra[key] === undefined || extra[key] === null ? "" : extra[key])}">
				<button type="button" class="btn btn-xs btn-default" data-extra-delete="${esc(key)}">${esc(__("Xoá"))}</button>
			</div>`).join("");
		$box.html(`
			<div class="al-pc-extra-head">
				<h5>${esc(__("Biến mở rộng"))}</h5>
				<button type="button" class="btn btn-xs btn-default" data-detail-action="add-extra-var">${esc(__("+ Thêm biến"))}</button>
			</div>
			${rows ? `<div class="al-pc-extra-list">${rows}</div>` : `<div class="al-pc-card-sub">${esc(__("Chưa có biến mở rộng. Chỉ thêm khi sản phẩm cần tham số phát sinh ngoài BOM."))}</div>`}`);
		$box.find("[data-extra-value]").on("change", function () {
			const key = $(this).attr("data-extra-value");
			const val = $(this).val();
			const vv = row_vars(row);
			const em = (vv.extra_vars && typeof vv.extra_vars === "object") ? Object.assign({}, vv.extra_vars) : {};
			em[key] = val;
			vv.extra_vars = em;
			save_row_vars(row, vv);
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			mark_row_stale(state, row);
		});
		$box.find("[data-extra-delete]").on("click", function () {
			const key = $(this).attr("data-extra-delete");
			const vv = row_vars(row);
			const em = (vv.extra_vars && typeof vv.extra_vars === "object") ? Object.assign({}, vv.extra_vars) : {};
			delete em[key];
			vv.extra_vars = em;
			save_row_vars(row, vv);
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			render_extra_vars(state, row, vv);
			mark_row_stale(state, row);
		});
	}

	function change_row_bom(state, row, nextBom) {
		row.al_bom = nextBom;
		row.bom_code = nextBom;
		row.al_bom_version = "";
		row.calc_status = "unpriced";
		row.note = "";
		row.stale = false;
		row.result = null;
		row.al_bom_result = "";
		row.unit_price = 0;
		row.price_before_vat = 0;
		row.amount = 0;
		row.weight_kg = 0;
		row.item_code = "";
		row.product_code = "";
		row.uom = "";
		row.vars = {};
		row.al_bom_vars = "{}";
		row.item_image = "";
		row.glass_summary = "";
		row.product_name = "";
		row.description = "";
		row.al_bom_name = "";
		row.bom_code = "";
		row.product_type = "";
		row.brand = "";
		row.profile_system = "";
		row.accessory_set = "";
		row.cost_template = "";
		row.customer_product_code = "";
		row.customer_product_code_auto = true;
		touch(state);
		render_header(state);
		render_tiles(state);
		render_summary(state);
		render_totals_bar(state);
		render_detail(state);
	}

	function reload_active_meta(state, row) {
		if (!row) return;
		state.meta_loading_key = "";
		render_detail(state);
	}

	function bucket_meta_for(state, code) {
		const clean = String(code || "").trim();
		if (!clean) return null;
		const list = (state && Array.isArray(state.bucket_meta)) ? state.bucket_meta : [];
		for (let i = 0; i < list.length; i += 1) {
			const item = list[i] || {};
			const itemCode = String(item.code || "").trim();
			const itemName = String(item.name || "").trim();
			if (itemCode === clean || itemName === clean) return item;
		}
		return null;
	}

	function bucket_label_for(state, code) {
		const clean = String(code || "").trim();
		if (!clean) return __("Nhóm khác");
		const meta = bucket_meta_for(state, clean);
		if (meta && (meta.label || meta.name)) return String(meta.label || meta.name);
		const labels = (state && state.bucket_labels) || {};
		const label = labels[clean] || labels[clean.toUpperCase()] || "";
		if (label) return String(label);
		// Dự phòng cuối khi chưa nạp được danh sách nhóm từ máy chủ.
		const known = KNOWN_BUCKET_LABELS[clean] || KNOWN_BUCKET_LABELS[clean.toUpperCase()];
		if (known) return __(known);
		return __("Nhóm khác");
	}

	function cost_label_for(state, code, fallback) {
		const clean = String(code || "").trim();
		if (fallback) return String(fallback);
		const labels = (state && state.cost_labels) || {};
		if (labels[clean]) return String(labels[clean]);
		const bl = (state && state.bucket_labels) || {};
		if (bl[clean]) return String(bl[clean]);
		const meta = bucket_meta_for(state, clean);
		if (meta && (meta.label || meta.name)) return String(meta.label || meta.name);
		const known = KNOWN_COST_LABELS[clean];
		if (known) return __(known);
		return logic.enum_display_label(clean) || clean;
	}

	function is_aluminum_bucket(state, code) {
		const clean = String(code || "").trim();
		if (!clean) return false;
		const meta = bucket_meta_for(state, clean);
		if (meta) {
			const hay = [meta.label, meta.name, meta.role, meta.report_group, meta.source_type]
				.join(" ").toLowerCase();
			if (hay.indexOf("nhôm") >= 0 || hay.indexOf("nhom") >= 0
				|| hay.indexOf("alumin") >= 0 || hay.indexOf("profile") >= 0) {
				return true;
			}
			// Có metadata nhóm từ máy chủ ⇒ tin metadata, ⛔ đoán theo mã.
			return false;
		}
		const label = bucket_label_for(state, clean).toLowerCase();
		if (label.indexOf("nhôm") >= 0 || label.indexOf("nhom") >= 0) return true;
		return /(^|_)NHOM(_|$)|ALUMIN/.test(clean.toUpperCase());
	}

	function install_position_text(row, line, variables) {
		const direct = String((line && line.install_position) || "").trim();
		if (direct && direct !== "—") return direct;
		const vars = row_vars(row);
		const list = Array.isArray(variables) ? variables : [];
		const pick_var = (nameRe, labelRe) => {
			for (let i = 0; i < list.length; i += 1) {
				const v = list[i] || {};
				const name = String(v.var_name || "").trim();
				if (!name || !_has_value(vars[name])) continue;
				const label = String(v.var_label || "").trim();
				const nameHit = nameRe.test(name);
				const labelHit = labelRe.test(label);
				if (!nameHit && !labelHit) continue;
				return String(vars[name]);
			}
			return "";
		};
		let condition = pick_var(/install.*(condition|position)/i, /vị trí lắp|vi tri lap/i);
		if (!condition) {
			const names = Object.keys(vars);
			for (let i = 0; i < names.length; i += 1) {
				if (/install.*(condition|position)/i.test(names[i]) && _has_value(vars[names[i]])) {
					condition = String(vars[names[i]]);
					break;
				}
			}
		}
		const heightRaw = pick_var(/install.*height/i, /chiều cao lắp|chieu cao lap/i);
		let height = "";
		const n = _num(heightRaw);
		if (n > 0) {
			height = Math.abs(n - Math.round(n)) < 1e-9
				? String(Math.round(n)) : String(n).replace(".", ",");
		}
		if (condition && height) return __("{0} · cao {1}m", [condition, height]);
		if (height) return __("Tiêu chuẩn · cao {0}m", [height]);
		if (condition) return condition;
		return "—";
	}

	function line_qty_display(line) {
		if (!line) return 0;
		if (line.total_qty !== undefined && line.total_qty !== null && String(line.total_qty).trim() !== "") {
			return _num(line.total_qty);
		}
		return _num(line.qty);
	}

	function render_detail_tabs(state) {
		const $box = $(state.page.main).find('[data-role="detail_tabs"]');
		if (!$box.length) return;
		const row = active_row(state);
		if (!row) { $box.empty(); return; }
		ensure_color_names(state);
		const result = row.result && typeof row.result === "object" ? row.result : null;
		const config = state.bomConfig || {};
		const tab = state.detail_tab || "lines";
		const tabs = [
			{ key: "lines", label: __("Chi tiết vật tư") },
			{ key: "cost", label: __("Cấu trúc chi phí") },
			{ key: "analysis", label: __("Phân tích chi phí") },
		];
		let panel = "";
		if (tab === "lines") panel = detail_lines_panel(state, row, result);
		else if (tab === "cost") panel = detail_cost_panel(state, row, result, config);
		else panel = detail_analysis_panel(state, row, result, config);
		$box.html(`
			<div class="al-pc-tabbar">
				${tabs.map((t) => `<button type="button" class="al-pc-tab ${t.key === tab ? "is-active" : ""}" data-detail-tab="${esc(t.key)}">${esc(t.label)}</button>`).join("")}
			</div>
			<div class="al-pc-tab-panel">${panel}</div>`);
		if (tab === "lines") mount_line_color_controls(state, row, result);
	}

	function line_color_code(state, rowVars, line) {
		let colorCode = String((line && line.color) || "").trim();
		if (!colorCode && is_aluminum_bucket(state, line && line.cost_bucket)) {
			colorCode = String((rowVars && rowVars.aluminum_color) || "").trim();
		}
		return colorCode;
	}

	function detail_lines_panel(state, row, result) {
		const lines = (result && Array.isArray(result.lines)) ? result.lines : [];
		if (!result || !lines.length) {
			return `<div class="al-pc-empty">${esc(__("Chưa có kết quả tính giá cho sản phẩm này. Nhập tham số rồi bấm «Tính lại» (hoặc mở «Chọn tham số & tính giá»)."))}</div>`;
		}
		const rowVars = row_vars(row);
		const rowQty = _num(row.qty) > 0 ? _num(row.qty) : 1;
		const colorNames = state.color_names || {};
		const aluminumThickness = rowVars.aluminum_thickness;
		const collapsed = state.collapsed_groups || {};
		const groups = [];
		const groupIndex = {};
		lines.forEach((line, idx) => {
			if (!line || typeof line !== "object") return;
			const bcode = String(line.cost_bucket || "");
			const gkey = bcode || "__other__";
			if (!(gkey in groupIndex)) {
				groupIndex[gkey] = groups.length;
				groups.push({ key: gkey, code: bcode, label: bucket_label_for(state, bcode), rows: [] });
			}
			groups[groupIndex[gkey]].rows.push({ line: line, idx: idx });
		});
		const body = groups.map((grp) => {
			const toggledKey = "lines:" + grp.key;
			const isCollapsed = !!collapsed[toggledKey];
			const rowsHtml = grp.rows.map(({ line, idx }) => {
				const isAlu = is_aluminum_bucket(state, line.cost_bucket);
				const isGlass = /(^|_)KINH($|_)/.test(String(line.cost_bucket || "").toUpperCase())
					|| line.is_glass_row || !!line.glass_master;
				const m = logic.line_metrics(line, rowQty, {
					bucket: line.cost_bucket,
					is_aluminum: isAlu,
					is_glass: isGlass,
					aluminum_thickness: aluminumThickness,
				});
				const name = line.item_name || line.line_label || line.line_name || __("Vật tư");
				const code = line.item_code || "—";
				const colorCode = line_color_code(state, rowVars, line);
				const installVal = String(line.install_position || "").trim();
				const slVal = line.qty !== undefined && line.qty !== null ? String(line.qty) : String(m.sl);
				const supVal = String(line.supplier_location || "").trim();
				const totalLenText = (m.total_length !== null && m.total_length !== undefined && _num(m.total_length) > 0)
					? esc(logic.format_number(m.total_length, 3)) : "—";
				const klText = (m.kl !== null && m.kl !== undefined && _num(m.kl) > 0)
					? esc(logic.format_number(m.kl, 2)) : "—";
				const dim = (val) => (val !== null && val !== undefined
					? esc(logic.format_number(val, 3)) : "—");
				return `<tr class="al-pc-lines-group-row" data-line-idx="${idx}">
					<td>${idx + 1}</td>
					<td class="left">${esc(grp.label)}</td>
					<td class="left">${esc(code)}</td>
					<td class="left">${esc(name)}</td>
					<td class="num">${dim(m.display_width)}</td>
					<td class="num">${dim(m.display_height)}</td>
					<td class="num">${dim(m.display_thickness)}</td>
					<td class="num"><input type="number" step="any" min="0" class="form-control input-sm al-pc-line-input num" data-line-edit="qty" data-line-idx="${idx}" value="${esc(slVal)}" aria-label="${esc(__("Số lượng"))}"></td>
					<td class="num">${esc(logic.format_number(m.total_sl, 3))}</td>
					<td class="num">${totalLenText}</td>
					<td class="num">${m.weight_per_unit !== null ? esc(logic.format_number(m.weight_per_unit, 3)) : "—"}</td>
					<td class="num"><b>${klText}</b></td>
					<td>${esc(m.unit || line.unit || "—")}</td>
					<td class="left" data-line-color-cell="${idx}" data-color-code="${esc(colorCode)}" title="${esc(colorCode ? logic.color_display_while_loading(colorCode, colorNames, state.color_pending || {}) : "")}"></td>
					<td><select class="form-control input-sm al-pc-line-input" data-line-edit="supplier_location" data-line-idx="${idx}" aria-label="${esc(__("Nơi cấp"))}">
						${logic.supplier_location_values(supVal).map((v) => {
							const label = v === "CT" ? __("Công ty") : (v === "NM" ? __("Nhà máy") : (v || "—"));
							return `<option value="${esc(v)}"${supVal === v ? " selected" : ""}>${esc(label)}</option>`;
						}).join("")}
					</select></td>
					<td><input type="text" class="form-control input-sm al-pc-line-input" data-line-edit="install_position" data-line-idx="${idx}" value="${esc(installVal)}" placeholder="${esc(__("Vị trí lắp đặt"))}"></td>
					<td><input type="text" class="form-control input-sm al-pc-line-input" data-line-edit="cut_angle" data-line-idx="${idx}" value="${esc(line.cut_angle || "")}" placeholder="${esc(__("Góc cắt"))}"></td>
					<td><input type="text" class="form-control input-sm al-pc-line-input" data-line-edit="note" data-line-idx="${idx}" value="${esc(line.note || "")}" placeholder="${esc(__("Ghi chú"))}"></td>
					<td class="num">${line.unit_price !== undefined && line.unit_price !== null ? esc(logic.format_money(line.unit_price)) : "—"}</td>
					<td class="num"><b>${esc(logic.format_money(m.amount))}</b></td>
				</tr>`;
			}).join("");
			return `<tbody class="al-pc-lines-group ${isCollapsed ? "is-collapsed" : ""}" data-lines-group="${esc(grp.key)}">
				<tr class="al-pc-lines-group-head" tabindex="0" data-lines-group-toggle-head="${esc(grp.key)}" aria-expanded="${isCollapsed ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng nhóm vật tư"))}">
					<td colspan="20">
						<button type="button" class="al-pc-group-toggle" data-lines-group-toggle="${esc(grp.key)}" aria-expanded="${isCollapsed ? "false" : "true"}">${esc(isCollapsed ? "▸" : "▾")}</button>
						<b>${esc(grp.label)}</b>
						<span class="al-pc-small-muted">${esc(__("{0} dòng vật tư", [grp.rows.length]))}</span>
					</td>
				</tr>
				${rowsHtml}
			</tbody>`;
		}).join("");
		return `
			<div class="al-pc-table-wrap">
				<table class="al-pc-table al-pc-table-compact al-pc-lines-table">
					<thead><tr>
						<th>${esc(__("STT"))}</th><th class="left">${esc(__("Nhóm"))}</th><th class="left">${esc(__("Mã vật tư"))}</th>
						<th class="left">${esc(__("Tên vật tư"))}</th>
						<th class="num">${esc(__("Rộng (mm)"))}</th><th class="num">${esc(__("Cao (mm)"))}</th><th class="num">${esc(__("Dày (mm)"))}</th>
						<th class="num">${esc(__("SL"))}</th><th class="num">${esc(__("Tổng SL"))}</th>
						<th class="num" title="${esc(__("Nhôm/vật tư dạng dài: mm; kính/tấm 2D: diện tích m²"))}">${esc(__("Tổng Dài"))}<span class="al-pc-col-unit">${esc(__("nhôm: mm · kính/tấm 2D: m²"))}</span></th>
						<th class="num">${esc(__("Trọng lượng"))}</th>
						<th class="num" title="${esc(__("Nhôm/vật tư dạng dài: kg; kính: diện tích m². Không kèm đơn vị trong ô."))}">${esc(__("KL"))}<span class="al-pc-col-unit">${esc(__("nhôm: kg · kính: m² diện tích"))}</span></th><th>${esc(__("ĐVT"))}</th>
						<th>${esc(__("Màu sắc"))}</th><th>${esc(__("Nơi cấp"))}</th><th>${esc(__("Vị trí lắp đặt"))}</th>
						<th>${esc(__("Góc cắt"))}</th><th>${esc(__("Ghi chú"))}</th>
						<th class="num">${esc(__("Đơn giá"))}</th><th class="num">${esc(__("Thành tiền"))}</th>
					</tr></thead>
					${body}
				</table>
			</div>
			<div class="al-pc-small-muted">${esc(__("SL là số lượng theo cấu hình BOM cho 1 bộ; Tổng SL = SL × số lượng báo giá. Tổng Dài: nhôm/vật tư dạng dài = Rộng × Tổng SL (mm); kính/tấm 2D = diện tích (m²). KL: nhôm/vật tư dạng dài là khối lượng (kg); KL kính = diện tích (m²). Ô Tổng Dài và KL không kèm đơn vị; giá trị 0 hoặc trống hiển thị «—». Sửa được SL, màu sắc, nơi cấp, vị trí lắp đặt, góc cắt, ghi chú — các cột kích thước, KL, đơn giá, thành tiền tính từ BOM nên khóa."))}</div>`;
	}

	// Gắn ô chọn màu dạng Link (hiện tên màu đọc được, mã nằm trong dữ liệu)
	// cho từng dòng vật tư sau khi bảng đã render.
	function mount_line_color_controls(state, row, result) {
		const $box = $(state.page.main).find('[data-role="detail_tabs"]');
		const lines = (result && Array.isArray(result.lines)) ? result.lines : [];
		if (!$box.length || typeof frappe === "undefined" || !frappe.ui || !frappe.ui.form
			|| typeof frappe.ui.form.make_control !== "function") return;
		const rowVars = row_vars(row);
		lines.forEach((line, idx) => {
			if (!line || typeof line !== "object") return;
			const $cell = $box.find('[data-line-color-cell="' + idx + '"]');
			if (!$cell.length) return;
			const colorCode = line_color_code(state, rowVars, line);
			let ctrlRef = null;
			const ctrl = make_control($cell, {
				fieldname: "line_color_" + idx,
				fieldtype: "Link",
				options: "AL Color Standard",
				default: colorCode,
				get_query: () => ({ filters: { is_representative: 1 } }),
				get_display: (val) => logic.color_display_while_loading(val, state.color_names || {}, state.color_pending || {}),
			}, () => {
				const val = ctrlRef.get_value() || "";
				ensure_color_names(state);
				on_line_edit(state, "color", idx, val);
			});
			ctrlRef = ctrl;
			set_control(ctrl, colorCode);
			if (ctrl.$input) {
				ctrl.$input.attr("title", colorCode
					? logic.color_display_while_loading(colorCode, state.color_names || {}, state.color_pending || {})
					: __("Chọn màu sắc cho dòng vật tư"));
			}
		});
	}

	function detail_cost_panel(state, row, result, config) {
		const ctValues = (result && result.cost_template && typeof result.cost_template === "object")
			? result.cost_template : {};
		const items = Array.isArray(config.cost_template_items) ? config.cost_template_items : [];
		const rows = [];
		const seen = {};
		const label_for = (code, fallback) => cost_label_for(state, code, fallback);
		items.forEach((item) => {
			if (!item || !item.line_code) return;
			const code = String(item.line_code);
			if (seen[code]) return;
			seen[code] = true;
			rows.push({
				code: code,
				label: label_for(code, item.line_label),
				formula: item.calc_formula || "",
				value: result ? ctValues[code] : undefined,
				bold: !!(item.is_subtotal || item.is_final_price || item.is_pre_vat_price),
			});
		});
		Object.keys(ctValues).forEach((code) => {
			if (seen[code]) return;
			seen[code] = true;
			rows.push({
				code: code,
				label: label_for(code, ""),
				formula: "",
				value: ctValues[code],
				bold: false,
			});
		});
		if (!rows.length) {
			return `<div class="al-pc-empty">${esc(__("BOM chưa gắn mẫu tính giá hoặc chưa có kết quả tính giá để hiển thị cấu trúc chi phí."))}</div>`;
		}
		const body = rows.map((item, idx) => `
			<tr class="${item.bold ? "is-strong" : ""}">
				<td>${idx + 1}</td>
				<td class="left"><code>${esc(item.code)}</code></td>
				<td class="left">${esc(item.label)}</td>
				<td class="left"><code class="al-pc-formula">${esc(item.formula || "—")}</code></td>
				<td class="num">${typeof item.value === "number" || (item.value !== undefined && item.value !== null && String(item.value).trim() !== "" && isFinite(Number(item.value)))
					? esc(logic.format_money(item.value)) : "—"}</td>
			</tr>`).join("");
		return `
			<div class="al-pc-table-wrap">
				<table class="al-pc-table al-pc-table-compact">
					<thead><tr>
						<th>${esc(__("STT"))}</th>
						<th class="left">${esc(__("Mã khoản mục"))}</th>
						<th class="left">${esc(__("Khoản mục"))}</th>
						<th class="left">${esc(__("Công thức"))}</th>
						<th class="num">${esc(__("Giá trị / bộ"))}</th>
					</tr></thead>
					<tbody>${body}</tbody>
				</table>
			</div>
			${result ? "" : `<div class="al-pc-small-muted">${esc(__("Đang hiển thị cấu trúc mẫu tính giá — bấm «Tính lại» để có giá trị thực tế."))}</div>`}`;
	}

	function detail_analysis_panel(state, row, result, config) {
		if (!result || !(result.lines || result.cost_template || result.buckets)) {
			return `<div class="al-pc-empty">${esc(__("Chưa có kết quả tính giá để phân tích chi phí. Bấm «Tính lại» sau khi chọn tham số."))}</div>`;
		}
		const ct = (result.cost_template && typeof result.cost_template === "object") ? result.cost_template : {};
		const items = Array.isArray(config && config.cost_template_items) ? config.cost_template_items : [];
		const rows = [];
		const seen = {};
		const label_for = (code, fallback) => cost_label_for(state, code, fallback);
		items.forEach((it) => {
			if (!it || !it.line_code || seen[it.line_code]) return;
			seen[it.line_code] = true;
			rows.push({
				code: it.line_code,
				label: label_for(it.line_code, it.line_label),
				formula: it.calc_formula || "",
				value: ct[it.line_code],
				strong: !!(it.is_subtotal || it.is_final_price || it.is_pre_vat_price),
			});
		});
		Object.keys(ct).forEach((code) => {
			if (seen[code]) return;
			seen[code] = true;
			rows.push({
				code: code,
				label: label_for(code, ""),
				formula: "",
				value: ct[code],
				strong: false,
			});
		});
		const mergedLabels = Object.assign({}, state.bucket_labels || {}, state.cost_labels || {});
		items.forEach((it) => {
			if (it && it.line_code && it.line_label) mergedLabels[it.line_code] = it.line_label;
		});
		const maxVal = Math.max.apply(null, rows.map((it) => Math.abs(_num(it.value))).concat([1]));
		const sym = (idx, label) => {
			const mark = logic.cost_symbol(idx);
			return `<span class="al-pc-cost-sym ${esc("al-pc-sym-" + idx)}" style="color:${esc(mark.color)}" role="img" aria-label="${esc(__("Ký hiệu chi phí cho {0}", [label]))}">${esc(mark.mark)}</span>`;
		};
		const legend_html = (list) => `<div class="al-pc-cost-legend" aria-label="${esc(__("Chú giải ký hiệu chi phí"))}">${list.map((it, idx) => {
			const mark = logic.cost_symbol(idx);
			return `<span class="al-pc-cost-legend-item"><span class="al-pc-cost-sym" style="color:${esc(mark.color)}" aria-hidden="true">${esc(mark.mark)}</span>${esc(it.label)}</span>`;
		}).join("")}</div>`;
		const templateHtml = rows.length ? rows.map((it, idx) => {
			const pct = Math.max(0, Math.min(100, Math.abs(_num(it.value)) / maxVal * 100));
			const mark = logic.cost_symbol(idx);
			return `<div class="al-pc-cost-row ${it.strong ? "is-strong" : ""}">
				${sym(idx, it.label)}
				<div class="al-pc-cost-row-main">
					<div class="al-pc-cost-row-label">${esc(it.label)}</div>
					${it.formula ? `<div class="al-pc-cost-row-formula">${esc(it.formula)}</div>` : ""}
					<div class="al-pc-bar-track"><div class="al-pc-bar-fill" style="width:${pct.toFixed(1)}%;background:${esc(mark.color)}"></div></div>
				</div>
				<div class="al-pc-bar-value">${it.value !== undefined && it.value !== null && String(it.value).trim() !== "" && isFinite(Number(it.value)) ? esc(logic.format_money(it.value)) : "—"}</div>
			</div>`;
		}).join("") : `<div class="al-pc-small-muted">${esc(__("Mẫu tính giá chưa có dòng khoản mục."))}</div>`;
		const buckets = result.buckets && typeof result.buckets === "object" ? result.buckets : {};
		const bucketKeys = Object.keys(buckets).sort((a, b) => Math.abs(_num(buckets[b])) - Math.abs(_num(buckets[a])));
		const bucketMax = Math.max.apply(null, bucketKeys.map((k) => Math.abs(_num(buckets[k]))).concat([1]));
		const bucketRows = bucketKeys.map((code) => ({ code: code, label: bucket_label_for(state, code), value: buckets[code] }));
		const bucketHtml = bucketKeys.length ? bucketRows.map((it, idx) => {
			const pct = Math.max(0, Math.min(100, Math.abs(_num(it.value)) / bucketMax * 100));
			const mark = logic.cost_symbol(idx);
			return `<div class="al-pc-cost-row">
				${sym(idx, it.label)}
				<div class="al-pc-cost-row-main">
					<div class="al-pc-cost-row-label">${esc(it.label)}</div>
					<div class="al-pc-bar-track"><div class="al-pc-bar-fill" style="width:${pct.toFixed(1)}%;background:${esc(mark.color)}"></div></div>
				</div>
				<div class="al-pc-bar-value">${esc(logic.format_money(it.value))}</div>
			</div>`;
		}).join("") : `<div class="al-pc-small-muted">${esc(__("Chưa có nhóm vật tư nào trong kết quả."))}</div>`;
		const s = logic.summarize_cost(result, mergedLabels);
		const vatRate = _num(state.vat_rate);
		const vatOk = logic.vat_valid_rate(state.vat_rate);
		const vatAmount = vatOk ? _round(s.sell * vatRate / 100, 2) : 0;
		const collapsedPanels = state.collapsed_panels || {};
		const bucketsCollapsed = !!collapsedPanels.analysis_buckets;
		const templateCollapsed = !!collapsedPanels.analysis_template;
		return `
			<div class="al-pc-analysis">
				<div class="al-pc-analysis-section ${bucketsCollapsed ? "is-collapsed" : ""}" data-analysis-section="analysis_buckets">
					<div class="al-pc-analysis-head" tabindex="0" data-analysis-toggle-head="analysis_buckets" aria-expanded="${bucketsCollapsed ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng chi tiết theo nhóm chi phí"))}">
						<h5>${esc(__("Chi tiết theo nhóm chi phí"))}</h5>
						<button type="button" class="btn btn-xs btn-default" data-analysis-toggle="analysis_buckets" aria-expanded="${bucketsCollapsed ? "false" : "true"}">${esc(bucketsCollapsed ? __("Mở rộng") : __("Thu gọn"))}</button>
					</div>
					<div class="al-pc-analysis-body">
						${bucketRows.length ? legend_html(bucketRows) : ""}
						<div class="al-pc-cost-list">${bucketHtml}</div>
					</div>
				</div>
				<div class="al-pc-analysis-section ${templateCollapsed ? "is-collapsed" : ""}" data-analysis-section="analysis_template">
					<div class="al-pc-analysis-head" tabindex="0" data-analysis-toggle-head="analysis_template" aria-expanded="${templateCollapsed ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng cấu trúc chi phí"))}">
						<h5>${esc(__("Cấu trúc chi phí đầy đủ (theo mẫu tính giá)"))}</h5>
						<button type="button" class="btn btn-xs btn-default" data-analysis-toggle="analysis_template" aria-expanded="${templateCollapsed ? "false" : "true"}">${esc(templateCollapsed ? __("Mở rộng") : __("Thu gọn"))}</button>
					</div>
					<div class="al-pc-analysis-body">
						${rows.length ? legend_html(rows) : ""}
						<div class="al-pc-cost-list">${templateHtml}</div>
					</div>
				</div>
				<div class="al-pc-costlines">
					<div class="al-pc-costline"><span>${esc(__("Giá thành / bộ"))}</span><b>${esc(logic.format_money(s.cost))}</b></div>
					<div class="al-pc-costline"><span>${esc(__("Lợi nhuận / bộ"))}</span><b>${esc(logic.format_money(s.profit))}</b></div>
					<div class="al-pc-costline"><span>${esc(__("Giá bán / bộ (chưa VAT)"))}</span><b>${esc(logic.format_money(s.sell))}</b></div>
					<div class="al-pc-costline"><span>${esc(vatOk ? __("Thuế VAT ({0}%)", [logic.format_number(vatRate, 2)]) : __("Thuế VAT"))}</span><b>${vatOk ? esc(logic.format_money(vatAmount)) : "—"}</b></div>
					<div class="al-pc-costline final"><span>${esc(__("Giá bán / bộ (đã VAT)"))}</span><b>${vatOk ? esc(logic.format_money(s.sell + vatAmount)) : "—"}</b></div>
				</div>
				<div class="al-pc-small-muted">${esc(__("Phân tích theo kết quả tính giá của 1 bộ sản phẩm; nhãn nhóm chi phí lấy từ nhóm chi phí / mẫu tính giá."))}</div>
			</div>`;
	}

	// ══════════════════════════════════════════════════════════════════
	// Tổng hợp báo giá + thanh tổng cuối trang
	// ══════════════════════════════════════════════════════════════════
	function render_summary(state) {
		const $root = $(state.page.main).find('[data-role="summary_root"]');
		if (!$root.length) return;
		const rows = state.rows || [];
		const t = logic.compute_totals(rows, state.vat_rate);
		const vatOk = t.vat_valid;
		const activeId = (active_row(state) || {}).id;
		let tableHtml = "";
		if (!rows.length) {
			tableHtml = `<div class="al-pc-empty">
				<div>${esc(__("Chưa có sản phẩm nào trong báo giá."))}</div>
				<button type="button" class="btn btn-sm btn-default" data-action="open-catalog">${esc(__("+ Thêm dòng vào bảng"))}</button>
			</div>`;
		} else {
			const body = rows.map((row, idx) => {
				const priced = row.calc_status === "priced" && !row.stale;
				const statusText = row_status_text(row);
				const badge = row_status_badge_class(row);
				const cached = state.meta_cache && state.meta_cache[meta_key_for(row)];
				const variables = cached && cached.meta ? (cached.meta.variables || []) : null;
				const size = logic.row_size_values(row, variables);
				const desc = logic.row_summary_text(row) || row.description || row.product_name || "—";
				const imageUrl = logic.safe_image_url(row.item_image);
				const imageCell = imageUrl
					? `<img class="al-pc-sum-img" src="${esc(imageUrl)}" alt="">`
					: `<span class="al-pc-sum-noimg">${esc(__("—"))}</span>`;
				return `<tr class="${row.id === activeId ? "is-active" : ""}" data-summary-row="${esc(row.id)}">
					<td>${idx + 1}</td>
					<td class="al-pc-sum-media">${imageCell}</td>
					<td class="left">${esc(logic.effective_customer_code(row) || "—")}</td>
					<td class="left">${esc(row.item_code || row.product_code || "—")}</td>
					<td class="left"><div class="al-pc-sum-desc">${esc(desc)}</div></td>
					<td class="num">${esc(size.width || "—")}</td>
					<td class="num">${esc(size.height || "—")}</td>
					<td class="num">${esc(logic.format_number(row.qty))}</td>
					<td>${esc(row.uom || "—")}</td>
					<td class="num">${priced ? esc(logic.format_money(row.unit_price)) : "—"}</td>
					<td class="num"><b>${priced ? esc(logic.format_money(row.amount)) : "—"}</b></td>
					<td><span class="al-pc-badge ${esc(badge)}">${esc(statusText)}</span></td>
				</tr>`;
			}).join("");
			tableHtml = `<div class="al-pc-table-wrap al-pc-summary-table-wrap">
				<table class="al-pc-table al-pc-summary-table">
					<thead><tr>
						<th>${esc(__("STT"))}</th><th>${esc(__("Ảnh"))}</th>
						<th class="left">${esc(__("Mã SP KH"))}</th><th class="left">${esc(__("Mã SP"))}</th>
						<th class="left">${esc(__("Diễn giải"))}</th>
						<th class="num">${esc(__("Rộng"))}</th><th class="num">${esc(__("Cao"))}</th>
						<th class="num">${esc(__("SL"))}</th><th>${esc(__("ĐVT"))}</th>
						<th class="num">${esc(__("Đơn giá chưa VAT"))}</th>
						<th class="num">${esc(__("Thành tiền chưa VAT"))}</th>
						<th>${esc(__("Trạng thái"))}</th>
					</tr></thead>
					<tbody>${body}</tbody>
				</table>
			</div>`;
		}
		const pending = [];
		if (t.error_count) pending.push(__("{0} sản phẩm cần kiểm tra", [t.error_count]));
		if (t.unpriced_count > t.error_count) {
			pending.push(__("{0} sản phẩm chưa tính giá", [t.unpriced_count - t.error_count]));
		}
		if (t.stale_count) pending.push(__("{0} sản phẩm cần tính lại", [t.stale_count]));
		const pendingHtml = pending.length
			? `<div class="al-pc-totals-note">${esc(pending.join(" · ") + " — không cộng vào tổng.")}</div>`
			: "";
		const vatError = logic.vat_error(state.vat_rate);
		const quoteMeta = [];
		if (state.customer_display || state.customer) {
			quoteMeta.push(__("Khách hàng: {0}", [state.customer_display || state.customer]));
		}
		if (state.project_display || state.project) {
			quoteMeta.push(__("Công trình: {0}", [state.project_display || state.project]));
		}
		if (state.quote_date) quoteMeta.push(__("Ngày báo giá: {0}", [format_date_vi(state.quote_date)]));
		if (state.valid_till) quoteMeta.push(__("Hiệu lực đến: {0}", [format_date_vi(state.valid_till)]));
		if (state.prepared_by) quoteMeta.push(__("Người lập phiếu: {0}", [state.prepared_by_name || state.prepared_by]));
		if (state.price_list) quoteMeta.push(__("Bảng giá: {0}", [state.price_list]));
		if (state.currency) quoteMeta.push(__("Loại tiền: {0}", [state.currency]));
		if (state.taxes_and_charges) quoteMeta.push(__("Mẫu VAT: {0}", [tax_template_label(state, state.taxes_and_charges)]));
		if (state.payment_terms_template) quoteMeta.push(__("Điều khoản: {0}", [payment_terms_template_label(state, state.payment_terms_template)]));
		$root.html(`
			<div class="al-pc-summary-grid">
				<div class="al-pc-summary-table-wrap">${tableHtml}</div>
				<aside class="al-pc-summary-side">
					${quoteMeta.length ? `<div class="al-pc-summary-meta">${quoteMeta.map((line) => `<div>${esc(line)}</div>`).join("")}</div>` : ""}
					<div class="al-pc-summary-lines">
						<div class="al-pc-sumline"><span>${esc(__("Tổng số lượng"))}</span><b>${esc(logic.format_number(t.total_qty))}</b></div>
						<div class="al-pc-sumline"><span>${esc(__("Tổng khối lượng"))}</span><b>${esc(logic.format_number(t.total_weight, 2))} kg</b></div>
						<div class="al-pc-sumline"><span>${esc(__("Cộng tiền hàng (chưa VAT)"))}</span><b>${esc(logic.format_money(t.total_amount))}</b></div>
						<div class="al-pc-sumline"><span>${esc(vatOk ? __("Thuế VAT ({0}%)", [logic.format_number(t.vat_rate, 2)]) : __("Thuế VAT"))}</span><b>${vatOk ? esc(logic.format_money(t.vat_amount)) : "—"}</b></div>
						<div class="al-pc-sumline final"><span>${esc(__("Tổng thanh toán"))}</span><b>${vatOk ? esc(logic.format_money(t.grand_total)) : "—"}</b></div>
					</div>
					${vatError ? `<div class="al-pc-field-error">${esc(vatError)}</div>` : ""}
					${pendingHtml}
					<div class="al-pc-summary-actions">
						<button type="button" class="btn btn-sm btn-default" data-action="save-draft">${esc(__("Lưu nháp trang"))}</button>
						<button type="button" class="btn btn-sm btn-primary" data-action="create-quote" ${(state.busy || state.created_quotation) ? "disabled" : ""}>${state.busy ? esc(__("Đang tạo báo giá…")) : (state.created_quotation ? esc(__("Đã tạo {0}", [state.created_quotation])) : (state.loaded_quotation ? esc(__("Tạo báo giá mới")) : esc(__("Tạo báo giá"))))}</button>
					</div>
					<div class="al-pc-small-muted">${esc(__("Bấm «Báo cáo» trên đầu trang để xem & in báo giá khách hàng, vật tư, nhôm, kính, phụ kiện."))}</div>
				</aside>
			</div>`);
		render_vat_error(state);
		sync_create_quote_buttons(state);
	}

	function render_totals_bar(state) {
		const $box = $(state.page.main).find('[data-role="bottom_totals"]');
		if (!$box.length) return;
		const t = logic.compute_totals(state.rows, state.vat_rate);
		const vatOk = t.vat_valid;
		$box.html(`
			<div class="al-pc-bottom-stat"><span>${esc(__("Sản phẩm"))}</span><b>${esc(logic.format_number(t.row_count))}</b></div>
			<div class="al-pc-bottom-stat"><span>${esc(__("Tổng SL"))}</span><b>${esc(logic.format_number(t.total_qty))}</b></div>
			<div class="al-pc-bottom-stat"><span>${esc(__("Tiền hàng"))}</span><b>${esc(logic.format_money(t.total_amount))}</b></div>
			<div class="al-pc-bottom-stat"><span>${esc(vatOk ? __("VAT ({0}%)", [logic.format_number(t.vat_rate, 2)]) : __("VAT"))}</span><b>${vatOk ? esc(logic.format_money(t.vat_amount)) : "—"}</b></div>
			<div class="al-pc-bottom-stat final"><span>${esc(__("Tổng thanh toán"))}</span><b>${vatOk ? esc(logic.format_money(t.grand_total)) : "—"}</b></div>`);
	}

	function format_date_vi(value) {
		const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
		if (!m) return String(value || "");
		return m[3] + "/" + m[2] + "/" + m[1];
	}

	function render_vat_error(state) {
		const msg = logic.vat_error(state.vat_rate);
		const $err = $(state.page.main).find('[data-role="vat_error"]');
		if ($err.length) $err.text(msg || "");
		const ctrl = state.controls && state.controls.vat_rate;
		if (ctrl && ctrl.$input && typeof ctrl.$input.toggleClass === "function") {
			ctrl.$input.toggleClass("is-invalid", !!msg);
		}
	}

	// ══════════════════════════════════════════════════════════════════
	// Modal, danh mục BOM, báo cáo, hộp thoại tham số
	// ══════════════════════════════════════════════════════════════════
	function show_modal(state, opts) {
		const $main = $(state.page.main);
		const $modal = $main.find('[data-role="modal"]');
		state.modal = opts || {};
		state.modal_title = state.modal.title || "";
		$modal.find('[data-role="modal_title"]').text(state.modal_title);
		$modal.find('[data-role="modal_body"]').html(state.modal.html || "");
		$modal.find('[data-role="modal_foot"]').html(state.modal.footer || "");
		$modal.prop("hidden", false).addClass("is-open");
		$modal.find(".al-pc-modal").toggleClass("is-wide", !!state.modal.wide);
	}

	function close_modal(state) {
		state.report_seq = (state.report_seq || 0) + 1;
		state.catalog_seq = (state.catalog_seq || 0) + 1;
		state.quotation_seq = (state.quotation_seq || 0) + 1;
		const $main = $(state.page.main);
		const $modal = $main.find('[data-role="modal"]');
		$modal.prop("hidden", true).removeClass("is-open");
		$modal.find('[data-role="modal_body"]').empty();
		$modal.find('[data-role="modal_foot"]').empty();
		state.modal = null;
		state.modal_report_type = "";
		state.modal_edit_row_id = "";
	}

	function modal_footer_buttons(state, extra) {
		const parts = [];
		(extra || []).forEach((btn) => {
			parts.push(`<button type="button" class="btn btn-sm ${esc(btn.cls || "btn-default")}" data-modal-action="${esc(btn.action)}" ${btn.attrs || ""}>${esc(btn.label)}</button>`);
		});
		parts.push(`<button type="button" class="btn btn-sm btn-default" data-modal-action="close">${esc(__("Đóng"))}</button>`);
		return parts.join("");
	}

	function print_modal(state) {
		const $body = $(state.page.main).find('[data-role="modal_body"]');
		if (!$body.length || !$body.html()) {
			notify(__("Chưa có nội dung báo cáo để in."), "orange");
			return;
		}
		const content = $body.html();
		const title = state.modal_title || __("Báo cáo");
		const landscape = state.modal_report_type && state.modal_report_type !== "print";
		const w = window.open("", "_blank");
		if (!w) {
			notify(__("Trình duyệt chặn cửa sổ in. Cho phép mở cửa sổ bật lên cho trang này rồi thử lại."), "orange");
			return;
		}
		const orient = landscape ? "landscape" : "portrait";
		w.document.open();
		w.document.write(
			'<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title) + "</title><style>"
			+ "@page{size:A4 " + orient + ";margin:" + (landscape ? "8mm" : "10mm") + "}"
			+ "body{margin:12px;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}"
			+ ".al-rpt table.rpt-table{min-width:0!important;width:100%;font-size:9px}"
			+ ".al-rpt table.rpt-table th,.al-rpt table.rpt-table td{padding:3px 4px;word-break:break-word;overflow-wrap:anywhere}"
			+ "tr{page-break-inside:avoid}.al-rpt .tablewrap{overflow:visible}"
			+ "</style></head><body>" + content + "</body></html>"
		);
		w.document.close();
		const doPrint = function () {
			try { w.focus(); w.print(); } catch (e) { /* bỏ qua */ }
		};
		const imgs = w.document.images ? Array.prototype.slice.call(w.document.images) : [];
		let pending = 0;
		let printed = false;
		const finish = function () {
			if (printed) return;
			printed = true;
			setTimeout(doPrint, 120);
		};
		const onDone = function () {
			pending -= 1;
			if (pending <= 0) finish();
		};
		imgs.forEach(function (img) {
			if (img.complete && img.naturalWidth > 0) return;
			pending += 1;
			img.addEventListener("load", onDone, { once: true });
			img.addEventListener("error", onDone, { once: true });
		});
		if (pending === 0) finish();
		else setTimeout(finish, 3000);
	}

	function open_report(state, reportType) {
		const opt = REPORT_OPTIONS.find((x) => x.type === reportType);
		const label = opt ? __(opt.label) : __("Báo cáo");
		sync_quote_state_from_controls(state);
		const issue = logic.validate_before_report(state);
		if (issue) {
			state.report_seq = (state.report_seq || 0) + 1;
			state.modal_report_type = "";
			show_modal(state, {
				title: __("Chưa thể mở báo cáo"),
				wide: true,
				html: `<div class="al-pc-alert al-pc-alert-error"><span>${esc(issue)}</span></div>`,
				footer: modal_footer_buttons(state, []),
			});
			return;
		}
		ensure_color_names(state);
		const payload = logic.build_report_payload(state);
		const seq = (state.report_seq || 0) + 1;
		state.report_seq = seq;
		state.modal_report_type = reportType;
		state.modal_busy = true;
		show_modal(state, {
			title: label,
			wide: true,
			html: `<div class="al-pc-empty">${esc(__("Đang dựng báo cáo…"))}</div>`,
			footer: modal_footer_buttons(state, [
				{ action: "print", label: __("In / Xuất PDF"), cls: "btn-primary", attrs: "disabled" },
			]),
		});
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			state.modal_busy = false;
			show_modal(state, {
				title: label, wide: true,
				html: `<div class="al-pc-alert al-pc-alert-error">${esc(__("Chưa kết nối được máy chủ. Tải lại trang rồi thử lại."))}</div>`,
				footer: modal_footer_buttons(state, []),
			});
			return;
		}
		frappe.call({
			method: "alumglass.api.pricing_reports.get_quote_report",
			args: {
				report_type: reportType,
				rows: JSON.stringify(payload.rows),
				quote_info: JSON.stringify(payload.quote_info),
			},
			callback: (r) => {
				if (seq !== state.report_seq) return;
				state.modal_busy = false;
				const res = (r && r.message) || {};
				if (!res.html) {
					show_modal(state, {
						title: label, wide: true,
						html: `<div class="al-pc-alert al-pc-alert-error">${esc(__("Chưa dựng được báo cáo. Thử lại hoặc kiểm tra dữ liệu sản phẩm."))}</div>`,
						footer: modal_footer_buttons(state, []),
					});
					return;
				}
				if (res.bucket_labels && typeof res.bucket_labels === "object") {
					state.bucket_labels = Object.assign({}, state.bucket_labels || {}, res.bucket_labels);
				}
				const warnings = Array.isArray(res.warnings) ? res.warnings : [];
				const canPrint = res.can_print !== false
					&& !(reportType === "print" && warnings.length);
				show_modal(state, {
					title: res.title || label,
					wide: true,
					html: res.html,
					footer: modal_footer_buttons(state, canPrint ? [
						{ action: "print", label: __("In / Xuất PDF"), cls: "btn-primary" },
					] : []),
				});
			},
			error: (err) => {
				if (seq !== state.report_seq) return;
				state.modal_busy = false;
				const msg = logic.server_error_message(err,
					__("Không dựng được báo cáo. Kiểm tra lại dữ liệu sản phẩm rồi thử lại."));
				show_modal(state, {
					title: label, wide: true,
					html: `<div class="al-pc-alert al-pc-alert-error"><span>${esc(msg)}</span></div>`,
					footer: modal_footer_buttons(state, [
						{ action: "retry-report", label: __("Thử lại"), cls: "btn-default" },
					]),
				});
			},
		});
	}

	function catalog_selected_count(state) {
		return Object.keys(state.catalog_selected || {}).length;
	}

	function catalog_footer_html(state) {
		const count = catalog_selected_count(state);
		return `<span class="al-pc-catalog-selected" data-role="catalog_selected_count">${esc(__("Đã chọn {0} sản phẩm", [count]))}</span>
			${count ? `<button type="button" class="btn btn-sm btn-default" data-modal-action="catalog-clear-selected">${esc(__("Bỏ chọn tất cả"))}</button>` : ""}
			<button type="button" class="btn btn-sm btn-primary" data-modal-action="catalog-add-selected" ${count ? "" : "disabled"}>${esc(count
				? __("Thêm sản phẩm đã chọn ({0})", [count]) : __("Thêm sản phẩm đã chọn"))}</button>
			<button type="button" class="btn btn-sm btn-default" data-modal-action="close">${esc(__("Đóng"))}</button>`;
	}

	function open_catalog(state) {
		state.catalog_search = "";
		state.catalog_page = 1;
		state.catalog_total = 0;
		state.catalog_has_more = false;
		state.catalog = [];
		state.catalog_filters = { brands: [], accessory_brands: [], product_types: [], profile_systems: [] };
		state.catalog_filter_values = { brand: "", accessory_brand: "", product_type: "", profile_system: "" };
		state.catalog_filter_controls = {};
		state.catalog_filter_labels = {};
		state.catalog_filters_rendered = false;
		// Giữ lựa chọn đã tích qua lần mở lại/phân trang/lọc/tìm.
		state.catalog_selected = state.catalog_selected || {};
		if (state.catalog_timer) { clearTimeout(state.catalog_timer); state.catalog_timer = null; }
		show_modal(state, {
			title: __("Thêm sản phẩm vào báo giá"),
			wide: true,
			html: `
				<div class="al-pc-catalog-toolbar">
					<div class="al-pc-catalog-search">
						<input type="text" class="form-control" data-role="catalog_search" placeholder="${esc(__("Tìm theo mã BOM, tên sản phẩm, mã sản phẩm, mô tả…"))}" autocomplete="off">
					</div>
					<div class="al-pc-catalog-filters" data-role="catalog_filters"></div>
				</div>
				<div data-role="catalog_list"><div class="al-pc-empty">${esc(__("Đang tải danh mục BOM…"))}</div></div>`,
			footer: catalog_footer_html(state),
		});
		if (state.modal) state.modal.kind = "catalog";
		load_catalog(state);
	}

	function load_catalog(state, opts) {
		const o = opts || {};
		const seq = (state.catalog_seq || 0) + 1;
		state.catalog_seq = seq;
		state.catalog_loading = true;
		const $list = $(state.page.main).find('[data-role="catalog_list"]');
		if ($list.length && !state.catalog.length) {
			$list.html(`<div class="al-pc-empty">${esc(__("Đang tải danh mục BOM…"))}</div>`);
		}
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			state.catalog_loading = false;
			if ($list.length) $list.html(`<div class="al-pc-empty">${esc(__("Chưa kết nối được máy chủ."))}</div>`);
			return;
		}
		const fv = state.catalog_filter_values || {};
		frappe.call({
			method: "alumglass.api.pricing_center.get_bom_catalog",
			args: {
				search: state.catalog_search || "",
				limit: o.limit || 24,
				page: state.catalog_page || 1,
				brand: fv.brand || "",
				accessory_brand: fv.accessory_brand || "",
				product_type: fv.product_type || "",
				profile_system: fv.profile_system || "",
			},
			callback: (r) => {
				if (seq !== state.catalog_seq) return;
				state.catalog_loading = false;
				const msg = r && r.message;
				if (Array.isArray(msg)) {
					state.catalog = msg;
					state.catalog_total = msg.length;
					state.catalog_has_more = false;
				} else {
					const data = msg || {};
					state.catalog = Array.isArray(data.items) ? data.items : [];
					state.catalog_total = _num(data.total) || state.catalog.length;
					state.catalog_has_more = !!data.has_more;
					if (data.filters && typeof data.filters === "object") {
						state.catalog_filters = {
							brands: Array.isArray(data.filters.brands) ? data.filters.brands : [],
							accessory_brands: Array.isArray(data.filters.accessory_brands) ? data.filters.accessory_brands : [],
							product_types: Array.isArray(data.filters.product_types) ? data.filters.product_types : [],
							profile_systems: Array.isArray(data.filters.profile_systems) ? data.filters.profile_systems : [],
						};
					}
				}
				render_catalog_filters(state);
				render_catalog_list(state);
			},
			error: (err) => {
				if (seq !== state.catalog_seq) return;
				state.catalog_loading = false;
				state.catalog = [];
				const $box = $(state.page.main).find('[data-role="catalog_list"]');
				if ($box.length) {
					$box.html(`<div class="al-pc-alert al-pc-alert-error"><span>${esc(logic.server_error_message(err, __("Không tải được danh mục BOM. Kiểm tra quyền xem BOM rồi thử lại.")))}</span></div>`);
				}
			},
		});
	}

	function catalog_filter_defs(state) {
		const f = state.catalog_filters || {};
		return [
			{ key: "brand", label: __("Hãng nhôm"), all: __("Tất cả hãng nhôm"), doctype: "Brand", options: f.brands || [] },
			{ key: "accessory_brand", label: __("Hãng phụ kiện"), all: __("Tất cả hãng phụ kiện"), doctype: "Brand", options: f.accessory_brands || [] },
			{ key: "product_type", label: __("Loại sản phẩm"), all: __("Tất cả loại sản phẩm"), doctype: "AL Product Type", options: f.product_types || [] },
			{ key: "profile_system", label: __("Hệ nhôm"), all: __("Tất cả hệ nhôm"), doctype: "AL Profile System", options: f.profile_systems || [] },
		];
	}

	// Bộ lọc danh mục dùng ô Link chuẩn ERPNext (gõ tìm, hiện tên đọc được,
	// có nút ↗ mở bản ghi ở thẻ mới) thay cho ô Select cũ.
	function render_catalog_filters(state) {
		const $box = $(state.page.main).find('[data-role="catalog_filters"]');
		if (!$box.length) return;
		const defs = catalog_filter_defs(state);
		const labels = state.catalog_filter_labels = state.catalog_filter_labels || {};
		defs.forEach((def) => {
			const map = {};
			(def.options || []).forEach((o) => {
				const val = String(o && typeof o === "object" ? (o.value || o.label || "") : (o || ""));
				const lab = String(o && typeof o === "object" ? (o.label || o.value || "") : (o || ""));
				if (val) map[val] = lab || val;
			});
			labels[def.key] = map;
		});
		const canBuild = typeof frappe !== "undefined" && frappe.ui && frappe.ui.form
			&& typeof frappe.ui.form.make_control === "function";
		if (!state.catalog_filters_rendered || !canBuild) {
			$box.empty();
			state.catalog_filter_controls = {};
			defs.forEach((def) => {
				const $wrap = $('<div class="al-pc-catalog-filter"></div>').appendTo($box);
				$wrap.attr("title", def.all);
				$wrap.append(`<span class="al-pc-catalog-filter-label">${esc(def.label)}</span>`);
				const $ctrlHost = $('<div class="al-pc-catalog-filter-control"></div>').appendTo($wrap);
				const ctrl = make_control($ctrlHost, {
					fieldname: "catalog_filter_" + def.key,
					fieldtype: "Link",
					options: def.doctype,
					label: def.label,
					default: String((state.catalog_filter_values || {})[def.key] || ""),
					description: def.all,
					get_display: (val) => {
						const m = (state.catalog_filter_labels || {})[def.key] || {};
						return m[val] || val;
					},
				}, () => {
					const value = ctrl.get_value() || "";
					state.catalog_filter_values = Object.assign({}, state.catalog_filter_values || {});
					state.catalog_filter_values[def.key] = value;
					state.catalog_page = 1;
					state.catalog = [];
					load_catalog(state);
				});
				if (ctrl.$input) {
					ctrl.$input.attr("title", def.all);
					ctrl.$input.attr("aria-label", def.label);
				}
				state.catalog_filter_controls[def.key] = ctrl;
			});
			state.catalog_filters_rendered = true;
		}
		Object.keys(state.catalog_filter_controls || {}).forEach((key) => {
			const ctrl = state.catalog_filter_controls[key];
			if (!ctrl) return;
			const cur = String((state.catalog_filter_values || {})[key] || "");
			if (ctrl.get_value && String(ctrl.get_value() || "") !== cur) set_control(ctrl, cur);
			else if (ctrl.$input) apply_link_display(ctrl, cur, (labels[key] || {})[cur] || "");
		});
	}

	function render_catalog_list(state) {
		const $list = $(state.page.main).find('[data-role="catalog_list"]');
		if (!$list.length) return;
		const items = state.catalog || [];
		const total = _num(state.catalog_total) || items.length;
		if (!items.length) {
			$list.html(`<div class="al-pc-empty">${esc(__("Không tìm thấy BOM phù hợp. Đổi từ khóa tìm kiếm/bộ lọc hoặc nhờ quản trị kiểm tra danh mục BOM đang dùng."))}</div>`);
			return;
		}
		const selected = state.catalog_selected || {};
		const cards = items.map((item, idx) => {
			const key = logic.catalog_item_key(item, idx);
			const isSel = !!selected[key];
			const name = item.item_name || item.bom_name || item.bom_code || "—";
			const code = item.item_code || "—";
			const bomHref = item.bom ? "/app/al-bom/" + encodeURIComponent(item.bom) : "";
			const linkRows = logic.catalog_link_rows(item);
			const linesHtml = linkRows.map((r) => `<div class="al-pc-catalog-line" title="${esc(r.text)}">
				<i>${esc(r.label)}:</i> <span class="al-pc-catalog-line-val">${r.name ? record_link_html(r.doctype, r.name, r.text) : esc(r.text)}</span>
			</div>`).join("");
			return `<div class="al-pc-catalog-card ${isSel ? "is-selected" : ""}" data-catalog-card="${idx}">
				<label class="al-pc-catalog-check" title="${esc(__("Chọn để thêm nhiều sản phẩm"))}">
					<input type="checkbox" data-catalog-check="${idx}" ${isSel ? "checked" : ""} aria-label="${esc(__("Chọn {0}", [name]))}">
				</label>
				<div class="al-pc-catalog-media">${tile_image_html({ item_image: item.item_image }, "al-pc-catalog-img")}</div>
				<div class="al-pc-catalog-info">
					<div class="al-pc-catalog-lines">${linesHtml || `<div class="al-pc-catalog-line"><i>${esc(__("Mã SP"))}:</i> ${esc(code)}</div>`}</div>
				</div>
				<div class="al-pc-catalog-actions">
					<button type="button" class="al-pc-catalog-addbtn" data-catalog-pick="${idx}" title="${esc(__("Thêm ngay sản phẩm này"))}" aria-label="${esc(__("Thêm ngay"))}">+</button>
					${bomHref ? `<a class="al-pc-catalog-open" href="${esc(bomHref)}" title="${esc(__("Mở BOM"))}">↗</a>` : ""}
					${item.item_code ? `<a class="al-pc-catalog-open" href="/app/item/${encodeURIComponent(item.item_code)}" title="${esc(__("Mở sản phẩm"))}">${esc(__("SP"))}</a>` : ""}
				</div>
			</div>`;
		}).join("");
		const page = _num(state.catalog_page) || 1;
		const pageSize = 24;
		const pages = Math.max(1, Math.ceil(total / pageSize));
		const pager = `<div class="al-pc-catalog-pager">
			<span>${esc(__("Tổng {0} sản phẩm · Trang {1}/{2}", [total, page, pages]))}</span>
			<button type="button" class="btn btn-xs btn-default" data-catalog-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>${esc(__("Trang trước"))}</button>
			<button type="button" class="btn btn-xs btn-default" data-catalog-page="${page + 1}" ${(!state.catalog_has_more && page >= pages) ? "disabled" : ""}>${esc(__("Trang sau"))}</button>
		</div>`;
		$list.html(`<div class="al-pc-catalog-grid">${cards}</div>${pager}`);
		update_catalog_footer(state);
	}

	function update_catalog_footer(state) {
		const $foot = $(state.page.main).find('[data-role="modal_foot"]');
		if (!$foot.length || !state.modal || state.modal.kind !== "catalog") return;
		$foot.html(catalog_footer_html(state));
	}

	function catalog_item_key(item, idx) {
		return logic.catalog_item_key(item, idx);
	}

	function add_catalog_items(state, items, opts) {
		const o = opts || {};
		const list = (Array.isArray(items) ? items : []).filter(Boolean);
		if (!list.length) {
			notify(__("Chưa chọn sản phẩm nào để thêm."), "orange");
			return;
		}
		const added = [];
		list.forEach((item) => {
			const row = logic.row_from_catalog(item, null, {
				bom: item.bom,
				bom_code: item.bom_code,
				item_code: item.item_code,
				item_name: item.item_name,
				image: item.item_image,
				uom: item.uom,
				version: item.current_version,
				version_name: item.version_name || item.current_version_name || "",
				product_type: item.product_type_name,
				brand: item.brand,
				profile_system: item.profile_system_name,
				accessory_set: item.accessory_set_name,
				description: item.item_description || item.description || item.item_name,
			});
			row.description = row.description || row.product_name || "";
			row.accessory_brand = item.accessory_brand || "";
			state.rows.push(row);
			added.push(row);
		});
		if (added.length) state.active_id = added[0].id;
		if (o.clear_selected) state.catalog_selected = {};
		touch(state);
		close_modal(state);
		const after_meta = (loaded) => {
			render_all(state);
			maybe_auto_recalc_all(state);
			const ready = loaded === undefined ? added.length : _num(loaded);
			const missing = Math.max(added.length - ready, 0);
			if (missing > 0) {
				notify(__("Đã thêm {0} sản phẩm nhưng chưa nạp được cấu hình cho {1} sản phẩm nên tham số mặc định và giá có thể chưa đủ. Kiểm tra quyền xem BOM và cấu hình BOM rồi thử lại.", [
					added.length, missing,
				]), "orange");
			} else if (added.length === 1) {
				notify(__("Đã thêm sản phẩm «{0}» và tự điền tham số mặc định. Kiểm tra rồi bấm «Tính lại».", [
					added[0].product_name || added[0].item_code || "—",
				]), "green");
			} else {
				notify(__("Đã thêm {0} sản phẩm, tự điền tham số mặc định, đang chờ tính giá. Bấm «Tính lại tất cả» nếu giá chưa tự cập nhật.", [added.length]), "green");
			}
		};
		if (typeof frappe !== "undefined" && typeof frappe.call === "function") {
			if (added.length > 1) {
				notify(__("Đang nạp cấu hình và tham số mặc định cho {0} sản phẩm…", [added.length]), "blue");
			}
			preload_rows_meta(state, added, after_meta);
		} else {
			after_meta(added.length);
		}
	}

	function add_catalog_item(state, item) {
		add_catalog_items(state, [item]);
	}

	// ══════════════════════════════════════════════════════════════════
	// Tải lại báo giá đã lưu · Xuất Excel · Định nghĩa BOM
	// ══════════════════════════════════════════════════════════════════
	function open_quotation_picker(state) {
		state.quotation_list = [];
		state.quotation_search = "";
		show_modal(state, {
			title: __("Tải báo giá đã lưu"),
			wide: true,
			html: `
				<div class="al-pc-catalog-toolbar">
					<div class="al-pc-catalog-search">
						<input type="text" class="form-control" data-role="quotation_search" placeholder="${esc(__("Tìm theo số báo giá, khách hàng…"))}" autocomplete="off">
					</div>
				</div>
				<div data-role="quotation_list"><div class="al-pc-empty">${esc(__("Đang tải danh sách báo giá…"))}</div></div>`,
			footer: modal_footer_buttons(state, []),
		});
		load_quotation_list(state);
	}

	function load_quotation_list(state) {
		const seq = (state.quotation_seq || 0) + 1;
		state.quotation_seq = seq;
		const $list = $(state.page.main).find('[data-role="quotation_list"]');
		if ($list.length) $list.html(`<div class="al-pc-empty">${esc(__("Đang tải danh sách báo giá…"))}</div>`);
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			if ($list.length) $list.html(`<div class="al-pc-empty">${esc(__("Chưa kết nối được máy chủ."))}</div>`);
			return;
		}
		frappe.call({
			method: "alumglass.api.pricing_center.get_quotation_list",
			args: { search: state.quotation_search || "", limit: 30, page: 1 },
			callback: (r) => {
				if (seq !== state.quotation_seq) return;
				const msg = r && r.message;
				const items = Array.isArray(msg) ? msg : ((msg && Array.isArray(msg.items)) ? msg.items : []);
				state.quotation_list = items;
				render_quotation_list(state);
			},
			error: (err) => {
				if (seq !== state.quotation_seq) return;
				const $box = $(state.page.main).find('[data-role="quotation_list"]');
				if ($box.length) {
					$box.html(`<div class="al-pc-alert al-pc-alert-error"><span>${esc(logic.server_error_message(err, __("Không tải được danh sách báo giá. Kiểm tra quyền xem Báo giá rồi thử lại.")))}</span></div>`);
				}
			},
		});
	}

	function quotation_status_label(status, docstatus) {
		const map = {
			Draft: __("Nháp"), Open: __("Đang mở"), Replied: __("Đã phản hồi"),
			"Partially Ordered": __("Đặt một phần"), Ordered: __("Đã đặt hàng"),
			Lost: __("Không chốt"), Cancelled: __("Đã huỷ"), Expired: __("Hết hiệu lực"),
		};
		const key = String(status || "").trim();
		if (key && map[key]) return map[key];
		if (cint_like(docstatus) === 1) return __("Đã duyệt");
		if (cint_like(docstatus) === 2) return __("Đã huỷ");
		return key || __("Nháp");
	}

	function cint_like(value) {
		const n = Number(value);
		return isFinite(n) ? Math.round(n) : 0;
	}

	function render_quotation_list(state) {
		const $list = $(state.page.main).find('[data-role="quotation_list"]');
		if (!$list.length) return;
		const items = state.quotation_list || [];
		if (!items.length) {
			$list.html(`<div class="al-pc-empty">${esc(__("Không tìm thấy báo giá nào có dòng sản phẩm AlumGlass. Thử từ khóa khác hoặc tạo báo giá mới."))}</div>`);
			return;
		}
		const rows = items.map((q) => `<div class="al-pc-quote-row">
			<div class="al-pc-quote-main">
				<div class="al-pc-quote-name">${esc(q.name || "—")}</div>
				<div class="al-pc-quote-sub">${esc(q.customer_name || q.customer || "—")}</div>
				<div class="al-pc-quote-meta">
					<span>${esc(__("Ngày: {0}", [q.transaction_date ? format_date_vi(q.transaction_date) : "—"]))}</span>
					<span>${esc(__("Hiệu lực: {0}", [q.valid_till ? format_date_vi(q.valid_till) : "—"]))}</span>
					<span>${esc(__("Tổng: {0} {1}", [logic.format_number(q.grand_total, 0), q.currency || ""]))}</span>
					<span>${esc(quotation_status_label(q.status, q.docstatus))}</span>
				</div>
			</div>
			<div class="al-pc-quote-actions">
				<a class="btn btn-xs btn-default" href="/app/quotation/${encodeURIComponent(q.name || "")}">${esc(__("Mở phiếu"))}</a>
				<button type="button" class="btn btn-xs btn-primary" data-quotation-load="${esc(q.name || "")}">${esc(__("Tải vào trang"))}</button>
			</div>
		</div>`).join("");
		$list.html(`<div class="al-pc-quote-list">${rows}</div>`);
	}

	function confirm_load_quotation(state, name) {
		if (!name) return;
		if ((state.rows || []).length) {
			confirm_action(__("Tải báo giá {0} và thay thế nội dung đang điền trên trang?", [name]), () => {
				load_quotation(state, name);
			});
		} else {
			load_quotation(state, name);
		}
	}

	function load_quotation(state, name) {
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			notify(__("Chưa kết nối được máy chủ. Tải lại trang rồi thử lại."), "red");
			return;
		}
		show_modal(state, {
			title: __("Đang tải báo giá {0}", [name]),
			wide: true,
			html: `<div class="al-pc-empty">${esc(__("Đang tải thông tin báo giá và kết quả tính giá đã lưu…"))}</div>`,
			footer: modal_footer_buttons(state, []),
		});
		frappe.call({
			method: "alumglass.api.pricing_center.load_quotation_for_pricing",
			args: { quotation: name },
			callback: (r) => {
				const payload = r && r.message;
				if (!payload || !payload.quotation) {
					notify(__("Không tải được báo giá {0}. Báo giá có thể đã bị xoá.", [name]), "red");
					close_modal(state);
					return;
				}
				close_modal(state);
				apply_loaded_quotation(state, payload);
			},
			error: (err) => {
				const message = logic.server_error_message(err, __("Không tải được báo giá. Kiểm tra quyền xem Báo giá rồi thử lại."));
				show_modal(state, {
					title: __("Chưa tải được báo giá"),
					wide: true,
					html: `<div class="al-pc-alert al-pc-alert-error"><span>${esc(message)}</span></div>`,
					footer: modal_footer_buttons(state, []),
				});
			},
		});
	}

	function apply_loaded_quotation(state, payload) {
		const info = (payload && payload.quote_info) || {};
		const name = String((payload && payload.quotation) || info.quotation || "");
		state.meta_cache = {};
		state.meta = null;
		state.bomConfig = null;
		state.var_meta = null;
		state.meta_loading_key = "";
		state.meta_error = "";
		state.meta_seq = (state.meta_seq || 0) + 1;
		state.detail_controls = {};
		state.rows = ((payload && payload.rows) || []).map(normalize_loaded_row);
		state.active_id = state.rows.length ? state.rows[0].id : "";
		state.customer = info.customer || "";
		state.customer_name = info.customer_name || "";
		state.customer_display = info.customer_display || info.customer_name || info.customer || "";
		state.contact_person = info.contact_person || "";
		state.contact_display = info.contact_display || "";
		state.contact_mobile = info.contact_mobile || "";
		state.contact_email = info.contact_email || "";
		state.prepared_by = info.prepared_by || "";
		state.prepared_by_name = info.prepared_by_name || state.prepared_by;
		if (info.prepared_by_field) state.prepared_by_field = info.prepared_by_field;
		state.quote_date = info.quote_date || state.quote_date;
		state.valid_till = info.valid_till || "";
		state.valid_till_touched = true;
		if (_num(info.validity_days) > 0) state.validity_days = _num(info.validity_days);
		state.project = info.project || "";
		state.project_display = info.project_display || info.project || "";
		state.customer_address = info.customer_address || "";
		state.address_display = info.address_display || "";
		state.price_list = info.price_list || "";
		state.currency = info.currency || "";
		state.currency_touched = true;
		state.taxes_and_charges = info.taxes_and_charges || "";
		state.vat_rate = _num(info.vat_rate);
		if (state.taxes_and_charges) {
			const exists = (state.tax_templates || []).some((t) => t && t.name === state.taxes_and_charges);
			if (!exists) {
				state.tax_templates = (state.tax_templates || []).concat([{
					name: state.taxes_and_charges, label: state.taxes_and_charges,
					rate: state.vat_rate, is_default: 0, company: state.company || "",
				}]);
			}
		}
		state.payment_terms_template = info.payment_terms_template || "";
		state.payment_terms = info.payment_terms || "";
		if (state.payment_terms_template) {
			const exists = (state.payment_terms_templates || []).some((t) => t && t.name === state.payment_terms_template);
			if (!exists) {
				state.payment_terms_templates = (state.payment_terms_templates || []).concat([{
					name: state.payment_terms_template, label: state.payment_terms_template,
					terms_text: state.payment_terms || "",
				}]);
			}
		}
		state.note = info.note || "";
		state.loaded_quotation = name;
		state.quote_number = name;
		state.quote_display = __("Đã tải báo giá {0}", [name]);
		state.created_quotation = "";
		state.busy = false;
		state.active_busy = false;
		state.recalc_busy = false;
		state.dirty = false;
		state.draft_loaded = true;
		state.all_collapsed = false;
		set_control(state.controls.customer, state.customer);
		set_control(state.controls.contact_person, state.contact_person);
		set_control(state.controls.contact_mobile, state.contact_mobile);
		set_control(state.controls.contact_email, state.contact_email);
		set_control(state.controls.prepared_by, state.prepared_by);
		set_control(state.controls.quote_date, state.quote_date);
		set_control(state.controls.valid_till, state.valid_till);
		set_control(state.controls.project, state.project);
		set_control(state.controls.customer_address, state.customer_address);
		set_control(state.controls.price_list, state.price_list);
		set_control(state.controls.currency, state.currency);
		set_tax_template_control(state, state.taxes_and_charges);
		set_payment_terms_control(state, state.payment_terms_template);
		set_control(state.controls.quote_status, state.quote_display);
		$(state.page.main).find('[data-role="quote_note"]').val(state.note || "");
		ensure_color_names(state);
		show_loaded_banner(state, name);
		const after_meta = (loaded) => {
			render_all(state);
			maybe_auto_recalc_all(state);
			const total = (state.rows || []).length;
			const ready = loaded === undefined ? total : _num(loaded);
			const missing = Math.max(total - ready, 0);
			if (missing > 0) {
				notify(__("Đã tải báo giá {0} nhưng chưa nạp được cấu hình cho {1} sản phẩm nên tham số mặc định và giá có thể chưa đủ. Kiểm tra quyền xem BOM và cấu hình BOM rồi thử lại.", [
					name, missing,
				]), "orange");
			} else {
				notify(__("Đã tải báo giá {0}. Chỉnh sửa nếu cần rồi bấm «Tạo báo giá mới» hoặc mở báo giá gốc.", [name]), "green");
			}
		};
		if ((state.rows || []).length) {
			notify(__("Đang nạp cấu hình và tham số mặc định cho {0} sản phẩm của báo giá…", [state.rows.length]), "blue");
			preload_rows_meta(state, state.rows, after_meta);
		} else {
			after_meta(0);
		}
	}

	function show_loaded_banner(state, name) {
		const $banner = $(state.page.main).find('[data-role="draft_banner"]');
		if (!$banner.length) return;
		state.loaded_banner = name;
		$banner.html(`<div class="al-pc-draft-banner">
			<span>${esc(__("Đang xem lại báo giá {0}. Sửa trực tiếp trên trang để tạo báo giá mới, hoặc mở phiếu gốc.", [name]))}</span>
			<span class="al-pc-banner-actions">
				<button type="button" class="btn btn-xs btn-default" data-action="open-loaded-quotation">${esc(__("Mở báo giá gốc"))}</button>
				<button type="button" class="btn btn-xs btn-default" data-action="reset-page">${esc(__("Tạo trang mới"))}</button>
			</span>
		</div>`);
	}

	function open_loaded_quotation(state) {
		if (!state.loaded_quotation) return;
		if (typeof frappe.set_route === "function") frappe.set_route("Form", "Quotation", state.loaded_quotation);
		else window.location.href = "/app/quotation/" + encodeURIComponent(state.loaded_quotation);
	}

	function export_quote(state) {
		sync_quote_state_from_controls(state);
		const rows = state.rows || [];
		if (!rows.length) {
			notify(__("Chưa có sản phẩm nào trong báo giá để xuất Excel."), "orange");
			return;
		}
		const payload = logic.build_create_payload(state);
		const info = logic.quote_info_from_state(state);
		const fd = new FormData();
		fd.append("rows", JSON.stringify(payload.rows));
		fd.append("quote_info", JSON.stringify(info));
		const headers = {};
		if (typeof frappe !== "undefined" && frappe.csrf_token) headers["X-Frappe-CSRF-Token"] = frappe.csrf_token;
		const safe = String(state.quote_number || state.loaded_quotation || ("bao_gia_" + (state.quote_date || "")))
			.replace(/[^A-Za-z0-9_.-]+/g, "_").slice(0, 80) || "bao_gia";
		const filename = "bao_gia_" + safe + ".xlsx";
		fetch("/api/method/alumglass.api.pricing_center.export_quote_xlsx", {
			method: "POST", headers: headers, body: fd, credentials: "same-origin",
		}).then((resp) => {
			const ct = (resp.headers && resp.headers.get && resp.headers.get("content-type")) || "";
			if (!resp.ok || ct.indexOf("application/json") >= 0) {
				return resp.text().then((txt) => {
					const fallback = __("Không tải được Excel báo giá. Vui lòng thử lại.");
					let msg = fallback;
					try {
						const data = JSON.parse(txt);
						msg = logic.server_error_message(data, fallback) || fallback;
					} catch (e) { /* giữ câu mặc định */ }
					notify(msg, "red");
				});
			}
			return resp.blob().then((blob) => {
				const url = URL.createObjectURL(blob);
				const a = document.createElement("a");
				a.href = url; a.download = filename;
				document.body.appendChild(a); a.click(); a.remove();
				setTimeout(() => URL.revokeObjectURL(url), 1000);
				notify(__("Đã xuất Excel tổng hợp báo giá."), "green");
			});
		}).catch(() => {
			notify(__("Không kết nối được máy chủ để tải Excel. Kiểm tra mạng rồi thử lại."), "red");
		});
	}

	function open_bom_detail(state, rowId) {
		const row = rowId ? row_by_id(state, rowId) : active_row(state);
		if (!row || !row.al_bom) {
			notify(__("Sản phẩm chưa gắn BOM để xem định nghĩa."), "orange");
			return;
		}
		show_modal(state, {
			title: __("Định nghĩa BOM — {0}", [row.bom_code || row.al_bom]),
			wide: true,
			html: `<div class="al-pc-empty">${esc(__("Đang tải định nghĩa BOM…"))}</div>`,
			footer: modal_footer_buttons(state, []),
		});
		frappe.call({
			method: "alumglass.api.pricing_center.get_bom_detail",
			args: { bom_code: row.al_bom, bom_version: row.al_bom_version || "" },
			callback: (r) => {
				const data = (r && r.message) || {};
				show_modal(state, {
					title: __("Định nghĩa BOM — {0}", [data.bom_code || row.bom_code || row.al_bom]),
					wide: true,
					html: render_bom_detail_html(state, data, row),
					footer: modal_footer_buttons(state, []),
				});
			},
			error: (err) => {
				show_modal(state, {
					title: __("Chưa xem được định nghĩa BOM"),
					wide: true,
					html: `<div class="al-pc-alert al-pc-alert-error"><span>${esc(logic.server_error_message(err, __("Không tải được định nghĩa BOM. Kiểm tra quyền xem BOM rồi thử lại.")))}</span></div>`,
					footer: modal_footer_buttons(state, []),
				});
			},
		});
	}

	function render_bom_detail_html(state, data, row) {
		const cols = Array.isArray(data.columns) ? data.columns : [];
		const items = Array.isArray(data.items) ? data.items : [];
		const bomCode = data.bom_code || (row && row.bom_code) || data.bom || "";
		const versionDoc = data.version_docname || data.version_name || "";
		const version = versionDoc ? (data.version_label || __("Phiên bản chưa đặt tên")) : "";
		const links = [
			record_link_html("AL BOM", data.bom, bomCode || data.bom),
			versionDoc ? record_link_html("AL BOM Version", versionDoc, version) : "—",
			record_link_html("Item", data.item_code, data.item_name || data.item_code || "—"),
		].filter((x) => x && x !== "—");
		const numTypes = { Int: 1, Float: 1, Currency: 1, Percent: 1 };
		const col_label = (c) => {
			const raw = String((c && c.label) || "").trim();
			const fieldname = String((c && c.fieldname) || "").trim();
			if (!raw || raw === fieldname) return __("Trường chưa đặt tên");
			return __(raw);
		};
		const head = cols.map((c) => `<th class="${numTypes[c.fieldtype] ? "" : "left"}">${esc(col_label(c))}</th>`).join("");
		const body = items.map((it, rIdx) => {
			const cells = cols.map((c) => {
				const val = it[c.fieldname];
				const text = val === null || val === undefined ? "" : String(val);
				if (!text) return `<td>—</td>`;
				const serverDisplay = String(it[c.fieldname + "__display"] || "").trim();
				if (c.fieldtype === "Link" && c.options) {
					const href = "/app/" + route_slug(c.options) + "/" + encodeURIComponent(text);
					// ⛔ rơi về docname thô khi máy chủ chưa tra được tên.
					const display = serverDisplay || __("Chưa có tên");
					return `<td class="left"><a class="al-pc-rec-link" data-docname="${esc(text)}" href="${esc(href)}" title="${esc(display)}">${esc(display)}</a></td>`;
				}
				if (c.fieldtype === "Check") return `<td class="left">${text === "1" || text.toLowerCase() === "true" ? esc(__("Có")) : esc(__("Không"))}</td>`;
				if (c.fieldtype === "Select") {
					const shown = serverDisplay || logic.enum_display_label(text);
					return `<td class="left" title="${esc(shown)}">${esc(shown)}</td>`;
				}
				if (c.fieldtype === "Int" || c.fieldtype === "Float" || c.fieldtype === "Currency" || c.fieldtype === "Percent") {
					return `<td class="num">${esc(logic.format_number(text, 4))}</td>`;
				}
				if (c.fieldtype === "JSON" || c.fieldtype === "Long Text" || c.fieldtype === "Small Text" || c.fieldtype === "Text") {
					return `<td class="left"><div class="al-pc-bom-text">${esc(text)}</div></td>`;
				}
				return `<td class="left"><span title="${esc(text)}">${esc(text)}</span></td>`;
			}).join("");
			return `<tr><td>${rIdx + 1}</td>${cells}</tr>`;
		}).join("");
		return `<div class="al-pc-bom-head">
			<div><b>${esc(data.bom_name || bomCode)}</b> <span class="al-pc-small-muted">(${esc(bomCode || data.bom || "—")})</span></div>
			<div class="al-pc-small-muted">${esc(__("Phiên bản: {0} · Nguồn: {1} · {2} dòng vật tư", [
				version || __("(chưa có)"),
				data.source === "version" ? __("phiên bản đã chốt") : __("BOM hiện hành"),
				items.length,
			]))}</div>
			<div class="al-pc-bom-links">${links.join(" · ")}</div>
			${data.version_missing ? `<div class="al-pc-alert al-pc-alert-stale"><span>${esc(__("BOM chưa có phiên bản xuất bản hoặc phiên bản đã chọn không còn — đang hiển thị cấu hình hiện hành."))}</span></div>` : ""}
		</div>
		<div class="al-pc-table-wrap">
			<table class="al-pc-table al-pc-table-compact al-pc-bom-table">
				<thead><tr><th>${esc(__("STT"))}</th>${head}</tr></thead>
				<tbody>${body || `<tr><td colspan="${cols.length + 1}">${esc(__("BOM chưa có dòng vật tư nào."))}</td></tr>`}</tbody>
			</table>
		</div>`;
	}

	function open_edit_description(state, rowId) {
		const row = row_by_id(state, rowId);
		if (!row) return;
		state.modal_edit_row_id = rowId;
		show_modal(state, {
			title: __("Sửa mô tả sản phẩm"),
			html: `<label class="control-label">${esc(__("Diễn giải in trên báo giá"))}</label>
				<textarea class="form-control" rows="4" data-role="desc_edit">${esc(row.description || row.product_name || "")}</textarea>
				<div class="al-pc-small-muted">${esc(__("Mô tả chỉ dùng cho hiển thị / in báo giá, không ảnh hưởng giá tính."))}</div>`,
			footer: modal_footer_buttons(state, [
				{ action: "save-desc", label: __("Lưu mô tả"), cls: "btn-primary" },
			]),
		});
		$(state.page.main).find('[data-role="desc_edit"]').trigger("focus");
	}

	function save_edit_description(state) {
		const rowId = state.modal_edit_row_id;
		const row = row_by_id(state, rowId);
		if (!row) { close_modal(state); return; }
		const text = String($(state.page.main).find('[data-role="desc_edit"]').val() || "").trim();
		row.description = text || row.product_name || "";
		touch(state);
		close_modal(state);
		render_tiles(state);
		render_summary(state);
		render_detail_header(state);
		const $desc = $(state.page.main).find('[data-detail-field="description"]');
		if ($desc.length && active_row(state) && active_row(state).id === rowId) {
			$desc.val(row.description);
		}
	}

	function open_dialog(state, rowId) {
		const row = rowId ? row_by_id(state, rowId) : active_row(state);
		if (!row) {
			open_catalog(state);
			return;
		}
		if (!alumglass.quotation || typeof alumglass.quotation.ItemParamDialog !== "function") {
			notify(__("Chưa nạp được hộp thoại tham số. Tải lại trang rồi thử lại."), "red");
			return;
		}
		const child = {
			doctype: "Quotation Item",
			name: "new-pricing-center",
			item_code: row.item_code || "",
			item_name: row.product_name || "",
			item_image: row.item_image || "",
			al_bom: row.al_bom || "",
			al_bom_version: row.al_bom_version || "",
			al_bom_vars: row.al_bom_vars || "{}",
			qty: _num(row.qty) || 1,
			uom: row.uom || "",
		};
		const dlg = new alumglass.quotation.ItemParamDialog(null, child, {
			standalone: true,
			parentName: "new-pricing-center",
			onApply: (payload) => apply_dialog_payload(state, payload, row.id),
		});
		dlg.show();
	}

	function apply_dialog_payload(state, payload, rowId) {
		const p = payload || {};
		const existing = row_by_id(state, rowId);
		if (!existing) return;
		const bomChanged = !!p.al_bom && p.al_bom !== existing.al_bom;
		const oldProductName = existing.product_name || "";
		const same_bom = !bomChanged;
		const opts = {
			id: existing.id,
			customer_product_code: existing.customer_product_code || "",
			customer_product_code_auto: existing.customer_product_code_auto !== undefined
				? existing.customer_product_code_auto : !existing.customer_product_code,
			description: (bomChanged && (!existing.description || existing.description === oldProductName))
				? "" : existing.description,
			item_image: (same_bom && existing.item_image) ? existing.item_image : undefined,
		};
		if (!bomChanged) {
			// Không đổi BOM: số lượng theo hộp thoại, giữ mô tả người dùng đã sửa.
			opts.qty = p.qty !== undefined ? p.qty : existing.qty;
		} else {
			opts.qty = p.qty !== undefined ? p.qty : existing.qty;
		}
		const next = logic.row_from_apply(p, opts);
		if (!next.description) next.description = next.product_name || "";
		if (bomChanged) {
			next.bom_code = (p.bom_meta && (p.bom_meta.bom_code || p.bom_meta.bom_set_code)) || p.al_bom || "";
			next.product_type = next.product_type || (p.bom_meta && p.bom_meta.product_type_name) || "";
		}
		const idx = state.rows.findIndex((r) => r && r.id === rowId);
		if (idx >= 0) state.rows[idx] = next;
		state.active_id = next.id;
		touch(state);
		render_header(state);
		render_tiles(state);
		render_summary(state);
		render_totals_bar(state);
		render_detail(state);
		if (next.calc_status === "priced") {
			notify(__("Đã cập nhật sản phẩm với tham số và giá mới."), "green");
			// Hộp thoại dùng chung tính với bối cảnh mặc định của máy chủ; tính
			// lại nền theo Bảng giá/Loại tiền đang chọn để giá dòng khớp đầu trang.
			recalc_row(state, next.id, { quiet: true, background: true });
		} else {
			notify(__("Đã cập nhật sản phẩm nhưng cần kiểm tra: {0}", [
				next.note || __("xem ghi chú của sản phẩm"),
			]), "orange");
		}
	}

	// ══════════════════════════════════════════════════════════════════
	// Nghiệp vụ: tính lại, xoá, ảnh, biến mở rộng, nháp, tạo báo giá
	// ══════════════════════════════════════════════════════════════════
	function select_row(state, rowId) {
		const row = row_by_id(state, rowId);
		if (!row) return;
		state.active_id = row.id;
		state.bom = row.al_bom || "";
		state.bomVersion = row.al_bom_version || "";
		render_tiles(state);
		render_detail(state);
		render_summary(state);
	}

	function replace_row_object(state, updated) {
		const idx = state.rows.findIndex((r) => r && r.id === updated.id);
		if (idx >= 0) state.rows[idx] = updated;
		if (state.active_id === updated.id) {
			state.bom = updated.al_bom || "";
			state.bomVersion = updated.al_bom_version || "";
		}
	}

	function preview_params_for(state, row) {
		const vars = row_vars(row);
		const cached = state.meta_cache && state.meta_cache[meta_key_for(row)];
		const active = active_row(state);
		const use_active = active && active.id === row.id;
		const meta = cached ? (cached.meta || {}) : (use_active ? (state.meta || {}) : {});
		const config = cached ? (cached.config || {}) : (use_active ? (state.bomConfig || {}) : {});
		return {
			vars: vars,
			params_text: logic.params_text_from_vars(vars, Array.isArray(meta.variables) ? meta.variables : [], state.color_names || {}),
			params: {
				al_bom: row.al_bom || "",
				al_bom_version: row.al_bom_version || config.current_version || "",
				al_bom_vars: JSON.stringify(vars),
				item_code: row.item_code || row.product_code || config.item_code || meta.item_code || "",
				item_name: row.product_name || config.item_name || meta.item_name || "",
				parent: "new-pricing-center",
				parenttype: "Quotation",
				qty: _num(row.qty) > 0 ? _num(row.qty) : 1,
				uom: row.uom || config.uom || meta.uom || "",
			},
		};
	}

	function recalc_row(state, rowId, opts) {
		const o = opts || {};
		const row = row_by_id(state, rowId) || (o.row || null);
		if (!row) return;
		if (!o.background && state.active_busy) return;
		if (!row.al_bom) {
			if (!o.quiet) notify(__("Sản phẩm chưa chọn BOM. Chọn BOM trong khối Chi tiết rồi thử lại."), "orange");
			return;
		}
		const cached_meta = state.meta_cache && state.meta_cache[meta_key_for(row)];
		if (!cached_meta && !o._meta_loaded
			&& typeof frappe !== "undefined" && typeof frappe.call === "function") {
			fetch_row_meta(state, row, (entry) => {
				if (!entry) {
					if (!o.quiet) {
						notify(__("Chưa nạp được cấu hình BOM nên chưa tính được giá. Kiểm tra quyền xem BOM rồi thử lại."), "orange");
					}
					return;
				}
				recalc_row(state, row.id, Object.assign({}, o, { _meta_loaded: true }));
			});
			return;
		}
		const built = preview_params_for(state, row);
		if (!built.params.item_code) {
			if (!o.quiet) notify(__("BOM chưa gắn sản phẩm đại diện nên chưa tính được giá. Nhờ quản trị gắn sản phẩm đại diện cho BOM rồi thử lại."), "orange");
			return;
		}
		if (!row.al_bom_version && built.params.al_bom_version) {
			row.al_bom_version = built.params.al_bom_version;
		}
		const request_sig = JSON.stringify([
			built.params.al_bom || "", built.params.al_bom_version || "", built.vars,
			_num(built.params.qty) > 0 ? _num(built.params.qty) : 1,
			built.params.uom || "", built.params.item_code || "",
		]);
		const sig_of = (r) => JSON.stringify([
			(r && r.al_bom) || "", (r && r.al_bom_version) || "", row_vars(r),
			_num(r && r.qty) > 0 ? _num(r.qty) : 1,
			(r && r.uom) || "", (r && (r.item_code || r.product_code)) || "",
		]);
		const is_active = (active_row(state) || {}).id === row.id;
		if (!o.background) {
			state.active_busy = true;
			render_detail_header(state);
		}
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			if (!o.background) {
				state.active_busy = false;
				render_detail_header(state);
			}
			if (!o.quiet) notify(__("Chưa kết nối được máy chủ. Tải lại trang rồi thử lại."), "red");
			return;
		}
		frappe.call({
			method: "alumglass.api.pricing_center.preview_bom_pricing",
			args: {
				params: JSON.stringify(built.params),
				price_list: state.price_list || "",
				currency: state.currency || "",
			},
			callback: (r) => {
				if (!o.background) state.active_busy = false;
				const current = row_by_id(state, row.id) || row;
				// Người dùng đã đổi tham số/số lượng trong lúc tính ⇒ bỏ kết quả cũ.
				if (sig_of(current) !== request_sig) return;
				const result = r && r.message;
				const updated = logic.row_with_result(current, result, {
					vars: built.vars,
					params_text: built.params_text,
				});
				updated.item_code = updated.item_code || built.params.item_code;
				updated.product_code = updated.product_code || updated.item_code;
				updated.al_bom_version = updated.al_bom_version || built.params.al_bom_version;
				updated._auto_calc_key = meta_key_for(updated);
				replace_row_object(state, updated);
				touch(state);
				render_header(state);
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				if (is_active) render_detail(state);
				else if ((state.rows || []).length) render_detail_header(state);
				if (o.quiet) return;
				if (updated.calc_status === "priced") {
					notify(__("Đã tính lại giá cho «{0}»: {1}", [
						updated.product_name || updated.item_code || __("sản phẩm"),
						logic.format_money(updated.unit_price),
					]), "green");
				} else {
					notify(__("Chưa tính được giá: {0}", [
						updated.note || __("xem ghi chú của sản phẩm cần kiểm tra"),
					]), "orange");
				}
			},
			error: (err) => {
				if (!o.background) state.active_busy = false;
				const current = row_by_id(state, row.id) || row;
				if (sig_of(current) !== request_sig) return;
				const updated = logic.row_with_result(current, null, {
					error: logic.server_error_message(err, __("Không tính lại được giá — kiểm tra mạng rồi thử lại.")),
				});
				updated._auto_calc_key = meta_key_for(updated);
				replace_row_object(state, updated);
				touch(state);
				render_header(state);
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				if (is_active) render_detail(state);
				if (!o.quiet) notify(updated.note || __("Không tính lại được giá."), "orange");
			},
		});
	}

	function recalc_active_row(state) {
		const row = active_row(state);
		if (!row) return;
		recalc_row(state, row.id, {});
	}

	function maybe_auto_recalc_row(state, row) {
		if (!row || row.calc_status === "priced" || row.stale) return;
		if (!row.al_bom || state.active_busy || state.recalc_busy) return;
		const key = meta_key_for(row);
		const cached = state.meta_cache && state.meta_cache[key];
		if (!cached) return;
		const meta = cached.meta || {};
		const vars = row_vars(row);
		if (!logic.vars_ready(Array.isArray(meta.variables) ? meta.variables : [], vars)) return;
		const guard = "auto:" + key;
		if (row._auto_calc_key === guard || row._auto_calc_key === key) return;
		row._auto_calc_key = guard;
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		recalc_row(state, row.id, { quiet: true, background: true });
	}

	function maybe_auto_recalc_all(state) {
		(state.rows || []).forEach((row) => maybe_auto_recalc_row(state, row));
	}

	function update_recalc_all_ui(state) {
		const $btn = $(state.page.main).find('[data-action="recalc-all"]');
		if (!$btn.length) return;
		if (state.recalc_busy) {
			if (state.recalc_loading) {
				$btn.prop("disabled", true).text(__("Đang nạp cấu hình sản phẩm…"));
				return;
			}
			const total = _num(state.recalc_total);
			const done = Math.min(_num(state.recalc_done), total);
			$btn.prop("disabled", true).text(__("Đang tính lại {0}/{1} sản phẩm…", [done, total]));
		} else {
			$btn.prop("disabled", false).text(__("Tính lại tất cả"));
		}
	}

	function recalc_all_rows(state) {
		if (state.recalc_busy) return;
		const rows = state.rows || [];
		if (!rows.length) {
			notify(__("Chưa có sản phẩm nào để tính lại giá."), "orange");
			return;
		}
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			notify(__("Chưa kết nối được máy chủ. Tải lại trang rồi thử lại."), "red");
			return;
		}
		const ids = rows.map((r) => r && r.id).filter(Boolean);
		state.recalc_busy = true;
		state.recalc_total = ids.length;
		state.recalc_done = 0;
		touch(state);
		update_recalc_all_ui(state);
		render_header(state);
		let index = 0;
		let priced = 0;
		let failed = 0;
		const meta_loaded_once = {};
		const finish = () => {
			state.recalc_busy = false;
			state.recalc_loading = false;
			state.recalc_done = ids.length;
			render_all(state);
			update_recalc_all_ui(state);
			const t = logic.compute_totals(state.rows, state.vat_rate);
			if (failed || t.unpriced_count) {
				notify(__("Đã tính lại: {0} sản phẩm có giá, {1} sản phẩm cần kiểm tra — mở sản phẩm cần kiểm tra để xem lý do.", [
					t.priced_count, t.unpriced_count,
				]), "orange");
			} else {
				notify(__("Đã tính lại giá cho {0} sản phẩm.", [priced || t.priced_count]), "green");
			}
		};
		const next_step = () => {
			if (index >= ids.length) { finish(); return; }
			state.recalc_done = index;
			update_recalc_all_ui(state);
			const id = ids[index++];
			const row = row_by_id(state, id);
			if (!row) { next_step(); return; }
			if (!row.al_bom) {
				const updated = logic.row_with_result(row, null, {
					error: __("Sản phẩm chưa chọn BOM — chọn BOM rồi bấm «Tính lại»."),
				});
				replace_row_object(state, updated);
				failed += 1;
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				next_step();
				return;
			}
			// Dòng chưa có meta trong cache ⇒ nạp trước rồi mới tính; ⛔ gửi
			// params thiếu biến mặc định (OFFSET_FIXED, biến nhóm chọn…).
			const cached_meta = state.meta_cache && state.meta_cache[meta_key_for(row)];
			if (!cached_meta) {
				if (!meta_loaded_once[id]) {
					meta_loaded_once[id] = true;
					index -= 1;
					state.recalc_loading = true;
					update_recalc_all_ui(state);
					fetch_row_meta(state, row, () => {
						state.recalc_loading = false;
						update_recalc_all_ui(state);
						next_step();
					});
					return;
				}
				const updated = logic.row_with_result(row, null, {
					error: __("Chưa nạp được cấu hình BOM nên chưa tính được giá. Kiểm tra quyền xem BOM rồi bấm «Tính lại»."),
				});
				replace_row_object(state, updated);
				failed += 1;
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				next_step();
				return;
			}
			const built = preview_params_for(state, row);
			if (!built.params.item_code) {
				const updated = logic.row_with_result(row, null, {
					error: __("BOM chưa gắn sản phẩm đại diện nên chưa tính được giá."),
				});
				replace_row_object(state, updated);
				failed += 1;
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				next_step();
				return;
			}
			if (!row.al_bom_version && built.params.al_bom_version) {
				row.al_bom_version = built.params.al_bom_version;
			}
			frappe.call({
				method: "alumglass.api.pricing_center.preview_bom_pricing",
				args: {
					params: JSON.stringify(built.params),
					price_list: state.price_list || "",
					currency: state.currency || "",
				},
				callback: (r) => {
					const current = row_by_id(state, id) || row;
					const updated = logic.row_with_result(current, r && r.message, {
						vars: built.vars,
						params_text: built.params_text,
					});
					updated.item_code = updated.item_code || built.params.item_code;
					updated.product_code = updated.product_code || updated.item_code;
					replace_row_object(state, updated);
					if (updated.calc_status === "priced") priced += 1; else failed += 1;
					render_tiles(state);
					render_summary(state);
					render_totals_bar(state);
					render_header(state);
					next_step();
				},
				error: (err) => {
					const current = row_by_id(state, id) || row;
					const updated = logic.row_with_result(current, null, {
						error: logic.server_error_message(err, __("Không tính lại được giá — kiểm tra mạng rồi thử lại.")),
					});
					replace_row_object(state, updated);
					failed += 1;
					render_tiles(state);
					render_summary(state);
					render_totals_bar(state);
					next_step();
				},
			});
		};
		next_step();
	}

	function on_line_edit(state, field, lineIndex, value) {
		const row = active_row(state);
		if (!row) return;
		const updated = logic.apply_line_edit(row, lineIndex, field, value);
		if (updated === row) return;
		replace_row_object(state, updated);
		touch(state);
		render_detail_body(state);
		render_tiles(state);
		render_summary(state);
		render_totals_bar(state);
		render_header(state);
	}

	function delete_row(state, rowId) {
		const row = row_by_id(state, rowId);
		if (!row) return;
		const label = row.product_name || row.item_code || __("sản phẩm này");
		confirm_action(__("Xoá sản phẩm «{0}» khỏi báo giá?", [label]), () => {
			state.rows = state.rows.filter((r) => r && r.id !== rowId);
			if (state.active_id === rowId) {
				state.active_id = state.rows.length ? state.rows[0].id : "";
			}
			touch(state);
			render_all(state);
			notify(__("Đã xoá sản phẩm khỏi báo giá."), "blue");
		});
	}

	function copy_active_price(state) {
		const row = active_row(state);
		if (!row || row.calc_status !== "priced" || row.stale) {
			notify(__("Sản phẩm chưa có giá hợp lệ để sao chép."), "orange");
			return;
		}
		const text = logic.format_money(row.unit_price);
		const fallback = () => {
			try {
				const $tmp = $('<textarea style="position:fixed;left:-9999px;"></textarea>').val(text).appendTo("body");
				$tmp[0].select();
				document.execCommand("copy");
				$tmp.remove();
				notify(__("Đã sao chép giá: {0}", [text]), "green");
			} catch (e) {
				notify(__("Không sao chép được. Giá sản phẩm: {0}", [text]), "blue");
			}
		};
		if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
			navigator.clipboard.writeText(text).then(
				() => notify(__("Đã sao chép giá: {0}", [text]), "green"),
				fallback
			);
		} else {
			fallback();
		}
	}

	function reset_system_defaults(state) {
		const row = active_row(state);
		if (!row) return;
		const sysVars = state.detail_system_vars || [];
		if (!sysVars.length) {
			notify(__("BOM này không có biến hệ thống để khôi phục."), "blue");
			return;
		}
		const vars = row_vars(row);
		sysVars.forEach((v) => {
			const ctrl = state.detail_controls["sys:" + v.var_name];
			const def = v.default_value === undefined || v.default_value === null ? "" : v.default_value;
			if (ctrl) {
				if (ctrl.__al_select) set_control(ctrl, ctrl.__al_select.toLabel(def));
				else set_control(ctrl, def);
			}
			if (_has_value(def)) vars[v.var_name] = def; else delete vars[v.var_name];
		});
		save_row_vars(row, vars);
		row.params_text = logic.params_text_from_vars(vars, (state.meta && state.meta.variables) || [], state.color_names || {});
		mark_row_stale(state, row);
		notify(__("Đã khôi phục mặc định biến hệ thống — bấm «Tính lại» để cập nhật giá."), "blue");
	}

	function change_row_image(state, rowId) {
		const row = row_by_id(state, rowId);
		if (!row) return;
		if (!frappe.ui || typeof frappe.ui.FileUploader !== "function") {
			notify(__("Chưa nạp được trình tải ảnh. Tải lại trang rồi thử lại."), "orange");
			return;
		}
		new frappe.ui.FileUploader({
			allow_multiple: false,
			on_success: (file) => {
				const url = file && (file.file_url || file.name || "");
				if (!url) return;
				row.item_image = url;
				touch(state);
				render_tiles(state);
				render_detail_header(state);
				render_summary(state);
				notify(__("Đã cập nhật ảnh sản phẩm."), "green");
			},
		});
	}

	function clear_row_image(state, rowId) {
		const row = row_by_id(state, rowId);
		if (!row) return;
		row.item_image = "";
		touch(state);
		render_tiles(state);
		render_detail_header(state);
		render_summary(state);
		notify(__("Đã xoá ảnh sản phẩm."), "blue");
	}

	function add_extra_var(state) {
		const row = active_row(state);
		if (!row) return;
		if (typeof frappe.prompt !== "function") {
			notify(__("Chưa nạp được hộp thoại nhập. Tải lại trang rồi thử lại."), "orange");
			return;
		}
		frappe.prompt([
			{ fieldname: "var_name", fieldtype: "Data", label: __("Tên biến"), reqd: 1 },
			{
				fieldname: "var_type", fieldtype: "Select", label: __("Kiểu"),
				options: "Chữ\nSố lẻ\nSố nguyên\nCó/Không", default: "Chữ",
			},
			{ fieldname: "var_value", fieldtype: "Data", label: __("Giá trị"), reqd: 1 },
		], (values) => {
			const name = String((values && values.var_name) || "").trim();
			if (!name) return;
			let val = values.var_value;
			if (values.var_type === "Số lẻ" || values.var_type === "Số nguyên") {
				const n = _num(val);
				val = values.var_type === "Số nguyên" ? Math.round(n) : n;
			} else if (values.var_type === "Có/Không") {
				const t = String(val || "").trim().toLowerCase();
				val = (t === "1" || t === "true" || t === "có" || t === "co" || t === "yes");
			}
			const vv = row_vars(row);
			const em = (vv.extra_vars && typeof vv.extra_vars === "object" && !Array.isArray(vv.extra_vars))
				? Object.assign({}, vv.extra_vars) : {};
			em[name] = val;
			vv.extra_vars = em;
			save_row_vars(row, vv);
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			render_extra_vars(state, row, vv);
			mark_row_stale(state, row);
			notify(__("Đã thêm biến mở rộng «{0}».", [name]), "blue");
		}, __("Thêm biến mở rộng"), __("Thêm"));
	}

	// ── Lưu / khôi phục nháp trang ────────────────────────────────────
	function save_draft(state, show_message) {
		sync_quote_state_from_controls(state);
		const write_draft = (compact) => {
			localStorage.setItem(ns.DRAFT_KEY, logic.serialize_draft(state, { compact: compact }));
		};
		try {
			write_draft(false);
			state.dirty = false;
			hide_draft_banner(state);
			if (show_message !== false) notify(__("Đã lưu nháp trang trên máy này."), "green");
		} catch (e) {
			const quota = !!(e && (e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014));
			if (quota) {
				try {
					write_draft(true);
					state.dirty = false;
					hide_draft_banner(state);
					if (show_message !== false) {
						notify(__("Đã lưu nháp bản gọn trên máy này (không kèm kết quả chi tiết vật tư do bộ nhớ trình duyệt đầy). Bấm «Tính lại» để xem lại chi tiết."), "orange");
					}
					return;
				} catch (e2) {
					notify(__("Không lưu được nháp: bộ nhớ trình duyệt đã đầy. Bỏ bớt sản phẩm hoặc tạo báo giá rồi thử lại."), "orange");
					return;
				}
			}
			notify(__("Không lưu được nháp: trình duyệt đang chặn lưu dữ liệu trang. Cho phép lưu dữ liệu trang web rồi thử lại."), "orange");
		}
	}

	function show_draft_banner(state, saved_at) {
		const $banner = $(state.page.main).find('[data-role="draft_banner"]');
		if (!$banner.length) return;
		const when = logic.draft_time_text(saved_at);
		const message = when
			? __("Đã khôi phục bản nháp lúc {0}.", [when])
			: __("Đã khôi phục bản nháp đã lưu trên máy này.");
		$banner.html(`<div class="al-pc-draft-banner">
			<span>${esc(message)}</span>
			<button type="button" class="btn btn-xs btn-default" data-action="discard-draft">${esc(__("Bỏ bản nháp"))}</button>
		</div>`);
	}

	function hide_draft_banner(state) {
		$(state.page.main).find('[data-role="draft_banner"]').empty();
	}

	function normalize_loaded_row(raw) {
		const r = raw && typeof raw === "object" ? raw : {};
		const vars = _parse_vars(r.vars !== undefined ? r.vars : r.al_bom_vars);
		const product_name = String(r.product_name || r.item_name || r.item_code || __("Sản phẩm"));
		let result = r.result && typeof r.result === "object" ? r.result : null;
		if (!result && r.al_bom_result) {
			result = _parse_vars(r.al_bom_result);
			if (!result || !Object.keys(result).length) result = null;
		}
		const result_json = result ? JSON.stringify(result) : String(r.al_bom_result || "");
		return Object.assign({}, r, {
			id: r.id || ("row-" + Date.now() + "-" + Math.floor(Math.random() * 100000)),
			product_name: product_name,
			item_code: r.item_code || r.product_code || "",
			product_code: r.product_code || r.item_code || "",
			customer_product_code: String(r.customer_product_code || r.customer_item_code || ""),
			customer_product_code_auto: r.customer_product_code_auto !== undefined
				? !!r.customer_product_code_auto
				: !String(r.customer_product_code || r.customer_item_code || "").trim(),
			description: String(r.description || product_name),
			qty: _num(r.qty) > 0 ? _num(r.qty) : 1,
			uom: String(r.uom || ""),
			item_image: String(r.item_image || r.image || ""),
			calc_status: r.calc_status || (result ? "priced" : "unpriced"),
			note: String(r.note || ""),
			stale: !!r.stale,
			sizes: Array.isArray(r.sizes) ? r.sizes : [],
			vars: vars,
			al_bom_vars: JSON.stringify(vars),
			al_bom_result: result_json,
			result: result,
			unit_price: r.unit_price !== undefined ? _num(r.unit_price) : (result ? _num((result.gia_ban !== undefined ? result.gia_ban : result.gia_vat)) : 0),
			amount: r.amount !== undefined ? _num(r.amount) : _num(r.unit_price) * (_num(r.qty) > 0 ? _num(r.qty) : 1),
		});
	}

	function restore_draft(state) {
		if (state.draft_loaded) return;
		state.draft_loaded = true;
		let raw = null;
		try { raw = localStorage.getItem(ns.DRAFT_KEY); } catch (e) { raw = null; }
		if (!raw) return;
		const draft = logic.normalize_draft(raw);
		if (!draft) return;
		state.bom = draft.bom;
		state.bomVersion = draft.bomVersion;
		state.rows = (draft.rows || []).map(normalize_loaded_row);
		state.active_id = draft.active_id && state.rows.some((r) => r.id === draft.active_id)
			? draft.active_id : (state.rows.length ? state.rows[0].id : "");
		state.customer = draft.customer;
		state.customer_name = draft.customer_name;
		state.customer_display = draft.customer_name || draft.customer;
		state.contact_person = draft.contact_person;
		state.contact_display = draft.contact_display;
		state.contact_mobile = draft.contact_mobile;
		state.contact_email = draft.contact_email;
		state.prepared_by = draft.prepared_by || state.prepared_by || "";
		state.prepared_by_name = draft.prepared_by_name || state.prepared_by_name || state.prepared_by;
		state.quote_date = draft.quote_date || state.quote_date;
		state.validity_days = _num(draft.validity_days) || 0;
		state.valid_till_touched = !!draft.valid_till_touched;
		state.valid_till = draft.valid_till || (state.validity_days > 0
			? logic.valid_till_from(state.quote_date, state.validity_days) : "");
		state.project = draft.project;
		state.project_display = draft.project_display;
		state.customer_address = draft.customer_address;
		state.address_display = draft.address_display;
		state.price_list = draft.price_list;
		state.currency = draft.currency || state.currency;
		state.currency_touched = !!draft.currency_touched;
		state.payment_terms = draft.payment_terms;
		state.payment_terms_template = draft.payment_terms_template || "";
		state.taxes_and_charges = draft.taxes_and_charges || "";
		state.vat_rate = draft.vat_rate;
		state.note = draft.note;
		set_control(state.controls.customer, state.customer);
		set_control(state.controls.contact_person, state.contact_person);
		set_control(state.controls.contact_mobile, state.contact_mobile);
		set_control(state.controls.contact_email, state.contact_email);
		set_control(state.controls.prepared_by, state.prepared_by);
		set_control(state.controls.quote_date, state.quote_date);
		set_control(state.controls.valid_till, state.valid_till);
		set_control(state.controls.project, state.project);
		set_control(state.controls.customer_address, state.customer_address);
		set_control(state.controls.price_list, state.price_list);
		set_control(state.controls.currency, state.currency);
		set_tax_template_control(state, state.taxes_and_charges);
		set_payment_terms_control(state, state.payment_terms_template);
		set_control(state.controls.quote_status, state.quote_display);
		$(state.page.main).find('[data-role="quote_note"]').val(state.note || "");
		refresh_quote_notes(state);
		if (state.active_id && state.rows.length) {
			const row = row_by_id(state, state.active_id);
			if (row) { state.bom = row.al_bom || state.bom; state.bomVersion = row.al_bom_version || ""; }
		}
		show_draft_banner(state, draft.saved_at);
		state.dirty = false;
		if ((state.rows || []).length) {
			preload_rows_meta(state, state.rows, (loaded) => {
				render_all(state);
				maybe_auto_recalc_all(state);
				const total = (state.rows || []).length;
				const missing = Math.max(total - _num(loaded), 0);
				if (missing > 0) {
					notify(__("Đã khôi phục bản nháp nhưng chưa nạp được cấu hình cho {0} sản phẩm nên tham số mặc định và giá có thể chưa đủ. Kiểm tra quyền xem BOM và cấu hình BOM rồi thử lại.", [
						missing,
					]), "orange");
				}
			});
		} else {
			render_all(state);
		}
	}

	function reset_page_fields(state, clear_draft) {
		if (clear_draft) {
			try { localStorage.removeItem(ns.DRAFT_KEY); } catch (e) { /* bỏ qua */ }
		}
		const today = today_str();
		state.rows = [];
		state.active_id = "";
		state.bom = "";
		state.bomVersion = "";
		state.meta = null;
		state.bomConfig = null;
		state.var_meta = null;
		state.meta_cache = {};
		state.meta_loading_key = "";
		state.meta_error = "";
		state.meta_seq = 0;
		state.color_names = {};
		state.color_pending = {};
		state.recalc_busy = false;
		state.recalc_loading = false;
		state.recalc_total = 0;
		state.recalc_done = 0;
		state.created_quotation = "";
		state.quote_number = "";
		state.loaded_quotation = "";
		state.loaded_banner = "";
		state.customer = "";
		state.customer_name = "";
		state.customer_display = "";
		state.contact_person = "";
		state.contact_display = "";
		state.contact_mobile = "";
		state.contact_email = "";
		state.prepared_by = "";
		state.prepared_by_name = "";
		state.quote_date = today;
		state.validity_days = 0;
		state.valid_till_touched = false;
		state.valid_till = "";
		state.project = "";
		state.project_display = "";
		state.customer_address = "";
		state.address_display = "";
		state.price_list = "";
		state.currency = "";
		state.currency_touched = false;
		state.taxes_and_charges = "";
		state.payment_terms_template = "";
		state.payment_terms = "";
		state.note = "";
		state.vat_rate = null;
		state.cost_labels = {};
		state.bucket_labels = {};
		state.bucket_meta = [];
		state.quote_display = __("Nháp — chưa lưu");
		state.detail_controls = {};
		state.detail_tab = "lines";
		state.dirty = false;
		set_control(state.controls.customer, "");
		set_control(state.controls.contact_person, "");
		set_control(state.controls.contact_mobile, "");
		set_control(state.controls.contact_email, "");
		set_control(state.controls.prepared_by, "");
		set_control(state.controls.quote_date, state.quote_date);
		set_control(state.controls.valid_till, "");
		set_control(state.controls.project, "");
		set_control(state.controls.customer_address, "");
		set_control(state.controls.price_list, "");
		set_control(state.controls.currency, "");
		set_tax_template_control(state, "");
		set_payment_terms_control(state, "");
		set_control(state.controls.quote_status, state.quote_display);
		$(state.page.main).find('[data-role="quote_note"]').val("");
		hide_draft_banner(state);
		render_all(state);
		load_quote_defaults(state);
	}

	function discard_draft(state) {
		confirm_action(__("Bỏ bản nháp đã khôi phục và xoá dữ liệu đang điền trên trang?"), () => {
			reset_page_fields(state, true);
			notify(__("Đã bỏ bản nháp."), "blue");
		});
	}

	function reset_page(state) {
		confirm_action(__("Làm mới trang và xoá toàn bộ dữ liệu đang điền? Bản nháp đã lưu trên máy cũng bị xoá."), () => {
			reset_page_fields(state, true);
			notify(__("Đã làm mới trang."), "blue");
		});
	}

	function create_quotation(state) {
		if (state.busy) return;
		if (state.created_quotation) {
			notify(__("Báo giá {0} đã được tạo. Mở phiếu đó để xem hoặc bấm «Làm mới» nếu muốn tạo báo giá khác.", [
				state.created_quotation,
			]), "blue");
			return;
		}
		sync_quote_state_from_controls(state);
		const error = logic.validate_before_create(state);
		if (error) {
			if (frappe.msgprint) {
				frappe.msgprint({ title: __("Chưa thể tạo báo giá"), message: esc(error), indicator: "orange" });
			} else {
				notify(error, "orange");
			}
			return;
		}
		const payload = logic.build_create_payload(state);
		state.busy = true;
		render_summary(state);
		const $btns = $(state.page.main).find('[data-action="create-quote"]');
		$btns.prop("disabled", true);
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			state.busy = false;
			$btns.prop("disabled", false);
			render_summary(state);
			notify(__("Chưa kết nối được máy chủ. Tải lại trang rồi thử lại."), "red");
			return;
		}
		frappe.call({
			method: "alumglass.api.pricing_center.create_quotation_from_rows",
			args: {
				customer: payload.customer,
				transaction_date: payload.transaction_date,
				valid_till: payload.valid_till,
				note: payload.note,
				vat_rate: payload.vat_rate,
				rows: JSON.stringify(payload.rows),
				payment_terms: payload.payment_terms,
				project: payload.project,
				contact_person: payload.contact_person,
				contact_mobile: payload.contact_mobile,
				contact_email: payload.contact_email,
				customer_address: payload.customer_address,
				price_list: payload.price_list,
				currency: payload.currency,
				prepared_by: payload.prepared_by,
				taxes_and_charges: payload.taxes_and_charges,
				payment_terms_template: payload.payment_terms_template,
			},
			callback: (r) => {
				state.busy = false;
				$btns.prop("disabled", false);
				const name = r && r.message && r.message.quotation;
				if (!name) {
					render_summary(state);
					notify(__("Chưa tạo được báo giá. Kiểm tra lại thông tin rồi thử lại."), "red");
					return;
				}
				try { localStorage.removeItem(ns.DRAFT_KEY); } catch (e) { /* bỏ qua */ }
				state.dirty = false;
				hide_draft_banner(state);
				state.created_quotation = name;
				state.loaded_quotation = "";
				state.loaded_banner = "";
				state.quote_number = name;
				state.quote_display = __("Đã tạo báo giá {0}", [name]);
				set_control(state.controls.quote_status, state.quote_display);
				render_header(state);
				render_summary(state);
				sync_create_quote_buttons(state);
				notify(__("Đã tạo báo giá nháp {0}.", [name]), "green");
				if (typeof frappe.set_route === "function") {
					frappe.set_route("Form", "Quotation", name);
				} else {
					window.location.href = "/app/quotation/" + encodeURIComponent(name);
				}
			},
			error: (err) => {
				state.busy = false;
				$btns.prop("disabled", false);
				render_summary(state);
				const message = logic.server_error_message(err,
					__("Chưa tạo được báo giá. Kiểm tra lại kết nối rồi thử lại."));
				if (frappe.msgprint) {
					frappe.msgprint({ title: __("Chưa tạo được báo giá"), message: esc(message), indicator: "red" });
				} else {
					notify(message, "red");
				}
			},
		});
	}

	// ── Gắn sự kiện DOM ──────────────────────────────────────────────
	function toggle_all_sections(state) {
		state.all_collapsed = !state.all_collapsed;
		const $main = $(state.page.main);
		$main.find(".al-pc-card").toggleClass("is-collapsed", state.all_collapsed);
		$main.find("[data-action='toggle-all']").text(state.all_collapsed ? __("Mở rộng") : __("Thu gọn"));
		$main.find("[data-toggle-block]").text(state.all_collapsed ? __("Mở rộng") : __("Thu gọn"));
	}

	function toggle_detail_panel_from(state, $trigger) {
		const key = $trigger.attr("data-detail-toggle") || $trigger.attr("data-detail-toggle-head");
		if (!key) return;
		state.collapsed_panels = state.collapsed_panels || {};
		const collapsed = logic.toggle_collapsed(state.collapsed_panels, key);
		const $section = $trigger.closest("section.al-pc-panel");
		if (!$section.length) return;
		$section.toggleClass("is-collapsed", collapsed);
		$section.find("[data-detail-toggle-head]").attr("aria-expanded", collapsed ? "false" : "true");
		$section.find("[data-detail-toggle]").attr("aria-expanded", collapsed ? "false" : "true")
			.text(collapsed ? __("Mở rộng") : __("Thu gọn"));
	}

	function toggle_var_group_from(state, $trigger) {
		const key = $trigger.attr("data-group-toggle") || $trigger.attr("data-group-toggle-head");
		if (!key) return;
		state.collapsed_groups = state.collapsed_groups || {};
		const collapsed = logic.toggle_collapsed(state.collapsed_groups, key);
		const $head = $trigger.closest(".al-pc-var-group-head");
		if (!$head.length) return;
		$head.next(".al-pc-group-body").toggleClass("is-collapsed", collapsed);
		$head.attr("aria-expanded", collapsed ? "false" : "true");
		$head.find("[data-group-toggle]").attr("aria-expanded", collapsed ? "false" : "true")
			.text(collapsed ? "▸" : "▾");
	}

	function toggle_lines_group_from(state, $trigger) {
		const key = $trigger.attr("data-lines-group-toggle") || $trigger.attr("data-lines-group-toggle-head");
		if (!key) return;
		state.collapsed_groups = state.collapsed_groups || {};
		const collapsed = logic.toggle_collapsed(state.collapsed_groups, "lines:" + key);
		const $tbody = $trigger.closest("tbody.al-pc-lines-group");
		if (!$tbody.length) return;
		$tbody.toggleClass("is-collapsed", collapsed);
		$tbody.find(".al-pc-lines-group-head").attr("aria-expanded", collapsed ? "false" : "true");
		$tbody.find("[data-lines-group-toggle]").attr("aria-expanded", collapsed ? "false" : "true")
			.text(collapsed ? "▸" : "▾");
	}

	function toggle_analysis_from(state, $trigger) {
		const key = $trigger.attr("data-analysis-toggle") || $trigger.attr("data-analysis-toggle-head");
		if (!key) return;
		state.collapsed_panels = state.collapsed_panels || {};
		const collapsed = logic.toggle_collapsed(state.collapsed_panels, key);
		const $section = $trigger.closest(".al-pc-analysis-section");
		if (!$section.length) return;
		$section.toggleClass("is-collapsed", collapsed);
		$section.find(".al-pc-analysis-head").attr("aria-expanded", collapsed ? "false" : "true");
		$section.find("[data-analysis-toggle]").attr("aria-expanded", collapsed ? "false" : "true")
			.text(collapsed ? __("Mở rộng") : __("Thu gọn"));
	}

	function bind_events(state) {
		const $main = $(state.page.main);

		$main.off(".alpc");
		$main.on("click.alpc", "[data-action]", function (e) {
			e.preventDefault();
			const action = $(this).attr("data-action");
			if (action === "toggle-report-menu") {
				const $menu = $main.find('[data-role="report_menu"]');
				$menu.prop("hidden", !$menu.prop("hidden"));
				return;
			}
			if (action === "open-catalog") open_catalog(state);
			else if (action === "toggle-all") toggle_all_sections(state);
			else if (action === "reset-page") reset_page(state);
			else if (action === "save-draft") save_draft(state, true);
			else if (action === "create-quote") create_quotation(state);
			else if (action === "recalc-all") recalc_all_rows(state);
			else if (action === "discard-draft") discard_draft(state);
			else if (action === "open-quotation-picker") open_quotation_picker(state);
			else if (action === "export-quote") export_quote(state);
			else if (action === "open-loaded-quotation") open_loaded_quotation(state);
		});

		$main.on("click.alpc", "[data-report]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			$main.find('[data-role="report_menu"]').prop("hidden", true);
			open_report(state, $(this).attr("data-report"));
		});

		$main.on("click.alpc", function (e) {
			if (!$(e.target).closest(".al-pc-menu-wrap").length) {
				$main.find('[data-role="report_menu"]').prop("hidden", true);
			}
		});

		$main.on("click.alpc", "[data-toggle-block]", function (e) {
			e.preventDefault();
			const block = $(this).attr("data-toggle-block");
			const $card = $main.find('[data-block="' + block + '"]');
			const collapsed = !$card.hasClass("is-collapsed");
			$card.toggleClass("is-collapsed", collapsed);
			$(this).text(collapsed ? __("Mở rộng") : __("Thu gọn"));
		});

		$main.on("click.alpc", ".al-pc-tile", function (e) {
			if ($(e.target).closest("[data-tile-action], input, textarea, select, button, a, label, [data-tile-field]").length) return;
			select_row(state, $(this).attr("data-tile-id"));
		});
		$main.on("keydown.alpc", ".al-pc-tile", function (e) {
			if ($(e.target).closest("input, textarea, select, button, a, [data-tile-field]").length) return;
			if (e.key === "Enter" || e.key === " ") {
				e.preventDefault();
				select_row(state, $(this).attr("data-tile-id"));
			}
		});

		// Sửa nhanh trên thẻ sản phẩm: Mã KH + diễn giải đồng bộ với khối chi
		// tiết, bảng tổng hợp và dữ liệu gửi máy chủ.
		$main.on("input.alpc", "[data-tile-field]", function (e) {
			e.stopPropagation();
			const field = $(this).attr("data-tile-field");
			const rowId = $(this).attr("data-row-id");
			const row = row_by_id(state, rowId);
			if (!row) return;
			const typed = $(this).val() || "";
			if (field === "customer_product_code") {
				row.customer_product_code = typed === (row.item_code || row.product_code || "") ? "" : typed;
				row.customer_product_code_auto = !row.customer_product_code;
				const $detail = $main.find('[data-detail-field="customer_product_code"]');
				if ($detail.length && document.activeElement !== $detail[0]) {
					$detail.val(logic.effective_customer_code(row));
				}
				render_detail_header(state);
			} else if (field === "description") {
				row.description = typed;
				const $detail = $main.find('[data-detail-field="description"]');
				if ($detail.length && document.activeElement !== $detail[0]) {
					$detail.val(typed);
				}
				$(this).closest(".al-pc-tile").find(".al-pc-tile-desc").text(typed || row.product_name || "—").attr("title", typed);
				render_detail_header(state);
			}
			touch(state);
			render_summary(state);
			render_totals_bar(state);
		});

		// Thu gọn / mở rộng từng khối trong Chi tiết sản phẩm — cả hàng tiêu đề
		// bấm được (chuột hoặc Enter/Space), giữ nguyên nút trạng thái.
		$main.on("click.alpc", "[data-detail-toggle]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			toggle_detail_panel_from(state, $(this));
		});
		$main.on("click.alpc", "[data-group-toggle]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			toggle_var_group_from(state, $(this));
		});
		$main.on("click.alpc", "[data-lines-group-toggle]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			toggle_lines_group_from(state, $(this));
		});
		$main.on("click.alpc", "[data-analysis-toggle]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			toggle_analysis_from(state, $(this));
		});
		const headSelector = "[data-detail-toggle-head], [data-group-toggle-head], [data-lines-group-toggle-head], [data-analysis-toggle-head]";
		$main.on("click.alpc", headSelector, function (e) {
			if ($(e.target).closest("button, a, input, select, textarea").length) return;
			e.preventDefault();
			const $t = $(this);
			if ($t.is("[data-detail-toggle-head]")) toggle_detail_panel_from(state, $t);
			else if ($t.is("[data-group-toggle-head]")) toggle_var_group_from(state, $t);
			else if ($t.is("[data-lines-group-toggle-head]")) toggle_lines_group_from(state, $t);
			else toggle_analysis_from(state, $t);
		});
		$main.on("keydown.alpc", headSelector, function (e) {
			if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
			if ($(e.target).closest("button, a, input, select, textarea").length) return;
			e.preventDefault();
			$(this).trigger("click");
		});
		$main.on("click.alpc", "[data-tile-action]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			const action = $(this).attr("data-tile-action");
			const rowId = $(this).attr("data-row-id");
			if (action === "edit-desc") open_edit_description(state, rowId);
			else if (action === "change-image") change_row_image(state, rowId);
			else if (action === "delete-row") delete_row(state, rowId);
		});

		$main.on("click.alpc", "[data-detail-action]", function (e) {
			e.preventDefault();
			const action = $(this).attr("data-detail-action");
			const row = active_row(state);
			if (action === "recalc") recalc_active_row(state);
			else if (action === "open-dialog") open_dialog(state, row ? row.id : "");
			else if (action === "copy-price") copy_active_price(state);
			else if (action === "delete-row" && row) delete_row(state, row.id);
			else if (action === "reset-system") reset_system_defaults(state);
			else if (action === "change-image" && row) change_row_image(state, row.id);
			else if (action === "clear-image" && row) clear_row_image(state, row.id);
			else if (action === "retry-meta" && row) ensure_row_meta(state, row);
			else if (action === "add-extra-var") add_extra_var(state);
			else if (action === "show-bom-detail") open_bom_detail(state, row ? row.id : "");
		});

		$main.on("click.alpc", "[data-detail-tab]", function (e) {
			e.preventDefault();
			state.detail_tab = $(this).attr("data-detail-tab") || "lines";
			render_detail_tabs(state);
		});

		$main.on("click.alpc", "[data-summary-row]", function () {
			const id = $(this).attr("data-summary-row");
			if (id) select_row(state, id);
		});

		$main.on("change.alpc", "[data-line-edit]", function () {
			const field = $(this).attr("data-line-edit");
			const idx = Number($(this).attr("data-line-idx"));
			const value = field === "qty" ? _num($(this).val()) : $(this).val();
			on_line_edit(state, field, idx, value);
		});

		// Danh mục BOM: tìm kiếm, lọc động, chọn nhiều, thêm ngay, phân trang.
		$main.on("input.alpc", '[data-role="catalog_search"]', function () {
			state.catalog_search = $(this).val() || "";
			if (state.catalog_timer) clearTimeout(state.catalog_timer);
			state.catalog_timer = setTimeout(() => {
				state.catalog_page = 1;
				state.catalog = [];
				load_catalog(state);
			}, 250);
		});
		$main.on("change.alpc", "[data-catalog-check]", function (e) {
			e.stopPropagation();
			const idx = Number($(this).attr("data-catalog-check"));
			const item = (state.catalog || [])[idx];
			if (!item) return;
			const key = catalog_item_key(item, idx);
			state.catalog_selected = state.catalog_selected || {};
			if ($(this).prop("checked")) state.catalog_selected[key] = item;
			else delete state.catalog_selected[key];
			$(this).closest(".al-pc-catalog-card").toggleClass("is-selected", !!state.catalog_selected[key]);
			update_catalog_footer(state);
		});
		$main.on("click.alpc", "[data-catalog-pick]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			const idx = Number($(this).attr("data-catalog-pick"));
			add_catalog_item(state, (state.catalog || [])[idx]);
		});
		$main.on("click.alpc", "[data-catalog-card]", function (e) {
			if ($(e.target).closest("input, button, a, label").length) return;
			const idx = Number($(this).attr("data-catalog-card"));
			const item = (state.catalog || [])[idx];
			if (!item) return;
			const key = catalog_item_key(item, idx);
			state.catalog_selected = state.catalog_selected || {};
			const $chk = $(this).find("[data-catalog-check]");
			if (state.catalog_selected[key]) {
				delete state.catalog_selected[key];
				$chk.prop("checked", false);
				$(this).removeClass("is-selected");
			} else {
				state.catalog_selected[key] = item;
				$chk.prop("checked", true);
				$(this).addClass("is-selected");
			}
			update_catalog_footer(state);
		});
		$main.on("click.alpc", "[data-catalog-page]", function (e) {
			e.preventDefault();
			const page = Number($(this).attr("data-catalog-page"));
			if (!(page >= 1)) return;
			state.catalog_page = page;
			state.catalog = [];
			load_catalog(state);
		});

		// Hộp chọn báo giá đã lưu.
		$main.on("input.alpc", '[data-role="quotation_search"]', function () {
			state.quotation_search = $(this).val() || "";
			if (state.quotation_timer) clearTimeout(state.quotation_timer);
			state.quotation_timer = setTimeout(() => { load_quotation_list(state); }, 250);
		});
		$main.on("click.alpc", "[data-quotation-load]", function (e) {
			e.preventDefault();
			const name = $(this).attr("data-quotation-load");
			close_modal(state);
			confirm_load_quotation(state, name);
		});

		$main.on("click.alpc", "[data-modal-action]", function (e) {
			e.preventDefault();
			const action = $(this).attr("data-modal-action");
			if (action === "close") close_modal(state);
			else if (action === "print") print_modal(state);
			else if (action === "retry-report") open_report(state, state.modal_report_type);
			else if (action === "save-desc") save_edit_description(state);
			else if (action === "catalog-clear-selected") {
				state.catalog_selected = {};
				render_catalog_list(state);
			} else if (action === "catalog-add-selected") {
				const selected = state.catalog_selected || {};
				const items = Object.keys(selected)
					.map((k) => selected[k])
					.filter(Boolean);
				add_catalog_items(state, items, { clear_selected: true });
			}
		});

		$main.on("click.alpc", '[data-role="modal"]', function (e) {
			if (e.target === this) close_modal(state);
		});

		state._beforeunload = function (e) {
			if (!state.dirty) return undefined;
			e.preventDefault();
			e.returnValue = "";
			return "";
		};
		if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
			window.addEventListener("beforeunload", state._beforeunload);
		}
	}

	// ══════════════════════════════════════════════════════════════════
	// Vòng đời trang Frappe
	// ══════════════════════════════════════════════════════════════════
	frappe.pages["pricing-center"] = frappe.pages["pricing-center"] || {};
	frappe.pages["pricing-center"].on_page_load = function (wrapper) {
		const page = frappe.ui.make_app_page({
			parent: wrapper,
			title: __("Tính giá & lập báo giá"),
			single_column: true,
		});
		const state = new_state(page);
		wrapper.al_pricing_center = state;
		mount(state);
	};

	frappe.pages["pricing-center"].on_page_show = function (wrapper) {
		const state = wrapper.al_pricing_center;
		if (!state) return;
		restore_draft(state);
		ensure_color_names(state);
	};
})(frappe.pricing_center);
