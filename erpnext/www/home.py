import frappe


def get_context(context):
	# The sample testimonial is for development only, until a real one arrives.
	context.show_sample_quote = bool(frappe.conf.developer_mode)


def website_user_home_page(user):
	"""hooks.get_website_user_home_page: Administrator lands on the website home; others None."""
	return "home" if user == "Administrator" else None
