import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "delivery-note", "New Delivery Note")
	if not frappe.has_permission("Delivery Note", "create"):
		frappe.throw(frappe._("You are not allowed to create Delivery Notes"), frappe.PermissionError)
	return context
