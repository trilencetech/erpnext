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
			if (s === "Submitted" || s === "Reconciled") return "st-green";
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

	// POST to a Hub API method; resolves with the result or rejects with ERPNext's own message
	Hub.post = function (method, args) {
		// a full dotted path calls that ERPNext function directly (e.g. the quick credit/debit note functions)
		var path = method.indexOf(".") === -1 ? "erpnext.hub_portal.api." + method : method;
		return fetch("/api/method/" + path, {
			method: "POST", credentials: "same-origin",
			headers: { "Content-Type": "application/json", "Accept": "application/json", "X-Frappe-CSRF-Token": frappe.csrf_token },
			body: JSON.stringify(args || {}),
		}).then(function (res) {
			return res.json().then(function (j) {
				if (res.ok) return j.message;
				var msg = "";
				try { msg = JSON.parse(j._server_messages || "[]").map(function (m) { return JSON.parse(m).message; }).join(" · "); } catch (e) {}
				msg = msg || (j.exception || "").split(":").slice(1).join(":").trim() || ("Request failed (" + res.status + ")");
				throw new Error(msg.replace(/<[^>]+>/g, ""));
			});
		});
	};

	// In-page confirmation (the browser's own confirm() can be silently blocked once a user ticks
	// "prevent this page from creating additional dialogs", which made buttons look dead)
	Hub.confirm = function (opts) {
		opts = typeof opts === "string" ? { message: opts } : (opts || {});
		return new Promise(function (resolve) {
			var wrap = document.createElement("div");
			wrap.className = "hub-modal";
			wrap.innerHTML = '<div class="hub-modal-box" role="dialog" aria-modal="true">'
				+ '<div class="hub-modal-t"></div><div class="hub-modal-m"></div>'
				+ '<div class="hub-modal-a"><button type="button" class="hub-btn" data-v="0"></button>'
				+ '<button type="button" class="hub-btn primary" data-v="1"></button></div></div>';
			wrap.querySelector(".hub-modal-t").textContent = opts.title || "Please confirm";
			wrap.querySelector(".hub-modal-m").textContent = opts.message || "";
			wrap.querySelector('[data-v="0"]').textContent = opts.cancel || "Cancel";
			wrap.querySelector('[data-v="1"]').textContent = opts.ok || "OK";
			function done(v) {
				document.removeEventListener("keydown", onKey);
				wrap.remove();
				resolve(v);
			}
			function onKey(e) { if (e.key === "Escape") done(false); }
			wrap.addEventListener("click", function (e) {
				if (e.target === wrap) return done(false);
				var b = e.target.closest("[data-v]");
				if (b) done(b.getAttribute("data-v") === "1");
			});
			document.addEventListener("keydown", onKey);
			document.body.appendChild(wrap);
			wrap.querySelector('[data-v="1"]').focus();
		});
	};

	window.Hub = Hub;

	// ── <hub-combo>: searchable picker used for customers, suppliers, items and accounts ──
	// options: [{ value, label, sub }]. v-model gives the chosen value; "change" fires when one is picked.
	// The list is position:fixed so tables with sideways scrolling never clip it.
	if (window.Vue) {
		Vue.component("hub-combo", {
			props: { value: { default: "" }, options: { type: Array, default: function () { return []; } },
				placeholder: { type: String, default: "" }, readonly: Boolean, limit: { type: Number, default: 80 },
				// optional: function (text) → Promise of options, for lists too long to send to the browser (e.g. HSN codes)
				search: Function },
			data: function () { return { open: false, typed: null, hi: 0, pos: {}, remote: null, rseq: 0 }; },
			computed: {
				pool: function () { return this.search && this.remote ? this.remote : this.options; },
				byValue: function () { var m = {}; this.options.concat(this.remote || []).forEach(function (o) { m[o.value] = o; }); return m; },
				text: function () { return this.typed !== null ? this.typed : (this.value || ""); },
				matches: function () {
					var q = (this.typed || "").trim().toLowerCase(), out = [];
					if (this.search && this.remote) return this.remote.slice(0, this.limit);  // already matched on the server
					for (var i = 0; i < this.pool.length && out.length < this.limit; i++) {
						var o = this.pool[i];
						if (!q || String(o.value).toLowerCase().indexOf(q) > -1 || String(o.label || "").toLowerCase().indexOf(q) > -1
							|| String(o.sub || "").toLowerCase().indexOf(q) > -1) out.push(o);
					}
					return out;
				},
				label: function () { var o = this.byValue[this.value]; return o && o.label && o.label !== o.value ? o.label : ""; },
			},
			methods: {
				place: function () {
					var r = this.$refs.inp.getBoundingClientRect(), below = window.innerHeight - r.bottom;
					var up = below < 260 && r.top > below;
					this.pos = { left: r.left + "px", width: Math.max(r.width, 260) + "px",
						top: up ? "auto" : (r.bottom + 4) + "px", bottom: up ? (window.innerHeight - r.top + 4) + "px" : "auto" };
				},
				show: function () {
					if (this.readonly) return;
					this.place(); this.open = true; this.hi = 0;
					window.addEventListener("scroll", this.onScroll, true);
					window.addEventListener("resize", this.place);
				},
				hide: function () {
					this.open = false; this.typed = null;
					window.removeEventListener("scroll", this.onScroll, true);
					window.removeEventListener("resize", this.place);
				},
				onScroll: function (e) { if (!this.$refs.list || !this.$refs.list.contains(e.target)) this.place(); },
				onInput: function (e) { this.typed = e.target.value; this.hi = 0; if (!this.open) this.show(); if (this.search) this.fetchSoon(); },
				onFocus: function (e) { this.show(); e.target.select(); if (this.search) this.fetch(); },
				fetch: function () {
					var vm = this, my = ++vm.rseq;
					Promise.resolve(vm.search((vm.typed || "").trim())).then(function (list) {
						if (my === vm.rseq) { vm.remote = list || []; vm.hi = 0; }
					}, function () {});
				},
				fetchSoon: Hub.debounce(function () { this.fetch(); }, 250),
				pick: function (o) {
					var v = o ? o.value : "";
					this.hide();
					if (v !== this.value) { this.$emit("input", v); this.$emit("change", v); }
				},
				onBlur: function () {
					var vm = this;
					setTimeout(function () {
						if (!vm.open) return;
						var t = (vm.typed || "").trim();
						if (vm.typed === null) return vm.hide();
						if (!t) return vm.pick(null);                         // cleared
						var exact = vm.pool.filter(function (o) { return String(o.value).toLowerCase() === t.toLowerCase()
							|| String(o.label || "").toLowerCase() === t.toLowerCase(); });
						if (exact.length === 1) return vm.pick(exact[0]);
						vm.hide();                                            // not a valid choice: keep the old value
					}, 150);
				},
				onKey: function (e) {
					if (e.key === "ArrowDown") { e.preventDefault(); if (!this.open) this.show(); this.hi = Math.min(this.hi + 1, this.matches.length - 1); this.scrollHi(); }
					else if (e.key === "ArrowUp") { e.preventDefault(); this.hi = Math.max(this.hi - 1, 0); this.scrollHi(); }
					else if (e.key === "Enter") { e.preventDefault(); if (this.open && this.matches[this.hi]) this.pick(this.matches[this.hi]); }
					else if (e.key === "Escape") { this.hide(); }
				},
				scrollHi: function () {
					var vm = this;
					vm.$nextTick(function () { var el = vm.$refs.list && vm.$refs.list.children[vm.hi]; if (el) el.scrollIntoView({ block: "nearest" }); });
				},
			},
			beforeDestroy: function () { this.hide(); },
			template:
				'<div class="hub-combo" :class="{ open: open, ro: readonly }">'
				+ '<input ref="inp" :value="text" :placeholder="placeholder" :readonly="readonly" autocomplete="off" spellcheck="false"'
				+ ' @input="onInput" @focus="onFocus" @blur="onBlur" @keydown="onKey">'
				+ '<span class="hub-combo-car" v-if="!readonly"></span>'
				+ '<div v-if="open" ref="list" class="hub-combo-list" :style="pos" @mousedown.prevent>'
				+ '<div v-for="(o, i) in matches" :key="o.value" class="hub-combo-opt" :class="{ hi: i === hi, cur: o.value === value }"'
				+ ' @mouseenter="hi = i" @click="pick(o)"><b>{{ o.value }}</b>'
				+ '<span v-if="o.label && o.label !== o.value">{{ o.label }}</span><small v-if="o.sub">{{ o.sub }}</small></div>'
				+ '<div v-if="!matches.length" class="hub-combo-none">No match</div></div></div>',
		});
	}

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
		// Payments ▾ menu in the top bar
		document.querySelectorAll(".hub-dd").forEach(function (dd) {
			var b = dd.querySelector(".hub-dd-b");
			b.addEventListener("click", function (e) {
				e.stopPropagation();
				var open = !dd.classList.contains("open");
				document.querySelectorAll(".hub-dd.open").forEach(function (x) { x.classList.remove("open"); });
				dd.classList.toggle("open", open);
				b.setAttribute("aria-expanded", open ? "true" : "false");
			});
		});
		document.addEventListener("click", function () {
			document.querySelectorAll(".hub-dd.open").forEach(function (x) {
				x.classList.remove("open");
				x.querySelector(".hub-dd-b").setAttribute("aria-expanded", "false");
			});
		});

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
