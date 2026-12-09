# The one sign-in page for every Trilence product (PrintFlow, BookPrintFlow, PlateFlow,
# PostPressFlow, PharmaPrintFlow and ERPNext). It replaces Frappe's /login look only:
# the checks, redirects and settings all come from Frappe's own page.
from frappe.www.login import get_context as frappe_login_context

no_cache = True
sitemap = 0


def get_context(context):
	frappe_login_context(context)   # sends a signed-in user straight on, reads the login settings
	context.no_header = True
	return context
