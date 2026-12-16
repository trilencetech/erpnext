import frappe

from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "reports", "GST Summary")  # lives under Reports in the menu
	# Reuse the desk report's own script so the CA print format is exactly the same as in ERPNext
	path = frappe.get_app_path("erpnext", "accounts", "report", "gst_monthly_ca_summary", "gst_monthly_ca_summary.js")
	with open(path, encoding="utf-8") as f:
		# The print HTML inside contains a </script> tag; escape it so it does not end the page's own script block
		context.gst_js = f.read().replace("</script", "<\\/script")
	return context
