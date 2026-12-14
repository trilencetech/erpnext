// Copyright (c) 2015, Frappe Technologies Pvt. Ltd. and Contributors
// License: GNU General Public License v3. See license.txt

frappe.query_reports["Balance Sheet"] = $.extend({}, erpnext.financial_statements);

erpnext.utils.add_dimensions("Balance Sheet", 10);

frappe.query_reports["Balance Sheet"]["filters"].push({
	fieldname: "selected_view",
	label: __("Select View"),
	fieldtype: "Select",
	options: [
		{ value: "Report", label: __("Report View") },
		{ value: "Growth", label: __("Growth View") },
	],
	default: "Report",
	reqd: 1,
});

frappe.query_reports["Balance Sheet"]["filters"].push({
	fieldname: "accumulated_values",
	label: __("Accumulated Values"),
	fieldtype: "Check",
	default: 1,
});

frappe.query_reports["Balance Sheet"]["filters"].push({
	fieldname: "include_default_book_entries",
	label: __("Include Default FB Entries"),
	fieldtype: "Check",
	default: 1,
});

// ── TRADITIONAL PDF BUTTON ────────────────────────────────────────────────────
(function () {
	var _orig = frappe.query_reports["Balance Sheet"];
	var _orig_onload = _orig.onload;

	_orig.onload = function (report) {
		if (_orig_onload) _orig_onload.call(this, report);
		if (report.page) {
			report.page.add_inner_button(__("Traditional PDF"), function () {
				_bs_trad_pdf();
			});		}
	};
})();

// ── HELPERS (defined independently from P&L file) ────────────────────────────

function _bs_amt_field() {
	// Always use last currency column (= 'total' in accumulated mode)
	var cols = frappe.query_report.columns || [];
	var last = null;
	for (var c of cols) {
		if (c.fieldtype === "Currency" || c.fieldtype === "Float") last = c.fieldname;
	}
	return last || "total";
}

function _bs_period_dates() {
	// Read from data rows first (reliable in both Fiscal Year and Date Range modes)
	var data = frappe.query_report.data || [];
	var from_dt = "", to_dt = "";
	for (var i = 0; i < data.length; i++) {
		var r = data[i];
		if (r.year_start_date && !from_dt) from_dt = r.year_start_date;
		if (r.year_end_date   && !to_dt)   to_dt   = r.year_end_date;
		if (from_dt && to_dt) break;
	}
	if (!from_dt || !to_dt) {
		var f = frappe.query_report.get_values();
		from_dt = from_dt || f.period_start_date || "";
		to_dt   = to_dt   || f.period_end_date   || "";
	}
	return { from: from_dt, to: to_dt };
}

// ── BALANCE SHEET TRADITIONAL PDF ─────────────────────────────────────────────

function _bs_trad_pdf() {
	var data = frappe.query_report.data;
	if (!data || !data.length) {
		frappe.msgprint(__("Run the report first.")); return;
	}

	var filters = frappe.query_report.get_values();
	var company  = filters.company || frappe.defaults.get_user_default("Company") || "";
	var dates    = _bs_period_dates();
	var amt      = _bs_amt_field();

	// Balance Sheet data order (from Python):
	//   asset rows … "'Total Asset (Debit)'" … {} spacer
	//   liability rows … "'Total Liability (Credit)'" … {} spacer
	//   equity rows … "'Total Equity (Credit)'" … {} spacer
	//   (optional unclosed row)
	//   "'Provisional Profit / Loss (Credit)'" row
	//   "'Total (Credit)'" row
	//
	// Note: prepare_data() does NOT copy root_type to report rows, so we
	// split by locating the unique "'Total …'" separator rows.
	var asset_total_idx     = -1;
	var liability_total_idx = -1;
	var equity_total_idx    = -1;
	var prov_pl_idx         = -1;

	for (var i = 0; i < data.length; i++) {
		var an = data[i].account_name || data[i].account || "";
		if (an.startsWith("'Total Asset"))            asset_total_idx     = i;
		else if (an.startsWith("'Total Liability"))   liability_total_idx = i;
		else if (an.startsWith("'Total Equity"))      equity_total_idx    = i;
		else if (an.startsWith("'Provisional Profit") || an.startsWith("'Provisional Loss")) prov_pl_idx = i;
	}

	if (asset_total_idx < 0) {
		frappe.msgprint(__("Could not find Asset total in report data. Please run the report first.")); return;
	}

	function not_empty(r) { return !!(r.account_name || r.account); }

	// Slice sections
	var asset_rows     = data.slice(0, asset_total_idx + 1).filter(not_empty);
	var liability_rows = liability_total_idx >= 0
		? data.slice(asset_total_idx + 1, liability_total_idx + 1).filter(not_empty)
		: [];
	var equity_rows    = equity_total_idx >= 0
		? data.slice((liability_total_idx >= 0 ? liability_total_idx : asset_total_idx) + 1, equity_total_idx + 1).filter(not_empty)
		: [];

	// LEFT = Liability + Equity, RIGHT = Asset
	var left_rows  = liability_rows.concat(equity_rows);
	var right_rows = asset_rows;

	// Totals from section-total rows
	var total_asset     = Math.abs(parseFloat(data[asset_total_idx][amt] || 0));
	var total_liability = liability_total_idx >= 0 ? Math.abs(parseFloat(data[liability_total_idx][amt] || 0)) : 0;
	var total_equity    = equity_total_idx    >= 0 ? Math.abs(parseFloat(data[equity_total_idx][amt]    || 0)) : 0;
	var total_liab      = total_liability + total_equity;

	// Provisional profit/loss
	var net_pl_val = prov_pl_idx >= 0 ? parseFloat(data[prov_pl_idx][amt] || 0) : 0;

	var xp = _bs_explorer_url({ company: company, fs: "bs", from: dates.from, to: dates.to });
	var left  = _bs_side(left_rows, amt, xp);
	var right = _bs_side(right_rows, amt, xp);
	var left_total  = total_liab;
	var right_total = total_asset;

	// Profit sits with Liabilities (owed to owners); a loss sits with Assets
	if (net_pl_val > 0) {
		left.push({ name: __("Nett Profit"), amount: net_pl_val, kind: "profit" });
		left_total += net_pl_val;
	} else if (net_pl_val < 0) {
		right.push({ name: __("Nett Loss"), amount: Math.abs(net_pl_val), kind: "loss" });
		right_total += Math.abs(net_pl_val);
	}

	frappe.db.get_value("Company", company, "tax_id").then(function (r) {
		var html = _bs_render({
			company: company,
			gstin: (r && r.message && r.message.tax_id) || "",
			title: __("Balance Sheet"),
			period: __("As on") + " " + _bs_dmy(dates.to),
			cards: [
				{ k: __("Total Assets"), v: "₹ " + _bs_money(total_asset), cls: "c3" },
				{ k: __("Total Liabilities"), v: "₹ " + _bs_money(total_liability), cls: "c1" },
				{ k: __("Capital / Equity"), v: "₹ " + _bs_money(total_equity), cls: "c2" },
				{ k: net_pl_val >= 0 ? __("Nett Profit") : __("Nett Loss"), v: "₹ " + _bs_money(Math.abs(net_pl_val)), cls: net_pl_val >= 0 ? "c4" : "c5" },
			],
			left_head: __("Liabilities &amp; Capital"),
			right_head: __("Assets"),
			left: left,
			right: right,
			grand: Math.max(left_total, right_total),
			note: __("Liabilities &amp; Capital = Assets"),
		});
		var url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8;" }));
		window.open(url, "_blank");
		setTimeout(function () { URL.revokeObjectURL(url); }, 15000);
	});
}

// Absolute link into the Financial Explorer page (the PDF opens as a blob: URL, so relative links won't resolve)
function _bs_explorer_url(p) {
	return function (account) {
		var q = Object.assign({}, p, account ? { account: account } : {});
		return window.location.origin + "/app/fs-explorer?" + Object.keys(q).filter(function (k) { return q[k]; })
			.map(function (k) { return k + "=" + encodeURIComponent(q[k]); }).join("&");
	};
}

function _bs_side(rows, amt, xp) {
	return rows.map(function (r) {
		var an = r.account_name || r.account || "";
		var is_sub = an.startsWith("'Total ");
		return {
			name: an.replace(/^'+|'+$/g, "").trim(),
			amount: Math.abs(parseFloat(r[amt] || 0)),
			indent: is_sub ? 0 : (r.indent || 0),
			kind: is_sub ? "subtotal" : (!r.indent && !r.parent_account ? "root" : "child"),
			url: is_sub || !r.account ? "" : xp(r.account),
		};
	});
}

function _bs_money(v) {
	return (Math.abs(parseFloat(v) || 0)).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function _bs_dmy(d) {
	if (!d) return "";
	var p = String(d).slice(0, 10).split("-");
	return p.length === 3 ? p[2] + "-" + p[1] + "-" + p[0] : d;
}

function _bs_esc(s) {
	return String(s == null ? "" : s)
		.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function _bs_cells(row) {
	if (!row) return `<td class="p empty"></td><td class="a empty"></td>`;
	var pad = 14 + (row.indent || 0) * 16;
	var amount = row.amount ? _bs_money(row.amount) : "";
	var name = row.url ? `<a class="xl" href="${row.url}" target="_blank" title="Open in Financial Explorer">${_bs_esc(row.name)}</a>` : _bs_esc(row.name);
	return `<td class="p k-${row.kind}" style="padding-left:${pad}px;">${name}</td>
		<td class="a k-${row.kind}">${amount}</td>`;
}

function _bs_render(o) {
	var n = Math.max(o.left.length, o.right.length);
	var body = "";
	for (var i = 0; i < n; i++) {
		body += `<tr class="${i % 2 ? "alt" : ""}">${_bs_cells(o.left[i])}${_bs_cells(o.right[i])}</tr>`;
	}
	var cards = o.cards.map(function (c) {
		return `<div class="card ${c.cls}"><div class="k">${c.k}</div><div class="v">${c.v}</div></div>`;
	}).join("");
	var grand = _bs_money(o.grand);
	var today = _bs_dmy(frappe.datetime.get_today());

	return `<!DOCTYPE html><html><head><meta charset="UTF-8">
<title>${_bs_esc(o.company)} — ${o.title}</title>
<style>${_bs_css()}</style></head><body><div class="page">

	<div class="hdr">
		<div>
			<div class="co">${_bs_esc(o.company)}</div>
			${o.gstin ? `<div class="co-sub">GSTIN: ${_bs_esc(o.gstin)}</div>` : ""}
		</div>
		<div class="hdr-right">
			<div class="doc-title">${o.title}</div>
			<div class="doc-period">${o.period}</div>
		</div>
	</div>

	<div class="cards">${cards}</div>

	<div class="section">
		<table class="t">
			<colgroup><col class="cp"><col class="ca"><col class="cp"><col class="ca"></colgroup>
			<thead><tr>
				<th>${o.left_head}</th><th class="a">Amount (₹)</th>
				<th class="split">${o.right_head}</th><th class="a">Amount (₹)</th>
			</tr></thead>
			<tbody>${body}</tbody>
			<tfoot><tr class="grand">
				<td>Total</td><td class="a">${grand}</td>
				<td class="split">Total</td><td class="a">${grand}</td>
			</tr></tfoot>
		</table>
	</div>

	<div class="footer">
		<span>${_bs_esc(o.company)} &nbsp;·&nbsp; ${o.title} &nbsp;·&nbsp; ${o.note}</span>
		<span>Printed on ${today}</span>
	</div>
	<div class="print-wrap"><button class="print-btn" onclick="window.print()">🖨️&nbsp; Print / Save as PDF</button></div>
</div></body></html>`;
}

function _bs_css() {
	return `
	* { box-sizing:border-box; margin:0; padding:0; font-family:'Segoe UI', Arial, sans-serif;
	    -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
	body { background:#f1f5f9; padding:24px; color:#1f2937; font-size:13px; }
	.page { max-width:1120px; margin:0 auto; background:#fff; border-radius:10px; overflow:hidden;
	        box-shadow:0 4px 20px rgba(37,99,235,.10); }

	.hdr { display:flex; justify-content:space-between; align-items:center; gap:16px;
	       background:linear-gradient(120deg,#e0f2fe 0%,#eff6ff 100%); border-bottom:3px solid #3b82f6; padding:22px 30px; }
	.co { font-size:24px; font-weight:800; color:#1e3a8a; letter-spacing:.4px; text-transform:uppercase; }
	.co-sub { font-size:12px; color:#3b82f6; margin-top:3px; }
	.hdr-right { text-align:right; }
	.doc-title { font-size:16px; font-weight:700; color:#2563eb; letter-spacing:1.2px; text-transform:uppercase; }
	.doc-period { font-size:13px; color:#475569; margin-top:4px; }

	.cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:12px; padding:18px 30px 6px; }
	.card { border-radius:8px; padding:10px 14px; border:1px solid; }
	.card .k { font-size:11px; text-transform:uppercase; letter-spacing:.8px; opacity:.85; }
	.card .v { font-size:16px; font-weight:700; margin-top:3px; }
	.c1 { background:#fff7ed; border-color:#fed7aa; color:#c2410c; }
	.c2 { background:#eff6ff; border-color:#bfdbfe; color:#1d4ed8; }
	.c3 { background:#f0fdf4; border-color:#bbf7d0; color:#15803d; }
	.c4 { background:#f5f3ff; border-color:#ddd6fe; color:#6d28d9; }
	.c5 { background:#fff1f2; border-color:#fecdd3; color:#be123c; }

	.section { padding:14px 30px 8px; }
	table.t { width:100%; border-collapse:collapse; table-layout:fixed; }
	col.ca { width:150px; }
	.t thead th { background:#dbeafe; color:#1e3a8a; font-size:12px; font-weight:700; text-transform:uppercase;
	              letter-spacing:.5px; padding:10px 14px; border-bottom:2px solid #93c5fd; text-align:left; }
	.t td { padding:7px 14px; border-bottom:1px solid #eef2f7; vertical-align:top; }
	.t .a { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
	.t .split, .t td:nth-child(3) { border-left:2px solid #bfdbfe; }
	.t tr.alt td { background:#f8fafc; }

	.k-root    { font-weight:700; color:#1e3a8a; background:#f0f9ff !important; }
	.k-child   { color:#334155; }
	.k-subtotal{ font-weight:700; color:#1e3a8a; background:#eff6ff !important; border-top:1.5px solid #bfdbfe; }
	.k-profit  { font-weight:800; color:#92400e; background:#fffbeb !important; border-top:2px solid #fde68a; font-size:13.5px; }
	.k-loss    { font-weight:800; color:#be123c; background:#fff1f2 !important; border-top:2px solid #fecdd3; font-size:13.5px; }
	.empty     { background:transparent; }
	a.xl { color:inherit; text-decoration:none; border-bottom:1px dashed #93c5fd; }
	a.xl:hover { color:#2563eb; border-bottom-style:solid; }

	.grand td { background:#dbeafe; color:#1e3a8a; font-weight:800; font-size:14px; padding:11px 14px;
	            border-top:2px solid #93c5fd; text-transform:uppercase; letter-spacing:.4px; }

	.footer { display:flex; justify-content:space-between; gap:12px; margin-top:14px; padding:12px 30px;
	          background:#f8fafc; border-top:1px solid #e2e8f0; font-size:11.5px; color:#94a3b8; }
	.print-wrap { text-align:center; padding:14px; background:#f8fafc; }
	.print-btn { background:#2563eb; color:#fff; border:none; border-radius:7px; padding:9px 28px;
	             font-size:13px; font-weight:600; cursor:pointer; }
	.print-btn:hover { background:#1d4ed8; }

	@page { size:A4 landscape; margin:10mm; }
	@media print {
		body { background:#fff; padding:0; font-size:12px; }
		.page { box-shadow:none; border-radius:0; max-width:100%; }
		.print-wrap { display:none; }
		.t thead { display:table-header-group; }
		.t tr { page-break-inside:avoid; }
	}
	@media (max-width:700px) {
		body { padding:8px; }
		.hdr { flex-direction:column; align-items:flex-start; }
		.hdr-right { text-align:left; }
		.section, .cards, .hdr, .footer { padding-left:16px; padding-right:16px; }
		.section { overflow-x:auto; }
		table.t { min-width:640px; }
	}`;
}
