import frappe

from erpnext.hub_portal.api import DOCTYPES, portal_context


def get_context(context):
	dt = frappe.form_dict.get("dt")
	name = frappe.form_dict.get("name")
	if dt not in DOCTYPES or not name:
		frappe.local.flags.redirect_location = "/hub"
		raise frappe.Redirect
	portal_context(context, dt, name)
	context.dt = dt
	context.docname = name
	context.list_label = DOCTYPES[dt]["label"]
	return context
