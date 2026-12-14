/* PixelPulse first-party analytics. Sends page views, engaged time, scroll depth and
   key events to /t.php on this same site. No third-party trackers, no cookies.
   Respects Global Privacy Control / Do Not Track: then no long-term visitor ID is kept. */
(function () {
  'use strict';
  var ls, ss;
  try { ls = window.localStorage; ss = window.sessionStorage; } catch (e) { return; }
  try { if (ls.getItem('pp_ignore') === '1') return; } catch (e) {}

  var END = '/t.php', IDLE = 30 * 60 * 1000;
  var privacy = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';

  function rid() {
    var a = new Uint8Array(12); (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(36)).slice(-2); }).join('').slice(0, 20);
  }
  function get(st, k) { try { return st.getItem(k); } catch (e) { return null; } }
  function put(st, k, v) { try { st.setItem(k, v); } catch (e) {} }

  // Visitor ID (long-lived unless privacy signal), session ID (30 min inactivity)
  var vid = privacy ? (get(ss, 'pp_v') || rid()) : (get(ls, 'pp_v') || rid());
  put(privacy ? ss : ls, 'pp_v', vid);
  var last = +(get(ls, 'pp_last') || 0), sid = get(ls, 'pp_s');
  if (!sid || Date.now() - last > IDLE) { sid = rid(); put(ls, 'pp_s', sid); }
  function touch() { put(ls, 'pp_last', String(Date.now())); }
  touch();

  function send(o, beacon) {
    o.s = sid; o.v = vid;
    var body = JSON.stringify(o);
    if (beacon && navigator.sendBeacon) { navigator.sendBeacon(END, new Blob([body], { type: 'text/plain' })); return; }
    try { fetch(END, { method: 'POST', body: body, keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'text/plain' } }); } catch (e) {}
  }

  // ---- page view ----
  var pid = rid(), path = location.pathname, q = new URLSearchParams(location.search);
  var pv = { t: 'pv', p: pid, path: path, title: document.title, ref: document.referrer,
    sc: screen.width + 'x' + screen.height, lang: navigator.language || '',
    tz: (Intl.DateTimeFormat().resolvedOptions().timeZone || '') };
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid'].forEach(function (k) { if (q.get(k)) pv[k] = q.get(k).slice(0, 150); });
  if (!pv.utm_source && q.get('ref')) pv.utm_source = q.get('ref').slice(0, 150);
  send(pv);

  // ---- engaged time + scroll ----
  var engaged = 0, sent = -1, maxScroll = 0, lastTick = Date.now(), active = !document.hidden;
  function scrollPct() {
    var h = document.documentElement, b = document.body;
    var total = Math.max(h.scrollHeight, b.scrollHeight);
    return total <= 0 ? 100 : Math.min(100, Math.round(((scrollY + innerHeight) / total) * 100));
  }
  function tick() { var n = Date.now(); if (active) engaged += (n - lastTick) / 1000; lastTick = n; }
  function hb(beacon) {
    tick(); var d = Math.round(engaged);
    if (d === sent && !beacon) return; sent = d;
    send({ t: 'hb', p: pid, d: d, sp: maxScroll }, beacon);
  }
  addEventListener('scroll', function () { var p = scrollPct(); if (p > maxScroll) maxScroll = p; }, { passive: true });
  ['mousemove', 'keydown', 'touchstart', 'scroll'].forEach(function (e) { addEventListener(e, touch, { passive: true }); });
  document.addEventListener('visibilitychange', function () {
    tick(); active = !document.hidden; lastTick = Date.now();
    if (document.hidden) hb(true);
  });
  addEventListener('pagehide', function () { hb(true); });
  setTimeout(function () { if (active) hb(false); }, 5000);
  setInterval(function () { if (active) hb(false); }, 10000);
  addEventListener('beforeunload', function () { hb(true); });
  setTimeout(function () { maxScroll = Math.max(maxScroll, scrollPct()); }, 800);

  // ---- events ----
  function ev(n, l) { send({ t: 'ev', n: n, l: (l || '').slice(0, 200), path: path }); }
  window.ppTrack = ev;

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a,button');
    if (!a) return;
    var h = a.querySelector('h3,h2,b');
    var txt = (a.getAttribute('data-track') || (h ? h.textContent : a.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (a.tagName === 'A') {
      var u; try { u = new URL(a.href, location.href); } catch (x) { return; }
      if (u.pathname !== location.pathname || u.host !== location.host) hb(true);
      if (u.host !== location.host) ev('outbound_click', u.host + ' – ' + txt);
      else if (a.classList.contains('btn')) ev('cta_click', txt + ' → ' + u.pathname + u.hash);
      else ev('nav_click', txt + ' → ' + u.pathname + u.hash);
    } else if (a.classList.contains('menu-btn')) ev('menu_open', '');
  }, true);

  document.querySelectorAll('details').forEach(function (d) {
    d.addEventListener('toggle', function () { if (d.open) { var s = d.querySelector('summary'); ev('faq_open', s ? s.textContent.trim() : ''); } });
  });

  document.querySelectorAll('form').forEach(function (f) {
    var started = false;
    f.addEventListener('focusin', function () { if (!started) { started = true; ev('form_start', path); } });
    f.addEventListener('change', function (e) {
      var t = e.target; if (t && t.tagName === 'SELECT' && t.name) ev('form_field', t.name + ': ' + t.value);
    });
    f.addEventListener('submit', function () {
      [['pp_sid', sid], ['pp_vid', vid], ['pp_page', path]].forEach(function (x) {
        var i = f.querySelector('input[name="' + x[0] + '"]');
        if (!i) { i = document.createElement('input'); i.type = 'hidden'; i.name = x[0]; f.appendChild(i); }
        i.value = x[1];
      });
      ev('form_submit', path); hb(true);
    });
  });
})();
