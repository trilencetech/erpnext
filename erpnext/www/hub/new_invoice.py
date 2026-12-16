import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "sales-invoice", "New Sales Invoice")
	if not frappe.has_permission("Sales Invoice", "create"):
		frappe.throw(frappe._("You are not allowed to create Sales Invoices"), frappe.PermissionError)
	return context
