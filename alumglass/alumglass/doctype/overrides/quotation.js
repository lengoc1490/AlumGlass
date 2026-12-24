// ═══════════════════════════════════════════════════════════════════════════
// AlumGlass — Quotation override: Row buttons + ItemParamDialog + BOMDialog
// ═══════════════════════════════════════════════════════════════════════════
// Tổ chức theo eupapp: toàn bộ logic per-doctype nằm trong 1 file override
// load qua doctype_js của "Quotation" — KHÔNG load toàn trang qua app_include_js.
//
// ── ItemParamDialog ────────────────────────────────────────────────────────
//   Dialog tham số BOM cho TỪNG dòng con Quotation Item.
//   - Biến đầu vào render động từ Variable Set (alumglass.api.get_variable_set_for_bom)
//   - Layout 2 cột thoáng, không hardcode field nào
//   - Biến mở rộng = Table field chuẩn Frappe (add/delete row)
//   - Preview tính giá async (realtime "alumglass_bom_calc_done", spinner)
//   - Đổi BOM → chỉ re-render vùng biến trong dialog CŨ (không recreate dialog)
//
// ── BOMDialog ──────────────────────────────────────────────────────────────
//   Dialog kết quả tính giá BOM (tách từ public/js/bom_dialog.js, gộp vào đây)
// ═══════════════════════════════════════════════════════════════════════════


// Khi chạy test Node (`require("quotation.js")`): nạp lõi dùng chung như
// trình duyệt đã nạp qua app_include_js. Trình duyệt không có `module`.
if (typeof module !== "undefined" && module.exports && typeof require === "function") {
    require("../../../public/js/quotation_dialog_core.js");
}
frappe.provide("alumglass.quotation");

// Dấu phiên bản của tệp này — để kiểm nhanh trên site xem trình duyệt đã nạp
// bản mới chưa (gõ `alumglass.__build__` trong Console). Frappe nhúng tệp này
// vào form meta (`__js`) rồi CACHE ở Redis khi site tắt developer mode ⇒ kéo mã
// mới + `bench restart` KHÔNG đủ; `bench migrate` xoá cache qua
// `alumglass.setup.cache_bust.after_migrate`. Xem docs/ops/cap-nhat-ma-va-cache.md.
alumglass.__build__ = "2026-12-24a";
console.info("AlumGlass quotation.js build", alumglass.__build__);


// ═══════════════════════════════════════════════════════════════════════════
// BOMDialog — dialog kết quả tính giá BOM (tách từ public/js/bom_dialog.js)
// ═══════════════════════════════════════════════════════════════════════════
alumglass.BOMDialog = class BOMDialog {
    // `params` (tuỳ chọn) = tham số dòng ĐANG NẰM TRÊN FORM (al_bom,
    // al_bom_version, al_bom_vars…). Có params ⇒ cửa sổ này chạy
    // `preview_bom` (⛔ không ghi DB) ngay, không đọc trạng thái cũ trong DB —
    // dòng có thể mới hơn bản đã lưu. Không params (lời gọi bên ngoài) ⇒ vẫn
    // hiện trạng cũ đọc `al_calc_status` trong DB.
    //
    // `frm` (tuỳ chọn) = form Quotation đang mở — cần để nút "Áp dụng vào dòng"
    // ghi kết quả xuống dòng TRÊN FORM (⛔ vẫn không ghi DB). Không truyền ⇒
    // rơi về `cur_frm`.
    constructor(quotation_item_name, params, frm) {
        this.quotation_item_name = quotation_item_name;
        this.params = params || null;
        this.frm = frm || null;
        this.dialog = null;
        this._realtime_handler = null;
        // Cửa sổ còn mở? Kết quả job nền về MUỘN (sau khi người dùng đã đóng
        // bằng X/Esc) ⛔ được tự bật lại cửa sổ — người dùng đã chủ động đóng.
        this._dialog_open = false;
        // Kết quả đang HIỂN THỊ — nút "Áp dụng vào dòng" dùng đúng số này.
        this._result = null;
        // Kết quả đọc từ DB (mở cửa sổ ⛔ kèm tham số) ⇒ dòng đã mang số đó:
        // ⛔ ghi lại, ⛔ hiện câu "chưa ghi vào báo giá" (nói sai sự thật).
        this._result_from_db = false;
        // Cờ "người dùng đã bấm tính toán/áp dụng" (yêu cầu Owner 2026-12-21).
        // Bật khi bấm «Áp dụng vào dòng» — trước đó ẩn cảnh báo thiếu dữ liệu
        // (thiếu biến, chưa chọn kính, mã kính sai, thiếu lựa chọn phụ kiện).
        this._calc_attempted = false;
    }

    // Tuỳ chọn bảng Chi tiết vật tư: số lượng báo giá của dòng (nhân Tổng SL /
    // Thành tiền) — lấy từ params (đang tính) hoặc dòng trên form; thiếu ⇒ 1.
    _line_table_opts() {
        let qty = 0;
        if (this.params && this.params.qty !== undefined && this.params.qty !== null) {
            qty = Number(this.params.qty);
        }
        if (!(qty > 0) && this.frm && this.frm.doc && Array.isArray(this.frm.doc.items)) {
            const row = this.frm.doc.items.find((r) => r && r.name === this.quotation_item_name);
            if (row) qty = Number(row.qty);
        }
        return { row_qty: qty > 0 ? qty : 1 };
    }

    show() {
        // Mở dialog mới ⇒ ngữ cảnh mới: tắt cờ cho tới khi bấm «Áp dụng».
        this._calc_attempted = false;
        this.dialog = new frappe.ui.Dialog({
            title: __("Kết quả tính giá"),
            fields: [
                {
                    fieldname: "result_html",
                    fieldtype: "HTML",
                }
            ],
            size: "large",
            // Preview ⛔ ghi DB (phase 1) ⇒ cửa sổ này CHỈ để xem; dòng báo giá
            // chỉ đổi khi người dùng bấm nút chính (UX1 2026-11-21).
            primary_action_label: __("Áp dụng vào dòng"),
            primary_action: () => this._apply_to_form_row(),
            secondary_action_label: __("Đóng"),
            secondary_action: () => this.dialog.hide(),
            // Đóng bằng X/Esc/click nền cũng phải nhả trạng thái (Frappe phát
            // `onhide` cho MỌI đường đóng). `_on_hidden` idempotent.
            onhide: () => this._on_hidden(),
        });
        this._dialog_open = true;
        // Nút «Mở rộng tất cả» / «Thu gọn tất cả» ở đầu dialog cho các <details>
        // của kết quả tính giá (MutationObserver tự bật khi kết quả đổ về).
        if (typeof alumglass.attach_collapse_all_toggle === "function") {
            alumglass.attach_collapse_all_toggle(this.dialog);
        }
        // Chưa có kết quả ⇒ ⛔ cho bấm "Áp dụng vào dòng" (bấm mà ⛔ có gì để
        // ghi thì chỉ đóng cửa sổ im lặng). Bật lại khi kết quả về.
        this._update_apply_button();

        // Cleanup listener khi dialog đóng (tránh leak realtime handler)
        $(this.dialog.$wrapper).on("hidden.bs.modal", () => this._on_hidden());

        this._load_existing_state();
    }

    // Người dùng đóng cửa sổ (nút Đóng, X, Esc, click ra ngoài) — `onhide`
    // của Frappe ⛔ phát cho MỌI đường đóng nên phải gắn cả 2 chỗ dưới đây;
    // `_on_hidden` idempotent.
    _on_hidden() {
        this._dialog_open = false;
        this._cleanup_realtime();
    }

    // Bật/tắt nút "Áp dụng vào dòng" theo việc CÓ kết quả để áp hay ⛔.
    _update_apply_button() {
        const dlg = this.dialog;
        if (!dlg) return;
        // Có kết quả VÀ có ĐÍCH để ghi (form + tên dòng). Thiếu đích thì ⛔ cho
        // bấm: bấm rồi `_apply_to_form_row` thoát im lặng khiến người dùng
        // tưởng đã áp dụng xong (đóng cửa sổ mà ⛔ ghi gì).
        const cdn = this.quotation_item_name || "";
        const frm = this._resolve_frm();
        const can_apply = !!(this._result && !this._result_from_db && frm && cdn);
        const method = can_apply ? "enable_primary_action" : "disable_primary_action";
        if (typeof dlg[method] === "function") dlg[method]();
    }

    // ── Mở lại: đọc trạng thái đã lưu trên Quotation Item ───────────
    _load_existing_state() {
        const self = this;
        // Có params ⇒ tham số trên form MỚI HƠN bản trong DB (có thể chưa Lưu)
        // ⇒ tính thử ngay, ⛔ không hiện kết quả cũ đã lưu.
        if (this.params) {
            this.calculate();
            return;
        }
        frappe.db.get_value("Quotation Item", this.quotation_item_name, [
            "al_calc_status", "al_calc_job_id", "al_bom_result", "al_calc_error",
        ], (r) => {
            if (r) {
                if (r.al_calc_status === "Success" && r.al_bom_result) {
                    // Kết quả đã lưu — render luôn, KHÔNG gọi lại API
                    let data = null;
                    try { data = JSON.parse(r.al_bom_result); } catch (e) { /* ignore */ }
                    if (data) {
                        this._result_from_db = true;
                        this.render_results(data);
                        return;
                    }
                }
                if (r.al_calc_status === "Queued" || r.al_calc_status === "Running") {
                    // Đang tính trong nền — không gọi lại, chỉ chờ realtime
                    this._show_async_progress(
                        r.al_calc_job_id,
                        __("BOM đang xếp hàng tính trong nền. Kết quả chỉ nhận được khi cửa sổ này còn mở — nếu không thấy, đóng cửa sổ rồi bấm lại 🖥️ Preview tính giá.")
                    );
                    this._listen_realtime(r.al_calc_job_id);
                    return;
                }
                if (r.al_calc_status === "Failed") {
                    // Chưa bấm «Áp dụng vào dòng» ⇒ mọi lỗi đã lưu (thiếu dữ
                    // liệu, cấu hình hay hệ thống) giữ trạng thái trung tính,
                    // ⛔ dội khung đỏ/cảnh báo lúc mở dialog.
                    if (this._calc_attempted !== true) {
                        this._show_idle_pending();
                        return;
                    }
                    // Lỗi đã lưu chỉ vì thiếu lựa chọn phụ kiện ⇒ nhắc trung
                    // tính thay khung đỏ; vẫn giữ trạng thái Failed trên dòng.
                    if (this._saved_failure_is_missing_selection(r)) {
                        this._show_missing_accessory_hint(
                            this._saved_failure_missing_text(r));
                        return;
                    }
                    this._render_error(r.al_calc_error || "");
                    return;
                }
            }
            // Chưa có trạng thái (chưa tính) → gọi API như bình thường
            this.calculate();
        });
    }

    calculate() {
        const self = this;
        this._show_loading(__("Đang tính giá..."));
        const name = this.quotation_item_name || "";
        const is_local = !name || String(name).indexOf("new-") === 0;

        // `preview_bom` — ⛔ KHÔNG ghi DB. Có params ⇒ engine tính từ đúng
        // tham số đang hiện trên form; không params ⇒ engine đọc dòng DB
        // (tương thích lời gọi cũ) nhưng kết quả vẫn CHỈ hiển thị.
        frappe.call({
            method: "alumglass.api.preview_bom",
            args: {
                quotation_item_name: is_local ? "" : name,
                params: JSON.stringify(this.params || {}),
            },
            callback: (r) => {
                if (!r.message) {
                    self._render_error(__("Không có kết quả trả về."));
                    return;
                }
                if (r.message.async) {
                    // BOM lớn — job đã enqueue, chờ realtime event
                    self._show_async_progress(r.message.job_id, r.message.message);
                    self._listen_realtime(r.message.job_id);
                } else {
                    // BOM nhỏ/vừa — kết quả trả về ngay
                    self.render_results(r.message);
                }
            },
            error: (err) => {
                self._render_error(String(err || ""));
            },
        });
    }

    // ── Realtime: lắng nghe kết quả job async (lọc theo job_id) ─────
    _listen_realtime(job_id) {
        this._cleanup_realtime();
        const self = this;
        this._realtime_handler = function (data) {
            if (!data || data.job_id !== job_id) return;  // không phải job của dialog này
            self._cleanup_realtime();  // nhận kết quả → huỷ listener

            if (data.status === "Success") {
                // Preview ⛔ ghi DB ⇒ XANH DƯƠNG + nói rõ chưa lưu.
                // ⛔ chèn `quotation_item_name` vào câu: đó là docname dòng con
                // (Frappe sinh hash `7f3a91c0d2…`) — người dùng ⛔ đọc được.
                // Kết quả còn lỗi phụ kiện ⇒ ⛔ báo "Tính giá xong" (gây hiểu
                // nhầm là đã có giá); render_results/màn hình nói trạng thái.
                const accessoryIssue = alumglass.quotation
                    ._accessory_selection_issue(data.result || null);
                if (!accessoryIssue) {
                    alumglass.quotation._show_preview_toast(
                        __("Tính giá xong — chưa lưu vào báo giá."));
                }
                self.render_results(data.result);
            } else {
                self._render_error(data.error || "");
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

    // Tách nhóm lỗi THIẾU LỰA CHỌN phụ kiện khỏi `errors` trước khi vẽ
    // banner/popup: chỉ hiện lời nhắc trung tính (xám nhạt), lỗi khác (cấu
    // hình bộ phụ kiện, vượt khổ kính, lỗi công thức…) giữ nguyên cảnh báo.
    // Trước khi bấm «Áp dụng vào dòng» (`_calc_attempted` chưa bật): ẩn TOÀN
    // BỘ lỗi/cảnh báo (kể cả lỗi cấu hình/hệ thống) khỏi banner/popup.
    _split_calc_errors(errors) {
        if (this._calc_attempted !== true) return { errors: [], hint: "" };
        const split = alumglass.quotation
            .split_accessory_missing_selection_errors(errors);
        if (!split.removed) return { errors: errors, hint: "" };
        return {
            errors: split.errors,
            hint: alumglass.quotation.accessory_missing_hint_html(
                split.missingText || ""),
        };
    }

    _show_missing_accessory_hint(namesText) {
        this._set_html(
            alumglass.quotation.accessory_missing_hint_html(namesText || ""));
    }

    // Trạng thái trung tính khi chưa có kết quả / chưa bấm áp dụng.
    _show_idle_pending() {
        this._set_html(`<div style="padding:20px;text-align:center;color:#94a3b8;font-size:13px;">
            ${__("Chưa có kết quả tính giá để hiển thị.")}
        </div>`);
    }

    // Trạng thái Failed đã lưu trên dòng có phải chỉ vì THIẾU DỮ LIỆU người
    // dùng chưa nhập không (chưa chọn kính, mã kính sai, thiếu biến, thiếu
    // lựa chọn phụ kiện)? Lỗi cấu hình bộ phụ kiện trả false để vẫn báo ngay.
    _saved_failure_is_missing_data(r) {
        const error = String((r && r.al_calc_error) || "");
        const result = this._parse_saved_result(r);
        if (result && alumglass.quotation.result_has_accessory_config_error(result)) {
            return false;
        }
        if (error && alumglass.quotation.is_missing_data_error_text(error)) return true;
        if (!result || !result.errors) return false;
        return alumglass.quotation.missing_data_errors(result.errors).length > 0;
    }

    _parse_saved_result(r) {
        const raw = r && r.al_bom_result;
        if (!raw) return null;
        if (typeof raw === "object") return raw;
        try { return JSON.parse(raw); } catch (e) { return null; }
    }

    _saved_failure_is_missing_selection(r) {
        const error = String((r && r.al_calc_error) || "");
        const result = this._parse_saved_result(r);
        if (result && alumglass.quotation.result_has_accessory_config_error(result)) {
            return false;
        }
        if (alumglass.quotation.is_accessory_missing_selection_message(error)) {
            return true;
        }
        return !!(result && alumglass.quotation
            .result_has_accessory_missing_selection(result));
    }

    _saved_failure_missing_text(r) {
        const error = String((r && r.al_calc_error) || "");
        const fromError = alumglass.quotation
            .accessory_missing_text_from_error(error);
        if (fromError) return fromError;
        const result = this._parse_saved_result(r);
        if (!result) return "";
        const split = alumglass.quotation
            .split_accessory_missing_selection_errors(result.errors || null);
        return split.removed ? (split.missingText || "") : "";
    }

    // ── Loading / Async / Error states ──────────────────────────────
    _show_loading(message) {
        this._set_html(`<div class="text-center" style="padding:30px;">
            <i class="fa fa-spinner fa-spin" style="font-size:20px;color:#f59e0b;"></i>
            <p style="margin-top:10px;color:#64748b;">${message || __("Đang tính giá...")}</p>
        </div>`);
    }

    _show_async_progress(job_id, message) {
        // Thêm LỐI XỬ LÝ: job nền có thể đã chết (worker restart) → user biết
        // phải đóng và tính lại thay vì chờ vô hạn.
        this._set_html(`<div class="alert alert-info" style="margin-bottom:0;"
            data-job="${frappe.utils.escape_html(job_id || "")}">
            <i class="fa fa-spinner fa-spin"></i>
            ${message || __("Đang tính BOM lớn trong nền — có thể mất vài phút...")}
            <div style="margin-top:6px;font-size:12px;">${__("Nếu chờ lâu mà chưa thấy kết quả, đóng cửa sổ này rồi bấm lại nút tính giá để chạy lại.")}</div>
        </div>`);
    }

    // D2: `al_calc_error` có thể là stack trace (bản CŨ trong DB) → ⛔ không
    // render thẳng ra màn hình; trace chỉ nằm trong khối <details> ẩn.
    _render_error(error) {
        const info = alumglass.sanitize_calc_error(error);
        // Chưa bấm «Áp dụng vào dòng» ⇒ mọi lỗi (thiếu dữ liệu, cấu hình hay
        // hệ thống) giữ trạng thái trung tính, ⛔ khung đỏ/cảnh báo khi mở.
        if (this._calc_attempted !== true) {
            this._show_idle_pending();
            return;
        }
        // Câu lỗi chỉ vì thiếu lựa chọn phụ kiện ⇒ nhắc trung tính, ⛔ khung
        // đỏ (người dùng chưa chọn ở mục «Tham số phụ kiện», không phải hỏng).
        if (alumglass.quotation
                .is_accessory_missing_selection_message(info.message)) {
            this._show_missing_accessory_hint(
                alumglass.quotation.accessory_missing_text_from_error(info.message));
            return;
        }
        const safe_error = info.message ? frappe.utils.escape_html(info.message) : "";
        const trace_html = info.trace
            ? `<details style="margin-top:8px;"><summary style="cursor:pointer;font-size:11px;color:#94a3b8;">${__("Chi tiết kỹ thuật (gửi cho quản trị khi cần)")}</summary>
                <pre style="font-size:11px;max-height:200px;overflow:auto;">${frappe.utils.escape_html(info.trace)}</pre></details>`
            : "";
        this._set_html(`<div class="alert alert-danger" style="margin-bottom:0;">
            <strong>${__("Tính giá thất bại")}</strong><br>
            ${safe_error || __("Xem chi tiết trong Error Log hoặc trường AL Calc Error trên Quotation Item.")}
            <div style="margin-top:6px;font-size:12px;">${__("Đóng cửa sổ này rồi bấm lại nút tính giá để thử lại; nếu vẫn lỗi, báo quản trị.")}</div>
            ${trace_html}
        </div>`);
    }

    _set_html(html) {
        if (this.dialog) {
            this.dialog.set_value("result_html", html);
            // Có kết quả trong tay ⇒ bật "Áp dụng vào dòng"; chưa có ⇒ tắt.
            this._update_apply_button();
            // Người dùng đã đóng cửa sổ (X/Esc/backdrop) ⇒ ⛔ bật lại; kết quả
            // job nền về muộn chỉ cập nhật nội dung cho lần mở sau.
            if (this._dialog_open !== false) this.dialog.show();
        }
    }

    // ── Render kết quả (sync hoặc async Success) ────────────────────
    // Lấy display model (label + công thức + trace) từ server rồi render
    // qua renderer DÙNG CHUNG `alumglass.render_bom_result_display` —
    // cùng renderer với ItemParamDialog (preview), không duplicate code.
    render_results(data) {
        const self = this;
        const name = this.quotation_item_name || "";
        const is_local = !name || String(name).indexOf("new-") === 0;
        // Kết quả đang HIỂN THỊ = thứ nút "Áp dụng vào dòng" sẽ ghi xuống dòng.
        this._result = data || null;

        // Dòng MỚI chưa có trong DB ⇒ ⛔ gọi API đọc DB (sẽ ném "không tìm
        // thấy dòng"). Render ngay từ kết quả vừa nhận.
        if (is_local) {
            this._render_raw(data);
            return;
        }

        frappe.call({
            method: "alumglass.api.get_result_display",
            args: {
                quotation_item_name: name,
                // Truyền chính kết quả vừa tính: dòng trên form có thể MỚI
                // hơn bản đã lưu (preview ⛔ không ghi DB).
                result_json: data ? JSON.stringify(data) : undefined,
            },
            callback: (r) => {
                if (r.message && r.message.summary && r.message.summary.calculated) {
                    // F2: lỗi/cảnh báo engine trả kèm (`errors`) → banner trên
                    // kết quả + popup (force: user vừa chủ động mở/tính).
                    // Lỗi nhóm thiếu lựa chọn phụ kiện ⇒ chỉ nhắc trung tính.
                    const shown = self._split_calc_errors(r.message.errors);
                    self._set_html(self._preview_note_html()
                        + shown.hint
                        + alumglass.calc_errors_banner(shown.errors)
                        + alumglass.render_bom_result_display(r.message, Object.assign({
                            collapsible: true,
                            show_trace: true,
                            title: __("Kết quả tính giá"),
                            quotation_item: name,
                            // Kết quả vừa tính (⛔ chưa ghi DB) ⇒ giải thích
                            // đúng kết quả này, không đọc bản cũ trong DB.
                            explain_result_json: data ? JSON.stringify(data) : "",
                            explain_parent: self._explain_parent(),
                        }, self._line_table_opts())));
                    alumglass.notify_calc_errors(shown.errors, {
                        dedupe_key: name, force: true,
                    });
                    return;
                }
                self._render_raw(data);
            },
            error: () => {
                // Lỗi mạng/API → vẫn render được bằng raw data (fallback)
                self._render_raw(data);
            },
        });
    }

    // Render kết quả THÔ bằng renderer dùng chung (fallback / dòng mới).
    _render_raw(data) {
        if (data) this._result = data;
        // F2: raw data cũng có thể mang `errors` → vẫn phải dán banner; riêng
        // nhóm thiếu lựa chọn phụ kiện thay bằng lời nhắc trung tính.
        const shown = this._split_calc_errors((data || {}).errors);
        this._set_html(this._preview_note_html()
            + shown.hint
            + alumglass.calc_errors_banner(shown.errors)
            + alumglass.render_bom_result_display(
                alumglass.raw_to_display(data || {}), Object.assign({
                    collapsible: true,
                    show_trace: true,
                    title: __("Kết quả tính giá"),
                    // Dòng chưa có trong DB ⇒ không có tên thật để server tra;
                    // vẫn gắn nút khi có kết quả trong tay (phase 1.5).
                    quotation_item: String(this.quotation_item_name || "").indexOf("new-") === 0
                        ? "" : (this.quotation_item_name || ""),
                    explain_result_json: data ? JSON.stringify(data) : "",
                    explain_parent: this._explain_parent(),
                }, this._line_table_opts())));
    }

    // Dòng nhắc BẮT BUỘC của cửa sổ kết quả (UX1 2026-11-21): cửa sổ này chỉ
    // để XEM — ⛔ ghi gì xuống báo giá cho tới khi bấm "Áp dụng vào dòng".
    // Kết quả đọc từ DB thì số đã nằm trên báo giá ⇒ ⛔ hiện câu này.
    _preview_note_html() {
        if (this._result_from_db) return "";
        return `<div class="al-preview-readonly" style="margin-bottom:6px;padding:6px 8px;
            background:#f1f5f9;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;color:#334155;">
            👁️ ${__("Kết quả chỉ để xem — chưa ghi vào báo giá. Bấm \"Áp dụng vào dòng\" nếu muốn dùng kết quả này.")}</div>`;
    }

    // Form Quotation đang mở — ưu tiên tham số truyền vào, rồi `cur_frm`.
    _resolve_frm() {
        if (this.frm) return this.frm;
        try {
            if (typeof cur_frm !== "undefined" && cur_frm && cur_frm.doc) return cur_frm;
        } catch (e) { /* không có form → bỏ qua */ }
        return null;
    }

    // Nút "Áp dụng vào dòng": ghi KẾT QUẢ ĐANG HIỂN THỊ xuống dòng trên form
    // qua đúng hàm dùng chung (`_apply_result_to_row`) + tính lại tổng + đánh
    // dấu phiếu có thay đổi. ⛔ KHÔNG ghi DB — chỉ nút Lưu báo giá mới ghi.
    _apply_to_form_row() {
        const result = this._result;
        const frm = this._resolve_frm();
        const cdn = this.quotation_item_name || "";
        // Kết quả đọc từ DB (mở cửa sổ ⛔ kèm tham số) ⇒ dòng đã mang đúng số
        // đó: ⛔ ghi lại, ⛔ báo "chưa lưu" (nói sai sự thật). Đóng cửa sổ.
        if (this._result_from_db) {
            if (this.dialog) this.dialog.hide();
            return;
        }
        // CHƯA có kết quả / thiếu đích ⇒ ⛔ làm gì (nút đã bị disable; đóng cửa
        // sổ im lặng ở đây từng khiến người dùng tưởng đã áp dụng xong).
        if (!result || !frm || !cdn) return;
        // Người dùng đã chủ động bấm «Áp dụng vào dòng» ⇒ bật cờ cho phép
        // hiện đầy đủ cảnh báo thiếu biến / chưa chọn kính / mã kính sai.
        this._calc_attempted = true;
        // F3: kết quả còn lỗi lựa chọn phụ kiện ⇒ ⛔ áp dụng ghi giá thành công;
        // báo lý do và giữ cửa sổ mở để người dùng thấy lỗi.
        const blockMsg = alumglass.quotation._accessory_selection_block_message(result);
        if (blockMsg) {
            frappe.show_alert({ message: blockMsg, indicator: "orange" }, 7);
            this._render_raw(result);
            return;
        }
        // Còn lỗi THIẾU DỮ LIỆU khác (chưa chọn kính, mã kính sai, thiếu biến)
        // ⇒ vẽ lại kết quả kèm banner cảnh báo đầy đủ và giữ cửa sổ mở.
        if (result.errors
                && alumglass.quotation.missing_data_errors(result.errors).length) {
            this._render_raw(result);
            return;
        }
        const rows = (frm.doc && frm.doc.items) || [];
        const row = rows.find((r) => r && r.name === cdn) || null;
        alumglass.quotation._apply_result_to_row(
            frm, "Quotation Item", cdn, result, { row: row });
        alumglass.quotation._refresh_totals(frm);
        if (typeof frm.dirty === "function") frm.dirty();
        if (typeof frm.refresh_field === "function") frm.refresh_field("items");
        if (this.dialog) this.dialog.hide();
        // Đóng cửa sổ RỒI mới báo (toast bị modal che). XANH DƯƠNG + nói rõ
        // chưa lưu: xanh lá trong sản phẩm này = đã ghi DB thật.
        frappe.show_alert({
            message: __("Đã áp dụng kết quả vào dòng này — chưa lưu vào báo giá. Bấm nút Lưu trên báo giá để lưu."),
            indicator: "blue",
        }, 7);
    }

    // Quotation cha — chỉ dùng cho dòng MỚI (server kiểm quyền `read`).
    // Ưu tiên tham số dòng đang mở (đường từ form), rồi form hiện tại.
    _explain_parent() {
        if (this.params && this.params.parent) return this.params.parent;
        try {
            if (typeof cur_frm !== "undefined" && cur_frm && cur_frm.doc) {
                return cur_frm.doc.name || "";
            }
        } catch (e) { /* không có form → bỏ qua */ }
        return "";
    }
};

// ═══════════════════════════════════════════════════════════════════════════
// Form handlers — nút theo TỪNG DÒNG con Quotation Item (không nút toolbar)
// ═══════════════════════════════════════════════════════════════════════════
frappe.ui.form.on("Quotation", {
    refresh(frm) {
        // Row-level buttons + double-click (mỗi dòng mở dialog cho chính dòng đó)
        _attach_row_actions(frm);
        // Grid render rows SAU refresh → retry có kiểm soát để nút xuất hiện ngay
        // khi mở form có dòng sẵn (V5 — Owner: "phải add dòng/reload mới thấy nút").
        _schedule_row_actions_retry(frm);

        alumglass.grid_placeholder.set_column({ frm, parentfield: 'items' },
            'item_code', __('Chọn Asset Category'));

        // C1/C2 (Phase 3): 2 nút form-level — Tính giá toàn bộ + Preview giá toàn bộ
        _add_form_actions(frm);

        // Phase 2 (Owner chốt 2026-11-21): in khi còn kết quả preview CHƯA lưu
        // ⇒ hộp thoại "Lưu rồi in" (⛔ in bản cũ). Frappe ⛔ bắn sự kiện client
        // `before_print` ⇒ phải bọc `frm.print_doc` (xem `_attach_print_guard`).
        _attach_print_guard(frm);
    },

    after_save(frm) {
        // 🔴2 (UX1 2026-11-21): preview ⛔ ghi DB thì dấu "chưa lưu" phải TẮT
        // ngay sau khi báo giá LƯU XONG. Dấu bám OBJECT dòng (WeakSet) mà
        // `frappe.model.sync` cập nhật TẠI CHỖ ⇒ object giữ identity, ⛔ tự
        // mất. Không xoá thì banner "giá vừa tính chưa được lưu" nằm mãi.
        alumglass.quotation._clear_preview_marks(frm);
        setTimeout(() => _attach_row_actions(frm), 600);
    },
});

// Bọc `frm.print_doc` MỘT lần cho mỗi form — Frappe ⛔ có sự kiện client
// `before_print`, không bọc thì phần chặn in là code chết.
//
// Phase 2 (Owner chốt 2026-11-21 — "bắt Lưu trước"): in khi báo giá còn dòng
// mang kết quả preview CHƯA lưu ⇒ **hộp thoại chặn mềm** "Lưu rồi in" / "Huỷ".
// ⛔ Có nút "vẫn in bản cũ": bản in có thể rơi về bản đã lưu (in từ danh sách,
// in lại, PDF cũ…) nên in ngay ⛔ chắc khớp số đang hiện trên màn hình.
// ⛔ Không chặn ở tầng server (server không biết client còn kết quả chưa lưu).
function _attach_print_guard(frm) {
    if (!frm || frm.__al_print_guard) return;
    if (typeof frm.print_doc !== "function") return;
    const orig = frm.print_doc;
    frm.print_doc = function () {
        const args = arguments;
        const self = this;
        const do_print = () => orig.apply(self, args);
        // Lượt in do CHÍNH hộp thoại phát lại ⇒ in thẳng, ⛔ hỏi vòng.
        if (frm.__al_print_bypass) return do_print();
        // Đang lưu cho một lượt in trước ⇒ ⛔ in chồng (chống đệ quy/đua).
        if (frm.__al_print_busy) return undefined;
        if (!alumglass.quotation._has_unsaved_preview(frm)) return do_print();
        return _al_offer_save_then_print(frm, do_print);
    };
    // ⛔ enumerable: cờ client-only, ⛔ được lẫn vào payload nào.
    _al_define_hidden(frm, "__al_print_guard", true);
}

// Đặt property client-only KHÔNG enumerable để ⛔ lọt vào payload gửi server.
function _al_define_hidden(obj, key, value) {
    try {
        Object.defineProperty(obj, key, {
            value: value, configurable: true, writable: true, enumerable: false,
        });
    } catch (e) {
        obj[key] = value;
    }
}

// Báo giá CHƯA từng lưu lần nào? Dùng cho câu lỗi lưu-thất-bại: phiếu mới thì
// tải lại trang mất TOÀN BỘ nội dung vừa nhập (⛔ phải "kết quả vừa tính").
// Form không có `is_new` (form giả/khác phiên bản) ⇒ coi như ĐÃ lưu để câu lỗi
// là bản nhẹ hơn, ⛔ hù người dùng bằng cảnh báo mất dữ liệu sai.
function _al_form_is_new(frm) {
    if (!frm || typeof frm.is_new !== "function") return false;
    try {
        return !!frm.is_new();
    } catch (e) {
        return false;
    }
}

// Hộp thoại "Lưu rồi in". Chỉ có 2 lối: Lưu rồi in, hoặc Huỷ — ⛔ lối in bản
// cũ. `print_fn` = ĐÚNG lệnh in người dùng vừa bấm (đã chụp tham số) ⇒ lưu
// xong phát lại y nguyên.
function _al_offer_save_then_print(frm, print_fn) {
    if (frm.__al_print_dialog_open) return undefined;  // ⛔ mở 2 hộp
    frm.__al_print_dialog_open = true;
    let dlg = null;

    const close = () => {
        frm.__al_print_dialog_open = false;
        if (dlg) dlg.hide();
    };

    const start_save = () => {
        if (frm.__al_print_busy) return;   // đang lưu ⇒ ⛔ chạy lượt nữa
        frm.__al_print_busy = true;
        close();
        let settled = false;
        // Timer chốt hạn: `frm.save()` của Frappe có nhánh KHÔNG gọi callback và
        // KHÔNG resolve (thiếu trường bắt buộc / "No changes in document") ⇒
        // thiếu backstop thì cờ `__al_print_busy` kẹt vĩnh viễn, mọi lần In sau
        // `return` im lặng phải tải lại trang.
        let backstop = null;
        const finish = (ok, opts) => {
            if (settled) return;
            settled = true;
            if (backstop) { clearTimeout(backstop); backstop = null; }
            frm.__al_print_busy = false;
            if (!ok) {
                // Hết hạn chờ lưu: câu riêng, chỉ đúng việc cần làm (lỗi thật
                // Frappe đã hiện trên màn hình; người dùng kiểm rồi thử lại).
                if (opts && opts.timeout) {
                    frappe.msgprint({
                        message: __("Chưa lưu xong báo giá nên chưa in. Kiểm tra thông báo lỗi trên màn hình rồi thử lại."),
                        indicator: "red",
                    });
                    return;
                }
                // Câu người-đọc-được, ⛔ traceback, ⛔ in. Nêu LỐI THOÁT cho
                // người chỉ muốn cầm bản in (⛔ thêm nút thứ 3 vào hộp thoại).
                //
                // Câu phải rẽ theo báo giá CHƯA từng lưu: với phiếu mới, tải
                // lại trang là mất TOÀN BỘ nội dung vừa nhập — ⛔ phải "chỉ mất
                // kết quả vừa tính" như câu của phiếu đã lưu.
                frappe.msgprint({
                    message: _al_form_is_new(frm)
                        ? __("Chưa lưu được báo giá nên chưa in. Sửa lỗi vừa hiện rồi bấm Lưu lại — báo giá chưa được lưu lần nào, tải lại trang sẽ mất toàn bộ nội dung vừa nhập.")
                        : __("Chưa lưu được báo giá nên chưa in. Sửa lỗi vừa hiện rồi bấm Lưu lại. Nếu chỉ cần in bản đã lưu thì tải lại trang (kết quả vừa tính sẽ mất)."),
                    indicator: "red",
                });
                return;
            }
            // Lưu xong (`after_save` đã xoá dấu "chưa lưu") ⇒ phát lại đúng
            // lệnh in ban đầu (cùng tham số), ⛔ đi qua hộp thoại lần nữa.
            frm.__al_print_bypass = true;
            try { print_fn(); } finally { frm.__al_print_bypass = false; }
        };
        backstop = setTimeout(() => finish(false, { timeout: true }), 30000);

        try {
            let ret = null;
            if (typeof frm.save === "function") {
                // `frm.save` của Frappe NUỐT lỗi trong promise (chỉ log) ⇒ phải
                // dựa vào `callback`/`on_error` để biết lưu THẬT SỰ xong.
                ret = frm.save(undefined, (r) => {
                    if (r && r.exc) finish(false); else finish(true);
                }, undefined, () => finish(false));
            } else if (typeof frm.save_or_update === "function") {
                ret = frm.save_or_update();
            } else {
                throw new Error("form không có hàm lưu");
            }
            // Backstop cho form không gọi callback (vd tài liệu không bẩn).
            // ⚠️ `frm.save()` resolve KỂ CẢ khi validate ném (Frappe `.catch`
            // chỉ log) ⇒ ⛔ được coi là xong: chỉ xong khi phiếu HẾT BẨN.
            // `finish` chạy MỘT lần nên ⛔ in 2 lần.
            if (ret && typeof ret.then === "function") {
                ret.then(() => {
                    if (typeof frm.is_dirty === "function" && frm.is_dirty()) {
                        return finish(false);
                    }
                    finish(true);
                }, () => finish(false));
            }
        } catch (e) {
            finish(false);
        }
    };

    // Tiêu đề phải đúng với CẢ HAI trường hợp: báo giá chưa từng lưu thì ⛔ có
    // "giá đã lưu" nào để nói tới. Nội dung cũng ⛔ khẳng định "bản in là bản
    // cũ": `frappe/www/printview.py` nhận chính document từ trình duyệt khi
    // `form_dict.doc` có (⛔ luôn đọc DB).
    const is_new = (typeof frm.is_new === "function")
        ? !!frm.is_new()
        : !!(frm.doc && (frm.doc.__islocal || frm.doc.__unsaved && !frm.doc.name));
    const dlg_title = is_new
        ? __("Báo giá chưa được lưu")
        : __("Báo giá có giá vừa tính chưa lưu");

    try {
        dlg = new frappe.ui.Dialog({
            title: dlg_title,
            fields: [{ fieldname: "al_print_msg", fieldtype: "HTML" }],
            primary_action_label: __("Lưu rồi in"),
            primary_action: () => start_save(),
            secondary_action_label: __("Huỷ"),
            secondary_action: () => close(),
            // Đóng bằng X/Esc/click nền ⇒ Frappe gọi `onhide`, ⛔ gọi
            // `secondary_action` ⇒ thiếu dòng này cờ kẹt `true` và MỌI lần in
            // sau bị chặn im lặng cả phiên.
            onhide: () => { frm.__al_print_dialog_open = false; },
        });
        const field = dlg.fields_dict && dlg.fields_dict["al_print_msg"];
        if (field && field.$wrapper && typeof field.$wrapper.html === "function") {
            field.$wrapper.html(`<p style="margin:0;font-size:13px;line-height:1.5;">
                ${__("Bạn vừa tính lại giá nhưng chưa lưu báo giá. Lưu báo giá rồi in để bản in chắc chắn khớp số trên màn hình.")}</p>`);
        }
        dlg.show();
    } catch (e) {
        // Không dựng được hộp thoại ⇒ cờ phải về false, nếu không mọi lần in
        // sau đều bị chặn im lặng (guard tưởng đang mở hộp).
        frm.__al_print_dialog_open = false;
        return null;
    }
    return dlg;
}

frappe.ui.form.on("Quotation Item", {
    // Dòng mới thêm → gắn nút hành động
    items_add(frm) {
        setTimeout(() => _attach_row_actions(frm), 200);
    },

    // Form con mở rộng của dòng → thêm nút "Tham số BOM" + "Preview tính giá"
    form_render(innerFrm, cdt, cdn) {
        // Chỉ xử lý trong context của form Quotation
        if (!innerFrm || innerFrm.doctype !== "Quotation") return;
        const row = frappe.get_doc("Quotation Item", cdn);
        if (!row) return;
        // Báo giá đã Submit/huỷ → không gắn 2 nút dòng trong form con (Tham số BOM
        // / Preview tính giá): số liệu đã chốt phải giữ nguyên. Chốt THẬT ở SERVER
        // (`assert_parent_editable` của preview_bom); docstatus ở đây chỉ đỡ mời
        // người dùng bấm sai, KHÔNG phải lớp bảo vệ.
        if (innerFrm.doc.docstatus !== 0) return;

        setTimeout(() => {
            const gridBody = $(`.grid-row[data-name="${cdn}"] .grid-form-body`);
            if (gridBody.length && !gridBody.find(".al-form-btn").length) {
                const $formBtns = $(`<div class="al-form-btn" style="padding:6px 0;border-top:1px solid #e5e7eb;margin-top:8px;">
                    <button class="btn btn-sm btn-primary al-btn-params">
                        📐 ${__("Tham số BOM")}
                    </button>
                    <button class="btn btn-sm btn-default al-btn-preview">
                        🖥️ ${__("Preview tính giá")}
                    </button>
                </div>`);
                $formBtns.find(".al-btn-params").on("click", function () {
                    new alumglass.quotation.ItemParamDialog(innerFrm, row).show();
                });
                $formBtns.find(".al-btn-preview").on("click", function () {
                    if (!row.al_bom) {
                        frappe.msgprint(__("Chưa chọn BOM. Vui lòng mở Tham số BOM trước."));
                        return;
                    }
                    // Lưu vars vào model TRÊN TRÌNH DUYỆT (⛔ không ghi DB)...
                    frappe.model.set_value(cdt, cdn, "al_bom_vars",
                        JSON.stringify(_collect_form_vars(innerFrm, cdn) || {}));
                    // ...rồi mở cửa sổ preview với params — engine tính từ
                    // tham số gửi kèm, ⛔ không đọc DB (phase 1). Truyền form để
                    // nút "Áp dụng vào dòng" ghi được xuống dòng (⛔ vẫn ⛔ DB).
                    new alumglass.BOMDialog(
                        cdn, alumglass.quotation._row_preview_params(innerFrm, row),
                        innerFrm).show();
                });
                gridBody.prepend($formBtns);
            }
        }, 400);
    },
});

// ── Retry attach row actions (grid render xong mới có .grid-row) ─────
// V5: mở form có dòng sẵn → refresh chạy trước khi grid render rows → nút chưa gắn.
// Retry ~0.5s tối đa 10 lần (~5s) rồi dừng; `_attach_row_actions` idempotent
// (guard `data("_al_btn")` + `.al-row-actions`) nên gọi lặp an toàn, không nhân đôi nút.
let _alRowActionsTimer = null;
function _schedule_row_actions_retry(frm, maxAttempts = 10) {
    if (_alRowActionsTimer) {
        clearInterval(_alRowActionsTimer);
        _alRowActionsTimer = null;
    }
    // Cùng lý do với `_attach_row_actions`: `fields_dict` có thể chưa có.
    if (!frm || !frm.fields_dict || !frm.fields_dict["items"]) return;
    const grid = frm.fields_dict["items"].grid;
    if (!grid) return;

    let attempts = 0;
    const deadline = Date.now() + maxAttempts * 500;
    _alRowActionsTimer = setInterval(() => {
        attempts += 1;
        _attach_row_actions(frm);

        // Dừng sớm khi mọi row đã gắn nút (guard idempotent đã chống nhân đôi)
        const $grid = grid.wrapper ? $(grid.wrapper) : $(grid.$wrapper);
        const rows = $grid.find(".grid-row");
        const attached = rows.filter((i, el) => $(el).find(".al-row-actions").length).length;
        const allAttached = rows.length && attached === rows.length;

        if (allAttached || attempts >= maxAttempts || Date.now() >= deadline) {
            clearInterval(_alRowActionsTimer);
            _alRowActionsTimer = null;
        }
    }, 500);
}

// ── Gắn button + double-click cho từng dòng trong bảng Items ────────
// Chặn `frm` THIẾU `fields_dict` (form chưa render xong / form giả trong test /
// timer `after_save` bắn sau khi form đã đóng): trước đây đọc
// `frm.fields_dict["items"]` là ném TypeError **trong timer** ⇒ lỗi rò ra
// ngoài luồng, test xanh mà tiến trình vẫn chết (exit 1).
function _attach_row_actions(frm) {
    if (!frm || !frm.fields_dict || !frm.fields_dict["items"]) return;
    const grid = frm.fields_dict["items"].grid;
    if (!grid) return;

    // Dùng grid.wrapper để bắt cả row render sau
    const $grid = grid.wrapper ? $(grid.wrapper) : $(grid.$wrapper);
    if (!$grid.length) return;

    $grid.find(".grid-row").each(function () {
        const $row = $(this);
        if ($row.data("_al_btn")) return;
        $row.data("_al_btn", true);

        // Báo giá đã Submit/huỷ → KHÔNG gắn nút dòng nào + KHÔNG gắn double-click:
        // cả 📐 (ItemParamDialog → preview_bom) lẫn 🖥️ (BOMDialog → preview_bom)
        // đều tính lại giá, mà số liệu đã chốt phải giữ nguyên. Chốt THẬT nằm ở
        // SERVER (`assert_parent_editable` trong preview_bom); docstatus ở đây chỉ
        // đỡ mời người dùng bấm sai, KHÔNG phải lớp bảo vệ.
        if (frm.doc.docstatus !== 0) return;

        // Nhóm 2 nút 📐 (tham số BOM) + 🖥️ (Preview tính giá) ở GÓC PHẢI cell item_code —
        // hiển thị THƯỜNG TRỰC ngoài form, user bấm ngay không cần mở rộng dòng.
        // Cell item_code thành flex → text trái, nút bên phải (giống row action buttons).
        const $itemCell = $row.find('.grid-static-col[data-fieldname="item_code"]');
        const $targetCell = $itemCell.length ? $itemCell : $row.find(".grid-static-col:first");
        if ($targetCell.length && !$targetCell.find(".al-row-actions").length) {
            const $actions = $(`<span class="al-row-actions" style="display:inline-flex;align-items:center;gap:2px;white-space:nowrap;flex-shrink:0;">
                <button class="al-row-params btn btn-xs btn-default"
                    title="${__("Mở tham số BOM")}"
                    style="padding:0 4px;font-size:11px;line-height:18px;">📐</button>
                <button class="al-row-preview btn btn-xs btn-default"
                    title="${__("Preview tính giá")}"
                    style="padding:0 4px;font-size:11px;line-height:18px;">🖥️</button>
            </span>`);
            $actions.find(".al-row-params").on("click", function (e) {
                e.stopPropagation();
                e.preventDefault();
                const rowDoc = _get_row_doc(frm, $row);
                if (rowDoc) new alumglass.quotation.ItemParamDialog(frm, rowDoc).show();
            });
            $actions.find(".al-row-preview").on("click", function (e) {
                e.stopPropagation();
                e.preventDefault();
                const rowDoc = _get_row_doc(frm, $row);
                if (!rowDoc) return;
                if (!rowDoc.al_bom) {
                    frappe.msgprint(__("Chưa chọn BOM. Vui lòng mở 📐 Tham số BOM trước."));
                    return;
                }
                // Mở cửa sổ preview với tham số ĐANG CÓ trên form — engine tính
                // từ params, ⛔ không cần đồng bộ DB trước (phase 1). Truyền
                // form để nút "Áp dụng vào dòng" ghi được xuống dòng.
                new alumglass.BOMDialog(
                    rowDoc.name,
                    alumglass.quotation._row_preview_params(frm, rowDoc), frm).show();
            });
            // Text (static_area) co dãn đẩy nút về góc phải; khi row mở rộng (editable)
            // field_area cũng chiếm phần còn lại — nút luôn nằm góc phải cell item_code.
            $targetCell.css("display", "flex").css("align-items", "center").css("gap", "4px");
            $targetCell.find(".static-area, .field-area").css("flex", "1 1 0").css("min-width", "0");
            $targetCell.append($actions);
        }

        // Double-click để mở dialog
        $row.off("dblclick.alumglass").on("dblclick.alumglass", function () {
            const rowDoc = _get_row_doc(frm, $row);
            if (rowDoc) new alumglass.quotation.ItemParamDialog(frm, rowDoc).show();
        });
    });
}

// ── Lấy doc của row từ grid row element ────────────────────────────
function _get_row_doc(frm, $row) {
    const cdn = $row.attr("data-name");
    if (!cdn) return null;
    const rows = frm.doc?.items || [];
    return rows.find(r => r.name === cdn) || null;
}

// ── Thu thập giá trị form từ grid form con ──────────────────────────
function _collect_form_vars(frm, cdn) {
    const row = frappe.get_doc("Quotation Item", cdn);
    if (!row) return {};
    // Merge với al_bom_vars hiện có
    let vars = {};
    try { vars = JSON.parse(row.al_bom_vars || "{}"); } catch (e) {}
    // Giữ nguyên vars, chỉ đảm bảo BOM version đúng
    if (row.al_bom && !vars._bom) vars._bom = row.al_bom;
    return vars;
}

// ═══════════════════════════════════════════════════════════════════════════
// C1/C2 (V6 Phase 3) — nút form-level: "Tính giá" + "Preview giá" toàn bộ
// ═══════════════════════════════════════════════════════════════════════════
function _add_form_actions(frm) {
    if (!frm || frm.doctype !== "Quotation") return;
    if (!frm.fields_dict || !frm.fields_dict.items) return;
    // add_custom_button tự dedupe theo label (cả group path) → gọi lặp mỗi refresh an toàn
    // Chỉ mời bấm "Tính giá" khi báo giá còn Draft. Chốt THẬT nằm ở SERVER
    // (`assert_parent_editable` trong api.preview_bom); docstatus ở đây chỉ
    // để đỡ mời người dùng bấm nút sẽ hỏng, KHÔNG phải lớp bảo vệ.
    if (frm.doc.docstatus === 0) {
        frm.add_custom_button(__("Tính giá"), function () { _calc_all_items(frm); }, __("AlumGlass"));
    }
    // "Preview giá" CHỈ ĐỌC (_preview_all_items → alumglass.api.get_result_display,
    // không ghi) ⇒ GIỮ NGUYÊN ở mọi trạng thái.
    frm.add_custom_button(__("Preview giá"), function () { _preview_all_items(frm); }, __("AlumGlass"));
}

// ── C1 — Tính giá toàn bộ: validate + tính từng dòng + cập nhật rate ──
function _calc_all_items(frm) {
    // 🟡6 (UX1 2026-11-21): tính CẢ dòng MỚI. Trước đây lọc `!r.is_new` rồi
    // báo "Chưa có dòng sản phẩm nào." trong khi lưới CÓ dòng — sai trạng thái.
    // `preview_bom` nhận `params` + `parent` nên tính được dòng chưa lưu.
    const rows = (frm.doc.items || []);
    if (!rows.length) {
        frappe.msgprint(__("Chưa có dòng sản phẩm nào."));
        return;
    }

    // Validate từng dòng — báo rõ dòng nào thiếu gì
    const problems = [];
    rows.forEach((row, i) => {
        const missing = [];
        if (!row.al_bom) missing.push(__("chưa chọn BOM"));
        if (!row.al_bom_version) missing.push(__("chưa chọn BOM Version"));
        if (!row.al_bom_vars) missing.push(__("chưa nhập tham số (mở Tham số BOM và bấm Áp dụng vào dòng)"));
        if (missing.length) {
            problems.push(`${__("Dòng {0}", [i + 1])} (${row.item_code || row.item_name || row.name || ""}): ${missing.join(", ")}`);
        }
    });
    if (problems.length) {
        frappe.msgprint({
            title: __("Chưa thể tính giá — thiếu thông tin"),
            message: `<ul style="padding-left:18px;margin:0;">${problems.map(p => `<li>${alumglass.esc(p)}</li>`).join("")}</ul>`,
            indicator: "orange",
        });
        return;
    }

    let done = 0, queued = 0, failed = 0;
    // F2: gom cảnh báo/lỗi engine trả kèm để báo ở cuối (không popup từng dòng
    // giữa chừng — tính 20 dòng mà popup 20 lần thì không dùng được).
    const calc_issues = [];
    // Dòng rơi vào nhánh BOM lớn (async): server ⛔ không ghi DB, nên nếu
    // client không nghe realtime thì kết quả KHÔNG bao giờ tới dòng. Chỉ nghe
    // job do chính lượt này enqueue (lọc theo job_id).
    const pending_jobs = Object.create(null);
    let realtime_handler = null;
    const cleanup_realtime = () => {
        if (realtime_handler && frappe.realtime) {
            try { frappe.realtime.off("alumglass_bom_calc_done", realtime_handler); } catch (e) {}
        }
        realtime_handler = null;
    };
    const ensure_realtime = () => {
        if (realtime_handler || !frappe.realtime
            || typeof frappe.realtime.on !== "function") return;
        realtime_handler = function (data) {
            if (!data || !data.job_id || !pending_jobs[data.job_id]) return;
            // `pending_jobs[job_id]` = chính OBJECT dòng đã gửi job — cần cho
            // dòng MỚI (server trả `qi_name = ""` vì dòng chưa có tên trong
            // DB; dò theo tên sẽ ⛔ thấy dòng nào ⇒ kết quả rơi vào hư không).
            const target = pending_jobs[data.job_id];
            delete pending_jobs[data.job_id];
            const cdn = (target && target.name) || data.qi_name || "";
            const rowLabel = (target && (target.item_code || target.item_name || target.name)) || cdn;
            if (data.status === "Success") {
                // F3: kết quả nền còn lỗi phụ kiện ⇒ `_apply_result_to_row` đặt
                // Failed và ⛔ ghi giá; vẫn gom lỗi để báo rõ dòng nào.
                const accIssue = alumglass.quotation._accessory_selection_issue(data.result || null);
                const newIssues = [];
                alumglass.collect_calc_errors(data.result && data.result.errors).forEach((it) => {
                    newIssues.push({
                        severity: it.severity,
                        message: `${rowLabel}: ${it.message}`,
                    });
                });
                if (accIssue) {
                    failed++;
                    const rowError = alumglass.quotation._accessory_selection_row_error(data.result);
                    if (rowError && !newIssues.some((it) => it.message.indexOf(rowError) !== -1)) {
                        newIssues.push({ severity: "error", message: `${rowLabel}: ${rowError}` });
                    }
                }
                newIssues.forEach((it) => calc_issues.push(it));
                alumglass.quotation._apply_result_to_row(
                    frm, "Quotation Item", cdn, data.result || null,
                    { row: target });
                alumglass.quotation._refresh_totals(frm);
                if (typeof frm.dirty === "function") frm.dirty();
                if (newIssues.length) show_calc_issues(newIssues);
            } else {
                alumglass.quotation._apply_result_to_row(
                    frm, "Quotation Item", cdn, null, {
                        row: target,
                        status: "Failed",
                        error: data.error || "",
                    });
            }
            if (!Object.keys(pending_jobs).length) cleanup_realtime();
        };
        frappe.realtime.on("alumglass_bom_calc_done", realtime_handler);
    };
    const total = rows.length;
    const finish = () => {
        // `rate` của các dòng vừa đổi ⇒ tính lại tổng MỘT lần cho cả lô (⛔ không
        // gọi trong vòng lặp). Preview ⛔ không ghi DB nên server không ghi
        // tổng giúp; màn hình phải tự tính.
        alumglass.quotation._refresh_totals(frm);
        let msg = __("Đã tính {0}/{1} dòng", [done, total]);
        if (queued) msg += ` · ${__("{0} dòng đang tính nền — kết quả tự hiện khi xong", [queued])}`;
        if (failed) msg += ` · ${__("{0} dòng lỗi", [failed])}`;
        // 🔴3 (UX1 2026-11-21): preview ⛔ ghi DB ⇒ xanh lá (đã ghi thật) là
        // NÓI SAI. Xanh dương + nói rõ chưa lưu + việc cần làm; đỏ khi có lỗi.
        const has_error = calc_issues.some((it) => it.severity === "error");
        msg += has_error || failed
            ? __(" — chưa lưu vào báo giá. Sửa các dòng lỗi rồi tính lại trước khi Lưu.")
            : __(" — chưa lưu vào báo giá. Bấm Lưu để ghi lại.");
        frappe.show_alert({ message: msg, indicator: (failed || has_error) ? "red" : "blue" }, 7);
        if (calc_issues.length) show_calc_issues(calc_issues);
    };
    const show_calc_issues = (issues) => {
        if (!issues.length) return;
        const has_error = issues.some((it) => it.severity === "error");
        const body = issues.map((it) => `<li style="margin-bottom:4px;">${it.severity === "warning" ? "⚠️" : "⛔"} ${alumglass.esc(it.message)}</li>`).join("");
        frappe.msgprint({
            title: has_error
                ? __("Tính giá có lỗi — cần xử lý trước khi chốt báo giá")
                : __("Cảnh báo tính giá — cần xác nhận lại trước khi chốt báo giá"),
            message: `<ul style="padding-left:18px;margin:0;">${body}</ul>`,
            indicator: has_error ? "red" : "orange",
        });
    };
    // Tham số gửi `preview_bom` cho 1 dòng — đúng thứ đang có trên FORM.
    // ⛔ Không gửi tiền tệ/bảng giá/khách hàng: server lấy từ Quotation cha.
    const preview_params = (row) => {
        const params = {
            al_bom: row.al_bom || "",
            al_bom_version: row.al_bom_version || "",
            al_bom_vars: row.al_bom_vars || "{}",
            item_code: row.item_code || "",
            item_name: row.item_name || "",
            parent: (frm.doc && frm.doc.name) || "",
            parenttype: "Quotation",
        };
        ["qty", "uom"].forEach((fieldname) => {
            if (row[fieldname] !== undefined && row[fieldname] !== null) {
                params[fieldname] = row[fieldname];
            }
        });
        return params;
    };
    const next = (i) => {
        if (i >= rows.length) { finish(); return; }
        const row = rows[i];
        const realName = row.name || "";
        const is_local = !realName || String(realName).indexOf("new-") === 0;
        // Ghi kết quả xuống dòng qua CÙNG hàm với dialog — nếu không, dòng
        // trên form lệch DB và lần Lưu báo giá ghi đè kết quả.
        const apply = (result, extra) => alumglass.quotation._apply_result_to_row(
            frm, "Quotation Item", realName, result,
            Object.assign({ row: row }, extra || {}));
        // ⛔ KHÔNG `_sync_row_to_db` (phase 1 "Preview không ghi DB"): tham số
        // đi trong `params`, engine dựng dòng từ đó.
        frappe.call({
            method: "alumglass.api.preview_bom",
            args: {
                quotation_item_name: is_local ? "" : realName,
                params: JSON.stringify(preview_params(row)),
            },
            callback: (r) => {
                if (!r.message) {
                    // Máy chủ trả rỗng cũng là một lượt HỎNG — phải nằm
                    // trên dòng, ⛔ không im lặng bỏ qua.
                    failed++;
                    apply(null, {
                        status: "Failed",
                        error: __("Tính giá thất bại. Vui lòng thử lại hoặc báo quản trị."),
                    });
                    next(i + 1);
                    return;
                }
                if (r.message.async) {
                    queued++;
                    // Nhớ job để nhận kết quả qua realtime (server ⛔ ghi DB,
                    // không nghe thì kết quả mất).
                    const job_id = r.message.job_id || "";
                    if (job_id) {
                        // Giữ ĐÚNG object dòng (⛔ chỉ cờ true): dòng MỚI có
                        // `qi_name = ""` nên ⛔ dò lại được theo tên.
                        pending_jobs[job_id] = row;
                        ensure_realtime();
                    }
                    apply(null, {
                        status: "Queued",
                        job_id: job_id,
                    });
                    next(i + 1);
                    return;
                }
                // F3: kết quả đồng bộ còn lỗi lựa chọn phụ kiện ⇒ ⛔ Success,
                // ⛔ ghi giá; đếm lỗi và báo rõ dòng nào.
                const accIssue = alumglass.quotation._accessory_selection_issue(r.message);
                if (accIssue) {
                    failed++;
                    const rowLabel = row.item_code || row.item_name || realName;
                    const rowError = alumglass.quotation._accessory_selection_row_error(r.message);
                    const issues = [];
                    alumglass.collect_calc_errors(r.message.errors).forEach((it) => {
                        issues.push({
                            severity: it.severity,
                            message: `${rowLabel}: ${it.message}`,
                        });
                    });
                    if (rowError && !issues.some((it) => it.message.indexOf(rowError) !== -1)) {
                        issues.push({ severity: "error", message: `${rowLabel}: ${rowError}` });
                    }
                    issues.forEach((it) => calc_issues.push(it));
                    apply(r.message, {
                        status: "Failed",
                        error: rowError || __("Bộ phụ kiện còn lỗi lựa chọn — chưa tính được giá."),
                    });
                    next(i + 1);
                    return;
                }
                done++;
                // F2: response đồng bộ có `errors` (cảnh báo kính vượt khổ...).
                alumglass.collect_calc_errors(r.message.errors).forEach((it) => {
                    calc_issues.push({
                        severity: it.severity,
                        message: `${row.item_code || row.item_name || realName}: ${it.message}`,
                    });
                });
                // ĐỦ bộ: al_bom_result + al_gia_ban + al_gia_vat + rate
                // + trạng thái. Giá lấy từ `result.gia_ban/gia_vat`
                // (máy chủ đã tính), chỉ rơi về cost template khi
                // response bản cũ — ⛔ không `GIA_VAT || 0`.
                apply(r.message, { status: "Success" });
                if (typeof frm.dirty === "function") frm.dirty();
                next(i + 1);
            },
            error: (err) => {
                failed++;
                // D2: chỉ lưu câu người-đọc-được, không lưu stack trace.
                // `result = null` ⇒ ⛔ không xoá kết quả cũ trên dòng.
                apply(null, {
                    status: "Failed",
                    error: alumglass.sanitize_calc_error(
                        (err && err.message) || err || "").message,
                });
                next(i + 1);
            },
        });
    };
    frappe.show_alert({ message: __("Đang tính giá {0} dòng...", [total]), indicator: "orange" });
    next(0);
}

// ── C2 — Preview giá toàn bộ: dialog 90vw, từng sản phẩm + collapsible ──
function _preview_all_items(frm) {
    const all_rows = (frm.doc.items || []);
    // 🟡6 (UX1 2026-11-21): "Preview giá toàn bộ" đọc `get_result_display`
    // (đường ĐỌC DB) nên ⛔ dựng chi tiết cho dòng chưa lưu. Nhưng ⛔ được
    // báo "Chưa có dòng sản phẩm nào." khi lưới CÓ dòng — nói đúng trạng thái
    // và chỉ đúng việc cần làm.
    const rows = all_rows.filter((r) => !alumglass.quotation._row_is_new(r));
    const local_rows = all_rows.filter((r) => alumglass.quotation._row_is_new(r));
    const LOCAL_HINT = "{0} dòng chưa lưu trên báo giá nên chưa tính — mở 📐 Tham số BOM để tính.";
    if (!all_rows.length) {
        frappe.msgprint(__("Chưa có dòng sản phẩm nào."));
        return;
    }
    if (!rows.length) {
        frappe.msgprint(__(LOCAL_HINT, [local_rows.length]));
        return;
    }
    const dlg = new frappe.ui.Dialog({
        title: __("Preview giá toàn bộ sản phẩm"),
        fields: [{ fieldname: "pv_all_html", fieldtype: "HTML", label: "" }],
        size: "large",
        primary_action_label: __("Đóng"),
        primary_action: () => dlg.hide(),
    });
    dlg.$wrapper.find(".modal-dialog").css("max-width", "90vw");
    dlg.show();
    const $c = dlg.fields_dict["pv_all_html"].$wrapper;

    // 🟡4: nói rõ nguồn số. Bảng tổng đọc `rate` trên FORM (có thể là giá vừa
    // preview, CHƯA lưu) còn chi tiết từng dòng đọc DB — trộn 2 nguồn mà ⛔
    // nói gì thì người dùng tin nhầm. Dòng preview chưa lưu ⇒ truyền chính
    // `al_bom_result` của dòng để chi tiết dùng ĐÚNG kết quả đang hiện.
    const notes = [];
    if (rows.some((r) => alumglass.quotation._is_preview_unsaved(r))) {
        notes.push(`<div class="al-pv-preview-note" style="margin-bottom:8px;padding:6px 8px;
            background:#eef2ff;border:1px solid #c7d2fe;border-radius:4px;font-size:12px;color:#3730a3;">
            💾 ${__("Giá đang hiện chưa lưu vào báo giá.")}</div>`);
    }
    if (local_rows.length) {
        notes.push(`<div class="al-pv-local-note" style="margin-bottom:8px;padding:6px 8px;
            background:#fffbeb;border:1px solid #fde68a;border-radius:4px;font-size:12px;color:#92400e;">
            ${__(LOCAL_HINT, [local_rows.length])}</div>`);
    }

    // Bảng tổng hợp: Mã sp, tên sp, số lượng, đơn giá, thành tiền
    let sum = `<table class="table table-condensed table-bordered" style="font-size:12px;margin-bottom:12px;">
        <thead style="background:#f1f5f9;"><tr>
            <th>#</th><th>${__("Mã sp")}</th><th>${__("Tên sp")}</th>
            <th class="text-right">${__("Số lượng")}</th>
            <th class="text-right">${__("Đơn giá")}</th>
            <th class="text-right">${__("Thành tiền")}</th>
        </tr></thead><tbody>`;
    rows.forEach((row, i) => {
        const rate = row.rate || 0;
        const qty = row.qty || 0;
        sum += `<tr>
            <td>${i + 1}</td>
            <td>${alumglass.esc(row.item_code)}</td>
            <td>${alumglass.esc(row.item_name)}</td>
            <td class="text-right">${format_number(qty)}</td>
            <td class="text-right">${format_currency(rate)}</td>
            <td class="text-right"><strong>${format_currency(qty * rate)}</strong></td>
        </tr>`;
    });
    sum += `</tbody></table>`;

    // Từng sản phẩm — collapsible chi tiết tính toán (renderer dùng chung)
    let details = `<div>`;
    rows.forEach((row, i) => {
        details += `<details class="al-pv-item" data-name="${row.name}" style="margin:6px 0;">
            <summary style="cursor:pointer;font-weight:600;padding:6px 8px;background:#f1f5f9;border-radius:4px;font-size:12px;color:#1e293b;">
                ${i + 1}. ${alumglass.esc(row.item_name || row.item_code || row.name)}
                ${row.item_code ? `<span style="color:#94a3b8;font-weight:400;">(${alumglass.esc(row.item_code)})</span>` : ""}
                <span class="al-pv-status" style="float:right;color:#94a3b8;font-weight:400;">${__("Đang tải...")}</span>
            </summary>
            <div class="al-pv-body" style="padding:6px 4px;">${__("Đang tải chi tiết...")}</div>
        </details>`;
    });
    details += `</div>`;
    $c.html(notes.join("") + sum + details);

    // Nạp chi tiết từng sản phẩm (async, không chặn UI)
    rows.forEach((row) => {
        // 🟡4: dòng đang mang kết quả preview CHƯA lưu ⇒ đưa chính kết quả đó
        // cho server dựng display (API đã nhận `result_json`), nếu không chi
        // tiết đọc DB = giá CŨ trong khi bảng tổng đã là giá MỚI.
        const unsaved_result = alumglass.quotation._is_preview_unsaved(row)
            ? row.al_bom_result : null;
        const args = {
            quotation_item_name: row.name,
            result_json: unsaved_result
                ? (typeof unsaved_result === "string"
                    ? unsaved_result : JSON.stringify(unsaved_result))
                : undefined,
        };
        frappe.call({
            method: "alumglass.api.get_result_display",
            args: args,
            callback: (r) => {
                const $det = $(`.al-pv-item[data-name="${row.name}"]`);
                if (!$det.length) return;
                if (r.message && r.message.summary && r.message.summary.calculated) {
                    // F2: cảnh báo/lỗi (kính vượt khổ...) hiện cả ở đây — "Preview
                    // giá toàn bộ" là đường hay dùng để soát cả báo giá.
                    const issues = alumglass.collect_calc_errors(r.message.errors);
                    const has_error = issues.some((it) => it.severity === "error");
                    $det.find(".al-pv-status")
                        .text(has_error ? __("Đã tính — có lỗi")
                            : (issues.length ? __("Đã tính — có cảnh báo") : __("Đã tính")))
                        .css("color", has_error ? "#dc2626" : (issues.length ? "#b45309" : ""));
                    $det.find(".al-pv-body").html(alumglass.calc_errors_banner(r.message.errors)
                        + alumglass.render_bom_result_display(r.message, {
                            collapsible: true,
                            show_trace: false,
                            compact: true,
                            // "Preview giá toàn bộ" cũng biết dòng → cho phép
                            // giải thích từng dòng vật tư ngay tại đây.
                            quotation_item: row.name,
                            row_qty: Number(row.qty) > 0 ? Number(row.qty) : 1,
                        }));
                } else {
                    $det.find(".al-pv-status").text(__("Chưa tính giá"));
                    // Nói theo trạng thái chứng từ: báo giá đã gửi/huỷ thì 2 nút
                    // "Tính giá"/"Tham số BOM" đã bị ẩn — không chỉ vào nút không còn.
                    let not_calculated_msg = __("Chưa tính giá cho sản phẩm này — bấm nút Tính giá hoặc mở Tham số BOM để tính.");
                    if (frm.doc.docstatus === 1) {
                        not_calculated_msg = __("Chưa tính giá cho sản phẩm này. Báo giá đã gửi khách nên không tính giá lại được.");
                    } else if (frm.doc.docstatus === 2) {
                        not_calculated_msg = __("Chưa tính giá cho sản phẩm này. Báo giá đã huỷ nên không tính giá được.");
                    }
                    $det.find(".al-pv-body").html(
                        `<p class="text-muted" style="margin:8px 0;">${not_calculated_msg}</p>`
                    );
                }
            },
            error: () => {
                const $det = $(`.al-pv-item[data-name="${row.name}"]`);
                if ($det.length) {
                    $det.find(".al-pv-status").text(__("Lỗi"));
                    $det.find(".al-pv-body").html(`<p class="text-muted" style="margin:8px 0;">${__("Không tải được chi tiết.")}</p>`);
                }
            },
        });
    });
}

// ── Node test hook ────────────────────────────────────────────────────────
// Đường "Tính giá" hàng loạt (form-level) — test Node thuần gọi trực tiếp qua
// `alumglass.quotation._calc_all_items` (test_quotation_glass_pick.js).
alumglass.quotation._calc_all_items = _calc_all_items;
// Cùng lý do: "Preview giá toàn bộ" (🟡4/🟡6 — nguồn số + dòng chưa lưu).
alumglass.quotation._preview_all_items = _preview_all_items;
// Cùng lý do: cảnh báo trước khi in (🟡9) — kiểm được mà ⛔ cần dựng cả form.
alumglass.quotation._attach_print_guard = _attach_print_guard;
// Cùng lý do: hộp thoại "Lưu rồi in" (phase 2) — test gọi trực tiếp.
alumglass.quotation._offer_save_then_print = _al_offer_save_then_print;
// Cùng lý do: chặn `frm` thiếu `fields_dict` (lỗi rò ra từ timer `after_save`).
alumglass.quotation._attach_row_actions = _attach_row_actions;

// File này là doctype_js nạp trong trình duyệt (không có `module`). Khi nạp
// bằng `require()` trong test Node thuần thì trả namespace `alumglass` để
// kiểm các hàm thuần (glass_pick...).
if (typeof module !== "undefined" && module.exports) {
    module.exports = alumglass;
}