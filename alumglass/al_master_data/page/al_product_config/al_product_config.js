// Trang "Cấu hình sản phẩm" (B8/Đ1) — CHỈ ĐỌC.
//
// Một sản phẩm (AL BOM) tham chiếu tới các khối cấu hình rời nhau. Trang gom
// chúng thành các khối trên một màn; mỗi khối có nút "Mở" nhảy đúng form.
//
// Nguyên tắc hiển thị:
//   · Danh sách khối, nhãn trường, đường dẫn Link, biến của BOM, dòng vật tư
//     đều do máy chủ trả từ metadata AL BOM/DocType — trang chỉ vẽ động,
//     ⛔ không viết cứng danh sách khối/trường/biến ở JS.
//   · Khối lỗi ⇒ viền cam + CÂU LỖI tiếng Việt + nút "Tải lại".
//     ⛔ Không im lặng bỏ khối — im lặng = nói dối là sản phẩm không có.
//   · Mọi chuỗi động đi qua `.text()` (⛔ innerHTML) để không phơi HTML.
//   · Trường Link hiện TÊN người-đọc-được (như control Link của ERPNext),
//     rê chuột thấy tên/mã, bấm mở đúng bản ghi; thiếu tên mới hiện mã.

frappe.provide("frappe.al_product_config");

frappe.al_product_config.PRODUCT_DOCTYPE = "AL BOM";
frappe.al_product_config.METHOD =
	"alumglass.api.product_config.get_product_config";

// ── Hàm thuần (không chạm DOM) — có test node riêng ────────────────────
function _al_text(value) {
	if (value === null || value === undefined) {
		return "";
	}
	if (Array.isArray(value)) {
		return value.length ? _al_text(value[0]) : "";
	}
	return String(value);
}

function _al_first_value(value) {
	return _al_text(value);
}

frappe.al_product_config.read_params = function (route_options) {
	const opts = route_options || {};
	let doctype = _al_first_value(opts.doctype).trim();
	const docname = (
		_al_first_value(opts.docname) || _al_first_value(opts.name)
	).trim();
	if (!doctype) {
		doctype = frappe.al_product_config.PRODUCT_DOCTYPE;
	}
	return { doctype: doctype, docname: docname };
};

// Chữ chính của một trường: ưu tiên tên người-đọc-được (`display`), không
// phải mã kỹ thuật; chỉ rơi về giá trị/mã khi máy chủ không có tên.
frappe.al_product_config.field_text = function (field) {
	const data = field || {};
	const keys = ["display", "title", "label", "value", "code", "name"];
	for (let i = 0; i < keys.length; i++) {
		const value = _al_text(data[keys[i]]);
		if (value !== "") {
			return value;
		}
	}
	return "";
};

// Chữ hiện khi rê chuột vào liên kết: tên trước, mã kèm sau nếu khác tên.
frappe.al_product_config.link_title = function (item) {
	const data = item || {};
	const display = _al_text(
		data.display || data.title || data.label || data.name || data.code
	);
	const code = _al_text(
		data.code || data.name || data.variable || data.var_name
	);
	if (!display) {
		return code;
	}
	if (code && code !== display) {
		return display + " · " + code;
	}
	return display;
};

// Nhãn trường hiển thị cho người đọc: thiếu nhãn trong metadata thì nói rõ
// trường chưa đặt tên, ⛔ phơi fieldname kỹ thuật.
frappe.al_product_config.field_label = function (field) {
	const data = field || {};
	const label = _al_text(data.label).trim();
	return label || __("Trường chưa đặt tên");
};

// Chuẩn hoá 1 dòng biến của BOM để vẽ (trạng thái thiếu/lỗi vẫn rõ ràng,
// không bịa giá trị).
frappe.al_product_config.variable_view = function (variable) {
	const data = variable || {};
	const var_name = _al_text(
		data.var_name || data.variable || data.name
	).trim();
	const label = _al_text(
		data.label || data.var_label || var_name || __("Chưa chọn biến")
	).trim();
	const raw_value =
		data.value !== undefined &&
		data.value !== null &&
		_al_text(data.value).trim() !== ""
			? data.value
			: data.default_value !== undefined &&
			  data.default_value !== null &&
			  _al_text(data.default_value).trim() !== ""
			? data.default_value
			: data.default;
	const value_text = _al_text(raw_value).trim();
	const value_source = _al_text(data.value_source).trim();
	const source_note = _al_text(data.source_note || data.source).trim();
	const required = !!(data.required || data.is_required);
	const link = _al_text(data.link || data.library_link).trim();
	return {
		label: label,
		var_name: var_name,
		group: _al_text(data.group || data.group_label).trim(),
		type_text: _al_text(
			data.type_label || data.type_display || data.var_type || data.type
		).trim(),
		required: required,
		required_text: required ? __("Có") : __("Không"),
		value_text: value_text,
		value_source: value_source,
		source_note: source_note,
		description: _al_text(data.description).trim(),
		link: link,
		hover_title: frappe.al_product_config.link_title({
			label: label,
			code: var_name,
		}),
		error: _al_text(data.error).trim(),
	};
};

frappe.al_product_config.card_state = function (block) {
	const data = block || {};
	const ok = !!data.ok;
	// Bốn trạng thái KHÁC NHAU, ⛔ gộp "chưa gắn" vào "không đọc được":
	// chưa gắn thì có việc phải làm (mở sản phẩm gắn vào), đọc lỗi thì thử lại.
	let state = data.state || (ok ? "ok" : "error");
	// Chỉ "đọc được"/"cảnh báo" mới đòi ok; "chưa gắn" thì ok=False là đúng.
	if ((state === "ok" || state === "warning") && !ok) {
		state = "error";
	}
	if (state === "empty" && ok) state = "ok";
	// Phòng thủ: payload cũ/thiếu state mà đọc được ⇒ coi là ok.
	if (!data.state && ok) state = "ok";
	const status = {
		ok: __("Đọc được"),
		warning: __("Đang ngừng dùng"),
		empty: __("Chưa gắn"),
		error: __("Không đọc được"),
	}[state] || __("Không đọc được");
	return {
		state: state,
		tone: state === "ok" ? "ok" : state,
		status: status,
		// Chỉ trạng thái LỖI mới có câu lỗi. "Đang ngừng dùng" và "Chưa gắn"
		// có câu riêng của chúng (detail / missing), ⛔ dán "Không đọc được".
		error:
			state === "error"
				? data.error || __("Không đọc được khối này.")
				: "",
		// "Chưa gắn" vẫn cần LÝ DO (vd hồ sơ biến: thiếu thì gợi ý hiện toàn bộ biến).
		note: state === "empty" ? data.error || "" : "",
		can_open: ok && !!data.link,
		fix_link: state === "empty" ? data.fix_link || "" : "",
		label: data.label || data.code || data.name || __("Chưa có"),
	};
};

// ── Vẽ trang ──────────────────────────────────────────────────────────
// Câu lỗi cho người dùng: ưu tiên câu server gửi (đã là tiếng Việt), chỉ
// dùng câu "mất mạng" khi thật sự không có phản hồi.
function _al_error_text(r) {
	try {
		const payload = r && r.responseJSON;
		const raw = payload && payload._server_messages;
		if (raw) {
			const first = JSON.parse(JSON.parse(raw)[0]);
			const msg = first && first.message;
			if (msg) {
				return $("<div>").html(msg).text();
			}
		}
	} catch (e) {
		// ⛔ để lỗi đọc câu server làm hỏng màn hình lỗi.
	}
	return __("Không kết nối được máy chủ — kiểm tra mạng rồi thử lại.");
}

// Liên kết nội bộ: href thật (chuột phải/Ctrl mở tab mới được) + bấm trái
// đi đúng route Desk. `title` hiện tên khi rê chuột như control Link.
function _al_nav_link(text, link, hover_title, extra_class) {
	const anchor = $('<a class="al-cfg-link">')
		.attr("href", link)
		.attr("title", hover_title || text)
		.text(text);
	if (extra_class) {
		anchor.addClass(extra_class);
	}
	anchor.on("click", function (event) {
		if (
			event.ctrlKey ||
			event.metaKey ||
			event.shiftKey ||
			event.which === 2
		) {
			return;
		}
		event.preventDefault();
		frappe.set_route(link);
	});
	return anchor;
}

function _al_render_field_value(container, field) {
	const text = frappe.al_product_config.field_text(field);
	if (field && field.link && text) {
		_al_nav_link(
			text,
			field.link,
			field.hover_title || frappe.al_product_config.link_title(field)
		).appendTo(container);
	} else {
		$('<span class="al-cfg-value-text">')
			.text(text || "—")
			.appendTo(container);
	}
}

function _al_render_fields(body, fields) {
	if (!Array.isArray(fields) || !fields.length) {
		return;
	}
	const wrap = $('<div class="al-cfg-fields">').appendTo(body);
	fields.forEach(function (field) {
		const row = $('<div class="al-cfg-field">').appendTo(wrap);
		$('<div class="al-cfg-field-label">')
			.text(frappe.al_product_config.field_label(field))
			.appendTo(row);
		const value = $('<div class="al-cfg-field-value">').appendTo(row);
		_al_render_field_value(value, field);
	});
}

function _al_render_variables(body, variables) {
	if (!Array.isArray(variables)) {
		return;
	}
	if (!variables.length) {
		$('<div class="al-cfg-hint">')
			.text(__("Bộ biến chưa có biến nào."))
			.appendTo(body);
		return;
	}
	const wrap = $('<div class="al-cfg-table-wrap">').appendTo(body);
	const table = $('<table class="al-cfg-table al-cfg-vars-table">').appendTo(
		wrap
	);
	const head_row = $("<tr>").appendTo($("<thead>").appendTo(table));
	[
		__("Nhóm"),
		__("Biến"),
		__("Kiểu"),
		__("Bắt buộc"),
		__("Mặc định / giá trị"),
		__("Nguồn"),
	].forEach(function (title) {
		$("<th>").text(title).appendTo(head_row);
	});
	const tbody = $("<tbody>").appendTo(table);
	variables.forEach(function (raw) {
		const view = frappe.al_product_config.variable_view(raw);
		const tr = $("<tr>").appendTo(tbody);
		if (view.error) {
			tr.addClass("is-error");
		}
		$("<td>").text(view.group || "—").appendTo(tr);

		const name_cell = $("<td>").appendTo(tr);
		if (view.link) {
			_al_nav_link(view.label, view.link, view.hover_title).appendTo(
				name_cell
			);
		} else {
			$('<div class="al-cfg-var-label">')
				.text(view.label)
				.appendTo(name_cell);
		}
		if (view.var_name && view.var_name !== view.label) {
			$('<div class="al-cfg-var-name">')
				.text(view.var_name)
				.appendTo(name_cell);
		}
		if (view.description) {
			$('<div class="al-cfg-var-desc">')
				.text(view.description)
				.appendTo(name_cell);
		}
		if (view.error) {
			$('<div class="al-cfg-card-child-error">')
				.text(view.error)
				.appendTo(name_cell);
		}

		$("<td>").text(view.type_text || "—").appendTo(tr);
		$("<td>").text(view.required_text).appendTo(tr);

		const value_cell = $("<td>").appendTo(tr);
		$("<div>").text(view.value_text || "—").appendTo(value_cell);
		if (view.value_source) {
			$('<div class="al-cfg-var-source">')
				.text(view.value_source)
				.appendTo(value_cell);
		}
		$("<td>")
			.text(view.source_note || view.value_source || "—")
			.appendTo(tr);
	});
}

function _al_render_tables(body, tables) {
	if (!Array.isArray(tables) || !tables.length) {
		return;
	}
	tables.forEach(function (table) {
		const rows = table.rows || [];
		if (!rows.length) {
			return;
		}
		const details = $('<details class="al-cfg-details">').appendTo(body);
		$("<summary>")
			.text(
				(table.label || __("Chi tiết")) +
					" · " +
					__("{0} dòng", [rows.length])
			)
			.appendTo(details);
		const wrap = $('<div class="al-cfg-table-wrap">').appendTo(details);
		const tbl = $('<table class="al-cfg-table al-cfg-data-table">').appendTo(
			wrap
		);
		const columns =
			table.columns ||
			((rows[0] && rows[0].fields) || []).map(function (f) {
				return { fieldname: f.fieldname, label: f.label };
			});
		const head_row = $("<tr>").appendTo($("<thead>").appendTo(tbl));
		$("<th>").text("#").appendTo(head_row);
		columns.forEach(function (column) {
			$("<th>")
				.text(frappe.al_product_config.field_label(column))
				.appendTo(head_row);
		});
		const tbody = $("<tbody>").appendTo(tbl);
		rows.forEach(function (row) {
			const tr = $("<tr>").appendTo(tbody);
			$("<td>").text(row.idx === undefined ? "" : row.idx).appendTo(tr);
			const by_name = {};
			(row.fields || []).forEach(function (field) {
				if (field && field.fieldname) {
					by_name[field.fieldname] = field;
				}
			});
			columns.forEach(function (column) {
				const cell = $("<td>").appendTo(tr);
				_al_render_field_value(cell, by_name[column.fieldname] || {});
			});
		});
	});
}

function _al_render_prompt(state) {
	const body = state.page.body;
	body.empty();
	const box = $('<div class="al-cfg-empty">').appendTo(body);
	$('<div class="al-cfg-empty-title">')
		.text(__("Chọn một sản phẩm để xem cấu hình"))
		.appendTo(box);
	$('<div class="al-cfg-empty-text">')
		.text(
			__(
				"Chọn sản phẩm (BOM) ở ô phía trên. Trang sẽ gom các khối " +
					"cấu hình của sản phẩm (bộ biến, bộ phụ kiện, mẫu tính " +
					"giá, hồ sơ biến, quy tắc đang dùng…) về một chỗ."
			)
		)
		.appendTo(box);
}

function _al_render_message(state, message) {
	const body = state.page.body;
	body.empty();
	$('<div class="al-cfg-loading">').text(message).appendTo(body);
}

function _al_render_failure(state, message) {
	const body = state.page.body;
	body.empty();
	const card = $('<div class="al-cfg-card is-error al-cfg-card-wide">')
		.appendTo(body);
	$('<div class="al-cfg-card-title">')
		.text(__("Không tải được trang"))
		.appendTo(card);
	$('<div class="al-cfg-card-error">').text(message).appendTo(card);
	const actions = $('<div class="al-cfg-card-actions">').appendTo(card);
	$('<button class="btn btn-xs btn-default">')
		.text(__("Tải lại"))
		.on("click", function () {
			_al_reload(state);
		})
		.appendTo(actions);
}

function _al_render_children(body, children) {
	if (!Array.isArray(children) || !children.length) {
		return;
	}
	const list = $('<ul class="al-cfg-card-list">').appendTo(body);
	children.forEach(function (child) {
		const item = $("<li>").appendTo(list);
		const label = child.label || child.code || child.name || "";
		if (child.link) {
			_al_nav_link(
				label,
				child.link,
				child.hover_title || frappe.al_product_config.link_title(child)
			).appendTo(item);
		} else {
			$('<span class="al-cfg-card-child-muted">')
				.text(label || __("Không đọc được"))
				.appendTo(item);
		}
		if (!child.link && child.error) {
			$('<span class="al-cfg-card-child-error">')
				.text(child.error)
				.appendTo(item);
		}
	});
}

function _al_make_card(state, block) {
	const data = block || {};
	const st = frappe.al_product_config.card_state(data);
	const card = $('<div class="al-cfg-card">').addClass(
		st.tone === "ok"
			? "is-ok"
			: st.tone === "empty"
			? "is-empty"
			: st.tone === "warning"
			? "is-warn"
			: "is-error"
	);
	const has_rich =
		(Array.isArray(data.fields) && data.fields.length) ||
		(Array.isArray(data.variables) && data.variables.length) ||
		(Array.isArray(data.tables) && data.tables.length);
	if (has_rich) {
		card.addClass("is-rich");
	}

	const head = $('<div class="al-cfg-card-head">').appendTo(card);
	$('<div class="al-cfg-card-title">')
		.text(data.title || "")
		.appendTo(head);
	$('<span class="al-cfg-card-status">')
		.addClass(
			st.tone === "ok"
				? "is-ok"
				: st.tone === "empty"
				? "is-empty"
				: st.tone === "warning"
				? "is-warn"
				: "is-error"
		)
		.text(st.status)
		.appendTo(head);

	const body = $('<div class="al-cfg-card-body">').appendTo(card);
	if (st.tone === "ok" || st.tone === "warning") {
		const label = $('<div class="al-cfg-card-label">').appendTo(body);
		if (data.link) {
			_al_nav_link(
				st.label,
				data.link,
				data.hover_title || frappe.al_product_config.link_title(data)
			).appendTo(label);
		} else {
			label.text(st.label);
		}
		if (data.code && data.code !== st.label) {
			$('<div class="al-cfg-card-code">').text(data.code).appendTo(body);
		}
		if (data.detail) {
			$('<div class="al-cfg-card-detail">').text(data.detail).appendTo(body);
		}
	} else {
		if (st.error) {
			$('<div class="al-cfg-card-error">').text(st.error).appendTo(body);
		}
		if (st.note) {
			$('<div class="al-cfg-card-detail">').text(st.note).appendTo(body);
		}
	}
	// Nội dung động do máy chủ trả theo metadata: trường, biến, bảng con.
	_al_render_fields(body, data.fields || []);
	_al_render_variables(body, data.variables);
	_al_render_tables(body, data.tables || []);
	// Khối nhiều bản ghi (quy tắc) vẫn hiện các mục đọc được bên cạnh câu lỗi.
	_al_render_children(body, data.children || []);

	const actions = $('<div class="al-cfg-card-actions">').appendTo(card);
	if (st.can_open) {
		$('<button class="btn btn-xs btn-default">')
			.text(__("Mở"))
			.on("click", function () {
				frappe.set_route(data.link);
			})
			.appendTo(actions);
	}
	if (st.fix_link) {
		// "Chưa gắn" ⇒ việc phải làm là mở sản phẩm để gắn, ⛔ "Tải lại".
		$('<button class="btn btn-xs btn-primary">')
			.text(__("Mở sản phẩm để gắn"))
			.on("click", function () {
				frappe.set_route(st.fix_link);
			})
			.appendTo(actions);
	}
	if (st.state === "error") {
		$('<button class="btn btn-xs btn-default">')
			.text(__("Tải lại"))
			.on("click", function () {
				_al_reload(state);
			})
			.appendTo(actions);
	}
	if (!actions.children().length) {
		actions.remove();
	}

	return card;
}

function _al_find_product_block(blocks) {
	for (let i = 0; i < blocks.length; i++) {
		if (blocks[i] && blocks[i].key === "product") {
			return blocks[i];
		}
	}
	return blocks[0] || {};
}

function _al_render_blocks(state, payload) {
	const data = payload || {};
	const body = state.page.body;
	body.empty();

	const blocks = data.blocks || [];
	const product = _al_find_product_block(blocks);

	const head = $('<div class="al-cfg-head">').appendTo(body);
	$('<div class="al-cfg-head-title">')
		.text(product.label || data.docname || "")
		.appendTo(head);
	if (product.code && product.code !== product.label) {
		$('<div class="al-cfg-head-code">').text(product.code).appendTo(head);
	}
	$('<div class="al-cfg-head-read-at">')
		.text(
			data.read_at_display
				? __("Đọc lúc {0}", [data.read_at_display])
				: __("Vừa đọc xong")
		)
		.appendTo(head);
	$('<button class="btn btn-xs btn-default al-cfg-head-reload">')
		.text(__("Tải lại"))
		.on("click", function () {
			_al_reload(state);
		})
		.appendTo(head);

	const grid = $('<div class="al-cfg-grid">').appendTo(body);
	blocks.forEach(function (block) {
		grid.append(_al_make_card(state, block));
	});
}

// ── Nạp dữ liệu ───────────────────────────────────────────────────────
function _al_reload(state) {
	const docname =
		state.docname ||
		(state.bom_field && state.bom_field.get_value()) ||
		"";
	_al_load(state, {
		doctype: frappe.al_product_config.PRODUCT_DOCTYPE,
		docname: docname,
	});
}

function _al_load(state, params) {
	if (!params.docname) {
		state.docname = "";
		state.loading = false;
		if (state.bom_field && state.bom_field.get_value()) {
			state.bom_field.set_value("");
		}
		_al_render_prompt(state);
		return;
	}

	state.docname = params.docname;
	state.loading = true;
	_al_render_message(state, __("Đang đọc cấu hình sản phẩm…"));

	frappe.call({
		method: frappe.al_product_config.METHOD,
		args: { doctype: params.doctype, docname: params.docname },
		callback: function (r) {
			// Người dùng đã chọn sản phẩm khác ⇒ bỏ phản hồi cũ.
			if (state.docname !== params.docname) {
				return;
			}
			state.loading = false;
			if (!r || !r.message) {
				_al_render_failure(
					state,
					__("Không tải được cấu hình sản phẩm — vui lòng thử lại.")
				);
				return;
			}
			if (state.bom_field.get_value() !== params.docname) {
				state.bom_field.set_value(params.docname);
			}
			_al_render_blocks(state, r.message);
		},
		error: function (r) {
			if (state.docname !== params.docname) {
				return;
			}
			state.loading = false;
			_al_render_failure(state, _al_error_text(r));
		},
	});
}

frappe.pages["al-product-config"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("Cấu hình sản phẩm"),
		single_column: true,
	});

	const state = { page: page, docname: "", loading: false };
	wrapper.al_product_config = state;

	state.bom_field = page.add_field({
		fieldname: "bom",
		label: __("Sản phẩm"),
		fieldtype: "Link",
		options: frappe.al_product_config.PRODUCT_DOCTYPE,
		placeholder: __("Chọn sản phẩm cần xem cấu hình"),
		change: function () {
			const name = state.bom_field.get_value();
			if (!name || name === state.docname) {
				return;
			}
			// `frappe.set_route(route, options)` ⛔ nhận options như tham số
			// thứ hai — Frappe coi đó là một đoạn route ⇒ URL hỏng. Gán
			// `frappe.route_options` TRƯỚC khi đổi route.
			frappe.route_options = {
				doctype: frappe.al_product_config.PRODUCT_DOCTYPE,
				docname: name,
			};
			frappe.set_route("al-product-config");
		},
	});

	_al_load(
		state,
		frappe.al_product_config.read_params(frappe.route_options)
	);
};

frappe.pages["al-product-config"].on_page_show = function (wrapper) {
	const state = wrapper.al_product_config;
	if (!state || state.loading) {
		return;
	}
	if (!frappe.al_product_config.read_params(frappe.route_options).docname) {
		return;
	}
	// Quay lại trang (vd sửa bộ BOM rồi Back) ⇒ nạp LẠI, ⛔ hiện số cũ.
	_al_load(
		state,
		frappe.al_product_config.read_params(frappe.route_options)
	);
};
