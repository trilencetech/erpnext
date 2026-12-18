import frappe

from erpnext.hub_portal.api import MASTERS, portal_context


def get_context(context):
	m = frappe.form_dict.get("m") or "customer"
	name = frappe.form_dict.get("name")
	if m not in ("customer", "supplier") or not name:
		frappe.local.flags.redirect_location = "/hub/masters?m=customer"
		raise frappe.Redirect
	portal_context(context, "m-" + m, "Envelope · " + name)
	context.m = m
	context.party_label = MASTERS[m]["one"]
	return context
