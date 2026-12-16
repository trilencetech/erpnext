import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "payment-entry", "Payment Entry")
	if not frappe.has_permission("Payment Entry", "create"):
		frappe.throw(frappe._("You are not allowed to create Payment Entries"), frappe.PermissionError)
	return context
