# -*- coding: utf-8 -*-
"""Standalone test — chịu được dữ liệu BOM cũ thiếu `rule_input_row`.

Owner báo lỗi dialog quotation: dòng chọn mã theo quy tắc ROW thiếu
`rule_input_row` (dữ liệu/snapshot cũ) nên engine báo thiếu nguồn và dòng
hàng tạm không có mã vật tư.

Phủ:
  (1) Item thiếu `rule_input_row` nhưng còn legacy `rule_input_expr`
      ⇒ phân giải được, không `input_missing`.
  (2) Suy dòng nguồn theo slug khi duy nhất (`nep_kinh_tren`/`keo_tren` →
      `kinh_tren`; 4C `keo_canh` → `kinh_canh`).
  (3) Hai ứng viên mơ hồ ⇒ vẫn `no_source_row`; câu cảnh báo bám ô
      «Lấy dữ liệu từ dòng», không còn "Chọn dòng lấy dữ liệu".
  (4) Patch `backfill_bom_item_rule_input_row`: điền `AL Bom Item` + snapshot
      `AL BOM Version.bom_set_snapshot` (giữ khoá khác, ensure_ascii=False),
      chịu thiếu cột legacy, idempotent.

CÁCH CHẠY (không cần site):
    PYTHONPATH=/home/nxc/myfrappe/apps/formula_builder:/home/nxc/myfrappe/apps/alumglass \\
        python3 standalone_tests/test_backfill_bom_item_rule_input_row.py
"""
import contextlib
import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
for _path in (_HERE, _REPO_ROOT):
    if _path not in sys.path:
        sys.path.insert(0, _path)

import test_phase_b_fbmax as base  # noqa: E402 (cài stub `frappe`)

STUB = base._STUB

import alumglass.engine.bom_orchestrator as eo  # noqa: E402
from alumglass.engine import composite_pricing  # noqa: E402
from alumglass.patches.v1_0 import (  # noqa: E402
    backfill_bom_item_rule_input_row as patch,
)

VARIABLES = [
    {"name": "glass_thick", "group_label": "Row Literals",
     "var_label": "Độ dày kính"},
    {"name": "total_thick_mm", "group_label": "Row Literals",
     "var_label": "Độ dày kính"},
    {"name": "glass_type", "group_label": "Row Literals",
     "var_label": "Loại kính"},
]


def _register_row_rule():
    STUB.set_doc("AL Rule", "RULE-NEP", {
        "rule_name": "Chọn nẹp", "rule_type": "THRESHOLD",
        "result_type": "ITEM", "is_active": 1,
        "input_variable": "glass_thick", "input_scope": "ROW",
        "input_label": "Độ dày kính", "resolve": lambda value: "NEP-8",
    })
    STUB.set_get_all("AL Variable Library", VARIABLES)


def _orch(bom_items, glass_data, **kwargs):
    orch = object.__new__(eo.BomOrchestrator)
    orch.bom_items = list(bom_items)
    orch._glass_data = dict(glass_data)
    orch.row_literals = dict(kwargs.get("row_literals") or {})
    orch._pre_rule_literals = {}
    orch.inputs = dict(kwargs.get("inputs") or {})
    orch._resolved_rule_items = {}
    orch._rule_matches = {}
    orch._rule_names = {"RULE-NEP": "Chọn nẹp"}
    orch._rule_meta = {}
    orch._item_names = {}
    orch.bom_engine_errors = {}
    return orch


def _item(**extra):
    data = {
        "slug": "nep_kinh_tren", "line_name": "Nẹp kính trên", "idx": 2,
        "item_rule": "RULE-NEP", "item_selection_mode": "Rule",
        "rule_input_row": "",
    }
    data.update(extra)
    return data


def _warnings_after(call):
    composite_pricing.drain_engine_warnings()
    call()
    return composite_pricing.drain_engine_warnings()


# ═══════════════════════════════════════════════════════════════════
# (1)–(3) Engine chịu dữ liệu cũ
# ═══════════════════════════════════════════════════════════════════
def test_legacy_expr_duoc_dung_khong_co_input_missing():
    _register_row_rule()
    orch = _orch(
        bom_items=[{"slug": "kinh_tren", "line_name": "Kính trên"},
                   {"slug": "kinh_duoi", "line_name": "Kính dưới"}],
        glass_data={"kinh_tren": {"glass_thick": 10},
                    "kinh_duoi": {"glass_thick": 6}},
    )
    item = _item(rule_input_expr="items.kinh_duoi.glass_thick")
    parts = orch._describe_rule_input(item, orch._glass_data)
    assert parts["input_found"] is True, parts
    assert parts["input_missing"] == "", parts
    assert parts["ref_slug"] == "kinh_duoi", parts
    assert parts["input_value"] == 6, parts
    assert orch._resolve_rule_input_for_item(item, orch._glass_data) == 6
    warnings = _warnings_after(
        lambda: orch._warn_missing_rule_source(item, orch._glass_data))
    assert warnings == {}, warnings


def test_suy_dong_nguon_theo_slug_duy_nhat():
    _register_row_rule()
    rows = [
        {"slug": "khung_ngang_tren", "line_name": "Khung ngang trên"},
        {"slug": "kinh_tren", "line_name": "Kính trên"},
        {"slug": "nep_kinh_tren", "line_name": "Nẹp kính trên"},
        {"slug": "keo_tren", "line_name": "Keo trên"},
    ]
    glass_data = {"kinh_tren": {"glass_thick": 10}}
    for slug in ("nep_kinh_tren", "keo_tren"):
        orch = _orch(bom_items=rows, glass_data=glass_data)
        item = _item(slug=slug)
        parts = orch._describe_rule_input(item, orch._glass_data)
        assert parts["input_missing"] == "", (slug, parts)
        assert parts["input_found"] is True, (slug, parts)
        assert parts["ref_slug"] == "kinh_tren", (slug, parts)
        assert parts["input_value"] == 10, (slug, parts)

    # 4C: `nep_kinh_canh`/`keo_canh` → `kinh_canh` (không kéo `nep_kinh_canh`).
    rows4c = [
        {"slug": "kinh_canh", "line_name": "Kính cánh"},
        {"slug": "nep_kinh_canh", "line_name": "Nẹp kính cánh"},
        {"slug": "keo_canh", "line_name": "Keo cánh"},
    ]
    for slug in ("nep_kinh_canh", "keo_canh"):
        orch = _orch(bom_items=rows4c,
                     glass_data={"kinh_canh": {"glass_thick": 8}})
        parts = orch._describe_rule_input(_item(slug=slug),
                                          orch._glass_data)
        assert parts["ref_slug"] == "kinh_canh", (slug, parts)
        assert parts["input_value"] == 8, (slug, parts)


def test_hai_ung_vien_mo_ho_van_no_source_row_va_cau_moi():
    _register_row_rule()
    rows = [
        {"slug": "kinh_tren", "line_name": "Kính trên"},
        {"slug": "phu_tren", "line_name": "Phụ kiện trên"},
    ]
    orch = _orch(bom_items=rows,
                 glass_data={"kinh_tren": {"glass_thick": 10},
                             "phu_tren": {"glass_thick": 9}})
    item = _item(slug="keo_tren", rule_input_expr="")
    parts = orch._describe_rule_input(item, orch._glass_data)
    assert parts["input_missing"] == "no_source_row", parts
    assert parts["input_found"] is False, parts
    assert parts["ref_slug"] == "", parts

    warnings = _warnings_after(
        lambda: orch._warn_missing_rule_source(item, orch._glass_data))
    message = warnings["dynamic_rule_thieu_nguon:RULE-NEP:keo_tren"]
    assert "«Lấy dữ liệu từ dòng»" in message, message
    assert "Mở dòng này trong bộ BOM" in message, message
    assert "tạo phiên bản mới rồi xuất bản lại" in message, message
    assert "Chọn dòng lấy dữ liệu" not in message, message
    assert "tạo phiên bản mới nếu bộ đã có phiên bản" not in message, message
    for bad in ("keo_tren", "RULE-NEP", "glass_thick", "rule_input_row"):
        assert bad not in message, (bad, message)


def test_row_gone_cau_moi_khong_con_chu_cu():
    _register_row_rule()
    orch = _orch(bom_items=[{"slug": "kinh_tren", "line_name": "Kính trên"}],
                 glass_data={"kinh_tren": {"glass_thick": 10}})
    item = _item(rule_input_row="kinh_mat")
    parts = orch._describe_rule_input(item, orch._glass_data)
    assert parts["input_missing"] == "row_gone", parts
    warnings = _warnings_after(
        lambda: orch._warn_missing_rule_source(item, orch._glass_data))
    message = warnings["dynamic_rule_thieu_nguon:RULE-NEP:nep_kinh_tren"]
    assert "chọn lại dòng nguồn ở ô «lấy dữ liệu từ dòng»" in message.lower(), \
        message
    assert "Chọn lại dòng lấy dữ liệu" not in message, message


# ═══════════════════════════════════════════════════════════════════
# (4) Patch backfill
# ═══════════════════════════════════════════════════════════════════
class _FakeDB:
    """DB tối thiểu cho patch: SQL đọc theo bảng + set_value ghi tại chỗ."""

    def __init__(self, tables, columns):
        self.tables = tables
        self.columns = columns
        self.set_calls = []

    def table_exists(self, doctype, cached=False):
        return doctype in self.tables

    def has_column(self, doctype, column):
        return column in self.columns.get(doctype, set())

    def set_value(self, doctype, name, field_or_dict, value=None,
                  update_modified=False, **kwargs):
        assert update_modified is False
        fieldname = field_or_dict
        self.set_calls.append((doctype, name, fieldname, value))
        for row in self.tables.get(doctype, []):
            if row.get("name") == name:
                row[fieldname] = value
                return

    @staticmethod
    def _select_columns(query):
        part = query.split("select ", 1)[1].split(" from ", 1)[0]
        return [col.strip().strip("`") for col in part.split(",")]

    def sql(self, query, values=None, as_dict=False):
        q = " ".join(query.split())
        if "from `tabAL Rule`" in q:
            scope = values[0] if values else None
            return [{"name": row["name"]}
                    for row in self.tables.get("AL Rule", [])
                    if row.get("input_scope") == scope]
        if "from `tabAL Bom Item`" in q:
            cols = self._select_columns(q)
            rows = [
                {col: row.get(col, "") for col in cols}
                for row in self.tables.get("AL Bom Item", [])
            ]
            rows.sort(key=lambda r: (str(r.get("parent") or ""),
                                     str(r.get("name") or "")))
            return rows
        if "from `tabAL BOM Version`" in q:
            out = []
            for row in self.tables.get("AL BOM Version", []):
                snapshot = row.get("bom_set_snapshot")
                if snapshot:
                    out.append({
                        "name": row.get("name"),
                        "bom_set_snapshot": snapshot,
                    })
            return out
        raise AssertionError("truy vấn chưa hỗ trợ trong fake DB: %s" % q)


@contextlib.contextmanager
def _fake_db(tables, columns):
    old_db = STUB.db
    fake = _FakeDB(tables, columns)
    STUB.db = fake
    try:
        yield fake
    finally:
        STUB.db = old_db


ITEM_COLUMNS = {
    "name", "parent", "slug", "item_selection_mode", "item_rule",
    "rule_input_row", "rule_input_expr",
}


def _patch_fixture(with_expr_column=True):
    item_rows = [
        # Bộ BOM-1: các dòng nguồn (Fixed) + dòng chọn mã (Rule) cần điền.
        {"name": "I1", "parent": "BOM-1", "slug": "kinh_tren",
         "item_selection_mode": "Fixed", "item_rule": "",
         "rule_input_row": "", "rule_input_expr": ""},
        {"name": "I2", "parent": "BOM-1", "slug": "kinh_duoi",
         "item_selection_mode": "Fixed", "item_rule": "",
         "rule_input_row": "", "rule_input_expr": ""},
        {"name": "I3", "parent": "BOM-1", "slug": "khung_ngang_tren",
         "item_selection_mode": "Fixed", "item_rule": "",
         "rule_input_row": "", "rule_input_expr": ""},
        {"name": "I4", "parent": "BOM-1", "slug": "nep_kinh_tren",
         "item_selection_mode": "Rule", "item_rule": "RULE-NEP",
         "rule_input_row": "", "rule_input_expr": ""},
        {"name": "I5", "parent": "BOM-1", "slug": "keo_tren",
         "item_selection_mode": "Rule", "item_rule": "RULE-NEP",
         "rule_input_row": "", "rule_input_expr": ""},
        {"name": "I6", "parent": "BOM-1", "slug": "keo_duoi",
         "item_selection_mode": "Rule", "item_rule": "RULE-NEP",
         "rule_input_row": "",
         "rule_input_expr": "items.kinh_duoi.glass_thick"},
        {"name": "I7", "parent": "BOM-1", "slug": "nep_kinh_duoi",
         "item_selection_mode": "Rule", "item_rule": "RULE-NEP",
         "rule_input_row": "",
         "rule_input_expr": "items.kinh_tren.glass_thick"},
        {"name": "I8", "parent": "BOM-1", "slug": "gioang",
         "item_selection_mode": "Rule", "item_rule": "RULE-GLOBAL",
         "rule_input_row": "", "rule_input_expr": ""},
        {"name": "I9", "parent": "BOM-1", "slug": "da_co",
         "item_selection_mode": "Rule", "item_rule": "RULE-NEP",
         "rule_input_row": "kinh_duoi", "rule_input_expr": ""},
        # Bộ BOM-2: hai ứng viên mơ hồ ⇒ không điền.
        {"name": "F1", "parent": "BOM-2", "slug": "kinh_a",
         "item_selection_mode": "Fixed", "item_rule": "",
         "rule_input_row": "", "rule_input_expr": ""},
        {"name": "F2", "parent": "BOM-2", "slug": "phu_a",
         "item_selection_mode": "Fixed", "item_rule": "",
         "rule_input_row": "", "rule_input_expr": ""},
        {"name": "F3", "parent": "BOM-2", "slug": "nep_a",
         "item_selection_mode": "Rule", "item_rule": "RULE-NEP",
         "rule_input_row": "", "rule_input_expr": ""},
    ]
    snapshot = {
        "ghi_chu": "giữ nguyên tiếng Việt",
        "items": [
            {"slug": "kinh_tren", "item_selection_mode": "Fixed",
             "item_rule": "", "rule_input_expr": ""},
            {"slug": "kinh_duoi", "item_selection_mode": "Fixed",
             "item_rule": "", "rule_input_expr": ""},
            {"slug": "nep_kinh_tren", "item_selection_mode": "Rule",
             "item_rule": "RULE-NEP", "rule_input_row": "",
             "rule_input_expr": ""},
            {"slug": "keo_tren", "item_selection_mode": "Rule",
             "item_rule": "RULE-NEP", "rule_input_row": "",
             "rule_input_expr": ""},
            {"slug": "keo_duoi", "item_selection_mode": "Rule",
             "item_rule": "RULE-NEP", "rule_input_row": "",
             "rule_input_expr": "items.kinh_duoi.glass_thick"},
            {"slug": "gioang", "item_selection_mode": "Rule",
             "item_rule": "RULE-GLOBAL", "rule_input_row": "",
             "rule_input_expr": ""},
            {"slug": "da_co", "item_selection_mode": "Rule",
             "item_rule": "RULE-NEP", "rule_input_row": "kinh_tren",
             "rule_input_expr": ""},
        ],
    }
    tables = {
        "AL Rule": [
            {"name": "RULE-NEP", "input_scope": "ROW"},
            {"name": "RULE-GLOBAL", "input_scope": "GLOBAL"},
        ],
        "AL Bom Item": item_rows,
        "AL BOM Version": [
            {"name": "V1",
             "bom_set_snapshot": json.dumps(snapshot, ensure_ascii=False)},
            {"name": "V2", "bom_set_snapshot": "không-phải-json"},
        ],
    }
    columns = {
        "AL Rule": {"name", "input_scope"},
        "AL Bom Item": set(ITEM_COLUMNS),
        "AL BOM Version": {"name", "bom_set_snapshot"},
    }
    if not with_expr_column:
        columns["AL Bom Item"].discard("rule_input_expr")
        for row in item_rows:
            row.pop("rule_input_expr", None)
    return tables, columns, snapshot


def test_patch_dien_item_va_snapshot_idempotent():
    tables, columns, _ = _patch_fixture()
    with _fake_db(tables, columns) as fake:
        summary = patch.execute()
        assert summary["item_rows_filled"] == 4, summary
        assert summary["versions_updated"] == 1, summary

        by_name = {row["name"]: row
                   for row in tables["AL Bom Item"]}
        assert by_name["I4"]["rule_input_row"] == "kinh_tren"
        assert by_name["I5"]["rule_input_row"] == "kinh_tren"
        # Legacy expr được ưu tiên hơn suy slug.
        assert by_name["I6"]["rule_input_row"] == "kinh_duoi"
        assert by_name["I7"]["rule_input_row"] == "kinh_tren"
        # Rule GLOBAL / dòng đã có / ứng viên mơ hồ giữ nguyên.
        assert by_name["I8"]["rule_input_row"] == ""
        assert by_name["I9"]["rule_input_row"] == "kinh_duoi"
        assert by_name["F3"]["rule_input_row"] == ""

        version = tables["AL BOM Version"][0]
        written = version["bom_set_snapshot"]
        assert "giữ nguyên tiếng Việt" in written, written
        snap = json.loads(written)
        assert snap["ghi_chu"] == "giữ nguyên tiếng Việt", snap
        items = {item["slug"]: item for item in snap["items"]}
        assert items["nep_kinh_tren"]["rule_input_row"] == "kinh_tren"
        assert items["keo_tren"]["rule_input_row"] == "kinh_tren"
        assert items["keo_duoi"]["rule_input_row"] == "kinh_duoi"
        assert items["gioang"]["rule_input_row"] == ""
        assert items["da_co"]["rule_input_row"] == "kinh_tren"
        # Version JSON hỏng không bị ghi đè.
        assert tables["AL BOM Version"][1]["bom_set_snapshot"] == \
            "không-phải-json"

        calls_after_first = len(fake.set_calls)
        summary2 = patch.execute()
        assert summary2 == {"item_rows_filled": 0,
                            "versions_updated": 0}, summary2
        assert len(fake.set_calls) == calls_after_first


def test_patch_chiu_thieu_cot_rule_input_expr():
    tables, columns, _ = _patch_fixture(with_expr_column=False)
    with _fake_db(tables, columns):
        summary = patch.execute()
        # Thiếu cột legacy ⇒ vẫn chạy và suy slug được cả 4 dòng.
        assert summary["item_rows_filled"] == 4, summary
        by_name = {row["name"]: row for row in tables["AL Bom Item"]}
        assert by_name["I4"]["rule_input_row"] == "kinh_tren"
        assert by_name["I5"]["rule_input_row"] == "kinh_tren"
        assert by_name["I6"]["rule_input_row"] == "kinh_duoi"
        # Không có expr cũ ⇒ suy slug lấy `kinh_duoi` (khác expr `kinh_tren`).
        assert by_name["I7"]["rule_input_row"] == "kinh_duoi"


# ═══════════════════════════════════════════════════════════════════
# Runner
# ═══════════════════════════════════════════════════════════════════
def _main():
    import traceback

    funcs = [(name, obj) for name, obj in sorted(globals().items())
             if name.startswith("test_") and callable(obj)]
    passed, failed = 0, []
    for name, fn in funcs:
        try:
            fn()
            print("  PASS  " + name)
            passed += 1
        except Exception:
            print("  FAIL  " + name)
            print("        " + traceback.format_exc().strip().replace(
                "\n", "\n        "))
            failed.append(name)
    print("\n" + "=" * 60)
    print("  TOTAL: %d  PASS: %d  FAIL: %d" % (len(funcs), passed,
                                              len(failed)))
    if failed:
        print("  FAILED: %s" % (failed,))
        raise SystemExit(1)
    print("  ALL TESTS PASSED")


if __name__ == "__main__":
    _main()
