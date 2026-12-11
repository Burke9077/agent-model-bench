// live.js: shared by every page. Polls only the small data/status.json (on the `status` branch; GitHub API with a
// conditional request, raw.githubusercontent.com once the visitor's API allowance runs low): every 75 s while a run
// is in progress, every 5 min when nothing runs, never while the tab is hidden. results.json is fetched once at load
// and again only when status.json says a newer copy is live on Pages (its "results" stamp). Between fetches the page
// overlays status onto the table: running / re-running cells with a local clock, finished runs at once (before the
// results rebuild lands), temporary rows for runs that have no row yet, stale runs (no update for 10 min).
// The Live page (live.html) shows live-task entries (round "live": level, role and the masked task label) and swaps
// in a fresh copy of its main block when the same stamp moves on; the other pages show replay entries only, plus one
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
    if (c.pre) k += tt('pre-sandbox · re-run queued', tips.pre, 'tt pre');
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
  function renderBanner() {
    var b = document.getElementById('pausebanner'); if (!b || !S || !S.flags) return;
    var t = [];
    if (S.flags['first-tries-paused']) t.push("Qwen + Copilot budget paused: it is nearly used up, so no new runs start on Qwen Cloud or GitHub Copilot models (first tries, or a rescue or bailout by one of them).");
    if (S.flags['bailouts-paused']) t.push("Anthropic budget paused: this month's Anthropic credit is nearly used up, so no new runs start on Anthropic API models; a task that would go to one goes on to the next step instead.");
    if (t.length) { b.textContent = t.join(' '); b.hidden = false; }
  }
  function renderStrip() {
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
        (r.setting && r.setting !== 'default' ? ' ' + esc(r.setting) : '') +
        ' <span class="via-t">via ' + esc(r.route) + '</span> · ' + what +
        ' · <span class="clock" data-start="' + esc(r.start) + '">' + dur(now - Date.parse(r.start)) + '</span>' +
        (r.metered === false ? ' · not metered · ' : ' · $' + Number(r.spend_usd || 0).toFixed(2) + ' so far · ') + (r.compactions || 0) + ' compaction' +
        (r.compactions === 1 ? '' : 's') + ctxBar(r) + '<span class="stl">' + esc(st) + '</span></li>';
    }).join('') + '</ul>';
    if (recent.length) h += '<div class="done">Finished: ' + recent.map(function (r) {
      return esc(r.model) + ' ' + (isLive(r) ? esc(r.task) + ' ' + esc(ROLE[r.role] || '') : esc((taskLabel(r.task) || '').split(' ')[0])) +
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
  function settingPill(r) {
    var s = r.setting, m;
    if (!s || s === 'default') return r.route === 'GitHub Copilot' ? ['effort: default', 'effort'] : null;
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
        '<span class="k">' + money(Number(r.spend_usd || 0)) + ' so far · ' + (r.compactions || 0) + '×</span>' + was +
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
    else if (fl['first-tries-paused'] && fl['bailouts-paused']) setSt('r2st', 'paused (budget)', 'st-plan');
    else setSt('r2st', 'idle · no task running', 'st-plan');
  }
  function render(table) {
    if (page === 'results' && J && (table || S)) { renderTable(); overlay(); }
    renderStrip(); renderBanner(); renderRounds();
  }

  // ---- Live page: sorting, the visitor's $/hour, and swapping in a newer copy of the page's main block ----
  function rate() { var i = document.getElementById('perhour'); var v = i ? parseFloat(i.value) : NaN; return v > 0 ? v : 0; }
  function num(tr, k) { var v = tr.getAttribute('data-' + k); return v === '' || v == null ? NaN : +v; }
  function sortKey(tr, k) {
    var r = rate();
    if (k === 'ctf') { var c = num(tr, 'ctf'), t = num(tr, 'ttf'); return r && !isNaN(t) ? c + t / 60 * r : c; }
    if (k === 'rate') return -num(tr, 'rate');
    return num(tr, k);
  }
  function sortLevel(box) {
    var k = (box.querySelector('button.on') || {}).getAttribute ? box.querySelector('button.on').getAttribute('data-k') : 'ctf';
    var tb = document.querySelector('table.live-t[data-level="' + box.getAttribute('data-level') + '"] tbody'); if (!tb) return;
    var rows = Array.prototype.slice.call(tb.rows);
    rows.sort(function (a, b) {
      var pa = a.hasAttribute('data-prov'), pb = b.hasAttribute('data-prov');
      if (pa !== pb) return pa ? 1 : -1;   // provisional rows stay below the ranked ones
      var x = sortKey(a, k), y = sortKey(b, k);
      if (isNaN(x)) return isNaN(y) ? 0 : 1; if (isNaN(y)) return -1; return x - y;
    });
    rows.forEach(function (tr) { tb.appendChild(tr); });
  }
  function hourly() {
    var r = rate();
    document.querySelectorAll('table.live-t').forEach(function (t) {
      t.querySelectorAll('.hcost, .ccost').forEach(function (c) { c.hidden = !r; });
      Array.prototype.forEach.call(t.tBodies[0].rows, function (tr) {
        var c = num(tr, 'ctf'), m = num(tr, 'ttf'), td = tr.querySelector('.ccost');
        if (td) td.textContent = r && !isNaN(c) && !isNaN(m) ? '$' + (c + m / 60 * r).toFixed(2) : '–';
      });
    });
    document.querySelectorAll('.sorts').forEach(sortLevel);
  }
  function liveBind() {
    document.querySelectorAll('.sorts').forEach(function (box) {
      box.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        box.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
        sortLevel(box);
      });
    });
    var i = document.getElementById('perhour');
    if (i) { try { var v = localStorage.getItem('perhour'); if (v) i.value = v; } catch (e) {}
      i.addEventListener('input', function () { try { localStorage.setItem('perhour', i.value); } catch (e) {} hourly(); }); }
    hourly(); renderBanner(); renderStrip();
  }
  function liveStamp() { var m = document.getElementById('livemain'); return m ? m.getAttribute('data-generated') : ''; }
  function refreshLive() {
    return get('live', 'live.html', {etag: true, raw: true}).then(function (h) {
      if (!h) return;
      var d = new DOMParser().parseFromString(h, 'text/html'), nm = d.getElementById('livemain'), om = document.getElementById('livemain');
      if (!nm || !om || !(nm.getAttribute('data-generated') > liveStamp())) return;
      om.replaceWith(document.importNode(nm, true)); liveBind();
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
    document.querySelectorAll('.clock[data-start]').forEach(function (c) { c.textContent = dur(Date.now() - Date.parse(c.getAttribute('data-start'))); });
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
