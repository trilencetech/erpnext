import frappe

from erpnext.hub_portal.api import portal_context

MARKER = "// ── CUSTOM REPORT"


def get_context(context):
	portal_context(context, "reports", "General Ledger")
	# Reuse the desk General Ledger "Custom Report" builder so the statement is exactly the same as in ERPNext.
	# Only the builder part is taken: the report's filter setup needs the full desk and is not used here.
	path = frappe.get_app_path("erpnext", "accounts", "report", "general_ledger", "general_ledger.js")
	with open(path, encoding="utf-8") as f:
		src = f.read()
	start = src.find(MARKER)
	if start == -1:
		frappe.throw("General Ledger custom report code not found")
	# Escape any </script so it cannot end the page's own script block
	context.gl_js = src[start:].replace("</script", "<\\/script")
	return context
