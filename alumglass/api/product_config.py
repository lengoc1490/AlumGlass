"""Đọc tổng hợp cấu hình một sản phẩm (B8/Đ1) — CHỈ ĐỌC.

Một sản phẩm (`AL BOM`) chứa trực tiếp cấu trúc BOM (dòng AL Bom Item) và
tham chiếu tới các khối cấu hình: bộ phụ kiện, bộ biến, mẫu tính giá, hồ sơ
biến và các quy tắc (AL Rule) đang dùng. Trang "Cấu hình sản phẩm" gom chúng
về một màn. Module này là API duy nhất sau trang đó.

Nguyên tắc (theo §4.3 Đ1 của `docs/design/gop-noi-cau-hinh-bien-va-tinh-toan.md`):

  · CHỈ ĐỌC — ⛔ không ghi, ⛔ không tạo DocType mới, ⛔ không chép dữ liệu.
  · **Dữ liệu động**: danh sách khối cấu hình, mã DocType đích, nhãn, trường
    hiển thị, kiểu dữ liệu, tên bản ghi dễ đọc, dòng vật tư và biến của BOM
    đều đọc từ metadata của `AL BOM`/DocType đích và từ bản ghi thật — ⛔ không
    viết cứng danh sách hay nhãn trong mã/JS (yêu cầu Owner 2026-12-19).
  · **Cô lập lỗi TỪNG khối**: một khối hỏng không được làm hỏng cả trang; nó
    phải hiện câu lỗi tiếng Việt thay vì im lặng biến mất (im lặng = trang
    "nói dối" là sản phẩm không có cấu hình).
  · ⛔ Không trả traceback/mã lỗi kỹ thuật ra người dùng — log ở server.
  · Ưu tiên tên người đọc được (trường tiêu đề của DocType đích); mã chỉ đi
    kèm làm phụ. Thiếu tên thì mới dùng mã.

Mỗi khối trả về:
    {key, title, doctype, ok, state, error, fix_link, name, code, label, link,
     detail, children}

  · `link` là route Desk `/app/<doctype-slug>/<name>` để nút "Mở" nhảy đúng
    form; khối không có bản ghi (hoặc lỗi) thì `link` rỗng.
  · `children` chỉ dùng cho khối nhiều bản ghi (Quy tắc đang dùng).
  · Khối sản phẩm trả thêm `fields` (các trường của BOM, kèm tên bản ghi cho
    trường Link) và `tables` (bảng con như Dòng vật tư, kèm nhãn cột từ meta).
  · Khối bộ biến trả thêm `variables` (biến của BOM, đọc từ AL Variable Set
    + AL Variable Library + giá trị ghi đè theo hệ nhôm nếu có).
"""

from urllib.parse import quote

import frappe
from frappe import _

PRODUCT_DOCTYPE = "AL BOM"

# Các kiểu field chỉ dùng để dàn trang / bảng con, ⛔ hiển thị như một trường.
_LAYOUT_TYPES = ("Section Break", "Column Break", "Tab Break", "HTML", "Button", "Table")
_MISSING = object()

# Nhãn tiếng Việt cho giá trị Select hay gặp trên trang cấu hình. Chỉ đổi
# CHỮ HIỂN THỊ; giá trị gốc vẫn giữ nguyên trong `value`.
_SELECT_LABELS = {
	"fixed": "Cố định",
	"rule": "Theo quy tắc",
	"float": "Số thực",
	"int": "Số nguyên",
	"data": "Dữ liệu",
	"select": "Danh sách chọn",
	"link": "Liên kết",
	"check": "Đúng/Sai",
	"currency": "Tiền tệ",
	"percent": "Phần trăm",
}


class _BlockFailure(Exception):
	"""Một khối không đọc được.

	`message` là câu tiếng Việt đã sẵn sàng hiển thị cho người dùng —
	⛔ không chứa traceback, tên class exception hay đường dẫn tệp.
	"""

	def __init__(self, message):
		super().__init__(message)
		self.message = message


# ══════════════════════════════════════════════════════════════════════
# Tiện ích đọc metadata
# ══════════════════════════════════════════════════════════════════════
def _text(value):
	"""Ép về chuỗi đã cắt khoảng trắng; None/0/False → ""."""
	if value is None:
		return ""
	return str(value).strip()


def _fget(obj, key, default=None):
	"""Đọc thuộc tính/khoá từ dict hoặc object (DocField/Meta/Document)."""
	if obj is None:
		return default
	if isinstance(obj, dict):
		value = obj.get(key, _MISSING)
	else:
		value = getattr(obj, key, _MISSING)
	if value is _MISSING or value is None:
		return default
	return value


def _meta(doctype):
	"""Metadata DocType; lỗi/không có ⇒ None (không làm hỏng cả trang)."""
	if not doctype:
		return None
	try:
		return frappe.get_meta(doctype)
	except Exception:
		return None


def _meta_fields(meta):
	if not meta:
		return []
	return list(_fget(meta, "fields", []) or [])


def _field_name(field):
	return _text(_fget(field, "fieldname", ""))


def _field_label(field):
	return _text(_fget(field, "label", "")) or _field_name(field)


def _field_type(field):
	return _text(_fget(field, "fieldtype", ""))


def _field_options(field):
	return _text(_fget(field, "options", ""))


def _field_hidden(field):
	return bool(_fget(field, "hidden", 0))


def _find_field(meta, fieldname):
	if not fieldname:
		return None
	for field in _meta_fields(meta):
		if _field_name(field) == fieldname:
			return field
	return None


def _find_table_fields(meta):
	return [
		field
		for field in _meta_fields(meta)
		if _field_type(field) == "Table" and not _field_hidden(field)
	]


def _find_link_fields(meta, target_doctype):
	return [
		field
		for field in _meta_fields(meta)
		if _field_type(field) == "Link" and _field_options(field) == target_doctype
	]


def _title_field(meta):
	"""Field hiển thị tên người-đọc của DocType (ưu tiên `title_field`)."""
	if not meta:
		return ""
	tf = _text(_fget(meta, "title_field", ""))
	if tf and _find_field(meta, tf):
		return tf
	label_candidate = ""
	name_candidate = ""
	text_candidate = ""
	for field in _meta_fields(meta):
		if _field_type(field) not in ("Data", "Small Text", "Link"):
			continue
		if _field_hidden(field):
			continue
		fn = _field_name(field)
		if not fn:
			continue
		label = _field_label(field).lower()
		if fn in ("title", "label") or fn.endswith("_label") or fn.endswith("_title"):
			label_candidate = label_candidate or fn
		elif fn.endswith("_name"):
			name_candidate = name_candidate or fn
		elif label.startswith("tên ") or label.startswith("nhãn"):
			text_candidate = text_candidate or fn
	return label_candidate or name_candidate or text_candidate


def _code_field(meta):
	"""Field mã hiển thị (theo `autoname`, hoặc field `*_code`)."""
	if not meta:
		return ""
	autoname = _text(_fget(meta, "autoname", ""))
	if autoname.startswith("field:"):
		fn = autoname.split(":", 1)[1].strip()
		if _find_field(meta, fn):
			return fn
	for field in _meta_fields(meta):
		if _field_type(field) not in ("Data", "Small Text"):
			continue
		if _field_hidden(field):
			continue
		fn = _field_name(field)
		if fn.endswith("_code"):
			return fn
	return ""


def _doc_field(doc, meta, names, label_hints=()):
	"""Đọc giá trị field theo tên ưu tiên, rồi theo nhãn nếu field đổi tên."""
	for name in names:
		if _find_field(meta, name):
			return _fget(doc, name, "")
	if label_hints:
		for field in _meta_fields(meta):
			label = _field_label(field).lower()
			if any(hint in label for hint in label_hints):
				return _fget(doc, _field_name(field), "")
	for name in names:
		value = _fget(doc, name, _MISSING)
		if value is not _MISSING:
			return value
	return ""


# ══════════════════════════════════════════════════════════════════════
# Route Desk (khớp `frappe.utils.get_url_to_form`)
# ══════════════════════════════════════════════════════════════════════
def _slug(doctype):
	"""Slug route Desk: 'AL Variable Profile' → 'al-variable-profile'."""
	return _text(doctype).lower().replace(" ", "-")


def _route(doctype, name):
	"""Route Desk để mở đúng form. Trả "" khi thiếu doctype hoặc tên."""
	if not doctype or not name:
		return ""
	getter = getattr(getattr(frappe, "utils", None), "get_absolute_url", None)
	if callable(getter):
		try:
			url = getter(doctype, _text(name))
			if url:
				return _text(url)
		except Exception:
			pass
	# Bản dự phòng khớp `frappe.utils.data.quoted` + `frappe.desk.utils.slug`.
	safe = "~@#$&()*!+=:;,.?/'"
	return "/app/{0}/{1}".format(_slug(doctype), quote(_text(name), safe=safe))


# ══════════════════════════════════════════════════════════════════════
# Đọc bản ghi & tên người-đọc-được
# ══════════════════════════════════════════════════════════════════════
def _read_doc(doctype, name, noun, name_hint=None):
	"""Đọc 1 bản ghi; mọi lỗi được đổi thành `_BlockFailure` câu tiếng Việt."""
	if not frappe.db.exists(doctype, name):
		if name_hint:
			raise _BlockFailure(
				_("Không đọc được {0} {1} — có thể đã bị xoá.").format(noun, name_hint)
			)
		raise _BlockFailure(_("Không đọc được {0} — có thể đã bị xoá.").format(noun))

	if not frappe.has_permission(doctype, "read", doc=name):
		raise _BlockFailure(
			_("Bạn không có quyền xem {0}. Liên hệ quản trị viên để được cấp quyền.").format(noun)
		)

	try:
		return frappe.get_doc(doctype, name)
	except Exception:
		# Log đầy đủ ở server; người dùng chỉ thấy câu hành động được.
		frappe.log_error(frappe.get_traceback(), "product_config: đọc {0} {1}".format(doctype, name))
		raise _BlockFailure(
			_("Không đọc được {0} — vui lòng thử tải lại. Nếu vẫn lỗi, báo quản trị viên.").format(noun)
		)


def _read_error(noun):
	return _("Không đọc được {0} — vui lòng thử tải lại. Nếu vẫn lỗi, báo quản trị viên.").format(noun)


def _try_read_doc(state, doctype, name, noun, name_hint=None):
	"""Đọc an toàn có cache — trả (doc | None, câu lỗi | "")."""
	cache = state.setdefault("_try_docs", {})
	key = (doctype, name)
	if key in cache:
		return cache[key]
	if not doctype or not name:
		result = (None, _("Chưa chọn {0}.").format(noun))
		cache[key] = result
		return result
	try:
		doc = _read_doc(doctype, name, noun, name_hint=name_hint)
		result = (doc, "")
	except _BlockFailure as exc:
		result = (None, exc.message)
	except Exception:
		frappe.log_error(
			frappe.get_traceback(),
			"product_config: đọc {0} {1}".format(doctype, name),
		)
		result = (None, _read_error(noun))
	cache[key] = result
	return result


def _display_title(state, doctype, name):
	"""Tên người-đọc-được của bản ghi Link; lỗi/không quyền ⇒ mã gốc."""
	name = _text(name)
	doctype = _text(doctype)
	if not doctype or not name:
		return ""
	cache = state.setdefault("_title_cache", {})
	key = (doctype, name)
	if key in cache:
		return cache[key]
	title = name
	try:
		if frappe.has_permission(doctype, "read", doc=name):
			meta = _meta(doctype)
			tf = _title_field(meta)
			value = ""
			if tf:
				value = _read_link_title_value(doctype, name, tf)
			if _text(value):
				title = _text(value)
	except Exception:
		title = name
	cache[key] = title
	return title


def _read_link_title_value(doctype, name, fieldname):
	"""Đọc 1 ô tiêu đề nhẹ (ảnh hưởng N+1: có cache trong `_display_title`)."""
	db = getattr(frappe, "db", None)
	getter = getattr(db, "get_value", None)
	if callable(getter):
		try:
			value = getter(doctype, name, fieldname)
			if isinstance(value, dict):
				value = value.get(fieldname)
			if _text(value):
				return value
		except Exception:
			pass
	try:
		doc = frappe.get_doc(doctype, name)
		return _fget(doc, fieldname, "")
	except Exception:
		return ""


def _tooltip(display, code):
	"""Chữ hiện khi rê chuột: tên trước, mã kèm sau nếu khác."""
	display = _text(display)
	code = _text(code)
	if display and code and display != code:
		return "{0} · {1}".format(display, code)
	return display or code


# ══════════════════════════════════════════════════════════════════════
# Khối từ metadata AL BOM
# ══════════════════════════════════════════════════════════════════════
def _config_target_doctype(field):
	"""DocType đích của 1 field Link thuộc nhóm cấu hình sản phẩm.

	Nhận diện theo metadata: Link, không ẩn, trỏ tới DocType có bảng con và
	cờ `is_active` (bộ phụ kiện / bộ biến / mẫu tính giá / hồ sơ biến…).
	Thêm/bớt một field cấu hình trong AL BOM ⇒ trang tự có/không có khối đó.
	"""
	if _field_type(field) != "Link" or _field_hidden(field):
		return ""
	target = _field_options(field)
	if not target or target == PRODUCT_DOCTYPE:
		return ""
	target_meta = _meta(target)
	if not target_meta:
		return ""
	if not _find_table_fields(target_meta):
		return ""
	if not _find_field(target_meta, "is_active"):
		return ""
	return target


def _field_key(fieldname):
	"""Khoá khối ổn định: bỏ tiền tố `default_` (default_accessory_set → accessory_set)."""
	name = _text(fieldname)
	if name.startswith("default_"):
		name = name[len("default_") :]
	return name


def _discover_config_fields():
	"""Tìm các field cấu hình trong section 'Cấu hình BOM' của metadata AL BOM.

	Section được chọn là section chứa nhiều Link cấu hình nhất (đọc từ chính
	bố cục form AL BOM — ⛔ không viết cứng tên section/field/DocType).
	"""
	bom_meta = _meta(PRODUCT_DOCTYPE)
	if not bom_meta:
		return []
	sections = []
	current = []
	for field in _meta_fields(bom_meta):
		if _field_type(field) == "Section Break":
			current = []
			sections.append(current)
		else:
			current.append(field)
	if not sections:
		sections = [list(_meta_fields(bom_meta))]

	best_fields = []
	best_score = (-1, -1)
	for idx, fields in enumerate(sections):
		candidates = [f for f in fields if _config_target_doctype(f)]
		score = (len(candidates), -idx)
		if score > best_score:
			best_score = score
			best_fields = candidates
	return best_fields


def _discover_rule_fields():
	"""Tìm field Link tới quy tắc trong các bảng con của AL BOM (theo metadata)."""
	bom_meta = _meta(PRODUCT_DOCTYPE)
	if not bom_meta:
		return []
	found = []
	for table_field in _find_table_fields(bom_meta):
		child_meta = _meta(_field_options(table_field))
		for child_field in _meta_fields(child_meta):
			if _field_type(child_field) != "Link":
				continue
			fn = _field_name(child_field).lower()
			label = _field_label(child_field).lower()
			if "rule" not in fn and "quy tắc" not in label:
				continue
			target = _field_options(child_field)
			if target and _meta(target):
				found.append((table_field, child_field))
	return found


def _config_def(field):
	doctype = _field_options(field)
	# Nhãn trống thì hiện từ chung tiếng Việt, ⛔ phơi tên DocType/fieldname.
	title = _text(_fget(field, "label", ""))
	fieldname = _field_name(field)
	noun = title.lower() or _("cấu hình")
	missing = _("Sản phẩm chưa gắn {0}.").format(noun)
	description = _text(_fget(field, "description", ""))
	if description:
		missing = "{0} {1}".format(missing, description)
	return {
		"key": _field_key(fieldname),
		"title": title or _("Cấu hình"),
		"doctype": doctype,
		"noun": noun,
		"source_field": fieldname,
		"missing": missing,
		"kind": "config_link",
	}


def _product_def():
	return {
		"key": "product",
		"title": _("Sản phẩm"),
		"doctype": PRODUCT_DOCTYPE,
		"noun": _("sản phẩm"),
		"kind": "product",
	}


def _blank_block(defn):
	return {
		"key": defn["key"],
		"title": defn["title"],
		"doctype": defn["doctype"],
		"ok": False,
		"state": "error",
		"error": "",
		"fix_link": "",
		"name": "",
		"code": "",
		"label": "",
		"link": "",
		"hover_title": "",
		"detail": "",
		"children": [],
	}


# ── Ô/trường hiển thị động ────────────────────────────────────────────
def _select_display_label(value):
	"""Chữ hiển thị tiếng Việt cho một giá trị Select; value gốc giữ riêng."""
	text = _text(value)
	if not text:
		return ""
	translated = _text(_(text))
	if translated and translated != text:
		return translated
	label = _SELECT_LABELS.get(text.casefold())
	return _(label) if label else text


def _field_view(state, field, raw_value):
	"""Dựng 1 trường hiển thị: nhãn từ meta, giá trị Link kèm tên & route."""
	ft = _field_type(field)
	fn = _field_name(field)
	# Nhãn trống để giao diện tự hiện "Trường chưa đặt tên", ⛔ phơi fieldname.
	label = _text(_fget(field, "label", ""))
	value = "" if raw_value is None else raw_value
	view = {
		"fieldname": fn,
		"label": label,
		"fieldtype": ft,
		"value": value,
		"display": "",
		"code": "",
		"link": "",
		"link_doctype": "",
		"hover_title": "",
	}
	if ft == "Check":
		truthy = value in (1, "1", True, "True", "true")
		view["display"] = _("Có") if truthy else _("Không")
		return view
	if ft == "Select":
		view["display"] = _select_display_label(value)
		return view
	text = _text(value)
	if ft == "Link":
		target = _field_options(field)
		view["link_doctype"] = target
		if text:
			display = _display_title(state, target, text) or text
			view["display"] = display
			view["code"] = text if text != display else ""
			view["link"] = _route(target, text)
			view["hover_title"] = _tooltip(display, text)
		return view
	view["display"] = text
	return view


def _visible_data_fields(meta):
	return [
		field
		for field in _meta_fields(meta)
		if _field_type(field) not in _LAYOUT_TYPES and not _field_hidden(field)
	]


def _product_fields(state, bom):
	meta = _meta(PRODUCT_DOCTYPE)
	fields = []
	for field in _visible_data_fields(meta):
		fn = _field_name(field)
		if not fn:
			continue
		fields.append(_field_view(state, field, _fget(bom, fn, "")))
	return fields


def _build_tables(state, doc, meta):
	tables = []
	for table_field in _find_table_fields(meta):
		table_name = _field_name(table_field)
		child_doctype = _field_options(table_field)
		child_meta = _meta(child_doctype)
		row_fields_meta = _visible_data_fields(child_meta)
		columns = [
			{
				"fieldname": _field_name(cf),
				"label": _text(_fget(cf, "label", "")),
			}
			for cf in row_fields_meta
			if _field_name(cf)
		]
		rows = []
		for idx, row in enumerate(_fget(doc, table_name, []) or [], 1):
			row_fields = []
			for cf in row_fields_meta:
				fn = _field_name(cf)
				if not fn:
					continue
				row_fields.append(_field_view(state, cf, _fget(row, fn, "")))
			rows.append({"idx": idx, "fields": row_fields})
		tables.append(
			{
				"fieldname": table_name,
				"label": _field_label(table_field),
				"doctype": child_doctype,
				"columns": columns,
				"rows": rows,
			}
		)
	return tables


def _detail_noun(label):
	"""Nhãn bảng con → danh từ đếm được: 'Danh sách biến' → 'biến'."""
	low = _text(label).lower()
	for prefix in ("danh sách ",):
		if low.startswith(prefix):
			low = low[len(prefix) :]
	return low


def _count_detail(doc, meta):
	tables = _find_table_fields(meta)
	if not tables:
		return ""
	table_field = tables[0]
	rows = _fget(doc, _field_name(table_field), []) or []
	label = _detail_noun(_field_label(table_field))
	if label:
		return _("{0} {1}").format(len(rows), label)
	return _("{0} dòng").format(len(rows))


def _is_inactive(doc, meta):
	if not _find_field(meta, "is_active"):
		return False
	return _fget(doc, "is_active", 1) in (0, "0", False)


def _product_detail(doc, meta):
	tables = _find_table_fields(meta)
	if tables:
		table_field = tables[0]
		rows = _fget(doc, _field_name(table_field), []) or []
		label = _detail_noun(_field_label(table_field))
		if rows:
			text = _("{0} {1}").format(len(rows), label) if label else _("{0} dòng").format(len(rows))
		elif label:
			text = _("Chưa có {0}.").format(label)
		else:
			text = _("Chưa có dòng vật tư.")
	else:
		text = _("Chưa có dòng vật tư.")
	if _is_inactive(doc, meta):
		text = "{0} · {1}".format(text, _("Sản phẩm đã ngừng dùng — báo giá mới nên cân nhắc."))
	return text


# ── Điền khối từ bản ghi đã đọc được ─────────────────────────────────
def _fill_base(block, defn, doc, state):
	meta = _meta(defn["doctype"])
	name = _text(_fget(doc, "name", "")) or _text(block.get("name"))
	block["name"] = name

	code_field = _code_field(meta)
	code = _text(_fget(doc, code_field, "")) if code_field else ""
	if not code:
		code = name

	title_field = _title_field(meta)
	label = _text(_fget(doc, title_field, "")) if title_field else ""

	block["code"] = code
	block["label"] = label or code
	block["hover_title"] = _tooltip(label or code, code)
	block["link"] = _route(defn["doctype"], name)
	block["detail"] = _count_detail(doc, meta)
	block["ok"] = True
	block["state"] = "ok"


# ── Biến của BOM: AL Variable Set → AL Variable Library (động) ─────────
def _variable_library_link(doc_meta):
	"""Tìm (library_doctype, table_field, link_field) trong metadata bộ biến.

	Nhận diện theo metadata: bảng con có field Link tới DocType tên chứa
	`variable` trong fieldname (AL Variable Set Item.variable → AL Variable
	Library). ⛔ Không viết cứng tên bảng/tên biến.
	"""
	for table_field in _find_table_fields(doc_meta):
		child_meta = _meta(_field_options(table_field))
		for child_field in _meta_fields(child_meta):
			if _field_type(child_field) != "Link":
				continue
			if "variable" not in _field_name(child_field).lower():
				continue
			target = _field_options(child_field)
			if target:
				return target, table_field, child_field
	return "", None, None


def _profile_overrides(state, library_doctype):
	"""Giá trị biến hệ đang ghi đè theo hệ nhôm (metadata: bảng con có Link
	tới thư viện biến + ô giá trị). Trả (map var→value, nhãn field trên BOM)."""
	overrides = {}
	source_label = ""
	if not library_doctype:
		return overrides, source_label
	bom = state.get("bom") or {}
	bom_meta = _meta(PRODUCT_DOCTYPE)
	for bom_field in _meta_fields(bom_meta):
		if _field_type(bom_field) != "Link":
			continue
		target = _field_options(bom_field)
		if not target or target == PRODUCT_DOCTYPE:
			continue
		doc_name = _text(_fget(bom, _field_name(bom_field), ""))
		if not doc_name:
			continue
		target_meta = _meta(target)
		for table_field in _find_table_fields(target_meta):
			child_meta = _meta(_field_options(table_field))
			link_row_field = None
			value_field = None
			for child_field in _meta_fields(child_meta):
				if _field_type(child_field) == "Link" and _field_options(child_field) == library_doctype:
					link_row_field = child_field
				elif (
					_field_type(child_field) not in _LAYOUT_TYPES
					and (
						_field_name(child_field) == "value"
						or _field_label(child_field).lower() == "giá trị"
					)
				):
					value_field = value_field or child_field
			if not link_row_field or not value_field:
				continue
			doc, _err = _try_read_doc(
				state,
				target,
				doc_name,
				_text(_fget(bom_field, "label", "")).lower() or _("cấu hình"),
			)
			if not doc:
				continue
			found = {}
			for row in _fget(doc, _field_name(table_field), []) or []:
				if _find_field(child_meta, "is_active") and _fget(row, "is_active", 1) in (
					0,
					"0",
					False,
				):
					continue
				var_name = _text(_fget(row, _field_name(link_row_field), ""))
				value = _fget(row, _field_name(value_field), "")
				if var_name and _text(value) != "":
					found[var_name] = value
			if found:
				overrides = found
				source_label = _field_label(bom_field) or target
				break
		if overrides:
			break
	return overrides, source_label


def _source_note(source_doctype, source_field):
	"""Câu người-đọc được về nguồn dữ liệu của biến (không phơi fieldname)."""
	if not source_doctype and not source_field:
		return ""
	if source_field:
		field_meta = _find_field(_meta(source_doctype), source_field) if source_doctype else None
		field_label = _field_label(field_meta) if field_meta else ""
		if field_label:
			return _("Lấy từ trường «{0}»").format(field_label)
		return _("Lấy từ dữ liệu nguồn đã cấu hình")
	if source_doctype:
		return _("Lấy từ bảng dữ liệu nguồn đã cấu hình")
	return ""


def _bool_value(value):
	return value in (1, "1", True, "True", "true")


def _int_value(value):
	try:
		return int(float(value))
	except Exception:
		return 0


def _attach_variables(block, doc, state):
	"""Gắn danh sách biến của bộ biến vào khối (đọc động từ metadata + thư viện)."""
	doc_meta = _meta(block["doctype"])
	library_doctype, table_field, link_field = _variable_library_link(doc_meta)
	if not library_doctype or not table_field:
		return
	child_doctype = _field_options(table_field)
	child_meta = _meta(child_doctype)
	lib_meta = _meta(library_doctype)
	link_fieldname = _field_name(link_field)
	lib_noun = _text(_fget(link_field, "label", "")).lower() or _("biến")

	overrides, profile_label = _profile_overrides(state, library_doctype)
	default_from_row_label = block.get("title") or _("Bộ biến")

	variables = []
	for index, row in enumerate(_fget(doc, _field_name(table_field), []) or []):
		var_name = _text(_fget(row, link_fieldname, ""))
		row_label = _text(
			_doc_field(row, child_meta, ("var_label", "label"), ("tên biến", "nhãn"))
		)
		row_type = _text(_doc_field(row, child_meta, ("var_type", "type"), ("kiểu dữ liệu",)))
		row_default_raw = _doc_field(
			row, child_meta, ("default_value",), ("ghi đè", "giá trị mặc định")
		)
		row_default = "" if row_default_raw is None else row_default_raw
		row_required = _bool_value(
			_doc_field(row, child_meta, ("is_required",), ("bắt buộc",))
		)
		row_sort = _int_value(
			_doc_field(row, child_meta, ("sort_order",), ("thứ tự",))
		)

		error = ""
		lib_doc = None
		if var_name:
			lib_doc, error = _try_read_doc(
				state,
				library_doctype,
				var_name,
				lib_noun,
				name_hint=var_name,
			)
		else:
			error = _("Dòng biến này chưa chọn biến trong thư viện biến — mở bộ biến để chọn.")

		lib_label = ""
		lib_type = ""
		group = ""
		lib_default = ""
		description = ""
		source_doctype = ""
		source_field = ""
		link_doctype = ""
		select_options = ""
		is_system = False
		if lib_doc is not None:
			lib_label = _text(
				_doc_field(lib_doc, lib_meta, ("var_label",), ("nhãn hiển thị", "nhãn"))
			)
			lib_type = _text(
				_doc_field(lib_doc, lib_meta, ("var_type",), ("kiểu dữ liệu",))
			)
			group = _text(
				_doc_field(lib_doc, lib_meta, ("group_label",), ("nhóm hiển thị", "nhóm"))
			)
			lib_default = _doc_field(
				lib_doc, lib_meta, ("default_value",), ("giá trị mặc định",)
			)
			description = _text(_doc_field(lib_doc, lib_meta, ("description",), ("mô tả",)))
			source_doctype = _text(
				_doc_field(lib_doc, lib_meta, ("source_doctype",), ("bảng dữ liệu nguồn",))
			)
			source_field = _text(
				_doc_field(lib_doc, lib_meta, ("source_field",), ("trường nguồn",))
			)
			link_doctype = _text(
				_doc_field(lib_doc, lib_meta, ("link_doctype",), ("bảng dữ liệu liên kết",))
			)
			select_options = _text(
				_doc_field(lib_doc, lib_meta, ("select_options",), ("danh sách lựa chọn",))
			)
			if _find_field(lib_meta, "is_system"):
				is_system = _bool_value(_fget(lib_doc, "is_system", 0))

		label = lib_label or row_label or var_name or _("Chưa chọn biến")
		var_type = lib_type or row_type
		library_link = _route(library_doctype, var_name) if var_name and lib_doc is not None else ""

		# Giá trị / nguồn: hệ nhôm ghi đè > bộ biến ghi đè > thư viện biến.
		value = ""
		value_source = ""
		if var_name and var_name in overrides:
			value = overrides[var_name]
			value_source = profile_label or _("Hệ nhôm")
		elif _text(row_default) != "":
			value = row_default
			value_source = default_from_row_label
		elif _text(lib_default) != "":
			value = lib_default
			value_source = _("Thư viện biến")

		variables.append(
			(
				row_sort,
				index,
				{
					"variable": var_name,
					"name": var_name,
					"var_name": var_name,
					"var_label": label,
					"label": label,
					"code": var_name,
					"group": group,
					"group_label": group,
					"var_type": var_type,
					"type": var_type,
					"type_label": _select_display_label(var_type),
					"required": row_required,
					"is_required": 1 if row_required else 0,
					"default_value": value,
					"default": value,
					"value": value,
					"value_source": value_source,
					"source_note": _source_note(source_doctype, source_field),
					"source_doctype": source_doctype,
					"source_field": source_field,
					"link_doctype": link_doctype,
					"select_options": select_options,
					"description": description,
					"is_system": is_system,
					"link": library_link,
					"library_link": library_link,
					"hover_title": _tooltip(label, var_name),
					"error": error,
				},
			)
		)

	variables.sort(key=lambda item: (item[0], item[1]))
	block["variables"] = [item[2] for item in variables]


def _fill_block(block, defn, doc, state):
	_fill_base(block, defn, doc, state)
	if defn["kind"] == "product":
		meta = _meta(defn["doctype"])
		block["fields"] = _product_fields(state, doc)
		block["tables"] = _build_tables(state, doc, meta)
		block["detail"] = _product_detail(doc, meta)
		if _is_inactive(doc, meta):
			# Ngừng dùng là trạng thái NGƯỜI DÙNG phải thấy ngay.
			block["state"] = "warning"
		return
	_attach_variables(block, doc, state)


# ══════════════════════════════════════════════════════════════════════
# Nguồn của từng khối — dò field Link theo metadata, không viết cứng
# ══════════════════════════════════════════════════════════════════════
def _source_from_bom(state, defn):
	bom = state.get("bom") or {}
	bom_meta = _meta(PRODUCT_DOCTYPE)
	fields = _find_link_fields(bom_meta, defn["doctype"])
	preferred = [
		field for field in fields if _field_name(field) == defn.get("source_field")
	]
	ordered = preferred + [field for field in fields if field not in preferred]
	for field in ordered:
		value = _text(_fget(bom, _field_name(field), ""))
		if value:
			return value
	return ""


def _source_from_other_docs(state, defn):
	"""Đường lui: khối khác (vd bộ phụ kiện) có field trỏ tới cùng DocType."""
	for key, entry in (state.get("_docs") or {}).items():
		if key in ("product", defn["key"]):
			continue
		doctype, doc = entry
		for field in _find_link_fields(_meta(doctype), defn["doctype"]):
			value = _text(_fget(doc, _field_name(field), ""))
			if value:
				return value
	return ""


def _load_config_block(defn, name, state):
	block = _blank_block(defn)
	try:
		doc = _read_doc(defn["doctype"], name, defn["noun"])
		state.setdefault("_docs", {})[defn["key"]] = (defn["doctype"], doc)
		_fill_block(block, defn, doc, state)
	except _BlockFailure as exc:
		block["state"] = "error"
		block["error"] = exc.message
	except Exception:
		frappe.log_error(
			frappe.get_traceback(),
			"product_config: đọc {0} của {1}".format(defn["doctype"], state.get("docname", "")),
		)
		block["state"] = "error"
		block["error"] = _read_error(defn["noun"])
	return block


def _build_config_blocks(defns, product_block, state):
	results = {}
	pending = []
	for defn in defns:
		name = _source_from_bom(state, defn)
		if name:
			results[defn["key"]] = _load_config_block(defn, name, state)
		else:
			pending.append(defn)

	# Một số khối cũ đọc ké từ bộ khác (vd hồ sơ biến trên bộ phụ kiện):
	# thử lại sau khi các khối trực tiếp đã đọc xong.
	for _ in range(len(pending)):
		progressed = False
		for defn in list(pending):
			name = _source_from_other_docs(state, defn)
			if not name:
				continue
			results[defn["key"]] = _load_config_block(defn, name, state)
			pending.remove(defn)
			progressed = True
		if not progressed:
			break

	for defn in pending:
		block = _blank_block(defn)
		block["state"] = "empty"
		block["error"] = defn["missing"]
		block["fix_link"] = product_block["link"] or ""
		results[defn["key"]] = block

	return [results[defn["key"]] for defn in defns]


# ══════════════════════════════════════════════════════════════════════
# Khối "Quy tắc đang dùng" — nhiều bản ghi, lỗi từng quy tắc
# ══════════════════════════════════════════════════════════════════════
def _rule_def(rule_fields):
	table_field, link_field = rule_fields[0]
	rule_doctype = _field_options(link_field)
	title = _text(_fget(link_field, "label", "")) or _("Quy tắc đang dùng")
	# Chỉ gom các field cùng trỏ một DocType quy tắc (hiện chỉ có một loại).
	same_doctype = [
		(tf, lf) for tf, lf in rule_fields if _field_options(lf) == rule_doctype
	]
	return {
		"key": "rules",
		"title": title,
		"doctype": rule_doctype,
		"noun": title.lower() or _("quy tắc"),
		"table_field": table_field,
		"link_field": link_field,
		"fields": same_doctype,
	}


def _build_rules_block(defn, state):
	block = _blank_block(defn)
	bom = state.get("bom")

	if not bom:
		block["state"] = "error"
		block["error"] = _("Chưa xác định được {0} vì không đọc được sản phẩm.").format(
			defn["noun"]
		)
		return block

	rule_doctype = defn["doctype"]
	rule_meta = _meta(rule_doctype)
	title_field = _title_field(rule_meta)
	code_field = _code_field(rule_meta)
	noun = defn["noun"]

	codes = []
	for table_field, link_field in defn["fields"]:
		table_name = _field_name(table_field)
		link_name = _field_name(link_field)
		for row in _fget(bom, table_name, []) or []:
			code = _text(_fget(row, link_name, ""))
			if code and code not in codes:
				codes.append(code)

	if not codes:
		# Không dùng quy tắc nào là trạng thái HỢP LỆ, không phải lỗi.
		block["ok"] = True
		block["state"] = "ok"
		block["label"] = _("Chưa có {0} nào được dùng").format(noun)
		block["detail"] = _("Sản phẩm hiện không dùng {0} nào.").format(noun)
		return block

	children = []
	failures = []
	for code in codes:
		try:
			doc = _read_doc(rule_doctype, code, noun, name_hint=code)
		except _BlockFailure as exc:
			failures.append(exc.message)
			children.append(
				{
					"name": "",
					"code": code,
					"label": code,  # chưa đọc được tên ⇒ dùng mã làm nhãn
					"link": "",
					"doctype": rule_doctype,
					"hover_title": code,
					"error": exc.message,
				}
			)
			continue

		name = _text(_fget(doc, "name", "")) or code
		code_value = (_text(_fget(doc, code_field, "")) if code_field else "") or code
		label = (_text(_fget(doc, title_field, "")) if title_field else "") or code_value
		children.append(
			{
				"name": name,
				"code": code_value,
				"label": label,
				"link": _route(rule_doctype, name),
				"doctype": rule_doctype,
				"hover_title": _tooltip(label, code_value),
				"error": "",
			}
		)

	block["children"] = children

	first_ok = next((c for c in children if not c["error"]), None)
	if first_ok:
		block["name"] = first_ok["name"]
		block["code"] = first_ok["code"]
		block["label"] = first_ok["label"]
		block["link"] = first_ok["link"]
		block["hover_title"] = first_ok["hover_title"]

	if failures:
		block["ok"] = False
		if len(failures) == 1:
			block["error"] = failures[0]
		else:
			block["error"] = _("Không đọc được {0} {1} đang dùng. Xem chi tiết bên dưới.").format(
				len(failures), noun
			)
		return block

	block["ok"] = True
	block["state"] = "ok"
	names = ", ".join(child["label"] for child in children)
	if len(children) == 1:
		block["detail"] = _("1 {0} đang dùng: {1}").format(noun, names)
	else:
		block["detail"] = _("{0} {1} đang dùng: {2}").format(len(children), noun, names)
	return block


# ══════════════════════════════════════════════════════════════════════
# API
# ══════════════════════════════════════════════════════════════════════
@frappe.whitelist()
def get_product_config(doctype=None, docname=None):
	"""Trả cấu hình đầy đủ của MỘT sản phẩm — chỉ đọc, lỗi cô lập từng khối.

	:param doctype: chỉ nhận "AL BOM" (mặc định).
	:param docname: mã bản ghi AL BOM.
	"""
	doctype = _text(doctype) or PRODUCT_DOCTYPE
	docname = _text(docname)

	if doctype != PRODUCT_DOCTYPE:
		frappe.throw(_("Trang cấu hình chỉ đọc sản phẩm."))
	if not docname:
		frappe.throw(_("Chưa chọn sản phẩm cần xem cấu hình."))

	read_at = frappe.utils.now()
	state = {"_docs": {}, "docname": docname}

	product_def = _product_def()
	product_block = _blank_block(product_def)
	try:
		bom = _read_doc(PRODUCT_DOCTYPE, docname, product_def["noun"])
		state["bom"] = bom
		state["_docs"]["product"] = (PRODUCT_DOCTYPE, bom)
		_fill_block(product_block, product_def, bom, state)
	except _BlockFailure as exc:
		product_block["error"] = exc.message
	except Exception:
		frappe.log_error(
			frappe.get_traceback(), "product_config: đọc {0} {1}".format(PRODUCT_DOCTYPE, docname)
		)
		product_block["error"] = _read_error(product_def["noun"])

	config_defs = [_config_def(field) for field in _discover_config_fields()]
	rule_fields = _discover_rule_fields()
	rule_defs = [_rule_def(rule_fields)] if rule_fields else []

	blocks = [product_block]
	if not product_block["ok"]:
		# Không đọc được sản phẩm ⇒ nói rõ phụ thuộc, ⛔ đừng nói
		# "chưa gắn" (sai sự thật, đẩy người dùng đi cấu hình lại).
		for defn in config_defs + rule_defs:
			block = _blank_block(defn)
			block["error"] = _("Chưa xác định được {0} vì không đọc được sản phẩm.").format(
				defn["noun"]
			)
			blocks.append(block)
	else:
		blocks.extend(_build_config_blocks(config_defs, product_block, state))
		for defn in rule_defs:
			blocks.append(_build_rules_block(defn, state))

	return {
		"ok": product_block["ok"],
		"doctype": doctype,
		"docname": docname,
		"read_at": read_at,
		"read_at_display": _read_at_display(read_at),
		"blocks": blocks,
	}


def _read_at_display(read_at):
	"""Giờ đọc dạng người đọc: '27-11-2026 16:20'. Lỗi định dạng ⇒ chuỗi gốc."""
	try:
		return frappe.utils.get_datetime(read_at).strftime("%d-%m-%Y %H:%M")
	except Exception:
		return _text(read_at)
