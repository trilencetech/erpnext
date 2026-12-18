from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "followup", "Payment Follow-up")
	return context
