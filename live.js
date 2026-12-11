// live.js: shared by every page. Polls only the small data/status.json (on the `status` branch; GitHub API with a
// conditional request, raw.githubusercontent.com once the visitor's API allowance runs low): every 75 s while a run
// is in progress, every 5 min when nothing runs, never while the tab is hidden. results.json is fetched once at load
// and again only when status.json says a newer copy is live on Pages (its "results" stamp). Between fetches the page
// overlays status onto the table: running / re-running cells with a local clock, finished runs at once (before the
// results rebuild lands), temporary rows for runs that have no row yet, stale runs (no update for 10 min).
// The Live page (live.html) shows live-task entries (round "live": level, role, the label and the public 12-hex board
// id, allow-listed counts and a short sanitized feed tail), patches its server-rendered cards in place on every poll,
// opens a task's detail drawer from live.html#<id12>, and swaps in a fresh copy of its main block when the stamp moves on; the other pages show replay entries only, plus one
// pointer line to the Live page. No server, no websockets, no third-party service.
(function () {
  'use strict';
  var REPO = 'Burke9077/agent-model-bench';
  var ST_API = 'https://api.github.com/repos/' + REPO + '/contents/data/status.json?ref=status';
  var ST_RAW = 'https://raw.githubusercontent.com/' + REPO + '/status/data/status.json';
  var RES = 'data/results.json';
  var API_KEEP = 5;   // leave a few API calls of the visitor's hourly allowance unused
  var POLL_RUN = 75000, POLL_IDLE = 300000, MAXB = 600000, STALE = 600000;
  var page = document.body.getAttribute('data-page');
  var etag = {}, text = {}, okAt = 0, fails = 0, apiOffUntil = 0, timer = null, lastPoll = 0, nextIn = POLL_RUN;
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
    if (c.tip && tips[c.tip]) o = tt(esc(c.o), tips[c.tip], 'tt o');
    else if ((c.state === 'pass' || c.state === 'fail' || c.state === 'dq') && tips[c.o]) o = tt(esc(c.o), tips[c.o], 'tt o');
    else if (c.state === 'gated') o = tt(esc(c.o), tips.gated, 'tt o');
    else o = '<span class="o">' + esc(c.o) + '</span>';
    var s = (c.s || c.nudges) ? '<span class="s">' + esc(c.s || '') + nudgeHtml(c.nudges, tips) + '</span>' : '';
    var k = '';
    if (c.k && c.k.length) k = '<span class="k">' + c.k.map(function (p) { return tt(esc(p.text), tips[p.tip], 'tt'); }).join(' · ') + '</span>';
    if (c.pre) k += c.pre_q ? tt('pre-sandbox · re-run queued', tips.pre, 'tt pre') : tt('pre-sandbox', tips.prenorerun, 'tt pre pre-no');
    return '<td class="cell c-' + esc(c.state) + '" data-task="' + esc(c.task) + '">' + o + s + k + '</td>';
  }
  // mirror sitegen.nudge_html / nsum_html
  function nudgeHtml(n, tips) {
    if (!n) return '';
    var w = n + ' nudge' + (n === 1 ? '' : 's');
    return ' ' + tt('· ' + w, w + ' in this run. ' + (tips.nudges || ''), 'tt nd');
  }
  function nsumHtml(ns, tips) {
    if (!ns) return '';
    var txt = ns.passes ? 'unprompted ' + ns.unprompted + '/' + ns.passes : ns.total + ' nudge' + (ns.total === 1 ? '' : 's');
    var tip = 'Passes with no nudge: ' + ns.unprompted + ' of ' + ns.passes + '. Nudges over this row\'s ' + ns.runs + ' run' +
      (ns.runs === 1 ? '' : 's') + ': ' + ns.total + ' in total. ' + (tips.nudges || '');
    return ' ' + tt(esc(txt), tip, 'tt nsum');
  }
  function rowHtml(r) {
    var pill = '';
    if (r.setting_pill) pill = r.setting_tip ? tt(esc(r.setting_pill), J.tips[r.setting_tip], 'tt pill setting')
                                             : '<span class="pill setting">' + esc(r.setting_pill) + '</span>';
    if (r.role === 'setting' && J.tips.setrow) pill += ' ' + tt('setting comparison', J.tips.setrow, 'tt pill role');
    if (r.lifecycle && r.lifecycle.text) pill += ' ' + tt(esc(r.lifecycle.text), J.tips[r.lifecycle.tip] || '', 'tt pill life l-' + esc(r.lifecycle.kind));
    var rt = J.routes[r.route];
    var via = tt('<span class="via">via</span> ' + esc(rt.name), rt.tip, 'tt pill r-' + esc(r.route));
    return '<tr data-match="' + esc(r.match) + '"' + (r.role === 'setting' ? ' class="setrow"' : '') + '><td class="model"><span class="mname">' + esc(r.model) + '</span> ' +
      pill + ' ' + via + nsumHtml(r.nudge_sum, J.tips) + '</td>' + r.cells.map(function (c) { return cellHtml(c, J.tips); }).join('') + '</tr>';
  }
  function renderTable() {
    var tb = document.getElementById('tb'); if (!tb || !J) return;
    var h = [], open = !!tb.querySelector('.archt[aria-expanded="true"]');
    J.groups.forEach(function (g) {
      if (g.archived) {
        h.push('<tr class="grp arch-h"><td colspan="' + (1 + J.tasks.length) + '"><button type="button" class="archt" aria-expanded="' +
               open + '">' + esc(g.name) + ' (' + g.rows.length + ')</button></td></tr>');
        g.rows.forEach(function (r) { h.push(rowHtml(r).replace('<tr ', '<tr' + (open ? '' : ' hidden') + ' data-arch="1" ')); });
        return;
      }
      h.push('<tr class="grp"><td colspan="' + (1 + J.tasks.length) + '">' + esc(g.name) + '</td></tr>');
      g.rows.forEach(function (r) { h.push(rowHtml(r)); });
    });
    tb.innerHTML = h.join('\n');
    var a = document.getElementById('npass'), b = document.getElementById('nq');
    if (a) a.textContent = J.npass; if (b) b.textContent = J.nqueued;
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
  function durm(ms) {   // same style as livegen.tmin: 7 min / 2 h 05 min
    var m = Math.max(0, Math.floor(ms / 60000));
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60 < 10 ? '0' : '') + m % 60 + ' min';
  }
  function ago(ms) {
    var s = Math.round(ms / 1000);
    if (s < 90) return s + ' s ago'; if (s < 5400) return Math.round(s / 60) + ' min ago';
    return Math.round(s / 3600) + ' h ago';
  }
  function staleText(upd) {
    var m = (Date.now() - Date.parse(upd)) / 60000;
    return upd && m * 60000 > STALE ? 'no update for ' + Math.round(m) + ' min' : '';
  }
  // Context bar: current context vs the model's limit, a tick at the compaction trigger. Needs context_tokens and
  // context_limit (the runner's optional status fields); without them nothing is drawn.
  function kt(n) { return n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : Math.round(n / 1000) + 'k'; }
  function ctxBar(r) {
    var c = +r.context_tokens, lim = +r.context_limit, trg = +r.compaction_trigger;
    if (!(c > 0 && lim > 0)) return '';
    var ref = trg > 0 ? trg : lim, f = c / ref, lvl = f >= 0.9 ? 'hot' : f >= 0.7 ? 'warn' : 'ok';
    var fill = Math.min(100, 100 * c / lim);
    var tip = kt(c) + ' of ' + kt(lim) + ' tokens' + (trg > 0 ? '; compacts at ~' + kt(trg) : '');
    var note = lvl === 'hot' ? ' (near compaction)' : lvl === 'warn' ? ' (' + Math.round(100 * f) + '% of compaction point)' : '';
    return ' · <span class="ctx ctx-' + lvl + '" title="' + esc(tip) + '">' +
      '<span class="ctxbar" role="meter" aria-valuemin="0" aria-valuemax="' + lim + '" aria-valuenow="' + c + '"' +
      ' aria-label="Context used: ' + esc(tip) + '"><span class="ctxfill" style="width:' + fill.toFixed(1) + '%"></span>' +
      (trg > 0 && trg < lim ? '<span class="ctxtick" style="left:' + (100 * trg / lim).toFixed(1) + '%"></span>' : '') +
      '</span> <span class="ctxt">context ' + kt(c) + '/' + kt(lim) + esc(note) + '</span></span>';
  }
  function isLive(r) { return r && r.round === 'live'; }
  function mine(list) { return (list || []).filter(function (r) { return page === 'live' ? isLive(r) : !isLive(r); }); }
  var ROLE = {first: 'first try', rescue: 'rescue', bailout: 'bailout', backstop: 'backstop'};
  var WHY = {stronger: 'picked as the cheapest model measured stronger than the failed one',
    'as-strong': 'no stronger model left: picked as the cheapest model measured as strong',
    'cheapest-different': 'picked as the cheapest model not yet tried on this task',
    'strongest-in-cap': 'picked as the strongest measured model not yet tried that fits the cost cap',
    learned: 'picked by a random draw weighted by past rescue results (models measured at least as strong as the failed one)'};
  function renderBanner() {
    var b = document.getElementById('pausebanner'); if (!b || !S || !S.flags) return;
    var t = [];
    if (S.flags['first-tries-paused']) t.push("New runs on Qwen Cloud and GitHub Copilot models are paused for now (first tries, or a rescue or bailout by one of them).");
    if (S.flags['bailouts-paused']) t.push("New runs on Anthropic API models are paused for now; a task that would go to one goes on to the next step instead.");
    if (t.length) { b.textContent = t.join(' '); b.hidden = false; }
  }
  // Live page: the running cards are rendered on the server (live.html); each poll patches them in place from the
  // status entries (match by board id, else by label): who works on it, $ so far, step/judge/nudge/compaction counts,
  // the context bar and staleness. A running entry with no card yet gets a small card until the next page build.
  // Only allow-listed status fields are used; the feed rows hold counts and fixed event types only.
  var STEPS = ['taken', 'model working', 'passed our judge', 'handed in', 'board verdict'];
  function lmoney(x) { x = +x || 0; return '$' + x.toFixed(x >= 0.995 ? 2 : x >= 0.0995 ? 3 : 4); }   // livegen.money
  function plural(n, w) { n = +n || 0; return n + ' ' + w + (n === 1 ? '' : 's'); }
  function workHtml(r) {
    var st = staleText(r.updated), run = !r.end;
    var cost = r.metered === false ? 'not metered' : lmoney(r.spend_usd) + (run ? ' so far' : '');
    var bits = ['<span class="sp">' + cost + '</span>'];
    if (r.steps != null) bits.push(plural(r.steps, 'step'));
    if (r.judge_calls != null) bits.push(plural(r.judge_calls, 'judge run') + (r.judge_calls ?
      ' (<b class="ok">' + (+r.judge_pass || 0) + ' ✓</b> <b class="no">' + (+r.judge_fail || 0) + ' ✕</b>)' : ''));
    if (r.nudges != null) bits.push(plural(r.nudges, 'nudge'));
    bits.push(plural(r.compactions, 'compaction'));
    if (WHY[r.why]) bits.push('<span class="muted">' + esc(WHY[r.why]) + '</span>');
    return '<div class="work" data-upd="' + esc(r.updated) + '"><div class="wh"><span class="role ro-' + esc(r.role) + '">' +
      esc(ROLE[r.role] || '') + '</span> <span class="mn">' + esc(r.model) + '</span>' +
      ' <span class="set">' + esc(r.setting || 'default') + '</span>' +
      ' <span class="muted">via ' + esc(r.route) + '</span> <span class="wst">' + (run ? '<b class="run">running</b> · <span class="clock" data-start="' +
      esc(r.start) + '">' + dur(Date.now() - Date.parse(r.start)) + '</span>' : '<b class="' + (r.outcome === 'PASS' ? 'ok' : 'no') +
      '">' + esc(r.outcome) + '</b>') + '</span></div><div class="wf">' + bits.join(' · ') + '</div>' +
      ctxBar(r).replace(/^ · /, '') + '<span class="stl">' + esc(st) + '</span></div>';
  }
  function setStep(ol, at) {
    if (!ol || +ol.getAttribute('data-at') === at) return;
    ol.setAttribute('data-at', at);
    Array.prototype.forEach.call(ol.children, function (li, i) {
      li.className = i < at ? 'dn' : i === at ? 'cur' : 'td';
      if (i >= at && STEPS[i]) li.textContent = STEPS[i];   // a new attempt: drop the old verdict or note
    });
  }
  function cardFor(r) {
    var box = document.querySelector('#running .rcs'); if (!box) return null;
    var c = (r.id && box.querySelector('.rc[data-id="' + cssq(r.id) + '"]')) || box.querySelector('.rc[data-label="' + cssq(r.task) + '"]');
    if (c) return c;
    c = document.createElement('article'); c.className = 'rc tmp';
    c.setAttribute('data-id', r.id || ''); c.setAttribute('data-label', r.task);
    var id = /^[0-9a-f]{12}$/.test(r.id || '') ? r.id : '';
    c.innerHTML = '<div class="rct"><span class="tid">' + esc(r.task) + '</span>' + (id ? ' <a class="og" href="https://opengoat.com/pnp/lemmas/og-' +
      id + '" rel="noopener">og-' + id + ' <span aria-hidden="true">↗</span></a>' : '') + '</div><div class="rtl">level ' + esc(r.level) +
      ' · new task: title, goal and feed appear with the next page update</div><ol class="stp" data-at="1">' +
      STEPS.map(function (s, i) { return '<li class="' + (i < 1 ? 'dn' : i === 1 ? 'cur' : 'td') + '">' + esc(s) + '</li>'; }).join('') +
      '</ol><div class="work"></div>';
    box.appendChild(c);
    return c;
  }
  function feedRow(e) {
    var w;
    if (e.k === 'step') {
      var tl = [], T = e.tools || {}, W = [['edit', 'edit', 'edits'], ['read', 'read', 'reads'], ['shell', 'shell command', 'shell commands'],
                                       ['other', 'other tool call', 'other tool calls']];
      W.forEach(function (x) { if (T[x[0]]) tl.push(T[x[0]] + ' ' + (T[x[0]] === 1 ? x[1] : x[2])); });
      w = esc('step ' + (+e.n || 0) + ': ' + (tl.length ? tl.join(', ') : 'thinking, no tool call')); e.c = 'st';
    } else if (e.k === 'judge') {
      w = 'judge run: <b class="' + (e.v === 'PASS' ? 'ok' : 'no') + '">' + (e.v === 'PASS' ? 'PASS' : 'FAIL') + '</b>' +
        (e.v !== 'PASS' && e.err != null ? ' (' + esc(plural(e.err, 'Lean error')) + ')' : ''); e.c = 'jd';
    } else if (e.k === 'nudge') { w = esc('nudge sent: round ' + (+e.n || 0) + ' starts'); e.c = 'nd'; }
    else if (e.k === 'compact') { w = 'context compacted'; e.c = 'cp'; }
    else if (e.k === 'start') { w = 'run started'; e.c = 'ss'; }
    else if (e.k === 'end') { w = 'run ended: <b>' + esc(e.o || '') + '</b>'; e.c = 'en'; }
    else return null;
    var t = new Date((+e.t || 0) * 1000).toISOString().slice(11, 19);
    return '<tr class="f-' + e.c + ' f-new" data-t="' + Math.floor(+e.t || 0) + '"><td class="ft">' + t + '</td><td class="fw">' + w +
      '</td><td class="fc">' + (e.ctx ? kt(+e.ctx) : '') + '</td><td class="fu">' + (e.usd != null ? lmoney(e.usd) : '') + '</td></tr>';
  }
  function feedAppend(r) {
    // the open detail of a running task: new events from the status tail go under the server-rendered rows
    if (!r.id) return;
    var sec = document.getElementById(r.id); if (!sec || !sec.classList.contains('tdet')) return;
    var tb = sec.querySelector('tbody.feed-live');
    if (!tb) {   // an attempt that started after the page was built: a block for it until the next build
      var atts = sec.querySelectorAll('.att'), prev = atts[atts.length - 1];
      if (!prev) return;
      prev.insertAdjacentHTML('afterend', '<div class="att"><h4>Attempt ' + (atts.length + 1) + '</h4><div class="work"></div>' +
        '<table class="feed"><thead><tr><th>UTC</th><th>what happened</th><th>context</th><th>$ so far</th></tr></thead>' +
        '<tbody class="feed-live"><tr><td colspan="4" class="muted">no steps yet</td></tr></tbody></table></div>');
      tb = sec.querySelector('tbody.feed-live');
    }
    var aw = tb.closest('.att').querySelector('.work'); if (aw) aw.outerHTML = workHtml(r);
    setStep(sec.querySelector('ol.stp'), 1);
    if (!r.feed_tail || !r.feed_tail.length) return;
    var last = 0;
    tb.querySelectorAll('tr[data-t]').forEach(function (tr) { last = Math.max(last, +tr.getAttribute('data-t') || 0); });
    var add = r.feed_tail.filter(function (e) { return Math.floor(+e.t || 0) > last; }).map(feedRow).filter(Boolean);
    if (!add.length) return;
    var empty = tb.querySelector('td[colspan]'); if (empty) empty.parentNode.remove();
    tb.insertAdjacentHTML('beforeend', add.join(''));
    setTimeout(function () { tb.querySelectorAll('tr.f-new').forEach(function (tr) { tr.classList.remove('f-new'); }); }, 4000);
  }
  function renderStrip() {
    if (page !== 'live') return renderStripOld();
    var el = document.getElementById('running'); if (!el || !S) return;
    var run = mine(S.running), now = Date.now();
    run.forEach(function (r) {
      var c = cardFor(r); if (!c) return;
      var w = c.querySelector('.work'); if (w) w.outerHTML = workHtml(r);
      setStep(c.querySelector('ol.stp'), 1);
      feedAppend(r);
    });
    var n = el.querySelector('.rnn');
    var open = el.querySelectorAll('.rcs .rc').length, wt = el.querySelectorAll('.rcs .rc.rc-wait').length;   // rc-wait: handed in, board decides
    if (n && run.length) n.textContent = Math.max(open - wt, run.length) + ' in work' + (wt ? ', ' + wt + ' waiting on the board verdict' : '') +
      ' · ' + run.length + ' model' + (run.length === 1 ? '' : 's') + ' working · updates about once a minute';
    var recent = mine(S.recent).filter(function (r) { return r.end && now - Date.parse(r.end) < 6 * 3600e3; }).slice(0, 3);
    var d = el.querySelector('.rcdone');
    if (d) d.innerHTML = recent.length ? 'Just finished: ' + recent.map(function (r) {
      return esc(r.task) + ' · ' + esc(ROLE[r.role] || '') + ' by ' + whoTxt(r) + ' <b class="' + (r.outcome === 'PASS' ? 'ok' : 'no') +
        '">' + esc(r.outcome) + '</b> ' + ago(now - Date.parse(r.end));
    }).join(' · ') : '';
  }
  // the per-task detail (live.html#<id12>): a drawer over the page; Escape, ✕ or a click outside closes it
  var lastFocus = null;
  function drawer() {
    var id = decodeURIComponent(location.hash.slice(1)), want = /^[0-9a-f]{12}$/.test(id) ? document.getElementById(id) : null;
    document.querySelectorAll('section.tdet.open').forEach(function (s) { if (s !== want) s.classList.remove('open'); });
    if (want && want.classList.contains('tdet')) {
      if (!want.classList.contains('open')) {
        lastFocus = document.activeElement; want.classList.add('open');
        var x = want.querySelector('.x'); if (x) x.focus({preventScroll: true});
      }
      document.body.classList.add('drawer');
    } else {
      document.body.classList.remove('drawer');
      if (lastFocus && lastFocus.focus) { lastFocus.focus({preventScroll: true}); lastFocus = null; }
    }
  }
  function closeDrawer() {
    if (!document.querySelector('section.tdet.open')) return;
    history.replaceState(null, '', location.pathname + location.search); drawer();
  }
  if (page === 'live') {
    window.addEventListener('hashchange', drawer);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest && t.closest('section.tdet.open .x')) { e.preventDefault(); closeDrawer(); return; }
      if (t.classList && t.classList.contains('tdet') && t.classList.contains('open')) closeDrawer();
    });
  }
  function renderStripOld() {
    var el = document.getElementById('running'); if (!el) return;
    if (!S) { el.hidden = true; return; }
    var run = mine(S.running), now = Date.now(), nlive = (S.running || []).filter(isLive).length;
    var recent = mine(S.recent).filter(function (r) { return r.end && now - Date.parse(r.end) < 6 * 3600e3; }).slice(0, 4);
    var h = '<h2>Running now</h2>';
    if (!run.length) h += '<div class="idle">' + (page === 'live' ? 'No live tasks running.' : 'No runs in progress.') + '</div>';
    else h += '<ul>' + run.map(function (r) {
      var st = staleText(r.updated);
      var what = isLive(r) ? 'L' + esc(r.level) + ' ' + esc(ROLE[r.role] || '') + ' · ' + esc(r.task) : esc(taskLabel(r.task));
      return '<li data-upd="' + esc(r.updated) + '"' + (st ? ' class="stale"' : '') + '><b>' + esc(r.model) + '</b>' +
        ' ' + esc(r.setting || 'default') +
        ' <span class="via-t">via ' + esc(r.route) + '</span> · ' + what +
        ' · <span class="clock" data-start="' + esc(r.start) + '">' + dur(now - Date.parse(r.start)) + '</span>' +
        (r.metered === false ? ' · not metered · ' : r.spend_usd == null ? ' · ' : ' · $' + Number(r.spend_usd).toFixed(2) + ' so far · ') +
        (r.compactions || 0) + ' compaction' + (r.compactions === 1 ? '' : 's') +
        (r.steps != null ? ' · ' + plural(r.steps, 'step') : '') + (r.judge_calls != null ? ' · ' + plural(r.judge_calls, 'judge run') +
          (r.judge_calls ? ' (' + (+r.judge_pass || 0) + ' ✓ ' + (+r.judge_fail || 0) + ' ✕)' : '') : '') + ctxBar(r) + '<span class="stl">' + esc(st) + '</span></li>';
    }).join('') + '</ul>';
    if (recent.length) h += '<div class="done">Finished: ' + recent.map(function (r) {
      return whoTxt(r) + ' ' + (isLive(r) ? esc(r.task) + ' ' + esc(ROLE[r.role] || '') : esc((taskLabel(r.task) || '').split(' ')[0])) +
        ' ' + esc(r.outcome) + ' (' + ago(now - Date.parse(r.end)) + ')';
    }).join(' · ') + '</div>';
    if (page !== 'live' && nlive) h += '<div class="ptr"><a href="live.html">' + nlive + ' live task' + (nlive === 1 ? '' : 's') +
      ' running → Live</a></div>';
    el.innerHTML = h; el.hidden = false;
  }

  // ---- status overlay on the table (results.json stays the source of truth once it has the run) ----
  var MAKERS = [['qwen', 'Alibaba (Qwen)'], ['deepseek', 'DeepSeek'], ['kimi', 'Moonshot (Kimi)'], ['glm', 'Zhipu (GLM)'],
                ['mai', 'Microsoft'], ['gpt', 'OpenAI'], ['claude', 'Anthropic'], ['gemini', 'Google'], ['grok', 'xAI']];
  var EFFORT = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
  function whoTxt(r) {   // a model is never named bare: setting and route always go with it
    var RTS = {'Anthropic API': 'API', 'GitHub Copilot': 'Copilot', 'Qwen Cloud': 'Qwen'};
    return esc(r.model) + ' (' + esc(r.setting || 'default') + (r.route ? ', ' + esc(RTS[r.route] || r.route) : '') + ')';
  }
  function settingPill(r) {
    var s = r.setting, m;
    if (!s || s === 'default') return ['effort: default', 'effort'];
    if (EFFORT.indexOf(s) >= 0) return ['effort: ' + s, 'effort'];
    if (s === 'no-variant') return ['effort: default', 'effort'];
    if ((m = /^think-(off|\d+k)$/.exec(s))) return ['thinking: ' + (m[1] === 'off' ? 'off' : m[1] + ' tokens'), 'think'];
    if ((m = /^ctx-(\d+k)$/.exec(s))) return ['context: ' + m[1], 'ctx'];
    return [s, null];
  }
  function cssq(v) { return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'); }
  function rowFor(r) {
    var tb = document.getElementById('tb'); if (!tb) return null;
    var match = r.model + '|' + (r.setting || 'default') + '|' + r.route;
    var tr = tb.querySelector('tr[data-match="' + cssq(match) + '"]');
    if (tr) return tr;
    // no row yet (not in results.json, not queued): a temporary row in the maker's group, gone once results.json has it
    var rid = null; for (var k in J.routes) if (J.routes[k].name === r.route) rid = k;
    var gname = r.route === 'local GPU' ? null : 'Other';
    MAKERS.forEach(function (mk) { if (r.model.indexOf(mk[0]) === 0) gname = mk[1]; });
    var pill = settingPill(r), ph = '';
    if (pill) ph = pill[1] ? tt(esc(pill[0]), J.tips[pill[1]], 'tt pill setting') : '<span class="pill setting">' + esc(pill[0]) + '</span>';
    var via = rid ? tt('<span class="via">via</span> ' + esc(J.routes[rid].name), J.routes[rid].tip, 'tt pill r-' + esc(rid))
                  : '<span class="pill"><span class="via">via</span> ' + esc(r.route) + '</span>';
    tr = document.createElement('tr'); tr.className = 'tmp'; tr.setAttribute('data-match', match);
    tr.innerHTML = '<td class="model"><span class="mname">' + esc(r.model) + '</span> ' + ph + ' ' + via + '</td>' +
      J.tasks.map(function (t) { return '<td class="cell c-none" data-task="' + esc(t.label) + '"><span class="o">–</span></td>'; }).join('');
    var grps = tb.querySelectorAll('tr.grp'), g = null;
    for (var i = 0; i < grps.length; i++) {
      var n = grps[i].textContent.trim();
      if (gname ? n === gname : /^local gpu/i.test(n)) g = grps[i];
    }
    if (!g) {
      g = document.createElement('tr'); g.className = 'grp';
      g.innerHTML = '<td colspan="' + (1 + J.tasks.length) + '">' + esc(gname || 'Local GPU box') + '</td>';
      tb.appendChild(g); tb.appendChild(tr); return tr;
    }
    var at = g.nextElementSibling;
    while (at && !at.classList.contains('grp')) at = at.nextElementSibling;
    tb.insertBefore(tr, at);
    return tr;
  }
  function cellFor(r) {
    var tr = rowFor(r); if (!tr) return null;
    return tr.querySelector('td[data-task="' + cssq(taskLabel(r.task).split(' ')[0]) + '"]');
  }
  function money(c) { return c < 0.01 ? '$' + c.toFixed(3) : '$' + c.toFixed(2); }
  function overlay() {
    if (!S || !J || page !== 'results') return;
    // 1. finished runs that results.json does not include yet (it was generated before the run ended)
    mine(S.recent).forEach(function (r) {
      if (!r.end || !(r.end > J.generated)) return;
      var td = cellFor(r); if (!td) return;
      var st = /^DQ/.test(r.outcome) ? 'dq' : String(r.outcome).toLowerCase();
      td.className = 'cell c-' + st;
      td.innerHTML = tt(esc(r.outcome), J.tips[r.outcome] || '', 'tt o') +
        '<span class="s">' + ((Date.parse(r.end) - Date.parse(r.start)) / 60000).toFixed(1) + ' min · ' + money(Number(r.spend_usd || 0)) + '</span>' +
        '<span class="fresh">just finished · full row updating</span>';
    });
    // 2. runs in progress: running, or re-running over an earlier result (kept in small type until the new one lands)
    mine(S.running).forEach(function (r) {
      var td = cellFor(r); if (!td) return;
      var m = /c-(pass|fail|dq)/.exec(td.className), was = '';
      if (m) {
        var o = td.querySelector('.o'), s = td.querySelector('.s');
        if (s) { s = s.cloneNode(true); s.querySelectorAll('.tip').forEach(function (t) { t.remove(); }); }   // visible text only
        was = '<span class="was">was <b>' + esc(o && o.firstChild ? o.firstChild.textContent : '') + '</b>' + (s ? ' · ' + esc(s.textContent) : '') + '</span>';
      }
      var stl = staleText(r.updated);
      td.className = 'cell c-running' + (stl ? ' stale' : '');
      td.setAttribute('data-upd', r.updated || '');
      td.innerHTML = tt(m ? 're-running' : 'running', m ? J.tips.rerun : (J.tips.running || J.tips.rerun), 'tt o') +
        '<span class="s clock" data-start="' + esc(r.start) + '">' + dur(Date.now() - Date.parse(r.start)) + '</span>' +
        '<span class="k">' + (r.spend_usd == null ? '' : money(Number(r.spend_usd)) + ' so far · ') + (r.compactions || 0) + '×' +
        (r.steps != null ? ' · ' + r.steps + ' steps' : '') + (r.judge_calls != null ? ' · ' + r.judge_calls + ' judge' : '') + '</span>' + was +
        '<span class="stl">' + esc(stl) + '</span>';
    });
  }
  // Rounds block (Qualifier page): states follow the polled data, so they change without a new build
  function setSt(id, text, cls) {
    var e = document.getElementById(id); if (!e) return;
    e.textContent = text; e.className = 'st ' + cls;
  }
  function renderRounds() {
    if (!document.getElementById('r1st')) return;
    var run = (S && S.running) || [], fl = (S && S.flags) || {};
    var r1run = run.filter(function (r) { return !isLive(r); }).length, r2run = run.filter(isLive).length;
    if (J) setSt('r1st', J.nqueued || r1run ? 'in progress' : 'finished', J.nqueued || r1run ? 'st-run' : 'st-on');
    if (!S) return;
    if (r2run) setSt('r2st', 'active · ' + r2run + ' running', 'st-run');
    else if (fl['first-tries-paused'] && fl['bailouts-paused']) setSt('r2st', 'paused', 'st-plan');
    else setSt('r2st', 'idle · no task running', 'st-plan');
  }
  function render(table) {
    if (page === 'results' && J && (table || S)) { renderTable(); overlay(); }
    renderStrip(); renderBanner(); renderRounds();
  }

  // ---- Live page: swapping in a newer copy of the page's main block (rows open with <details>; no script needed) ----
  function liveBind() { renderBanner(); renderStrip(); drawer(); }
  function liveStamp() { var m = document.getElementById('livemain'); return m ? m.getAttribute('data-generated') : ''; }
  function refreshLive() {
    return get('live', 'live.html', {etag: true, raw: true}).then(function (h) {
      if (!h) return;
      var d = new DOMParser().parseFromString(h, 'text/html'), nm = d.getElementById('livemain'), om = document.getElementById('livemain');
      if (!nm || !om || !(nm.getAttribute('data-generated') > liveStamp())) return;
      var keep = Array.prototype.map.call(om.querySelectorAll('details[id][open]'), function (x) { return x.id; });   // folded lists stay open
      om.replaceWith(document.importNode(nm, true));
      keep.forEach(function (id) { var x = document.getElementById(id); if (x && x.tagName === 'DETAILS') x.open = true; });
      liveBind();
    }, function () { return null; });
  }

  // ---- fetching ----
  function get(name, url, opt) {
    // Every request carries a unique ?t= query (no cache on the way can answer with an old copy). With opt.etag the
    // request is conditional: an unchanged file costs a 304 with no body.
    opt = opt || {};
    var h = {};
    if (opt.accept) h.Accept = opt.accept;
    if (opt.etag && etag[name]) h['If-None-Match'] = etag[name];
    return fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), {headers: h, cache: 'no-store'}).then(function (r) {
      if (opt.api) {
        var rem = r.headers.get('X-RateLimit-Remaining'), rst = r.headers.get('X-RateLimit-Reset');
        if (r.status === 403 || r.status === 429 || (rem !== null && +rem <= API_KEEP))
          apiOffUntil = rst ? +rst * 1000 : Date.now() + 15 * 60e3;
      }
      if (r.status === 304) return null;
      if (r.status === 404 && opt.missingOk) return '{"running":[],"recent":[]}';
      if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
      if (opt.etag) etag[name] = r.headers.get('ETag');
      return r.text();
    }).then(function (t) {
      if (t == null || t === text[name]) return null;   // unchanged: no re-render
      text[name] = t; return opt.raw ? t : JSON.parse(t);
    });
  }
  // status.json lives on the `status` branch. The GitHub contents API sees a push at once; raw.githubusercontent.com
  // can lag a push by about 3 minutes even with a cache-busting query (measured), but has no rate limit. A visitor
  // who is not signed in may make 60 API requests an hour (a 304 counts too, measured), so the page uses the API until
  // only API_KEEP calls are left, then raw until the allowance resets. Polls never go backwards (older copies are
  // ignored), so mixing the two routes is safe.
  function getStatus() {
    if (Date.now() >= apiOffUntil)
      return get('st-api', ST_API, {accept: 'application/vnd.github.raw+json', etag: true, api: true, missingOk: true})
        .catch(function (e) { if (e.status === 403 || e.status === 429) return get('st-raw', ST_RAW, {missingOk: true}); throw e; });
    return get('st-raw', ST_RAW, {missingOk: true});
  }
  function needResults() { return !J || (S && S.results && S.results > J.generated); }
  function poll() {
    clearTimeout(timer); lastPoll = Date.now();
    getStatus().then(function (st) {
      if (st && !(S && S.updated && st.updated && st.updated < S.updated)) S = st; else st = null;
      if (page === 'live') {   // live.html carries its own data; results.json is not needed here
        if (S && S.results && S.results > liveStamp()) return refreshLive().then(function () { return [null, true]; });
        return [null, !!st];
      }
      if (!needResults()) return [null, !!st];
      return get('res', RES, {etag: true}).then(function (j) { if (j) J = j; return [j, !!st]; });
    }).then(function (v) {
      if (v[0] || v[1]) render(!!v[0]);
      okAt = Date.now(); fails = 0;
      nextIn = S && S.running && S.running.length ? POLL_RUN : POLL_IDLE;
      schedule(nextIn); tick();
    }).catch(function () {
      fails++; nextIn = Math.min(MAXB, POLL_RUN * Math.pow(2, fails)); schedule(nextIn); tick();
    });
  }
  function schedule(ms) { clearTimeout(timer); if (!document.hidden) timer = setTimeout(poll, ms); }
  function tick() {
    var el = document.getElementById('live');
    if (el) {
      if (fails) { el.className = 'live retry'; el.textContent = 'reconnecting…'; }
      else if (okAt) { el.className = 'live on'; el.textContent = 'live · checked ' + ago(Date.now() - okAt); }
    }
    document.querySelectorAll('.clock[data-start]').forEach(function (c) {
      var ms = Date.now() - Date.parse(c.getAttribute('data-start'));
      c.textContent = c.classList.contains('cm') ? durm(ms) : dur(ms);   // .cm: the task table's minute style
    });
    document.querySelectorAll('[data-upd]').forEach(function (c) {
      var st = staleText(c.getAttribute('data-upd')), l = c.querySelector('.stl');
      c.classList.toggle('stale', !!st); if (l && l.textContent !== st) l.textContent = st;
    });
  }

  popovers();
  document.addEventListener('click', function (e) {   // Qualifier: the collapsed Archived group
    var b = e.target.closest && e.target.closest('button.archt'); if (!b) return;
    var open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', open);
    document.querySelectorAll('tr[data-arch]').forEach(function (tr) { tr.hidden = !open; });
  });
  // title= hints on touch screens (no hover): a tap shows the text in a small bubble; tap anywhere else hides it
  var tipb = null;
  function hideTip() { if (tipb) { tipb.remove(); tipb = null; } }
  document.addEventListener('click', function (e) {
    if (!window.matchMedia || !matchMedia('(hover: none)').matches) return;
    var el = e.target.closest && e.target.closest('[title]:not(a)'), txt = el && el.getAttribute('title');
    hideTip(); if (!txt) return;
    tipb = document.createElement('div'); tipb.className = 'tipb'; tipb.setAttribute('role', 'tooltip'); tipb.textContent = txt;
    document.body.appendChild(tipb);
    var r = el.getBoundingClientRect(), w = tipb.offsetWidth, vw = document.documentElement.clientWidth;
    tipb.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + window.scrollX + 'px';
    tipb.style.top = r.bottom + 6 + window.scrollY + 'px';
  });
  window.addEventListener('scroll', hideTip, { passive: true });
  if (page === 'live') liveBind();
  if (location.protocol === 'file:') {   // static render (image export): no polling; report the page height
    document.body.setAttribute('data-h', document.documentElement.scrollHeight); return;
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) clearTimeout(timer);
    else if (Date.now() - lastPoll >= nextIn || fails) poll(); else schedule(nextIn - (Date.now() - lastPoll));
  });
  setInterval(tick, 1000);
  poll();
})();
