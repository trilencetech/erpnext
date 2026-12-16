// Copyright (c) 2018, Frappe Technologies Pvt. Ltd. and Contributors
// License: GNU General Public License v3. See license.txt

frappe.query_reports["General Ledger"] = {
	filters: [
		{
			fieldname: "company",
			label: __("Company"),
			fieldtype: "Link",
			options: "Company",
			default: frappe.defaults.get_user_default("Company"),
			reqd: 1,
		},
		{
			fieldname: "finance_book",
			label: __("Finance Book"),
			fieldtype: "Link",
			options: "Finance Book",
		},
		{
			fieldname: "from_date",
			label: __("From Date"),
			fieldtype: "Date",
			default: frappe.datetime.add_months(frappe.datetime.get_today(), -1),
			reqd: 1,
			width: "60px",
		},
		{
			fieldname: "to_date",
			label: __("To Date"),
			fieldtype: "Date",
			default: frappe.datetime.get_today(),
			reqd: 1,
			width: "60px",
		},
		{
			fieldname: "account",
			label: __("Account"),
			fieldtype: "MultiSelectList",
			options: "Account",
			get_data: function (txt) {
				return frappe.db.get_link_options("Account", txt, {
					company: frappe.query_report.get_filter_value("company"),
				});
			},
		},
		{
			fieldname: "voucher_no",
			label: __("Voucher No"),
			fieldtype: "Data",
			on_change: function () {
				frappe.query_report.set_filter_value("categorize_by", "Categorize by Voucher (Consolidated)");
			},
		},
		{
			fieldname: "against_voucher_no",
			label: __("Against Voucher No"),
			fieldtype: "Data",
		},
		{
			fieldtype: "Break",
		},
		{
			fieldname: "party_type",
			label: __("Party Type"),
			fieldtype: "Autocomplete",
			options: Object.keys(frappe.boot.party_account_types),
			on_change: function () {
				frappe.query_report.set_filter_value("party", []);
			},
		},
		{
			fieldname: "party",
			label: __("Party"),
			fieldtype: "MultiSelectList",
			options: "party_type",
			get_data: function (txt) {
				if (!frappe.query_report.filters) return;

				let party_type = frappe.query_report.get_filter_value("party_type");
				if (!party_type) return;

				return frappe.db.get_link_options(party_type, txt);
			},
			on_change: function () {
				var party_type = frappe.query_report.get_filter_value("party_type");
				var parties = frappe.query_report.get_filter_value("party");

				if (!party_type || parties.length === 0 || parties.length > 1) {
					frappe.query_report.set_filter_value("party_name", "");
					frappe.query_report.set_filter_value("tax_id", "");
					return;
				} else {
					var party = parties[0];
					var fieldname = erpnext.utils.get_party_name(party_type) || "name";
					frappe.db.get_value(party_type, party, fieldname, function (value) {
						frappe.query_report.set_filter_value("party_name", value[fieldname]);
					});

					if (party_type === "Customer" || party_type === "Supplier") {
						frappe.db.get_value(party_type, party, "tax_id", function (value) {
							frappe.query_report.set_filter_value("tax_id", value["tax_id"]);
						});
					}
				}
			},
		},
		{
			fieldname: "party_name",
			label: __("Party Name"),
			fieldtype: "Data",
			hidden: 1,
		},
		{
			fieldname: "categorize_by",
			label: __("Categorize by"),
			fieldtype: "Select",
			options: [
				"",
				{
					label: __("Categorize by Voucher"),
					value: "Categorize by Voucher",
				},
				{
					label: __("Categorize by Voucher (Consolidated)"),
					value: "Categorize by Voucher (Consolidated)",
				},
				{
					label: __("Categorize by Account"),
					value: "Categorize by Account",
				},
				{
					label: __("Categorize by Party"),
					value: "Categorize by Party",
				},
			],
			default: "Categorize by Voucher (Consolidated)",
		},
		{
			fieldname: "tax_id",
			label: __("Tax Id"),
			fieldtype: "Data",
			hidden: 1,
		},
		{
			fieldname: "presentation_currency",
			label: __("Currency"),
			fieldtype: "Select",
			options: erpnext.get_presentation_currency_list(),
		},
		{
			fieldname: "cost_center",
			label: __("Cost Center"),
			fieldtype: "MultiSelectList",
			options: "Cost Center",
			get_data: function (txt) {
				return frappe.db.get_link_options("Cost Center", txt, {
					company: frappe.query_report.get_filter_value("company"),
				});
			},
		},
		{
			fieldname: "project",
			label: __("Project"),
			fieldtype: "MultiSelectList",
			options: "Project",
			get_data: function (txt) {
				return frappe.db.get_link_options("Project", txt, {
					company: frappe.query_report.get_filter_value("company"),
				});
			},
		},
		{
			fieldname: "include_dimensions",
			label: __("Consider Accounting Dimensions"),
			fieldtype: "Check",
			default: 1,
		},
		{
			fieldname: "show_opening_entries",
			label: __("Show Opening Entries"),
			fieldtype: "Check",
		},
		{
			fieldname: "include_default_book_entries",
			label: __("Include Default FB Entries"),
			fieldtype: "Check",
			default: 1,
		},
		{
			fieldname: "show_cancelled_entries",
			label: __("Show Cancelled Entries"),
			fieldtype: "Check",
		},
		{
			fieldname: "show_net_values_in_party_account",
			label: __("Show Net Values in Party Account"),
			fieldtype: "Check",
		},
		{
			fieldname: "add_values_in_transaction_currency",
			label: __("Add Columns in Transaction Currency"),
			fieldtype: "Check",
		},
		{
			fieldname: "show_remarks",
			label: __("Show Remarks"),
			fieldtype: "Check",
		},
		{
			fieldname: "ignore_err",
			label: __("Ignore Exchange Rate Revaluation and Gain / Loss Journals"),
			fieldtype: "Check",
		},
		{
			fieldname: "ignore_cr_dr_notes",
			label: __("Ignore System Generated Credit / Debit Notes"),
			fieldtype: "Check",
		},
	],

	onload: function (report) {
		report.page.add_inner_button(__("Custom Report"), function () {
			_gl_custom_report();
		});
	},
};

erpnext.utils.add_dimensions("General Ledger", 15);

// ── CUSTOM REPORT (colourful statement of account) ────────────────────────────

function _gl_custom_report() {
	var data = frappe.query_report.data || [];
	if (!data.length) {
		frappe.msgprint(__("Run the report first."));
		return;
	}
	var f = frappe.query_report.get_values() || {};
	var company = f.company || frappe.defaults.get_user_default("Company") || "";

	frappe.db.get_value("Company", company, ["abbr", "tax_id"]).then(function (r) {
		var co = (r && r.message) || {};
		var html = _gl_build_html(data, f, company, co.abbr || "", co.tax_id || "");
		var blob = new Blob([html], { type: "text/html;charset=utf-8;" });
		var url = URL.createObjectURL(blob);
		window.open(url, "_blank");
		setTimeout(function () { URL.revokeObjectURL(url); }, 15000);
	});
}

function _gl_label(r) {
	return String(r.account || "").replace(/^'+|'+$/g, "").trim();
}

function _gl_sections(data, categorize_by) {
	// Each section runs from an "Opening" row to its "Closing" row; groups with no entries are dropped
	var sections = [];
	var cur = null;
	data.forEach(function (r) {
		var lbl = _gl_label(r);
		var is_summary = !r.posting_date;
		if (is_summary && lbl === __("Opening")) {
			cur = { opening: r, entries: [], total: null, closing: null };
			sections.push(cur);
		} else if (is_summary && lbl === __("Total")) {
			if (cur && !cur.total) cur.total = r;
		} else if (is_summary && lbl === __("Closing (Opening + Total)")) {
			if (cur && !cur.closing) { cur.closing = r; cur = null; }
		} else if (r.posting_date) {
			if (!cur) { cur = { opening: null, entries: [], total: null, closing: null }; sections.push(cur); }
			cur.entries.push(r);
		}
	});
	sections = sections.filter(function (s) { return s.entries.length; });

	sections.forEach(function (s) {
		var e0 = s.entries[0];
		s.title = categorize_by === "Categorize by Party" ? (e0.party || "") : (e0.account || "");
	});
	return sections;
}

function _gl_build_html(data, f, company, abbr, co_gstin) {
	var sections = _gl_sections(data, f.categorize_by);
	if (!sections.length) return "<p>No ledger entries found.</p>";

	var parties = Array.isArray(f.party) ? f.party : (f.party ? [f.party] : []);
	var accounts = Array.isArray(f.account) ? f.account : (f.account ? [f.account] : []);
	var subject = f.party_name || parties.join(", ") || accounts.map(function (a) { return _gl_clean(a, abbr); }).join(", ") || __("General Ledger");
	var subject_type = parties.length ? (f.party_type || __("Party")) : (accounts.length ? __("Account") : "");
	var single = sections.length === 1;
	// Customer statements use the agreed tags (Credit Note / Payment Entry / TDS); every other ledger shows the voucher type exactly as in the ledger
	var customer_stmt = f.party_type === "Customer" && parties.length > 0;

	var grand = { opening: 0, debit: 0, credit: 0, closing: 0 };

	var body = sections.map(function (s) {
		var opening = s.opening ? flt(s.opening.debit) - flt(s.opening.credit) : 0;
		var bal = opening;
		var tot_dr = 0, tot_cr = 0;

		var rows = s.entries.map(function (e, i) {
			var dr = flt(e.debit), cr = flt(e.credit);
			bal += dr - cr;
			tot_dr += dr; tot_cr += cr;
			var vurl = window.location.origin + "/app/" + frappe.router.slug(e.voucher_type || "") + "/" + encodeURIComponent(e.voucher_no || "");
			var is_cn = customer_stmt && e.voucher_type === "Sales Invoice" && cr > 0 && !dr;
			var vlabel = is_cn ? "Credit Note" : e.voucher_type;
			var vcls = is_cn ? "v-cn" : _gl_vclass(e.voucher_type);
			if (customer_stmt && cr > 0 && !is_cn) {
				var is_tds = String(e.against || "").toUpperCase().indexOf("TDS") !== -1;
				vlabel = is_tds ? "TDS" : "Payment Entry";
				vcls = is_tds ? "v-tds" : "v-pe";
			}
			return `<tr class="${i % 2 ? "alt" : ""}">
				<td class="c-date">${_gl_date(e.posting_date)}</td>
				<td class="c-ref">
					<a href="${vurl}" target="_blank">${_gl_esc(e.voucher_no)}</a>
					<span class="vtype ${vcls}">${_gl_esc(vlabel)}</span>
				</td>
				<td class="c-desc">${_gl_esc(_gl_clean(e.against, abbr)) || "—"}</td>
				<td class="c-amt dr">${dr ? _gl_amt(dr) : ""}</td>
				<td class="c-amt cr">${cr ? _gl_amt(cr) : ""}</td>
				<td class="c-bal">${_gl_bal(bal)}</td>
			</tr>`;
		}).join("");

		var closing = s.closing ? flt(s.closing.debit) - flt(s.closing.credit) : bal;
		grand.opening += opening; grand.debit += tot_dr; grand.credit += tot_cr; grand.closing += closing;

		var head_title = single ? "" : `<div class="sec-title">${_gl_esc(_gl_clean(s.title, abbr))}</div>`;
		return `<div class="section">
			${head_title}
			<table class="ledger">
				<thead><tr>
					<th class="c-date">Date</th>
					<th class="c-ref">Reference No</th>
					<th class="c-desc">Description</th>
					<th class="c-amt">Debit</th>
					<th class="c-amt">Credit</th>
					<th class="c-bal">Balance</th>
				</tr></thead>
				<tbody>
					<tr class="open-row">
						<td class="c-date">${_gl_date(f.from_date)}</td>
						<td class="c-ref"></td>
						<td class="c-desc">Opening Balance</td>
						<td class="c-amt dr">${opening > 0 ? _gl_amt(opening) : ""}</td>
						<td class="c-amt cr">${opening < 0 ? _gl_amt(-opening) : ""}</td>
						<td class="c-bal">${_gl_bal(opening)}</td>
					</tr>
					${rows}
				</tbody>
				<tfoot>
					<tr class="tot-row">
						<td colspan="3">Transaction Total</td>
						<td class="c-amt">${_gl_amt(tot_dr)}</td>
						<td class="c-amt">${_gl_amt(tot_cr)}</td>
						<td class="c-bal"></td>
					</tr>
					<tr class="close-row">
						<td colspan="3">Closing Balance as on ${_gl_date(f.to_date)}</td>
						<td class="c-amt">${closing > 0 ? _gl_amt(closing) : ""}</td>
						<td class="c-amt">${closing < 0 ? _gl_amt(-closing) : ""}</td>
						<td class="c-bal">${_gl_bal(closing)}</td>
					</tr>
				</tfoot>
			</table>
		</div>`;
	}).join("");

	var close_note = !parties.length
		? (grand.closing > 0 ? "Debit balance" : (grand.closing < 0 ? "Credit balance" : "Nil balance"))
		: grand.closing > 0 ? "Receivable / Due from party" : (grand.closing < 0 ? "Payable / Advance received" : "Fully settled");
	var close_cls = grand.closing > 0 ? "due" : (grand.closing < 0 ? "adv" : "nil");
	var today = _gl_date(frappe.datetime.get_today());
	var title = single ? subject : __("General Ledger");

	return `<!DOCTYPE html><html><head><meta charset="UTF-8">
<title>${_gl_esc(company)} — Statement — ${_gl_esc(title)}</title>
<style>${_gl_css()}</style></head><body><div class="page">

	<div class="hdr">
		<div class="hdr-left">
			<div class="co">${_gl_esc(company)}</div>
			${co_gstin ? `<div class="co-sub">GSTIN: ${_gl_esc(co_gstin)}</div>` : ""}
		</div>
		<div class="hdr-right">
			<div class="doc-title">Statement of Account</div>
			<div class="doc-period">${_gl_date(f.from_date)} &nbsp;to&nbsp; ${_gl_date(f.to_date)}</div>
		</div>
	</div>

	<div class="party">
		<div>
			${subject_type ? `<div class="party-lbl">${_gl_esc(subject_type)}</div>` : ""}
			<div class="party-name">${_gl_esc(subject)}</div>
			${f.tax_id ? `<div class="party-sub">GSTIN: ${_gl_esc(f.tax_id)}</div>` : ""}
		</div>
		<div class="party-close ${close_cls}">
			<div class="pc-lbl">Closing Balance</div>
			<div class="pc-amt">₹ ${_gl_bal(grand.closing)}</div>
			<div class="pc-note">${close_note}</div>
		</div>
	</div>

	<div class="cards">
		<div class="card c1"><div class="k">Opening Balance</div><div class="v">₹ ${_gl_bal(grand.opening)}</div></div>
		<div class="card c2"><div class="k">Total Debit</div><div class="v">₹ ${_gl_amt(grand.debit)}</div></div>
		<div class="card c3"><div class="k">Total Credit</div><div class="v">₹ ${_gl_amt(grand.credit)}</div></div>
		<div class="card c4"><div class="k">Closing Balance</div><div class="v">₹ ${_gl_bal(grand.closing)}</div></div>
	</div>

	${body}

	<div class="footer">
		<span>${_gl_esc(company)} &nbsp;·&nbsp; Statement of Account &nbsp;·&nbsp; ${parties.length ? "Dr = receivable from party, Cr = payable to party" : "Dr = debit balance, Cr = credit balance"}</span>
		<span>Printed on ${today}</span>
	</div>
	<div class="print-wrap"><button class="print-btn" onclick="window.print()">🖨️&nbsp; Print / Save as PDF</button></div>
</div></body></html>`;
}

// ── helpers ──

function _gl_esc(s) {
	return String(s == null ? "" : s)
		.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function _gl_clean(s, abbr) {
	// "Sales - GPP, Output Tax CGST - GPP" -> "Sales, Output Tax CGST"
	if (!s) return "";
	var suffix = abbr ? " - " + abbr : null;
	return String(s).split(",").map(function (p) {
		p = p.trim();
		if (suffix && p.endsWith(suffix)) p = p.slice(0, -suffix.length);
		return p;
	}).filter(Boolean).join(", ");
}

function _gl_amt(v) {
	return (Math.abs(flt(v)) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function _gl_bal(v) {
	v = flt(v, 2);
	if (!v) return "0.00";
	return _gl_amt(v) + (v > 0 ? ' <span class="drcr dr-t">Dr</span>' : ' <span class="drcr cr-t">Cr</span>');
}

function _gl_date(d) {
	if (!d) return "";
	var p = String(d).slice(0, 10).split("-");
	return p.length === 3 ? p[2] + "-" + p[1] + "-" + p[0] : d;
}

function _gl_vclass(vt) {
	return {
		"Sales Invoice": "v-si",
		"Payment Entry": "v-pe",
		"Journal Entry": "v-je",
		"Purchase Invoice": "v-pi",
	}[vt] || "v-ot";
}

function _gl_css() {
	return `
	* { box-sizing:border-box; margin:0; padding:0; font-family:'Segoe UI', Arial, sans-serif;
	    -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
	body { background:#f1f5f9; padding:24px; color:#1f2937; font-size:13px; }
	.page { max-width:1000px; margin:0 auto; background:#fff; border-radius:10px; overflow:hidden;
	        box-shadow:0 4px 20px rgba(37,99,235,.10); }

	.hdr { display:flex; justify-content:space-between; align-items:center; gap:16px;
	       background:linear-gradient(120deg,#e0f2fe 0%,#eff6ff 100%); border-bottom:3px solid #3b82f6;
	       padding:22px 30px; }
	.co { font-size:24px; font-weight:800; color:#1e3a8a; letter-spacing:.4px; text-transform:uppercase; }
	.co-sub { font-size:12px; color:#3b82f6; margin-top:3px; }
	.hdr-right { text-align:right; }
	.doc-title { font-size:16px; font-weight:700; color:#2563eb; letter-spacing:1.2px; text-transform:uppercase; }
	.doc-period { font-size:13px; color:#475569; margin-top:4px; }

	.party { display:flex; justify-content:space-between; align-items:center; gap:16px; padding:18px 30px 6px; }
	.party-lbl { font-size:11px; color:#64748b; text-transform:uppercase; letter-spacing:1px; }
	.party-name { font-size:20px; font-weight:700; color:#0f172a; margin-top:2px; }
	.party-sub { font-size:12px; color:#64748b; margin-top:3px; }
	.party-close { text-align:right; border-radius:8px; padding:10px 16px; min-width:220px; border:1.5px solid; }
	.party-close.due { background:#fff1f2; border-color:#fda4af; color:#be123c; }
	.party-close.adv { background:#f0fdf4; border-color:#86efac; color:#15803d; }
	.party-close.nil { background:#f8fafc; border-color:#cbd5e1; color:#475569; }
	.pc-lbl { font-size:11px; text-transform:uppercase; letter-spacing:1px; opacity:.85; }
	.pc-amt { font-size:21px; font-weight:800; margin-top:2px; }
	.pc-note { font-size:11px; margin-top:2px; opacity:.85; }

	.cards { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; padding:14px 30px 6px; }
	.card { border-radius:8px; padding:10px 14px; border:1px solid; }
	.card .k { font-size:11px; text-transform:uppercase; letter-spacing:.8px; opacity:.85; }
	.card .v { font-size:15px; font-weight:700; margin-top:3px; }
	.c1 { background:#fffbeb; border-color:#fde68a; color:#92400e; }
	.c2 { background:#eff6ff; border-color:#bfdbfe; color:#1d4ed8; }
	.c3 { background:#f0fdf4; border-color:#bbf7d0; color:#15803d; }
	.c4 { background:#f5f3ff; border-color:#ddd6fe; color:#6d28d9; }

	.section { padding:14px 30px 8px; }
	.sec-title { font-size:15px; font-weight:700; color:#1e3a8a; background:#eff6ff; border-left:4px solid #3b82f6;
	             padding:8px 12px; border-radius:4px; margin-bottom:8px; }

	table.ledger { width:100%; border-collapse:collapse; }
	.ledger thead th { background:#dbeafe; color:#1e3a8a; font-size:12px; font-weight:700; text-transform:uppercase;
	                   letter-spacing:.5px; padding:10px 12px; border-bottom:2px solid #93c5fd; text-align:left; }
	.ledger td { padding:8px 12px; border-bottom:1px solid #eef2f7; vertical-align:top; }
	.ledger tr.alt td { background:#f8fafc; }
	.c-date { width:92px; white-space:nowrap; color:#475569; }
	.c-ref { width:190px; }
	.c-ref a { color:#1d4ed8; font-weight:600; text-decoration:none; }
	.c-ref a:hover { text-decoration:underline; }
	.c-desc { color:#334155; }
	.ledger th.c-amt, .ledger th.c-bal { text-align:right; }
	.c-amt { width:120px; text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
	.c-bal { width:150px; text-align:right; white-space:nowrap; font-weight:600; font-variant-numeric:tabular-nums; }
	td.dr { color:#1d4ed8; }
	td.cr { color:#15803d; }

	.vtype { display:inline-block; margin-top:3px; font-size:10px; font-weight:600; padding:1px 8px; border-radius:9px; }
	.v-si { background:#eff6ff; color:#1d4ed8; }
	.v-pe { background:#f0fdf4; color:#15803d; }
	.v-je { background:#f5f3ff; color:#6d28d9; }
	.v-pi { background:#fff7ed; color:#c2410c; }
	.v-cn { background:#fef3c7; color:#92400e; }
	.v-tds { background:#f5f3ff; color:#7c3aed; }
	.v-ot { background:#f1f5f9; color:#475569; }
	.c-ref .vtype { display:block; width:max-content; }

	.drcr { font-size:10.5px; font-weight:700; padding:1px 5px; border-radius:4px; margin-left:3px; }
	.dr-t { background:#fff1f2; color:#be123c; }
	.cr-t { background:#f0fdf4; color:#15803d; }

	.open-row td { background:#fffbeb !important; font-weight:600; color:#92400e; border-bottom:1.5px solid #fde68a; }
	.tot-row td { background:#eff6ff; font-weight:700; color:#1e3a8a; border-top:2px solid #93c5fd; padding:9px 12px; }
	.close-row td { background:#dbeafe; font-weight:800; color:#1e3a8a; font-size:14px; padding:10px 12px; }
	.tot-row td:first-child, .close-row td:first-child { text-align:right; }

	.footer { display:flex; justify-content:space-between; gap:12px; margin-top:14px; padding:12px 30px;
	          background:#f8fafc; border-top:1px solid #e2e8f0; font-size:11.5px; color:#94a3b8; }
	.print-wrap { text-align:center; padding:14px; background:#f8fafc; }
	.print-btn { background:#2563eb; color:#fff; border:none; border-radius:7px; padding:9px 28px;
	             font-size:13px; font-weight:600; cursor:pointer; }
	.print-btn:hover { background:#1d4ed8; }

	@page { size:A4; margin:10mm; }
	@media print {
		body { background:#fff; padding:0; font-size:12px; }
		.page { box-shadow:none; border-radius:0; max-width:100%; }
		.print-wrap { display:none; }
		.ledger thead { display:table-header-group; }
		.ledger tfoot { display:table-row-group; }
		.ledger tr { page-break-inside:avoid; }
		.c-ref a { color:#1d4ed8; }
	}
	@media (max-width:700px) {
		body { padding:8px; }
		.hdr, .party { flex-direction:column; align-items:flex-start; }
		.hdr-right, .party-close { text-align:left; }
		.cards { grid-template-columns:repeat(2,1fr); }
		.section, .cards, .party, .hdr, .footer { padding-left:16px; padding-right:16px; }
	}`;
}
