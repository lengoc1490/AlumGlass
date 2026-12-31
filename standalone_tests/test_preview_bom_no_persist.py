# -*- coding: utf-8 -*-
"""PHASE 1 "Preview tính giá KHÔNG ghi DB" — test standalone.

BỐI CẢNH (Owner chốt 2026-11-21, design `docs/design/preview-khong-ghi-db.md`)
─────────────────────────────────────────────────────────────────────────────
Preview (kể cả auto-preview 700 ms sau mỗi lần sửa tham số) ⛔ KHÔNG được ghi
một byte nào xuống DB. DB chỉ đổi khi người dùng bấm Lưu báo giá.

Bộ test này kiểm 5 bất biến:
  (i)   preview ⛔ gọi `frappe.db.set_value`/`commit` — 0 lần, kể cả nhiều lượt;
  (ii)  kết quả preview TRÙNG TỪNG SỐ với `calculate_bom` (cùng tham số, cùng
        fixture): buckets/cost_template/lines/gia_vat/gia_ban;
  (iii) dòng MỚI (không có tên trong DB) preview chạy được, ⛔ ghi DB;
  (iv)  mã BOM/Version client gửi mà KHÔNG có quyền đọc ⇒ bị chặn bằng
        PermissionError (⛔ không phải 500 / lỗi kỹ thuật);
  (v)   `calc_meta.params_hash` đổi khi `al_bom_vars` đổi, KHÔNG đổi khi chỉ
        đổi thứ tự key / thụt lề JSON (chuẩn hoá `sort_keys`);
  (vi)  nhánh BOM lớn (async) ⛔ không set status/job id, chỉ publish realtime
        cho ĐÚNG user đã enqueue.

VÌ SAO ĐẶT Ở `standalone_tests/`
──────────────────────────────────
`bench run-tests --app alumglass` os.walk toàn bộ package `alumglass/` ⇒ file
stub `frappe` nằm trong package sẽ thay `sys.modules["frappe"]` và phá cả lượt
chạy test của site. Thư mục này nằm NGOÀI package nên bench không collect (xem
docstring `standalone_tests/test_phase_b_fbmax.py`).

MÁY NÀY KHÔNG CÓ SITE CÀI ALUMGLASS ⇒ bộ test chạy trên stub `frappe` của
`test_phase_b_fbmax.py`, KHÔNG phải site thật. Vì vậy:
  · (ii) chứng minh "2 đường dùng CHUNG engine, ra cùng số" — NÓ KHÔNG phải
    chứng minh số vàng 2C/4C của production. Số vàng 2C (22 717 289) và 4C
    CHƯA được khoá trên máy này (xem báo cáo job + cách đo trên site).

CÁCH CHẠY (không cần site):
    cd ~/myfrappe/apps/alumglass
    PYTHONPATH=/home/nxc/myfrappe/apps \\
        /home/nxc/myfrappe/env/bin/python standalone_tests/test_preview_bom_no_persist.py
"""
import json
import os
import sys
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO_ROOT = os.path.dirname(_HERE)
for _path in (_HERE, _REPO_ROOT):
    if _path not in sys.path:
        sys.path.insert(0, _path)

import test_phase_b_fbmax as base  # noqa: E402  (cài stub `frappe` khi import)

api = base.api
STUB = base._STUB


# ═══════════════════════════════════════════════════════════════════
# Bổ sung stub — chỉ những gì `preview_bom` cần mà base chưa có.
# ⛔ KHÔNG sửa `test_phase_b_fbmax.py`: bộ đó là nền dùng chung, sửa vào sẽ
# làm đổi ý nghĩa 29 ca của nó.
# ═══════════════════════════════════════════════════════════════════

class _FakeDict(dict):
    """`frappe._dict` tối thiểu — dòng MỚI của preview dựng bằng `_dict`."""

    def __getattr__(self, key):
        try:
            return self[key]
        except KeyError:
            raise AttributeError(key)


def _fake_set_value(self, doctype, name, field_or_dict, value=None,
                    update_modified=True):
    """Nhận thêm `update_modified` (B7 truyền) và GHI LẠI được field.

    Ghi lại là cần thiết để ca "preview rồi Lưu" và ca đối chứng `modified`
    nhìn thấy đúng giá trị thật, không chỉ đếm lời gọi. Với dict thì hợp nhất
    từng field vào doc đang đăng ký.
    """
    self._owner.set_value_calls.append((doctype, name, field_or_dict, value))
    doc = self._owner.docs.get((doctype, name))
    if doc is None or not isinstance(field_or_dict, dict):
        return
    for field, val in field_or_dict.items():
        doc._data[field] = val


base.FakeDB.set_value = _fake_set_value


class _FakeMeta:
    def has_field(self, fieldname):
        return True


def _install_api_stubs():
    """Gắn các API Frappe mà `preview_bom` chạm tới."""
    STUB._dict = _FakeDict
    STUB.session = types.SimpleNamespace(user="preview-tester@example.com")
    STUB.enqueue_calls = []
    STUB.realtime_calls = []
    STUB.set_user_calls = []
    STUB.denied = set()          # {(doctype, ptype, doc)} → từ chối

    def _has_permission(doctype=None, ptype="read", doc=None, user=None,
                        verbose=False, throw=False, *,
                        parent_doctype=None, ignore_share_permissions=False):
        """Chữ ký THẬT của `frappe.has_permission` v14/v16.

        Stub cũ `(*args, **kwargs)` nhận MỌI kwarg ⇒ lời gọi sai tên
        (`raise_exception=`) lọt qua test rồi 500 trên site thật (2026-11-23).
        """
        if (doctype, ptype, doc) in STUB.denied:
            return False
        return True

    def _throw(*args, **kwargs):
        """`frappe.throw(msg, ExcClass)` phải ném ĐÚNG lớp exception.

        Stub gốc ném `Exception` trơn ⇒ không phân biệt được "bị chặn quyền"
        (PermissionError, 403) với "lỗi hạ tầng" (500) — đúng thứ ca (iv) cần.
        """
        exc_type = kwargs.get("exc")
        for arg in args[1:]:
            if isinstance(arg, type) and issubclass(arg, BaseException):
                exc_type = arg
        message = args[0] if args else "frappe.throw"
        raise (exc_type or Exception)(message)

    STUB.has_permission = _has_permission
    STUB.throw = _throw
    STUB.set_user = lambda user: STUB.set_user_calls.append(user)
    STUB.generate_hash = lambda length=8: ("h" * (length - 1)) + str(
        len(STUB.enqueue_calls))
    STUB.enqueue = lambda **kwargs: STUB.enqueue_calls.append(kwargs)
    STUB.publish_realtime = lambda event, message=None, user=None, **kw: (
        STUB.realtime_calls.append(
            {"event": event, "message": message, "user": user})
    )


_install_api_stubs()


# ═══════════════════════════════════════════════════════════════════
# Fixture — mirror `_prepare_orchestrator` của base, thêm phần Quotation
# để nhánh `persist=True` (B7) chạy được và ta so được 2 đường.
# ═══════════════════════════════════════════════════════════════════

def _prepare(extra=None):
    """Dựng fixture ĐẦY ĐỦ cho B0→B7, trả orchestrator (persist=True).

    `extra` mặc định = `base.EXTRA` (VAT_RATE, PROFIT_MARGIN, kích thước…) —
    dùng CÙNG bộ tham số với `_params()` để 2 đường so được với nhau.
    """
    orch = base._prepare_orchestrator(base.EXTRA if extra is None else extra)
    # `_reset_stub` xoá data của stub nhưng KHÔNG xoá bộ đếm của ta.
    STUB.enqueue_calls = []
    STUB.realtime_calls = []
    STUB.set_user_calls = []
    STUB.denied = set()

    # B7 (`_recalculate_quotation_totals`) cần Quotation có dòng + hàm tính
    # tổng. Stub base chỉ có {"docstatus": 0} ⇒ dựng thêm tối thiểu.
    row = base.FakeDoc({
        "name": "QI-0001", "rate": 0, "qty": 1, "item_name": "Sản phẩm",
        "precision": (lambda fieldname: 2),
    }, "QI-0001")
    parent = STUB.docs[("Quotation", "QTN-1")]
    parent._data["items"] = [row]
    parent._data["meta"] = _FakeMeta()
    parent._data["set_total_in_words"] = lambda: None

    def _calculate_totals():
        total = 0.0
        for item in parent._data["items"]:
            total += float(item.get("rate") or 0) * float(item.get("qty") or 1)
        parent._data["grand_total"] = total
        parent._data["total"] = total

    parent._data["calculate_taxes_and_totals"] = _calculate_totals
    return orch


def _params(extra=None, **overrides):
    """Params y như client gửi: đúng 5 field + định danh cha."""
    extra = base.EXTRA if extra is None else extra
    params = {
        "al_bom": "BOM-1",
        "al_bom_version": "ALBOMV-1",
        "al_bom_vars": json.dumps({"extra_vars": dict(extra)}),
        "item_code": "",
        "item_name": "Sản phẩm",
        "qty": 1,
        "uom": "Cái",
        "parent": "QTN-1",
        "parenttype": "Quotation",
    }
    params.update(overrides)
    return params


def _preview(extra=None, name="QI-0001", **overrides):
    from alumglass.engine.bom_orchestrator import BomOrchestrator
    return BomOrchestrator(
        quotation_item_name=name, params=_params(extra, **overrides),
        persist=False,
    ).run()


# ═══════════════════════════════════════════════════════════════════
# (i) Preview ⛔ ghi DB — kể cả nhiều lượt với tham số khác nhau
# ═══════════════════════════════════════════════════════════════════

def test_preview_khong_ghi_db_mot_byte_nao():
    """3 lượt preview (tham số khác nhau) ⇒ 0 `set_value`, 0 `commit`."""
    _prepare()
    modified_before = STUB.docs[("Quotation", "QTN-1")]._data.get("modified")
    docs_before = dict(STUB.docs)

    _preview()
    _preview(al_bom_version="ALBOMV-1",
             al_bom_vars=json.dumps({"extra_vars": dict(base.EXTRA, VAT_RATE=0.2)}))
    _preview(al_bom_vars=json.dumps({"extra_vars": dict(base.EXTRA, PROFIT_MARGIN=0.5)}))

    assert STUB.set_value_calls == [], (
        "preview KHÔNG được ghi DB, nhưng đã gọi set_value: %s"
        % (STUB.set_value_calls,))
    assert STUB.commit_count == 0, (
        "preview KHÔNG được commit, nhưng đã commit %d lần" % STUB.commit_count)
    assert set(STUB.docs) == set(docs_before), "preview KHÔNG được tạo/xoá doc nào"
    assert STUB.docs[("Quotation", "QTN-1")]._data.get("modified") == modified_before, (
        "`modified` của Quotation cha ⛔ được nhảy khi preview")


# ═══════════════════════════════════════════════════════════════════
# (ii) Preview TRÙNG TỪNG SỐ với calculate_bom (cùng tham số, cùng fixture)
# ═══════════════════════════════════════════════════════════════════

def test_preview_trung_so_voi_calculate_bom():
    """`persist=False` vs `persist=True` trên cùng fixture ⇒ bằng nhau từng key.

    Đường `persist=True` dùng đúng `BomOrchestrator(...).run()` mà
    `alumglass.api.calculate_bom` gọi (B0→B7).
    """
    orch = _prepare()
    preview = _preview()

    live = orch.run()  # calculate_bom: B0→B7, GHI DB (đối chứng)
    assert STUB.set_value_calls, "đối chứng: đường tính+Lưu PHẢI có ghi DB"
    assert STUB.commit_count == 1, "đối chứng: đường tính+Lưu commit đúng 1 lần"

    for key in ("buckets", "cost_template", "lines", "gia_vat", "gia_ban"):
        assert preview[key] == live[key], (
            "key %r lệch giữa preview và calculate_bom:\n  preview=%r\n  live=%r"
            % (key, preview[key], live[key]))

    # Không được "bằng nhau vì cùng rỗng" — chốt thêm 3 mốc có số thật.
    assert preview["buckets"].get("VL_KINH") == 1200000.0, preview["buckets"]
    assert preview["cost_template"].get("GIA_THANH") == 2400000.0, preview["cost_template"]
    assert len(preview["lines"]) == 2, preview["lines"]

    assert preview["calc_meta"]["preview"] is True
    assert live["calc_meta"]["preview"] is False
    assert preview["calc_meta"]["params_hash"] == live["calc_meta"]["params_hash"], (
        "cùng tham số ⇒ cùng params_hash (preview rồi Lưu phải khớp được)")


# ═══════════════════════════════════════════════════════════════════
# (iii) Dòng MỚI — chạy được, ⛔ tạo dòng, ⛔ ghi DB
# ═══════════════════════════════════════════════════════════════════

def test_dong_moi_preview_chay_duoc_khong_ghi_db():
    """`quotation_item_name=None` + cha thật ⇒ có kết quả, 0 dòng được tạo."""
    _prepare()
    rows_before = len([k for k in STUB.docs if k[0] == "Quotation Item"])

    result = _preview(name=None)

    assert result["buckets"].get("VL_KINH") == 1200000.0, result["buckets"]
    assert len(result["lines"]) == 2
    assert STUB.set_value_calls == []
    assert STUB.commit_count == 0
    rows_after = len([k for k in STUB.docs if k[0] == "Quotation Item"])
    assert rows_after == rows_before, "preview dòng mới KHÔNG được tạo dòng Quotation Item"


def test_api_preview_dong_moi_va_cha_new():
    """API: dòng mới, cha `new-…` ⇒ cần quyền `create` trên Quotation."""
    _prepare()
    result = api.preview_bom("", json.dumps(_params(parent="new-quotation-1")))
    assert result["calc_meta"]["preview"] is True
    assert result["buckets"].get("VL_NHOM") == 1200000.0
    assert STUB.set_value_calls == [], "API preview ⛔ ghi DB"

    # Không có quyền tạo báo giá ⇒ bị chặn, ⛔ không chạy engine.
    STUB.denied = {("Quotation", "create", None)}
    try:
        api.preview_bom("", json.dumps(_params(parent="new-quotation-1")))
    except base.FakeFrappe.PermissionError as exc:
        assert "quyền tạo báo giá" in str(exc)
    else:
        raise AssertionError("thiếu quyền `create` mà vẫn preview được")
    finally:
        STUB.denied = set()

    # API dòng mới trên báo giá ĐÃ LƯU (cha thật) cũng chạy, ⛔ tạo dòng.
    result2 = api.preview_bom("", json.dumps(_params()))
    assert result2["buckets"].get("VL_KINH") == 1200000.0


# ═══════════════════════════════════════════════════════════════════
# (iv) Quyền — client gửi mã BOM/Version không có quyền đọc ⇒ bị chặn
# ═══════════════════════════════════════════════════════════════════

def test_thieu_quyen_doc_bom_client_gui_bi_chan():
    _prepare()
    STUB.denied = {("AL BOM", "read", "BOM-2")}
    try:
        api.preview_bom("QI-0001", json.dumps(_params(al_bom="BOM-2")))
    except base.FakeFrappe.PermissionError as exc:
        assert "AL BOM" in str(exc)
    else:
        raise AssertionError("mã BOM ngoài quyền mà vẫn trả kết quả")

    STUB.denied = {("AL BOM Version", "read", "ALBOMV-9")}
    try:
        api.preview_bom("QI-0001", json.dumps(_params(al_bom_version="ALBOMV-9")))
    except base.FakeFrappe.PermissionError as exc:
        assert "AL BOM Version" in str(exc)
    else:
        raise AssertionError("mã BOM Version ngoài quyền mà vẫn trả kết quả")
    finally:
        STUB.denied = set()

    # Mã KHÔNG tồn tại ⇒ câu người-đọc-được (⛔ 404 tiếng Anh của get_doc).
    original_has_permission = STUB.has_permission

    def _missing_bom(doctype, ptype="read", doc=None, **kwargs):
        if doctype == "AL BOM":
            raise base.FakeFrappe.DoesNotExistError("AL BOM not found")
        return True

    STUB.has_permission = _missing_bom
    try:
        api.preview_bom("QI-0001", json.dumps(_params(al_bom="BOM-KHONG-CO")))
    except base.FakeFrappe.ValidationError as exc:
        assert "Không tìm thấy" in str(exc), str(exc)
    else:
        raise AssertionError("mã BOM không tồn tại mà vẫn trả kết quả")
    finally:
        STUB.has_permission = original_has_permission


def test_thieu_quyen_doc_quotation_bi_chan():
    _prepare()
    STUB.denied = {("Quotation", "read", "QTN-1")}
    try:
        api.preview_bom("QI-0001", json.dumps(_params()))
    except base.FakeFrappe.PermissionError:
        pass
    else:
        raise AssertionError("không có quyền đọc báo giá mà vẫn preview được")
    finally:
        STUB.denied = set()


def test_bao_gia_da_submit_bi_chan():
    """Cha docstatus=1 ⇒ chặn SỚM, ⛔ không đọc/tính."""
    _prepare()
    STUB.docs[("Quotation", "QTN-1")]._data["docstatus"] = 1
    try:
        api.preview_bom("QI-0001", json.dumps(_params()))
    except Exception as exc:  # stub `frappe.throw` ném Exception với câu tiếng Việt
        assert "đã gửi khách" in str(exc), str(exc)
    else:
        raise AssertionError("báo giá đã submit mà vẫn tính lại giá")
    assert STUB.set_value_calls == []


def test_params_hong_tra_cau_nguoi_doc_duoc():
    """JSON hỏng ⇒ ValidationError (417), ⛔ 500/⛔ lộ thông điệp kỹ thuật."""
    _prepare()
    try:
        api.preview_bom("QI-0001", "{khong-phai-json")
    except base.FakeFrappe.ValidationError as exc:
        assert "Tham số tính giá bị hỏng" in str(exc)
        assert "json" not in str(exc).lower(), "⛔ phơi lỗi kỹ thuật của json.loads"
    else:
        raise AssertionError("params hỏng mà không báo lỗi")


# ═══════════════════════════════════════════════════════════════════
# (iv-b) Dòng có `al_bom` nhưng CHƯA pin `al_bom_version` — 2026-11-23
#
# `_estimate_bom_line_count` nhận DICT params ở đường preview, nhưng lại viết
# `qi.al_bom` (chỉ Document mới có) ⇒ AttributeError ⇒ preview 500 đúng ca
# phổ biến nhất: chọn BOM, chưa chọn version.
# ═══════════════════════════════════════════════════════════════════

def _spy_db_get_value():
    """Bọc `frappe.db.get_value` để đếm lượt đọc `AL BOM.current_version`."""
    calls = []
    original = STUB.db.get_value

    def _spy(doctype, name, field, *args, **kwargs):
        calls.append((doctype, name, field))
        return original(doctype, name, field, *args, **kwargs)

    STUB.db.get_value = _spy
    return calls, original


def test_preview_al_bom_chua_pin_version_khong_nem():
    """Params có `al_bom`, `al_bom_version = ""` ⇒ preview chạy SYNC, có kết quả."""
    _prepare()
    calls, original = _spy_db_get_value()
    try:
        result = api.preview_bom(
            "QI-0001", json.dumps(_params(al_bom_version="")))
    finally:
        STUB.db.get_value = original

    assert result["calc_meta"]["preview"] is True, result.get("calc_meta")
    assert result["buckets"].get("VL_KINH") == 1200000.0, result["buckets"]
    assert not result.get("async"), "BOM nhỏ ⇒ phải chạy ĐỒNG BỘ: %r" % (result,)
    assert ("AL BOM", "BOM-1", "current_version") in calls, (
        "version rỗng ⇒ phải resolve `current_version` từ AL BOM, nhưng lời gọi "
        "đọc là: %s" % (calls,))
    assert STUB.set_value_calls == [], "preview vẫn ⛔ ghi DB"


def test_preview_version_da_pin_khong_doc_lai_current_version():
    """Đối chứng dương: version CÓ giá trị ⇒ đi đường cũ, ⛔ đọc current_version."""
    _prepare()
    calls, original = _spy_db_get_value()
    try:
        result = api.preview_bom("QI-0001", json.dumps(_params()))
    finally:
        STUB.db.get_value = original

    assert result["buckets"].get("VL_KINH") == 1200000.0, result["buckets"]
    assert not any(
        call[0] == "AL BOM" and call[2] == "current_version" for call in calls), (
        "version đã pin mà vẫn đọc `current_version` (đường cũ không được chạy): %s"
        % (calls,))


# ═══════════════════════════════════════════════════════════════════
# (vii) `frappe.enqueue` — chữ ký v14/v16 THUẦN, ⛔ `job_name=`
#
# Frappe v16 có thể đã bỏ `job_name`; tham số thừa rơi vào `**kwargs` rồi
# chuyển tiếp vào hàm job ⇒ `TypeError: unexpected keyword argument` ⇒ mọi
# preview/tính giá BOM lớn Failed. Stub dưới đây KHÔNG có `**kwargs` nên
# lời gọi sai chữ ký nổ ngay.
# ═══════════════════════════════════════════════════════════════════

def test_enqueue_khong_truyen_job_name():
    _prepare()
    calls = []

    def _strict_enqueue(method, queue=None, timeout=None, job_id=None,
                        user=None, params=None, qi_name=None):
        calls.append({
            "method": method, "queue": queue, "timeout": timeout,
            "job_id": job_id, "user": user,
            "params": params, "qi_name": qi_name,
        })

    original = STUB.enqueue
    STUB.enqueue = _strict_enqueue
    try:
        preview_response = api._enqueue_preview(_params(), 999)
        qi = STUB.docs[("Quotation Item", "QI-0001")]
        calc_response = api._enqueue_bom_calculation(qi)
    finally:
        STUB.enqueue = original

    assert len(calls) == 2, calls
    assert calls[0]["method"] == "alumglass.api._run_preview_job", calls[0]
    assert calls[1]["method"] == "alumglass.api._run_bom_calculation_job", calls[1]
    assert calls[1]["qi_name"] == "QI-0001", calls[1]
    for call in calls:
        assert call["job_id"], "job_id vẫn phải truyền: %s" % (call,)
    assert preview_response["async"] is True
    assert calc_response["async"] is True


# ═══════════════════════════════════════════════════════════════════
# (v) params_hash — chuẩn hoá sort_keys
# ═══════════════════════════════════════════════════════════════════

def test_params_hash_chuan_hoa():
    from alumglass.engine.bom_orchestrator import compute_params_hash

    vars_a = json.dumps({"extra_vars": {"B": 2, "A": 1}}, sort_keys=True)
    vars_b = '{\n  "extra_vars": {\n    "A": 1,\n    "B": 2\n  }\n}'
    assert compute_params_hash("BOM-1", "V1", "SP", vars_a) == \
        compute_params_hash("BOM-1", "V1", "SP", vars_b), (
        "thứ tự key / thụt lề JSON ⛔ được làm đổi params_hash (sort_keys)")

    vars_c = json.dumps({"extra_vars": {"A": 1, "B": 3}}, sort_keys=True)
    assert compute_params_hash("BOM-1", "V1", "SP", vars_a) != \
        compute_params_hash("BOM-1", "V1", "SP", vars_c), "đổi giá trị ⇒ hash phải đổi"

    assert compute_params_hash("BOM-1", "V1", "SP", vars_a) != \
        compute_params_hash("BOM-2", "V1", "SP", vars_a), "đổi BOM ⇒ hash phải đổi"

    # ⚠ Ghi nhận KHÁC design §8.7: "2400" (chuỗi) và 2400 (số) cho hash KHÁC
    # nhau, vì engine nhận đúng kiểu client gửi và 2 kiểu có thể cho kết quả
    # khác. Ép kiểu ở đây sẽ khiến hash nói "cùng tham số" khi thực ra không.
    number_hash = compute_params_hash("BOM-1", "V1", "SP", {"X": 2400})
    string_hash = compute_params_hash("BOM-1", "V1", "SP", {"X": "2400"})
    assert number_hash != string_hash


def test_calc_meta_doi_khi_vars_doi():
    _prepare()
    a = _preview()
    b = _preview(al_bom_vars=json.dumps({"extra_vars": dict(base.EXTRA, VAT_RATE=0.5)}))
    assert a["calc_meta"]["params_hash"] != b["calc_meta"]["params_hash"]
    assert a["calc_meta"]["computed_at"].endswith("Z")
    assert a["calc_meta"]["engine"] == "alumglass.bom_orchestrator"


# ═══════════════════════════════════════════════════════════════════
# (vi) Nhánh BOM lớn (async) — ⛔ ghi DB, publish ĐÚNG user
# ═══════════════════════════════════════════════════════════════════

def test_async_preview_khong_ghi_db_va_publish_dung_user():
    _prepare()
    params = _params()

    # API chọn nhánh async khi số dòng BOM > ngưỡng.
    from alumglass.api import _enqueue_preview
    response = _enqueue_preview(params, 999)

    assert response["async"] is True
    assert response["job_id"]
    assert STUB.set_value_calls == [], "nhánh BOM lớn ⛔ được ghi status/job id"
    assert STUB.commit_count == 0
    assert len(STUB.enqueue_calls) == 1, STUB.enqueue_calls
    job = STUB.enqueue_calls[0]
    assert job["method"] == "alumglass.api._run_preview_job"
    assert job["params"] == params, "payload chụp params MỘT LẦN lúc enqueue"
    assert job["user"] == "preview-tester@example.com"

    # Job nền: publish CHỈ cho user đã enqueue, kèm params_hash, ⛔ ghi DB.
    result = _preview()
    from alumglass.engine import bom_orchestrator as engine_mod
    original = engine_mod.BomOrchestrator

    class _FakeOrchestrator(object):
        def __init__(self, *args, **kwargs):
            self.kwargs = kwargs

        def run(self):
            assert self.kwargs.get("persist") is False, (
                "job preview PHẢI chạy persist=False")
            return result

    engine_mod.BomOrchestrator = _FakeOrchestrator
    try:
        api._run_preview_job(params, "job-1", "preview-tester@example.com")
    finally:
        engine_mod.BomOrchestrator = original

    assert STUB.set_user_calls == ["preview-tester@example.com"]
    assert STUB.set_value_calls == [], "job nền preview ⛔ ghi DB"
    assert len(STUB.realtime_calls) == 1
    event = STUB.realtime_calls[0]
    assert event["event"] == "alumglass_bom_calc_done"
    assert event["user"] == "preview-tester@example.com", "⛔ broadcast chung"
    assert event["message"]["status"] == "Success"
    assert event["message"]["preview"] is True
    assert event["message"]["params_hash"] == result["calc_meta"]["params_hash"]


# ═══════════════════════════════════════════════════════════════════
# (viii) Sửa tay dòng vật tư (`line_edits`) — SL đồng bộ lại toàn bộ kết quả
# ═══════════════════════════════════════════════════════════════════

def _line(result, slug):
    for line in result.get("lines") or []:
        if line.get("slug") == slug:
            return line
    raise AssertionError("không có dòng %r trong %r" % (slug, result.get("lines")))


def test_preview_line_edits_qty_doi_buckets_cost_template_va_dong():
    """Tăng SL dòng kính ⇒ dòng, bucket VL_KINH, TONG_VL và GIA_BAN đổi theo."""
    _prepare()
    base_res = _preview()
    edited = _preview(line_edits=json.dumps({
        "slug:kinh_tren": {"qty": 4},
    }))
    glass = _line(edited, "kinh_tren")
    assert glass["qty"] == 4, glass
    assert glass["unit_qty"] == 2.0, glass
    assert glass["total_qty"] == 8.0, glass
    assert glass["line_total"] == 2400000.0, glass
    assert edited["buckets"]["VL_KINH"] == 2400000.0, edited["buckets"]
    assert edited["buckets"]["VL_NHOM"] == base_res["buckets"]["VL_NHOM"]
    assert edited["cost_template"]["TONG_VL"] == 3600000.0, edited["cost_template"]
    assert edited["cost_template"]["GIA_BAN"] == 4320000.0, edited["cost_template"]
    assert edited["cost_template"]["GIA_VAT"] == 432000.0, edited["cost_template"]
    assert edited["gia_ban"] == 4320000.0, edited["gia_ban"]
    assert _line(edited, "vien_nhom")["line_total"] == 1200000.0
    assert STUB.set_value_calls == [] and STUB.commit_count == 0


def test_preview_line_edits_truong_hien_thi_khong_doi_gia():
    """Màu/nơi cấp/vị trí/góc cắt/ghi chú chỉ ghi đè chuỗi, ⛔ đổi giá."""
    _prepare()
    base_res = _preview()
    edited = _preview(line_edits=json.dumps({
        "slug:vien_nhom": {
            "color": "  Đen  ",
            "supplier_location": " NCC A ",
            "install_position": "Tầng 2",
            "cut_angle": "45",
            "note": " Ghi chú ",
            "uom": " m ",
        },
    }))
    line = _line(edited, "vien_nhom")
    assert line["color"] == "Đen", line
    assert line["supplier_location"] == "NCC A", line
    assert line["install_position"] == "Tầng 2", line
    assert line["cut_angle"] == "45", line
    assert line["note"] == "Ghi chú", line
    assert line["unit"] == "m", line
    for key in ("buckets", "cost_template", "gia_ban", "gia_vat"):
        assert edited[key] == base_res[key], key
    assert line["line_total"] == _line(base_res, "vien_nhom")["line_total"]

    # Chuỗi rỗng có mặt trong override ⇒ XOÁ giá trị cũ.
    cleared = _preview(line_edits=json.dumps({
        "slug:vien_nhom": {"color": "", "note": "   ", "uom": ""},
    }))
    cleared_line = _line(cleared, "vien_nhom")
    assert cleared_line["color"] == "", cleared_line
    assert cleared_line["note"] == "", cleared_line
    assert cleared_line["unit"] == "", cleared_line
    assert cleared["buckets"] == base_res["buckets"]


def test_preview_line_edits_json_hong_hoac_kieu_sai_bi_bo_qua():
    """JSON hỏng / không phải dict ⇒ bỏ qua êm, kết quả y như không sửa."""
    _prepare()
    base_res = _preview()
    for bad in ("{khong-phai-json", "[]", "123", 123, None):
        result = _preview(line_edits=bad)
        assert result["buckets"] == base_res["buckets"], bad
        assert result["cost_template"] == base_res["cost_template"], bad
        assert STUB.set_value_calls == []


def test_preview_line_edits_khop_idx_va_suy_unit_qty():
    """Khoá `idx:<n>` theo thứ tự dòng; thiếu `unit_qty` ⇒ suy từ tổng cũ."""
    from alumglass.engine.bom_orchestrator import BomOrchestrator
    orch = BomOrchestrator.__new__(BomOrchestrator)
    orch.persist = False
    orch.params = {"line_edits": json.dumps({
        "idx:0": {"qty": 4},
        "idx:1": {"qty": 3},
    })}
    orch.inputs = {}
    orch.row_literals = {}
    orch.bom_result = [
        {"slug": "dong_co_unit", "qty": 2, "unit_qty": 2.5,
         "total_qty": 5, "unit_price": 1000, "line_total": 5000},
        {"slug": "dong_suy_unit", "qty": 2, "unit_qty": "",
         "total_qty": 10, "unit_price": 1000, "line_total": 10000},
    ]
    orch._apply_line_edits()
    first, second = orch.bom_result
    assert first["qty"] == 4 and first["total_qty"] == 10, first
    assert first["line_total"] == 10000, first
    assert second["qty"] == 3 and second["unit_qty"] == 5, second
    assert second["total_qty"] == 15 and second["line_total"] == 15000, second
    assert orch.inputs["dong_suy_unit__total_qty"] == 15
    assert orch.inputs["dong_suy_unit__line_total"] == 15000

    # Thiếu cả unit_qty lẫn total_qty/qty cũ ⇒ fallback unit_qty = 1; SL âm
    # bị chặn về 0.
    orch.params = {"line_edits": json.dumps({
        "slug:dong_moi": {"qty": -3},
        "slug:dong_moi_2": {"qty": 3},
    })}
    orch.bom_result = [
        {"slug": "dong_moi", "qty": 5, "unit_qty": 0, "total_qty": 0,
         "unit_price": 1000, "line_total": 0},
        {"slug": "dong_moi_2", "qty": 0, "total_qty": 0,
         "unit_price": 1000, "line_total": 0},
    ]
    orch._apply_line_edits()
    assert orch.bom_result[0]["qty"] == 0 and orch.bom_result[0]["total_qty"] == 0
    assert orch.bom_result[1]["unit_qty"] == 1 and orch.bom_result[1]["total_qty"] == 3
    assert orch.bom_result[1]["line_total"] == 3000


def test_api_preview_bom_nhan_line_edits_va_khong_doc_cot_db():
    """`preview_bom` nhận `line_edits` trong allowlist; đọc dòng DB ⛔ hỏi cột lạ."""
    _prepare()
    captured = []
    original = STUB.db.get_value

    def _spy(doctype, name, field, *args, **kwargs):
        if doctype == "Quotation Item" and isinstance(field, (list, tuple)):
            captured.append(list(field))
        return original(doctype, name, field, *args, **kwargs)

    STUB.db.get_value = _spy
    try:
        result = api.preview_bom("QI-0001", json.dumps(_params(
            line_edits=json.dumps({"slug:kinh_tren": {"qty": 4}}))))
    finally:
        STUB.db.get_value = original
    assert _line(result, "kinh_tren")["total_qty"] == 8.0, result["lines"]
    assert captured, "phải đọc field của dòng Quotation Item đã lưu"
    assert all("line_edits" not in fields for fields in captured), captured
    assert STUB.set_value_calls == []


def test_async_preview_job_ap_line_edits():
    """Nhánh BOM lớn (async) cũng áp `line_edits` trước B5/B6."""
    _prepare()
    params = _params(
        parent="new-pricing-center",
        line_edits=json.dumps({"slug:kinh_tren": {"qty": 4}}))
    api._run_preview_job(params, "job-line-edits", "tester@example.com")
    event = STUB.realtime_calls[-1]
    assert event["message"]["status"] == "Success", event
    result = event["message"]["result"]
    glass = _line(result, "kinh_tren")
    assert glass["qty"] == 4 and glass["line_total"] == 2400000.0, glass
    assert result["cost_template"]["GIA_BAN"] == 4320000.0, result["cost_template"]


def test_batch_preview_ap_line_edits():
    """`preview_bom_pricing_batch` nhận và áp `line_edits` theo từng dòng."""
    _prepare()
    STUB.utils.cint = lambda value=0: int(value or 0)
    STUB.utils.escape_html = lambda value: str(value or "")
    STUB.utils.flt = lambda value=0, precision=None: float(value or 0)
    STUB.utils.getdate = lambda value: value
    STUB.utils.today = lambda: "2026-12-24"
    from alumglass.api import pricing_center as pc
    rows = [
        {"key": "a", "params": json.dumps(_params(
            parent="new-pricing-center",
            line_edits=json.dumps({"slug:kinh_tren": {"qty": 4}})))},
        {"key": "b", "params": json.dumps(_params(
            parent="new-pricing-center",
            line_edits=json.dumps({"slug:kinh_tren": {"qty": 2}})))},
    ]
    res = pc.preview_bom_pricing_batch(rows=json.dumps(rows))
    out = {item["key"]: item for item in res["results"]}
    assert not out["a"].get("error"), out["a"]
    assert not out["b"].get("error"), out["b"]
    assert _line(out["a"]["result"], "kinh_tren")["total_qty"] == 8.0
    assert out["a"]["result"]["cost_template"]["GIA_BAN"] == 4320000.0
    assert _line(out["b"]["result"], "kinh_tren")["total_qty"] == 4.0
    assert out["b"]["result"]["cost_template"]["GIA_BAN"] == 2880000.0

    # Gọi đơn với params là dict (line_edits là dict) — vẫn giữ nguyên và áp.
    single = pc.preview_bom_pricing(params=dict(
        _params(parent="new-pricing-center"),
        line_edits={"slug:kinh_tren": {"qty": 4}},
    ))
    assert _line(single, "kinh_tren")["total_qty"] == 8.0, single["lines"]
    assert single["cost_template"]["GIA_BAN"] == 4320000.0, single["cost_template"]


def test_async_preview_loi_bao_cau_nguoi_doc_duoc():
    _prepare()
    from alumglass.engine import bom_orchestrator as engine_mod
    original = engine_mod.BomOrchestrator

    class _Boom(object):
        def __init__(self, *args, **kwargs):
            pass

        def run(self):
            raise RuntimeError("stack trace noi bo")

    engine_mod.BomOrchestrator = _Boom
    try:
        api._run_preview_job(_params(), "job-2", "preview-tester@example.com")
    finally:
        engine_mod.BomOrchestrator = original

    assert STUB.set_value_calls == []
    event = STUB.realtime_calls[-1]
    assert event["message"]["status"] == "Failed"
    assert "stack" not in event["message"]["error"].lower(), (
        "⛔ phơi stack trace ra người dùng")
    assert "báo quản trị" in event["message"]["error"] or \
        "thử lại" in event["message"]["error"]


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
            print("        " + traceback.format_exc().strip().replace("\n", "\n        "))
            failed.append(name)
    print("\n" + "=" * 60)
    print("  TOTAL: %d  PASS: %d  FAIL: %d" % (len(funcs), passed, len(failed)))
    if failed:
        print("  FAILED: %s" % (failed,))
        sys.exit(1)
    print("  ALL TESTS PASSED")


if __name__ == "__main__":
    _main()
