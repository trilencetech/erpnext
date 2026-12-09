# Trilence look for "page not found". Overrides frappe/www/404.html for the whole site.
no_cache = True
sitemap = 0


def get_context(context):
	context.http_status_code = 404
	return context
