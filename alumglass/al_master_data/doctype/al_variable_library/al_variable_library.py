import frappe
from frappe.model.document import Document

#: Ba lựa chọn của ô "Dùng ở" — nhãn NGƯỜI ĐỌC, ⛔ phải khớp `options` trong JSON.
USAGE_GLOBAL = "Toàn đơn"
USAGE_ROW = "Từng dòng"
USAGE_INPUT = "Người dùng nhập"

ROW_LITERAL_GROUP = "Row Literals"
DEFAULT_INPUT_GROUP = "Thông số nhập"
DEFAULT_GLOBAL_GROUP = "Cấu hình"

#: Các Doctype nguồn lấy giá trị qua BẢNG CON (không phải cột `source_field`)
#: — biến hệ `is_system=1` được để trống `source_field`.
#: `AL Profile System`: giá trị nằm ở bảng con `system_variables` theo từng hệ
#: nhôm (vd OFFSET_FRAME, OFFSET_GLASS, OFFSET_FIXED, OFFSET_DO_NGANG).
CHILD_TABLE_SOURCE_DOCTYPES = ("AL Profile System",)

#: Nhóm chuẩn của biến người dùng nhập. Giữ tên cũ `BOM Input Variables` như
#: một nhóm hợp lệ để dữ liệu cũ không vỡ Select (patch `unify_variable_group`
#: đổi chúng sang nhóm chuẩn).
LEGACY_INPUT_GROUP = "BOM Input Variables"


def derive_usage(is_system, is_input, group):
    """Suy ô "Dùng ở" từ dữ liệu cũ. Thứ tự: hệ thống → theo dòng → nhập → chung.

    Hàm THUẦN (không DB) để test được và để patch backfill dùng CHUNG một
    logic với form — ⛔ chép lại công thức ở hai nơi.
    """
    if is_system:
        return USAGE_GLOBAL
    if (group or "").strip() == ROW_LITERAL_GROUP:
        return USAGE_ROW
    if is_input:
        return USAGE_INPUT
    return USAGE_GLOBAL


def flags_for_usage(usage, group):
    """`(is_input, group)` cần ghi cho một lựa chọn "Dùng ở".

    ⛔ Trả `is_system`: biến hệ thống do seed/resolver tạo, đổi cờ đó từ form
    là thay đổi hành vi engine — form chỉ CẢNH BÁO khi mâu thuẫn.
    """
    usage = (usage or "").strip()
    group = (group or "").strip()
    # Nhóm hiển thị "Row Literals" chỉ do máy đặt; người dùng chọn nhóm khác
    # thì giữ nguyên nhóm đó.
    if group == ROW_LITERAL_GROUP:
        group = ""
    if usage == USAGE_ROW:
        return 0, ROW_LITERAL_GROUP
    if usage == USAGE_INPUT:
        return 1, group or DEFAULT_INPUT_GROUP
    return 0, group or DEFAULT_GLOBAL_GROUP


def _opt_get(row, key, default=""):
    """Đọc field của dòng lựa chọn (dict hoặc object)."""
    if row is None:
        return default
    if isinstance(row, dict):
        value = row.get(key, default)
    else:
        value = getattr(row, key, default)
    return default if value is None else value


def _sort_order_int(value):
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def ordered_select_option_rows(rows):
    """Dòng lựa chọn theo đúng thứ tự khai báo.

    Thứ tự: `sort_order` tăng dần (trống/0 coi là 0), hoà thì theo vị trí
    dòng (idx) — nhờ vậy bảng chưa điền sort_order vẫn giữ đúng thứ tự
    thêm/xoá trên lưới. Hàm THUẦN (test được, không cần frappe).
    """
    indexed = list(enumerate(rows or []))
    indexed.sort(key=lambda pair: (
        _sort_order_int(_opt_get(pair[1], "sort_order", 0)), pair[0]))
    return [row for _, row in indexed]


def ordered_select_option_values(rows):
    """Danh sách `option_value` (đã trim, bỏ dòng rỗng) theo thứ tự khai báo."""
    out = []
    for row in ordered_select_option_rows(rows):
        value = str(_opt_get(row, "option_value", "") or "").strip()
        if value:
            out.append(value)
    return out


def duplicate_select_option_values(rows):
    """Các giá trị lựa chọn bị lặp (giữ thứ tự xuất hiện lần đầu)."""
    seen = set()
    duplicates = []
    for value in ordered_select_option_values(rows):
        if value in seen and value not in duplicates:
            duplicates.append(value)
        seen.add(value)
    return duplicates


def sync_select_options_text(rows):
    """Chuỗi `select_options` (mỗi dòng một giá trị) từ bảng lựa chọn."""
    return "\n".join(ordered_select_option_values(rows))


class ALVariableLibrary(Document):
    """Thư viện biến tập trung - định nghĩa 1 lần, dùng nhiều nơi."""

    def validate(self):
        source_doctype = (self.get("source_doctype") or "").strip()
        if (self.is_system and source_doctype and not self.source_field
                and source_doctype not in CHILD_TABLE_SOURCE_DOCTYPES):
            frappe.throw(
                "Biến \"%s\" đã chọn bảng dữ liệu nguồn \"%s\" nhưng chưa "
                "khai Trường nguồn. Điền Trường nguồn (hoặc bỏ trống cả Bảng "
                "dữ liệu nguồn nếu đây là hằng số). Chỉ biến lấy theo hệ nhôm "
                "(bảng dữ liệu nguồn là màn Hệ nhôm) mới được để trống "
                "Trường nguồn vì giá trị nằm ở bảng Biến hệ thống của hệ nhôm."
                % (self.get("var_label") or self.get("var_name") or "",
                   source_doctype)
            )
        self._sync_usage()
        self._sync_select_options()
        self._warn_duplicate_global_constant()

    def _warn_duplicate_global_constant(self):
        """Báo khi biến hệ TRÙNG TÊN một hằng số của công cụ công thức.

        Engine nạp hằng số toàn cục vào `inputs` TRƯỚC; lớp Thư viện biến chỉ
        điền chỗ còn thiếu ⇒ sửa `default_value` ở đây KHÔNG đổi giá. Không
        báo thì người cấu hình sửa đúng chỗ nhìn thấy mà tiền không đổi,
        không một dòng lỗi — đúng loại hỏng im lặng phải chặn.
        """
        if not self.get("is_system"):
            return
        if (self.get("source_doctype") or "").strip():
            return  # biến có nguồn — không phải hằng số
        name = (self.get("var_name") or "").strip()
        if not name:
            return
        try:
            if not frappe.db.exists("Formula Global Variable", name):
                return
        except Exception:
            return  # app Formula Builder chưa cài — không phải việc ở đây
        frappe.msgprint(
            "\"%s\" là hằng số toàn cục: giá đang dùng lấy từ màn "
            "Hằng số toàn cục của công cụ công thức cùng tên. Sửa ô Giá trị "
            "mặc định ở đây KHÔNG đổi giá — sửa ở màn Hằng số toàn cục."
            % (self.get("var_label") or name),
            alert=True,
        )

    def _sync_usage(self):
        """Tự suy cờ kỹ thuật từ ô "Dùng ở" (Đ4 — ⛔ bắt người dùng khai 4 ô).

        Dữ liệu cũ chưa có `usage` ⇒ suy từ `is_system`/`is_input`/`group_label`
        (cùng hàm `derive_usage` mà patch backfill dùng). Sau đó giữ
        `is_input`/nhóm khớp lựa chọn — nếu lệch, SỬA theo ô chọn, vì
        ô chọn mới là thứ người dùng vừa bấm.
        """
        usage = (self.get("usage") or "").strip()
        if not usage:
            usage = derive_usage(self.get("is_system"), self.get("is_input"),
                                 self.get("group_label"))
            self.usage = usage

        if usage not in (USAGE_GLOBAL, USAGE_ROW, USAGE_INPUT):
            frappe.throw(
                "Ô \"Dùng ở\" phải là một trong: %s / %s / %s."
                % (USAGE_GLOBAL, USAGE_ROW, USAGE_INPUT))

        if usage in (USAGE_ROW, USAGE_INPUT) and self.get("is_system"):
            # ⛔ tự hạ cờ hệ thống: cờ đó quyết định resolver/engine đọc biến.
            # Chỉ cảnh báo để người cấu hình tạo biến mới thay vì đổi nghĩa.
            frappe.msgprint(
                "Biến \"%s\" đang là biến HỆ THỐNG nhưng chọn \"%s\". "
                "Hệ thống giữ nguyên cờ hệ thống — nếu muốn biến theo dòng/"
                "người dùng nhập, hãy tạo biến mới thay vì đổi biến này."
                % (self.get("var_label") or self.name or self.get("var_name"),
                   usage),
                alert=True,
            )
            return

        chosen = (self.get("group_label") or "").strip()
        is_input, group = flags_for_usage(usage, chosen)
        if chosen == ROW_LITERAL_GROUP and usage != USAGE_ROW:
            # Ô chọn vẫn có "Row Literals" (bắt buộc, để lưu được biến theo
            # dòng) — nhưng chọn nó cho biến KHÔNG theo dòng là hiểu sai.
            frappe.msgprint(
                "Nhóm \"Từng dòng\" do máy đặt cho biến theo dòng. "
                "Biến này đã được chuyển về nhóm \"%s\"." % group,
                alert=True,
            )
        self.is_input = is_input
        if group:
            self.group_label = group

    def _sync_select_options(self):
        """Đồng bộ `select_options` text từ bảng Lựa chọn theo đúng thứ tự.

        - Chỉ can thiệp khi `var_type = Select`.
        - Bản ghi cũ chưa có dòng con mà còn text `select_options` ⇒ chuyển
          text thành dòng con trước (không làm mất cấu hình đang dùng).
        - `sort_order` chuẩn hoá 10, 20, 30… theo đúng thứ tự hiển thị để
          thứ tự lần lưu sau không đổi.
        - Chặn dòng rỗng / giá trị trùng bằng câu tiếng Việt rõ.
        """
        if (self.get("var_type") or "").strip() != "Select":
            return
        rows = list(self.get("select_option_rows") or [])
        if not rows:
            legacy = (self.get("select_options") or "").strip()
            if legacy:
                seen_legacy = set()
                for line in legacy.splitlines():
                    value = line.strip()
                    if not value or value in seen_legacy:
                        continue
                    seen_legacy.add(value)
                    self.append("select_option_rows", {
                        "option_value": value,
                        "sort_order": 0,
                    })
                rows = list(self.get("select_option_rows") or [])
        if not rows:
            self.select_options = ""
            return

        for index, row in enumerate(rows, start=1):
            value = (row.get("option_value") or "").strip()
            if not value:
                frappe.throw(
                    "Dòng %d trong bảng Lựa chọn chưa nhập Giá trị lựa chọn — "
                    "nhập giá trị hoặc xoá dòng đó." % index)
            row.option_value = value

        ordered = ordered_select_option_rows(rows)
        seen = set()
        for row in ordered:
            value = row.get("option_value")
            if value in seen:
                frappe.throw(
                    "Giá trị lựa chọn \"%s\" bị trùng — mỗi lựa chọn chỉ "
                    "khai một lần." % value)
            seen.add(value)

        for position, row in enumerate(ordered, start=1):
            row.sort_order = position * 10
        self.select_options = "\n".join(
            row.get("option_value") for row in ordered)
