/* Trilence Tech website */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var still = matchMedia('(prefers-reduced-motion: reduce)');

  /* ── Menu ── */
  var burger = $('#burger'), links = $('#navLinks'), nav = $('#nav');
  if (nav && burger && links) (function () {   // pages without the menu, such as login, skip this part
  function menu(open) {
    burger.setAttribute('aria-expanded', String(open));
    links.classList.toggle('open', open);
    document.documentElement.classList.toggle('menu-open', open);
    if (!open) drop(null);
  }
  /* drop-downs: open on hover with a mouse, on tap or Enter otherwise; one at a time */
  var wide = matchMedia('(min-width: 961px)'), heads = $$('.grp > button', links), byMouse = false;
  function drop(head) { heads.forEach(function (h) { h.setAttribute('aria-expanded', String(h === head)); }); }
  heads.forEach(function (h) {
    var box = h.parentNode;
    box.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse' && wide.matches) drop(h); });
    box.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && wide.matches) drop(null); });
    box.addEventListener('focusout', function (e) { if (wide.matches && e.relatedTarget && !box.contains(e.relatedTarget)) drop(null); });
    h.addEventListener('pointerdown', function (e) { byMouse = e.pointerType === 'mouse'; });
    h.addEventListener('click', function (e) {
      var keepOpen = byMouse && e.detail > 0 && wide.matches;
      drop(keepOpen || h.getAttribute('aria-expanded') !== 'true' ? h : null);
    });
  });
  document.addEventListener('pointerdown', function (e) { if (wide.matches && !e.target.closest('.grp')) drop(null); });
  burger.addEventListener('click', function () { menu(burger.getAttribute('aria-expanded') !== 'true'); });
  links.addEventListener('click', function (e) { if (e.target.closest('a')) menu(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && wide.matches) {
      var open = heads.filter(function (h) { return h.getAttribute('aria-expanded') === 'true'; })[0];
      if (open) { drop(null); open.focus(); }
    }
    if (e.key === 'Escape' && links.classList.contains('open')) { menu(false); burger.focus(); }
  });
  matchMedia('(min-width: 961px)').addEventListener('change', function () { menu(false); });
  function onScroll() { nav.classList.toggle('stuck', scrollY > 8); }
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  // A pinch-zoomed page slides under the sticky bar's edge: keep the bar at the top of what is visible.
  var view = window.visualViewport;
  function keepBar() { nav.style.top = view.scale > 1 && view.scale < 1.6 ? view.offsetTop + 'px' : ''; }
  if (view) { view.addEventListener('scroll', keepBar); view.addEventListener('resize', keepBar); }

  })();

  /* ── The living logo: three paper ribbons turning round one centre, in 3D on a plain canvas ── */
  var cv = $('#ring');
  if (cv && cv.getContext) (function () {
    var c = cv.getContext('2d'), W, H, R, X, Y, zoom = +cv.getAttribute('data-zoom') || 0, start = +cv.getAttribute('data-start') || 0, seen = true, raf = 0, t0 = 0, mx = 0, my = 0, tx = 0, ty = 0;
    var RAMPS = [
      [[9, 48, 150], [10, 92, 226], [25, 170, 255], [146, 222, 255]],
      [[176, 22, 8], [240, 66, 18], [255, 138, 24], [255, 212, 66]],
      [[22, 88, 18], [52, 146, 26], [116, 192, 40], [206, 236, 96]]
    ];
    var SEG = 72, LANES = 7, TAU = Math.PI * 2;
    function mix(ramp, u) {
      u = Math.max(0, Math.min(.999, u)) * 3;
      var i = u | 0, f = u - i, a = ramp[i], b = ramp[i + 1];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }
    function size() {
      var d = Math.min(devicePixelRatio || 1, 1.75), b = cv.getBoundingClientRect();
      W = b.width; H = b.height; cv.width = W * d; cv.height = H * d;
      c.setTransform(d, 0, 0, d, 0, 0); X = W / 2; Y = H / 2; R = Math.min(W, H) * .268;
      if (zoom) { X = W - H * .12; Y = H * .52; R = H * zoom; }   // inside pages, desktop only: rising from the right edge
    }
    function project(p, rx, ry) {
      var cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
      var x = p[0] * cy + p[2] * sy, z = -p[0] * sy + p[2] * cy;
      var y = p[1] * cx - z * sx; z = p[1] * sx + z * cx;
      var k = 3.6 / (3.6 - z);
      return [X + x * k * R, Y + y * k * R, z];
    }
    function point(k, u, v, time, open) {
      var a0 = -Math.PI / 2 + k * TAU / 3 + time * .16;
      var phi = a0 + .1 + u * 2.75 * open;   // unfurls from its ball as the page opens
      var tri = 1 + .1 * Math.cos(3 * (phi - time * .16 + Math.PI / 2));
      var r = (1.06 - .34 * u) * tri;
      var w = .36 * Math.pow(Math.sin(Math.PI * Math.min(1, .035 + u * .965)), .75) * (1 - .3 * u) * (.25 + .75 * open);
      var twist = -.45 + u * 2.1 + Math.sin(time * .7 + k * 2.1 + u * 3) * .28;
      r += v * w * Math.cos(twist);
      var z = v * w * Math.sin(twist) * 1.25 + .34 * Math.sin(u * Math.PI * 1.25 + k + time * .5) - .2 * u;
      return [Math.cos(phi) * r, Math.sin(phi) * r, z];
    }
    function draw(time, open) {
      c.clearRect(0, 0, W, H);
      var rx = -.28 + my * .28 + Math.sin(time * .35) * .06, ry = .22 + mx * .38 + Math.cos(time * .3) * .08;
      var q = [], k, i, j;
      for (k = 0; k < 3; k++) {
        var grid = [];
        for (i = 0; i <= SEG; i++) {
          grid[i] = [];
          for (j = 0; j <= LANES; j++) grid[i][j] = project(point(k, i / SEG, j / LANES * 2 - 1, time, open), rx, ry);
        }
        for (i = 0; i < SEG; i++) for (j = 0; j < LANES; j++) {
          var a = grid[i][j], b = grid[i + 1][j], d = grid[i + 1][j + 1], e = grid[i][j + 1];
          var ux = b[0] - a[0], uy = b[1] - a[1], uz = (b[2] - a[2]) * R, vx = e[0] - a[0], vy = e[1] - a[1], vz = (e[2] - a[2]) * R;
          var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, n = Math.hypot(nx, ny, nz) || 1;
          var lit = Math.abs((nx * -.35 + ny * -.55 + nz * .76) / n);
          var col = mix(RAMPS[k], .1 + .5 * (j / (LANES - 1)) + .34 * lit - .1 * (i / SEG));
          var g = .8 + .24 * lit;
          q.push([(a[2] + d[2]) / 2, a, b, d, e, 'rgb(' + Math.min(255, col[0] * g | 0) + ',' + Math.min(255, col[1] * g | 0) + ',' + Math.min(255, col[2] * g | 0) + ')']);
        }
        var h = -Math.PI / 2 + k * TAU / 3 + time * .16, f = .6 + .4 * open;
        var s = project([Math.cos(h) * 1.36 * f, Math.sin(h) * 1.36 * f, .1], rx, ry);
        q.push([s[2], s, k]);
      }
      q.sort(function (m, n) { return m[0] - n[0]; });
      c.lineWidth = .7;
      q.forEach(function (f) {
        if (f.length === 3) {
          var r = R * .17 * (3.6 / (3.6 - f[0])), p = f[1], rp = RAMPS[f[2]], css = function (x) { return 'rgb(' + x.join(',') + ')'; };
          var g = c.createRadialGradient(p[0] - r * .35, p[1] - r * .4, r * .05, p[0], p[1], r);
          g.addColorStop(0, css(rp[3])); g.addColorStop(.45, css(rp[1])); g.addColorStop(1, css(rp[0]));
          c.fillStyle = g; c.beginPath(); c.arc(p[0], p[1], r, 0, TAU); c.fill();
          return;
        }
        c.fillStyle = c.strokeStyle = f[5];
        c.beginPath(); c.moveTo(f[1][0], f[1][1]); c.lineTo(f[2][0], f[2][1]); c.lineTo(f[3][0], f[3][1]); c.lineTo(f[4][0], f[4][1]); c.closePath();
        c.fill(); c.stroke();
      });
    }
    function frame(now) {
      raf = 0;
      if (!t0) t0 = now;
      var t = (now - t0) / 1000, o = Math.min(1, t / 1.8);
      mx += (tx - mx) * .06; my += (ty - my) * .06;
      draw(t + start, 1 - Math.pow(1 - o, 4));
      if (seen && !document.hidden && !still.matches) raf = requestAnimationFrame(frame);
    }
    function go() { if (!raf && !still.matches) raf = requestAnimationFrame(frame); }
    size();
    if (still.matches) draw(start, 1); else go();
    addEventListener('resize', function () { size(); draw(start + (t0 ? (performance.now() - t0) / 1000 : 0), 1); });
    document.addEventListener('visibilitychange', go);
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { seen = e[0].isIntersecting; if (seen) go(); }).observe(cv);
    if (matchMedia('(pointer: fine)').matches) addEventListener('pointermove', function (e) {
      tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1;
    }, { passive: true });
  })();

  /* ── Tabs (the job's journey, the industries): arrow keys, optional autoplay, #hash ── */
  $$('[data-tabs]').forEach(function (box) {
    var tabs = $$('[role=tab]', box), auto = +box.getAttribute('data-auto') || 0, timer = 0, at = 0, inView = false, held = false;
    function pick(i, focus) {
      at = (i + tabs.length) % tabs.length;
      tabs.forEach(function (t, k) {
        var on = k === at, p = document.getElementById(t.getAttribute('aria-controls'));
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        t.classList.toggle('done', k < at);
        p.hidden = !on;
        if (!on) $$('video', p).forEach(function (v) { v.pause(); });   // a hidden tab's film stops playing
      });
      var row = tabs[at].parentNode;   // phones: keep the chosen tab in its sideways row, without moving the page
      if (row.scrollWidth > row.clientWidth) row.scrollTo({ left: tabs[at].offsetLeft - 24, behavior: still.matches ? 'auto' : 'smooth' });
      if (focus) tabs[at].focus();
    }
    function play() {
      clearInterval(timer);
      var run = auto && inView && !held && !still.matches;
      box.classList.toggle('playing', !!run);
      if (run) timer = setInterval(function () { pick(at + 1); }, auto);
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { held = true; play(); pick(i); });
      t.addEventListener('keydown', function (e) {
        var to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault(); held = true; play(); pick(to, true);
      });
    });
    box.style.setProperty('--auto', auto + 'ms');
    function fromHash() {
      var i = tabs.findIndex(function (t) { return '#' + t.getAttribute('data-hash') === location.hash; });
      if (i >= 0) { pick(i); tabs[0].parentNode.scrollIntoView(); return true; }
      var id = decodeURIComponent(location.hash.slice(1));
      if (id === 'film') id = 'film-printflow';   // older links to the PrintFlow film
      var el = id && document.getElementById(id);   // a link to something inside a tab (e.g. #film-plateflow) opens that tab
      i = el ? tabs.findIndex(function (t) { var p = document.getElementById(t.getAttribute('aria-controls')); return p && p.contains(el); }) : -1;
      if (i >= 0) { pick(i); el.scrollIntoView(); }
      return i >= 0;
    }
    if (!fromHash()) pick(0);
    addEventListener('hashchange', fromHash);
    document.addEventListener('click', function (e) {
      var a = e.target.closest('a[href*="#"]');
      if (a && a.href === location.href) fromHash();
    });
    if (auto) {
      box.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { held = true; play(); } });
      box.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { held = false; play(); } });
      box.addEventListener('focusin', function () { held = true; play(); });
      if (window.IntersectionObserver) new IntersectionObserver(function (e) { inView = e[0].isIntersecting; play(); }, { threshold: .3 }).observe(box);
    }
  });

  /* ── Home: the product demo list closes on a click outside it, or Escape ── */
  $$('.demo-pick').forEach(function (d) {
    document.addEventListener('click', function (e) { if (d.open && !d.contains(e.target)) d.open = false; });
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && d.open) { d.open = false; d.querySelector('summary').focus(); } });
  });

  /* ── The AI search sample types its question when it comes into view ── */
  var ask = $('#ask');
  if (ask && window.IntersectionObserver && !still.matches) (function () {
    var full = ask.textContent, box = ask.closest('.ai');
    new IntersectionObserver(function (e, io) {
      if (!e[0].isIntersecting) return;
      io.disconnect();
      var n = 0; box.classList.add('typing'); ask.textContent = '';
      (function type() {
        ask.textContent = full.slice(0, ++n);
        if (n < full.length) setTimeout(type, 45); else box.classList.remove('typing');
      })();
    }, { threshold: .6 }).observe(box);
  })();

  /* ── Pricing: the brief builder fills in the enquiry ── */
  var brief = $('#brief');
  if (brief) brief.addEventListener('submit', function (e) {
    e.preventDefault();
    var d = new FormData(brief);
    location.href = '/contact?about=quote&need=' + encodeURIComponent(d.getAll('need').join(', ')) +
      '&users=' + encodeURIComponent(d.get('users')) + '&branches=' + encodeURIComponent(d.get('branches'));
  });

  /* ── Contact form ── */
  var form = $('#contactForm');
  if (form) (function () {
    var q = new URLSearchParams(location.search), note = form.elements.notes, svc = form.elements.service_interest;
    if (q.get('about') === 'demo') { svc.value = 'PrintFlow Job Card'; note.value = 'I would like to see a demo.\n'; }
    if (q.get('about') === 'quote') {
      svc.value = /flow/i.test(q.get('need') || '') ? 'PrintFlow Job Card' : 'ERP Implementation';
      note.value = 'Please send me a quote.\nWhat we need: ' + (q.get('need') || 'not sure yet') +
        '\nPeople using it: ' + (q.get('users') || '') + '\nBranches: ' + (q.get('branches') || '') + '\n';
    }
    if (q.get('about') === 'plan') {
      var plan = q.get('plan') || '';
      svc.value = /^erp/i.test(plan) ? 'ERP Implementation' : /^support/i.test(plan) ? 'Support Services' : 'Custom Development';
      note.value = 'Please tell me more.\nInterested in: ' + plan + '\n';
    }
    var out = $('#formNote'), btn = $('button[type=submit]', form);
    function say(text, ok) { out.textContent = text; out.className = 'form-note ' + (ok ? 'ok' : 'bad'); }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var body = {};
      new FormData(form).forEach(function (v, k) { body[k] = v; });
      btn.disabled = true; btn.textContent = 'Sending…';
      var head = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
      if (window.frappe.csrf_token && window.frappe.csrf_token !== 'None') head['X-Frappe-CSRF-Token'] = window.frappe.csrf_token;
      fetch('/api/method/printing_jobcard.api.submit_contact_form', { method: 'POST', headers: head, body: JSON.stringify(body) })
        .then(function (r) {
          if (r.status === 429) throw new Error('limit');
          return r.json();
        })
        .then(function (r) {
          var m = r.message || {};
          if (!m.success) { say(m.message || 'Your message was not sent. Please call or WhatsApp us on +91 63526 09063.'); return; }
          form.reset(); say('Message sent. We will get back to you soon.', true);
        })
        .catch(function (err) {
          say(err.message === 'limit' ? 'Too many messages from this connection. Please call or WhatsApp us on +91 63526 09063.'
            : 'Your message was not sent. Check your internet and try again, or WhatsApp us on +91 63526 09063.');
        })
        .then(function () { btn.disabled = false; btn.textContent = 'Send message'; out.focus(); });
    });
  })();
})();
