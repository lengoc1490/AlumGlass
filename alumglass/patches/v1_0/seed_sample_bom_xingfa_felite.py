"""v1_0 (post_model_sync) — tạo 30 mẫu BOM hệ Xingfa từ bom-xingfa-felite.md.

Chạy SAU `import_sample_master_data` + `seed_sample_bom_example`. Idempotent,
logic ở `alumglass.setup.sample_bom_xingfa_felite`.
"""

import frappe

from alumglass.setup import sample_bom_xingfa_felite


def execute():
    print("v1_0 — tạo mẫu BOM hệ Xingfa (bom-xingfa-felite.md)")
    stats = sample_bom_xingfa_felite.seed_sample_bom_xingfa_felite(
        commit=False)
    print(
        "  · Tạo mới %d, cập nhật %d, bỏ qua %d"
        % (len(stats.get("created") or []),
           len(stats.get("updated") or []),
           len(stats.get("skipped") or []))
    )
    frappe.db.commit()
    print("v1_0 — xong mẫu BOM hệ Xingfa")
