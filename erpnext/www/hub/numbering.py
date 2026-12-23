from erpnext.hub_portal.api import portal_context


def get_context(context):
	portal_context(context, "m-numbering", "Document Numbering")  # Masters ▸ Document Numbering
	return context
