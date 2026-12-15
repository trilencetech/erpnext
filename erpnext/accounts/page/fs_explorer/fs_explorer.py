# Copyright (c) 2026, TriLence Tech and contributors
# Financial Explorer — drill down from Balance Sheet / P&L into accounts, parties and ledgers.

import frappe
from frappe import _
from frappe.utils import flt, getdate, nowdate

PARTY_ACCOUNT_TYPES = ("Receivable", "Payable")
PARTY_NAME_FIELD = {"Customer": "customer_name", "Supplier": "supplier_name", "Employee": "employee_name"}


@frappe.whitelist()
def get_view(company, fs="bs", from_date=None, to_date=None, account=None, party_type=None, party=None,
             account_type=None, report=None, month=None):
	if not frappe.has_permission("GL Entry", "read"):
		frappe.throw(_("Not permitted to view ledger entries"), frappe.PermissionError)

	company = company or frappe.defaults.get_user_default("Company")
	if not from_date or not to_date:
		from erpnext.accounts.utils import get_fiscal_year

		fy = get_fiscal_year(nowdate(), company=company)
		from_date, to_date = from_date or fy[1], to_date or fy[2]

	ctx = frappe._dict(
		company=company,
		fs="pl" if fs == "pl" else "bs",
		from_date=getdate(from_date),
		to_date=getdate(to_date),
		abbr=frappe.get_cached_value("Company", company, "abbr") or "",
		currency=frappe.get_cached_value("Company", company, "default_currency") or "INR",
	)

	if report:
		kind, _sep, level = report.rpartition("_")
		if kind not in MONTHLY or level not in ("months", "month"):
			frappe.throw(_("Unknown report {0}").format(report))
		out = frappe._dict(company=company, fs=ctx.fs, abbr=ctx.abbr, currency=ctx.currency, report=report, kind=kind,
		                   from_date=str(ctx.from_date), to_date=str(ctx.to_date), crumbs=[])
		out.update(_monthly(ctx, kind) if level == "months" else _monthly_parties(ctx, kind, month))
		return out

	if not account and account_type in PARTY_ACCOUNT_TYPES:
		account = _party_root_account(company, account_type)
		if not account:
			frappe.throw(_("No {0} account found in company {1}").format(_(account_type), company))

	acc = None
	if account:
		acc = frappe.db.get_value(
			"Account", account,
			["name", "account_name", "is_group", "account_type", "root_type", "report_type", "lft", "rgt", "company"],
			as_dict=True,
		)
		if not acc or acc.company != company:
			frappe.throw(_("Account {0} not found in company {1}").format(account, company))

	out = frappe._dict(
		company=company, fs=ctx.fs, abbr=ctx.abbr, currency=ctx.currency,
		from_date=str(ctx.from_date), to_date=str(ctx.to_date),
		crumbs=_crumbs(ctx, acc, party_type, party),
	)

	if party:
		out.update(_party_ledger(ctx, acc, party_type, party))
	elif acc and _is_party_account(acc):
		out.update(_party_list(ctx, acc))
	elif acc and not acc.is_group:
		out.update(_account_ledger(ctx, acc))
	elif not acc:
		out.update(_tbook(ctx))
	else:
		out.update(_account_list(ctx, acc))
	return out


@frappe.whitelist()
def search(company, txt):
	if not frappe.has_permission("GL Entry", "read"):
		frappe.throw(_("Not permitted to view ledger entries"), frappe.PermissionError)
	txt = (txt or "").strip()
	if len(txt) < 2:
		return []
	like = f"%{txt}%"
	results = []
	for party_type, field, account_type in (("Customer", "customer_name", "Receivable"),
	                                        ("Supplier", "supplier_name", "Payable")):
		for d in frappe.get_list(party_type, fields=["name", field], limit_page_length=8,
		                         or_filters={"name": ["like", like], field: ["like", like]}):
			results.append(dict(kind=party_type, label=d.get(field) or d.name, value=d.name,
			                    party_type=party_type, account_type=account_type))
	for d in frappe.get_all("Account", fields=["name", "account_name", "report_type", "root_type"],
	                        filters={"company": company, "account_name": ["like", like]},
	                        order_by="lft", limit_page_length=8):
		results.append(dict(kind="Account", label=d.account_name, value=d.name, root_type=d.root_type,
		                    fs="pl" if d.report_type == "Profit and Loss" else "bs"))
	return results


# ── helpers ───────────────────────────────────────────────────────────────────

def _period_cond(ctx, alias="gle"):
	"""BS = balance as on to_date; P&L = movement in the period, excluding period closing entries."""
	cond = f"{alias}.posting_date <= %(to_date)s"
	if ctx.fs == "pl":
		cond += f" AND {alias}.posting_date >= %(from_date)s AND {alias}.voucher_type != 'Period Closing Voucher'"
	return cond


def _params(ctx, **kw):
	return dict(company=ctx.company, from_date=ctx.from_date, to_date=ctx.to_date, **kw)


def _leaf_accounts(acc):
	return frappe.get_all(
		"Account",
		filters={"lft": [">=", acc.lft], "rgt": ["<=", acc.rgt], "company": acc.company, "is_group": 0},
		fields=["name", "account_type"],
	)


def _is_party_account(acc):
	if not acc.is_group:
		return acc.account_type in PARTY_ACCOUNT_TYPES
	leaves = _leaf_accounts(acc)
	return bool(leaves) and all(leaf.account_type in PARTY_ACCOUNT_TYPES for leaf in leaves)


def _party_root_account(company, account_type):
	"""Smallest account covering every Receivable (or Payable) ledger, e.g. the 'Accounts Receivable' group."""
	leaves = frappe.get_all(
		"Account",
		filters={"company": company, "account_type": account_type, "is_group": 0, "disabled": 0},
		fields=["name", "lft", "rgt"],
	)
	if not leaves:
		return None
	if len(leaves) == 1:
		return leaves[0].name
	lft, rgt = min(leaf.lft for leaf in leaves), max(leaf.rgt for leaf in leaves)
	group = frappe.get_all(
		"Account",
		filters={"company": company, "is_group": 1, "lft": ["<=", lft], "rgt": [">=", rgt]},
		fields=["name", "is_group", "account_type", "lft", "rgt", "company"],
		order_by="lft desc",
		limit=1,
	)
	# Only use the group if it holds nothing but party ledgers; otherwise fall back to the first ledger
	return group[0].name if group and _is_party_account(group[0]) else leaves[0].name


def _crumbs(ctx, acc, party_type, party):
	crumbs = []
	if acc:
		ancestors = frappe.get_all(
			"Account",
			filters={"lft": ["<", acc.lft], "rgt": [">", acc.rgt], "company": ctx.company},
			fields=["name", "account_name"],
			order_by="lft",
		)
		crumbs += [{"label": a.account_name, "account": a.name} for a in ancestors]
		crumbs.append({"label": acc.account_name, "account": acc.name})
	if party:
		crumbs.append({"label": _party_name(party_type, party), "account": acc.name if acc else None,
		               "party_type": party_type, "party": party})
	return crumbs


def _party_name(party_type, party):
	field = PARTY_NAME_FIELD.get(party_type)
	return (field and frappe.db.get_value(party_type, party, field)) or party


# ── views ─────────────────────────────────────────────────────────────────────

# ── monthly sales / purchases (Accounts Receivable / Payable) ────────────────
#
# Built from GL on the party ledgers so it agrees with the customer / supplier ledgers.
# "main" is the side the invoice posts to the party account (debit for sales, credit for purchases):
#   invoiced = invoice postings on the main side, returns = invoice postings on the other side (credit / debit notes),
#   settled  = other vouchers on the other side (receipts / payments), other = other vouchers on the main side (refunds).
# Balances are shown in the natural sign: positive = customer owes us / we owe the supplier.

MONTHLY = {
	"sales": dict(account_type="Receivable", voucher="Sales Invoice", main="debit", contra="credit",
	              title="Monthly Sales", level_title="Sales"),
	"purchase": dict(account_type="Payable", voucher="Purchase Invoice", main="credit", contra="debit",
	                 title="Monthly Purchases", level_title="Purchases"),
}


def _monthly_split(cfg, cond):
	m, c = cfg["main"], cfg["contra"]
	return f"""
		SUM(CASE WHEN {cond} AND gle.voucher_type = %(inv_vt)s THEN gle.{m} ELSE 0 END)  AS invoiced,
		SUM(CASE WHEN {cond} AND gle.voucher_type = %(inv_vt)s THEN gle.{c} ELSE 0 END)  AS returns,
		SUM(CASE WHEN {cond} AND gle.voucher_type != %(inv_vt)s THEN gle.{c} ELSE 0 END) AS settled,
		SUM(CASE WHEN {cond} AND gle.voucher_type != %(inv_vt)s THEN gle.{m} ELSE 0 END) AS other,
		COUNT(DISTINCT CASE WHEN {cond} AND gle.voucher_type = %(inv_vt)s AND gle.{m} > 0 THEN gle.voucher_no END) AS invoices
	"""


def _party_leaves(company, account_type):
	return [a.name for a in frappe.get_all(
		"Account", filters={"company": company, "account_type": account_type, "is_group": 0}, fields=["name"])]


def _monthly(ctx, kind):
	cfg = MONTHLY[kind]
	leaves = _party_leaves(ctx.company, cfg["account_type"])
	base = dict(view="mmonths", title=_(cfg["title"]), opening=0.0, months=[])
	if not leaves:
		return base
	params = _params(ctx, accounts=tuple(leaves), inv_vt=cfg["voucher"])
	opening = frappe.db.sql(
		f"""
		SELECT COALESCE(SUM({cfg["main"]} - {cfg["contra"]}), 0) FROM `tabGL Entry`
		WHERE company = %(company)s AND is_cancelled = 0 AND account IN %(accounts)s
		  AND (posting_date < %(from_date)s OR (is_opening = 'Yes' AND posting_date <= %(to_date)s))
		""",
		params,
	)[0][0]
	rows = frappe.db.sql(
		f"""
		SELECT DATE_FORMAT(gle.posting_date, '%%Y-%%m') AS ym, {_monthly_split(cfg, "1=1")},
		       COUNT(DISTINCT gle.party) AS parties
		FROM `tabGL Entry` gle
		WHERE gle.company = %(company)s AND gle.is_cancelled = 0 AND gle.is_opening = 'No'
		  AND gle.account IN %(accounts)s AND gle.posting_date BETWEEN %(from_date)s AND %(to_date)s
		GROUP BY ym ORDER BY ym
		""",
		params,
		as_dict=True,
	)
	base.update(opening=flt(opening, 2), months=[
		dict(month=r.ym, invoiced=flt(r.invoiced, 2), returns=flt(r.returns, 2), settled=flt(r.settled, 2),
		     other=flt(r.other, 2), parties=r.parties, invoices=r.invoices)
		for r in rows
	])
	return base


def _monthly_parties(ctx, kind, month):
	import re

	from frappe.utils import get_last_day

	if not re.match(r"^\d{4}-\d{2}$", month or ""):
		frappe.throw(_("Invalid month"))
	cfg = MONTHLY[kind]
	m_start = getdate(month + "-01")
	m_end = get_last_day(m_start)
	base = dict(view="mmonth", title=_(cfg["level_title"]), month=month, parties=[],
	            month_start=str(m_start), month_end=str(m_end))
	leaves = _party_leaves(ctx.company, cfg["account_type"])
	if not leaves:
		return base

	in_month = "gle.posting_date >= %(m_start)s AND gle.is_opening = 'No'"
	net = f"gle.{cfg['main']} - gle.{cfg['contra']}"
	rows = frappe.db.sql(
		f"""
		SELECT gle.party_type, gle.party,
		       SUM(CASE WHEN gle.posting_date < %(m_start)s OR gle.is_opening = 'Yes' THEN {net} ELSE 0 END) AS opening,
		       {_monthly_split(cfg, in_month)},
		       SUM({net}) AS closing
		FROM `tabGL Entry` gle
		WHERE gle.company = %(company)s AND gle.is_cancelled = 0 AND gle.account IN %(accounts)s
		  AND IFNULL(gle.party, '') != '' AND gle.posting_date <= %(m_end)s
		GROUP BY gle.party_type, gle.party
		""",
		_params(ctx, accounts=tuple(leaves), m_start=m_start, m_end=m_end, inv_vt=cfg["voucher"]),
		as_dict=True,
	)
	rows = [r for r in rows if flt(r.invoiced) or flt(r.returns) or flt(r.settled) or flt(r.other)]

	names = {}
	by_type = {}
	for r in rows:
		by_type.setdefault(r.party_type, []).append(r.party)
	for ptype, plist in by_type.items():
		field = PARTY_NAME_FIELD.get(ptype)
		if field:
			for d in frappe.get_all(ptype, filters={"name": ["in", plist]}, fields=["name", field]):
				names[(ptype, d.name)] = d.get(field)

	parties = [
		dict(party_type=r.party_type, party=r.party, party_name=names.get((r.party_type, r.party)) or r.party,
		     opening=flt(r.opening, 2), invoiced=flt(r.invoiced, 2), returns=flt(r.returns, 2),
		     settled=flt(r.settled, 2), other=flt(r.other, 2), closing=flt(r.closing, 2), invoices=r.invoices)
		for r in rows
	]
	parties.sort(key=lambda p: (p["invoiced"], p["settled"]), reverse=True)
	base["parties"] = parties
	return base


def _tbook(ctx):
	"""Tally-style two-sided statement: full account tree with balances rolled up to every group."""
	is_pl = ctx.fs == "pl"
	report_type = "Profit and Loss" if is_pl else "Balance Sheet"
	accounts = frappe.db.sql(
		"""
		SELECT name, account_name, parent_account, lft, rgt, is_group, account_type, root_type
		FROM `tabAccount` WHERE company = %(company)s AND report_type = %(rt)s ORDER BY lft
		""",
		_params(ctx, rt=report_type),
		as_dict=True,
	)
	leaf_bal = dict(frappe.db.sql(
		f"""
		SELECT gle.account, SUM(gle.debit - gle.credit)
		FROM `tabGL Entry` gle
		INNER JOIN `tabAccount` a ON a.name = gle.account AND a.report_type = %(rt)s
		WHERE gle.company = %(company)s AND gle.is_cancelled = 0 AND {_period_cond(ctx)}
		GROUP BY gle.account
		""",
		_params(ctx, rt=report_type),
	))
	leaves = [(a.lft, flt(leaf_bal.get(a.name)), a.account_type) for a in accounts if not a.is_group]

	stack, rows = [], []
	for a in accounts:
		while stack and stack[-1] < a.lft:
			stack.pop()
		indent = len(stack)
		if a.is_group:
			stack.append(a.rgt)
			inside = [leaf for leaf in leaves if a.lft < leaf[0] < a.rgt]
			raw = sum(leaf[1] for leaf in inside)
			active = any(abs(leaf[1]) >= 0.005 for leaf in inside)
			drill = "parties" if inside and all(leaf[2] in PARTY_ACCOUNT_TYPES for leaf in inside) else "accounts"
		else:
			raw = flt(leaf_bal.get(a.name))
			active = abs(raw) >= 0.005
			drill = "parties" if a.account_type in PARTY_ACCOUNT_TYPES else "ledger"
		if not active:
			continue
		# Natural sign: Assets/Expenses are debit balances, the rest credit balances
		natural = raw if a.root_type in ("Asset", "Expense") else -raw
		rows.append(dict(account=a.name, name=a.account_name, indent=indent, is_group=a.is_group,
		                 root_type=a.root_type, amount=flt(natural, 2), drill=drill))

	def side(root_types):
		picked = [r for r in rows if r["root_type"] in root_types]
		total = flt(sum(r["amount"] for r in picked if r["indent"] == 0), 2)
		return picked, total

	if is_pl:
		left, left_total = side(("Expense",))
		right, right_total = side(("Income",))
		net = flt(right_total - left_total, 2)
		heads = (_("Expenses (Dr)"), _("Income (Cr)"))
		title = _("Profit & Loss Account")
	else:
		left, left_total = side(("Liability", "Equity"))
		right, right_total = side(("Asset",))
		net = flt(right_total - left_total, 2)
		heads = (_("Liabilities & Capital"), _("Assets"))
		title = _("Balance Sheet")

	# Profit balances the left (Dr / Liabilities) side; a loss balances the right side
	grand = flt(max(left_total + max(net, 0), right_total + max(-net, 0)), 2)
	return dict(
		view="tbook", title=title, left=left, right=right, left_head=heads[0], right_head=heads[1],
		left_total=left_total, right_total=right_total, net=net, grand=grand,
		equity_total=flt(sum(r["amount"] for r in rows if r["root_type"] == "Equity" and r["indent"] == 0), 2),
		liability_total=flt(sum(r["amount"] for r in rows if r["root_type"] == "Liability" and r["indent"] == 0), 2),
	)


def _account_list(ctx, acc):
	if acc:
		parent_cond, params = "acc.parent_account = %(parent)s", _params(ctx, parent=acc.name)
		title = acc.account_name
	else:
		report_type = "Profit and Loss" if ctx.fs == "pl" else "Balance Sheet"
		parent_cond = "IFNULL(acc.parent_account, '') = '' AND acc.report_type = %(report_type)s"
		params = _params(ctx, report_type=report_type)
		title = _("Profit & Loss") if ctx.fs == "pl" else _("Balance Sheet")

	rows = frappe.db.sql(
		f"""
		SELECT acc.name, acc.account_name, acc.is_group, acc.account_type, acc.root_type,
		       COALESCE(SUM(gle.debit), 0) AS debit, COALESCE(SUM(gle.credit), 0) AS credit
		FROM `tabAccount` acc
		LEFT JOIN `tabAccount` leaf
		       ON leaf.company = acc.company AND leaf.lft >= acc.lft AND leaf.rgt <= acc.rgt AND leaf.is_group = 0
		LEFT JOIN `tabGL Entry` gle
		       ON gle.account = leaf.name AND gle.is_cancelled = 0 AND gle.company = %(company)s
		      AND {_period_cond(ctx)}
		WHERE acc.company = %(company)s AND {parent_cond}
		GROUP BY acc.name
		ORDER BY acc.lft
		""",
		params,
		as_dict=True,
	)

	accounts = []
	for r in rows:
		bal = flt(flt(r.debit) - flt(r.credit), 2)
		if not bal and not flt(r.debit) and not flt(r.credit):
			continue
		if r.is_group:
			grp = frappe.db.get_value(
				"Account", r.name, ["name", "is_group", "account_type", "lft", "rgt", "company"], as_dict=True)
			drill = "parties" if _is_party_account(grp) else "accounts"
		else:
			drill = "parties" if r.account_type in PARTY_ACCOUNT_TYPES else "ledger"
		accounts.append(dict(
			account=r.name, account_name=r.account_name, is_group=r.is_group,
			account_type=r.account_type or "", root_type=r.root_type,
			debit=flt(r.debit, 2), credit=flt(r.credit, 2), balance=bal, drill=drill,
		))
	return dict(view="accounts", title=title, root_type=acc.root_type if acc else "", accounts=accounts)


def _party_list(ctx, acc):
	leaves = [leaf.name for leaf in _leaf_accounts(acc)] if acc.is_group else [acc.name]
	rows = frappe.db.sql(
		f"""
		SELECT gle.party_type, gle.party,
		       SUM(gle.debit - gle.credit) AS balance,
		       SUM(CASE WHEN gle.posting_date >= %(from_date)s AND gle.is_opening = 'No' THEN gle.debit ELSE 0 END)  AS period_debit,
		       SUM(CASE WHEN gle.posting_date >= %(from_date)s AND gle.is_opening = 'No' THEN gle.credit ELSE 0 END) AS period_credit,
		       MAX(gle.posting_date) AS last_date
		FROM `tabGL Entry` gle
		WHERE gle.company = %(company)s AND gle.is_cancelled = 0
		  AND gle.account IN %(accounts)s AND IFNULL(gle.party, '') != ''
		  AND gle.posting_date <= %(to_date)s
		GROUP BY gle.party_type, gle.party
		""",
		_params(ctx, accounts=tuple(leaves)),
		as_dict=True,
	)

	by_type = {}
	for r in rows:
		by_type.setdefault(r.party_type, []).append(r.party)
	names, unpaid = {}, {}
	for ptype, plist in by_type.items():
		field = PARTY_NAME_FIELD.get(ptype)
		if field:
			for d in frappe.get_all(ptype, filters={"name": ["in", plist]}, fields=["name", field]):
				names[(ptype, d.name)] = d.get(field)
		unpaid.update(_unpaid_invoices(ctx, ptype, plist))

	parties = []
	for r in rows:
		bal = flt(r.balance, 2)
		if not bal:
			continue
		inv = unpaid.get((r.party_type, r.party), {})
		parties.append(dict(
			party_type=r.party_type, party=r.party, party_name=names.get((r.party_type, r.party)) or r.party,
			balance=bal, period_debit=flt(r.period_debit, 2), period_credit=flt(r.period_credit, 2),
			last_date=str(r.last_date) if r.last_date else "",
			unpaid_count=inv.get("count", 0),
			# invoice outstanding ignores unallocated payments, so never show more overdue than is actually pending
			overdue=flt(min(flt(inv.get("overdue", 0)), max(bal, 0)), 2),
		))
	parties.sort(key=lambda p: abs(p["balance"]), reverse=True)
	return dict(view="parties", title=acc.account_name, account=acc.name,
	            account_type=acc.account_type or ("Receivable" if acc.root_type == "Asset" else "Payable"),
	            parties=parties)


def _unpaid_invoices(ctx, party_type, parties):
	doctype, field = {"Customer": ("Sales Invoice", "customer"), "Supplier": ("Purchase Invoice", "supplier")}.get(
		party_type, (None, None))
	if not doctype or not parties:
		return {}
	rows = frappe.db.sql(
		f"""
		SELECT {field} AS party, COUNT(*) AS cnt,
		       SUM(CASE WHEN due_date < %(to_date)s THEN outstanding_amount ELSE 0 END) AS overdue
		FROM `tab{doctype}`
		WHERE docstatus = 1 AND company = %(company)s AND outstanding_amount > 0
		  AND posting_date <= %(to_date)s AND {field} IN %(parties)s
		GROUP BY {field}
		""",
		_params(ctx, parties=tuple(parties)),
		as_dict=True,
	)
	return {(party_type, r.party): {"count": r.cnt, "overdue": r.overdue} for r in rows}


def _ledger(ctx, where, params):
	pcv = " AND gle.voucher_type != 'Period Closing Voucher'" if ctx.fs == "pl" else ""
	opening = frappe.db.sql(
		f"""
		SELECT COALESCE(SUM(gle.debit - gle.credit), 0)
		FROM `tabGL Entry` gle
		WHERE {where} AND gle.is_cancelled = 0 {pcv}
		  AND (gle.posting_date < %(from_date)s OR (gle.is_opening = 'Yes' AND gle.posting_date <= %(to_date)s))
		""",
		params,
	)[0][0]
	if ctx.fs == "pl":
		opening = 0

	entries = frappe.db.sql(
		f"""
		SELECT gle.posting_date, gle.voucher_type, gle.voucher_no,
		       SUM(gle.debit) AS debit, SUM(gle.credit) AS credit,
		       GROUP_CONCAT(DISTINCT gle.against SEPARATOR ', ') AS against,
		       MIN(gle.creation) AS created
		FROM `tabGL Entry` gle
		WHERE {where} AND gle.is_cancelled = 0 AND gle.is_opening = 'No' {pcv}
		  AND gle.posting_date BETWEEN %(from_date)s AND %(to_date)s
		GROUP BY gle.posting_date, gle.voucher_type, gle.voucher_no
		ORDER BY gle.posting_date, created
		""",
		params,
		as_dict=True,
	)
	rows = [dict(posting_date=str(e.posting_date), voucher_type=e.voucher_type, voucher_no=e.voucher_no,
	             debit=flt(e.debit, 2), credit=flt(e.credit, 2), against=e.against or "")
	        for e in entries if flt(e.debit) or flt(e.credit)]
	return dict(view="ledger", opening=flt(opening, 2), entries=rows)


def _party_ledger(ctx, acc, party_type, party):
	where = "gle.company = %(company)s AND gle.party_type = %(party_type)s AND gle.party = %(party)s"
	params = _params(ctx, party_type=party_type, party=party)
	if acc:
		where += " AND gle.account IN %(accounts)s"
		params["accounts"] = tuple(leaf.name for leaf in _leaf_accounts(acc)) if acc.is_group else (acc.name,)
	out = _ledger(ctx, where, params)
	out.update(title=_party_name(party_type, party), party_type=party_type, party=party,
	           tax_id=frappe.db.get_value(party_type, party, "tax_id") if party_type in ("Customer", "Supplier") else "")
	return out


def _account_ledger(ctx, acc):
	out = _ledger(ctx, "gle.company = %(company)s AND gle.account = %(account)s", _params(ctx, account=acc.name))
	out.update(title=acc.account_name, account=acc.name, root_type=acc.root_type)
	return out
