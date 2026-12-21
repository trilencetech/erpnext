import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "r-gstr1", "GSTR-1")  # Reports ▸ GST Reports in the menu
	if not frappe.has_permission("GL Entry"):
		frappe.throw(frappe._("You are not allowed to view GSTR-1"), frappe.PermissionError)
	return context
