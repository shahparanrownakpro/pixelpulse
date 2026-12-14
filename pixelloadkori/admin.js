/* PixelPulse admin dashboard (no external libraries). */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var view = $('#view');
  var state = { range: '7d', from: '', to: '', f: {} };
  var timer = null;

  // ---------- helpers ----------
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(n) { return (+n || 0).toLocaleString('en-US'); }
  function pct(a, b) { return b ? (a / b * 100).toFixed(a / b < 0.1 ? 1 : 0) + '%' : '0%'; }
  function dur(s) { s = Math.round(+s || 0); if (s < 60) return s + 's'; var m = Math.floor(s / 60), r = s % 60; if (m < 60) return m + 'm ' + (r ? r + 's' : ''); return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }
  var regionNames = (function () { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { return null; } })();
  function cname(cc) { if (!cc || cc === '??' || cc === 'Unknown') return 'Unknown'; try { return regionNames ? regionNames.of(cc) : cc; } catch (e) { return cc; } }
  function flag(cc) { if (!cc || cc.length !== 2 || cc === '??') return '🌐'; return String.fromCodePoint.apply(null, cc.toUpperCase().split('').map(function (c) { return 127397 + c.charCodeAt(0); })); }
  function country(cc) { return flag(cc) + ' ' + esc(cname(cc)); }
  function dt(ts) { var d = new Date(ts * 1000); return d.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  function ago(ts) { var s = Math.max(0, Date.now() / 1000 - ts); if (s < 60) return Math.round(s) + 's ago'; if (s < 3600) return Math.round(s / 60) + 'm ago'; if (s < 86400) return Math.round(s / 3600) + 'h ago'; return Math.round(s / 86400) + 'd ago'; }
  function dhaka(d) { return new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' })); }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function toast(m) { var t = $('.toast') || document.body.appendChild(Object.assign(document.createElement('div'), { className: 'toast' })); t.textContent = m; t.classList.add('show'); setTimeout(function () { t.classList.remove('show'); }, 2200); }

  function qs(extra) {
    var p = new URLSearchParams({ from: state.from, to: state.to });
    Object.keys(state.f).forEach(function (k) { if (state.f[k]) p.set(k, state.f[k]); });
    Object.keys(extra || {}).forEach(function (k) { p.set(k, extra[k]); });
    return p.toString();
  }
  function api(a, extra) {
    return fetch('api.php?a=' + a + '&' + qs(extra), { credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { location.reload(); throw new Error('auth'); }
      return r.json();
    });
  }
  function post(a, body) {
    return fetch('api.php?a=' + a, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF': window.PP.csrf }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); });
  }

  // ---------- small renderers ----------
  function card(title, body, cls, sub) { return '<div class="card ' + (cls || '') + '"><h2>' + title + (sub ? '<small>' + sub + '</small>' : '') + '</h2>' + body + '</div>'; }
  function bars(rows, opt) {
    opt = opt || {};
    if (!rows || !rows.length) return '<p class="empty">No data yet</p>';
    var max = Math.max.apply(null, rows.map(function (r) { return +r[opt.v || 'n']; })) || 1;
    return '<div class="bars">' + rows.map(function (r) {
      var v = +r[opt.v || 'n'], label = opt.label ? opt.label(r) : esc(r.k);
      var attr = opt.filter ? ' class="brow click" data-f="' + opt.filter + '" data-v="' + esc(r.k) + '" title="Filter by this"' : ' class="brow"';
      return '<div' + attr + '><i class="fill" style="width:' + (v / max * 100).toFixed(1) + '%"></i><span>' + label + '</span><b>' + (opt.fmt ? opt.fmt(v, r) : num(v)) + '</b></div>';
    }).join('') + '</div>';
  }
  function table(cols, rows, opt) {
    opt = opt || {};
    if (!rows || !rows.length) return '<p class="empty">No data yet</p>';
    return '<div class="tbl"><table><thead><tr>' + cols.map(function (c) { return '<th' + (c.n ? ' class="n"' : '') + '>' + c.t + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr' + (opt.click ? ' class="click" data-id="' + esc(r[opt.key || 'id']) + '"' : '') + '>' + cols.map(function (c) {
          return '<td' + (c.n ? ' class="n"' : '') + '>' + (c.f ? c.f(r) : esc(r[c.k])) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  function delta(c, p, invert) {
    if (!p) return c ? '<span class="d up">New</span>' : '<span class="d flat">–</span>';
    var d = (c - p) / p * 100, good = invert ? d < 0 : d > 0;
    if (Math.abs(d) < 0.5) return '<span class="d flat">No change</span>';
    return '<span class="d ' + (good ? 'up' : 'down') + '">' + (d > 0 ? '▲ ' : '▼ ') + Math.abs(d).toFixed(0) + '% vs previous</span>';
  }
  function chBadge(ch) {
    var m = { 'AI assistant': 'b-p', 'Organic search': 'b-ok', 'Paid': 'b-warn', 'Social': 'b-p', 'Direct': '', 'Referral': '', 'Email': 'b-ok', 'Campaign': 'b-warn' };
    return '<span class="badge ' + (m[ch] || '') + '">' + esc(ch || '–') + '</span>';
  }

  // Line chart with hover tooltip
  function lineChart(el, labels, series) {
    function draw() {
      var W = el.clientWidth, H = el.clientHeight, P = { l: 36, r: 10, t: 10, b: 26 };
      if (W < 80 || H < 80) return;
      var max = 1; series.forEach(function (s) { s.data.forEach(function (v) { if (v > max) max = v; }); });
      var step = Math.pow(10, Math.floor(Math.log10(max))); max = Math.ceil(max / step) * step || 1;
      var n = labels.length, x = function (i) { return P.l + (n <= 1 ? (W - P.l - P.r) / 2 : i * (W - P.l - P.r) / (n - 1)); };
      var y = function (v) { return P.t + (H - P.t - P.b) * (1 - v / max); };
      var g = '';
      for (var k = 0; k <= 4; k++) { var v = max * k / 4; g += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="rgba(11,4,18,.08)"/><text x="' + (P.l - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end" font-size="11" fill="#6b6274">' + (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v)) + '</text>'; }
      var every = Math.ceil(n / Math.max(1, Math.floor((W - 60) / 70)));
      labels.forEach(function (l, i) { if (i % every === 0 || i === n - 1) g += '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="11" fill="#6b6274">' + esc(l.short) + '</text>'; });
      series.forEach(function (s) {
        var pts = s.data.map(function (v, i) { return x(i) + ',' + y(v); }).join(' ');
        if (s.area) g += '<polygon points="' + x(0) + ',' + y(0) + ' ' + pts + ' ' + x(n - 1) + ',' + y(0) + '" fill="' + s.color + '" opacity=".12"/>';
        if (s.bars) s.data.forEach(function (v, i) { if (v) g += '<rect x="' + (x(i) - 4) + '" y="' + y(v) + '" width="8" height="' + Math.max(0, y(0) - y(v)) + '" rx="3" fill="' + s.color + '"/>'; });
        else g += '<polyline points="' + pts + '" fill="none" stroke="' + s.color + '" stroke-width="' + (s.w || 2.2) + '" stroke-linejoin="round" stroke-linecap="round"' + (s.dash ? ' stroke-dasharray="4 4"' : '') + '/>';
      });
      g += '<line class="hl" x1="0" x2="0" y1="' + P.t + '" y2="' + (H - P.b) + '" stroke="rgba(143,0,255,.35)" opacity="0"/>';
      el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Traffic chart">' + g + '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="transparent" class="hit"/></svg><div class="tip"></div>';
      var tip = el.querySelector('.tip'), hl = el.querySelector('.hl');
      el.querySelector('.hit').addEventListener('mousemove', function (e) {
        var r = el.getBoundingClientRect(), mx = e.clientX - r.left, i = Math.round((mx - P.l) / ((W - P.l - P.r) / Math.max(1, n - 1)));
        i = Math.max(0, Math.min(n - 1, i));
        hl.setAttribute('x1', x(i)); hl.setAttribute('x2', x(i)); hl.setAttribute('opacity', 1);
        tip.innerHTML = '<b>' + esc(labels[i].long) + '</b><br>' + series.map(function (s) { return '<span style="color:' + s.color + '">●</span> ' + esc(s.name) + ': ' + num(s.data[i]); }).join('<br>');
        tip.style.left = x(i) + 'px'; tip.style.top = (P.t + 10) + 'px'; tip.style.opacity = 1;
      });
      el.querySelector('.hit').addEventListener('mouseleave', function () { tip.style.opacity = 0; hl.setAttribute('opacity', 0); });
    }
    draw();
    var ro = new ResizeObserver(function () { draw(); }); ro.observe(el);
  }

  function buildLabels(from, to, hourly) {
    var out = [];
    if (hourly) { for (var h = 0; h < 24; h++) { var k = state.from + ' ' + String(h).padStart(2, '0') + ':00'; out.push({ k: k, short: String(h).padStart(2, '0') + ':00', long: k }); } return out; }
    var d = new Date(state.from + 'T00:00:00'), end = new Date(state.to + 'T00:00:00');
    while (d <= end) { var key = ymd(d); out.push({ k: key, short: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }), long: d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }) }); d.setDate(d.getDate() + 1); }
    return out;
  }

  // ---------- range & filters ----------
  var RANGES = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['12m', '12 months']];
  function setRange(r) {
    var now = dhaka(new Date()), from = new Date(now), to = new Date(now);
    if (r === 'yesterday') { from.setDate(from.getDate() - 1); to = new Date(from); }
    else if (r === '7d') from.setDate(from.getDate() - 6);
    else if (r === '30d') from.setDate(from.getDate() - 29);
    else if (r === '90d') from.setDate(from.getDate() - 89);
    else if (r === '12m') from.setDate(from.getDate() - 364);
    state.range = r; state.from = ymd(from); state.to = ymd(to);
    $('#from').value = state.from; $('#to').value = state.to;
    renderRanges();
  }
  function renderRanges() {
    $('#ranges').innerHTML = RANGES.map(function (x) { return '<button type="button" data-r="' + x[0] + '" class="' + (state.range === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('');
  }
  $('#ranges').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; setRange(b.dataset.r); route(); });
  ['from', 'to'].forEach(function (id) { $('#' + id).addEventListener('change', function () { state[id] = $('#' + id).value; state.range = 'custom'; renderRanges(); route(); }); });

  var FNAMES = { country: 'Country', channel: 'Channel', device: 'Device', source: 'Source' };
  function renderFilters() {
    var keys = Object.keys(state.f).filter(function (k) { return state.f[k]; });
    $('#filters').innerHTML = keys.map(function (k) {
      return '<span class="chip">' + FNAMES[k] + ': ' + (k === 'country' ? country(state.f[k]) : esc(state.f[k])) + '<button type="button" data-k="' + k + '" aria-label="Remove filter">×</button></span>';
    }).join('');
  }
  $('#filters').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; delete state.f[b.dataset.k]; renderFilters(); route(); });
  view.addEventListener('click', function (e) {
    var r = e.target.closest('[data-f]'); if (!r) return;
    state.f[r.dataset.f] = r.dataset.v === 'Unknown' ? '' : r.dataset.v; renderFilters(); route(); toast('Filter added');
  });

  // ---------- menu ----------
  var MENU = [
    ['overview', 'Overview'], ['realtime', 'Real-time'], ['leads', 'Leads'],
    ['g', 'Audience'], ['visitors', 'Visitors & journeys'], ['geo', 'Countries'], ['tech', 'Devices & browsers'], ['time', 'Time & engagement'],
    ['g', 'Acquisition'], ['sources', 'Traffic sources'], ['ai', 'AI assistants'], ['campaigns', 'Campaigns (UTM)'],
    ['g', 'Behaviour'], ['pages', 'Pages'], ['events', 'Clicks & events'], ['funnel', 'Conversion funnel'],
    ['g', 'Account'], ['settings', 'Settings']
  ];
  function renderMenu(cur, newLeads) {
    $('#menu').innerHTML = MENU.map(function (m) {
      if (m[0] === 'g') return '<div class="grp">' + m[1] + '</div>';
      var pill = m[0] === 'leads' && newLeads ? '<span class="pill">' + newLeads + '</span>' : '';
      return '<a href="#' + m[0] + '" class="' + (cur === m[0] ? 'on' : '') + '">' + m[1] + pill + '</a>';
    }).join('') + '<a class="mob" href="../" target="_blank" rel="noopener">View site ↗</a><a class="mob" href="?logout=1">Log out</a>';
  }
  var TITLES = {}; MENU.forEach(function (m) { TITLES[m[0]] = m[1]; });
  var newLeadCount = 0;

  // ---------- views ----------
  var V = {};

  V.overview = function () {
    return api('overview').then(function (d) {
      var c = d.cur, p = d.prev;
      newLeadCount = d.leads.filter(function (l) { return l.status === 'New'; }).length;
      var k = function (l, v, dl, cls) { return '<div class="card kpi ' + (cls || '') + '"><div class="l">' + l + '</div><div class="v">' + v + '</div>' + (dl || '') + '</div>'; };
      var html = '<div class="kpis">' +
        k('<span class="live-dot"></span>Online now', num(d.live), '<span class="d" style="color:#c9bfd4">last 5 minutes · <a href="#realtime" style="color:#d9b3ff">see who</a></span>', 'hi') +
        k('Visitors', num(c.visitors), delta(c.visitors, p.visitors)) +
        k('Sessions', num(c.sessions), delta(c.sessions, p.sessions)) +
        k('Page views', num(c.pageviews), delta(c.pageviews, p.pageviews)) +
        k('Avg time on site', dur(c.avg_duration), delta(c.avg_duration, p.avg_duration)) +
        k('Pages per session', (+c.pps).toFixed(1), delta(c.pps, p.pps)) +
        k('Bounce rate', pct(c.bounce, 1), delta(c.bounce, p.bounce, true)) +
        k('Leads', num(c.leads) + ' <small style="font-size:14px;font-family:var(--fb);color:var(--muted)">' + pct(c.conversions, c.sessions) + ' conv.</small>', delta(c.leads, p.leads)) +
        '</div>';
      html += '<div class="card" style="margin-bottom:14px"><h2>Traffic over time<small>' + (d.hourly ? 'by hour' : 'by day') + ' · Dhaka time</small></h2><div class="chart" id="ch"></div>' +
        '<div class="legend"><span><i style="background:#8f00ff"></i>Visitors</span><span><i style="background:#c07fff"></i>Page views</span><span><i style="background:#14a35a"></i>Leads</span></div></div>';
      html += '<div class="grid g3">' +
        card('Traffic sources', bars(d.channels, { filter: 'channel', label: function (r) { return chBadge(r.k); } }), '', '<a href="#sources">All →</a>') +
        card('Countries', bars(d.countries, { filter: 'country', label: function (r) { return country(r.k); } }), '', '<a href="#geo">All →</a>') +
        card('Top pages', bars(d.pages, { label: function (r) { return '<span class="path">' + esc(r.k) + '</span>'; } }), '', '<a href="#pages">All →</a>') +
        '</div><div class="grid g2">' +
        card('Devices', bars(d.devices, { filter: 'device' })) +
        card('Latest leads', d.leads.length ? table([
          { t: 'When', f: function (r) { return ago(r.ts); } }, { t: 'Store', f: function (r) { return esc(r.store.replace(/^https?:\/\//, '')); } },
          { t: 'From', f: function (r) { return flag(r.country) + ' ' + chBadge(r.channel); } }, { t: 'Status', f: function (r) { return statusBadge(r.status); } }
        ], d.leads, { click: true }) : '<p class="empty">No leads yet</p>', '', '<a href="#leads">All →</a>') + '</div>';
      view.innerHTML = html;
      view.querySelectorAll('tr.click').forEach(function (tr) { tr.addEventListener('click', function () { location.hash = 'leads'; setTimeout(function () { openLead(+tr.dataset.id); }, 300); }); });
      var labels = buildLabels(state.from, state.to, d.hourly);
      var m = {}; d.series.forEach(function (r) { m[r.k] = r; });
      var lm = {}; d.lead_series.forEach(function (r) { lm[r.k] = +r.n; });
      lineChart($('#ch'), labels, [
        { name: 'Page views', color: '#c07fff', data: labels.map(function (l) { return +(m[l.k] || {}).pageviews || 0; }), dash: true },
        { name: 'Visitors', color: '#8f00ff', area: true, w: 2.6, data: labels.map(function (l) { return +(m[l.k] || {}).visitors || 0; }) },
        { name: 'Leads', color: '#14a35a', bars: true, data: labels.map(function (l) { return lm[l.k] || 0; }) }
      ]);
      renderMenu('overview', newLeadCount);
    });
  };

  V.realtime = function () {
    var load = function () {
      return api('realtime').then(function (d) {
        if (location.hash.slice(1) !== 'realtime') return;
        var html = '<div class="kpis"><div class="card kpi hi"><div class="l"><span class="live-dot"></span>Online now</div><div class="v">' + d.active.length + '</div><span class="d" style="color:#c9bfd4">active in the last 5 minutes · updates every 10s</span></div>' +
          '<div class="card kpi"><div class="l">Page views, last 30 min</div><div class="v">' + num(d.last30.reduce(function (a, r) { return a + +r.n; }, 0)) + '</div></div>' +
          '<div class="card kpi"><div class="l">Countries online</div><div class="v">' + new Set(d.active.map(function (r) { return r.country; })).size + '</div></div>' +
          '<div class="card kpi"><div class="l">On a form page</div><div class="v">' + d.active.filter(function (r) { return r.current === '/free-check/' || r.current === '/'; }).length + '</div></div></div>';
        html += card('Who is on the site right now', d.active.length ? table([
          { t: 'Visitor', f: function (r) { return country(r.country) + (r.is_new == 1 ? ' <span class="badge b-ok">New</span>' : ' <span class="badge">Returning</span>'); } },
          { t: 'Now on', f: function (r) { return '<span class="path">' + esc(r.current) + '</span>'; } },
          { t: 'Came from', f: function (r) { return chBadge(r.channel) + ' ' + esc(r.source); } },
          { t: 'Device', f: function (r) { return esc(r.device + ' · ' + r.browser + ' · ' + r.os); } },
          { t: 'Pages', k: 'pageviews', n: 1 }, { t: 'Time', n: 1, f: function (r) { return dur(r.duration); } },
          { t: 'Last action', n: 1, f: function (r) { return ago(r.last_seen); } }
        ], d.active, { click: true }) : '<p class="empty">Nobody on the site right now</p>');
        html += '<div class="grid g2" style="margin-top:14px">' + card('Live activity feed', d.feed.length ? '<div class="timeline">' + d.feed.map(function (r) {
          return '<div class="tl ' + (r.type === 'event' ? 'ev' : '') + '"><b>' + (r.type === 'view' ? 'Viewed <span class="path">' + esc(r.detail) + '</span>' : esc(r.detail)) + '</b><br><small>' + flag(r.country) + ' ' + esc(cname(r.country)) + ' · ' + ago(r.ts) + '</small></div>';
        }).join('') + '</div>' : '<p class="empty">No activity in the last 30 minutes</p>') +
          card('Page views per minute', bars(d.last30.slice(-15).reverse(), {}), '', 'last 15 active minutes') + '</div>';
        view.innerHTML = html; bindSessionRows();
      });
    };
    clearInterval(timer); timer = setInterval(load, 10000);
    return load();
  };

  function statusBadge(s) { var m = { 'New': 'b-p', 'Contacted': 'b-warn', 'Report sent': 'b-warn', 'Audit booked': 'b-ok', 'Fix in progress': 'b-ok', 'Won': 'b-ok', 'Lost': 'b-bad' }; return '<span class="badge ' + (m[s] || '') + '">' + esc(s) + '</span>'; }
  var STATUSES = ['New', 'Contacted', 'Report sent', 'Audit booked', 'Fix in progress', 'Won', 'Lost'];
  var leadsCache = [];
  var leadQ = { status: '', q: '', all: '1' };

  V.leads = function () {
    return api('leads', leadQ).then(function (d) {
      leadsCache = d.rows;
      var sm = {}; d.status.forEach(function (s) { sm[s.k] = s; });
      var won = sm.Won ? +sm.Won.v : 0;
      var html = '<div class="kpis">' + ['New', 'Contacted', 'Audit booked', 'Won'].map(function (s) {
        return '<div class="card kpi' + (s === 'New' ? ' hi' : '') + '"><div class="l">' + s + '</div><div class="v">' + num(sm[s] ? sm[s].n : 0) + '</div>' + (s === 'Won' ? '<span class="d up">$' + num(won) + ' won</span>' : '') + '</div>';
      }).join('') + '</div>';
      html += '<div class="card"><div class="toolbar">' +
        '<input type="search" id="lq" placeholder="Search store, email, phone, notes" value="' + esc(leadQ.q) + '">' +
        '<select id="ls"><option value="">All statuses</option>' + STATUSES.map(function (s) { return '<option' + (leadQ.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' +
        '<select id="la"><option value="1"' + (leadQ.all ? ' selected' : '') + '>All time</option><option value=""' + (!leadQ.all ? ' selected' : '') + '>Selected dates only</option></select>' +
        '<a class="btn ghost sm" href="api.php?a=leads&format=csv&' + qs(leadQ) + '">Export CSV</a></div>' +
        table([
          { t: 'Received', f: function (r) { return esc(dt(r.ts)); } },
          { t: 'Store', f: function (r) { return '<b>' + esc(r.store.replace(/^https?:\/\//, '')) + '</b><br><span class="muted">' + esc(r.email) + (r.phone ? '<br>' + esc(r.phone) : '') + '</span>'; } },
          { t: 'Platform · Spend', f: function (r) { return esc(r.platform) + '<br><span class="muted">' + esc(r.spend || '–') + '</span>'; } },
          { t: 'Problem', f: function (r) { return esc(r.issue || '–'); } },
          { t: 'Came from', f: function (r) { return country(r.country) + '<br>' + chBadge(r.channel) + ' ' + esc(r.source || ''); } },
          { t: 'Status', f: function (r) { return statusBadge(r.status) + (+r.value ? '<br><span class="muted">$' + num(r.value) + '</span>' : ''); } }
        ], d.rows, { click: true }) + '<p class="note">Click a lead to update its status, add notes, or see the exact pages they visited before filling the form.</p></div>';
      view.innerHTML = html;
      $('#lq').addEventListener('change', function () { leadQ.q = this.value; V.leads(); });
      $('#ls').addEventListener('change', function () { leadQ.status = this.value; V.leads(); });
      $('#la').addEventListener('change', function () { leadQ.all = this.value; V.leads(); });
      view.querySelectorAll('tr.click').forEach(function (tr) { tr.addEventListener('click', function () { openLead(+tr.dataset.id); }); });
    });
  };

  function openLead(id) {
    var r = leadsCache.find(function (x) { return +x.id === id; });
    if (!r) { api('leads', { all: '1' }).then(function (d) { leadsCache = d.rows; if (leadsCache.find(function (x) { return +x.id === id; })) openLead(id); }); return; }
    drawer('<div class="dhead"><div><h2>' + esc(r.store.replace(/^https?:\/\//, '')) + '</h2><span class="muted">' + esc(dt(r.ts)) + ' · ' + statusBadge(r.status) + '</span></div><button class="x" type="button" aria-label="Close">×</button></div>' +
      '<dl class="facts">' + [['Store URL', '<a href="' + esc(r.store) + '" target="_blank" rel="noopener noreferrer">' + esc(r.store) + '</a>'], ['Email', '<a href="mailto:' + esc(r.email) + '">' + esc(r.email) + '</a>'],
        ['Phone', r.phone ? '<a href="tel:' + esc(r.phone.replace(/\s/g, '')) + '">' + esc(r.phone) + '</a> · <a href="https://wa.me/' + esc(r.phone.replace(/\D/g, '')) + '" target="_blank" rel="noopener noreferrer">WhatsApp</a>' : '–'],
        ['Platform', esc(r.platform)], ['Monthly ad spend', esc(r.spend || '–')], ['Main problem', esc(r.issue || '–')], ['Tracking setup', esc(r.setup || '–')],
        ['Country', country(r.country)], ['Came from', chBadge(r.channel) + ' ' + esc(r.source || '')], ['First landed on', '<span class="path">' + esc(r.landing || '–') + '</span>'], ['Form filled on', '<span class="path">' + esc(r.form_page || '–') + '</span>']]
        .map(function (f) { return '<div><dt>' + f[0] + '</dt><dd>' + f[1] + '</dd></div>'; }).join('') + '</dl>' +
      (r.notes ? '<div class="card" style="margin-bottom:16px"><h2>Their note</h2><p>' + esc(r.notes) + '</p></div>' : '') +
      '<div class="form-row"><label for="st">Status</label><select id="st">' + STATUSES.map(function (s) { return '<option' + (s === r.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label for="val">Deal value (USD)</label><input id="val" type="number" min="0" step="1" value="' + (+r.value || 0) + '"></div>' +
      '<div class="form-row"><label for="an">Your notes</label><textarea id="an" placeholder="Call notes, what you found, next step…">' + esc(r.admin_notes || '') + '</textarea></div>' +
      '<div class="toolbar"><button class="btn" type="button" id="save">Save</button>' + (r.session_id ? '<button class="btn ghost" type="button" id="journey">See their journey</button>' : '') + '<button class="btn danger sm" type="button" id="del" style="margin-left:auto">Delete lead</button></div>');
    $('#save').onclick = function () {
      post('lead_update', { id: r.id, status: $('#st').value, value: $('#val').value, admin_notes: $('#an').value }).then(function (x) { if (x.ok) { toast('Saved'); closeDrawer(); V.leads(); } else toast(x.error || 'Error'); });
    };
    if ($('#journey')) $('#journey').onclick = function () { openSession(r.session_id); };
    $('#del').onclick = function () {
      var b = this; if (b.dataset.sure) { post('lead_delete', { id: r.id }).then(function () { toast('Deleted'); closeDrawer(); V.leads(); }); }
      else { b.dataset.sure = 1; b.textContent = 'Click again to delete'; }
    };
  }

  var sessQ = { page: 1, q: '', conv: '', 'new': '' };
  V.visitors = function () {
    return api('sessions', sessQ).then(function (d) {
      var html = '<div class="card"><div class="toolbar">' +
        '<input type="search" id="sq" placeholder="Search page, source or visitor ID" value="' + esc(sessQ.q) + '">' +
        '<label><input type="checkbox" id="sc"' + (sessQ.conv ? ' checked' : '') + '> Only visits that became leads</label>' +
        '<label><input type="checkbox" id="sn"' + (sessQ['new'] ? ' checked' : '') + '> Only new visitors</label>' +
        '<span class="muted" style="margin-left:auto">' + num(d.total) + ' visits</span></div>' +
        table([
          { t: 'Started', f: function (r) { return esc(dt(r.started)); } },
          { t: 'Visitor', f: function (r) { return country(r.country) + '<br><span class="muted">' + esc(r.device + ' · ' + r.browser) + '</span>'; } },
          { t: 'Came from', f: function (r) { return chBadge(r.channel) + '<br><span class="muted">' + esc(r.source) + (r.utm_campaign ? ' · ' + esc(r.utm_campaign) : '') + '</span>'; } },
          { t: 'Journey', f: function (r) { return '<div class="journey path">' + esc(r.journey || r.landing) + '</div>'; } },
          { t: 'Pages', k: 'pageviews', n: 1 }, { t: 'Time', n: 1, f: function (r) { return dur(r.duration); } },
          { t: '', f: function (r) { return (r.converted == 1 ? '<span class="badge b-ok">Lead</span> ' : '') + (r.is_new == 1 ? '<span class="badge">New</span>' : '<span class="badge b-p">Returning</span>'); } }
        ], d.rows, { click: true }) +
        '<div class="pager">' + (d.page > 1 ? '<button class="btn ghost sm" id="pp">← Newer</button>' : '') + '<span class="muted">Page ' + d.page + ' of ' + Math.max(1, d.pages) + '</span>' + (d.page < d.pages ? '<button class="btn ghost sm" id="pn">Older →</button>' : '') + '</div></div>';
      view.innerHTML = html; bindSessionRows();
      $('#sq').addEventListener('change', function () { sessQ.q = this.value; sessQ.page = 1; V.visitors(); });
      $('#sc').addEventListener('change', function () { sessQ.conv = this.checked ? '1' : ''; sessQ.page = 1; V.visitors(); });
      $('#sn').addEventListener('change', function () { sessQ['new'] = this.checked ? '1' : ''; sessQ.page = 1; V.visitors(); });
      if ($('#pp')) $('#pp').onclick = function () { sessQ.page--; V.visitors(); };
      if ($('#pn')) $('#pn').onclick = function () { sessQ.page++; V.visitors(); };
    });
  };
  function bindSessionRows() { view.querySelectorAll('tr.click').forEach(function (tr) { tr.addEventListener('click', function () { openSession(tr.dataset.id); }); }); }

  function openSession(id) {
    api('session', { id: id }).then(function (d) {
      if (d.error) { toast('Visit not found'); return; }
      var s = d.s;
      var items = d.views.map(function (v) { return { ts: +v.ts, html: '<b>Viewed <span class="path">' + esc(v.path) + '</span></b><br><small>' + esc(v.title) + '</small><br><small>Stayed ' + dur(v.duration) + ' · scrolled ' + v.scroll + '%</small>' }; })
        .concat(d.events.map(function (e) { return { ts: +e.ts, ev: 1, html: '<b>' + esc(e.name.replace(/_/g, ' ')) + '</b>' + (e.label ? '<br><small>' + esc(e.label) + '</small>' : '') }; }))
        .sort(function (a, b) { return a.ts - b.ts || (a.ev || 0) - (b.ev || 0); });
      drawer('<div class="dhead"><div><h2>' + country(s.country) + ' visitor</h2><span class="muted">' + esc(dt(s.started)) + ' · ' + (s.is_new == 1 ? 'first visit' : 'returning visitor') + (s.converted == 1 ? ' · <span class="badge b-ok">Became a lead</span>' : '') + '</span></div><button class="x" type="button" aria-label="Close">×</button></div>' +
        '<dl class="facts">' + [['Came from', chBadge(s.channel) + ' ' + esc(s.source)], ['Referrer', s.referrer ? '<span class="path">' + esc(s.referrer) + '</span>' : 'None (direct)'],
          ['Campaign', esc([s.utm_source, s.utm_medium, s.utm_campaign].filter(Boolean).join(' / ') || '–')], ['Landing page', '<span class="path">' + esc(s.landing) + '</span>'],
          ['Exit page', '<span class="path">' + esc(s.exit_path) + '</span>'], ['Pages · time', s.pageviews + ' pages · ' + dur(s.duration)],
          ['Device', esc(s.device + ' · ' + s.os + ' · ' + s.browser)], ['Screen', esc(s.screen || '–')], ['Language', esc(s.lang || '–')], ['Their time zone', esc(s.tz || '–')],
          ['Visitor ID', '<span class="path">' + esc(s.visitor_id) + '</span>'], ['Total visits', d.visitor ? num(d.visitor.sessions) : '1']]
          .map(function (f) { return '<div><dt>' + f[0] + '</dt><dd>' + f[1] + '</dd></div>'; }).join('') + '</dl>' +
        '<h3 style="margin-bottom:12px">What they did</h3><div class="timeline">' + items.map(function (i) { return '<div class="tl' + (i.ev ? ' ev' : '') + '">' + i.html + '<br><small>' + esc(new Date(i.ts * 1000).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka' })) + '</small></div>'; }).join('') + '</div>' +
        (d.leads.length ? '<h3 style="margin:18px 0 8px">Leads from this visitor</h3>' + d.leads.map(function (l) { return '<p>' + statusBadge(l.status) + ' ' + esc(l.store) + ' · ' + esc(dt(l.ts)) + '</p>'; }).join('') : '') +
        (d.other.length ? '<h3 style="margin:18px 0 8px">Their other visits</h3>' + table([
          { t: 'When', f: function (r) { return esc(dt(r.started)); } }, { t: 'From', f: function (r) { return chBadge(r.channel) + ' ' + esc(r.source); } },
          { t: 'Pages', k: 'pageviews', n: 1 }, { t: 'Time', n: 1, f: function (r) { return dur(r.duration); } }], d.other, { click: true }) : ''));
      $('.drawer').querySelectorAll('tr.click').forEach(function (tr) { tr.addEventListener('click', function () { openSession(tr.dataset.id); }); });
    });
  }

  V.geo = function () {
    return api('geo').then(function (d) {
      var total = d.countries.reduce(function (a, r) { return a + +r.sessions; }, 0);
      var lm = {}; d.leads.forEach(function (r) { lm[r.k] = +r.n; });
      view.innerHTML = '<div class="grid g3"><div class="span2">' + card('Visitors by country', table([
        { t: 'Country', f: function (r) { return '<span class="brow click" style="padding:0" data-f="country" data-v="' + esc(r.k) + '">' + country(r.k) + '</span>'; } },
        { t: 'Visitors', k: 'visitors', n: 1 }, { t: 'Sessions', k: 'sessions', n: 1 }, { t: 'Share', n: 1, f: function (r) { return pct(r.sessions, total); } },
        { t: 'Avg time', n: 1, f: function (r) { return dur(r.avg_time); } }, { t: 'Bounce', n: 1, f: function (r) { return r.bounce + '%'; } },
        { t: 'Leads', n: 1, f: function (r) { return num(lm[r.k] || 0); } }
      ], d.countries), '', 'click a country to filter every report') + '</div>' +
        card('Share of visits', bars(d.countries.slice(0, 12), { v: 'sessions', label: function (r) { return country(r.k); }, fmt: function (v) { return pct(v, total); }, filter: 'country' })) + '</div>' +
        '<div class="grid g2">' + card('Visitor time zones', bars(d.timezones), '', 'from their browser') + card('Browser languages', bars(d.langs)) + '</div>' +
        '<p class="note">Country is looked up from the visitor\'s IP address using a database bundled with your site (IP data © NRO, CC BY 4.0). Raw visitor IPs are not stored in analytics.</p>';
    });
  };

  V.tech = function () {
    return api('tech').then(function (d) {
      var t = function (rows, name) { return table([{ t: name, f: function (r) { return esc(r.k); } }, { t: 'Sessions', k: 'n', n: 1 }, { t: 'Avg time', n: 1, f: function (r) { return dur(r.avg_time); } }, { t: 'Leads', k: 'conversions', n: 1 }], rows); };
      view.innerHTML = '<div class="grid g2">' + card('Device type', bars(d.device, { filter: 'device' })) + card('New vs returning', t(d.newret, 'Visitor')) + '</div>' +
        '<div class="grid g3">' + card('Browser', t(d.browser, 'Browser')) + card('Operating system', t(d.os, 'OS')) + card('Screen size', t(d.screen, 'Screen')) + '</div>';
    });
  };

  V.time = function () {
    return api('time').then(function (d) {
      var hm = {}, max = 1; d.heat.forEach(function (r) { hm[r.d + '-' + r.h] = +r.n; if (+r.n > max) max = +r.n; });
      var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      var heat = '<div class="heat"><span></span>' + Array.from({ length: 24 }, function (_, h) { return '<div class="hh">' + (h % 3 === 0 ? h : '') + '</div>'; }).join('');
      days.forEach(function (dn, di) {
        heat += '<span>' + dn + '</span>' + Array.from({ length: 24 }, function (_, h) { var v = hm[di + '-' + h] || 0; return '<div title="' + dn + ' ' + h + ':00 – ' + v + ' visits" style="background:' + (v ? 'rgba(143,0,255,' + (0.12 + 0.88 * v / max).toFixed(2) + ')' : '') + '"></div>'; }).join('');
      });
      heat += '</div>';
      view.innerHTML = card('When visitors arrive', heat, '', 'day and hour, Dhaka time') +
        '<div class="grid g3" style="margin-top:14px">' + card('Time on site', bars(d.duration)) + card('Pages per visit', bars(d.depth, { label: function (r) { return esc(r.k) + ' page' + (r.k === '1' ? '' : 's'); } })) +
        card('Visits per visitor', bars(d.freq, { label: function (r) { return esc(r.k) + ' visit' + (r.k === '1' ? '' : 's'); } })) + '</div>';
    });
  };

  function sourcesTable(rows, first) {
    return table([
      { t: first, f: function (r) { return r.channel !== undefined && first === 'Source' ? chBadge(r.channel) + ' ' + esc(r.k) : (first === 'Channel' ? '<span class="brow click" style="padding:0" data-f="channel" data-v="' + esc(r.k) + '">' + chBadge(r.k) + '</span>' : esc(r.k)); } },
      { t: 'Visitors', k: 'visitors', n: 1 }, { t: 'Sessions', k: 'sessions', n: 1 }, { t: 'Pages / visit', k: 'pps', n: 1 },
      { t: 'Avg time', n: 1, f: function (r) { return dur(r.avg_time); } }, { t: 'Bounce', n: 1, f: function (r) { return r.bounce + '%'; } },
      { t: 'Leads', k: 'conversions', n: 1 }, { t: 'Conv.', n: 1, f: function (r) { return pct(r.conversions, r.sessions); } }
    ], rows);
  }
  V.sources = function () {
    return api('sources').then(function (d) {
      view.innerHTML = card('Channels', sourcesTable(d.channels, 'Channel'), '', 'click a channel to filter') +
        '<div style="height:14px"></div>' + card('Sources', sourcesTable(d.sources, 'Source')) +
        '<div class="grid g2" style="margin-top:14px">' + card('Referring websites', bars(d.referrers, { v: 'sessions' })) + card('Exact referring pages', bars(d.full_refs, { label: function (r) { return '<span class="path">' + esc(r.k) + '</span>'; } })) + '</div>';
    });
  };
  V.ai = function () {
    return api('sources').then(function (d) {
      var tot = d.ai.reduce(function (a, r) { return a + +r.sessions; }, 0);
      view.innerHTML = '<div class="kpis"><div class="card kpi hi"><div class="l">Visits from AI assistants</div><div class="v">' + num(tot) + '</div><span class="d" style="color:#c9bfd4">in the selected dates</span></div>' +
        '<div class="card kpi"><div class="l">Leads from AI</div><div class="v">' + num(d.ai.reduce(function (a, r) { return a + +r.conversions; }, 0)) + '</div></div>' +
        '<div class="card kpi"><div class="l">AI tools sending visits</div><div class="v">' + d.ai.length + '</div></div>' +
        '<div class="card kpi"><div class="l">Share of all visits</div><div class="v">' + pct(tot, d.channels.reduce(function (a, r) { return a + +r.sessions; }, 0)) + '</div></div></div>' +
        card('ChatGPT, Perplexity, Claude, Gemini, Copilot and more', d.ai.length ? sourcesTable(d.ai, 'AI assistant') : '<p class="empty">No visits from AI assistants yet. When ChatGPT, Perplexity, Claude, Gemini or Copilot link to your site, they will show up here.</p>') +
        '<p class="note">An AI visit is counted when someone clicks a link to your site inside an AI assistant. Some AI apps hide the referrer, so those visits appear as Direct.</p>';
    });
  };
  V.campaigns = function () {
    return api('sources').then(function (d) {
      view.innerHTML = card('UTM campaigns', table([
        { t: 'Source', k: 'utm_source' }, { t: 'Medium', k: 'utm_medium' }, { t: 'Campaign', k: 'utm_campaign' }, { t: 'Content', k: 'utm_content' }, { t: 'Term', k: 'utm_term' },
        { t: 'Visitors', k: 'visitors', n: 1 }, { t: 'Sessions', k: 'sessions', n: 1 }, { t: 'Avg time', n: 1, f: function (r) { return dur(r.avg_time); } },
        { t: 'Leads', k: 'conversions', n: 1 }, { t: 'Conv.', n: 1, f: function (r) { return pct(r.conversions, r.sessions); } }
      ], d.campaigns)) +
        '<div class="card" style="margin-top:14px"><h2>Build a tracked link</h2><div class="toolbar">' +
        '<input id="ub" value="https://' + esc(location.host) + '/" style="flex:2;min-width:220px" aria-label="Page URL">' +
        '<input id="us" placeholder="utm_source e.g. linkedin" aria-label="utm_source"><input id="um" placeholder="utm_medium e.g. social" aria-label="utm_medium"><input id="uc" placeholder="utm_campaign e.g. dec_outreach" aria-label="utm_campaign"></div>' +
        '<div class="toolbar"><input id="uo" readonly style="flex:1;min-width:260px" aria-label="Tracked link"><button class="btn sm" id="ucp" type="button">Copy</button></div>' +
        '<p class="note">Use these links in LinkedIn posts, cold emails and ads so you can see exactly which one brings visitors and leads.</p></div>';
      var upd = function () {
        var u; try { u = new URL($('#ub').value); } catch (e) { $('#uo').value = ''; return; }
        [['utm_source', '#us'], ['utm_medium', '#um'], ['utm_campaign', '#uc']].forEach(function (x) { var v = $(x[1]).value.trim(); if (v) u.searchParams.set(x[0], v); else u.searchParams.delete(x[0]); });
        $('#uo').value = u.toString();
      };
      ['#ub', '#us', '#um', '#uc'].forEach(function (s) { $(s).addEventListener('input', upd); }); upd();
      $('#ucp').onclick = function () { navigator.clipboard.writeText($('#uo').value).then(function () { toast('Link copied'); }, function () { $('#uo').select(); }); };
    });
  };

  V.pages = function () {
    return api('pages').then(function (d) {
      view.innerHTML = card('All pages', table([
        { t: 'Page', f: function (r) { return '<span class="path">' + esc(r.path) + '</span><br><span class="muted">' + esc(r.title) + '</span>'; } },
        { t: 'Views', k: 'views', n: 1 }, { t: 'Visitors', k: 'visitors', n: 1 }, { t: 'Avg time', n: 1, f: function (r) { return dur(r.avg_time); } },
        { t: 'Avg scroll', n: 1, f: function (r) { return r.avg_scroll + '%'; } }, { t: 'Entrances', k: 'entrances', n: 1 }, { t: 'Exits', k: 'exits', n: 1 },
        { t: 'Exit rate', n: 1, f: function (r) { return pct(r.exits, r.views); } }
      ], d.rows)) +
        '<div class="grid g3" style="margin-top:14px">' +
        card('Landing pages', table([{ t: 'Page', f: function (r) { return '<span class="path">' + esc(r.k) + '</span>'; } }, { t: 'Visits', k: 'n', n: 1 }, { t: 'Bounce', n: 1, f: function (r) { return r.bounce + '%'; } }, { t: 'Leads', k: 'conv', n: 1 }], d.landing), '', 'first page seen') +
        card('Exit pages', bars(d.exits, { label: function (r) { return '<span class="path">' + esc(r.k) + '</span>'; } }), '', 'last page seen') +
        card('Page to page', d.flows.length ? '<div class="bars">' + d.flows.map(function (f) { return '<div class="brow"><span class="path">' + esc(f.f) + ' → ' + esc(f.t) + '</span><b>' + num(f.n) + '</b></div>'; }).join('') + '</div>' : '<p class="empty">No data yet</p>', '', 'where people go next') + '</div>';
    });
  };

  var EVN = { cta_click: 'Button clicks', nav_click: 'Menu & link clicks', outbound_click: 'Clicks to other sites', form_start: 'Started a form', form_field: 'Form choices', form_submit: 'Submitted a form', faq_open: 'Opened an FAQ', menu_open: 'Opened mobile menu' };
  V.events = function () {
    return api('events').then(function (d) {
      var groups = {}; d.labels.forEach(function (l) { (groups[l.name] = groups[l.name] || []).push(l); });
      view.innerHTML = '<div class="grid g3">' + card('All events', table([{ t: 'Event', f: function (r) { return esc(EVN[r.k] || r.k); } }, { t: 'Times', k: 'n', n: 1 }, { t: 'Visits', k: 'sessions', n: 1 }], d.names)) +
        ['cta_click', 'outbound_click'].map(function (k) { return card(EVN[k], bars(groups[k] || [])); }).join('') + '</div>' +
        '<div class="grid g3">' + ['form_field', 'faq_open', 'nav_click'].map(function (k) { return card(EVN[k], bars(groups[k] || [])); }).join('') + '</div>' +
        card('How far people scroll', table([{ t: 'Page', f: function (r) { return '<span class="path">' + esc(r.k) + '</span>'; } }, { t: 'Views', k: 'n', n: 1 }, { t: 'Avg', n: 1, f: function (r) { return r.avg + '%'; } },
          { t: '25%+', n: 1, f: function (r) { return pct(r.s25, r.n); } }, { t: '50%+', n: 1, f: function (r) { return pct(r.s50, r.n); } }, { t: '75%+', n: 1, f: function (r) { return pct(r.s75, r.n); } }, { t: '90%+', n: 1, f: function (r) { return pct(r.s90, r.n); } }], d.scroll));
    });
  };

  V.funnel = function () {
    return api('funnel').then(function (d) {
      var top = d.steps[0][1] || 1;
      view.innerHTML = card('From visit to lead', '<div class="funnel">' + d.steps.map(function (s, i) {
        var prev = i ? d.steps[i - 1][1] : s[1];
        return '<div class="fstep"><span>' + esc(s[0]) + '</span><div class="fbar"><i style="width:' + (s[1] / top * 100).toFixed(1) + '%"></i></div><span><b>' + num(s[1]) + '</b> <span class="muted">' + (i ? pct(s[1], prev) + ' of previous' : '') + '</span></span></div>';
      }).join('') + '</div><p class="note">' + num(d.more) + ' visits (' + pct(d.more, top) + ') looked at 2 or more pages. ' + num(d.pricing) + ' visits opened the Pricing page.</p>') +
        '<div class="grid g2" style="margin-top:14px">' +
        card('Conversion by channel', table([{ t: 'Channel', f: function (r) { return chBadge(r.k); } }, { t: 'Visits', k: 'sessions', n: 1 }, { t: 'Leads', k: 'conv', n: 1 }, { t: 'Rate', n: 1, f: function (r) { return pct(r.conv, r.sessions); } }], d.by_channel)) +
        card('Conversion by landing page', table([{ t: 'Landing page', f: function (r) { return '<span class="path">' + esc(r.k) + '</span>'; } }, { t: 'Visits', k: 'sessions', n: 1 }, { t: 'Leads', k: 'conv', n: 1 }, { t: 'Rate', n: 1, f: function (r) { return pct(r.conv, r.sessions); } }], d.by_landing)) + '</div>';
    });
  };

  V.settings = function () {
    return api('settings').then(function (d) {
      var ignored = false; try { ignored = localStorage.getItem('pp_ignore') === '1'; } catch (e) {}
      view.innerHTML = '<div class="grid g2">' +
        card('Change password', '<div class="form-row"><label for="cp">Current password</label><input id="cp" type="password" autocomplete="current-password"></div>' +
          '<div class="form-row"><label for="np">New password (10+ characters)</label><input id="np" type="password" autocomplete="new-password"></div><button class="btn" id="pw" type="button">Update password</button>') +
        card('Data', '<dl class="facts">' + [['Visitors', num(d.counts.visitors)], ['Visits', num(d.counts.sessions)], ['Page views', num(d.counts.pageviews)], ['Events', num(d.counts.events)], ['Leads', num(d.counts.leads)], ['Database size', (d.db_size / 1048576).toFixed(2) + ' MB'],
          ['Tracking since', d.first ? esc(dt(d.first)) : '–'], ['Country lookup', d.geo ? 'Installed' : 'Missing data/geo4.bin']].map(function (f) { return '<div><dt>' + f[0] + '</dt><dd>' + f[1] + '</dd></div>'; }).join('') + '</dl>' +
          '<div class="toolbar"><a class="btn sm" href="api.php?a=backup">Download full backup</a></div><p class="note" style="margin-bottom:14px">One file with all visitors, analytics and leads. Keep a copy before big updates.</p>' +
          '<div class="form-row"><label for="rd">Keep visitor analytics for (days)</label><input id="rd" type="number" min="30" max="3650" value="' + d.retention_days + '"></div><button class="btn ghost" id="rds" type="button">Save</button><p class="note">Leads are never deleted automatically.</p>') +
        card('Your own visits', '<p>Your visits are ' + (ignored ? '<b>not counted</b>' : '<b>counted</b>') + ' in this browser. Opening this dashboard turns counting off for this browser automatically. Open the dashboard once on your phone too.</p><div class="toolbar" style="margin-top:12px"><button class="btn ghost sm" id="ig" type="button">' + (ignored ? 'Count my visits again' : 'Stop counting my visits') + '</button></div>') +
        card('Reset analytics', '<p>Deletes all visitors, visits, page views and events. Leads are kept. This cannot be undone.</p><div class="toolbar" style="margin-top:12px"><input id="rc" placeholder="Type DELETE"><button class="btn danger sm" id="rs" type="button">Reset</button></div>') + '</div>' +
        '<p class="note">IP-to-country data © Number Resource Organization (NRO), CC BY 4.0, via ip-location-db. PHP ' + esc(d.php) + '.</p>';
      $('#pw').onclick = function () { post('settings_save', { current_password: $('#cp').value, new_password: $('#np').value }).then(function (x) { toast(x.ok ? 'Password updated' : x.error); if (x.ok) { $('#cp').value = $('#np').value = ''; } }); };
      $('#rds').onclick = function () { post('settings_save', { retention_days: $('#rd').value }).then(function (x) { toast(x.ok ? 'Saved' : x.error); }); };
      $('#ig').onclick = function () { try { if (ignored) localStorage.removeItem('pp_ignore'); else localStorage.setItem('pp_ignore', '1'); } catch (e) {} V.settings(); };
      $('#rs').onclick = function () { post('reset_analytics', { confirm: $('#rc').value }).then(function (x) { toast(x.ok ? 'Analytics reset' : x.error); }); };
    });
  };

  // ---------- drawer ----------
  function drawer(html) {
    var bg = $('.drawer-bg') || document.body.appendChild(Object.assign(document.createElement('div'), { className: 'drawer-bg' }));
    var d = $('.drawer') || document.body.appendChild(Object.assign(document.createElement('div'), { className: 'drawer' }));
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    d.innerHTML = html; d.scrollTop = 0;
    requestAnimationFrame(function () { bg.classList.add('open'); d.classList.add('open'); });
    bg.onclick = closeDrawer; d.querySelector('.x').onclick = closeDrawer;
    d.querySelector('.x').focus();
  }
  function closeDrawer() { var d = $('.drawer'), b = $('.drawer-bg'); if (d) d.classList.remove('open'); if (b) b.classList.remove('open'); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });

  // ---------- router ----------
  var SUBS = {
    overview: 'How your site is doing', realtime: 'People on your site right now', leads: 'Everyone who asked for a free check',
    visitors: 'Every visit, where it came from and the pages it went through', geo: 'Which countries your visitors come from',
    tech: 'Devices, browsers and screens', time: 'When people visit and how long they stay', sources: 'Where your visitors come from',
    ai: 'Visits sent by AI assistants', campaigns: 'Results of your tracked links', pages: 'How each page performs',
    events: 'What people click and how far they scroll', funnel: 'Where visitors drop off before becoming leads', settings: 'Password, data and privacy'
  };
  function route() {
    clearInterval(timer);
    var v = location.hash.slice(1) || 'overview';
    if (!V[v]) v = 'overview';
    renderMenu(v, newLeadCount);
    $('#title').textContent = TITLES[v] || 'Overview';
    $('#subtitle').textContent = SUBS[v] || '';
    var noRange = v === 'realtime' || v === 'settings';
    $('#controls').style.visibility = noRange ? 'hidden' : '';
    $('#filters').style.display = noRange || v === 'leads' ? 'none' : '';
    view.innerHTML = '<p class="empty">Loading…</p>';
    V[v]().catch(function (e) { if (e.message !== 'auth') view.innerHTML = '<p class="empty">Could not load data. Check that PHP SQLite is enabled on your hosting.</p>'; });
    closeDrawer();
  }
  window.addEventListener('hashchange', route);
  setRange('7d'); renderFilters(); route();
})();
