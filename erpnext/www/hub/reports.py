import os

import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, _report_key(frappe.form_dict), "Reports")
	# Reuse the desk Financial Explorer code as-is so both always show the same numbers
	path = frappe.get_app_path("erpnext", "accounts", "page", "fs_explorer", "fs_explorer.js")
	with open(path, encoding="utf-8") as f:
		context.fsx_js = f.read()
	context.fsx_mtime = int(os.path.getmtime(path))
	return context


def _report_key(q):
	"""Which Reports item in the side menu is open (the Explorer's own rule in render_nav)."""
	if q.get("report"):
		return "r-pm" if q.get("report") == "purchase_months" else "r-sm"
	if q.get("account_type") or q.get("party_type") or q.get("party"):
		payable = q.get("account_type") == "Payable" or (not q.get("account_type") and q.get("party_type") == "Supplier")
		return "r-ap" if payable else "r-ar"
	return "r-pl" if q.get("fs") == "pl" else "r-bs"
