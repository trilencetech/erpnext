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

		esc: function (v) {
			return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
				return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
			});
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
			if (opts.danger) wrap.querySelector('[data-v="1"]').classList.add("danger");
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
		// side menu: each group heading folds its pages open / shut (one group open at a time);
		// the group holding the open page starts open
		document.querySelectorAll(".hub-dd").forEach(function (dd) {
			var b = dd.querySelector(".hub-dd-b");
			b.addEventListener("click", function (e) {
				e.stopPropagation();
				var open = !dd.classList.contains("open");
				document.querySelectorAll(".hub-dd.open").forEach(function (x) {
					x.classList.remove("open");
					x.querySelector(".hub-dd-b").setAttribute("aria-expanded", "false");
				});
				dd.classList.toggle("open", open);
				b.setAttribute("aria-expanded", open ? "true" : "false");
			});
		});
		// sub-groups inside a group (Reports ▸ GST Reports) fold open / shut on their own
		document.querySelectorAll(".hub-sub-b").forEach(function (b) {
			b.addEventListener("click", function (e) {
				e.stopPropagation();
				var s = b.parentNode, open = !s.classList.contains("open");
				s.classList.toggle("open", open);
				b.setAttribute("aria-expanded", open ? "true" : "false");
			});
		});
		var cur = document.querySelector(".hub-dd.on");
		if (cur) { cur.classList.add("open"); cur.querySelector(".hub-dd-b").setAttribute("aria-expanded", "true"); }

		// tablet / phone: the side menu slides in from the left (☰); a tap on the shade, Esc,
		// Back or widening the screen closes it. Menu links keep it open while the next page loads.
		var root = document.documentElement;
		var burger = document.querySelector(".hub-burger"), scrim = document.querySelector(".hub-scrim");
		var phoneNav = window.matchMedia("(max-width: 1024px)");
		function setNav(open) {
			root.classList.toggle("hub-nav-open", open);
			if (burger) {
				burger.setAttribute("aria-expanded", open ? "true" : "false");
				burger.textContent = open ? "✕" : "☰";
			}
		}
		function closeNav() { if (root.classList.contains("hub-nav-open")) setNav(false); }
		if (burger) burger.addEventListener("click", function (e) {
			e.stopPropagation();
			setNav(!root.classList.contains("hub-nav-open"));
		});
		if (scrim) scrim.addEventListener("click", closeNav);
		var av = document.querySelector(".hub-avatar"), menu = document.querySelector(".hub-menu");
		if (av && menu) {
			av.addEventListener("click", function (e) { e.stopPropagation(); menu.classList.toggle("open"); });
			document.addEventListener("click", function () { menu.classList.remove("open"); });
		}
		document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeNav(); });
		phoneNav.addEventListener && phoneNav.addEventListener("change", function (e) { if (!e.matches) closeNav(); });
		window.addEventListener("pageshow", function (e) { if (e.persisted) closeNav(); });
	});
})();

/* ── Home Screen app (opened full screen from an iPhone / Android icon) ──
   There is no address bar or Back button there, so: ERPNext Desk pages open in the browser
   instead (the Desk has no way back to the Hub), Log out lands on the login page that returns
   to the Hub, and the user menu gets a Refresh item (no pull-to-refresh). ── */
(function () {
	var app = window.navigator.standalone === true ||
		(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
	if (app) document.documentElement.classList.add("hub-app");

	document.addEventListener("click", function (e) {
		var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
		if (!a || e.button !== 0) return;
		if (a.hasAttribute("data-hub-logout")) {
			e.preventDefault();
			var done = function () { location.replace("/login?redirect-to=" + encodeURIComponent("/hub")); };
			fetch("/api/method/logout", {
				method: "POST", credentials: "same-origin",
				headers: { "X-Frappe-CSRF-Token": (window.frappe && frappe.csrf_token) || "", "Accept": "application/json" },
			}).then(done, done);
			return;
		}
		if (a.hasAttribute("data-hub-refresh")) { e.preventDefault(); location.reload(); return; }
		if (app && a.origin === location.origin && /^\/app(\/|$)/.test(a.pathname)) {
			e.preventDefault();
			window.open(a.href, "_blank");
		}
	}, true);
})();

/* ── Payment follow-up count on the bell (top bar) and the menu item: customers who owe money
   from bills older than N days and have paid nothing in N days (N = the days chosen on the page,
   60 by default). Fetched once the page has settled, kept for 5 minutes per company. ── */
(function () {
	if (!/^\/hub(\/|$)/.test(location.pathname)) return;
	function paint(n, days, total, due) {
		document.querySelectorAll("[data-fu-count]").forEach(function (b) {
			b.textContent = n > 99 ? "99+" : String(n);
			b.hidden = !n;
		});
		var bell = document.querySelector(".hub-bell");
		if (bell) {
			// rings while a promised payment is due (until a new note or a payment)
			bell.classList.toggle("has", !!due);
			bell.classList.toggle("some", !!n);
			bell.title = (due ? due + " promised payment" + (due === 1 ? " is" : "s are") + " due — call back · " : "")
				+ (n ? n + " customer" + (n === 1 ? "" : "s") + " to call · bills unpaid over " + days + " days · "
				+ Hub.money(total) + " outstanding" : "Payment follow-up: nobody to call");
		}
	}
	window.addEventListener("load", function () {
		setTimeout(function () {
			if (!window.Hub || !window.frappe) return;
			var co = Hub.company(), days = 60;
			try { days = parseInt(localStorage.getItem("hub_fu_days"), 10) || 60; } catch (e) { /* private mode */ }
			var key = "hub_fu_" + co + "_" + days, hit = null;
			try { hit = JSON.parse(sessionStorage.getItem(key) || "null"); } catch (e) { hit = null; }
			if (hit && Date.now() - hit.at < 300000 && !/^\/hub\/followup/.test(location.pathname)) { paint(hit.count, days, hit.total, hit.due); return; }
			Hub.call("followup_count", { company: co, days: days }).then(function (r) {
				try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), count: r.count, total: r.total, due: r.due })); } catch (e) { /* private mode */ }
				paint(r.count, r.days, r.total, r.due);
			}, function () {});
		}, 1500);
	});
})();

/* ── Figures that fit their card: a long amount (₹1,66,46,887.00) steps its font size down
   until it fits, instead of running past the card's edge. Sizes are measured in layout
   pixels (offsetWidth / scrollWidth), so a card being pressed (scaled) never shrinks it. ── */
(function () {
	var SEL = ".hub-kpi .v, .hub-strip .v, .hub-sum .v, .sr-kpi .v, .hub-dochead .amt .v";
	var MIN = 12;
	function fit(el) {
		el.style.fontSize = "";
		var box = el.parentElement;
		if (!box || !el.offsetWidth) return;
		var size = parseFloat(getComputedStyle(el).fontSize) || 20;
		var room = box.clientWidth - (parseFloat(getComputedStyle(box).paddingLeft) || 0) - (parseFloat(getComputedStyle(box).paddingRight) || 0);
		var guard = 0;
		while (el.scrollWidth > room + 0.5 && size > MIN && guard++ < 40) {
			size -= 1;
			el.style.fontSize = size + "px";
		}
	}
	var t = null;
	function fitAll() {
		clearTimeout(t);
		t = setTimeout(function () { document.querySelectorAll(SEL).forEach(fit); }, 60);
	}
	window.Hub && (window.Hub.fitFigures = fitAll);
	document.addEventListener("DOMContentLoaded", function () {
		fitAll();
		window.addEventListener("resize", fitAll);
		var main = document.querySelector(".hub-main");
		if (main && window.MutationObserver) {
			new MutationObserver(function (list) {
				for (var i = 0; i < list.length; i++) {
					var n = list[i].target;
					var el = n.nodeType === 1 ? n : n.parentElement;
					if (el && el.closest && (el.closest(SEL) || el.querySelector && el.querySelector(SEL))) { fitAll(); return; }
				}
			}).observe(main, { childList: true, subtree: true, characterData: true });
		}
		if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAll);
	});
})();

/* ── Loading bar and loading screen (from PrintFlow /gpp): a thin bar along the top while a
   request the user started is running, and the light-blue loading screen with the Business Hub
   mark beating in a sweeping ring while the next page opens or a user's server call runs
   (shown after 0.2 s, never while typing in a text box). Background calls never show either:
   only requests that start within 2 s of a tap, click or key press, or while the page is
   loading its first data. ── */
(function () {
	if (!/^\/hub(\/|$)/.test(location.pathname)) return;
	if (window.hubLoadBar) return;
	window.hubLoadBar = true;

	var bar = null, fill = null, value = 0, trickle = null, delay = null, hideT = null, navT = null;
	var running = 0, navigating = false, lastAct = 0;
	var reqVeilT = null, reqVeilOn = false, veilOffT = null;
	var opening = true;
	window.addEventListener("load", function () { setTimeout(function () { opening = false; }, 1000); });

	function veil() { return document.getElementById("hubVeil"); }
	function build() {
		if (bar) return;
		bar = document.createElement("div");
		bar.id = "hubLoadBar";
		bar.setAttribute("aria-hidden", "true");
		bar.innerHTML = "<i></i>";
		fill = bar.firstChild;
		document.documentElement.appendChild(bar);
	}
	function set(v) { value = v; fill.style.transform = "scaleX(" + v + ")"; }
	function show() {
		build();
		clearTimeout(delay); delay = null;
		clearTimeout(hideT);
		if (!bar.classList.contains("is-on")) {
			fill.style.transition = "none";
			set(0);
			void fill.offsetWidth;
			fill.style.transition = "";
			bar.classList.add("is-on");
			set(0.1);
		}
		clearInterval(trickle);
		trickle = setInterval(function () { if (value < 0.9) set(value + (0.9 - value) * 0.09); }, 300);
	}
	function finish() {
		if (navigating || running > 0) return;
		clearTimeout(reqVeilT); reqVeilT = null;
		if (reqVeilOn) { reqVeilOn = false; window.hubVeilHold = false; hideVeil(); }
		clearTimeout(delay); delay = null;
		clearInterval(trickle);
		if (!bar || !bar.classList.contains("is-on")) return;
		set(1);
		hideT = setTimeout(function () { bar.classList.remove("is-on"); }, 250);
	}
	function showVeil() {
		var v = veil();
		if (!v) return;
		// fully there in the next frame: a fast page change would cut a fade-in short
		v.classList.remove("hv-arrive");
		v.style.transition = "none";
		v.classList.add("is-on");
		void v.offsetWidth;
		v.style.transition = "";
		clearTimeout(veilOffT);
		veilOffT = setTimeout(hideVeil, 10000);
	}
	function hideVeil() {
		try { sessionStorage.removeItem("hubVeilAt"); } catch (e) { /* private mode */ }
		clearTimeout(veilOffT);
		var v = veil();
		if (v) v.classList.remove("is-on");
	}
	function navStart() {
		navigating = true;
		try { sessionStorage.setItem("hubVeilAt", String(Date.now())); } catch (e) { /* private mode */ }
		show();
		showVeil();
		clearTimeout(navT);
		navT = setTimeout(function () { navigating = false; finish(); hideVeil(); }, 20000);
	}
	function reqStart() {
		running++;
		// arriving from a tap: keep the early loading screen up while the page fetches its data
		if (opening && !navigating) {
			var v = veil();
			if (v && v.classList.contains("is-on")) { reqVeilOn = true; window.hubVeilHold = true; }
		}
		if (!(bar && bar.classList.contains("is-on")) && !delay) delay = setTimeout(show, 200);
		if (!reqVeilT) reqVeilT = setTimeout(function () {
			reqVeilT = null;
			var a = document.activeElement;
			var typing = a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" &&
				/^(text|search|email|tel|number|url|password)?$/i.test(a.getAttribute("type") || "")));
			if (running > 0 && !navigating && !typing) { reqVeilOn = true; window.hubVeilHold = true; showVeil(); }
		}, 200);
	}
	function reqEnd() {
		running = Math.max(0, running - 1);
		if (!running) finish();
	}
	function byUser(url) {
		return (opening || Date.now() - lastAct < 2000) && String(url || "").indexOf("socket.io") < 0;
	}

	["pointerdown", "click", "change"].forEach(function (t) {
		window.addEventListener(t, function () { lastAct = Date.now(); }, true);
	});
	window.addEventListener("keydown", function (e) {
		var k = e.key || "";
		if (k === "Enter" || k.length === 1) lastAct = Date.now();
	}, true);

	// links that open another page
	document.addEventListener("click", function (e) {
		if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
		if (!a || a.hasAttribute("download")) return;
		var tgt = (a.getAttribute("target") || "").toLowerCase();
		if (tgt && tgt !== "_self") return;
		var raw = a.getAttribute("href") || "";
		if (!raw || raw.charAt(0) === "#" || /^(javascript|mailto|tel|sms|whatsapp|blob|data):/i.test(raw)) return;
		if (a.origin !== location.origin) return;
		if (a.pathname === location.pathname && a.search === location.search && a.hash) return;
		if (e.defaultPrevented) return;
		navStart();
		setTimeout(function () { if (e.defaultPrevented) { navigating = false; finish(); hideVeil(); } }, 0);
	});
	// pages opened from scripts (location.href = …, a list row tapped)
	window.addEventListener("beforeunload", function () { if (Date.now() - lastAct < 3000) navStart(); });
	// back / forward from the browser's cache: the page is already there
	window.addEventListener("pageshow", function (e) {
		if (!e.persisted) return;
		navigating = false; running = 0; window.hubVeilHold = false; finish(); hideVeil();
	});

	// requests (fetch, and XMLHttpRequest - frappe.call) started by the user
	if (window.fetch) {
		var nativeFetch = window.fetch;
		window.fetch = function (input) {
			var url = typeof input === "string" ? input : (input && input.url);
			if (!byUser(url)) return nativeFetch.apply(this, arguments);
			reqStart();
			var p = nativeFetch.apply(this, arguments);
			p.then(reqEnd, reqEnd);
			return p;
		};
	}
	var XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
	XMLHttpRequest.prototype.open = function (m, url) {
		this.hubUrl = url;
		return XO.apply(this, arguments);
	};
	XMLHttpRequest.prototype.send = function () {
		if (byUser(this.hubUrl) && !this.hubTracked) {
			this.hubTracked = true;
			reqStart();
			this.addEventListener("loadend", reqEnd);
		}
		return XS.apply(this, arguments);
	};
})();
