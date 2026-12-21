import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "purchase-receipt", "New Purchase Receipt")
	if not frappe.has_permission("Purchase Receipt", "create"):
		frappe.throw(frappe._("You are not allowed to create Purchase Receipts"), frappe.PermissionError)
	return context
