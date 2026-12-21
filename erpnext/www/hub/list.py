import frappe

from erpnext.hub_portal.api import DOCTYPES, portal_context

HUB_FORMS = {"sales-invoice": "/hub/new-invoice", "purchase-invoice": "/hub/new-purchase", "delivery-note": "/hub/new-delivery",
			"purchase-receipt": "/hub/new-receipt"}


def get_context(context):
	dt = frappe.form_dict.get("dt")
	if dt not in DOCTYPES:
		frappe.local.flags.redirect_location = "/hub"
		raise frappe.Redirect
	c = DOCTYPES[dt]
	portal_context(context, dt, c["label"])
	context.dt = dt
	context.doctype = c["doctype"]
	# Types with their own Hub form open it; the others still open ERPNext
	hub_form = HUB_FORMS.get(dt) or c.get("new_url")
	context.hub_new = bool(hub_form)
	context.new_url = hub_form or "/app/" + dt + "/new"
	context.party_label = {"purchase-invoice": "Supplier", "purchase-receipt": "Supplier", "payment-entry": "Party"}.get(dt, "Customer")
	context.search_hint = {
		"payment-entry": "Search by number, customer or supplier…",
		"journal-entry": "Search by number, title, cheque no or remark…",
	}.get(dt, "Search by number, customer or supplier…")
	return context
