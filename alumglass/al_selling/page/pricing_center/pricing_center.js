// Trang "Tính giá nhanh" (pricing-center) — bám mockup docs/mockup/pricing-center.
//
// Luồng: chọn sản phẩm (BOM) → nhập nhanh tham số kích thước → mở dialog Tham
// số (DÙNG CHUNG `alumglass.quotation.ItemParamDialog` ở chế độ standalone) →
// "Áp dụng vào dòng đang tính" → "+ Thêm dòng vào bảng" → tính lại/xoá dòng →
// nhập thông tin báo giá → "Lưu & tạo báo giá" (API pricing_center).
//
// Hàm logic thuần (không chạm DOM) nằm ở `frappe.pricing_center.logic` để test Node.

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

	const STATUS_LABELS = {
		priced: "Đã tính giá",
		unpriced: "Chưa tính giá",
		error: "Cần kiểm tra",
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

	const logic = {
		STATUS_LABELS: STATUS_LABELS,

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
			const row = {
				id: o.id || p.id || ("row-" + Date.now() + "-" + Math.floor(Math.random() * 100000)),
				product_name: p.item_name || p.product_name || p.al_bom || __("Sản phẩm"),
				item_code: p.product_code || p.item_code || "",
				params_text: p.params_text || "",
				qty: qty,
				weight_kg: weight,
				unit_price: priced ? unit : 0,
				amount: priced ? _round(unit * qty, 2) : 0,
				calc_status: status,
				note: note,
				al_bom: p.al_bom || "",
				al_bom_version: p.al_bom_version || "",
				al_bom_vars: p.al_bom_vars || "{}",
				al_bom_result: p.result_json || (result ? JSON.stringify(result) : ""),
				result: result,
				product_code: p.product_code || p.item_code || "",
				item_image: p.item_image || "",
				al_bom_name: p.al_bom || "",
				price_before_vat: priced ? unit : 0,
				uom: p.uom || "",
				brand: (p.bom_meta && p.bom_meta.brand) || "",
				profile_system: p.profile_system || (p.bom_meta && (p.bom_meta.profile_system_name || p.bom_meta.profile_system_code)) || "",
				accessory_set: p.accessory_set || (p.bom_meta && (p.bom_meta.accessory_set_name || p.bom_meta.accessory_set_code)) || "",
				glass_summary: p.glass_summary || "",
				sizes: p.sizes || [],
			};
			return row;
		},

		// Dòng sau khi "Tính lại giá" từ kết quả preview_bom.
		row_with_result: function (row, result, opts) {
			const o = opts || {};
			const next = Object.assign({}, row || {});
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
					: __("Không có kết quả tính giá. Kiểm tra tham số rồi bấm «Tính lại giá».");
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
			let priced_count = 0, unpriced_count = 0, error_count = 0;
			list.forEach((row) => {
				const r = row || {};
				if (r.calc_status === "priced") {
					total_qty += _num(r.qty);
					total_weight += _num(r.weight_kg);
					total_amount += _num(r.amount);
					priced_count += 1;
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
			const pending = rows.filter((r) => !r || r.calc_status !== "priced");
			if (pending.length) {
				const errors = pending.filter((r) => r && r.calc_status === "error");
				if (errors.length && errors.length === pending.length) {
					return __("Còn dòng cần kiểm tra — bấm «Sửa» ở dòng đó hoặc xoá dòng khỏi bảng trước khi tạo báo giá.");
				}
				return __("Còn dòng chưa tính giá — bấm «Sửa» ở dòng đó hoặc xoá dòng khỏi bảng trước khi tạo báo giá.");
			}
			if (!String(s.quote_date || "").trim()) {
				return __("Chọn ngày báo giá trước khi tạo báo giá.");
			}
			if (s.valid_till && s.quote_date && String(s.valid_till) < String(s.quote_date)) {
				return __("Ngày hiệu lực không được trước ngày báo giá. Chọn lại ngày hiệu lực rồi thử lại.");
			}
			return "";
		},

		build_create_payload: function (state) {
			const s = state || {};
			return {
				customer: String(s.customer || "").trim(),
				transaction_date: s.quote_date || "",
				valid_till: s.valid_till || "",
				note: s.note || "",
				vat_rate: _num(s.vat_rate),
				rows: (s.rows || []).map((r) => ({
					item_code: r.item_code || r.product_code || "",
					item_name: r.product_name || "",
					product_code: r.product_code || r.item_code || "",
					params_text: r.params_text || "",
					qty: _num(r.qty),
					unit_price: _num(r.unit_price),
					price_before_vat: _num(r.price_before_vat !== undefined ? r.price_before_vat : r.unit_price),
					weight_kg: _num(r.weight_kg),
					amount: _num(r.amount),
					calc_status: r.calc_status || "unpriced",
					note: r.note || "",
					al_bom: r.al_bom || "",
					al_bom_version: r.al_bom_version || "",
					al_bom_vars: r.al_bom_vars || "{}",
					al_bom_result: r.al_bom_result || "",
					result: r.result || null,
				})),
			};
		},

		serialize_draft: function (state) {
			const s = state || {};
			return JSON.stringify({
				version: 1,
				saved_at: new Date().toISOString(),
				bom: s.bom || "",
				bomVersion: s.bomVersion || "",
				quickValues: s.quickValues || {},
				qty: _num(s.qty) || 1,
				color: s.color || "",
				rows: s.rows || [],
				applied: s.applied || null,
				customer: s.customer || "",
				quote_date: s.quote_date || "",
				valid_till: s.valid_till || "",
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
				applied: (data.applied && typeof data.applied === "object") ? data.applied : null,
				customer: String(data.customer || ""),
				quote_date: String(data.quote_date || ""),
				valid_till: String(data.valid_till || ""),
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

		// ── Tham số nhanh vs kết quả đã áp dụng ─────────────────────────
		// Kết quả `state.applied` chỉ đúng cho ĐÚNG bộ tham số lúc áp dụng.
		// Người dùng sửa chiều rộng / màu / số lượng trên thanh nhanh ⇒ phải
		// biết kết quả đang CŨ và ⛔ được thêm dòng bằng giá cũ.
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

		// Ảnh chụp tham số nhanh từ trạng thái trang (control là nguồn chính,
		// chỉ rơi về `quickValues` khi control chưa dựng). Control đã dựng mà
		// đang rỗng thì giữ rỗng — ⛔ lấy lại giá trị cũ trong `quickValues`.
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

		// Kết quả đã áp dụng có lỗi/cảnh báo? Khi có (vd thiếu tham số bắt
		// buộc sau khi xoá trắng) thì ⛔ coi là "khớp tham số hiện tại" và ⛔
		// cho thêm dòng bằng kết quả đó.
		applied_has_issues: function (applied) {
			const p = applied || {};
			return !!(p.result && _has_issues(p.result.errors));
		},

		// Kết quả đã áp dụng có đúng với tham số nhanh hiện tại và dùng được?
		applied_matches_current: function (applied, snapshot) {
			if (!applied) return false;
			if (logic.applied_has_issues(applied)) return false;
			return !logic.applied_is_stale(applied, snapshot);
		},

		// Kết quả đã áp dụng có cũ so với tham số nhanh hiện tại không?
		// Đổi đi rồi đổi LẠI đúng giá trị cũ ⇒ khớp lại (không báo cũ).
		applied_is_stale: function (applied, snapshot) {
			if (!applied) return false;
			const snap = snapshot && snapshot.size ? snapshot : logic.quick_snapshot(snapshot);
			const currentKey = logic.quick_snapshot_key(snap);
			if (applied._quick_key) return applied._quick_key !== currentKey;
			// Dữ liệu/nháp cũ chưa có `_quick_key`: suy từ `vars` + `qty` đã áp dụng.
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

		// Gộp tham số nhanh (kích thước / màu) ĐÈ LÊN nền `base_vars`, giữ
		// nguyên kính theo vị trí, biến phụ, override đã chọn trong hộp thoại.
		// Tham số nhanh rỗng ⇒ XOÁ khoá để quay về mặc định BOM/engine, ⛔ giữ
		// giá trị cũ của lần áp dụng trước.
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

		// al_bom_vars dựng cho hộp thoại mở lại từ trang: nền = kết quả vừa
		// áp dụng, ghi đè bằng control nhanh đang hiển thị.
		build_quick_dialog_vars: function (applied, quick) {
			return logic.merge_quick_params_into_vars(logic.vars_from_applied(applied), quick);
		},

		// Lý do chưa được thêm dòng ("" = được phép thêm).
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

		// Dựng lại payload `state.applied` từ kết quả preview tính lại theo
		// tham số nhanh hiện tại.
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

		params_text_from_vars: function (vars, variables) {
			const v = vars || {};
			const meta = Array.isArray(variables) ? variables : [];
			const parts = [];
			meta.forEach((var_def) => {
				if (!var_def || !var_def.var_name || parts.length >= 6) return;
				const raw = v[var_def.var_name];
				if (raw === undefined || raw === null || String(raw).trim() === "") return;
				const label = String(var_def.var_label || var_def.var_name).trim();
				parts.push(label + ": " + raw);
			});
			return parts.join(" · ");
		},

		applied_params_text: function (applied, variables) {
			const p = applied || {};
			const text = String(p.params_text || "").trim();
			if (text) return text;
			return logic.params_text_from_vars(p.vars || {}, variables);
		},

		// Nhãn màu đọc được: ưu tiên tên màu, kèm mã trong ngoặc để đối chiếu;
		// chưa tra được tên ⇒ vẫn hiện mã (⛔ để trống).
		color_display_label: function (code, names) {
			const clean = String(code === null || code === undefined ? "" : code).trim();
			if (!clean) return "";
			const map = names || {};
			const name = map[clean] ? String(map[clean]).trim() : "";
			if (name && name !== clean) return name + " (" + clean + ")";
			return name || clean;
		},
	};
	ns.logic = logic;

	// ══════════════════════════════════════════════════════════════════
	// Tiện ích DOM
	// ══════════════════════════════════════════════════════════════════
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
			ctrl.$input.on("awesomplete-selectcomplete", onchange);
		}
		return ctrl;
	}

	function notify(message, indicator) {
		if (typeof frappe.show_alert === "function") {
			frappe.show_alert({ message: message, indicator: indicator || "blue" }, 6);
		}
	}

	// ══════════════════════════════════════════════════════════════════
	// Trạng thái + vẽ giao diện
	// ══════════════════════════════════════════════════════════════════
	function new_state(page) {
		return {
			page: page,
			bom: "",
			bomVersion: "",
			uom: "",
			meta: null,
			var_meta: null,
			quickValues: {},
			quickControls: {},
			quickVarNames: [],
			qty: 1,
			color: "",
			color_names: {},
			color_name_checked: {},
			color_name_pending: {},
			applied: null,
			applied_busy: false,
			applied_error: "",
			sync_applied_snapshot_bom: "",
			rows: [],
			customer: "",
			quote_date: today_str(),
			valid_till: "",
			note: "",
			vat_rate: 10,
			controls: {},
			draft_loaded: false,
			dirty: false,
			busy: false,
		};
	}

	function mount(state) {
		const $main = $(state.page.main);
		$main.html(`
			<div class="al-pc-wrap">
				<div data-role="draft_banner"></div>
				<div class="al-pc-card" data-block="product">
					<div class="al-pc-card-title">${__("Sản phẩm đang tính giá")}</div>
					<div class="al-pc-bom-picker" data-role="bom_picker"></div>
					<div class="al-pc-product" data-role="product_area"></div>
					<div class="al-pc-actions" style="margin-top:8px;">
						<button class="btn btn-xs btn-default" data-action="open-dialog">${__("Đổi BOM / hệ / màu…")}</button>
					</div>
				</div>
				<div class="al-pc-card" data-block="quick">
					<div class="al-pc-card-title">${__("Thanh chọn tham số nhanh")}
						<span class="al-pc-sub">${__("Nhập kích thước/số lượng rồi mở «Chọn tham số & tính giá» để chọn đủ cấu hình, kính, phụ kiện…")}</span>
					</div>
					<div class="al-pc-quick-grid" data-role="quick_grid"></div>
					<div class="al-pc-quick-readonly" data-role="quick_stats"></div>
					<div class="al-pc-actions">
						<button class="btn btn-sm btn-primary" data-action="open-dialog">${__("Chọn tham số & tính giá")}</button>
						<button class="btn btn-sm btn-default" data-action="add-row">${__("+ Thêm dòng vào bảng")}</button>
					</div>
				</div>
				<div class="al-pc-card" data-block="rows">
					<div class="al-pc-card-title">${__("Bảng dòng đang tính giá")}
						<span class="al-pc-sub" data-role="row_count"></span>
					</div>
					<div class="al-pc-table-wrap" data-role="rows_area"></div>
					<div class="al-pc-summary-strip">
						<span data-role="summary_status"></span>
						<button class="btn btn-xs btn-default" data-action="recalc">${__("Tính lại giá")}</button>
					</div>
				</div>
				<div class="al-pc-card" data-block="totals">
					<div class="al-pc-card-title">${__("Tổng tiền")}</div>
					<div class="al-pc-totals" data-role="totals_area"></div>
				</div>
				<div class="al-pc-card" data-block="quote">
					<div class="al-pc-card-title">${__("Thông tin báo giá")}</div>
					<div class="al-pc-quote-grid" data-role="quote_grid"></div>
					<div class="al-pc-actions" style="margin-top:12px;">
						<button class="btn btn-sm btn-default" data-action="save-draft">${__("Lưu nháp trang")}</button>
						<button class="btn btn-sm btn-primary" data-action="create-quote">${__("Lưu & tạo báo giá")}</button>
					</div>
				</div>
			</div>`);

		// Khối 1 — chọn BOM
		const bomParent = $main.find('[data-role="bom_picker"]');
		state.controls.bom = make_control(bomParent, {
			fieldname: "al_bom_picker",
			fieldtype: "Link",
			options: "AL BOM",
			label: __("Sản phẩm (BOM)"),
			placeholder: __("Chọn BOM / sản phẩm cần tính giá"),
		}, () => {
			const bom = state.controls.bom.get_value() || "";
			if (bom !== state.bom) {
				touch(state);
				load_bom(state, bom);
			}
		});

		// Khối 2 — tham số nhanh (các ô động vẽ trong render_quick_params + qty/màu)
		// Khối 3/4/5 — sự kiện nút
		$main.on("click", "[data-action]", function () {
			const action = $(this).attr("data-action");
			if (action === "open-dialog") open_dialog(state);
			else if (action === "add-row") add_row(state);
			else if (action === "recalc-applied") recalc_applied(state);
			else if (action === "recalc") recalc_rows(state);
			else if (action === "save-draft") save_draft(state, true);
			else if (action === "create-quote") create_quotation(state);
			else if (action === "discard-draft") discard_draft(state);
		});
		$main.on("click", "[data-row-action]", function () {
			const action = $(this).attr("data-row-action");
			const id = $(this).attr("data-row-id");
			const row = state.rows.find(r => r.id === id);
			if (!row) return;
			if (action === "delete") {
				const remove = () => {
					state.rows = state.rows.filter(r => r.id !== id);
					touch(state);
					render_rows(state);
					render_totals(state);
					notify(__("Đã xoá dòng khỏi bảng."), "blue");
				};
				const label = row.product_name || row.item_code || __("dòng này");
				const question = __("Xoá dòng «{0}» khỏi bảng?", [label]);
				if (typeof frappe.confirm === "function") frappe.confirm(question, remove);
				else if (typeof window !== "undefined" && typeof window.confirm === "function"
					&& window.confirm(question)) remove();
			} else if (action === "edit") {
				open_dialog(state, row);
			}
		});

		// Cảnh báo khi rời trang còn dữ liệu chưa lưu nháp.
		state._beforeunload = function (e) {
			if (!state.dirty) return undefined;
			e.preventDefault();
			e.returnValue = "";
			return "";
		};
		if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
			window.addEventListener("beforeunload", state._beforeunload);
		}

		// Khối 5 — thông tin báo giá
		const qg = $main.find('[data-role="quote_grid"]');
		const $cust = $("<div></div>").appendTo(qg);
		state.controls.customer = make_control($cust, {
			fieldname: "customer", fieldtype: "Link", options: "Customer",
			label: __("Khách hàng *"), reqd: 1,
			get_query: () => ({ filters: { disabled: 0 } }),
		}, () => {
			state.customer = state.controls.customer.get_value() || "";
			touch(state);
		});
		const $date = $("<div></div>").appendTo(qg);
		state.controls.quote_date = make_control($date, {
			fieldname: "quote_date", fieldtype: "Date", label: __("Ngày báo giá *"),
			default: state.quote_date,
		}, () => {
			state.quote_date = state.controls.quote_date.get_value() || "";
			touch(state);
		});
		const $valid = $("<div></div>").appendTo(qg);
		state.controls.valid_till = make_control($valid, {
			fieldname: "valid_till", fieldtype: "Date", label: __("Hiệu lực đến"),
		}, () => {
			state.valid_till = state.controls.valid_till.get_value() || "";
			touch(state);
		});
		const $vat = $("<div></div>").appendTo(qg);
		state.controls.vat_rate = make_control($vat, {
			fieldname: "vat_rate", fieldtype: "Percent", label: __("VAT (%)"), default: state.vat_rate,
		}, () => {
			state.vat_rate = sync_vat_rate(state);
			touch(state);
			render_vat_error(state);
			render_totals(state);
		});
		state.controls.vat_rate.$wrapper.append(
			`<div class="al-pc-field-error" data-role="vat_error"></div>`);
		const $status = $("<div></div>").appendTo(qg);
		state.controls.quote_status = make_control($status, {
			fieldname: "quote_status", fieldtype: "Data", label: __("Trạng thái"),
			read_only: 1, default: __("Nháp"),
		});
		const $num = $("<div></div>").appendTo(qg);
		state.controls.quote_number = make_control($num, {
			fieldname: "quote_number", fieldtype: "Data", label: __("Số báo giá dự kiến"),
			read_only: 1, default: __("Tự động tạo khi lưu"),
		});
		const $note = $("<div style='grid-column:1/-1;'></div>").appendTo(qg);
		$note.append(`<label class="control-label">${__("Ghi chú")}</label>
			<textarea class="form-control" data-role="quote_note" rows="2" placeholder="${esc(__("Ghi chú cho báo giá (không bắt buộc)"))}"></textarea>`);
		$note.find('[data-role="quote_note"]').on("input", function () {
			state.note = $(this).val() || "";
			touch(state);
		});

		// Đặt giá trị HIỂN THỊ cho cả 4 ô — trước đây tạo control với `default`
		// nhưng không `set_control` ⇒ ô hiện trống dù tính toán dùng mặc định.
		set_control(state.controls.customer, state.customer);
		set_control(state.controls.quote_date, state.quote_date);
		set_control(state.controls.valid_till, state.valid_till);
		set_control(state.controls.vat_rate, state.vat_rate);
		set_control(state.controls.quote_status, __("Nháp"));
		set_control(state.controls.quote_number, __("Tự động tạo khi lưu"));

		render_all(state);
	}

	function touch(state) {
		if (state) state.dirty = true;
	}

	function sync_vat_rate(state) {
		const ctrl = state.controls && state.controls.vat_rate;
		if (ctrl && typeof ctrl.get_value === "function") {
			const raw = ctrl.get_value();
			if (raw === undefined || raw === null || String(raw).trim() === "") {
				state.vat_rate = 0;
			} else {
				state.vat_rate = _num(raw);
			}
		}
		return _num(state.vat_rate);
	}

	function sync_state_from_controls(state) {
		if (state.controls.customer && state.controls.customer.get_value) {
			state.customer = state.controls.customer.get_value() || "";
		}
		if (state.controls.quote_date && state.controls.quote_date.get_value) {
			state.quote_date = state.controls.quote_date.get_value() || "";
		}
		if (state.controls.valid_till && state.controls.valid_till.get_value) {
			state.valid_till = state.controls.valid_till.get_value() || "";
		}
		state.vat_rate = sync_vat_rate(state);
		const $note = $(state.page.main).find('[data-role="quote_note"]');
		if ($note.length) state.note = $note.val() || "";
	}

	function set_control(ctrl, value) {
		if (!ctrl || !ctrl.set_value) return;
		try { ctrl.set_value(value === undefined || value === null ? "" : value); } catch (e) { /* bỏ qua */ }
	}

	function render_all(state) {
		render_product(state);
		render_quick_params(state);
		render_quick_stats(state);
		render_rows(state);
		render_totals(state);
	}

	function default_aluminum_color(state) {
		if (state.color) return state.color;
		const vars = (state.meta && Array.isArray(state.meta.variables)) ? state.meta.variables : [];
		const variable = vars.find(v => v && (v.var_name === "aluminum_color"
			|| /màu nhôm/i.test(String(v.var_label || ""))));
		if (variable && variable.default_value !== undefined && variable.default_value !== null
			&& String(variable.default_value).trim() !== "") {
			return String(variable.default_value);
		}
		const groups = (state.meta && Array.isArray(state.meta.color_groups)) ? state.meta.color_groups : [];
		const aluminumGroup = groups.find(g => g && /nhôm|aluminum/i.test(
			[g.rep, g.label, g.category_label].join(" ")));
		if (aluminumGroup) return String(aluminumGroup.default || aluminumGroup.effective_code || "");
		return "";
	}

	function seed_color_names(state, meta) {
		if (!state) return;
		state.color_names = state.color_names || {};
		const groups = (meta && Array.isArray(meta.color_groups)) ? meta.color_groups : [];
		groups.forEach((g) => {
			if (!g) return;
			const label = String(g.label || g.color_name || "").trim();
			if (!label) return;
			if (g.rep) state.color_names[g.rep] = label;
			if (g.default) state.color_names[g.default] = label;
		});
	}

	// Tra tên màu từ máy chủ khi metadata chưa có (BOM không khai màu theo
	// vị trí). Lỗi mạng ⇒ giữ hiển thị mã màu, ⛔ chặn thẻ sản phẩm.
	function ensure_color_name(state, code) {
		const clean = String(code || "").trim();
		if (!state || !clean) return;
		state.color_names = state.color_names || {};
		state.color_name_checked = state.color_name_checked || {};
		state.color_name_pending = state.color_name_pending || {};
		if (state.color_names[clean] || state.color_name_checked[clean]) return;
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		state.color_name_checked[clean] = true;
		state.color_name_pending[clean] = true;
		frappe.call({
			method: "alumglass.api.pricing_center.get_color_names",
			args: { codes: JSON.stringify([clean]) },
			callback: (r) => {
				delete state.color_name_pending[clean];
				const names = (r && r.message) || {};
				Object.keys(names || {}).forEach((key) => {
					const name = String(names[key] || "").trim();
					if (name) state.color_names[key] = name;
				});
				render_product(state);
			},
			error: () => {
				delete state.color_name_pending[clean];
			},
		});
	}

	function render_product(state) {
		const $main = $(state.page.main);
		const m = state.meta || {};
		const applied = state.applied || null;
		const img = (applied && applied.item_image) || m.item_image || "";
		const name = (applied && applied.item_name) || m.item_name || m.bom_name || state.bom || "";
		const code = (applied && (applied.product_code || applied.item_code)) || m.item_code || "";
		const version = state.bomVersion || (applied && applied.al_bom_version) || "";
		const brand = (applied && applied.brand) || m.brand || "";
		const profile = (applied && applied.profile_system) || m.profile_system_name || m.profile_system_code || "";
		const accessory = (applied && applied.accessory_set) || m.accessory_set_name || m.accessory_set_code || "";
		const colorCode = default_aluminum_color(state) || "";
		if (colorCode) ensure_color_name(state, colorCode);
		const color = colorCode
			? logic.color_display_label(colorCode, state.color_names)
			: __("Theo cấu hình BOM");
		let glass = (applied && applied.glass_summary) || "";
		if (!glass && Array.isArray(m.glass_groups)) {
			glass = m.glass_groups.map(g => g.effective_name || g.effective_code || g.default || "").filter(Boolean).join(", ");
		}
		const safeUrl = logic.safe_image_url(img);
		const imageHtml = safeUrl
			? `<div class="al-pc-product-img"><img src="${esc(safeUrl)}" alt=""></div>`
			: `<div class="al-pc-product-img">${__("Chưa có ảnh")}</div>`;
		const body = state.bom ? `
			${imageHtml}
			<div class="al-pc-product-main">
				<div class="al-pc-product-name">${esc(name || "—")}</div>
				<div class="al-pc-product-code">${__("Mã sản phẩm")}: ${esc(code || "—")}</div>
				<div class="al-pc-kv-grid">
					<div class="al-pc-kv">${__("BOM")}: <b>${esc(state.bom || "—")}</b></div>
					<div class="al-pc-kv">${__("Phiên bản")}: <b>${esc(version || "—")}</b></div>
					<div class="al-pc-kv">${__("Hãng nhôm")}: <b>${esc(brand || "—")}</b></div>
					<div class="al-pc-kv">${__("Hệ nhôm")}: <b>${esc(profile || "—")}</b></div>
					<div class="al-pc-kv">${__("Bộ phụ kiện")}: <b>${esc(accessory || "—")}</b></div>
					<div class="al-pc-kv">${__("Màu nhôm")}: <b>${esc(color)}</b></div>
					<div class="al-pc-kv">${__("Loại kính")}: <b>${esc(glass || "—")}</b></div>
				</div>
			</div>`
			: `<div class="al-pc-product-img">${__("Chưa có ảnh")}</div>
				<div class="al-pc-product-main"><div class="al-pc-empty" style="text-align:left;padding:12px;">
				${__("Chọn sản phẩm (BOM) ở trên để xem ảnh, mã sản phẩm và cấu hình.")}</div></div>`;
		$main.find('[data-role="product_area"]').html(body);
	}

	function classify_quick_vars(state) {
		const vars = (state.meta && Array.isArray(state.meta.variables)) ? state.meta.variables : [];
		if (!alumglass.quotation || !alumglass.quotation.classify_variable_zone) return vars;
		return vars.filter(v => alumglass.quotation.classify_variable_zone(v, state.var_meta) === "size");
	}

	// Giá trị mọi tham số kích thước thanh nhanh — KỂ CẢ ô đang rỗng (để hàm
	// gộp biết đường xoá khoá cũ trong `state.applied.vars`). Control đã dựng
	// thì `get_value()` là nguồn duy nhất; ⛔ fallback về `quickValues` cũ.
	function quick_size_values(state) {
		const out = {};
		const names = (Array.isArray(state.quickVarNames) && state.quickVarNames.length)
			? state.quickVarNames
			: Object.keys(state.quickControls || {});
		names.forEach((name) => {
			const ctrl = state.quickControls && state.quickControls[name];
			let val;
			if (ctrl && typeof ctrl.get_value === "function") {
				try { val = ctrl.get_value(); } catch (e) { val = ""; }
			} else if (state.quickValues) {
				val = state.quickValues[name];
			}
			out[name] = (val === undefined || val === null) ? "" : val;
		});
		return out;
	}

	function current_quick_snapshot(state) {
		return logic.snapshot_from_state(state, state.quickVarNames || []);
	}

	function is_quick_stale(state) {
		if (!state.applied) return false;
		return logic.applied_is_stale(state.applied, current_quick_snapshot(state));
	}

	function update_add_row_button(state) {
		const $btn = $(state.page.main).find('[data-action="add-row"]');
		if (!$btn.length) return;
		const stale = is_quick_stale(state);
		const has_error = String(state.applied_error || "").trim();
		const has_issues = !!(state.applied && logic.applied_has_issues(state.applied));
		const blocked = !!stale || !!has_error || has_issues;
		let title = "";
		if (has_error) {
			title = has_error;
		} else if (has_issues) {
			title = __("Kết quả tính giá hiện tại cần kiểm tra — sửa tham số rồi bấm «Tính lại theo tham số mới» hoặc mở «Chọn tham số & tính giá» để áp dụng lại.");
		} else if (stale) {
			title = __("Tham số đã đổi — chưa tính lại giá. Bấm «Tính lại theo tham số mới» hoặc mở «Chọn tham số & tính giá» để tính theo tham số mới.");
		}
		$btn.toggleClass("al-pc-btn-stale", blocked)
			.attr("aria-disabled", blocked ? "true" : "false")
			.attr("title", title);
	}

	function on_quick_params_changed(state, opts) {
		touch(state);
		// Người dùng vừa sửa tham số nên lỗi tính lại lần trước hết hiệu lực.
		state.applied_error = "";
		render_quick_stats(state);
		if (opts && opts.color) render_product(state);
	}

	function render_quick_params(state) {
		const $main = $(state.page.main);
		const $grid = $main.find('[data-role="quick_grid"]');
		const bom = state.bom;
		// Giữ ô qty (nếu đã tạo) — vẽ lại toàn bộ vùng này theo BOM hiện tại.
		state.quickControls = {};
		state.quickVarNames = [];
		$grid.empty();
		if (!bom) {
			$grid.html(`<div class="al-pc-empty" style="grid-column:1/-1;">${__("Chọn sản phẩm (BOM) ở khối trên để bắt đầu chọn tham số.")}</div>`);
			update_add_row_button(state);
			return;
		}
		// Lấy danh sách biến kích thước từ metadata; nếu chưa có thì nạp.
		if (state.meta && !state.var_meta) fetch_var_meta(state);
		const sizeVars = classify_quick_vars(state);
		state.quickVarNames = sizeVars.map(v => v.var_name).filter(Boolean);
		if (!sizeVars.length && state.meta) {
			$grid.append(`<div class="al-pc-empty" style="grid-column:1/-1;">${__("BOM này chưa khai tham số kích thước. Mở «Chọn tham số & tính giá» để nhập đầy đủ tham số.")}</div>`);
		}
		sizeVars.forEach((v) => {
			const $cell = $("<div></div>").appendTo($grid);
			const val = state.quickValues[v.var_name] !== undefined ? state.quickValues[v.var_name] : v.default_value;
			if (val !== undefined && val !== null && String(val).trim() !== "") {
				state.quickValues[v.var_name] = val;
			}
			const rawLabel = String(v.var_label || v.var_name);
			const ctrl = make_control($cell, {
				fieldname: "quick_" + v.var_name,
				fieldtype: (v.var_type === "Int" ? "Int" : (v.var_type === "Float" ? "Float" : "Data")),
				label: logic.quick_param_label(rawLabel),
				default: val === undefined || val === null ? "" : val,
			}, () => {
				state.quickValues[v.var_name] = ctrl.get_value();
				on_quick_params_changed(state);
			});
			if (val !== undefined && val !== null && val !== "") ctrl.set_value(val);
			state.quickControls[v.var_name] = ctrl;
		});
		// Số lượng
		const $qty = $("<div></div>").appendTo($grid);
		state.controls.qty = make_control($qty, {
			fieldname: "quick_qty", fieldtype: "Float", precision: "0", label: __("Số lượng"), default: state.qty,
		}, () => {
			state.qty = Number(state.controls.qty.get_value() || 1) || 1;
			on_quick_params_changed(state);
		});
		set_control(state.controls.qty, state.qty);
		// Màu nhôm — có mặc định đọc từ cấu hình BOM/biến thay vì trống.
		const $color = $("<div></div>").appendTo($grid);
		if (!state.color) state.color = default_aluminum_color(state) || "";
		state.controls.color = make_control($color, {
			fieldname: "quick_color", fieldtype: "Link", options: "AL Color Standard",
			label: __("Màu nhôm"), default: state.color,
			placeholder: state.color ? "" : __("Theo cấu hình BOM"),
		}, () => {
			state.color = state.controls.color.get_value() || "";
			on_quick_params_changed(state, { color: true });
		});
		set_control(state.controls.color, state.color);
		update_add_row_button(state);
	}

	function fetch_var_meta(state) {
		const names = (state.meta && state.meta.variables || []).map(v => v.var_name).filter(Boolean);
		if (!names.length || state.var_meta_loading) return;
		state.var_meta_loading = true;
		const bom = state.bom;
		frappe.call({
			method: "alumglass.api.pricing_center.get_variable_groups",
			args: { variable_names: JSON.stringify(names) },
			callback: (r) => {
				state.var_meta_loading = false;
				if (state.bom !== bom) return;
				state.var_meta = r.message || {};
				render_quick_params(state);
			},
			error: () => { state.var_meta_loading = false; },
		});
	}

	function render_quick_stats(state) {
		const $main = $(state.page.main);
		const $box = $main.find('[data-role="quick_stats"]');
		const p = state.applied;
		const qty = Number(state.qty) > 0 ? Number(state.qty) : 1;
		const recalc_error = String(state.applied_error || "").trim();
		const issues = !!p && logic.applied_has_issues(p);
		const needs_review = !!recalc_error || issues;
		const stale = !!p && !needs_review && is_quick_stale(state);
		// Kết quả cũ: hiển thị đúng con số của lần áp dụng (không trộn SL mới
		// vào giá cũ) và cảnh báo rõ tham số đã đổi.
		const displayQty = stale && Number(p.qty) > 0 ? Number(p.qty) : qty;
		const row = p ? logic.row_from_apply(p, { qty: displayQty, id: "quick-preview" }) : null;
		let status = row ? row.calc_status : "unpriced";
		let note = row ? row.note : "";
		if (recalc_error) {
			// Tính lại lỗi/không có kết quả: ⛔ phô giá cũ như hợp lệ.
			status = "error";
			note = recalc_error;
		}
		const priced = status === "priced";
		const unit = row && priced ? row.unit_price : 0;
		const amount = row && priced ? row.amount : 0;
		const weight = (!recalc_error && row) ? row.weight_kg : 0;
		const appliedParams = p ? logic.applied_params_text(p, state.meta && state.meta.variables) : "";
		let badgeHtml;
		if (needs_review) {
			badgeHtml = `<span class="al-pc-badge al-pc-badge-error">${esc(__("Cần kiểm tra"))}</span>`;
		} else if (stale) {
			badgeHtml = `<span class="al-pc-badge al-pc-badge-unpriced">${esc(__("Tham số đã đổi — chưa tính lại giá"))}</span>`;
		} else {
			badgeHtml = `<span class="al-pc-badge al-pc-badge-priced">${esc(__("Khớp tham số hiện tại"))}</span>`;
		}
		const appliedNote = p ? `
			<div class="al-pc-applied-note" data-role="quick_applied_params">
				<span>${__("Kết quả đã tính theo:")} <b>${esc(appliedParams || __("tham số đã áp dụng"))}</b></span>
				${badgeHtml}
			</div>` : "";
		const recalcButton = `<button class="btn btn-xs btn-primary" data-action="recalc-applied"
			${state.applied_busy ? "disabled" : ""}>${state.applied_busy ? __("Đang tính lại...") : __("Tính lại theo tham số mới")}</button>`;
		let footerBanner = "";
		if (recalc_error) {
			footerBanner = `
			<div class="al-pc-issue-banner" data-role="quick_recalc_error">
				<div><strong>${__("Chưa tính lại được theo tham số mới.")}</strong> ${esc(recalc_error)}</div>
				${recalcButton}
			</div>`;
		} else if (issues) {
			footerBanner = `
			<div class="al-pc-issue-banner" data-role="quick_issue">
				<div><strong>${__("Kết quả tính giá cần kiểm tra.")}</strong>
					${__("Sửa tham số rồi bấm «Tính lại theo tham số mới» hoặc mở «Chọn tham số & tính giá» để chọn đủ tham số trước khi thêm dòng vào bảng.")}</div>
				${recalcButton}
			</div>`;
		} else if (stale) {
			footerBanner = `
			<div class="al-pc-stale-banner" data-role="quick_stale">
				<div><strong>${__("Tham số đã đổi — chưa tính lại giá.")}</strong>
					${__("Bấm «Tính lại theo tham số mới» hoặc mở «Chọn tham số & tính giá» để tính theo tham số mới trước khi thêm dòng vào bảng.")}</div>
				${recalcButton}
			</div>`;
		}
		$box.toggleClass("al-pc-quick-stale", stale || needs_review).html(`
			<div class="al-pc-stat"><div class="al-pc-stat-label">${__("Khối lượng (kg)")}</div>
				<div class="al-pc-stat-value">${row ? esc(logic.format_number(weight, 2)) : "—"}</div></div>
			<div class="al-pc-stat"><div class="al-pc-stat-label">${__("Đơn giá (chưa VAT)")}</div>
				<div class="al-pc-stat-value">${priced ? esc(logic.format_money(unit)) : "—"}</div></div>
			<div class="al-pc-stat"><div class="al-pc-stat-label">${__("Thành tiền (chưa VAT)")}</div>
				<div class="al-pc-stat-value">${priced ? esc(logic.format_money(amount)) : "—"}</div></div>
			<div class="al-pc-stat"><div class="al-pc-stat-label">${__("Trạng thái")}</div>
				<div class="al-pc-stat-value"><span class="al-pc-badge ${logic.status_class(status)}">${esc(logic.status_label(status))}</span></div>
				${note ? `<div class="al-pc-stat-note">${esc(note)}</div>` : ""}</div>
			${appliedNote}${footerBanner}`);
		update_add_row_button(state);
	}

	function render_rows(state) {
		const $main = $(state.page.main);
		const $area = $main.find('[data-role="rows_area"]');
		const rows = state.rows || [];
		$main.find('[data-role="row_count"]').text(rows.length ? __("{0} dòng", [rows.length]) : "");
		if (!rows.length) {
			$area.html(`<div class="al-pc-empty">${__("Chưa có dòng nào trong bảng. Chọn tham số & tính giá rồi bấm «+ Thêm dòng vào bảng».")}</div>`);
		} else {
			const body = rows.map((r) => {
				const priced = r.calc_status === "priced";
				return `
				<tr>
					<td><strong>${esc(r.product_name || "—")}</strong></td>
					<td>${esc(r.item_code || "—")}</td>
					<td>${esc(r.params_text || "—")}</td>
					<td class="num">${esc(logic.format_number(r.qty))}</td>
					<td class="num">${esc(logic.format_number(r.weight_kg, 2))}</td>
					<td class="num">${priced ? esc(logic.format_money(r.unit_price)) : "—"}</td>
					<td class="num">${priced ? `<strong>${esc(logic.format_money(r.amount))}</strong>` : "—"}</td>
					<td><span class="al-pc-badge ${logic.status_class(r.calc_status)}">${esc(logic.status_label(r.calc_status))}</span></td>
					<td>
						<div class="al-pc-note">${esc(r.note || "—")}</div>
						<div class="al-pc-actions" style="margin-top:4px;">
							<button class="btn btn-xs btn-default" data-row-action="edit" data-row-id="${esc(r.id)}">${__("Sửa")}</button>
							<button class="btn btn-xs btn-default" data-row-action="delete" data-row-id="${esc(r.id)}">${__("Xoá")}</button>
						</div>
					</td>
				</tr>`;
			}).join("");
			$area.html(`<table class="al-pc-table">
				<thead><tr>
					<th>${__("Sản phẩm")}</th><th>${__("Mã cửa")}</th><th>${__("Thông số")}</th>
					<th class="num">${__("SL")}</th><th class="num">${__("Khối lượng (kg)")}</th>
					<th class="num">${__("Đơn giá (chưa VAT)")}</th><th class="num">${__("Thành tiền (chưa VAT)")}</th>
					<th>${__("Trạng thái")}</th><th>${__("Ghi chú / lối xử lý")}</th>
				</tr></thead><tbody>${body}</tbody></table>`);
		}
		const $recalc = $main.find('[data-action="recalc"]');
		if ($recalc.length) {
			const empty = !rows.length;
			$recalc.prop("disabled", empty || !!state.busy)
				.attr("title", empty ? __("Chưa có dòng nào trong bảng để tính lại giá.") : "");
			if (!state.busy) $recalc.text(__("Tính lại giá"));
		}
		const totals = logic.compute_totals(rows, state.vat_rate);
		const pending_parts = [];
		if (totals.error_count) {
			pending_parts.push(__("Còn {0} dòng cần kiểm tra", [totals.error_count]));
		}
		const unready = totals.unpriced_count - totals.error_count;
		if (unready > 0) {
			pending_parts.push(__("Còn {0} dòng chưa tính giá", [unready]));
		}
		const summary = rows.length
			? __("Đã tính giá: {0} dòng", [totals.priced_count])
				+ (pending_parts.length ? " · " + pending_parts.join(" · ") : "")
			: __("Chưa có dòng nào");
		$main.find('[data-role="summary_status"]').text(summary);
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

	function render_totals(state) {
		const $main = $(state.page.main);
		const vat_rate = sync_vat_rate(state);
		render_vat_error(state);
		const t = logic.compute_totals(state.rows, vat_rate);
		const pending_parts = [];
		if (t.error_count) pending_parts.push(__("Còn {0} dòng cần kiểm tra", [t.error_count]));
		const unready = t.unpriced_count - t.error_count;
		if (unready > 0) pending_parts.push(__("Còn {0} dòng chưa tính giá", [unready]));
		const unpriced_note = pending_parts.length
			? `<div class="al-pc-totals-note">${esc(pending_parts.join(" · "))}${" "}${esc(__("— không cộng vào tổng."))}</div>`
			: "";
		const vat_value = t.vat_valid ? esc(logic.format_money(t.vat_amount)) : "—";
		$main.find('[data-role="totals_area"]').html(`
			<div class="al-pc-total-box"><div class="al-pc-total-label">${__("Tổng số lượng")}</div>
				<div class="al-pc-total-value">${esc(logic.format_number(t.total_qty))}</div></div>
			<div class="al-pc-total-box"><div class="al-pc-total-label">${__("Tổng khối lượng (kg)")}</div>
				<div class="al-pc-total-value">${esc(logic.format_number(t.total_weight, 2))}</div></div>
			<div class="al-pc-total-box"><div class="al-pc-total-label">${__("Tổng tiền hàng (chưa VAT)")}</div>
				<div class="al-pc-total-value">${esc(logic.format_money(t.total_amount))}</div></div>
			<div class="al-pc-total-box"><div class="al-pc-total-label">${esc(__("VAT ({0}%)", [t.vat_rate]))}</div>
				<div class="al-pc-total-value">${vat_value}</div></div>
			<div class="al-pc-total-box grand"><div class="al-pc-total-label">${__("Tổng cộng")}</div>
				<div class="al-pc-total-value">${esc(logic.format_money(t.grand_total))}</div></div>${unpriced_note}`);
	}

	// ══════════════════════════════════════════════════════════════════
	// Nghiệp vụ
	// ══════════════════════════════════════════════════════════════════
	function load_bom(state, bom) {
		state.bom = bom || "";
		state.meta = null;
		state.bomVersion = "";
		state.var_meta = null;
		state.applied = null;
		state.applied_error = "";
		state.uom = "";
		if (!state.bom) {
			render_all(state);
			return;
		}
		frappe.call({
			method: "alumglass.api.get_variable_set_for_bom",
			args: { bom_code: state.bom },
			callback: (r) => {
				if (state.bom !== bom) return;
				state.meta = r.message || {};
				seed_color_names(state, state.meta);
				render_quick_params(state);
				// Vừa áp dụng kèm đổi BOM từ hộp thoại: ảnh chụp tham số nhanh
				// phải lấy theo control của BOM MỚI (không giữ tên biến BOM cũ).
				if (state.sync_applied_snapshot_bom && state.bom === bom) {
					const targetBom = state.sync_applied_snapshot_bom;
					state.sync_applied_snapshot_bom = "";
					if (state.applied && (state.applied.al_bom || "") === targetBom) {
						logic.attach_quick_snapshot(state.applied, current_quick_snapshot(state));
					}
				}
				render_quick_stats(state);
				render_product(state);
				// Đơn vị tính lấy từ Item của sản phẩm — ⛔ hardcode "Nos".
				const itemCode = state.meta.item_code || "";
				if (itemCode && !state.uom) {
					frappe.db.get_value("Item", itemCode, "stock_uom", (it) => {
						if (state.bom !== bom) return;
						state.uom = (it && it.stock_uom) || "";
					});
				}
			},
			error: (err) => {
				notify(logic.server_error_message(err, __("Không tải được thông tin BOM. Kiểm tra quyền xem BOM rồi thử lại.")), "red");
			},
		});
		frappe.db.get_value("AL BOM", state.bom, "current_version", (r) => {
			if (state.bom !== bom) return;
			state.bomVersion = (r && r.current_version) || "";
			render_product(state);
		});
	}

	function open_dialog(state, row) {
		if (!state.bom && !row) {
			notify(__("Chọn sản phẩm (BOM) trước khi chọn tham số & tính giá."), "orange");
			return;
		}
		if (!alumglass.quotation || typeof alumglass.quotation.ItemParamDialog !== "function") {
			notify(__("Chưa nạp được hộp thoại tham số. Tải lại trang rồi thử lại."), "red");
			return;
		}
		const meta = state.meta || {};
		let child;
		if (row) {
			child = {
				doctype: "Quotation Item", name: "new-pricing-center",
				item_code: row.item_code || "", item_name: row.product_name || "",
				item_image: row.item_image || "", al_bom: row.al_bom || "",
				al_bom_version: row.al_bom_version || "",
				al_bom_vars: row.al_bom_vars || "{}", qty: Number(row.qty) || 1,
				uom: row.uom || state.uom || "",
			};
		} else {
			// Nền = kết quả vừa áp dụng (giữ kính theo vị trí / biến phụ /
			// override đã chọn trong hộp thoại), rồi ghi đè đúng các tham số
			// mà thanh nhanh đang quản lý.
			const appliedBase = state.applied
				&& (!state.bom || !state.applied.al_bom || state.applied.al_bom === state.bom)
				? state.applied : null;
			const vars = logic.build_quick_dialog_vars(appliedBase, {
				size_vars: quick_size_values(state),
				color: state.color || "",
			});
			child = {
				doctype: "Quotation Item", name: "new-pricing-center",
				item_code: meta.item_code || "", item_name: meta.item_name || meta.bom_name || state.bom,
				item_image: meta.item_image || "", al_bom: state.bom,
				al_bom_version: state.bomVersion || "",
				al_bom_vars: JSON.stringify(vars), qty: Number(state.qty) || 1,
				uom: state.uom || "",
			};
		}
		const dlg = new alumglass.quotation.ItemParamDialog(null, child, {
			standalone: true,
			parentName: "new-pricing-center",
			onApply: (payload) => apply_payload(state, payload, row ? row.id : ""),
		});
		dlg.show();
	}

	function apply_payload(state, payload, editId) {
		const p = payload || {};
		const bomChanged = !!(p.al_bom && p.al_bom !== state.bom);
		if (bomChanged) {
			state.bom = p.al_bom;
			set_control(state.controls.bom, p.al_bom);
			load_bom(state, p.al_bom);
			state.sync_applied_snapshot_bom = p.al_bom;
		}
		state.applied = p;
		state.applied_error = "";
		seed_color_names(state, p.bom_meta);
		// Đồng bộ tham số kích thước vào thanh nhanh
		const vars = p.vars || {};
		Object.keys(vars).forEach((k) => {
			if (state.quickControls[k]) {
				state.quickValues[k] = vars[k];
				if (state.quickControls[k].set_value) state.quickControls[k].set_value(vars[k]);
			}
		});
		if (vars.aluminum_color) {
			state.color = vars.aluminum_color;
			set_control(state.controls.color, state.color);
		}
		if (p.qty) {
			state.qty = Number(p.qty) || 1;
			set_control(state.controls.qty, state.qty);
		}
		// Chốt ảnh chụp tham số nhanh ĐÚNG lúc áp dụng để phát hiện cũ sau này.
		logic.attach_quick_snapshot(p, current_quick_snapshot(state));
		touch(state);
		render_quick_stats(state);
		render_product(state);
		const previewQty = Number(state.qty) > 0 ? Number(state.qty) : (Number(p.qty) || 1);
		const previewRow = logic.row_from_apply(p, { qty: previewQty, id: editId || "apply-preview" });
		if (editId) {
			const idx = state.rows.findIndex(r => r.id === editId);
			if (idx >= 0) {
				const next = logic.row_from_apply(p, { id: editId });
				state.rows[idx] = next;
				render_rows(state);
				render_totals(state);
				if (next.calc_status === "priced") {
					notify(__("Đã cập nhật dòng trong bảng với giá mới."), "blue");
				} else {
					notify(__("Đã cập nhật dòng nhưng trạng thái là «Cần kiểm tra»: {0} Bấm «Sửa» ở dòng đó để sửa tham số rồi áp dụng lại.",
						[next.note || __("xem ghi chú của dòng")]), "orange");
				}
				return;
			}
		}
		if (previewRow.calc_status === "priced") {
			notify(__("Đã tính giá xong nhưng kết quả CHƯA nằm trong bảng — bấm «+ Thêm dòng vào bảng» để đưa dòng vào bảng."), "blue");
		} else {
			notify(__("Kết quả cần kiểm tra: {0} Kết quả chưa nằm trong bảng — sửa tham số rồi bấm «Áp dụng vào dòng đang tính» lại.",
				[previewRow.note || __("xem mục Kết quả Preview")]), "orange");
		}
	}

	function add_row(state) {
		const p = state.applied;
		if (String(state.applied_error || "").trim()) {
			notify(state.applied_error, "orange");
			return;
		}
		const reason = logic.add_row_block_reason(p, current_quick_snapshot(state));
		if (reason) {
			notify(reason, "orange");
			return;
		}
		const qty = Number(state.qty) > 0 ? Number(state.qty) : (Number(p.qty) || 1);
		const row = logic.row_from_apply(p, { qty: qty });
		state.rows.push(row);
		touch(state);
		render_rows(state);
		render_totals(state);
		if (row.calc_status === "priced") {
			notify(__("Đã thêm dòng vào bảng."), "green");
		} else {
			notify(__("Đã thêm dòng vào bảng ở trạng thái «Cần kiểm tra»: {0} Mở «Sửa» của dòng để sửa tham số rồi bấm «Tính lại giá».",
				[row.note || __("xem ghi chú của dòng")]), "orange");
		}
	}

	// Tính lại KẾT QUẢ ĐANG TÍNH theo tham số nhanh hiện tại (không tự thêm
	// dòng) — dùng khi tham số đã đổi sau lần áp dụng.
	function recalc_applied(state) {
		if (state.applied_busy) return;
		const p = state.applied;
		if (!p) {
			notify(__("Chưa có kết quả tính giá — bấm «Chọn tham số & tính giá» để chọn tham số và tính giá trước."), "orange");
			return;
		}
		if (typeof frappe === "undefined" || typeof frappe.call !== "function") return;
		const bom = p.al_bom || state.bom || "";
		if (!bom) {
			notify(__("Chưa có BOM để tính lại giá. Chọn sản phẩm (BOM) rồi thử lại."), "orange");
			return;
		}
		state.applied_error = "";
		const snapshot = current_quick_snapshot(state);
		const mergedVars = logic.build_quick_dialog_vars(p, {
			size_vars: quick_size_values(state),
			color: state.color || "",
		});
		const qty = Number(state.qty) > 0 ? Number(state.qty) : (Number(p.qty) || 1);
		const itemCode = p.product_code || p.item_code || (state.meta && state.meta.item_code) || "";
		const itemName = p.item_name
			|| (state.meta && (state.meta.item_name || state.meta.bom_name)) || "";
		const params = {
			al_bom: bom,
			al_bom_version: p.al_bom_version || state.bomVersion || "",
			al_bom_vars: JSON.stringify(mergedVars),
			item_code: itemCode,
			item_name: itemName,
			parent: "new-pricing-center",
			parenttype: "Quotation",
			qty: qty,
			uom: state.uom || p.uom || "",
		};
		state.applied_busy = true;
		render_quick_stats(state);
		frappe.call({
			method: "alumglass.api.preview_bom",
			args: { quotation_item_name: "", params: JSON.stringify(params) },
			callback: (r) => {
				state.applied_busy = false;
				const result = r && r.message;
				if (result && result.async) {
					state.applied_error = __("BOM lớn đang tính trong nền — mở «Chọn tham số & tính giá» để tính xong rồi áp dụng lại.");
					render_quick_stats(state);
					notify(state.applied_error, "orange");
					return;
				}
				if (!result || typeof result !== "object") {
					state.applied_error = __("Không có kết quả tính giá. Kiểm tra tham số rồi bấm «Tính lại theo tham số mới».");
					render_quick_stats(state);
					notify(state.applied_error, "orange");
					return;
				}
				const variables = state.meta && state.meta.variables;
				const paramsText = logic.params_text_from_vars(mergedVars, variables);
				const next = logic.applied_from_preview(p, result, snapshot, {
					vars: mergedVars,
					qty: qty,
					params_text: paramsText,
				});
				state.applied = next;
				state.applied_error = "";
				touch(state);
				render_quick_stats(state);
				render_product(state);
				const row = logic.row_from_apply(next, { qty: qty, id: "recalc-preview" });
				if (row.calc_status === "priced") {
					notify(__("Đã tính lại giá theo tham số mới — bấm «+ Thêm dòng vào bảng» để thêm dòng."), "blue");
				} else {
					notify(__("Kết quả tính lại chưa dùng được: {0} Sửa tham số rồi bấm «Tính lại theo tham số mới» hoặc mở «Chọn tham số & tính giá» để chọn đủ tham số.",
						[row.note || __("xem mục Kết quả Preview")]), "orange");
				}
			},
			error: (err) => {
				state.applied_busy = false;
				state.applied_error = logic.server_error_message(err, __("Không tính lại được giá — kiểm tra mạng rồi thử lại."));
				render_quick_stats(state);
				notify(state.applied_error, "orange");
			},
		});
	}

	function recalc_rows(state) {
		if (state.busy) return;
		const rows = state.rows || [];
		if (!rows.length) {
			notify(__("Chưa có dòng nào để tính lại giá."), "orange");
			return;
		}
		state.busy = true;
		touch(state);
		const $btn = $(state.page.main).find('[data-action="recalc"]');
		$btn.prop("disabled", true).text(__("Đang tính lại..."));
		const original = rows.slice();
		let index = 0;
		const done = () => {
			state.busy = false;
			render_rows(state);
			render_totals(state);
			const t = logic.compute_totals(state.rows, state.vat_rate);
			if (t.unpriced_count > 0) {
				notify(__("Đã tính lại giá: {0} dòng đã tính giá, {1} dòng cần kiểm tra — mở «Sửa» của dòng cần kiểm tra để xem lý do rồi tính lại.",
					[t.priced_count, t.unpriced_count]), "orange");
			} else {
				notify(__("Đã tính lại giá cho {0} dòng trong bảng.", [t.priced_count]), "blue");
			}
		};
		const step = () => {
			if (index >= original.length) {
				done();
				return;
			}
			const row = original[index++];
			if (!row || !row.al_bom) {
				const updated = logic.row_with_result(row, null, {
					error: __("Dòng chưa chọn BOM — bấm «Sửa» ở dòng đó để chọn BOM rồi tính lại."),
				});
				replace_row(state, updated);
				step();
				return;
			}
			const params = {
				al_bom: row.al_bom,
				al_bom_version: row.al_bom_version || "",
				al_bom_vars: row.al_bom_vars || "{}",
				item_code: row.item_code || "",
				item_name: row.product_name || "",
				parent: "new-pricing-center",
				parenttype: "Quotation",
				qty: Number(row.qty) || 1,
				uom: row.uom || state.uom || "",
			};
			frappe.call({
				method: "alumglass.api.preview_bom",
				args: { quotation_item_name: "", params: JSON.stringify(params) },
				callback: (r) => {
					let updated;
					if (r && r.message) {
						updated = logic.row_with_result(row, r.message, {});
					} else {
						updated = logic.row_with_result(row, null, {
							error: __("Không có kết quả tính giá. Kiểm tra tham số rồi bấm «Tính lại giá»."),
						});
					}
					replace_row(state, updated);
					step();
				},
				error: (err) => {
					const updated = logic.row_with_result(row, null, {
						error: logic.server_error_message(err, __("Không tính lại được giá — kiểm tra mạng rồi thử lại.")),
					});
					replace_row(state, updated);
					step();
				},
			});
		};
		step();
	}

	function replace_row(state, updated) {
		const idx = state.rows.findIndex(r => r.id === updated.id);
		if (idx >= 0) state.rows[idx] = updated;
		render_rows(state);
		render_totals(state);
	}

	function save_draft(state, show_message) {
		sync_state_from_controls(state);
		try {
			localStorage.setItem(ns.DRAFT_KEY, logic.serialize_draft(state));
			state.dirty = false;
			hide_draft_banner(state);
			if (show_message) notify(__("Đã lưu nháp trang trên máy này."), "green");
		} catch (e) {
			notify(__("Không lưu được nháp trên trình duyệt (bộ nhớ trình duyệt bị chặn)."), "orange");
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
			<span>💾 ${esc(message)}</span>
			<button class="btn btn-xs btn-default" data-action="discard-draft">${__("Bỏ bản nháp")}</button>
		</div>`);
	}

	function hide_draft_banner(state) {
		$(state.page.main).find('[data-role="draft_banner"]').empty();
	}

	function discard_draft(state) {
		const reset = () => {
			try { localStorage.removeItem(ns.DRAFT_KEY); } catch (e) { /* bỏ qua */ }
			hide_draft_banner(state);
			state.bom = "";
			state.bomVersion = "";
			state.uom = "";
			state.meta = null;
			state.var_meta = null;
			state.quickValues = {};
			state.quickVarNames = [];
			state.qty = 1;
			state.color = "";
			state.color_names = {};
			state.color_name_checked = {};
			state.color_name_pending = {};
			state.applied = null;
			state.applied_busy = false;
			state.applied_error = "";
			state.sync_applied_snapshot_bom = "";
			state.rows = [];
			state.customer = "";
			state.quote_date = today_str();
			state.valid_till = "";
			state.note = "";
			state.vat_rate = 10;
			state.dirty = false;
			set_control(state.controls.bom, "");
			set_control(state.controls.customer, "");
			set_control(state.controls.quote_date, state.quote_date);
			set_control(state.controls.valid_till, "");
			set_control(state.controls.vat_rate, state.vat_rate);
			set_control(state.controls.quote_status, __("Nháp"));
			set_control(state.controls.quote_number, __("Tự động tạo khi lưu"));
			$(state.page.main).find('[data-role="quote_note"]').val("");
			render_all(state);
			notify(__("Đã bỏ bản nháp."), "blue");
		};
		const question = __("Bỏ bản nháp đã khôi phục và xoá dữ liệu đang điền trên trang?");
		if (typeof frappe.confirm === "function") frappe.confirm(question, reset);
		else if (typeof window !== "undefined" && typeof window.confirm === "function"
			&& window.confirm(question)) reset();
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
		state.quickValues = draft.quickValues || {};
		state.qty = draft.qty;
		state.color = draft.color;
		state.rows = draft.rows;
		state.applied = draft.applied;
		state.customer = draft.customer;
		state.quote_date = draft.quote_date || state.quote_date;
		state.valid_till = draft.valid_till;
		state.note = draft.note;
		state.vat_rate = draft.vat_rate;
		set_control(state.controls.customer, state.customer);
		set_control(state.controls.quote_date, state.quote_date);
		set_control(state.controls.valid_till, state.valid_till);
		set_control(state.controls.vat_rate, state.vat_rate);
		set_control(state.controls.bom, state.bom);
		set_control(state.controls.quote_status, __("Nháp"));
		set_control(state.controls.quote_number, __("Tự động tạo khi lưu"));
		$(state.page.main).find('[data-role="quote_note"]').val(state.note || "");
		show_draft_banner(state, draft.saved_at);
		if (state.bom) {
			frappe.call({
				method: "alumglass.api.get_variable_set_for_bom",
				args: { bom_code: state.bom },
				callback: (r) => {
					if (state.bom !== draft.bom) return;
					state.meta = r.message || {};
					seed_color_names(state, state.meta);
					if (!state.bomVersion) state.bomVersion = draft.bomVersion || "";
					render_quick_params(state);
					render_product(state);
					render_quick_stats(state);
					const itemCode = state.meta.item_code || "";
					if (itemCode && !state.uom) {
						frappe.db.get_value("Item", itemCode, "stock_uom", (it) => {
							if (state.bom !== draft.bom) return;
							state.uom = (it && it.stock_uom) || "";
						});
					}
				},
				error: (err) => {
					notify(logic.server_error_message(err,
						__("Không tải được thông tin BOM để khôi phục bản nháp. Kiểm tra mạng rồi tải lại trang, hoặc bấm «Bỏ bản nháp».")), "red");
				},
			});
		}
		render_product(state);
		render_quick_params(state);
		render_quick_stats(state);
		render_rows(state);
		render_totals(state);
		state.dirty = false;
	}

	function create_quotation(state) {
		if (state.busy) return;
		sync_state_from_controls(state);
		const error = logic.validate_before_create(state);
		if (error) {
			if (frappe.msgprint) frappe.msgprint({ title: __("Chưa thể tạo báo giá"), message: esc(error), indicator: "orange" });
			else notify(error, "orange");
			return;
		}
		const payload = logic.build_create_payload(state);
		state.busy = true;
		const $btn = $(state.page.main).find('[data-action="create-quote"]');
		$btn.prop("disabled", true).text(__("Đang tạo báo giá..."));
		frappe.call({
			method: "alumglass.api.pricing_center.create_quotation_from_rows",
			args: {
				customer: payload.customer,
				transaction_date: payload.transaction_date,
				valid_till: payload.valid_till,
				note: payload.note,
				vat_rate: payload.vat_rate,
				rows: JSON.stringify(payload.rows),
			},
			callback: (r) => {
				state.busy = false;
				$btn.prop("disabled", false).text(__("Lưu & tạo báo giá"));
				const name = r && r.message && r.message.quotation;
				if (!name) {
					notify(__("Chưa tạo được báo giá. Kiểm tra lại thông tin rồi thử lại."), "red");
					return;
				}
				try { localStorage.removeItem(ns.DRAFT_KEY); } catch (e) { /* bỏ qua */ }
				state.dirty = false;
				hide_draft_banner(state);
				notify(__("Đã tạo báo giá nháp {0}.", [name]), "green");
				if (typeof frappe.set_route === "function") {
					frappe.set_route("Form", "Quotation", name);
				} else {
					window.location.href = "/app/quotation/" + encodeURIComponent(name);
				}
			},
			error: (err) => {
				state.busy = false;
				$btn.prop("disabled", false).text(__("Lưu & tạo báo giá"));
				const message = logic.server_error_message(err, __("Chưa tạo được báo giá. Kiểm tra lại kết nối rồi thử lại."));
				if (frappe.msgprint) frappe.msgprint({ title: __("Chưa tạo được báo giá"), message: esc(message), indicator: "red" });
				else notify(message, "red");
			},
		});
	}

	// ══════════════════════════════════════════════════════════════════
	// Vòng đời trang Frappe
	// ══════════════════════════════════════════════════════════════════
	frappe.pages["pricing-center"] = frappe.pages["pricing-center"] || {};
	frappe.pages["pricing-center"].on_page_load = function (wrapper) {
		const page = frappe.ui.make_app_page({
			parent: wrapper,
			title: __("Tính giá nhanh"),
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
	};
})(frappe.pricing_center);
