// live.js: shared by every page. Polls data/results.json (this site) and data/status.json (the `status` branch) every
// 60 s while the tab is visible, re-renders only when the data changed, backs off up to 5 min on errors, and shows
// "live · updated Xs ago" / "reconnecting…". No server, no websockets.
(function () {
  'use strict';
  var REPO = 'Burke9077/agent-model-bench';
  var ST_API = 'https://api.github.com/repos/' + REPO + '/contents/data/status.json?ref=status';
  var ST_RAW = 'https://raw.githubusercontent.com/' + REPO + '/status/data/status.json';
  var RES = 'data/results.json';
  var POLL = 60000, MAXB = 300000;
  var page = document.body.getAttribute('data-page');
  var etag = {}, text = {}, okAt = 0, fails = 0, apiOffUntil = 0, timer = null, lastPoll = 0;
  var J = null, S = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function tt(inner, tip, cls) {
    return '<span class="' + (cls || 'tt') + '" tabindex="0">' + inner + '<span class="tip" role="tooltip">' + esc(tip) + '</span></span>';
  }

  // ---- task popovers: click/tap toggles, hover opens, Escape or click outside closes ----
  function popovers() {
    var btns = document.querySelectorAll('button.tp');
    function set(b, open) {
      var p = document.getElementById(b.getAttribute('aria-controls'));
      if (!p) return;
      b.setAttribute('aria-expanded', open ? 'true' : 'false'); p.hidden = !open;
    }
    function closeAll(except) { btns.forEach(function (b) { if (b !== except) { b._pin = false; set(b, false); } }); }
    btns.forEach(function (b) {
      var th = b.closest('th'), t = null;
      b.addEventListener('click', function (e) {
        e.stopPropagation(); var open = b.getAttribute('aria-expanded') !== 'true' || !b._pin;
        closeAll(b); b._pin = open; set(b, open);
      });
      th.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'mouse') return; clearTimeout(t); closeAll(b); set(b, true); });
      th.addEventListener('pointerleave', function (e) { if (e.pointerType !== 'mouse') return; t = setTimeout(function () { if (!b._pin) set(b, false); }, 250); });
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.pop')) closeAll(null); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      btns.forEach(function (b) { if (b.getAttribute('aria-expanded') === 'true') { b._pin = false; set(b, false); b.focus(); } });
    });
  }

  // ---- results table (same markup as the static render in sitegen.py) ----
  function cellHtml(c, tips) {
    var o;
    if ((c.state === 'pass' || c.state === 'fail' || c.state === 'dq') && tips[c.o]) o = tt(esc(c.o), tips[c.o], 'tt o');
    else if (c.state === 'gated') o = tt(esc(c.o), tips.gated, 'tt o');
    else o = '<span class="o">' + esc(c.o) + '</span>';
    var s = c.s ? '<span class="s">' + esc(c.s) + '</span>' : '';
    var k = '';
    if (c.k && c.k.length) k = '<span class="k">' + c.k.map(function (p) { return tt(esc(p.text), tips[p.tip], 'tt'); }).join(' · ') + '</span>';
    return '<td class="cell c-' + esc(c.state) + '" data-task="' + esc(c.task) + '">' + o + s + k + '</td>';
  }
  function rowHtml(r) {
    var pill = '';
    if (r.setting_pill) pill = r.setting_tip ? tt(esc(r.setting_pill), J.tips[r.setting_tip], 'tt pill setting')
                                             : '<span class="pill setting">' + esc(r.setting_pill) + '</span>';
    var rt = J.routes[r.route];
    var via = tt('<span class="via">via</span> ' + esc(rt.name), rt.tip, 'tt pill r-' + esc(r.route));
    return '<tr data-match="' + esc(r.match) + '"><td class="model"><span class="mname">' + esc(r.model) + '</span> ' +
      pill + ' ' + via + '</td>' + r.cells.map(function (c) { return cellHtml(c, J.tips); }).join('') + '</tr>';
  }
  function renderTable() {
    var tb = document.getElementById('tb'); if (!tb || !J) return;
    var h = [];
    J.groups.forEach(function (g) {
      h.push('<tr class="grp"><td colspan="' + (1 + J.tasks.length) + '">' + esc(g.name) + '</td></tr>');
      g.rows.forEach(function (r) { h.push(rowHtml(r)); });
    });
    tb.innerHTML = h.join('\n');
    var a = document.getElementById('npass'), b = document.getElementById('nq');
    if (a) a.textContent = J.npass; if (b) b.textContent = J.nqueued;
    markRunning();
  }

  // ---- running-now strip ----
  function taskLabel(id) {
    if (J) for (var i = 0; i < J.tasks.length; i++) if (J.tasks[i].id === id) return J.tasks[i].label + ' ' + J.tasks[i].name;
    return id;
  }
  function dur(ms) {
    var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    s = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function ago(ms) {
    var s = Math.round(ms / 1000);
    if (s < 90) return s + ' s ago'; if (s < 5400) return Math.round(s / 60) + ' min ago';
    return Math.round(s / 3600) + ' h ago';
  }
  function renderStrip() {
    var el = document.getElementById('running'); if (!el) return;
    if (!S) { el.hidden = true; return; }
    var run = S.running || [], now = Date.now();
    var recent = (S.recent || []).filter(function (r) { return r.end && now - Date.parse(r.end) < 6 * 3600e3; }).slice(0, 4);
    var h = '<h2>Running now</h2>';
    if (!run.length) h += '<div class="idle">No runs in progress.</div>';
    else h += '<ul>' + run.map(function (r) {
      return '<li><b>' + esc(r.model) + '</b>' + (r.setting && r.setting !== 'default' ? ' ' + esc(r.setting) : '') +
        ' <span class="via-t">via ' + esc(r.route) + '</span> · ' + esc(taskLabel(r.task)) +
        ' · <span class="clock" data-start="' + esc(r.start) + '">' + dur(now - Date.parse(r.start)) + '</span>' +
        ' · $' + Number(r.spend_usd || 0).toFixed(2) + ' so far · ' + (r.compactions || 0) + ' compaction' +
        (r.compactions === 1 ? '' : 's') + '</li>';
    }).join('') + '</ul>';
    if (recent.length) h += '<div class="done">Finished: ' + recent.map(function (r) {
      return esc(r.model) + ' ' + esc((taskLabel(r.task) || '').split(' ')[0]) + ' ' + esc(r.outcome) + ' (' + ago(now - Date.parse(r.end)) + ')';
    }).join(' · ') + '</div>';
    el.innerHTML = h; el.hidden = false;
    markRunning();
  }
  function markRunning() {
    if (!S || !J) return;
    (S.running || []).forEach(function (r) {
      var lab = taskLabel(r.task).split(' ')[0];
      var tr = document.querySelector('tr[data-match="' + (window.CSS && CSS.escape ? CSS.escape(r.model + '|' + r.setting + '|' + r.route) : '') + '"]');
      var td = tr && tr.querySelector('td[data-task="' + lab + '"]');
      if (td && !/c-(pass|fail|dq)/.test(td.className)) {
        td.className = 'cell c-running';
        td.innerHTML = '<span class="o">running</span><span class="s clock" data-start="' + esc(r.start) + '">' + dur(Date.now() - Date.parse(r.start)) + '</span>';
      }
    });
  }

  // ---- fetching ----
  function get(name, url, opt) {
    opt = opt || {};
    var h = {};
    if (opt.accept) h.Accept = opt.accept;
    if (opt.etag && etag[name]) h['If-None-Match'] = etag[name];
    return fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), {headers: h, cache: 'no-store'}).then(function (r) {
      if (opt.api) {
        var rem = r.headers.get('X-RateLimit-Remaining'), rst = r.headers.get('X-RateLimit-Reset');
        if (r.status === 403 || r.status === 429 || (rem !== null && +rem <= 2))
          apiOffUntil = rst ? +rst * 1000 : Date.now() + 15 * 60e3;
      }
      if (r.status === 304) return null;
      if (r.status === 404 && opt.missingOk) return '{"running":[],"recent":[]}';
      if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
      if (opt.etag) etag[name] = r.headers.get('ETag');
      return r.text();
    }).then(function (t) {
      if (t == null || t === text[name]) return null;   // unchanged: no re-render
      text[name] = t; return JSON.parse(t);
    });
  }
  function getStatus() {
    if (Date.now() >= apiOffUntil)
      return get('st-api', ST_API, {accept: 'application/vnd.github.raw+json', etag: true, api: true, missingOk: true})
        .catch(function (e) { if (e.status === 403 || e.status === 429) return get('st-raw', ST_RAW, {missingOk: true}); throw e; });
    return get('st-raw', ST_RAW, {missingOk: true});
  }
  function poll() {
    clearTimeout(timer); lastPoll = Date.now();
    Promise.all([get('res', RES, {etag: true}), getStatus()]).then(function (v) {
      if (v[0]) { J = v[0]; if (page === 'results') renderTable(); }
      if (v[1]) { S = v[1]; renderStrip(); }
      okAt = Date.now(); fails = 0; schedule(POLL); tick();
    }).catch(function () {
      fails++; schedule(Math.min(MAXB, POLL * Math.pow(2, fails))); tick();
    });
  }
  function schedule(ms) { clearTimeout(timer); if (!document.hidden) timer = setTimeout(poll, ms); }
  function tick() {
    var el = document.getElementById('live');
    if (el) {
      if (fails) { el.className = 'live retry'; el.textContent = 'reconnecting…'; }
      else if (okAt) { el.className = 'live on'; el.textContent = 'live · updated ' + Math.round((Date.now() - okAt) / 1000) + 's ago'; }
    }
    document.querySelectorAll('.clock[data-start]').forEach(function (c) { c.textContent = dur(Date.now() - Date.parse(c.getAttribute('data-start'))); });
  }

  popovers();
  if (location.protocol === 'file:') {   // static render (image export): no polling; report the page height
    document.body.setAttribute('data-h', document.documentElement.scrollHeight); return;
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) clearTimeout(timer);
    else if (Date.now() - lastPoll >= POLL || fails) poll(); else schedule(POLL - (Date.now() - lastPoll));
  });
  setInterval(tick, 1000);
  poll();
})();
