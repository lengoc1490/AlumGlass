// ═══════════════════════════════════════════════════════════════════════════
// AlumGlass — Formula Builder Integration (DATA-DRIVEN, ZERO HARDCODE)
// ═══════════════════════════════════════════════════════════════════════════
//
// ★ KIẾN TRÚC:
//   1. API get_formula_fields(doctype) → field nào dùng formula builder
//      (bảng AL Formula Field; thay hoàn toàn danh sách cứng cũ)
//   2. API get_formula_context(doctype, docname) → biến động từ DB
//   3. FormulaFields.init(frm) → initGridField/patchField theo dữ liệu API
//   4. FormulaContext cache → lưu per-doctype, tránh gọi API nhiều lần
//   5. Monkey-patch _ContextBuilder.build() → inject biến từ cache
//
// ★ THÊM DOCTYPE/FIELD CÔNG THỨC MỚI (NGƯỜI DÙNG NGHIỆP VỤ):
//   - Thêm 1 record `AL Formula Field` (doctype / child_table / fieldname /
//     id_field / editor_opts) → tự động có autocomplete, KHÔNG sửa JS.
//   - Thêm nguồn biến mới: xem docs/nguon_bien_tham_chieu.md §1.3.
//
// ★ ZERO CODE cho mọi config mới. Mọi thứ từ DB.
// ═══════════════════════════════════════════════════════════════════════════

frappe.provide("alumglass");
frappe.provide("alumglass.FormulaContext");

// ── 1. Formula Context Cache ───────────────────────────────────────────
// Lưu biến theo doctype, TTL 5 phút, tự động invalidate khi form reload
alumglass.FormulaContext = {
    _cache: {},       // { cacheKey: { data: {...}, ts } }
    _ttl: 300000,     // 5 phút
    // Promise đang chạy THEO cacheKey — tránh 2 request trùng, nhưng KHÔNG để
    // bản ghi A lấy nhầm dữ liệu của bản ghi B khi mở liên tiếp 2 form.
    _pending: {},

    /** Gọi API lấy context cho 1 doctype (có cache).
     *  @param doctype     - Tên doctype
     *  @param docname     - (optional) Tên record hiện tại để resolve Variable Set
     *  @param childTable  - (optional) Field child table đang sửa (vd "items").
     *                       Cache và request TÁCH theo child table vì biến của
     *                       dòng con (row context, only_fields) khác field cha.
     */
    async fetch(doctype, docname, childTable) {
        var cacheKey = doctype + "::" + (docname || "") + "::" + (childTable || "");
        var cached = this._cache[cacheKey];
        if (cached && (Date.now() - cached.ts) < this._ttl) {
            return cached.data;
        }
        // Tránh duplicate calls cho CÙNG cacheKey
        if (this._pending[cacheKey]) {
            return this._pending[cacheKey];
        }
        this._pending[cacheKey] = frappe.call({
            method: "alumglass.api.get_formula_context",
            args: {
                doctype: doctype,
                docname: docname || "",
                child_table: childTable || "",
            },
        }).then(function(r) {
            var data = r.message || { variables: [], references: [] };
            alumglass.FormulaContext._cache[cacheKey] = { data: data, ts: Date.now() };
            delete alumglass.FormulaContext._pending[cacheKey];
            console.log("[AlumGlass] Context loaded for " + doctype +
                (docname ? " (" + docname + ")" : "") +
                (childTable ? " [" + childTable + "]" : "") + ": " +
                data.total_variables + " variables, " +
                (data.references || []).length + " refs");
            return data;
        }).catch(function(e) {
            delete alumglass.FormulaContext._pending[cacheKey];
            console.warn("[AlumGlass] Context load failed for " + doctype + ":", e);
            return { variables: [], references: [] };
        });
        return this._pending[cacheKey];
    },

    /** Lấy context từ cache (sync — dùng trong monkey-patch).
     *  Thử lần lượt: có childTable → không childTable → chỉ doctype::docname
     *  → chỉ doctype. Nhờ vậy widget vẫn có biến ngay cả khi prefetch theo
     *  child table chưa xong (fallback dần về phạm vi rộng hơn).
     */
    getSync(doctype, docname, childTable) {
        var dn = docname || "";
        var ct = childTable || "";
        var keys = [];
        if (ct) keys.push(doctype + "::" + dn + "::" + ct);
        keys.push(doctype + "::" + dn + "::");
        if (dn) keys.push(doctype + "::" + dn);
        keys.push(doctype);
        for (var i = 0; i < keys.length; i++) {
            var cached = this._cache[keys[i]];
            if (cached) return cached.data;
        }
        return { variables: [], references: [] };
    },

    /** Xóa cache cho 1 doctype (mọi docname + child table của doctype đó). */
    /** Xóa cache của 1 doctype — MỌI key dạng `doctype::docname::childTable`.
     *
     * Prefix `doctype + "::"` (có `::`) nên KHÔNG khớp nhầm doctype khác có
     * cùng tiền tố tên, vd "AL BOM" vs "AL Bom Item". Chỉ xoá đúng
     * `doctype` trần (key cũ) + các key bắt đầu bằng `doctype::`.
     */
    invalidate(doctype) {
        var self = this;
        Object.keys(this._cache).forEach(function (k) {
            if (k === doctype || k.indexOf(doctype + "::") === 0) delete self._cache[k];
        });
        Object.keys(this._pending).forEach(function (k) {
            if (k === doctype || k.indexOf(doctype + "::") === 0) delete self._pending[k];
        });
    },
};

// ── 1b. Resolver liên kết biến → bản ghi (dùng chung FormulaLinks) ──────
// Tất cả cơ chế tokenizer/tooltip/link nằm ở formula_builder
// (`formula_builder_links.js`). AlumGlass chỉ khai BẢNG DỮ LIỆU: `source_kind`
// (do Variable Catalog / adapter trả) → doctype của bản ghi đích. KHÔNG liệt
// kê tên biến nào ở đây.
//
// Biến không có bản ghi đích (vd vài loại binding / biến không khớp bảng)
// ⇒ trả null ⇒ FormulaLinks không hiện link, tooltip vẫn giữ.
alumglass.FormulaLinks = {
    // Tên doctype theo `source_kind` của danh mục biến. Một số khóa là
    // `source_type` của đường dự phòng (legacy) — chấp nhận cả hai.
    _SOURCE_KIND_DOCTYPES: {
        cost_bucket: "AL Cost Bucket",
        variable_library_system: "AL Variable Library",
        variable_library_user: "AL Variable Library",
        variable_library: "AL Variable Library",
        row_literal: "AL Variable Library",
        common_var: "AL Variable Library",
        formula_global: "Formula Global Variable",
        formula_global_var: "Formula Global Variable",
        global_variable: "Formula Global Variable",
        variable_set: "AL Variable Set",
    },

    _stripDollar: function (name) {
        var text = String(name || "").trim();
        return text.charAt(0) === "$" ? text.slice(1) : text;
    },

    // Nhãn/mô tả dự phòng khi item không có tên người đọc — ⛔ không dùng
    // tên DocType hay mã bản ghi thô làm chữ hiển thị trên giao diện.
    _KIND_LABELS: {
        cost_bucket: "Nhóm chi phí",
        variable_library_system: "Biến thư viện",
        variable_library_user: "Biến thư viện",
        variable_library: "Biến thư viện",
        row_literal: "Biến theo dòng",
        common_var: "Thông số nhập",
        formula_global: "Hằng số toàn cục",
        formula_global_var: "Hằng số toàn cục",
        global_variable: "Hằng số toàn cục",
        variable_set: "Bộ biến",
        cost_template_line: "Dòng trong mẫu tính giá",
        doctype_field: "Trường dữ liệu",
    },

    /**
     * Lấy tên người đọc từ `item.label`. Adapter sinh nhãn dạng
     * "MÃ — Tên hiển thị" (vd "TONG_VL — Tổng vật liệu") ⇒ bỏ phần mã kỹ
     * thuật ở đầu, giữ phần tên. Nhãn trùng mã hoặc rỗng ⇒ dùng fallback.
     */
    _readableLabel: function (item, ref, fallback) {
        var raw = String((item && item.label) || "").trim();
        var name = String((item && item.name) || "").trim();
        var codes = [String(ref || "").trim(), name, this._stripDollar(name)];
        if (raw) {
            var match = raw.match(/^(.+?)\s+[—–-]\s+(.+)$/);
            if (match) {
                var head = match[1].trim();
                var tail = match[2].trim();
                if (tail && (!head || codes.indexOf(head) !== -1)) return tail;
            }
            if (codes.indexOf(raw) === -1) return raw;
        }
        return fallback || "bản ghi";
    },

    /** Mô tả người đọc theo loại nguồn — không phơi fieldname/DocType thô. */
    _readableDescription: function (kind, item) {
        var desc = String((item && item.description) || "").trim();
        if (kind === "cost_bucket") {
            return "Nhóm chi phí · giá trị tính tự động khi chạy";
        }
        if (kind === "variable_library_system"
                || kind === "variable_library_user"
                || kind === "variable_library") {
            return desc || "Biến dùng trong công thức";
        }
        if (kind === "row_literal") {
            return desc || "Giá trị riêng của từng dòng vật tư";
        }
        if (kind === "common_var") {
            return (desc && desc.indexOf("BOM input variable") === -1)
                ? desc : "Thông số người dùng nhập khi tính giá";
        }
        if (kind === "formula_global" || kind === "formula_global_var"
                || kind === "global_variable") {
            return (desc && desc !== "Formula Builder Global Variable")
                ? desc : "Hằng số dùng chung";
        }
        if (kind === "variable_set") {
            return "Biến trong bộ tham số";
        }
        return desc;
    },

    /** Tìm metadata field của doctype (cha hoặc bảng con của ctx). */
    _findFieldMeta: function (ctx, fieldname) {
        if (!fieldname || typeof frappe === "undefined"
                || typeof frappe.get_meta !== "function") return null;
        var dt = (ctx && (ctx.current_doctype || ctx.doctype)) || "";
        var tryMeta = function (doctype) {
            if (!doctype) return null;
            try {
                var meta = frappe.get_meta(doctype);
                if (!meta || !Array.isArray(meta.fields)) return null;
                return meta.fields.find(function (f) {
                    return f && f.fieldname === fieldname;
                }) || null;
            } catch (e) {
                return null;
            }
        };
        var df = tryMeta(dt);
        if (df) return df;
        // Dòng bảng con: field nằm trong doctype của bảng con đang sửa.
        if (ctx && ctx.child_table) {
            try {
                var parentMeta = frappe.get_meta(dt);
                var tableField = parentMeta && parentMeta.fields
                    ? parentMeta.fields.find(function (f) {
                        return f && f.fieldname === ctx.child_table;
                    })
                    : null;
                if (tableField && tableField.options) {
                    return tryMeta(tableField.options);
                }
            } catch (e) { /* bỏ qua */ }
        }
        return null;
    },

    /**
     * `fn(item, ctx) → {doctype, name} | null` cho FormulaLinks.registerResolver.
     * HÀM THUẦN với dữ liệu (chỉ đọc `frappe.get_meta` cho ca field Link).
     */
    buildTarget: function (item, ctx) {
        if (!item) return null;
        // Server đã trả `link` thì để FormulaLinks xử lý (ưu tiên cao hơn).
        if (item.link && item.link.doctype && item.link.name) return null;

        var kind = String(item.source_kind || item.source_type || "").trim();
        var ref = String(item.source_ref || "").trim();
        if (!ref) ref = alumglass.FormulaLinks._stripDollar(item.name);
        if (!ref) return null;

        // Field của chứng từ: chỉ là link khi bản thân field kiểu Link và ĐÃ
        // có giá trị trỏ bản ghi; ngược lại không hiện link.
        if (kind === "doctype_field") {
            var fieldname = String(item.source_ref || item.name || "").trim();
            var df = alumglass.FormulaLinks._findFieldMeta(ctx, fieldname);
            var value = item.value;
            if (!df || df.fieldtype !== "Link" || !df.options) return null;
            if (value === null || value === undefined || value === ""
                    || value === "—") return null;
            var fieldLabel = String(item.label || "").trim();
            if (!fieldLabel || fieldLabel === fieldname) {
                fieldLabel = String(df.label || "").trim();
            }
            return {
                doctype: df.options,
                name: String(value),
                label: fieldLabel || "Trường dữ liệu",
                description: "Trường dữ liệu của sản phẩm",
            };
        }

        // Dòng Cost Template: liên kết về chứng từ AL Cost Template đang mở
        // (dòng con không có form riêng). Chỉ khi biết đúng bản ghi đã lưu.
        if (kind === "cost_template_line") {
            var curDt = (ctx && (ctx.current_doctype || ctx.doctype)) || "";
            var curName = (ctx && (ctx.current_docname || ctx.docname)) || "";
            if (curDt === "AL Cost Template" && curName) {
                return {
                    doctype: "AL Cost Template",
                    name: curName,
                    label: alumglass.FormulaLinks._readableLabel(
                        item, ref, "Dòng trong mẫu tính giá"),
                    description: "Dòng trong mẫu tính giá",
                };
            }
            return null;
        }

        var doctype = alumglass.FormulaLinks._SOURCE_KIND_DOCTYPES[kind];
        if (!doctype) return null;
        var fallbackLabel = alumglass.FormulaLinks._KIND_LABELS[kind] || "bản ghi";
        return {
            doctype: doctype,
            name: ref,
            label: alumglass.FormulaLinks._readableLabel(item, ref, fallbackLabel),
            description: alumglass.FormulaLinks._readableDescription(kind, item),
        };
    },

    /** Đăng ký resolver vào FormulaLinks của formula_builder (1 lần/khóa id). */
    register: function () {
        var FB = window.formula_builder;
        var FL = FB && FB.formula && FB.formula.FormulaLinks;
        if (!FL || typeof FL.registerResolver !== "function") return false;
        FL.registerResolver(alumglass.FormulaLinks.buildTarget, { id: "alumglass" });
        return true;
    },
};

(function _registerFormulaLinkResolver() {
    if (alumglass.FormulaLinks.register()) return;
    var tries = 0, maxTries = 50;
    var poll = setInterval(function () {
        tries++;
        if (alumglass.FormulaLinks.register() || tries >= maxTries) {
            clearInterval(poll);
            if (tries >= maxTries) {
                console.warn("[AlumGlass] Không đăng ký được FormulaLinks resolver — "
                    + "bấm biến trong công thức sẽ không mở bản ghi.");
            }
        }
    }, 100);
    if (poll && typeof poll.unref === "function") poll.unref();
})();

// ── 2. Monkey-patch _ContextBuilder.build ──────────────────────────────
// Inject biến từ FormulaContext cache vào liveCtx (data-driven, 0 hardcode)
// ────────────────────────────────────────────────────────────────────────
(function _patchContextBuilder() {
    // Biến có `only_fields` (array tên field) chỉ được gợi ý ở đúng các field
    // đó — luật khai trong AL Variable Profile Rule. Rỗng/không có ⇒ hiện mọi
    // field (an toàn ngược khi profile chưa khai). Không có fieldname (vd gọi
    // từ ngữ cảnh không xác định) ⇒ không lọc.
    function _fieldExcluded(variable, fieldname) {
        // Server đánh dấu `hide_all=true` khi phạm vi field của binding × rule
        // profile giao nhau RỖNG (không dùng sentinel chuỗi) ⇒ ẩn ở MỌI field.
        if (variable && variable.hide_all) return true;
        var only = variable && variable.only_fields;
        if (typeof only === "string") {
            // Server có thể trả JSON string (rule lưu Small Text) — chịu được cả 2.
            try { only = JSON.parse(only); } catch (e) { return false; }
        }
        if (!Array.isArray(only) || !only.length) return false;
        if (!fieldname) return false;
        return only.indexOf(fieldname) === -1;
    }

    function _doPatch() {
        var CB = formula_builder.formula && formula_builder.formula._ContextBuilder;
        if (!CB || !CB.build || CB.__alumglassPatched) return;

        var _orig = CB.build;
        CB.build = function(params) {
            params = params || {};
            params.liveCtx = params.liveCtx || {};
            params.liveCtx.variables = params.liveCtx.variables || [];
            params.liveCtx.references = params.liveCtx.references || [];

            // ★ Đọc doctype + docname + child table → lấy context từ cache
            // (có thể có Variable Set / biến theo dòng con)
            var dt = (params.frm && params.frm.doctype) || "";
            var dn = (params.frm && params.frm.docname) || "";
            var childTable = params.childTableField || params.child_table || "";
            // Field đang sửa — widget truyền qua `_buildCtx()`; dùng để áp
            // `only_fields` (biến chỉ gợi ý ở một số field).
            var currentField = params.fieldname || "";
            // Profile catalog của doctype (null = record chưa gán profile →
            // đường legacy, KHÔNG lọc). Gắn vào output để
            // AlumGlassFormulaRefs biết phải lọc gợi ý chéo dòng.
            var profile = null;
            if (dt) {
                var ctx = alumglass.FormulaContext.getSync(dt, dn, childTable);
                profile = (ctx && ctx.profile) || null;
                if (ctx && ctx.variables) {
                    for (var i = 0; i < ctx.variables.length; i++) {
                        var v = ctx.variables[i];
                        if (_fieldExcluded(v, currentField)) continue;
                        // doctype field hiển thị trong tooltip — gộp group + value_source
                        var tooltipInfo = (v.group || v.source_type || "AlumGlass");
                        if (v.value_source) {
                            tooltipInfo += " · " + v.value_source;
                        }
                        params.liveCtx.variables.push({
                            name: v.name,
                            label: v.label || v.name,
                            value: v.value,
                            type: v.type || "Float",
                            field_type: v.type || "Float",
                            source: v.source || "local",
                            source_type: v.source_type || "alumglass",
                            doctype: tooltipInfo,
                            // Metadata nguồn + liên kết — ContextBuilder giữ
                            // tiếp để FormulaLinks (formula_builder) giải
                            // được bản ghi đích khi bấm vào biến.
                            source_kind: v.source_kind || "",
                            source_ref: v.source_ref || "",
                            link: v.link || v.link_target || null,
                            provenance: v.provenance || "",
                            value_source: v.value_source || "",
                            description: v.description || "",
                        });
                    }
                }
                if (ctx && ctx.references) {
                    for (var j = 0; j < ctx.references.length; j++) {
                        params.liveCtx.references.push(ctx.references[j]);
                    }
                }
            }

            var out = _orig.call(this, params);

            // ★ Lọc gợi ý chéo dòng theo allowlist cross_row.fields.
            // Core sinh `siblingItems` = MỌI field của MỌI bảng con từ meta;
            // server đã lọc đúng trong `references` ⇒ lọc lại ở đây để
            // autocomplete chỉ hiện (slug × field) đã khai. Không có profile
            // (legacy) → filterSiblingItems trả nguyên ctx, hành vi y cũ.
            if (out && typeof out === "object") {
                out.profile = profile;
                if (window.AlumGlassFormulaRefs
                        && window.AlumGlassFormulaRefs.filterSiblingItems) {
                    out = window.AlumGlassFormulaRefs.filterSiblingItems(out);
                } else {
                    console.warn("[AlumGlass] AlumGlassFormulaRefs chưa nạp — "
                        + "gợi ý chéo dòng chưa được lọc theo profile.");
                }
            }
            return out;
        };
        CB.__alumglassPatched = true;
        console.log("[AlumGlass] ContextBuilder patched — data-driven, zero hardcode");
    }

    // Poll cho đến khi formula_builder.js load xong
    if (formula_builder.formula && formula_builder.formula._ContextBuilder) {
        _doPatch();
    } else {
        var _tries = 0, _maxTries = 50;
        var _poll = setInterval(function() {
            _tries++;
            if (formula_builder.formula && formula_builder.formula._ContextBuilder) {
                clearInterval(_poll); _doPatch();
            } else if (_tries >= _maxTries) {
                clearInterval(_poll);
                console.warn("[AlumGlass] ContextBuilder timeout — autocomplete limited");
            }
        }, 100);
    }
})();

// ── 2b. Đăng ký hàm AlumGlass vào autocomplete của Formula Builder ─────
// Trước bản vá này autocomplete chỉ biết hàm chuẩn (abs/round/...) ⇒ người
// dùng phải NHỚ mã quy tắc và gõ `lookup_rule('RULE-...')` bằng trí nhớ.
// Đăng ký ở đây để autocomplete hiện chữ ký + mô tả tiếng Việt + ví dụ.
//
// Tệp này (app_include_js) và formula_builder.js có thứ tự nạp KHÔNG xác
// định ⇒ poll giống `_patchContextBuilder`. Đăng ký phải IDEMPOTENT: refresh
// form nhiều lần (hoặc nạp lại tệp) không được nhân bản gợi ý/snippet.
// ────────────────────────────────────────────────────────────────────────
(function _registerRuleFunctions() {
    var RULE_FUNCTIONS = [
        {
            name: "lookup_rule",
            sig: "lookup_rule('MÃ_QUY_TẮC', giá_trị)",
            cat: "Quy tắc",
            desc: "Tra bảng quy tắc (AL Rule) theo 1 giá trị — vd số bản lề theo chiều cao.",
            example: "lookup_rule('RULE-BANLE-QTY', H_mm) → 4",
        },
        {
            name: "lookup_calc_pattern",
            sig: "lookup_calc_pattern('MÃ_KIỂU_TÍNH', rộng, cao)",
            cat: "Quy tắc",
            desc: "Tính số lượng/khối lượng theo kiểu tính của vật tư (mét dài, m², bộ…).",
            example: "lookup_calc_pattern('AREA_M2', W_mm, H_mm) → 5.2",
        },
    ];
    // Snippet mẫu — chỉ để bấm là chèn khung công thức, ⛔ không tự đoán mã.
    var RULE_SNIPPETS = [
        {
            title: "Tra số lượng theo quy tắc",
            code: "lookup_rule('MÃ-QUY-TẮC', H_mm)",
            desc: "Tra bảng quy tắc theo 1 giá trị (chọn lại mã bằng nút 🧩)",
        },
        {
            title: "Số lượng theo kiểu tính",
            code: "lookup_calc_pattern('AREA_M2', W_mm, H_mm)",
            desc: "Theo mét dài / m² / bộ của vật tư",
        },
    ];

    function _doRegister() {
        var FB = window.formula_builder;
        var FR = FB && FB.formula && FB.formula.FunctionRegistry;
        if (!FR || typeof FR.register !== "function") return false;
        // Đánh dấu trên CHÍNH registry (sống suốt trang) ⇒ nạp lại tệp / refresh
        // form cũng không đăng ký lần 2 (addSnippet là push, sẽ nhân bản).
        if (FR.__alumglassRuleFunctions) return true;
        if (typeof FR.registerAll === "function") {
            FR.registerAll(RULE_FUNCTIONS);
        } else {
            RULE_FUNCTIONS.forEach(function (fn) { FR.register(fn); });
        }
        if (typeof FR.addSnippet === "function") {
            RULE_SNIPPETS.forEach(function (snip) { FR.addSnippet(snip); });
        }
        FR.__alumglassRuleFunctions = true;
        console.log("[AlumGlass] Đã đăng ký lookup_rule / lookup_calc_pattern "
            + "vào autocomplete Formula Builder");
        return true;
    }

    if (_doRegister()) return;
    var tries = 0, maxTries = 50;
    var poll = setInterval(function () {
        tries++;
        if (_doRegister() || tries >= maxTries) {
            clearInterval(poll);
            if (tries >= maxTries) {
                console.warn("[AlumGlass] Không đăng ký được hàm quy tắc — "
                    + "autocomplete thiếu lookup_rule/lookup_calc_pattern");
            }
        }
    }, 100);
})();

// ── 3. Default Formula UI Config ───────────────────────────────────────
// Dùng chung cho tất cả doctype. Override per-doctype bằng editor_opts
// của record AL Formula Field (Object.assign trong FormulaFields._buildOpts).
// ────────────────────────────────────────────────────────────────────────
var ALUMGLASS_FORMULA_DEFAULTS = {
    language    : "formula-builder",
    show_toolbar: false,     // Toolbar (chỉ có Copy btn)
    show_preview: false,     // Preview bar (▶ kết quả + nút Chạy + Editor)
};

// ── 4. Helper: tạo opts cho formula field ─────────────────────────────
// Dùng: initGridField(frm, "items", "width", ALUMGLASS_OPTS({height:"70px", id_field:"slug"}))
function ALUMGLASS_OPTS(overrides) {
    return Object.assign({}, ALUMGLASS_FORMULA_DEFAULTS, overrides || {});
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. REGISTRY ĐỘNG — AL Formula Field (V6 P12)
// ═══════════════════════════════════════════════════════════════════════════
// Trước bản vá này, file có mảng cứng FORMULA_DOCTYPE_REGISTRY liệt kê 6
// doctype + danh sách field công thức ⇒ thêm field công thức mới phải sửa JS
// và build lại asset. (2 field `panel_count_formula` / `qty_per_panel_formula`
// từng bị bỏ quên như vậy; R5 2026-11-27 đã GỠ hẳn khỏi AL Bom Item vì
// không engine nào đọc.)
//
// Nay danh sách nằm ở bảng `AL Formula Field` và được đọc qua API
// `alumglass.api.get_formula_fields(doctype)`. Thêm field = thêm 1 record,
// KHÔNG sửa file này.
// ═══════════════════════════════════════════════════════════════════════════
alumglass.FormulaFields = {
    _cache: {},     // { doctype: { rows: [...], ts } }
    _pending: {},   // { doctype: Promise } — tránh gọi trùng khi refresh liên tiếp
    // 60s đủ ngắn để admin thêm AL Formula Field là thấy ngay ở lần mở form kế
    // tiếp, đủ dài để không gọi API mỗi lần refresh form.
    _ttl: 60000,

    /** Gọi API lấy danh sách field công thức của 1 doctype (có cache).
     *  Lỗi API → trả [] và console.warn — ⛔ KHÔNG fallback danh sách cứng
     *  (fallback cứng chính là thứ đang gây lệch registry).
     */
    async fetch(doctype) {
        if (!doctype) return [];
        var self = this;
        var cached = this._cache[doctype];
        if (cached && (Date.now() - cached.ts) < this._ttl) {
            return cached.rows;
        }
        if (this._pending[doctype]) {
            return this._pending[doctype];
        }

        this._pending[doctype] = frappe.call({
            method: "alumglass.api.get_formula_fields",
            args: { doctype: doctype },
        }).then(function(r) {
            var rows = self._extractRows(r && r.message);
            self._cache[doctype] = { rows: rows, ts: Date.now() };
            delete self._pending[doctype];
            return rows;
        }).catch(function(e) {
            delete self._pending[doctype];
            console.warn("[AlumGlass] get_formula_fields failed for " + doctype + ":", e);
            return [];
        });
        return this._pending[doctype];
    },

    /** API có thể trả thẳng array hoặc {rows: [...]} — chấp nhận cả hai. */
    _extractRows(message) {
        if (Array.isArray(message)) return message;
        if (message && Array.isArray(message.rows)) return message.rows;
        return [];
    },

    /** editor_opts là JSON string trong DB; API có thể trả string hoặc object. */
    _parseEditorOpts(raw) {
        if (!raw) return {};
        if (typeof raw === "object") return raw;
        try {
            var parsed = JSON.parse(raw);
            return (parsed && typeof parsed === "object") ? parsed : {};
        } catch (e) {
            console.warn("[AlumGlass] editor_opts JSON không hợp lệ:", raw);
            return {};
        }
    },

    /** Dựng opts cho patchField/initGridField từ 1 dòng AL Formula Field. */
    _buildOpts(row) {
        var editorOpts = this._parseEditorOpts(row.editor_opts);
        var base = { id_field: row.id_field || "slug" };
        // Chiều cao mặc định chỉ áp cho child table — field cha để
        // patchField tự chọn theo fieldtype nếu record không khai height.
        if (row.child_table) base.height = "70px";
        if (editorOpts.height) base.height = editorOpts.height;
        return ALUMGLASS_OPTS(Object.assign(base, editorOpts));
    },

    /** Áp 1 dòng cấu hình lên form đang mở. */
    apply(frm, row) {
        var fieldname = row.fieldname || row.field_name;
        if (!fieldname) return;
        // API đã lọc is_active, nhưng phòng khi cache/phiên bản cũ trả về cả
        // dòng đã tắt — bỏ qua để không bật autocomplete ngoài ý muốn.
        if (row.is_active !== undefined && !cint(row.is_active)) return;
        if (!window.formula_builder || !window.formula_builder.formula) return;

        var opts = this._buildOpts(row);
        if (row.child_table) {
            // Doctype cha không có bảng con này → bỏ qua (không phải lỗi).
            if (!frm.fields_dict || !frm.fields_dict[row.child_table]) return;
            formula_builder.formula.initGridField(
                frm, row.child_table, fieldname, opts
            );
        } else if (frm.fields_dict && frm.fields_dict[fieldname]) {
            formula_builder.formula.patchField(frm, fieldname, opts);
        }
    },

    /** Nạp toàn bộ field công thức cho form hiện tại. */
    async init(frm) {
        if (!frm || !frm.doctype) return;
        if (frm.meta && frm.meta.istable) return;   // form dòng con — không patch

        var self = this;
        var rows = await this.fetch(frm.doctype);
        if (!rows.length) return;

        // Chỉ doctype CÓ field công thức mới cần context biến — tránh gọi
        // get_formula_context cho mọi form trong desk (API đó có allowlist và
        // sẽ throw với doctype ngoài miền).
        // Prefetch 1 lần cho field cha + 1 lần cho MỖI child table phân biệt có
        // field công thức. KHÔNG gọi theo từng fieldname: server trả kèm
        // `only_fields` để client tự lọc theo field đang sửa (tiết kiệm request).
        var docname = frm.docname || (frm.doc && frm.doc.name) || "";
        alumglass.FormulaContext.fetch(frm.doctype, docname, "");
        var tables = [];
        rows.forEach(function (row) {
            var tbl = row.child_table || "";
            if (tbl && tables.indexOf(tbl) === -1) tables.push(tbl);
        });
        tables.forEach(function (tbl) {
            alumglass.FormulaContext.fetch(frm.doctype, docname, tbl);
        });

        rows.forEach(function(row) {
            try {
                self.apply(frm, row);
            } catch (e) {
                console.warn("[AlumGlass] Không khởi tạo được formula field:", row, e);
            }
        });
    },

    /** Xoá cache của 1 doctype (dùng sau khi sửa AL Formula Field). */
    invalidate(doctype) {
        delete this._cache[doctype];
        delete this._pending[doctype];
    },
};

// ── 6. Đăng ký refresh cho MỌI form (không danh sách cứng) ──────────────
// Frappe phát sự kiện document "form-refresh" (kèm frm) ngay trong
// render_form — lúc này `frm.fields_dict` đã có đủ control để patch.
// Doctype chưa khai AL Formula Field → API trả [] → init không làm gì.
// (Không dùng frappe.ui.form.on("refresh") vì phải biết trước doctype, tức
// lại quay về danh sách cứng.)
$(document).on("form-refresh", function (e, frm) {
    if (!frm || !frm.doctype) return;
    if (frm.meta && frm.meta.istable) return;

    // Init tự fetch AL Formula Field; nếu doctype có field công thức thì
    // nạp thêm context biến cho monkey-patch _ContextBuilder (ở trên).
    alumglass.FormulaFields.init(frm);
});

// NOTE: Quotation & Quotation Item buttons + dialog are handled in:
//   - doctype/overrides/quotation.js  (row buttons + double-click + ItemParamDialog + BOMDialog)
// DO NOT add form.on("Quotation") or form.on("Quotation Item") here — it causes duplicate buttons.
