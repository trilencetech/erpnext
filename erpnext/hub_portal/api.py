# Copyright (c) 2026, TriLence Tech and contributors
# Business Hub — data API for the /hub web portal (view + print for invoices and delivery notes).

from urllib.parse import quote

import frappe
from frappe import _
from frappe.utils import add_months, flt, get_first_day, getdate, nowdate

DOCTYPES = {
	"sales-invoice": dict(
		doctype="Sales Invoice", party="customer", party_name="customer_name", label="Sales Invoices",
		extra=["due_date", "outstanding_amount", "po_no"], has_outstanding=True,
	),
	"purchase-invoice": dict(
		doctype="Purchase Invoice", party="supplier", party_name="supplier_name", label="Purchase Invoices",
		extra=["due_date", "outstanding_amount", "bill_no"], has_outstanding=True,
	),
	"delivery-note": dict(
		doctype="Delivery Note", party="customer", party_name="customer_name", label="Delivery Notes",
		extra=["per_billed", "vehicle_no", "lr_no", "po_no"], has_outstanding=False,
	),
}


# ── page context (shared by every /hub page) ─────────────────────────────────

def portal_context(context, active, title):
	if frappe.session.user == "Guest":
		frappe.local.flags.redirect_location = "/login?redirect-to=" + quote((frappe.request.full_path or "/hub").rstrip("?"))
		raise frappe.Redirect
	if frappe.get_cached_value("User", frappe.session.user, "user_type") != "System User":
		frappe.throw(_("The Business Hub is only available to staff users"), frappe.PermissionError)

	context.no_cache = 1
	context.active = active
	context.title = title
	context.companies = frappe.get_list("Company", pluck="name", order_by="name asc")
	context.default_company = frappe.defaults.get_user_default("Company") or (context.companies or [""])[0]
	context.user_fullname = frappe.utils.get_fullname(frappe.session.user)
	context.user_initials = "".join(w[0] for w in context.user_fullname.split()[:2]).upper() or "U"
	context.doc_menu = [dict(slug=k, label=v["label"]) for k, v in DOCTYPES.items()]

	fy_start = fy_end = None
	try:
		from erpnext.accounts.utils import get_fiscal_year

		fy = get_fiscal_year(nowdate(), company=context.default_company)
		fy_start, fy_end = str(fy[1]), str(fy[2])
	except Exception:
		pass
	context.hub_boot = dict(companies=context.companies, default_company=context.default_company,
	                        user=frappe.session.user, user_fullname=context.user_fullname,
	                        fy_start=fy_start, fy_end=fy_end, today=nowdate())
	return context


def _cfg(dt):
	if dt not in DOCTYPES:
		frappe.throw(_("Unknown document type"))
	return DOCTYPES[dt]


def _check_company(company):
	if company not in frappe.get_list("Company", pluck="name"):
		frappe.throw(_("Not permitted for company {0}").format(company), frappe.PermissionError)


# ── dashboard ────────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_dashboard(company):
	from erpnext.accounts.utils import get_fiscal_year

	_check_company(company)
	today = getdate(nowdate())
	fy = get_fiscal_year(today, company=company)
	fy_start, fy_end, month_start = getdate(fy[1]), getdate(fy[2]), get_first_day(today)

	gl_ok = frappe.has_permission("GL Entry", "read")

	def by_month(doctype):
		# Ledger figures (net of returns) so the dashboard matches Monthly Sales / Purchases and the accounts
		if gl_ok:
			account_type, sign = ("Receivable", 1) if doctype == "Sales Invoice" else ("Payable", -1)
			accounts = frappe.get_all("Account", filters={"company": company, "account_type": account_type, "is_group": 0}, pluck="name")
			if not accounts:
				return {}
			rows = frappe.db.sql(
				"""SELECT DATE_FORMAT(posting_date, '%%Y-%%m') AS ym, SUM(debit - credit) AS net FROM `tabGL Entry`
				   WHERE company = %(company)s AND is_cancelled = 0 AND voucher_type = %(vt)s AND account IN %(accounts)s
				     AND posting_date BETWEEN %(start)s AND %(end)s GROUP BY ym""",
				dict(company=company, vt=doctype, accounts=tuple(accounts), start=fy_start, end=fy_end),
				as_dict=True,
			)
			return {r.ym: flt(sign * r.net, 2) for r in rows}
		out = {}
		for r in frappe.get_list(doctype, fields=["posting_date", "base_grand_total"], limit_page_length=0,
		                         filters={"company": company, "docstatus": 1, "posting_date": ["between", [fy_start, fy_end]]}):
			key = str(r.posting_date)[:7]
			out[key] = flt(out.get(key, 0) + flt(r.base_grand_total), 2)
		return out

	def total(doctype, series, start, end):
		n = frappe.get_list(doctype, fields=["count(name) as n"], filters={
			"company": company, "docstatus": 1, "is_return": 0, "posting_date": ["between", [start, end]]})[0].n
		value = sum(v for k, v in series.items() if str(start)[:7] <= k <= str(end)[:7])
		return dict(total=flt(value, 2), count=n)

	sales_series, purchase_series = by_month("Sales Invoice"), by_month("Purchase Invoice")

	def count(doctype, filters):
		filters = dict(filters, company=company)
		return frappe.get_list(doctype, fields=["count(name) as n"], filters=filters)[0].n

	def recent(dt):
		c = DOCTYPES[dt]
		return frappe.get_list(
			c["doctype"],
			fields=["name", "posting_date", "status", "docstatus", "grand_total", "currency", f"{c['party_name']} as party_name"],
			filters={"company": company, "docstatus": ["<", 2]},
			order_by="posting_date desc, creation desc",
			limit_page_length=6,
		)

	overdue = frappe.get_list("Sales Invoice", fields=["sum(outstanding_amount) as t", "count(name) as n"],
	                          filters={"company": company, "docstatus": 1, "outstanding_amount": [">", 0],
	                                   "due_date": ["<", today]})[0]

	months = []
	m = fy_start
	while m <= fy_end:
		months.append(str(m)[:7])
		m = add_months(m, 1)

	return dict(
		company=company, today=str(today), fy_name=fy[0], fy_start=str(fy_start), fy_end=str(fy_end),
		sales_month=total("Sales Invoice", sales_series, month_start, today),
		sales_fy=total("Sales Invoice", sales_series, fy_start, fy_end),
		purchase_month=total("Purchase Invoice", purchase_series, month_start, today),
		purchase_fy=total("Purchase Invoice", purchase_series, fy_start, fy_end),
		source="ledger" if gl_ok else "documents",
		receivable=_party_balance(company, "Receivable", today), payable=_party_balance(company, "Payable", today, sign=-1),
		overdue=dict(total=flt(overdue.t, 2), count=overdue.n),
		pending=dict(
			si_draft=count("Sales Invoice", {"docstatus": 0}),
			pi_draft=count("Purchase Invoice", {"docstatus": 0}),
			si_unpaid=count("Sales Invoice", {"docstatus": 1, "outstanding_amount": [">", 0]}),
			pi_unpaid=count("Purchase Invoice", {"docstatus": 1, "outstanding_amount": [">", 0]}),
			dn_to_bill=count("Delivery Note", {"docstatus": 1, "status": "To Bill"}),
		),
		months=months, sales_series=sales_series, purchase_series=purchase_series,
		recent={dt: recent(dt) for dt in DOCTYPES},
	)


def _party_balance(company, account_type, as_on, sign=1):
	"""Ledger balance of all Receivable / Payable accounts (same figure as the Financial Explorer); None without GL access."""
	if not frappe.has_permission("GL Entry", "read"):
		return None
	accounts = frappe.get_all("Account", filters={"company": company, "account_type": account_type, "is_group": 0}, pluck="name")
	if not accounts:
		return 0.0
	bal = frappe.db.sql(
		"""SELECT COALESCE(SUM(debit - credit), 0) FROM `tabGL Entry`
		   WHERE company = %s AND is_cancelled = 0 AND account IN %s AND posting_date <= %s""",
		(company, tuple(accounts), as_on),
	)[0][0]
	return flt(sign * bal, 2)


# ── lists ────────────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_doc_list(dt, company, status=None, txt=None, from_date=None, to_date=None, start=0, page_length=50):
	c = _cfg(dt)
	_check_company(company)
	doctype = c["doctype"]

	filters = {"company": company}
	if from_date and to_date:
		filters["posting_date"] = ["between", [getdate(from_date), getdate(to_date)]]
	or_filters = None
	if txt:
		like = f"%{txt.strip()}%"
		or_filters = {"name": ["like", like], c["party"]: ["like", like], c["party_name"]: ["like", like]}

	# Status counts ignore the status chip so every chip keeps its number
	counts = {}
	for r in frappe.get_list(doctype, fields=["status", "count(name) as n"], filters=filters, or_filters=or_filters,
	                         group_by="status", order_by="status asc"):
		counts[r.status or "Draft"] = r.n

	if c["has_outstanding"]:
		counts["Outstanding"] = frappe.get_list(
			doctype, fields=["count(name) as n"], or_filters=or_filters,
			filters=dict(filters, docstatus=1, outstanding_amount=[">", 0]))[0].n

	# "Outstanding" is not a real status: every submitted invoice with money still due (unpaid, partly paid, overdue)
	if status == "Outstanding" and c["has_outstanding"]:
		filters.update(docstatus=1, outstanding_amount=[">", 0])
	elif status:
		filters["status"] = status

	fields = ["name", "posting_date", "status", "docstatus", "is_return", "currency", "grand_total", "base_grand_total",
	          f"{c['party']} as party", f"{c['party_name']} as party_name"] + c["extra"]
	rows = frappe.get_list(doctype, fields=fields, filters=filters, or_filters=or_filters,
	                       order_by="posting_date desc, creation desc",
	                       limit_start=int(start), limit_page_length=min(int(page_length), 200))

	sum_fields = ["sum(base_grand_total) as total", "count(name) as n"]
	if c["has_outstanding"]:
		sum_fields.append("sum(outstanding_amount) as outstanding")
	agg = frappe.get_list(doctype, fields=sum_fields, filters=dict(filters, docstatus=1), or_filters=or_filters)[0]

	return dict(rows=rows, counts=counts, total=flt(agg.total, 2), submitted=agg.n,
	            outstanding=flt(agg.get("outstanding"), 2), has_outstanding=c["has_outstanding"], label=c["label"],
	            doctype=doctype, more=len(rows) == min(int(page_length), 200))


# ── single document ──────────────────────────────────────────────────────────

@frappe.whitelist()
def get_doc_detail(dt, name):
	c = _cfg(dt)
	doc = frappe.get_doc(c["doctype"], name)
	doc.check_permission("read")
	meta = frappe.get_meta(c["doctype"])

	items = [dict(item_code=i.item_code, item_name=i.item_name, description=i.description, qty=flt(i.qty),
	              uom=i.uom, rate=flt(i.rate), amount=flt(i.amount), hsn=i.get("gst_hsn_code"),
	              delivery_note=i.get("delivery_note"), sales_order=i.get("sales_order") or i.get("against_sales_order"),
	              purchase_order=i.get("purchase_order"))
	         for i in doc.items]
	taxes = [dict(description=t.description, rate=flt(t.rate), amount=flt(t.tax_amount), total=flt(t.total))
	         for t in (doc.get("taxes") or []) if flt(t.tax_amount)]
	less = [dict(description=r.less_item_description, weight=flt(r.less_weight), rate=flt(r.less_rate), amount=flt(r.less_amount))
	        for r in (doc.get("less_items") or [])]

	payments = []
	if c["doctype"] in ("Sales Invoice", "Purchase Invoice") and doc.docstatus == 1:
		payments = frappe.db.sql(
			"""
			SELECT pe.name, pe.posting_date, pe.mode_of_payment, pe.reference_no, per.allocated_amount AS amount
			FROM `tabPayment Entry Reference` per
			INNER JOIN `tabPayment Entry` pe ON pe.name = per.parent AND pe.docstatus = 1
			WHERE per.reference_doctype = %s AND per.reference_name = %s
			ORDER BY pe.posting_date
			""",
			(c["doctype"], name),
			as_dict=True,
		)

	linked = []
	if c["doctype"] == "Sales Invoice":
		linked = [dict(dt="delivery-note", name=n) for n in sorted({i["delivery_note"] for i in items if i["delivery_note"]})]
	elif c["doctype"] == "Delivery Note":
		linked = [dict(dt="sales-invoice", name=n) for n in frappe.get_list(
			"Sales Invoice Item", filters={"delivery_note": name, "docstatus": 1}, pluck="parent", distinct=True,
			parent_doctype="Sales Invoice")]

	formats = frappe.get_all("Print Format", filters={"doc_type": c["doctype"], "disabled": 0}, pluck="name", order_by="name")
	default_format = meta.default_print_format or (formats[0] if formats else "Standard")

	return dict(
		dt=dt, doctype=c["doctype"], name=doc.name, docstatus=doc.docstatus, status=doc.get("status"),
		is_return=doc.get("is_return"), return_against=doc.get("return_against"),
		company=doc.company, currency=doc.currency,
		party=doc.get(c["party"]), party_name=doc.get(c["party_name"]), party_type=c["party"].title(),
		tax_id=doc.get("billing_address_gstin") or doc.get("supplier_gstin") or doc.get("tax_id"),
		address=doc.get("address_display"), shipping=doc.get("shipping_address") or doc.get("dispatch_address"),
		posting_date=str(doc.posting_date), due_date=str(doc.get("due_date") or ""),
		bill_no=doc.get("bill_no"), bill_date=str(doc.get("bill_date") or ""), po_no=doc.get("po_no"),
		vehicle_no=doc.get("vehicle_no"), lr_no=doc.get("lr_no"), transporter=doc.get("transporter_name"),
		remarks=doc.get("remarks") if doc.get("remarks") not in ("No Remarks", None) else "",
		items=items, taxes=taxes, less_items=less, total_less=flt(doc.get("total_less_amount")),
		net_total=flt(doc.net_total), total=flt(doc.total), discount=flt(doc.get("discount_amount")),
		total_taxes=flt(doc.get("total_taxes_and_charges")), grand_total=flt(doc.grand_total),
		rounding=flt(doc.get("rounding_adjustment")), rounded_total=flt(doc.get("rounded_total") or doc.grand_total),
		outstanding=flt(doc.get("outstanding_amount")), per_billed=flt(doc.get("per_billed")),
		total_qty=flt(doc.get("total_qty")), in_words=doc.get("base_in_words") or doc.get("in_words"),
		payments=payments, linked=linked, formats=formats, default_format=default_format,
		can_write=frappe.has_permission(c["doctype"], "write", doc=doc),
		desk_url=f"/app/{frappe.scrub(c['doctype']).replace('_', '-')}/{quote(doc.name, safe='')}",
	)
