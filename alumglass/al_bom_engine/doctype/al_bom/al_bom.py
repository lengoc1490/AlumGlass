import frappe
from frappe.model.document import Document

from alumglass.al_bom_engine.doctype.al_bom_item.al_bom_item import (
    ENGINE_SYNTHETIC_FIELDS,
    FORMULA_FIELDS,
    apply_glass_representative_defaults,
    assert_item_rules_hop_le,
    assert_representative_glass_items,
    backfill_input_vars,
)
from alumglass.al_bom_engine.formula_validate import (
    build_known_names,
    check_formula_fields,
    load_rule_meta,
    lookup_rule_codes,
    row_reference_label,
    validate_lookup_rule_codes,
)
from alumglass.al_formula_rules import rule_engine, rule_input

#: Nhãn tiếng Việt dự phòng của các ô công thức trên dòng BOM (khi không đọc
#: được metadata) — để câu cảnh báo không phơi tên ô kỹ thuật.
_FORMULA_FIELD_LABELS = {
    "width": "Công thức rộng",
    "height": "Công thức cao",
    "qty": "Công thức số lượng",
    "show_condition": "Điều kiện hiện dòng",
}


def _formula_field_label(fieldname):
    """Nhãn người đọc của ô công thức trên dòng BOM (fallback tiếng Việt)."""
    try:
        meta = frappe.get_meta("AL Bom Item")
        for df in (getattr(meta, "fields", None) or []):
            name = df.get("fieldname") if isinstance(df, dict) else getattr(df, "fieldname", None)
            if name != fieldname:
                continue
            label = df.get("label") if isinstance(df, dict) else getattr(df, "label", None)
            if label and str(label).strip():
                return str(label).strip()
    except Exception:
        pass
    return _FORMULA_FIELD_LABELS.get(fieldname, "ô công thức")


def _rule_input_known_fields():
    """Field mà engine nạp cho mỗi dòng (row literal) — đọc từ DỮ LIỆU.

    Nguồn: row literal đang bật trong `AL Variable Library`
    (`group_label = "Row Literals"`, trước 2026-11-27 ở `AL Variable Settings`)
    của module catalog (cùng nguồn với adapter `row_literal`) — ⛔ KHÔNG
    hardcode danh sách tên trong file này.

    Helper chưa có (DEV1 chưa merge / site chưa migrate) ⇒ trả `()`; caller
    coi như "không kiểm field" (chỉ kiểm slug), ⛔ KHÔNG fallback danh sách
    cứng — thà cảnh báo thiếu còn hơn cảnh báo sai.
    """
    try:
        from alumglass.api.variable_catalog import get_row_literal_names
        return tuple(get_row_literal_names() or ())
    except Exception:
        return ()


def _cross_row_known_fields():
    """Superset field có thể là target của `items.<slug>.<field>` khi validate.

    ⚠ Đây là `cross_row_fields` truyền cho `build_known_names` — tức tập
    `{slug}__{field}` được coi là biến HỢP LỆ. Nó PHẢI phủ đúng những gì
    engine B3 thật sự inject cho mỗi dòng (`bom_orchestrator.b3_build_formulas`),
    nếu không công thức chạy tốt lúc runtime vẫn bị `validate` chặn oan
    ("Biến không khai báo"). Gồm 3 nguồn:

      1. `FORMULA_FIELDS` — field công thức tham gia DAG cross-row.
      2. Row literal đang bật trong `AL Variable Library` (group_label Row Literals)
         (`weight_per_unit`, `unit_price`, `glass_thick`, `glass_type`,
         `calc_pattern`...) — đọc từ DỮ LIỆU qua
         `_rule_input_known_fields`, ⛔ KHÔNG hardcode tên ở đây. Rỗng
         (site chưa migrate / thiếu helper) ⇒ bỏ qua nguồn này.
      3. `ENGINE_SYNTHETIC_FIELDS` — `unit_qty`/`total_qty`/`line_total` do
         engine tạo cho MỌI dòng; là hợp đồng engine (xem al_bom_item.py),
         ⛔ không phải cấu hình người dùng nên không đọc từ Settings.

    ⚠ Superset này CHỈ nới `known_names` cho validate — nó KHÔNG làm field lạ
    chạy được lúc runtime: field không được engine inject vẫn ra 0, nên
    ⛔ vẫn không nên khai vào `cross_row.fields` (tài liệu đã cảnh báo).
    """
    fields = set(FORMULA_FIELDS) | set(ENGINE_SYNTHETIC_FIELDS)
    fields |= set(_rule_input_known_fields())
    return tuple(sorted(fields))


class ALBOM(Document):
    """BOM sản phẩm — định nghĩa đầy đủ sản phẩm, hãng nhôm, hệ nhôm và dòng vật tư.

    Mỗi AL BOM chứa danh sách AL Bom Item, đại diện cho toàn bộ vật tư cấu
    thành 1 sản phẩm (cửa, vách...). Đây là nơi DUY NHẤT khai cấu trúc BOM.
    """

    def validate(self):
        cost_template = getattr(self, "default_cost_template", None)
        if cost_template and not frappe.db.exists(
            "AL Cost Template", cost_template
        ):
            frappe.throw(f"Mẫu tính giá chi phí «{cost_template}» không tồn tại.")
        self._validate_slug_uniqueness()
        # Dòng kính mới chưa có mã vật tư ⇒ mặc định KINH_01 + tích «Kính
        # đại diện»; đồng thời điền category/line_name từ slug nếu còn trống.
        apply_glass_representative_defaults(self.items)
        # V6 Phase 1d: doc_events validate trên child KHÔNG chạy khi parent save
        # (Frappe flush children trực tiếp qua DB) → backfill input_vars ở đây.
        for item in (self.items or []):
            backfill_input_vars(item)
        # Dòng tích «Kính đại diện» phải trỏ Item có cờ kính đại diện.
        assert_representative_glass_items(self.items)
        # Cổng "ô Item Rule phải là quy tắc CHỌN MÃ (result_type = ITEM)".
        # ⚠ Frappe v14 KHÔNG gọi `validate()` của dòng con khi lưu chứng từ
        # cha (`frappe/model/document.py` — `_save_children`/`update_children`
        # ghi thẳng DB, ⛔ qua validate), nên cổng trong `ALBomItem.validate`
        # KHÔNG chạy trên đường thật: nhập qua API/import, hoặc đổi
        # `Result Type` của một rule ĐANG được dùng, đều ghi được rule sai
        # loại ⇒ lúc tính giá dòng hàng mất mã âm thầm. Vì vậy kiểm ở ĐÂY —
        # chỗ duy nhất người dùng thật sự bấm Lưu.
        assert_item_rules_hop_le(self.items)
        self._validate_child_formulas()
        # Cảnh báo (không chặn) mã quy tắc literal trong CÔNG THỨC qty —
        # `lookup_rule('MÃ', …)` gõ sai/rule tắt/rule sai loại trước đây chỉ
        # cho ra 0 âm thầm lúc tính giá.
        self._warn_lookup_rule_codes()
        # Quy tắc tra theo dữ liệu TỪNG DÒNG: cảnh báo khi dòng chưa chọn
        # dòng nguồn / dòng nguồn không đọc được biến / quy tắc chưa khai
        # "Tra theo" ⇒ dòng mất mã. Không chặn lưu vì dữ liệu cũ có thể đang
        # ở trạng thái này (engine đã có cảnh báo riêng lúc tính giá).
        self._warn_rule_input_row()
        # Đ4: biến THEO DÒNG dùng trần trong công thức — validator cho qua
        # nhưng runtime B4 không có tên trần ⇒ 0 âm thầm. Cảnh báo, ⛔ chặn.
        self._warn_bare_row_variables()

    def _validate_slug_uniqueness(self):
        """Đảm bảo không slug trùng trong cả items và accessory_items."""
        seen = []
        for item in (self.items or []):
            if item.slug:
                if item.slug in seen:
                    frappe.throw(
                        f"Mã '{item.slug}' bị trùng trong bộ — mỗi dòng "
                        f"cần một mã riêng.")
                seen.append(item.slug)
        # Accessory items validated in AL Accessory Set, not here

    # ── V6 P10: validate công thức width/height/qty/show_condition của toàn
    #    bộ dòng — chặn NGAY khi save Bom Set
    #    thay vì để lộ lỗi lúc chạy BOM thật cho khách hàng. Doctype này
    #    CHƯA có lớp chặn client nào validate cú pháp/biến (chỉ có
    #    autocomplete gõ dễ hơn) → server PHẢI throw cứng (xem
    #    HUONG_DAN_INJECT_VALIDATE.md mục 3.4).
    def _validate_child_formulas(self):
        if not self.items:
            return
        slugs = [i.slug for i in self.items if i.slug]
        # cross_row_fields = MỌI field có thể là target của items.slug.field —
        # SUPERSET của FORMULA_FIELDS: FORMULA_FIELDS (DAG cross-row, đồng bộ
        # với bom_orchestrator._normalize_items_ref) + row literal đang bật
        # (AL Variable Library, group_label Row Literals) + synthetic
        # unit_qty/total_qty/line_total.
        # Xem _cross_row_known_fields(): đây chỉ là universe biến HỢP LỆ cho
        # validate, không phải danh sách field bị validate chính (vẫn là
        # FORMULA_FIELDS ở check_formula_fields bên dưới).
        known_names = build_known_names(
            "AL BOM", self.name,
            cross_row_slugs=slugs, cross_row_fields=_cross_row_known_fields(),
        )
        all_errors = []
        field_labels = {fn: _formula_field_label(fn) for fn in FORMULA_FIELDS}
        for item in self.items:
            errs = check_formula_fields(
                item, FORMULA_FIELDS, known_names, allow_cross_row=True,
                field_labels=field_labels)
            if errs:
                all_errors.append(row_reference_label(item) + ": " + "; ".join(errs))
        if all_errors:
            frappe.throw("Công thức không hợp lệ:\n" + "\n".join(all_errors))

    def _warn_bare_row_variables(self):
        """Cảnh báo biến THEO DÒNG dùng TRẦN trong công thức (Đ4).

        Vì sao cần: `_cross_row_known_fields` cố ý nới `known_names` cho
        validate (để `items.<slug>.<field>` chạy được), nên viết trần
        `unit_price` **qua được** validate. Nhưng B4 chỉ có `inputs` toàn cục
        và `items` lồng; tên trần **không tồn tại** ⇒ công thức ra 0 mà không
        báo. Hàm này chỉ CẢNH BÁO (dữ liệu cũ có thể đang vậy), ⛔ throw.
        """
        try:
            from alumglass.variable_sources import catalog_rows
            rows = catalog_rows.active_rows(catalog_rows.KIND_ROW)
        except Exception:
            return
        labels = {
            row.get("var_name"): (row.get("var_label") or row.get("var_name"))
            for row in rows or [] if row.get("var_name")
        }
        if not labels:
            return

        warnings = []
        fields = tuple(FORMULA_FIELDS)
        for item in self.items or []:
            for fieldname in fields:
                formula = item.get(fieldname) or ""
                for name in rule_input.find_bare_row_variables(formula, labels):
                    warnings.append(
                        "%s, ô «%s»: biến theo dòng «%s» đang dùng trần. "
                        "Dữ liệu theo dòng chỉ đọc được khi gọi qua đúng dòng "
                        "trong bộ — dùng trần sẽ ra 0."
                        % (row_reference_label(item),
                           _formula_field_label(fieldname), labels[name]))
        if warnings:
            frappe.msgprint(
                "Công thức dùng biến theo dòng không đúng dạng:\n"
                + "\n".join(warnings),
                title="Cảnh báo công thức", indicator="orange")

    def _warn_lookup_rule_codes(self):
        """Cảnh báo (KHÔNG throw) mã quy tắc literal trong công thức `qty`.

        Gõ mã bằng trí nhớ
        (`lookup_rule('MÃ', …)`) mà mã sai / quy tắc đang tắt / quy tắc trả
        mã vật tư dùng trong công thức số ⇒ lúc tính giá chỉ ra 0 ÂM THẦM.
        Một `frappe.msgprint` cho cả lần lưu (đọc metadata 1 query).
        """
        if not self.items:
            return
        pairs = [(item, item.get("qty") or "") for item in self.items]
        codes = []
        for _item, expr in pairs:
            codes.extend(lookup_rule_codes(expr))
        rule_meta = load_rule_meta(codes)
        if rule_meta is None:
            # Không đọc được bảng quy tắc ⇒ ⛔ cảnh báo "mã không tồn tại" oan.
            return
        warnings = []
        for item, expr in pairs:
            errs = validate_lookup_rule_codes(expr, "NUMBER", rule_meta=rule_meta)
            if errs:
                warnings.append(
                    row_reference_label(item) + ": " + "; ".join(errs))
        if warnings:
            frappe.msgprint(
                "Mã quy tắc trong công thức số lượng cần kiểm tra:\n"
                + "\n".join(warnings),
                title="AL BOM — Cảnh báo mã quy tắc",
                indicator="orange",
            )

    def _warn_rule_input_row(self):
        """Cảnh báo (KHÔNG throw) cấu hình nguồn dữ liệu của dòng Rule.

        Mô hình mới chỉ có một cách khai: quy tắc khai `input_variable` +
        `input_scope` (ROW/GLOBAL); dòng BOM chọn `rule_input_row` khi ROW.
        Các tình huống mất mã âm thầm nếu để nguyên:
          - quy tắc chưa khai "Tra theo" dữ liệu nào;
          - ROW nhưng chưa chọn dòng nguồn, hoặc dòng nguồn không còn trong
            bộ, hoặc dòng nguồn không mang biến đó (độ dày/loại kính cần dòng
            kính);
          - GLOBAL mà vẫn chọn dòng nguồn (ô thừa, dễ gây hiểu nhầm).

        Chỉ `frappe.msgprint` (cảnh báo cam) — dữ liệu cũ đang chạy có thể rơi
        vào các trạng thái này; chặn lưu sẽ khoá cấu hình cũ. Engine vẫn có
        cảnh báo riêng lúc tính giá và câu trả lời nêu việc cần làm.
        """
        if not self.items:
            return
        rule_items = [
            item for item in self.items
            if item.get("item_selection_mode") == "Rule"
            and item.get("item_rule")
        ]
        if not rule_items:
            return
        rule_meta = load_rule_meta([item.get("item_rule") for item in rule_items])
        if rule_meta is None:
            # Không đọc được bảng quy tắc ⇒ ⛔ cảnh báo oan.
            return
        rows_by_slug = {
            str(item.get("slug") or "").strip(): item
            for item in self.items if item.get("slug")
        }
        glass_categories = self._glass_category_codes(rows_by_slug.values())
        warnings = []
        for item in rule_items:
            rule = rule_meta.get(item.get("item_rule")) or {}
            var = (rule.get("input_variable") or "").strip()
            label = rule_engine.rule_input_label(rule)
            rule_name = (rule.get("rule_name") or "").strip()
            rule_label = ('"%s"' % rule_name) if rule_name else "quy tắc đã chọn"
            row_slug = str(item.get("rule_input_row") or "").strip()
            scope = (rule.get("input_scope") or "").strip().upper()
            if not var:
                warnings.append(
                    "%s: quy tắc %s chưa khai tra theo dữ liệu nào — dòng này "
                    "sẽ không có mã vật tư, thành tiền chưa đúng. Mở quy tắc "
                    "và chọn ô 'Tra theo' (hoặc chọn quy tắc khác)."
                    % (row_reference_label(item), rule_label))
                continue
            if scope == "ROW":
                if not row_slug:
                    warnings.append(
                        "%s: quy tắc %s tra theo %s của từng dòng nhưng chưa "
                        "chọn dòng nguồn — dòng này sẽ không có mã vật tư, "
                        "thành tiền chưa đúng. Chọn dòng nguồn ở ô "
                        "<b>Lấy dữ liệu từ dòng</b>."
                        % (row_reference_label(item), rule_label, label))
                    continue
                source = rows_by_slug.get(row_slug)
                if source is None:
                    warnings.append(
                        "%s: quy tắc %s lấy dữ liệu từ một dòng không còn "
                        "trong bộ này — chọn lại dòng ở ô <b>Lấy dữ liệu từ "
                        "dòng</b>." % (row_reference_label(item), rule_label))
                    continue
                if not rule_input.is_row_variable_resolvable(var):
                    warnings.append(
                        "%s: quy tắc %s tra theo %s nhưng dữ liệu này không "
                        "đọc được ở bước chọn mã — dòng này sẽ không có mã vật "
                        "tư. Chọn biến khác trong quy tắc (ví dụ độ dày hoặc "
                        "loại kính)." % (row_reference_label(item), rule_label,
                                        label))
                    continue
                if (var in rule_input.GLASS_VALUE_FIELDS
                        and glass_categories is not None
                        and (source.get("category") or "")
                        not in glass_categories):
                    source_label = (source.get("line_name")
                                    or source.get("slug") or "dòng đã chọn")
                    warnings.append(
                        "%s: quy tắc %s tra theo %s nhưng dòng '%s' không "
                        "phải dòng kính nên không có dữ liệu này — chọn dòng "
                        "kính ở ô <b>Lấy dữ liệu từ dòng</b>."
                        % (row_reference_label(item), rule_label, label,
                           source_label))
            elif row_slug:
                warnings.append(
                    "%s: quy tắc %s tự lấy %s khi tính nên không cần chọn "
                    "dòng nguồn — bỏ trống ô <b>Lấy dữ liệu từ dòng</b> "
                    "cho khỏi nhầm."
                    % (row_reference_label(item), rule_label, label))
        if warnings:
            frappe.msgprint(
                "Dòng chọn mã cần kiểm tra nguồn dữ liệu tra:\n"
                + "\n".join(warnings),
                title="AL BOM — Cảnh báo dữ liệu tra",
                indicator="orange",
            )

    @staticmethod
    def _glass_category_codes(rows):
        """Mã category kính của các dòng (1 query); None khi không đọc được.

        Đọc qua `fetch_glass_category_codes` (cùng nguồn với engine) để nhận
        biết dòng nguồn có phải dòng kính không — ⛔ hardcode tên category.
        """
        codes = {row.get("category") for row in rows if row.get("category")}
        if not codes:
            return set()
        try:
            from alumglass.al_bom_engine.glass_group_resolver import fetch_glass_category_codes
            return fetch_glass_category_codes(codes)
        except Exception:
            return None



def next_version_name(bom_code):
    """Version name kế tiếp cho BOM: v1.0, v2.0, ... (tăng theo version hiện có)."""
    existing = frappe.get_all(
        "AL BOM Version",
        filters={"bom": bom_code},
        fields=["version_name"],
        order_by="creation DESC",
        limit=1,
    )
    if not existing:
        return "v1.0"
    try:
        major = int(str(existing[0]["version_name"]).replace("v", "").split(".")[0])
        return f"v{major + 1}.0"
    except (ValueError, IndexError, AttributeError):
        return "v2.0"


def initial_workflow_state(doctype="AL BOM Version", default="Draft"):
    """Trạng thái ĐẦU của Workflow đang bật cho `doctype` (đọc từ config trong DB).

    Vì sao cần: lõi Frappe CHỈ cho phép insert trực tiếp vào trạng thái đầu —
    `frappe/model/workflow.py::validate_workflow` coi chứng từ MỚI (`_doc_before_save`
    rỗng) là đang ở `workflow.states[0]`, chuyển sang state khác là throw
    WorkflowPermissionError. KHÔNG có cờ `ignore_workflow` trong lõi (grep toàn
    repo frappe: chỉ có `ignore_permissions`, mà nó chỉ bỏ qua PERMISSION).
    Nên lấy state đầu từ `install_workflows.py` (Workflow AL BOM Version: Draft)
    thay vì hardcode — đổi Workflow trong UI là code tự theo.
    """
    workflow_name = frappe.db.get_value(
        "Workflow", {"document_type": doctype, "is_active": 1}, "name"
    )
    if not workflow_name:
        return default
    rows = frappe.get_all(
        "Workflow Document State",
        filters={"parent": workflow_name},
        fields=["state"],
        order_by="idx asc",
        limit=1,
    )
    return rows[0]["state"] if rows else default


def create_bom_version_doc(bom_code, workflow_state=None):
    """Tạo AL BOM Version mới từ BOM hiện tại, ở trạng thái ĐẦU của Workflow.

    `before_insert` của AL BOM Version tự snapshot AL BOM (đầy đủ field + dòng vật tư) +
    Cost Template + Pricing Dimension.

    ⛔ KHÔNG insert thẳng vào "Published" được: insert là chứng từ MỚI nên lõi
    Frappe luôn coi là đang ở trạng thái đầu và chặn mọi bước nhảy
    (`WorkflowPermissionError`) — `flags.ignore_permissions` KHÔNG cứu được vì
    nó không phải cơ chế bỏ-qua-Workflow. Muốn lên Published: tạo version ở
    trạng thái đầu rồi bấm nút chuyển trạng thái trên form (Đệ trình → Duyệt →
    Xuất bản) — lúc đó `on_update` mới set `current_version` trên AL BOM.

    Tham số `workflow_state` chỉ để tường minh trạng thái đầu; truyền state
    khác sẽ throw ngay tại đây với thông báo rõ, thay vì để lõi Frappe ném ra
    lỗi khó hiểu.
    """
    if not bom_code:
        frappe.throw("BOM code là bắt buộc")
    expected_state = initial_workflow_state()
    if workflow_state is None:
        workflow_state = expected_state
    elif workflow_state != expected_state:
        frappe.throw(
            f"Phiên bản BOM chỉ tạo được ở trạng thái '{expected_state}' "
            f"(trạng thái đầu của Workflow) — Frappe chặn mọi chuyển trạng thái "
            f"ngay khi tạo mới, không có cờ nào bỏ qua. Muốn "
            f"'{workflow_state}': tạo version ở '{expected_state}' rồi dùng các "
            f"nút chuyển trạng thái trên form (Đệ trình → Duyệt → Xuất bản)."
        )
    bom = frappe.get_doc("AL BOM", bom_code)
    doc = frappe.new_doc("AL BOM Version")
    doc.bom = bom.name
    doc.version_name = next_version_name(bom.name)
    doc.valid_from = frappe.utils.now()
    doc.workflow_state = workflow_state
    doc.flags.ignore_permissions = True
    doc.insert()
    return doc


@frappe.whitelist()
def create_bom_version(bom_code):
    """Nút "Tạo BOM Version mới" trên AL BOM form — tạo version ở trạng thái đầu
    của Workflow (mặc định "Draft").

    Trả về tên version mới để client refresh + thông báo.
    """
    doc = create_bom_version_doc(bom_code)
    frappe.db.commit()
    return {
        "name": doc.name,
        "version_name": doc.version_name,
        "workflow_state": doc.workflow_state,
    }


@frappe.whitelist()
def get_bom_structure(bom_code):
    """Trả về toàn bộ cấu trúc BOM (AL BOM + danh sách dòng vật tư)."""
    bom = frappe.get_doc("AL BOM", bom_code)
    bom_dict = bom.as_dict()
    return {
        "bom": bom_dict,
        # Giữ khoá `bom_set` để tương thích phía gọi cũ — dữ liệu nay lấy
        # trực tiếp từ AL BOM (AL Bom Set đã gộp vào AL BOM).
        "bom_set": bom_dict,
        "items": [item.as_dict() for item in bom.items],
    }
