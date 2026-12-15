import frappe

from erpnext.hub_portal.api import DOCTYPES, portal_context


def get_context(context):
	dt = frappe.form_dict.get("dt")
	if dt not in DOCTYPES:
		frappe.local.flags.redirect_location = "/hub"
		raise frappe.Redirect
	portal_context(context, dt, DOCTYPES[dt]["label"])
	context.dt = dt
	context.doctype = DOCTYPES[dt]["doctype"]
	context.new_url = "/app/" + dt + "/new"
	return context
