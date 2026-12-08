import frappe


def get_context(context):
	# The sample testimonial is for development only, until a real one arrives.
	context.show_sample_quote = bool(frappe.conf.developer_mode)
