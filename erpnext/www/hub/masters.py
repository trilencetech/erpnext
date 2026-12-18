import frappe

from erpnext.hub_portal.api import MASTERS, portal_context


def get_context(context):
	m = frappe.form_dict.get("m")
	if m not in MASTERS:
		frappe.local.flags.redirect_location = "/hub/masters?m=item"
		raise frappe.Redirect
	c = MASTERS[m]
	portal_context(context, "m-" + m, c["label"])
	if not frappe.has_permission(c["doctype"], "read"):
		frappe.throw(frappe._("You are not allowed to view {0}").format(frappe._(c["label"])), frappe.PermissionError)
	context.m = m
	context.cfg = dict(label=c["label"], one=c["one"], group_label=c["group_label"], has_disabled=bool(c["disabled"]),
	                   party=bool(c.get("party")), company_scoped=bool(c.get("company_scoped")))
	return context
