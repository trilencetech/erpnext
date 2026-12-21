// Copyright (c) 2026, TriLence Tech and contributors
// Financial Explorer — Balance Sheet / P&L → accounts → parties → ledger

frappe.pages["fs-explorer"].on_page_load = function (wrapper) {
	var page = frappe.ui.make_app_page({ parent: wrapper, title: __("Financial Explorer"), single_column: true });
	fsx.page = page;

	if (!document.getElementById("fsx-style")) {
		var st = document.createElement("style");
		st.id = "fsx-style";
		st.textContent = fsx.css() + fsx.shell_css();
		document.head.appendChild(st);
	}

	fsx.$shell = $(`<div class="fsx-shell">
		<aside class="fsx-side">
			<div class="fsx-brand"><span class="logo">📊</span><div><div class="b1">${__("Financial Explorer")}</div><div class="b2">${__("Accounts at a glance")}</div></div></div>
			<label class="fsx-lbl">${__("Company")}</label>
			<select class="fsx-sel fsx-company"></select>
			<label class="fsx-lbl">${__("Fiscal Year")}</label>
			<select class="fsx-sel fsx-fy"></select>
			<div class="fsx-lbl fsx-navlbl">${__("Reports")}</div>
			<nav class="fsx-nav"></nav>
		</aside>
		<section class="fsx-mainwrap">
			<div class="fsx-top">
				<div class="fsx-searchbox">
					<input class="fsx-q" type="search" autocomplete="off" placeholder="🔍  ${__("Search customer, supplier or account…")}">
					<div class="fsx-results"></div>
				</div>
				<button class="fsx-print">🖨️ ${__("Print")}</button>
			</div>
			<div class="fsx fsx-content"></div>
		</section>
	</div>`).appendTo(page.main);
	fsx.$body = fsx.$shell.find(".fsx-content");

	// Links stay in this tab (Ctrl/Cmd-click still opens a new one)
	fsx.$shell.on("click", "a[data-fsx]", function (e) {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
		e.preventDefault();
		fsx.go($(this).attr("href"));
	});
	fsx.$shell.on("click", "tr[data-href]", function (e) {
		if ($(e.target).closest("a").length) return;
		var href = $(this).attr("data-href");
		if (e.metaKey || e.ctrlKey) { window.open(href, "_blank"); return; }
		fsx.go(href);
	});
	fsx.$shell.on("input", ".fsx-search", function () {
		var q = String($(this).val() || "").toLowerCase();
		fsx.$body.find("tr[data-search]").each(function () {
			$(this).toggle($(this).attr("data-search").indexOf(q) !== -1);
		});
	});
	fsx.$shell.on("click", ".fsx-print", function () { fsx.print(); });
	fsx.$shell.on("click", ".fsx-mode button", function () {
		try { localStorage.setItem("fsx_ledger_mode", $(this).attr("data-mode")); } catch (e) { /* private mode */ }
		if (fsx.data) fsx.$body.html(fsx.view(fsx.data));
	});

	// Company change starts again from the top; fiscal year change keeps the current place
	fsx.$shell.on("change", ".fsx-company", function () {
		var a = fsx.args();
		fsx.go(fsx.url({ company: $(this).val(), fs: a.fs, from_date: a.from_date, to_date: a.to_date }));
	});
	fsx.$shell.on("change", ".fsx-fy", function () {
		var fy = fsx.years[$(this).val()];
		if (!fy) return;
		var q = new URLSearchParams(window.location.search);
		q.set("from", fy.year_start_date);
		q.set("to", fy.year_end_date);
		fsx.go(fsx.base_path + "?" + q.toString());
	});

	fsx.bind_search();
	fsx.load_masters();

	window.addEventListener("popstate", function () {
		if ((frappe.get_route() || [])[0] === "fs-explorer") fsx.render();
	});
};

frappe.pages["fs-explorer"].on_page_show = function () {
	fsx.render();
};

var fsx = {
	// The /hub web portal embeds this page and overrides these two
	base_path: "/app/fs-explorer",
	voucher_url: function (voucher_type, voucher_no) {
		return "/app/" + frappe.router.slug(voucher_type) + "/" + encodeURIComponent(voucher_no);
	},

	// ── state & navigation ──────────────────────────────────────────────────

	args: function () {
		var q = new URLSearchParams(window.location.search);
		return {
			company: q.get("company") || frappe.defaults.get_user_default("Company"),
			fs: q.get("fs") === "pl" ? "pl" : "bs",
			from_date: q.get("from") || "",
			to_date: q.get("to") || "",
			account: q.get("account") || "",
			party_type: q.get("party_type") || "",
			party: q.get("party") || "",
			account_type: q.get("account_type") || "",
			month: /^\d{4}-\d{2}$/.test(q.get("month") || "") ? q.get("month") : "",
			report: q.get("report") || "",
		};
	},

	url: function (base, extra) {
		var p = { company: base.company, fs: base.fs, from: base.from_date, to: base.to_date };
		Object.keys(extra || {}).forEach(function (k) { if (extra[k]) p[k] = extra[k]; });
		var qs = Object.keys(p).filter(function (k) { return p[k]; })
			.map(function (k) { return k + "=" + encodeURIComponent(p[k]); }).join("&");
		return fsx.base_path + "?" + qs;
	},

	go: function (href) {
		history.pushState(null, "", href);
		fsx.render();
		window.scrollTo(0, 0);
	},

	render: function () {
		var a = fsx.args();
		// Ledgers filter by month on the client; the monthly purchase report needs it on the server
		if (!a.report) delete a.month;
		fsx.$body.html('<div class="fsx-loading">' + __("Loading…") + "</div>");
		frappe.call({
			method: "erpnext.accounts.page.fs_explorer.fs_explorer.get_view",
			args: a,
			callback: function (r) {
				if (!r.message) return;
				fsx.data = r.message;
				fsx.$body.html(fsx.view(r.message));
				fsx.render_nav(r.message);
				fsx.sync_selects(r.message);
				fsx.page.set_title(r.message.title || __("Financial Explorer"));
			},
			error: function () {
				fsx.$body.html('<div class="fsx-loading">' + __("Could not load this view.") + "</div>");
			},
		});
	},

	// ── views ───────────────────────────────────────────────────────────────

	view: function (d) {
		var base = { company: d.company, fs: d.fs, from_date: d.from_date, to_date: d.to_date };
		var body = d.view === "mmonths" ? fsx.mmonths_view(d, base)
			: d.view === "mmonth" ? fsx.mmonth_view(d, base)
			: d.view === "tbook" ? fsx.tbook_view(d, base)
			: d.view === "accounts" ? fsx.accounts_view(d, base)
			: d.view === "parties" ? fsx.parties_view(d, base)
			: fsx.ledger_view(d, base);
		return fsx.crumbs(d, base) + fsx.hero(d) + body;
	},

	// ── shell: left menu, selectors, search ─────────────────────────────────

	render_nav: function (d) {
		var base = { company: d.company, fs: "bs", from_date: d.from_date, to_date: d.to_date };
		var on_party = d.view === "parties" || (d.view === "ledger" && d.party);
		var active = d.report ? (d.kind === "sales" ? "sm" : "pm")
			: on_party ? ((d.account_type || (d.party_type === "Supplier" ? "Payable" : "Receivable")) === "Payable" ? "ap" : "ar")
			: d.fs;
		var items = [
			{ key: "bs", icon: "📘", label: __("Balance Sheet"), href: fsx.url(base) },
			{ key: "pl", icon: "📗", label: __("Profit & Loss"), href: fsx.url(Object.assign({}, base, { fs: "pl" })) },
			{ key: "ar", icon: "👥", label: __("Accounts Receivable"), href: fsx.url(base, { account_type: "Receivable" }) },
			{ key: "ap", icon: "🏭", label: __("Accounts Payable"), href: fsx.url(base, { account_type: "Payable" }) },
			{ key: "sm", icon: "🧾", label: __("Monthly Sales"), href: fsx.url(base, { report: "sales_months" }) },
			{ key: "pm", icon: "📦", label: __("Monthly Purchases"), href: fsx.url(base, { report: "purchase_months" }) },
		];
		// fsx.extra_nav: links to separate pages (not Explorer views) that a host page can add, e.g. the Hub's GST Summary
		var $nav = fsx.$shell.find(".fsx-nav").html(items.map(function (i) {
			return `<a data-fsx class="fsx-navitem ${i.key === active ? "on" : ""}" href="${i.href}"><span class="ic">${i.icon}</span>${i.label}</a>`;
		}).concat((fsx.extra_nav || []).map(function (i) {
			return `<a class="fsx-navitem" href="${i.href}"><span class="ic">${i.icon}</span>${fsx.esc(i.label)}</a>`;
		})).join(""));
		// On narrow screens the menu is a sideways-scrolling row; keep the current item in view
		var on = $nav.find(".on")[0];
		if (on && $nav[0].scrollWidth > $nav[0].clientWidth) $nav[0].scrollLeft = Math.max(0, on.offsetLeft - 16);
	},

	load_masters: function () {
		fsx.years = {};
		frappe.db.get_list("Company", { fields: ["name"], limit: 100, order_by: "name asc" }).then(function (rows) {
			fsx.$shell.find(".fsx-company").html(rows.map(function (r) {
				return `<option value="${fsx.esc(r.name)}">${fsx.esc(r.name)}</option>`;
			}).join(""));
			if (fsx.data) fsx.sync_selects(fsx.data);
		});
		frappe.db.get_list("Fiscal Year", {
			fields: ["name", "year_start_date", "year_end_date"], filters: { disabled: 0 },
			order_by: "year_start_date desc", limit: 50,
		}).then(function (rows) {
			rows.forEach(function (r) { fsx.years[r.name] = r; });
			fsx.$shell.find(".fsx-fy").html(rows.map(function (r) {
				return `<option value="${fsx.esc(r.name)}">${fsx.esc(r.name)}</option>`;
			}).join(""));
			if (fsx.data) fsx.sync_selects(fsx.data);
		});
	},

	sync_selects: function (d) {
		fsx.$shell.find(".fsx-company").val(d.company);
		var fy = Object.keys(fsx.years || {}).find(function (k) {
			var y = fsx.years[k];
			return y.year_start_date <= d.to_date && d.to_date <= y.year_end_date;
		});
		if (fy) fsx.$shell.find(".fsx-fy").val(fy);
	},

	bind_search: function () {
		var $q = fsx.$shell.find(".fsx-q"), $res = fsx.$shell.find(".fsx-results"), timer = null;
		var hide = function () { $res.removeClass("open").empty(); };

		$q.on("input", function () {
			clearTimeout(timer);
			var txt = $q.val().trim();
			if (txt.length < 2) { hide(); return; }
			timer = setTimeout(function () {
				var d = fsx.data || {};
				frappe.call({
					method: "erpnext.accounts.page.fs_explorer.fs_explorer.search",
					args: { company: d.company || fsx.args().company, txt: txt },
					callback: function (r) {
						if ($q.val().trim() !== txt) return;
						$res.html(fsx.search_html(r.message || [], d)).addClass("open");
					},
				});
			}, 250);
		});
		$q.on("keydown", function (e) {
			if (e.key === "Escape") { hide(); $q.blur(); }
			if (e.key === "Enter") { var $a = $res.find("a").first(); if ($a.length) { $a[0].click(); } }
		});
		$res.on("click", "a", function () { hide(); $q.val(""); });
		$(document).on("click.fsx", function (e) {
			if (!$(e.target).closest(".fsx-searchbox").length) hide();
		});
	},

	search_html: function (items, d) {
		if (!items.length) return `<div class="fsx-res-empty">${__("No matches")}</div>`;
		var base = { company: d.company, from_date: d.from_date, to_date: d.to_date };
		var icons = { Customer: "👤", Supplier: "🏭", Account: "📒" };
		var groups = {};
		items.forEach(function (it) { (groups[it.kind] = groups[it.kind] || []).push(it); });
		return Object.keys(groups).map(function (kind) {
			return `<div class="fsx-res-grp">${__(kind === "Account" ? "Accounts" : kind + "s")}</div>` + groups[kind].map(function (it) {
				var href = it.kind === "Account"
					? fsx.url(Object.assign({ fs: it.fs }, base), { account: it.value })
					: fsx.url(Object.assign({ fs: "bs" }, base), { account_type: it.account_type, party_type: it.party_type, party: it.value });
				var sub = it.kind === "Account" ? it.root_type : (it.label !== it.value ? it.value : "");
				return `<a data-fsx href="${href}"><span class="ic">${icons[it.kind]}</span><span class="t">${fsx.esc(it.label)}</span>${sub ? `<span class="s">${fsx.esc(sub)}</span>` : ""}</a>`;
			}).join("");
		}).join("");
	},

	crumbs: function (d, base) {
		var root = d.fs === "pl" ? __("Profit & Loss") : __("Balance Sheet");
		if (d.report) {
			var cfg = fsx.MONTHLY[d.kind];
			var rlabel = cfg.icon + " " + __(cfg.label);
			var rhref = fsx.url(base, { report: d.kind + "_months" });
			var parts = d.view === "mmonth"
				? [`<a data-fsx href="${rhref}">${rlabel}</a>`, `<span class="cur">📅 ${fsx.month_label(d.month)}</span>`]
				: [`<span class="cur">${rlabel}</span>`];
			return `<div class="fsx-crumbs">${parts.join('<span class="sep">›</span>')}</div>`;
		}
		var month = d.view === "ledger" ? fsx.args().month : "";
		var items = [`<a data-fsx href="${fsx.url(base)}">🏠 ${root}</a>`];
		(d.crumbs || []).forEach(function (c, i) {
			var last = i === d.crumbs.length - 1 && !month;
			if (last) items.push(`<span class="cur">${fsx.esc(c.label)}</span>`);
			else items.push(`<a data-fsx href="${fsx.url(base, { account: c.account, party_type: c.party_type, party: c.party })}">${fsx.esc(c.label)}</a>`);
		});
		if (month) items.push(`<span class="cur">📅 ${fsx.month_label(month)}</span>`);
		return `<div class="fsx-crumbs">${items.join('<span class="sep">›</span>')}</div>`;
	},

	hero: function (d) {
		var month = d.view === "ledger" ? fsx.args().month : (d.view === "mmonth" ? d.month : "");
		var period = d.view === "mmonths"
			? fsx.dmy(d.from_date) + " &nbsp;to&nbsp; " + fsx.dmy(d.to_date)
			: month
			? fsx.dmy(month + "-01") + " &nbsp;to&nbsp; " + fsx.dmy(fsx.month_end(month))
			: d.fs === "pl"
			? fsx.dmy(d.from_date) + " &nbsp;to&nbsp; " + fsx.dmy(d.to_date)
			: __("As on") + " " + fsx.dmy(d.to_date);
		var mcfg = d.kind ? fsx.MONTHLY[d.kind] : {};
		var kind = { mmonths: __(mcfg.heading || ""), mmonth: __(mcfg.level || ""), tbook: __("Traditional View"), accounts: __("Accounts"), parties: d.account_type === "Payable" ? __("Creditors") : __("Debtors"), ledger: __("Ledger Statement") }[d.view];
		return `<div class="fsx-hero">
			<div>
				<div class="kind">${kind}</div>
				<div class="title">${fsx.esc(d.view === "mmonth" ? d.title + " — " + fsx.month_label(d.month) : d.title)}</div>
				${d.tax_id ? `<div class="sub">GSTIN: ${fsx.esc(d.tax_id)}</div>` : ""}
			</div>
			<div class="right">
				<div class="co">${fsx.esc(d.company)}</div>
				<div class="period">${period}</div>
			</div>
		</div>`;
	},

	cards: function (list) {
		return `<div class="fsx-cards">${list.map(function (c) {
			return `<div class="fsx-card ${c.cls}"><div class="k">${c.k}</div><div class="v">${c.v}</div>${c.s ? `<div class="s">${c.s}</div>` : ""}</div>`;
		}).join("")}</div>`;
	},

	// Labels per monthly report; balances are natural sign (positive = owed), shown Dr for sales and Cr for purchases
	MONTHLY: {
		sales: {
			label: "Monthly Sales", icon: "🧾", heading: "Accounts Receivable · Month-wise", level: "Customer-wise Sales",
			invoiced: "Sales", returns: "Credit Notes / Adj.", returns_col: "Cr. Notes", settled: "Received", other: "Other debits (refunds / journals)",
			party: "Customer", parties: "customers", account_type: "Receivable", out: "Receivable Outstanding",
			settled_card: "Received from Customers", inv_cls: "sal", bar: "mv-sal", legend: "sal-l",
			note_out: "receivable from customer", empty: "No sales or receipts in this month.",
		},
		purchase: {
			label: "Monthly Purchases", icon: "📦", heading: "Accounts Payable · Month-wise", level: "Supplier-wise Purchases",
			invoiced: "Purchases", returns: "Returns / Adj.", returns_col: "Returns", settled: "Paid", other: "Other credits (refunds / journals)",
			party: "Supplier", parties: "suppliers", account_type: "Payable", out: "Payable Outstanding",
			settled_card: "Paid to Suppliers", inv_cls: "pur", bar: "mv-pur", legend: "pur-l",
			note_out: "payable to supplier", empty: "No purchases or payments to suppliers in this month.",
		},
	},

	mbal: function (kind, v) {
		return kind === "purchase" ? fsx.cr(v) : fsx.bal(v);
	},

	mmonths_view: function (d, base) {
		var cfg = fsx.MONTHLY[d.kind];
		var today = frappe.datetime.get_today();
		var start = d.from_date.slice(0, 7);
		var end = (d.to_date < today ? d.to_date : today).slice(0, 7);
		var by = {};
		(d.months || []).forEach(function (m) { by[m.month] = m; if (m.month > end) end = m.month; });
		if (end < start) end = start;

		var months = [], y = parseInt(start.slice(0, 4), 10), mo = parseInt(start.slice(5, 7), 10);
		while (true) {
			var key = y + "-" + String(mo).padStart(2, "0");
			if (key > end) break;
			months.push(by[key] || { month: key, invoiced: 0, returns: 0, settled: 0, other: 0, parties: 0, invoices: 0 });
			if (++mo > 12) { mo = 1; y++; }
		}

		var bal = d.opening, t = { inv: 0, ret: 0, set: 0, oth: 0, n: 0 };
		var peak = Math.max.apply(null, months.map(function (m) { return Math.max(m.invoiced, m.settled); }).concat([1]));
		var body = months.map(function (m, i) {
			var open = bal;
			bal += m.invoiced - m.returns - m.settled + m.other;
			t.inv += m.invoiced; t.ret += m.returns; t.set += m.settled; t.oth += m.other; t.n += m.invoices;
			var active = m.invoiced || m.returns || m.settled || m.other;
			var href = fsx.url(base, { report: d.kind + "_month", month: m.month });
			return `<tr class="click ${i % 2 ? "alt" : ""} ${active ? "" : "quiet"}" data-href="${href}">
				<td><a data-fsx href="${href}" class="name">${fsx.month_label(m.month)}</a></td>
				<td class="num">${m.invoices ? `<span class="fsx-pill p-blue">${m.invoices}</span>` : '<span class="muted">—</span>'}</td>
				<td class="num">${m.parties ? `<span class="fsx-pill p-pink">${m.parties}</span>` : '<span class="muted">—</span>'}</td>
				<td class="num muted">${fsx.mbal(d.kind, open)}</td>
				<td class="num ${cfg.inv_cls}">${m.invoiced ? fsx.amt(m.invoiced) : ""}</td>
				<td class="num ret">${m.returns ? fsx.amt(m.returns) : ""}</td>
				<td class="num cr">${m.settled ? fsx.amt(m.settled) : ""}</td>
				<td class="bars"><div class="mv"><div class="${cfg.bar}" style="width:${(m.invoiced / peak * 100).toFixed(1)}%"></div></div>
					<div class="mv"><div class="mv-cr" style="width:${(m.settled / peak * 100).toFixed(1)}%"></div></div></td>
				<td class="num strong">${fsx.mbal(d.kind, bal)}</td>
				<td class="go">›</td>
			</tr>`;
		}).join("");

		return fsx.cards([
			{ k: __("Total") + " " + __(cfg.invoiced), v: "₹ " + fsx.amt(t.inv), s: t.n + " " + __("invoices"), cls: d.kind === "sales" ? "c2" : "c1" },
			{ k: __(cfg.settled_card), v: "₹ " + fsx.amt(t.set), cls: "c3" },
			{ k: __(cfg.returns), v: "₹ " + fsx.amt(t.ret), cls: "c4" },
			{ k: __(cfg.out), v: "₹ " + fsx.mbal(d.kind, bal), s: __("Opening") + " ₹ " + fsx.amt(d.opening), cls: "c5" },
		]) + `<div class="fsx-panel"><table class="fsx-t months">
			<thead><tr><th>${__("Month")}</th><th class="num">${__("Invoices")}</th><th class="num">${__(cfg.parties.charAt(0).toUpperCase() + cfg.parties.slice(1))}</th>
				<th class="num">${__("Opening")}</th><th class="num">${__(cfg.invoiced)}</th><th class="num">${__(cfg.returns_col)}</th>
				<th class="num">${__(cfg.settled)}</th><th>${__("Movement")}</th><th class="num">${__("Outstanding")}</th><th></th></tr></thead>
			<tbody>${body}</tbody>
			<tfoot><tr><td colspan="4">${__("Total")}</td><td class="num">${fsx.amt(t.inv)}</td><td class="num">${fsx.amt(t.ret)}</td>
				<td class="num">${fsx.amt(t.set)}</td><td></td><td class="num">${fsx.mbal(d.kind, bal)}</td><td></td></tr></tfoot>
		</table>
		<div class="fsx-note">${__("Click a month to see")} ${__(cfg.party.toLowerCase())}-${__("wise details")} · <span class="lg ${cfg.legend}"></span> ${__(cfg.invoiced)} &nbsp; <span class="lg cr-l"></span> ${__(cfg.settled)}
			${t.oth ? " · " + __(cfg.other) + ": ₹ " + fsx.amt(t.oth) : ""}</div></div>`;
	},

	mmonth_view: function (d, base) {
		var cfg = fsx.MONTHLY[d.kind];
		var rows = d.parties || [];
		if (!rows.length) return fsx.empty(__(cfg.empty));
		var t = { inv: 0, ret: 0, set: 0, c: 0 };
		var body = rows.map(function (s, i) {
			t.inv += s.invoiced; t.ret += s.returns; t.set += s.settled; t.c += s.closing;
			var href = fsx.url(Object.assign({}, base, { fs: "bs" }), { account_type: cfg.account_type, party_type: s.party_type, party: s.party, month: d.month });
			return `<tr class="click ${i % 2 ? "alt" : ""}" data-href="${href}" data-search="${fsx.esc((s.party_name + " " + s.party).toLowerCase())}">
				<td class="muted">${i + 1}</td>
				<td><a data-fsx href="${href}" class="name">${fsx.esc(s.party_name)}</a>
					${s.party_name !== s.party ? `<div class="muted small">${fsx.esc(s.party)}</div>` : ""}</td>
				<td class="num">${s.invoices ? `<span class="fsx-pill p-blue">${s.invoices}</span>` : '<span class="muted">—</span>'}</td>
				<td class="num muted">${fsx.mbal(d.kind, s.opening)}</td>
				<td class="num ${cfg.inv_cls}">${s.invoiced ? fsx.amt(s.invoiced) : ""}</td>
				<td class="num ret">${s.returns ? fsx.amt(s.returns) : ""}</td>
				<td class="num cr">${s.settled ? fsx.amt(s.settled) : ""}</td>
				<td class="num strong">${fsx.mbal(d.kind, s.closing)}</td>
				<td class="go">›</td>
			</tr>`;
		}).join("");

		return fsx.cards([
			{ k: __(cfg.invoiced), v: "₹ " + fsx.amt(t.inv), s: rows.length + " " + __(cfg.parties), cls: d.kind === "sales" ? "c2" : "c1" },
			{ k: __(cfg.settled), v: "₹ " + fsx.amt(t.set), cls: "c3" },
			{ k: __(cfg.returns), v: "₹ " + fsx.amt(t.ret), cls: "c4" },
			{ k: __("Outstanding at Month End"), v: "₹ " + fsx.mbal(d.kind, t.c), cls: "c5" },
		]) + `<div class="fsx-panel">
			<div class="fsx-toolbar"><input class="fsx-search" type="search" placeholder="🔍 ${__("Search")} ${__(cfg.party.toLowerCase())}…"></div>
			<table class="fsx-t">
				<thead><tr><th>#</th><th>${__(cfg.party)}</th><th class="num">${__("Invoices")}</th><th class="num">${__("Opening")}</th>
					<th class="num">${__(cfg.invoiced)}</th><th class="num">${__(cfg.returns_col)}</th><th class="num">${__(cfg.settled)}</th>
					<th class="num">${__("Outstanding")}</th><th></th></tr></thead>
				<tbody>${body}</tbody>
				<tfoot><tr><td colspan="4">${__("Total")}</td><td class="num">${fsx.amt(t.inv)}</td><td class="num">${fsx.amt(t.ret)}</td>
					<td class="num">${fsx.amt(t.set)}</td><td class="num">${fsx.mbal(d.kind, t.c)}</td><td></td></tr></tfoot>
			</table>
			<div class="fsx-note">${__("Outstanding")} = ${__(cfg.note_out)} ${__("as on")} ${fsx.dmy(d.month_end)} · ${__("Click a")} ${__(cfg.party.toLowerCase())} ${__("to open their ledger for this month")}</div>
		</div>`;
	},

	tbook_view: function (d, base) {
		var is_pl = d.fs === "pl";
		var left = (d.left || []).slice(), right = (d.right || []).slice();
		var profit = d.net > 0, loss = d.net < 0;
		if (profit) left.push({ name: __("Nett Profit"), amount: d.net, kind: "profit" });
		if (loss) right.push({ name: __("Nett Loss"), amount: -d.net, kind: "loss" });
		if (!left.length && !right.length) return fsx.empty(__("No transactions in this period."));

		var cell = function (r) {
			if (!r) return '<td class="p"></td><td class="a"></td>';
			var amt = r.amount < 0 ? "(" + fsx.amt(r.amount) + ")" : fsx.amt(r.amount);
			if (r.kind) return `<td class="p k-${r.kind}">${r.name}</td><td class="a k-${r.kind}">${amt}</td>`;
			var lvl = r.indent === 0 ? "root" : (r.is_group ? "grp" : "leaf");
			var icon = r.drill === "parties" ? ' <span class="tb-ic" title="' + __("Party list") + '">👥</span>' : "";
			var href = fsx.url(base, { account: r.account });
			return `<td class="p k-${lvl}" style="padding-left:${16 + r.indent * 18}px;"><a data-fsx href="${href}">${fsx.esc(r.name)}</a>${icon}</td>
				<td class="a k-${lvl}">${amt}</td>`;
		};
		var n = Math.max(left.length, right.length), body = "";
		for (var i = 0; i < n; i++) body += `<tr class="${i % 2 ? "alt" : ""}">${cell(left[i])}${cell(right[i])}</tr>`;

		var net_card = { k: profit ? __("Nett Profit") : __("Nett Loss"), v: "₹ " + fsx.amt(d.net), cls: profit ? "c4" : "c5" };
		var cards = is_pl ? [
			{ k: __("Total Income"), v: "₹ " + fsx.amt(d.right_total), cls: "c3" },
			{ k: __("Total Expense"), v: "₹ " + fsx.amt(d.left_total), cls: "c1" },
			net_card,
			{ k: __("Net Margin"), v: (d.right_total ? (d.net / d.right_total * 100) : 0).toFixed(2) + " %", cls: "c2" },
		] : [
			{ k: __("Total Assets"), v: "₹ " + fsx.amt(d.right_total), cls: "c3" },
			{ k: __("Total Liabilities"), v: "₹ " + fsx.amt(d.liability_total), cls: "c1" },
			{ k: __("Capital / Equity"), v: "₹ " + fsx.amt(d.equity_total), cls: "c2" },
			net_card,
		];

		// Phones get the two sides stacked one under the other instead of side by side
		var side = function (head, rows) {
			return `<table class="fsx-tb one">
				<colgroup><col><col class="ca"></colgroup>
				<thead><tr><th>${head}</th><th class="a">${__("Amount")} (₹)</th></tr></thead>
				<tbody>${rows.map(function (r, i) { return `<tr class="${i % 2 ? "alt" : ""}">${cell(r)}</tr>`; }).join("")}</tbody>
				<tfoot><tr><td>${__("Total")}</td><td class="a">${fsx.amt(d.grand)}</td></tr></tfoot>
			</table>`;
		};

		return fsx.cards(cards) + `<div class="fsx-panel">
			<div class="tb-desk"><table class="fsx-tb">
				<colgroup><col><col class="ca"><col><col class="ca"></colgroup>
				<thead><tr><th>${d.left_head}</th><th class="a">${__("Amount")} (₹)</th>
					<th class="split">${d.right_head}</th><th class="a">${__("Amount")} (₹)</th></tr></thead>
				<tbody>${body}</tbody>
				<tfoot><tr><td>${__("Total")}</td><td class="a">${fsx.amt(d.grand)}</td>
					<td class="split">${__("Total")}</td><td class="a">${fsx.amt(d.grand)}</td></tr></tfoot>
			</table></div>
			<div class="tb-mobile">${side(d.left_head, left)}${side(d.right_head, right)}</div>
		<div class="fsx-note">${__("Click any account to drill down")} · 👥 = ${__("opens the customer / supplier list")}</div></div>`;
	},

	accounts_view: function (d, base) {
		var rows = d.accounts || [];
		if (!rows.length) return fsx.empty(__("No transactions in this period."));
		var total_abs = rows.reduce(function (s, r) { return s + Math.abs(r.balance); }, 0) || 1;
		var net = rows.reduce(function (s, r) { return s + r.balance; }, 0);
		var top = rows.slice().sort(function (x, y) { return Math.abs(y.balance) - Math.abs(x.balance); })[0];

		var body = rows.map(function (r) {
			var href = fsx.url(base, { account: r.account });
			var pct = Math.abs(r.balance) / total_abs * 100;
			var tag = r.drill === "parties" ? `<span class="fsx-tag t-party">${r.account_type === "Payable" || r.root_type === "Liability" ? __("Suppliers") : __("Customers")}</span>`
				: r.drill === "accounts" ? `<span class="fsx-tag t-group">${__("Group")}</span>`
				: `<span class="fsx-tag t-ledger">${__("Ledger")}</span>`;
			return `<tr class="click" data-href="${href}">
				<td><span class="dot rt-${fsx.slug(r.root_type)}"></span><a data-fsx href="${href}" class="name">${fsx.esc(r.account_name)}</a></td>
				<td>${tag}</td>
				<td class="bar-cell"><div class="bar"><div class="fill rt-${fsx.slug(r.root_type)}" style="width:${pct.toFixed(1)}%"></div></div><span class="pct">${pct.toFixed(1)}%</span></td>
				<td class="num strong">${fsx.bal(r.balance)}</td>
				<td class="go">›</td>
			</tr>`;
		}).join("");

		return fsx.cards([
			{ k: __("Net Balance"), v: "₹ " + fsx.bal(net), cls: "c2" },
			{ k: __("Accounts"), v: rows.length, cls: "c4" },
			{ k: __("Largest"), v: fsx.esc(top.account_name), s: "₹ " + fsx.bal(top.balance), cls: "c3" },
		]) + `<div class="fsx-panel"><table class="fsx-t">
			<thead><tr><th>${__("Account")}</th><th>${__("Type")}</th><th>${__("Share")}</th><th class="num">${__("Balance")}</th><th></th></tr></thead>
			<tbody>${body}</tbody>
			<tfoot><tr><td colspan="3">${__("Total")}</td><td class="num">${fsx.bal(net)}</td><td></td></tr></tfoot>
		</table></div>`;
	},

	parties_view: function (d, base) {
		var rows = d.parties || [];
		if (!rows.length) return fsx.empty(__("Nothing pending — all balances are settled."));
		var due = 0, adv = 0, overdue = 0, n_due = 0;
		rows.forEach(function (p) {
			if (p.balance > 0) { due += p.balance; n_due++; } else adv += -p.balance;
			overdue += p.overdue;
		});
		var payable = d.account_type === "Payable";

		var body = rows.map(function (p, i) {
			var href = fsx.url(base, { account: d.account, party_type: p.party_type, party: p.party });
			var od = p.overdue > 0 ? `<span class="fsx-pill p-red">₹ ${fsx.amt(p.overdue)}</span>` : `<span class="muted">—</span>`;
			return `<tr class="click" data-href="${href}" data-search="${fsx.esc((p.party_name + " " + p.party).toLowerCase())}">
				<td class="muted">${i + 1}</td>
				<td><a data-fsx href="${href}" class="name">${fsx.esc(p.party_name)}</a>
					${p.party_name !== p.party ? `<div class="muted small">${fsx.esc(p.party)}</div>` : ""}</td>
				<td class="num">${p.unpaid_count ? `<span class="fsx-pill p-blue">${p.unpaid_count}</span>` : '<span class="muted">—</span>'}</td>
				<td class="num">${od}</td>
				<td class="muted">${fsx.dmy(p.last_date)}</td>
				<td class="num dr">${p.period_debit ? fsx.amt(p.period_debit) : ""}</td>
				<td class="num cr">${p.period_credit ? fsx.amt(p.period_credit) : ""}</td>
				<td class="num strong">${fsx.bal(p.balance)}</td>
				<td class="go">›</td>
			</tr>`;
		}).join("");

		return fsx.cards([
			{ k: payable ? __("Total Payable") : __("Total Receivable"), v: "₹ " + fsx.amt(payable ? adv : due), s: (payable ? rows.length - n_due : n_due) + " " + (payable ? __("suppliers") : __("customers")), cls: payable ? "c1" : "c5" },
			{ k: __("Overdue"), v: "₹ " + fsx.amt(overdue), cls: "c1" },
			{ k: payable ? __("Advances Paid") : __("Advances Received"), v: "₹ " + fsx.amt(payable ? due : adv), cls: "c3" },
			{ k: __("Net Balance"), v: "₹ " + fsx.bal(due - adv), cls: "c2" },
		]) + `<div class="fsx-panel">
			<div class="fsx-toolbar"><input class="fsx-search" type="search" placeholder="🔍 ${__("Search party…")}"></div>
			<table class="fsx-t">
				<thead><tr><th>#</th><th>${payable ? __("Supplier") : __("Customer")}</th><th class="num">${__("Unpaid Inv.")}</th>
					<th class="num">${__("Overdue")}</th><th>${__("Last Txn")}</th>
					<th class="num">${__("Debit")}</th><th class="num">${__("Credit")}</th><th class="num">${__("Pending")}</th><th></th></tr></thead>
				<tbody>${body}</tbody>
				<tfoot><tr><td colspan="7">${__("Total")}</td><td class="num">${fsx.bal(due - adv)}</td><td></td></tr></tfoot>
			</table>
			<div class="fsx-note">${__("Debit / Credit = movement in the period · Pending = balance as on")} ${fsx.dmy(d.to_date)} · Dr = ${__("receivable")}, Cr = ${__("payable / advance")}</div>
		</div>`;
	},

	ledger_mode: function () {
		try { return localStorage.getItem("fsx_ledger_mode") === "all" ? "all" : "month"; } catch (e) { return "month"; }
	},

	mode_toggle: function (mode) {
		return `<div class="fsx-mode">
			<span class="lbl">${__("View")}</span>
			<button data-mode="month" class="${mode === "month" ? "on" : ""}">📅 ${__("Month-wise")}</button>
			<button data-mode="all" class="${mode === "all" ? "on" : ""}">📄 ${__("All Transactions")}</button>
		</div>`;
	},

	month_label: function (ym) {
		var names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
		return __(names[parseInt(ym.slice(5, 7), 10) - 1]) + " " + ym.slice(0, 4);
	},

	month_end: function (ym) {
		var y = parseInt(ym.slice(0, 4), 10), m = parseInt(ym.slice(5, 7), 10);
		return ym + "-" + String(new Date(y, m, 0).getDate()).padStart(2, "0");
	},

	months_view: function (d) {
		var entries = d.entries || [];
		var today = frappe.datetime.get_today();
		var start = d.from_date.slice(0, 7);
		var end = (d.to_date < today ? d.to_date : today).slice(0, 7);
		entries.forEach(function (e) { if (e.posting_date.slice(0, 7) > end) end = e.posting_date.slice(0, 7); });
		if (end < start) end = start;

		var months = [], y = parseInt(start.slice(0, 4), 10), m = parseInt(start.slice(5, 7), 10);
		while (true) {
			var key = y + "-" + String(m).padStart(2, "0");
			if (key > end) break;
			months.push({ key: key, dr: 0, cr: 0, n: 0 });
			if (++m > 12) { m = 1; y++; }
		}
		var idx = {};
		months.forEach(function (mo, i) { idx[mo.key] = i; });
		entries.forEach(function (e) {
			var mo = months[idx[e.posting_date.slice(0, 7)]];
			if (mo) { mo.dr += e.debit; mo.cr += e.credit; mo.n++; }
		});

		var bal = d.opening, dr_t = 0, cr_t = 0;
		var peak = Math.max.apply(null, months.map(function (mo) { return Math.max(mo.dr, mo.cr); }).concat([1]));
		var q = new URLSearchParams(window.location.search);
		var body = months.map(function (mo, i) {
			var open = bal;
			bal += mo.dr - mo.cr; dr_t += mo.dr; cr_t += mo.cr;
			q.set("month", mo.key);
			var href = fsx.base_path + "?" + q.toString();
			var bars = `<div class="mv"><div class="mv-dr" style="width:${(mo.dr / peak * 100).toFixed(1)}%"></div></div>
				<div class="mv"><div class="mv-cr" style="width:${(mo.cr / peak * 100).toFixed(1)}%"></div></div>`;
			return `<tr class="click ${i % 2 ? "alt" : ""} ${mo.n ? "" : "quiet"}" data-href="${href}">
				<td><a data-fsx href="${href}" class="name">${fsx.month_label(mo.key)}</a></td>
				<td class="num">${mo.n ? `<span class="fsx-pill p-blue">${mo.n}</span>` : '<span class="muted">—</span>'}</td>
				<td class="num muted">${fsx.bal(open)}</td>
				<td class="num dr">${mo.dr ? fsx.amt(mo.dr) : ""}</td>
				<td class="num cr">${mo.cr ? fsx.amt(mo.cr) : ""}</td>
				<td class="bars">${bars}</td>
				<td class="num strong">${fsx.bal(bal)}</td>
				<td class="go">›</td>
			</tr>`;
		}).join("");

		return fsx.cards([
			{ k: __("Opening Balance"), v: "₹ " + fsx.bal(d.opening), cls: "c1" },
			{ k: __("Total Debit"), v: "₹ " + fsx.amt(dr_t), cls: "c2" },
			{ k: __("Total Credit"), v: "₹ " + fsx.amt(cr_t), cls: "c3" },
			{ k: __("Closing Balance"), v: "₹ " + fsx.bal(bal), cls: bal > 0 ? "c5" : "c4" },
		]) + `<div class="fsx-panel"><table class="fsx-t months">
			<thead><tr><th>${__("Month")}</th><th class="num">${__("Entries")}</th><th class="num">${__("Opening")}</th>
				<th class="num">${__("Debit")}</th><th class="num">${__("Credit")}</th><th>${__("Movement")}</th>
				<th class="num">${__("Closing")}</th><th></th></tr></thead>
			<tbody>${body}</tbody>
			<tfoot><tr><td colspan="3">${__("Total")}</td><td class="num">${fsx.amt(dr_t)}</td><td class="num">${fsx.amt(cr_t)}</td>
				<td></td><td class="num">${fsx.bal(bal)}</td><td></td></tr></tfoot>
		</table>
		<div class="fsx-note">${__("Click a month to see its transactions")} · <span class="lg dr-l"></span> ${__("Debit")} &nbsp; <span class="lg cr-l"></span> ${__("Credit")}</div></div>`;
	},

	ledger_view: function (d) {
		var month = fsx.args().month;
		var mode = month ? "all" : fsx.ledger_mode();
		var toggle = month ? "" : fsx.mode_toggle(mode);
		if (mode === "month") return toggle + fsx.months_view(d);

		var entries = d.entries || [], opening = d.opening;
		if (month) {
			entries.forEach(function (e) { if (e.posting_date.slice(0, 7) < month) opening += e.debit - e.credit; });
			entries = entries.filter(function (e) { return e.posting_date.slice(0, 7) === month; });
		}
		var bal = opening, dr_t = 0, cr_t = 0;
		var is_customer = d.party_type === "Customer";
		var rows = entries.map(function (e, i) {
			bal += e.debit - e.credit; dr_t += e.debit; cr_t += e.credit;
			var label = e.voucher_type, cls = fsx.vclass(e.voucher_type);
			if (e.voucher_type === "Sales Invoice" && e.credit > 0 && !e.debit) { label = __("Credit Note"); cls = "v-cn"; }
			else if (is_customer && e.credit > 0) {
				var tds = String(e.against || "").toUpperCase().indexOf("TDS") !== -1;
				label = tds ? "TDS" : __("Payment Entry"); cls = tds ? "v-tds" : "v-pe";
			}
			var vurl = fsx.voucher_url(e.voucher_type, e.voucher_no);
			return `<tr class="${i % 2 ? "alt" : ""}">
				<td class="muted nowrap">${fsx.dmy(e.posting_date)}</td>
				<td><a href="${vurl}" ${vurl.indexOf("/hub/") === 0 ? "" : 'target="_blank"'} class="name">${fsx.esc(e.voucher_no)}</a><span class="fsx-vt ${cls}">${fsx.esc(label)}</span></td>
				<td>${fsx.esc(fsx.clean(e.against, d.abbr)) || "—"}</td>
				<td class="num dr">${e.debit ? fsx.amt(e.debit) : ""}</td>
				<td class="num cr">${e.credit ? fsx.amt(e.credit) : ""}</td>
				<td class="num strong">${fsx.bal(bal)}</td>
			</tr>`;
		}).join("");

		var open_row = d.fs === "pl" && !month ? "" : `<tr class="open"><td class="nowrap">${fsx.dmy(month ? month + "-01" : d.from_date)}</td><td></td><td>${month ? __("Balance brought forward") : __("Opening Balance")}</td>
			<td class="num">${opening > 0 ? fsx.amt(opening) : ""}</td><td class="num">${opening < 0 ? fsx.amt(-opening) : ""}</td>
			<td class="num">${fsx.bal(opening)}</td></tr>`;
		var close_date = month ? fsx.month_end(month) : d.to_date;

		return toggle + fsx.cards([
			{ k: __("Opening Balance"), v: "₹ " + fsx.bal(opening), cls: "c1" },
			{ k: __("Total Debit"), v: "₹ " + fsx.amt(dr_t), cls: "c2" },
			{ k: __("Total Credit"), v: "₹ " + fsx.amt(cr_t), cls: "c3" },
			{ k: __("Closing Balance"), v: "₹ " + fsx.bal(bal), cls: bal > 0 ? "c5" : "c4" },
		]) + `<div class="fsx-panel"><table class="fsx-t ledger">
			<thead><tr><th>${__("Date")}</th><th>${__("Reference No")}</th><th>${__("Description")}</th>
				<th class="num">${__("Debit")}</th><th class="num">${__("Credit")}</th><th class="num">${__("Balance")}</th></tr></thead>
			<tbody>${open_row}${rows || `<tr><td colspan="6" class="muted center">${__("No transactions in this period.")}</td></tr>`}</tbody>
			<tfoot>
				<tr class="tot"><td colspan="3">${__("Transaction Total")}</td><td class="num">${fsx.amt(dr_t)}</td><td class="num">${fsx.amt(cr_t)}</td><td></td></tr>
				<tr><td colspan="3">${__("Closing Balance as on")} ${fsx.dmy(close_date)}</td>
					<td class="num">${bal > 0 ? fsx.amt(bal) : ""}</td><td class="num">${bal < 0 ? fsx.amt(-bal) : ""}</td><td class="num">${fsx.bal(bal)}</td></tr>
			</tfoot>
		</table>
		<div class="fsx-note">Dr = ${__("receivable from party")}, Cr = ${__("payable to party")}</div></div>`;
	},

	empty: function (msg) {
		return `<div class="fsx-panel"><div class="fsx-empty">✨ ${msg}</div></div>`;
	},

	// ── print ───────────────────────────────────────────────────────────────

	print: function () {
		if (!fsx.data) return;
		var origin = window.location.origin;
		var inner = fsx.$body.clone();
		inner.find(".fsx-crumbs, .fsx-toolbar, .fsx-mode, .go").remove();
		inner.find("tr").show();
		inner.find("a").each(function () {
			var h = $(this).attr("href") || "";
			if (h.charAt(0) === "/") $(this).attr("href", origin + h).attr("target", "_blank");
		});
		var html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${fsx.esc(fsx.data.company)} — ${fsx.esc(fsx.data.title)}</title>
			<style>${fsx.css()} body{background:#f1f5f9;padding:24px;margin:0;font-family:'Segoe UI',Arial,sans-serif;}
			.fsx{max-width:1100px;margin:0 auto;} .pbtn{text-align:center;margin:16px;} .pbtn button{background:#2563eb;color:#fff;border:none;border-radius:7px;padding:9px 28px;font-size:13px;font-weight:600;cursor:pointer;}
			@media print{body{background:#fff;padding:0}.pbtn{display:none}}</style></head>
			<body><div class="fsx">${inner.html()}</div>
			<div class="fsx-note" style="text-align:right;max-width:1100px;margin:8px auto;">${__("Printed on")} ${fsx.dmy(frappe.datetime.get_today())}</div>
			<div class="pbtn"><button onclick="window.print()">🖨️&nbsp; ${__("Print / Save as PDF")}</button></div></body></html>`;
		var url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8;" }));
		window.open(url, "_blank");
		setTimeout(function () { URL.revokeObjectURL(url); }, 15000);
	},

	// ── helpers ─────────────────────────────────────────────────────────────

	esc: function (s) {
		return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	},
	slug: function (s) { return String(s || "").toLowerCase(); },
	amt: function (v) {
		return Math.abs(flt(v)).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	},
	bal: function (v) {
		v = flt(v, 2);
		if (!v) return "0.00";
		return fsx.amt(v) + (v > 0 ? ' <span class="drcr dr-t">Dr</span>' : ' <span class="drcr cr-t">Cr</span>');
	},
	// For credit-natured figures (credit - debit): positive = Cr (owed to supplier), negative = Dr (advance)
	cr: function (v) {
		return fsx.bal(-flt(v));
	},
	dmy: function (d) {
		if (!d) return "";
		var p = String(d).slice(0, 10).split("-");
		return p.length === 3 ? p[2] + "-" + p[1] + "-" + p[0] : d;
	},
	clean: function (s, abbr) {
		if (!s) return "";
		var suf = abbr ? " - " + abbr : null;
		return String(s).split(",").map(function (p) {
			p = p.trim();
			return suf && p.endsWith(suf) ? p.slice(0, -suf.length) : p;
		}).filter(Boolean).join(", ");
	},
	vclass: function (vt) {
		return { "Sales Invoice": "v-si", "Payment Entry": "v-pe", "Journal Entry": "v-je", "Purchase Invoice": "v-pi" }[vt] || "v-ot";
	},

	css: function () {
		return `
		.fsx { --fsx-ink:#0f172a; --fsx-sub:#64748b; color:var(--fsx-ink); font-size:15px; padding-bottom:30px; }
		.fsx * { -webkit-print-color-adjust:exact; print-color-adjust:exact; box-sizing:border-box; }
		.fsx a { text-decoration:none; }
		.fsx-loading, .fsx-empty { padding:48px; text-align:center; color:#64748b; font-size:16px; }


		.fsx-crumbs { display:flex; flex-wrap:wrap; align-items:center; gap:6px; background:#fff; border:1px solid #e2e8f0;
		              border-radius:8px; padding:11px 16px; margin-bottom:12px; font-size:14px; }
		.fsx-crumbs a { color:#2563eb; font-weight:600; padding:2px 6px; border-radius:5px; }
		.fsx-crumbs a:hover { background:#eff6ff; }
		.fsx-crumbs .sep { color:#94a3b8; }
		.fsx-crumbs .cur { color:#0f172a; font-weight:700; background:#eff6ff; padding:2px 8px; border-radius:5px; }

		.fsx-hero { display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap;
		            background:linear-gradient(120deg,#e0f2fe 0%,#eff6ff 100%); border:1px solid #bfdbfe; border-bottom:3px solid #3b82f6;
		            border-radius:10px; padding:18px 24px; margin-bottom:14px; }
		.fsx-hero .kind { font-size:12.5px; color:#3b82f6; text-transform:uppercase; letter-spacing:1.2px; font-weight:700; }
		.fsx-hero .title { font-size:27px; font-weight:800; color:#1e3a8a; margin-top:2px; }
		.fsx-hero .sub { font-size:14px; color:#475569; margin-top:2px; }
		.fsx-hero .right { text-align:right; }
		.fsx-hero .co { font-size:16px; font-weight:700; color:#1e3a8a; text-transform:uppercase; letter-spacing:.4px; }
		.fsx-hero .period { font-size:14px; color:#475569; margin-top:3px; }

		.fsx-cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:12px; margin-bottom:14px; }
		.fsx-card { border-radius:9px; padding:12px 16px; border:1px solid; }
		.fsx-card .k { font-size:12.5px; text-transform:uppercase; letter-spacing:.8px; opacity:.85; font-weight:600; }
		.fsx-card .v { font-size:22px; font-weight:800; margin-top:4px; }
		.fsx-card .s { font-size:13.5px; margin-top:2px; opacity:.85; }
		.fsx-card.c1 { background:#fff7ed; border-color:#fed7aa; color:#c2410c; }
		.fsx-card.c2 { background:#eff6ff; border-color:#bfdbfe; color:#1d4ed8; }
		.fsx-card.c3 { background:#f0fdf4; border-color:#bbf7d0; color:#15803d; }
		.fsx-card.c4 { background:#f5f3ff; border-color:#ddd6fe; color:#6d28d9; }
		.fsx-card.c5 { background:#fff1f2; border-color:#fecdd3; color:#be123c; }

		.fsx-panel { background:#fff; border:1px solid #e2e8f0; border-radius:10px; overflow:auto; box-shadow:0 2px 10px rgba(15,23,42,.04); }
		.fsx-toolbar { padding:10px 14px; border-bottom:1px solid #eef2f7; }
		.fsx-search { width:100%; max-width:340px; border:1px solid #cbd5e1; border-radius:7px; padding:9px 14px; font-size:15px; background:#f8fafc; }
		.fsx-search:focus { outline:none; border-color:#3b82f6; background:#fff; box-shadow:0 0 0 3px rgba(59,130,246,.15); }

		table.fsx-t { width:100%; border-collapse:collapse; min-width:640px; }
		.fsx-t thead th { background:#dbeafe; color:#1e3a8a; font-size:13px; font-weight:700; text-transform:uppercase;
		                  letter-spacing:.5px; padding:13px 16px; border-bottom:2px solid #93c5fd; text-align:left; white-space:nowrap; }
		.fsx-t td { padding:12px 16px; border-bottom:1px solid #eef2f7; vertical-align:middle; color:#334155; font-size:15px; }
		.fsx-t tr.alt td { background:#f8fafc; }
		.fsx-t tr.click { cursor:pointer; transition:background .12s; }
		.fsx-t tr.click:hover td { background:#eff6ff; }
		.fsx-t tfoot td { background:#dbeafe; color:#1e3a8a; font-weight:800; font-size:16px; padding:14px 16px; }
		.fsx-t tfoot tr.tot td { background:#eff6ff; font-weight:700; border-top:2px solid #93c5fd; }
		.fsx-t tfoot td:first-child { text-align:right; }
		.fsx-t tr.open td { background:#fffbeb; color:#92400e; font-weight:600; border-bottom:1.5px solid #fde68a; }
		.fsx-t .num { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
		.fsx-t .strong { font-weight:700; color:#0f172a; }
		.fsx-t .name { color:#1d4ed8; font-weight:600; }
		.fsx-t .name:hover { text-decoration:underline; }
		.fsx-t .dr { color:#1d4ed8; }
		.fsx-t .cr { color:#15803d; }
		.fsx-t .go { color:#93c5fd; font-size:22px; width:30px; text-align:center; }
		.fsx-t tr.click:hover .go { color:#2563eb; }
		.fsx .muted { color:#94a3b8; }
		.fsx .small { font-size:12.5px; }
		.fsx .nowrap { white-space:nowrap; }
		.fsx .center { text-align:center; padding:24px; }

		.fsx .dot { display:inline-block; width:9px; height:9px; border-radius:50%; margin-right:9px; vertical-align:middle; }
		.fsx .rt-asset { background:#22c55e; } .fsx .rt-liability { background:#f97316; } .fsx .rt-equity { background:#3b82f6; }
		.fsx .rt-income { background:#14b8a6; } .fsx .rt-expense { background:#f43f5e; }
		.fsx .bar-cell { min-width:170px; white-space:nowrap; }
		.fsx .bar { display:inline-block; width:120px; height:8px; background:#f1f5f9; border-radius:5px; overflow:hidden; vertical-align:middle; }
		.fsx .bar .fill { height:100%; border-radius:5px; opacity:.85; }
		.fsx .pct { font-size:13px; color:#64748b; margin-left:8px; }

		.fsx-tag, .fsx-pill { display:inline-block; font-size:12.5px; font-weight:700; padding:3px 11px; border-radius:10px; }
		.t-party { background:#fdf2f8; color:#be185d; } .t-group { background:#eff6ff; color:#1d4ed8; } .t-ledger { background:#f1f5f9; color:#475569; }
		.p-red { background:#fff1f2; color:#be123c; } .p-blue { background:#eff6ff; color:#1d4ed8; }

		.fsx-vt { display:block; width:max-content; margin-top:3px; font-size:11.5px; font-weight:600; padding:1px 8px; border-radius:9px; }
		.v-si { background:#eff6ff; color:#1d4ed8; } .v-pe { background:#f0fdf4; color:#15803d; } .v-je { background:#f5f3ff; color:#6d28d9; }
		.v-pi { background:#fff7ed; color:#c2410c; } .v-cn { background:#fef3c7; color:#92400e; } .v-tds { background:#f5f3ff; color:#7c3aed; }
		.v-ot { background:#f1f5f9; color:#475569; }

		.drcr { font-size:12px; font-weight:700; padding:1px 5px; border-radius:4px; margin-left:3px; }
		.dr-t { background:#fff1f2; color:#be123c; } .cr-t { background:#f0fdf4; color:#15803d; }

		.fsx-note { padding:10px 14px; font-size:13px; color:#94a3b8; }

		.fsx-mode { display:flex; align-items:center; gap:6px; margin:0 0 14px; }
		.fsx-mode .lbl { font-size:12px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:.8px; margin-right:4px; }
		.fsx-mode button { border:1px solid #cbd5e1; background:#fff; color:#334155; border-radius:20px; padding:8px 18px;
		                   font-size:14px; font-weight:600; cursor:pointer; }
		.fsx-mode button:hover { background:#f1f5f9; }
		.fsx-mode button.on { background:#2563eb; border-color:#2563eb; color:#fff; box-shadow:0 2px 8px rgba(37,99,235,.25); }
		.fsx-t.months td:first-child { white-space:nowrap; }
		.fsx-t.months tr.quiet td { color:#94a3b8; }
		.fsx-t.months tr.quiet .name { color:#64748b; font-weight:500; }
		.fsx-t .bars { width:130px; }
		.fsx .mv { height:7px; background:#f1f5f9; border-radius:4px; overflow:hidden; margin:2px 0; }
		.fsx .mv-dr { height:100%; background:#60a5fa; border-radius:4px; }
		.fsx .mv-cr { height:100%; background:#4ade80; border-radius:4px; }
		.fsx .lg { display:inline-block; width:12px; height:7px; border-radius:3px; vertical-align:middle; }
		.fsx .dr-l { background:#60a5fa; } .fsx .cr-l { background:#4ade80; }
		.fsx .mv-pur { height:100%; background:#fb923c; border-radius:4px; } .fsx .pur-l { background:#fb923c; }
		.fsx-t .pur { color:#c2410c; font-weight:600; }
		.fsx .mv-sal { height:100%; background:#60a5fa; border-radius:4px; } .fsx .sal-l { background:#60a5fa; }
		.fsx-t .sal { color:#1d4ed8; font-weight:600; }
		.fsx-t .ret { color:#7c3aed; }
		.p-pink { background:#fdf2f8; color:#be185d; }

		table.fsx-tb { width:100%; border-collapse:collapse; table-layout:fixed; min-width:760px; }
		.fsx-tb col.ca { width:170px; }
		.fsx-tb thead th { background:#dbeafe; color:#1e3a8a; font-size:13px; font-weight:700; text-transform:uppercase;
		                   letter-spacing:.5px; padding:13px 16px; border-bottom:2px solid #93c5fd; text-align:left; }
		.fsx-tb td { padding:10px 16px; border-bottom:1px solid #eef2f7; font-size:15px; color:#334155; vertical-align:middle; }
		.fsx-tb tr.alt td { background:#f8fafc; }
		.fsx-tb .a { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
		.fsx-tb .split, .fsx-tb td:nth-child(3) { border-left:2px solid #bfdbfe; }
		.fsx-tb td a { color:inherit; text-decoration:none; border-bottom:1px dashed transparent; }
		.fsx-tb td a:hover { color:#2563eb; border-bottom-color:#93c5fd; }
		.fsx-tb .k-root { font-weight:800; color:#1e3a8a; background:#f0f9ff !important; font-size:15.5px; }
		.fsx-tb .k-grp  { font-weight:700; color:#1e40af; }
		.fsx-tb .k-leaf { color:#334155; }
		.fsx-tb .k-profit { font-weight:800; color:#92400e; background:#fffbeb !important; border-top:2px solid #fde68a; }
		.fsx-tb .k-loss   { font-weight:800; color:#be123c; background:#fff1f2 !important; border-top:2px solid #fecdd3; }
		.fsx-tb .tb-ic { font-size:13px; margin-left:4px; }
		.fsx-tb tfoot td { background:#dbeafe; color:#1e3a8a; font-weight:800; font-size:16px; padding:14px 16px;
		                   border-top:2px solid #93c5fd; text-transform:uppercase; letter-spacing:.4px; }

		.fsx .tb-mobile { display:none; }
		.fsx-tb.one { min-width:0; table-layout:auto; }
		.fsx-tb.one td:nth-child(3) { border-left:none; }
		.fsx-tb.one + .fsx-tb.one { margin-top:14px; border-top:3px solid #bfdbfe; }

		@media (max-width:760px) {
			.fsx { font-size:14px; }
			.fsx-hero { padding:14px 16px; }
			.fsx-hero .right { text-align:left; }
			.fsx-hero .title { font-size:21px; }
			.fsx-hero .co { font-size:14px; }
			.fsx-cards { grid-template-columns:1fr 1fr; gap:10px; }
			.fsx-card { padding:10px 12px; }
			.fsx-card .v { font-size:17px; }
			.fsx-card .k { font-size:11px; letter-spacing:.4px; }
			.fsx-crumbs { flex-wrap:nowrap; overflow-x:auto; white-space:nowrap; scrollbar-width:none; }
			.fsx-mode { flex-wrap:wrap; }
			.fsx-mode button { padding:7px 13px; font-size:13px; }
			.fsx .tb-desk { display:none; }
			.fsx .tb-mobile { display:block; }
			.fsx-tb td, .fsx-tb thead th { padding:9px 12px; font-size:14px; }
			.fsx-tb col.ca { width:130px; }
			/* wide tables scroll sideways with the first column pinned */
			table.fsx-t { font-size:13.5px; }
			.fsx-t td, .fsx-t thead th, .fsx-t tfoot td { padding:10px 12px; }
			.fsx-t td:first-child, .fsx-t th:first-child { position:sticky; left:0; z-index:1; background:#fff; box-shadow:1px 0 0 #eef2f7; }
			.fsx-t thead th:first-child { background:#dbeafe; }
			.fsx-t tr.alt td:first-child { background:#f8fafc; }
			.fsx-t tfoot td:first-child { background:#dbeafe; }
			.fsx-toolbar .fsx-search { max-width:none; }
		}`;
	},

	shell_css: function () {
		return `
		#page-fs-explorer .page-head, [data-page-route="fs-explorer"] .page-head { display:none; }
		#page-fs-explorer .page-body, [data-page-route="fs-explorer"] .page-body { max-width:100% !important; width:100%; padding:0 12px; box-sizing:border-box; }
		.fsx-shell, .fsx-shell * { box-sizing:border-box; }
		#page-fs-explorer .layout-main-section, [data-page-route="fs-explorer"] .layout-main-section { background:transparent; border:none; box-shadow:none; }

		.fsx-shell { display:grid; grid-template-columns:270px minmax(0,1fr); gap:18px; padding:14px 0 30px; align-items:start; }

		.fsx-side { position:sticky; top:62px; background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px 14px;
		            box-shadow:0 2px 10px rgba(15,23,42,.04); }
		.fsx-brand { display:flex; align-items:center; gap:10px; padding:4px 4px 14px; margin-bottom:12px; border-bottom:1px solid #eef2f7; }
		.fsx-brand .logo { font-size:24px; background:linear-gradient(135deg,#dbeafe,#e0f2fe); border-radius:10px; width:42px; height:42px;
		                   display:flex; align-items:center; justify-content:center; }
		.fsx-brand .b1 { font-size:17px; font-weight:800; color:#1e3a8a; }
		.fsx-brand .b2 { font-size:13px; color:#64748b; }
		.fsx-lbl { display:block; font-size:12px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:.8px; margin:10px 4px 5px; }
		.fsx-sel { width:100%; border:1px solid #cbd5e1; border-radius:8px; padding:9px 12px; font-size:15px; background:#f8fafc; color:#0f172a; }
		.fsx-sel:focus { outline:none; border-color:#3b82f6; box-shadow:0 0 0 3px rgba(59,130,246,.15); background:#fff; }
		.fsx-navlbl { margin-top:18px; }
		.fsx-nav { display:flex; flex-direction:column; gap:3px; }
		.fsx-navitem { display:flex; align-items:center; gap:10px; padding:11px 14px; border-radius:8px; color:#334155 !important;
		               font-weight:600; font-size:15px; text-decoration:none !important; transition:background .12s; }
		.fsx-navitem:hover { background:#f1f5f9; }
		.fsx-navitem.on { background:#2563eb; color:#fff !important; box-shadow:0 2px 8px rgba(37,99,235,.25); }
		.fsx-navitem .ic { font-size:18px; width:20px; text-align:center; }

		.fsx-top { display:flex; align-items:center; gap:12px; margin-bottom:14px; }
		.fsx-searchbox { position:relative; flex:1; }
		.fsx-q { width:100%; border:1px solid #cbd5e1; border-radius:10px; padding:12px 18px; font-size:16px; background:#fff;
		         box-shadow:0 2px 10px rgba(15,23,42,.04); color:#0f172a; }
		.fsx-q:focus { outline:none; border-color:#3b82f6; box-shadow:0 0 0 4px rgba(59,130,246,.15); }
		.fsx-results { display:none; position:absolute; top:calc(100% + 6px); left:0; right:0; background:#fff; border:1px solid #e2e8f0;
		               border-radius:10px; box-shadow:0 12px 32px rgba(15,23,42,.14); z-index:50; max-height:420px; overflow:auto; padding:6px; }
		.fsx-results.open { display:block; }
		.fsx-res-grp { font-size:12px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:.8px; padding:8px 10px 4px; }
		.fsx-results a { display:flex; align-items:center; gap:10px; padding:10px 12px; border-radius:7px; font-size:15px; color:#0f172a !important; text-decoration:none !important; }
		.fsx-results a:hover { background:#eff6ff; }
		.fsx-results .ic { width:20px; text-align:center; }
		.fsx-results .t { font-weight:600; }
		.fsx-results .s { margin-left:auto; font-size:13px; color:#94a3b8; }
		.fsx-res-empty { padding:14px; color:#94a3b8; text-align:center; }
		.fsx-print { border:none; background:#2563eb; color:#fff; border-radius:10px; padding:12px 20px; font-size:15px; font-weight:600;
		             white-space:nowrap; box-shadow:0 2px 8px rgba(37,99,235,.25); }
		.fsx-print:hover { background:#1d4ed8; }

		@media (max-width:1024px) {
			/* minmax(0,1fr): let the column shrink to the screen so wide tables scroll inside their panel */
			.fsx-shell { grid-template-columns:minmax(0,1fr); gap:14px; }
			.fsx-side { position:static; display:grid; grid-template-columns:auto minmax(0,1fr) minmax(0,1fr); gap:6px 14px; align-items:end; padding:12px 14px; }
			.fsx-brand { grid-row:span 2; border-bottom:none; margin:0; padding:0; align-self:center; }
			.fsx-lbl { margin:0 4px 2px; }
			.fsx-navlbl { display:none; }
			.fsx-nav { grid-column:1 / -1; flex-direction:row; flex-wrap:nowrap; overflow-x:auto; gap:6px; padding:6px 0 2px; scrollbar-width:none; }
			.fsx-navitem { flex:none; padding:9px 13px; font-size:14px; border:1px solid #e2e8f0; border-radius:999px; }
			.fsx-navitem.on { border-color:#2563eb; }
		}
		@media (max-width:760px) {
			.fsx-side { grid-template-columns:minmax(0,1fr) minmax(0,1fr); }
			.fsx-brand { display:none; }
			.fsx-top { gap:8px; }
			.fsx-q { padding:10px 14px; font-size:15px; }
			.fsx-print { padding:10px 14px; font-size:14px; }
		}`;
	},
};
