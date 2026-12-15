// Business Hub — shared helpers for the /hub web portal
(function () {
	var BOOT = window.HUB_BOOT || {};
	var API = "erpnext.hub_portal.api.";

	function store(key, val) {
		try {
			if (val === undefined) return localStorage.getItem(key);
			localStorage.setItem(key, val);
		} catch (e) { return null; }
	}

	var Hub = {
		boot: BOOT,

		company: function () {
			var companies = BOOT.companies || [];
			var fromUrl = new URLSearchParams(location.search).get("company");
			// A company in the link becomes the remembered choice for the next pages
			if (fromUrl && companies.indexOf(fromUrl) !== -1) {
				if (store("hub_company") !== fromUrl) store("hub_company", fromUrl);
				return fromUrl;
			}
			var c = store("hub_company");
			return companies.indexOf(c) !== -1 ? c : BOOT.default_company;
		},

		call: function (method, args) {
			return new Promise(function (resolve, reject) {
				frappe.call({
					method: method.indexOf(".") === -1 ? API + method : method,
					args: args || {},
					callback: function (r) { resolve(r.message); },
					error: function (e) { reject(e); },
				});
			});
		},

		money: function (v, opts) {
			var n = parseFloat(v) || 0;
			var s = Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
			return (opts && opts.plain ? "" : "₹ ") + (n < 0 ? "−" : "") + s;
		},

		short: function (v) {
			var n = Math.abs(parseFloat(v) || 0), sign = v < 0 ? "−" : "";
			if (n >= 1e7) return sign + "₹ " + (n / 1e7).toFixed(2) + " Cr";
			if (n >= 1e5) return sign + "₹ " + (n / 1e5).toFixed(2) + " L";
			if (n >= 1e3) return sign + "₹ " + (n / 1e3).toFixed(1) + " K";
			return sign + "₹ " + n.toFixed(0);
		},

		date: function (d) {
			if (!d) return "";
			var p = String(d).slice(0, 10).split("-");
			return p.length === 3 ? p[2] + "-" + p[1] + "-" + p[0] : d;
		},

		month: function (ym, short) {
			var names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
			var n = names[parseInt(ym.slice(5, 7), 10) - 1];
			return (short ? n.slice(0, 3) : n) + (short ? "" : " " + ym.slice(0, 4));
		},

		today: function () {
			var d = new Date();
			return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
		},

		status: function (s, docstatus) {
			if (docstatus === 2 || s === "Cancelled") return "st-grey";
			if (docstatus === 0 || s === "Draft") return "st-grey";
			if (/Paid$|^Completed|^Closed/.test(s) && !/Partly|Unpaid/.test(s)) return "st-green";
			if (/Overdue/.test(s)) return "st-red";
			if (/Partly/.test(s)) return "st-blue";
			if (/Unpaid|To Bill|Submitted/.test(s)) return "st-amber";
			if (/Return|Credit Note|Debit Note/.test(s)) return "st-violet";
			return "st-blue";
		},

		url: {
			list: function (dt, extra) { return "/hub/list?" + new URLSearchParams(Object.assign({ dt: dt }, extra || {})).toString(); },
			doc: function (dt, name) { return "/hub/doc?dt=" + encodeURIComponent(dt) + "&name=" + encodeURIComponent(name); },
			reports: function (extra) { return "/hub/reports?" + new URLSearchParams(Object.assign({ company: Hub.company() }, extra || {})).toString(); },
		},

		debounce: function (fn, ms) {
			var t;
			return function () {
				var args = arguments, self = this;
				clearTimeout(t);
				t = setTimeout(function () { fn.apply(self, args); }, ms);
			};
		},
	};

	window.Hub = Hub;

	// ── top bar wiring ──
	document.addEventListener("DOMContentLoaded", function () {
		var sel = document.querySelector(".hub-company");
		if (sel) {
			sel.value = Hub.company();
			sel.addEventListener("change", function () {
				store("hub_company", sel.value);
				var q = new URLSearchParams(location.search);
				if (location.pathname.indexOf("/hub/reports") === 0) {
					location.href = "/hub/reports?company=" + encodeURIComponent(sel.value);
					return;
				}
				if (location.pathname.indexOf("/hub/doc") === 0) { location.href = "/hub"; return; }
				q.delete("company");
				location.search = q.toString();
			});
		}
		var burger = document.querySelector(".hub-burger"), top = document.querySelector(".hub-top");
		if (burger && top) {
			burger.addEventListener("click", function (e) {
				e.stopPropagation();
				var open = top.classList.toggle("nav-open");
				burger.setAttribute("aria-expanded", open ? "true" : "false");
				burger.textContent = open ? "✕" : "☰";
			});
		}
		var av = document.querySelector(".hub-avatar"), menu = document.querySelector(".hub-menu");
		if (av && menu) {
			av.addEventListener("click", function (e) { e.stopPropagation(); menu.classList.toggle("open"); });
			document.addEventListener("click", function () { menu.classList.remove("open"); });
		}
	});
})();
