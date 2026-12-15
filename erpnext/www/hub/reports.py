import os

import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "reports", "Reports")
	# Reuse the desk Financial Explorer code as-is so both always show the same numbers
	path = frappe.get_app_path("erpnext", "accounts", "page", "fs_explorer", "fs_explorer.js")
	with open(path, encoding="utf-8") as f:
		context.fsx_js = f.read()
	context.fsx_mtime = int(os.path.getmtime(path))
	return context
