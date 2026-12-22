import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "r-gstr3b", "GSTR-3B Details")  # Reports ▸ GST Reports in the menu
	if not frappe.has_permission("Purchase Invoice"):
		frappe.throw(frappe._("You are not allowed to view GSTR-3B Details"), frappe.PermissionError)
	return context
