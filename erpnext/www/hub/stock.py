import frappe

from erpnext.hub_portal.api import STOCK_REPORTS, portal_context


def get_context(context):
	r = frappe.form_dict.get("r")
	if r not in STOCK_REPORTS:
		frappe.local.flags.redirect_location = "/hub/stock?r=available"
		raise frappe.Redirect
	cfg = STOCK_REPORTS[r]
	portal_context(context, "stock-" + r, cfg["label"])
	context.r = r
	context.cfg = cfg
	return context
