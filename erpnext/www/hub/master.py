import frappe

from erpnext.hub_portal.api import MASTERS, portal_context


def get_context(context):
	m = frappe.form_dict.get("m")
	if m not in MASTERS:
		frappe.local.flags.redirect_location = "/hub/masters?m=item"
		raise frappe.Redirect
	c = MASTERS[m]
	name = frappe.form_dict.get("name")
	portal_context(context, "m-" + m, (name or ("New " + c["one"])))
	context.m = m
	context.cfg = dict(label=c["label"], one=c["one"], party=bool(c.get("party")), company_scoped=bool(c.get("company_scoped")), name_field=c["name_field"],
	                   title=c["title"])
	return context
