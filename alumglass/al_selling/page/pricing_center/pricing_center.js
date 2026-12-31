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

	// ĐVT sản phẩm AlumGlass: giữ ĐVT hợp lệ người dùng chọn; rỗng hoặc ĐVT
	// cũ của hàng bán (Nos/nos/NOS/kg chữ thường) ⇒ lấy AL BOM.uom, chưa khai
	// ⇒ «Bộ». Các UOM hợp lệ (`m`, `m2`, `m²`, `Kg`, `Cái`, `Set`…) giữ nguyên;
	// so khớp chính xác hoa/thường (⛔ casefold làm `Kg` thành `kg`).
	const DEFAULT_PRODUCT_UOM = "Bộ";
	const LEGACY_PRODUCT_UOMS = new Set(["", "Nos", "nos", "NOS", "kg"]);
	const LEGACY_PRODUCT_UOM_VALUES = Array.from(LEGACY_PRODUCT_UOMS).filter(Boolean);

	function _is_legacy_product_uom(value) {
		return LEGACY_PRODUCT_UOMS.has(
			String(value === null || value === undefined ? "" : value).trim());
	}

	function _product_uom(value, bom_uom) {
		const raw = String(value === null || value === undefined ? "" : value).trim();
		if (raw && !_is_legacy_product_uom(raw)) return raw;
		const bom = String(bom_uom === null || bom_uom === undefined ? "" : bom_uom).trim();
		if (bom && !_is_legacy_product_uom(bom)) return bom;
		return DEFAULT_PRODUCT_UOM;
	}

	// Trạng thái hiển thị của dòng. Chỉ khi người dùng đã chủ động bấm nút tính
	// toán/áp dụng (`calc_attempted === true`) mới được lộ cảnh báo lỗi/thiếu
	// biến/thiếu kính. Dòng thiếu cờ (dữ liệu cũ/khởi tạo sót) cũng coi như
	// CHƯA bấm tính — ⛔ lộ cảnh báo sớm khi vừa mở trang/nháp/báo giá.
	function _row_calc_attempted(row) {
		if (!row || typeof row !== "object") return false;
		return row.calc_attempted === true;
	}

	function _row_display_status(row) {
		const r = row || {};
		if (r.calc_status === "priced" && !r.stale) return "priced";
		if (!_row_calc_attempted(r)) return "unpriced";
		if (r.stale) return "stale";
		return r.calc_status || "unpriced";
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

	// Đọc bản đồ sửa tay dòng vật tư từ object hoặc chuỗi JSON (máy chủ lưu ở
	// `al_line_edits`, có thể trả thêm dạng dict `line_edits`). Dữ liệu hỏng/kiểu
	// sai ⇒ map rỗng, ⛔ ném lỗi.
	function _parse_line_edits(raw) {
		if (raw && typeof raw === "object" && !Array.isArray(raw)) return Object.assign({}, raw);
		if (typeof raw === "string" && raw.trim()) {
			try {
				const parsed = JSON.parse(raw);
				if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
					return Object.assign({}, parsed);
				}
			} catch (e) { /* JSON sửa tay hỏng ⇒ coi như rỗng */ }
		}
		return {};
	}

	const STATUS_LABELS = {
		priced: "Đã tính giá",
		unpriced: "Chưa tính giá",
		error: "Cần kiểm tra",
	};

	// Nhãn lựa chọn/metadata do máy chủ trả (get_quote_defaults /
	// get_variable_set_for_bom / get_bom_config). Trang ⛔ giữ bảng mã→nhãn;
	// thiếu metadata thì hiển thị trung tính, ⛔ phơi mã kỹ thuật.
	function _meta_enum_labels(meta) {
		const m = meta && typeof meta === "object" ? meta : {};
		return m.enum_labels && typeof m.enum_labels === "object" ? m.enum_labels : {};
	}

	function _is_code_like(value) {
		const text = String(value === null || value === undefined ? "" : value).trim();
		if (!text) return false;
		if (/[^\x00-\x7f]/.test(text) || text.indexOf(" ") >= 0) return false;
		if (!/[A-Za-z]/.test(text)) return false;
		return text === text.toUpperCase() || /[_\-\d]/.test(text);
	}

	// Biến nội bộ/kỹ thuật thật luôn ẩn; riêng vùng Chi tiết mở cờ
	// `include_system` để biến hệ thống (is_system=1) vẫn hiện trong khối
	// «Biến hệ thống (tự động)» dù máy chủ gắn kèm is_technical/is_hidden.
	function _var_is_hidden(item, include_system) {
		if (!item || typeof item !== "object") return false;
		if (item.is_internal_link || item.is_color_link) return true;
		if (include_system && item.is_system) return false;
		return !!(item.is_system || item.is_technical || item.is_hidden);
	}

	// Biến thuộc vùng phụ kiện: ưu tiên cờ `zone` máy chủ trả (zone rỗng là
	// biến trung tính, ⛔ đoán lại); chỉ khi máy chủ chưa trả zone mới xét
	// `ui_role`/`group_label` để nhận biết biến phụ kiện của dữ liệu cũ.
	function _var_is_accessory(item) {
		if (!item || typeof item !== "object") return false;
		const zone = String(item.zone === undefined || item.zone === null ? "" : item.zone).trim();
		if (zone) return zone === "accessory";
		const role = String(item.ui_role || "").trim().toLowerCase();
		if (role && role.indexOf("accessor") >= 0) return true;
		const group = String(item.group_label || "").toLowerCase();
		return group.indexOf("phụ kiện") >= 0 || group.indexOf("accessor") >= 0;
	}

	// Biến lựa chọn phụ kiện KHÔNG bắt buộc (is_required=0): ô chọn có lựa chọn
	// trống đầu danh sách và ⛔ tự điền giá trị đầu tiên khi người dùng chưa chọn.
	// Chỉ áp cho Select vùng phụ kiện để ⛔ đổi hành vi các Select khác.
	function _is_optional_accessory_select(item) {
		if (!item || typeof item !== "object") return false;
		if (String(item.var_type || "") !== "Select") return false;
		if (!_var_is_accessory(item)) return false;
		const req = item.is_required !== undefined && item.is_required !== null
			? item.is_required : item.required;
		return req === 0 || req === "0" || req === false;
	}

	function _neutral_enum_label() {
		return __("Lựa chọn chưa đặt tên");
	}

	function _neutral_value_label() {
		return __("Giá trị chưa đặt tên");
	}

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
		DEFAULT_PRODUCT_UOM: DEFAULT_PRODUCT_UOM,
		product_uom: _product_uom,
		is_legacy_product_uom: _is_legacy_product_uom,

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

		// Khoá cache meta/cấu hình của 1 dòng: BOM + phiên bản + cấu hình
		// (hệ nhôm, bộ phụ kiện, hãng phụ kiện). ⛔ gồm toàn bộ tham số
		// (`al_bom_vars`) — đổi kích thước/tham số không được làm mất cache meta
		// và kéo theo nạp lại cấu hình BOM nhiều lần.
		meta_key_for_row: function (row) {
			if (!row) return "";
			return [
				row.al_bom || "",
				row.al_bom_version || "",
				row.profile_system || "",
				row.accessory_set || "",
				row.accessory_brand || "",
			].join("|");
		},

		// Chữ ký tính giá của dòng: đổi 1 trong các yếu tố này mới được tự
		// tính lại; cùng chữ ký thì bỏ qua (chống tự tính lặp khi mở trang /
		// nạp nháp / nhận kết quả cũ).
		calc_signature: function (row, opts) {
			const r = row || {};
			const o = opts || {};
			const vars = _parse_vars(r.vars !== undefined ? r.vars : r.al_bom_vars);
			return JSON.stringify([
				r.al_bom || "",
				r.al_bom_version || "",
				vars,
				_num(r.qty) > 0 ? _num(r.qty) : 1,
				_product_uom(r.uom, o.bom_uom || ""),
				r.item_code || r.product_code || "",
				o.price_list || "",
				o.currency || "",
				logic.line_edits_from_row(r),
			]);
		},

		// Đọc bản đồ sửa tay dòng vật tư từ `line_edits` (object) hoặc chuỗi JSON
		// `al_line_edits` (custom field trên Quotation Item) — chấp nhận cả hai
		// nguồn; thiếu/hỏng ⇒ `{}`.
		parse_line_edits: function (raw) {
			return _parse_line_edits(raw);
		},

		line_edits_from_row: function (row) {
			const r = row || {};
			const sources = [r.line_edits, r.al_line_edits, r.custom_al_line_edits];
			for (let i = 0; i < sources.length; i += 1) {
				const parsed = _parse_line_edits(sources[i]);
				if (Object.keys(parsed).length) return parsed;
			}
			return {};
		},

		// Bọc lại hàm nạp dòng để test Node kiểm được dữ liệu sửa tay trả từ máy chủ.
		normalize_loaded_row: function (raw) {
			return normalize_loaded_row(raw);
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

		// Cờ bấm tính toán của dòng + trạng thái/nhãn/màu hiển thị theo cờ.
		row_calc_attempted: function (row) {
			return _row_calc_attempted(row);
		},

		row_display_status: function (row) {
			return _row_display_status(row);
		},

		row_show_warning: function (row) {
			return _row_calc_attempted(row);
		},

		row_status_text: function (row) {
			const code = _row_display_status(row);
			if (code === "stale") return __("Tham số đã đổi — cần tính lại");
			return logic.status_label(code);
		},

		row_status_badge_class: function (row) {
			const code = _row_display_status(row);
			if (code === "stale") return "al-pc-badge-stale";
			return logic.status_class(code);
		},

		// Nhãn tham số nhanh: nhãn diễn giải + ký hiệu/tên biến `[var_name]`;
		// đơn vị lấy từ metadata máy chủ (`ui_unit`); nhãn đã có đơn vị/tên
		// biến thì giữ nguyên, thiếu metadata thì trả nhãn trơn.
		quick_param_label: function (raw_label, metadata) {
			const label = String(raw_label || "").trim();
			if (!label) return "";
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const unit = String(meta.ui_unit || "").trim();
			const varName = String(meta.var_name || "").trim();
			let out = __(label);
			if (unit) {
				const safe_unit = unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
				const has_unit = /\([^)]*\)\s*$/.test(label)
					|| new RegExp("(^|[^A-Za-z0-9])" + safe_unit + "($|[^A-Za-z0-9])", "i").test(label);
				if (!has_unit) out += " (" + unit + ")";
			}
			if (varName && label !== varName) {
				const safe_name = varName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
				const has_name = new RegExp("(^|[^A-Za-z0-9_])" + safe_name
					+ "($|[^A-Za-z0-9_])").test(label);
				if (!has_name) out += " [" + varName + "]";
			}
			return out;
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
			const meta_ctx = o.meta || o.metadata || {};
			if (apply_vars.length) {
				params_text = logic.params_text_from_vars(vars, apply_vars, o.color_names || {}, meta_ctx);
			} else {
				params_text = logic.sanitize_params_text(params_text, apply_vars, o.color_names || {}, meta_ctx);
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
				calc_attempted: o.calc_attempted !== undefined ? !!o.calc_attempted : false,
				note: note,
				stale: false,
				al_bom: p.al_bom || "",
				al_bom_version: p.al_bom_version || "",
				al_bom_vars: p.al_bom_vars || "{}",
				al_bom_result: p.result_json || (result ? JSON.stringify(result) : ""),
				result: result,
				product_code: p.product_code || p.item_code || "",
				item_image: o.item_image !== undefined ? o.item_image : (p.item_image || ""),
				image_cleared: !!(o.image_cleared !== undefined
					? o.image_cleared : p.image_cleared),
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
				uom: _product_uom(p.uom || o.uom || "", (p.bom_meta && p.bom_meta.uom) || ""),
				brand: (p.bom_meta && p.bom_meta.brand) || p.brand || "",
				profile_system: p.profile_system || (p.bom_meta && (p.bom_meta.profile_system_name || p.bom_meta.profile_system_code)) || "",
				accessory_set: p.accessory_set
					|| (p.bom_meta && (p.bom_meta.accessory_set || p.bom_meta.accessory_set_code || p.bom_meta.accessory_set_name)) || "",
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
				// Vai trò Rộng/Cao lấy từ metadata máy chủ (`ui_role`/
				// `variable_roles`), ⛔ đoán tên biến theo danh sách biến.
				const sizeRoles = logic.collect_variable_roles({ meta: m, config: cfg });
				const widthRole = sizeRoles.width;
				const heightRole = sizeRoles.height;
				if (widthRole.var_name && _has_value(o.width)) {
					vars[widthRole.var_name] = _num(o.width) || o.width;
					sizes.push({
						var_name: widthRole.var_name,
						ui_role: "width",
						label: widthRole.label || widthRole.var_name,
						value: o.width,
						unit: widthRole.unit || "",
					});
				}
				if (heightRole.var_name && _has_value(o.height)) {
					vars[heightRole.var_name] = _num(o.height) || o.height;
					sizes.push({
						var_name: heightRole.var_name,
						ui_role: "height",
						label: heightRole.label || heightRole.var_name,
						value: o.height,
						unit: heightRole.unit || "",
					});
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
				calc_attempted: false,
				note: "",
				stale: false,
				al_bom: bom,
				al_bom_version: String(o.version || cfg.current_version || m.current_version || ""),
				al_bom_version_name: String(o.version_name || m.version_name || m.version_label || ""),
				al_bom_vars: JSON.stringify(vars),
				al_bom_result: "",
				result: null,
				item_image: String(o.image !== undefined ? o.image : (m.item_image || cfg.item_image || "")),
				image_cleared: false,
				al_bom_name: m.bom_name || cfg.bom_name || "",
				bom_code: bom_code,
				uom: _product_uom(o.uom || m.uom || "", cfg.uom || m.uom || ""),
				brand: m.brand || cfg.brand || "",
				profile_system: m.profile_system_name || m.profile_system_code || cfg.profile_system_name || "",
				accessory_set: o.accessory_set || m.accessory_set
					|| cfg.accessory_set || m.accessory_set_code || m.accessory_set_name
					|| cfg.accessory_set_name || "",
				accessory_brand: m.accessory_brand || "",
				product_type: m.product_type_name || cfg.product_type_name || "",
				item_description: String(m.item_description || m.description || ""),
				cost_template: m.cost_template_name || m.cost_template || cfg.cost_template_name || "",
				glass_summary: glass_summary,
				sizes: sizes,
				vars: vars,
			};
		},

		// Nguồn metadata có thể là `state` (meta/config/var_meta), object meta
		// gộp, hoặc config BOM — gom các nơi có thể chứa `variable_roles`.
		_variable_role_sources: function (metadata) {
			const m = metadata && typeof metadata === "object" ? metadata : {};
			const out = [];
			const push = (obj) => {
				if (obj && typeof obj === "object") out.push(obj);
			};
			push(m);
			if (m.meta) push(m.meta);
			if (m.config) push(m.config);
			if (m.bomConfig) push(m.bomConfig);
			return out;
		},

		// Khoá kỹ thuật trong `al_bom_vars` (vd map kính/màu, override cấu hình)
		// do máy chủ khai trong `variable_keys`; thiếu metadata ⇒ rỗng.
		variable_key: function (metadata, name) {
			const key = String(name || "").trim();
			if (!key) return "";
			const sources = logic._variable_role_sources(metadata);
			for (let i = 0; i < sources.length; i += 1) {
				const keys = sources[i].variable_keys;
				if (keys && typeof keys === "object" && _has_value(keys[key])) {
					return String(keys[key]).trim();
				}
			}
			return "";
		},

		// Toàn bộ tên khoá kỹ thuật máy chủ khai (`variable_keys`) — dùng để
		// giữ lại khi gộp biến theo metadata BOM hiện tại.
		variable_key_names: function (metadata) {
			const out = [];
			const sources = logic._variable_role_sources(metadata);
			sources.forEach((src) => {
				const keys = src && src.variable_keys;
				if (!keys || typeof keys !== "object") return;
				Object.keys(keys).forEach((k) => {
					const name = String(keys[k] || "").trim();
					if (name && out.indexOf(name) < 0) out.push(name);
				});
			});
			return out;
		},

		// Vai trò hiển thị của biến (Rộng/Cao/Vị trí lắp/Độ dày/Màu) chỉ đọc
		// metadata máy chủ: `variable_roles`, `variables[].ui_role`,
		// `selection_variables[].ui_role`, `var_meta[].ui_role`. Thiếu ⇒ trả
		// vai trò rỗng (trung tính), ⛔ đoán lại theo tên biến.
		collect_variable_roles: function (metadata) {
			const roles = {
				width: { var_name: "", label: "", unit: "" },
				height: { var_name: "", label: "", unit: "" },
				install_condition: { var_name: "", label: "", unit: "" },
				install_height: { var_name: "", label: "", unit: "" },
				thickness: { var_name: "", label: "", unit: "" },
				color: { var_name: "", label: "", unit: "" },
				color_vars: [],
				size_vars: [],
			};
			const sources = logic._variable_role_sources(metadata);
			const norm_entry = (entry) => {
				if (!entry || typeof entry !== "object") return null;
				const varName = String(entry.var_name || entry.name || "").trim();
				if (!varName) return null;
				return {
					var_name: varName,
					label: String(entry.label || entry.var_label || varName).trim(),
					unit: String(entry.unit || entry.ui_unit || "").trim(),
				};
			};
			const set_role = (role, entry) => {
				if (!role || !entry || !entry.var_name) return;
				if (role === "color") {
					if (roles.color_vars.indexOf(entry.var_name) < 0) {
						roles.color_vars.push(entry.var_name);
					}
					if (!roles.color.var_name) roles.color = entry;
					return;
				}
				if (Object.prototype.hasOwnProperty.call(roles, role) && !roles[role].var_name) {
					roles[role] = entry;
				}
				if ((role === "width" || role === "height")
					&& roles.size_vars.indexOf(entry.var_name) < 0) {
					roles.size_vars.push(entry.var_name);
				}
			};
			// 1) Bảng vai trò tổng hợp máy chủ trả.
			sources.forEach((src) => {
				const vr = src.variable_roles;
				if (!vr || typeof vr !== "object") return;
				["width", "height", "install_condition", "install_height", "thickness", "color"]
					.forEach((role) => {
						const entry = norm_entry(vr[role]);
						if (entry) set_role(role, entry);
					});
				["color_vars", "size_vars"].forEach((listKey) => {
					const list = Array.isArray(vr[listKey]) ? vr[listKey] : [];
					list.forEach((name) => {
						const clean = String(name || "").trim();
						if (clean && roles[listKey].indexOf(clean) < 0) roles[listKey].push(clean);
					});
				});
			});
			// 2) Từng biến mang sẵn cờ `ui_role` (get_variable_set_for_bom /
			//    get_bom_config).
			sources.forEach((src) => {
				[src.variables, src.selection_variables].forEach((list) => {
					if (!Array.isArray(list)) return;
					list.forEach((v) => {
						if (!v || typeof v !== "object") return;
						const role = String(v.ui_role || "").trim();
						if (!role) return;
						const entry = norm_entry({
							var_name: v.var_name,
							label: v.ui_label || v.var_label || v.var_name,
							unit: v.ui_unit || "",
						});
						if (entry) set_role(role, entry);
					});
				});
			});
			// 3) `get_variable_groups` trả map theo tên biến.
			sources.forEach((src) => {
				const vm = src.var_meta;
				if (!vm || typeof vm !== "object") return;
				Object.keys(vm).forEach((name) => {
					const item = vm[name] || {};
					const role = String(item.ui_role || "").trim();
					if (!role) return;
					const entry = norm_entry({
						var_name: item.var_name || name,
						label: item.ui_label || item.var_label || name,
						unit: item.ui_unit || "",
					});
					if (entry) set_role(role, entry);
				});
			});
			return roles;
		},

		// Vai trò Rộng/Cao của 1 mục trong `sizes`: ưu tiên cờ `ui_role` lưu
		// kèm mục, rồi khớp `var_name` với vai trò máy chủ trả.
		_size_role_of: function (item, roles) {
			const it = item || {};
			const explicit = String(it.ui_role || it.role || "").trim();
			if (explicit === "width" || explicit === "height") return explicit;
			const name = String(it.var_name || "").trim();
			if (!name) return "";
			if (roles && roles.width && roles.width.var_name === name) return "width";
			if (roles && roles.height && roles.height.var_name === name) return "height";
			return "";
		},

		// Giá trị màu chính của dòng: đọc các biến màu theo metadata
		// (`ui_role === "color"` / `color_vars`), ⛔ tên biến cứng.
		primary_color_value: function (vars, metadata) {
			const v = vars && typeof vars === "object" ? vars : {};
			const roles = logic.collect_variable_roles(metadata);
			const names = roles.color_vars.slice();
			if (roles.color.var_name && names.indexOf(roles.color.var_name) < 0) {
				names.unshift(roles.color.var_name);
			}
			for (let i = 0; i < names.length; i += 1) {
				const name = names[i];
				if (_has_value(v[name])) return String(v[name]).trim();
			}
			return "";
		},

		// Dòng sau khi "Tính lại giá" từ kết quả preview_bom.
		// `suppress_warnings: true` (tự tính ngầm khi chưa bấm tính) giữ dòng ở
		// trạng thái trung tính "Chưa tính giá", ⛔ ghi cảnh báo.

		row_with_result: function (row, result, opts) {
			const o = opts || {};
			const next = Object.assign({}, row || {});
			next.stale = false;
			if (o.vars && typeof o.vars === "object") {
				next.vars = Object.assign({}, o.vars);
				next.al_bom_vars = JSON.stringify(o.vars);
			}
			if (o.params_text !== undefined) next.params_text = o.params_text;
			if (o.calc_attempted !== undefined) next.calc_attempted = !!o.calc_attempted;
			const finalize = (out) => {
				if (o.suppress_warnings && out.calc_status === "error") {
					out.calc_status = "unpriced";
					out.note = "";
					out.result = null;
					out.al_bom_result = "";
					out.weight_kg = 0;
					_clear_price_fields(out);
				}
				return out;
			};
			if (o.error) {
				next.calc_status = "error";
				next.note = o.error;
				_clear_price_fields(next);
				next.result = null;
				next.al_bom_result = "";
				next.weight_kg = 0;
				return finalize(next);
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
				return finalize(next);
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
			return finalize(next);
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
				const display_status = _row_display_status(r);
				if (display_status === "priced") {
					total_qty += _num(r.qty);
					total_weight += _num(r.weight_kg);
					total_amount += _num(r.amount);
					priced_count += 1;
				} else if (display_status === "stale") {
					// Dòng đã tính giá nhưng vừa đổi tham số ⇒ giá cũ không còn
					// dùng được, ⛔ cộng vào tổng.
					stale_count += 1;
				} else {
					unpriced_count += 1;
					if (display_status === "error") error_count += 1;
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
			if (_row_display_status(row) !== "priced") return 0;
			if (!logic.vat_valid_rate(vat_rate)) return 0;
			const rate = _num(vat_rate);
			return _round(_num(row.amount) * rate / 100, 2);
		},

		row_grand_total: function (row, vat_rate) {
			return _round(_num(row && row.amount) + logic.row_vat_amount(row, vat_rate), 2);
		},

		// Kích thước đọc được: ưu tiên danh sách `sizes` (theo vai trò metadata),
		// rồi biến Rộng/Cao, rồi params_text. Thiếu metadata ⇒ trung tính.
		row_dimensions_text: function (row, metadata) {
			const r = row || {};
			const roles = logic.collect_variable_roles(metadata);
			const sizes = Array.isArray(r.sizes) ? r.sizes : [];
			let width = null, height = null, unit = "";
			sizes.forEach((item) => {
				if (!item || typeof item !== "object") return;
				const val = item.value;
				if (!_has_value(val)) return;
				const role = logic._size_role_of(item, roles);
				const itemUnit = String(item.unit || "").trim();
				if (role === "width") {
					if (width === null) {
						width = val;
						unit = unit || itemUnit || roles.width.unit || "";
					}
				} else if (role === "height") {
					if (height === null) {
						height = val;
						unit = unit || itemUnit || roles.height.unit || "";
					}
				}
			});
			if (width !== null && height !== null) {
				const suffix = unit ? " " + unit : "";
				return String(width) + " × " + String(height) + suffix;
			}
			const vars = _parse_vars(r.vars !== undefined ? r.vars : r.al_bom_vars);
			const wKey = roles.width.var_name;
			const hKey = roles.height.var_name;
			if (wKey && hKey && _has_value(vars[wKey]) && _has_value(vars[hKey])) {
				const u = roles.width.unit || roles.height.unit || "";
				return String(vars[wKey]) + " × " + String(vars[hKey]) + (u ? " " + u : "");
			}
			const params = String(r.params_text || "").trim();
			return logic.sanitize_params_text(params, null, {}, metadata || {});
		},

		// Kích thước Rộng/Cao của dòng: đọc `sizes`/`vars`/`params_text` theo
		// vai trò + nhãn biến máy chủ trả. Thiếu metadata ⇒ trả rỗng.
		row_size_values: function (row, metadata) {
			const r = row || {};
			const roles = logic.collect_variable_roles(metadata);
			const sizes = Array.isArray(r.sizes) ? r.sizes : [];
			let width = "", height = "";
			sizes.forEach((item) => {
				if (!item || typeof item !== "object") return;
				const val = item.value;
				if (!_has_value(val)) return;
				const role = logic._size_role_of(item, roles);
				if (!width && role === "width") width = String(val);
				else if (!height && role === "height") height = String(val);
			});
			const vars = _parse_vars(r.vars !== undefined ? r.vars : r.al_bom_vars);
			if (!width && roles.width.var_name && _has_value(vars[roles.width.var_name])) {
				width = String(vars[roles.width.var_name]);
			}
			if (!height && roles.height.var_name && _has_value(vars[roles.height.var_name])) {
				height = String(vars[roles.height.var_name]);
			}
			const params = String(r.params_text || "").trim();
			const value_by_label = (entry) => {
				const label = String((entry && entry.label) || "").trim();
				if (!params || !label) return "";
				const safe = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
				const found = new RegExp(safe + "\\s*:\\s*([^·\\n]+)", "i").exec(params);
				return found ? found[1].trim() : "";
			};
			if (!width && roles.width.var_name) width = value_by_label(roles.width);
			if (!height && roles.height.var_name) height = value_by_label(roles.height);
			return { width: width, height: height };
		},

		// Vị trí lắp đặt đọc được: chỉ dùng vai trò metadata máy chủ (biến
		// điều kiện/vị trí + chiều cao lắp + nhãn/đơn vị). Thiếu metadata ⇒
		// trung tính («—»), ⛔ đoán tên biến bằng regex.
		install_position_text: function (row, line, metadata) {
			const direct = String((line && line.install_position) || "").trim();
			if (direct && direct !== "—") return direct;
			const r = row || {};
			const vars = _parse_vars(r.vars !== undefined ? r.vars : r.al_bom_vars);
			const roles = logic.collect_variable_roles(metadata);
			const condKey = roles.install_condition.var_name;
			const heightKey = roles.install_height.var_name;
			const condition = condKey && _has_value(vars[condKey])
				? String(vars[condKey]).trim() : "";
			const heightRaw = heightKey && _has_value(vars[heightKey])
				? String(vars[heightKey]).trim() : "";
			let height = "";
			if (heightRaw) {
				const n = _num(heightRaw);
				if (n > 0) {
					height = Math.abs(n - Math.round(n)) < 1e-9
						? String(Math.round(n)) : String(n).replace(".", ",");
				} else {
					height = heightRaw;
				}
			}
			if (!condition && !height) return "—";
			const heightRole = roles.install_height;
			const unit = String(heightRole.unit || "").trim();
			const heightText = height ? (height + unit) : "";
			const label = String(heightRole.label || "")
				.replace(/\s*\([^)]*\)\s*$/, "").trim();
			if (condition && heightText) {
				return (condition + " · " + [label, heightText].filter(Boolean).join(" ")).trim();
			}
			if (heightText) return [label, heightText].filter(Boolean).join(" ").trim();
			return condition;
		},

		// Gộp giá trị mặc định của biến/BOM vào vars dòng (⛔ ghi đè giá trị
		// người dùng đã nhập còn hợp lệ). Giá trị Select không còn trong danh sách
		// lựa chọn mới (vd đổi bộ phụ kiện) coi như không hợp lệ ⇒ bỏ để nhận mặc định.
		merge_variable_defaults: function (vars, variables, defaults) {
			const out = Object.assign({}, vars || {});
			const extra = defaults && typeof defaults === "object" ? defaults : {};
			const set_missing = (name, val) => {
				if (!name || _has_value(out[name])) return;
				if (_has_value(val)) out[name] = val;
			};
			const select_options_of = (item) => String((item && item.select_options) || "")
				.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
			const list = Array.isArray(variables) ? variables : [];
			const optional_accessory = {};
			list.forEach((v) => {
				if (v && v.var_name && _is_optional_accessory_select(v)) {
					optional_accessory[String(v.var_name)] = true;
				}
			});
			// Bỏ trước các giá trị Select không còn hợp lệ theo metadata hiện tại.
			list.forEach((v) => {
				if (!v || !v.var_name) return;
				const name = String(v.var_name);
				if (String(v.var_type || "") !== "Select" || !_has_value(out[name])) return;
				const opts = select_options_of(v);
				if (opts.length && opts.indexOf(String(out[name])) < 0) delete out[name];
			});
			Object.keys(extra).forEach((k) => {
				if (optional_accessory[k]) return;
				set_missing(k, extra[k]);
			});
			list.forEach((v) => {
				if (!v || !v.var_name) return;
				const name = String(v.var_name);
				const isSelect = String(v.var_type || "") === "Select";
				const opts = isSelect ? select_options_of(v) : [];
				// Phụ kiện không bắt buộc: chỉ giữ giá trị người dùng đã chọn (còn
				// hợp lệ) — ⛔ tự điền mặc định/first option khi chưa chọn.
				if (optional_accessory[name]) return;
				let def = v.default_value;
				if (isSelect && opts.length && (!_has_value(def) || opts.indexOf(String(def)) < 0)) {
					def = opts[0];
				}
				set_missing(name, def);
				if (!_has_value(out[name]) && isSelect && opts.length) out[name] = opts[0];
			});
			return out;
		},

		// Bỏ biến đã lưu không còn định nghĩa trong metadata BOM hiện tại; vẫn
		// giữ khoá kỹ thuật máy chủ khai (`variable_keys`, vd _profile_system,
		// map kính/màu, extra_vars) để ⛔ mất cấu hình/override người dùng.
		prune_vars_to_metadata: function (vars, meta, config) {
			const source = vars && typeof vars === "object" ? vars : {};
			const m = meta || {};
			if (!Array.isArray(m.variables)) return Object.assign({}, source);
			const allowed = {};
			m.variables.forEach((v) => {
				if (v && v.var_name) allowed[String(v.var_name)] = true;
			});
			const cfg = config || {};
			(Array.isArray(cfg.selection_variables) ? cfg.selection_variables : []).forEach((sv) => {
				if (sv && sv.var_name) allowed[String(sv.var_name)] = true;
			});
			logic.variable_key_names({ meta: m, config: cfg }).forEach((name) => {
				if (name) allowed[name] = true;
			});
			const extraKey = logic.variable_key({ meta: m, config: cfg }, "extra_vars") || "extra_vars";
			allowed[extraKey] = true;
			const out = {};
			Object.keys(source).forEach((name) => {
				// Khoá hệ thống nội bộ còn lại (nếu metadata chưa kịp khai) giữ nguyên.
				if (allowed[name] || name.charAt(0) === "_") out[name] = source[name];
			});
			return out;
		},

		// Gộp mặc định biến từ cấu hình BOM (hệ nhôm + lựa chọn phụ kiện) và
		// metadata biến — ⛔ ghi đè giá trị người dùng đã chọn; đồng thời bỏ
		// biến không còn định nghĩa theo metadata BOM hiện tại.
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
				// Phụ kiện không bắt buộc: ⛔ tự điền mặc định/first option.
				if (_is_optional_accessory_select(sv)) return;
				const name = String(sv.var_name);
				const opts = String(sv.select_options || "").split(/\r?\n/)
					.map((x) => x.trim()).filter(Boolean);
				const isSelect = String(sv.var_type || "") === "Select";
				let def = sv.default_value;
				if (isSelect && opts.length && (!_has_value(def) || opts.indexOf(String(def)) < 0)) {
					def = opts[0];
				}
				if (_has_value(def)) {
					if (!_has_value(defaults[name])) defaults[name] = def;
					return;
				}
				if (_has_value(defaults[name])) return;
				if (opts.length) defaults[name] = opts[0];
			});
			const merged = logic.merge_variable_defaults(vars, variables, defaults);
			// Chỉ xoá đúng các khoá biến phụ kiện cũ vừa bị bỏ khi đổi bộ phụ kiện;
			// giữ nguyên biến khác và extra_vars người dùng.
			const dropped = (meta && Array.isArray(meta._dropped_vars)) ? meta._dropped_vars : [];
			dropped.forEach((name) => {
				const key = String(name || "");
				if (key) delete merged[key];
			});
			return logic.prune_vars_to_metadata(merged, meta, config);
		},

		// Đủ giá trị đầu vào để tính tự động? (biến bắt buộc + biến nhập không có mặc định)
		vars_ready: function (variables, vars) {
			const v = vars || {};
			const list = Array.isArray(variables) ? variables : [];
			let any_required = false;
			for (let i = 0; i < list.length; i += 1) {
				const item = list[i];
				if (!item || !item.var_name) continue;
				const name = String(item.var_name);
				if (item.is_system || _var_is_hidden(item)) continue;
				if (item.is_required) any_required = true;
				if (item.is_required && !_has_value(v[name])) return false;
			}
			if (any_required) return true;
			for (let i = 0; i < list.length; i += 1) {
				const item = list[i];
				if (!item || !item.var_name) continue;
				const name = String(item.var_name);
				if (item.is_system || _var_is_hidden(item)) continue;
				// Biến khai rõ tuỳ chọn (is_required=0 — vd phụ kiện chưa tích bắt
				// buộc) ⛔ chặn tính; chỉ biến bắt buộc / chưa khai cờ mới chờ nhập.
				if (item.is_required === 0 || item.is_required === "0" || item.is_required === false) continue;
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

		// Lựa chọn «Nơi cấp» lấy từ metadata máy chủ (DocType/options + nhãn
		// dịch). Giá trị lạ được giữ lại để không mất dữ liệu; thiếu nhãn thì
		// hiện trung tính, ⛔ phơi mã.
		supplier_location_options: function (value, metadata) {
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const configured = Array.isArray(meta.supplier_locations) ? meta.supplier_locations : [];
			const current = String(value === null || value === undefined ? "" : value).trim();
			const out = [{ value: "", label: "—", description: "" }];
			const seen = { "": 1 };
			configured.forEach((opt) => {
				if (!opt || typeof opt !== "object") return;
				const val = String(opt.value === null || opt.value === undefined ? "" : opt.value).trim();
				if (!val || seen[val]) return;
				seen[val] = 1;
				// Nhãn lấy đúng option/CT-NM máy chủ trả (từ AL Bom Item); mô tả
				// nghĩa viết tắt cũng đi kèm metadata, ⛔ tự bịa trong JS.
				const label = String(opt.label || "").trim() || val;
				out.push({
					value: val,
					label: label,
					description: String(opt.description || "").trim(),
				});
			});
			if (current && !seen[current]) {
				// Giá trị cũ/lạ ngoài danh mục: giữ nguyên văn để không mất dữ liệu.
				out.push({ value: current, label: current, description: "" });
			}
			return out;
		},

		supplier_location_values: function (value, metadata) {
			return logic.supplier_location_options(value, metadata).map((opt) => opt.value);
		},

		// Lựa chọn «Góc cắt» lấy từ metadata máy chủ (Select options của AL Bom
		// Item). Giá trị lạ giữ lại để không mất dữ liệu; thiếu metadata vẫn
		// giữ đúng giá trị hiện tại.
		cut_angle_options: function (value, metadata) {
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const configured = Array.isArray(meta.cut_angle_options) ? meta.cut_angle_options : [];
			const current = String(value === null || value === undefined ? "" : value).trim();
			const out = [{ value: "", label: "—", description: "" }];
			const seen = { "": 1 };
			configured.forEach((opt) => {
				if (!opt || typeof opt !== "object") return;
				const val = String(opt.value === null || opt.value === undefined ? "" : opt.value).trim();
				if (!val || seen[val]) return;
				seen[val] = 1;
				const label = String(opt.label || "").trim() || val;
				// Mô tả cách đọc hai đầu thanh lấy từ metadata máy chủ, ⛔ bịa trong JS.
				out.push({
					value: val,
					label: label,
					description: String(opt.description || "").trim(),
				});
			});
			if (current && !seen[current]) {
				out.push({ value: current, label: current, description: "" });
			}
			return out;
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

		// Ghi chú dưới ô «Kính theo vị trí». Trước khi người dùng bấm nút tính
		// toán (`calc_attempted`), ẩn mọi cảnh báo thiếu kính/mã sai/thiếu giá —
		// chỉ hiện trạng thái trung tính «Chưa tính giá».
		glass_group_note_info: function (group, code, opts) {
			const g = group || {};
			const o = opts || {};
			if (!o.calc_attempted) {
				return { text: __("Chưa tính giá"), warning: false, suppressed: true };
			}
			const rawCode = String(code || "").trim();
			if (!rawCode) {
				// Trạng thái chưa chọn kính thực tế ưu tiên câu máy chủ trả về để
				// người dùng biết cần làm gì; ⛔ báo lỗi kỹ thuật/giá 0.
				if (g.status_message) {
					return { text: String(g.status_message), warning: true };
				}
				if (g.needs_selection || g.is_representative_glass) {
					return {
						text: __("Chưa chọn kính thực tế cho vị trí này — chọn mã kính thực tế trong danh mục rồi bấm «Tính lại»."),
						warning: true,
					};
				}
				return {
					text: __("Chưa chọn kính cho vị trí này — chọn mã kính thực tế rồi bấm «Tính lại»."),
					warning: true,
				};
			}
			const name = logic.glass_display_name(g, rawCode) || rawCode;
			const effective = String(g.effective_code || "").trim();
			const is_current = effective ? effective === rawCode : false;
			if (is_current) {
				if (g.invalid_selection) {
					return {
						text: String(g.status_message || __("Mã kính đã chọn cho vị trí này không có trong danh mục kính chuẩn. Chọn lại mã kính thực tế rồi bấm «Tính lại».")),
						warning: true,
					};
				}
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
		},

		// Tên màu: ưu tiên tên đã tải (`color_name` từ máy chủ), kế đó là nhãn
		// vừa chọn từ ô Link (giữ tạm để ⛔ nháy «Đang tải tên màu…»), cuối cùng
		// mới hiện trạng thái đang tải khi thực sự chưa có tên nào.
		color_display_while_loading: function (code, names, pending, fallback) {
			const clean = String(code === null || code === undefined ? "" : code).trim();
			if (!clean) return "";
			const map = names && typeof names === "object" ? names : {};
			const loadingText = __("Đang tải tên màu…");
			const untitled = __("Màu chưa đặt tên");
			const hasOwn = Object.prototype.hasOwnProperty.call(map, clean);
			const resolved = hasOwn ? this.color_display_label(clean, map) : "";
			if (hasOwn && resolved && resolved !== untitled) return resolved;
			const fallbackText = String(fallback === null || fallback === undefined ? "" : fallback).trim();
			if (fallbackText && fallbackText !== clean
				&& fallbackText !== loadingText && fallbackText !== untitled) {
				return fallbackText;
			}
			if (hasOwn) return resolved;
			if (/[^\x00-\x7f]/.test(clean) || clean.indexOf(" ") >= 0) return clean;
			return loadingText;
		},

		// Số liệu 1 dòng vật tư: SL, Tổng SL, Rộng/Cao/Dày, Tổng Dài, KL, thành tiền.
		// Quy ước hiển thị (Owner 2026-12-26):
		//   · Nhôm/VTP dạng dài (1D): toàn bộ chiều dài điền cột Rộng, độ dày
		//     (nếu có) điền cột Dày; Tổng Dài (m) = Rộng × Tổng SL / 1000.
		//   · Kính/tấm 2D: điền Rộng × Cao, KHÔNG điền Dày; ⛔ không có Tổng Dài.
		//   · KL: nhôm/VTP dạng dài = Tổng Dài (m) × Trọng lượng (kg/m);
		//     kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện/VTP đếm = Tổng SL.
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
			// Cờ nhôm/kính do metadata nhóm chi phí quyết định (truyền qua opts).
			const is_aluminum = !!o.is_aluminum;
			if (thickness === null && is_aluminum && _has_value(o.thickness_fallback)) {
				const t = _num(o.thickness_fallback);
				if (t > 0) thickness = t;
			}
			const sl = l.qty !== undefined && l.qty !== null && String(l.qty).trim() !== ""
				? _num(l.qty) : (_num(l.unit_qty) === 1 ? 1 : 0);
			const total_sl = sl * rq;
			const unit = String(l.unit || "").trim().toLowerCase();
			const is_area = width > 0 && height > 0;
			let kind = is_area ? "area" : "count";
			if (!is_area && (width > 0 || height > 0 || unit === "m" || unit === "mm" || unit === "kg"
				|| (is_aluminum && (!_has_value(l.qty) || total_sl > 0)))) {
				kind = "length";
			}
			const weight = _num(l.weight_per_unit);
			const length_per_unit = width > 0 ? width : (height > 0 ? height : null);
			let total_length = null;
			let kl = null;
			if (kind === "area") {
				// Tấm 2D (kính): KL = Rộng × Cao × Tổng SL / 1.000.000. Cột Tổng Dài
				// chỉ dành cho vật tư dạng dài (m) ⇒ để trống.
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
				// Phụ kiện / VTP đếm số lượng: KL = Tổng SL.
				kl = total_sl > 0 ? total_sl : null;
				total_length = null;
			}
			const unit_price = _num(l.unit_price);
			let total_qty = _num(l.total_qty);
			if (!_has_value(l.total_qty)) {
				const unit_qty = _has_value(l.unit_qty) ? _num(l.unit_qty) : 1;
				total_qty = sl * unit_qty;
			}
			let line_total = l.line_total !== undefined && l.line_total !== null && String(l.line_total).trim() !== ""
				? _num(l.line_total) : total_qty * unit_price;
			const is_glass_bucket = !!o.is_glass;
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
			const allowed = ["qty", "color", "supplier_location", "install_position", "cut_angle", "note", "uom"];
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
			} else if (field === "uom") {
				line.unit = String(value === null || value === undefined ? "" : value).trim();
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

		// Chữ người đọc cho hãng/hệ tên (XINGFA → Xingfa; giữ nguyên chữ có dấu).
		_readable_text: function (value) {
			const text = String(value === null || value === undefined ? "" : value).trim();
			if (!text) return "";
			if (/[^\x00-\x7f]/.test(text) || text.indexOf(" ") >= 0) return text;
			if (/^[A-Za-z0-9][A-Za-z0-9_\-]*$/.test(text)) {
				const words = text.split(/[_\-]+/).filter(Boolean);
				return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
			}
			return text;
		},

		// Bỏ các dòng diễn giải do bản cũ sinh để không lặp khi dựng lại.
		_strip_generated_description: function (text, metadata) {
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const keys = (Array.isArray(meta.technical_param_keys) ? meta.technical_param_keys : [])
				.map((k) => String(k || "").trim().toLowerCase()).filter(Boolean);
			const out = [];
			String(text || "").split(/\r?\n/).forEach((line) => {
				const s = line.trim();
				if (!s) return;
				if (/^[-•]?\s*(hệ\s+profile|nhôm\s+màu|nhôm|pkkk|màu\s+pk|kính|phụ\s+kiện|thông\s+số)\s*:/i.test(s)) return;
				const low = s.toLowerCase();
				if (keys.some((k) => low.indexOf(k + ":") >= 0)) return;
				out.push(s);
			});
			return out.join("\n");
		},

		// Dữ liệu diễn giải sản phẩm lấy động từ dòng + metadata máy chủ
		// (cùng quy tắc với `description_context_from_row` phía máy chủ).
		description_context: function (row, metadata) {
			const r = row || {};
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const vars = r.vars && typeof r.vars === "object" ? r.vars : _parse_vars(r.al_bom_vars);
			const result = r.result && typeof r.result === "object" ? r.result : _parse_vars(r.al_bom_result);
			const enumLabels = Object.assign({},
				_meta_enum_labels(meta),
				(meta.meta ? _meta_enum_labels(meta.meta) : {}),
				(meta.bomConfig ? _meta_enum_labels(meta.bomConfig) : {}));
			const colorNames = Object.assign({},
				(meta.color_names && typeof meta.color_names === "object") ? meta.color_names : {},
				(meta.meta && meta.meta.color_names && typeof meta.meta.color_names === "object") ? meta.meta.color_names : {});
			const glassLabels = {};
			const addGlassGroup = (list) => {
				if (!Array.isArray(list)) return;
				list.forEach((g) => {
					if (!g) return;
					(Array.isArray(g.glass_options) ? g.glass_options : []).forEach((opt) => {
						if (opt && opt.value) glassLabels[String(opt.value)] = String(opt.label || "");
					});
					if (g.effective_code && g.effective_name) {
						glassLabels[String(g.effective_code)] = String(g.effective_name);
					}
				});
			};
			addGlassGroup(meta.glass_groups);
			if (meta.meta) addGlassGroup(meta.meta.glass_groups);
			if (meta.bomConfig) addGlassGroup(meta.bomConfig.glass_groups);
			const enumLabel = (raw) => {
				const v = String(raw === null || raw === undefined ? "" : raw).trim();
				if (!v) return "";
				const lab = enumLabels[v] || enumLabels[v.toUpperCase()] || "";
				if (lab) return String(lab);
				return _is_code_like(v) ? "" : v;
			};
			const colorLabel = (raw) => {
				const labels = [];
				String(raw || "").split(",").map((x) => x.trim()).filter(Boolean).forEach((code) => {
					const nm = String(colorNames[code] || "").trim();
					const text = nm || (_is_code_like(code) ? "" : code);
					if (text && labels.indexOf(text) < 0) labels.push(text);
				});
				return labels.join(", ");
			};
			// Phân loại dòng vật tư theo cờ metadata máy chủ (`bucket_meta`:
			// `is_aluminum`, `is_glass`), ⛔ đoán theo mã nhóm chi phí cứng.
			const bucketMeta = Array.isArray(meta.bucket_meta) ? meta.bucket_meta : [];
			const bucketInfo = (code) => {
				const key = String(code || "").trim();
				if (!key) return null;
				for (let i = 0; i < bucketMeta.length; i += 1) {
					const b = bucketMeta[i] || {};
					if (String(b.code || "") === key || String(b.name || "") === key) return b;
				}
				return null;
			};
			const lineHasFlag = (ln, flag) => {
				if (!ln || typeof ln !== "object") return false;
				const info = bucketInfo(ln.cost_bucket);
				if (info && (info[flag] === true || info[flag] === 1)) return true;
				return false;
			};
			const lineColorCodes = (predicate) => {
				const out = [];
				const lines = (result && Array.isArray(result.lines)) ? result.lines : [];
				lines.forEach((ln) => {
					if (!ln || typeof ln !== "object") return;
					if (!predicate(ln)) return;
					const code = String(ln.color || "").trim();
					if (code && out.indexOf(code) < 0) out.push(code);
				});
				return out;
			};
			const pickVar = (keys) => {
				for (let i = 0; i < keys.length; i += 1) {
					const k = keys[i];
					if (k && _has_value(vars[k])) return vars[k];
				}
				return "";
			};
			const keyProfile = logic.variable_key(meta, "profile_system");
			const keyBrand = logic.variable_key(meta, "brand");
			const keyAccSet = logic.variable_key(meta, "accessory_set");
			const keyAccBrand = logic.variable_key(meta, "accessory_brand");

			const profileRaw = r.profile_system || r.profile_system_name
				|| pickVar([keyProfile]);
			const profile = profileRaw ? logic._readable_text(profileRaw) : "";
			const brandRaw = r.brand || r.aluminum_brand
				|| pickVar([keyBrand]);
			const originLabel = enumLabel(r.aluminum_origin
				|| pickVar(["aluminum_origin", "origin", "xuat_xu"]));
			let aluminum = logic._readable_text(brandRaw);
			if (aluminum && !profile) {
				if (aluminum.toLowerCase().indexOf("nhôm") !== 0) aluminum = "Nhôm " + aluminum;
				if (originLabel && aluminum.toLowerCase().indexOf(originLabel.toLowerCase()) < 0) {
					aluminum += " " + originLabel.charAt(0).toLowerCase() + originLabel.slice(1);
				}
			} else if (profile) {
				// Mẫu B: đã có «Hệ profile» ⇒ không lặp thêm dòng «Nhôm».
				aluminum = "";
			}
			let alColorCodes = lineColorCodes((ln) => lineHasFlag(ln, "is_aluminum"));
			if (!alColorCodes.length) {
				const val = logic.primary_color_value(vars, meta);
				if (_has_value(val)) alColorCodes = [String(val).trim()];
			}
			const alColor = colorLabel(alColorCodes.join(","));
			const surfaceLabel = enumLabel(r.aluminum_surface
				|| pickVar(["aluminum_surface", "surface", "surface_finish", "be_mat"]));
			let aluminumColor = "";
			if (surfaceLabel && alColor) {
				aluminumColor = surfaceLabel + " màu " + alColor.charAt(0).toLowerCase() + alColor.slice(1);
			} else {
				aluminumColor = surfaceLabel || alColor;
			}
			const accBrandRaw = r.accessory_brand
				|| pickVar([keyAccBrand]);
			const accessoryBrand = logic._readable_text(accBrandRaw);
			let accColorCodes = lineColorCodes((ln) => {
				const info = bucketInfo(ln.cost_bucket);
				if (!info) return false;
				return !(info.is_aluminum === true || info.is_aluminum === 1)
					&& !(info.is_glass === true || info.is_glass === 1);
			});
			if (!accColorCodes.length) {
				const val = r.accessory_color
					|| pickVar(["accessory_color", "pk_color", "accessory_item_color"]);
				if (_has_value(val)) accColorCodes = [String(val).trim()];
			}
			const accessoryColor = colorLabel(accColorCodes.join(","));

			let glass = "";
			if (_has_value(r.glass_summary)) {
				const names = [];
				String(r.glass_summary).split(",").map((x) => x.trim()).filter(Boolean).forEach((code) => {
					const lab = glassLabels[code] || code;
					if (lab && !_is_code_like(lab) && names.indexOf(lab) < 0) names.push(lab);
				});
				glass = names.join(", ");
			}
			if (!glass && result && Array.isArray(result.lines)) {
				const names = [];
				result.lines.forEach((ln) => {
					if (!ln || typeof ln !== "object") return;
					const isGlass = lineHasFlag(ln, "is_glass") || ln.is_glass_row
						|| ln.glass_master || ln.glass_type
						|| _num(ln.glass_thick) > 0 || _num(ln.total_thick_mm) > 0;
					if (!isGlass) return;
					const raw = ln.glass_master_name || ln.glass_name || ln.glass_type_name
						|| ln.glass_type || ln.item_name || ln.glass_master || "";
					const lab = glassLabels[String(raw)] || String(raw);
					if (lab && !_is_code_like(lab) && names.indexOf(lab) < 0) names.push(lab);
				});
				glass = names.join(", ");
			}

			let accessorySet = "";
			const accSetRaw = r.accessory_set_name || r.accessory_set
				|| pickVar([keyAccSet, "accessory_set_name"]);
			if (_has_value(accSetRaw)) {
				const text = logic._readable_text(accSetRaw);
				if (text && !_is_code_like(text)) accessorySet = text;
			}
			return {
				profile_system: profile,
				aluminum: aluminum,
				al_color: aluminumColor,
				accessory_brand: accessoryBrand,
				accessory_color: accessoryColor,
				glass: glass,
				accessory_set: accessorySet,
			};
		},

		// Diễn giải sản phẩm theo mẫu thực tế: dòng đầu tên SP + mô tả; các
		// dòng sau «- Nhãn: Giá trị» chỉ hiện khi có dữ liệu (⛔ bịa).
		row_description_lines: function (row, metadata) {
			const r = row || {};
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const titleRaw = String(r.product_name || r.item_name || "").trim();
			const descClean = logic._strip_generated_description(r.description || "", meta);
			let title = titleRaw;
			let extra = "";
			if (!title) title = descClean;
			else if (!descClean) extra = "";
			else if (descClean.toLowerCase().indexOf(title.toLowerCase()) >= 0) title = descClean;
			else if (title.toLowerCase().indexOf(descClean.toLowerCase()) >= 0) extra = "";
			else extra = descClean;
			const lines = [];
			if (title) lines.push(title);
			if (extra && extra.toLowerCase() !== title.toLowerCase()) {
				extra.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).forEach((ln) => {
					if (lines.indexOf(ln) < 0) lines.push(ln);
				});
			}
			const ctx = logic.description_context(r, meta);
			const fields = [
				["profile_system", "Hệ profile"],
				["aluminum", "Nhôm"],
				["al_color", "Nhôm màu"],
				["accessory_brand", "PKKK"],
				["accessory_color", "Màu PK"],
				["glass", "Kính"],
				["accessory_set", "Phụ kiện"],
			];
			const compact = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
			fields.forEach(([key, label]) => {
				const val = String(ctx[key] || "").trim();
				if (!val) return;
				if ((key === "glass" || key === "accessory_set") && _is_code_like(val)) return;
				const line = "- " + __(label) + ": " + val;
				if (lines.some((x) => compact(x) === compact(line) || compact(x).indexOf(compact(line)) >= 0)) return;
				lines.push(line);
			});
			const params = String(r.params_text || "").trim();
			if (params && !lines.some((x) => compact(x).indexOf(compact(params)) >= 0)) {
				lines.push(__("Thông số: {0}", [params]));
			}
			return lines;
		},

		// Diễn giải tổng hợp đầy đủ cho thẻ sản phẩm / bảng Tổng hợp báo giá.
		row_summary_text: function (row, metadata) {
			const lines = logic.row_description_lines(row, metadata);
			if (lines.length) return lines.join("\n");
			const r = row || {};
			return String(r.description || r.product_name || "—");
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

		// Tóm tắt nhóm chi phí từ kết quả engine. Bảng vai trò bucket/khoản mục
		// do máy chủ trả (`bucket_meta[].summary_role`, `cost_roles`,
		// `cost_template_items[].summary_role`); thiếu metadata ⇒ trả null
		// (giao diện hiện «—»), ⛔ đoán theo mã/nhãn.
		summarize_cost: function (result, metadata) {
			const r = result || {};
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const ct = r.cost_template && typeof r.cost_template === "object" ? r.cost_template : {};
			const buckets = r.buckets && typeof r.buckets === "object" ? r.buckets : {};
			const num_or_null = (value) => {
				if (value === undefined || value === null || String(value).trim() === "") return null;
				const n = Number(value);
				return isFinite(n) ? n : null;
			};
			const line_roles = {};
			const bucket_roles = {};
			const add_role = (map, code, role) => {
				const key = String(code || "").trim();
				const val = String(role || "").trim();
				if (key && val && !map[key]) map[key] = val;
			};
			const costRoles = meta.cost_roles && typeof meta.cost_roles === "object" ? meta.cost_roles : {};
			Object.keys(costRoles).forEach((code) => add_role(line_roles, code, costRoles[code]));
			(Array.isArray(meta.cost_template_items) ? meta.cost_template_items : []).forEach((it) => {
				if (!it) return;
				const role = it.summary_role || it.role || "";
				if (role) add_role(line_roles, it.line_code, role);
			});
			(Array.isArray(meta.bucket_meta) ? meta.bucket_meta : []).forEach((b) => {
				if (!b) return;
				const code = String(b.code || b.name || "").trim();
				if (!code) return;
				let role = String(b.summary_role || "").trim();
				if (!role) {
					if (b.is_material) role = "material";
					else if (b.is_labor) role = "labor";
					else if (b.is_machine) role = "machine";
					else if (b.is_overhead) role = "overhead";
					else if (b.is_cost) role = "cost";
					else if (b.is_profit) role = "profit";
					else if (b.is_vat) role = "vat";
					else if (b.is_sell_pre_vat) role = "sell_pre_vat";
					else if (b.is_sell) role = "sell";
				}
				if (role) bucket_roles[code] = role;
			});
			const from_template = (role) => {
				const keys = Object.keys(ct);
				for (let i = 0; i < keys.length; i += 1) {
					const key = keys[i];
					const lineRole = line_roles[key] || bucket_roles[key] || "";
					if (lineRole !== role) continue;
					const val = num_or_null(ct[key]);
					if (val !== null) return val;
				}
				return null;
			};
			const from_buckets = (role) => {
				let matched = false;
				let total = 0;
				Object.keys(buckets).forEach((key) => {
					if ((bucket_roles[key] || line_roles[key] || "") !== role) return;
					matched = true;
					total += _num(buckets[key]);
				});
				return matched ? total : null;
			};
			const pick_role = (role) => {
				const fromCt = from_template(role);
				if (fromCt !== null) return fromCt;
				return from_buckets(role);
			};
			const material = pick_role("material");
			const labor = pick_role("labor");
			const machine = pick_role("machine");
			const overhead = pick_role("overhead");
			let cost = num_or_null(r.tong_chi_phi);
			if (cost === null) cost = pick_role("cost");
			if (cost === null) {
				const parts = [material, labor, machine, overhead].filter((v) => v !== null);
				if (parts.length) {
					cost = parts.reduce((acc, v) => acc + v, 0);
				}
			}
			let sell = num_or_null(r.gia_ban);
			if (sell === null) sell = pick_role("sell_pre_vat");
			if (sell === null) sell = pick_role("sell");
			if (sell === null && cost !== null) sell = cost;
			let profit = num_or_null(r.loi_nhuan);
			if (profit === null) profit = pick_role("profit");
			if (profit === null && sell !== null && cost !== null) profit = sell - cost;
			const hasMachine = machine !== null || Object.keys(ct).some((key) => (
				(line_roles[key] || bucket_roles[key]) === "machine"
			)) || Object.keys(buckets).some((key) => (
				(bucket_roles[key] || line_roles[key]) === "machine"
			));
			return {
				material: material,
				labor: labor,
				machine: machine,
				overhead: overhead,
				cost: cost,
				profit: profit,
				sell: sell,
				has_machine: hasMachine,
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
			const tagged = rows.map((r, idx) => ({
				row: r || {},
				idx: idx + 1,
				status: _row_display_status(r || {}),
			}));
			const errors = tagged.filter((it) => it.status === "error");
			const unpriced = tagged.filter((it) => it.status === "unpriced");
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
			const stale = tagged.filter((it) => it.status === "stale");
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
				const status = _row_display_status(row);
				if (status === "error") issues.push(__("dòng {0} đang lỗi tính giá", [tag]));
				else if (status === "stale") issues.push(__("dòng {0} đã đổi tham số cần tính lại", [tag]));
				else if (status !== "priced") issues.push(__("dòng {0} chưa tính giá", [tag]));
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
					const cached = s.meta_cache && s.meta_cache[logic.meta_key_for_row(r)];
					const bomUom = (cached && cached.config && cached.config.uom) || "";
					return {
						item_code: r.item_code || r.product_code || "",
						item_name: r.product_name || "",
						product_code: r.product_code || r.item_code || "",
						customer_product_code: logic.effective_customer_code(r),
						description: r.description || "",
						params_text: logic.sanitize_params_text(r.params_text || "", (s.meta && s.meta.variables) || null, s.color_names || {}, s),
						dimensions: logic.row_dimensions_text(r, s),
						sizes: Array.isArray(r.sizes) ? r.sizes : [],
						qty: _num(r.qty),
						uom: _product_uom(r.uom, bomUom),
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
						line_edits: logic.line_edits_from_row(r),
						result: r.result || null,
						item_image: r.item_image || "",
						image: r.item_image || "",
						image_cleared: !!r.image_cleared,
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

		// Trạng thái đọc-được của báo giá đã lưu: chỉ nháp (docstatus 0) mới
		// sửa/cập nhật được; đã submit (docstatus 1) chỉ xem; đã huỷ không
		// nằm trong luồng tải lại.
		quotation_access: function (payload) {
			const p = payload || {};
			const info = p.quote_info || {};
			const rawDs = p.docstatus !== undefined ? p.docstatus : info.docstatus;
			const dsNum = Number(rawDs);
			const docstatus = isFinite(dsNum) ? Math.round(dsNum) : 0;
			const editable = p.editable !== undefined
				? (!!p.editable && docstatus === 0)
				: (p.can_update !== undefined
					? (!!p.can_update && docstatus === 0)
					: docstatus === 0);
			const isSubmitted = p.is_submitted !== undefined
				? !!p.is_submitted : (docstatus === 1);
			let label = String(p.status_label || info.status_label || "").trim();
			if (!label) {
				if (docstatus === 0) label = __("Nháp");
				else if (docstatus === 1) label = __("Đã submit");
				else label = __("Đã huỷ");
			}
			return {
				docstatus: docstatus,
				status_label: label,
				editable: editable,
				can_update: editable,
				is_submitted: isSubmitted,
			};
		},

		pricing_quotation_list: function (items) {
			const list = Array.isArray(items) ? items : [];
			const out = [];
			list.forEach((q) => {
				if (!q || typeof q !== "object") return;
				const access = logic.quotation_access(q);
				if (access.docstatus !== 0 && access.docstatus !== 1) return;
				out.push(Object.assign({}, q, {
					docstatus: access.docstatus,
					status_label: access.status_label,
					editable: access.editable,
					can_update: access.can_update,
					is_submitted: access.is_submitted,
				}));
			});
			return out;
		},

		quotation_read_only: function (state) {
			const s = state || {};
			if (s.loaded_is_submitted) return true;
			return !!s.read_only;
		},

		create_quote_button: function (state) {
			const s = state || {};
			if (logic.quotation_read_only(s)) {
				return { label: __("Báo giá đã submit — chỉ xem"), disabled: true, mode: "read_only" };
			}
			if (s.busy) {
				const updating = s.save_mode === "update";
				return {
					label: updating ? __("Đang cập nhật báo giá…") : __("Đang tạo báo giá…"),
					disabled: true,
					mode: updating ? "update" : "create",
				};
			}
			if (s.created_quotation) {
				return { label: __("Đã tạo {0}", [s.created_quotation]), disabled: true, mode: "created" };
			}
			if (String(s.loaded_quotation || "").trim()) {
				return { label: __("Cập nhật báo giá"), disabled: false, mode: "update" };
			}
			return { label: __("Tạo báo giá"), disabled: false, mode: "create" };
		},

		// Yêu cầu lưu báo giá: đang tải báo giá NHÁP ⇒ cập nhật đúng phiếu đó;
		// chưa tải báo giá ⇒ tạo mới. Báo giá đã submit ⇒ không cho lưu.
		save_quotation_request: function (state) {
			const s = state || {};
			if (logic.quotation_read_only(s)) return null;
			const payload = logic.build_create_payload(s);
			const quotation = String(s.loaded_quotation || "").trim();
			const args = {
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
			};
			if (quotation) {
				args.quotation = quotation;
				return {
					method: "alumglass.api.pricing_center.update_quotation_from_rows",
					args: args,
					updating: true,
					quotation: quotation,
				};
			}
			return {
				method: "alumglass.api.pricing_center.create_quotation_from_rows",
				args: args,
				updating: false,
				quotation: "",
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

		applied_matches_current: function (applied, snapshot, metadata) {
			if (!applied) return false;
			if (logic.applied_has_issues(applied)) return false;
			return !logic.applied_is_stale(applied, snapshot, metadata);
		},

		applied_is_stale: function (applied, snapshot, metadata) {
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
				color: logic.primary_color_value(vars, metadata),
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

		merge_quick_params_into_vars: function (base_vars, quick, metadata) {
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
			const roles = logic.collect_variable_roles(metadata);
			const colorKey = roles.color.var_name
				|| (roles.color_vars.length ? roles.color_vars[0] : "");
			if (colorKey) {
				if (color !== "") vars[colorKey] = color;
				else delete vars[colorKey];
			}
			const extraKey = logic.variable_key(metadata, "extra_vars");
			if (extraKey && (!vars[extraKey] || typeof vars[extraKey] !== "object"
				|| Array.isArray(vars[extraKey]))) {
				vars[extraKey] = {};
			}
			return vars;
		},

		build_quick_dialog_vars: function (applied, quick, metadata) {
			return logic.merge_quick_params_into_vars(
				logic.vars_from_applied(applied), quick, metadata);
		},

		add_row_block_reason: function (applied, snapshot, metadata) {
			if (!applied) {
				return __("Chưa có kết quả tính giá — bấm «Chọn tham số & tính giá» để chọn tham số và tính giá trước.");
			}
			if (logic.applied_has_issues(applied)) {
				return __("Kết quả tính giá hiện tại cần kiểm tra nên chưa thêm dòng được. Sửa tham số rồi bấm «Tính lại theo tham số mới» hoặc mở «Chọn tham số & tính giá» để áp dụng lại.");
			}
			if (logic.applied_is_stale(applied, snapshot, metadata)) {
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

		enum_display_label: function (value, metadata) {
			const text = String(value === null || value === undefined ? "" : value).trim();
			if (!text) return "";
			const labels = _meta_enum_labels(metadata);
			const mapped = labels[text] || labels[text.toUpperCase()];
			if (mapped !== undefined && mapped !== null && String(mapped).trim() !== "") {
				return String(mapped);
			}
			if (/[^\x00-\x7f]/.test(text) || text.indexOf(" ") >= 0) return text;
			// Thiếu nhãn từ metadata ⇒ trung tính, ⛔ tự chế nhãn từ mã.
			return _neutral_enum_label();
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

		sanitize_params_text: function (text, variables, colorNames, metadata) {
			const raw = String(text || "").trim();
			if (!raw) return "";
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const varsList = Array.isArray(variables) ? variables : [];
			const hiddenKeyList = Array.isArray(meta.technical_param_keys)
				? meta.technical_param_keys
				: (Array.isArray(meta.hidden_param_keys) ? meta.hidden_param_keys : []);
			const hiddenKeys = {};
			hiddenKeyList.forEach((key) => {
				const clean = String(key || "").trim().toLowerCase();
				if (clean) hiddenKeys[clean] = 1;
			});
			const byKey = {};
			varsList.forEach((v) => {
				if (!v) return;
				const name = String(v.var_name || "").trim().toLowerCase();
				const label = String(v.var_label || "").trim().toLowerCase();
				if (name) byKey[name] = v;
				if (label) byKey[label] = v;
			});
			const enumLabels = _meta_enum_labels(meta);
			const replace_enum_codes = (value) => {
				let out = String(value === null || value === undefined ? "" : value).trim();
				Object.keys(enumLabels).forEach((code) => {
					const rawCode = String(code || "");
					const label = String(enumLabels[code] || "").trim();
					if (!rawCode || !label) return;
					const safe = rawCode.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
					const re = new RegExp("(?<![A-Za-z0-9_])" + safe + "(?![A-Za-z0-9_])", "gi");
					out = out.replace(re, label);
				});
				return out;
			};
			const sanitize_value = (value, var_def) => {
				let out = String(value === null || value === undefined ? "" : value).trim();
				if (!out) return "";
				if (var_def && String(var_def.var_type || "") === "Select") {
					return logic.enum_display_label(out, meta);
				}
				if (var_def && (var_def.is_color_link || var_def.is_color_link === 1)) {
					return logic.color_display_label(out, colorNames || {});
				}
				out = replace_enum_codes(out);
				if (_is_code_like(out)) return _neutral_value_label();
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
				const lower_key = key.trim().toLowerCase();
				const var_def = key ? (byKey[clean_key] || byKey[lower_key] || null) : null;
				if (var_def && _var_is_hidden(var_def)) return;
				if (clean_key && hiddenKeys[clean_key]) return;
				if (lower_key && hiddenKeys[lower_key]) return;
				if (var_def && var_def.var_name && hiddenKeys[String(var_def.var_name).toLowerCase()]) return;
				const shown = sanitize_value(value, var_def);
				if (!shown) return;
				let shown_key = var_def && var_def.var_label ? String(var_def.var_label) : key;
				if (shown_key && _is_code_like(shown_key)) shown_key = __("Thông số chưa đặt tên");
				out.push(shown_key ? shown_key + ": " + shown : shown);
			});
			return out.join(" · ");
		},

		params_text_from_vars: function (vars, variables, colorNames, metadata) {
			const v = vars || {};
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const varsList = Array.isArray(variables) ? variables : [];
			const enumLabels = _meta_enum_labels(meta);
			const parts = [];
			varsList.forEach((var_def) => {
				if (!var_def || !var_def.var_name || parts.length >= 6) return;
				if (_var_is_hidden(var_def)) return;
				const name = String(var_def.var_name);
				const raw = v[name];
				if (raw === undefined || raw === null || typeof raw === "object") return;
				if (String(raw).trim() === "") return;
				const label = String(var_def.var_label || "").trim() || __("Thông số chưa đặt tên");
				let display = String(raw);
				if (String(var_def.var_type || "") === "Select") {
					display = logic.enum_display_label(raw, meta);
				} else if (String(var_def.var_type || "") === "Check" || typeof raw === "boolean") {
					display = (raw === true || raw === 1 || String(raw).toLowerCase() === "true" || String(raw) === "1")
						? __("Có") : __("Không");
				} else if (var_def.is_color_link || var_def.is_color_link === 1) {
					display = logic.color_display_label(raw, colorNames || {});
				} else if (enumLabels[String(raw).toUpperCase()] !== undefined) {
					display = logic.enum_display_label(raw, meta);
				} else if (_is_code_like(raw)) {
					display = _neutral_value_label();
				}
				parts.push(label + ": " + display);
			});
			return parts.join(" · ");
		},

		applied_params_text: function (applied, variables, colorNames, metadata) {
			const p = applied || {};
			const text = String(p.params_text || "").trim();
			if (text) return logic.sanitize_params_text(text, variables, colorNames || {}, metadata);
			return logic.params_text_from_vars(p.vars || {}, variables, colorNames || {}, metadata);
		},

		// Bọc lại hàm module-level để test Node gọi được cùng logic với trang.
		merge_config_into_meta: function (meta, config) {
			return merge_config_into_meta(meta, config);
		},

		is_optional_accessory_select: function (item) {
			return _is_optional_accessory_select(item);
		},

		select_display_config: function (v, currentValue, metadata) {
			return select_display_config(v, currentValue, metadata);
		},

		bucket_label_for: function (state, code) {
			return bucket_label_for(state, code);
		},

		// Nhãn người đọc cho TIÊU ĐỀ đầu nhóm vật tư (cost_bucket): khác
		// `bucket_label_for` ở chỗ thiếu mã ⇒ «Chưa phân nhóm» (⛔ «Nhóm khác»).
		bucket_group_label_for: function (state, code) {
			return bucket_group_label_for(state, code);
		},

		// ── Sửa dòng vật tư: trường nào mới phải tính lại ──────────────
		// Chỉ SL phục vụ tính toán lại (buckets/mẫu giá/thành tiền) ⇒ mới kích
		// hoạt tính lại máy chủ với `line_edits`. Màu sắc, nơi cấp, vị trí lắp
		// đặt, góc cắt, ghi chú chỉ cập nhật dữ liệu dòng (màu vẫn ghi vào
		// line_edits để lần tính lại sau giữ đúng), ⛔ kích hoạt tính lại.
		line_edit_needs_recalc: function (field) {
			const f = String(field || "").trim();
			return f === "qty";
		},

		line_manual_qty: function (line, idx, edits) {
			const map = edits && typeof edits === "object" ? edits : {};
			const ov = map[logic.line_edit_key(line, idx)];
			return !!(ov && typeof ov === "object"
				&& Object.prototype.hasOwnProperty.call(ov, "qty"));
		},

		line_edit_key: function (line, idx) {
			const slug = String((line && line.slug) || "").trim();
			if (slug) return "slug:" + slug;
			return "idx:" + String(Number(idx) || 0);
		},

		// Ghi 1 lần sửa tay của dòng vật tư vào map theo dõi của sản phẩm (khoá
		// theo slug; thiếu slug mới theo vị trí) để áp lại sau mỗi lần tính lại.
		record_line_edit: function (edits, line, idx, field, value) {
			const out = Object.assign({}, edits && typeof edits === "object" ? edits : {});
			const key = logic.line_edit_key(line, idx);
			const row = Object.assign({}, out[key] && typeof out[key] === "object" ? out[key] : {});
			if (field === "qty") {
				// SL phải lớn hơn 0: ô trống/0 bị bỏ qua, giữ nguyên sửa tay cũ
				// thay vì âm thầm đổi SL thành 0 rồi tính lại theo 0.
				const qty = _num(value);
				if (!(qty > 0)) return out;
				row.qty = qty;
			} else {
				row[String(field)] = String(value === null || value === undefined ? "" : value).trim();
			}
			out[key] = row;
			return out;
		},

		// Áp lại các sửa tay đã ghi lên kết quả dòng để hiển thị TẠM (trước khi
		// máy chủ trả kết quả tính lại). ⛔ nguồn kết quả cuối và ⛔ cộng lại
		// buckets/cost_template ở client — máy chủ tính lại theo `line_edits`.
		apply_line_overrides: function (result, edits) {
			if (!result || typeof result !== "object" || !Array.isArray(result.lines)) return result;
			const map = edits && typeof edits === "object" ? edits : {};
			if (!Object.keys(map).length) return result;
			const next = Object.assign({}, result);
			next.lines = result.lines.map((line, idx) => {
				if (!line || typeof line !== "object") return line;
				const key = logic.line_edit_key(line, idx);
				const ov = map[key];
				if (!ov || typeof ov !== "object" || !Object.keys(ov).length) return line;
				const copy = Object.assign({}, line);
				["supplier_location", "install_position", "cut_angle", "note", "color"].forEach((f) => {
					if (Object.prototype.hasOwnProperty.call(ov, f)) copy[f] = ov[f];
				});
				if (Object.prototype.hasOwnProperty.call(ov, "uom")) copy.unit = ov.uom;
				if (Object.prototype.hasOwnProperty.call(ov, "qty")) {
					const old_qty = _num(copy.qty);
					const qty = Math.max(0, _num(ov.qty));
					let unit_qty = _has_value(copy.unit_qty) ? _num(copy.unit_qty) : null;
					if (unit_qty === null && old_qty > 0 && _has_value(copy.total_qty)) {
						unit_qty = _num(copy.total_qty) / old_qty;
					}
					if (unit_qty === null) unit_qty = 1;
					copy.qty = qty;
					copy.total_qty = _round(unit_qty * qty, 6);
					copy.line_total = _round(_num(copy.total_qty) * _num(copy.unit_price), 4);
				}
				return copy;
			});
			return next;
		},

		// ── Nhóm vật tư ở tab Chi tiết vật tư ─────────────────────────
		// Gom dòng theo mã cost_bucket của chính dữ liệu dòng (⛔ danh sách
		// nhóm cứng); tổng tiền nhóm = tổng `amount` các dòng đang hiển thị.
		detail_line_groups: function (lines, rowQty, opts) {
			const list = Array.isArray(lines) ? lines : [];
			const o = opts || {};
			const line_opts = typeof o.line_opts === "function" ? o.line_opts : function () { return {}; };
			const groups = [];
			const index = {};
			list.forEach((line, idx) => {
				if (!line || typeof line !== "object") return;
				const code = String(line.cost_bucket || "").trim();
				const key = code || "__ungrouped__";
				if (!(key in index)) {
					index[key] = groups.length;
					groups.push({
						key: key,
						code: code,
						label: code || __("Chưa phân nhóm"),
						total: 0,
						rows: [],
					});
				}
				const m = logic.line_metrics(line, rowQty, line_opts(line));
				const grp = groups[index[key]];
				grp.rows.push({ line: line, idx: idx, metrics: m });
				grp.total = _round(grp.total + _num(m.amount), 4);
			});
			return groups;
		},

		// Đánh số thứ tự liên tục 1,2,3… theo đúng thứ tự các dòng đang hiển
		// thị (nhóm thu gọn không tính để số trong nhóm đang mở không bị nhảy
		// quãng; hàng tiêu đề nhóm không tính).
		detail_line_stt: function (groups, collapsedMap) {
			const list = Array.isArray(groups) ? groups : [];
			const collapsed = collapsedMap || {};
			let counter = 0;
			const map = {};
			list.forEach((grp) => {
				if (!grp) return;
				const key = "lines:" + String(grp.key === undefined || grp.key === null ? "" : grp.key);
				if (collapsed[key]) return;
				(Array.isArray(grp.rows) ? grp.rows : []).forEach((row) => {
					if (!row || row.idx === undefined || row.idx === null) return;
					counter += 1;
					map[String(row.idx)] = counter;
				});
			});
			return map;
		},

		// ── Đơn vị + định dạng giá trị cho Cấu trúc / Phân tích chi phí ──
		// ĐVT lấy từ `unit` máy chủ trả (snapshot/template); máy chủ cũ chưa có
		// `unit` mới suy dòng diện tích = m2, còn lại là tiền VNĐ (⛔ đoán theo mã).
		cost_item_unit: function (item, code) {
			// Dùng helper dùng chung với dialog Tham số BOM nếu lõi đã nạp;
			// trang chạy đơn lẻ trong test Node (không có lõi) ⇒ quy tắc cục bộ
			// y hệt (unit → diện tích m2 → VNĐ).
			if (typeof alumglass !== "undefined" && alumglass
				&& typeof alumglass.cost_display_unit === "function") {
				return alumglass.cost_display_unit(item, code);
			}
			const it = item || {};
			const raw = String(it.unit === undefined || it.unit === null ? "" : it.unit).trim();
			if (raw) return raw;
			const label = String(it.line_label || it.label || it.cost_bucket_label || "").trim();
			if (it.is_area || /diện tích|dien tich|\barea\b/i.test(label)) return "m2";
			return "VNĐ";
		},

		is_money_unit: function (unit) {
			const u = String(unit === undefined || unit === null ? "" : unit).trim().toLowerCase();
			if (!u) return true;
			if (u === "đ" || u === "dong") return true;
			return u === "vnđ" || u === "vnd" || u.indexOf("vnđ") === 0 || u.indexOf("vnd") === 0
				|| u.indexOf("đ/") === 0;
		},

		// Ô giá trị chỉ hiện SỐ (đơn vị nằm cột ĐVT bên cạnh, ⛔ kèm "VND"/"đ").
		// Định dạng theo đơn vị: tiền/SL nguyên bỏ đuôi ",00", số lẻ giữ 2 số;
		// diện tích/tỷ lệ luôn giữ 2 số.
		format_cost_value: function (value, unit) {
			if (value === undefined || value === null || String(value).trim() === "") return "—";
			const n = Number(value);
			if (!isFinite(n)) return "—";
			const u = String(unit === undefined || unit === null ? "" : unit).trim().toLowerCase();
			const keepDecimals = /^m2|^m²|^%/.test(u) || u.indexOf("diện tích") >= 0;
			const whole = Math.abs(n - Math.round(n)) < 1e-9;
			const digits = (keepDecimals || !whole) ? 2 : 0;
			return logic.format_number(n, digits);
		},

		// Dòng bảng «Cấu trúc chi phí»: danh mục mẫu tính giá + giá trị kết quả + ĐVT.
		cost_structure_rows: function (result, config, metadata) {
			const conf = config || {};
			const meta = metadata || {};
			const ctValues = (result && result.cost_template && typeof result.cost_template === "object")
				? result.cost_template : {};
			const items = Array.isArray(conf.cost_template_items) ? conf.cost_template_items
				: (Array.isArray(meta.cost_template_items) ? meta.cost_template_items : []);
			const rows = [];
			const seen = {};
			items.forEach((item) => {
				if (!item || !item.line_code) return;
				const code = String(item.line_code);
				if (seen[code]) return;
				seen[code] = true;
				rows.push({
					code: code,
					label: cost_label_for(meta, code, item.line_label),
					formula: item.calc_formula || "",
					value: result ? ctValues[code] : undefined,
					unit: logic.cost_item_unit(item, code),
					bold: !!(item.is_subtotal || item.is_final_price || item.is_pre_vat_price),
				});
			});
			Object.keys(ctValues).forEach((code) => {
				if (seen[code]) return;
				seen[code] = true;
				const label = cost_label_for(meta, code, "");
				rows.push({
					code: code,
					label: label,
					formula: "",
					value: ctValues[code],
					unit: logic.cost_item_unit({ line_code: code, line_label: label }, code),
					bold: false,
				});
			});
			return rows;
		},

		// Metadata 1 nhóm chi phí theo mã (bucket_meta có thể theo code/name).
		_bucket_meta_entry: function (metadata, code) {
			const clean = String(code || "").trim();
			if (!clean) return null;
			const list = (metadata && Array.isArray(metadata.bucket_meta)) ? metadata.bucket_meta : [];
			for (let i = 0; i < list.length; i += 1) {
				const item = list[i] || {};
				if (String(item.code || "").trim() === clean
					|| String(item.name || "").trim() === clean) return item;
			}
			return null;
		},

		_bucket_role: function (metadata, code) {
			const info = logic._bucket_meta_entry(metadata, code);
			if (!info) return "";
			let role = String(info.summary_role || "").trim();
			if (role) return role;
			if (info.is_material) return "material";
			if (info.is_labor) return "labor";
			if (info.is_machine) return "machine";
			if (info.is_overhead) return "overhead";
			if (info.is_cost) return "cost";
			if (info.is_profit) return "profit";
			if (info.is_vat) return "vat";
			if (info.is_sell_pre_vat) return "sell_pre_vat";
			if (info.is_sell) return "sell";
			return "";
		},

		_is_aggregate_bucket: function (metadata, code) {
			const info = logic._bucket_meta_entry(metadata, code);
			if (!info) return false;
			const role = String(info.role || info.bucket_role || "").trim().toUpperCase();
			return role === "AGGREGATE" || !!info.is_aggregate;
		},

		// Phân tích chi phí theo 2 nhóm dữ liệu động:
		//   · `material_rows`: các nhóm vật liệu (nhóm lá — cộng từ `result.buckets`,
		//     không cộng nhóm tổng hợp để ⛔ đếm trùng) + tổng chi phí NVL + %.
		//   · `other_rows`: các nhóm chi phí khác lấy từ dòng mẫu tính giá lá (bỏ
		//     dòng tổng/thành tiền/giá bán/VAT/lợi nhuận và nhóm vật liệu); dòng
		//     không cùng đơn vị tiền (diện tích m2) hiện riêng, ⛔ tính % và ⛔ vào
		//     mẫu số.
		analysis_cost_groups: function (result, metadata) {
			const r = result || {};
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const buckets = r.buckets && typeof r.buckets === "object" ? r.buckets : {};
			const ct = r.cost_template && typeof r.cost_template === "object" ? r.cost_template : {};
			const items = Array.isArray(meta.cost_template_items) ? meta.cost_template_items : [];
			const non_material_roles = {
				labor: 1, machine: 1, overhead: 1, cost: 1, profit: 1, vat: 1, sell: 1, sell_pre_vat: 1,
			};
			const is_material_code = (code) => {
				if (logic._is_aggregate_bucket(meta, code)) return false;
				const role = logic._bucket_role(meta, code);
				if (role === "material") return true;
				if (non_material_roles[role]) return false;
				// Chưa khai vai trò (vd nhóm vật liệu mới thêm theo BOM) ⇒ coi là NVL.
				return true;
			};
			const sort_of = (code) => {
				const info = logic._bucket_meta_entry(meta, code);
				const n = info ? _num(info.sort_order) : 0;
				return n;
			};
			const bucketKeys = Object.keys(buckets);
			const materialKeys = bucketKeys.filter(is_material_code)
				.map((code, idx) => ({ code: code, idx: idx }))
				.sort((a, b) => {
					const sa = sort_of(a.code);
					const sb = sort_of(b.code);
					if (sa !== sb) return sa - sb;
					return a.idx - b.idx;
				})
				.map((it) => it.code);
			const material_rows = materialKeys.map((code) => ({
				code: code,
				label: bucket_label_for(meta, code),
				value: _round(buckets[code], 4),
				unit: "VNĐ",
				is_money: true,
				share: null,
			}));
			const material_total = _round(
				material_rows.reduce((acc, row) => acc + _num(row.value), 0), 4
			);
			material_rows.forEach((row) => {
				row.share = material_total > 0 ? _round(row.value / material_total * 100, 4) : null;
			});
			const materialSet = {};
			material_rows.forEach((row) => { materialSet[row.code] = true; });

			const other_rows = [];
			const seen = {};
			const seenBuckets = {};
			const push_other = (row) => {
				if (!row || !row.code || seen[row.code]) return null;
				seen[row.code] = true;
				other_rows.push(row);
				return row;
			};
			items.forEach((it) => {
				if (!it || !it.line_code) return;
				const code = String(it.line_code).trim();
				if (!code) return;
				const bucket = String(it.cost_bucket || "").trim();
				const role = String(it.summary_role || "").trim()
					|| (bucket ? logic._bucket_role(meta, bucket) : "");
				const unit = logic.cost_item_unit(it, code);
				const is_money = logic.is_money_unit(unit);
				if (it.is_subtotal || it.is_final_price || it.is_pre_vat_price) return;
				if (role === "material" || (bucket && logic._bucket_role(meta, bucket) === "material")) return;
				if (bucket && materialSet[bucket]) return;
				if (bucket && logic._is_aggregate_bucket(meta, bucket)) return;
				if (non_material_roles[role] && role !== "labor" && role !== "machine" && role !== "overhead") return;
				// Nhóm chi phí = khoản có nhóm chi phí hoặc vai trò chi phí; dòng
				// diện tích (khác đơn vị tiền) hiện riêng ⛔ tính %.
				const is_group = !!bucket || role === "labor" || role === "machine"
					|| role === "overhead" || !is_money;
				if (!is_group) return;
				const raw = ct[code];
				const value = (raw === undefined || raw === null || String(raw).trim() === "" || !isFinite(Number(raw)))
					? null : _round(raw, 4);
				const pushed = push_other({
					code: code,
					label: cost_label_for(meta, code, it.line_label),
					value: value,
					unit: unit,
					is_money: is_money,
					share: null,
				});
				if (pushed && bucket) seenBuckets[bucket] = true;
			});
			// Hợp thêm các bucket chi phí không phải vật liệu/tổng hợp có trong
			// `result.buckets` mà mẫu tính giá chưa khai (nhóm mới tự hiện, ⛔ bỏ
			// im lặng; ⛔ cộng trùng dòng mẫu đã có).
			const skip_bucket_roles = { profit: 1, vat: 1, sell: 1, sell_pre_vat: 1 };
			bucketKeys.forEach((code) => {
				if (materialSet[code] || seen[code] || seenBuckets[code]) return;
				if (logic._is_aggregate_bucket(meta, code)) return;
				const role = logic._bucket_role(meta, code);
				if (skip_bucket_roles[role]) return;
				push_other({
					code: code,
					label: bucket_label_for(meta, code),
					value: _round(buckets[code], 4),
					unit: "VNĐ",
					is_money: true,
					share: null,
				});
			});
			const other_money = other_rows.filter((row) => row.is_money);
			const other_total = _round(
				other_money.reduce((acc, row) => acc + _num(row.value), 0), 4
			);
			other_money.forEach((row) => {
				row.share = other_total > 0 ? _round(_num(row.value) / other_total * 100, 4) : null;
			});
			return {
				material_rows: material_rows,
				material_total: material_total,
				other_rows: other_rows,
				other_total: other_total,
				material_unit: "VNĐ",
			};
		},

		// Dữ liệu biểu đồ cột tab Phân tích chi phí: mỗi cột là một nhóm chi phí
		// tiền (nhóm vật liệu + nhóm chi phí khác), cộng thêm cột «Toàn bộ chi
		// phí» = tổng các nhóm tiền đó. Khoản khác đơn vị tiền (diện tích m²)
		// không đưa vào cột tiền. Tên nhóm lấy từ chính kết quả phân tích (⛔
		// danh sách/mã cứng).
		analysis_chart_bars: function (groups, materialUnit) {
			const g = groups || {};
			const fallbackUnit = materialUnit || "VNĐ";
			const bars = [];
			const collect = (rows, kind) => {
				(Array.isArray(rows) ? rows : []).forEach((row) => {
					if (!row) return;
					const unit = row.unit === undefined || row.unit === null ? fallbackUnit : row.unit;
					if (!logic.is_money_unit(unit)) return;
					if (row.value === null || row.value === undefined || String(row.value).trim() === "") return;
					const n = Number(row.value);
					if (!isFinite(n)) return;
					const code = String(row.code || "").trim();
					bars.push({
						key: code || String(row.label || ""),
						label: String(row.label || code || __("Chưa đặt tên")),
						value: _round(n, 4),
						kind: kind,
					});
				});
			};
			collect(g.material_rows, "material");
			collect(g.other_rows, "other");
			const total = _round(
				bars.reduce((acc, bar) => acc + _num(bar.value), 0), 4
			);
			if (bars.length) {
				bars.push({
					key: "__total__",
					label: __("Toàn bộ chi phí"),
					value: total,
					kind: "total",
				});
			}
			const max = bars.reduce((acc, bar) => Math.max(acc, _num(bar.value)), 0);
			bars.forEach((bar) => {
				const v = _num(bar.value);
				bar.pct = max > 0 ? _round(v / max * 100, 4) : 0;
				bar.share = (total > 0 && bar.kind !== "total")
					? _round(v / total * 100, 4) : null;
			});
			return { bars: bars, total: total, max: max };
		},

		// Bảng «Giá trị» khối 3 tab Phân tích chi phí: Giá thành/bộ, Diện tích/
		// bộ, SL, Tổng diện tích, Tổng thành tiền, Giá bán/VAT kèm ĐVT rõ ràng.
		analysis_summary_rows: function (result, metadata, row, vat_rate) {
			const r = result || {};
			const meta = metadata && typeof metadata === "object" ? metadata : {};
			const rw = row || {};
			const s = logic.summarize_cost(r, meta);
			const ct = (r.cost_template && typeof r.cost_template === "object") ? r.cost_template : {};
			const items = Array.isArray(meta.cost_template_items) ? meta.cost_template_items : [];
			let area = null;
			for (let i = 0; i < items.length; i += 1) {
				const it = items[i];
				if (!it || !it.line_code) continue;
				const unit = String(logic.cost_item_unit(it, it.line_code) || "").trim().toLowerCase();
				// Chỉ lấy dòng diện tích (m2/m²) làm «Diện tích / bộ»; dòng khác
				// đơn vị không cùng đơn vị diện tích thì bỏ qua.
				if (logic.is_money_unit(unit) || !/^m2|^m²/.test(unit)) continue;
				const raw = ct[it.line_code];
				if (raw !== undefined && raw !== null && String(raw).trim() !== "" && isFinite(Number(raw))) {
					area = _round(raw, 4);
					break;
				}
			}
			const qty = _num(rw.qty) > 0 ? _num(rw.qty) : 1;
			const vat_ok = logic.vat_valid_rate(vat_rate);
			const rate = _num(vat_rate);
			const sell = (s.sell === null || s.sell === undefined || !isFinite(Number(s.sell))) ? null : Number(s.sell);
			const vat_amount = (vat_ok && sell !== null) ? _round(sell * rate / 100, 2) : null;
			const sell_vat = (vat_amount !== null && sell !== null) ? _round(sell + vat_amount, 2) : null;
			const has_amount = rw.amount !== undefined && rw.amount !== null && String(rw.amount).trim() !== "";
			const total_amount = has_amount ? _round(rw.amount, 2) : (sell !== null ? _round(sell * qty, 2) : null);
			const total_vat = (vat_ok && total_amount !== null) ? _round(total_amount * rate / 100, 2) : null;
			const num_or_null = (v) => {
				if (v === undefined || v === null || String(v).trim() === "" || !isFinite(Number(v))) return null;
				return Number(v);
			};
			const uom = String(rw.uom || "").trim() || __("bộ");
			const rows = [
				{ key: "cost", label: __("Giá thành / bộ"), value: num_or_null(s.cost), unit: "VNĐ", strong: true },
				{ key: "profit", label: __("Lợi nhuận / bộ"), value: num_or_null(s.profit), unit: "VNĐ" },
				{ key: "sell", label: __("Giá bán / bộ (chưa VAT)"), value: sell, unit: "VNĐ" },
				{
					key: "vat",
					label: vat_ok ? __("Thuế VAT ({0}%)", [logic.format_number(rate, 2)]) : __("Thuế VAT"),
					value: vat_amount,
					unit: "VNĐ",
				},
				{ key: "sell_vat", label: __("Giá bán / bộ (đã VAT)"), value: sell_vat, unit: "VNĐ", strong: true },
				{ key: "area", label: __("Diện tích / bộ"), value: area, unit: "m2" },
				{ key: "qty", label: __("Số lượng"), value: qty, unit: uom },
				{
					key: "total_area",
					label: __("Tổng diện tích"),
					value: area === null ? null : _round(area * qty, 2),
					unit: "m2",
				},
				{ key: "total_amount", label: __("Tổng thành tiền (chưa VAT)"), value: total_amount, unit: "VNĐ" },
				{
					key: "total_vat",
					label: __("Tổng thành tiền (đã VAT)"),
					value: (total_vat === null || total_amount === null) ? null : _round(total_amount + total_vat, 2),
					unit: "VNĐ",
					strong: true,
				},
			];
			return { rows: rows, area: area, cost: s.cost, sell: s.sell, vat_amount: vat_amount };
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
						const rawVal = ctrl.get_value ? (ctrl.get_value() || "") : "";
						const typedText = ctrl.$input ? String(ctrl.$input.val() || "").trim() : "";
						const evText = e && (e.text || (e.originalEvent && e.originalEvent.text));
						const eventText = evText === undefined || evText === null ? "" : String(evText).trim();
						// Giữ nhãn vừa chọn từ lựa chọn Link TRƯỚC khi apply_link_display
						// thay chữ bằng trạng thái đang tải (ô màu chưa có trong color_names).
						let chosenText = typedText;
						if ((!chosenText || chosenText === rawVal) && eventText) chosenText = eventText;
						if (rawVal && chosenText && typeof df.__al_capture_display === "function") {
							try { df.__al_capture_display(rawVal, chosenText); } catch (err) { /* bỏ qua */ }
						}
						apply_link_display(ctrl, rawVal, chosenText);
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

	// Khoá/mở một control Frappe (ô nhập/link) khi xem báo giá đã submit.
	function set_control_read_only(ctrl, readOnly) {
		if (!ctrl) return;
		if (ctrl.df && typeof ctrl.df === "object") ctrl.df.read_only = readOnly ? 1 : 0;
		if (typeof ctrl.set_read_only === "function") {
			try { ctrl.set_read_only(!!readOnly); } catch (e) { /* bỏ qua */ }
		}
		if (ctrl.$input && ctrl.$input.length) {
			ctrl.$input.prop("disabled", !!readOnly);
			if (readOnly) ctrl.$input.attr("aria-disabled", "true");
			else ctrl.$input.removeAttr("aria-disabled");
		}
		if (ctrl.$wrapper && ctrl.$wrapper.length) {
			ctrl.$wrapper.toggleClass("is-read-only", !!readOnly);
			ctrl.$wrapper.find("input, select, textarea, button")
				.prop("disabled", !!readOnly);
		}
	}

	// Áp trạng thái chỉ-xem cho toàn bộ vùng sửa (ô nhập, nút thêm/xoá/sửa...).
	// Chỉ tác động phần tử đánh dấu `data-readonly-disabled` khi mở khoá —
	// không đụng nút vốn đang disabled vì lý do khác (đang tính, chưa có giá).
	function apply_read_only_state(state) {
		if (!state || !state.page) return;
		const ro = !!state.read_only;
		const $main = $(state.page.main);
		Object.keys(state.controls || {}).forEach((key) => {
			// Ô «Trạng thái báo giá» luôn chỉ đọc — ⛔ mở khoá khi tách nháp mới.
			if (key === "quote_status") return;
			set_control_read_only(state.controls[key], ro);
		});
		$main.find('[data-role="quote_note"]').prop("disabled", ro);
		$main.find("input, select, textarea").each(function () {
			const $el = $(this);
			if ($el.closest('[data-role="modal"]').length) return;
			if ($el.attr("data-readonly-allow") === "1") return;
			if (ro) {
				if (!$el.prop("disabled")) {
					$el.attr("data-readonly-disabled", "1").prop("disabled", true);
				}
			} else if ($el.attr("data-readonly-disabled") === "1") {
				$el.removeAttr("data-readonly-disabled").prop("disabled", false);
			}
		});
		const lockSelector = [
			'[data-action="create-quote"]',
			'[data-action="save-draft"]',
			'[data-action="open-catalog"]',
			'[data-action="recalc-all"]',
			'[data-detail-action="recalc"]',
			'[data-detail-action="open-dialog"]',
			'[data-detail-action="delete-row"]',
			'[data-detail-action="reset-system"]',
			'[data-detail-action="change-image"]',
			'[data-detail-action="clear-image"]',
			'[data-detail-action="add-extra-var"]',
			'[data-tile-action="change-image"]',
			'[data-tile-action="edit-desc"]',
			'[data-tile-action="delete-row"]',
			'[data-extra-delete]',
		].join(",");
		$main.find(lockSelector + ", .control button").each(function () {
			const $btn = $(this);
			if (ro) {
				if (!$btn.prop("disabled")) {
					$btn.attr("data-readonly-disabled", "1")
						.addClass("is-read-only-locked")
						.attr("aria-disabled", "true")
						.prop("disabled", true);
				}
			} else if ($btn.attr("data-readonly-disabled") === "1") {
				$btn.removeAttr("data-readonly-disabled")
					.removeClass("is-read-only-locked")
					.removeAttr("aria-disabled")
					.prop("disabled", false);
			}
		});
	}

	function ensure_editable(state) {
		if (!state || !state.read_only) return true;
		notify(__("Báo giá đã submit — chỉ xem, không sửa được. Tạo bản nháp mới nếu cần chỉnh sửa."), "orange");
		return false;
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
		const key = logic.variable_key(row ? row_meta_bundle(state, row) : state, "accessory_brand");
		return String(
			(key && vv[key])
			|| (row && row.accessory_brand)
			|| (state.bomConfig && state.bomConfig.accessory_brand)
			|| (state.meta && state.meta.accessory_brand)
			|| ""
		).trim();
	}

	// Bộ phụ kiện gửi `get_bom_config`: ưu tiên biến override người dùng vừa chọn;
	// thiếu khoá biến (meta đang nạp lại ⇒ `state.meta` rỗng) hoặc biến chưa
	// ghi thì lấy đúng bộ đang lưu trên dòng (⛔ quên mất lựa chọn vừa đổi, rơi
	// về bộ mặc định của BOM).
	function accessory_set_arg(state, row) {
		const s = state || {};
		const bundle = row ? row_meta_bundle(s, row) : s;
		const vv = row ? row_vars(row) : {};
		const key = logic.variable_key(bundle, "accessory_set")
			|| logic.variable_key(s, "accessory_set");
		if (key && _has_value(vv[key])) return String(vv[key]).trim();
		const cfg = s.bomConfig || (bundle && bundle.config) || {};
		const rowVal = String((row && row.accessory_set) || "").trim();
		const cfgRef = String(cfg.accessory_set || "").trim();
		const cfgName = String(cfg.accessory_set_name || "").trim();
		const cfgCode = String(cfg.accessory_set_code || "").trim();
		if (rowVal) {
			// Dữ liệu cũ lưu tên/mã bộ thay vì docname ⇒ dùng docname của cấu hình.
			if (cfgRef && (rowVal === cfgName || rowVal === cfgCode)) return cfgRef;
			return rowVal;
		}
		return cfgRef || String((s.meta && s.meta.accessory_set_code) || "").trim();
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
		row.calc_attempted = false;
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
		row.image_cleared = false;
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
		row.image_cleared = false;
		row.customer_product_code = keptCustomerCode;
		row.customer_product_code_auto = !keepCustomer;
		sync_tile_input(state, row.id, "customer_product_code", logic.effective_customer_code(row));
		// Xoá các override cấu hình thuộc sản phẩm cũ để nạp mặc định theo sản phẩm mới.
		const vv = row_vars(row);
		["brand", "profile_system", "accessory_set", "accessory_brand", "cost_template",
			"glass_override", "glass_map", "color_map"].forEach((name) => {
			const key = logic.variable_key(row_meta_bundle(state, row) || state, name)
				|| logic.variable_key(state, name);
			if (key) delete vv[key];
		});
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
			row.uom = _product_uom(data.uom || row.uom);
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
			row.calc_attempted = false;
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

	// Gói metadata của 1 dòng (ưu tiên cache theo BOM/phiên bản/tham số;
	// không có cache thì dùng metadata trang).
	function row_meta_bundle(state, row) {
		const s = state || {};
		const key = meta_key_for(row);
		const cached = s.meta_cache && s.meta_cache[key];
		if (cached) {
			return {
				meta: cached.meta || {},
				config: cached.config || {},
				var_meta: cached.var_meta || {},
				variable_keys: (cached.meta && cached.meta.variable_keys)
					|| (cached.config && cached.config.variable_keys)
					|| s.variable_keys || {},
			};
		}
		return s;
	}

	// Metadata gộp cho bộ sinh diễn giải phía client: ưu tiên metadata của
	// đúng dòng (cache theo BOM/phiên bản), kèm tên màu đang có trên trang.
	function row_description_metadata(state, row) {
		const bundle = row_meta_bundle(state, row);
		const meta = bundle.meta || {};
		const config = bundle.config || {};
		const bucketMeta = (state && Array.isArray(state.bucket_meta) && state.bucket_meta.length)
			? state.bucket_meta
			: ((Array.isArray(meta.bucket_meta) && meta.bucket_meta.length)
				? meta.bucket_meta
				: (Array.isArray(config.bucket_meta) ? config.bucket_meta : []));
		return {
			meta: meta,
			bomConfig: config,
			color_names: (state && state.color_names) || {},
			enum_labels: (state && state.enum_labels && typeof state.enum_labels === "object")
				? state.enum_labels : {},
			variable_keys: bundle.variable_keys || meta.variable_keys || {},
			bucket_meta: bucketMeta,
		};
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
			const bundle = row_meta_bundle(state, row);
			const roles = logic.collect_variable_roles(bundle);
			roles.color_vars.forEach((name) => {
				const val = String(vars[name] || "").trim();
				if (val) found[val] = true;
			});
			const mapKey = logic.variable_key(bundle, "color_map");
			const colorMap = mapKey ? vars[mapKey] : null;
			if (colorMap && typeof colorMap === "object") {
				Object.keys(colorMap).forEach((key) => {
					const val = String(colorMap[key] || "").trim();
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
				? __("Màu: {0}", [color_display_value(state, code)])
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
				refresh_color_link_controls(state);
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
				refresh_color_link_controls(state);
			},
		});
	}

	function row_status_code(row) {
		return logic.row_display_status(row);
	}

	function row_status_text(row) {
		return logic.row_status_text(row);
	}

	function row_status_badge_class(row) {
		return logic.row_status_badge_class(row);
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
			var_groups_cache: {},
			var_groups_pending: {},
			quote_defaults_cache: null,
			quote_defaults_loading: false,
			quote_defaults_waiters: [],
			meta_loading_key: "",
			meta_error: "",
			color_names: {},
			color_pending: {},
			color_choice_labels: {},
			color_options: [],
			color_doctype: "",
			color_query: "",
			line_color_controls: [],
			line_uom_controls: [],
			var_groups_cache: {},
			param_dialog_open: false,
			auto_batch_seq: 0,
			enum_labels: {},
			supplier_locations: [],
			cut_angle_options: [],
			technical_param_keys: [],
			variable_keys: {},
			bucket_labels: {},
			cost_labels: {},
			cost_roles: {},
			rows: [],
			active_id: "",
			active_busy: false,
			detail_tab: "lines",
			detail_controls: {},
			detail_seq: 0,
			// Trạng thái đóng/mở các khối/nhóm (collapsible) đang xem.
			collapsed_blocks: {},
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
			loaded_docstatus: 0,
			loaded_status_label: "",
			loaded_is_submitted: false,
			loaded_editable: true,
			loaded_can_update: false,
			read_only: false,
			save_mode: "",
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
						${collapse_button_html("data-action", "toggle-all", false, "al-pc-collapse-btn-all")}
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
					<div class="al-pc-card-head al-pc-collapsible-head" tabindex="0" data-toggle-block-head="quote" aria-expanded="true" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<div>
							<h3>${esc(__("Khách hàng & thông tin báo giá"))}</h3>
							<div class="al-pc-card-sub">${esc(__("Thông tin in trên báo giá gửi khách. Các ô có dấu * là bắt buộc."))}</div>
						</div>
						${collapse_button_html("data-toggle-block", "quote", false)}
					</div>
					<div class="al-pc-card-body" data-body="quote">
						<div class="al-pc-form-grid" data-role="quote_fields"></div>
					</div>
				</section>

				<section class="al-pc-card" data-block="products">
					<div class="al-pc-card-head al-pc-collapsible-head" tabindex="0" data-toggle-block-head="products" aria-expanded="true" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<div>
							<h3>${esc(__("Sản phẩm trong báo giá"))} <span class="al-pc-count" data-role="product_count">0</span></h3>
							<div class="al-pc-card-sub">${esc(__("Bấm thẻ sản phẩm để xem và sửa tham số chi tiết."))}</div>
						</div>
						<div class="al-pc-head-actions">
							<button type="button" class="btn btn-xs btn-default" data-action="recalc-all">${esc(__("Tính lại tất cả"))}</button>
							<button type="button" class="btn btn-sm btn-primary" data-action="open-catalog">${esc(__("+ Thêm sản phẩm"))}</button>
							${collapse_button_html("data-toggle-block", "products", false)}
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
					<div class="al-pc-card-head al-pc-collapsible-head" tabindex="0" data-toggle-block-head="detail" aria-expanded="true" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<div>
							<h3>${esc(__("Chi tiết báo giá tính toán"))}</h3>
							<div class="al-pc-card-sub">${esc(__("Tham số, vật tư & chi phí tính toán của sản phẩm đang chọn."))}</div>
						</div>
						${collapse_button_html("data-toggle-block", "detail", false)}
					</div>
					<div data-role="detail_root"></div>
				</section>

				<section class="al-pc-card" data-block="summary">
					<div class="al-pc-card-head al-pc-collapsible-head" tabindex="0" data-toggle-block-head="summary" aria-expanded="true" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<div>
							<h3>${esc(__("Tổng hợp báo giá"))}</h3>
							<div class="al-pc-card-sub">${esc(__("Chỉ cộng các sản phẩm đã tính giá. Dòng chưa tính/cần kiểm tra được tách riêng."))}</div>
						</div>
						${collapse_button_html("data-toggle-block", "summary", false)}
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
			// Đổi bảng giá ⇒ mọi dòng đã có kết quả trở nên cũ: đánh dấu cần
			// tính lại (chặn lưu theo giá cũ) và tự tính lại theo bảng giá mới.
			mark_rows_stale_for_pricing_change(state);
			if (state.price_list && !state.currency_touched && frappe.db && frappe.db.get_value) {
				frappe.db.get_value("Price List", state.price_list, "currency", (r) => {
					const cur = (r && r.currency) || "";
					if (cur && state.price_list && !state.currency_touched) {
						state.currency = cur;
						set_control(state.controls.currency, cur);
						mark_rows_stale_for_pricing_change(state);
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
			// Đổi loại tiền ⇒ giá cũ của mọi dòng không còn đúng: đánh dấu cần
			// tính lại và tự tính lại theo loại tiền mới.
			mark_rows_stale_for_pricing_change(state);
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

	// `opts.apply_defaults === false`: chỉ làm mới danh mục/cấu hình hiển thị
	// (mẫu thuế, điều khoản, màu, nhãn…) từ máy chủ, ⛔ ghi đè đầu báo giá đã
	// tải từ Quotation (kể cả ô cố ý để trống).
	// `opts.apply_defaults === false`: chỉ làm mới danh mục/cấu hình hiển thị
	// (mẫu thuế, điều khoản, màu, nhãn…) từ máy chủ, ⛔ ghi đè đầu báo giá đã
	// tải từ Quotation (kể cả ô cố ý để trống). Gộp nhiều lượt gọi trùng trong
	// cùng luồng mở trang/tải nháp thành 1 request; bản dùng lại trong 30 giây.
	function load_quote_defaults(state, opts) {
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		const o = opts || {};
		const apply_defaults = o.apply_defaults !== false;
		const now = (typeof Date !== "undefined" && Date.now) ? Date.now() : 0;
		const cached = state.quote_defaults_cache;
		if (cached && cached.data && (now - _num(cached.at)) < 30000) {
			apply_quote_defaults_data(state, cached.data, { apply_defaults: apply_defaults });
			return;
		}
		state.quote_defaults_waiters = state.quote_defaults_waiters || [];
		state.quote_defaults_waiters.push({ apply_defaults: apply_defaults });
		if (state.quote_defaults_loading) return;
		state.quote_defaults_loading = true;
		frappe.call({
			method: "alumglass.api.pricing_center.get_quote_defaults",
			callback: (r) => {
				const d = (r && r.message) || {};
				state.quote_defaults_loading = false;
				state.quote_defaults_cache = {
					at: (typeof Date !== "undefined" && Date.now) ? Date.now() : 0,
					data: d,
				};
				const waiters = state.quote_defaults_waiters || [];
				state.quote_defaults_waiters = [];
				// Lượt gọi mới nhất quyết định: nếu luồng tải báo giá/nháp gọi kèm
				// `apply_defaults:false` thì ⛔ ghi đè đầu báo giá đã tải.
				const latest = waiters.length ? waiters[waiters.length - 1] : { apply_defaults: apply_defaults };
				apply_quote_defaults_data(state, d, latest);
			},
			error: () => {
				state.quote_defaults_loading = false;
				state.quote_defaults_waiters = [];
				/* defaults không bắt buộc — máy chủ sẽ kiểm lại lúc tạo */
			},
		});
	}


	// Áp dữ liệu mặc định/cấu hình hiển thị từ máy chủ (1 lượt vẽ cuối, ⛔ vẽ
	// lại khối Chi tiết nhiều lần cho từng nhãn/bucket/màu).
	function apply_quote_defaults_data(state, d, o) {
		const apply_defaults = o.apply_defaults !== false;
		let detail_tabs_dirty = false;
		let detail_body_dirty = false;
		if (d.company && !state.company) state.company = d.company;
		if (apply_defaults) {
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
		}
		if (d.prepared_by_field && !state.prepared_by_field) state.prepared_by_field = d.prepared_by_field;
		if (Array.isArray(d.tax_templates)) {
			state.tax_templates = d.tax_templates;
			if (apply_defaults && !state.taxes_and_charges && d.taxes_and_charges) {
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
		if (apply_defaults && !state.valid_till_touched && _num(d.validity_days) > 0) {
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
			state.bucket_labels = Object.assign({}, d.bucket_labels);
			detail_tabs_dirty = true;
		}
		if (Array.isArray(d.bucket_meta)) state.bucket_meta = d.bucket_meta;
		if (d.cost_labels && typeof d.cost_labels === "object") {
			state.cost_labels = Object.assign({}, d.cost_labels);
			detail_tabs_dirty = true;
		}
		if (d.cost_roles && typeof d.cost_roles === "object") {
			state.cost_roles = Object.assign({}, d.cost_roles);
		}
		if (d.enum_labels && typeof d.enum_labels === "object") {
			state.enum_labels = Object.assign({}, d.enum_labels);
			detail_tabs_dirty = true;
		}
		if (Array.isArray(d.supplier_locations)) {
			state.supplier_locations = d.supplier_locations;
			detail_tabs_dirty = true;
		}
		if (Array.isArray(d.cut_angle_options)) {
			state.cut_angle_options = d.cut_angle_options;
			detail_tabs_dirty = true;
		}
		if (Array.isArray(d.technical_param_keys)) {
			state.technical_param_keys = d.technical_param_keys;
		}
		if (d.variable_keys && typeof d.variable_keys === "object") {
			state.variable_keys = Object.assign({}, state.variable_keys || {}, d.variable_keys);
		}
		if (Array.isArray(d.color_options) && d.color_options.length) {
			state.color_options = d.color_options;
			const names = Object.assign({}, state.color_names || {});
			d.color_options.forEach((opt) => {
				if (opt && opt.value) {
					names[opt.value] = String(opt.label || "");
				}
			});
			state.color_names = names;
			detail_body_dirty = true;
		}
		if (d.color_doctype) {
			const nextDoctype = String(d.color_doctype);
			if (state.color_doctype !== nextDoctype) {
				state.color_doctype = nextDoctype;
				detail_body_dirty = true;
			}
		}
		if (d.color_query) {
			const nextQuery = String(d.color_query);
			if (state.color_query !== nextQuery) {
				state.color_query = nextQuery;
				detail_body_dirty = true;
			}
		}
		ensure_color_names(state);
		refresh_quote_notes(state);
		// Chỉ vẽ lại đúng phần cần đổi — 1 lần duy nhất cho cả phản hồi.
		if ((state.rows || []).length) {
			if (detail_body_dirty && state.meta) render_detail_body(state);
			else if (detail_tabs_dirty) render_detail_tabs(state);
		}
		render_summary(state);
		render_totals_bar(state);
		maybe_auto_recalc_all(state);
	}

	function render_all(state) {
		render_header(state);
		render_tiles(state);
		render_detail(state);
		render_summary(state);
		render_totals_bar(state);
		sync_block_collapse_state(state);
		apply_read_only_state(state);
	}

	// Áp trạng thái thu gọn/mở rộng các khối chính (Khách hàng, Sản phẩm,
	// Chi tiết tính toán, Tổng hợp) đang lưu trong state — giữ nguyên dữ liệu
	// đang sửa dù bấm ẩn/hiện.
	function sync_block_collapse_state(state) {
		if (!state || !state.page || !state.page.main) return;
		const $main = $(state.page.main);
		const map = state.collapsed_blocks || {};
		$main.find("[data-block]").each(function () {
			const $card = $(this);
			const block = $card.attr("data-block");
			if (!block) return;
			const collapsed = !!map[block];
			$card.toggleClass("is-collapsed", collapsed);
			$card.find("[data-toggle-block-head]").attr("aria-expanded", collapsed ? "false" : "true");
			$card.find("[data-toggle-block]").each(function () {
				sync_collapse_button($(this), collapsed);
			});
		});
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
		apply_read_only_state(state);
	}

	function sync_create_quote_buttons(state) {
		const $btns = $(state.page.main).find('[data-action="create-quote"]');
		const info = logic.create_quote_button(state);
		$btns.prop("disabled", !!info.disabled);
		$btns.each(function () {
			const $btn = $(this);
			$btn.text(info.label);
			$btn.toggleClass("is-read-only-locked", info.mode === "read_only");
		});
	}

	function tileColorText(state, row) {
		if (!row) return "";
		const vars = row_vars(row);
		const bundle = row_meta_bundle(state, row);
		let code = logic.primary_color_value(vars, bundle);
		const mapKey = logic.variable_key(bundle, "color_map");
		if (!code && mapKey && vars[mapKey] && typeof vars[mapKey] === "object") {
			const keys = Object.keys(vars[mapKey]);
			if (keys.length) code = String(vars[mapKey][keys[0]] || "").trim();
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
			const priced = logic.row_display_status(row) === "priced";
			const image = tile_image_html(row, "al-pc-tile-img");
			const code = row.item_code || row.product_code || "—";
			const pname = String(row.product_name || "").trim();
			const rawDesc = String(row.description || "").trim();
			// Diễn giải dùng bộ sinh chung: tên SP + các dòng «- Nhãn: Giá trị»
			// suy ra động từ BOM/cấu hình/biến/kết quả tính của dòng.
			const desc = logic.row_summary_text(row, row_description_metadata(state, row))
				|| rawDesc || pname || code || "—";
			const customerCode = logic.effective_customer_code(row);
			const rowBundle = row_meta_bundle(state, row);
			const sizeInfo = logic.row_size_values(row, rowBundle);
			const sizeRoles = logic.collect_variable_roles(rowBundle);
			const sizeUnit = sizeRoles.width.unit || sizeRoles.height.unit || "";
			const dims = (sizeInfo.width || sizeInfo.height)
				? [sizeInfo.width || "—", sizeInfo.height || "—"].join(" × ") + (sizeUnit ? " " + sizeUnit : "")
				: (logic.row_dimensions_text(row, rowBundle) || "—");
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
		apply_read_only_state(state);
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
		const priced = logic.row_display_status(row) === "priced";
		const displayStatus = logic.row_display_status(row);
		const vatRate = _num(state.vat_rate);
		const vatOk = logic.vat_valid_rate(state.vat_rate);
		const unitVat = priced && vatOk ? _round(_num(row.unit_price) * (1 + vatRate / 100), 2) : 0;
		const rowVat = logic.row_vat_amount(row, state.vat_rate);
		const rowGrand = logic.row_grand_total(row, state.vat_rate);
		const statusText = row_status_text(row);
		const badgeClass = row_status_badge_class(row);
		const showWarning = logic.row_show_warning(row);
		let alertHtml = "";
		if (showWarning && displayStatus === "stale") {
			alertHtml += `<div class="al-pc-alert al-pc-alert-stale">
				<span>${esc(__("Tham số đã thay đổi — bấm «Tính lại» để cập nhật giá cho sản phẩm này."))}</span>
				<button type="button" class="btn btn-xs btn-primary" data-detail-action="recalc">${esc(__("Tính lại"))}</button>
			</div>`;
		} else if (showWarning && displayStatus === "error" && row.note) {
			alertHtml += `<div class="al-pc-alert al-pc-alert-error">
				<span>${esc(row.note)}</span>
				<button type="button" class="btn btn-xs btn-default" data-detail-action="open-dialog">${esc(__("Chọn tham số & tính giá"))}</button>
			</div>`;
		} else if (showWarning && displayStatus !== "priced" && row.note) {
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
		apply_read_only_state(state);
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

	// Gộp nhóm metadata biến theo tập tên — cache phiên trang + gộp lượt
	// gọi trùng để tránh gọi lại `get_variable_groups` cho cùng danh sách.
	function fetch_var_groups_cached(state, names, done) {
		const callback = typeof done === "function" ? done : function () {};
		const clean = [];
		const seen = {};
		(Array.isArray(names) ? names : []).forEach((n) => {
			const name = String(n || "").trim();
			if (name && !seen[name]) { seen[name] = true; clean.push(name); }
		});
		if (!clean.length) { callback({}); return; }
		const key = JSON.stringify(clean.slice().sort());
		const cache = state.var_groups_cache = state.var_groups_cache || {};
		if (Object.prototype.hasOwnProperty.call(cache, key)) {
			callback(cache[key] || {});
			return;
		}
		const pending = state.var_groups_pending = state.var_groups_pending || {};
		if (pending[key]) { pending[key].push(callback); return; }
		pending[key] = [callback];
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			const waiters = pending[key];
			delete pending[key];
			cache[key] = {};
			waiters.forEach((cb) => cb({}));
			return;
		}
		const resolve = (value) => {
			const val = value && typeof value === "object" ? value : {};
			cache[key] = val;
			const waiters = pending[key] || [];
			delete pending[key];
			waiters.forEach((cb) => cb(val));
		};
		frappe.call({
			method: "alumglass.api.pricing_center.get_variable_groups",
			args: { variable_names: JSON.stringify(clean) },
			callback: (r) => resolve((r && r.message) || {}),
			error: () => resolve({}),
		});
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
			// Version trống/không còn ⇒ gắn version hiện tại của BOM để tính/lưu đúng bản.
			if (sync_row_bom_version(current, config_res)) {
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
			fetch_var_groups_cached(state, names, (varMeta) => finish_meta(varMeta || {}));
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
		const profileKey = logic.variable_key(state, "profile_system");
		const rowVarsNow = row_vars(row);
		frappe.call({
			method: "alumglass.api.pricing_center.get_bom_config",
			args: {
				bom_code: row.al_bom,
				bom_version: row.al_bom_version || "",
				profile_system: (profileKey && rowVarsNow[profileKey]) || "",
				accessory_set: accessory_set_arg(state, row),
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
			if (sync_row_bom_version(current_row, config_res)) {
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
			fetch_var_groups_cached(state, names, (varMeta) => finish_meta(varMeta || {}));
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
		const profileKey = logic.variable_key(state, "profile_system");
		const rowVarsNow = row_vars(row);
		frappe.call({
			method: "alumglass.api.pricing_center.get_bom_config",
			args: {
				bom_code: row.al_bom,
				bom_version: row.al_bom_version || "",
				profile_system: (profileKey && rowVarsNow[profileKey]) || "",
				accessory_set: accessory_set_arg(state, row),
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

	// Dựng phần mô tả 1 dòng gửi máy chủ nạp metadata hàng loạt.
	function row_meta_request_spec(state, row, key) {
		const profileKey = logic.variable_key(state, "profile_system");
		const rowVarsNow = row_vars(row);
		return {
			key: String(key),
			al_bom: row.al_bom || "",
			al_bom_version: row.al_bom_version || "",
			al_bom_vars: row.al_bom_vars || "{}",
			item_code: row.item_code || "",
			item_name: row.product_name || "",
			profile_system: (profileKey && rowVarsNow[profileKey]) || "",
			accessory_set: accessory_set_arg(state, row),
			accessory_brand: accessory_brand_value(state, row),
		};
	}

	// Ghi 1 mục metadata/config đã có vào cache + dòng; dùng chung cho batch.
	function apply_preloaded_meta(state, row, meta_res, config_res, var_meta, key) {
		let target_key = key;
		const current_row = row_by_id(state, row.id) || row;
		if (sync_row_bom_version(current_row, config_res)) {
			target_key = meta_key_for(current_row);
		}
		const entry = {
			meta: merge_config_into_meta(meta_res || {}, config_res || {}),
			config: config_res || {},
			var_meta: var_meta || {},
		};
		state.meta_cache = state.meta_cache || {};
		state.meta_cache[key] = entry;
		state.meta_cache[target_key] = entry;
		fill_row_from_meta(current_row, entry.meta, entry.config);
		if (entry.config.version_label) {
			current_row.al_bom_version_name = entry.config.version_label;
		}
		apply_row_var_defaults(state, current_row, entry.meta, entry.config);
		state.meta_cache[meta_key_for(current_row)] = entry;
		return entry;
	}

	// Nạp meta cho MỌI dòng cần thiết một lượt: 1 request batch (gộp trùng BOM/
	// cấu hình/tập biến phía máy chủ); lỗi batch/dòng lỗi mới rơi về nạp lẻ.
	// Gọi `done(số dòng đã có meta)`.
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
		const finish_one = (entry) => {
			if (entry) loaded += 1;
			remaining -= 1;
			if (remaining <= 0 && typeof done === "function") {
				// Số dòng đã có meta = dòng đã có sẵn cache + dòng nạp xong.
				done(total - pending.length + loaded);
			}
		};
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			pending.forEach((row) => finish_one(null));
			return;
		}
		const reqRows = [];
		const byKey = {};
		const rowKeys = [];
		pending.forEach((row, idx) => {
			const key = String(row.id || ("pending-" + idx));
			rowKeys.push({ row: row, key: key });
			byKey[key] = row;
			reqRows.push(row_meta_request_spec(state, row, key));
		});
		const fallback_all = () => {
			pending.forEach((row) => fetch_row_meta(state, row, finish_one));
		};
		frappe.call({
			method: "alumglass.api.pricing_center.get_pricing_rows_meta",
			args: { rows: JSON.stringify(reqRows) },
			callback: (r) => {
				const res = (r && r.message) || {};
				if (res.color_doctype) state.color_doctype = String(res.color_doctype);
				if (res.color_query) state.color_query = String(res.color_query);
				const items = Array.isArray(res.items) ? res.items : null;
				if (!items) { fallback_all(); return; }
				const metas = res.metas || {};
				const configs = res.configs || {};
				const varMeta = res.var_meta || {};
				const seen = {};
				items.forEach((item) => {
					if (!item) return;
					const key = String(item.key || "");
					const row = byKey[key];
					if (!row || seen[key]) return;
					seen[key] = true;
					if (item.error) {
						// Lỗi quyền/BOM của riêng dòng đã có câu riêng từ máy chủ;
						// ⛔ gọi lại 3 request lẻ cho từng dòng lỗi.
						finish_one(null);
						return;
					}
					const meta_res = metas[item.meta_key] || {};
					const config_res = configs[item.config_key] || {};
					const var_meta = item.var_meta_key ? (varMeta[item.var_meta_key] || {}) : {};
					const entry = apply_preloaded_meta(
						state, row, meta_res, config_res, var_meta, meta_key_for(row));
					finish_one(entry);
				});
				rowKeys.forEach(({ row, key }) => {
					if (!seen[key]) fetch_row_meta(state, row, finish_one);
				});
			},
			error: () => { fallback_all(); },
		});
	}

	// ══════════════════════════════════════════════════════════════════
	// Nội dung Chi tiết sản phẩm
	// ══════════════════════════════════════════════════════════════════
	function classify_var_zone(v, var_meta) {
		const item = v || {};
		const meta = (var_meta && var_meta[item.var_name]) || item || {};
		const serverZone = String(item.zone || meta.zone || "").trim();
		if (serverZone) return serverZone;
		try {
			if (alumglass.quotation && typeof alumglass.quotation.classify_variable_zone === "function") {
				return alumglass.quotation.classify_variable_zone(v, var_meta);
			}
		} catch (e) { /* rơi về vùng an toàn */ }
		if (item.is_system || meta.is_system) return "system";
		return "input";
	}

	function select_display_config(v, currentValue, metadata) {
		const optionalAccessory = _is_optional_accessory_select(v);
		const codes = String((v && v.select_options) || "").split(/\r?\n/)
			.map((x) => x.trim()).filter(Boolean);
		const current = String(currentValue === undefined || currentValue === null ? "" : currentValue).trim();
		if (current && codes.indexOf(current) < 0) codes.push(current);
		// Phụ kiện không bắt buộc: thêm lựa chọn trống đầu danh sách để người
		// dùng có thể để trống (⛔ bắt chọn giá trị đầu tiên).
		if (optionalAccessory && codes.indexOf("") < 0) codes.unshift("");
		const labelToCode = {};
		const codeToLabel = {};
		const used = {};
		codes.forEach((code) => {
			let label = code === "" ? __("—") : logic.enum_display_label(code, metadata);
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
			toLabel: (code) => (codeToLabel[code] !== undefined
				? codeToLabel[code] : (code === "" ? __("—") : logic.enum_display_label(code, metadata))),
		};
	}

	// Ô màu dùng Link tới DocType màu chuẩn do máy chủ khai (`color_doctype`,
	// `color_query`) — chọn từ toàn bộ màu, ⛔ lọc màu đại diện, ⛔ tự chế ô
	// nhập tự do/datalist. Tên hiển thị là `color_name` người-đọc-được; mã
	// màu vẫn là giá trị Link gửi máy chủ.
	function color_doctype_for(state, fallback) {
		return String((state && state.color_doctype) || fallback || "").trim();
	}

	function color_query_for(state) {
		return String((state && state.color_query) || "").trim();
	}

	function color_display_value(state, val) {
		const clean = String(val === null || val === undefined ? "" : val).trim();
		const choices = (state && state.color_choice_labels) || {};
		const fallback = clean && Object.prototype.hasOwnProperty.call(choices, clean)
			? choices[clean] : "";
		return logic.color_display_while_loading(
			val,
			(state && state.color_names) || {},
			(state && state.color_pending) || {},
			fallback
		);
	}

	// Ghi tạm nhãn người-đọc-được vừa chọn từ ô Link (trả về kèm lựa chọn màu)
	// để ô không nháy «Đang tải tên màu…» trong lúc chờ API trả color_name.
	function remember_color_choice_label(state, code, label) {
		if (!state) return;
		const clean = String(code === null || code === undefined ? "" : code).trim();
		const text = String(label === null || label === undefined ? "" : label).trim();
		if (!clean || !text) return;
		const loadingText = __("Đang tải tên màu…");
		const untitled = __("Màu chưa đặt tên");
		if (text === clean || text === loadingText || text === untitled) return;
		state.color_choice_labels = Object.assign({}, state.color_choice_labels || {});
		state.color_choice_labels[clean] = text;
	}

	function color_link_df(state, base, fallbackDoctype) {
		const df = Object.assign({}, base || {}, {
			fieldtype: "Link",
			options: color_doctype_for(state, fallbackDoctype),
			get_display: (val) => color_display_value(state, val),
		});
		df.__al_capture_display = (val, text) => remember_color_choice_label(state, val, text);
		const query = color_query_for(state);
		if (query) {
			df.get_query = () => ({ query: query });
		}
		return df;
	}

	function mark_color_link_control(ctrl) {
		if (ctrl) ctrl.__al_color_link = true;
		return ctrl;
	}

	// Cập nhật chữ hiển thị của các ô Link màu sau khi tên màu tải xong
	// (⛔ dựng lại toàn khối chi tiết, tránh mất tiêu điểm khi đang nhập).
	function refresh_color_link_controls(state) {
		const controls = (state && state.detail_controls) || {};
		Object.keys(controls).forEach((key) => {
			const ctrl = controls[key];
			if (!ctrl || !ctrl.__al_color_link || !ctrl.$input) return;
			const val = ctrl.get_value ? (ctrl.get_value() || "") : "";
			if (val) apply_link_display(ctrl, val);
			ctrl.$input.attr("title", val ? color_display_value(state, val) : "");
		});
		((state && state.line_color_controls) || []).forEach((ctrl) => {
			if (!ctrl || !ctrl.$input) return;
			const val = ctrl.get_value ? (ctrl.get_value() || "") : "";
			if (val) apply_link_display(ctrl, val);
			ctrl.$input.attr("title", val ? color_display_value(state, val) : "");
		});
	}

	function create_var_control(state, row, $cell, v, val, is_system) {
		// Ô Select hiển thị option đầu tiên khi chưa có giá trị ⇒ phải ghi đúng
		// giá trị đang thấy vào vars, tránh "thấy một đằng, gửi một nẻo". Riêng
		// lựa chọn phụ kiện không bắt buộc: ⛔ tự điền, hiện lựa chọn trống «—».
		if (String(v && v.var_type || "") === "Select" && !_has_value(val)
			&& !_is_optional_accessory_select(v)) {
			const opts = String(v.select_options || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
			if (opts.length) {
				val = opts[0];
				const vv = row_vars(row);
				if (!_has_value(vv[v.var_name])) {
					vv[v.var_name] = val;
					save_row_vars(row, vv);
					row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
				}
			}
		}
		const linkDoctype = String(v.link_doctype || "");
		// Biến màu (máy chủ gắn ui_role = color): Link tới danh mục màu chuẩn,
		// hiện tên màu đọc được và lưu mã màu (⛔ lọc màu đại diện).
		if (String(v.var_type || "") === "Link" && String(v.ui_role || "") === "color") {
			let colorCtrl = null;
			const df = color_link_df(state, {
				fieldname: "al_var_" + String(v.var_name).replace(/[^A-Za-z0-9_]/g, "_"),
				label: logic.quick_param_label(v.var_label || __("Thông số chưa đặt tên"), v || {}),
				reqd: v.is_required ? 1 : 0,
				default: val === undefined || val === null ? "" : val,
				description: String(v.description || "") || __("Chọn màu từ danh mục màu chuẩn."),
			}, v.link_doctype || "");
			colorCtrl = mark_color_link_control(make_control($cell, df, () => {
				const code = String(colorCtrl.get_value() || "").trim();
				on_row_param_change(state, row, v.var_name, colorCtrl, is_system, code);
				ensure_color_names(state);
			}));
			set_control(colorCtrl, val || "");
			if (colorCtrl.$input) {
				colorCtrl.$input.attr("title", val ? color_display_value(state, val) : __("Chọn màu từ danh mục màu chuẩn"));
				colorCtrl.$input.attr("placeholder", __("Chọn màu…"));
			}
			return colorCtrl;
		}
		let df = var_field_df(v, val);
		let selCfg = null;
		if (String(v.var_type || "") === "Select") {
			selCfg = select_display_config(v, val, state);
			df = Object.assign({}, df, { options: selCfg.options });
		}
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
				ctrl.$input.attr("title", __("Chọn {0} — gõ để tìm; bấm nút mở bên phải ô để xem bản ghi.", [v.var_label || __("Thông số chưa đặt tên")]));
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
		const label = logic.quick_param_label((v && (v.var_label || __("Thông số chưa đặt tên"))) || "", v || {});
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
		row.uom = _product_uom(row.uom, cfg.uom || mm.uom || "");
		if (!row.item_image && !row.image_cleared) {
			row.item_image = cfg.item_image || mm.item_image || "";
		}
		if (!row.bom_code) row.bom_code = cfg.bom_code || mm.bom_code || row.al_bom || "";
		if (!row.al_bom_name) row.al_bom_name = cfg.bom_name || mm.bom_name || "";
		if (!row.product_type) row.product_type = cfg.product_type_name || "";
		if (!row.brand) row.brand = cfg.brand || mm.brand || "";
		if (!row.profile_system) {
			row.profile_system = cfg.profile_system_name || cfg.profile_system_code
				|| mm.profile_system_name || mm.profile_system_code || "";
		}
		// Bộ phụ kiện lưu docname (đúng thứ `get_bom_config` nhận); dữ liệu cũ lỡ
		// lưu tên/mã bộ theo cấu hình thì đổi lại đúng docname để lần nạp sau
		// không rơi về bộ mặc định của BOM.
		const cfgAccRef = String(cfg.accessory_set || mm.accessory_set || "").trim();
		const rowAcc = String(row.accessory_set || "").trim();
		if (!rowAcc) {
			row.accessory_set = cfgAccRef || cfg.accessory_set_code || cfg.accessory_set_name
				|| mm.accessory_set_code || mm.accessory_set_name || "";
		} else if (cfgAccRef && (rowAcc === cfg.accessory_set_name || rowAcc === cfg.accessory_set_code
			|| rowAcc === mm.accessory_set_name || rowAcc === mm.accessory_set_code)) {
			row.accessory_set = cfgAccRef;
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
		const cfg = config && typeof config === "object" ? config : {};
		const selectionIsArray = Array.isArray(cfg.selection_variables);
		const selection = selectionIsArray ? cfg.selection_variables : [];
		const has_accessory_set = !!(String(cfg.accessory_set || "").trim()
			|| String(base.accessory_set || base.accessory_set_code || base.accessory_set_name || "").trim());
		const keepSelection = {};
		selection.forEach((sv) => {
			if (sv && sv.var_name) keepSelection[String(sv.var_name)] = true;
		});
		// Đổi sang bộ phụ kiện không khai nhóm lựa chọn (selection_variables rỗng)
		// ⇒ bỏ biến vùng phụ kiện của bộ cũ khỏi bảng biến; biến ngoài vùng phụ
		// kiện giữ nguyên.
		const dropped = [];
		let vars = Array.isArray(base.variables) ? base.variables.slice() : [];
		if (selectionIsArray && has_accessory_set) {
			vars = vars.filter((v) => {
				if (!v || !v.var_name) return true;
				const name = String(v.var_name);
				if (_var_is_accessory(v) && !keepSelection[name]) {
					dropped.push(name);
					return false;
				}
				return true;
			});
		}
		const have = {};
		vars.forEach((v, idx) => { if (v && v.var_name) have[String(v.var_name)] = idx; });
		const required_of = (sv) => {
			if (sv && sv.required !== undefined && sv.required !== null) return sv.required ? 1 : 0;
			return sv && sv.is_required ? 1 : 0;
		};
		selection.forEach((sv) => {
			if (!sv || !sv.var_name) return;
			const name = String(sv.var_name);
			const req = required_of(sv);
			if (Object.prototype.hasOwnProperty.call(have, name)) {
				// Biến đã có trong bộ biến BOM: bộ phụ kiện mới quyết định danh sách
				// lựa chọn và cờ bắt buộc (AL Accessory Item.is_required). Ghi đè
				// select_options khi bộ có khai (kể cả rỗng để bỏ danh sách cũ);
				// is_required lấy đúng theo bộ, ⛔ OR với cờ cũ.
				const existing = vars[have[name]];
				if (existing && typeof existing === "object") {
					const copy = Object.assign({}, existing);
					const has_opts = Object.prototype.hasOwnProperty.call(sv, "select_options")
						&& sv.select_options !== undefined && sv.select_options !== null;
					if (has_opts) {
						copy.select_options = String(sv.select_options);
					}
					copy.is_required = req;
					// Mặc định cũ chỉ giữ khi còn nằm trong danh sách lựa chọn mới.
					const var_type = String(copy.var_type || sv.var_type || "").trim();
					if (var_type === "Select" || has_opts) {
						const opts = String(copy.select_options || "")
							.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
						const dv = copy.default_value === undefined || copy.default_value === null
							? "" : String(copy.default_value).trim();
						if (dv && opts.indexOf(dv) === -1) copy.default_value = "";
					}
					vars[have[name]] = copy;
				}
				return;
			}
			have[name] = vars.length;
			vars.push({
				var_name: name,
				var_label: sv.var_label || name,
				var_type: sv.var_type || "Select",
				select_options: sv.select_options || "",
				default_value: sv.default_value || "",
				group_label: sv.group_label || __("Tham số chưa đặt tên"),
				description: "",
				is_system: sv.is_system || 0,
				is_input: sv.is_input,
				is_technical: sv.is_technical || 0,
				is_hidden: sv.is_hidden || 0,
				is_internal_link: sv.is_internal_link || 0,
				is_color_link: sv.is_color_link || 0,
				ui_role: sv.ui_role || "",
				ui_label: sv.ui_label || sv.var_label || name,
				ui_unit: sv.ui_unit || "",
				zone: sv.zone || "",
				is_required: req,
				link_doctype: sv.link_doctype || "",
			});
		});
		base.variables = vars;
		// Danh sách khoá biến phụ kiện cũ vừa bị bỏ để apply_row_var_defaults
		// xoá đúng các khoá đó khỏi al_bom_vars/row vars của dòng.
		base._dropped_vars = dropped;
		if ((!base.variable_roles || !base.variable_roles.width)
			&& config && config.variable_roles && typeof config.variable_roles === "object") {
			base.variable_roles = config.variable_roles;
		}
		if ((!base.variable_keys || !Object.keys(base.variable_keys).length)
			&& config && config.variable_keys && typeof config.variable_keys === "object") {
			base.variable_keys = config.variable_keys;
		}
		return base;
	}

	function apply_row_var_defaults(state, row, meta, config) {
		if (!row) return false;
		const variables = (meta && Array.isArray(meta.variables)) ? meta.variables : [];
		const before = JSON.stringify(row_vars(row));
		const vars = logic.vars_with_config_defaults(row_vars(row), meta, config);
		const after = JSON.stringify(vars);
		const varsChanged = after !== before;
		if (varsChanged) {
			save_row_vars(row, vars);
			// Biến mới thêm/bỏ so với lúc tính ⇒ kết quả đã lưu có thể lệch; đánh
			// dấu cần tính lại ở dạng trung tính (⛔ tự báo cảnh báo khi chưa bấm tính).
			if (!(state && state.read_only) && (row.result || row.al_bom_result || row.calc_status === "priced")) {
				row.stale = true;
				row.calc_attempted = false;
			}
		}
		if (variables.length || varsChanged || !row.params_text) {
			row.params_text = logic.params_text_from_vars(vars, variables, state.color_names || {}, state);
		}
		return varsChanged;
	}

	// Đồng bộ phiên bản BOM hiện tại từ cấu hình máy chủ: bản nháp cũ chưa
	// gắn phiên bản ⇒ gắn bản hiện tại; phiên bản đã chọn không còn ⇒ rơi về
	// bản hiện tại và đánh dấu cần tính lại (trung tính). Người dùng đổi
	// phiên bản khác còn tồn tại thì giữ đúng lựa chọn của họ.
	function sync_row_bom_version(row, config) {
		if (!row || !config) return false;
		const current = String(config.current_version || "").trim();
		if (!current) return false;
		const existing = String(row.al_bom_version || "").trim();
		const label = String(config.version_label || "").trim();
		if (!existing || config.version_missing) {
			const changed = existing !== current;
			row.al_bom_version = current;
			if (label) row.al_bom_version_name = label;
			if (changed && !row.al_bom_version_name && config.version_name) {
				row.al_bom_version_name = String(config.version_name || "");
			}
			if (changed && (row.result || row.al_bom_result)) {
				row.stale = true;
				row.calc_attempted = false;
			}
			return changed;
		}
		if (label) row.al_bom_version_name = label;
		return false;
	}

	// Cập nhật lại ghi chú dưới từng ô kính theo cờ bấm tính của dòng hiện tại
	// (sau khi đổi dữ liệu thì ẩn cảnh báo, về trạng thái trung tính).
	function refresh_glass_notes(state, row) {
		if (!state || !row || !state.meta) return;
		const glassGroups = Array.isArray(state.meta.glass_groups) ? state.meta.glass_groups : [];
		if (!glassGroups.length) return;
		const vars = row_vars(row);
		const keyGlassMap = logic.variable_key({ meta: state.meta, config: state.bomConfig || {} }, "glass_map");
		const glassMap = (keyGlassMap && vars[keyGlassMap] && typeof vars[keyGlassMap] === "object")
			? vars[keyGlassMap] : {};
		glassGroups.forEach((g, idx) => {
			if (!g || !g.rep) return;
			const isRepGlass = !!g.is_representative_glass;
			const current = glassMap[g.rep] || g.saved
				|| (isRepGlass ? "" : (g.effective_code || g.default || ""));
			const $note = $("#al-pc-glass-note-" + idx);
			if (!$note.length) return;
			apply_glass_note($note, glass_group_note_info(g, current, {
				calc_attempted: !!row.calc_attempted,
			}));
		});
	}

	function mark_row_stale(state, row) {
		if (!row || (state && state.read_only)) return;
		// Người dùng vừa đổi dữ liệu ⇒ lần tính tới phải bấm nút mới hiện cảnh
		// báo; trước đó giữ trạng thái trung tính «Chưa tính giá».
		row.calc_attempted = false;
		if (row.calc_status === "priced" || row.result) row.stale = true;
		touch(state);
		render_detail_header(state);
		render_tiles(state);
		render_header(state);
		render_summary(state);
		render_totals_bar(state);
		render_detail_tabs(state);
		refresh_glass_notes(state, row);
		schedule_auto_recalc(state, row);
	}

	// Đổi Bảng giá / Loại tiền: giá mọi dòng có kết quả đều cũ ⇒ đánh dấu cần
	// tính lại (trạng thái trung tính, chặn lưu báo giá) và kích hoạt tự tính
	// lại theo bối cảnh giá mới.
	function mark_rows_stale_for_pricing_change(state) {
		if (!state || state.read_only) return 0;
		let marked = 0;
		(state.rows || []).forEach((row) => {
			if (!row) return;
			if (!(row.calc_status === "priced" || row.result || row.al_bom_result)) return;
			// Xoá chữ ký tự tính cũ để bảng giá/loại tiền mới (kể cả đổi qua lại
			// về giá trị cũ) chắc chắn được gửi tính lại.
			row._auto_calc_key = "";
			mark_row_stale(state, row);
			marked += 1;
		});
		if (marked) notify(__("Đang tính lại theo bảng giá và loại tiền mới…"), "blue");
		// Các dòng chưa có kết quả nhưng đủ tham số cũng tự tính theo bối cảnh mới.
		maybe_auto_recalc_all(state);
		return marked;
	}

	// Tự tính lại khi đủ tham số sau khi người dùng đổi biến/cấu hình (gộp
	// nhịp gõ, tính nền không bật popup). Thiếu biến bắt buộc thì chờ.
	function schedule_auto_recalc(state, row) {
		if (state && state.read_only) return;
		if (!row || !row.id || !row.al_bom) return;
		if (typeof setTimeout !== "function" || typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		state.auto_timers = state.auto_timers || {};
		if (state.auto_timers[row.id]) clearTimeout(state.auto_timers[row.id]);
		state.auto_timers[row.id] = setTimeout(() => {
			delete state.auto_timers[row.id];
			if (state.read_only || state.param_dialog_open) return;
			const current = row_by_id(state, row.id);
			if (!current || !current.al_bom || state.recalc_busy || state.active_busy) return;
			const cached = state.meta_cache && state.meta_cache[meta_key_for(current)];
			if (!cached) return;
			const variables = cached.meta && Array.isArray(cached.meta.variables) ? cached.meta.variables : [];
			if (!logic.vars_ready(variables, row_vars(current))) return;
			const sig = logic.calc_signature(current, {
				price_list: state.price_list || "",
				currency: state.currency || "",
				bom_uom: row_bom_uom(state, current),
			});
			if (current._auto_calc_key === sig) return;
			// Đặt chữ ký TRƯỚC khi gửi để đổi qua lại cùng tham số ⛔ bắn lặp.
			current._auto_calc_key = sig;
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
		row.params_text = logic.params_text_from_vars(vars, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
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
		// Khoá override cấu hình trong `al_bom_vars` đọc từ metadata máy chủ.
		const keyBrand = logic.variable_key({ meta: meta, config: config }, "brand");
		const keyProfile = logic.variable_key({ meta: meta, config: config }, "profile_system");
		const keyAccSet = logic.variable_key({ meta: meta, config: config }, "accessory_set");
		const keyAccBrand = logic.variable_key({ meta: meta, config: config }, "accessory_brand");
		const keyCostTpl = logic.variable_key({ meta: meta, config: config }, "cost_template");
		const keyGlassMap = logic.variable_key({ meta: meta, config: config }, "glass_map");
		const keyColorMap = logic.variable_key({ meta: meta, config: config }, "color_map");
		const hadFocusId = (typeof document !== "undefined" && document.activeElement
			&& document.activeElement.id) || "";
		state.detail_controls = {};

		const panelsCollapsed = state.collapsed_panels || {};
		const toggleBtn = (key) => collapse_button_html("data-detail-toggle", key, !!panelsCollapsed[key]);
		$body.html(`
			<div class="al-pc-detail-grid">
				<section class="al-pc-panel al-pc-span-full al-pc-config-group ${panelsCollapsed.config ? "is-collapsed" : ""}" data-panel="config">
					<div class="al-pc-panel-head al-pc-collapsible-head" tabindex="0" data-detail-toggle-head="config" aria-expanded="${panelsCollapsed.config ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
						<h4>${esc(__("Cấu hình và thông số"))}</h4>
						${toggleBtn("config")}
					</div>
					<div class="al-pc-panel-body">
						<div class="al-pc-detail-grid">
							<section class="al-pc-panel ${panelsCollapsed.cfg ? "is-collapsed" : ""}" data-panel="cfg">
								<div class="al-pc-panel-head al-pc-collapsible-head" tabindex="0" data-detail-toggle-head="cfg" aria-expanded="${panelsCollapsed.cfg ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
									<h4>${esc(__("Chọn BOM & cấu hình"))}</h4>
									<span class="al-pc-panel-actions">
										<button type="button" class="btn btn-xs btn-default" data-detail-action="show-bom-detail">${esc(__("Xem định nghĩa BOM"))}</button>
										<button type="button" class="btn btn-xs btn-default" data-detail-action="open-dialog">${esc(__("Đổi cấu hình đầy đủ…"))}</button>
										${toggleBtn("cfg")}
									</span>
								</div>
								<div class="al-pc-panel-body">
									<div class="al-pc-form-grid" data-role="cfg_fields"></div>
								</div>
							</section>
							<section class="al-pc-panel ${panelsCollapsed.input ? "is-collapsed" : ""}" data-panel="input">
								<div class="al-pc-panel-head al-pc-collapsible-head" tabindex="0" data-detail-toggle-head="input" aria-expanded="${panelsCollapsed.input ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
									<h4>${esc(__("Tham số sản phẩm · Biến đầu vào"))}</h4>
									${toggleBtn("input")}
								</div>
								<div class="al-pc-panel-body">
									<div class="al-pc-form-grid" data-role="input_fields"></div>
									<div data-role="extra_vars"></div>
								</div>
							</section>
							<section class="al-pc-panel ${panelsCollapsed.system ? "is-collapsed" : ""}" data-panel="system">
								<div class="al-pc-panel-head al-pc-collapsible-head" tabindex="0" data-detail-toggle-head="system" aria-expanded="${panelsCollapsed.system ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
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
								<div class="al-pc-panel-head al-pc-collapsible-head" tabindex="0" data-detail-toggle-head="glass" aria-expanded="${panelsCollapsed.glass ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
									<h4>${esc(__("Kính theo vị trí"))}</h4>
									${toggleBtn("glass")}
								</div>
								<div class="al-pc-panel-body">
									<div class="al-pc-form-grid" data-role="glass_fields"></div>
								</div>
							</section>
							<section class="al-pc-panel ${panelsCollapsed.color ? "is-collapsed" : ""}" data-panel="color">
								<div class="al-pc-panel-head al-pc-collapsible-head" tabindex="0" data-detail-toggle-head="color" aria-expanded="${panelsCollapsed.color ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
									<h4>${esc(__("Màu sắc theo nhóm"))}</h4>
									${toggleBtn("color")}
								</div>
								<div class="al-pc-panel-body">
									<div class="al-pc-form-grid" data-role="color_fields"></div>
								</div>
							</section>
						</div>
					</div>
				</section>
				<section class="al-pc-panel al-pc-span-full ${panelsCollapsed.tables ? "is-collapsed" : ""}" data-panel="tables">
					<div class="al-pc-panel-head al-pc-collapsible-head" tabindex="0" data-detail-toggle-head="tables" aria-expanded="${panelsCollapsed.tables ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng khối"))}">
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
		const brandOverride = keyBrand ? vars[keyBrand] : "";
		const brandCtrl = make_control($brandCell, {
			fieldname: "row_brand", fieldtype: "Link", options: "Brand", label: __("Hãng nhôm"),
			default: brandOverride || brandBase || "",
			get_display: (val) => (val === brandBase ? (meta.brand || config.brand || val) : val),
		}, () => {
			const val = brandCtrl.get_value() || "";
			const vv = row_vars(row);
			if (keyBrand) {
				if (val && val !== brandBase) vv[keyBrand] = val; else delete vv[keyBrand];
			}
			save_row_vars(row, vv);
			row.brand = val || brandBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
			mark_row_stale(state, row);
		});
		set_control(brandCtrl, brandOverride || brandBase || "");
		state.detail_controls.brand = brandCtrl;

		// Hệ nhôm
		const $profileCell = add_cfg_cell();
		const profileBase = config.profile_system || meta.profile_system_code || "";
		const profileOverride = keyProfile ? vars[keyProfile] : "";
		const profileCtrl = make_control($profileCell, {
			fieldname: "row_profile_system", fieldtype: "Link", options: "AL Profile System",
			label: __("Hệ nhôm"), default: profileOverride || profileBase || "",
			get_display: (val) => (val === profileBase
				? (config.profile_system_name || meta.profile_system_name || val) : val),
		}, () => {
			const val = profileCtrl.get_value() || "";
			const vv = row_vars(row);
			if (keyProfile) {
				if (val && val !== profileBase) vv[keyProfile] = val; else delete vv[keyProfile];
			}
			save_row_vars(row, vv);
			row.profile_system = val || meta.profile_system_name || profileBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
			mark_row_stale(state, row);
			reload_active_meta(state, row);
		});
		set_control(profileCtrl, profileOverride || profileBase || "");
		state.detail_controls.profile_system = profileCtrl;

		// Hãng phụ kiện — lọc danh sách bộ phụ kiện theo hãng (AL Accessory Set.brand).
		const $accBrandCell = add_cfg_cell();
		const accBrandBase = config.accessory_brand || meta.accessory_brand || row.accessory_brand || "";
		const accBrandOverride = keyAccBrand ? vars[keyAccBrand] : "";
		const accBrandCurrent = accBrandOverride || accBrandBase || "";
		const accBrandCtrl = make_control($accBrandCell, {
			fieldname: "row_accessory_brand", fieldtype: "Link", options: "Brand",
			label: __("Hãng phụ kiện"), default: accBrandCurrent,
			get_display: (val) => brand_display(state, val),
		}, () => {
			const val = accBrandCtrl.get_value() || "";
			const vv = row_vars(row);
			if (keyAccBrand) {
				if (val && val !== accBrandBase) vv[keyAccBrand] = val; else delete vv[keyAccBrand];
			}
			save_row_vars(row, vv);
			row.accessory_brand = val || accBrandBase || "";
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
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
		const accOverride = keyAccSet ? vars[keyAccSet] : "";
		const accCtrl = make_control($accCell, {
			fieldname: "row_accessory_set", fieldtype: "Link", options: "AL Accessory Set",
			label: __("Bộ phụ kiện"), default: accOverride || accBase || "",
			get_query: () => ({
				query: "alumglass.api.pricing_center.accessory_set_query",
				filters: { brand: accessory_brand_value(state, row) },
			}),
			get_display: (val) => (val === accBase
				? (config.accessory_set_name || meta.accessory_set_name || val) : val),
		}, () => {
			const val = accCtrl.get_value() || "";
			const vv = row_vars(row);
			if (keyAccSet) {
				if (val && val !== accBase) vv[keyAccSet] = val; else delete vv[keyAccSet];
			}
			save_row_vars(row, vv);
			row.accessory_set = val || accBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
			mark_row_stale(state, row);
			// Đổi bộ phụ kiện ⇒ nạp lại cấu hình để bảng biến lựa chọn theo đúng
			// bộ mới (biến/bộ cũ không còn dùng bị bỏ, giá trị trùng tên giữ lại).
			reload_active_meta(state, row);
		});
		set_control(accCtrl, accOverride || accBase || "");
		if (accCtrl.$input) {
			accCtrl.$input.attr("title", __("Bộ phụ kiện dùng cho sản phẩm; danh sách lọc theo hãng phụ kiện."));
		}
		state.detail_controls.accessory_set = accCtrl;

		// Mẫu tính giá
		const $ctCell = add_cfg_cell();
		const ctBase = meta.cost_template || config.cost_template || "";
		const ctOverride = keyCostTpl ? vars[keyCostTpl] : "";
		const ctCtrl = make_control($ctCell, {
			fieldname: "row_cost_template", fieldtype: "Link", options: "AL Cost Template",
			label: __("Mẫu tính giá"), default: ctOverride || ctBase || "",
			get_display: (val) => (val === ctBase
				? (config.cost_template_name || meta.cost_template_name || val) : val),
		}, () => {
			const val = ctCtrl.get_value() || "";
			const vv = row_vars(row);
			if (keyCostTpl) {
				if (val && val !== ctBase) vv[keyCostTpl] = val; else delete vv[keyCostTpl];
			}
			save_row_vars(row, vv);
			row.cost_template = val || meta.cost_template_name || ctBase;
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
			mark_row_stale(state, row);
		});
		set_control(ctCtrl, ctOverride || ctBase || "");
		state.detail_controls.cost_template = ctCtrl;

		// ĐVT
		const $uomCell = add_cfg_cell();
		const rowUom = _product_uom(row.uom, meta.uom || config.uom || "");
		const uomCtrl = make_control($uomCell, {
			fieldname: "row_uom", fieldtype: "Link", options: "UOM", label: __("Đơn vị tính"),
			default: rowUom,
			get_query: () => ({ filters: { name: ["not in", LEGACY_PRODUCT_UOM_VALUES] } }),
		}, () => {
			const picked = String(uomCtrl.get_value() || "").trim();
			if (!picked || _is_legacy_product_uom(picked)) {
				set_control(uomCtrl, _product_uom(row.uom, meta.uom || config.uom || ""));
				notify(__("ĐVT sản phẩm mặc định «Bộ» — chọn đơn vị tính khác nếu cần."), "orange");
				return;
			}
			row.uom = picked;
			touch(state);
			render_detail_header(state);
			render_tiles(state);
			render_summary(state);
			render_totals_bar(state);
		});
		set_control(uomCtrl, rowUom);
		state.detail_controls.uom = uomCtrl;

		// ── Tham số đầu vào + phụ kiện ───────────────────────────────
		const allVars = Array.isArray(meta.variables) ? meta.variables : [];
		const varMeta = state.var_meta || {};
		const inputVars = [];
		const systemVars = [];
		const colorVars = [];
		allVars.forEach((v) => {
			if (!v || !v.var_name || _var_is_hidden(v, true)) return;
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
				$inputFields.append(`<div class="al-pc-var-group-head al-pc-collapsible-head al-pc-span-full" tabindex="0" data-group-toggle-head="${esc(gkey)}" aria-expanded="${gOpen ? "true" : "false"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng nhóm"))}">
					<span class="al-pc-var-group-title">${esc(__(groupLabel))}</span>
					${collapse_button_html("data-group-toggle", gkey, !gOpen)}
				</div>`);
				const $groupGrid = $('<div class="al-pc-form-grid al-pc-span-full al-pc-group-body' + (gOpen ? "" : " is-collapsed") + '"></div>').appendTo($inputFields);
				grouped[groupLabel].forEach((v) => {
					const $cell = $('<div class="al-pc-fg"></div>').appendTo($groupGrid);
					const val = _has_value(vars[v.var_name])
						? vars[v.var_name] : (_is_optional_accessory_select(v) ? "" : v.default_value);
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
			const glassMap = (keyGlassMap && vars[keyGlassMap] && typeof vars[keyGlassMap] === "object")
				? vars[keyGlassMap] : {};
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
				// Dòng kính đại diện chỉ lưu lựa chọn kính thực tế; ⛔ mượn
				// mã đại diện/mặc định của BOM làm mã kính thật.
				const current = glassMap[rep] || g.saved
					|| (isRepGlass ? "" : (g.effective_code || g.default || ""));
				const $cell = $('<div class="al-pc-fg"></div>').appendTo($glassFields);
				const noteId = "al-pc-glass-note-" + idx;
				const fieldname = "al_glass_" + String(rep).replace(/[^A-Za-z0-9_]/g, "_");
				const groupLabel = String(g.label || g.section_label || "").trim() || __("Vị trí kính chưa đặt tên");
				const glassDf = {
					fieldname: fieldname,
					fieldtype: "Link",
					options: g.link_doctype || "AL Glass Master",
					label: __(groupLabel),
					default: current,
					description: isRepGlass
						? __("Chọn mã kính thực tế cho vị trí này từ danh mục kính chuẩn — hệ thống dùng mã này để tra keo, nẹp, vật tư liên quan và giá kính.")
						: __("Chọn mã kính thực tế cho vị trí này từ danh mục kính chuẩn — hệ thống dùng mã này để tra vật tư liên quan và giá kính."),
					get_display: (val) => labelFor(val),
				};
				// Danh mục kính chuẩn: tìm theo mã/tên kính trong AL Glass Master
				// (link động theo DocType; ⛔ trỏ sang Item kính đại diện).
				glassDf.get_query = () => ({
					query: "alumglass.api.pricing_center.glass_master_query",
				});
				const ctrl = make_control($cell, glassDf, () => {
					const val = ctrl.get_value() || "";
					const vv = row_vars(row);
					if (keyGlassMap) {
						const map = (vv[keyGlassMap] && typeof vv[keyGlassMap] === "object")
							? Object.assign({}, vv[keyGlassMap]) : {};
						if (val) map[rep] = val; else delete map[rep];
						if (Object.keys(map).length) vv[keyGlassMap] = map;
						else delete vv[keyGlassMap];
					}
					save_row_vars(row, vv);
					row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
					const $note = $("#" + noteId);
					if (!val) {
						apply_glass_note($note, glass_group_note_info(g, "", {
							calc_attempted: !!row.calc_attempted,
						}));
					} else {
						apply_glass_note($note, { text: __("Đang tra giá kính…"), warning: false });
						fetch_glass_price(state, row, val, $note, g);
					}
					mark_row_stale(state, row);
				});
				set_control(ctrl, current || "");
				if (ctrl.$input) {
					const repCode = String(g.representative_code || rep || "").trim();
					const tipParts = [];
					if (g.line_labels && g.line_labels.length) {
						tipParts.push(__("Vị trí: {0}", [g.line_labels.join(", ")]));
					}
					if (repCode) tipParts.push(__("Mã đại diện trong BOM: {0}", [repCode]));
					ctrl.$input.attr("title", tipParts.join(" · ") || __("Chọn mã kính thực tế cho vị trí này từ danh mục kính chuẩn."));
					ctrl.$input.attr("data-glass-rep", rep);
					ctrl.$input.attr("placeholder", __("Chọn hoặc nhập mã kính thực tế…"));
				}
				const noteInfo = glass_group_note_info(g, current, {
					calc_attempted: !!row.calc_attempted,
				});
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
			const colorMap = (keyColorMap && vars[keyColorMap] && typeof vars[keyColorMap] === "object")
				? vars[keyColorMap] : {};
			colorGroups.forEach((g) => {
				if (!g || !g.rep) return;
				const rep = g.rep;
				const current = colorMap[rep] || g.saved || g.default || g.effective_code || "";
				const $cell = $('<div class="al-pc-fg al-pc-color-field"></div>').appendTo($colorFields);
				const prefix = g.category_label ? g.category_label + " · " : "";
				const noteId = "al-pc-color-note-" + String(rep).replace(/[^A-Za-z0-9_]/g, "_");
				let ctrl = null;
				const onColorChange = (rawVal) => {
					const val = String(rawVal || "").trim();
					const vv = row_vars(row);
					if (keyColorMap) {
						const map = (vv[keyColorMap] && typeof vv[keyColorMap] === "object")
							? Object.assign({}, vv[keyColorMap]) : {};
						if (val) map[rep] = val; else delete map[rep];
						if (Object.keys(map).length) vv[keyColorMap] = map;
						else delete vv[keyColorMap];
					}
					save_row_vars(row, vv);
					row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
					const $note = $("#" + noteId);
					$note.attr("data-color-code", val || "").text(val
						? __("Màu: {0}", [color_display_value(state, val)])
						: __("Chưa chọn màu"));
					mark_row_stale(state, row);
					ensure_color_names(state);
				};
				const colorDf = color_link_df(state, {
					fieldname: "al_color_" + String(rep).replace(/[^A-Za-z0-9_]/g, "_"),
					label: prefix + __(g.label || rep),
					default: current || "",
					description: __("Chọn màu từ danh mục màu chuẩn."),
				}, g.link_doctype || g.color_doctype || "");
				ctrl = mark_color_link_control(make_control($cell, colorDf, () => {
					onColorChange(ctrl.get_value() || "");
				}));
				set_control(ctrl, current || "");
				if (ctrl.$input) {
					ctrl.$input.attr("title", current ? color_display_value(state, current) : __("Chọn màu từ danh mục màu chuẩn"));
					ctrl.$input.attr("placeholder", __("Chọn màu…"));
				}
				$cell.append(`<div class="al-pc-field-note" id="${esc(noteId)}" data-color-note="1" data-color-code="${esc(current || "")}">${esc(current ? __("Màu: {0}", [color_display_value(state, current)]) : __("Chưa chọn màu"))}</div>`);
				state.detail_controls["color:" + rep] = ctrl;
			});
			colorVars.forEach((v) => {
				const $cell = $('<div class="al-pc-fg al-pc-color-field"></div>').appendTo($colorFields);
				const val = _has_value(vars[v.var_name])
					? vars[v.var_name] : (_is_optional_accessory_select(v) ? "" : v.default_value);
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
		apply_read_only_state(state);
	}

	function glass_group_note_info(group, code, opts) {
		return logic.glass_group_note_info(group, code, opts);
	}

	function glass_group_note(group, code, opts) {
		return glass_group_note_info(group, code, opts).text;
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
				const current = (state && row && row.id ? row_by_id(state, row.id) : null) || row || {};
				const name = String(d.name || "").trim()
					|| logic.glass_display_name(group, glassCode)
					|| __("kính đã chọn");
				// Chưa bấm nút tính toán ⇒ giữ trạng thái trung tính, ⛔ cảnh báo
				// mã kính không hợp lệ/thiếu giá (chỉ lỗi mất kết nối bên dưới báo ngay).
				if (!current.calc_attempted) {
					apply_glass_note($note, { text: __("Chưa tính giá"), warning: false });
					return;
				}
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
					const serverMsg = String(d.message || "").trim();
					apply_glass_note($note, {
						text: "⚠ " + (serverMsg || __("Chưa tra được kính «{0}». Chọn lại mã kính thực tế cho vị trí này rồi thử lại.", [name])),
						warning: true,
					});
				}
			},
			error: () => {
				if (!document.body.contains($note[0])) return;
				const current = (state && row && row.id ? row_by_id(state, row.id) : null) || row || {};
				if (!current.calc_attempted) {
					apply_glass_note($note, { text: __("Chưa tính giá"), warning: false });
					return;
				}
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
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
			mark_row_stale(state, row);
		});
		$box.find("[data-extra-delete]").on("click", function () {
			const key = $(this).attr("data-extra-delete");
			const vv = row_vars(row);
			const em = (vv.extra_vars && typeof vv.extra_vars === "object") ? Object.assign({}, vv.extra_vars) : {};
			delete em[key];
			vv.extra_vars = em;
			save_row_vars(row, vv);
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
			render_extra_vars(state, row, vv);
			mark_row_stale(state, row);
		});
	}

	function change_row_bom(state, row, nextBom) {
		row.al_bom = nextBom;
		row.bom_code = nextBom;
		row.al_bom_version = "";
		row.calc_status = "unpriced";
		row.calc_attempted = false;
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
		row.image_cleared = false;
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
		// Đổi BOM/phiên bản ⇒ bỏ cache meta của đúng BOM đó để nạp lại cấu hình
		// hiện tại từ máy chủ (⛔ dùng bản cũ còn trên trang).
		if (state.meta_cache && row.al_bom) {
			const prefix = String(row.al_bom) + "|";
			Object.keys(state.meta_cache).forEach((key) => {
				if (String(key).indexOf(prefix) === 0) delete state.meta_cache[key];
			});
		}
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

	// Nhãn người đọc cho đầu nhóm vật tư (tiêu đề group) — dùng helper dùng
	// chung của lõi dialog nếu đã nạp (`alumglass.resolve_bucket_label`); nạp
	// đơn lẻ trong test Node (không có lõi) ⇒ quy tắc cục bộ y hệt. Thiếu mã ⇒
	// «Chưa phân nhóm»; mã chưa có nhãn ⇒ chính mã (⛔ gộp «Nhóm khác»).
	function bucket_group_label_for(state, code) {
		const clean = String(code || "").trim();
		if (!clean) return __("Chưa phân nhóm");
		if (typeof alumglass !== "undefined" && alumglass
			&& typeof alumglass.resolve_bucket_label === "function") {
			return alumglass.resolve_bucket_label(clean, {
				labels: (state && state.bucket_labels) || {},
				meta: (state && state.bucket_meta) || [],
			});
		}
		const meta = bucket_meta_for(state, clean);
		const labels = (state && state.bucket_labels) || {};
		const candidates = [
			meta && meta.label,
			labels[clean],
			labels[clean.toUpperCase()],
		];
		for (let i = 0; i < candidates.length; i += 1) {
			const label = String(candidates[i] || "").trim();
			if (label && !_is_code_like(label)) return label;
		}
		return clean;
	}

	function bucket_label_for(state, code) {
		const clean = String(code || "").trim();
		if (!clean) return __("Nhóm khác");
		return bucket_group_label_for(state, clean);
	}

	function cost_label_for(state, code, fallback) {
		const clean = String(code || "").trim();
		const fallbackText = String(fallback || "").trim();
		if (fallbackText && !_is_code_like(fallbackText)) return fallbackText;
		const labels = (state && state.cost_labels) || {};
		const candidates = [
			labels[clean],
			((state && state.bucket_labels) || {})[clean],
			(bucket_meta_for(state, clean) || {}).label,
		];
		for (let i = 0; i < candidates.length; i += 1) {
			const label = String(candidates[i] || "").trim();
			if (label && !_is_code_like(label)) return label;
		}
		return __("Khoản mục chưa đặt tên");
	}

	function bucket_flag(state, code, flag) {
		const meta = bucket_meta_for(state, code);
		return !!(meta && meta[flag]);
	}

	function is_aluminum_bucket(state, code) {
		return bucket_flag(state, code, "is_aluminum");
	}

	function install_position_text(row, line, metadata) {
		return logic.install_position_text(row, line, metadata);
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
		const cached = state.meta_cache && state.meta_cache[meta_key_for(row)];
		const config = (cached && cached.config) || state.bomConfig || {};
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
		if (tab === "lines") {
			mount_line_color_controls(state, row, result);
			mount_line_uom_controls(state, row, result);
		}
		apply_read_only_state(state);
	}

	function line_color_code(state, rowVars, line) {
		let colorCode = String((line && line.color) || "").trim();
		if (!colorCode && is_aluminum_bucket(state, line && line.cost_bucket)) {
			colorCode = logic.primary_color_value(rowVars, state);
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
		const lineRoles = logic.collect_variable_roles(state);
		const thicknessVar = lineRoles.thickness.var_name;
		const aluminumThickness = thicknessVar ? rowVars[thicknessVar] : "";
		const collapsed = state.collapsed_groups || {};
		const lineEdits = logic.line_edits_from_row(row);
		// Gom nhóm động theo mã cost_bucket của chính dòng vật tư; tổng tiền
		// nhóm cộng từ đúng số đang hiện ở cột Thành tiền.
		const groups = logic.detail_line_groups(lines, rowQty, {
			line_opts: (line) => ({
				bucket: line.cost_bucket,
				is_aluminum: is_aluminum_bucket(state, line.cost_bucket),
				is_glass: bucket_flag(state, line.cost_bucket, "is_glass")
					|| !!line.is_glass_row || !!line.glass_master,
				thickness_fallback: aluminumThickness,
			}),
		});
		// STT đánh liên tục theo thứ tự dòng đang hiển thị (không lấy index gốc
		// của kết quả vì gom nhóm làm thứ tự khác đi; nhóm thu gọn không tính).
		const sttMap = logic.detail_line_stt(groups, collapsed);
		const body = groups.map((grp) => {
			const toggledKey = "lines:" + grp.key;
			const isCollapsed = !!collapsed[toggledKey];
			// Cột Nhóm hiện đúng mã nhóm chi phí (cost_bucket) để người dùng đối
			// chiếu với tab Cấu trúc chi phí; thiếu mã mới hiện nhãn trung tính.
			// Tiêu đề đầu nhóm hiện NHÃN người đọc lấy động từ metadata AL Cost
			// Bucket (`bucket_meta[].label` / `bucket_labels`), thiếu nhãn ⇒ mã.
			const groupText = grp.code || __("Chưa phân nhóm");
			const groupLabel = bucket_group_label_for(state, grp.code);
			const rowsHtml = grp.rows.map(({ line, idx, metrics: m }) => {
				const lineStt = sttMap[String(idx)] !== undefined ? sttMap[String(idx)] : "";
				const name = line.item_name || line.line_label || line.line_name || __("Mặt hàng chưa đặt tên");
				const code = line.item_code || line.representative_code || "—";
				// Bấm vào Mã vật tư để xem quy luật tra cứu giá (⛔ nút «?» riêng).
				const codeHtml = (line.slug || line.item_code || line.representative_code)
					? `<a href="#" class="al-pc-line-code-link" data-line-explain="${idx}" title="${esc(__("Xem cách tra cứu mã và vì sao ra số này"))}">${esc(code)}</a>`
					: esc(code);
				const colorCode = line_color_code(state, rowVars, line);
				const installVal = String(line.install_position || "").trim();
				const slVal = line.qty !== undefined && line.qty !== null ? String(line.qty) : String(m.sl);
				const supVal = String(line.supplier_location || "").trim();
				const cutVal = String(line.cut_angle || "").trim();
				const totalLenText = (m.total_length !== null && m.total_length !== undefined && _num(m.total_length) > 0)
					? esc(logic.format_number(m.total_length, 3)) : "—";
				const klText = (m.kl !== null && m.kl !== undefined && _num(m.kl) > 0)
					? esc(logic.format_number(m.kl, 2)) : "—";
				const dim = (val) => (val !== null && val !== undefined
					? esc(logic.format_number(val, 3)) : "—");
				const manualQty = logic.line_manual_qty(line, idx, lineEdits);
				const manualBadge = manualQty
					? `<span class="al-pc-line-manual-badge" title="${esc(__("Dòng này đã sửa SL tay — máy chủ tính lại theo số lượng này; nhập lại số lượng khác nếu cần."))}">${esc(__("SL sửa tay"))}</span>`
					: "";
				return `<tr class="al-pc-lines-group-row" data-line-idx="${idx}">
					<td data-line-stt>${lineStt}</td>
					<td class="left" title="${esc(groupLabel)}">${esc(groupText)}</td>
					<td class="left al-pc-line-code">${codeHtml}</td>
					<td class="left al-pc-line-name">${esc(name)}</td>
					<td class="num">${dim(m.display_width)}</td>
					<td class="num">${dim(m.display_height)}</td>
					<td class="num">${dim(m.display_thickness)}</td>
					<td class="num"><input type="number" step="any" min="1" class="form-control input-sm al-pc-line-input num" data-line-edit="qty" data-line-idx="${idx}" value="${esc(slVal)}" aria-label="${esc(__("Số lượng"))}">${manualBadge}</td>
					<td class="num">${esc(logic.format_number(m.total_sl, 3))}</td>
					<td class="num">${totalLenText}</td>
					<td class="num">${m.weight_per_unit !== null ? esc(logic.format_number(m.weight_per_unit, 3)) : "—"}</td>
					<td class="num"><b>${klText}</b></td>
					<td class="al-pc-line-uom-cell" data-line-uom-cell="${idx}"><span class="al-pc-uom-fallback">${esc(m.unit || line.unit || "—")}</span></td>
					<td class="left" data-line-color-cell="${idx}" data-color-code="${esc(colorCode)}" title="${esc(colorCode ? color_display_value(state, colorCode) : "")}"></td>
					<td><select class="form-control input-sm al-pc-line-input" data-line-edit="supplier_location" data-line-idx="${idx}" aria-label="${esc(__("Nơi cấp"))}">
						${logic.supplier_location_options(supVal, state).map((opt) => (
							`<option value="${esc(opt.value)}"${supVal === opt.value ? " selected" : ""} title="${esc(opt.description || "")}">${esc(opt.label)}</option>`
						)).join("")}
					</select></td>
					<td><input type="text" class="form-control input-sm al-pc-line-input" data-line-edit="install_position" data-line-idx="${idx}" value="${esc(installVal)}" placeholder="${esc(__("Vị trí lắp đặt"))}"></td>
					<td><select class="form-control input-sm al-pc-line-input" data-line-edit="cut_angle" data-line-idx="${idx}" aria-label="${esc(__("Góc cắt"))}">
						${logic.cut_angle_options(cutVal, state).map((opt) => (
							`<option value="${esc(opt.value)}"${cutVal === opt.value ? " selected" : ""} title="${esc(opt.description || "")}">${esc(opt.label)}</option>`
						)).join("")}
					</select></td>
					<td><input type="text" class="form-control input-sm al-pc-line-input" data-line-edit="note" data-line-idx="${idx}" value="${esc(line.note || "")}" placeholder="${esc(__("Ghi chú"))}"></td>
					<td class="num">${line.unit_price !== undefined && line.unit_price !== null ? esc(logic.format_money(line.unit_price)) : "—"}</td>
					<td class="num"><b>${esc(logic.format_money(m.amount))}</b></td>
				</tr>`;
			}).join("");
			return `<tbody class="al-pc-lines-group ${isCollapsed ? "is-collapsed" : ""}" data-lines-group="${esc(grp.key)}">
				<tr class="al-pc-lines-group-head al-pc-collapsible-head" tabindex="0" data-lines-group-toggle-head="${esc(grp.key)}" aria-expanded="${isCollapsed ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng nhóm vật tư"))}">
					<td colspan="19" class="left">
						<div class="al-pc-lines-group-head-row">
							${collapse_button_html("data-lines-group-toggle", grp.key, isCollapsed, "al-pc-lines-group-toggle")}
							<span class="al-pc-lines-group-title"><b title="${esc(groupText)}">${esc(groupLabel)}</b><span class="al-pc-small-muted">${esc(__("{0} dòng vật tư", [grp.rows.length]))}</span></span>
						</div>
					</td>
					<td class="num al-pc-lines-group-total"><b>${esc(logic.format_money(grp.total))}</b></td>
				</tr>
				${rowsHtml}
			</tbody>`;
		}).join("");
		return `
			<div class="al-pc-table-wrap">
				<table class="al-pc-table al-pc-table-compact al-pc-lines-table">
					<colgroup>
						<col style="width:32px;"><col style="width:96px;">
						<col style="width:200px;"><col style="width:240px;">
						<col style="width:62px;"><col style="width:62px;"><col style="width:62px;">
						<col style="width:76px;"><col style="width:64px;">
						<col style="width:72px;"><col style="width:72px;"><col style="width:64px;">
						<col style="width:84px;"><col style="width:96px;"><col style="width:76px;">
						<col style="width:96px;"><col style="width:58px;"><col style="width:120px;">
						<col style="width:76px;"><col style="width:88px;">
					</colgroup>
					<thead><tr>
						<th>${esc(__("STT"))}</th><th>${esc(__("Nhóm"))}</th><th>${esc(__("Mã vật tư"))}</th>
						<th>${esc(__("Tên vật tư"))}</th>
						<th class="num">${esc(__("Rộng (mm)"))}</th><th class="num">${esc(__("Cao (mm)"))}</th><th class="num">${esc(__("Dày (mm)"))}</th>
						<th class="num" title="${esc(__("SL là số lượng theo cấu hình BOM cho 1 bộ."))}">${esc(__("SL"))}</th><th class="num" title="${esc(__("Tổng SL = SL × số lượng dòng báo giá."))}">${esc(__("Tổng SL"))}</th>
						<th class="num" title="${esc(__("Vật tư dạng dài: Tổng Dài (m) = Rộng × Tổng SL / 1000. Kính/tấm 2D không có Tổng Dài."))}">${esc(__("Tổng Dài"))}<span class="al-pc-col-unit">${esc(__("m · vật tư dạng dài"))}</span></th>
						<th class="num" title="${esc(__("Trọng lượng đơn vị (kg/m) của vật tư dạng dài."))}">${esc(__("Trọng lượng"))}</th>
						<th class="num" title="${esc(__("KL: nhôm/VTP dạng dài = Tổng Dài (m) × Trọng lượng; kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện/VTP đếm = Tổng SL. Không kèm đơn vị trong ô."))}">${esc(__("KL"))}<span class="al-pc-col-unit">${esc(__("kg · SL"))}</span></th><th title="${esc(__("ĐVT (uom) của dòng vật tư — Link tới danh mục UOM, sửa được; mặc định theo AL Bom Item.uom (nhôm Kg, kính m2, phụ kiện theo mã hàng) — khác ĐVT sản phẩm báo giá (mặc định Bộ)."))}">${esc(__("ĐVT"))}</th>
						<th>${esc(__("Màu sắc"))}</th><th>${esc(__("Nơi cấp"))}</th><th>${esc(__("Vị trí lắp đặt"))}</th>
						<th>${esc(__("Góc cắt"))}</th><th>${esc(__("Ghi chú"))}</th>
						<th class="num">${esc(__("Đơn giá"))}</th><th class="num">${esc(__("Thành tiền"))}</th>
					</tr></thead>
					${body}
				</table>
			</div>
			<div class="al-pc-small-muted">${esc(__("SL là số lượng theo cấu hình BOM cho 1 bộ; Tổng SL = SL × số lượng báo giá. Tổng Dài (m) chỉ dành cho vật tư dạng dài = Rộng × Tổng SL / 1000; kính/tấm 2D không có Tổng Dài. KL: nhôm/VTP dạng dài = Tổng Dài (m) × Trọng lượng; kính = Rộng × Cao × Tổng SL / 1.000.000; phụ kiện/VTP đếm số lượng = Tổng SL. Ô Tổng Dài và KL không kèm đơn vị; giá trị 0 hoặc trống hiển thị «—». ĐVT cột này là ĐVT của dòng vật tư (nhôm Kg, kính m2, phụ kiện theo mã hàng) — khác ĐVT sản phẩm báo giá (mặc định Bộ). Sửa được SL, đơn vị tính, màu sắc, nơi cấp, vị trí lắp đặt, góc cắt, ghi chú: sửa SL sẽ tính lại Thành tiền, Cấu trúc chi phí và Phân tích chi phí theo máy chủ; các cột kích thước, KL, đơn giá tính từ BOM nên khóa."))}</div>`;
	}

	// Đánh lại STT các dòng vật tư đang hiện mỗi khi thu gọn/mở nhóm — số liền
	// mạch 1,2,3… theo thứ tự hiển thị, bỏ qua dòng của nhóm đang thu gọn.
	function renumber_visible_line_stt($root) {
		let counter = 0;
		$root.find("tbody.al-pc-lines-group:not(.is-collapsed) tr.al-pc-lines-group-row").each(function () {
			counter += 1;
			$(this).find("[data-line-stt]").text(String(counter));
		});
	}

	// Gắn ô chọn màu dạng Link (hiện tên màu đọc được, lưu mã màu) cho từng
	// dòng vật tư sau khi bảng đã render — toàn bộ danh mục màu chuẩn do máy
	// chủ khai, ⛔ lọc màu đại diện, ⛔ ô nhập tự do/datalist.
	function mount_line_color_controls(state, row, result) {
		const $box = $(state.page.main).find('[data-role="detail_tabs"]');
		const lines = (result && Array.isArray(result.lines)) ? result.lines : [];
		if (!$box.length || typeof frappe === "undefined" || !frappe.ui || !frappe.ui.form
			|| typeof frappe.ui.form.make_control !== "function") return;
		state.line_color_controls = [];
		const rowVars = row_vars(row);
		lines.forEach((line, idx) => {
			if (!line || typeof line !== "object") return;
			const $cell = $box.find('[data-line-color-cell="' + idx + '"]');
			if (!$cell.length) return;
			const colorCode = line_color_code(state, rowVars, line);
			let ctrlRef = null;
			const df = color_link_df(state, {
				fieldname: "line_color_" + idx,
				label: "",
				default: colorCode || "",
			});
			const ctrl = mark_color_link_control(make_control($cell, df, () => {
				const val = String(ctrlRef.get_value() || "").trim();
				ensure_color_names(state);
				on_line_edit(state, "color", idx, val);
			}));
			ctrlRef = ctrl;
			set_control(ctrl, colorCode || "");
			if (ctrl.$input) {
				ctrl.$input.attr("aria-label", __("Màu sắc"));
				ctrl.$input.attr("title", colorCode
					? color_display_value(state, colorCode)
					: __("Chọn màu từ danh mục màu chuẩn"));
				ctrl.$input.attr("placeholder", __("Chọn màu…"));
			}
			state.line_color_controls.push(ctrl);
		});
	}

	// Gắn ô ĐVT dạng Link UOM cho từng dòng vật tư sau khi bảng đã render.
	// Giá trị hiển thị ban đầu là `line.unit` (engine lấy từ AL Bom Item.uom /
	// AL Accessory Item.uom); sửa thì ghi vào line_edits khoá `uom`.
	function mount_line_uom_controls(state, row, result) {
		const $box = $(state.page.main).find('[data-role="detail_tabs"]');
		const lines = (result && Array.isArray(result.lines)) ? result.lines : [];
		if (!$box.length || typeof frappe === "undefined" || !frappe.ui || !frappe.ui.form
			|| typeof frappe.ui.form.make_control !== "function") return;
		state.line_uom_controls = [];
		lines.forEach((line, idx) => {
			if (!line || typeof line !== "object") return;
			const $cell = $box.find('[data-line-uom-cell="' + idx + '"]');
			if (!$cell.length) return;
			const current = String(line.unit || "").trim();
			let ctrlRef = null;
			$cell.empty();
			const ctrl = make_control($cell, {
				fieldname: "line_uom_" + idx,
				fieldtype: "Link",
				options: "UOM",
				label: "",
				default: current,
			}, () => {
				const val = String(ctrlRef.get_value() || "").trim();
				on_line_edit(state, "uom", idx, val);
			});
			ctrlRef = ctrl;
			set_control(ctrl, current);
			if (ctrl.$input) {
				ctrl.$input.attr("aria-label", __("Đơn vị tính"));
				ctrl.$input.attr("title", current || __("Chọn đơn vị tính từ danh mục UOM"));
				ctrl.$input.attr("placeholder", __("ĐVT"));
			}
			state.line_uom_controls.push(ctrl);
		});
	}

	// Gộp metadata cần cho bảng Cấu trúc / Phân tích chi phí: metadata nhóm chi
	// phí + danh mục dòng mẫu tính giá (từ cấu hình BOM hoặc cấu hình trang).
	function cost_meta_context(state, config) {
		const s = state || {};
		const cfg = config || {};
		const items = Array.isArray(cfg.cost_template_items) ? cfg.cost_template_items
			: (Array.isArray(s.cost_template_items) ? s.cost_template_items : []);
		const bucketMeta = (Array.isArray(s.bucket_meta) && s.bucket_meta.length)
			? s.bucket_meta
			: ((Array.isArray(cfg.bucket_meta) && cfg.bucket_meta.length) ? cfg.bucket_meta : []);
		return Object.assign({}, s, {
			bucket_meta: bucketMeta,
			cost_template_items: items,
			bucket_labels: s.bucket_labels || {},
			cost_labels: s.cost_labels || {},
		});
	}

	function detail_cost_panel(state, row, result, config) {
		const meta = cost_meta_context(state, config);
		const rows = logic.cost_structure_rows(result, config || {}, meta);
		if (!rows.length) {
			return `<div class="al-pc-empty">${esc(__("BOM chưa gắn mẫu tính giá hoặc chưa có kết quả tính giá để hiển thị cấu trúc chi phí."))}</div>`;
		}
		const body = rows.map((item, idx) => `
			<tr class="${item.bold ? "is-strong" : ""}">
				<td>${idx + 1}</td>
				<td class="left"><code>${esc(item.code)}</code></td>
				<td class="left">${esc(item.label)}</td>
				<td class="left"><code class="al-pc-formula">${esc(item.formula || "—")}</code></td>
				<td class="num">${esc(logic.format_cost_value(item.value, item.unit))}</td>
				<td class="left">${esc(item.unit)}</td>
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
						<th class="left">${esc(__("ĐVT"))}</th>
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
		const meta = cost_meta_context(state, config);
		const groups = logic.analysis_cost_groups(result, meta);
		const summary = logic.analysis_summary_rows(result, meta, row, state.vat_rate);
		const collapsedPanels = state.collapsed_panels || {};
		const section_html = (key, title, body, extraClass) => {
			const collapsed = !!collapsedPanels[key];
			return `<div class="al-pc-analysis-section ${extraClass || ""} ${collapsed ? "is-collapsed" : ""}" data-analysis-section="${esc(key)}">
				<div class="al-pc-analysis-head al-pc-collapsible-head" tabindex="0" data-analysis-toggle-head="${esc(key)}" aria-expanded="${collapsed ? "false" : "true"}" title="${esc(__("Bấm để thu gọn hoặc mở rộng"))}">
					<h5>${esc(title)}</h5>
					${collapse_button_html("data-analysis-toggle", key, collapsed)}
				</div>
				<div class="al-pc-analysis-body">${body}</div>
			</div>`;
		};
		const share_text = (share) => (
			share === null || share === undefined || !isFinite(Number(share))
				? "—" : esc(logic.format_number(Number(share), 2)) + "%"
		);
		const group_rows_html = (rows, emptyText) => {
			if (!rows.length) return `<div class="al-pc-small-muted">${esc(emptyText)}</div>`;
			return rows.map((it, idx) => `
				<tr>
					<td>${idx + 1}</td>
					<td class="left"><code>${esc(it.code || "—")}</code></td>
					<td class="left">${esc(it.label)}</td>
					<td class="num">${esc(logic.format_cost_value(it.value, it.unit))}</td>
					<td class="left">${esc(it.unit)}</td>
					<td class="num">${share_text(it.share)}</td>
				</tr>`).join("");
		};
		const materialBody = `
			<div class="al-pc-table-wrap">
				<table class="al-pc-table al-pc-table-compact al-pc-analysis-table" data-analysis-table="materials">
					<thead><tr>
						<th>${esc(__("STT"))}</th>
						<th class="left">${esc(__("Mã chi phí"))}</th>
						<th class="left">${esc(__("Nhóm vật liệu"))}</th>
						<th class="num">${esc(__("Tiền"))}</th>
						<th class="left">${esc(__("ĐVT"))}</th>
						<th class="num">${esc(__("% / tổng NVL"))}</th>
					</tr></thead>
					<tbody>
						${group_rows_html(groups.material_rows, __("Chưa có nhóm vật liệu nào trong kết quả."))}
						<tr class="is-strong al-pc-analysis-total">
							<td>—</td>
							<td class="left">—</td>
							<td class="left"><b>${esc(__("Tổng chi phí NVL"))}</b></td>
							<td class="num"><b>${esc(logic.format_cost_value(groups.material_total, groups.material_unit))}</b></td>
							<td class="left">${esc(groups.material_unit)}</td>
							<td class="num"><b>${groups.material_total > 0 ? "100%" : "—"}</b></td>
						</tr>
					</tbody>
				</table>
			</div>`;
		const otherBody = `
			<div class="al-pc-table-wrap">
				<table class="al-pc-table al-pc-table-compact al-pc-analysis-table" data-analysis-table="other">
					<thead><tr>
						<th>${esc(__("STT"))}</th>
						<th class="left">${esc(__("Mã chi phí"))}</th>
						<th class="left">${esc(__("Nhóm chi phí"))}</th>
						<th class="num">${esc(__("Tiền"))}</th>
						<th class="left">${esc(__("ĐVT"))}</th>
						<th class="num">${esc(__("% / tổng chi phí khác"))}</th>
					</tr></thead>
					<tbody>
						${group_rows_html(groups.other_rows, __("Chưa có nhóm chi phí khác nào trong kết quả."))}
						<tr class="is-strong al-pc-analysis-total">
							<td>—</td>
							<td class="left">—</td>
							<td class="left"><b>${esc(__("Tổng chi phí khác"))}</b></td>
							<td class="num"><b>${esc(logic.format_cost_value(groups.other_total, "VNĐ"))}</b></td>
							<td class="left">${esc("VNĐ")}</td>
							<td class="num"><b>${groups.other_total > 0 ? "100%" : "—"}</b></td>
						</tr>
					</tbody>
				</table>
			</div>
			<div class="al-pc-small-muted">${esc(__("Nhóm chi phí lấy từ dòng mẫu tính giá (bỏ dòng tổng hợp để không cộng trùng). Dòng không cùng đơn vị tiền hiện ĐVT riêng và không tính %."))}</div>`;
		const summaryBody = `
			<div class="al-pc-table-wrap">
				<table class="al-pc-table al-pc-table-compact al-pc-analysis-table" data-analysis-table="summary">
					<thead><tr>
						<th>${esc(__("STT"))}</th>
						<th class="left">${esc(__("Chỉ tiêu"))}</th>
						<th class="num">${esc(__("Giá trị"))}</th>
						<th class="left">${esc(__("ĐVT"))}</th>
					</tr></thead>
					<tbody>
						${summary.rows.map((it, idx) => `
							<tr class="${it.strong ? "is-strong" : ""}">
								<td>${idx + 1}</td>
								<td class="left">${esc(it.label)}</td>
								<td class="num">${esc(logic.format_cost_value(it.value, it.unit))}</td>
								<td class="left">${esc(it.unit)}</td>
							</tr>`).join("")}
					</tbody>
				</table>
			</div>`;
		const chart = logic.analysis_chart_bars(groups, groups.material_unit);
		const chartBody = chart.bars.length ? `
			<div class="al-pc-chart" data-analysis-chart>
				<div class="al-pc-chart-plot">
					${chart.bars.map((bar, idx) => {
						const isTotal = bar.kind === "total";
						const valueText = logic.format_cost_value(bar.value, "VNĐ");
						const shareSuffix = (bar.share === null || bar.share === undefined)
							? "" : " · " + logic.format_number(Number(bar.share), 2) + "% " + __("tổng chi phí");
						const tip = bar.label + ": " + valueText + " " + __("VNĐ") + shareSuffix;
						const toneClass = isTotal ? "is-total" : "al-pc-chart-tone-" + (idx % 8);
						return `<div class="al-pc-chart-col${isTotal ? " is-total" : ""}" data-chart-bar="${esc(bar.key)}" data-chart-kind="${esc(bar.kind || "")}" title="${esc(tip)}">
							<div class="al-pc-chart-value">${esc(valueText)}</div>
							<div class="al-pc-chart-track">
								<div class="al-pc-chart-bar ${toneClass}" style="height:${esc(bar.pct)}%"></div>
							</div>
							<div class="al-pc-chart-label">${esc(bar.label)}</div>
						</div>`;
					}).join("")}
				</div>
				<div class="al-pc-small-muted">${esc(__("Đơn vị: VNĐ. Mỗi cột là một nhóm chi phí tiền (vật liệu và chi phí khác); cột «Toàn bộ chi phí» bằng tổng các nhóm tiền đó, không gồm khoản khác đơn vị như diện tích."))}</div>
			</div>` : `<div class="al-pc-small-muted">${esc(__("Chưa có nhóm chi phí tiền nào để vẽ biểu đồ."))}</div>`;
		return `
			<div class="al-pc-analysis">
				${section_html("analysis_materials", __("Chi phí NVL"), materialBody, "al-pc-analysis-materials")}
				${section_html("analysis_other", __("Các nhóm chi phí khác"), otherBody, "al-pc-analysis-other")}
				${section_html("analysis_summary", __("Giá thành / bộ & tổng hợp"), summaryBody, "al-pc-analysis-summary")}
				${section_html("analysis_chart", __("Biểu đồ chi phí"), chartBody, "al-pc-analysis-chart")}
			</div>`;
	}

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
				const priced = logic.row_display_status(row) === "priced";
				const statusText = row_status_text(row);
				const badge = row_status_badge_class(row);
				const cached = state.meta_cache && state.meta_cache[meta_key_for(row)];
				const size = logic.row_size_values(row, cached || state);
				const desc = logic.row_summary_text(row, row_description_metadata(state, row))
					|| row.description || row.product_name || "—";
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
		// Chưa bấm tính toán lần nào ⇒ ⛔ hiện dải nhắc màu vàng; chỉ hiện trạng
		// thái trung tính «Chưa tính giá» trên từng dòng.
		const any_attempted = rows.some((r) => logic.row_calc_attempted(r));
		const pendingHtml = (any_attempted && pending.length)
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
		const createBtn = logic.create_quote_button(state);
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
						<button type="button" class="btn btn-sm btn-primary" data-action="create-quote" ${createBtn.disabled ? "disabled" : ""}>${esc(createBtn.label)}</button>
					</div>
					<div class="al-pc-small-muted">${esc(__("Bấm «Báo cáo» trên đầu trang để xem & in báo giá khách hàng, vật tư, nhôm, kính, phụ kiện."))}</div>
				</aside>
			</div>`);
		render_vat_error(state);
		sync_create_quote_buttons(state);
		apply_read_only_state(state);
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
		if (!ensure_editable(state)) return;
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
		if (!ensure_editable(state)) return;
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
				accessory_set: item.accessory_set || item.accessory_set_name,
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
				const rawItems = Array.isArray(msg) ? msg : ((msg && Array.isArray(msg.items)) ? msg.items : []);
				// Chỉ nháp/đã submit — lọc thêm phía client cho chắc.
				state.quotation_list = logic.pricing_quotation_list(rawItems);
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
			$list.html(`<div class="al-pc-empty">${esc(__("Không tìm thấy báo giá nháp/đã submit nào có dòng sản phẩm AlumGlass. Thử từ khóa khác hoặc tạo báo giá mới."))}</div>`);
			return;
		}
		const rows = items.map((q) => {
			const access = logic.quotation_access(q);
			const statusText = access.editable
				? __("{0} — có thể sửa", [access.status_label])
				: __("{0} — chỉ xem", [access.status_label]);
			return `<div class="al-pc-quote-row">
			<div class="al-pc-quote-main">
				<div class="al-pc-quote-name">${esc(q.name || "—")}</div>
				<div class="al-pc-quote-sub">${esc(q.customer_name || q.customer || "—")}</div>
				<div class="al-pc-quote-meta">
					<span>${esc(__("Ngày: {0}", [q.transaction_date ? format_date_vi(q.transaction_date) : "—"]))}</span>
					<span>${esc(__("Hiệu lực: {0}", [q.valid_till ? format_date_vi(q.valid_till) : "—"]))}</span>
					<span>${esc(__("Tổng: {0} {1}", [logic.format_number(q.grand_total, 0), q.currency || ""]))}</span>
					<span>${esc(statusText)}</span>
				</div>
			</div>
			<div class="al-pc-quote-actions">
				<a class="btn btn-xs btn-default" href="/app/quotation/${encodeURIComponent(q.name || "")}">${esc(__("Mở phiếu"))}</a>
				<button type="button" class="btn btn-xs btn-primary" data-quotation-load="${esc(q.name || "")}">${esc(access.editable ? __("Tải để sửa") : __("Tải để xem"))}</button>
			</div>
		</div>`;
		}).join("");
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

	function load_quotation(state, name, opts) {
		const o = opts || {};
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			notify(__("Chưa kết nối được máy chủ. Tải lại trang rồi thử lại."), "red");
			return;
		}
		if (!o.quiet) {
			show_modal(state, {
				title: __("Đang tải báo giá {0}", [name]),
				wide: true,
				html: `<div class="al-pc-empty">${esc(__("Đang tải thông tin báo giá và kết quả tính giá đã lưu…"))}</div>`,
				footer: modal_footer_buttons(state, []),
			});
		}
		frappe.call({
			method: "alumglass.api.pricing_center.load_quotation_for_pricing",
			args: { quotation: name },
			callback: (r) => {
				const payload = r && r.message;
				if (!payload || !payload.quotation) {
					if (!o.quiet) close_modal(state);
					notify(__("Không tải được báo giá {0}. Báo giá có thể đã bị xoá.", [name]), "red");
					return;
				}
				if (!o.quiet) close_modal(state);
				apply_loaded_quotation(state, payload, o);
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

	function apply_loaded_quotation(state, payload, opts) {
		const o = opts || {};
		const info = (payload && payload.quote_info) || {};
		const access = logic.quotation_access(payload);
		const name = String((payload && payload.quotation) || info.quotation || "");
		state.meta_cache = {};
		state.quote_defaults_cache = null;
		state.meta = null;
		state.bomConfig = null;
		state.var_meta = null;
		state.meta_loading_key = "";
		state.meta_error = "";
		state.meta_seq = (state.meta_seq || 0) + 1;
		state.detail_controls = {};
		// Đổi báo giá ⇒ bỏ hẳn tên màu/Link cache của lần trước để đọc lại theo
		// dữ liệu hiện tại của máy chủ.
		state.color_names = {};
		state.color_pending = {};
		state.color_choice_labels = {};
		state.link_display = {};
		state.var_groups_cache = {};
		state.line_color_controls = [];
		state.line_uom_controls = [];
		state.rows = ((payload && payload.rows) || []).map(normalize_loaded_row);
		state.active_id = state.rows.length ? state.rows[0].id : "";
		state.bom = state.active_id ? (state.rows[0].al_bom || "") : "";
		state.bomVersion = state.active_id ? (state.rows[0].al_bom_version || "") : "";
		if (info.company) state.company = info.company;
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
		state.quote_date = info.quote_date || "";
		state.valid_till = info.valid_till || "";
		state.valid_till_touched = true;
		state.validity_days = _num(info.validity_days) > 0 ? _num(info.validity_days) : 0;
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
		state.loaded_docstatus = access.docstatus;
		state.loaded_status_label = access.status_label;
		state.loaded_is_submitted = access.is_submitted;
		state.loaded_editable = access.editable;
		state.loaded_can_update = access.can_update;
		state.read_only = !access.editable;
		state.quote_number = name;
		state.quote_display = access.editable
			? __("Nháp — có thể sửa & cập nhật")
			: (access.is_submitted
				? __("Đã submit — chỉ xem, không sửa")
				: __("Đã huỷ — chỉ xem"));
		state.created_quotation = "";
		state.busy = false;
		state.save_mode = "";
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
		apply_read_only_state(state);
		// Làm mới danh mục/cấu hình hiển thị từ máy chủ (mẫu thuế, điều khoản,
		// màu, nhãn…) nhưng ⛔ ghi đè đầu báo giá vừa đọc từ Quotation.
		load_quote_defaults(state, { apply_defaults: false });
		const after_meta = (loaded) => {
			render_all(state);
			// Báo giá đã submit chỉ xem — ⛔ tự tính lại/sửa dữ liệu.
			if (!state.read_only) maybe_auto_recalc_all(state);
			const total = (state.rows || []).length;
			const ready = loaded === undefined ? total : _num(loaded);
			const missing = Math.max(total - ready, 0);
			if (missing > 0) {
				notify(__("Đã tải báo giá {0} nhưng chưa nạp được cấu hình cho {1} sản phẩm nên tham số mặc định và giá có thể chưa đủ. Kiểm tra quyền xem BOM và cấu hình BOM rồi thử lại.", [
					name, missing,
				]), "orange");
			} else if (o.success_message) {
				notify(String(o.success_message), "green");
			} else if (state.read_only) {
				notify(__("Đã tải báo giá {0} (đã submit — chỉ xem, không sửa được). Tạo bản nháp mới nếu cần chỉnh sửa.", [name]), "blue");
			} else {
				notify(__("Đã tải báo giá nháp {0}. Chỉnh sửa rồi bấm «Cập nhật báo giá» để lưu lại chính báo giá này.", [name]), "green");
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
		if (state.read_only) {
			$banner.html(`<div class="al-pc-draft-banner">
				<span>${esc(__("Báo giá {0} đã submit — chỉ xem, không sửa được. Tạo bản nháp mới nếu cần chỉnh sửa.", [name]))}</span>
				<span class="al-pc-banner-actions">
					<button type="button" class="btn btn-xs btn-default" data-action="open-loaded-quotation">${esc(__("Mở báo giá gốc"))}</button>
					<button type="button" class="btn btn-xs btn-primary" data-action="new-draft-from-loaded">${esc(__("Tạo bản nháp mới"))}</button>
				</span>
			</div>`);
			return;
		}
		$banner.html(`<div class="al-pc-draft-banner">
			<span>${esc(__("Đang sửa báo giá nháp {0}. Sửa trực tiếp trên trang rồi bấm «Cập nhật báo giá» để lưu lại chính báo giá này.", [name]))}</span>
			<span class="al-pc-banner-actions">
				<button type="button" class="btn btn-xs btn-default" data-action="open-loaded-quotation">${esc(__("Mở báo giá gốc"))}</button>
				<button type="button" class="btn btn-xs btn-default" data-action="reset-page">${esc(__("Tạo trang mới"))}</button>
			</span>
		</div>`);
	}

	// Tách bản xem báo giá đã submit thành nháp mới trên trang (không đụng phiếu
	// đã submit): mở khoá ô nhập, xoá liên kết báo giá cũ để «Tạo báo giá» tạo
	// phiếu mới.
	function detach_to_new_draft(state) {
		if (!state || !state.read_only) return;
		state.read_only = false;
		state.loaded_quotation = "";
		state.loaded_docstatus = 0;
		state.loaded_status_label = "";
		state.loaded_is_submitted = false;
		state.loaded_editable = true;
		state.loaded_can_update = false;
		state.quote_number = "";
		state.created_quotation = "";
		state.quote_display = __("Nháp mới — chưa lưu");
		state.dirty = true;
		set_control(state.controls.quote_status, state.quote_display);
		$(state.page.main).find('[data-role="draft_banner"]').html(`<div class="al-pc-draft-banner">
			<span>${esc(__("Đã tách thành bản nháp mới. Chỉnh sửa rồi bấm «Tạo báo giá» để lưu thành báo giá mới."))}</span>
			<span class="al-pc-banner-actions">
				<button type="button" class="btn btn-xs btn-default" data-action="reset-page">${esc(__("Tạo trang mới"))}</button>
			</span>
		</div>`);
		apply_read_only_state(state);
		render_all(state);
		notify(__("Đã tách báo giá thành bản nháp mới — bạn có thể sửa và bấm «Tạo báo giá» để lưu báo giá mới."), "blue");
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

	// Chuẩn bị dữ liệu giải thích 1 dòng vật tư từ ĐÚNG kết quả đang hiển thị
	// (⛔ tính lại engine): slug của dòng + result_json + dòng/cha báo giá.
	function line_explain_request(state, row, lineIndex) {
		const r = row || {};
		const result = r.result && typeof r.result === "object"
			? r.result : _parse_vars(r.al_bom_result);
		const lines = (result && Array.isArray(result.lines)) ? result.lines : [];
		const line = lines[Number(lineIndex)];
		if (!line || typeof line !== "object") return null;
		const slug = String(line.slug || "").trim();
		if (!slug) return null;
		const quotation_item = String(r.quotation_item || "").trim();
		const parent = String((state && state.loaded_quotation) || "new-pricing-center");
		const result_json = result && Object.keys(result).length
			? JSON.stringify(result) : String(r.al_bom_result || "");
		return {
			slug: slug,
			quotation_item: quotation_item,
			parent: parent,
			result_json: result_json,
			label: String(line.item_name || line.line_label || line.line_name || line.item_code || __("dòng vật tư")).trim(),
			item_code: String(line.item_code || "").trim(),
		};
	}

	function open_line_explain(state, lineIndex) {
		const row = active_row(state);
		if (!row) return;
		const req = line_explain_request(state, row, lineIndex);
		if (!req) {
			notify(__("Dòng vật tư này chưa có quy luật tra cứu giá để giải thích. Bấm «Tính lại» rồi thử lại."), "blue");
			return;
		}
		if (typeof alumglass !== "undefined" && alumglass
			&& typeof alumglass.explain_bom_line_dialog === "function") {
			alumglass.explain_bom_line_dialog({
				quotation_item: req.quotation_item,
				slug: req.slug,
				result_json: req.result_json,
				parent: req.parent,
				label: req.label,
				item_code: req.item_code,
			});
			return;
		}
		open_line_explain_fallback(req);
	}

	// Đường lùi khi trang chưa nạp lõi dialog giải thích dùng chung: cùng API,
	// cùng cách hiển thị bước tra mã / tra giá / cảnh báo thiếu giá.
	function open_line_explain_fallback(req) {
		if (typeof frappe === "undefined" || !frappe.ui || typeof frappe.ui.Dialog !== "function") {
			notify(__("Chưa mở được giải thích quy luật tra cứu giá. Tải lại trang rồi thử lại."), "orange");
			return;
		}
		const is_new = !req.quotation_item || req.quotation_item.indexOf("new-") === 0;
		const args = { quotation_item_name: req.quotation_item, slug: req.slug };
		if (req.result_json) args.result_json = req.result_json;
		if (is_new) args.parent = req.parent;
		const dlg = new frappe.ui.Dialog({
			title: __("Vì sao ra số này? — {0}", [req.label || req.item_code || __("dòng vật tư")]),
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
		const showLoading = () => setArea(`<div style="padding:24px 12px;text-align:center;color:#64748b;">${esc(__("Đang lấy căn cứ…"))}</div>`);
		const showResult = (msg) => {
			const steps = Array.isArray(msg.steps) ? msg.steps : [];
			const missing = Array.isArray(msg.missing) ? msg.missing : [];
			const missingSet = {};
			missing.forEach((m) => {
				if (m && typeof m === "object") {
					if (m.step !== undefined && m.step !== null) missingSet[String(m.step)] = true;
					if (m.key !== undefined && m.key !== null) missingSet[String(m.key)] = true;
				} else if (m !== undefined && m !== null) {
					missingSet[String(m)] = true;
				}
			});
			let html = `<div style="max-height:60vh;overflow:auto;padding:2px 2px 0;">`;
			if (msg.warn_zero_price) {
				html += `<p style="margin:0 0 12px;padding:10px 12px;background:#fef2f2;border:1px solid #fca5a5;border-left:4px solid #b45309;border-radius:4px;color:#991b1b;font-weight:600;font-size:13px;">⚠ ${esc(__("Dòng này đang thiếu giá — đừng chốt báo giá."))}</p>`;
			}
			if (msg.hint) {
				html += `<p style="margin:0 0 12px;padding:8px 10px;background:#fffbeb;border:1px solid #fde68a;border-radius:4px;color:#92400e;font-size:12px;">${esc(msg.hint)}</p>`;
			}
			if (!steps.length) {
				html += `<p class="text-muted" style="font-size:13px;">${esc(__("Chưa có dữ liệu căn cứ cho dòng này."))}</p>`;
			} else {
				html += `<ol style="list-style:none;margin:0;padding:0;">`;
				steps.forEach((s, i) => {
					const num = (s && s.step !== undefined && s.step !== null) ? s.step : (i + 1);
					const miss = !!(s && ((s.step !== undefined && s.step !== null && missingSet[String(s.step)])
						|| (s.key !== undefined && s.key !== null && missingSet[String(s.key)])));
					const isWarn = !!(s && s.severity === "warning");
					const title = esc((s && s.title) || "");
					const detail = s && s.detail ? esc(s.detail) : "";
					const detailHtml = miss
						? `<div style="color:#94a3b8;font-size:12px;margin-top:2px;">${detail || esc(__("Chưa lưu dữ liệu cho bước này"))}</div>`
						: (detail
							? `<div style="color:${isWarn ? "#b45309" : "#475569"};font-size:12px;margin-top:2px;white-space:pre-wrap;word-break:break-word;${isWarn ? "background:#fffbeb;border:1px solid #fde68a;border-radius:4px;padding:4px 6px;" : ""}">${isWarn ? "⚠ " : ""}${detail}</div>`
							: "");
					html += `<li style="margin-bottom:12px;padding-left:4px;">
						<div style="font-weight:600;color:${isWarn ? "#b45309" : "#1e293b"};font-size:13px;">${esc(num)}. ${title}</div>
						${detailHtml}
					</li>`;
				});
				html += `</ol>`;
			}
			html += `<div style="margin-top:14px;padding:10px 12px;background:#f8fafc;border-top:1px solid #e2e8f0;display:flex;gap:16px;flex-wrap:wrap;justify-content:space-between;">
				<span style="font-size:13px;"><strong>${esc(__("Mã vật tư"))}:</strong> ${esc(msg.item_code || msg.label || req.item_code || "—")}</span>
				<span style="font-size:13px;"><strong>${esc(__("Thành tiền"))}:</strong> <strong style="color:#b45309;">${esc(logic.format_money(msg.line_total || 0))}</strong></span>
			</div></div>`;
			setArea(html);
		};
		const load = () => {
			frappe.call({
				method: "alumglass.api.explain_bom_line",
				args: args,
				callback: (r) => {
					const msg = r && r.message;
					if (msg && msg.success) showResult(msg);
					else {
						setArea(`<div style="padding:16px 12px;text-align:center;"><p class="text-muted" style="margin:0;font-size:13px;">${esc((msg && (msg.detail || msg.message)) || __("Dòng này chưa có dữ liệu căn cứ để giải thích."))}</p></div>`);
					}
				},
				error: (err) => {
					const status = err && (err.http_status_code || err.status);
					if ((err && err.exc_type === "PermissionError") || status === 403 || status === 401) {
						setArea(`<div style="padding:16px 12px;text-align:center;"><p style="color:#b45309;font-size:13px;margin:0;">${esc(__("Bạn không có quyền xem dòng này của báo giá. Liên hệ quản trị viên."))}</p></div>`);
						return;
					}
					setArea(`<div style="padding:16px 12px;text-align:center;">
						<p style="color:#b45309;font-size:13px;margin-bottom:12px;">${esc(__("Chưa lấy được căn cứ cho dòng này. Thử lại sau."))}</p>
						<button type="button" class="btn btn-sm btn-default al-pc-explain-retry">${esc(__("Thử lại"))}</button>
					</div>`);
					$area().find(".al-pc-explain-retry").on("click", function () { showLoading(); load(); });
				},
			});
		};
		dlg.show();
		showLoading();
		load();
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
					const shown = serverDisplay || logic.enum_display_label(text, state);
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
		if (!ensure_editable(state)) return;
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
		if (!ensure_editable(state)) { close_modal(state); return; }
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
		if (!ensure_editable(state)) return;
		const row = rowId ? row_by_id(state, rowId) : active_row(state);
		if (!row) {
			open_catalog(state);
			return;
		}
		if (!alumglass.quotation || typeof alumglass.quotation.ItemParamDialog !== "function") {
			notify(__("Chưa nạp được hộp thoại tham số. Tải lại trang rồi thử lại."), "red");
			return;
		}
		const cachedMeta = state.meta_cache && state.meta_cache[meta_key_for(row)];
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
			uom: _product_uom(row.uom,
				(cachedMeta && cachedMeta.config && cachedMeta.config.uom) || ""),
		};
		const closeParamDialog = () => {
			state.param_dialog_open = false;
			if (!state.read_only) maybe_auto_recalc_all(state);
		};
		state.param_dialog_open = true;
		const dlg = new alumglass.quotation.ItemParamDialog(null, child, {
			standalone: true,
			parentName: "new-pricing-center",
			onApply: (payload) => {
				state.param_dialog_open = false;
				apply_dialog_payload(state, payload, row.id);
			},
		});
		dlg.show();
		// Hộp thoại đóng bằng nút X/ESC/Áp dụng ⇒ nhả cờ cho tự tính nền chạy
		// lại và tự tính các dòng còn thiếu (không bỏ sót sau khi đóng).
		try {
			if (dlg.dialog && dlg.dialog.$wrapper) {
				dlg.dialog.$wrapper.one("hidden.bs.modal", closeParamDialog);
			}
		} catch (e) { closeParamDialogFallback(state); }
	}

	function closeParamDialogFallback(state) {
		if (state && state.param_dialog_open) {
			state.param_dialog_open = false;
			if (!state.read_only) maybe_auto_recalc_all(state);
		}
	}

	function apply_dialog_payload(state, payload, rowId) {
		if (!ensure_editable(state)) return;
		const p = payload || {};
		const existing = row_by_id(state, rowId);
		if (!existing) return;
		const bomChanged = !!p.al_bom && p.al_bom !== existing.al_bom;
		const oldProductName = existing.product_name || "";
		const same_bom = !bomChanged;
		const opts = {
			id: existing.id,
			meta: state,
			// Người dùng vừa bấm «Áp dụng vào dòng đang tính» trong hộp thoại
			// ⇒ được phép hiện cảnh báo kết quả của lần tính này.
			calc_attempted: true,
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
		// Giữ các ô sửa tay ở tab Chi tiết vật tư khi áp dụng lại tham số mới
		// cùng BOM; đổi BOM thì bỏ (slug dòng của BOM mới khác).
		next.line_edits = !bomChanged ? logic.line_edits_from_row(existing) : {};
		const has_line_edits = Object.keys(next.line_edits).length > 0;
		// Còn sửa tay dòng vật tư ⇒ kết quả hộp thoại chưa áp `line_edits` lên
		// buckets/mẫu tính giá/giá nên ⛔ nhận làm kết quả cuối: đánh dấu cần
		// tính lại (chặn lưu báo giá) và để máy chủ trả kết quả cuối.
		if (has_line_edits && next.result) {
			next.stale = true;
		}
		if (!next.item_image) {
			// Giữ trạng thái «đã xoá ảnh» khi áp dụng lại cùng sản phẩm; đổi BOM/
			// sản phẩm thì bỏ cờ để nhận ảnh theo sản phẩm mới.
			next.image_cleared = bomChanged ? false : !!existing.image_cleared;
		} else {
			next.image_cleared = false;
		}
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
			if (has_line_edits) {
				notify(__("Đang tính lại theo số lượng đã sửa…"), "blue");
			} else {
				notify(__("Đã cập nhật sản phẩm với tham số và giá mới."), "green");
			}
			// Hộp thoại dùng chung tính với bối cảnh mặc định của máy chủ; tính
			// lại nền theo Bảng giá/Loại tiền đang chọn + `line_edits` để giá
			// dòng và mọi tab khớp kết quả cuối của máy chủ.
			recalc_row(state, next.id, { quiet: true, background: true });
		} else if (has_line_edits && next.result) {
			// Cần kiểm tra nhưng còn sửa tay dòng vật tư ⇒ vẫn tính lại nền để
			// máy chủ áp đúng `line_edits` và trả kết quả cuối.
			notify(__("Đang tính lại theo số lượng đã sửa…"), "blue");
			recalc_row(state, next.id, { quiet: true, background: true });
		} else {
			notify(__("Đã cập nhật sản phẩm nhưng cần kiểm tra: {0}", [
				next.note || __("xem ghi chú của sản phẩm"),
			]), "orange");
			// Còn sửa tay dòng vật tư (chưa có kết quả) ⇒ vẫn tính lại nền.
			if (has_line_edits) {
				recalc_row(state, next.id, { quiet: true, background: true });
			}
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

	// ĐVT sản phẩm khai trên cấu hình/BOM của dòng (dùng chung cho preview và
	// chữ ký tính giá để hai bên luôn tính cùng một ĐVT).
	function row_bom_uom(state, row) {
		const s = state || {};
		const r = row || {};
		const cached = s.meta_cache && s.meta_cache[meta_key_for(r)];
		const active = active_row(s);
		const use_active = active && active.id === r.id;
		const meta = cached ? (cached.meta || {}) : (use_active ? (s.meta || {}) : {});
		const config = cached ? (cached.config || {}) : (use_active ? (s.bomConfig || {}) : {});
		return String(config.uom || meta.uom || "").trim();
	}

	function preview_params_for(state, row) {
		const vars = row_vars(row);
		const cached = state.meta_cache && state.meta_cache[meta_key_for(row)];
		const active = active_row(state);
		const use_active = active && active.id === row.id;
		const meta = cached ? (cached.meta || {}) : (use_active ? (state.meta || {}) : {});
		const config = cached ? (cached.config || {}) : (use_active ? (state.bomConfig || {}) : {});
		const line_edits = logic.line_edits_from_row(row);
		return {
			vars: vars,
			params_text: logic.params_text_from_vars(vars, Array.isArray(meta.variables) ? meta.variables : [], state.color_names || {}, state),
			line_edits: JSON.stringify(line_edits),
			params: {
				al_bom: row.al_bom || "",
				al_bom_version: row.al_bom_version || config.current_version || "",
				al_bom_vars: JSON.stringify(vars),
				line_edits: JSON.stringify(line_edits),
				item_code: row.item_code || row.product_code || config.item_code || meta.item_code || "",
				item_name: row.product_name || config.item_name || meta.item_name || "",
				parent: "new-pricing-center",
				parenttype: "Quotation",
				qty: _num(row.qty) > 0 ? _num(row.qty) : 1,
				uom: _product_uom(row.uom, row_bom_uom(state, row)),
			},
		};
	}

	// Dòng sau khi nhận kết quả preview — giữ đúng hành vi cũ (điền Mã SP/
	// phiên bản còn trống) + tùy chọn ẩn cảnh báo khi tự tính nền.
	function row_with_preview_result(current, built, result, suppress) {
		// Máy chủ đã áp `line_edits` (SL/sửa tay) lên dòng TRƯỚC khi cộng buckets
		// và tính mẫu chi phí ⇒ dùng đúng kết quả máy chủ trả, ⛔ cộng lại SL/
		// buckets ở client (tránh áp qty 2 lần làm lệch số giữa các tab).
		const updated = logic.row_with_result(current, result, {
			vars: built.vars,
			params_text: built.params_text,
			suppress_warnings: !!suppress,
		});
		updated.item_code = updated.item_code || built.params.item_code;
		updated.product_code = updated.product_code || updated.item_code;
		updated.al_bom_version = updated.al_bom_version || built.params.al_bom_version;
		updated.line_edits = logic.line_edits_from_row(current);
		return updated;
	}

	function recalc_row(state, rowId, opts) {
		const o = opts || {};
		if (state && state.read_only) return;
		const row = row_by_id(state, rowId) || (o.row || null);
		if (!row) return;
		if (!o.background && state.active_busy) return;
		// Gọi trực tiếp (không phải tự tính nền) ⇒ người dùng đã bấm tính.
		if (!o.background && !o.quiet) row.calc_attempted = true;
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
		const sigOpts = {
			price_list: state.price_list || "",
			currency: state.currency || "",
			bom_uom: row_bom_uom(state, row),
		};
		const request_sig = logic.calc_signature(Object.assign({}, row, {
			al_bom: built.params.al_bom || "",
			al_bom_version: built.params.al_bom_version || "",
			vars: built.vars,
			al_bom_vars: JSON.stringify(built.vars),
			qty: _num(built.params.qty) > 0 ? _num(built.params.qty) : 1,
			uom: built.params.uom || "",
		}), sigOpts);
		const sig_of = (r) => logic.calc_signature(r, Object.assign({}, sigOpts, {
			bom_uom: row_bom_uom(state, r),
		}));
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
				// Tự tính nền khi người dùng chưa bấm tính ⇒ thiếu biến/kính thì
				// giữ trung tính «Chưa tính giá», ⛔ hiện cảnh báo sớm.
				const suppress = (!!o.background || !!o.quiet) && !logic.row_calc_attempted(current);
				const updated = row_with_preview_result(current, built, result, suppress);
				updated._auto_calc_key = sig_of(updated);
				replace_row_object(state, updated);
				touch(state);
				render_header(state);
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				if ((state.rows || []).length) render_detail_header(state);
				if ((active_row(state) || {}).id === updated.id) render_detail_tabs(state);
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
				const attempted = logic.row_calc_attempted(current);
				const msg = logic.server_error_message(err,
					__("Không tính lại được giá — kiểm tra mạng rồi thử lại."));
				const updated = logic.row_with_result(current, null, {
					error: msg,
					suppress_warnings: (!!o.background || !!o.quiet) && !attempted,
				});
				updated._auto_calc_key = sig_of(updated);
				replace_row_object(state, updated);
				touch(state);
				render_header(state);
				render_tiles(state);
				render_summary(state);
				render_totals_bar(state);
				if ((state.rows || []).length) render_detail_header(state);
				if ((active_row(state) || {}).id === updated.id) render_detail_tabs(state);
				// Lỗi tự tính nền ⇒ giữ trung tính, ⛔ nổi toast cam làm rối thao
				// tác thêm nhiều sản phẩm; bấm «Tính lại» thủ công mới báo.
				if (!o.quiet) notify(msg || __("Không tính lại được giá."), "orange");
			},
		});
	}

	function recalc_active_row(state) {
		if (!ensure_editable(state)) return;
		const row = active_row(state);
		if (!row) return;
		row.calc_attempted = true;
		recalc_row(state, row.id, {});
	}

	function maybe_auto_recalc_row(state, row) {
		if (state && (state.read_only || state.param_dialog_open)) return;
		if (!row || row.calc_status === "priced" || row.stale) return;
		if (!row.al_bom || state.active_busy || state.recalc_busy) return;
		const key = meta_key_for(row);
		const cached = state.meta_cache && state.meta_cache[key];
		if (!cached) return;
		const meta = cached.meta || {};
		const vars = row_vars(row);
		if (!logic.vars_ready(Array.isArray(meta.variables) ? meta.variables : [], vars)) return;
		const sigOpts = {
			price_list: state.price_list || "",
			currency: state.currency || "",
			bom_uom: row_bom_uom(state, row),
		};
		const sig = logic.calc_signature(row, sigOpts);
		if (row._auto_calc_key === sig) return;
		row._auto_calc_key = sig;
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		recalc_row(state, row.id, { quiet: true, background: true });
	}

	// Tự tính nền cho các dòng cần tính: gộp nhiều dòng vào 1 request batch;
	// mỗi dòng chỉ tự tính 1 lần cho 1 chữ ký tham số, bỏ qua khi đang mở hộp
	// thoại/chỉ xem/kết quả còn hợp lệ; kết quả về muộn bị bỏ nếu tham số đổi.
	function maybe_auto_recalc_all(state) {
		if (!state || state.read_only || state.param_dialog_open) return;
		if (state.active_busy || state.recalc_busy) return;
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		const sigOptsFor = (r) => ({
			price_list: state.price_list || "",
			currency: state.currency || "",
			bom_uom: row_bom_uom(state, r),
		});
		const candidates = [];
		(state.rows || []).forEach((row) => {
			if (!row || !row.al_bom || row.calc_status === "priced" || row.stale) return;
			const cached = state.meta_cache && state.meta_cache[meta_key_for(row)];
			if (!cached) return;
			const meta = cached.meta || {};
			const vars = row_vars(row);
			if (!logic.vars_ready(Array.isArray(meta.variables) ? meta.variables : [], vars)) return;
			const built = preview_params_for(state, row);
			if (!built.params.item_code) return;
			if (!row.al_bom_version && built.params.al_bom_version) {
				row.al_bom_version = built.params.al_bom_version;
			}
			const sig = logic.calc_signature(Object.assign({}, row, {
				al_bom: built.params.al_bom || "",
				al_bom_version: built.params.al_bom_version || "",
				vars: built.vars,
				al_bom_vars: JSON.stringify(built.vars),
				qty: _num(built.params.qty) > 0 ? _num(built.params.qty) : 1,
				uom: built.params.uom || "",
			}), sigOptsFor(row));
			if (row._auto_calc_key === sig) return;
			row._auto_calc_key = sig;
			candidates.push({ id: row.id, sig: sig, built: built });
		});
		if (!candidates.length) return;
		if (candidates.length === 1) {
			recalc_row(state, candidates[0].id, { quiet: true, background: true });
			return;
		}
		const requestRows = candidates.map((c) => ({
			key: String(c.id),
			params: c.built.params,
			line_edits: c.built.line_edits || "{}",
		}));
		frappe.call({
			method: "alumglass.api.pricing_center.preview_bom_pricing_batch",
			args: {
				rows: JSON.stringify(requestRows),
				price_list: state.price_list || "",
				currency: state.currency || "",
			},
			callback: (r) => {
				const res = (r && r.message) || {};
				if (!Array.isArray(res.results)) {
					// Máy chủ cũ chưa có endpoint batch ⇒ rơi về tính lẻ từng dòng.
					candidates.forEach((c) => {
						const cur = row_by_id(state, c.id);
						if (!cur) return;
						if (logic.calc_signature(cur, sigOptsFor(cur)) !== c.sig) return;
						recalc_row(state, c.id, { quiet: true, background: true });
					});
					return;
				}
				apply_auto_batch_outcomes(state, candidates, res.results, sigOptsFor, "");
			},
			error: (err) => {
				// Lỗi mạng/hệ thống lúc tự tính nền ⇒ trạng thái trung tính, ⛔ toast.
				const msg = logic.server_error_message(err,
					__("Không tính lại được giá — kiểm tra mạng rồi thử lại."));
				apply_auto_batch_outcomes(state, candidates, [], sigOptsFor, msg);
			},
		});
	}

	function apply_auto_batch_outcomes(state, candidates, results, sigOptsFor, fallbackError) {
		const byId = {};
		(Array.isArray(results) ? results : []).forEach((item) => {
			if (item && item.key !== undefined && item.key !== null) {
				byId[String(item.key)] = item;
			}
		});
		let changed = false;
		let activeChanged = false;
		candidates.forEach((c) => {
			const current = row_by_id(state, c.id);
			if (!current) return;
			// Người dùng đã đổi tham số/số lượng trong lúc tính ⇒ bỏ kết quả cũ.
			if (logic.calc_signature(current, sigOptsFor(current)) !== c.sig) return;
			const attempted = logic.row_calc_attempted(current);
			const suppress = !attempted;
			const item = byId[String(c.id)];
			let updated = null;
			if (item && !item.error && item.result !== undefined && item.result !== null) {
				updated = row_with_preview_result(current, c.built, item.result, suppress);
			} else {
				const msg = (item && item.error) || fallbackError
					|| __("Không tính lại được giá — kiểm tra mạng rồi thử lại.");
				updated = logic.row_with_result(current, null, {
					error: msg,
					suppress_warnings: suppress,
				});
			}
			updated._auto_calc_key = logic.calc_signature(updated, sigOptsFor(updated));
			replace_row_object(state, updated);
			changed = true;
			if (state.active_id === updated.id) activeChanged = true;
		});
		if (!changed) return;
		touch(state);
		render_header(state);
		render_tiles(state);
		render_summary(state);
		render_totals_bar(state);
		if ((state.rows || []).length) render_detail_header(state);
		if (activeChanged) render_detail_tabs(state);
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
		if (!ensure_editable(state)) return;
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
		// Người dùng đã bấm «Tính lại tất cả» ⇒ bật cảnh báo cho mọi dòng.
		rows.forEach((r) => { if (r) r.calc_attempted = true; });
		state.recalc_busy = true;
		state.recalc_total = ids.length;
		state.recalc_done = 0;
		touch(state);
		update_recalc_all_ui(state);
		render_header(state);
		let priced = 0;
		let failed = 0;
		let completed = 0;
		const meta_loaded_once = {};
		const sigOptsFor = (r) => ({
			price_list: state.price_list || "",
			currency: state.currency || "",
			bom_uom: row_bom_uom(state, r),
		});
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
		const advance_progress = () => {
			completed += 1;
			state.recalc_done = completed;
			update_recalc_all_ui(state);
		};
		const apply_job_outcome = (job, result, error) => {
			const current = row_by_id(state, job.id) || job.row;
			current.calc_attempted = true;
			let updated;
			if (error) {
				updated = logic.row_with_result(current, null, { error: error });
			} else {
				updated = row_with_preview_result(current, job.built, result, false);
			}
			updated._auto_calc_key = logic.calc_signature(updated, sigOptsFor(updated));
			replace_row_object(state, updated);
			if (updated.calc_status === "priced") priced += 1; else failed += 1;
			advance_progress();
		};
		const run_single_jobs = (jobs, pos, done) => {
			if (pos >= jobs.length) { done(); return; }
			const job = jobs[pos];
			frappe.call({
				method: "alumglass.api.pricing_center.preview_bom_pricing",
				args: {
					params: JSON.stringify(job.built.params),
					price_list: state.price_list || "",
					currency: state.currency || "",
				},
				callback: (r) => {
					apply_job_outcome(job, r && r.message, "");
					run_single_jobs(jobs, pos + 1, done);
				},
				error: (err) => {
					apply_job_outcome(job, null, logic.server_error_message(err,
						__("Không tính lại được giá — kiểm tra mạng rồi thử lại.")));
					run_single_jobs(jobs, pos + 1, done);
				},
			});
		};
		const run_jobs = (jobs) => {
			if (!jobs.length) { finish(); return; }
			if (jobs.length === 1) {
				run_single_jobs(jobs, 0, finish);
				return;
			}
			const requestRows = jobs.map((job) => ({
				key: String(job.id),
				params: job.built.params,
				line_edits: job.built.line_edits || "{}",
			}));
			frappe.call({
				method: "alumglass.api.pricing_center.preview_bom_pricing_batch",
				args: {
					rows: JSON.stringify(requestRows),
					price_list: state.price_list || "",
					currency: state.currency || "",
				},
				callback: (r) => {
					const res = (r && r.message) || {};
					if (!Array.isArray(res.results)) {
						// Máy chủ cũ chưa có endpoint batch ⇒ rơi về tính lẻ.
						run_single_jobs(jobs, 0, finish);
						return;
					}
					const byId = {};
					res.results.forEach((item) => {
						if (item && item.key !== undefined && item.key !== null) {
							byId[String(item.key)] = item;
						}
					});
					jobs.forEach((job) => {
						const item = byId[String(job.id)];
						apply_job_outcome(
							job,
							item ? item.result : null,
							item ? (item.error || "") : __("Không có kết quả tính giá cho sản phẩm này."),
						);
					});
					finish();
				},
				error: (err) => {
					const msg = logic.server_error_message(err,
						__("Không tính lại được giá — kiểm tra mạng rồi thử lại."));
					jobs.forEach((job) => apply_job_outcome(job, null, msg));
					finish();
				},
			});
		};
		const prepare_jobs = () => {
			const jobs = [];
			let index = 0;
			const step = () => {
				if (index >= ids.length) { run_jobs(jobs); return; }
				const id = ids[index++];
				const row = row_by_id(state, id);
				if (!row) { advance_progress(); step(); return; }
				if (!row.al_bom) {
					row.calc_attempted = true;
					const updated = logic.row_with_result(row, null, {
						error: __("Sản phẩm chưa chọn BOM — chọn BOM rồi bấm «Tính lại»."),
					});
					replace_row_object(state, updated);
					failed += 1;
					advance_progress();
					step();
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
							step();
						});
						return;
					}
					row.calc_attempted = true;
					const updated = logic.row_with_result(row, null, {
						error: __("Chưa nạp được cấu hình BOM nên chưa tính được giá. Kiểm tra quyền xem BOM rồi bấm «Tính lại»."),
					});
					replace_row_object(state, updated);
					failed += 1;
					advance_progress();
					step();
					return;
				}
				const built = preview_params_for(state, row);
				if (!built.params.item_code) {
					row.calc_attempted = true;
					const updated = logic.row_with_result(row, null, {
						error: __("BOM chưa gắn sản phẩm đại diện nên chưa tính được giá."),
					});
					replace_row_object(state, updated);
					failed += 1;
					advance_progress();
					step();
					return;
				}
				if (!row.al_bom_version && built.params.al_bom_version) {
					row.al_bom_version = built.params.al_bom_version;
				}
				jobs.push({ id: id, row: row, built: built });
				step();
			};
			step();
		};
		// Nạp meta cho mọi dòng còn thiếu trong 1 request batch trước khi tính.
		const need_meta = logic.rows_needing_meta(rows, state.meta_cache || {});
		if (need_meta.length) {
			state.recalc_loading = true;
			update_recalc_all_ui(state);
			preload_rows_meta(state, rows, () => {
				state.recalc_loading = false;
				// Nạp meta có thể điền mặc định và tắt cờ thử tính (qua
				// apply_row_var_defaults) ⇒ bật lại vì người dùng vừa bấm
				// «Tính lại tất cả».
				(state.rows || []).forEach((r) => { if (r) r.calc_attempted = true; });
				update_recalc_all_ui(state);
				prepare_jobs();
			});
		} else {
			prepare_jobs();
		}
	}

	function on_line_edit(state, field, lineIndex, value) {
		if (state && state.read_only) return;
		const row = active_row(state);
		if (!row) return;
		const editable = ["qty", "color", "supplier_location", "install_position", "cut_angle", "note", "uom"];
		if (editable.indexOf(field) < 0) return;
		// Ô SL trống/≤ 0 ⇒ chặn, báo rõ và giữ nguyên số lượng cũ (vẽ lại ô)
		// thay vì âm thầm ghi 0 rồi tính lại theo 0.
		if (field === "qty" && !(_num(value) > 0)) {
			notify(__("Số lượng phải lớn hơn 0 — giữ nguyên số lượng cũ của dòng."), "orange");
			render_detail_tabs(state);
			return;
		}
		const oldResult = row.result && typeof row.result === "object"
			? row.result : _parse_vars(row.al_bom_result);
		const oldLine = Array.isArray(oldResult.lines) ? oldResult.lines[Number(lineIndex)] : null;
		if (!oldLine || typeof oldLine !== "object") return;
		// Ghi lại sửa tay để tính lại (khi đổi tham số/SL/màu) không xoá mất.
		const edits = logic.record_line_edit(logic.line_edits_from_row(row), oldLine, lineIndex, field, value);
		const with_edits = Object.assign({}, row, { line_edits: edits });
		const updated = logic.apply_line_edit(with_edits, lineIndex, field, value);
		replace_row_object(state, updated);
		touch(state);
		if (logic.line_edit_needs_recalc(field)) {
			// Sửa SL ⇒ kích hoạt tính lại máy chủ với `line_edits` (tự tính nền
			// khi đã đủ tham số) để buckets/cost_template/giá đồng bộ mọi tab.
			// Chữ ký cũ bị xoá để lần tự tính nhận đúng thay đổi này.
			updated._auto_calc_key = "";
			mark_row_stale(state, updated);
			return;
		}
		// Màu sắc / nơi cấp / vị trí lắp đặt / góc cắt / ghi chú: chỉ cập nhật
		// dữ liệu dòng rồi vẽ lại mọi nơi hiển thị — ⛔ gọi tính lại máy chủ,
		// ⛔ nạp lại meta, ⛔ đánh dấu cần tính lại (màu vẫn lưu ở line_edits để
		// lần tính lại sau giữ đúng).
		// Chỉ vẽ lại bảng chi tiết vật tư + đầu khối/thẻ/tổng hợp — ⛔ dựng lại
		// toàn bộ form tham số (giữ tiêu điểm và vị trí cuộn khi sửa từng ô).
		render_detail_tabs(state);
		render_detail_header(state);
		render_tiles(state);
		render_summary(state);
		render_totals_bar(state);
		render_header(state);
	}

	function delete_row(state, rowId) {
		if (!ensure_editable(state)) return;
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
		if (!row || logic.row_display_status(row) !== "priced") {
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
		if (!ensure_editable(state)) return;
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
		row.params_text = logic.params_text_from_vars(vars, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
		mark_row_stale(state, row);
		notify(__("Đã khôi phục mặc định biến hệ thống — bấm «Tính lại» để cập nhật giá."), "blue");
	}

	function change_row_image(state, rowId) {
		if (!ensure_editable(state)) return;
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
				row.image_cleared = false;
				touch(state);
				render_tiles(state);
				render_detail_header(state);
				render_summary(state);
				notify(__("Đã cập nhật ảnh sản phẩm."), "green");
			},
		});
	}

	function clear_row_image(state, rowId) {
		if (!ensure_editable(state)) return;
		const row = row_by_id(state, rowId);
		if (!row) return;
		row.item_image = "";
		// Cờ xoá ảnh để máy chủ lưu đúng ảnh trống, ⛔ tự điền lại ảnh Item.
		row.image_cleared = true;
		touch(state);
		render_tiles(state);
		render_detail_header(state);
		render_summary(state);
		notify(__("Đã xoá ảnh sản phẩm."), "blue");
	}

	function add_extra_var(state) {
		if (!ensure_editable(state)) return;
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
			row.params_text = logic.params_text_from_vars(vv, (state.meta && state.meta.variables) || [], state.color_names || {}, state);
			render_extra_vars(state, row, vv);
			mark_row_stale(state, row);
			notify(__("Đã thêm biến mở rộng «{0}».", [name]), "blue");
		}, __("Thêm biến mở rộng"), __("Thêm"));
	}

	// ── Lưu / khôi phục nháp trang ────────────────────────────────────
	function save_draft(state, show_message) {
		if (!ensure_editable(state)) return;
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
		// Sửa tay dòng vật tư: máy chủ lưu ở `al_line_edits` (chuỗi JSON) và có
		// thể trả kèm dict `line_edits`; nạp lại báo giá/nháp phải đọc đủ cả hai
		// nguồn để nhãn «SL sửa tay» và lần tính sau gửi đúng `line_edits`.
		const line_edits = logic.line_edits_from_row(r);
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
			uom: _product_uom(r.uom),
			item_image: String(r.item_image || r.image || ""),
			image_cleared: !!r.image_cleared,
			calc_status: r.calc_status || (result ? "priced" : "unpriced"),
			// Nạp lại báo giá/nháp mới ⇒ chưa bấm tính trong phiên này; không
			// mang ghi chú/lỗi tính giá cũ ra màn hình trước khi bấm tính.
			calc_attempted: false,
			note: "",
			stale: !!r.stale,
			sizes: Array.isArray(r.sizes) ? r.sizes : [],
			vars: vars,
			al_bom_vars: JSON.stringify(vars),
			al_bom_result: result_json,
			result: result,
			line_edits: line_edits,
			al_line_edits: JSON.stringify(line_edits),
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
		state.quote_defaults_cache = null;
		state.var_groups_cache = {};
		state.meta_loading_key = "";
		state.meta_error = "";
		state.meta_seq = 0;
		state.collapsed_blocks = {};
		state.color_names = {};
		state.color_pending = {};
		state.color_choice_labels = {};
		state.line_color_controls = [];
		state.line_uom_controls = [];
		state.var_groups_cache = {};
		state.param_dialog_open = false;
		state.recalc_busy = false;
		state.recalc_loading = false;
		state.recalc_total = 0;
		state.recalc_done = 0;
		state.created_quotation = "";
		state.quote_number = "";
		state.loaded_quotation = "";
		state.loaded_banner = "";
		state.loaded_docstatus = 0;
		state.loaded_status_label = "";
		state.loaded_is_submitted = false;
		state.loaded_editable = true;
		state.loaded_can_update = false;
		state.read_only = false;
		state.save_mode = "";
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
		state.cost_roles = {};
		state.bucket_labels = {};
		state.bucket_meta = [];
		state.enum_labels = {};
		state.supplier_locations = [];
		state.cut_angle_options = [];
		state.technical_param_keys = [];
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
		if (logic.quotation_read_only(state)) {
			notify(__("Báo giá đã submit — chỉ xem, không sửa được. Tạo bản nháp mới nếu cần chỉnh sửa."), "orange");
			return;
		}
		if (state.busy) return;
		if (state.created_quotation) {
			notify(__("Báo giá {0} đã được tạo. Mở phiếu đó để xem hoặc bấm «Làm mới» nếu muốn tạo báo giá khác.", [
				state.created_quotation,
			]), "blue");
			return;
		}
		sync_quote_state_from_controls(state);
		const request = logic.save_quotation_request(state);
		if (!request) {
			notify(__("Báo giá đã submit — chỉ xem, không sửa được. Tạo bản nháp mới nếu cần chỉnh sửa."), "orange");
			return;
		}
		const updating = !!request.updating;
		const actionTitle = updating ? __("Chưa cập nhật được báo giá") : __("Chưa tạo được báo giá");
		const error = logic.validate_before_create(state);
		if (error) {
			if (frappe.msgprint) {
				frappe.msgprint({ title: actionTitle, message: esc(error), indicator: "orange" });
			} else {
				notify(error, "orange");
			}
			return;
		}
		state.busy = true;
		state.save_mode = updating ? "update" : "create";
		render_summary(state);
		const $btns = $(state.page.main).find('[data-action="create-quote"]');
		$btns.prop("disabled", true);
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") {
			state.busy = false;
			state.save_mode = "";
			$btns.prop("disabled", false);
			render_summary(state);
			notify(__("Chưa kết nối được máy chủ. Tải lại trang rồi thử lại."), "red");
			return;
		}
		frappe.call({
			method: request.method,
			args: request.args,
			callback: (r) => {
				state.busy = false;
				state.save_mode = "";
				$btns.prop("disabled", false);
				const name = r && r.message && r.message.quotation;
				if (!name) {
					render_summary(state);
					notify(updating
						? __("Chưa cập nhật được báo giá. Kiểm tra lại thông tin rồi thử lại.")
						: __("Chưa tạo được báo giá. Kiểm tra lại thông tin rồi thử lại."), "red");
					return;
				}
				try { localStorage.removeItem(ns.DRAFT_KEY); } catch (e) { /* bỏ qua */ }
				state.dirty = false;
				hide_draft_banner(state);
				if (updating) {
					// Cập nhật đúng phiếu nháp đang tải → tải lại dữ liệu máy chủ đã
					// chuẩn hoá (tổng tiền/thuế) và giữ nguyên khả năng sửa tiếp.
					state.created_quotation = "";
					state.loaded_quotation = name;
					state.quote_number = name;
					notify(__("Đã cập nhật báo giá nháp {0}.", [name]), "green");
					load_quotation(state, name, {
						quiet: true,
						success_message: __("Đã cập nhật báo giá nháp {0} và tải lại dữ liệu mới nhất.", [name]),
					});
					return;
				}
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
				state.save_mode = "";
				$btns.prop("disabled", false);
				render_summary(state);
				const message = logic.server_error_message(err,
					updating
						? __("Chưa cập nhật được báo giá. Kiểm tra lại kết nối rồi thử lại.")
						: __("Chưa tạo được báo giá. Kiểm tra lại kết nối rồi thử lại."));
				if (frappe.msgprint) {
					frappe.msgprint({ title: actionTitle, message: esc(message), indicator: "red" });
				} else {
					notify(message, "red");
				}
			},
		});
	}

	// ── Nút thu gọn dùng chung ───────────────────────────────────────
	// Quy ước chung cho MỌI khối/nhóm thu gọn trong Pricing Center (và áp
	// đồng nhất cho hộp thoại Quotation): cùng class `.al-pc-collapse-btn`,
	// cùng icon `.al-pc-collapse-icon` (▾ mở / ▸ đóng), cùng nhãn
	// `.al-pc-collapse-label` (Thu gọn / Mở rộng), cùng `aria-expanded`,
	// đặt cuối hàng tiêu đề bên phải; bấm cả hàng tiêu đề hoặc nút đều chạy
	// cùng một hàm toggle.
	function collapse_button_html(attr, key, collapsed, extraClass) {
		const label = collapsed ? __("Mở rộng") : __("Thu gọn");
		const cls = "al-pc-collapse-btn" + (collapsed ? " is-collapsed" : "")
			+ (extraClass ? " " + extraClass : "");
		return `<button type="button" class="${esc(cls)}" ${attr}="${esc(key)}" aria-expanded="${collapsed ? "false" : "true"}" title="${esc(label)}"><span class="al-pc-collapse-icon" aria-hidden="true">${collapsed ? "▸" : "▾"}</span><span class="al-pc-collapse-label">${esc(label)}</span></button>`;
	}

	function sync_collapse_button($btn, collapsed) {
		if (!$btn || !$btn.length) return;
		const label = collapsed ? __("Mở rộng") : __("Thu gọn");
		$btn.attr("aria-expanded", collapsed ? "false" : "true")
			.attr("title", label)
			.toggleClass("is-collapsed", !!collapsed);
		$btn.find(".al-pc-collapse-icon").text(collapsed ? "▸" : "▾");
		$btn.find(".al-pc-collapse-label").text(label);
	}

	// ── Gắn sự kiện DOM ──────────────────────────────────────────────
	function toggle_all_sections(state) {
		state.all_collapsed = !state.all_collapsed;
		const collapse = !!state.all_collapsed;
		const $main = $(state.page.main);
		state.collapsed_panels = state.collapsed_panels || {};
		state.collapsed_groups = state.collapsed_groups || {};
		state.collapsed_blocks = state.collapsed_blocks || {};

		$main.find("[data-toggle-block]").each(function () {
			const $btn = $(this);
			const block = $btn.attr("data-toggle-block");
			const $card = $main.find('[data-block="' + block + '"]');
			if (!$card.length) return;
			if (collapse) state.collapsed_blocks[block] = true;
			else delete state.collapsed_blocks[block];
			$card.toggleClass("is-collapsed", collapse);
			$card.find("[data-toggle-block-head]").attr("aria-expanded", collapse ? "false" : "true");
			sync_collapse_button($btn, collapse);
		});

		$main.find("section.al-pc-panel").each(function () {
			const $section = $(this);
			// Chỉ đọc head của chính panel này — panel lồng nhau (nhóm Cấu hình và thông số) không được lẫn key.
			const $head = $section.children(".al-pc-panel-head");
			const key = $head.attr("data-detail-toggle-head");
			if (!key) return;
			if (collapse) state.collapsed_panels[key] = true; else delete state.collapsed_panels[key];
			$section.toggleClass("is-collapsed", collapse);
			$head.attr("aria-expanded", collapse ? "false" : "true");
			$head.find("[data-detail-toggle]").each(function () {
				sync_collapse_button($(this), collapse);
			});
		});

		$main.find(".al-pc-analysis-section").each(function () {
			const $section = $(this);
			const key = $section.find("[data-analysis-toggle-head]").attr("data-analysis-toggle-head");
			if (!key) return;
			if (collapse) state.collapsed_panels[key] = true; else delete state.collapsed_panels[key];
			$section.toggleClass("is-collapsed", collapse);
			$section.find(".al-pc-analysis-head").attr("aria-expanded", collapse ? "false" : "true");
			$section.find("[data-analysis-toggle]").each(function () {
				sync_collapse_button($(this), collapse);
			});
		});

		$main.find(".al-pc-var-group-head").each(function () {
			const $head = $(this);
			const key = $head.attr("data-group-toggle-head");
			if (!key) return;
			if (collapse) state.collapsed_groups[key] = true; else delete state.collapsed_groups[key];
			$head.attr("aria-expanded", collapse ? "false" : "true");
			$head.next(".al-pc-group-body").toggleClass("is-collapsed", collapse);
			$head.find("[data-group-toggle]").each(function () {
				sync_collapse_button($(this), collapse);
			});
		});

		$main.find("tbody.al-pc-lines-group").each(function () {
			const $tbody = $(this);
			const key = $tbody.attr("data-lines-group");
			if (!key) return;
			const stateKey = "lines:" + key;
			if (collapse) state.collapsed_groups[stateKey] = true; else delete state.collapsed_groups[stateKey];
			$tbody.toggleClass("is-collapsed", collapse);
			$tbody.find(".al-pc-lines-group-head").attr("aria-expanded", collapse ? "false" : "true");
			$tbody.find("[data-lines-group-toggle]").each(function () {
				sync_collapse_button($(this), collapse);
			});
		});

		const $linesTable = $main.find("table.al-pc-lines-table");
		if ($linesTable.length) renumber_visible_line_stt($linesTable);
		sync_collapse_button($main.find('[data-action="toggle-all"]'), collapse);
	}

	function toggle_detail_panel_from(state, $trigger) {
		const key = $trigger.attr("data-detail-toggle") || $trigger.attr("data-detail-toggle-head");
		if (!key) return;
		state.collapsed_panels = state.collapsed_panels || {};
		const collapsed = logic.toggle_collapsed(state.collapsed_panels, key);
		const $section = $trigger.closest("section.al-pc-panel");
		if (!$section.length) return;
		// Chỉ đổi head/nút của chính panel được bấm, giữ nguyên trạng thái riêng của panel con.
		const $head = $section.children(".al-pc-panel-head");
		$section.toggleClass("is-collapsed", collapsed);
		$head.attr("aria-expanded", collapsed ? "false" : "true");
		$head.find("[data-detail-toggle]").each(function () {
			sync_collapse_button($(this), collapsed);
		});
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
		$head.find("[data-group-toggle]").each(function () {
			sync_collapse_button($(this), collapsed);
		});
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
		$tbody.find("[data-lines-group-toggle]").each(function () {
			sync_collapse_button($(this), collapsed);
		});
		const $table = $tbody.closest("table.al-pc-lines-table");
		if ($table.length) renumber_visible_line_stt($table);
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
		$section.find("[data-analysis-toggle]").each(function () {
			sync_collapse_button($(this), collapsed);
		});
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
			else if (action === "new-draft-from-loaded") detach_to_new_draft(state);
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

		function toggle_block_from($trigger) {
			const block = $trigger.attr("data-toggle-block") || $trigger.attr("data-toggle-block-head");
			if (!block) return;
			const $card = $main.find('[data-block="' + block + '"]');
			if (!$card.length) return;
			const collapsed = !$card.hasClass("is-collapsed");
			state.collapsed_blocks = state.collapsed_blocks || {};
			if (collapsed) state.collapsed_blocks[block] = true;
			else delete state.collapsed_blocks[block];
			$card.toggleClass("is-collapsed", collapsed);
			$card.find("[data-toggle-block-head]").attr("aria-expanded", collapsed ? "false" : "true");
			sync_collapse_button($card.find("[data-toggle-block]"), collapsed);
		}
		$main.on("click.alpc", "[data-toggle-block]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			toggle_block_from($(this));
		});
		$main.on("click.alpc", "[data-toggle-block-head]", function (e) {
			if ($(e.target).closest("button, a, input, select, textarea, label").length) return;
			e.preventDefault();
			toggle_block_from($(this));
		});
		$main.on("keydown.alpc", "[data-toggle-block-head]", function (e) {
			if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
			if ($(e.target).closest("button, a, input, select, textarea").length) return;
			e.preventDefault();
			toggle_block_from($(this));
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
			if (state.read_only) return;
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
				const descText = logic.row_summary_text(row, row_description_metadata(state, row))
					|| typed || row.product_name || "—";
				$(this).closest(".al-pc-tile").find(".al-pc-tile-desc").text(descText).attr("title", descText);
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
			if (state.read_only) { ensure_editable(state); return; }
			const action = $(this).attr("data-tile-action");
			const rowId = $(this).attr("data-row-id");
			if (action === "edit-desc") open_edit_description(state, rowId);
			else if (action === "change-image") change_row_image(state, rowId);
			else if (action === "delete-row") delete_row(state, rowId);
		});

		$main.on("click.alpc", "[data-detail-action]", function (e) {
			e.preventDefault();
			const action = $(this).attr("data-detail-action");
			if (state.read_only && action !== "copy-price" && action !== "show-bom-detail" && action !== "retry-meta") {
				ensure_editable(state);
				return;
			}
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

		// Bấm cột Mã vật tư ⇒ mở dialog giải thích quy luật tra cứu giá của dòng
		// đang thấy (chỉ xem được, không tự tính lại). ⛔ chặn nổi loại sự kiện.
		$main.on("click.alpc", "[data-line-explain]", function (e) {
			e.preventDefault();
			e.stopPropagation();
			open_line_explain(state, Number($(this).attr("data-line-explain")));
		});

		$main.on("click.alpc", "[data-summary-row]", function () {
			const id = $(this).attr("data-summary-row");
			if (id) select_row(state, id);
		});

		$main.on("change.alpc", "[data-line-edit]", function () {
			if (state.read_only) return;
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
