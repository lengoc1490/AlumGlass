// Test Node thuần cho logic trang "Tính giá nhanh" (pricing-center).
//
// Phần vẽ DOM không test ở đây (cần trình duyệt); các hàm thuần quyết định
// tiền/trạng thái/chặn tạo báo giá được phủ kỹ vì sai ở đó là lệch tiền.
//
// Chạy:
//   cd ~/myfrappe/apps/alumglass
//   node alumglass/tests/js/test_pricing_center.js
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.frappe = {
	pages: {},
	provide: function (namespace) {
		const parts = String(namespace).split(".");
		if (parts[0] === "frappe") parts.shift();
		let obj = global.frappe;
		parts.forEach(function (part) {
			if (!obj[part]) obj[part] = {};
			obj = obj[part];
		});
	},
};
global.__ = function (message, args) {
	let out = String(message);
	if (args && args.length !== undefined) {
		out = out.replace(/\{(\d+)\}/g, function (m, i) {
			return args[Number(i)] === undefined ? m : String(args[Number(i)]);
		});
	}
	return out;
};
// Hàm thuần extract_preview_totals nằm ở lõi dialog dùng chung — nạp bản thu gọn
// (chỉ cần đúng hàm này; phần DOM của lõi không chạy trong test này).
global.alumglass = {
	quotation: {
		extract_preview_totals: function (result) {
			const r = result || {};
			const num = function (v) {
				if (v === undefined || v === null || String(v).trim() === "") return null;
				const n = Number(v);
				return isFinite(n) ? n : null;
			};
			const ct = r.cost_template || {};
			let gia_ban = num(r.gia_ban);
			if (gia_ban === null) gia_ban = num(ct.GIA_BAN);
			let gia_vat = num(r.gia_vat);
			if (gia_vat === null) gia_vat = num(ct.GIA_VAT);
			let weight = num(r.total_weight);
			if (weight === null) {
				weight = 0;
				(r.lines || []).forEach(function (ln) {
					const w = num(ln && ln.weight_per_unit);
					const hasW = ln && (ln.has_weight === undefined ? (w || 0) > 0 : !!ln.has_weight);
					if (!hasW || w === null || w <= 0) return;
					const qty = num(ln.total_qty) !== null ? num(ln.total_qty) : (num(ln.qty) || 0);
					weight += qty * w;
				});
				weight = Math.round(weight * 100) / 100;
			}
			return {
				gia_ban: gia_ban === null ? 0 : gia_ban,
				gia_vat: gia_vat === null ? (gia_ban === null ? 0 : gia_ban) : gia_vat,
				weight_kg: weight || 0,
			};
		},
	},
};

global.frappe.pages["pricing-center"] = {};

const PAGE_JS = path.join(
	__dirname, "..", "..", "al_selling", "page", "pricing_center", "pricing_center.js"
);
vm.runInThisContext(fs.readFileSync(PAGE_JS, "utf8"), { filename: PAGE_JS });
const logic = global.frappe.pricing_center.logic;

// Metadata máy chủ trả (variable_roles/variable_keys) dùng cho các ca logic.
const SIZE_META = {
	variable_roles: {
		width: { var_name: "W_mm", label: "Chiều rộng (mm)", unit: "mm" },
		height: { var_name: "H_mm", label: "Chiều cao (mm)", unit: "mm" },
	},
};
const QUICK_META = {
	variable_roles: {
		width: { var_name: "W_mm", label: "Chiều rộng (mm)", unit: "mm" },
		height: { var_name: "H_mm", label: "Chiều cao (mm)", unit: "mm" },
		color: { var_name: "aluminum_color", label: "Màu nhôm", unit: "" },
	},
	variable_keys: {
		brand: "_brand",
		profile_system: "_profile_system",
		accessory_set: "_accessory_set",
		accessory_brand: "_accessory_brand",
		cost_template: "_cost_template",
		glass_override: "glass_master",
		glass_map: "glass_master_map",
		color_map: "color_master_map",
		extra_vars: "extra_vars",
	},
};

let passed = 0;
const failed = [];
function test(name, fn) {
	try {
		fn();
		passed += 1;
		console.log("ok - " + name);
	} catch (err) {
		failed.push(name);
		console.log("FAIL - " + name + ": " + (err && err.message ? err.message : err));
	}
}

const SAMPLE_RESULT = {
	lines: [
		{ qty: 2, total_qty: 2, has_weight: 1, weight_per_unit: 1.5, unit_price: 100, line_total: 200 },
	],
	gia_ban: 1000000,
	gia_vat: 1100000,
};

test("row_from_apply: tính khối lượng theo tỉ lệ số lượng + thành tiền chưa VAT", function () {
	const row = logic.row_from_apply({
		item_name: "Cửa nhôm", product_code: "SP-01", al_bom: "BOM-1", qty: 2,
		price_before_vat: 500000,
		totals: { gia_ban: 500000, weight_kg: 12.5 },
		result: SAMPLE_RESULT,
		result_json: JSON.stringify(SAMPLE_RESULT),
		params_text: "Rộng: 1200 mm",
	}, { qty: 4 });
	assert.strictEqual(row.calc_status, "priced");
	assert.strictEqual(row.unit_price, 500000);
	assert.strictEqual(row.amount, 2000000);
	assert.strictEqual(row.weight_kg, 25);
	assert.strictEqual(row.note, "");
});

test("row_from_apply: thiếu kết quả tính giá ⇒ Cần kiểm tra kèm lối xử lý", function () {
	const row = logic.row_from_apply({ item_name: "X", qty: 1, price_before_vat: 100 });
	assert.strictEqual(row.calc_status, "error");
	assert(row.note.indexOf("Chọn tham số & tính giá") !== -1, "phải chỉ lối xử lý");
});

test("row_from_apply: kết quả có nhưng giá 0 ⇒ Cần kiểm tra, không đánh dấu đã tính giá", function () {
	const row = logic.row_from_apply({
		item_name: "X", qty: 1, price_before_vat: 0, totals: { gia_ban: 0 }, result: SAMPLE_RESULT,
	});
	assert.strictEqual(row.calc_status, "error");
	assert(row.note.indexOf("bảng giá") !== -1, "phải nhắc kiểm tra bảng giá/mẫu tính giá");
});

test("row_from_apply: kết quả có lỗi/cảnh báo ⇒ Cần kiểm tra kèm lý do, ⛔ giữ giá cũ", function () {
	// R7: kết quả có lỗi/cảnh báo thì KHÔNG được đánh dấu "Đã tính giá".
	const result = Object.assign({}, SAMPLE_RESULT, { errors: [{ message: "Vượt khổ kính" }] });
	const row = logic.row_from_apply({ qty: 1, price_before_vat: 1000, result });
	assert.strictEqual(row.calc_status, "error");
	assert(row.note.indexOf("Vượt khổ kính") !== -1, "phải nêu lý do lỗi");
	assert.strictEqual(row.unit_price, 0);
	assert.strictEqual(row.amount, 0);
	assert.strictEqual(row.price_before_vat, 0);
});

test("row_with_result: cập nhật giá/khối lượng khi tính lại thành công", function () {
	const row = { id: "r1", qty: 3, calc_status: "error", note: "cũ" };
	const next = logic.row_with_result(row, SAMPLE_RESULT, {});
	assert.strictEqual(next.calc_status, "priced");
	assert.strictEqual(next.unit_price, 1000000);
	assert.strictEqual(next.amount, 3000000);
	assert.strictEqual(next.weight_kg, 3);
	assert.strictEqual(next.note, "");
});

test("row_with_result: BOM lớn chạy nền ⇒ Cần kiểm tra + lối xử lý", function () {
	const next = logic.row_with_result({ id: "r1", qty: 1 }, { async: true, job_id: "J1" }, {});
	assert.strictEqual(next.calc_status, "error");
	assert(next.note.indexOf("Chọn tham số & tính giá") !== -1);
});

test("compute_totals: chỉ cộng dòng đã tính giá + VAT trên tổng tiền hàng", function () {
	// R7: dòng Cần kiểm tra không được cộng vào tổng (kể cả SL/khối lượng).
	const t = logic.compute_totals([
		{ qty: 2, weight_kg: 10, amount: 2000000, calc_status: "priced" },
		{ qty: 1, weight_kg: 3.5, amount: 500000, calc_status: "priced" },
		{ qty: 1, weight_kg: 99, amount: 999999, calc_status: "error" },
	], 10);
	assert.strictEqual(t.total_qty, 3);
	assert.strictEqual(t.total_weight, 13.5);
	assert.strictEqual(t.total_amount, 2500000);
	assert.strictEqual(t.vat_amount, 250000);
	assert.strictEqual(t.grand_total, 2750000);
	assert.strictEqual(t.priced_count, 2);
	assert.strictEqual(t.unpriced_count, 1);
});

test("row_with_result: lỗi khi tính lại ⇒ xoá giá cũ, Cần kiểm tra kèm lý do", function () {
	// R7: dòng đang priced tính lại bị lỗi thì ⛔ giữ giá cũ.
	const row = {
		id: "r1", qty: 2, unit_price: 500000, amount: 1000000,
		price_before_vat: 500000, calc_status: "priced", weight_kg: 5,
	};
	const next = logic.row_with_result(row, { errors: [{ message: "Thiếu quy cách kính" }] }, {});
	assert.strictEqual(next.calc_status, "error");
	assert.strictEqual(next.unit_price, 0);
	assert.strictEqual(next.amount, 0);
	assert.strictEqual(next.price_before_vat, 0);
	assert.strictEqual(next.weight_kg, 0);
	assert(next.note.indexOf("Thiếu quy cách kính") !== -1);
	// và tổng tiền không còn dính dòng đó
	const t = logic.compute_totals([next], 10);
	assert.strictEqual(t.total_amount, 0);
	assert.strictEqual(t.unpriced_count, 1);
});

test("quick_param_label: không lặp đơn vị (mm), đơn vị lấy từ metadata", function () {
	// Y4: nhãn đã có đơn vị thì giữ nguyên.
	assert.strictEqual(logic.quick_param_label("Chiều rộng (mm)", { ui_unit: "mm" }), "Chiều rộng (mm)");
	assert.strictEqual(logic.quick_param_label("Chiều cao lắp đặt (m)", { ui_unit: "m" }), "Chiều cao lắp đặt (m)");
	assert.strictEqual(logic.quick_param_label("Số cánh", {}), "Số cánh");
	// Metadata có đơn vị ⇒ bổ sung; thiếu metadata ⇒ trả nhãn trơn (trung tính).
	assert.strictEqual(logic.quick_param_label("Chiều rộng", { ui_unit: "mm" }), "Chiều rộng (mm)");
	assert.strictEqual(logic.quick_param_label("Chiều rộng"), "Chiều rộng");
});

test("draft_time_text: giờ phút + ngày tháng năm, rỗng khi thiếu/hỏng", function () {
	const text = logic.draft_time_text("2026-12-15T08:05:00");
	assert(text.indexOf("08:05") !== -1 && text.indexOf("15/12/2026") !== -1);
	assert.strictEqual(logic.draft_time_text(""), "");
	assert.strictEqual(logic.draft_time_text("không phải ngày"), "");
});

test("validate_before_create: thiếu ngày báo giá ⇒ chặn, không im lặng", function () {
	// R5: trường bắt buộc không được để trống âm thầm.
	const msg = logic.validate_before_create({
		customer: "KH-1", rows: [{ calc_status: "priced" }], quote_date: "",
	});
	assert.strictEqual(msg, "Chọn ngày báo giá trước khi tạo báo giá.");
});

test("compute_totals: VAT ngoài 0–100 báo lỗi, không âm thầm kẹp", function () {
	const rows = [{ amount: 1000, calc_status: "priced" }];
	assert.strictEqual(logic.compute_totals(rows, "").vat_amount, 0);
	const neg = logic.compute_totals(rows, -5);
	assert.strictEqual(neg.vat_valid, false);
	assert.strictEqual(neg.vat_rate, -5);
	assert.strictEqual(neg.vat_amount, 0);
	const over = logic.compute_totals(rows, 200);
	assert.strictEqual(over.vat_valid, false);
	assert.strictEqual(over.vat_rate, 200);
	assert.strictEqual(over.vat_amount, 0);
	assert.strictEqual(over.grand_total, 1000);
	assert.strictEqual(logic.vat_error(200), "Thuế VAT phải nằm trong khoảng 0 đến 100%. Sửa lại ô VAT rồi thử lại.");
	assert(logic.vat_error(10) === "");
	const state = {
		customer: "KH-1", rows: [{ calc_status: "priced" }],
		quote_date: "2026-12-15", vat_rate: 150,
	};
	assert.strictEqual(logic.validate_before_create(state), logic.vat_error(150));
});

test("validate_before_create: thiếu khách hàng ⇒ đúng câu mockup", function () {
	const msg = logic.validate_before_create({
		customer: "", rows: [{ calc_status: "priced" }],
	});
	assert.strictEqual(msg, "Chọn khách hàng trước khi tạo báo giá.");
});

test("validate_before_create: còn dòng cần kiểm tra ⇒ nêu số dòng + đúng nút thật", function () {
	const msg = logic.validate_before_create({
		customer: "KH-1",
		rows: [{ calc_status: "priced" }, { calc_status: "error", calc_attempted: true, item_code: "SP-02", product_name: "Cửa sổ" }],
	});
	assert.strictEqual(msg,
		"Dòng 2 (SP-02 — Cửa sổ) đang lỗi tính giá — mở dòng đó rồi bấm «Tính lại» hoặc «Chọn tham số & tính giá», hoặc «Xoá sản phẩm» nếu không cần.");
	assert(msg.indexOf("«Sửa»") === -1, "⛔ nhắc nút «Sửa» không tồn tại");
	const msg2 = logic.validate_before_create({
		customer: "KH-1",
		rows: [{ calc_status: "priced" }, { calc_status: "unpriced" }],
	});
	assert.strictEqual(msg2,
		"Dòng 2 (sản phẩm) chưa tính giá — mở dòng đó rồi bấm «Tính lại» hoặc «Chọn tham số & tính giá», hoặc «Xoá sản phẩm» nếu không cần.");
});

test("validate_before_create: bảng rỗng bị chặn kèm lối xử lý", function () {
	const msg = logic.validate_before_create({ customer: "KH-1", rows: [] });
	assert(msg && msg.indexOf("Chưa có dòng") !== -1, "thiếu câu nhắc thêm dòng");
	assert(msg.indexOf("«+ Thêm dòng vào bảng»") !== -1, msg);
});

test("validate_before_create: ngày hiệu lực trước ngày báo giá bị chặn", function () {
	const msg = logic.validate_before_create({
		customer: "KH-1", rows: [{ calc_status: "priced" }],
		quote_date: "2026-12-15", valid_till: "2026-12-01",
	});
	assert(msg && msg.indexOf("Ngày hiệu lực") !== -1);
});

test("validate_before_create: hợp lệ ⇒ rỗng", function () {
	const msg = logic.validate_before_create({
		customer: "KH-1", rows: [{ calc_status: "priced" }],
		quote_date: "2026-12-15", valid_till: "2026-12-30",
	});
	assert.strictEqual(msg, "");
});

test("build_create_payload: gửi đúng cấu trúc dòng cho API tạo báo giá", function () {
	const payload = logic.build_create_payload({
		customer: " KH-1 ", quote_date: "2026-12-15", valid_till: "2026-12-30",
		note: "Ghi chú", vat_rate: 8,
		rows: [{
			item_code: "SP-1", product_name: "Cửa", product_code: "SP-1",
			params_text: "Rộng: 1200", qty: 2, unit_price: 100, price_before_vat: 100,
			weight_kg: 3, amount: 200, calc_status: "priced",
			al_bom: "BOM-1", al_bom_version: "V1", al_bom_vars: '{"W_mm":1200}',
			al_bom_result: "{}", result: SAMPLE_RESULT,
		}],
	});
	assert.strictEqual(payload.customer, "KH-1");
	assert.strictEqual(payload.vat_rate, 8);
	assert.strictEqual(payload.rows.length, 1);
	assert.strictEqual(payload.rows[0].price_before_vat, 100);
	assert.strictEqual(payload.rows[0].al_bom_vars, '{"W_mm":1200}');
	assert.strictEqual(payload.rows[0].result, SAMPLE_RESULT);
});

test("build_create_payload: dùng enum_labels máy chủ dịch Select trong params_text", function () {
	const payload = logic.build_create_payload({
		customer: "KH-1",
		meta: { variables: [
			{ var_name: "aluminum_surface", var_label: "Bề mặt hoàn thiện", var_type: "Select" },
		] },
		enum_labels: { CUSTOM_FINISH: "Hoàn thiện riêng" },
		technical_param_keys: ["_brand"],
		rows: [{
			item_code: "SP-1", product_name: "Cửa", product_code: "SP-1",
			params_text: "aluminum_surface: CUSTOM_FINISH", qty: 1,
			calc_status: "priced", al_bom_vars: "{}",
		}],
	});
	assert.strictEqual(payload.rows[0].params_text, "Bề mặt hoàn thiện: Hoàn thiện riêng");
});

test("row_with_result: không có kết quả ⇒ câu dùng đúng nhãn nút «Tính lại»", function () {
	const next = logic.row_with_result({ id: "r1", qty: 1 }, null, {});
	assert(next.note.indexOf("bấm «Tính lại»") !== -1, next.note);
	assert(next.note.indexOf("Tính lại giá") === -1, next.note);
});

test("serialize/normalize draft: nháp hỏng trả null, nháp thiếu trường an toàn", function () {
	assert.strictEqual(logic.normalize_draft("{not json"), null);
	assert.strictEqual(logic.normalize_draft("null"), null);
	const d = logic.normalize_draft(JSON.stringify({ bom: "BOM-1" }));
	assert.strictEqual(d.bom, "BOM-1");
	assert.strictEqual(d.qty, 1);
	// Thiếu thuế suất ⇒ để trống (null), ⛔ tự đoán 10%; thiếu số ngày ⇒ 0, ⛔ 30.
	assert.strictEqual(d.vat_rate, null);
	assert.strictEqual(d.validity_days, 0);
	assert.deepStrictEqual(d.rows, []);
	const roundtrip = logic.normalize_draft(logic.serialize_draft({
		bom: "BOM-2", qty: 3, rows: [{ id: "r1" }], customer: "KH-2", vat_rate: 8,
	}));
	assert.strictEqual(roundtrip.bom, "BOM-2");
	assert.strictEqual(roundtrip.qty, 3);
	assert.strictEqual(roundtrip.rows.length, 1);
	assert.strictEqual(roundtrip.customer, "KH-2");
	assert.strictEqual(roundtrip.vat_rate, 8);
});

test("server_error_message: lấy câu tiếng Việt, che traceback/mã kỹ thuật", function () {
	const err = {
		_server_messages: JSON.stringify([JSON.stringify({
			message: "Chọn khách hàng trước khi tạo báo giá.",
		})]),
	};
	assert.strictEqual(logic.server_error_message(err, "fb"), "Chọn khách hàng trước khi tạo báo giá.");
	assert.strictEqual(
		logic.server_error_message({ message: "Traceback (most recent call last): frappe.get_doc" }, "fb"),
		"fb"
	);
	assert.strictEqual(logic.server_error_message(null, "fb"), "fb");
});

test("safe_image_url: chặn đường dẫn rỗng, thêm tiền tố gốc cho ảnh tương đối", function () {
	assert.strictEqual(logic.safe_image_url(""), "");
	assert.strictEqual(logic.safe_image_url("/files/a.png"), "/files/a.png");
	assert.strictEqual(logic.safe_image_url("https://cdn/a.png"), "https://cdn/a.png");
	assert.strictEqual(logic.safe_image_url("files/a.png"), "/files/a.png");
});

// ── A: tham số nhanh đổi sau khi áp dụng ────────────────────────────────
test("A: đổi tham số nhanh sau khi áp dụng ⇒ kết quả cũ, chặn thêm dòng; đổi lại thì khớp", function () {
	const applied = {
		item_name: "Cửa nhôm", qty: 1, price_before_vat: 500000,
		totals: { gia_ban: 500000, weight_kg: 10 }, result: SAMPLE_RESULT,
		vars: { W_mm: 1200, H_mm: 1000, aluminum_color: "WHITE" },
	};
	const sameSnap = logic.quick_snapshot({
		size_vars: { W_mm: 1200, H_mm: 1000 }, qty: 1, color: "WHITE",
	});
	logic.attach_quick_snapshot(applied, sameSnap);
	assert.strictEqual(logic.applied_is_stale(applied, sameSnap, QUICK_META), false);
	assert.strictEqual(logic.add_row_block_reason(applied, sameSnap, QUICK_META), "");
	// chuỗi số/số lượng khác kiểu nhưng cùng giá trị vẫn coi là khớp
	const sameTextSnap = logic.quick_snapshot({
		size_vars: { W_mm: "1200", H_mm: "1000" }, qty: "1", color: "WHITE",
	});
	assert.strictEqual(logic.applied_is_stale(applied, sameTextSnap, QUICK_META), false);

	const changed = logic.quick_snapshot({
		size_vars: { W_mm: 1500, H_mm: 1000 }, qty: 1, color: "WHITE",
	});
	assert.strictEqual(logic.applied_is_stale(applied, changed, QUICK_META), true);
	const reason = logic.add_row_block_reason(applied, changed, QUICK_META);
	assert(reason.indexOf("Tham số đã đổi") !== -1, reason);
	assert(reason.indexOf("Tính lại theo tham số mới") !== -1, reason);
	assert(reason.indexOf("Chọn tham số & tính giá") !== -1, reason);
	// đổi lại ĐÚNG giá trị cũ ⇒ khớp lại (nhất quán với snapshot, không cờ dính)
	assert.strictEqual(logic.applied_is_stale(applied, sameSnap, QUICK_META), false);
	assert.strictEqual(logic.add_row_block_reason(applied, sameSnap, QUICK_META), "");
});

test("A: tính lại theo tham số mới cập nhật giá và mở lại nút thêm dòng", function () {
	const initial = {
		qty: 1, price_before_vat: 500000,
		totals: { gia_ban: 500000, weight_kg: 10 }, result: SAMPLE_RESULT,
		vars: { W_mm: 1200, H_mm: 1000 },
	};
	logic.attach_quick_snapshot(initial, logic.quick_snapshot({
		size_vars: { W_mm: 1200, H_mm: 1000 }, qty: 1, color: "",
	}));
	const newSnap = logic.quick_snapshot({
		size_vars: { W_mm: 1500, H_mm: 1000 }, qty: 2, color: "",
	});
	assert.strictEqual(logic.applied_is_stale(initial, newSnap, QUICK_META), true);
	const newResult = { lines: [{ qty: 1, total_qty: 1 }], gia_ban: 650000, gia_vat: 715000 };
	const next = logic.applied_from_preview(initial, newResult, newSnap, {
		vars: { W_mm: 1500, H_mm: 1000, glass_master_map: { kinh_tren: "GM-1" } },
		qty: 2,
		params_text: "Chiều rộng: 1500 · Chiều cao: 1000",
	});
	assert.strictEqual(next._quick_key, logic.quick_snapshot_key(newSnap));
	assert.strictEqual(logic.applied_is_stale(next, newSnap, QUICK_META), false);
	assert.strictEqual(logic.add_row_block_reason(next, newSnap, QUICK_META), "");
	const row = logic.row_from_apply(next, { qty: 2 });
	assert.strictEqual(row.calc_status, "priced");
	assert.strictEqual(row.unit_price, 650000);
	assert.strictEqual(row.amount, 1300000);
});

// ── B: mở lại hộp thoại giữ lựa chọn kính theo vị trí ──────────────────
test("B: mở lại hộp thoại giữ kính theo vị trí/biến phụ, chỉ ghi đè tham số nhanh", function () {
	const applied = {
		vars: {
			W_mm: 1200, H_mm: 1000,
			glass_master_map: { kinh_tren: "GM-1", kinh_duoi: "GM-2" },
			extra_vars: { phu_kien: "ABC" },
			_profile_system: "PS-1",
			aluminum_color: "WHITE",
		},
	};
	const vars = logic.build_quick_dialog_vars(applied, {
		size_vars: { W_mm: 1500 }, color: "DARK",
	}, QUICK_META);
	assert.strictEqual(vars.W_mm, 1500);
	assert.strictEqual(vars.H_mm, 1000);
	assert.strictEqual(vars.aluminum_color, "DARK");
	assert.deepStrictEqual(vars.glass_master_map, { kinh_tren: "GM-1", kinh_duoi: "GM-2" });
	assert.deepStrictEqual(vars.extra_vars, { phu_kien: "ABC" });
	assert.strictEqual(vars._profile_system, "PS-1");
	// Chưa áp dụng gì ⇒ chỉ có tham số nhanh + extra_vars rỗng.
	const blank = logic.build_quick_dialog_vars(null, { size_vars: { W_mm: 1200 }, color: "" }, QUICK_META);
	assert.strictEqual(blank.W_mm, 1200);
	assert.deepStrictEqual(blank.extra_vars, {});
});

// ── C: xoá trắng tham số nhanh sau khi áp dụng ──────────────────────────
test("C: xoá trắng rộng/màu sau khi áp dụng ⇒ gộp XOÁ khoá cũ, không báo khớp, chặn thêm dòng", function () {
	const applied = {
		item_name: "Cửa nhôm", qty: 1, price_before_vat: 500000,
		totals: { gia_ban: 500000, weight_kg: 10 }, result: SAMPLE_RESULT,
		vars: { W_mm: 1200, H_mm: 1000, aluminum_color: "WHITE" },
	};
	const sameSnap = logic.quick_snapshot({
		size_vars: { W_mm: 1200, H_mm: 1000 }, qty: 1, color: "WHITE",
	});
	logic.attach_quick_snapshot(applied, sameSnap);
	// Xoá trắng chiều rộng và màu, giữ chiều cao.
	const clearedSnap = logic.quick_snapshot({
		size_vars: { W_mm: "", H_mm: 1000 }, qty: 1, color: "",
	});
	const merged = logic.build_quick_dialog_vars(applied, {
		size_vars: { W_mm: "", H_mm: 1000 }, color: "",
	}, QUICK_META);
	assert(!("W_mm" in merged), "phải xoá W_mm cũ khỏi vars");
	assert(!("aluminum_color" in merged), "phải xoá aluminum_color cũ khỏi vars");
	assert.strictEqual(merged.H_mm, 1000);
	// Kết quả cũ không còn khớp tham số hiện tại ⇒ chặn thêm dòng.
	assert.strictEqual(logic.applied_matches_current(applied, clearedSnap, QUICK_META), false);
	const blockReason = logic.add_row_block_reason(applied, clearedSnap, QUICK_META);
	assert(blockReason.indexOf("Tính lại theo tham số mới") !== -1, blockReason);
	// Máy chủ báo thiếu tham số bắt buộc: kết quả mới là "Cần kiểm tra",
	// ⛔ trả lại giá cũ, ⛔ báo "khớp".
	const errorResult = {
		lines: [], gia_ban: 0, gia_vat: 0,
		errors: [{ message: "Thiếu tham số bắt buộc: Chiều rộng" }],
	};
	const next = logic.applied_from_preview(applied, errorResult, clearedSnap, {
		vars: merged, qty: 1, params_text: "Chiều cao: 1000",
	});
	assert(!("W_mm" in next.vars), "vars sau tính lại không được giữ W_mm cũ");
	assert(!("aluminum_color" in next.vars), "vars sau tính lại không được giữ màu cũ");
	assert.strictEqual(logic.applied_has_issues(next), true);
	assert.strictEqual(logic.applied_matches_current(next, clearedSnap, QUICK_META), false,
		"thiếu tham số thì ⛔ báo Khớp tham số hiện tại");
	const nextReason = logic.add_row_block_reason(next, clearedSnap, QUICK_META);
	assert(nextReason.length > 0, "phải chặn thêm dòng khi kết quả cần kiểm tra");
	const row = logic.row_from_apply(next, { qty: 1 });
	assert.strictEqual(row.calc_status, "error");
	assert.strictEqual(row.unit_price, 0);
	assert.strictEqual(row.amount, 0);
	assert(row.note.indexOf("Thiếu tham số bắt buộc") !== -1, row.note);
});

test("C: xoá trắng rồi nhập giá trị mới ⇒ tính lại theo giá trị mới, mở lại thêm dòng", function () {
	const applied = {
		qty: 1, price_before_vat: 500000,
		totals: { gia_ban: 500000, weight_kg: 10 }, result: SAMPLE_RESULT,
		vars: { W_mm: 1200, H_mm: 1000, aluminum_color: "WHITE" },
	};
	logic.attach_quick_snapshot(applied, logic.quick_snapshot({
		size_vars: { W_mm: 1200, H_mm: 1000 }, qty: 1, color: "WHITE",
	}));
	const newSnap = logic.quick_snapshot({
		size_vars: { W_mm: 1500, H_mm: 1000 }, qty: 1, color: "DARK",
	});
	const merged = logic.build_quick_dialog_vars(applied, {
		size_vars: { W_mm: 1500, H_mm: 1000 }, color: "DARK",
	}, QUICK_META);
	assert.strictEqual(merged.W_mm, 1500);
	assert.strictEqual(merged.H_mm, 1000);
	assert.strictEqual(merged.aluminum_color, "DARK");
	const newResult = { lines: [{ qty: 1, total_qty: 1 }], gia_ban: 650000, gia_vat: 715000 };
	const next = logic.applied_from_preview(applied, newResult, newSnap, {
		vars: merged, qty: 1, params_text: "Chiều rộng: 1500 · Chiều cao: 1000",
	});
	assert.strictEqual(logic.applied_has_issues(next), false);
	assert.strictEqual(logic.applied_is_stale(next, newSnap, QUICK_META), false);
	assert.strictEqual(logic.applied_matches_current(next, newSnap, QUICK_META), true);
	assert.strictEqual(logic.add_row_block_reason(next, newSnap, QUICK_META), "");
	const row = logic.row_from_apply(next, { qty: 1 });
	assert.strictEqual(row.calc_status, "priced");
	assert.strictEqual(row.unit_price, 650000);
});

test("C: snapshot_from_state đọc control đang rỗng, ⛔ fallback về quickValues cũ", function () {
	const emptyState = {
		quickValues: { W_mm: 1200, H_mm: 1000 },
		quickControls: {
			W_mm: { get_value: function () { return ""; } },
			H_mm: { get_value: function () { return "1000"; } },
		},
		qty: 1,
		color: "",
	};
	const snap = logic.snapshot_from_state(emptyState, ["W_mm", "H_mm"]);
	assert(!("W_mm" in snap.size), "ô rộng đang rỗng thì snapshot ⛔ được chứa W_mm cũ");
	assert.strictEqual(snap.size.H_mm, "1000");
	// Control chưa dựng thì vẫn rơi về quickValues.
	const noCtrlState = {
		quickValues: { W_mm: 1200 }, quickControls: {}, qty: 1, color: "",
	};
	assert.strictEqual(logic.snapshot_from_state(noCtrlState, ["W_mm"]).size.W_mm, "1200");
});

// ── E: nhãn màu đọc được ────────────────────────────────────────────────
test("E: màu nhôm hiện tên đọc được, thiếu tên thì «Màu chưa đặt tên» (⛔ phơi mã)", function () {
	const names = { WHITE: "Trắng", DARK: "Đen" };
	assert.strictEqual(logic.color_display_label("WHITE", names), "Trắng");
	assert.strictEqual(logic.color_display_label("GRAY", names), "Màu chưa đặt tên");
	assert.strictEqual(logic.color_display_label("", names), "");
	assert.strictEqual(logic.color_display_label("Trắng", { "Trắng": "Trắng" }), "Trắng");
});

// ── D: tiêu đề khu vực Nhập / xuất Excel ────────────────────────────────
if (!global.frappe.utils) global.frappe.utils = {};
if (!global.frappe.utils.escape_html) {
	global.frappe.utils.escape_html = function (text) {
		return String(text === null || text === undefined ? "" : text)
			.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
	};
}
global.alumglass.excel_io = global.alumglass.excel_io || {};
const EXCEL_JS = path.join(__dirname, "..", "..", "public", "js", "excel_io.js");
vm.runInThisContext(fs.readFileSync(EXCEL_JS, "utf8"), { filename: EXCEL_JS });
test("D: excel_io.build_toolbar_html hiện tiêu đề Nhập / xuất Excel", function () {
	const html = global.alumglass.excel_io.build_toolbar_html({});
	assert(html.indexOf("Nhập / xuất Excel") !== -1, html);
	const html2 = global.alumglass.excel_io.build_toolbar_html({ title: "Biến mở rộng" });
	assert(html2.indexOf("Nhập / xuất Excel") !== -1, html2);
	assert(html2.indexOf("Biến mở rộng") !== -1, html2);
});

// ── F: logic mới cho Pricing Center theo mockup 2026-12-17 ──────────────
test("F: valid_till_from cộng ngày đúng, không lệch múi giờ, ngày hỏng trả rỗng", function () {
	assert.strictEqual(logic.valid_till_from("2026-12-15", 30), "2027-01-14");
	assert.strictEqual(logic.valid_till_from("2026-02-28", 1), "2026-03-01");
	assert.strictEqual(logic.valid_till_from("2026-12-15", 0), "");
	assert.strictEqual(logic.valid_till_from("", 30), "");
	assert.strictEqual(logic.valid_till_from("không phải ngày", 30), "");
});

test("F: row_vat_amount / row_grand_total chỉ tính dòng đã tính giá, VAT hợp lệ", function () {
	const row = { calc_status: "priced", amount: 1000000 };
	assert.strictEqual(logic.row_vat_amount(row, 10), 100000);
	assert.strictEqual(logic.row_grand_total(row, 10), 1100000);
	assert.strictEqual(logic.row_vat_amount({ calc_status: "error", amount: 1000000 }, 10), 0);
	assert.strictEqual(logic.row_vat_amount(row, 150), 0);
	assert.strictEqual(logic.row_vat_amount(row, -5), 0);
});

test("F: row_dimensions_text ưu tiên sizes, rồi vars theo vai trò, rồi params_text", function () {
	assert.strictEqual(logic.row_dimensions_text({
		sizes: [
			{ var_name: "W_mm", label: "Chiều rộng", value: 1200, unit: "mm", ui_role: "width" },
			{ var_name: "H_mm", label: "Chiều cao", value: 2400, unit: "mm", ui_role: "height" },
		],
	}), "1200 × 2400 mm");
	assert.strictEqual(logic.row_dimensions_text({
		sizes: [
			{ var_name: "W_mm", value: 1200, unit: "mm" },
			{ var_name: "H_mm", value: 2400, unit: "mm" },
		],
	}, SIZE_META), "1200 × 2400 mm");
	assert.strictEqual(logic.row_dimensions_text({ vars: { W_mm: 900, H_mm: 2100 } }, SIZE_META),
		"900 × 2100 mm");
	// Thiếu metadata ⇒ ⛔ đoán theo tên biến, hiển thị trung tính.
	assert.strictEqual(logic.row_dimensions_text({ vars: { W_mm: 900, H_mm: 2100 } }), "");
	assert.strictEqual(logic.row_dimensions_text({ params_text: "Rộng: 800" }), "Rộng: 800");
	assert.strictEqual(logic.row_dimensions_text({}), "");
});

test("F: collect_variable_roles đọc metadata máy chủ, trung tính khi thiếu", function () {
	const meta = {
		variables: [
			{ var_name: "W_mm", var_label: "Chiều rộng (mm)", var_type: "Float", ui_role: "width", ui_unit: "mm" },
			{ var_name: "H_mm", var_label: "Chiều cao (mm)", var_type: "Float", ui_role: "height", ui_unit: "mm" },
			{ var_name: "mau", var_label: "Màu nhôm", var_type: "Link", ui_role: "color", ui_unit: "" },
			{ var_name: "qty_panel", var_label: "Số cánh", var_type: "Int", ui_role: "", ui_unit: "" },
		],
	};
	const roles = logic.collect_variable_roles(meta);
	assert.strictEqual(roles.width.var_name, "W_mm");
	assert.strictEqual(roles.width.unit, "mm");
	assert.strictEqual(roles.height.var_name, "H_mm");
	assert.strictEqual(roles.color.var_name, "mau");
	assert.deepStrictEqual(roles.color_vars, ["mau"]);
	assert.deepStrictEqual(roles.size_vars, ["W_mm", "H_mm"]);
	// Metadata tổng hợp từ server cũng đọc được.
	const fromSummary = logic.collect_variable_roles(SIZE_META);
	assert.strictEqual(fromSummary.width.var_name, "W_mm");
	assert.strictEqual(fromSummary.height.var_name, "H_mm");
	// Thiếu metadata ⇒ rỗng trung tính, ⛔ đoán theo tên/nhãn biến.
	const bare = logic.collect_variable_roles({});
	assert.strictEqual(bare.width.var_name, "");
	assert.strictEqual(bare.height.var_name, "");
	assert.deepStrictEqual(bare.color_vars, []);
});

test("F: install_position_text đọc vai trò metadata, trung tính khi thiếu", function () {
	const meta = {
		variable_roles: {
			install_condition: { var_name: "vi_tri_lap", label: "Vị trí lắp đặt", unit: "" },
			install_height: { var_name: "cao_lap", label: "Chiều cao lắp đặt (m)", unit: "m" },
		},
	};
	assert.strictEqual(
		logic.install_position_text({ vars: { vi_tri_lap: "Tầng 2", cao_lap: 3.5 } }, {}, meta),
		"Tầng 2 · Chiều cao lắp đặt 3,5m"
	);
	assert.strictEqual(logic.install_position_text({ vars: { vi_tri_lap: "Tầng 2" } }, {}, meta), "Tầng 2");
	assert.strictEqual(logic.install_position_text({ vars: { cao_lap: 3 } }, {}, meta),
		"Chiều cao lắp đặt 3m");
	assert.strictEqual(logic.install_position_text({ vars: { cao_lap: 3 } }, {}, {}), "—");
	assert.strictEqual(logic.install_position_text({}, { install_position: "Tay vịn" }, {}), "Tay vịn");
});

test("F: row_from_catalog tạo dòng chưa tính giá, điền biến kích thước theo metadata", function () {
	const row = logic.row_from_catalog({
		bom: "BOM-01", bom_code: "BOM-CUA", bom_name: "Cửa đi",
		item_code: "SP-01", item_name: "Cửa đi 2 cánh", item_image: "/files/a.png",
		uom: "Bộ", current_version: "V1", product_type_name: "Cửa",
		brand: "Xingfa", profile_system_name: "Hệ 55", accessory_set_name: "Draho",
		variables: [
			{ var_name: "W_mm", var_label: "Chiều rộng (mm)", var_type: "Float",
				ui_role: "width", ui_unit: "mm" },
			{ var_name: "H_mm", var_label: "Chiều cao (mm)", var_type: "Float",
				ui_role: "height", ui_unit: "mm" },
		],
	}, null, { width: 1200, height: 2200 });
	assert.strictEqual(row.al_bom, "BOM-01");
	assert.strictEqual(row.bom_code, "BOM-CUA");
	assert.strictEqual(row.al_bom_version, "V1");
	assert.strictEqual(row.calc_status, "unpriced");
	assert.strictEqual(row.stale, false);
	assert.strictEqual(row.unit_price, 0);
	assert.strictEqual(row.qty, 1);
	assert.deepStrictEqual(row.vars, { W_mm: 1200, H_mm: 2200 });
	assert.strictEqual(row.sizes.length, 2);
	assert.strictEqual(row.sizes[0].ui_role, "width");
	assert.strictEqual(row.sizes[0].unit, "mm");
	assert.strictEqual(row.item_image, "/files/a.png");
	assert.strictEqual(row.description, "Cửa đi 2 cánh");
	// Thiếu metadata vai trò ⇒ ⛔ tự đoán; không điền biến kích thước.
	const bare = logic.row_from_catalog({
		bom: "BOM-02", variables: [
			{ var_name: "W_mm", var_label: "Chiều rộng", var_type: "Float" },
			{ var_name: "H_mm", var_label: "Chiều cao", var_type: "Float" },
		],
	}, null, { width: 1200, height: 2200 });
	assert.deepStrictEqual(bare.vars, {});
	assert.strictEqual(bare.sizes.length, 0);
});

test("F: row_from_apply giữ mô tả/mã KH/ảnh người dùng, xoá cờ stale, lưu vars", function () {
	const row = logic.row_from_apply({
		item_name: "Cửa đi", product_code: "SP-01", al_bom: "BOM-01", qty: 2,
		price_before_vat: 600000, totals: { gia_ban: 600000, weight_kg: 10 },
		result: SAMPLE_RESULT, vars: { W_mm: 1500, H_mm: 2200, glass_master_map: { k: "K1" } },
	}, { id: "row-1", description: "Cửa mô tả riêng", customer_product_code: "KH-01", item_image: "/files/old.png", qty: 3 });
	assert.strictEqual(row.id, "row-1");
	assert.strictEqual(row.description, "Cửa mô tả riêng");
	assert.strictEqual(row.customer_product_code, "KH-01");
	assert.strictEqual(row.item_image, "/files/old.png");
	assert.strictEqual(row.stale, false);
	assert.strictEqual(row.amount, 1800000);
	assert.deepStrictEqual(row.vars, { W_mm: 1500, H_mm: 2200, glass_master_map: { k: "K1" } });
});

test("F: row_with_result xoá stale, cập nhật vars/params và giữ mô tả", function () {
	const row = {
		id: "r1", qty: 2, calc_status: "priced", stale: true, note: "cũ",
		description: "Mô tả riêng", customer_product_code: "KH-01", item_image: "/files/a.png",
		al_bom_vars: '{"W_mm":1200}', amount: 1000000, unit_price: 500000,
	};
	const next = logic.row_with_result(row, SAMPLE_RESULT, {
		vars: { W_mm: 1500, H_mm: 2200 }, params_text: "Chiều rộng: 1500",
	});
	assert.strictEqual(next.stale, false);
	assert.strictEqual(next.description, "Mô tả riêng");
	assert.strictEqual(next.customer_product_code, "KH-01");
	assert.strictEqual(next.item_image, "/files/a.png");
	assert.strictEqual(next.al_bom_vars, '{"W_mm":1500,"H_mm":2200}');
	assert.strictEqual(next.params_text, "Chiều rộng: 1500");
	assert.strictEqual(next.calc_status, "priced");
	// Lỗi khi tính lại cũng không còn treo cờ stale
	const failed = logic.row_with_result(row, null, { error: "Lỗi X" });
	assert.strictEqual(failed.stale, false);
	assert.strictEqual(failed.calc_status, "error");
});

test("F: validate_before_create chặn dòng đã đổi tham số nhưng chưa tính lại", function () {
	const msg = logic.validate_before_create({
		customer: "KH-1", quote_date: "2026-12-15", valid_till: "2026-12-30",
		rows: [{ calc_status: "priced", stale: true, calc_attempted: true }],
	});
	assert(msg.indexOf("đổi tham số") !== -1, msg);
	assert(msg.indexOf("Tính lại") !== -1 || msg.indexOf("«Tính lại»") !== -1, msg);
});

test("F: summarize_cost tách vai trò từ metadata máy chủ, không đoán theo mã", function () {
	const result = {
		lines: [{ qty: 1, total_qty: 1 }],
		buckets: { VL_NHOM: 400000, VL_KINH: 600000, VL_PK: 100000 },
		cost_template: {
			TONG_VL: 1100000, TONG_NC: 300000, TONG_OH: 200000,
			GIA_THANH: 1600000, PROFIT: 250000, GIA_BAN: 1850000,
		},
		gia_ban: 1850000,
	};
	const meta = {
		cost_roles: {
			TONG_VL: "material", TONG_NC: "labor", TONG_OH: "overhead",
			GIA_THANH: "cost", PROFIT: "profit", GIA_BAN: "sell_pre_vat",
		},
		bucket_meta: [],
	};
	const s = logic.summarize_cost(result, meta);
	assert.strictEqual(s.material, 1100000);
	assert.strictEqual(s.labor, 300000);
	assert.strictEqual(s.overhead, 200000);
	assert.strictEqual(s.cost, 1600000);
	assert.strictEqual(s.profit, 250000);
	assert.strictEqual(s.sell, 1850000);
	assert.strictEqual(s.has_machine, false);
	// Thiếu dòng tổng trong cost_template ⇒ cộng bucket theo vai trò metadata.
	const s2 = logic.summarize_cost({
		lines: [{ qty: 1, total_qty: 1 }],
		buckets: { VL_NHOM: 100000, VL_PK: 50000, NC_SX: 20000, OH_DIEN: 10000 },
		cost_template: { GIA_BAN: 300000 },
		gia_ban: 300000,
	}, {
		cost_roles: { GIA_BAN: "sell_pre_vat" },
		bucket_meta: [
			{ code: "VL_NHOM", summary_role: "material" },
			{ code: "VL_PK", summary_role: "material" },
			{ code: "NC_SX", summary_role: "labor" },
			{ code: "OH_DIEN", summary_role: "overhead" },
		],
	});
	assert.strictEqual(s2.material, 150000);
	assert.strictEqual(s2.labor, 20000);
	assert.strictEqual(s2.overhead, 10000);
	assert.strictEqual(s2.cost, 180000);
	assert.strictEqual(s2.profit, 120000);
	// Thiếu metadata ⇒ trung tính (null), ⛔ đoán theo mã.
	const s3 = logic.summarize_cost({
		buckets: { VL_NHOM: 100000 },
		cost_template: { TONG_VL: 100000 },
		gia_ban: 150000,
	});
	assert.strictEqual(s3.material, null);
	assert.strictEqual(s3.cost, null);
	assert.strictEqual(s3.profit, null);
});

test("F: build_create_payload gửi kèm thông tin báo giá + mô tả/mã KH/ảnh dòng", function () {
	const payload = logic.build_create_payload({
		customer: "KH-1", quote_date: "2026-12-15", valid_till: "2027-01-14",
		note: "Ghi chú", vat_rate: 10, payment_terms: "50% ký hợp đồng",
		project: "PRJ-01", contact_person: "CT-01", contact_mobile: "0900",
		contact_email: "a@b.c", customer_address: "ADDR-01", price_list: "Standard Selling",
		currency: "VND",
		rows: [{
			item_code: "SP-1", product_name: "Cửa", product_code: "SP-1", uom: "Bộ",
			description: "Cửa mô tả", customer_product_code: "KH-SP-1",
			item_image: "/files/a.png", params_text: "Rộng: 1200", qty: 2,
			unit_price: 100, price_before_vat: 100, weight_kg: 3, amount: 200,
			calc_status: "priced", al_bom: "BOM-1", al_bom_version: "V1",
			al_bom_vars: '{"W_mm":1200}', al_bom_result: "{}", result: SAMPLE_RESULT,
		}],
	});
	assert.strictEqual(payload.payment_terms, "50% ký hợp đồng");
	assert.strictEqual(payload.project, "PRJ-01");
	assert.strictEqual(payload.contact_person, "CT-01");
	assert.strictEqual(payload.contact_mobile, "0900");
	assert.strictEqual(payload.contact_email, "a@b.c");
	assert.strictEqual(payload.customer_address, "ADDR-01");
	assert.strictEqual(payload.price_list, "Standard Selling");
	assert.strictEqual(payload.currency, "VND");
	const row = payload.rows[0];
	assert.strictEqual(row.description, "Cửa mô tả");
	assert.strictEqual(row.customer_product_code, "KH-SP-1");
	assert.strictEqual(row.image, "/files/a.png");
	assert.strictEqual(row.uom, "Bộ");
	assert.strictEqual(row.dimensions, "Rộng: 1200");
});

test("F: quote_info_from_state + build_report_payload chỉ đưa chữ người đọc được", function () {
	const state = {
		customer: "KH-1", customer_name: "Công ty A", customer_display: "Công ty A",
		contact_display: "Anh Minh", contact_mobile: "0900", contact_email: "a@b.c",
		quote_date: "2026-12-15", valid_till: "2027-01-14", vat_rate: 10,
		project: "PRJ-01", project_display: "Công trình A",
		customer_address: "ADDR-01", address_display: "123 Đường B",
		payment_terms: "50% ký", note: "Ghi chú", currency: "VND",
		variable_roles: SIZE_META.variable_roles,
		rows: [{
			id: "r1", item_code: "SP-1", product_name: "Cửa", qty: 1, uom: "Bộ",
			unit_price: 100, price_before_vat: 100, amount: 100, calc_status: "priced",
			al_bom: "BOM-1", al_bom_vars: '{"W_mm":1200,"H_mm":2200}',
			description: "Cửa mô tả", result: SAMPLE_RESULT,
		}],
	};
	const info = logic.quote_info_from_state(state);
	assert.strictEqual(info.customer, "Công ty A");
	assert.strictEqual(info.project, "Công trình A");
	assert.strictEqual(info.address, "123 Đường B");
	assert.strictEqual(info.contact, "Anh Minh");
	assert.strictEqual(info.vat_rate, 10);
	const payload = logic.build_report_payload(state);
	assert.strictEqual(payload.quote_info.customer, "Công ty A");
	assert.strictEqual(payload.rows.length, 1);
	assert.strictEqual(payload.rows[0].dimensions, "1200 × 2200 mm");
});

test("F: nháp lưu/khôi phục giữ thông tin báo giá mở rộng và cờ stale của dòng", function () {
	const raw = logic.serialize_draft({
		customer: "KH-1", customer_name: "Công ty A", contact_person: "CT-01",
		contact_mobile: "0900", contact_email: "a@b.c", quote_date: "2026-12-15",
		validity_days: 45, valid_till: "2027-01-29", project: "PRJ-01",
		customer_address: "ADDR-01", address_display: "123 Đường B",
		price_list: "Standard Selling", currency: "VND", payment_terms: "50% ký",
		vat_rate: 8, active_id: "r2",
		rows: [{ id: "r2", stale: true, calc_status: "priced" }],
	});
	const draft = logic.normalize_draft(raw);
	assert.strictEqual(draft.contact_person, "CT-01");
	assert.strictEqual(draft.validity_days, 45);
	assert.strictEqual(draft.project, "PRJ-01");
	assert.strictEqual(draft.customer_address, "ADDR-01");
	assert.strictEqual(draft.address_display, "123 Đường B");
	assert.strictEqual(draft.price_list, "Standard Selling");
	assert.strictEqual(draft.payment_terms, "50% ký");
	assert.strictEqual(draft.active_id, "r2");
	assert.strictEqual(draft.rows[0].stale, true);
	// Nháp cũ thiếu trường mới vẫn mở được; ⛔ tự điền 30 ngày hay 10% VAT.
	const old = logic.normalize_draft(JSON.stringify({ bom: "BOM-1", rows: [] }));
	assert.strictEqual(old.validity_days, 0);
	assert.strictEqual(old.vat_rate, null);
	assert.strictEqual(old.contact_person, "");
	assert.strictEqual(old.active_id, "");
});

test("F: params_text_from_vars bỏ biến hệ thống và biến ẩn theo cờ máy chủ", function () {
	const text = logic.params_text_from_vars({
		W_mm: 1200, H_mm: 2200, glass_master: "K1", NC_SX: 12, extra: "x",
	}, [
		{ var_name: "W_mm", var_label: "Chiều rộng" },
		{ var_name: "H_mm", var_label: "Chiều cao" },
		{ var_name: "glass_master", var_label: "Kính", is_hidden: 1, is_internal_link: 1 },
		{ var_name: "NC_SX", var_label: "Nhân công SX", is_system: 1, is_hidden: 1 },
		{ var_name: "extra", var_label: "Biến phụ" },
	]);
	assert(text.indexOf("Chiều rộng: 1200") !== -1, text);
	assert(text.indexOf("Chiều cao: 2200") !== -1, text);
	assert(text.indexOf("Biến phụ: x") !== -1, text);
	assert(text.indexOf("Kính") === -1, text);
	assert(text.indexOf("Nhân công SX") === -1, text);
});

test("F: compute_totals không cộng dòng stale (đổi tham số chưa tính lại)", function () {
	const t = logic.compute_totals([
		{ qty: 2, weight_kg: 10, amount: 1000000, calc_status: "priced" },
		{ qty: 1, weight_kg: 5, amount: 999999, calc_status: "priced", stale: true, calc_attempted: true },
		{ qty: 1, weight_kg: 3, amount: 500000, calc_status: "error", calc_attempted: true },
	], 10);
	assert.strictEqual(t.priced_count, 1);
	assert.strictEqual(t.stale_count, 1);
	assert.strictEqual(t.error_count, 1);
	assert.strictEqual(t.total_amount, 1000000);
	assert.strictEqual(t.vat_amount, 100000);
	assert.strictEqual(t.grand_total, 1100000);
	assert.strictEqual(t.total_qty, 2);
});

test("F: validate_before_report chặn mở báo cáo khi còn dòng lỗi/stale/chưa tính", function () {
	const msg = logic.validate_before_report({
		rows: [
			{ item_code: "SP-01", product_name: "Cửa đi", calc_status: "priced" },
			{ item_code: "SP-02", product_name: "Cửa sổ", calc_status: "priced", stale: true, calc_attempted: true },
			{ item_code: "SP-03", product_name: "Cửa lùa", calc_status: "unpriced", calc_attempted: true },
		],
	});
	assert(msg.indexOf("Chưa thể mở báo cáo") !== -1, msg);
	assert(msg.indexOf("dòng 2 (SP-02 — Cửa sổ) đã đổi tham số cần tính lại") !== -1, msg);
	assert(msg.indexOf("dòng 3 (SP-03 — Cửa lùa) chưa tính giá") !== -1, msg);
	assert(msg.indexOf("«Tính lại»") !== -1 && msg.indexOf("«Chọn tham số & tính giá»") !== -1, msg);
	assert(msg.indexOf("«Xoá sản phẩm»") !== -1, msg);
	assert(msg.indexOf("«Sửa»") === -1, "⛔ nhắc nút «Sửa» không tồn tại");
	assert.strictEqual(logic.validate_before_report({
		rows: [{ calc_status: "priced", stale: false }],
	}), "");
	// Bảng rỗng vẫn mở được báo cáo (trạng thái rỗng có câu riêng ở máy chủ)
	assert.strictEqual(logic.validate_before_report({ rows: [] }), "");
});

test("F: params_text_from_vars đổi Select sang nhãn theo enum_labels máy chủ, không phơi mã", function () {
	const text = logic.params_text_from_vars({
		aluminum_origin: "IMPORT",
		aluminum_surface: "POWDER_COATED",
		aluminum_color: "WHITE",
		glass_master: "K1",
		_surface_code: "ANODIZED",
	}, [
		{ var_name: "aluminum_origin", var_label: "Xuất xứ nhôm", var_type: "Select" },
		{ var_name: "aluminum_surface", var_label: "Bề mặt hoàn thiện", var_type: "Select" },
		{ var_name: "aluminum_color", var_label: "Màu nhôm", var_type: "Link", is_color_link: 1, is_hidden: 1 },
		{ var_name: "glass_master", var_label: "Loại kính", var_type: "Link", is_internal_link: 1, is_hidden: 1 },
		{ var_name: "_surface_code", var_label: "Mã bề mặt", var_type: "Select", is_technical: 1 },
	], { WHITE: "Trắng" }, {
		enum_labels: {
			IMPORT: "Nhập khẩu", DOMESTIC: "Trong nước",
			POWDER_COATED: "Sơn tĩnh điện", ANODIZED: "Anodized",
			WOOD_GRAIN: "Vân gỗ",
		},
	});
	assert(text.indexOf("Xuất xứ nhôm: Nhập khẩu") !== -1, text);
	assert(text.indexOf("Bề mặt hoàn thiện: Sơn tĩnh điện") !== -1, text);
	assert(text.indexOf("IMPORT") === -1 && text.indexOf("POWDER_COATED") === -1, text);
	assert(text.indexOf("Kính") === -1 && text.indexOf("Mã bề mặt") === -1, text);
});

test("F: enum_display_label + sanitize_params_text dịch bằng metadata, thiếu metadata hiện trung tính", function () {
	const meta = {
		enum_labels: {
			DOMESTIC: "Trong nước", ANODIZED: "Anodized",
			WOOD_GRAIN: "Vân gỗ", POWDER_COATED: "Sơn tĩnh điện",
		},
		technical_param_keys: ["glass_master_map", "_brand"],
	};
	assert.strictEqual(logic.enum_display_label("DOMESTIC", meta), "Trong nước");
	assert.strictEqual(logic.enum_display_label("ANODIZED", meta), "Anodized");
	assert.strictEqual(logic.enum_display_label("WOOD_GRAIN", meta), "Vân gỗ");
	// Mã chưa có nhãn trong metadata ⇒ trung tính, ⛔ tự chế nhãn từ mã.
	assert.strictEqual(logic.enum_display_label("CUSTOM_FINISH", meta), "Lựa chọn chưa đặt tên");
	assert.strictEqual(logic.enum_display_label("CUSTOM_FINISH"), "Lựa chọn chưa đặt tên");
	const text = logic.sanitize_params_text(
		"Rộng: 1200 · aluminum_surface: POWDER_COATED · glass_master_map: x · _brand: Y",
		[{ var_name: "aluminum_surface", var_label: "Bề mặt hoàn thiện", var_type: "Select" }],
		{}, meta
	);
	assert(text.indexOf("Rộng: 1200") !== -1, text);
	assert(text.indexOf("Bề mặt hoàn thiện: Sơn tĩnh điện") !== -1, text);
	assert(text.indexOf("POWDER_COATED") === -1, text);
	assert(text.indexOf("glass_master_map") === -1 && text.indexOf("_brand") === -1, text);
});

test("F: build_report_payload gửi cờ trạng thái/stale của dòng", function () {
	const payload = logic.build_report_payload({
		quote_date: "2026-12-15", vat_rate: 10,
		rows: [{
			item_code: "SP-1", product_name: "Cửa", qty: 1, unit_price: 100, amount: 100,
			calc_status: "priced", stale: true, al_bom: "BOM-1", al_bom_vars: "{}",
		}],
	});
	assert.strictEqual(payload.rows[0].calc_status, "priced");
	assert.strictEqual(payload.rows[0].stale, true);
});

test("F: serialize_draft bản gọn bỏ result lớn để lưu được khi bộ nhớ đầy", function () {
	const state = { rows: [{
		id: "r1", amount: 1000, calc_status: "priced",
		result: { lines: [{ item_code: "X" }] }, al_bom_result: "{}",
	}] };
	const full = JSON.parse(logic.serialize_draft(state));
	assert(full.rows[0].result && full.rows[0].al_bom_result === "{}");
	const compact = JSON.parse(logic.serialize_draft(state, { compact: true }));
	assert.strictEqual(compact.rows[0].result, undefined);
	assert.strictEqual(compact.rows[0].al_bom_result, undefined);
	assert.strictEqual(compact.rows[0].amount, 1000);
});

test("F: row_from_apply dịch params_text theo metadata máy chủ", function () {
	const row = logic.row_from_apply({
		item_name: "Cửa", product_code: "SP-01", al_bom: "BOM-01", qty: 1,
		price_before_vat: 500000, result: SAMPLE_RESULT,
		vars: { aluminum_origin: "IMPORT", aluminum_surface: "POWDER_COATED", _brand: "X" },
		bom_meta: { variables: [
			{ var_name: "aluminum_origin", var_label: "Xuất xứ nhôm", var_type: "Select" },
			{ var_name: "aluminum_surface", var_label: "Bề mặt hoàn thiện", var_type: "Select" },
			{ var_name: "_brand", var_label: "Hãng", is_technical: 1, is_hidden: 1 },
		] },
	}, {
		id: "r1",
		meta: {
			enum_labels: { IMPORT: "Nhập khẩu", POWDER_COATED: "Sơn tĩnh điện" },
			technical_param_keys: ["_brand"],
		},
	});
	assert(row.params_text.indexOf("Xuất xứ nhôm: Nhập khẩu") !== -1, row.params_text);
	assert(row.params_text.indexOf("Bề mặt hoàn thiện: Sơn tĩnh điện") !== -1, row.params_text);
	assert(row.params_text.indexOf("IMPORT") === -1 && row.params_text.indexOf("POWDER_COATED") === -1, row.params_text);
	assert(row.params_text.indexOf("Hãng") === -1, row.params_text);
});

// Yêu cầu Owner 2026-12-19 — mục 7 (tự điền mặc định, tự tính khi đủ), mục 10
// (bảng vật tư, sửa cột nhập tay), mục 1/3/4 (đầu báo giá) và mục 2/6 (tổng hợp).
test("G: vars_with_config_defaults tự điền mặc định hệ nhôm + lựa chọn phụ kiện, không ghi đè người dùng", function () {
	const meta = { variables: [
		{ var_name: "offset_fixed", var_label: "Offset cố định", var_type: "Float", default_value: 12 },
		{ var_name: "offset_do_ngang", var_label: "Offset đố ngang", var_type: "Float", default_value: 33 },
		{ var_name: "aluminum_surface", var_label: "Bề mặt", var_type: "Select", select_options: "Anodized\nSơn tĩnh điện", is_required: 1 },
		{ var_name: "Loai_khoa", var_label: "Loại khóa", var_type: "Select", select_options: "Khóa A\nKhóa B", is_required: 1 },
	] };
	const config = {
		profile_system_variables: { offset_fixed: 100, offset_do_ngang: 50 },
		selection_variables: [
			{ var_name: "Loai_khoa", var_label: "Loại khóa", var_type: "Select", select_options: "Khóa A\nKhóa B", required: 1 },
			{ var_name: "Loai_ban_le", var_label: "Loại bản lề", var_type: "Select", select_options: "Bản lề 3 cánh\nBản lề 4 cánh", required: 1 },
		],
	};
	const vars = logic.vars_with_config_defaults(
		{ aluminum_surface: "Sơn tĩnh điện" }, meta, config
	);
	// Mặc định từ AL Profile System được điền (kể cả biến engine đòi), giá trị người dùng giữ nguyên.
	assert.strictEqual(vars.offset_fixed, 100);
	assert.strictEqual(vars.offset_do_ngang, 50);
	assert.strictEqual(vars.aluminum_surface, "Sơn tĩnh điện");
	// Biến Select chưa có mặc định ⇒ lấy lựa chọn đầu tiên thay vì để trống rồi bắt nhập lại.
	assert.strictEqual(vars.Loai_khoa, "Khóa A");
	assert.strictEqual(vars.Loai_ban_le, "Bản lề 3 cánh");
	assert.strictEqual(logic.vars_ready(meta.variables, vars), true);
	const missing = logic.vars_with_config_defaults({}, { variables: meta.variables }, {});
	assert.strictEqual(missing.offset_fixed, 12);
	assert.strictEqual(missing.offset_do_ngang, 33);
});

test("G: vars_ready chờ biến bắt buộc còn trống nhưng bỏ qua biến nội bộ", function () {
	const varsDef = [
		{ var_name: "W_mm", var_label: "Rộng", var_type: "Float", is_required: 1 },
		{ var_name: "aluminum_color", var_label: "Màu nhôm", var_type: "Link", link_doctype: "AL Color Standard" },
	];
	assert.strictEqual(logic.vars_ready(varsDef, {}), false);
	assert.strictEqual(logic.vars_ready(varsDef, { W_mm: 1200 }), true);
});

test("G: line_metrics tính SL, Tổng SL, KL theo Rộng×Cao (kính) và Dài×SL×Trọng lượng (nhôm)", function () {
	const glass = logic.line_metrics({
		width: 1200, height: 2200, qty: 2, unit_qty: 2, unit: "Tấm",
		unit_price: 100, total_qty: 4, line_total: 400,
	}, 2);
	assert.strictEqual(glass.kind, "area");
	assert.strictEqual(glass.sl, 2);
	assert.strictEqual(glass.total_sl, 4);
	assert(Math.abs(glass.kl - 1.2 * 2.2 * 4) < 1e-9, String(glass.kl));
	assert.strictEqual(glass.total_length, null, "kính/tấm 2D không có Tổng Dài");
	assert.strictEqual(glass.amount, 800);

	const alu = logic.line_metrics({
		width: 6000, qty: 2, total_qty: 2, unit: "kg", weight_per_unit: 1.2,
		unit_price: 50, line_total: 100,
	}, 3);
	assert.strictEqual(alu.kind, "length");
	assert.strictEqual(alu.length, 6000);
	assert.strictEqual(alu.total_sl, 6);
	assert(Math.abs(alu.kl - 6000 * 6 / 1000 * 1.2) < 1e-9, String(alu.kl));
	assert.strictEqual(alu.total_length, 6000 * 6);
	assert.strictEqual(alu.amount, 300);

	const acc = logic.line_metrics({ qty: 4, total_qty: 4, unit: "Cái", unit_price: 10, line_total: 40 }, 2);
	assert.strictEqual(acc.kind, "count");
	assert.strictEqual(acc.total_sl, 8);
	assert.strictEqual(acc.kl, 8, "phụ kiện/VTP đếm: KL = Tổng SL");
	assert.strictEqual(acc.total_length, null);
	assert.strictEqual(acc.amount, 80);
});

test("G: apply_line_edit sửa SL/màu/nơi cấp/vị trí/ghi chú và cập nhật al_bom_result", function () {
	const row = {
		id: "r1", qty: 3, al_bom_result: "",
		result: { lines: [
			{ qty: 2, unit_qty: 2, total_qty: 4, unit_price: 10, line_total: 40, color: "OLD", note: "" },
		] },
	};
	const next = logic.apply_line_edit(row, 0, "qty", 5);
	assert.strictEqual(next.result.lines[0].qty, 5);
	assert.strictEqual(next.result.lines[0].total_qty, 10);
	assert.strictEqual(next.result.lines[0].line_total, 100);
	const parsed = JSON.parse(next.al_bom_result);
	assert.strictEqual(parsed.lines[0].total_qty, 10);

	const colored = logic.apply_line_edit(next, 0, "color", "WHITE");
	assert.strictEqual(colored.result.lines[0].color, "WHITE");
	const noted = logic.apply_line_edit(colored, 0, "note", " Ghi chú  ");
	assert.strictEqual(noted.result.lines[0].note, "Ghi chú");
	const sup = logic.apply_line_edit(noted, 0, "supplier_location", "NM");
	assert.strictEqual(sup.result.lines[0].supplier_location, "NM");
	const inst = logic.apply_line_edit(sup, 0, "install_position", "Tầng 2");
	assert.strictEqual(inst.result.lines[0].install_position, "Tầng 2");
	// Cột BOM tính sẵn ⛔ cho sửa; dòng lỗi giữ nguyên.
	const ignored = logic.apply_line_edit(inst, 0, "unit_price", 999);
	assert.strictEqual(ignored.result.lines[0].unit_price, 10);
	const bad = logic.apply_line_edit(next, 5, "qty", 1);
	assert.strictEqual(bad.result.lines[0].qty, 5);
});

test("G: row_summary_text ghép đủ tên + mô tả + kính + phụ kiện + thông số, không lặp", function () {
	const text = logic.row_summary_text({
		product_name: "Cửa đi mở quay 2 cánh",
		description: "Cửa đi mở quay 2 cánh",
		glass_summary: "Kính cường lực 10mm",
		accessory_set: "Draho",
		params_text: "Rộng: 1200",
	});
	assert(text.indexOf("Kính: Kính cường lực 10mm") !== -1, text);
	assert(text.indexOf("Phụ kiện: Draho") !== -1, text);
	assert(text.indexOf("Rộng: 1200") !== -1, text);
	assert.strictEqual(text.split("Cửa đi mở quay 2 cánh").length - 1, 1, text);
	const g = logic.row_summary_text({
		product_name: "Cửa", result: { lines: [{ is_glass_row: 1, glass_type: "Kính cường lực 10mm" }] },
	});
	assert(g.indexOf("Kính: Kính cường lực 10mm") !== -1, g);
	const sizeMeta = {
		variable_roles: {
			width: { var_name: "W_mm", label: "Rộng", unit: "mm" },
			height: { var_name: "H_mm", label: "Cao", unit: "mm" },
		},
	};
	assert.deepStrictEqual(
		logic.row_size_values({ params_text: "Rộng: 1200 · Cao: 2200" }, sizeMeta),
		{ width: "1200", height: "2200" }
	);
	// Thiếu metadata ⇒ trung tính, ⛔ đoán theo chữ trong params_text.
	assert.deepStrictEqual(
		logic.row_size_values({ params_text: "Rộng: 1200 · Cao: 2200" }),
		{ width: "", height: "" }
	);
});

test("G: template_rate đọc thuế suất theo đúng mẫu VAT, không bịa số khi thiếu mẫu", function () {
	const templates = [
		{ name: "VAT 8%", rate: 8 },
		{ name: "VAT 10%", rate: 10 },
	];
	assert.strictEqual(logic.template_rate(templates, "VAT 8%"), 8);
	assert.strictEqual(logic.template_rate(templates, "VAT 10%"), 10);
	assert.strictEqual(logic.template_rate(templates, "Không có"), null);
	assert.strictEqual(logic.template_rate(templates, ""), null);
	assert.strictEqual(logic.template_rate([], "VAT 8%"), null);
});

// ── Hồi quy UX1 2026-12-19 ───────────────────────────────────────────
test("UX1: pricing_center.css không còn literal \\t đầu dòng hay \\cdot-shadow", function () {
	const cssPath = path.join(
		__dirname, "..", "..", "al_selling", "page", "pricing_center", "pricing_center.css"
	);
	const css = fs.readFileSync(cssPath, "utf8");
	assert.strictEqual(css.indexOf("\\t"), -1, "CSS còn literal backslash-t");
	assert.strictEqual(css.indexOf("\\cdot-shadow"), -1, "CSS còn \\cdot-shadow");
	assert(css.indexOf("box-shadow") !== -1, "CSS thiếu box-shadow bình thường");
});

test("UX1: thêm hàng loạt nạp meta cho MỌI dòng mới, không chỉ dòng đầu", function () {
	const rows = [
		logic.row_from_catalog({ bom: "BOM-1", bom_name: "Cửa 1", current_version: "V1" }, null, { bom: "BOM-1" }),
		logic.row_from_catalog({ bom: "BOM-2", bom_name: "Cửa 2", current_version: "V2" }, null, { bom: "BOM-2" }),
		logic.row_from_catalog({ bom: "BOM-3", bom_name: "Cửa 3", current_version: "V3" }, null, { bom: "BOM-3" }),
	];
	const missing = logic.rows_needing_meta(rows, {});
	assert.strictEqual(missing.length, 3, "phải nạp meta cho cả 3 dòng mới");
	const cache = {};
	cache[logic.meta_key_for_row(rows[0])] = { meta: {}, config: {}, var_meta: {} };
	assert.strictEqual(logic.rows_needing_meta(rows, cache).length, 2);
	// Dòng chưa có biến vẫn nhận mặc định hệ thống + nhóm chọn từ cấu hình.
	const meta = { variables: [
		{ var_name: "OFFSET_FIXED", var_type: "Float", default_value: "5" },
		{ var_name: "loai_khoa", var_type: "Select", select_options: "A\nB", default_value: "" },
	] };
	const cfg = { selection_variables: [
		{ var_name: "loai_khoa", var_type: "Select", select_options: "A\nB", default_value: "A" },
	] };
	rows.forEach((row) => {
		const defaults = logic.vars_with_config_defaults(row.vars, meta, cfg);
		assert.strictEqual(String(defaults.OFFSET_FIXED), "5");
		assert.strictEqual(defaults.loai_khoa, "A");
	});
});

test("UX1: nhãn phiên bản BOM người-đọc-được, ⛔ trả docname thô", function () {
	const row = { al_bom: "BOM-1", al_bom_version: "BOM-1-v1.0-261219", al_bom_version_name: "v1.0" };
	assert.strictEqual(logic.row_version_label(row, {}), "v1.0");
	assert.strictEqual(logic.row_version_label({
	 al_bom_version: "BOM-1-v1.0-261219", al_bom_version_name: "",
	}, {}), "Phiên bản chưa đặt tên");
	assert.strictEqual(logic.row_version_label({
	 al_bom_version: "BOM-1-v1.0-261219", al_bom_version_name: "",
	}, { version_label: "v2.0" }), "v2.0");
	assert.strictEqual(logic.row_version_label({ al_bom: "BOM-1" }, {}), "");
	const fromCatalog = logic.row_from_catalog({ bom: "BOM-1" }, null, {
		bom: "BOM-1", version: "BOM-1-v1.0-261219", version_name: "v1.0",
	});
	assert.strictEqual(fromCatalog.al_bom_version_name, "v1.0");
});

test("UX1: thuế suất thiếu ⇒ VAT không hợp lệ, hiển thị —, ⛔ tự coi 0%", function () {
	const t = logic.compute_totals([{ qty: 1, amount: 100000, calc_status: "priced" }], null);
	assert.strictEqual(t.vat_valid, false);
	assert.strictEqual(t.vat_amount, 0);
	assert.strictEqual(logic.vat_valid_rate(null), false);
	assert.strictEqual(logic.vat_valid_rate(""), false);
	assert.strictEqual(logic.vat_valid_rate(0), true);
	assert.strictEqual(logic.vat_valid_rate(8), true);
	assert.strictEqual(logic.row_vat_amount({ calc_status: "priced", amount: 100 }, null), 0);
});

test("UX1: ký hiệu phân tích chi phí đủ phân biệt quá 8 dòng, có ký hiệu + màu riêng", function () {
	const colors = {}, marks = {};
	for (let i = 0; i < 20; i += 1) {
		const s = logic.cost_symbol(i);
		assert(s.mark, "thiếu ký hiệu ở dòng " + i);
		assert(s.color, "thiếu màu ở dòng " + i);
		assert(!colors[s.color], "màu trùng ở dòng " + i + ": " + s.color);
		colors[s.color] = 1;
		assert(!marks[s.mark], "ký hiệu trùng ở dòng " + i + ": " + s.mark);
		marks[s.mark] = 1;
	}
});

test("UX1: khoá lựa chọn danh mục theo sản phẩm, ổn định qua trang/lọc", function () {
	assert.strictEqual(logic.catalog_item_key({ bom: "BOM-1", item_code: "SP-1" }, 5), "BOM-1");
	assert.strictEqual(logic.catalog_item_key({ item_code: "SP-2" }, 7), "SP-2");
	assert.strictEqual(logic.catalog_item_key({}, 3), "3");
});

test("UX1: «Tính lại tất cả» nạp meta trước khi gửi preview, không gửi params thiếu biến", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	const start = src.indexOf("function recalc_all_rows(");
	assert(start !== -1, "thiếu recalc_all_rows");
	const body = src.slice(start, src.indexOf("function on_line_edit(", start));
	assert(body.indexOf("fetch_row_meta(state, row") !== -1, "recalc_all_rows chưa nạp meta");
	assert(body.indexOf("const cached_meta") !== -1, "recalc_all_rows chưa kiểm cache meta");
	assert(body.indexOf("const cached_meta") < body.indexOf("const built = preview_params_for"),
		"phải nạp meta trước khi gọi preview_params_for");
	assert(src.indexOf("Đang nạp cấu hình") !== -1, "thiếu trạng thái đang nạp cấu hình");
});

test("UX1: ô Link hiện tên đọc được (title/text), docname chỉ trong href/data", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf("get_display: () => state.prepared_by_name") !== -1, "Người lập phiếu chưa lấy full_name");
	assert(src.indexOf("get_display: () => state.customer_display") !== -1, "Khách hàng chưa lấy customer_name");
	assert(src.indexOf("get_display: (val) => tax_template_label(state, val)") !== -1, "Mẫu VAT chưa lấy nhãn");
	assert(src.indexOf("apply_link_display(ctrl, val);") !== -1, "set_control chưa đặt tên hiển thị");
	assert(src.indexOf("title=\"${esc(text)}\"") !== -1, "record_link_html còn đặt title bằng docname");
	assert(src.indexOf("it[c.fieldname + \"__display\"]") !== -1, "bảng BOM chưa dùng tên Link máy chủ trả");
});

test("UX1 vòng 2: bảng chi tiết BOM dịch enum theo metadata, ưu tiên __display, không lộ docname/slug", function () {
	const enumMeta = { enum_labels: { FIXED: "Mã cố định", RULE: "Theo quy tắc" } };
	assert.strictEqual(logic.enum_display_label("Fixed", enumMeta), "Mã cố định");
	assert.strictEqual(logic.enum_display_label("Rule", enumMeta), "Theo quy tắc");
	assert.strictEqual(logic.enum_display_label("Fixed"), "Lựa chọn chưa đặt tên");
	const src = fs.readFileSync(PAGE_JS, "utf8");
	const start = src.indexOf("function render_bom_detail_html(");
	assert(start !== -1, "thiếu render_bom_detail_html");
	const end = src.indexOf("function open_edit_description(", start);
	const body = src.slice(start, end);
	assert(body.indexOf('title="${esc(c.fieldname)}"') === -1, "còn hover phơi fieldname");
	assert(body.indexOf('if (c.fieldtype === "Select") return `<td class="left" title="${esc(text)}"') === -1,
		"ô Select còn hover raw enum");
	assert(body.indexOf("const shown = serverDisplay || logic.enum_display_label(text, state)") !== -1,
		"ô Select chưa ưu tiên __display + metadata");
	assert(body.indexOf('__("Chưa có tên")') !== -1, "ô Link còn rơi về docname thô");
	assert(body.indexOf('__("Trường chưa đặt tên")') !== -1, "tiêu đề cột còn rơi về fieldname");
});

test("UX1 vòng 2: nạp meta thiếu báo cảnh báo số dòng, không báo xanh giả", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf("chưa nạp được cấu hình cho") !== -1, "thiếu cảnh báo dòng không nạp được meta");
	assert(src.indexOf("done(total - pending.length + loaded)") !== -1,
		"preload phải trả số dòng đã có meta (gồm cả cache)");
	const start = src.indexOf("function preload_rows_meta(");
	const end = src.indexOf("// Nội dung Chi tiết sản phẩm", start);
	const body = src.slice(start, end);
	assert(body.indexOf("done(total)") !== -1, "lúc mọi dòng đã có cache phải coi là đủ");
});

test("UX1: chuỗi phơi tên DocType/mã thô đã bỏ khỏi trang", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert.strictEqual(src.indexOf("Payment Terms Template)."), -1);
	assert.strictEqual(src.indexOf("AL Cost Bucket /"), -1);
	assert.strictEqual(src.indexOf("snapshot phiên bản"), -1);
	assert.strictEqual(src.indexOf("title=\"${esc(value)}\""), -1);
	assert(src.indexOf("apply_link_display") !== -1, "thiếu xử lý tên hiển thị ô Link");
	assert(src.indexOf("preload_rows_meta") !== -1, "thiếu nạp meta hàng loạt");
	assert(src.indexOf("data-docname") !== -1, "docname phải nằm trong href/data");
});

test("UX1: Pricing Center không giữ bảng nhãn/cờ nghiệp vụ cứng trong JS", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	[
		"ENUM_LABELS", "TECHNICAL_PARAM_KEYS", "INTERNAL_LINK_DOCTYPES",
		"KNOWN_COST_LABELS", "KNOWN_BUCKET_LABELS", "is_hidden_var",
		'/(^|_)NHOM', '/(^|_)KINH', 'VL_NHOM', 'TONG_VL', 'GIA_BAN', 'GIA_VAT',
		'v === "CT"', 'v === "NM"', '=== "AL Color Standard"',
		// ⛔ đoán tên biến/vai trò kích thước – màu – vị trí lắp trên client.
		"guess_size_vars", "width_var", "height_var",
		'"W_mm"', '"H_mm"', '"aluminum_color"', '"color_glass"',
		'"aluminum_thickness"', '"glass_master_map"', '"color_master_map"',
		'"_accessory_brand"', '"_profile_system"', '"_accessory_set"',
		'"_cost_template"', "vars._brand", "._brand",
		'rộng|width', 'cao|height', 'Float|Int|Currency|Percent',
		'install.*', 'vị trí lắp|vi tri lap', 'chiều cao lắp|chieu cao lap',
		'Tiêu chuẩn · cao',
	].forEach((token) => {
		assert(src.indexOf(token) === -1, "còn mã/cờ cứng trong JS: " + token);
	});
	// Tín hiệu metadata máy chủ phải được đọc tại chỗ.
	["enum_labels", "supplier_locations", "cut_angle_options", "technical_param_keys",
		"summary_role", "is_aluminum", "is_glass",
		"variable_roles", "ui_role", "ui_unit", "variable_keys",
		"collect_variable_roles"].forEach((token) => {
		assert(src.indexOf(token) !== -1, "thiếu đọc metadata máy chủ: " + token);
	});
	// Không còn bảng nhãn enum tiếng Việt trong mã trang.
	["Nhập khẩu", "Sơn tĩnh điện", "Vân gỗ", "Mã cố định", "Theo quy tắc",
		"Công ty", "Nhà máy"].forEach((token) => {
		assert(src.indexOf(token) === -1, "còn bảng nhãn cứng trong JS: " + token);
	});
});

test("G: build_create_payload + quote_info + nháp giữ người lập phiếu, mẫu VAT, điều khoản", function () {
	const state = {
		customer: "KH-1", customer_display: "Công ty A", quote_date: "2026-12-19",
		valid_till: "2027-01-18", prepared_by: "user@example.com", prepared_by_name: "Nguyễn Văn A",
		taxes_and_charges: "VAT 8%", payment_terms_template: "PT 30 ngày",
		payment_terms: "30 ngày", price_list: "Bảng giá bán", currency: "VND",
		rows: [],
	};
	const payload = logic.build_create_payload(state);
	assert.strictEqual(payload.prepared_by, "user@example.com");
	assert.strictEqual(payload.taxes_and_charges, "VAT 8%");
	assert.strictEqual(payload.payment_terms_template, "PT 30 ngày");
	const info = logic.quote_info_from_state(state);
	assert.strictEqual(info.prepared_by_name, "Nguyễn Văn A");
	assert.strictEqual(info.taxes_and_charges, "VAT 8%");
	assert.strictEqual(info.payment_terms_template, "PT 30 ngày");
	const draft = logic.normalize_draft(logic.serialize_draft(Object.assign({}, state, {
		valid_till_touched: true, currency_touched: true,
	})));
	assert.strictEqual(draft.prepared_by, "user@example.com");
	assert.strictEqual(draft.taxes_and_charges, "VAT 8%");
	assert.strictEqual(draft.payment_terms_template, "PT 30 ngày");
	assert.strictEqual(draft.valid_till_touched, true);
	assert.strictEqual(draft.currency_touched, true);
});

test("A: Mã KH trống ⇒ dùng Mã SP; nhập Mã KH thì giữ mã khách", function () {
	assert.strictEqual(logic.effective_customer_code({ item_code: "SP-01", customer_product_code: "" }), "SP-01");
	assert.strictEqual(logic.effective_customer_code({ product_code: "SP-02" }), "SP-02");
	assert.strictEqual(logic.effective_customer_code({ item_code: "SP-01", customer_product_code: " KH-9 " }), "KH-9");
	const state = {
		customer: "KH-1", customer_display: "Công ty A", quote_date: "2026-12-19",
		valid_till: "2027-01-18", prepared_by: "u@example.com", prepared_by_name: "Nguyễn A",
		rows: [
			{ id: "r1", item_code: "SP-01", product_code: "SP-01", product_name: "Cửa 1", qty: 1, accessory_brand: "DRAHO" },
			{ id: "r2", item_code: "SP-02", product_code: "SP-02", product_name: "Cửa 2", qty: 1, customer_product_code: "KH-02" },
		],
	};
	const payload = logic.build_create_payload(state);
	assert.strictEqual(payload.rows[0].customer_product_code, "SP-01");
	assert.strictEqual(payload.rows[0].accessory_brand, "DRAHO");
	assert.strictEqual(payload.rows[1].customer_product_code, "KH-02");
});

test("E: catalog_link_rows tách dòng Link cho mã SP, tên SP, hãng, hệ, phụ kiện, BOM, phiên bản", function () {
	const rows = logic.catalog_link_rows({
		item_code: "CDMQ-2C + FIX", item_name: "Cửa đi 2 cánh + vách kính",
		brand: "XINGFA", profile_system: "P55", profile_system_name: "Hệ Xingfa 55",
		accessory_brands: ["DRAHO"], accessory_set: "ACC-1", accessory_set_name: "Bộ Draho",
		bom: "BOM-1", bom_code: "BOM-CDMQ-2C", current_version: "V-1", version_name: "v1.0",
	});
	const byLabel = {};
	rows.forEach((r) => { byLabel[r.label] = r; });
	assert.strictEqual(byLabel["Mã SP"].doctype, "Item");
	assert.strictEqual(byLabel["Mã SP"].name, "CDMQ-2C + FIX");
	assert.strictEqual(byLabel["Tên SP"].text, "Cửa đi 2 cánh + vách kính");
	assert.strictEqual(byLabel["Hãng nhôm"].doctype, "Brand");
	assert.strictEqual(byLabel["Hệ nhôm"].doctype, "AL Profile System");
	assert.strictEqual(byLabel["Hãng phụ kiện"].name, "DRAHO");
	assert.strictEqual(byLabel["Bộ phụ kiện"].doctype, "AL Accessory Set");
	assert.strictEqual(byLabel["BOM"].doctype, "AL BOM");
	assert.strictEqual(byLabel["Phiên bản"].doctype, "AL BOM Version");
	assert.strictEqual(byLabel["Phiên bản"].text, "v1.0");
});

test("C: line_metrics quy ước cột mới — nhôm Rộng/Dày/Tổng Dài, kính Rộng×Cao không Dày", function () {
	const alu = logic.line_metrics({ width: 6000, qty: 2, total_qty: 2, unit: "kg", weight_per_unit: 1.2 }, 3, {
		is_aluminum: true, thickness_fallback: 1.4,
	});
	assert.strictEqual(alu.kind, "length");
	assert.strictEqual(alu.display_width, 6000);
	assert.strictEqual(alu.display_height, null);
	assert.strictEqual(alu.display_thickness, 1.4);
	assert.strictEqual(alu.total_length, 6000 * 6);
	assert(Math.abs(alu.kl - 6000 * 6 * 1.2 / 1000) < 1e-9, String(alu.kl));
	const glass = logic.line_metrics({ width: 1200, height: 2200, total_thick_mm: 10, qty: 2, unit: "m²", weight_per_unit: 0 }, 2, {
		is_glass: true,
	});
	assert.strictEqual(glass.kind, "area");
	assert.strictEqual(glass.display_width, 1200);
	assert.strictEqual(glass.display_height, 2200);
	assert.strictEqual(glass.display_thickness, null);
	assert.strictEqual(glass.total_length, null, "Tổng Dài chỉ dành cho vật tư dạng dài, ⛔ m²");
	assert(Math.abs(glass.kl - 1200 * 2200 * 4 / 1000000) < 1e-9, String(glass.kl));
	const acc = logic.line_metrics({ qty: 4, total_qty: 4, unit: "Cái" }, 2);
	assert.strictEqual(acc.display_width, null);
	assert.strictEqual(acc.display_height, null);
	assert.strictEqual(acc.total_length, null);
	assert.strictEqual(acc.kl, 8);
	const vtp = logic.line_metrics({ width: 2500, qty: 1, unit: "m" }, 2);
	assert.strictEqual(vtp.kind, "length");
	assert.strictEqual(vtp.display_width, 2500);
	assert.strictEqual(vtp.total_length, 5000);
	// VTP dạng dài: KL = Tổng Dài × Trọng lượng / 1000 (theo loại vật tư).
	const vtp_len = logic.line_metrics({ width: 2500, qty: 1, unit: "m", weight_per_unit: 0.8 }, 2);
	assert.strictEqual(vtp_len.kind, "length");
	assert(Math.abs(vtp_len.kl - 5000 * 0.8 / 1000) < 1e-9, String(vtp_len.kl));
});

test("C: apply_line_edit sửa thêm góc cắt, giữ khoá cột BOM", function () {
	const row = { id: "r1", qty: 1, al_bom_result: "", result: { lines: [{ qty: 1, unit_price: 10, cut_angle: "" }] } };
	const next = logic.apply_line_edit(row, 0, "cut_angle", " 45° ");
	assert.strictEqual(next.result.lines[0].cut_angle, "45°");
	const ignored = logic.apply_line_edit(next, 0, "width", 999);
	assert.strictEqual(ignored.result.lines[0].width, undefined);
});

test("B/D: toggle_collapsed đảo trạng thái theo từng khoá", function () {
	const map = {};
	assert.strictEqual(logic.toggle_collapsed(map, "cfg"), true);
	assert.strictEqual(map.cfg, true);
	assert.strictEqual(logic.toggle_collapsed(map, "cfg"), false);
	assert.strictEqual(map.cfg, false);
	assert.strictEqual(logic.toggle_collapsed(map, "lines:VL_NHOM"), true);
	assert.strictEqual(map["lines:VL_NHOM"], true);
});

test("B/E/F: Pricing Center dùng ô Link lọc hãng, thu gọn khối, kính đại diện", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf("data-detail-toggle") !== -1, "thiếu nút thu gọn khối");
	assert(src.indexOf("data-group-toggle") !== -1, "thiếu thu gọn nhóm biến đầu vào");
	assert(src.indexOf("data-lines-group-toggle") !== -1, "thiếu thu gọn nhóm vật tư");
	assert(src.indexOf("data-analysis-toggle") !== -1, "thiếu thu gọn nhóm phân tích");
	assert(src.indexOf("glass_representative_item_query") === -1,
		"còn query kính đại diện theo Item — phải chọn kính thực tế từ AL Glass Master");
	assert(src.indexOf("glass_master_query") !== -1, "thiếu query AL Glass Master chuẩn");
	assert(src.indexOf('"AL Glass Master"') !== -1, "ô kính phải trỏ AL Glass Master");
	assert(src.indexOf("accessory_set_query") !== -1, "thiếu query bộ phụ kiện theo hãng");
	assert(src.indexOf("<select class=\"form-control input-sm\" data-catalog-filter") === -1,
		"bộ lọc danh mục còn dùng Select thay vì Link");
	assert(src.indexOf("is_representative_glass") !== -1, "thiếu xử lý kính đại diện");
	assert(src.indexOf("logic.catalog_link_rows(item)") !== -1, "danh mục chưa tách dòng Link");
});

test("A/UX1: phân biệt Mã KH hệ thống điền hộ với Mã KH người dùng nhập", function () {
	assert.strictEqual(logic.customer_code_is_manual({ item_code: "SP-01", customer_product_code: "SP-01" }), false,
		"Mã KH trùng Mã SP cũ không phải mã người dùng nhập");
	assert.strictEqual(logic.customer_code_is_manual({
		item_code: "SP-01", customer_product_code: "SP-01", customer_product_code_auto: true,
	}), false, "cờ hệ thống điền hộ phải thắng");
	assert.strictEqual(logic.customer_code_is_manual({ item_code: "SP-01", customer_product_code: "KH-9" }), true,
		"Mã KH khác Mã SP phải được giữ");
	assert.strictEqual(logic.customer_code_is_manual({ item_code: "SP-01", customer_product_code: "" }), false);
});

test("C/UX1: Nơi cấp lấy lựa chọn/nhãn CT-NM từ metadata, giữ giá trị lạ", function () {
	const meta = { supplier_locations: [
		{ value: "CT", label: "CT", description: "CT = Công trình" },
		{ value: "NM", label: "NM", description: "NM = Nhà xưởng" },
	] };
	assert.deepStrictEqual(logic.supplier_location_values("", meta), ["", "CT", "NM"]);
	assert.deepStrictEqual(logic.supplier_location_values("CT", meta), ["", "CT", "NM"]);
	assert.deepStrictEqual(logic.supplier_location_values("KHO-NGOAI", meta), ["", "CT", "NM", "KHO-NGOAI"]);
	assert.deepStrictEqual(logic.supplier_location_values(" NM ", meta), ["", "CT", "NM"]);
	const opts = logic.supplier_location_options("KHO-NGOAI", meta);
	assert.strictEqual(opts.find((o) => o.value === "CT").label, "CT");
	assert.strictEqual(opts.find((o) => o.value === "NM").label, "NM");
	assert.strictEqual(opts.find((o) => o.value === "CT").description, "CT = Công trình");
	assert.strictEqual(opts.find((o) => o.value === "KHO-NGOAI").label, "KHO-NGOAI",
		"giá trị cũ/lạ giữ nguyên văn, ⛔ đổi thành nhãn bịa");
	// Thiếu metadata: giữ đúng giá trị hiện tại, ⛔ tự bịa CT/NM.
	const bare = logic.supplier_location_options("CT", {});
	assert.deepStrictEqual(bare.map((o) => o.value), ["", "CT"]);
	assert.strictEqual(bare[1].label, "CT");
	// Trang không còn bảng cứng CT/NM trong mã nguồn.
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf('v === "CT"') === -1 && src.indexOf('v === "NM"') === -1,
		"còn map cứng CT/NM trong trang");
	assert(src.indexOf("Nơi cấp chưa đặt tên") === -1);
});

test("2026-12-22: Góc cắt là select lấy lựa chọn từ metadata, giữ giá trị lạ", function () {
	const cut = ["| \\", "/ |", "| |", "/ \\", "\\ /", "\\ |", "| /"];
	const desc = "Mỗi vế là một đầu thanh";
	const meta = { cut_angle_options: cut.map((v) => ({ value: v, label: v, description: desc })) };
	assert.deepStrictEqual(
		logic.cut_angle_options("", meta).map((o) => o.value), [""].concat(cut));
	assert.deepStrictEqual(
		logic.cut_angle_options("| \\", meta).map((o) => o.value), [""].concat(cut));
	assert.deepStrictEqual(
		logic.cut_angle_options(" 45° ", meta).map((o) => o.value), [""].concat(cut).concat(["45°"]));
	assert.strictEqual(logic.cut_angle_options(" 45° ", meta).slice(-1)[0].label, "45°",
		"giá trị cũ/lạ giữ nguyên văn, ⛔ mất dữ liệu");
	// Mô tả cách đọc hai đầu thanh đi kèm từ metadata, ⛔ bịa trong JS.
	assert.strictEqual(logic.cut_angle_options("", meta)[1].description, desc);
	assert.strictEqual(logic.cut_angle_options(" 45° ", meta).slice(-1)[0].description, "",
		"giá trị lạ không có mô tả");
	// Thiếu metadata: giữ đúng giá trị hiện tại, ⛔ tự bịa 7 kiểu cắt.
	assert.deepStrictEqual(
		logic.cut_angle_options("| \\", {}).map((o) => o.value), ["", "| \\"]);
	assert.deepStrictEqual(logic.cut_angle_options("", {}).map((o) => o.value), [""]);
	// Ô góc cắt phải là <select> (không phải input nhập tay).
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(/<select[^>]*data-line-edit="cut_angle"/.test(src),
		"ô Góc cắt phải render bằng <select>");
	assert(/cut_angle_options\(cutVal, state\)\.map\(\(opt\) => \([\s\S]*?<option[^>]*title="\$\{esc\(opt\.description \|\| ""\)\}"/.test(src),
		"option Góc cắt phải gắn title mô tả từ metadata");
	// Trang không hardcode 7 ký hiệu kiểu cắt trong mã nguồn.
	cut.forEach((v) => {
		assert(src.indexOf(JSON.stringify(v)) === -1,
			"còn hardcode kiểu cắt trong JS: " + v);
	});
});

test("E/UX1: Phiên bản chưa đặt tên không tạo link thô", function () {
	const rows = logic.catalog_link_rows({
		item_code: "SP-01", item_name: "Cửa", current_version: "V-1", version_name: "",
	});
	const ver = rows.find((r) => r.label === "Phiên bản");
	assert(ver, "phải có dòng Phiên bản");
	assert.strictEqual(ver.name, "", "thiếu tên thì không link");
	assert.strictEqual(ver.text, "Phiên bản chưa đặt tên");
	const named = logic.catalog_link_rows({
		item_code: "SP-01", item_name: "Cửa", current_version: "V-1", version_name: "Bản 2026",
	}).find((r) => r.label === "Phiên bản");
	assert.strictEqual(named.name, "V-1");
	assert.strictEqual(named.text, "Bản 2026");
});

test("🔴2/UX1: cảnh báo kính đại diện dùng tên đọc được, không phơi mã/kỹ thuật", function () {
	const group = {
		effective_code: "KINH-01", effective_name: "Kính đại diện 01",
		glass_options: [
			{ value: "KINH-01", label: "Kính đại diện 01" },
			{ value: "KINH-02", label: "Kính đại diện 02" },
		],
	};
	assert.strictEqual(logic.glass_display_name(group, "KINH-02"), "Kính đại diện 02");
	assert.strictEqual(logic.glass_display_name(group, "KINH-01"), "Kính đại diện 01");
	assert.strictEqual(logic.glass_display_name(group, "KINH-KHAC"), "");
	const msg = logic.glass_missing_price_message("Kính đại diện 01", "Bảng giá 2026");
	assert(msg.indexOf("Kính đại diện 01") !== -1, msg);
	assert(msg.indexOf("Bảng giá 2026") !== -1, msg);
	assert(msg.indexOf("chọn kính khác") !== -1 || msg.indexOf("Chọn kính khác") !== -1, msg);
	assert(!/KINH-|Item Price|composite|dimension/i.test(msg), msg);
});

test("🟢4/UX1: nhãn màu chờ tải tên thay vì hiện 'Màu chưa đặt tên' (ưu tiên nhãn vừa chọn)", function () {
	assert.strictEqual(logic.color_display_while_loading("WHITE", {}, { WHITE: true }), "Đang tải tên màu…");
	assert.strictEqual(logic.color_display_while_loading("WHITE", { WHITE: "Trắng sứ" }, {}), "Trắng sứ");
	assert.strictEqual(logic.color_display_while_loading("WHITE", { WHITE: "" }, {}), "Màu chưa đặt tên");
	assert.strictEqual(logic.color_display_while_loading("", {}, {}), "");
	// Chọn màu mới từ Link: giữ tạm nhãn vừa chọn, ⛔ nháy «Đang tải tên màu…».
	assert.strictEqual(
		logic.color_display_while_loading("WHITE", {}, { WHITE: true }, "Trắng sứ"),
		"Trắng sứ");
	assert.strictEqual(
		logic.color_display_while_loading("WHITE", { WHITE: "" }, {}, "Trắng sứ"),
		"Trắng sứ");
	// Tên máy chủ trả về vẫn thắng nhãn tạm.
	assert.strictEqual(
		logic.color_display_while_loading("WHITE", { WHITE: "Trắng sứ" }, { WHITE: true }, "Nhãn khác"),
		"Trắng sứ");
	// Mã người-đọc-được giữ nguyên; mã kỹ thuật chưa có tên nào mới báo đang tải.
	assert.strictEqual(logic.color_display_while_loading("Trắng sứ", {}, {}), "Trắng sứ");
	assert.strictEqual(logic.color_display_while_loading("WHITE", {}, { WHITE: true }, "WHITE"),
		"Đang tải tên màu…");
});

test("UX1 vòng 3: link bản ghi mở cùng thẻ, không mũi tên thêm tay, thu gọn cả hàng", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf("attach_link_open") === -1, "còn mũi tên mở bản ghi thêm tay");
	assert(src.indexOf("al-pc-link-open") === -1, "còn anchor al-pc-link-open");
	assert(src.indexOf('target="_blank"') === -1, "link bản ghi còn ép mở thẻ mới khi bấm trái");
	assert(src.indexOf("data-detail-toggle-head") !== -1, "thiếu bấm hàng tiêu đề khối");
	assert(src.indexOf("data-group-toggle-head") !== -1, "thiếu bấm hàng tiêu đề nhóm biến");
	assert(src.indexOf("data-lines-group-toggle-head") !== -1, "thiếu bấm hàng tiêu đề nhóm vật tư");
	assert(src.indexOf("data-analysis-toggle-head") !== -1, "thiếu bấm hàng tiêu đề phân tích");
	assert(src.indexOf("keydown.alpc") !== -1, "thiếu Enter/Space cho hàng tiêu đề");
	assert(src.indexOf("logic.customer_code_is_manual(row)") !== -1, "chưa phân biệt Mã KH tự nhập");
	assert(src.indexOf("glass_missing_price_message") !== -1, "chưa dùng câu cảnh báo kính dễ hiểu");
	assert(src.indexOf("is-warning") !== -1, "thiếu đánh dấu cảnh báo kính");
	assert(src.indexOf("supplier_location_options") !== -1, "chưa giữ Nơi cấp theo metadata");
	assert(src.indexOf("al-pc-col-unit") !== -1, "thiếu chú thích đơn vị dưới tiêu đề cột");
	assert(src.indexOf("totalLenText += \" m²\"") === -1, "còn gắn m² vào ô Tổng Dài");
	assert(src.indexOf('"Mã kính {0} chưa có giá') === -1, "còn câu cảnh báo kính phơi mã");
	assert(src.indexOf("[data-catalog-filter]") === -1, "còn handler chết bộ lọc danh mục");
	assert(src.indexOf("chưa gắn BOM — chọn sản phẩm khác hoặc tạo BOM") !== -1,
		"thiếu thông báo sản phẩm mới chưa gắn BOM");
});


// ── Đợt 2026-12-21 (Owner): kính thực tế, thu gọn đồng nhất, diễn giải 2 mẫu ──

test("2026-12-21: kính theo vị trí dùng AL Glass Master chuẩn, mỗi mã đại diện một trường", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf("glass_representative_item_query") === -1,
		"còn query Item kính đại diện");
	assert(src.indexOf("glass_master_query") !== -1, "thiếu query AL Glass Master");
	assert(src.indexOf('options: g.link_doctype || "AL Glass Master"') !== -1,
		"ô kính phải trỏ DocType do máy chủ trả (AL Glass Master)");
	assert(src.indexOf("glassGroups.forEach((g, idx)") !== -1,
		"phải render một trường cho mỗi nhóm mã kính đại diện trong BOM");
	assert(src.indexOf("if (!g || !g.rep) return;") !== -1);
	// Chưa chọn kính thực tế: ⛔ lấy mã đại diện/mặc định BOM làm kính thật.
	assert(src.indexOf("isRepGlass ? (g.default || g.effective_code") === -1,
		"còn fallback mã đại diện làm kính thực tế");
	assert(src.indexOf('isRepGlass ? "" : (g.effective_code || g.default || "")') !== -1);
	assert(src.indexOf("g.needs_selection") !== -1 && src.indexOf("g.invalid_selection") !== -1,
		"thiếu trạng thái chưa chọn / mã không hợp lệ do máy chủ trả");
	assert(src.indexOf("g.status_message") !== -1, "thiếu câu trạng thái máy chủ");
	assert(src.indexOf("Chưa chọn kính thực tế cho vị trí này") !== -1,
		"thiếu câu trạng thái chưa chọn kính thực tế");
	assert(src.indexOf("const serverMsg = String(d.message || \"\").trim()") !== -1,
		"lỗi mã kính không hợp lệ phải hiển thị đúng câu máy chủ");
});

test("2026-12-21: màu sắc là Link toàn bộ danh mục màu chuẩn, hiện tên màu đọc được", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf("is_representative: 1") === -1, "còn lọc màu đại diện trong JS");
	assert(src.indexOf("is_representative") === -1 || src.indexOf("g.is_representative_glass") !== -1,
		"chỉ được dùng cờ kính đại diện, không lọc màu đại diện");
	// Khôi phục ô màu dạng Link AL Color Standard (⛔ Data + datalist/nhập tự do).
	assert(src.indexOf("color_input_config") === -1, "còn ô màu nhập tự do cũ");
	assert(src.indexOf("attach_color_datalist") === -1, "còn datalist màu cũ");
	assert(src.indexOf("remember_free_color") === -1, "còn ghi nhớ màu tự do cũ");
	assert(src.indexOf('fieldtype: "Link"') !== -1, "thiếu ô màu dạng Link");
	assert(src.indexOf("function color_link_df(") !== -1, "thiếu dựng df Link màu");
	assert(src.indexOf("fieldtype: \"Link\"") !== -1);
	assert(src.indexOf("options: color_doctype_for(") !== -1,
		"DocType màu phải lấy động từ máy chủ (color_doctype)");
	assert(src.indexOf("query: query") !== -1 && src.indexOf("function color_query_for(") !== -1,
		"query màu phải lấy động từ máy chủ");
	assert(src.indexOf("get_display: (val) => color_display_value(state, val)") !== -1,
		"ô màu phải hiện tên màu đọc được (color_name)");
	assert(src.indexOf("function mount_line_color_controls(") !== -1,
		"bảng chi tiết vật tư phải gắn ô màu Link");
	assert(src.indexOf("function refresh_color_link_controls(") !== -1,
		"phải cập nhật tên màu trên ô Link sau khi tải xong");
	assert(src.indexOf("__al_capture_display") !== -1,
		"phải giữ nhãn vừa chọn từ ô Link trước khi đổi tên hiển thị");
	assert(src.indexOf("color_choice_labels") !== -1,
		"phải nhớ tạm nhãn màu vừa chọn theo mã");
	// Tên màu đọc được khi chưa tải xong / đã tải xong.
	const names = { WHITE: "Trắng sứ" };
	const pending = {};
	const shown = logic.color_display_while_loading("WHITE", names, pending);
	assert.strictEqual(shown, "Trắng sứ");
	const loading = logic.color_display_while_loading("NEW-CODE", names, { "NEW-CODE": true });
	assert(loading && loading !== "NEW-CODE" && loading !== "Màu chưa đặt tên",
		"mã màu chưa tải xong phải ở trạng thái đang tải trung tính: " + loading);
	const chosen = logic.color_display_while_loading(
		"NEW-CODE", names, { "NEW-CODE": true }, "Xanh ngọc");
	assert.strictEqual(chosen, "Xanh ngọc",
		"đã có nhãn vừa chọn thì ⛔ nháy «Đang tải tên màu…»");
	// CSS phủ ô Link màu trong bảng Chi tiết vật tư và khối Màu sắc theo nhóm.
	const css = fs.readFileSync(path.join(
		__dirname, "..", "..", "al_selling", "page", "pricing_center", "pricing_center.css"
	), "utf8");
	assert(css.indexOf("td[data-line-color-cell] .frappe-control") !== -1,
		"CSS thiếu phủ control Link màu trong cột Màu sắc bảng vật tư");
	assert(css.indexOf(".al-pc-color-field .frappe-control") !== -1,
		"CSS thiếu phủ control Link màu trong khối Màu sắc theo nhóm");
	assert(css.indexOf(".al-pc-color-input") === -1,
		"còn luật CSS cũ .al-pc-color-input không áp cho control Link");
});

test("2026-12-21: diễn giải mẫu A — Vách kính cố định có chia đố", function () {
	const meta = {
		meta: {
			variable_keys: {
				brand: "_brand", profile_system: "_profile_system",
				accessory_set: "_accessory_set", accessory_brand: "_accessory_brand",
			},
			enum_labels: { IMPORT: "Nhập khẩu" },
			glass_groups: [{
				glass_options: [{ value: "KINH-CLD-17.52", label: "Kính CLD 17.52mm trắng trong" }],
			}],
			variables: [],
		},
		bomConfig: { bucket_meta: [] },
		bucket_meta: [],
		color_names: {},
	};
	const row = {
		product_name: "VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐ",
		description: "VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐ",
		brand: "XINGFA",
		aluminum_origin: "IMPORT",
		glass_summary: "KINH-CLD-17.52",
		accessory_set: "Draho đồng bộ",
	};
	const text = logic.row_summary_text(row, meta);
	const lines = text.split("\n");
	assert.deepStrictEqual(lines, [
		"VÁCH KÍNH CỐ ĐỊNH CÓ CHIA ĐỐ",
		"- Nhôm: Nhôm Xingfa nhập khẩu",
		"- Kính: Kính CLD 17.52mm trắng trong",
		"- Phụ kiện: Draho đồng bộ",
	], text);
});

test("2026-12-21: diễn giải mẫu B — Cửa đi mở quay 1 cánh, khóa đa điểm", function () {
	const glassLabel = "Kính hộp 24,76mm (3mm trắng + 0.38mm PVB màu đen + 3mm trắng + 12mm spacer + 3mm trắng + 0.38mm PVB màu đen + 3mm)";
	const meta = {
		meta: {
			variable_keys: {
				brand: "_brand", profile_system: "_profile_system",
				accessory_set: "_accessory_set", accessory_brand: "_accessory_brand",
			},
			enum_labels: { POWDER_COATED: "Sơn tĩnh điện" },
			color_names: { WHITE: "Trắng" },
			glass_groups: [{
				glass_options: [{ value: "KINH-HOP-24.76", label: glassLabel }],
			}],
			variables: [],
		},
		bomConfig: { bucket_meta: [] },
		bucket_meta: [
			{ code: "VL_NHOM", is_aluminum: true },
			{ code: "VL_PK" },
			{ code: "VL_KINH", is_glass: true },
		],
		color_names: { WHITE: "Trắng" },
	};
	const row = {
		product_name: "Cửa đi mở quay 1 cánh, khóa đa điểm",
		description: "Cửa đi mở quay 1 cánh, khóa đa điểm",
		profile_system: "Technal",
		aluminum_surface: "POWDER_COATED",
		accessory_brand: "TECHNAL",
		glass_summary: "KINH-HOP-24.76",
		result: {
			lines: [
				{ cost_bucket: "VL_NHOM", color: "WHITE" },
				{ cost_bucket: "VL_PK", color: "WHITE" },
				{ cost_bucket: "VL_KINH", is_glass_row: 1 },
			],
		},
	};
	const text = logic.row_summary_text(row, meta);
	assert.deepStrictEqual(text.split("\n"), [
		"Cửa đi mở quay 1 cánh, khóa đa điểm",
		"- Hệ profile: Technal",
		"- Nhôm màu: Sơn tĩnh điện màu trắng",
		"- PKKK: Technal",
		"- Màu PK: Trắng",
		"- Kính: " + glassLabel,
	], text);

	// Thiếu dữ liệu ⇒ chỉ còn dòng tiêu đề, ⛔ chèn dòng nhãn rỗng.
	const bare = logic.row_summary_text({ product_name: "Cửa đơn" }, meta);
	assert.strictEqual(bare, "Cửa đơn");
});

test("2026-12-21: nút thu gọn đồng nhất mọi khối/nhóm, cùng icon/nhãn/aria/vị trí", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	const cssPath = path.join(
		__dirname, "..", "..", "al_selling", "page", "pricing_center", "pricing_center.css"
	);
	const css = fs.readFileSync(cssPath, "utf8");
	assert(src.indexOf("function collapse_button_html(") !== -1);
	assert(src.indexOf("function sync_collapse_button(") !== -1);
	assert(src.indexOf("al-pc-collapse-btn") !== -1);
	assert(src.indexOf("al-pc-collapse-icon") !== -1 && src.indexOf("al-pc-collapse-label") !== -1);
	assert(src.indexOf("al-pc-collapsible-head") !== -1);
	assert(src.indexOf("al-pc-group-toggle") === -1, "còn nút icon-only cũ");
	assert(src.indexOf('class="al-pc-toggle"') === -1, "còn nút thu gọn text-only cũ");
	// Mọi loại khối đều gọi cùng một hàm dựng nút.
	[
		'collapse_button_html("data-detail-toggle"',
		'collapse_button_html("data-group-toggle"',
		'collapse_button_html("data-lines-group-toggle"',
		'collapse_button_html("data-analysis-toggle"',
		'collapse_button_html("data-toggle-block"',
		'collapse_button_html("data-action", "toggle-all"',
	].forEach((token) => {
		assert(src.indexOf(token) !== -1, "thiếu nút thu gọn chung: " + token);
	});
	assert(src.indexOf("data-toggle-block-head") !== -1, "khối ngoài phải bấm được cả hàng tiêu đề");
	assert(src.indexOf("toggle_all_sections") !== -1 && src.indexOf("sync_collapse_button($main.find('[data-action=\"toggle-all\"]')") !== -1);
	[".al-pc-collapse-btn", ".al-pc-collapse-icon", ".al-pc-collapse-label",
		".al-pc-collapsible-head", ".al-pc-collapse-btn-all"].forEach((sel) => {
		assert(css.indexOf(sel) !== -1, "CSS thiếu lớp dùng chung " + sel);
	});
	assert(css.indexOf(".al-pc-group-toggle") === -1, "CSS còn nút icon-only cũ");
});

test("2026-12-21: thẻ sản phẩm và Tổng hợp dùng chung diễn giải mới", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf("function row_description_metadata(state, row)") !== -1);
	assert(src.indexOf("logic.row_summary_text(row, row_description_metadata(state, row))") !== -1);
	// Bảng Tổng hợp và thẻ đều gọi kèm metadata (xuống dòng bằng CSS).
	const count = src.split("logic.row_summary_text(row, row_description_metadata(state, row))").length - 1;
	assert(count >= 3, "cần dùng ở thẻ sản phẩm, Tổng hợp và khi sửa mô tả (" + count + ")");
});

// ── Yêu cầu Owner 2026-12-21: chỉ cảnh báo thiếu biến/kính sau khi bấm tính ──
test("2026-12-21: chưa bấm tính ⇒ dòng thiếu biến/kính trung tính, không cảnh báo", function () {
	const row = logic.row_from_catalog({
		bom: "BOM-1", bom_name: "Cửa đi", item_code: "SP-01", current_version: "V1",
	}, null, { bom: "BOM-1" });
	assert.strictEqual(row.calc_attempted, false, "dòng mới phải chưa bấm tính");
	assert.strictEqual(logic.row_show_warning(row), false);
	assert.strictEqual(logic.row_display_status(row), "unpriced");
	assert.strictEqual(logic.row_status_text(row), "Chưa tính giá");
	assert.strictEqual(logic.row_status_badge_class(row), "al-pc-badge-unpriced");

	// Tự tính ngầm gặp thiếu biến/kính ⇒ giữ trung tính, ⛔ ghi lý do cảnh báo.
	const missing = {
		lines: [],
		errors: [{ message: "Chưa chọn kính thực tế cho vị trí «Kính cánh»." }],
	};
	const quiet = logic.row_with_result(row, missing, {
		vars: { W_mm: 1200 }, params_text: "Chiều rộng: 1200", suppress_warnings: true,
	});
	assert.strictEqual(quiet.calc_attempted, false);
	assert.strictEqual(quiet.calc_status, "unpriced");
	assert.strictEqual(quiet.note, "");
	assert.strictEqual(quiet.result, null);
	assert.strictEqual(logic.row_show_warning(quiet), false);
	assert.strictEqual(logic.row_status_text(quiet), "Chưa tính giá");
	const t = logic.compute_totals([quiet], 10);
	assert.strictEqual(t.error_count, 0, "chưa bấm tính ⇒ ⛔ đếm dòng 'cần kiểm tra'");
	assert.strictEqual(t.unpriced_count, 1);
	assert.strictEqual(t.total_amount, 0);
});

test("2026-12-21: ghi chú kính thiếu/chưa chọn/mã sai/thiếu giá ẩn tới khi bấm tính", function () {
	const g = {
		effective_code: "KINH-01",
		is_representative_glass: true,
		needs_selection: true,
		status_message: "Chưa chọn kính thực tế cho vị trí «Kính cánh».",
		glass_options: [{ value: "KINH-01", label: "Kính đại diện 01" }],
	};
	const hidden = logic.glass_group_note_info(g, "", { calc_attempted: false });
	assert.strictEqual(hidden.warning, false, "chưa bấm tính ⛔ cảnh báo chưa chọn kính");
	assert.strictEqual(hidden.text, "Chưa tính giá");
	const shown = logic.glass_group_note_info(g, "", { calc_attempted: true });
	assert.strictEqual(shown.warning, true);
	assert(shown.text.indexOf("Chưa chọn kính thực tế") !== -1, shown.text);

	const invalid = Object.assign({}, g, {
		needs_selection: false,
		invalid_selection: true,
		effective_code: "KINH-BAD",
		status_message: "Mã kính không có trong danh mục kính chuẩn.",
	});
	assert.strictEqual(logic.glass_group_note_info(invalid, "KINH-BAD", { calc_attempted: false }).warning, false);
	assert.strictEqual(logic.glass_group_note_info(invalid, "KINH-BAD", { calc_attempted: true }).warning, true);

	const noPrice = {
		effective_code: "GM-1", effective_name: "Kính cường lực 10mm",
		has_price: false, price_approx: false, glass_options: [],
	};
	const noPriceHidden = logic.glass_group_note_info(noPrice, "GM-1", { calc_attempted: false });
	assert.strictEqual(noPriceHidden.warning, false, "chưa bấm tính ⛔ cảnh báo thiếu giá kính");
	assert.strictEqual(noPriceHidden.text, "Chưa tính giá");
	const noPriceShown = logic.glass_group_note_info(noPrice, "GM-1", { calc_attempted: true });
	assert.strictEqual(noPriceShown.warning, true);
	assert(noPriceShown.text.indexOf("Kính cường lực 10mm") !== -1, noPriceShown.text);
});

test("2026-12-21: bấm tính mới bật cảnh báo; điền đủ và tính xong thì hết cảnh báo, ra giá", function () {
	const row = logic.row_from_catalog({
		bom: "BOM-1", bom_name: "Cửa đi", item_code: "SP-01", current_version: "V1",
	}, null, { bom: "BOM-1" });
	// Bấm «Tính lại» khi còn thiếu biến/kính ⇒ server trả lỗi ⇒ hiện cảnh báo.
	const clicked = Object.assign({}, row, { calc_attempted: true, qty: 2 });
	const errRow = logic.row_with_result(clicked, {
		lines: [],
		errors: [{ message: "Thiếu tham số bắt buộc: Chiều rộng" }],
	}, {});
	assert.strictEqual(errRow.calc_attempted, true);
	assert.strictEqual(errRow.calc_status, "error");
	assert.strictEqual(logic.row_show_warning(errRow), true);
	assert.strictEqual(logic.row_display_status(errRow), "error");
	assert.strictEqual(logic.row_status_text(errRow), "Cần kiểm tra");
	assert(errRow.note.indexOf("Thiếu tham số bắt buộc") !== -1, errRow.note);
	assert.strictEqual(logic.compute_totals([errRow], 10).error_count, 1);

	// Điền đủ tham số/chọn kính rồi bấm tính lại ⇒ hết cảnh báo, ra giá.
	const okRow = Object.assign({}, errRow, { vars: { W_mm: 1200 } });
	const success = logic.row_with_result(okRow, SAMPLE_RESULT, {
		vars: { W_mm: 1200 }, params_text: "Chiều rộng: 1200",
	});
	assert.strictEqual(success.calc_status, "priced");
	assert.strictEqual(success.calc_attempted, true);
	assert.strictEqual(success.note, "");
	assert.strictEqual(success.unit_price, 1000000);
	assert.strictEqual(success.amount, 2000000);
	assert.strictEqual(logic.row_display_status(success), "priced");
	assert.strictEqual(logic.row_status_text(success), "Đã tính giá");
	assert.strictEqual(logic.compute_totals([success], 10).error_count, 0);

	// Sửa dữ liệu sau khi đã tính (cờ tắt) ⇒ ẩn cảnh báo tới lần bấm tính kế tiếp.
	const edited = Object.assign({}, success, { stale: true, calc_attempted: false });
	assert.strictEqual(logic.row_show_warning(edited), false);
	assert.strictEqual(logic.row_display_status(edited), "unpriced");
	assert.strictEqual(logic.row_status_text(edited), "Chưa tính giá");
	const tEdited = logic.compute_totals([edited], 10);
	assert.strictEqual(tEdited.stale_count, 0);
	assert.strictEqual(tEdited.error_count, 0);
});

test("2026-12-21: pricing_center bật/tắt cờ calc_attempted và nối ghi chú kính theo cờ", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf("calc_attempted") !== -1, "thiếu cờ calc_attempted");
	const activeStart = src.indexOf("function recalc_active_row(");
	assert(activeStart !== -1);
	const activeBody = src.slice(activeStart, src.indexOf("function maybe_auto_recalc_row(", activeStart));
	assert(activeBody.indexOf("calc_attempted = true") !== -1, "bấm «Tính lại» phải bật cờ");
	const allStart = src.indexOf("function recalc_all_rows(");
	const allBody = src.slice(allStart, src.indexOf("function on_line_edit(", allStart));
	assert(allBody.indexOf("calc_attempted = true") !== -1, "«Tính lại tất cả» phải bật cờ");
	assert(allBody.indexOf("r.calc_attempted = true") !== -1);
	const staleStart = src.indexOf("function mark_row_stale(");
	const staleBody = src.slice(staleStart, src.indexOf("function schedule_auto_recalc(", staleStart));
	assert(staleBody.indexOf("calc_attempted = false") !== -1, "đổi dữ liệu phải tắt cờ");
	const loadedStart = src.indexOf("function normalize_loaded_row(");
	const loadedBody = src.slice(loadedStart, src.indexOf("function restore_draft(", loadedStart));
	assert(loadedBody.indexOf("calc_attempted: false") !== -1, "nạp báo giá/nháp mới phải tắt cờ");
	assert(loadedBody.indexOf('note: ""') !== -1,
		"nạp báo giá/nháp mới ⛔ mang ghi chú/lỗi tính giá cũ ra màn hình");
	const resetStart = src.indexOf("function reset_row_calc_for_product(");
	const resetBody = src.slice(resetStart, src.indexOf("function change_row_item(", resetStart));
	assert(resetBody.indexOf("calc_attempted = false") !== -1, "đổi sản phẩm phải tắt cờ");
	const changeBomStart = src.indexOf("function change_row_bom(");
	const changeBomBody = src.slice(changeBomStart, src.indexOf("function reload_active_meta(", changeBomStart));
	assert(changeBomBody.indexOf("calc_attempted = false") !== -1, "đổi BOM phải tắt cờ");
	assert(src.indexOf("suppress_warnings") !== -1, "tự tính nền phải ẩn cảnh báo khi chưa bấm tính");
	assert(src.indexOf("calc_attempted: !!row.calc_attempted") !== -1,
		"ghi chú kính theo cờ bấm tính của dòng");
	assert(src.indexOf("if (!current.calc_attempted)") !== -1,
		"tra giá kính chưa bấm tính phải giữ trung tính");
	assert(src.indexOf("logic.row_show_warning(row)") !== -1,
		"cảnh báo đầu khối Chi tiết phải theo cờ");
	assert(src.indexOf("const any_attempted = rows.some((r) => logic.row_calc_attempted(r))") !== -1,
		"chưa bấm tính ⇒ ⛔ hiện dải nhắc màu vàng ở Tổng hợp");
});

test("2026-12-21: báo giá đã submit ⇒ chỉ xem; nháp ⇒ sửa & cập nhật", function () {
	const draft = logic.quotation_access({
		docstatus: 0, status_label: "Nháp", editable: true, can_update: true,
		is_submitted: false,
	});
	assert.strictEqual(draft.editable, true);
	assert.strictEqual(draft.can_update, true);
	assert.strictEqual(draft.is_submitted, false);
	assert.strictEqual(draft.status_label, "Nháp");
	const submitted = logic.quotation_access({
		docstatus: 1, status_label: "Đã submit", editable: false, can_update: false,
		is_submitted: true,
	});
	assert.strictEqual(submitted.editable, false);
	assert.strictEqual(submitted.can_update, false);
	assert.strictEqual(submitted.is_submitted, true);
	assert.strictEqual(submitted.status_label, "Đã submit");
	// Thiếu cờ máy chủ vẫn suy đúng từ docstatus.
	const fallbackSubmitted = logic.quotation_access({ docstatus: 1 });
	assert.strictEqual(fallbackSubmitted.editable, false);
	assert.strictEqual(fallbackSubmitted.is_submitted, true);
	assert.strictEqual(fallbackSubmitted.status_label, "Đã submit");
	const cancelled = logic.quotation_access({ docstatus: 2 });
	assert.strictEqual(cancelled.editable, false);
	assert.strictEqual(cancelled.is_submitted, false);
	// Trạng thái chỉ-xem khoá nút tạo/cập nhật báo giá.
	const roBtn = logic.create_quote_button({
		loaded_quotation: "QTN-01", read_only: true, loaded_is_submitted: true,
	});
	assert.strictEqual(roBtn.disabled, true);
	assert(roBtn.label.indexOf("chỉ xem") !== -1, roBtn.label);
});

test("2026-12-21: danh sách tải báo giá chỉ giữ Nháp/Đã submit", function () {
	const list = logic.pricing_quotation_list([
		{ name: "Q1", docstatus: 0, status_label: "Nháp", editable: true, can_update: true, is_submitted: false },
		{ name: "Q2", docstatus: 1, status_label: "Đã submit", editable: false, can_update: false, is_submitted: true },
		{ name: "Q3", docstatus: 2, status_label: "Đã huỷ" },
	]);
	assert.deepStrictEqual(list.map((q) => q.name), ["Q1", "Q2"]);
	assert.strictEqual(list[0].editable, true);
	assert.strictEqual(list[1].editable, false);
	assert.strictEqual(list[1].status_label, "Đã submit");
});

test("2026-12-21: nút hành động + yêu cầu lưu theo draft/submit", function () {
	const draftState = {
		loaded_quotation: "QTN-NHAP", read_only: false, loaded_editable: true,
		loaded_docstatus: 0, loaded_is_submitted: false,
		customer: "KH-1", quote_date: "2026-12-21",
		rows: [{ item_code: "SP-1", qty: 1, calc_status: "priced", unit_price: 100, price_before_vat: 100, amount: 100 }],
	};
	const draftBtn = logic.create_quote_button(draftState);
	assert.strictEqual(draftBtn.label, "Cập nhật báo giá");
	assert.strictEqual(draftBtn.disabled, false);
	const updateReq = logic.save_quotation_request(draftState);
	assert.strictEqual(updateReq.method, "alumglass.api.pricing_center.update_quotation_from_rows");
	assert.strictEqual(updateReq.updating, true);
	assert.strictEqual(updateReq.quotation, "QTN-NHAP");
	assert.strictEqual(updateReq.args.quotation, "QTN-NHAP");
	assert.strictEqual(typeof updateReq.args.rows, "string");
	assert.strictEqual(JSON.parse(updateReq.args.rows)[0].item_code, "SP-1");

	const newReq = logic.save_quotation_request({
		customer: "KH-1", quote_date: "2026-12-21", rows: [],
	});
	assert.strictEqual(newReq.method, "alumglass.api.pricing_center.create_quotation_from_rows");
	assert.strictEqual(newReq.updating, false);
	assert.strictEqual("quotation" in newReq.args, false, "tạo mới ⛔ gửi kèm tên báo giá cũ");

	const submittedState = {
		loaded_quotation: "QTN-SUBMIT", read_only: true, loaded_is_submitted: true,
		loaded_docstatus: 1, loaded_editable: false, customer: "KH-1",
		quote_date: "2026-12-21", rows: [],
	};
	assert.strictEqual(logic.quotation_read_only(submittedState), true);
	assert.strictEqual(logic.save_quotation_request(submittedState), null,
		"báo giá đã submit ⛔ gửi yêu cầu sửa");
	assert.strictEqual(logic.create_quote_button(submittedState).disabled, true);
});

test("2026-12-21: khoá UI chỉ-xem + tách bản nháp mới có trong mã trang", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	assert(src.indexOf("function apply_read_only_state(") !== -1);
	assert(src.indexOf("data-readonly-disabled") !== -1);
	assert(src.indexOf("function detach_to_new_draft(") !== -1);
	assert(src.indexOf('data-action="new-draft-from-loaded"') !== -1);
	assert(src.indexOf("state.read_only") !== -1);
	assert(src.indexOf("update_quotation_from_rows") !== -1);
	assert(src.indexOf("if (!o.quiet) close_modal(state);") !== -1);
});

// ── Đồng bộ hai chiều Pricing Center ↔ Quotation (2026-12-21) ────────
test("2026-12-21: ảnh sản phẩm gửi kèm cờ xoá ảnh khi cập nhật báo giá", function () {
	const payload = logic.build_create_payload({
		customer: "KH-1", quote_date: "2026-12-21",
		rows: [
			{ item_code: "SP-1", product_name: "Cửa", qty: 1, calc_status: "priced",
				price_before_vat: 100, unit_price: 100, amount: 100,
				item_image: "/files/new.png", al_bom: "BOM-1", al_bom_vars: "{}" },
			{ item_code: "SP-2", product_name: "Vách", qty: 1, calc_status: "priced",
				price_before_vat: 200, unit_price: 200, amount: 200,
				item_image: "", image_cleared: true, al_bom: "BOM-1", al_bom_vars: "{}" },
		],
	});
	assert.strictEqual(payload.rows[0].item_image, "/files/new.png");
	assert.strictEqual(payload.rows[0].image, "/files/new.png");
	assert.strictEqual(payload.rows[0].image_cleared, false);
	assert.strictEqual(payload.rows[1].item_image, "");
	assert.strictEqual(payload.rows[1].image, "");
	assert.strictEqual(payload.rows[1].image_cleared, true);
	// ĐÃ XOÁ ẢNH: cờ đi cùng payload ⇒ máy chủ lưu ảnh trống thay vì điền lại
	// ảnh Item mặc định.
	const req = logic.save_quotation_request({
		loaded_quotation: "QTN-NHAP", read_only: false, loaded_editable: true,
		loaded_docstatus: 0, customer: "KH-1", quote_date: "2026-12-21",
		rows: payload.rows,
	});
	const sent = JSON.parse(req.args.rows);
	assert.strictEqual(sent[1].image_cleared, true);
	assert.strictEqual(sent[1].image, "");
	// Đổi ảnh/xoá ảnh trong trang cập nhật cờ tương ứng.
	const src = fs.readFileSync(PAGE_JS, "utf8");
	const clearStart = src.indexOf("function clear_row_image(");
	const clearBody = src.slice(clearStart, src.indexOf("function add_extra_var(", clearStart));
	assert(clearBody.indexOf("row.image_cleared = true") !== -1, "xoá ảnh phải bật cờ image_cleared");
	const changeStart = src.indexOf("function change_row_image(");
	const changeBody = src.slice(changeStart, clearStart);
	assert(changeBody.indexOf("row.image_cleared = false") !== -1, "đổi ảnh phải tắt cờ image_cleared");
	const applied = logic.row_from_apply(
		{ item_name: "Cửa", product_code: "SP-1", al_bom: "BOM-1", qty: 1, price_before_vat: 10 },
		{ image_cleared: true, item_image: "" }
	);
	assert.strictEqual(applied.image_cleared, true);
});

test("2026-12-21: gộp biến theo metadata BOM hiện tại — giữ giá trị, thêm default, bỏ biến cũ", function () {
	const meta = {
		variables: [
			{ var_name: "keep_var", var_label: "Giữ", var_type: "Float", default_value: 1 },
			{ var_name: "new_var", var_label: "Biến mới", var_type: "Float", default_value: 7 },
			{ var_name: "glass_pick", var_label: "Kính", var_type: "Data" },
		],
		variable_keys: QUICK_META.variable_keys,
	};
	const config = {
		selection_variables: [
			{ var_name: "sel_new", var_type: "Select", select_options: "A\nB" },
		],
	};
	const vars = logic.vars_with_config_defaults({
		keep_var: 99,
		removed_var: "x",
		glass_pick: "KINH-01",
		_brand: "XINGFA",
		glass_master: "KINH-01",
		extra_vars: { custom: "1" },
	}, meta, config);
	assert.strictEqual(vars.keep_var, 99, "giữ giá trị người dùng đã nhập");
	assert.strictEqual(vars.new_var, 7, "bổ sung biến mới với default");
	assert.strictEqual(vars.sel_new, "A", "biến lựa chọn mới lấy option đầu");
	assert.strictEqual(vars.removed_var, undefined, "bỏ biến không còn định nghĩa");
	assert.strictEqual(vars.glass_pick, "KINH-01");
	assert.strictEqual(vars._brand, "XINGFA", "giữ khoá kỹ thuật máy chủ khai");
	assert.strictEqual(vars.glass_master, "KINH-01", "giữ khoá kỹ thuật máy chủ khai");
	assert.deepStrictEqual(vars.extra_vars, { custom: "1" }, "giữ extra_vars");
	// Thiếu danh sách biến (metadata chưa nạp) ⇒ không xoá dữ liệu người dùng.
	const untouched = logic.vars_with_config_defaults({ a: 1 }, {}, {});
	assert.deepStrictEqual(untouched, { a: 1 });
});

test("2026-12-21: tải lại báo giá bỏ cache trang, đọc lại thiết lập máy chủ", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	const loadStart = src.indexOf("function apply_loaded_quotation(");
	const loadEnd = src.indexOf("function show_loaded_banner(", loadStart);
	const body = src.slice(loadStart, loadEnd);
	assert(loadStart !== -1 && body.length > 0);
	assert(body.indexOf("state.meta_cache = {}") !== -1, "phải xoá meta_cache khi tải lại báo giá");
	assert(body.indexOf("state.color_names = {}") !== -1, "phải bỏ tên màu cũ để nạp lại theo dữ liệu hiện tại");
	assert(body.indexOf("state.link_display = {}") !== -1, "phải bỏ tên Link cũ");
	assert(body.indexOf('load_quote_defaults(state, { apply_defaults: false })') !== -1,
		"phải làm mới danh mục/cấu hình máy chủ khi tải báo giá");
	assert(body.indexOf('state.quote_date = info.quote_date || ""') !== -1,
		"ngày báo giá phải lấy đúng giá trị hiện tại");
	assert(body.indexOf("state.validity_days = _num(info.validity_days) > 0 ? _num(info.validity_days) : 0") !== -1,
		"hiệu lực phải cập nhật lại kể cả khi về 0");
	// load_quote_defaults cho phép chỉ làm mới cấu hình, ⛔ ghi đè đầu báo giá đã tải.
	const defStart = src.indexOf("function load_quote_defaults(");
	const defEnd = src.indexOf("function render_all(", defStart);
	const defBody = src.slice(defStart, defEnd);
	assert(defBody.indexOf("const apply_defaults = o.apply_defaults !== false;") !== -1);
	assert(defBody.indexOf("if (apply_defaults)") !== -1);
	// Phiên bản BOM hiện tại được đối chiếu từ cấu hình máy chủ.
	assert(src.indexOf("function sync_row_bom_version(") !== -1);
	assert(src.indexOf("sync_row_bom_version(current, config_res)") !== -1);
	assert(src.indexOf("sync_row_bom_version(current_row, config_res)") !== -1);
	// Đổi BOM/phiên bản phải xoá cache meta của BOM đó rồi mới nạp lại.
	const reloadStart = src.indexOf("function reload_active_meta(");
	const reloadBody = src.slice(reloadStart, src.indexOf("function bucket_meta_for(", reloadStart));
	assert(reloadBody.indexOf("delete state.meta_cache[key]") !== -1,
		"đổi BOM/phiên bản phải xoá cache meta cũ của BOM đó");
});

test("2026-12-21: thu gọn khối Sản phẩm trong báo giá + Chi tiết báo giá tính toán", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	const css = fs.readFileSync(path.join(
		__dirname, "..", "..", "al_selling", "page", "pricing_center", "pricing_center.css"
	), "utf8");
	assert(src.indexOf("collapsed_blocks: {}") !== -1, "thiếu trạng thái thu gọn khối trong state");
	assert(src.indexOf('data-toggle-block-head="products"') !== -1,
		"khối Sản phẩm trong báo giá thiếu hàng tiêu đề thu gọn");
	assert(src.indexOf('data-toggle-block-head="detail"') !== -1,
		"khối Chi tiết báo giá tính toán thiếu hàng tiêu đề thu gọn");
	assert(src.indexOf('collapse_button_html("data-toggle-block", "products", false)') !== -1,
		"khối Sản phẩm phải dùng nút thu gọn đồng nhất");
	assert(src.indexOf('collapse_button_html("data-toggle-block", "detail", false)') !== -1,
		"khối Chi tiết phải dùng nút thu gọn đồng nhất");
	assert(src.indexOf('data-block="detail"') !== -1);
	assert(src.indexOf('data-role="detail_root"') !== -1);
	assert(src.indexOf("function sync_block_collapse_state(state)") !== -1);
	const syncStart = src.indexOf("function sync_block_collapse_state(");
	const syncEnd = src.indexOf("// Đầu trang + thẻ sản phẩm", syncStart);
	const syncBody = src.slice(syncStart, syncEnd);
	assert(syncBody.indexOf('toggleClass("is-collapsed"') !== -1);
	assert(syncBody.indexOf('"aria-expanded"') !== -1);
	assert(syncBody.indexOf("sync_collapse_button") !== -1);
	assert(src.indexOf("sync_block_collapse_state(state);") !== -1, "render_all phải áp trạng thái thu gọn");
	const toggleStart = src.indexOf("function toggle_block_from(");
	const toggleEnd = src.indexOf("$main.on(\"click.alpc\", \"[data-toggle-block]\"", toggleStart);
	const toggleBody = src.slice(toggleStart, toggleEnd);
	assert(toggleBody.indexOf("state.collapsed_blocks[block] = true") !== -1,
		"bấm thu gọn phải lưu trạng thái vào state");
	assert(toggleBody.indexOf("delete state.collapsed_blocks[block]") !== -1,
		"bấm mở rộng phải xoá trạng thái thu gọn");
	// Cùng kiểu nút thu gọn chuẩn hoá: class, cursor pointer, bấm cả hàng tiêu đề.
	assert(src.indexOf('class="al-pc-card-head al-pc-collapsible-head" tabindex="0" data-toggle-block-head="products"') !== -1);
	assert(src.indexOf('class="al-pc-card-head al-pc-collapsible-head" tabindex="0" data-toggle-block-head="detail"') !== -1);
	assert(css.indexOf(".al-pc-card.is-collapsed .al-pc-card-body") !== -1);
	assert(css.indexOf('.al-pc-card.is-collapsed [data-role="detail_root"]') !== -1);
	assert(css.indexOf(".al-pc-collapsible-head { cursor: pointer; }") !== -1);
	assert(src.indexOf('$main.on("click.alpc", "[data-toggle-block-head]"') !== -1,
		"phải bấm được cả hàng tiêu đề để thu gọn/mở rộng");
});

test("2026-12-21: dòng thiếu cờ calc_attempted coi như chưa bấm tính, không cảnh báo", function () {
	const legacy = { calc_status: "error", note: "Thiếu tham số bắt buộc" };
	assert.strictEqual(logic.row_calc_attempted(legacy), false);
	assert.strictEqual(logic.row_show_warning(legacy), false);
	assert.strictEqual(logic.row_display_status(legacy), "unpriced");
	assert.strictEqual(logic.row_status_text(legacy), "Chưa tính giá");
	const t = logic.compute_totals([legacy], 10);
	assert.strictEqual(t.error_count, 0, "thiếu cờ ⇒ ⛔ đếm lỗi/cảnh báo");
	assert.strictEqual(t.unpriced_count, 1);
	const legacyStale = { calc_status: "priced", stale: true };
	assert.strictEqual(logic.row_display_status(legacyStale), "unpriced");
	assert.strictEqual(logic.compute_totals([legacyStale], 10).stale_count, 0,
		"thiếu cờ ⇒ ⛔ đếm dòng stale");
	// Chỉ đúng boolean true mới bật cảnh báo (chuỗi "false" không bật oan).
	assert.strictEqual(logic.row_calc_attempted({ calc_attempted: "false" }), false);
});

test("2026-12-21: chữ ký tính giá đổi theo tham số/Bảng giá/Loại tiền, giữ nguyên khi trùng", function () {
	const opts = { price_list: "BG-1", currency: "VND" };
	const row = {
		al_bom: "BOM-1", al_bom_version: "V1", al_bom_vars: JSON.stringify({ W_mm: 1200 }),
		qty: 1, uom: "Bộ", item_code: "SP-01",
	};
	const sig = logic.calc_signature(row, opts);
	assert.strictEqual(logic.calc_signature(Object.assign({}, row), opts), sig,
		"cùng dữ liệu ⇒ cùng chữ ký (không tự tính lặp)");
	assert.notStrictEqual(logic.calc_signature(Object.assign({}, row, { al_bom_vars: JSON.stringify({ W_mm: 1300 }) }), opts), sig);
	assert.notStrictEqual(logic.calc_signature(Object.assign({}, row, { qty: 2 }), opts), sig);
	assert.notStrictEqual(logic.calc_signature(row, { price_list: "BG-2", currency: "VND" }), sig);
	assert.notStrictEqual(logic.calc_signature(row, { price_list: "BG-1", currency: "USD" }), sig);
});

test("2026-12-21: Pricing Center gọi API batch meta/preview, cache và chống tự tính lặp", function () {
	const src = fs.readFileSync(PAGE_JS, "utf8");
	const preStart = src.indexOf("function preload_rows_meta(");
	assert(preStart !== -1);
	const preEnd = src.indexOf("// Nội dung Chi tiết sản phẩm", preStart);
	const preBody = src.slice(preStart, preEnd);
	assert(preBody.indexOf("alumglass.api.pricing_center.get_pricing_rows_meta") !== -1,
		"preload phải gọi API batch meta 1 request");
	assert(preBody.indexOf("fetch_row_meta(state, row") !== -1,
		"lỗi batch/dòng lỗi phải rơi về nạp lẻ từng dòng");
	assert(preBody.indexOf("apply_preloaded_meta") !== -1,
		"phải ghi meta/config/var_meta batch vào cache dòng");
	// Meta key chỉ theo cấu hình BOM (⛔ đổi biến làm mất cache meta).
	const k1 = logic.meta_key_for_row({ al_bom: "BOM-1", al_bom_version: "V1", profile_system: "P1", accessory_set: "A1", accessory_brand: "B1", al_bom_vars: JSON.stringify({ W_mm: 1 }) });
	const k2 = logic.meta_key_for_row({ al_bom: "BOM-1", al_bom_version: "V1", profile_system: "P1", accessory_set: "A1", accessory_brand: "B1", al_bom_vars: JSON.stringify({ W_mm: 2 }) });
	assert.strictEqual(k1, k2, "đổi tham số ⛔ làm mất cache meta cấu hình");
	assert.strictEqual(k1, "BOM-1|V1|P1|A1|B1");
	// Cache nhóm biến theo tập tên.
	assert(src.indexOf("function fetch_var_groups_cached(") !== -1);
	assert(src.indexOf("state.var_groups_cache") !== -1);
	// Auto recalc & «Tính lại tất cả» dùng batch preview; dòng đơn vẫn preview_bom_pricing.
	const autoStart = src.indexOf("function maybe_auto_recalc_all(");
	const autoEnd = src.indexOf("function apply_auto_batch_outcomes(", autoStart);
	const autoBody = src.slice(autoStart, autoEnd);
	assert(autoBody.indexOf("preview_bom_pricing_batch") !== -1, "tự tính nhiều dòng phải gộp 1 request batch");
	assert(autoBody.indexOf("_auto_calc_key === sig") !== -1, "phải chặn tự tính lặp theo chữ ký");
	assert(autoBody.indexOf("state.param_dialog_open") !== -1, "đang mở hộp thoại ⛔ tự tính nền");
	assert(autoBody.indexOf("state.read_only") !== -1, "chỉ xem ⛔ tự tính");
	const allStart = src.indexOf("function recalc_all_rows(");
	const allBody = src.slice(allStart, src.indexOf("function on_line_edit(", allStart));
	assert(allBody.indexOf("preload_rows_meta(state, rows") !== -1, "tính lại tất cả phải nạp meta 1 batch");
	assert(allBody.indexOf("preview_bom_pricing_batch") !== -1, "tính lại tất cả phải gọi preview batch");
	assert(src.indexOf('method: "alumglass.api.pricing_center.preview_bom_pricing"') !== -1,
		"một dòng vẫn dùng preview_bom_pricing đơn");
	// Sửa dòng chi tiết chỉ vẽ lại bảng/tab, ⛔ dựng lại toàn bộ form tham số.
	const editStart = src.indexOf("function on_line_edit(");
	const editBody = src.slice(editStart, src.indexOf("function delete_row(", editStart));
	assert(editBody.indexOf("render_detail_body(state)") === -1);
	assert(editBody.indexOf("render_detail_tabs(state)") !== -1);
	// Danh mục mặc định gộp lượt gọi trùng + cache ngắn.
	assert(src.indexOf("state.quote_defaults_loading") !== -1);
	assert(src.indexOf("apply_quote_defaults_data") !== -1);
	// Lỗi mất kết nối tra giá kính chưa bấm tính giữ trung tính.
	const glassStart = src.indexOf("function fetch_glass_price(");
	const glassEnd = src.indexOf("function render_extra_vars(", glassStart);
	const glassBody = src.slice(glassStart, glassEnd);
	assert(glassBody.indexOf("if (!current.calc_attempted)") !== -1);
	assert(glassBody.indexOf("warning: true") !== -1);
});

test("2026-12-22: 4 dòng kính BOM-CDMQ-4C đủ kích thước ⇒ area, không Tổng Dài, KL > 0", function () {
	// Bốn kích thước chuẩn CDMQ-4C (seed_demo_data) + offset hệ XINGFA_55.
	const W = 3600, H = 3200, nPanel = 4;
	const TransomHeightTop = 600, TransomHeightBottom = 400;
	const SideLiteWidth = 800, SideLiteHeight = 2800;
	const OFFSET_FIXED = 50, OFFSET_GLASS = 90;
	const glassLines = [
		{
			slug: "kinh_fixed_top",
			width: W - 2 * OFFSET_FIXED,
			height: TransomHeightTop - OFFSET_FIXED,
			qty: 1,
		},
		{
			slug: "kinh_fixed_bottom",
			width: W - 2 * OFFSET_FIXED,
			height: TransomHeightBottom - OFFSET_FIXED,
			qty: 1,
		},
		{
			slug: "kinh_canh",
			width: W / nPanel - OFFSET_GLASS,
			height: (H - TransomHeightTop - TransomHeightBottom) - OFFSET_GLASS,
			qty: nPanel,
		},
		{
			slug: "kinh_sidelite",
			width: SideLiteWidth - 2 * OFFSET_FIXED,
			height: SideLiteHeight - 2 * OFFSET_FIXED,
			qty: 1,
		},
	];
	glassLines.forEach(function (ln) {
		assert(ln.height > 0, ln.slug + ": chiều cao kính phải > 0 (đủ 4 biến 4C)");
		const m = logic.line_metrics(Object.assign({ unit: "m²" }, ln), 1, { is_glass: true });
		assert.strictEqual(m.kind, "area", ln.slug + ": phải nhận diện tấm 2D");
		assert.strictEqual(m.display_width, ln.width, ln.slug + ": Rộng ở cột Rộng");
		assert.strictEqual(m.display_height, ln.height, ln.slug + ": Cao ở cột Cao");
		assert.strictEqual(m.display_thickness, null, ln.slug + ": kính không điền Dày");
		assert.strictEqual(m.total_length, null, ln.slug + ": kính 2D không có Tổng Dài");
		assert(m.kl > 0, ln.slug + ": KL kính phải > 0");
		assert(
			Math.abs(m.kl - ln.width * ln.height * ln.qty / 1000000) < 1e-9,
			ln.slug + ": KL = Rộng × Cao × Tổng SL / 1.000.000"
		);
	});
});

console.log("");
console.log("TOTAL: " + (passed + failed.length) + "  PASS: " + passed + "  FAIL: " + failed.length);
if (failed.length) {
	console.log("FAILED: " + failed.join(" | "));
	process.exit(1);
}
