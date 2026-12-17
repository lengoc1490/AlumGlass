"""B9/Đ2 — Tạo sản phẩm mới từ một BOM mẫu (AL BOM).

Mục tiêu: nhân viên chọn 1 BOM đã có (thường là BOM chuẩn, vd BOM-CDMQ-2C),
đặt mã + tên mới, và nhận về **BOM mới độc lập** để chỉ sửa vài ô — thay vì
gõ lại 14–24 dòng × nhiều ô.

Nguyên tắc (theo thiết kế §4.3 Đ2):

  · Nhân bản bằng ``frappe.copy_doc`` — copy theo META của DocType, nên field
    thêm sau này tự đi theo. ⛔ map tay từng field: map tay là quên field mới
    ngay lập tức (đúng lớp lỗi D6/F4a của snapshot BOM).
  · Các DocType đều ``autoname = field:<mã>`` ⇒ phải đặt mã MỚI **trước khi
    insert**; mã trùng ⇒ ném lỗi rõ ràng, ⛔ tự thêm số (*-1, *-2) để người
    dùng khỏi nhận mã mình không chọn.
  · Không ghi nguồn gốc ``cloned_from`` / ``cloned_at`` — hai trường này đã
    bỏ khỏi các DocType.

Các bộ được nhân bản (nếu nguồn có trỏ tới):

  · ``AL BOM`` — luôn có (nguồn chính; chứa đầy đủ định nghĩa sản phẩm và
    toàn bộ dòng AL Bom Item).
  · ``AL Accessory Set`` — qua ``AL BOM.default_accessory_set``.
  · ``AL Variable Set`` — qua ``AL BOM.variable_set``.
  · ``AL Cost Template`` — qua ``AL BOM.default_cost_template``; BOM mới trỏ
    sang bộ giá mới.

AL Bom Set đã gộp vào AL BOM — không còn nhân bản/tạo AL Bom Set.
"""
import json

import frappe

# ── Tên DocType (identifier tiếng Anh, đúng tên bảng) ────────────────────
BOM = "AL BOM"
ACCESSORY_SET = "AL Accessory Set"
COST_TEMPLATE = "AL Cost Template"
VARIABLE_SET = "AL Variable Set"
BOM_VERSION = "AL BOM Version"

# Field mã + field tên của từng doctype được nhân bản.
_KIND_META = {
    BOM: ("bom_code", "bom_name"),
    ACCESSORY_SET: ("set_code", "set_name"),
    COST_TEMPLATE: ("template_code", "template_name"),
    VARIABLE_SET: ("set_code", "set_name"),
}

# Nhãn người-đọc cho câu lỗi — ⛔ phơi tên DocType trần ra người dùng.
_KIND_LABEL = {
    BOM: "bộ BOM",
    ACCESSORY_SET: "bộ phụ kiện",
    COST_TEMPLATE: "bộ giá",
    VARIABLE_SET: "bộ biến",
}

# Field hệ thống của dòng con — không đem từ snapshot sang bộ mới.
_SYSTEM_ROW_FIELDS = frozenset({
    "name", "parent", "parentfield", "parenttype", "idx", "docstatus",
    "owner", "creation", "modified", "modified_by",
})

# Tuỳ chọn caller được phép truyền trong `options`.
_OPTION_KEYS = frozenset({"accessory_set", "variable_set", "cost_template"})

#: Nhãn người đọc của các tuỳ chọn — ⛔ phơi khoá kỹ thuật trong cảnh báo.
_OPTION_KEY_LABELS = {
    "accessory_set": "bộ phụ kiện",
    "variable_set": "bộ biến",
    "cost_template": "mẫu tính giá chi phí",
}
_OPTION_LABELS_TEXT = ", ".join(
    _OPTION_KEY_LABELS[key] for key in ("accessory_set", "variable_set",
                                        "cost_template"))


# ══════════════════════════════════════════════════════════════════════
# Tiện ích nhỏ
# ══════════════════════════════════════════════════════════════════════
def _abort(message):
    """Dừng bằng câu tiếng Việt — ⛔ để lỗi kỹ thuật lọt ra người dùng."""
    frappe.throw(message)


def _clean(value):
    """Chuỗi đã bỏ khoảng trắng; None/không phải chuỗi ⇒ ''."""
    if value is None:
        return ""
    if not isinstance(value, str):
        value = str(value)
    return value.strip()


class _Warnings:
    """Danh sách cảnh báo, giữ thứ tự và bỏ trùng."""

    def __init__(self):
        self._items = []

    def add(self, message):
        message = _clean(message)
        if message and message not in self._items:
            self._items.append(message)

    def as_list(self):
        return list(self._items)


def _normalize_options(options):
    """`options` từ client có thể là JSON string ⇒ chuẩn hoá về dict."""
    if not options:
        return {}
    if isinstance(options, str):
        try:
            options = json.loads(options)
        except Exception:
            _abort("Tuỳ chọn nhân bản không đọc được (không phải JSON hợp lệ). "
                   "Bỏ phần tuỳ chọn rồi thử lại.")
    if not isinstance(options, dict):
        _abort("Tuỳ chọn nhân bản phải là một đối tượng (mã bộ mới / bộ phụ "
               "kiện / bộ giá / bộ biến).")
    return dict(options)


def _warn_unknown_options(options, warnings):
    """Tuỳ chọn lạ (gõ nhầm khoá) ⇒ cảnh báo, ⛔ nuốt im lặng."""
    if not isinstance(options, dict):
        return
    unknown = sorted(set(options) - _OPTION_KEYS)
    if unknown:
        warnings.add(
            "Có tuỳ chọn không dùng được nên đã bỏ qua. Chỉ nhận: %s."
            % _OPTION_LABELS_TEXT)


# ══════════════════════════════════════════════════════════════════════
# Lập kế hoạch (dùng chung cho dry-run và tạo thật)
# ══════════════════════════════════════════════════════════════════════
def _plan_row(doctype, source, code, name, rows, extra=None):
    row = {
        "doctype": doctype,
        "source": source,
        "code": code,
        "name": name,
        "rows": int(rows or 0),
    }
    if extra:
        row["extra"] = extra
    return row


def _source_payload(doctype, name, code, display_name, extra=None):
    payload = {
        "doctype": doctype,
        "name": name,
        "set_code": code,
        "set_name": display_name,
        "code": code,
        "display_name": display_name,
    }
    if extra:
        payload.update(extra)
    return payload


def _build_plan(source, new_code, new_name, options, warnings):
    """Danh sách việc cần làm: bộ nào, mã nào, tên nào, bao nhiêu dòng."""
    source_name = getattr(source, "name", None) or _clean(source.get("bom_code"))
    base_name = (_clean(new_name) or _clean(source.get("bom_name"))
                 or new_code)
    plan = [_plan_row(BOM, source_name, new_code, base_name,
                      len(source.get("items") or []))]

    # Bộ biến TRƯỚC bộ phụ kiện: AL Accessory Set có ô Link `variable_set`, nên
    # bộ biến mới phải tồn tại trước khi insert bộ phụ kiện (Frappe kiểm Link).
    variable_source = _clean(source.get("variable_set"))
    variable_code = None
    if variable_source:
        if frappe.db.exists(VARIABLE_SET, variable_source):
            variable_code = (_clean(options.get("variable_set"))
                             or new_code + "-VS")
            plan.append(_plan_row(
                VARIABLE_SET, variable_source, variable_code,
                base_name + " — Bộ biến",
                len(frappe.get_doc(VARIABLE_SET, variable_source)
                    .get("items") or [])))
        else:
            warnings.add(
                "Bộ mẫu đang trỏ tới bộ biến “%s” nhưng bộ này không còn tồn "
                "tại — bộ mới sẽ không có bộ biến. Kiểm tra lại bộ mẫu."
                % variable_source)

    accessory_source = _clean(source.get("default_accessory_set")
                              or source.get("pk_set"))
    if accessory_source:
        if frappe.db.exists(ACCESSORY_SET, accessory_source):
            accessory_code = (_clean(options.get("accessory_set"))
                              or new_code + "-ACC")
            accessory_doc = frappe.get_doc(ACCESSORY_SET, accessory_source)
            # Bộ phụ kiện cũng trỏ tới 1 bộ biến ⇒ phải trỏ sang bộ biến MỚI
            # cùng lúc, nếu không bộ mới vẫn dùng chung biến với bộ mẫu.
            repoint = {}
            accessory_variable = _clean(accessory_doc.get("variable_set"))
            if accessory_variable:
                if accessory_variable == variable_source:
                    repoint["variable_set"] = variable_code
                else:
                    warnings.add(
                        "Bộ phụ kiện mẫu “%s” đang trỏ tới bộ biến “%s” (khác "
                        "bộ biến của bộ mẫu) — bộ phụ kiện mới vẫn giữ liên "
                        "kết đó. Kiểm tra lại nếu cần tách hẳn."
                        % (accessory_source, accessory_variable))
            plan.append(_plan_row(
                ACCESSORY_SET, accessory_source, accessory_code,
                base_name + " — Phụ kiện",
                len(accessory_doc.get("items") or []),
                extra={"repoint": repoint}))
        else:
            warnings.add(
                "Bộ mẫu đang trỏ tới bộ phụ kiện “%s” nhưng bộ này không còn "
                "tồn tại — bộ mới sẽ không có bộ phụ kiện. Kiểm tra lại bộ mẫu."
                % accessory_source)

    cost_source = _clean(source.get("default_cost_template"))
    cost_code = None
    if cost_source:
        if frappe.db.exists(COST_TEMPLATE, cost_source):
            override = options.get("cost_template")
            if isinstance(override, (list, tuple)):
                override = next((x for x in override if _clean(x)), "")
            cost_code = _clean(override) or new_code + "-CT"
            plan.append(_plan_row(
                COST_TEMPLATE, cost_source, cost_code,
                base_name + " — Bộ giá",
                len(frappe.get_doc(COST_TEMPLATE, cost_source)
                    .get("items") or [])))
        else:
            warnings.add(
                "Bộ mẫu có trỏ tới bộ giá “%s” nhưng bộ giá này không còn — "
                "bỏ qua, bộ mới sẽ chưa có mẫu tính giá." % cost_source)
    else:
        warnings.add(
            "Bộ mẫu chưa gắn mẫu tính giá nên bộ mới cũng chưa có — nhớ chọn "
            "mẫu tính giá cho sản phẩm mới trước khi tính giá.")

    item_code = _clean(source.get("representative_item"))
    if item_code:
        warnings.add(
            "Bộ mới đang giữ nguyên Mã sản phẩm “%s” của bộ mẫu. Nếu đây là "
            "sản phẩm khác, mở bộ mới và chọn Mã sản phẩm mới — hai bộ cùng "
            "một sản phẩm sẽ gây nhầm khi tính giá." % item_code)
    return plan


def _assert_codes_free(plan):
    """Mã trùng ⇒ dừng trước khi tạo BẤT KỲ bộ nào (⛔ tạo nửa vời)."""
    used = {}
    for item in plan:
        doctype, code = item["doctype"], item["code"]
        if not code:
            _abort("Có bộ chưa có mã mới. Nhập mã cho tất cả các bộ rồi thử lại.")
        if (doctype, code) in used:
            _abort("Mã %s “%s” vừa dùng cho hai bộ trong cùng lần tạo — chọn "
                   "mã khác cho mỗi bộ." % (_KIND_LABEL[doctype], code))
        used[(doctype, code)] = True
        if frappe.db.exists(doctype, code):
            _abort("Mã %s “%s” đã có. Chọn mã khác."
                   % (_KIND_LABEL[doctype], code))


def _dry_run_result(plan, source_payload, warnings):
    """Kế hoạch — ⛔ insert gì. `name` dự phòng = mã mới (autoname theo mã)."""
    created = [{
        "doctype": item["doctype"],
        "name": item["code"],
        "code": item["code"],
        "rows": item["rows"],
    } for item in plan]
    return {
        "ok": True,
        "dry_run": True,
        "created": created,
        "source": source_payload,
        "warnings": warnings.as_list(),
    }


# ══════════════════════════════════════════════════════════════════════
# Thực thi
# ══════════════════════════════════════════════════════════════════════
def _created_row(doc, plan_row):
    return {
        "doctype": doc.doctype,
        "name": doc.name,
        "code": plan_row["code"],
        "rows": len(doc.get("items") or []),
    }


def _clone_document(doctype, source_name, code, new_name, warnings,
                    extra=None):
    """Nhân bản 1 chứng từ (copy_doc theo meta) rồi đặt mã mới trước insert."""
    source = frappe.get_doc(doctype, source_name)
    return _insert_clone(source, code, new_name, warnings, extra)


def _insert_clone(source, code, new_name, warnings, extra=None):
    code_field, name_field = _KIND_META[source.doctype]
    doc = frappe.copy_doc(source)
    doc.name = None
    doc.set(code_field, code)
    if name_field:
        doc.set(name_field, new_name)
    for fieldname, value in (extra or {}).items():
        doc.set(fieldname, value)
    doc.insert()
    return doc


def _repoint_links(bom_doc, plan):
    """BOM mới phải trỏ sang bộ con MỚI, ⛔ dùng chung bộ của bộ mẫu.

    Bộ con không được nhân bản (nguồn trỏ tới bộ đã bị xoá) ⇒ **xoá liên kết**
    chứ ⛔ giữ Link trỏ tới bản ghi không tồn tại: giữ lại là insert hỏng, còn
    bỏ trống thì bộ vẫn dùng được và người dùng chọn lại sau.
    """
    planned = {item["doctype"]: item["code"] for item in plan}
    bom_doc.set("default_accessory_set", planned.get(ACCESSORY_SET))
    bom_doc.set("variable_set", planned.get(VARIABLE_SET))
    bom_doc.set("default_cost_template", planned.get(COST_TEMPLATE))


def _execute_plan(plan, source_bom_code, warnings):
    bom_plan = plan[0]
    created = []
    try:
        for item in plan[1:]:
            doc = _clone_document(
                item["doctype"], item["source"], item["code"], item["name"],
                warnings,
                extra=(item.get("extra") or {}).get("repoint"))
            created.append(_created_row(doc, item))

        # BOM tạo SAU CÙNG: các Link `default_accessory_set` / `variable_set`
        # chỉ hợp lệ khi bộ con đã tồn tại.
        source = frappe.get_doc(BOM, source_bom_code)
        bom_doc = frappe.copy_doc(source)
        bom_doc.name = None
        bom_doc.set("bom_code", bom_plan["code"])
        bom_doc.set("bom_name", bom_plan["name"])
        _repoint_links(bom_doc, plan)
        bom_doc.insert()
        created.insert(0, _created_row(bom_doc, bom_plan))
    except Exception:
        if not created:
            raise
        done = ", ".join("%s “%s”" % (_KIND_LABEL[row["doctype"]], row["code"])
                         for row in created)
        # Chi tiết kỹ thuật (có thể là "Duplicate entry ...") chỉ vào log.
        frappe.log_error(
            frappe.get_traceback(),
            "AlumGlass B9: tạo bộ BOM thất bại sau khi đã tạo bộ con")
        frappe.throw(
            "Không tạo xong bộ mới. Đã tạo trước đó: %s. Xoá các bộ này rồi "
            "thử lại (chi tiết đã ghi vào nhật ký lỗi)." % done)

    source_payload = _source_payload(
        BOM, source_bom_code,
        _clean(source.get("bom_code")) or source_bom_code,
        _clean(source.get("bom_name")))
    return {
        "ok": True,
        "dry_run": False,
        "created": created,
        "source": source_payload,
        "warnings": warnings.as_list(),
    }


# ══════════════════════════════════════════════════════════════════════
# API nội bộ (dùng bởi alumglass/api/product_clone.py)
# ══════════════════════════════════════════════════════════════════════
def clone_product(source_bom_code, new_code, new_name=None, options=None,
                  dry_run=False):
    """Nhân bản 1 BOM mẫu thành BOM mới độc lập (AL BOM + bộ con nếu có).

    Tham số:
      · ``source_bom_code`` — mã `AL BOM` nguồn.
      · ``new_code`` — mã BOM mới (autoname). Trùng ⇒ ném lỗi, ⛔ tự thêm số.
      · ``new_name`` — tên BOM mới; rỗng ⇒ giữ tên BOM nguồn.
      · ``options`` — dict (hoặc JSON string) cho phép đổi mã từng bộ con:
        ``accessory_set``, ``variable_set``, ``cost_template``.
      · ``dry_run`` — True ⇒ chỉ trả kế hoạch, ⛔ insert gì.

    Trả dict: ``{ok, dry_run, created: [{doctype, name, code, rows}],
    source: {...}, warnings: [...]}``.
    """
    source_bom_code = _clean(source_bom_code)
    new_code = _clean(new_code)
    if not source_bom_code:
        _abort("Chưa chọn bộ mẫu cần nhân bản.")
    if not new_code:
        _abort("Chưa nhập mã cho bộ mới. Đây là mã bộ BOM và không được trùng "
               "với bộ đang có.")
    if not frappe.db.exists(BOM, source_bom_code):
        _abort("Không tìm thấy bộ mẫu “%s”." % source_bom_code)

    raw_options = options
    options = _normalize_options(options)
    warnings = _Warnings()
    _warn_unknown_options(raw_options, warnings)
    source = frappe.get_doc(BOM, source_bom_code)
    plan = _build_plan(source, new_code, new_name, options, warnings)
    _assert_codes_free(plan)

    if dry_run:
        return _dry_run_result(
            plan,
            _source_payload(BOM, source_bom_code,
                            _clean(source.get("bom_code")) or source_bom_code,
                            _clean(source.get("bom_name"))),
            warnings)
    return _execute_plan(plan, source_bom_code, warnings)


# ══════════════════════════════════════════════════════════════════════
# Nhân bản từ snapshot của AL BOM Version
# ══════════════════════════════════════════════════════════════════════
def _filter_row_for_meta(doctype, row):
    """Bỏ field hệ thống + field không còn trên DocType; trả (row, số bỏ)."""
    data = {key: value for key, value in dict(row).items()
            if key not in _SYSTEM_ROW_FIELDS}
    try:
        meta = frappe.get_meta(doctype)
        allowed = {field.get("fieldname")
                   for field in (meta.get("fields") or [])}
    except Exception:
        allowed = set()
    if not allowed:
        return data, 0
    filtered = {key: value for key, value in data.items() if key in allowed}
    return filtered, len(data) - len(filtered)


def _read_snapshot(version, version_name):
    """Đọc + kiểm `bom_set_snapshot`. Snapshot hỏng ⇒ NÉM LỖI, ⛔ dùng bộ sống."""
    raw = version.get("bom_set_snapshot")
    if raw is None or raw == "" or raw == {} or raw == []:
        _abort(
            "Phiên bản “%s” chưa có dữ liệu bộ BOM nên không thể nhân bản — "
            "tạo phiên bản mới cho BOM rồi thử lại." % version_name)
    if isinstance(raw, (dict, list)):
        snapshot = raw
    else:
        try:
            snapshot = json.loads(raw)
        except Exception:
            _abort(
                "Dữ liệu bộ BOM trong phiên bản “%s” không đọc được. Không "
                "tạo gì — nhờ quản trị kiểm tra lại phiên bản này."
                % version_name)
    if not isinstance(snapshot, dict):
        _abort(
            "Dữ liệu bộ BOM trong phiên bản “%s” sai định dạng. Không tạo gì."
            % version_name)
    rows = snapshot.get("items") or []
    if not rows:
        _abort(
            "Phiên bản “%s” có dữ liệu bộ BOM nhưng không có dòng BOM nào — "
            "không tạo được sản phẩm từ mẫu." % version_name)
    return snapshot


def clone_from_version(version_name, new_code, new_name=None, options=None,
                       dry_run=False):
    """Tạo `AL BOM` mới từ snapshot của 1 `AL BOM Version`.

    Nguồn dòng là ``bom_set_snapshot`` (dữ liệu đã chốt lúc tạo version), ⛔
    đọc bộ đang sống: bộ sống có thể đã bị sửa sau khi version được chốt, và
    người dùng chọn version chính là để tái lập đúng số liệu lịch sử đó.

    Snapshot trống / hỏng ⇒ ném lỗi tiếng Việt rõ ràng, ⛔ rơi im lặng sang
    bộ đang sống.

    Kết quả cùng cấu trúc với `clone_product`.
    """
    version_name = _clean(version_name)
    new_code = _clean(new_code)
    if not version_name:
        _abort("Chưa chọn phiên bản BOM để tạo sản phẩm.")
    if not new_code:
        _abort("Chưa nhập mã cho bộ mới. Đây là mã bộ BOM và không được trùng "
               "với bộ đang có.")
    _normalize_options(options)
    if not frappe.db.exists(BOM_VERSION, version_name):
        _abort("Không tìm thấy phiên bản BOM “%s”." % version_name)

    version = frappe.get_doc(BOM_VERSION, version_name)
    snapshot = _read_snapshot(version, version_name)
    warnings = _Warnings()

    base_name = (_clean(new_name) or _clean(snapshot.get("bom_name"))
                 or _clean(snapshot.get("set_name")) or new_code)
    rows = snapshot.get("items") or []
    plan = [_plan_row(BOM, version_name, new_code, base_name, len(rows))]
    _assert_codes_free(plan)

    source_payload = _source_payload(
        BOM_VERSION, version_name,
        _clean(snapshot.get("bom_code")) or _clean(snapshot.get("set_code")),
        _clean(snapshot.get("bom_name")) or _clean(snapshot.get("set_name")),
        {"snapshot_rows": len(rows)})

    snap_fields = ("brand", "profile_system", "variable_set",
                   "default_accessory_set", "variable_profile",
                   "default_cost_template")
    missing_config = not any(snapshot.get(k) for k in snap_fields)
    if missing_config:
        warnings.add(
            "Bản snapshot cũ chưa lưu thông tin cấu hình BOM (hãng nhôm, hệ "
            "nhôm, bộ biến, bộ phụ kiện, hồ sơ biến, mẫu tính giá) — bộ mới "
            "để trống các ô này. Mở bộ mới để chọn lại nếu sản phẩm cần.")

    rep_item = (snapshot.get("representative_item")
                or snapshot.get("item_code"))
    if not rep_item:
        warnings.add(
            "Bản snapshot không lưu Mã sản phẩm — bộ mới để trống ô này. "
            "Mở bộ mới để chọn sản phẩm tương ứng.")

    if dry_run:
        return _dry_run_result(plan, source_payload, warnings)

    doc = frappe.new_doc(BOM)
    doc.set("bom_code", new_code)
    doc.set("bom_name", base_name)
    for fieldname in ("product_type", "brand", "profile_system",
                      "variable_set", "default_accessory_set",
                      "variable_profile", "default_cost_template"):
        value = snapshot.get(fieldname)
        if value:
            doc.set(fieldname, value)
    if rep_item:
        doc.set("representative_item", rep_item)
    if snapshot.get("is_active") is not None:
        doc.set("is_active", snapshot.get("is_active"))

    dropped = 0
    for row in rows:
        filtered, dropped_here = _filter_row_for_meta("AL Bom Item", row)
        dropped += dropped_here
        # Tạo Document con tường minh rồi append — ⛔ đưa dict thô vào bảng con
        # (dict thô chỉ đúng khi Frappe tự ép; làm rõ ở đây cho chắc).
        row_data = {"doctype": "AL Bom Item"}
        row_data.update(filtered)
        doc.append("items", frappe.get_doc(row_data))
    if dropped:
        warnings.add(
            "Bỏ qua %d ô trong snapshot không còn tồn tại trên bộ BOM hiện "
            "tại (field đã bị gỡ khỏi hệ thống)." % dropped)

    try:
        doc.insert()
    except Exception:
        # Chi tiết kỹ thuật vào log; người dùng chỉ thấy câu hành động được.
        frappe.log_error(
            frappe.get_traceback(),
            "AlumGlass B9: tạo từ phiên bản %s thất bại" % version_name)
        _abort("Không tạo được bộ mới từ phiên bản “%s”. Thử lại; nếu vẫn "
               "lỗi, báo quản trị (chi tiết đã ghi vào nhật ký lỗi)."
               % version_name)

    return {
        "ok": True,
        "dry_run": False,
        "created": [_created_row(doc, plan[0])],
        "source": source_payload,
        "warnings": warnings.as_list(),
    }
