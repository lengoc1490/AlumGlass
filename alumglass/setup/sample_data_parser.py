"""Phân tích 2 tệp dữ liệu mẫu AlumGlass (không phụ thuộc Frappe/bench).

Nguồn sự thật là 2 tệp nằm ở thư mục gốc app:
  · ``mau_data.md``        — Brand/Item Group/UOM, AL Profile System, Item
                             nhôm Xingfa/Đông Á, phụ kiện Draho + Item Price,
                             AL Rule nẹp kính, AL Slug Library + Accessory Set.
  · ``mau_bo_phu_kien.md`` — các bộ phụ kiện theo hãng cho từng sản phẩm, 2 biến
                             lựa chọn ``loai_khoa`` / ``loai_ban_le``.

Vì sao parser tách khỏi tệp nạp DB: test độc lập (không cần site) đếm và đối
chiếu trực tiếp với tài liệu; nếu tài liệu đổi, test báo ngay thay vì để bản
nạp im lặng thiếu dòng.

Quy ước:
  · Chỉ đọc những cột có trong tài liệu; việc bỏ cột không có field trên
    DocType nằm ở lớp nạp (``sample_data_import``), ⛔ tự thêm field.
  · Hàm thuần: gọi lại nhiều lần cho kết quả giống hệt (idempotent theo nghĩa
    không đụng trạng thái ngoài).
"""

import csv
import os
import re
import unicodedata

MAU_DATA_FILENAME = "mau_data.md"
MAU_BO_PHU_KIEN_FILENAME = "mau_bo_phu_kien.md"

#: Thư mục gốc repo app (chứa 2 tệp mẫu) — tính từ vị trí tệp này:
#: <repo>/alumglass/setup/sample_data_parser.py.
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))


def _default_path(filename):
    return os.path.join(REPO_ROOT, filename)


# ═══════════════════════════════════════════════════════════════════
# Tiện ích đọc markdown
# ═══════════════════════════════════════════════════════════════════
def _clean_cell(cell):
    """Bỏ backtick, ký hiệu cảnh báo ⚠ và khoảng trắng thừa của một ô bảng."""
    text = (cell or "").replace("`", "").replace("⚠", "")
    return text.replace("\u00a0", " ").strip()


def _split_md_row(line):
    text = line.strip()
    if text.startswith("|"):
        text = text[1:]
    if text.endswith("|"):
        text = text[:-1]
    return [cell.strip() for cell in text.split("|")]


def _is_separator_row(cells):
    if not cells:
        return False
    return all(
        re.fullmatch(r":?-{2,}:?", (cell or "").strip()) is not None
        for cell in cells
    )


def _parse_md_table(lines, start_index):
    """Đọc bảng markdown bắt đầu ở ``start_index`` (dòng tiêu đề).

    Trả ``(header, rows, next_index)`` — ``header``/``rows`` là list chuỗi
    thô (chưa bỏ backtick), ``next_index`` là dòng đầu tiên sau bảng.
    """
    header = _split_md_row(lines[start_index])
    index = start_index + 1
    if index < len(lines) and _is_separator_row(_split_md_row(lines[index])):
        index += 1
    rows = []
    while index < len(lines) and lines[index].strip().startswith("|"):
        cells = _split_md_row(lines[index])
        if _is_separator_row(cells):
            index += 1
            continue
        rows.append(cells)
        index += 1
    return header, rows, index


def _iter_tables(lines):
    """Sinh các bảng markdown trong ``lines``: ``(header, rows, start_idx)``."""
    index = 0
    while index < len(lines) - 1:
        line = lines[index].strip()
        if line.startswith("|") and _is_separator_row(
                _split_md_row(lines[index + 1])):
            header, rows, next_index = _parse_md_table(lines, index)
            yield header, rows, index
            index = next_index
            continue
        index += 1


def _section_lines(text, start_marker, end_markers):
    """Cắt đoạn văn bản từ ``start_marker`` tới một trong ``end_markers``."""
    start = text.find(start_marker)
    if start < 0:
        raise ValueError("Không tìm thấy mục %r trong tài liệu" % start_marker)
    end = len(text)
    for marker in end_markers:
        found = text.find(marker, start + len(start_marker))
        if 0 <= found < end:
            end = found
    return text[start:end].splitlines()


def _to_float(value, default=None):
    text = _clean_cell(str(value or "")).replace(",", ".")
    if text in ("", "—", "-"):
        return default
    try:
        return float(text)
    except ValueError:
        return default


def _to_int_or_float(value, default=0):
    number = _to_float(value)
    if number is None:
        return default
    if number == int(number):
        return int(number)
    return number


def _number_text(value):
    """Số trong bảng markdown có thể là ``119.300`` (phân cách nghìn) kiểu Việt."""
    text = _clean_cell(str(value or "")).replace(" ", "")
    if not text:
        return ""
    return text


def _price_int(value):
    text = _number_text(value).replace(".", "").replace(",", "")
    try:
        return int(text)
    except ValueError:
        return None


def _slug_ascii(text):
    """Đổi tên tiếng Việt thành mã hệ Đông Á dạng ASCII (DY-56, TU-VACH-NGAN…)."""
    raw = unicodedata.normalize("NFKD", text or "")
    raw = "".join(ch for ch in raw if not unicodedata.combining(ch))
    raw = raw.replace("đ", "d").replace("Đ", "D").upper()
    raw = raw.replace("&", " ")
    raw = re.sub(r"\(\s*2\s*\)", "-2", raw)
    raw = re.sub(r"[^A-Z0-9.-]+", "-", raw)
    raw = re.sub(r"-{2,}", "-", raw).strip("-.")
    return raw


# ═══════════════════════════════════════════════════════════════════
# mau_data.md
# ═══════════════════════════════════════════════════════════════════
def _parse_csv_blocks(text):
    """Đọc mọi khối ```csv trong tài liệu, phân loại theo tiêu đề cột."""
    blocks = re.findall(r"```csv\s*\n(.*?)```", text, re.S)
    items, item_prices, slugs = [], [], []
    seen_headers = []
    for block in blocks:
        lines = [line for line in block.splitlines() if line.strip()]
        if not lines:
            continue
        reader = csv.reader(lines)
        rows = list(reader)
        header = [cell.strip() for cell in rows[0]]
        seen_headers.append(tuple(header))
        body = rows[1:]
        if "item_name" in header and "item_group" in header:
            for values in body:
                record = dict(zip(header, values, strict=False))
                weight = _to_float(record.get("weight_per_unit"), 0.0)
                items.append({
                    "item_code": (record.get("item_code") or "").strip(),
                    "item_name": (record.get("item_name") or "").strip(),
                    "item_group": (record.get("item_group") or "").strip(),
                    "brand": (record.get("brand") or "").strip(),
                    "stock_uom": (record.get("stock_uom") or "").strip(),
                    "weight_per_unit": weight or 0.0,
                    "is_stock_item": int(_to_float(
                        record.get("is_stock_item"), 1) or 0),
                    "description": (record.get("description") or "").strip(),
                })
        elif "price_list" in header and "price_list_rate" in header:
            for values in body:
                record = dict(zip(header, values, strict=False))
                item_prices.append({
                    "item_code": (record.get("item_code") or "").strip(),
                    "price_list": (record.get("price_list") or "").strip(),
                    "price_list_rate": _to_float(
                        record.get("price_list_rate"), 0.0),
                    "currency": (record.get("currency") or "").strip(),
                    "valid_from": (record.get("valid_from") or "").strip(),
                    "buying": int(_to_float(record.get("buying"), 0) or 0),
                    "selling": int(_to_float(record.get("selling"), 1) or 0),
                })
        elif header[:3] == ["slug", "label", "category"]:
            for values in body:
                record = dict(zip(header, values, strict=False))
                slugs.append({
                    "slug": (record.get("slug") or "").strip(),
                    "label": (record.get("label") or "").strip(),
                    "category": (record.get("category") or "").strip(),
                })
        else:
            raise ValueError("Khối csv lạ trong %s: %s"
                             % (MAU_DATA_FILENAME, header))
    return items, item_prices, slugs, seen_headers


def _parse_base_master(text):
    """Mục 3.1 — Brand / Item Group / UOM."""
    lines = _section_lines(text, "### 3.1", ("### 3.2", "## 4."))
    brands, item_groups, uoms = [], [], []
    item_group_parent = {}
    for _header, rows, _ in _iter_tables(lines):
        for row in rows:
            if len(row) < 4:
                continue
            dtype = _clean_cell(row[0])
            values = [v.strip() for v in _clean_cell(row[1]).split(",")
                      if v.strip()]
            note = _clean_cell(row[3])
            if dtype == "Brand":
                brands.extend(values)
            elif dtype == "Item Group":
                item_groups.extend(values)
                match = re.search(r"parent_item_group\s*=\s*([A-Za-z0-9_]+)",
                                  note)
                if match:
                    for value in values:
                        item_group_parent[value] = match.group(1)
            elif dtype == "UOM":
                uoms.extend(values)
    return {
        "brands": brands,
        "item_groups": item_groups,
        "item_group_parent": item_group_parent,
        "uoms": uoms,
    }


def _parse_xingfa_systems(text):
    """Mục 3.2 — 6 hệ nhôm Xingfa."""
    lines = _section_lines(text, "### 3.2", ("## 4.",))
    systems = []
    for header, rows, _ in _iter_tables(lines):
        cols = [_clean_cell(cell) for cell in header]
        if "system_code" not in cols:
            continue
        index = {name: cols.index(name) for name in cols}
        for row in rows:
            if len(row) < len(cols):
                continue
            code = _clean_cell(row[index["system_code"]])
            systems.append({
                "system_code": code,
                "system_name": _clean_cell(row[index["Tên hệ"]]),
                "brand": _clean_cell(row[index["brand"]]),
            })
    return systems


def _dong_a_system_codes(sheets):
    """Sinh ``system_code`` duy nhất cho 46 dòng hệ Đông Á.

    Tên sheet làm gốc (``DY-56``, ``DY-44 & DY-45`` → ``DY-44-DY-45``…); sheet
    lặp ở nhiều dòng (DY-560 x 4, DY-44 & DY-45 x 2) thêm hậu tố ``-2``, ``-3``
    để 46 hệ đều có mã riêng.
    """
    codes = []
    used = {}
    for sheet in sheets:
        base = _slug_ascii(sheet)
        count = used.get(base, 0) + 1
        used[base] = count
        code = base if count == 1 else "%s-%d" % (base, count)
        codes.append(code)
    return codes


def _parse_dong_a_systems(text):
    """Mục 5.1 — 46 hệ trong catalogue Đông Á."""
    lines = _section_lines(text, "### 5.1", ("### 5.2", "## 6."))
    parsed_rows = []
    for header, rows, _ in _iter_tables(lines):
        cols = [_clean_cell(cell) for cell in header]
        if "Sheet" not in cols:
            continue
        idx = {name: cols.index(name) for name in cols}
        for row in rows:
            if len(row) < len(cols):
                continue
            parsed_rows.append({
                "system_name": _clean_cell(row[idx["Hệ theo catalogue"]]),
                "sheet": _clean_cell(row[idx["Sheet"]]),
                "page": _clean_cell(row[idx["Trang"]]),
                "source_rows": _to_int_or_float(row[idx["Số dòng"]], 0),
            })
    codes = _dong_a_system_codes([row["sheet"] for row in parsed_rows])
    return [{
        "system_code": code,
        "system_name": row["system_name"],
        "brand": "DONGA",
        "sheet": row["sheet"],
    } for code, row in zip(codes, parsed_rows, strict=False)]


def _parse_glass_rules(text):
    """Mục 6.2 — 2 quy tắc nẹp kính Xingfa 55 (RULE-NEP-XF55-N1/N2)."""
    lines = _section_lines(text, "### 6.2", ("## 7.",))
    rules = {}
    order = []
    for header, rows, _ in _iter_tables(lines):
        cols = [_clean_cell(cell) for cell in header]
        if "rule_code" not in cols:
            continue
        idx = {name: cols.index(name) for name in cols}
        for row in rows:
            code = _clean_cell(row[idx["rule_code"]])
            if code not in rules:
                suffix = code.rsplit("-", 1)[-1] if "-" in code else code
                rules[code] = {
                    "rule_code": code,
                    "rule_name": "Nẹp kính Xingfa 55 — nhóm %s" % suffix,
                    "rule_type": "THRESHOLD",
                    "result_type": "ITEM",
                    "input_variable": "total_thick_mm",
                    "input_scope": "ROW",
                    "input_label": "Độ dày kính",
                    "input_unit": "mm",
                    "rows": [],
                }
                order.append(code)
            rules[code]["rows"].append({
                "from_value": _to_float(row[idx["from_value"]], 0.0),
                "to_value": _to_float(row[idx["to_value"]], 0.0),
                "result_item": _clean_cell(row[idx["result_item"]]),
            })
    return [rules[code] for code in order]


#: Ghép mục 7.3.x trong mau_data với mã bộ biến theo họ sản phẩm.
_QUOTE_SECTION_VARIABLE_SET = {
    "7.3.1": "VS-CDMQ",
    "7.3.2": "VS-CSL-2C",
    "7.3.3": "VS-CSMQ-1C",
}

_SELECTION_LABEL_TO_VARIABLE = {
    "Loại khóa": "loai_khoa",
    "Loại bản lề": "loai_ban_le",
    "Loại tay nắm": "loai_tay_nam",
}


def _parse_quote_accessory_sets(text):
    """Mục 7.3.1-7.3.3 — 3 bộ phụ kiện dựng từ báo giá Draho."""
    sets = []
    for section_id, variable_set in _QUOTE_SECTION_VARIABLE_SET.items():
        marker = "#### %s" % section_id
        start = text.find(marker)
        if start < 0:
            raise ValueError("Không tìm thấy mục %s trong %s"
                             % (section_id, MAU_DATA_FILENAME))
        end = len(text)
        for next_marker in ("\n#### ", "\n### ", "\n## "):
            found = text.find(next_marker, start + len(marker))
            if 0 <= found < end:
                end = found
        block = text[start:end]
        code_match = re.search(r"`set_code`:\s*`([^`]+)`", block)
        name_match = re.search(r"`set_name`:\s*(.*?);", block)
        type_match = re.search(r"`product_type`:\s*`([^`]+)`", block)
        group_match = re.search(r"nhóm lựa chọn:\s*\*\*([^*]+)\*\*", block)
        if not (code_match and name_match and type_match and group_match):
            raise ValueError("Thiếu khai báo bộ phụ kiện ở mục %s" % section_id)
        group_label = group_match.group(1).strip()
        selection_group = _SELECTION_LABEL_TO_VARIABLE.get(group_label, "")
        rows = []
        for header, table_rows, _ in _iter_tables(block.splitlines()):
            cols = [_clean_cell(cell) for cell in header]
            if "Slug" not in cols or "item_code" not in cols:
                continue
            idx = {name: cols.index(name) for name in cols}
            for row in table_rows:
                if len(row) < len(cols):
                    continue
                selection = _clean_cell(row[idx["Lựa chọn"]])
                if selection in ("(luôn có)", "—", "-"):
                    selection = ""
                rows.append({
                    "slug": _clean_cell(row[idx["Slug"]]),
                    "item_code": _clean_cell(row[idx["item_code"]]),
                    "item_name": _clean_cell(row[idx["Tên"]]),
                    "qty": _to_int_or_float(row[idx["SL"]], 0),
                    "selection_group": selection_group if selection else "",
                    "selection_value": selection,
                    "unit_price": _price_int(row[idx["Đơn giá"]]),
                })
        sets.append({
            "set_code": code_match.group(1).strip(),
            "set_name": name_match.group(1).strip(),
            "product_type": type_match.group(1).strip(),
            "variable_set": variable_set,
            "brand": "DRAHO",
            "source": "mau_data",
            "rows": rows,
        })
    return sets


def parse_mau_data(path=None):
    """Đọc ``mau_data.md`` trả về dict dữ liệu chuẩn hoá."""
    path = path or _default_path(MAU_DATA_FILENAME)
    with open(path, encoding="utf-8") as handle:
        text = handle.read()

    items, item_prices, slugs, _headers = _parse_csv_blocks(text)
    base = _parse_base_master(text)
    xingfa_systems = _parse_xingfa_systems(text)
    donga_systems = _parse_dong_a_systems(text)
    rules = _parse_glass_rules(text)
    accessory_sets = _parse_quote_accessory_sets(text)

    return {
        "base": base,
        "brands": base["brands"],
        "item_groups": base["item_groups"],
        "item_group_parent": base["item_group_parent"],
        "uoms": base["uoms"],
        "profile_systems": xingfa_systems + donga_systems,
        "xingfa_systems": xingfa_systems,
        "donga_systems": donga_systems,
        "items": items,
        "item_prices": item_prices,
        "slugs": slugs,
        "rules": rules,
        "accessory_sets": accessory_sets,
    }


# ═══════════════════════════════════════════════════════════════════
# mau_bo_phu_kien.md
# ═══════════════════════════════════════════════════════════════════
_SECTION_HEADING_RE = re.compile(
    r"^### (\d+)\.(\d+)\s+([A-Z][A-Za-z0-9-]*)\s+(?:—|-)\s+(.+?)\s*$")
_DUPLICATE_RE = re.compile(r"Nội dung trùng hệt\s+`([^`]+)`")


def _parse_selection_variables(text):
    """Mục 1.3 — 2 biến Select ``loai_khoa`` / ``loai_ban_le``."""
    lines = _section_lines(text, "### 1.3", ("### 1.4",))
    variables = {}
    for header, rows, _ in _iter_tables(lines):
        cols = [_clean_cell(cell) for cell in header]
        if "Biến" not in cols or "select_options" not in " ".join(cols):
            continue
        idx = {name: cols.index(name) for name in cols}
        sel_col = next(i for i, name in enumerate(cols)
                       if "select_options" in name)
        for row in rows:
            if len(row) < len(cols):
                continue
            var_name = _clean_cell(row[idx["Biến"]])
            if not var_name:
                continue
            options = [part.strip() for part in
                       _clean_cell(row[sel_col]).split(";") if part.strip()]
            variables[var_name] = {
                "var_name": var_name,
                "var_label": _clean_cell(row[idx["Nhãn"]]),
                "var_type": _clean_cell(row[idx["Kiểu"]]) or "Select",
                "select_options_list": options,
                "select_options": "\n".join(options),
            }
    return variables


def _brand_of_suffix(suffix):
    """Mã hãng trong set_code → mã Brand dùng cho Item."""
    suffix = (suffix or "").upper()
    if suffix.startswith("DRAHO"):
        return "DRAHO"
    if suffix.startswith("CMECH"):
        return "CMECH"
    if suffix.startswith("KINLONG"):
        return "KINLONG"
    return suffix or "DRAHO"


def _iter_product_sections(text):
    """Cắt các mục ``### X.Y <PRODUCT_CODE> — <tên>`` thuộc nhóm 3..7."""
    lines = text.splitlines()
    headings = []
    for idx, line in enumerate(lines):
        match = _SECTION_HEADING_RE.match(line.strip())
        if match and int(match.group(1)) >= 3:
            headings.append((idx, match))
    for pos, (idx, match) in enumerate(headings):
        end = headings[pos + 1][0] if pos + 1 < len(headings) else len(lines)
        yield {
            "section_id": "%s.%s" % (match.group(1), match.group(2)),
            "product_code": match.group(3),
            "product_name": match.group(4).strip(),
            "lines": lines[idx:end],
        }


def _find_col(header, exact=None, prefix=None):
    for index, cell in enumerate(header):
        cleaned = _clean_cell(cell)
        if exact is not None and cleaned == exact:
            return index
        if prefix is not None and cleaned.startswith(prefix):
            return index
    raise ValueError("Không thấy cột %r trong tiêu đề %r"
                     % (exact or prefix, header))


def _parse_product_section(section, label_to_variable):
    """Đọc bảng khai báo bộ + các bảng dòng của một sản phẩm."""
    lines = section["lines"]
    meta_sets = []
    for header, rows, _ in _iter_tables(lines):
        cols = [_clean_cell(cell) for cell in header]
        if not any("Mã bộ phụ kiện" in cell for cell in cols):
            continue
        idx = {
            "brand": _find_col(header, exact="Hãng"),
            "set_code": _find_col(header, prefix="Mã bộ phụ kiện"),
            "product_type": _find_col(header, exact="Loại SP"),
            "variable_set": _find_col(header, exact="Bộ biến"),
            "expected_rows": _find_col(header, prefix="Số dòng"),
        }
        for row in rows:
            if len(row) < len(cols):
                continue
            set_code = _clean_cell(row[idx["set_code"]])
            prefix = "ACC-%s-" % section["product_code"]
            suffix = (set_code[len(prefix):]
                      if set_code.startswith(prefix) else
                      set_code.rsplit("-", 1)[-1])
            meta_sets.append({
                "set_code": set_code,
                "set_name": "Bộ PK %s — %s" % (
                    section["product_name"], _clean_cell(row[idx["brand"]])),
                "product_code": section["product_code"],
                "product_name": section["product_name"],
                "brand_label": _clean_cell(row[idx["brand"]]),
                "brand_suffix": suffix,
                "brand": _brand_of_suffix(suffix),
                "product_type": _clean_cell(row[idx["product_type"]]),
                "variable_set": _clean_cell(row[idx["variable_set"]]),
                "expected_rows": int(_to_float(
                    row[idx["expected_rows"]], 0) or 0),
                "rows": [],
            })

    # Bảng dòng: tiêu đề chứa "Slug" và "Mã vật tư"; mã bộ nằm ở dòng đậm
    # ngay trước bảng `**`SET_CODE`** — <hãng>`.
    rows_by_set = {}
    current_set = None
    index = 0
    while index < len(lines):
        line = lines[index].strip()
        bold = re.match(r"^\*\*`([^`]+)`\*\*", line)
        if bold:
            current_set = bold.group(1)
            index += 1
            continue
        if line.startswith("|") and index + 1 < len(lines) and (
                _is_separator_row(_split_md_row(lines[index + 1]))):
            header, table_rows, next_index = _parse_md_table(lines, index)
            cols = [_clean_cell(cell) for cell in header]
            if "Slug" in cols and any("Mã vật tư" in cell for cell in cols):
                if not current_set:
                    raise ValueError("Bảng dòng không có mã bộ đi trước: %s"
                                     % section["product_code"])
                parsed = []
                for row in table_rows:
                    if len(row) < len(cols):
                        continue
                    group_label = _clean_cell(row[_find_col(
                        header, exact="Nhóm lựa chọn")])
                    selection = _clean_cell(row[_find_col(
                        header, exact="Lựa chọn")])
                    if group_label in ("—", "-", ""):
                        group_label = ""
                    if selection in ("—", "-", ""):
                        selection = ""
                    selection_group = (
                        label_to_variable.get(group_label, group_label)
                        if group_label else "")
                    item_name = _clean_cell(row[_find_col(
                        header, prefix="Tên vật tư")])
                    if item_name in ("#N/A", "(mã chưa có trong Phu Kien)",
                                     "—", "-"):
                        item_name = ""
                    parsed.append({
                        "slug": _clean_cell(row[_find_col(header, exact="Slug")]),
                        "item_code": _clean_cell(row[_find_col(
                            header, prefix="Mã vật tư")]),
                        "qty": _to_int_or_float(row[_find_col(
                            header, prefix="SL")], 0),
                        "selection_group": selection_group,
                        "selection_value": selection,
                        "item_name": item_name,
                    })
                rows_by_set[current_set] = parsed
            index = next_index
            continue
        index += 1

    for meta_set in meta_sets:
        meta_set["rows"] = rows_by_set.get(meta_set["set_code"], [])
    return meta_sets


def _parse_bo_prices(text):
    """Mục 2.1 — đơn giá 13 mã bộ Draho (cột ``Đơn giá``)."""
    lines = _section_lines(text, "### 2.1", ("### 2.2",))
    prices = {}
    for header, rows, _ in _iter_tables(lines):
        cols = [_clean_cell(cell) for cell in header]
        if "Đơn giá" not in cols:
            continue
        code_col = _find_col(header, prefix="Mã")
        price_col = _find_col(header, exact="Đơn giá")
        for row in rows:
            if len(row) <= max(code_col, price_col):
                continue
            code = _clean_cell(row[code_col])
            price = _price_int(row[price_col])
            if code and price is not None and code not in prices:
                prices[code] = price
    return prices


def parse_bo_phu_kien(path=None):
    """Đọc ``mau_bo_phu_kien.md`` trả về dict dữ liệu chuẩn hoá."""
    path = path or _default_path(MAU_BO_PHU_KIEN_FILENAME)
    with open(path, encoding="utf-8") as handle:
        text = handle.read()

    variables = _parse_selection_variables(text)
    label_to_variable = {
        spec["var_label"]: spec["var_name"]
        for spec in variables.values()
    }
    label_to_variable.update(_SELECTION_LABEL_TO_VARIABLE)

    products = []
    sets_by_product = {}
    duplicate_refs = {}
    for section in _iter_product_sections(text):
        meta_sets = _parse_product_section(section, label_to_variable)
        products.append({
            "section_id": section["section_id"],
            "product_code": section["product_code"],
            "product_name": section["product_name"],
            "sets": [meta["set_code"] for meta in meta_sets],
        })
        sets_by_product[section["product_code"]] = meta_sets
        section_text = "\n".join(section["lines"])
        duplicate = _DUPLICATE_RE.search(section_text)
        if duplicate and not any(meta["rows"] for meta in meta_sets):
            duplicate_refs[section["product_code"]] = duplicate.group(1).strip()

    # Mục ghi "Nội dung trùng hệt X" không có bảng dòng riêng ⇒ chép dòng từ
    # bộ cùng hãng của sản phẩm X (chỉ khác set_code/set_name/tên sản phẩm).
    for product_code, ref_code in duplicate_refs.items():
        ref_sets = sets_by_product.get(ref_code)
        if not ref_sets:
            raise ValueError(
                "Sản phẩm %s trùng nội dung %s nhưng không tìm thấy mục %s"
                % (product_code, ref_code, ref_code))
        ref_by_suffix = {
            meta["brand_suffix"]: meta for meta in ref_sets
        }
        for meta_set in sets_by_product.get(product_code, []):
            source_meta = ref_by_suffix.get(meta_set["brand_suffix"])
            if not source_meta:
                raise ValueError(
                    "Không có bộ hãng %s ở %s để chép cho %s"
                    % (meta_set["brand_suffix"], ref_code,
                       meta_set["set_code"]))
            meta_set["rows"] = [dict(row) for row in source_meta["rows"]]
            meta_set["copied_from"] = source_meta["set_code"]

    # Đối chiếu số dòng khai báo với số dòng đã đọc (bắt lỗi parser/tài liệu).
    all_sets = []
    for product_code, meta_sets in sets_by_product.items():
        for meta_set in meta_sets:
            expected = meta_set["expected_rows"]
            actual = len(meta_set["rows"])
            if expected != actual:
                raise ValueError(
                    "Bộ %s khai %d dòng nhưng đọc được %d dòng"
                    % (meta_set["set_code"], expected, actual))
            all_sets.append(meta_set)
        del product_code

    # Gom vật tư + slug từ mọi dòng; ghi tên dài nhất đọc được.
    items = {}
    slugs = {}
    for meta_set in all_sets:
        for row in meta_set["rows"]:
            code = row["item_code"]
            if not code:
                continue
            current = items.setdefault(code, {
                "item_code": code,
                "item_name": "",
                "brand": meta_set["brand"],
            })
            name = row.get("item_name") or ""
            if name and len(name) > len(current["item_name"]):
                current["item_name"] = name
            slug = row["slug"]
            existing = slugs.get(slug)
            label = name or existing["label"] if existing else (
                name or slug.replace("_", " ").strip().capitalize())
            if not existing:
                slugs[slug] = {"slug": slug, "label": label, "category": "PK"}
            elif name and len(label) > len(existing["label"]):
                existing["label"] = label

    for code, item in items.items():
        if not item["item_name"]:
            item["item_name"] = code

    # Bộ biến theo mã: gắn đủ biến lựa chọn mà các bộ dùng.
    variable_sets = {}
    for meta_set in all_sets:
        set_code = meta_set["variable_set"]
        entry = variable_sets.setdefault(set_code, {
            "set_code": set_code,
            "set_name": "Bộ biến %s" % meta_set["product_code"],
            "product_code": meta_set["product_code"],
            "product_type": meta_set["product_type"],
            "selection_variables": [],
            "source_sets": [],
        })
        entry["source_sets"].append(meta_set["set_code"])
        for row in meta_set["rows"]:
            group = row["selection_group"]
            if group and group not in entry["selection_variables"]:
                entry["selection_variables"].append(group)

    prices = _parse_bo_prices(text)
    item_prices = [{
        "item_code": code,
        "price_list": "Standard Selling",
        "price_list_rate": price,
        "currency": "VND",
        "valid_from": "",
        "buying": 0,
        "selling": 1,
    } for code, price in prices.items()]

    return {
        "selection_variables": variables,
        "label_to_variable": label_to_variable,
        "products": products,
        "sets": all_sets,
        "items": list(items.values()),
        "slugs": list(slugs.values()),
        "variable_sets": list(variable_sets.values()),
        "item_prices": item_prices,
    }


def parse_all(mau_data_path=None, bo_path=None):
    """Đọc cả 2 tệp mẫu."""
    return {
        "mau_data": parse_mau_data(mau_data_path),
        "bo_phu_kien": parse_bo_phu_kien(bo_path),
    }
