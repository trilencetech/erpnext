from erpnext.hub_portal.api import portal_context


def get_context(context):
	return portal_context(context, "dashboard", "Dashboard")
