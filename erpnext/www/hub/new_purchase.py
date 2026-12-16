import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "purchase-invoice", "New Purchase Invoice")
	if not frappe.has_permission("Purchase Invoice", "create"):
		frappe.throw(frappe._("You are not allowed to create Purchase Invoices"), frappe.PermissionError)
	return context
