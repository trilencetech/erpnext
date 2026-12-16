import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "journal-entry", "Journal Entry")
	if not frappe.has_permission("Journal Entry", "create"):
		frappe.throw(frappe._("You are not allowed to create Journal Entries"), frappe.PermissionError)
	return context
