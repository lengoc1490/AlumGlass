"""Phân tích tệp ``bom-xingfa-felite.md`` thành dữ liệu mẫu BOM Xingfa.

Thuần Python (không import frappe) để test độc lập và để sinh tệp dữ liệu
đóng gói ``sample_bom_xingfa_felite_data.json``. Tệp markdown là nguồn sự
thật; sửa markdown rồi chạy lại hàm ``dump_data`` để cập nhật bản đóng gói.
"""

import json
import os
import re

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
SOURCE_FILENAME = "bom-xingfa-felite.md"
DATA_FILENAME = "sample_bom_xingfa_felite_data.json"

_SECTION_RE = re.compile(r"^## `(BOM-[^`]+)` — (.+)$")
_META_RE = re.compile(
    r"Sản phẩm / hãng: `([^`]+)` / `([^`]+)`\. "
    r"Item đại diện: `([^`]+)`\. Hệ: `([^`]+)`\. Bộ biến: `([^`]+)`\."
)
_ACC_RE = re.compile(
    r"Bộ phụ kiện mặc định: (?:`([^`]+)`|không có)"
)
_RULE_SRC_RE = re.compile(r"nguồn dòng (\w+)")
_ACC_HEAD_RE = re.compile(r"^### Bộ phụ kiện `([^`]+)`")


def default_path(filename=SOURCE_FILENAME):
    return os.path.join(REPO_ROOT, filename)


def data_path():
    return os.path.join(os.path.dirname(os.path.abspath(__file__)),
                        DATA_FILENAME)


def _clean(cell):
    return (cell or "").replace("`", "").strip()


def _split_row(line):
    text = line.strip()
    if text.startswith("|"):
        text = text[1:]
    if text.endswith("|"):
        text = text[:-1]
    return [cell.strip() for cell in text.split("|")]


def _is_separator(cells):
    return bool(cells) and all(
        re.fullmatch(r":?-{2,}:?", (cell or "").strip())
        for cell in cells
    )


def _tables(lines):
    """Duyệt các bảng markdown: trả (header, rows) đã bỏ backtick."""
    index = 0
    while index < len(lines):
        line = lines[index].strip()
        if (line.startswith("|") and index + 1 < len(lines)
                and _is_separator(_split_row(lines[index + 1]))):
            header = [_clean(cell) for cell in _split_row(lines[index])]
            index += 2
            rows = []
            while index < len(lines) and lines[index].strip().startswith("|"):
                cells = _split_row(lines[index])
                if _is_separator(cells):
                    index += 1
                    continue
                cells += [""] * (len(header) - len(cells))
                rows.append(dict(zip(header, [_clean(c) for c in cells])))
                index += 1
            yield header, rows
            continue
        index += 1


def _parse_variables(rows):
    out = []
    for row in rows:
        name = _clean(row.get("Biến", ""))
        if not name:
            continue
        raw_type = _clean(row.get("Loại", ""))
        value = _clean(row.get("Giá trị mẫu / lựa chọn", ""))
        var_type = "Select" if raw_type.startswith("Select") else (
            "Int" if raw_type == "Int" else "Float")
        options = []
        default_value = ""
        if var_type == "Select":
            options = [part.strip() for part in value.split(";")
                       if part.strip()]
        else:
            default_value = value
        out.append({
            "var_name": name,
            "var_label": _clean(row.get("Ý nghĩa", "")) or name,
            "var_type": var_type,
            "select_options": "\n".join(options),
            "default_value": default_value,
            "is_select": var_type == "Select",
        })
    return out


def _parse_bom_rows(rows):
    out = []
    for row in rows:
        slug = _clean(row.get("slug", ""))
        if not slug:
            continue
        mode = _clean(row.get("Chọn mã", "")) or "Fixed"
        pick = _clean(row.get("Mã / quy tắc", ""))
        item_code = ""
        rule_code = ""
        rule_input_row = ""
        is_rep_glass = False
        if mode == "Rule":
            match = re.match(r"(\S+)", pick)
            rule_code = match.group(1) if match else ""
            src = _RULE_SRC_RE.search(pick)
            rule_input_row = src.group(1) if src else ""
        else:
            match = re.match(r"(\S+)", pick)
            item_code = match.group(1) if match else ""
            is_rep_glass = "đại diện" in pick
        out.append({
            "slug": slug,
            "line_name": _clean(row.get("Diễn giải", "")) or slug,
            "category": _clean(row.get("Nhóm", "")),
            "item_selection_mode": mode,
            "item_code": item_code,
            "is_representative_glass": 1 if is_rep_glass else 0,
            "item_rule": rule_code,
            "rule_input_row": rule_input_row,
            "width": _clean(row.get("width", "")),
            "height": _clean(row.get("height", "")),
            "qty": _clean(row.get("qty", "")),
            "show_condition": _clean(row.get("show_condition", "")),
            "calc_pattern": _clean(row.get("calc_pattern", "")),
            "cost_bucket": _clean(row.get("cost_bucket", "")),
        })
    return out


def _parse_accessory_rows(rows):
    out = []
    for row in rows:
        code = _clean(row.get("item_code", ""))
        if not code:
            continue
        qty_text = _clean(row.get("qty", "")) or "0"
        qty = float(qty_text)
        if qty == int(qty):
            qty = int(qty)
        out.append({
            "slug": _clean(row.get("slug", "")),
            "item_code": code,
            "item_name": _clean(row.get("Tên", "")),
            "qty": qty,
            "selection_group": _clean(row.get("selection_group", "")),
            "selection_value": _clean(row.get("selection_value", "")),
            "is_required": int(_clean(row.get("is_required", "0")) or 0),
        })
    return out


def _parse_rules(text):
    block = text.split("## Quy tắc nẹp kính", 1)
    if len(block) < 2:
        return []
    section = block[1].split("## ", 1)[0]
    rules = {}
    order = []
    for _header, rows in _tables(section.splitlines()):
        for row in rows:
            code = _clean(row.get("rule_code", ""))
            if not code:
                continue
            if code not in rules:
                rules[code] = {
                    "rule_code": code,
                    "rule_name": "Nẹp kính Xingfa %s" % (
                        "63" if "XF63" in code else "55 — nhóm N2"),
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
                "from_value": float(_clean(row.get("from_value", "0"))),
                "to_value": float(_clean(row.get("to_value", "0"))),
                "result_item": _clean(row.get("result_item", "")),
            })
    return [rules[code] for code in order]


def parse(path=None):
    """Đọc markdown trả về ``{boms, rules, accessory_sets}``."""
    with open(path or default_path(), encoding="utf-8") as handle:
        text = handle.read()
    rules = _parse_rules(text)

    sections = re.split(r"\n(?=## `BOM-)", text)
    boms = []
    accessory_sets = {}
    for section in sections:
        lines = section.splitlines()
        if not lines:
            continue
        heading = _SECTION_RE.match(lines[0].strip())
        if not heading:
            continue
        code, name = heading.group(1), heading.group(2).strip()
        meta = None
        acc_set = ""
        for line in lines[1:8]:
            found = _META_RE.search(line)
            if found:
                meta = found
                continue
            acc = _ACC_RE.search(line)
            if acc:
                acc_set = acc.group(1) or ""
        if not meta:
            raise ValueError("Thiếu dòng meta của %s" % code)

        variables = []
        bom_rows = []
        current_table = ""
        index = 0
        while index < len(lines):
            line = lines[index].strip()
            if line.startswith("### "):
                current_table = line
                acc_head = _ACC_HEAD_RE.match(line)
                if acc_head:
                    acc_code = acc_head.group(1)
                    acc_rows = []
                    index += 1
                    while index < len(lines) and not (
                            lines[index].strip().startswith("### ")
                            or lines[index].strip().startswith(
                                '<a id=')
                            or lines[index].strip().startswith("## ")):
                        if (lines[index].strip().startswith("| ")
                                and index + 1 < len(lines)
                                and _is_separator(
                                    _split_row(lines[index + 1]))):
                            header, rows = next(_tables(lines[index:]))
                            columns = header
                            if "item_code" in columns:
                                acc_rows.extend(
                                    _parse_accessory_rows(rows))
                                used = 3 + len(rows)
                                index += used
                                continue
                        index += 1
                    if acc_code in accessory_sets:
                        raise ValueError("Bộ phụ kiện trùng: %s" % acc_code)
                    brand = ("CMECH" if "CMECH" in acc_code.upper()
                             else "DRAHO")
                    accessory_sets[acc_code] = {
                        "set_code": acc_code,
                        "brand": brand,
                        "product_type": meta.group(1),
                        "variable_set": meta.group(5),
                        "rows": acc_rows,
                    }
                    continue
                index += 1
                continue
            if (line.startswith("| ") and index + 1 < len(lines)
                    and _is_separator(_split_row(lines[index + 1]))):
                header, rows = next(_tables(lines[index:]))
                if "Biến" in header:
                    variables = _parse_variables(rows)
                elif "slug" in header and "Chọn mã" in header:
                    bom_rows = _parse_bom_rows(rows)
                # nhảy qua bảng vừa đọc
                consumed = 2 + len(rows)
                index += consumed
                continue
            index += 1

        boms.append({
            "bom_code": code,
            "bom_name": name,
            "product_type": meta.group(1),
            "brand": meta.group(2),
            "representative_item": meta.group(3),
            "profile_system": meta.group(4),
            "variable_set": meta.group(5),
            "default_accessory_set": acc_set,
            "variables": variables,
            "rows": bom_rows,
        })

    return {
        "boms": boms,
        "rules": rules,
        "accessory_sets": list(accessory_sets.values()),
    }


def dump_data(path=None, out_path=None):
    data = parse(path)
    with open(out_path or data_path(), "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    return data


def load_data(path=None):
    with open(path or data_path(), encoding="utf-8") as handle:
        return json.load(handle)
