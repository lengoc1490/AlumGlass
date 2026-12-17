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
				description: String(o.description !== undefined ? o.description : product_name),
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
				product_type: m.product_type_name || cfg.product_type_name || "",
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
			const raw_rate = _num(vat_rate);
			const vat_valid = raw_rate >= 0 && raw_rate <= 100;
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

		// Tiền VAT và tổng sau VAT của 1 dòng (chỉ dòng đã tính giá).
		row_vat_amount: function (row, vat_rate) {
			if (!row || row.calc_status !== "priced") return 0;
			const rate = _num(vat_rate);
			if (rate < 0 || rate > 100) return 0;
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

		// Tóm tắt nhóm chi phí từ kết quả engine (đồng bộ báo cáo phía máy chủ).
		summarize_cost: function (result) {
			const r = result || {};
			const ct = r.cost_template && typeof r.cost_template === "object" ? r.cost_template : {};
			const buckets = r.buckets && typeof r.buckets === "object" ? r.buckets : {};
			const pick = (keys) => {
				for (let i = 0; i < keys.length; i += 1) {
					const val = ct[keys[i]];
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
			if (material === null) material = sum_by((k) => k.indexOf("VL_") === 0);
			let labor = pick(["TONG_NC"]);
			if (labor === null) labor = sum_by((k) => k.indexOf("NC_") === 0 || k === "NC");
			let machine = pick(["TONG_MAY", "MAY"]);
			if (machine === null) machine = sum_by((k) => /^(MAY|MACHINE)/.test(k));
			let overhead = pick(["TONG_OH"]);
			if (overhead === null) overhead = sum_by((k) => k.indexOf("OH_") === 0 || k === "OH");
			let cost = pick(["GIA_THANH", "TONG_CHI_PHI", "TOTAL_COST"]);
			if (cost === null) cost = material + labor + machine + overhead;
			let sell = r.gia_ban !== undefined && r.gia_ban !== null && String(r.gia_ban).trim() !== ""
				? _num(r.gia_ban) : pick(["GIA_BAN", "GIA_VAT"]);
			if (sell === null) sell = cost;
			let profit = pick(["PROFIT", "LOI_NHUAN"]);
			if (profit === null) profit = sell - cost;
			return {
				material: material,
				labor: labor,
				machine: machine,
				overhead: overhead,
				cost: cost,
				profit: profit,
				sell: sell,
				has_machine: machine > 0 || ct.TONG_MAY !== undefined || ct.MAY !== undefined,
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
				rows: (s.rows || []).map((r) => {
					const vars = r.vars && typeof r.vars === "object" ? r.vars : _parse_vars(r.al_bom_vars);
					return {
						item_code: r.item_code || r.product_code || "",
						item_name: r.product_name || "",
						product_code: r.product_code || r.item_code || "",
						customer_product_code: r.customer_product_code || "",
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
				note: s.note || "",
				vat_rate: _num(s.vat_rate),
				currency: s.currency || "VND",
				price_list: s.price_list || "",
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
				validity_days: _num(s.validity_days) || 30,
				valid_till: s.valid_till || "",
				project: s.project || "",
				project_display: s.project_display || "",
				customer_address: s.customer_address || "",
				address_display: s.address_display || "",
				price_list: s.price_list || "",
				currency: s.currency || "",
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
				validity_days: _num(data.validity_days) > 0 ? _num(data.validity_days) : 30,
				valid_till: String(data.valid_till || ""),
				project: String(data.project || ""),
				project_display: String(data.project_display || ""),
				customer_address: String(data.customer_address || ""),
				address_display: String(data.address_display || ""),
				price_list: String(data.price_list || ""),
				currency: String(data.currency || ""),
				payment_terms: String(data.payment_terms || ""),
				note: String(data.note || ""),
				vat_rate: data.vat_rate === undefined || data.vat_rate === "" ? 10 : _num(data.vat_rate),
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

	function make_control(parent, df, onchange) {
		const ctrl = frappe.ui.form.make_control({ df: df, parent: parent[0], only_input: false });
		ctrl.make_input();
		ctrl.refresh();
		if (onchange && ctrl.$input) {
			ctrl.$input.on("change", onchange);
			// Ô Link chỉ bắn change sau khi chọn xong gợi ý.
			ctrl.$input.on("awesomplete-selectcomplete", onchange);
		}
		return ctrl;
	}

	function set_control(ctrl, value) {
		if (!ctrl || !ctrl.set_value) return;
		try { ctrl.set_value(value === undefined || value === null ? "" : value); } catch (e) { /* bỏ qua */ }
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
			rows: [],
			active_id: "",
			active_busy: false,
			detail_tab: "lines",
			detail_controls: {},
			detail_seq: 0,
			customer: "",
			customer_name: "",
			customer_display: "",
			contact_person: "",
			contact_display: "",
			contact_mobile: "",
			contact_email: "",
			quote_date: today,
			validity_days: 30,
			valid_till: logic.valid_till_from(today, 30),
			project: "",
			project_display: "",
			customer_address: "",
			address_display: "",
			price_list: "",
			currency: "VND",
			payment_terms: "",
			note: "",
			vat_rate: 10,
			quote_number: "",
			quote_display: __("Nháp — chưa lưu"),
			created_quotation: "",
			recalc_total: 0,
			recalc_done: 0,
			controls: {},
			catalog: [],
			catalog_loading: false,
			catalog_search: "",
			catalog_seq: 0,
			modal: null,
			modal_report_type: "",
			modal_busy: false,
			all_collapsed: false,
			draft_loaded: false,
			dirty: false,
			busy: false,
			recalc_busy: false,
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

		// Ngày báo giá
		const $date = add_cell();
		state.controls.quote_date = make_control($date, {
			fieldname: "quote_date", fieldtype: "Date", label: __("Ngày báo giá *"),
			default: state.quote_date,
		}, () => {
			state.quote_date = state.controls.quote_date.get_value() || "";
			state.valid_till = logic.valid_till_from(state.quote_date, state.validity_days);
			set_control(state.controls.valid_till, state.valid_till);
			touch(state);
			render_summary(state);
		});

		// Thời hạn hiệu lực
		const $validity = add_cell();
		state.controls.validity_days = make_control($validity, {
			fieldname: "validity_days", fieldtype: "Select",
			options: "15 ngày\n30 ngày\n45 ngày\n60 ngày",
			label: __("Hiệu lực báo giá"),
			default: "30 ngày",
		}, () => {
			const text = String(state.controls.validity_days.get_value() || "");
			const n = parseInt(text, 10) || 30;
			state.validity_days = n;
			state.valid_till = logic.valid_till_from(state.quote_date, n);
			set_control(state.controls.valid_till, state.valid_till);
			touch(state);
			render_summary(state);
		});

		// Ngày hiệu lực (tính tự động)
		const $valid = add_cell();
		state.controls.valid_till = make_control($valid, {
			fieldname: "valid_till", fieldtype: "Date", label: __("Hiệu lực đến"),
			read_only: 1,
		});

		// Công trình
		const $project = add_cell("al-pc-span-2");
		state.controls.project = make_control($project, {
			fieldname: "project", fieldtype: "Link", options: "Project",
			label: __("Công trình"),
		}, () => {
			const val = state.controls.project.get_value() || "";
			state.project = val;
			state.project_display = "";
			touch(state);
			if (val && frappe.db && frappe.db.get_value) {
				frappe.db.get_value("Project", val, ["project_name"], (r) => {
					if (state.project !== val) return;
					state.project_display = (r && r.project_name) || val;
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
						render_summary(state);
					});
			}
			render_summary(state);
		});

		// Bảng giá / tiền tệ (chỉ đọc — giá tính theo cấu hình bán hàng)
		const $pl = add_cell();
		state.controls.price_list = make_control($pl, {
			fieldname: "price_list", fieldtype: "Data", label: __("Bảng giá"),
			read_only: 1,
		});
		const $cur = add_cell();
		state.controls.currency = make_control($cur, {
			fieldname: "currency", fieldtype: "Data", label: __("Loại tiền"),
			read_only: 1,
		});

		// VAT
		const $vat = add_cell();
		state.controls.vat_rate = make_control($vat, {
			fieldname: "vat_rate", fieldtype: "Select",
			options: "0%\n5%\n8%\n10%",
			label: __("VAT (%)"),
			default: "10%",
		}, () => {
			state.vat_rate = sync_vat_rate(state);
			touch(state);
			render_summary(state);
			render_totals_bar(state);
			render_detail_header(state);
		});
		state.controls.vat_rate.$wrapper.append(
			`<div class="al-pc-field-error" data-role="vat_error"></div>`);

		// Trạng thái báo giá
		const $status = add_cell();
		state.controls.quote_status = make_control($status, {
			fieldname: "quote_status", fieldtype: "Data", label: __("Trạng thái báo giá"),
			read_only: 1,
		});

		// Điều khoản thanh toán
		const $terms = add_cell("al-pc-span-2");
		state.controls.payment_terms = make_control($terms, {
			fieldname: "payment_terms", fieldtype: "Data", label: __("Điều khoản thanh toán"),
		}, () => {
			state.payment_terms = state.controls.payment_terms.get_value() || "";
			touch(state);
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
		set_control(state.controls.quote_date, state.quote_date);
		set_control(state.controls.validity_days, (state.validity_days || 30) + " ngày");
		set_control(state.controls.valid_till, state.valid_till);
		set_control(state.controls.project, state.project);
		set_control(state.controls.customer_address, state.customer_address);
		set_control(state.controls.price_list, state.price_list);
		set_control(state.controls.currency, state.currency);
		set_vat_control(state, state.vat_rate);
		set_control(state.controls.quote_status, state.quote_display);
		set_control(state.controls.payment_terms, state.payment_terms);
		$grid.find('[data-role="quote_note"]').val(state.note || "");
	}

	function set_vat_control(state, value) {
		const ctrl = state.controls && state.controls.vat_rate;
		if (!ctrl) return;
		const rate = _num(value);
		const label = String(rate) + "%";
		const options = String((ctrl.df && ctrl.df.options) || "0%\n5%\n8%\n10%").split("\n");
		if (options.indexOf(label) < 0) {
			ctrl.df.options = options.concat([label]).join("\n");
			try { ctrl.refresh && ctrl.refresh(); } catch (e) { /* bỏ qua */ }
		}
		set_control(ctrl, label);
	}

	function sync_vat_rate(state) {
		const ctrl = state.controls && state.controls.vat_rate;
		if (ctrl && typeof ctrl.get_value === "function") {
			const raw = ctrl.get_value();
			if (raw === undefined || raw === null || String(raw).trim() === "") {
				state.vat_rate = 0;
			} else {
				state.vat_rate = _num(String(raw).replace("%", ""));
			}
		}
		return _num(state.vat_rate);
	}

	function sync_quote_state_from_controls(state) {
		const c = state.controls || {};
		if (c.customer && c.customer.get_value) state.customer = c.customer.get_value() || "";
		if (c.contact_person && c.contact_person.get_value) state.contact_person = c.contact_person.get_value() || "";
		if (c.contact_mobile && c.contact_mobile.get_value) state.contact_mobile = c.contact_mobile.get_value() || "";
		if (c.contact_email && c.contact_email.get_value) state.contact_email = c.contact_email.get_value() || "";
		if (c.quote_date && c.quote_date.get_value) state.quote_date = c.quote_date.get_value() || "";
		if (c.validity_days && c.validity_days.get_value) {
			const n = parseInt(String(c.validity_days.get_value() || ""), 10);
			if (n > 0) state.validity_days = n;
		}
		if (c.project && c.project.get_value) state.project = c.project.get_value() || "";
		if (c.customer_address && c.customer_address.get_value) state.customer_address = c.customer_address.get_value() || "";
		if (c.payment_terms && c.payment_terms.get_value) state.payment_terms = c.payment_terms.get_value() || "";
		state.vat_rate = sync_vat_rate(state);
		if (!state.valid_till) state.valid_till = logic.valid_till_from(state.quote_date, state.validity_days);
		const $note = $(state.page.main).find('[data-role="quote_note"]');
		if ($note.length) state.note = $note.val() || "";
	}

	function load_quote_defaults(state) {
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		frappe.call({
			method: "alumglass.api.pricing_center.get_quote_defaults",
			callback: (r) => {
				const d = (r && r.message) || {};
				if (d.currency && !state.currency) {
					state.currency = d.currency;
					set_control(state.controls.currency, state.currency);
				} else if (d.currency && state.currency === "VND") {
					state.currency = d.currency;
					set_control(state.controls.currency, state.currency);
				}
				if (d.price_list && !state.price_list) {
					state.price_list = d.price_list;
					set_control(state.controls.price_list, state.price_list);
				}
				if (d.price_list && !state.controls.price_list.get_value()) {
					set_control(state.controls.price_list, d.price_list);
				}
				if (d.bucket_labels && typeof d.bucket_labels === "object") {
					state.bucket_labels = Object.assign({}, state.bucket_labels || {}, d.bucket_labels);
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
				render_summary(state);
				render_totals_bar(state);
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
			} else if ($btn.closest(".al-pc-bottom-actions").length) {
				$btn.text(__("Tạo báo giá"));
			} else {
				$btn.text(__("Tạo báo giá"));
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
			const name = row.product_name || row.description || code;
			const desc = row.description || name;
			const dims = logic.row_dimensions_text(row) || "—";
			const statusText = row_status_text(row);
			const badge = row_status_badge_class(row);
			const priceHtml = priced ? esc(logic.format_money(row.unit_price)) : "—";
			const totalHtml = priced ? esc(logic.format_money(row.amount)) : "—";
			const bomText = [row.bom_code || row.al_bom || "—", row.al_bom_version || ""]
				.filter(Boolean).join(" · ");
			return `
				<div class="al-pc-tile ${row.id === activeId ? "is-active" : ""}" data-tile-id="${esc(row.id)}" role="button" tabindex="0" aria-pressed="${row.id === activeId ? "true" : "false"}">
					<div class="al-pc-tile-media">
						${image}
						<button type="button" class="al-pc-tile-imgbtn" data-tile-action="change-image" data-row-id="${esc(row.id)}" title="${esc(__("Đổi ảnh sản phẩm"))}">${esc(__("Ảnh"))}</button>
					</div>
					<div class="al-pc-tile-main">
						<div class="al-pc-tile-top">
							<span class="al-pc-tile-code">${esc(code)}</span>
							<span class="al-pc-badge ${esc(badge)}">${esc(statusText)}</span>
						</div>
						<div class="al-pc-tile-name">${esc(name)}</div>
						<div class="al-pc-tile-desc">${esc(desc)}</div>
						<button type="button" class="al-pc-link-btn" data-tile-action="edit-desc" data-row-id="${esc(row.id)}">${esc(__("Sửa mô tả"))}</button>
						<div class="al-pc-tile-meta">
							<span>${esc(__("Mã KH"))}: ${esc(row.customer_product_code || "—")}</span>
							<span>${esc(__("Kích thước"))}: ${esc(dims)}</span>
							${tileColorText(state, row) ? `<span>${esc(__("Màu"))}: ${esc(tileColorText(state, row))}</span>` : ""}
						</div>
						<div class="al-pc-tile-foot">
							<div class="al-pc-tile-qty">${esc(__("SL"))}: <b>${esc(logic.format_number(row.qty))}</b></div>
							<div><span>${esc(__("Đơn giá"))}</span><b>${priceHtml}</b></div>
							<div><span>${esc(__("Thành tiền"))}</span><b>${totalHtml}</b></div>
						</div>
						<div class="al-pc-tile-bom">${esc(__("BOM"))}: ${esc(bomText)}</div>
					</div>
				</div>`;
		}).join("");
		$grid.html(html);
	}

	// ══════════════════════════════════════════════════════════════════
	// Khối Chi tiết sản phẩm
	// ══════════════════════════════════════════════════════════════════
	function meta_key_for(row) {
		if (!row) return "";
		return [row.al_bom || "", row.al_bom_version || "", row.al_bom_vars || "{}"].join("|");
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
		const vatOk = vatRate >= 0 && vatRate <= 100;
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
						<span>${esc(__("Mã sản phẩm"))}: <b>${esc(row.item_code || row.product_code || "—")}</b></span>
						<span>${esc(__("Mã KH"))}: <b>${esc(row.customer_product_code || "—")}</b></span>
						<span>${esc(__("BOM"))}: <b>${esc(bomLabel)}</b>${row.al_bom_version ? " · " + esc(row.al_bom_version) : ""}</span>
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
			state.meta_key = key;
			state.meta_loading_key = "";
			state.meta_error = "";
			fill_row_from_meta(row, state.meta, state.bomConfig);
			render_detail_body(state);
			render_detail_header(state);
			render_tiles(state);
			render_summary(state);
			render_totals_bar(state);
			render_header(state);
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
			const finish_meta = (var_meta) => {
				if (seq !== state.meta_seq) return;
				const latest_row = row_by_id(state, row.id);
				if (!latest_row || meta_key_for(latest_row) !== target_key) return;
				const entry = {
					meta: meta_res || {},
					config: config_res || {},
					var_meta: var_meta || {},
				};
				state.meta_cache[key] = entry;
				state.meta_cache[target_key] = entry;
				state.meta_loading_key = "";
				state.meta = entry.meta;
				state.bomConfig = entry.config;
				state.var_meta = entry.var_meta;
				state.meta_key = target_key;
				fill_row_from_meta(latest_row, entry.meta, entry.config);
				render_detail_body(state);
				render_detail_header(state);
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				render_header(state);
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
		let df = var_field_df(v, val);
		let selCfg = null;
		if (String(v.var_type || "") === "Select") {
			selCfg = select_display_config(v, val);
			df = Object.assign({}, df, { options: selCfg.options });
		}
		let ctrlRef = null;
		const ctrl = make_control($cell, df, () => {
			if (selCfg) {
				const raw = selCfg.toCode(ctrlRef.get_value());
				on_row_param_change(state, row, v.var_name, ctrlRef, is_system, raw);
			} else {
				on_row_param_change(state, row, v.var_name, ctrlRef, is_system);
			}
		});
		ctrlRef = ctrl;
		if (selCfg) {
			ctrl.__al_select = selCfg;
			set_control(ctrl, selCfg.toLabel(val));
		} else if (_has_value(val)) {
			set_control(ctrl, val);
		}
		return ctrl;
	}

	function var_field_df(v, value) {
		const type = String((v && v.var_type) || "Data");
		const label = logic.quick_param_label((v && (v.var_label || v.var_name)) || "");
		const defaultVal = value === undefined || value === null ? "" : value;
		if (type === "Float" || type === "Int" || type === "Currency" || type === "Percent") {
			return {
				fieldname: "al_var_" + String(v.var_name).replace(/[^A-Za-z0-9_]/g, "_"),
				fieldtype: type === "Int" ? "Int" : type,
				label: label,
				default: defaultVal,
			};
		}
		if (type === "Select") {
			let options = String(v.select_options || "");
			const valText = String(defaultVal === "" ? "" : defaultVal);
			if (valText && options.split("\n").indexOf(valText) < 0) {
				options = [valText, options].filter(Boolean).join("\n");
			}
			return {
				fieldname: "al_var_" + String(v.var_name).replace(/[^A-Za-z0-9_]/g, "_"),
				fieldtype: "Select",
				options: options,
				label: label,
				default: defaultVal,
			};
		}
		if (type === "Link" && v.link_doctype) {
			return {
				fieldname: "al_var_" + String(v.var_name).replace(/[^A-Za-z0-9_]/g, "_"),
				fieldtype: "Link",
				options: v.link_doctype,
				label: label,
				default: defaultVal,
			};
		}
		if (type === "Check") {
			return {
				fieldname: "al_var_" + String(v.var_name).replace(/[^A-Za-z0-9_]/g, "_"),
				fieldtype: "Check",
				label: label,
				default: (defaultVal === true || defaultVal === 1 || String(defaultVal) === "1") ? 1 : 0,
			};
		}
		return {
			fieldname: "al_var_" + String(v.var_name).replace(/[^A-Za-z0-9_]/g, "_"),
			fieldtype: "Data",
			label: label,
			default: defaultVal,
		};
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
		if (!row.profile_system) row.profile_system = mm.profile_system_name || mm.profile_system_code || "";
		if (!row.accessory_set) row.accessory_set = mm.accessory_set_name || mm.accessory_set_code || "";
		if (!row.glass_summary && Array.isArray(mm.glass_groups)) {
			row.glass_summary = mm.glass_groups
				.map((g) => (g && (g.effective_name || g.effective_code || g.default)) || "")
				.filter(Boolean).join(", ");
		}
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

		$body.html(`
			<div class="al-pc-detail-grid">
				<section class="al-pc-panel">
					<div class="al-pc-panel-head">
						<h4>${esc(__("Chọn BOM & cấu hình"))}</h4>
						<button type="button" class="btn btn-xs btn-default" data-detail-action="open-dialog">${esc(__("Đổi cấu hình đầy đủ…"))}</button>
					</div>
					<div class="al-pc-form-grid" data-role="cfg_fields"></div>
					<div class="al-pc-kv-grid" data-role="cfg_info"></div>
				</section>
				<section class="al-pc-panel">
					<div class="al-pc-panel-head">
						<h4>${esc(__("Tham số sản phẩm · Biến đầu vào"))}</h4>
					</div>
					<div class="al-pc-form-grid" data-role="input_fields"></div>
					<div data-role="extra_vars"></div>
				</section>
				<section class="al-pc-panel">
					<div class="al-pc-panel-head">
						<h4>${esc(__("Biến hệ thống (tự động)"))}</h4>
						<button type="button" class="btn btn-xs btn-default" data-detail-action="reset-system">${esc(__("Khôi phục mặc định"))}</button>
					</div>
					<div class="al-pc-card-sub">${esc(__("Giá trị lấy theo cấu hình BOM / hệ nhôm. Sửa được nếu cần — bấm «Tính lại» sau khi sửa."))}</div>
					<div class="al-pc-form-grid" data-role="system_fields"></div>
				</section>
				<section class="al-pc-panel">
					<div class="al-pc-panel-head"><h4>${esc(__("Kính theo vị trí"))}</h4></div>
					<div class="al-pc-form-grid" data-role="glass_fields"></div>
				</section>
				<section class="al-pc-panel">
					<div class="al-pc-panel-head"><h4>${esc(__("Màu sắc theo nhóm"))}</h4></div>
					<div class="al-pc-form-grid" data-role="color_fields"></div>
				</section>
				<section class="al-pc-panel al-pc-span-full">
					<div class="al-pc-panel-head">
						<h4>${esc(__("Chi tiết vật tư & chi phí"))}</h4>
						<span class="al-pc-card-sub">${esc(__("Số liệu theo 1 bộ sản phẩm — bảng Tổng hợp nhân theo số lượng."))}</span>
					</div>
					<div class="al-pc-tabs" data-role="detail_tabs"></div>
				</section>
			</div>`);

		// ── Cấu hình BOM ─────────────────────────────────────────────
		const $cfg = $body.find('[data-role="cfg_fields"]');
		const add_cfg_cell = (span) => $('<div class="al-pc-fg ' + (span || "") + '"></div>').appendTo($cfg);

		// Mã KH + diễn giải (ô chữ thuần, cập nhật ngay lên thẻ sản phẩm).
		const $custCode = add_cfg_cell();
		$custCode.append(`<label class="control-label">${esc(__("Mã sản phẩm khách hàng"))}</label>
			<input type="text" class="form-control" data-detail-field="customer_product_code" value="${esc(row.customer_product_code || "")}" placeholder="${esc(__("Mã SP theo khách (không bắt buộc)"))}">`);
		$custCode.find("input").on("input", function () {
			row.customer_product_code = $(this).val() || "";
			touch(state);
			render_tiles(state);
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
		}, () => {
			const val = profileCtrl.get_value() || "";
			const vv = row_vars(row);
			if (val && val !== profileBase) vv._profile_system = val; else delete vv._profile_system;
			save_row_vars(row, vv);
			row.profile_system = val || meta.profile_system_name || profileBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			mark_row_stale(state, row);
		});
		set_control(profileCtrl, vars._profile_system || profileBase || "");
		state.detail_controls.profile_system = profileCtrl;

		// Bộ phụ kiện
		const $accCell = add_cfg_cell();
		const accBase = config.accessory_set || meta.accessory_set_code || "";
		const accCtrl = make_control($accCell, {
			fieldname: "row_accessory_set", fieldtype: "Link", options: "AL Accessory Set",
			label: __("Bộ phụ kiện"), default: vars._accessory_set || accBase || "",
		}, () => {
			const val = accCtrl.get_value() || "";
			const vv = row_vars(row);
			if (val && val !== accBase) vv._accessory_set = val; else delete vv._accessory_set;
			save_row_vars(row, vv);
			row.accessory_set = val || meta.accessory_set_name || accBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {});
			mark_row_stale(state, row);
		});
		set_control(accCtrl, vars._accessory_set || accBase || "");
		state.detail_controls.accessory_set = accCtrl;

		// Mẫu tính giá
		const $ctCell = add_cfg_cell();
		const ctBase = meta.cost_template || config.cost_template || "";
		const ctCtrl = make_control($ctCell, {
			fieldname: "row_cost_template", fieldtype: "Link", options: "AL Cost Template",
			label: __("Mẫu tính giá"), default: vars._cost_template || ctBase || "",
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
			fieldname: "row_uom", fieldtype: "Data", label: __("Đơn vị tính"),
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
			inputVars.forEach((v) => {
				const $cell = $('<div class="al-pc-fg"></div>').appendTo($inputFields);
				const val = vars[v.var_name] !== undefined ? vars[v.var_name] : v.default_value;
				const ctrl = create_var_control(state, row, $cell, v, val, false);
				state.detail_controls["var:" + v.var_name] = ctrl;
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
				const current = glassMap[rep] || g.saved || g.effective_code || g.default || "";
				const $cell = $('<div class="al-pc-fg"></div>').appendTo($glassFields);
				const noteId = "al-pc-glass-note-" + idx;
				const ctrl = make_control($cell, {
					fieldname: "al_glass_" + String(rep).replace(/[^A-Za-z0-9_]/g, "_"),
					fieldtype: "Link", options: "AL Glass Master",
					label: __(g.label || rep), default: current,
				}, () => {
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
					$note.removeClass("is-error").text(__("Đã chọn mã kính — bấm «Tính lại» để cập nhật giá."));
					if (!val) {
						$note.text(glass_group_note(g, "", meta));
					} else {
						$note.text(__("Đang tra giá kính…"));
						fetch_glass_price(state, row, val, $note, g);
					}
					mark_row_stale(state, row);
				});
				set_control(ctrl, current || "");
				$cell.append(`<div class="al-pc-field-note" id="${esc(noteId)}">${esc(glass_group_note(g, current, meta))}</div>`);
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
				const val = vars[v.var_name] !== undefined ? vars[v.var_name] : v.default_value;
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

	function glass_group_note(group, code, meta) {
		if (!code) {
			return __("Chưa chọn mã kính cho vị trí này — bấm «Tính lại» để dùng mặc định của BOM.");
		}
		const g = group || {};
		const is_current = (g.effective_code && g.effective_code === code)
			|| (!g.effective_code && g.default && g.default === code);
		if (is_current) {
			if (!g.has_price && g.price_approx) {
				return __("Đang dùng: {0} · giá kính sẽ tra khi tính toán.", [g.effective_name || code]);
			}
			if (g.has_price) {
				return __("Đang dùng: {0} · giá {1}", [
					g.effective_name || code, logic.format_money(g.price),
				]);
			}
			return __("Mã kính {0} chưa có giá — kiểm tra bảng giá rồi bấm «Tính lại».", [code]);
		}
		if (g.has_price && g.effective_name && g.effective_name === code) {
			return __("Đang dùng: {0} · giá {1}", [g.effective_name, logic.format_money(g.price)]);
		}
		return __("Đã chọn: {0} — bấm «Tính lại» để cập nhật giá.", [code]);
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
				if (d.success && d.has_price) {
					$note.removeClass("is-error").text(
						__("Đang dùng: {0} · giá {1}", [d.name || d.code || glassCode, logic.format_money(d.price)])
					);
				} else if (d.success) {
					$note.addClass("is-error").text(
						__("Mã kính {0} chưa có giá — kiểm tra bảng giá rồi bấm «Tính lại».", [d.name || glassCode])
					);
				} else {
					$note.addClass("is-error").text(
						__("Chưa tra được mã kính «{0}». Kiểm tra lại mã kính rồi thử lại.", [glassCode])
					);
				}
			},
			error: () => {
				if (!document.body.contains($note[0])) return;
				$note.addClass("is-error").text(
					__("Chưa tra được giá kính — kiểm tra mạng rồi bấm «Tính lại».")
				);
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

	function bucket_label_for(state, code) {
		const clean = String(code || "").trim();
		if (!clean) return __("Nhóm khác");
		const known = KNOWN_BUCKET_LABELS[clean] || KNOWN_BUCKET_LABELS[clean.toUpperCase()];
		if (known) return __(known);
		const labels = (state && state.bucket_labels) || {};
		const label = labels[clean] || labels[clean.toUpperCase()] || "";
		return label ? String(label) : __("Nhóm khác");
	}

	function install_position_text(row, line) {
		const direct = String((line && line.install_position) || "").trim();
		if (direct && direct !== "—") return direct;
		const vars = row_vars(row);
		let condition = "";
		const conditionKeys = ["install_condition", "installation_condition", "install_position", "installation_position"];
		for (let i = 0; i < conditionKeys.length; i += 1) {
			const val = String(vars[conditionKeys[i]] || "").trim();
			if (val) { condition = val; break; }
		}
		let height = "";
		const heightKeys = ["installation_height_m", "install_height_m", "install_height", "installation_height"];
		for (let i = 0; i < heightKeys.length; i += 1) {
			const n = _num(vars[heightKeys[i]]);
			if (n > 0) {
				height = Math.abs(n - Math.round(n)) < 1e-9
					? String(Math.round(n)) : String(n).replace(".", ",");
				break;
			}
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
		else panel = detail_analysis_panel(state, row, result);
		$box.html(`
			<div class="al-pc-tabbar">
				${tabs.map((t) => `<button type="button" class="al-pc-tab ${t.key === tab ? "is-active" : ""}" data-detail-tab="${esc(t.key)}">${esc(t.label)}</button>`).join("")}
			</div>
			<div class="al-pc-tab-panel">${panel}</div>`);
	}

	function detail_lines_panel(state, row, result) {
		const lines = (result && Array.isArray(result.lines)) ? result.lines : [];
		if (!result || !lines.length) {
			return `<div class="al-pc-empty">${esc(__("Chưa có kết quả tính giá cho sản phẩm này. Nhập tham số rồi bấm «Tính lại» (hoặc mở «Chọn tham số & tính giá»)."))}</div>`;
		}
		const rows = lines.map((line, idx) => {
			const w = _num(line.width);
			const h = _num(line.height);
			const dims = [w > 0 ? logic.format_number(w) : "", h > 0 ? logic.format_number(h) : ""]
				.filter(Boolean).join(" × ");
			const name = line.item_name || line.line_label || line.line_name || __("Vật tư");
			const code = line.item_code || "—";
			const rowVars = row_vars(row);
			const colorCode = line.color || rowVars.aluminum_color || "";
			const noteParts = [];
			if (colorCode) {
				noteParts.push(__("Màu: {0}", [logic.color_display_label(colorCode, state.color_names || {})]));
			}
			if (line.supplier_location) noteParts.push(__("Nơi cấp: {0}", [line.supplier_location]));
			const installText = install_position_text(row, line);
			if (installText && installText !== "—") noteParts.push(__("Vị trí lắp: {0}", [installText]));
			const note = noteParts.join(" · ");
			return `<tr>
				<td>${idx + 1}</td>
				<td>${esc(bucket_label_for(state, line.cost_bucket))}</td>
				<td>${esc(code)}</td>
				<td class="left">${esc(name)}${note ? `<div class="al-pc-small-muted">${esc(note)}</div>` : ""}</td>
				<td>${esc(dims || "—")}</td>
				<td class="num">${esc(logic.format_number(line_qty_display(line), 3))}</td>
				<td>${esc(line.unit || "—")}</td>
				<td class="num">${line.unit_price !== undefined && line.unit_price !== null ? esc(logic.format_money(line.unit_price)) : "—"}</td>
				<td class="num"><b>${line.line_total !== undefined && line.line_total !== null ? esc(logic.format_money(line.line_total)) : "—"}</b></td>
			</tr>`;
		}).join("");
		return `
			<div class="al-pc-table-wrap">
				<table class="al-pc-table al-pc-table-compact">
					<thead><tr>
						<th>${esc(__("STT"))}</th><th>${esc(__("Nhóm"))}</th><th>${esc(__("Mã vật tư"))}</th>
						<th class="left">${esc(__("Tên vật tư"))}</th><th>${esc(__("Kích thước"))}</th>
						<th class="num">${esc(__("SL"))}</th><th>${esc(__("ĐVT"))}</th>
						<th class="num">${esc(__("Đơn giá"))}</th><th class="num">${esc(__("Thành tiền"))}</th>
					</tr></thead>
					<tbody>${rows}</tbody>
				</table>
			</div>
			<div class="al-pc-small-muted">${esc(__("Số liệu cho 1 bộ sản phẩm (đơn giá và thành tiền theo kết quả tính giá)."))}</div>`;
	}

	function detail_cost_panel(state, row, result, config) {
		const ctValues = (result && result.cost_template && typeof result.cost_template === "object")
			? result.cost_template : {};
		const items = Array.isArray(config.cost_template_items) ? config.cost_template_items : [];
		const rows = [];
		const seen = {};
		items.forEach((item) => {
			if (!item || !item.line_code) return;
			const label = item.line_label || KNOWN_COST_LABELS[item.line_code]
				|| ((state.bucket_labels || {})[item.line_code]) || logic.enum_display_label(item.line_code);
			if (!label) return;
			seen[item.line_code] = true;
			const val = result ? ctValues[item.line_code] : undefined;
			rows.push({
				label: label,
				formula: item.calc_formula || "",
				value: val,
				bold: !!(item.is_subtotal || item.is_final_price || item.is_pre_vat_price),
			});
		});
		if (!rows.length) {
			Object.keys(ctValues).forEach((code) => {
				if (seen[code]) return;
				const label = KNOWN_COST_LABELS[code] || ((state.bucket_labels || {})[code])
					|| logic.enum_display_label(code);
				if (!label) return;
				rows.push({ label: label, formula: "", value: ctValues[code], bold: /^(GIA_|TONG_|PROFIT|LOI_NHUAN)/.test(code) });
			});
		}
		if (!rows.length) {
			return `<div class="al-pc-empty">${esc(__("BOM chưa gắn mẫu tính giá hoặc chưa có kết quả tính giá để hiển thị cấu trúc chi phí."))}</div>`;
		}
		const body = rows.map((item) => `
			<tr class="${item.bold ? "is-strong" : ""}">
				<td class="left">${esc(item.label)}</td>
				<td class="left"><code class="al-pc-formula">${esc(item.formula || "—")}</code></td>
				<td class="num">${typeof item.value === "number" || (item.value !== undefined && item.value !== null && String(item.value).trim() !== "" && isFinite(Number(item.value)))
					? esc(logic.format_money(item.value)) : "—"}</td>
			</tr>`).join("");
		return `
			<div class="al-pc-table-wrap">
				<table class="al-pc-table al-pc-table-compact">
					<thead><tr>
						<th class="left">${esc(__("Khoản mục"))}</th>
						<th class="left">${esc(__("Công thức"))}</th>
						<th class="num">${esc(__("Giá trị / bộ"))}</th>
					</tr></thead>
					<tbody>${body}</tbody>
				</table>
			</div>
			${result ? "" : `<div class="al-pc-small-muted">${esc(__("Đang hiển thị cấu trúc mẫu tính giá — bấm «Tính lại» để có giá trị thực tế."))}</div>`}`;
	}

	function detail_analysis_panel(state, row, result) {
		if (!result || !(result.lines || result.cost_template)) {
			return `<div class="al-pc-empty">${esc(__("Chưa có kết quả tính giá để phân tích chi phí. Bấm «Tính lại» sau khi chọn tham số."))}</div>`;
		}
		const s = logic.summarize_cost(result);
		const items = [
			{ label: __("Vật liệu"), key: "material", value: s.material, cls: "mat" },
			{ label: __("Nhân công"), key: "labor", value: s.labor, cls: "labor" },
		];
		if (s.has_machine) items.push({ label: __("Máy"), key: "machine", value: s.machine, cls: "machine" });
		items.push({ label: __("Chi phí chung"), key: "overhead", value: s.overhead, cls: "overhead" });
		items.push({ label: __("Lợi nhuận"), key: "profit", value: s.profit, cls: "profit" });
		const maxVal = Math.max.apply(null, items.map((it) => Math.abs(_num(it.value))).concat([1]));
		const bars = items.map((it) => {
			const pct = Math.max(0, Math.min(100, Math.abs(_num(it.value)) / maxVal * 100));
			return `
				<div class="al-pc-bar-row">
					<div class="al-pc-bar-label">${esc(it.label)}</div>
					<div class="al-pc-bar-track"><div class="al-pc-bar-fill al-pc-bar-${esc(it.cls)}" style="width:${pct.toFixed(1)}%"></div></div>
					<div class="al-pc-bar-value">${esc(logic.format_money(it.value))}</div>
				</div>`;
		}).join("");
		return `
			<div class="al-pc-analysis">
				${bars}
				<div class="al-pc-costlines">
					<div class="al-pc-costline"><span>${esc(__("Giá thành / bộ"))}</span><b>${esc(logic.format_money(s.cost))}</b></div>
					<div class="al-pc-costline"><span>${esc(__("Lợi nhuận / bộ"))}</span><b>${esc(logic.format_money(s.profit))}</b></div>
					<div class="al-pc-costline final"><span>${esc(__("Giá bán / bộ (chưa VAT)"))}</span><b>${esc(logic.format_money(s.sell))}</b></div>
				</div>
				<div class="al-pc-small-muted">${esc(__("Phân tích theo kết quả tính giá của 1 bộ sản phẩm. Các nhóm không có dữ liệu được ẩn hoặc hiển thị 0."))}</div>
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
				return `<tr class="${row.id === activeId ? "is-active" : ""}" data-summary-row="${esc(row.id)}">
					<td>${idx + 1}</td>
					<td>${esc(row.item_code || "—")}</td>
					<td class="left">
						<div class="al-pc-sum-name">${esc(row.description || row.product_name || "—")}</div>
						<div class="al-pc-small-muted">${esc(row.customer_product_code ? __("Mã KH: {0}", [row.customer_product_code]) : "")}</div>
					</td>
					<td>${esc(logic.row_dimensions_text(row) || "—")}</td>
					<td class="num">${esc(logic.format_number(row.qty))}</td>
					<td>${esc(row.uom || "—")}</td>
					<td class="num">${priced ? esc(logic.format_money(row.unit_price)) : "—"}</td>
					<td class="num"><b>${priced ? esc(logic.format_money(row.amount)) : "—"}</b></td>
					<td><span class="al-pc-badge ${esc(badge)}">${esc(statusText)}</span></td>
				</tr>`;
			}).join("");
			tableHtml = `<div class="al-pc-table-wrap">
				<table class="al-pc-table al-pc-summary-table">
					<thead><tr>
						<th>${esc(__("STT"))}</th><th>${esc(__("Mã SP"))}</th>
						<th class="left">${esc(__("Diễn giải"))}</th><th>${esc(__("Kích thước"))}</th>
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
		$root.html(`
			<div class="al-pc-summary-grid">
				<div class="al-pc-summary-table-wrap">${tableHtml}</div>
				<aside class="al-pc-summary-side">
					${quoteMeta.length ? `<div class="al-pc-summary-meta">${quoteMeta.map((line) => `<div>${esc(line)}</div>`).join("")}</div>` : ""}
					<div class="al-pc-summary-lines">
						<div class="al-pc-sumline"><span>${esc(__("Tổng số lượng"))}</span><b>${esc(logic.format_number(t.total_qty))}</b></div>
						<div class="al-pc-sumline"><span>${esc(__("Tổng khối lượng"))}</span><b>${esc(logic.format_number(t.total_weight, 2))} kg</b></div>
						<div class="al-pc-sumline"><span>${esc(__("Cộng tiền hàng (chưa VAT)"))}</span><b>${esc(logic.format_money(t.total_amount))}</b></div>
						<div class="al-pc-sumline"><span>${esc(__("Thuế VAT ({0}%)", [t.vat_rate]))}</span><b>${vatOk ? esc(logic.format_money(t.vat_amount)) : "—"}</b></div>
						<div class="al-pc-sumline final"><span>${esc(__("Tổng thanh toán"))}</span><b>${vatOk ? esc(logic.format_money(t.grand_total)) : "—"}</b></div>
					</div>
					${vatError ? `<div class="al-pc-field-error">${esc(vatError)}</div>` : ""}
					${pendingHtml}
					<div class="al-pc-summary-actions">
						<button type="button" class="btn btn-sm btn-default" data-action="save-draft">${esc(__("Lưu nháp trang"))}</button>
						<button type="button" class="btn btn-sm btn-primary" data-action="create-quote" ${(state.busy || state.created_quotation) ? "disabled" : ""}>${state.busy ? esc(__("Đang tạo báo giá…")) : (state.created_quotation ? esc(__("Đã tạo {0}", [state.created_quotation])) : esc(__("Tạo báo giá")))}</button>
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
			<div class="al-pc-bottom-stat"><span>${esc(__("VAT ({0}%)", [t.vat_rate]))}</span><b>${vatOk ? esc(logic.format_money(t.vat_amount)) : "—"}</b></div>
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

	function open_catalog(state) {
		state.catalog_search = "";
		state.catalog = [];
		show_modal(state, {
			title: __("Thêm sản phẩm vào báo giá"),
			wide: true,
			html: `
				<div class="al-pc-catalog-search">
					<input type="text" class="form-control" data-role="catalog_search" placeholder="${esc(__("Tìm theo mã BOM, tên sản phẩm, mã sản phẩm…"))}" autocomplete="off">
				</div>
				<div data-role="catalog_list"><div class="al-pc-empty">${esc(__("Đang tải danh mục BOM…"))}</div></div>`,
			footer: modal_footer_buttons(state, []),
		});
		const $search = $(state.page.main).find('[data-role="catalog_search"]');
		let timer = null;
		$search.on("input", function () {
			const q = $(this).val() || "";
			state.catalog_search = q;
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => load_catalog(state, q), 280);
		});
		load_catalog(state, "");
	}

	function load_catalog(state, search) {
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
		frappe.call({
			method: "alumglass.api.pricing_center.get_bom_catalog",
			args: { search: search || "", limit: 30 },
			callback: (r) => {
				if (seq !== state.catalog_seq) return;
				state.catalog_loading = false;
				state.catalog = Array.isArray(r && r.message) ? r.message : [];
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

	function render_catalog_list(state) {
		const $list = $(state.page.main).find('[data-role="catalog_list"]');
		if (!$list.length) return;
		const items = state.catalog || [];
		if (!items.length) {
			$list.html(`<div class="al-pc-empty">${esc(__("Không tìm thấy BOM phù hợp. Đổi từ khoá tìm kiếm hoặc nhờ quản trị kiểm tra danh mục BOM đang dùng."))}</div>`);
			return;
		}
		$list.html(`<div class="al-pc-catalog-grid">
			${items.map((item, idx) => `
				<div class="al-pc-catalog-card">
					<div class="al-pc-catalog-media">${tile_image_html({ item_image: item.item_image }, "al-pc-catalog-img")}</div>
					<div class="al-pc-catalog-info">
						<div class="al-pc-catalog-name">${esc(item.item_name || item.bom_name || item.bom_code || "—")}</div>
						<div class="al-pc-catalog-code">${esc(item.item_code || "—")} · ${esc(__("BOM"))}: ${esc(item.bom_code || item.bom || "—")}</div>
						<div class="al-pc-catalog-meta">
							${item.product_type_name ? esc(__("Loại: {0}", [item.product_type_name])) : ""}
							${item.profile_system_name ? esc(" · " + __("Hệ nhôm: {0}", [item.profile_system_name])) : ""}
						</div>
						${item.current_version ? `<div class="al-pc-small-muted">${esc(__("Phiên bản: {0}", [item.current_version]))}</div>` : ""}
					</div>
					<div class="al-pc-catalog-action">
						<button type="button" class="btn btn-xs btn-primary" data-catalog-add="${idx}">${esc(__("+ Thêm vào báo giá"))}</button>
					</div>
				</div>`).join("")}
		</div>`);
	}

	function add_catalog_item(state, item) {
		if (!item) return;
		const row = logic.row_from_catalog(item, null, {
			bom: item.bom,
			bom_code: item.bom_code,
			item_code: item.item_code,
			item_name: item.item_name,
			image: item.item_image,
			uom: item.uom,
			version: item.current_version,
			product_type: item.product_type_name,
			brand: item.brand,
			profile_system: item.profile_system_name,
			accessory_set: item.accessory_set_name,
		});
		row.description = row.description || row.product_name || "";
		state.rows.push(row);
		state.active_id = row.id;
		touch(state);
		close_modal(state);
		render_all(state);
		notify(__("Đã thêm sản phẩm «{0}». Nhập tham số rồi bấm «Tính lại».", [row.product_name || row.item_code || "—"]), "green");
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

	function recalc_active_row(state) {
		if (state.active_busy) return;
		const row = active_row(state);
		if (!row) return;
		if (!row.al_bom) {
			notify(__("Sản phẩm chưa chọn BOM. Chọn BOM trong khối Chi tiết rồi thử lại."), "orange");
			return;
		}
		const built = preview_params_for(state, row);
		if (!built.params.item_code) {
			notify(__("BOM chưa gắn sản phẩm đại diện nên chưa tính được giá. Nhờ quản trị gắn sản phẩm đại diện cho BOM rồi thử lại."), "orange");
			return;
		}
		if (!row.al_bom_version && built.params.al_bom_version) {
			row.al_bom_version = built.params.al_bom_version;
		}
		state.active_busy = true;
		render_detail_header(state);
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			state.active_busy = false;
			render_detail_header(state);
			notify(__("Chưa kết nối được máy chủ. Tải lại trang rồi thử lại."), "red");
			return;
		}
		frappe.call({
			method: "alumglass.api.preview_bom",
			args: { quotation_item_name: "", params: JSON.stringify(built.params) },
			callback: (r) => {
				state.active_busy = false;
				const current = row_by_id(state, row.id) || row;
				const result = r && r.message;
				const updated = logic.row_with_result(current, result, {
					vars: built.vars,
					params_text: built.params_text,
				});
				updated.item_code = updated.item_code || built.params.item_code;
				updated.product_code = updated.product_code || updated.item_code;
				updated.al_bom_version = updated.al_bom_version || built.params.al_bom_version;
				replace_row_object(state, updated);
				touch(state);
				render_header(state);
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				render_detail(state);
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
				state.active_busy = false;
				const current = row_by_id(state, row.id) || row;
				const updated = logic.row_with_result(current, null, {
					error: logic.server_error_message(err, __("Không tính lại được giá — kiểm tra mạng rồi thử lại.")),
				});
				replace_row_object(state, updated);
				touch(state);
				render_header(state);
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				render_detail(state);
				notify(updated.note || __("Không tính lại được giá."), "orange");
			},
		});
	}

	function update_recalc_all_ui(state) {
		const $btn = $(state.page.main).find('[data-action="recalc-all"]');
		if (!$btn.length) return;
		if (state.recalc_busy) {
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
		const finish = () => {
			state.recalc_busy = false;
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
				method: "alumglass.api.preview_bom",
				args: { quotation_item_name: "", params: JSON.stringify(built.params) },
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
		return Object.assign({}, r, {
			id: r.id || ("row-" + Date.now() + "-" + Math.floor(Math.random() * 100000)),
			product_name: product_name,
			item_code: r.item_code || r.product_code || "",
			product_code: r.product_code || r.item_code || "",
			customer_product_code: String(r.customer_product_code || r.customer_item_code || ""),
			description: String(r.description || product_name),
			qty: _num(r.qty) > 0 ? _num(r.qty) : 1,
			uom: String(r.uom || ""),
			item_image: String(r.item_image || r.image || ""),
			calc_status: r.calc_status || "unpriced",
			note: String(r.note || ""),
			stale: !!r.stale,
			sizes: Array.isArray(r.sizes) ? r.sizes : [],
			vars: vars,
			al_bom_vars: JSON.stringify(vars),
			result: r.result && typeof r.result === "object" ? r.result : null,
		});
	}

	function set_validity_control(state, days) {
		const ctrl = state.controls && state.controls.validity_days;
		if (!ctrl) return;
		const n = _num(days) > 0 ? Math.round(_num(days)) : 30;
		const label = n + " ngày";
		const options = String((ctrl.df && ctrl.df.options) || "15 ngày\n30 ngày\n45 ngày\n60 ngày").split("\n");
		if (options.indexOf(label) < 0) {
			ctrl.df.options = options.concat([label]).join("\n");
			try { ctrl.refresh && ctrl.refresh(); } catch (e) { /* bỏ qua */ }
		}
		set_control(ctrl, label);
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
		state.quote_date = draft.quote_date || state.quote_date;
		state.validity_days = draft.validity_days || 30;
		state.valid_till = draft.valid_till || logic.valid_till_from(state.quote_date, state.validity_days);
		state.project = draft.project;
		state.project_display = draft.project_display;
		state.customer_address = draft.customer_address;
		state.address_display = draft.address_display;
		state.price_list = draft.price_list;
		state.currency = draft.currency || state.currency;
		state.payment_terms = draft.payment_terms;
		state.note = draft.note;
		state.vat_rate = draft.vat_rate;
		set_control(state.controls.customer, state.customer);
		set_control(state.controls.contact_person, state.contact_person);
		set_control(state.controls.contact_mobile, state.contact_mobile);
		set_control(state.controls.contact_email, state.contact_email);
		set_control(state.controls.quote_date, state.quote_date);
		set_validity_control(state, state.validity_days);
		set_control(state.controls.valid_till, state.valid_till);
		set_control(state.controls.project, state.project);
		set_control(state.controls.customer_address, state.customer_address);
		set_control(state.controls.price_list, state.price_list);
		set_control(state.controls.currency, state.currency);
		set_vat_control(state, state.vat_rate);
		set_control(state.controls.quote_status, state.quote_display);
		set_control(state.controls.payment_terms, state.payment_terms);
		$(state.page.main).find('[data-role="quote_note"]').val(state.note || "");
		if (state.active_id && state.rows.length) {
			const row = row_by_id(state, state.active_id);
			if (row) { state.bom = row.al_bom || state.bom; state.bomVersion = row.al_bom_version || ""; }
		}
		render_all(state);
		show_draft_banner(state, draft.saved_at);
		state.dirty = false;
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
		state.recalc_total = 0;
		state.recalc_done = 0;
		state.created_quotation = "";
		state.quote_number = "";
		state.customer = "";
		state.customer_name = "";
		state.customer_display = "";
		state.contact_person = "";
		state.contact_display = "";
		state.contact_mobile = "";
		state.contact_email = "";
		state.quote_date = today;
		state.validity_days = 30;
		state.valid_till = logic.valid_till_from(today, 30);
		state.project = "";
		state.project_display = "";
		state.customer_address = "";
		state.address_display = "";
		state.payment_terms = "";
		state.note = "";
		state.vat_rate = 10;
		state.quote_display = __("Nháp — chưa lưu");
		state.detail_controls = {};
		state.detail_tab = "lines";
		state.dirty = false;
		set_control(state.controls.customer, "");
		set_control(state.controls.contact_person, "");
		set_control(state.controls.contact_mobile, "");
		set_control(state.controls.contact_email, "");
		set_control(state.controls.quote_date, state.quote_date);
		set_validity_control(state, 30);
		set_control(state.controls.valid_till, state.valid_till);
		set_control(state.controls.project, "");
		set_control(state.controls.customer_address, "");
		set_vat_control(state, 10);
		set_control(state.controls.quote_status, state.quote_display);
		set_control(state.controls.payment_terms, "");
		$(state.page.main).find('[data-role="quote_note"]').val("");
		hide_draft_banner(state);
		render_all(state);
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
			if ($(e.target).closest("[data-tile-action]").length) return;
			select_row(state, $(this).attr("data-tile-id"));
		});
		$main.on("keydown.alpc", ".al-pc-tile", function (e) {
			if (e.key === "Enter" || e.key === " ") {
				e.preventDefault();
				select_row(state, $(this).attr("data-tile-id"));
			}
		});
		$main.on("click.alpc", "[data-tile-action]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			const action = $(this).attr("data-tile-action");
			const rowId = $(this).attr("data-row-id");
			if (action === "edit-desc") open_edit_description(state, rowId);
			else if (action === "change-image") change_row_image(state, rowId);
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

		$main.on("click.alpc", "[data-catalog-add]", function (e) {
			e.preventDefault();
			const idx = Number($(this).attr("data-catalog-add"));
			add_catalog_item(state, (state.catalog || [])[idx]);
		});

		$main.on("click.alpc", "[data-modal-action]", function (e) {
			e.preventDefault();
			const action = $(this).attr("data-modal-action");
			if (action === "close") close_modal(state);
			else if (action === "print") print_modal(state);
			else if (action === "retry-report") open_report(state, state.modal_report_type);
			else if (action === "save-desc") save_edit_description(state);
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
