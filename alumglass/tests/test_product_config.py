"""Test THUẦN cho B8/Đ1 — API "Cấu hình sản phẩm" (chỉ đọc).

Kiểm các điều bắt buộc của thiết kế:
  1. Đủ dữ liệu ⇒ 6 khối `ok=True`, `link` đúng route Desk, nhãn ưu tiên TÊN.
  2. Một khối thiếu bản ghi ⇒ CHỈ khối đó `ok=False` + câu tiếng Việt; khối
     khác còn nguyên.
  3. Một khối ném exception ⇒ không ném ra ngoài, khối khác còn nguyên.
  4. `error` ⛔ KHÔNG chứa traceback / tên exception / đường dẫn tệp.
  5. Dữ liệu ĐỘNG từ metadata AL BOM/DocType: đổi metadata ⇒ đổi khối/nhãn
     mà ⛔ sửa mã; trường Link hiện TÊN người đọc; biến của BOM đủ thông tin
     (nhóm, nhãn, tên, kiểu, bắt buộc, mặc định, nguồn) và báo rõ khi thiếu.

Chạy:
    cd ~/myfrappe/apps/alumglass
    PYTHONPATH=~/myfrappe/apps/formula_builder python3 \
        alumglass/tests/test_product_config.py
"""

import copy
import glob
import importlib.util
import json
import os
import sys
import types
import unittest

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if _APP_ROOT not in sys.path:
	sys.path.insert(0, _APP_ROOT)

_API_REL = "alumglass/api/product_config.py"
_API_MOD = "alumglass.api.product_config"

WHITELISTED = []


# ══════════════════════════════════════════════════════════════════════
# Metadata DocType thật trong app (đọc từ JSON để test đúng metadata)
# ══════════════════════════════════════════════════════════════════════
_DOCTYPE_META = None


def _repo_meta_map():
	global _DOCTYPE_META
	if _DOCTYPE_META is None:
		_DOCTYPE_META = {}
		pattern = os.path.join(_APP_ROOT, "alumglass", "**", "*.json")
		for path in glob.glob(pattern, recursive=True):
			try:
				with open(path, encoding="utf-8") as fh:
					data = json.load(fh)
			except Exception:
				continue
			if isinstance(data, dict) and data.get("doctype") == "DocType" and data.get("name"):
				_DOCTYPE_META[data["name"]] = data
	return _DOCTYPE_META


def _meta_copy(doctype):
	return copy.deepcopy(_repo_meta_map()[doctype])


# ══════════════════════════════════════════════════════════════════════
# Stub frappe
# ══════════════════════════════════════════════════════════════════════
class _Stop(Exception):
	"""Đại diện `frappe.throw` — chỉ để test thấy đã chặn."""


class _Doc(dict):
	def __getattr__(self, item):
		try:
			return self[item]
		except KeyError:
			raise AttributeError(item)


class _FakeDB:
	def __init__(self, state):
		self.state = state

	def exists(self, doctype, name=None):
		records = self.state["records"].get(doctype) or {}
		return name in records

	def get_value(self, doctype, name, fieldname=None, *args, **kwargs):
		record = (self.state["records"].get(doctype) or {}).get(name)
		if record is None:
			return None
		if isinstance(fieldname, (list, tuple)):
			return {fn: record.get(fn) for fn in fieldname}
		return record.get(fieldname)


class _FakeFrappe(types.ModuleType):
	def __init__(self, state):
		super().__init__("frappe")
		self.__path__ = []
		self.state = state
		self.db = _FakeDB(state)
		self.utils = types.SimpleNamespace(now=lambda: "2026-11-27 16:00:00")
		# `from frappe import _` cần thuộc tính này trên module.
		self._ = self._translate

	def _translate(self, message, *args, **kwargs):
		return message

	def whitelist(self, *args, **kwargs):
		def decorator(fn):
			WHITELISTED.append(fn.__name__)
			return fn

		return decorator

	def get_meta(self, doctype=None, *args, **kwargs):
		overrides = self.state.get("meta") or {}
		if doctype in overrides:
			data = overrides[doctype]
			return _Doc(data) if isinstance(data, dict) else data
		data = _repo_meta_map().get(doctype)
		return _Doc(data) if data else None

	def get_doc(self, doctype, name=None, *args, **kwargs):
		key = (doctype, name)
		if key in self.state["raise_on"]:
			raise self.state["raise_on"][key]
		record = (self.state["records"].get(doctype) or {}).get(name)
		if record is None:
			raise RuntimeError("record not found: %s %s" % (doctype, name))
		return _Doc(record)

	def has_permission(self, doctype, ptype="read", doc=None, *args, **kwargs):
		allowed = self.state["allowed"].get(doctype, True)
		if callable(allowed):
			return allowed(doc)
		return allowed

	def log_error(self, message, title=None):
		self.state["logs"].append((message, title))

	def get_traceback(self):
		return (
			"Traceback (most recent call last):\n"
			'  File "/home/nxc/site/apps/alumglass/x.py", line 3\n'
			"ZeroDivisionError: division by zero"
		)

	def throw(self, message, exc=None, title=None):
		raise _Stop(message)


def _build_state(records, allowed=None, raise_on=None, meta=None):
	return {
		"records": records,
		"allowed": allowed or {},
		"raise_on": raise_on or {},
		"logs": [],
		"meta": meta or {},
	}


def _full_records():
	return {
		"AL BOM": {
			"BOM-1": {
				"name": "BOM-1",
				"bom_name": "Cửa đi 2 cánh",
				"bom_code": "BOM-1",
				"is_active": 1,
				"product_type": "DOOR",
				"brand": "XINGFA",
				"profile_system": "PS-1",
				"variable_set": "VAR-1",
				"variable_profile": "PROF-1",
				"default_accessory_set": "ACC-1",
				"default_cost_template": "CT-1",
				"items": [
					{"item_rule": "RULE-1"},
					{"item_rule": "RULE-2"},
					{"item_rule": ""},
				],
			},
		},
		"AL Product Type": {
			"DOOR": {
				"name": "DOOR",
				"type_code": "DOOR",
				"type_name": "Cửa đi",
			},
		},
		"AL Profile System": {
			"PS-1": {
				"name": "PS-1",
				"system_code": "PS-1",
				"system_name": "Xingfa 55",
				"is_active": 1,
				"system_variables": [
					{"variable": "VAR_A", "value": "2400", "is_active": 1},
				],
			},
		},
		"AL Accessory Set": {
			"ACC-1": {
				"name": "ACC-1",
				"set_name": "Bộ phụ kiện cửa đi",
				"set_code": "ACC-1",
				"variable_set": "VAR-1",
				"variable_profile": "PROF-1",
				"items": [{}, {}],
			},
		},
		"AL Variable Set": {
			"VAR-1": {
				"name": "VAR-1",
				"set_name": "Biến cửa đi",
				"set_code": "VAR-1",
				"items": [
					{
						"variable": "VAR_A",
						"var_label": "Chiều rộng",
						"var_type": "Float",
						"default_value": "",
						"is_required": 1,
						"sort_order": 1,
					},
					{
						"variable": "VAR_B",
						"var_label": "Màu",
						"var_type": "Select",
						"default_value": "Trắng",
						"is_required": 0,
						"sort_order": 2,
					},
				],
			},
		},
		"AL Variable Library": {
			"VAR_A": {
				"name": "VAR_A",
				"var_name": "VAR_A",
				"var_label": "Chiều rộng",
				"var_type": "Float",
				"group_label": "Kích thước",
				"default_value": "2000",
				"description": "Chiều rộng cửa",
				"source_doctype": "AL Bom Item",
				"source_field": "width",
				"link_doctype": "",
				"select_options": "",
				"is_system": 0,
			},
			"VAR_B": {
				"name": "VAR_B",
				"var_name": "VAR_B",
				"var_label": "Màu",
				"var_type": "Select",
				"group_label": "Phụ kiện",
				"default_value": "Đen",
				"select_options": "Đen\nTrắng",
				"is_system": 0,
			},
		},
		"AL Cost Template": {
			"CT-1": {
				"name": "CT-1",
				"template_name": "Mẫu giá cửa đi",
				"template_code": "CT-1",
				"variable_profile": "PROF-1",
				"items": [{}],
			},
		},
		"AL Variable Profile": {
			"PROF-1": {
				"name": "PROF-1",
				"profile_name": "Hồ sơ cửa đi",
				"profile_code": "PROF-1",
				"rules": [{}, {}],
			},
		},
		"AL Rule": {
			"RULE-1": {
				"name": "RULE-1",
				"rule_name": "Số bản lề theo chiều cao",
				"rule_code": "RULE-1",
			},
			"RULE-2": {
				"name": "RULE-2",
				"rule_name": "Hệ số nhân công theo độ cao",
				"rule_code": "RULE-2",
			},
		},
	}


def _load(state):
	saved = {}
	for name in ("frappe", _API_MOD):
		saved[name] = sys.modules.get(name)
	sys.modules["frappe"] = _FakeFrappe(state)
	sys.modules.pop(_API_MOD, None)
	spec = importlib.util.spec_from_file_location(_API_MOD, os.path.join(_APP_ROOT, _API_REL))
	module = importlib.util.module_from_spec(spec)
	spec.loader.exec_module(module)
	return module, saved


def _restore(saved):
	for name, old in saved.items():
		if old is None:
			sys.modules.pop(name, None)
		else:
			sys.modules[name] = old


class _Base(unittest.TestCase):
	def run_api(
		self, records=None, allowed=None, raise_on=None, docname="BOM-1", doctype=None, meta=None
	):
		state = _build_state(records or _full_records(), allowed, raise_on, meta)
		module, saved = _load(state)
		self.addCleanup(_restore, saved)
		result = module.get_product_config(doctype=doctype, docname=docname)
		return result, state

	@staticmethod
	def by_key(result):
		return {block["key"]: block for block in result["blocks"]}

	@staticmethod
	def field_by_name(block, fieldname):
		for field in block.get("fields") or []:
			if field.get("fieldname") == fieldname:
				return field
		return None


class TestFullConfig(_Base):
	def test_du_6_khoi_va_deu_ok(self):
		result, _ = self.run_api()
		self.assertTrue(result["ok"])
		self.assertEqual(len(result["blocks"]), 6)
		# Thứ tự khối đi theo đúng thứ tự field trong section cấu hình của AL BOM.
		self.assertEqual(
			[block["key"] for block in result["blocks"]],
			["product", "variable_set", "accessory_set", "variable_profile",
			 "cost_template", "rules"],
		)
		for block in result["blocks"]:
			self.assertTrue(block["ok"], "%s phải ok" % block["key"])
			self.assertEqual(block["error"], "", block["key"])

	def test_link_dung_route_desk(self):
		result, _ = self.run_api()
		blocks = self.by_key(result)
		expected = {
			"product": "/app/al-bom/BOM-1",
			"accessory_set": "/app/al-accessory-set/ACC-1",
			"variable_set": "/app/al-variable-set/VAR-1",
			"cost_template": "/app/al-cost-template/CT-1",
			"variable_profile": "/app/al-variable-profile/PROF-1",
			"rules": "/app/al-rule/RULE-1",
		}
		for key, link in expected.items():
			self.assertEqual(blocks[key]["link"], link, key)

	def test_uu_tien_ten_kem_ma(self):
		result, _ = self.run_api()
		blocks = self.by_key(result)
		self.assertEqual(blocks["product"]["label"], "Cửa đi 2 cánh")
		self.assertEqual(blocks["product"]["code"], "BOM-1")
		self.assertEqual(blocks["cost_template"]["label"], "Mẫu giá cửa đi")
		self.assertEqual(blocks["variable_profile"]["label"], "Hồ sơ cửa đi")

	def test_detail_dem_dong(self):
		result, _ = self.run_api()
		blocks = self.by_key(result)
		self.assertEqual(blocks["product"]["detail"], "3 dòng vật tư")
		self.assertEqual(blocks["variable_set"]["detail"], "2 biến")
		self.assertEqual(blocks["variable_profile"]["detail"], "2 luật lọc biến")

	def test_quy_tac_co_nhieu_muc_va_link_tung_muc(self):
		result, _ = self.run_api()
		rules = self.by_key(result)["rules"]
		self.assertTrue(rules["ok"])
		self.assertEqual(len(rules["children"]), 2)
		self.assertEqual(
			[c["label"] for c in rules["children"]],
			["Số bản lề theo chiều cao", "Hệ số nhân công theo độ cao"],
		)
		self.assertEqual(rules["children"][1]["link"], "/app/al-rule/RULE-2")
		self.assertIn("đang dùng", rules["detail"])

	def test_khong_co_quy_tac_la_trang_thai_hop_le(self):
		records = _full_records()
		records["AL BOM"]["BOM-1"]["items"] = [{"item_rule": ""}]
		result, _ = self.run_api(records=records)
		rules = self.by_key(result)["rules"]
		self.assertTrue(rules["ok"], "không dùng quy tắc KHÔNG phải lỗi")
		self.assertEqual(rules["link"], "")
		self.assertIn("không dùng", rules["detail"])
		self.assertIn("quy tắc", rules["detail"])

	def test_san_pham_ngung_dung_duoc_bao(self):
		records = _full_records()
		records["AL BOM"]["BOM-1"]["is_active"] = 0
		result, _ = self.run_api(records=records)
		self.assertIn("ngừng dùng", self.by_key(result)["product"]["detail"])

	def test_thieu_ten_thi_dung_ma(self):
		records = _full_records()
		records["AL BOM"]["BOM-1"]["bom_name"] = ""
		result, _ = self.run_api(records=records)
		block = self.by_key(result)["product"]
		self.assertEqual(block["label"], "BOM-1")
		self.assertEqual(block["code"], "BOM-1")

	def test_api_duoc_whitelist(self):
		self.run_api()
		self.assertIn("get_product_config", WHITELISTED)


class TestFieldsAndLinks(_Base):
	def test_truong_san_pham_lay_nhan_tu_meta_va_ten_link(self):
		result, _ = self.run_api()
		product = self.by_key(result)["product"]
		product_type = self.field_by_name(product, "product_type")
		self.assertIsNotNone(product_type)
		self.assertEqual(product_type["label"], "Loại sản phẩm")
		self.assertEqual(product_type["display"], "Cửa đi")
		self.assertEqual(product_type["code"], "DOOR")
		self.assertEqual(product_type["link"], "/app/al-product-type/DOOR")
		self.assertIn("Cửa đi", product_type["hover_title"])

		profile_system = self.field_by_name(product, "profile_system")
		self.assertEqual(profile_system["label"], "Hệ nhôm")
		self.assertEqual(profile_system["display"], "Xingfa 55")
		self.assertEqual(profile_system["link"], "/app/al-profile-system/PS-1")

		is_active = self.field_by_name(product, "is_active")
		self.assertEqual(is_active["label"], "Đang dùng?")
		self.assertEqual(is_active["display"], "Có")

	def test_truong_an_va_nut_khong_hien(self):
		result, _ = self.run_api()
		product = self.by_key(result)["product"]
		names = [field["fieldname"] for field in product.get("fields") or []]
		self.assertNotIn("requires_approval_for_new_version", names)
		self.assertNotIn("create_new_version_btn", names)
		self.assertNotIn("items", names)

	def test_bang_dong_vat_tu_lay_cot_tu_meta(self):
		result, _ = self.run_api()
		product = self.by_key(result)["product"]
		tables = product.get("tables") or []
		self.assertEqual(len(tables), 1)
		table = tables[0]
		self.assertEqual(table["fieldname"], "items")
		self.assertEqual(table["label"], "Dòng vật tư")
		self.assertEqual(len(table["rows"]), 3)
		labels = [column["label"] for column in table["columns"]]
		self.assertIn("Mã dòng", labels)
		self.assertIn("Công thức rộng", labels)
		row_fields = {f["fieldname"]: f for f in table["rows"][0]["fields"]}
		self.assertEqual(row_fields["item_rule"]["label"], "Quy tắc chọn mã")
		self.assertEqual(row_fields["item_rule"]["display"], "Số bản lề theo chiều cao")
		self.assertEqual(row_fields["item_rule"]["link"], "/app/al-rule/RULE-1")

	def test_bang_dong_vat_tu_doi_theo_meta(self):
		meta = {"AL Bom Item": _meta_copy("AL Bom Item")}
		for field in meta["AL Bom Item"]["fields"]:
			if field.get("fieldname") == "slug":
				field["label"] = "Mã dòng mới"
		result, _ = self.run_api(meta=meta)
		product = self.by_key(result)["product"]
		labels = [c["label"] for c in product["tables"][0]["columns"]]
		self.assertIn("Mã dòng mới", labels)


class TestVariables(_Base):
	def test_bien_cua_bom_du_thong_tin_va_nguon(self):
		result, _ = self.run_api()
		block = self.by_key(result)["variable_set"]
		variables = block.get("variables") or []
		self.assertEqual(len(variables), 2)
		self.assertEqual([v["var_name"] for v in variables], ["VAR_A", "VAR_B"])

		var_a = variables[0]
		self.assertEqual(var_a["label"], "Chiều rộng")
		self.assertEqual(var_a["group"], "Kích thước")
		self.assertEqual(var_a["var_type"], "Float")
		self.assertTrue(var_a["required"])
		# Hệ nhôm ghi đè giá trị mặc định của Thư viện biến (2400 > 2000).
		self.assertEqual(str(var_a["default_value"]), "2400")
		self.assertEqual(var_a["value_source"], "Hệ nhôm")
		self.assertIn("Công thức rộng", var_a["source_note"])
		self.assertEqual(var_a["link"], "/app/al-variable-library/VAR_A")
		self.assertEqual(var_a["error"], "")

		var_b = variables[1]
		self.assertEqual(var_b["label"], "Màu")
		self.assertEqual(var_b["group"], "Phụ kiện")
		self.assertEqual(var_b["var_type"], "Select")
		self.assertFalse(var_b["required"])
		# Bộ biến ghi đè Thư viện biến (Trắng > Đen).
		self.assertEqual(var_b["default_value"], "Trắng")
		self.assertEqual(var_b["value_source"], "Bộ biến")
		self.assertEqual(var_b["link"], "/app/al-variable-library/VAR_B")

	def test_bien_thu_vien_bi_xoa_bao_loi_khong_bia(self):
		records = _full_records()
		records["AL Variable Set"]["VAR-1"]["items"].append(
			{"variable": "VAR-GHOST", "var_label": "Biến mất", "is_required": 0, "sort_order": 3}
		)
		result, _ = self.run_api(records=records)
		variables = self.by_key(result)["variable_set"]["variables"]
		ghost = [v for v in variables if v["var_name"] == "VAR-GHOST"][0]
		self.assertEqual(ghost["label"], "Biến mất")
		self.assertIn("Không đọc được biến", ghost["error"])
		self.assertIn("xoá", ghost["error"])
		self.assertEqual(ghost["default_value"], "")
		self.assertEqual(ghost["value_source"], "")

	def test_dong_bien_chua_chon_bi_en(self):
		records = _full_records()
		records["AL Variable Set"]["VAR-1"]["items"] = [
			{"variable": "", "var_label": "Dòng trống", "is_required": 0}
		]
		result, _ = self.run_api(records=records)
		variables = self.by_key(result)["variable_set"]["variables"]
		self.assertEqual(len(variables), 1)
		self.assertEqual(variables[0]["label"], "Dòng trống")
		self.assertIn("chưa chọn biến", variables[0]["error"])

	def test_bom_chua_gan_bo_bien_la_trang_thai_chua_gan(self):
		records = _full_records()
		records["AL BOM"]["BOM-1"].pop("variable_set")
		records["AL Accessory Set"]["ACC-1"].pop("variable_set")
		result, _ = self.run_api(records=records)
		block = self.by_key(result)["variable_set"]
		self.assertEqual(block["state"], "empty")
		self.assertIn("chưa gắn", block["error"])
		self.assertNotIn("variables", block)

	def test_bo_bien_rong_thi_bao_rong(self):
		records = _full_records()
		records["AL Variable Set"]["VAR-1"]["items"] = []
		result, _ = self.run_api(records=records)
		block = self.by_key(result)["variable_set"]
		self.assertTrue(block["ok"])
		self.assertEqual(block["variables"], [])
		self.assertEqual(block["detail"], "0 biến")


class TestDynamicMetadata(_Base):
	def test_doi_nhan_field_alo_bom_doi_tieu_de_khoi(self):
		meta = {"AL BOM": _meta_copy("AL BOM")}
		for field in meta["AL BOM"]["fields"]:
			if field.get("fieldname") == "variable_set":
				field["label"] = "Bộ biến động"
		result, _ = self.run_api(meta=meta)
		self.assertEqual(self.by_key(result)["variable_set"]["title"], "Bộ biến động")

	def test_them_field_link_vao_section_cau_hinh_sinh_them_khoi(self):
		meta = {"AL BOM": _meta_copy("AL BOM")}
		fields = meta["AL BOM"]["fields"]
		insert_at = len(fields)
		for idx, field in enumerate(fields):
			if field.get("fieldname") == "default_cost_template":
				insert_at = idx + 1
				break
		fields.insert(
			insert_at,
			{
				"fieldname": "extra_set",
				"fieldtype": "Link",
				"label": "Bộ phụ kiện dự phòng",
				"options": "AL Accessory Set",
			},
		)
		records = _full_records()
		records["AL BOM"]["BOM-1"]["extra_set"] = "ACC-1"
		result, _ = self.run_api(records=records, meta=meta)
		block = self.by_key(result).get("extra_set")
		self.assertIsNotNone(block, "field Link mới trong section phải thành khối mới")
		self.assertEqual(block["title"], "Bộ phụ kiện dự phòng")
		self.assertTrue(block["ok"])
		self.assertEqual(block["link"], "/app/al-accessory-set/ACC-1")

	def test_bo_field_khoi_meta_thi_khong_con_khoi(self):
		meta = {"AL BOM": _meta_copy("AL BOM")}
		meta["AL BOM"]["fields"] = [
			f for f in meta["AL BOM"]["fields"] if f.get("fieldname") != "default_cost_template"
		]
		result, _ = self.run_api(meta=meta)
		self.assertNotIn("cost_template", self.by_key(result))
		self.assertEqual(len(result["blocks"]), 5)


class TestBlockIsolation(_Base):
	def test_thieu_ban_ghi_chi_hong_mot_khoi(self):
		records = _full_records()
		del records["AL Cost Template"]["CT-1"]
		result, _ = self.run_api(records=records)
		blocks = self.by_key(result)
		self.assertFalse(blocks["cost_template"]["ok"])
		self.assertIn(blocks["cost_template"]["title"].lower(), blocks["cost_template"]["error"])
		self.assertIn("xoá", blocks["cost_template"]["error"])
		for key in ("product", "accessory_set", "variable_set", "variable_profile", "rules"):
			self.assertTrue(blocks[key]["ok"], key)
		# Trang vẫn coi sản phẩm đọc được.
		self.assertTrue(result["ok"])

	def test_mot_khoi_nem_loi_khong_lam_hong_trang(self):
		state = _build_state(
			_full_records(), raise_on={("AL Variable Profile", "PROF-1"): RuntimeError("boom")}
		)
		module, saved = _load(state)
		self.addCleanup(_restore, saved)
		result = module.get_product_config(docname="BOM-1")
		blocks = self.by_key(result)
		self.assertFalse(blocks["variable_profile"]["ok"])
		for key in ("product", "accessory_set", "variable_set", "cost_template", "rules"):
			self.assertTrue(blocks[key]["ok"], key)
		self.assertTrue(state["logs"], "lỗi phải được ghi log ở server")

	def test_khoi_quy_tac_doc_duoc_thi_state_ok(self):
		"""Đối chứng âm: khối quy tắc đọc được ⛔ được mang state 'error'."""
		result, _ = self.run_api()
		block = self.by_key(result)["rules"]
		self.assertTrue(block["ok"])
		self.assertEqual(block["state"], "ok")
		self.assertEqual(block["error"], "")

	def test_khoi_chua_gan_la_trang_thai_rieng(self):
		"""Chưa gắn ⛔ phải giống "không đọc được": có việc phải làm, không phải sự cố."""
		records = _full_records()
		records["AL BOM"]["BOM-1"].pop("default_accessory_set")
		result, _ = self.run_api(records=records)
		block = self.by_key(result)["accessory_set"]
		self.assertEqual(block["state"], "empty")
		self.assertIn("chưa gắn", block["error"])
		self.assertTrue(block["fix_link"].endswith("/BOM-1"),
		                "phải có đường mở sản phẩm để gắn")

	def test_ban_ghi_bi_xoa_la_loi_doc(self):
		"""(đối chứng âm) Liên kết trỏ bản ghi đã xoá ⇒ state='error', ⛔ 'empty'."""
		records = _full_records()
		del records["AL Cost Template"]["CT-1"]
		result, _ = self.run_api(records=records)
		block = self.by_key(result)["cost_template"]
		self.assertEqual(block["state"], "error")
		self.assertIn("xoá", block["error"])

	def test_san_pham_ngung_dung_bao_cam(self):
		records = _full_records()
		records["AL BOM"]["BOM-1"]["is_active"] = 0
		result, _ = self.run_api(records=records)
		block = self.by_key(result)["product"]
		self.assertEqual(block["state"], "warning")
		self.assertIn("ngừng dùng", block["detail"])

	def test_khong_co_quyen_chi_hong_khoi_do(self):
		result, _ = self.run_api(allowed={"AL Accessory Set": False})
		blocks = self.by_key(result)
		self.assertTrue(blocks["product"]["ok"])
		self.assertFalse(blocks["accessory_set"]["ok"])
		self.assertIn("quyền", blocks["accessory_set"]["error"])
		self.assertTrue(blocks["variable_set"]["ok"])

	def test_khong_doc_duoc_san_pham_thi_noi_ro_phu_thuoc(self):
		result, _ = self.run_api(docname="BOM-MAT")
		self.assertFalse(result["ok"])
		blocks = self.by_key(result)
		self.assertFalse(blocks["product"]["ok"])
		for key, block in blocks.items():
			self.assertFalse(block["ok"], key)
		self.assertIn("không đọc được sản phẩm", blocks["accessory_set"]["error"])

	def test_doctype_khac_bi_chan(self):
		state = _build_state(_full_records())
		module, saved = _load(state)
		self.addCleanup(_restore, saved)
		with self.assertRaises(_Stop):
			module.get_product_config(doctype="Item", docname="ITEM-1")

	def test_thieu_docname_bi_chan(self):
		state = _build_state(_full_records())
		module, saved = _load(state)
		self.addCleanup(_restore, saved)
		with self.assertRaises(_Stop):
			module.get_product_config(docname="")


class TestUxLabels(_Base):
	def test_select_hien_nhan_tieng_viet_va_giu_value_goc(self):
		records = _full_records()
		records["AL BOM"]["BOM-1"]["items"][0]["item_selection_mode"] = "Fixed"
		records["AL BOM"]["BOM-1"]["items"][1]["item_selection_mode"] = "Rule"
		result, _ = self.run_api(records=records)
		table = self.by_key(result)["product"]["tables"][0]
		row0 = {f["fieldname"]: f for f in table["rows"][0]["fields"]}
		row1 = {f["fieldname"]: f for f in table["rows"][1]["fields"]}
		mode0 = row0["item_selection_mode"]
		mode1 = row1["item_selection_mode"]
		self.assertEqual(mode0["label"], "Cách chọn mã")
		self.assertEqual(mode0["value"], "Fixed")
		self.assertEqual(mode0["display"], "Cố định")
		self.assertEqual(mode1["value"], "Rule")
		self.assertEqual(mode1["display"], "Theo quy tắc")
		self.assertNotIn("Fixed", mode0["display"])
		self.assertNotIn("Rule", mode1["display"])

	def test_truong_thieu_nhan_khong_phoi_fieldname(self):
		meta = {
			"AL BOM": _meta_copy("AL BOM"),
			"AL Bom Item": _meta_copy("AL Bom Item"),
		}
		for field in meta["AL BOM"]["fields"]:
			if field.get("fieldname") == "brand":
				field["label"] = ""
		for field in meta["AL Bom Item"]["fields"]:
			if field.get("fieldname") == "slug":
				field["label"] = ""
		result, _ = self.run_api(meta=meta)
		product = self.by_key(result)["product"]
		brand = self.field_by_name(product, "brand")
		self.assertEqual(brand["label"], "")
		self.assertNotEqual(brand["label"], "brand")
		table = product["tables"][0]
		slug_column = [c for c in table["columns"] if c["fieldname"] == "slug"][0]
		self.assertEqual(slug_column["label"], "")
		self.assertNotEqual(slug_column["label"], "slug")
		row0 = {f["fieldname"]: f for f in table["rows"][0]["fields"]}
		self.assertEqual(row0["slug"]["label"], "")

	def test_cau_loi_khong_lo_ten_doctype(self):
		state = _build_state(_full_records())
		module, saved = _load(state)
		self.addCleanup(_restore, saved)
		with self.assertRaises(_Stop) as ctx:
			module.get_product_config(doctype="Item", docname="ITEM-1")
		self.assertNotIn("AL BOM", str(ctx.exception))

	def test_thieu_nhan_khoi_cau_hinh_dung_tu_chung(self):
		meta = {"AL BOM": _meta_copy("AL BOM")}
		for field in meta["AL BOM"]["fields"]:
			if field.get("fieldname") == "variable_set":
				field["label"] = ""
		records = _full_records()
		records["AL BOM"]["BOM-1"].pop("variable_set")
		records["AL Accessory Set"]["ACC-1"].pop("variable_set")
		result, _ = self.run_api(records=records, meta=meta)
		block = self.by_key(result)["variable_set"]
		self.assertEqual(block["title"], "Cấu hình")
		self.assertTrue(block["error"].startswith("Sản phẩm chưa gắn cấu hình."))
		self.assertNotIn("AL Variable Set", block["error"])
		self.assertNotIn("variable_set", block["error"])

	def test_kieu_bien_co_nhan_tieng_viet(self):
		result, _ = self.run_api()
		variables = self.by_key(result)["variable_set"]["variables"]
		var_a = [v for v in variables if v["var_name"] == "VAR_A"][0]
		var_b = [v for v in variables if v["var_name"] == "VAR_B"][0]
		self.assertEqual(var_a["var_type"], "Float")
		self.assertEqual(var_a["type_label"], "Số thực")
		self.assertEqual(var_b["var_type"], "Select")
		self.assertEqual(var_b["type_label"], "Danh sách chọn")


class TestNoTracebackLeak(_Base):
	def _all_errors(self, result):
		messages = []
		for block in result["blocks"]:
			if block["error"]:
				messages.append(block["error"])
			for child in block.get("children") or []:
				if child.get("error"):
					messages.append(child["error"])
			for variable in block.get("variables") or []:
				if variable.get("error"):
					messages.append(variable["error"])
		return messages

	def test_exception_khong_lo_traceback(self):
		state = _build_state(
			_full_records(),
			raise_on={("AL Variable Profile", "PROF-1"): ZeroDivisionError("division by zero")},
		)
		module, saved = _load(state)
		self.addCleanup(_restore, saved)
		result = module.get_product_config(docname="BOM-1")
		messages = self._all_errors(result)
		self.assertTrue(messages)
		for message in messages:
			for forbidden in (
				"Traceback",
				"ZeroDivisionError",
				"division by",
				".py",
				"/home/",
				"RuntimeError",
			):
				self.assertNotIn(forbidden, message)

	def test_ban_ghi_bi_xoa_khong_lo_ma_loi(self):
		records = _full_records()
		del records["AL Rule"]["RULE-2"]
		result, _ = self.run_api(records=records)
		messages = self._all_errors(result)
		self.assertTrue(messages)
		for message in messages:
			for forbidden in ("Traceback", "DoesNotExistError", "None", ".py", "/home/"):
				self.assertNotIn(forbidden, message)

	def test_cau_loi_la_tieng_viet(self):
		records = _full_records()
		del records["AL Accessory Set"]["ACC-1"]
		result, _ = self.run_api(records=records)
		messages = self._all_errors(result)
		self.assertTrue(messages)
		self.assertTrue(any("Không đọc được" in m for m in messages))


if __name__ == "__main__":
	unittest.main(verbosity=2)
