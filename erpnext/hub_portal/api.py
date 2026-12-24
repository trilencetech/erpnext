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
	"purchase-receipt": dict(
		doctype="Purchase Receipt", party="supplier", party_name="supplier_name", label="Purchase Receipts",
		extra=["per_billed", "supplier_delivery_note", "vehicle_no", "lr_no"], search=["supplier_delivery_note"],
		has_outstanding=False, dashboard=False, new_url="/hub/new-receipt",
	),
	"payment-entry": dict(
		doctype="Payment Entry", party="party", party_name="party_name", label="Payment Entries",
		amount="paid_amount", base_amount="base_paid_amount", extra=["payment_type", "party_type", "mode_of_payment", "reference_no"],
		has_outstanding=False, has_return=False, has_currency=False, dashboard=False, new_url="/hub/new-payment",
	),
	"journal-entry": dict(
		doctype="Journal Entry", party=None, party_name=None, label="Journal Entries",
		amount="total_debit", base_amount="total_debit", extra=["voucher_type", "cheque_no", "title", "user_remark"],
		search=["title", "cheque_no", "user_remark"], has_status=False,
		has_outstanding=False, has_return=False, has_currency=False, dashboard=False, new_url="/hub/new-journal",
	),
}
DOCSTATUS_LABEL = {0: "Draft", 1: "Submitted", 2: "Cancelled"}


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
		recent={dt: recent(dt) for dt, c in DOCTYPES.items() if c.get("dashboard", True)},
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
	has_status = c.get("has_status", True)
	amount, base_amount = c.get("amount", "grand_total"), c.get("base_amount", "base_grand_total")
	page_length = max(1, min(int(page_length), 200))
	start = max(0, int(start))

	filters = {"company": company}
	if from_date and to_date:
		filters["posting_date"] = ["between", [getdate(from_date), getdate(to_date)]]
	or_filters = None
	if txt:
		like = f"%{txt.strip()}%"
		search = ([c["party"], c["party_name"]] if c["party"] else []) + c.get("search", [])
		or_filters = {f: ["like", like] for f in ["name"] + search}

	# Status counts ignore the status chip so every chip keeps its number
	counts = {}
	if has_status:
		for r in frappe.get_list(doctype, fields=["status", "count(name) as n"], filters=filters, or_filters=or_filters,
		                         group_by="status", order_by="status asc"):
			counts[r.status or "Draft"] = r.n
	else:
		for r in frappe.get_list(doctype, fields=["docstatus", "count(name) as n"], filters=filters, or_filters=or_filters,
		                         group_by="docstatus", order_by="docstatus asc"):
			counts[DOCSTATUS_LABEL[r.docstatus]] = r.n

	if c["has_outstanding"]:
		counts["Outstanding"] = frappe.get_list(
			doctype, fields=["count(name) as n"], or_filters=or_filters,
			filters=dict(filters, docstatus=1, outstanding_amount=[">", 0]))[0].n

	# "Outstanding" is not a real status: every submitted invoice with money still due (unpaid, partly paid, overdue)
	if status == "Outstanding" and c["has_outstanding"]:
		filters.update(docstatus=1, outstanding_amount=[">", 0])
	elif status and has_status:
		filters["status"] = status
	elif status:
		filters["docstatus"] = {v: k for k, v in DOCSTATUS_LABEL.items()}.get(status, 0)

	fields = ["name", "posting_date", "docstatus", f"{amount} as grand_total", f"{base_amount} as base_grand_total"]
	if has_status:
		fields.append("status")
	if c.get("has_return", True):
		fields.append("is_return")
	if c.get("has_currency", True):
		fields.append("currency")
	if c["party"]:
		fields += [f"{c['party']} as party", f"{c['party_name']} as party_name"]
	fields += c["extra"]
	rows = frappe.get_list(doctype, fields=fields, filters=filters, or_filters=or_filters,
	                       order_by="posting_date desc, creation desc", limit_start=start, limit_page_length=page_length)
	if not has_status:
		for r in rows:
			r.status = DOCSTATUS_LABEL[r.docstatus]

	# Number of documents matching the current filters (incl. the status chip), for page numbers
	matching = frappe.get_list(doctype, fields=["count(name) as n"], filters=filters, or_filters=or_filters)[0].n

	sum_fields = [f"sum({base_amount}) as total", "count(name) as n"]
	if c["has_outstanding"]:
		sum_fields.append("sum(outstanding_amount) as outstanding")
	agg = frappe.get_list(doctype, fields=sum_fields, filters=dict(filters, docstatus=1), or_filters=or_filters)[0]

	return dict(rows=rows, counts=counts, total=flt(agg.total, 2), submitted=agg.n,
	            outstanding=flt(agg.get("outstanding"), 2), has_outstanding=c["has_outstanding"], label=c["label"],
	            doctype=doctype, count=matching, start=start, page_length=page_length, more=start + len(rows) < matching)


# ── single document ──────────────────────────────────────────────────────────

@frappe.whitelist()
def get_doc_detail(dt, name):
	c = _cfg(dt)
	doc = frappe.get_doc(c["doctype"], name)
	doc.check_permission("read")
	meta = frappe.get_meta(c["doctype"])
	if dt in ("payment-entry", "journal-entry"):
		return _entry_detail(dt, c, doc, meta)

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
	elif c["doctype"] == "Purchase Receipt":
		linked = [dict(dt="purchase-invoice", name=n) for n in frappe.get_list(
			"Purchase Invoice Item", filters={"purchase_receipt": name, "docstatus": ["<", 2]}, pluck="parent",
			distinct=True, parent_doctype="Purchase Invoice")]
	elif c["doctype"] == "Purchase Invoice":
		linked = [dict(dt="purchase-receipt", name=n) for n in
		          sorted({i.purchase_receipt for i in doc.items if i.get("purchase_receipt")})]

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
		supplier_dn=doc.get("supplier_delivery_note"),
		remarks=doc.get("remarks") if doc.get("remarks") not in ("No Remarks", None) else "",
		items=items, taxes=taxes, less_items=less, total_less=flt(doc.get("total_less_amount")),
		net_total=flt(doc.net_total), total=flt(doc.total), discount=flt(doc.get("discount_amount")),
		total_taxes=flt(doc.get("total_taxes_and_charges")), grand_total=flt(doc.grand_total),
		rounding=flt(doc.get("rounding_adjustment")), rounded_total=flt(doc.get("rounded_total") or doc.grand_total),
		outstanding=flt(doc.get("outstanding_amount")), per_billed=flt(doc.get("per_billed")),
		total_qty=flt(doc.get("total_qty")), in_words=doc.get("base_in_words") or doc.get("in_words"),
		payments=payments, linked=linked, formats=formats, default_format=default_format,
		can_write=frappe.has_permission(c["doctype"], "write", doc=doc),
		can_submit=doc.docstatus == 0 and bool(frappe.has_permission(c["doctype"], "submit", doc=doc)),
		can_delete=doc.docstatus == 0 and bool(frappe.has_permission(c["doctype"], "delete", doc=doc)),
		can_cancel=doc.docstatus == 1 and bool(frappe.has_permission(c["doctype"], "cancel", doc=doc)),
		can_amend=doc.docstatus == 2 and bool(frappe.has_permission(c["doctype"], "amend", doc=doc))
		and not frappe.db.exists(c["doctype"], {"amended_from": doc.name}),
		amended_to=frappe.db.get_value(c["doctype"], {"amended_from": doc.name}, "name") if doc.docstatus == 2 else None,
		desk_url=f"/app/{frappe.scrub(c['doctype']).replace('_', '-')}/{quote(doc.name, safe='')}",
	)


def _entry_detail(dt, c, doc, meta):
	"""Detail for Payment Entry / Journal Entry (values exactly as stored by ERPNext)."""
	formats = frappe.get_all("Print Format", filters={"doc_type": c["doctype"], "disabled": 0}, pluck="name", order_by="name")
	out = dict(
		dt=dt, doctype=c["doctype"], name=doc.name, docstatus=doc.docstatus,
		status=doc.get("status") or DOCSTATUS_LABEL[doc.docstatus], company=doc.company,
		posting_date=str(doc.posting_date), title=doc.get("title"),
		remarks=doc.get("remarks") or doc.get("user_remark") or "",
		formats=formats, default_format=meta.default_print_format or (formats[0] if formats else "Standard"),
		can_write=frappe.has_permission(c["doctype"], "write", doc=doc),
		can_submit=doc.docstatus == 0 and bool(frappe.has_permission(c["doctype"], "submit", doc=doc)),
		can_delete=doc.docstatus == 0 and bool(frappe.has_permission(c["doctype"], "delete", doc=doc)),
		can_cancel=doc.docstatus == 1 and bool(frappe.has_permission(c["doctype"], "cancel", doc=doc)),
		can_amend=doc.docstatus == 2 and bool(frappe.has_permission(c["doctype"], "amend", doc=doc))
		and not frappe.db.exists(c["doctype"], {"amended_from": doc.name}),
		amended_to=frappe.db.get_value(c["doctype"], {"amended_from": doc.name}, "name") if doc.docstatus == 2 else None,
		desk_url=f"/app/{frappe.scrub(c['doctype']).replace('_', '-')}/{quote(doc.name, safe='')}",
	)
	if dt == "payment-entry":
		out.update(
			payment_type=doc.payment_type, party_type=doc.party_type, party=doc.party, party_name=doc.party_name,
			mode_of_payment=doc.mode_of_payment, paid_from=doc.paid_from, paid_to=doc.paid_to,
			paid_amount=flt(doc.paid_amount), received_amount=flt(doc.received_amount),
			total_allocated=flt(doc.total_allocated_amount), unallocated=flt(doc.unallocated_amount),
			difference=flt(doc.difference_amount), reference_no=doc.reference_no,
			reference_date=str(doc.reference_date or ""), in_words=doc.get("base_in_words") or doc.get("in_words"),
			references=[dict(reference_doctype=r.reference_doctype, reference_name=r.reference_name,
			                 due_date=str(r.due_date or ""), total_amount=flt(r.total_amount),
			                 outstanding_amount=flt(r.outstanding_amount), allocated_amount=flt(r.allocated_amount))
			            for r in doc.references],
			deductions=[dict(account=d.account, amount=flt(d.amount)) for d in doc.get("deductions") or []],
		)
	else:
		out.update(
			voucher_type=doc.voucher_type, cheque_no=doc.cheque_no, cheque_date=str(doc.cheque_date or ""),
			date_editable=not (doc.voucher_type in doc.FIXED_DATE_VOUCHER_TYPES
			                   or doc.get("inter_company_journal_entry_reference")),
			user_remark=doc.user_remark, total_debit=flt(doc.total_debit), total_credit=flt(doc.total_credit),
			difference=flt(doc.difference), in_words=doc.get("total_amount_in_words"),
			accounts=[dict(account=a.account, party_type=a.party_type, party=a.party,
			               debit=flt(a.debit_in_account_currency), credit=flt(a.credit_in_account_currency),
			               reference_type=a.reference_type, reference_name=a.reference_name, cost_center=a.cost_center)
			          for a in doc.accounts],
		)
	return out


@frappe.whitelist(methods=["POST"])
def submit_doc(dt, name):
	"""Submit a draft through ERPNext's normal submit (permissions, validation and submit hooks all run)."""
	c = _cfg(dt)
	doc = frappe.get_doc(c["doctype"], name)
	if doc.docstatus != 0:
		frappe.throw(_("{0} {1} is not a draft").format(_(c["doctype"]), name))
	doc.submit()
	return dict(name=doc.name, docstatus=doc.docstatus, status=doc.get("status"))


# ── New Sales Invoice (Hub form) ─────────────────────────────────────────────
# The Hub form only collects what the user types. Every value ERPNext would fill or
# calculate (party details, GST template and taxes, item details, totals, less items,
# due date …) comes from ERPNext's own Sales Invoice code, run on the server.

SI_HEADER_INPUTS = (
	"company", "customer", "posting_date", "set_posting_time", "due_date", "delivery_challan",
	"tax_category", "taxes_and_charges", "apply_discount_on", "additional_discount_percentage",
	"discount_amount", "freight", "remarks", "is_return", "return_against", "update_outstanding_for_self",
)
# Links ERPNext's return mapping puts on each row (kept so its return checks — e.g. not more than invoiced — work)
SI_LINK_FIELDS = ("sales_invoice_item", "dn_detail", "delivery_note", "so_detail", "sales_order", "income_account",
                  "warehouse", "cost_center", "item_name", "uom", "conversion_factor", "batch_no", "serial_no")
SI_ITEM_INPUTS = ("item_code", "qty", "rate", "description", "gpp_sheets", "uom", "income_account")
SI_LESS_INPUTS = ("less_item_description", "less_weight", "less_rate")


# Fields that come from the customer; cleared when an edited draft gets a different customer so ERPNext fetches them again
SI_PARTY_FIELDS = (
	"customer_name", "customer_address", "address_display", "contact_person", "contact_display", "contact_mobile",
	"contact_email", "shipping_address_name", "shipping_address", "territory", "customer_group", "tax_id",
	"tax_category", "taxes_and_charges", "place_of_supply", "billing_address_gstin", "gst_category", "due_date",
	"payment_terms_template", "debit_to", "selling_price_list", "delivery_challan",
)
# Item fields ERPNext fetches for an item; cleared when a row's item is changed
SI_ITEM_FETCHED = (
	"item_name", "description", "uom", "stock_uom", "conversion_factor", "price_list_rate", "rate", "income_account",
	"item_tax_template", "gst_hsn_code", "size", "mm", "image", "item_group", "brand",
)


def _si_from_inputs(data):
	"""Build a Sales Invoice from the user's inputs only: a new one, or an existing draft when data has a name."""
	data = frappe.parse_json(data) or {}
	_check_company(data.get("company"))
	is_new = not data.get("name")

	if is_new:
		frappe.has_permission("Sales Invoice", "create", throw=True)
		doc = frappe.new_doc("Sales Invoice")
		for f in SI_HEADER_INPUTS:
			if data.get(f) not in (None, ""):
				doc.set(f, data[f])
	else:
		doc = frappe.get_doc("Sales Invoice", data["name"])
		doc.check_permission("write")
		if doc.docstatus != 0:
			frappe.throw(_("Sales Invoice {0} is not a draft").format(doc.name))
		if doc.company != data.get("company"):
			frappe.throw(_("Sales Invoice {0} belongs to {1}").format(doc.name, doc.company))
		if data.get("customer") != doc.customer:
			for f in SI_PARTY_FIELDS:
				if doc.meta.has_field(f):
					doc.set(f, None)
			doc.set("taxes", [])
			doc.set("payment_schedule", [])
		template_changed = (data.get("taxes_and_charges") or None) != (doc.taxes_and_charges or None)
		for f in SI_HEADER_INPUTS:
			if f == "company" or f not in data:
				continue
			if f == "taxes_and_charges" and not template_changed:
				continue
			doc.set(f, data[f] if data[f] != "" else None)
		if template_changed:
			doc.set("taxes", [])

	item_meta = frappe.get_meta("Sales Invoice Item")
	existing = {r.name: r for r in doc.get("items")} if not is_new else {}
	rows = []
	for row in data.get("items") or []:
		if not row.get("item_code"):
			continue
		child = existing.get(row.get("name"))
		if child:
			# Keep the existing row (and its links, e.g. Delivery Note); update only what the user can change
			if child.item_code != row["item_code"]:
				for f in SI_ITEM_FETCHED:
					if item_meta.has_field(f):
						child.set(f, None)
			for f in SI_ITEM_INPUTS:
				if f in row and (row[f] not in (None, "") or f in ("gpp_sheets",)):
					child.set(f, row[f])
		else:
			vals = {f: row[f] for f in SI_ITEM_INPUTS if row.get(f) not in (None, "")}
			vals.update({k: v for k, v in (row.get("links") or {}).items() if k in SI_LINK_FIELDS and v not in (None, "")})
			child = frappe.get_doc(dict(vals, doctype="Sales Invoice Item", parenttype="Sales Invoice", parentfield="items"))
		# Same as the desk client script: Size / MM come from the Item master
		if item_meta.has_field("size") or item_meta.has_field("mm"):
			size_mm = frappe.db.get_value("Item", child.item_code, ["size", "mm"], as_dict=True) or {}
			for f in ("size", "mm"):
				if item_meta.has_field(f) and size_mm.get(f) is not None:
					child.set(f, size_mm[f])
		rows.append(child)
	doc.set("items", [])
	for child in rows:
		doc.append("items", child)

	doc.set("less_items", [])
	for row in data.get("less_items") or []:
		if row.get("less_item_description") or row.get("less_weight") or row.get("less_rate"):
			doc.append("less_items", {f: row.get(f) for f in SI_LESS_INPUTS})

	# Same order as the desk form: picking the customer / items fetches party details (incl. the GST
	# template and its taxes via India Compliance) and item details before anything is validated
	try:
		doc.set_missing_values()
	except Exception:
		pass  # e.g. no customer yet; validation reports what is missing
	# A template chosen by the user replaces the tax rows with that template's rows (desk: get_taxes_and_charges)
	if is_new and data.get("taxes_and_charges"):
		doc.taxes_and_charges = data["taxes_and_charges"]
		doc.set("taxes", [])
	if doc.taxes_and_charges and not doc.get("taxes"):
		doc.append_taxes_from_master()
	return doc


@frappe.whitelist()
def si_load(name):
	"""A draft Sales Invoice as Hub form inputs, for editing."""
	doc = frappe.get_doc("Sales Invoice", name)
	doc.check_permission("write")
	if doc.docstatus != 0:
		frappe.throw(_("Sales Invoice {0} is not a draft").format(name))
	inputs = {f: doc.get(f) for f in SI_HEADER_INPUTS}
	inputs["posting_date"] = str(doc.posting_date) if doc.posting_date else ""
	inputs["due_date"] = str(doc.due_date) if doc.due_date else ""
	inputs["name"] = doc.name
	inputs["items"] = [dict(name=r.name, item_code=r.item_code, qty=r.qty, rate=r.rate, description=r.description,
	                        gpp_sheets=r.get("gpp_sheets"), income_account=r.income_account) for r in doc.items]
	inputs["less_items"] = [dict(less_item_description=r.less_item_description, less_weight=r.less_weight,
	                             less_rate=r.less_rate) for r in doc.get("less_items") or []]
	return dict(inputs=inputs, doc=_si_out(doc))


def _si_out(doc):
	d = doc.as_dict(convert_dates_to_str=True)
	keep = ("name", "naming_series", "company", "customer", "customer_name", "posting_date", "posting_time",
	        "set_posting_time", "due_date", "delivery_challan", "tax_category", "taxes_and_charges",
	        "place_of_supply", "billing_address_gstin", "customer_address", "address_display", "currency",
	        "selling_price_list", "debit_to", "apply_discount_on", "additional_discount_percentage",
	        "discount_amount", "freight", "total_qty", "total", "net_total", "total_taxes_and_charges",
	        "grand_total", "rounding_adjustment", "rounded_total", "in_words", "total_less_amount", "docstatus", "is_return", "return_against", "update_outstanding_for_self")
	out = {k: d.get(k) for k in keep}
	out["items"] = [{k: r.get(k) for k in ("item_code", "item_name", "description", "qty", "uom", "rate",
	                                        "price_list_rate", "amount", "gpp_sheets", "size", "mm",
	                                        "income_account", "gst_hsn_code")} for r in d.get("items", [])]
	out["taxes"] = [{k: r.get(k) for k in ("charge_type", "account_head", "description", "rate",
	                                        "tax_amount", "total")} for r in d.get("taxes", [])]
	out["less_items"] = [{k: r.get(k) for k in ("less_item_description", "less_weight", "less_rate",
	                                             "less_amount")} for r in d.get("less_items", [])]
	return out


@frappe.whitelist(methods=["POST"])
def si_compute(doc):
	"""Preview: run Sales Invoice validation (ERPNext + India Compliance) without saving anything."""
	si = _si_from_inputs(doc)
	warnings = []
	try:
		si._action = "save"
		# A real save names the invoice before validating; the preview uses a short placeholder
		# (no number is taken from the series) so India Compliance's invoice-number checks can run
		if si.is_new():
			si.name = "PREVIEW"
		si.run_method("validate")
	except Exception as e:
		# Not complete yet (e.g. no customer): still fill what ERPNext can and calculate totals
		warnings.append(frappe.utils.strip_html_tags(str(e)) or e.__class__.__name__)
		try:
			si.recalc_less_items()
			si.set_missing_values()
			si.calculate_taxes_and_totals()
		except Exception as e2:
			warnings.append(frappe.utils.strip_html_tags(str(e2)))
	finally:
		frappe.db.rollback()
	msgs = [frappe.utils.strip_html_tags(frappe.parse_json(m).get("message", "")) for m in frappe.local.message_log
	        if isinstance(m, str)] if getattr(frappe.local, "message_log", None) else []
	frappe.local.message_log = []
	return dict(doc=_si_out(si), warnings=[w for w in warnings + msgs if w])


@frappe.whitelist(methods=["POST"])
def si_save(doc, submit=0):
	"""Save (and optionally submit) through ERPNext's normal insert / save / submit."""
	si = _si_from_inputs(doc)
	if si.is_new():
		si.insert()
	else:
		si.save()
	if frappe.utils.cint(submit):
		si.submit()
	return dict(name=si.name, docstatus=si.docstatus)


@frappe.whitelist()
def si_form_data(company, customer=None):
	_check_company(company)
	from erpnext.stock.doctype.delivery_note.delivery_note import get_next_challan_number

	out = dict(
		next_no=get_next_challan_number(company, 0, "S"),
		customers=frappe.get_list("Customer", filters={"disabled": 0}, fields=["name", "customer_name"],
		                          order_by="customer_name asc", limit_page_length=0),
		items=frappe.get_list("Item", filters={"disabled": 0, "is_sales_item": 1},
		                      fields=["name", "item_name", "stock_uom"], order_by="item_name asc", limit_page_length=0),
		templates=frappe.get_list("Sales Taxes and Charges Template", filters={"company": company, "disabled": 0},
		                          pluck="name", order_by="name asc"),
		tax_categories=frappe.get_list("Tax Category", filters={"disabled": 0}, pluck="name", order_by="name asc"),
		income_account=frappe.get_cached_value("Company", company, "default_income_account"),
		delivery_notes=[],
	)
	if customer:
		# Same filter the desk form uses for Delivery Challan
		out["delivery_notes"] = frappe.get_list(
			"Delivery Note", filters={"customer": customer, "company": company, "status": "To Bill", "docstatus": 1},
			fields=["name", "posting_date", "grand_total"], order_by="posting_date desc")
	return out


# ── Shared preview / save for Hub forms ──────────────────────────────────────

def _run_preview(doc):
	"""Run the document's own validation (and doc-event hooks) without saving; always roll back."""
	warnings = []
	try:
		doc._action = "save"
		doc.run_method("validate")
	except Exception as e:
		warnings.append(frappe.utils.strip_html_tags(str(e)) or e.__class__.__name__)
	finally:
		frappe.db.rollback()
	msgs = []
	for m in getattr(frappe.local, "message_log", None) or []:
		try:
			msgs.append(frappe.utils.strip_html_tags((frappe.parse_json(m) if isinstance(m, str) else m).get("message", "")))
		except Exception:
			pass
	frappe.local.message_log = []
	return list(dict.fromkeys(w for w in warnings + msgs if w))  # same message can come from both


def _run_save(doc, submit):
	if doc.is_new():
		doc.insert()
	else:
		doc.save()
	if frappe.utils.cint(submit):
		doc.submit()
	return dict(name=doc.name, docstatus=doc.docstatus)


def _load_draft(doctype, name, company):
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("write")
	if doc.docstatus != 0:
		frappe.throw(_("{0} {1} is not a draft").format(_(doctype), name))
	if company and doc.company != company:
		frappe.throw(_("{0} {1} belongs to {2}").format(_(doctype), name, doc.company))
	return doc


# ── Payment Entry (Hub form) ─────────────────────────────────────────────────
# User inputs only; ERPNext's Payment Entry code fills party account, balances, currencies, exchange
# rates, reference details, totals and remarks. The bank / cash side comes from the Mode of Payment
# through ERPNext's get_bank_cash_account, exactly as the desk form does.

PE_INPUTS = ("payment_type", "party_type", "party", "posting_date", "mode_of_payment", "paid_amount",
             "reference_no", "reference_date", "remarks")


def _pe_from_inputs(data):
	from erpnext.accounts.doctype.sales_invoice.sales_invoice import get_bank_cash_account

	data = frappe.parse_json(data) or {}
	company = data.get("company")
	_check_company(company)
	if data.get("name"):
		doc = _load_draft("Payment Entry", data["name"], company)
	else:
		frappe.has_permission("Payment Entry", "create", throw=True)
		doc = frappe.new_doc("Payment Entry")
		doc.company = company

	party_changed = (data.get("party") or None) != (doc.party or None) or data.get("payment_type") != doc.payment_type
	for f in PE_INPUTS:
		if f in data:
			doc.set(f, data[f] if data[f] != "" else None)
	if party_changed:
		# New party / direction: let ERPNext fetch the party account, name and balance again
		for f in ("party_name", "party_balance", "paid_from", "paid_to", "paid_from_account_currency",
		          "paid_to_account_currency", "contact_person", "contact_email", "party_bank_account", "bank_account"):
			doc.set(f, None)
	doc.party_type = doc.party_type or ("Customer" if doc.payment_type == "Receive" else "Supplier")

	# Bank / cash side (desk: mode_of_payment → get_bank_cash_account); the user may also pick the account
	bank_field = "paid_to" if doc.payment_type == "Receive" else "paid_from"
	account = data.get("bank_account_head")
	if not account and doc.mode_of_payment:
		try:
			account = get_bank_cash_account(doc.mode_of_payment, company).get("account")
		except Exception:
			account = None
	if account:
		doc.set(bank_field, account)
		doc.set(bank_field + "_account_currency", None)

	# Same currency on both sides: received = paid (desk does this on paid_amount change)
	doc.received_amount = doc.paid_amount

	doc.set("references", [])
	for r in data.get("references") or []:
		if flt(r.get("allocated_amount")) and r.get("reference_doctype") and r.get("reference_name"):
			doc.append("references", dict(reference_doctype=r["reference_doctype"], reference_name=r["reference_name"],
			                              allocated_amount=flt(r["allocated_amount"])))
	return doc


def _pe_out(doc):
	d = doc.as_dict(convert_dates_to_str=True)
	keep = ("name", "company", "payment_type", "party_type", "party", "party_name", "posting_date", "mode_of_payment",
	        "paid_from", "paid_to", "paid_amount", "received_amount", "party_balance", "paid_from_account_balance",
	        "paid_to_account_balance", "total_allocated_amount", "unallocated_amount", "difference_amount",
	        "reference_no", "reference_date", "remarks", "title", "base_in_words", "docstatus")
	out = {k: d.get(k) for k in keep}
	out["references"] = [{k: r.get(k) for k in ("reference_doctype", "reference_name", "due_date", "total_amount",
	                                             "outstanding_amount", "allocated_amount", "bill_no")}
	                     for r in d.get("references", [])]
	return out


@frappe.whitelist(methods=["POST"])
def pe_compute(doc):
	pe = _pe_from_inputs(doc)
	warnings = _run_preview(pe)
	return dict(doc=_pe_out(pe), warnings=warnings)


@frappe.whitelist(methods=["POST"])
def pe_save(doc, submit=0):
	return _run_save(_pe_from_inputs(doc), submit)


@frappe.whitelist(methods=["POST"])
def delete_draft(dt, name):
	"""Delete a draft through ERPNext's own delete_doc: its delete permission, on_trash hooks and
	'linked with' checks apply. Submitted or cancelled documents are never deleted here."""
	c = _cfg(dt)
	doc = frappe.get_doc(c["doctype"], name)
	if doc.docstatus != 0:
		frappe.throw(_("Only a draft can be deleted. {0} {1} is not a draft.").format(_(c["doctype"]), name))
	doc.check_permission("delete")
	frappe.delete_doc(c["doctype"], name)
	return name


# ── Document numbering (Masters) ─────────────────────────────────────────────
# Sales Invoice and Delivery Note names are made per company by their autoname() on this fork:
# "<ABBR>-.####" + "/<fiscal year>", e.g. GPP-0048/26-27 (ABBR = the Company's abbreviation). Each
# prefix has one counter in the Series table; the Hub changes it through Frappe's own Document
# Naming Settings "Update Series Number" logic (same counter update, logged as a Version). Allowed for
# System Manager and Accounts Manager (NUMBERING_ROLES).

NUMBERING_ROLES = ("System Manager", "Accounts Manager")


def _can_edit_numbering():
	return bool(set(NUMBERING_ROLES) & set(frappe.get_roles()))

NUMBERING = (
	dict(key="si", label="Sales Invoice", icon="🧾", prefix="{abbr}-", digits=4,
	     doctypes=(("Sales Invoice", {"is_return": 0}),)),
	dict(key="cr", label="Credit Note / Sales Return", icon="↩️", prefix="CR-{abbr}-", digits=2,
	     doctypes=(("Sales Invoice", {"is_return": 1}), ("Delivery Note", {"is_return": 1})),
	     note="Shared by Sales Invoice returns and Delivery Note returns"),
	dict(key="dn", label="Delivery Note", icon="🚚", prefix="DC-{abbr}-", digits=4,
	     doctypes=(("Delivery Note", {"is_return": 0}),)),
	dict(key="dntr", label="Inter-company Delivery Note", icon="🔁", prefix="DN-TR-{abbr}-", digits=3,
	     doctypes=(("Delivery Note", {"is_return": 0}),)),
)


def _fiscal_suffix():
	"""Same as the autoname() of Sales Invoice / Delivery Note: today's April–March year, e.g. 26-27."""
	t = getdate(nowdate())
	start = t.year - 1 if t.month < 4 else t.year
	return f"{str(start)[-2:]}-{str(start + 1)[-2:]}"


def _series_docs(cfg, prefix, fy):
	"""{number: document} for every document of this prefix and fiscal year (any status, amendments too)."""
	out = {}
	for doctype, _flt in cfg["doctypes"]:
		for r in frappe.get_all(doctype, filters={"name": ["like", f"{prefix}%/{fy}%"]},
		                        fields=["name", "posting_date", "docstatus"]):
			num = r.name[len(prefix):].split("/")[0]
			if num.isdigit():
				out.setdefault(int(num), dict(doctype=doctype, name=r.name, posting_date=str(r.posting_date or ""),
				                              docstatus=r.docstatus))
	return out


@frappe.whitelist()
def numbering_data(company):
	_check_company(company)
	from frappe.model.naming import NamingSeries

	abbr = frappe.get_cached_value("Company", company, "abbr")
	fy = _fiscal_suffix()
	rows = []
	for cfg in NUMBERING:
		prefix = cfg["prefix"].format(abbr=abbr)
		current = NamingSeries(prefix + "." + "#" * cfg["digits"]).get_current_value()
		docs = _series_docs(cfg, prefix, fy)
		used = max(docs) if docs else 0
		last = docs.get(used)
		nxt = current + 1
		rows.append(dict(key=cfg["key"], label=cfg["label"], icon=cfg["icon"], note=cfg.get("note"), prefix=prefix,
		                 digits=cfg["digits"], current=current, next=nxt, highest_used=used, last=last,
		                 used_numbers=sorted(docs),
		                 next_name=f"{prefix}{str(nxt).zfill(cfg['digits'])}/{fy}",
		                 pattern=f"{prefix}{'#' * cfg['digits']}/{fy}"))
	return dict(company=company, abbr=abbr, fiscal_year=fy, rows=rows,
	            can_edit=_can_edit_numbering())


@frappe.whitelist(methods=["POST"])
def numbering_update(company, key, next_number):
	"""Set the number the next document of this series gets (the counter becomes next − 1)."""
	_check_company(company)
	if not _can_edit_numbering():
		frappe.throw(_("Only a System Manager or Accounts Manager can change the numbering."), frappe.PermissionError)
	cfg = next((c for c in NUMBERING if c["key"] == key), None)
	if not cfg:
		frappe.throw(_("Unknown series"))
	next_number = frappe.utils.cint(next_number)
	if next_number < 1:
		frappe.throw(_("The next number must be 1 or more."))
	abbr = frappe.get_cached_value("Company", company, "abbr")
	prefix = cfg["prefix"].format(abbr=abbr)
	fy = _fiscal_suffix()
	# Any number is allowed (also below the current counter) as long as no document has that name yet
	docs = _series_docs(cfg, prefix, fy)
	if next_number in docs:
		frappe.throw(_("{0} already exists ({1}). Choose a number that is not used yet.").format(
			docs[next_number]["name"], docs[next_number]["doctype"]))

	# Same steps as DocumentNamingSettings.update_series_start(), whose only extra is a System Manager check
	from frappe.model.naming import NamingSeries

	series = NamingSeries(prefix + "." + "#" * cfg["digits"])
	previous = series.get_current_value()
	series.update_counter(next_number - 1)
	frappe.get_single("Document Naming Settings").create_version_log_for_change(
		series.get_prefix(), previous, next_number - 1)
	return numbering_data(company)


@frappe.whitelist()
def gl_voucher_parties(company, account, from_date, to_date):
	"""For an account's ledger (e.g. a bank): the customers / suppliers in each of its vouchers, read
	from the same vouchers' GL entries. The ledger's "Against" often shows only "Debtors - X"; this gives
	the names, and lets the Hub filter the ledger to one customer."""
	_check_company(company)
	frappe.has_permission("GL Entry", throw=True)
	rows = frappe.db.sql(
		"""
		SELECT DISTINCT g.voucher_no, g.party_type, g.party
		FROM `tabGL Entry` g
		WHERE g.company = %(company)s AND g.is_cancelled = 0
		  AND g.party_type IN ('Customer', 'Supplier') AND IFNULL(g.party, '') != ''
		  AND g.voucher_no IN (
			SELECT a.voucher_no FROM `tabGL Entry` a
			WHERE a.company = %(company)s AND a.account = %(account)s AND a.is_cancelled = 0
			  AND a.posting_date BETWEEN %(from_date)s AND %(to_date)s)
		""",
		dict(company=company, account=account, from_date=getdate(from_date), to_date=getdate(to_date)),
		as_dict=True,
	)
	names = {}
	for pt, field in (("Customer", "customer_name"), ("Supplier", "supplier_name")):
		ids = sorted({r.party for r in rows if r.party_type == pt})
		if ids:
			for n in frappe.get_all(pt, filters={"name": ["in", ids]}, fields=["name", f"{field} as label"]):
				names[(pt, n.name)] = n.label or n.name
	vouchers, parties = {}, {}
	for r in rows:
		key = f"{r.party_type}::{r.party}"
		vouchers.setdefault(r.voucher_no, []).append(key)
		parties[key] = dict(key=key, party_type=r.party_type, party=r.party, label=names.get((r.party_type, r.party), r.party))
	return dict(vouchers=vouchers, parties=sorted(parties.values(), key=lambda p: (p["party_type"], p["label"].lower())))


@frappe.whitelist()
def gstr1_form_data(company):
	"""Company GSTINs and addresses for the GSTR-1 filters (same choices as the desk report)."""
	_check_company(company)
	from india_compliance.gst_india.utils import get_gstin_list

	addresses = frappe.get_all("Dynamic Link", filters={"link_doctype": "Company", "link_name": company,
	                                                       "parenttype": "Address"}, pluck="parent")
	return dict(
		gstins=get_gstin_list(company) or [],
		addresses=frappe.get_all("Address", filters={"name": ["in", addresses or [""]], "disabled": 0},
		                         fields=["name", "gstin", "city"], order_by="name asc"),
	)


@frappe.whitelist(methods=["POST"])
def cancel_submitted(dt, name):
	"""Cancel through ERPNext's own cancel (same as the desk's Cancel): reverses the ledger and stock
	entries; refused with ERPNext's message when submitted documents still link to it."""
	c = _cfg(dt)
	doc = frappe.get_doc(c["doctype"], name)
	if doc.docstatus != 1:
		frappe.throw(_("Only a submitted document can be cancelled. {0} {1} is not submitted.").format(_(c["doctype"]), name))
	doc.check_permission("cancel")
	doc.cancel()
	return name


@frappe.whitelist(methods=["POST"])
def amend_cancelled(dt, name):
	"""Amend like the desk: a new draft copied from the cancelled document (amended_from set, so it is
	named <name>-1), which the user then edits and submits."""
	c = _cfg(dt)
	doc = frappe.get_doc(c["doctype"], name)
	if doc.docstatus != 2:
		frappe.throw(_("Only a cancelled document can be amended. {0} {1} is not cancelled.").format(_(c["doctype"]), name))
	if not frappe.has_permission(c["doctype"], "amend", doc=doc):
		frappe.throw(_("You are not allowed to amend {0}").format(_(c["doctype"])), frappe.PermissionError)
	if existing := frappe.db.get_value(c["doctype"], {"amended_from": name}, "name"):
		frappe.throw(_("{0} is already amended as {1}.").format(name, existing))
	new = frappe.copy_doc(doc)  # like the desk's amend, no_copy fields are kept too
	new.amended_from = doc.name
	new.docstatus = 0
	for f in ("cancel_reason", "amendment_date"):
		if new.meta.has_field(f):
			new.set(f, None)
	new.insert()
	return new.name


@frappe.whitelist(methods=["POST"])
def entry_change_date(dt, name, posting_date):
	"""New Posting Date on a submitted Payment Entry or Journal Entry: an ordinary save of the
	submitted document, so ERPNext's own update-after-submit checks run and the doctype's
	on_update_after_submit re-posts the GL and Payment Ledger entries on the new date."""
	doctype = {"payment-entry": "Payment Entry", "journal-entry": "Journal Entry"}.get(dt)
	if not doctype:
		frappe.throw(_("The date can be changed here only for Payment Entry and Journal Entry."))
	doc = frappe.get_doc(doctype, name)
	if doc.docstatus != 1:
		frappe.throw(_("Only a submitted {0}'s date can be changed here.").format(_(doctype)))
	doc.check_permission("write")
	if getdate(posting_date) == getdate(doc.posting_date):
		return str(doc.posting_date)
	doc.posting_date = getdate(posting_date)
	doc.save()
	return str(doc.posting_date)


@frappe.whitelist()
def pe_outstanding(company, party_type, party, payment_type, posting_date=None):
	"""Outstanding invoices of the party, from ERPNext's get_outstanding_reference_documents."""
	_check_company(company)
	from erpnext.accounts.doctype.payment_entry.payment_entry import get_outstanding_reference_documents
	from erpnext.accounts.party import get_party_account

	party_account = get_party_account(party_type, party, company)
	rows = get_outstanding_reference_documents(dict(
		posting_date=posting_date or nowdate(), company=company, party_type=party_type, payment_type=payment_type,
		party=party, party_account=party_account, get_outstanding_invoices=True, get_orders_to_be_billed=False,
	)) or []
	return [dict(reference_doctype=r.get("voucher_type"), reference_name=r.get("voucher_no"),
	             posting_date=str(r.get("posting_date") or ""), due_date=str(r.get("due_date") or ""),
	             invoice_amount=flt(r.get("invoice_amount")), outstanding_amount=flt(r.get("outstanding_amount")),
	             bill_no=r.get("bill_no")) for r in rows]


@frappe.whitelist()
def pe_load(name=None, from_dt=None, from_name=None):
	"""Inputs for the form: an existing draft, or a new payment against an invoice (ERPNext's get_payment_entry)."""
	if name:
		doc = frappe.get_doc("Payment Entry", name)
		doc.check_permission("write")
		if doc.docstatus != 0:
			frappe.throw(_("Payment Entry {0} is not a draft").format(name))
	else:
		from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry

		c = _cfg(from_dt)
		frappe.get_doc(c["doctype"], from_name).check_permission("read")
		doc = get_payment_entry(c["doctype"], from_name)
	inputs = {f: doc.get(f) for f in PE_INPUTS}
	for f in ("posting_date", "reference_date"):
		inputs[f] = str(inputs[f]) if inputs[f] else ""
	inputs.update(name=doc.name if name else None, company=doc.company,
	              bank_account_head=doc.paid_to if doc.payment_type == "Receive" else doc.paid_from,
	              references=[dict(reference_doctype=r.reference_doctype, reference_name=r.reference_name,
	                               allocated_amount=flt(r.allocated_amount)) for r in doc.references])
	return dict(inputs=inputs, doc=_pe_out(doc))


@frappe.whitelist()
def pe_form_data(company):
	_check_company(company)
	return dict(
		modes=frappe.get_list("Mode of Payment", filters={"enabled": 1}, pluck="name", order_by="name asc"),
		bank_accounts=frappe.get_list("Account", filters={"company": company, "is_group": 0, "account_type": ["in", ["Bank", "Cash"]]},
		                              pluck="name", order_by="name asc"),
		customers=frappe.get_list("Customer", filters={"disabled": 0}, fields=["name", "customer_name as label"],
		                          order_by="customer_name asc", limit_page_length=0),
		suppliers=frappe.get_list("Supplier", filters={"disabled": 0}, fields=["name", "supplier_name as label"],
		                          order_by="supplier_name asc", limit_page_length=0),
	)


# ── Journal Entry (Hub form) ─────────────────────────────────────────────────
# Each account row goes through ERPNext's get_account_details_and_party_type (party type, account type,
# currency, exchange rate — what the desk form does when an account is picked); the entry is then
# validated by Journal Entry's own code (company-currency amounts, totals, difference, remarks …).

JE_INPUTS = ("voucher_type", "posting_date", "cheque_no", "cheque_date", "user_remark", "company_gstin")
JE_ROW_INPUTS = ("account", "party", "debit_in_account_currency", "credit_in_account_currency", "cost_center",
                 "reference_type", "reference_name")


def _je_from_inputs(data):
	from erpnext.accounts.doctype.journal_entry.journal_entry import get_account_details_and_party_type

	data = frappe.parse_json(data) or {}
	company = data.get("company")
	_check_company(company)
	if data.get("name"):
		doc = _load_draft("Journal Entry", data["name"], company)
	else:
		frappe.has_permission("Journal Entry", "create", throw=True)
		doc = frappe.new_doc("Journal Entry")
		doc.company = company
	for f in JE_INPUTS:
		if f in data:
			doc.set(f, data[f] if data[f] != "" else None)
	doc.voucher_type = doc.voucher_type or "Journal Entry"
	doc.posting_date = doc.posting_date or nowdate()
	# India Compliance needs the Company GSTIN when a GST account is used; like its desk form script,
	# a company with a single GSTIN gets it filled in, otherwise the user picks one
	if doc.meta.has_field("company_gstin") and not doc.company_gstin:
		gstins = _company_gstins(company)
		if len(gstins) == 1:
			doc.company_gstin = gstins[0]

	default_cc = frappe.get_cached_value("Company", company, "cost_center")
	existing = {r.name: r for r in doc.get("accounts")} if not doc.is_new() else {}
	rows = []
	for r in data.get("accounts") or []:
		if not r.get("account"):
			continue
		row = existing.get(r.get("name"))
		if not row:
			row = frappe.get_doc(dict(doctype="Journal Entry Account", parenttype="Journal Entry", parentfield="accounts"))
		for f in JE_ROW_INPUTS:
			if f in r:
				row.set(f, r[f] if r[f] != "" else None)
		row.debit_in_account_currency = flt(row.debit_in_account_currency)
		row.credit_in_account_currency = flt(row.credit_in_account_currency)
		details = get_account_details_and_party_type(row.account, doc.posting_date, company,
		                                             debit=row.debit_in_account_currency,
		                                             credit=row.credit_in_account_currency) or {}
		for k, v in details.items():
			if k == "party" and row.get("party") and details.get("party_type"):
				continue
			row.set(k, v)
		if not row.party_type:
			row.party = None
		if not row.reference_type:
			row.reference_name = None
		row.cost_center = row.cost_center or default_cc
		rows.append(row)
	doc.set("accounts", [])
	for row in rows:
		doc.append("accounts", row)
	return doc


def _company_gstins(company):
	"""The company's GSTINs, as India Compliance offers them on the desk form (get_gstin_options)."""
	try:
		from india_compliance.gst_india.utils import get_gstin_list
	except ImportError:
		return []
	return get_gstin_list(company) or []


def _je_out(doc):
	d = doc.as_dict(convert_dates_to_str=True)
	keep = ("name", "company", "voucher_type", "posting_date", "cheque_no", "cheque_date", "user_remark", "title", "company_gstin",
	        "total_debit", "total_credit", "difference", "total_amount_in_words", "remark", "docstatus")
	out = {k: d.get(k) for k in keep}
	out["accounts"] = [{k: r.get(k) for k in ("account", "account_type", "account_currency", "party_type", "party", "debit", "credit",
	                                           "debit_in_account_currency", "credit_in_account_currency",
	                                           "cost_center", "reference_type", "reference_name")}
	                   for r in d.get("accounts", [])]
	return out


@frappe.whitelist(methods=["POST"])
def je_compute(doc):
	je = _je_from_inputs(doc)
	warnings = _run_preview(je)
	return dict(doc=_je_out(je), warnings=warnings)


@frappe.whitelist(methods=["POST"])
def je_save(doc, submit=0):
	return _run_save(_je_from_inputs(doc), submit)


@frappe.whitelist()
def je_load(name):
	doc = frappe.get_doc("Journal Entry", name)
	doc.check_permission("write")
	if doc.docstatus != 0:
		frappe.throw(_("Journal Entry {0} is not a draft").format(name))
	inputs = {f: doc.get(f) for f in JE_INPUTS}
	for f in ("posting_date", "cheque_date"):
		inputs[f] = str(inputs[f]) if inputs[f] else ""
	inputs.update(name=doc.name, company=doc.company,
	              accounts=[dict(name=r.name, account=r.account, party=r.party, cost_center=r.cost_center,
	                             reference_type=r.reference_type or "", reference_name=r.reference_name or "",
	                             debit_in_account_currency=flt(r.debit_in_account_currency),
	                             credit_in_account_currency=flt(r.credit_in_account_currency)) for r in doc.accounts])
	return dict(inputs=inputs, doc=_je_out(doc))


@frappe.whitelist()
def je_form_data(company):
	_check_company(company)
	return dict(
		voucher_types=[v for v in (frappe.get_meta("Journal Entry").get_options("voucher_type") or "").split("\n") if v],
		gstins=_company_gstins(company),
		reference_types=[v for v in (frappe.get_meta("Journal Entry Account").get_options("reference_type") or "").split("\n") if v],
		accounts=frappe.get_list("Account", filters={"company": company, "is_group": 0, "disabled": 0},
		                         fields=["name", "account_type"], order_by="name asc", limit_page_length=0),
		cost_centers=frappe.get_list("Cost Center", filters={"company": company, "is_group": 0}, pluck="name"),
		customers=frappe.get_list("Customer", filters={"disabled": 0}, fields=["name", "customer_name as label"],
		                          order_by="customer_name asc", limit_page_length=0),
		suppliers=frappe.get_list("Supplier", filters={"disabled": 0}, fields=["name", "supplier_name as label"],
		                          order_by="supplier_name asc", limit_page_length=0),
	)


@frappe.whitelist()
def je_references(company, reference_type, account=None, party_type=None, party=None, cost_center=None):
	"""Documents a Journal Entry row can refer to — the same filters the desk form applies to Reference Name."""
	_check_company(company)
	if reference_type == "Journal Entry":
		from erpnext.accounts.doctype.journal_entry.journal_entry import get_against_jv

		rows = get_against_jv("Journal Entry", "", "name", 0, 200, {"account": account, "party": party or ""}) or []
		return [dict(value=r[0], label=frappe.utils.formatdate(r[1]), sub=(r[2] or "")[:80]) for r in rows]

	meta = frappe.get_meta(reference_type)
	filters = [[reference_type, "docstatus", "=", 1]]
	if meta.has_field("company"):
		filters.append([reference_type, "company", "=", company])
	if reference_type in ("Sales Invoice", "Purchase Invoice"):
		filters.append([reference_type, "outstanding_amount", "!=", 0])
		if cost_center:
			filters.append([reference_type, "cost_center", "in", ["", cost_center]])
		if account:
			filters.append([reference_type, "debit_to" if reference_type == "Sales Invoice" else "credit_to", "=", account])
	if reference_type in ("Sales Order", "Purchase Order"):
		filters.append([reference_type, "per_billed", "<", 100])
	if party_type and party:
		party_field = "customer" if reference_type.startswith("Sales") else ("supplier" if reference_type.startswith("Purchase") else "")
		if party_field:
			filters.append([reference_type, party_field, "=", party])

	fields = ["name"] + [f for f in ("posting_date", "transaction_date", "outstanding_amount", "grand_total") if meta.has_field(f)]
	rows = frappe.get_list(reference_type, filters=filters, fields=fields, order_by="creation desc", limit_page_length=200)
	out = []
	for r in rows:
		date = r.get("posting_date") or r.get("transaction_date")
		amt = r.get("outstanding_amount") if r.get("outstanding_amount") is not None else r.get("grand_total")
		out.append(dict(value=r.name, label=frappe.utils.formatdate(date) if date else "",
		                sub=("Outstanding " if r.get("outstanding_amount") is not None else "Total ") + frappe.utils.fmt_money(amt or 0, currency="INR") if amt is not None else ""))
	return out


# ── Purchase Invoice (Hub form) ──────────────────────────────────────────────
# Same approach as the Sales Invoice form: only user inputs; supplier details, GST template and taxes
# (India Compliance), item details (rate, UOM, expense account), due date and totals come from
# ERPNext's own Purchase Invoice code.

PI_HEADER_INPUTS = (
	"company", "supplier", "posting_date", "set_posting_time", "due_date", "bill_no", "bill_date",
	"tax_category", "taxes_and_charges", "is_reverse_charge", "apply_tds", "apply_discount_on",
	"additional_discount_percentage", "discount_amount", "master_rate", "remarks", "is_return", "return_against", "update_outstanding_for_self",
)
PI_LINK_FIELDS = ("purchase_invoice_item", "po_detail", "purchase_order", "pr_detail", "purchase_receipt", "expense_account",
                  "warehouse", "cost_center", "item_name", "uom", "conversion_factor", "batch_no", "serial_no")
PI_ITEM_INPUTS = ("item_code", "qty", "rate", "description", "uom")
PI_PARTY_FIELDS = (
	"supplier_name", "supplier_address", "address_display", "contact_person", "contact_display", "contact_mobile",
	"contact_email", "shipping_address", "tax_id", "tax_category", "taxes_and_charges", "place_of_supply",
	"supplier_gstin", "gst_category", "due_date", "payment_terms_template", "credit_to", "buying_price_list",
	"tax_withholding_category",
)
PI_ITEM_FETCHED = (
	"item_name", "description", "uom", "stock_uom", "conversion_factor", "price_list_rate", "rate", "expense_account",
	"item_tax_template", "gst_hsn_code", "size", "mm", "image", "item_group", "brand",
)


def _pi_from_inputs(data):
	data = frappe.parse_json(data) or {}
	company = data.get("company")
	_check_company(company)
	is_new = not data.get("name")
	if is_new:
		frappe.has_permission("Purchase Invoice", "create", throw=True)
		doc = frappe.new_doc("Purchase Invoice")
		for f in PI_HEADER_INPUTS:
			if data.get(f) not in (None, ""):
				doc.set(f, data[f])
	else:
		doc = _load_draft("Purchase Invoice", data["name"], company)
		if data.get("supplier") != doc.supplier:
			for f in PI_PARTY_FIELDS:
				if doc.meta.has_field(f):
					doc.set(f, None)
			doc.set("taxes", [])
			doc.set("payment_schedule", [])
		template_changed = (data.get("taxes_and_charges") or None) != (doc.taxes_and_charges or None)
		for f in PI_HEADER_INPUTS:
			if f == "company" or f not in data or (f == "taxes_and_charges" and not template_changed):
				continue
			doc.set(f, data[f] if data[f] != "" else None)
		if template_changed:
			doc.set("taxes", [])

	item_meta = frappe.get_meta("Purchase Invoice Item")
	existing = {r.name: r for r in doc.get("items")} if not is_new else {}
	rows = []
	for row in data.get("items") or []:
		if not row.get("item_code"):
			continue
		child = existing.get(row.get("name"))
		if child:
			# Keep the existing row (and its links, e.g. Purchase Receipt / Order); update only what the user can change
			if child.item_code != row["item_code"]:
				for f in PI_ITEM_FETCHED:
					if item_meta.has_field(f):
						child.set(f, None)
			for f in PI_ITEM_INPUTS:
				if row.get(f) not in (None, ""):
					child.set(f, row[f])
		else:
			vals = {f: row[f] for f in PI_ITEM_INPUTS if row.get(f) not in (None, "")}
			vals.update({k: v for k, v in (row.get("links") or {}).items() if k in PI_LINK_FIELDS and v not in (None, "")})
			child = frappe.get_doc(dict(vals, doctype="Purchase Invoice Item", parenttype="Purchase Invoice", parentfield="items"))
		# Same as the desk client script: Size / MM come from the Item master
		size_mm = frappe.db.get_value("Item", child.item_code, ["size", "mm"], as_dict=True) or {}
		for f in ("size", "mm"):
			if item_meta.has_field(f) and size_mm.get(f) is not None:
				child.set(f, size_mm[f])
		rows.append(child)
	doc.set("items", [])
	for child in rows:
		doc.append("items", child)

	# Desk order: supplier / items fetch their details (incl. GST template and taxes) before validation
	try:
		doc.set_missing_values()
	except Exception:
		pass
	if is_new and data.get("taxes_and_charges"):
		doc.taxes_and_charges = data["taxes_and_charges"]
		doc.set("taxes", [])
	if doc.taxes_and_charges and not doc.get("taxes"):
		doc.append_taxes_from_master()
	return doc


def _pi_out(doc):
	d = doc.as_dict(convert_dates_to_str=True)
	keep = ("name", "company", "supplier", "supplier_name", "posting_date", "posting_time", "set_posting_time", "due_date",
	        "bill_no", "bill_date", "tax_category", "taxes_and_charges", "place_of_supply", "supplier_gstin",
	        "is_reverse_charge", "apply_tds", "currency", "credit_to", "apply_discount_on", "additional_discount_percentage",
	        "discount_amount", "master_rate", "total_qty", "total", "net_total", "taxes_and_charges_added",
	        "taxes_and_charges_deducted", "total_taxes_and_charges", "grand_total", "rounding_adjustment",
	        "rounded_total", "in_words", "docstatus", "is_return", "return_against", "update_outstanding_for_self")
	out = {k: d.get(k) for k in keep}
	out["items"] = [{k: r.get(k) for k in ("item_code", "item_name", "description", "qty", "uom", "rate", "amount",
	                                        "size", "mm", "expense_account", "gst_hsn_code")} for r in d.get("items", [])]
	out["taxes"] = [{k: r.get(k) for k in ("charge_type", "add_deduct_tax", "account_head", "description", "rate",
	                                        "tax_amount", "total")} for r in d.get("taxes", [])]
	return out


@frappe.whitelist(methods=["POST"])
def pi_compute(doc):
	pi = _pi_from_inputs(doc)
	if pi.is_new():
		pi.name = "PREVIEW"
	warnings = _run_preview(pi)
	return dict(doc=_pi_out(pi), warnings=warnings)


@frappe.whitelist(methods=["POST"])
def pi_save(doc, submit=0):
	return _run_save(_pi_from_inputs(doc), submit)


@frappe.whitelist()
def pi_load(name):
	doc = _load_draft("Purchase Invoice", name, None)
	inputs = {f: doc.get(f) for f in PI_HEADER_INPUTS}
	for f in ("posting_date", "due_date", "bill_date"):
		inputs[f] = str(inputs[f]) if inputs[f] else ""
	inputs["name"] = doc.name
	inputs["items"] = [dict(name=r.name, item_code=r.item_code, qty=r.qty, rate=r.rate, description=r.description,
	                        uom=r.uom) for r in doc.items]
	return dict(inputs=inputs, doc=_pi_out(doc))


@frappe.whitelist()
def pi_form_data(company):
	_check_company(company)
	return dict(
		suppliers=frappe.get_list("Supplier", filters={"disabled": 0}, fields=["name", "supplier_name as label"],
		                          order_by="supplier_name asc", limit_page_length=0),
		items=frappe.get_list("Item", filters={"disabled": 0, "is_purchase_item": 1},
		                      fields=["name", "item_name", "stock_uom"], order_by="item_name asc", limit_page_length=0),
		templates=frappe.get_list("Purchase Taxes and Charges Template", filters={"company": company, "disabled": 0},
		                          pluck="name", order_by="name asc"),
		tax_categories=frappe.get_list("Tax Category", filters={"disabled": 0}, pluck="name", order_by="name asc"),
	)


@frappe.whitelist()
def pi_receipt_load(name):
	"""A new Purchase Invoice for a submitted Purchase Receipt, as ERPNext's 'Create → Purchase Invoice'
	maps it (only what is not yet invoiced or returned; rows keep their receipt links)."""
	from erpnext.stock.doctype.purchase_receipt.purchase_receipt import make_purchase_invoice

	frappe.get_doc("Purchase Receipt", name).check_permission("read")
	frappe.has_permission("Purchase Invoice", "create", throw=True)
	doc = make_purchase_invoice(name)
	inputs = {f: doc.get(f) for f in PI_HEADER_INPUTS}
	for f in ("posting_date", "due_date", "bill_date"):
		inputs[f] = str(inputs[f]) if inputs[f] else ""
	inputs.update(name=None, posting_date="", due_date="", is_return=0, return_against=None)
	inputs["items"] = [dict(item_code=r.item_code, qty=r.qty, rate=r.rate, description=r.description, uom=r.uom,
	                        links={f: r.get(f) for f in PI_LINK_FIELDS}) for r in doc.items]
	return dict(inputs=inputs, doc=_pi_out(doc))


# ── Purchase Receipt (Hub form) ──────────────────────────────────────────────
# Same inputs as the desk form, including the fork's "📦 Add Rolls" (one item row per roll, weight as the
# quantity, "Roll n" as the description) and Master Rate. Supplier details, GST template and taxes, item
# details, warehouses and totals come from ERPNext's own Purchase Receipt code; on submit it gives each
# row its roll id (item_id) that Delivery Notes pick from.

PR_HEADER_INPUTS = (
	"company", "supplier", "posting_date", "set_posting_time", "supplier_delivery_note", "set_warehouse",
	"tax_category", "taxes_and_charges", "is_reverse_charge", "apply_discount_on", "additional_discount_percentage",
	"discount_amount", "master_rate", "remarks", "transporter", "lr_no", "lr_date", "vehicle_no",
)
PR_ITEM_INPUTS = ("item_code", "qty", "rate", "uom", "warehouse", "description")
PR_PARTY_FIELDS = (
	"supplier_name", "supplier_address", "address_display", "contact_person", "contact_display", "contact_mobile",
	"contact_email", "shipping_address", "tax_id", "tax_category", "taxes_and_charges", "place_of_supply",
	"supplier_gstin", "gst_category", "buying_price_list",
)


def _default_store(company):
	"""'Stores - <abbr>', the warehouse the desk's Add Rolls dialog defaults to (if it exists)."""
	abbr = frappe.get_cached_value("Company", company, "abbr")
	name = f"Stores - {abbr}"
	return name if frappe.db.exists("Warehouse", {"name": name, "is_group": 0}) else None


def _pr_from_inputs(data):
	data = frappe.parse_json(data) or {}
	company = data.get("company")
	_check_company(company)
	is_new = not data.get("name")
	if is_new:
		frappe.has_permission("Purchase Receipt", "create", throw=True)
		doc = frappe.new_doc("Purchase Receipt")
		for f in PR_HEADER_INPUTS:
			if data.get(f) not in (None, ""):
				doc.set(f, data[f])
	else:
		doc = _load_draft("Purchase Receipt", data["name"], company)
		if data.get("supplier") != doc.supplier:
			for f in PR_PARTY_FIELDS:
				if doc.meta.has_field(f):
					doc.set(f, None)
			doc.set("taxes", [])
		template_changed = (data.get("taxes_and_charges") or None) != (doc.taxes_and_charges or None)
		for f in PR_HEADER_INPUTS:
			if f == "company" or f not in data or (f == "taxes_and_charges" and not template_changed):
				continue
			doc.set(f, data[f] if data[f] != "" else None)
		if template_changed:
			doc.set("taxes", [])

	# Rows without their own warehouse go to the Accepted Warehouse (desk: set_warehouse fills the rows)
	default_wh = doc.set_warehouse or _default_store(company)
	item_meta = frappe.get_meta("Purchase Receipt Item")
	existing = {r.name: r for r in doc.get("items")} if not is_new else {}
	rows = []
	for row in data.get("items") or []:
		if not row.get("item_code"):
			continue
		child = existing.get(row.get("name"))
		if child:
			if child.item_code != row["item_code"]:
				for f in PI_ITEM_FETCHED:
					if item_meta.has_field(f):
						child.set(f, None)
			for f in PR_ITEM_INPUTS:
				if row.get(f) not in (None, ""):
					child.set(f, row[f])
		else:
			child = frappe.get_doc(dict({f: row[f] for f in PR_ITEM_INPUTS if row.get(f) not in (None, "")},
			                            doctype="Purchase Receipt Item", parenttype="Purchase Receipt", parentfield="items"))
		if not child.warehouse:
			child.warehouse = default_wh
		# desk: changing Accepted Qty updates Received Qty (= accepted + rejected)
		child.received_qty = flt(child.qty) + flt(child.get("rejected_qty"))
		# Same as the desk client script: Size / MM come from the Item master
		size_mm = frappe.db.get_value("Item", child.item_code, ["size", "mm"], as_dict=True) or {}
		for f in ("size", "mm"):
			if item_meta.has_field(f) and size_mm.get(f) is not None:
				child.set(f, size_mm[f])
		rows.append(child)
	doc.set("items", [])
	for child in rows:
		doc.append("items", child)

	try:
		doc.set_missing_values()
	except Exception:
		pass
	if is_new and data.get("taxes_and_charges"):
		doc.taxes_and_charges = data["taxes_and_charges"]
		doc.set("taxes", [])
	if doc.taxes_and_charges and not doc.get("taxes"):
		doc.append_taxes_from_master()
	return doc


def _pr_out(doc):
	d = doc.as_dict(convert_dates_to_str=True)
	keep = ("name", "company", "supplier", "supplier_name", "posting_date", "posting_time", "set_posting_time",
	        "supplier_delivery_note", "set_warehouse", "tax_category", "taxes_and_charges", "place_of_supply",
	        "supplier_gstin", "is_reverse_charge", "currency", "apply_discount_on", "additional_discount_percentage",
	        "discount_amount", "master_rate", "remarks", "transporter", "transporter_name", "lr_no", "lr_date",
	        "vehicle_no", "total_qty", "total", "net_total", "taxes_and_charges_added", "taxes_and_charges_deducted",
	        "total_taxes_and_charges", "grand_total", "rounding_adjustment", "rounded_total", "in_words", "docstatus")
	out = {k: d.get(k) for k in keep}
	out["items"] = [{k: r.get(k) for k in ("item_code", "item_name", "description", "qty", "uom", "rate", "amount",
	                                        "warehouse", "size", "mm", "gst_hsn_code")} for r in d.get("items", [])]
	out["taxes"] = [{k: r.get(k) for k in ("charge_type", "add_deduct_tax", "account_head", "description", "rate",
	                                        "tax_amount", "total")} for r in d.get("taxes", [])]
	return out


@frappe.whitelist(methods=["POST"])
def pr_compute(doc):
	pr = _pr_from_inputs(doc)
	if pr.is_new():
		pr.name = "PREVIEW"
	warnings = _run_preview(pr)
	return dict(doc=_pr_out(pr), warnings=warnings)


@frappe.whitelist(methods=["POST"])
def pr_save(doc, submit=0):
	return _run_save(_pr_from_inputs(doc), submit)


@frappe.whitelist()
def pr_load(name):
	doc = _load_draft("Purchase Receipt", name, None)
	inputs = {f: doc.get(f) for f in PR_HEADER_INPUTS}
	for f in ("posting_date", "lr_date"):
		inputs[f] = str(inputs[f]) if inputs[f] else ""
	inputs["name"] = doc.name
	inputs["items"] = [dict(name=r.name, item_code=r.item_code, qty=r.qty, rate=r.rate, uom=r.uom,
	                        warehouse=r.warehouse, description=r.description) for r in doc.items]
	return dict(inputs=inputs, doc=_pr_out(doc))


@frappe.whitelist()
def pr_form_data(company):
	_check_company(company)
	return dict(
		suppliers=frappe.get_list("Supplier", filters={"disabled": 0}, fields=["name", "supplier_name as label"],
		                          order_by="supplier_name asc", limit_page_length=0),
		transporters=frappe.get_list("Supplier", filters={"disabled": 0, "is_transporter": 1},
		                             fields=["name", "supplier_name as label"], order_by="supplier_name asc",
		                             limit_page_length=0),
		items=frappe.get_list("Item", filters={"disabled": 0, "is_purchase_item": 1},
		                      fields=["name", "item_name", "stock_uom", "purchase_uom", "last_purchase_rate"],
		                      order_by="item_name asc", limit_page_length=0),
		warehouses=frappe.get_list("Warehouse", filters={"company": company, "is_group": 0, "disabled": 0},
		                           pluck="name", order_by="name asc"),
		default_warehouse=_default_store(company),
		templates=frappe.get_list("Purchase Taxes and Charges Template", filters={"company": company, "disabled": 0},
		                          pluck="name", order_by="name asc"),
		tax_categories=frappe.get_list("Tax Category", filters={"disabled": 0}, pluck="name", order_by="name asc"),
	)


# ── Delivery Note (Hub form) ─────────────────────────────────────────────────
# Items come from individual stock pieces (ERPNext's get_individual_stock_entries, as the desk's
# stock picker does): each piece becomes a row with its item_id, qty, rate, UOM and "Stores - <abbr>".
# Customer details, GST template and taxes, less items, discount and totals come from ERPNext's own
# Delivery Note code.

DN_HEADER_INPUTS = (
	"company", "customer", "posting_date", "set_posting_time", "tax_category", "taxes_and_charges",
	"apply_discount_on", "additional_discount_percentage", "discount_amount", "freight",
	"deliver_to", "del_vehical_no", "deliver_by",
)
DN_ITEM_INPUTS = ("item_code", "item_id", "qty", "rate", "uom", "warehouse", "description")
DN_PARTY_FIELDS = (
	"customer_name", "customer_address", "address_display", "contact_person", "contact_display", "contact_mobile",
	"contact_email", "shipping_address_name", "shipping_address", "territory", "customer_group", "tax_id",
	"tax_category", "taxes_and_charges", "place_of_supply", "billing_address_gstin", "gst_category",
	"selling_price_list",
)


def _dn_from_inputs(data):
	data = frappe.parse_json(data) or {}
	company = data.get("company")
	_check_company(company)
	is_new = not data.get("name")
	if is_new:
		frappe.has_permission("Delivery Note", "create", throw=True)
		doc = frappe.new_doc("Delivery Note")
		for f in DN_HEADER_INPUTS:
			if data.get(f) not in (None, ""):
				doc.set(f, data[f])
	else:
		doc = _load_draft("Delivery Note", data["name"], company)
		if data.get("customer") != doc.customer:
			for f in DN_PARTY_FIELDS:
				if doc.meta.has_field(f):
					doc.set(f, None)
			doc.set("taxes", [])
		template_changed = (data.get("taxes_and_charges") or None) != (doc.taxes_and_charges or None)
		for f in DN_HEADER_INPUTS:
			if f == "company" or f not in data or (f == "taxes_and_charges" and not template_changed):
				continue
			doc.set(f, data[f] if data[f] != "" else None)
		if template_changed:
			doc.set("taxes", [])

	item_meta = frappe.get_meta("Delivery Note Item")
	existing = {r.name: r for r in doc.get("items")} if not is_new else {}
	rows = []
	for row in data.get("items") or []:
		if not row.get("item_code"):
			continue
		child = existing.get(row.get("name"))
		if child:
			for f in DN_ITEM_INPUTS:
				if row.get(f) not in (None, ""):
					child.set(f, row[f])
		else:
			child = frappe.get_doc(dict({f: row[f] for f in DN_ITEM_INPUTS if row.get(f) not in (None, "")},
			                            doctype="Delivery Note Item", parenttype="Delivery Note", parentfield="items"))
		size_mm = frappe.db.get_value("Item", child.item_code, ["size", "mm"], as_dict=True) or {}
		for f in ("size", "mm"):
			if item_meta.has_field(f) and size_mm.get(f) is not None:
				child.set(f, size_mm[f])
		rows.append(child)
	doc.set("items", [])
	for child in rows:
		doc.append("items", child)

	doc.set("less_items", [])
	for row in data.get("less_items") or []:
		if row.get("less_item_description") or row.get("less_weight") or row.get("less_rate"):
			doc.append("less_items", {f: row.get(f) for f in SI_LESS_INPUTS})

	try:
		doc.set_missing_values()
	except Exception:
		pass
	if is_new and data.get("taxes_and_charges"):
		doc.taxes_and_charges = data["taxes_and_charges"]
		doc.set("taxes", [])
	if doc.taxes_and_charges and not doc.get("taxes"):
		doc.append_taxes_from_master()
	return doc


def _dn_out(doc):
	d = doc.as_dict(convert_dates_to_str=True)
	keep = ("name", "company", "customer", "customer_name", "posting_date", "posting_time", "set_posting_time",
	        "tax_category", "taxes_and_charges", "place_of_supply", "billing_address_gstin", "apply_discount_on",
	        "additional_discount_percentage", "discount_amount", "freight", "deliver_to", "del_vehical_no", "deliver_by",
	        "total_qty", "total", "net_total", "total_taxes_and_charges", "grand_total", "rounding_adjustment",
	        "rounded_total", "in_words", "total_less_amount", "docstatus")
	out = {k: d.get(k) for k in keep}
	out["items"] = [{k: r.get(k) for k in ("item_code", "item_name", "item_id", "qty", "uom", "rate", "amount",
	                                        "warehouse", "size", "mm")} for r in d.get("items", [])]
	out["taxes"] = [{k: r.get(k) for k in ("charge_type", "account_head", "description", "rate", "tax_amount", "total")}
	                for r in d.get("taxes", [])]
	out["less_items"] = [{k: r.get(k) for k in ("less_item_description", "less_weight", "less_rate", "less_amount")}
	                     for r in d.get("less_items", [])]
	return out


@frappe.whitelist(methods=["POST"])
def dn_compute(doc):
	dn = _dn_from_inputs(doc)
	if dn.is_new():
		dn.name = "PREVIEW"
	warnings = _run_preview(dn)
	return dict(doc=_dn_out(dn), warnings=warnings)


@frappe.whitelist(methods=["POST"])
def dn_save(doc, submit=0):
	return _run_save(_dn_from_inputs(doc), submit)


@frappe.whitelist()
def dn_load(name):
	doc = _load_draft("Delivery Note", name, None)
	inputs = {f: doc.get(f) for f in DN_HEADER_INPUTS}
	inputs["posting_date"] = str(doc.posting_date) if doc.posting_date else ""
	inputs["name"] = doc.name
	inputs["items"] = [dict(name=r.name, item_code=r.item_code, item_id=r.get("item_id"), qty=r.qty, rate=r.rate,
	                        uom=r.uom, warehouse=r.warehouse) for r in doc.items]
	inputs["less_items"] = [dict(less_item_description=r.less_item_description, less_weight=r.less_weight,
	                             less_rate=r.less_rate) for r in doc.get("less_items") or []]
	return dict(inputs=inputs, doc=_dn_out(doc))


@frappe.whitelist()
def dn_form_data(company, customer=None):
	_check_company(company)
	from erpnext.selling.doctype.sales_order.sales_order import get_individual_stock_entries
	from erpnext.stock.doctype.delivery_note.delivery_note import get_next_challan_number

	abbr, income_account = frappe.get_cached_value("Company", company, ["abbr", "default_income_account"])
	return dict(
		next_no=get_next_challan_number(company, 0, "D"),
		abbr=abbr, income_account=income_account,
		customers=frappe.get_list("Customer", filters={"disabled": 0}, fields=["name", "customer_name"],
		                          order_by="customer_name asc", limit_page_length=0),
		templates=frappe.get_list("Sales Taxes and Charges Template", filters={"company": company, "disabled": 0},
		                          pluck="name", order_by="name asc"),
		tax_categories=frappe.get_list("Tax Category", filters={"disabled": 0}, pluck="name", order_by="name asc"),
		# Stock pieces available to deliver — the same list the desk's stock picker shows
		stock=[dict(item_id=s.get("item_id"), item_code=s.get("item_code"), item_name=s.get("item_name"),
		            qty=flt(s.get("actual_qty")), uom=s.get("stock_uom"), size=s.get("size"), mm=s.get("mm"),
		            price=flt(s.get("item_price")), supplier=s.get("supplier_name"), warehouse=s.get("warehouse"),
		            posting_date=str(s.get("posting_date") or ""), batch_no=s.get("batch_no"))
		       for s in (get_individual_stock_entries(customer or "", company) or [])],
	)


# ── Credit Note / Debit Note ─────────────────────────────────────────────────
# Full / partial return: ERPNext's own mapping (make_sales_return / make_debit_note), opened in the Hub form.
# Quick note: the existing create_quick_credit_note / create_quick_debit_note functions are called directly
# from the page (same as the desk dialogs).

@frappe.whitelist()
def si_return_load(name):
	"""A new Credit Note against a submitted Sales Invoice, as ERPNext's 'Return / Credit Note' maps it."""
	from erpnext.accounts.doctype.sales_invoice.sales_invoice import make_sales_return

	frappe.get_doc("Sales Invoice", name).check_permission("read")
	frappe.has_permission("Sales Invoice", "create", throw=True)
	doc = make_sales_return(name)
	inputs = {f: doc.get(f) for f in SI_HEADER_INPUTS}
	inputs.update(name=None, posting_date=str(doc.posting_date or ""), due_date="",
	              is_return=1, return_against=name)
	inputs["items"] = [dict(item_code=r.item_code, qty=r.qty, rate=r.rate, description=r.description,
	                        gpp_sheets=r.get("gpp_sheets"), links={f: r.get(f) for f in SI_LINK_FIELDS})
	                   for r in doc.items]
	inputs["less_items"] = [dict(less_item_description=r.less_item_description, less_weight=r.less_weight,
	                             less_rate=r.less_rate) for r in doc.get("less_items") or []]
	return dict(inputs=inputs, doc=_si_out(doc))


@frappe.whitelist()
def pi_return_load(name):
	"""A new Debit Note against a submitted Purchase Invoice, as ERPNext's 'Return / Debit Note' maps it."""
	from erpnext.accounts.doctype.purchase_invoice.purchase_invoice import make_debit_note

	frappe.get_doc("Purchase Invoice", name).check_permission("read")
	frappe.has_permission("Purchase Invoice", "create", throw=True)
	doc = make_debit_note(name)
	inputs = {f: doc.get(f) for f in PI_HEADER_INPUTS}
	for f in ("posting_date", "bill_date"):
		inputs[f] = str(inputs[f]) if inputs[f] else ""
	inputs.update(name=None, due_date="", is_return=1, return_against=name)
	inputs["items"] = [dict(item_code=r.item_code, qty=r.qty, rate=r.rate, description=r.description, uom=r.uom,
	                        links={f: r.get(f) for f in PI_LINK_FIELDS}) for r in doc.items]
	return dict(inputs=inputs, doc=_pi_out(doc))


# ── Masters: Item, Item Group, Customer, Supplier, Account, Company ────────────────────────────
# Like the forms, the Hub sends only what the user typed. ERPNext's own insert()/save() does the
# rest: naming, validation, India Compliance GSTIN / HSN checks, the quick-entry hooks that create
# a new party's primary address and contact, and the site's server scripts (item prices from the
# group rate, customer address link, group rate change).

MASTERS = {
	"item": dict(
		doctype="Item", label="Items", one="Item", title="item_name", name_field="item_code",
		group="item_group", group_label="Item Group", disabled="disabled", order="item_name asc",
		fields=["item_name", "item_group", "size", "mm", "stock_uom", "gst_hsn_code", "is_stock_item", "disabled"],
		search=["item_name", "size", "description"],
		inputs=("item_code", "item_name", "item_group", "stock_uom", "gst_hsn_code", "size", "mm", "description",
		        "is_stock_item", "is_sales_item", "is_purchase_item", "disabled"),
	),
	"item-group": dict(
		doctype="Item Group", label="Item Groups", one="Item Group", title="item_group_name", name_field="item_group_name",
		group="parent_item_group", group_label="Parent Group", disabled=None, order="lft asc",
		fields=["item_group_name", "parent_item_group", "is_group", "gst_hsn_code", "price"],
		search=["item_group_name"],
		inputs=("item_group_name", "parent_item_group", "is_group", "gst_hsn_code", "price"),
	),
	"customer": dict(
		doctype="Customer", label="Customers", one="Customer", title="customer_name", name_field=None, party=True,
		group="customer_group", group_label="Customer Group", disabled="disabled", order="customer_name asc",
		fields=["customer_name", "customer_group", "customer_type", "gstin", "gst_category", "mobile_no", "email_id",
		        "primary_address", "disabled"],
		search=["customer_name", "gstin", "mobile_no", "email_id"],
		inputs=("customer_name", "customer_type", "customer_group", "territory", "gstin", "pan", "gst_category",
		        "tax_category", "payment_terms", "credit_days", "disabled"),
	),
	"supplier": dict(
		doctype="Supplier", label="Suppliers", one="Supplier", title="supplier_name", name_field=None, party=True,
		group="supplier_group", group_label="Supplier Group", disabled="disabled", order="supplier_name asc",
		fields=["supplier_name", "supplier_group", "supplier_type", "gstin", "gst_category", "mobile_no", "email_id",
		        "primary_address", "disabled"],
		search=["supplier_name", "gstin", "mobile_no", "email_id"],
		inputs=("supplier_name", "supplier_type", "supplier_group", "gstin", "pan", "gst_category", "tax_category",
		        "payment_terms", "credit_days", "is_reverse_charge_applicable", "gst_transporter_id", "disabled"),
	),
	# Accounts belong to one company: the list and a new account use the company picked in the top bar.
	# The root type comes from the parent (Account.validate); a new name / number goes through ERPNext's
	# "Update Account Name / Number" (update_account_number), which renames the account everywhere.
	"account": dict(
		doctype="Account", label="Accounts", one="Account", title="account_name", name_field=None, company_scoped=True,
		group="root_type", group_label="Root Type", disabled="disabled", order="lft asc",
		fields=["account_name", "account_number", "parent_account", "root_type", "account_type", "is_group",
		        "account_currency", "disabled"],
		search=["account_name", "account_number", "parent_account"],
		inputs=("account_name", "account_number", "parent_account", "is_group", "account_type", "account_currency",
		        "tax_rate", "freeze_account", "balance_must_be", "disabled"),
		renamed_by=("account_name", "account_number"), new_only=("is_group",),
	),
	# A new company runs ERPNext's own setup (chart of accounts, warehouses, cost centre, departments).
	"company": dict(
		doctype="Company", label="Companies", one="Company", title="company_name", name_field="company_name",
		group="parent_company", group_label="Parent Company", disabled=None, order="company_name asc",
		fields=["company_name", "abbr", "gstin", "gst_category", "default_currency", "country", "phone_no", "email",
		        "parent_company", "is_group"],
		search=["company_name", "abbr", "gstin"],
		inputs=("company_name", "abbr", "default_currency", "country", "gstin", "pan", "gst_category", "tax_id",
		        "default_gst_rate", "phone_no", "email", "website", "date_of_establishment", "company_description",
		        "parent_company", "is_group", "create_chart_of_accounts_based_on", "chart_of_accounts", "existing_company",
		        "default_bank_account", "default_cash_account", "default_receivable_account", "default_payable_account",
		        "default_income_account", "default_expense_account", "round_off_account", "write_off_account",
		        "cost_center", "round_off_cost_center", "payment_terms", "default_letter_head"),
		new_only=("abbr", "default_gst_rate", "create_chart_of_accounts_based_on", "chart_of_accounts", "existing_company"),
	),
}
# The company's address (what the envelope and print formats show); saved through the Address doctype
COMPANY_ADDRESS_INPUTS = ("address_line1", "address_line2", "city", "state", "pincode", "country", "phone", "email_id")
# New Customer / Supplier only: the same quick-entry fields as the desk dialog. India Compliance reads
# _address_line1 … to create the primary address; ERPNext reads mobile_no / email_id for the contact.
PARTY_QUICK_INPUTS = ("address_line1", "address_line2", "city", "state", "pincode", "country", "email_id", "mobile_no")
# Links whose option lists are too long to send to the browser (searched on the server instead)
MASTER_SEARCHED_LINKS = ("gst_hsn_code",)


def _mcfg(m):
	if m not in MASTERS:
		frappe.throw(_("Unknown master"))
	return MASTERS[m]


def _party_outstanding(m, company, names):
	"""Outstanding of submitted invoices per party for the company (what the party still owes / is owed)."""
	dt, party = ("Sales Invoice", "customer") if m == "customer" else ("Purchase Invoice", "supplier")
	if not company or not names or not frappe.has_permission(dt, "read"):
		return {}
	rows = frappe.get_list(dt, fields=[f"{party} as party", "sum(outstanding_amount) as amt", "count(name) as n"],
	                       filters={"company": company, "docstatus": 1, party: ["in", names]},
	                       group_by=party, order_by=f"{party} asc")
	return {r.party: dict(outstanding=flt(r.amt, 2), invoices=r.n) for r in rows}


@frappe.whitelist()
def master_list(m, txt=None, group=None, show="active", start=0, page_length=50, company=None):
	c = _mcfg(m)
	dt, meta = c["doctype"], frappe.get_meta(c["doctype"])
	page_length = max(1, min(int(page_length), 200))
	start = max(0, int(start))

	or_filters = None
	if txt:
		like = f"%{txt.strip()}%"
		or_filters = {f: ["like", like] for f in ["name"] + c["search"] if f == "name" or meta.has_field(f)}

	scope = {}
	if c.get("company_scoped"):
		if not company or not frappe.db.exists("Company", company):
			frappe.throw(_("Pick a company in the top bar"))
		scope = {"company": company}
	base = dict(scope)
	counts = {}
	if c["disabled"]:
		for r in frappe.get_list(dt, fields=[f"{c['disabled']} as d", "count(name) as n"], or_filters=or_filters,
		                         filters=dict(scope, **({c["group"]: group} if group else {})), group_by=c["disabled"],
		                         order_by=f"{c['disabled']} asc"):
			counts["Disabled" if r.d else "Active"] = r.n
		if show in ("active", "disabled"):
			base[c["disabled"]] = 1 if show == "disabled" else 0

	# Group chips keep their numbers whatever group is picked
	groups = [dict(name=r.g, n=r.n) for r in frappe.get_list(
		dt, fields=[f"{c['group']} as g", "count(name) as n"], filters=base, or_filters=or_filters,
		group_by=c["group"], order_by="n desc") if r.g]

	filters = dict(base)
	if group:
		filters[c["group"]] = group
	fields = ["name"] + [f for f in c["fields"] if meta.has_field(f)]
	rows = frappe.get_list(dt, fields=fields, filters=filters, or_filters=or_filters, order_by=c["order"],
	                       limit_start=start, limit_page_length=page_length)
	count = frappe.get_list(dt, fields=["count(name) as n"], filters=filters, or_filters=or_filters)[0].n

	if c.get("party"):
		out = _party_outstanding(m, company, [r.name for r in rows])
		for r in rows:
			r.update(out.get(r.name) or dict(outstanding=0, invoices=0))
	elif m == "item-group":
		n = {r.g: r.n for r in frappe.get_list("Item", fields=["item_group as g", "count(name) as n"],
		                                     filters={"item_group": ["in", [r.name for r in rows]]}, group_by="item_group",
		                                     order_by="item_group asc")} if rows else {}
		for r in rows:
			r.items = n.get(r.name, 0)
	elif m == "account":
		bal = _account_balances([r.name for r in rows if not r.is_group])
		for r in rows:
			r.balance = bal.get(r.name)
	elif m == "company":
		for r in rows:
			r.accounts = frappe.db.count("Account", {"company": r.name})

	return dict(rows=rows, count=count, start=start, page_length=page_length, groups=groups, counts=counts,
	            label=c["label"], doctype=dt, can_create=bool(frappe.has_permission(dt, "create")))


@frappe.whitelist()
def master_load(m, name=None, company=None):
	"""Field values for the Hub form. A new record starts from frappe.new_doc, so ERPNext's defaults apply."""
	c = _mcfg(m)
	dt, meta = c["doctype"], frappe.get_meta(c["doctype"])
	if name:
		doc = frappe.get_doc(dt, name)
		doc.check_permission("read")
	else:
		frappe.has_permission(dt, "create", throw=True)
		doc = frappe.new_doc(dt)
		if m == "item" and not doc.stock_uom:
			doc.stock_uom = frappe.db.get_single_value("Stock Settings", "stock_uom") or "Nos"
		if c.get("party"):
			doc.country = "India"
		if m == "account":
			if not company or not frappe.db.exists("Company", company):
				frappe.throw(_("Pick a company in the top bar"))
			doc.company = company
			doc.account_currency = frappe.get_cached_value("Company", company, "default_currency")
		if m == "company":
			doc.country = doc.country or "India"
			doc.default_currency = doc.default_currency or "INR"
			doc.create_chart_of_accounts_based_on = "Standard Template"
			doc.chart_of_accounts = doc.chart_of_accounts or "Standard"

	inputs = {f: doc.get(f) for f in c["inputs"] if meta.has_field(f)}
	out = dict(m=m, name=doc.name if name else None, inputs=inputs, doctype=dt, is_new=not name)
	if m == "account":
		out["company"] = doc.company
		out["root_type"] = doc.root_type
	if m == "company":
		rows = _address_rows("Company", doc.name) if name else []
		addr = rows[0] if rows else None
		out["address_name"] = addr.name if addr else None
		out["address"] = {f: (addr.get(f) if addr else ("India" if f == "country" else "")) or "" for f in COMPANY_ADDRESS_INPUTS}
	if not name:
		return out

	out.update(
		title=doc.get(c["title"]) or doc.name, creation=str(doc.creation)[:16], modified=str(doc.modified)[:16],
		modified_by=frappe.utils.get_fullname(doc.modified_by),
		can_write=bool(frappe.has_permission(dt, "write", doc=doc)),
		desk_url=f"/app/{frappe.scrub(dt).replace('_', '-')}/{quote(doc.name, safe='')}",
	)
	if m == "item":
		out["prices"] = frappe.get_list(
			"Item Price", fields=["price_list", "customer", "supplier", "uom", "price_list_rate", "valid_from"],
			filters={"item_code": doc.name}, order_by="price_list asc, customer asc", limit_page_length=200)
	elif m == "item-group":
		out["items"] = frappe.db.count("Item", {"item_group": doc.name})
		out["children"] = frappe.get_list("Item Group", filters={"parent_item_group": doc.name}, pluck="name", order_by="lft asc")
		if frappe.db.exists("DocType", "Item Group Rate Master") and frappe.has_permission("Item Group Rate Master", "read"):
			out["rates"] = frappe.get_list("Item Group Rate Master", fields=["name", "customer_master", "price_master"],
			                               filters={"item_group_master": doc.name, "docstatus": ["<", 2]},
			                               order_by="customer_master asc", limit_page_length=500)
	elif m == "account":
		out.update(
			report_type=doc.report_type,
			children=frappe.get_list("Account", filters={"parent_account": doc.name}, fields=["name", "is_group"],
			                         order_by="lft asc", limit_page_length=200),
			balance=_account_balances([doc.name]).get(doc.name) if not doc.is_group else None,
			gl_entries=frappe.db.count("GL Entry", {"account": doc.name, "is_cancelled": 0}),
		)
	elif m == "company":
		out.update(
			accounts=frappe.db.count("Account", {"company": doc.name}),
			warehouses=frappe.db.count("Warehouse", {"company": doc.name}),
		)
	elif c.get("party"):
		out.update(
			primary_address=doc.get("primary_address") or "", address_name=doc.get(f"{m}_primary_address"),
			contact_name=doc.get(f"{m}_primary_contact"), mobile_no=doc.get("mobile_no"), email_id=doc.get("email_id"),
			addresses=frappe.get_all("Dynamic Link", filters={"link_doctype": dt, "link_name": doc.name, "parenttype": "Address"},
			                         pluck="parent"),
			balance=_party_outstanding(m, company, [doc.name]).get(doc.name) or dict(outstanding=0, invoices=0),
		)
	return out


@frappe.whitelist(methods=["POST"])
def master_save(doc):
	data = frappe.parse_json(doc)
	c = _mcfg(data.get("m"))
	dt, meta = c["doctype"], frappe.get_meta(c["doctype"])
	if data.get("name"):
		d = frappe.get_doc(dt, data["name"])
	else:
		d = frappe.new_doc(dt)

	is_new = d.is_new()
	if not is_new:
		d.check_permission("write")
	for f in c["inputs"]:
		if f not in data or not meta.has_field(f):
			continue
		if not is_new and (f == c["name_field"] or f in c.get("renamed_by", ()) or f in c.get("new_only", ())):
			continue  # the record name changes only through ERPNext's Rename; set-once fields stay as they are
		d.set(f, data[f])
	if is_new and c.get("company_scoped"):
		company = data.get("company")
		if not company or not frappe.db.exists("Company", company):
			frappe.throw(_("Pick a company in the top bar"))
		d.company = company

	if d.is_new() and c.get("party"):
		q = {f: (data.get(f) or "").strip() for f in PARTY_QUICK_INPUTS}
		if q["address_line1"]:
			d.update(dict(_address_line1=q["address_line1"], address_line2=q["address_line2"], city=q["city"],
			              state=q["state"], pincode=q["pincode"], country=q["country"] or "India",
			              is_primary_address=1, is_shipping_address=1))
		d.update(dict(email_id=q["email_id"], mobile_no=q["mobile_no"]))
	if d.is_new() and data.get("m") == "item" and not d.item_name:
		d.item_name = d.item_code  # as the desk Item form does

	if d.is_new():
		try:
			d.insert()
		except frappe.DuplicateEntryError:
			frappe.throw(_("{0} {1} already exists").format(_(dt), frappe.bold(d.name)), frappe.DuplicateEntryError)
	else:
		d.save()

	name = d.name
	if data.get("m") == "account" and not is_new:
		# a new name / number: ERPNext's own Update Account Name / Number (renames the record)
		new_name, new_no = (data.get("account_name") or "").strip(), (data.get("account_number") or "").strip()
		if new_name and (new_name != d.account_name or new_no != (d.account_number or "")):
			from erpnext.accounts.doctype.account.account import update_account_number

			name = update_account_number(d.name, new_name, new_no or None) or d.name
	if data.get("m") == "company" and isinstance(data.get("address"), dict):
		_save_company_address(d, data["address"], data.get("address_name"))
	return dict(name=name)


def _account_balances(names):
	"""Balance (debit − credit) of each ledger account from its GL entries, in the account currency."""
	if not names or not frappe.has_permission("GL Entry", "read"):
		return {}
	rows = frappe.get_list("GL Entry", fields=["account", "sum(debit_in_account_currency) - sum(credit_in_account_currency) as bal"],
	                       filters={"account": ["in", names], "is_cancelled": 0}, group_by="account", order_by="account asc")
	return {r.account: flt(r.bal, 2) for r in rows}


def _save_company_address(company, a, address_name=None):
	"""Create or update the company's own address (Address with is_your_company_address, linked to the
	company); India Compliance validates GSTIN / state on save as in the desk."""
	a = {f: (a.get(f) or "").strip() for f in COMPANY_ADDRESS_INPUTS}
	if not a["address_line1"]:
		return
	if address_name and frappe.db.exists("Address", address_name):
		addr = frappe.get_doc("Address", address_name)
		addr.check_permission("write")
	else:
		frappe.has_permission("Address", "create", throw=True)
		addr = frappe.new_doc("Address")
		addr.address_title = company.name
		addr.address_type = "Billing"
		addr.is_your_company_address = 1
		addr.is_primary_address = 1
		addr.append("links", {"link_doctype": "Company", "link_name": company.name})
	addr.update(dict(a, country=a["country"] or "India"))
	if addr.meta.has_field("gstin") and not addr.get("gstin") and company.get("gstin"):
		addr.gstin = company.gstin
	addr.save()


@frappe.whitelist()
def master_form_data(m, company=None):
	"""Choices for the form's select / link fields, read from the doctype's own meta.
	company: the company whose accounts / cost centres an Account or Company form offers."""
	c = _mcfg(m)
	meta = frappe.get_meta(c["doctype"])
	selects, links = {}, {}
	if company and not frappe.db.exists("Company", company):
		company = None
	for f in c["inputs"]:
		df = meta.get_field(f)
		if not df or f in MASTER_SEARCHED_LINKS:
			continue
		if df.fieldtype == "Link" and df.options in ("Account", "Cost Center"):
			if not company:
				continue
			if f == "parent_account":
				links[f] = frappe.get_list("Account", fields=["name", "root_type", "account_type"],
				                           filters={"company": company, "is_group": 1}, order_by="lft asc", limit_page_length=0)
			elif df.options == "Account":
				links[f] = frappe.get_list("Account", fields=["name", "root_type", "account_type"],
				                           filters={"company": company, "is_group": 0, "disabled": 0}, order_by="lft asc",
				                           limit_page_length=0)
			else:
				links[f] = frappe.get_list("Cost Center", fields=["name"], filters={"company": company, "is_group": 0},
				                           order_by="lft asc", limit_page_length=0)
			continue
		if f == "parent_company":
			links[f] = frappe.get_list("Company", fields=["name"], filters={"is_group": 1}, order_by="name asc")
			continue
		if f == "existing_company":
			links[f] = frappe.get_list("Company", fields=["name"], order_by="name asc")
			continue
		if df.fieldtype == "Select":
			selects[f] = [o for o in (df.options or "").split("\n") if o]
		elif df.fieldtype == "Link":
			extra = {"Item Group": ["parent_item_group", "is_group", "gst_hsn_code"], "UOM": []}.get(df.options, [])
			flt_ = {"enabled": 1} if frappe.get_meta(df.options).has_field("enabled") else {}
			if df.options == "Item Group" and f == "parent_item_group":
				flt_ = {"is_group": 1}
			links[f] = frappe.get_list(df.options, fields=["name"] + extra, filters=flt_, order_by="name asc",
			                           limit_page_length=0)
	labels = {f: _(meta.get_label(f)) for f in c["inputs"] if meta.has_field(f)}
	out = dict(selects=selects, links=links, labels=labels)
	if m == "company":
		from erpnext.accounts.doctype.account.chart_of_accounts.chart_of_accounts import get_charts_for_country
		from india_compliance.gst_india.constants import STATE_NUMBERS

		out["charts"] = get_charts_for_country("India", with_standard=True)
		out["states"] = sorted(STATE_NUMBERS.keys())
		out["countries"] = frappe.get_all("Country", pluck="name", order_by="name asc")
	if m == "account" and company:
		out["company_currency"] = frappe.get_cached_value("Company", company, "default_currency")
	if c.get("party"):
		from india_compliance.gst_india.constants import STATE_NUMBERS

		out["states"] = sorted(STATE_NUMBERS.keys())
		out["countries"] = frappe.get_all("Country", pluck="name", order_by="name asc")
		try:
			from india_compliance.gst_india.utils import is_autofill_party_info_enabled

			out["gstin_autofill"] = bool(is_autofill_party_info_enabled()) and not frappe.get_cached_value(
				"GST Settings", None, "sandbox_mode")
		except Exception:
			out["gstin_autofill"] = False
	return out


# ── Stock reports (the reports' own execute(), run by Frappe's report runner) ─

STOCK_REPORTS = {
	"available": dict(report="Available Stock Filtered View", label="Available Stock",
	                  hint="Stock by Item ID, with the supplier and purchase date"),
	"total": dict(report="Total Stock View", label="Total Stock", hint="Total stock per item"),
}


# ── Envelope (customer / supplier address label) ─────────────────────────────

def _address_rows(link_doctype, link_name):
	rows = frappe.get_list(
		"Address",
		filters=[["Dynamic Link", "link_doctype", "=", link_doctype], ["Dynamic Link", "link_name", "=", link_name],
		         ["disabled", "=", 0]],
		fields=["name", "address_type", "address_line1", "address_line2", "city", "state", "pincode", "country", "phone",
		        "email_id", "is_primary_address", "is_shipping_address"],
		order_by="`tabAddress`.is_primary_address desc, `tabAddress`.modified desc", limit_page_length=50)
	return rows


@frappe.whitelist()
def envelope_data(m, name, company):
	"""Recipient (party name, its addresses and phone numbers) and sender (company) for printing an envelope."""
	if m not in ("customer", "supplier"):
		frappe.throw(_("Envelopes can be printed for customers and suppliers"))
	_check_company(company)
	dt = MASTERS[m]["doctype"]
	party = frappe.get_doc(dt, name)
	party.check_permission("read")

	mobiles = [party.get("mobile_no")] if party.get("mobile_no") else []
	contact = party.get(f"{m}_primary_contact")
	if contact and frappe.has_permission("Contact", "read"):
		c = frappe.db.get_value("Contact", contact, ["mobile_no", "phone"], as_dict=True) or {}
		mobiles += [c.get("mobile_no"), c.get("phone")]
	mobiles = list(dict.fromkeys(p for p in mobiles if p))

	# The party's primary address, even when it is not linked back to the party (older records)
	primary = party.get(f"{m}_primary_address")
	addresses = _address_rows(dt, party.name)
	if primary and primary not in [a.name for a in addresses] and frappe.db.exists("Address", primary):
		addresses.insert(0, frappe.db.get_value("Address", primary, [
			"name", "address_type", "address_line1", "address_line2", "city", "state", "pincode", "country", "phone",
			"email_id", "is_primary_address", "is_shipping_address"], as_dict=True))

	comp = frappe.get_cached_doc("Company", company)
	caddr = _address_rows("Company", company)
	ca = next((a for a in caddr if a.is_primary_address), caddr[0] if caddr else None)
	tagline = frappe.utils.strip_html(comp.get("company_description") or "").strip()
	return dict(
		recipient=dict(name=party.get(MASTERS[m]["title"]) or party.name, mobiles=mobiles,
		               primary=primary, addresses=addresses),
		sender=dict(company=comp.name, abbr=comp.abbr, tagline=tagline,
		            logo=comp.get("company_logo") or comp.get("logo_for_printing"),
		            address=ca, phone=comp.get("phone_no") or (ca and ca.phone) or "",
		            email=comp.get("email") or (ca and ca.email_id) or ""),
	)


# ── Payment follow-up: customers to call ────────────────────────────────────
# A customer is on the call list when they still owe money from a bill older than N days and no payment
# has come in during those N days. Outstanding and receipts are read from ERPNext's Payment Ledger
# (the same entries its Accounts Receivable report uses); a call note is a Comment on the Customer.

FOLLOWUP_DAYS = (30, 45, 60, 90, 120)
FOLLOWUP_TAG = "📞 Payment follow-up"


def _followup_note_text(html):
	"""The note as written: without the tag and the "(Company):" it was saved with."""
	import re

	text = frappe.utils.strip_html(html or "").replace(FOLLOWUP_TAG, "").strip()
	return re.sub(r"^\([^)]*\)\s*", "", text).lstrip(":–- ").strip()


def _followup_notes(company, parties):
	"""Latest follow-up note per customer for this company: text, date, who, and the promised date."""
	import html
	import re

	notes = {}
	for c in frappe.get_all("Comment", fields=["reference_name", "content", "creation", "owner"],
	                        filters={"reference_doctype": "Customer", "reference_name": ["in", parties],
	                                 "comment_type": "Comment", "content": ["like", f"%{FOLLOWUP_TAG}%"]},
	                        order_by="creation desc", limit_page_length=0):
		if c.reference_name in notes:
			continue
		raw = html.unescape(frappe.utils.strip_html(c.content or ""))
		m = re.search(r"\(([^)]*)\)", raw.split(":", 1)[0])
		if m and m.group(1).strip() != company:
			continue  # a note about another company's dues
		p = re.search(r"promised to pay by (\d{2})-(\d{2})-(\d{4})", raw)
		notes[c.reference_name] = dict(
			text=_followup_note_text(c.content), when=str(c.creation)[:10], at=c.creation,
			by=frappe.utils.get_fullname(c.owner), promise=f"{p.group(3)}-{p.group(2)}-{p.group(1)}" if p else None)
	return notes


def _followup_rows(company, days):
	"""Customers with a bill dated N days ago or earlier that is still unpaid (fully or partly).
	A part payment does not take them off the list: they stay until every such bill is cleared.
	Bills and their balances come from ERPNext's Payment Ledger, grouped per bill (against voucher)
	as the Accounts Receivable report does, so opening balances booked by Journal Entry count too."""
	from frappe.utils import add_days, date_diff

	if not company or not frappe.db.exists("Company", company):
		frappe.throw(_("Pick a company in the top bar"))
	frappe.has_permission("Customer", "read", throw=True)
	frappe.has_permission("Sales Invoice", "read", throw=True)
	days = int(days) if int(days or 0) in FOLLOWUP_DAYS else 60
	today = getdate(nowdate())
	cutoff = getdate(add_days(today, -days))

	bills = frappe.db.sql(
		"""select party, against_voucher_type, against_voucher_no, sum(amount) as outstanding,
			min(case when voucher_no = against_voucher_no then posting_date end) as bill_date,
			max(due_date) as due_date
		from `tabPayment Ledger Entry`
		where company = %s and party_type = 'Customer' and account_type = 'Receivable' and delinked = 0
		group by party, against_voucher_type, against_voucher_no
		having abs(sum(amount)) > 0.005""",
		company, as_dict=True)
	if not bills:
		return days, cutoff, []

	per = {}
	for b in bills:
		p = per.setdefault(b.party, frappe._dict(balance=0, overdue=0, bills=0, open_bills=0, oldest=None, oldest_due=None))
		p.balance += flt(b.outstanding)
		if flt(b.outstanding) <= 0.005 or not b.bill_date:
			continue  # an advance / credit note waiting to be allocated
		p.open_bills += 1
		bd = getdate(b.bill_date)
		if bd <= cutoff:
			p.overdue += flt(b.outstanding)
			p.bills += 1
		if not p.oldest or bd < p.oldest:
			p.oldest, p.oldest_due = bd, getdate(b.due_date) if b.due_date else None
	parties = list(per)

	last_rcpt = {r.party: getdate(r.last) for r in frappe.db.sql(
		"""select party, max(posting_date) as last from `tabPayment Ledger Entry`
		where company = %s and party_type = 'Customer' and account_type = 'Receivable' and delinked = 0
		and amount < 0 and voucher_type in ('Payment Entry', 'Journal Entry') group by party""",
		company, as_dict=True) if r.last}
	notes = _followup_notes(company, parties)

	rows = []
	for party, p in per.items():
		if p.balance <= 0.5:
			continue  # advances / credit notes already cover what is owed
		last = last_rcpt.get(party)
		note = notes.get(party)

		# a promise to pay: a reminder from the promised day until a newer note or a payment after the call
		reminder = None
		if note and note["promise"]:
			promise = getdate(note["promise"])
			paid_since = last and last >= getdate(note["when"])
			if not paid_since:
				reminder = "due" if promise <= today else "waiting"
				note["promise_days"] = date_diff(today, promise)

		if not p.bills and reminder != "due":
			continue
		if note:
			note.pop("at", None)
		rows.append(frappe._dict(
			customer=party, outstanding=flt(p.balance, 2), overdue=flt(p.overdue, 2), bills=p.bills,
			open_bills=p.open_bills, oldest=str(p.oldest) if p.oldest else None,
			oldest_due=str(p.oldest_due) if p.oldest_due else None,
			oldest_age=date_diff(today, p.oldest) if p.oldest else 0,
			last_receipt=str(last) if last else None,
			days_without=date_diff(today, max(d for d in (p.oldest, last) if d)) if (p.oldest or last) else 0,
			note=note, reminder=reminder,
		))
	if not rows:
		return days, cutoff, []
	names = [r.customer for r in rows]

	# amount of the last receipt
	last_amt = {}
	for r in rows:
		if r.last_receipt:
			last_amt[r.customer] = flt(frappe.db.sql(
				"""select -sum(amount) from `tabPayment Ledger Entry` where company = %s and party_type = 'Customer'
				and party = %s and account_type = 'Receivable' and delinked = 0 and amount < 0
				and voucher_type in ('Payment Entry', 'Journal Entry') and posting_date = %s""",
				(company, r.customer, r.last_receipt))[0][0], 2)

	cust = {c.name: c for c in frappe.get_list(
		"Customer", fields=["name", "customer_name", "mobile_no", "email_id", "customer_primary_contact"],
		filters={"name": ["in", names]}, limit_page_length=0)}
	# a phone from the primary contact when the customer has no mobile number
	contacts = [c.customer_primary_contact for c in cust.values() if not c.mobile_no and c.customer_primary_contact]
	cphone = {c.name: c.mobile_no or c.phone for c in frappe.get_all(
		"Contact", fields=["name", "mobile_no", "phone"], filters={"name": ["in", contacts]})} if contacts else {}

	for r in rows:
		c = cust.get(r.customer) or frappe._dict()
		r.update(customer_name=c.customer_name or r.customer, email=c.email_id,
		         mobile=c.mobile_no or cphone.get(c.customer_primary_contact) or "",
		         last_receipt_amount=last_amt.get(r.customer))
	# promises due first (the oldest promise first), then the longest without payment
	rows.sort(key=lambda r: (0 if r.reminder == "due" else 1, -(r.note or {}).get("promise_days", 0) if r.reminder == "due" else 0,
	                         -r.oldest_age, -r.outstanding))
	return days, cutoff, rows


@frappe.whitelist()
def followup_list(company, days=60):
	days, cutoff, rows = _followup_rows(company, days)
	# the company's phone, signed under reminder messages (Company phone, else its address phone)
	phone = frappe.get_cached_value("Company", company, "phone_no")
	if not phone:
		addr = _address_rows("Company", company)
		phone = addr[0].get("phone") if addr else ""
	return dict(rows=rows, days=days, cutoff=str(cutoff), company=company, today=nowdate(), company_phone=phone or "",
	            total=flt(sum(r.outstanding for r in rows), 2), options=FOLLOWUP_DAYS,
	            due=sum(1 for r in rows if r.reminder == "due"))


@frappe.whitelist()
def followup_count(company, days=60):
	days, cutoff, rows = _followup_rows(company, days)
	return dict(count=len(rows), total=flt(sum(r.outstanding for r in rows), 2), days=days,
	            due=sum(1 for r in rows if r.reminder == "due"))


@frappe.whitelist(methods=["POST"])
def followup_note(customer, note, company=None, promise_date=None):
	"""Record a follow-up call as a comment on the customer (shown in ERPNext's timeline too)."""
	from frappe.utils import escape_html, formatdate

	note = (note or "").strip()
	if not note:
		frappe.throw(_("Write what was said on the call"))
	doc = frappe.get_doc("Customer", customer)
	doc.check_permission("read")
	text = f"{FOLLOWUP_TAG}"
	if company and frappe.db.exists("Company", company):
		text += f" ({escape_html(company)})"
	text += ": " + escape_html(note[:1000])
	if promise_date:
		text += " — promised to pay by " + formatdate(promise_date, "dd-MM-yyyy")
	c = doc.add_comment("Comment", text)
	return dict(text=_followup_note_text(text), promise=str(getdate(promise_date)) if promise_date else None, when=str(c.creation)[:10],
	            by=frappe.utils.get_fullname(frappe.session.user))
