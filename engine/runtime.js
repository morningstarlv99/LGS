/* LGS game runtime: map, level flow (explore → predict → apply → transfer), adaptation, progress, coverage. */
(function () {
  const C = LGSCore, S = LGSSims, el = S.el, fmt = S.fmt;
  const spec = JSON.parse(document.getElementById('lgs-spec').textContent);
  const app = document.getElementById('app');
  const KEY = 'lgs:' + spec.meta.id;
  const byId = {}; spec.concepts.forEach(function (c) { byId[c.id] = c; });
  const playable = spec.concepts.filter(function (c) { return c.tier !== 'T5'; });
  const order = []; spec.chapters.forEach(function (ch) { ch.levels.forEach(function (id) { order.push(id); }); });
  const chapterOf = {}; spec.chapters.forEach(function (ch) { ch.levels.forEach(function (id) { chapterOf[id] = ch.title; }); });
  const PHASES = ['explore', 'predict', 'apply', 'transfer'];
  const PHASE_LABEL = { explore: 'Explore', predict: 'Predict', apply: 'Apply', transfer: 'Transfer' };
  const STATUS_LABEL = { new: 'Not started', learning: 'In progress', completed: 'Completed', mastered: 'Mastered', due: 'Re-test due' };
  const TIER_NOTE = {
    T1: 'Simulation built from tested building blocks.',
    T2: 'Formula taken from your material and checked against its worked examples.',
    T3: 'Formula taken from your material; it could not be checked automatically. Treat its numbers with caution.',
    T4: 'No simulation for this concept. Challenges are grounded in the source text.',
    T5: 'Could not be interpreted reliably, so no level was made.',
  };

  /* ---------- storage (works without it; progress then lasts for this visit only) ---------- */
  let store = { records: {}, last: null };
  let persistent = true;
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { persistent = false; }
  if (raw) { try { store = C.cleanStore(JSON.parse(raw)); } catch (e) { try { localStorage.setItem(KEY + ':damaged', raw); } catch (e2) { /* nothing more to do */ } } } // unreadable: keep a copy, start fresh
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); persistent = true; } catch (e) { persistent = false; } }
  const getRec = (id) => store.records[id] || null;
  const ensureRec = (id) => store.records[id] || (store.records[id] = C.newRecord());
  const statusOf = (id) => C.status(getRec(id), Date.now());
  const masteryOf = (id) => { const r = getRec(id); return r ? r.m : 0; };

  /* ---------- for keyboard and screen-reader users ---------- */
  /* One quiet region, outside the views so it survives them. Messages that arrive together are read as one. */
  const region = el('div', { id: 'say', class: 'sr', role: 'status' }); app.parentNode.appendChild(region);
  let queue = {}, sayTimer = null;
  function say(text, key) { // a later message with the same key replaces the earlier one, so a moving slider is read once
    queue[key || text] = text; clearTimeout(sayTimer);
    sayTimer = setTimeout(function () { region.textContent = Object.keys(queue).map(function (k) { return queue[k]; }).join('. '); queue = {}; }, 500);
  }
  /* A new view or step starts reading at its heading; otherwise focus falls back to the top of the page. */
  function focusHeading(host, sel) { const h = host && host.querySelector(sel); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } }
  const symbol = (s, word) => [el('span', { 'aria-hidden': 'true', text: s + ' ' }), el('span', { class: 'sr', text: word + ': ' })];
  const goalLine = (state, label) => el('li', { class: state }, symbol({ ok: '✓', no: '✗' }[state] || '○', { ok: 'Met', no: 'Not met' }[state] || 'To do').concat([el('span', { text: label })]));
  const scrollTable = (label, table) => el('div', { class: 'table-wrap', role: 'region', 'aria-label': label, tabindex: '0' }, [table]);

  /* ---------- small view helpers ---------- */
  function paras(text, cls) { const d = el('div', { class: cls || 'prose' }); String(text || '').split(/\n\n+/).forEach(function (p) { d.appendChild(el('p', { text: p })); }); return d; }
  const tierBadge = (c) => el('span', { class: 'badge tier-' + c.tier, title: TIER_NOTE[c.tier], text: C.TIERS[c.tier] });
  const statusPill = (st) => el('span', { class: 'pill st-' + st, text: STATUS_LABEL[st] });
  function bar(m, st) { const b = el('span', { class: 'bar' + (st === 'mastered' ? ' bar-full' : ''), role: 'img', 'aria-label': 'Mastery ' + Math.round(m * 100) + '%' }, [el('span', {})]); b.firstChild.style.width = Math.round(m * 100) + '%'; return b; }
  function sourceChip(c) {
    const prov = { stated: 'Stated in source', inferred: 'Inferred from source', external: 'Outside the source' }[c.provenance];
    return el('span', { class: 'source' }, [el('span', { class: 'prov prov-' + c.provenance, text: prov }), el('span', { text: c.source.doc + ' · ' + c.source.loc })]);
  }
  const weakPrereqs = (c) => (c.prereqs || []).filter(function (p) { return byId[p].tier !== 'T5' && masteryOf(p) < 0.5; });

  /* ---------- shell ---------- */
  let view = 'map', levelId = null, session = null;
  function shell(content) {
    S.clear(); app.textContent = '';
    const nav = el('nav', { class: 'nav', 'aria-label': 'Sections' }, [['map', 'Map'], ['progress', 'Progress'], ['coverage', 'Coverage']].map(function (t) {
      return el('button', { type: 'button', id: 'nav-' + t[0], class: 'nav-btn' + (view === t[0] ? ' on' : ''), 'aria-current': view === t[0] ? 'page' : null, text: t[1], onclick: function () { go(t[0]); } });
    }));
    app.appendChild(el('a', { class: 'skip', href: '#main', text: 'Skip to the content', onclick: function (e) { e.preventDefault(); focusHeading(app, 'h1'); } })); // preventDefault: the address's # part names the view
    app.appendChild(el('header', { class: 'top' }, [el('div', { class: 'brand' }, [el('span', { class: 'brand-mark', text: 'LGS' }), el('span', { class: 'brand-title', text: spec.meta.title })]), nav]));
    const main = el('main', { id: 'main', class: 'stack' }); app.appendChild(main);
    if (spec.meta.demo) main.appendChild(el('p', { class: 'notice', text: 'Engine demo. This content was written to exercise the engine and is not taken from a real document.' }));
    if (!persistent) main.appendChild(el('p', { class: 'notice notice-warn', text: 'This browser is not saving progress, so it will last for this visit only.' }));
    main.appendChild(content);
    window.scrollTo(0, 0);
    const h = app.querySelector('h1').textContent; document.title = h === spec.meta.title ? h : h + ' · ' + spec.meta.title;
  }
  function go(v, id) {
    view = v; levelId = id || null;
    /* a history entry per view, so the browser's Back button returns to the map instead of leaving the game */
    const hash = '#' + v + (id ? '/' + id : '');
    try { if (location.hash !== hash) history.pushState(null, '', hash); } catch (e) { /* history unavailable */ }
    render(); focusHeading(app, 'h1');
  }
  function readHash() {
    const p = (location.hash || '').replace('#', '').split('/');
    if (p[0] === 'level' && order.indexOf(p[1]) >= 0) return { view: 'level', id: p[1] };
    return { view: ['progress', 'coverage'].indexOf(p[0]) >= 0 ? p[0] : 'map', id: null };
  }
  function followHash() {
    const t = readHash(); if (t.view === view && t.id === levelId) return;
    view = t.view; levelId = t.id; render(); focusHeading(app, 'h1');
  }
  function render() { ({ map: renderMap, progress: renderProgress, coverage: renderCoverage, level: renderLevel })[view](); }

  /* ---------- map ---------- */
  function overall() {
    let m = 0, mastered = 0, due = 0, started = 0;
    playable.forEach(function (c) { const st = statusOf(c.id); m += masteryOf(c.id); if (st === 'mastered') mastered++; if (st === 'due') due++; if (st !== 'new') started++; });
    return { m: playable.length ? m / playable.length : 0, mastered: mastered, due: due, started: started, total: playable.length };
  }
  function renderMap() {
    const o = overall(), wrap = el('div', { class: 'stack' });
    const head = el('section', { class: 'hero' }, [
      el('div', {}, [el('h1', { text: spec.meta.title }), el('p', { class: 'muted', text: 'Built from: ' + spec.meta.sources.map(function (s) { return s.title; }).join(', ') })]),
      el('div', { class: 'hero-stats' }, [
        el('div', { class: 'stat' }, [el('span', { class: 'stat-n', text: Math.round(o.m * 100) + '%' }), el('span', { class: 'stat-l', text: 'overall mastery' })]),
        el('div', { class: 'stat' }, [el('span', { class: 'stat-n', text: o.mastered + ' / ' + o.total }), el('span', { class: 'stat-l', text: 'concepts mastered' })]),
      ]),
    ]);
    wrap.appendChild(head);
    const dueIds = order.filter(function (id) { return statusOf(id) === 'due'; });
    const next = dueIds[0] || (store.last && byId[store.last] && statusOf(store.last) !== 'mastered' ? store.last : order.find(function (id) { return statusOf(id) !== 'mastered'; }));
    if (next) wrap.appendChild(el('div', { class: 'resume' }, [
      el('div', {}, [el('span', { class: 'eyebrow', text: dueIds.length ? 'Re-test due' : (o.started ? 'Pick up where you left off' : 'Start here') }), el('strong', { text: byId[next].name })]),
      el('button', { type: 'button', id: 'resume-btn', class: 'btn btn-primary', text: dueIds.length ? 'Take re-test' : (o.started ? 'Resume' : 'Start'), onclick: function () { go('level', next); } }),
    ]));
    spec.chapters.forEach(function (ch) {
      const grid = el('div', { class: 'cards' });
      ch.levels.forEach(function (id) {
        const c = byId[id], st = statusOf(id), weak = weakPrereqs(c);
        grid.appendChild(el('button', { type: 'button', id: 'level-' + id, class: 'card', onclick: function () { go('level', id); } }, [
          el('span', { class: 'card-top' }, [tierBadge(c), statusPill(st)]),
          el('span', { class: 'card-name', text: c.name }),
          el('span', { class: 'card-sum', text: c.summary || '' }),
          weak.length ? el('span', { class: 'card-warn', text: 'Builds on: ' + weak.map(function (p) { return byId[p].name; }).join(', ') + ' (not solid yet)' }) : null,
          el('span', { class: 'card-bar' }, [bar(masteryOf(id), st), el('span', { class: 'num', text: Math.round(masteryOf(id) * 100) + '%' })]),
        ]));
      });
      wrap.appendChild(el('section', { class: 'chapter' }, [el('h2', { text: ch.title }), ch.summary ? el('p', { class: 'muted', text: ch.summary }) : null, grid]));
    });
    const flagged = spec.concepts.filter(function (c) { return c.tier === 'T5'; });
    if (flagged.length) wrap.appendChild(el('p', { class: 'notice notice-warn' }, [
      el('span', { text: flagged.length + (flagged.length === 1 ? ' concept' : ' concepts') + ' from the material could not be turned into a level. ' }),
      el('button', { type: 'button', id: 'see-coverage', class: 'link', text: 'See what was left out and why', onclick: function () { go('coverage'); } }),
    ]));
    shell(wrap);
  }

  /* ---------- level ---------- */
  function buildSession(id) {
    const lv = spec.levels[id], st = statusOf(id), q = [];
    if (st === 'due') q.push({ kind: 'item', phase: 'transfer', note: 'Re-test after a gap. This checks what you retained.' });
    else {
      (lv.explore || []).forEach(function (e) { q.push({ kind: 'explore', data: e }); });
      ['predict', 'apply', 'transfer'].forEach(function (ph) { q.push({ kind: 'item', phase: ph }); });
    }
    return { id: id, queue: q, idx: 0, used: [], retest: st === 'due', sim: null, results: [] };
  }
  function renderLevel() {
    const c = byId[levelId], lv = spec.levels[levelId];
    store.last = levelId; save();
    session = buildSession(levelId);
    const simHost = el('div', { class: 'sim' }), stepHost = el('div', { class: 'step', id: 'step' });
    const altBox = el('div', { class: 'alt', hidden: '', tabindex: '-1' }, [el('span', { class: 'eyebrow', text: 'Another way to see it' }), paras(lv.altExplain || '')]);
    const explain = el('section', { class: 'explain' }, [
      paras(lv.explain),
      lv.altExplain ? el('button', { type: 'button', id: 'alt-btn', class: 'link', text: 'Explain it differently', onclick: function (e) { altBox.hidden = false; e.target.hidden = true; altBox.focus(); } }) : null,
      altBox,
    ]);
    session.showAlt = function () { if (lv.altExplain) { altBox.hidden = false; const b = document.getElementById('alt-btn'); if (b) b.hidden = true; } };
    const weak = weakPrereqs(c);
    const wrap = el('div', { class: 'stack' }, [
      el('div', { class: 'level-head' }, [
        el('button', { type: 'button', id: 'back-map', class: 'link', text: '← Map', onclick: function () { go('map'); } }),
        el('span', { class: 'eyebrow', text: chapterOf[levelId] }),
        el('h1', { text: c.name }),
        el('div', { class: 'chips' }, [tierBadge(c), el('span', { id: 'level-status' }, [statusPill(statusOf(levelId))]), sourceChip(c)]),
        el('p', { class: 'tier-note' + (c.tier === 'T3' ? ' tier-note-warn' : ''), text: TIER_NOTE[c.tier] }),
        weak.length ? el('p', { class: 'notice notice-warn' }, [el('span', { text: 'This builds on ideas you have not shown yet: ' })].concat(weak.map(function (p) {
          return el('button', { type: 'button', class: 'link', id: 'prereq-' + p, text: byId[p].name, onclick: function () { go('level', p); } });
        }))) : null,
      ]),
      explain,
      el('div', { class: 'workbench' + (lv.sim ? '' : ' workbench-solo') }, [lv.sim ? simHost : null, stepHost]),
    ]);
    shell(wrap);
    if (lv.sim) {
      simHost.appendChild(el('h2', { class: 'sim-title', text: lv.sim.title || 'Simulation' }));
      session.sim = S.create(lv.sim.type, simHost, lv.sim.config, function () { say(session.sim.words(), 'sim'); if (session.onSim) session.onSim(); });
    }
    renderStep();
  }
  function showStatus() { const h = document.getElementById('level-status'); if (h) { h.textContent = ''; h.appendChild(statusPill(statusOf(session.id))); } }
  function phaseTrack(cur) {
    return el('ol', { class: 'track', 'aria-label': 'Steps in this level' }, PHASES.filter(function (p) { return p !== 'explore' || (spec.levels[session.id].explore || []).length; }).map(function (p) {
      const i = PHASES.indexOf(p), ci = PHASES.indexOf(cur);
      return el('li', { class: i < ci ? 'done' : i === ci ? 'now' : '', 'aria-current': i === ci ? 'step' : null, text: PHASE_LABEL[p] });
    }));
  }
  function renderStep() {
    const host = document.getElementById('step'), lv = spec.levels[session.id]; host.textContent = ''; session.onSim = null;
    const step = session.queue[session.idx];
    if (!step) return renderSummary(host);
    if (step.kind === 'explore') {
      host.appendChild(phaseTrack('explore'));
      host.appendChild(el('h2', { text: 'Explore' })); host.appendChild(paras(step.data.prompt));
      const goals = step.data.goals || [], list = el('ul', { class: 'goals' });
      const cont = el('button', { type: 'button', id: 'continue-btn', class: 'btn btn-primary', text: 'Continue', onclick: advance });
      const done = goals.map(function () { return false; });
      function check() {
        const res = session.sim ? C.checkConditions(session.sim.outputs(), goals) : goals.map(function () { return true; });
        list.textContent = '';
        goals.forEach(function (g, i) {
          if (res[i] && !done[i]) { done[i] = true; say('Goal met: ' + g.label); }
          list.appendChild(goalLine(done[i] ? 'ok' : '', g.label));
        });
        const locked = done.some(function (d) { return !d; });
        if (cont.disabled && !locked) say('You can continue', 'go');
        cont.disabled = locked;
      }
      if (goals.length) { host.appendChild(list); session.onSim = check; check(); }
      host.appendChild(el('div', { class: 'btn-row' }, [cont]));
      return;
    }
    if (!step.item) {
      const m = masteryOf(session.id);
      step.item = step.retest || session.retest ? (C.pickItem(lv.items, 'transfer', Math.max(m, 0.5), session.used) || C.pickItem(lv.items, 'transfer', m, []))
        : C.pickItem(lv.items, step.phase, m, session.used, step.maxDifficulty);
      if (!step.item) { session.idx++; return renderStep(); }
      session.used.push(step.item.id);
    }
    renderItem(host, step);
  }
  function advance() { session.idx++; renderStep(); const s = document.getElementById('step'); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' }); focusHeading(s, 'h2'); }

  function renderItem(host, step) {
    const it = step.item, lv = spec.levels[session.id], c = byId[session.id];
    const cur = { attempts: 0, hints: 0, start: Date.now(), misc: [] };
    const max = it.type === 'choice' ? Math.min(2, it.options.length - 1) : 3; // never a second try with one option left
    host.appendChild(phaseTrack(it.phase));
    host.appendChild(el('div', { class: 'item-head' }, [
      el('h2', { text: step.label || PHASE_LABEL[it.phase] }),
      el('span', { class: 'diff', role: 'img', 'aria-label': 'Difficulty ' + (it.difficulty || 1) + ' of 3', title: 'Difficulty ' + (it.difficulty || 1) + ' of 3', text: '●'.repeat(it.difficulty || 1) + '○'.repeat(3 - (it.difficulty || 1)) }),
    ]));
    if (step.note) host.appendChild(el('p', { class: 'muted', text: step.note }));
    const ask = paras(it.prompt, 'prose prompt'); ask.id = 'prompt'; host.appendChild(ask);
    const fb = el('div', { class: 'feedback', 'aria-live': 'polite' });
    let read = null, lock = function () {};
    if (it.type === 'choice') {
      let picked = -1; const btns = [];
      const box = el('div', { class: 'options', role: 'radiogroup', 'aria-labelledby': 'prompt' });
      const opts = C.shuffle(it.options.length, Math.random).map(function (i) { return it.options[i]; });
      opts.forEach(function (o, i) {
        const b = el('button', { type: 'button', id: 'opt-' + i, class: 'option', role: 'radio', 'aria-checked': 'false', text: o.text, onclick: function () {
          picked = i; stopAt(i); btns.forEach(function (x, j) { x.classList.toggle('sel', j === i); x.setAttribute('aria-checked', j === i ? 'true' : 'false'); });
        } });
        btns.push(b); box.appendChild(b);
      });
      /* one Tab stop for the group; arrow keys move and choose, as in any set of radio buttons */
      function stopAt(i) { btns.forEach(function (x, j) { x.tabIndex = j === i ? 0 : -1; }); }
      stopAt(0);
      box.addEventListener('keydown', function (e) {
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key], from = btns.indexOf(document.activeElement);
        if (!step || from < 0) return;
        e.preventDefault();
        for (let k = 1; k <= btns.length; k++) { const n = (from + step * k + btns.length * k) % btns.length; if (!btns[n].disabled) { btns[n].focus(); btns[n].click(); return; } }
      });
      host.appendChild(box);
      read = function () {
        if (picked < 0) return { invalid: 'Choose an answer first.' };
        const o = opts[picked];
        if (!o.correct) { const b = btns[picked]; b.classList.add('wrong'); b.disabled = true; b.setAttribute('aria-checked', 'false'); b.setAttribute('aria-label', o.text + ' (tried, not correct)'); stopAt(btns.findIndex(function (x) { return !x.disabled; })); if (o.misconception) cur.misc.push(o.misconception); }
        const r = { correct: !!o.correct, note: o.correct ? '' : (o.feedback || '') }; if (!o.correct) picked = -1; return r;
      };
      lock = function () { btns.forEach(function (b, i) { b.disabled = true; if (opts[i].correct) { b.classList.add('right'); b.setAttribute('aria-label', opts[i].text + ' (correct answer)'); } }); };
    } else if (it.type === 'numeric') {
      const inp = el('input', { type: 'text', id: 'answer-input', inputmode: 'decimal', autocomplete: 'off', class: 'answer', 'aria-label': 'Your answer' + (it.unit ? ', in ' + it.unit : '') });
      host.appendChild(el('div', { class: 'answer-row' }, [inp, it.unit ? el('span', { class: 'unit', text: it.unit }) : null]));
      // preventDefault: otherwise the same key press also triggers Next and skips the explanation
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); checkBtn.click(); } });
      read = function () {
        const vs = C.parseAnswer(inp.value, it.unit);
        if (!vs.length) return { invalid: 'Enter a number, for example 0.25 or 1/4.' };
        const ok = vs.some((v) => C.checkNumeric(v, it));
        return { correct: ok, note: ok ? '' : (vs[0] > it.answer ? 'Too high.' : 'Too low.') };
      };
      lock = function () { inp.disabled = true; };
    } else { // simTarget
      const list = el('ul', { class: 'goals' });
      it.conditions.forEach(function (g) { list.appendChild(goalLine('', g.label)); });
      host.appendChild(list);
      host.appendChild(el('p', { class: 'muted', text: 'Set the simulation, then check.' }));
      read = function () {
        const res = C.checkConditions(session.sim.outputs(), it.conditions); list.textContent = '';
        it.conditions.forEach(function (g, i) { list.appendChild(goalLine(res[i] ? 'ok' : 'no', g.label)); });
        const ok = res.every(Boolean); return { correct: ok, note: ok ? '' : 'Not there yet.' };
      };
    }
    const checkBtn = el('button', { type: 'button', id: 'check-btn', class: 'btn btn-primary', text: 'Check', onclick: function () {
      const r = read();
      if (r.invalid) { fb.textContent = ''; fb.appendChild(el('p', { class: 'fb-note', text: r.invalid })); return; }
      cur.attempts++;
      if (r.correct || cur.attempts >= max) return finish(r.correct);
      fb.textContent = ''; fb.appendChild(el('p', { class: 'fb-bad', text: (r.note ? r.note + ' ' : '') + 'Try again. ' + (max - cur.attempts) + (max - cur.attempts === 1 ? ' attempt left.' : ' attempts left.') }));
    } });
    const hintBtn = it.hint ? el('button', { type: 'button', id: 'hint-btn', class: 'btn btn-quiet', text: 'Hint', onclick: function () {
      cur.hints = 1; hintBtn.disabled = true; hintBox.hidden = false; hintBox.focus();
    } }) : null;
    const hintBox = el('p', { class: 'hint', hidden: '', tabindex: '-1', text: it.hint || '' });
    const row = el('div', { class: 'btn-row' }, [checkBtn, hintBtn]);
    host.appendChild(row); host.appendChild(hintBox); host.appendChild(fb);

    function finish(correct) {
      lock(); checkBtn.disabled = true; if (hintBtn) hintBtn.disabled = true;
      const rec = ensureRec(session.id), res = { phase: it.phase, correct: correct, attempts: cur.attempts, hints: cur.hints, difficulty: it.difficulty || 1, timeMs: Date.now() - cur.start, misconceptions: cur.misc };
      C.updateMastery(rec, res, Date.now()); session.results.push(res); save(); showStatus();
      const clean = C.outcome(res) === 1;
      fb.textContent = '';
      fb.appendChild(el('p', { class: correct ? 'fb-good' : 'fb-bad', text: correct ? (clean ? 'Correct, first try.' : 'Correct.') : 'Not this time.' + (it.type === 'numeric' ? ' Answer: ' + fmt(it.answer, 4) + (it.unit ? ' ' + it.unit : '') + '.' : '') }));
      fb.appendChild(paras(it.explanation));
      fb.appendChild(el('p', { class: 'cite' }, [sourceChip(it.source ? Object.assign({}, c, { source: it.source, provenance: it.provenance || c.provenance }) : c)]));
      if (!correct) {
        session.showAlt();
        const weak = weakPrereqs(c);
        if (weak.length) fb.appendChild(el('p', { class: 'notice notice-warn', text: 'This may trace back to: ' + weak.map(function (p) { return byId[p].name; }).join(', ') + '. Revisit from the map if the explanation above does not land.' }));
        if (!session.retest) {
          const easier = C.pickItem(lv.items, it.phase, 0, session.used, it.difficulty || 1) || C.pickItem(lv.items, it.phase, 0, session.used);
          if (easier) { session.used.push(easier.id); session.queue.splice(session.idx + 1, 0, { kind: 'item', phase: it.phase, item: easier, label: 'Extra practice: ' + PHASE_LABEL[it.phase].toLowerCase() }); }
        }
      } else if (clean && it.phase === 'transfer' && !session.retest && session.idx === session.queue.length - 1) {
        const harder = lv.items.filter(function (x) { return x.phase === 'transfer' && session.used.indexOf(x.id) < 0 && (x.difficulty || 1) > (it.difficulty || 1); })
          .sort(function (a, b) { return (a.difficulty || 1) - (b.difficulty || 1); })[0];
        if (harder) { session.used.push(harder.id); session.queue.push({ kind: 'item', phase: 'transfer', item: harder, label: 'Mastery challenge' }); }
      }
      row.appendChild(el('button', { type: 'button', id: 'next-btn', class: 'btn btn-primary', text: session.idx + 1 < session.queue.length ? 'Next' : 'Finish level', onclick: advance }));
      checkBtn.hidden = true; if (hintBtn) hintBtn.hidden = true;
      document.getElementById('next-btn').focus({ preventScroll: true }); // Enter carries on to the next question
    }
  }

  function renderSummary(host) {
    const rec = ensureRec(session.id); rec.completed = true; save(); showStatus();
    const st = statusOf(session.id), m = rec.m, clean = session.results.filter(function (r) { return C.outcome(r) === 1; }).length;
    host.appendChild(el('h2', { text: session.retest ? 'Re-test done' : 'Level complete' }));
    host.appendChild(el('div', { class: 'chips' }, [statusPill(st), el('span', { class: 'card-bar' }, [bar(m, st), el('span', { class: 'num', text: Math.round(m * 100) + '%' })])]));
    host.appendChild(el('p', { text: clean + ' of ' + session.results.length + ' answered correctly on the first try without a hint.' }));
    if (st !== 'mastered') {
      const need = [];
      if (rec.m < 0.8) need.push('raise your score to 80% (first-try answers count most)');
      if (!rec.transferClean) need.push('solve a harder transfer problem on the first try without a hint');
      host.appendChild(el('p', { class: 'notice', text: 'Finishing a level is not the same as mastering it. To reach mastery: ' + need.join(', and ') + '.' }));
    } else host.appendChild(el('p', { class: 'notice notice-good', text: 'Mastered. You will be asked to re-test this after ' + C.RETEST_DAYS + ' days to check it stuck.' }));
    const nextId = order[order.indexOf(session.id) + 1];
    host.appendChild(el('div', { class: 'btn-row' }, [
      nextId ? el('button', { type: 'button', id: 'next-level', class: 'btn btn-primary', text: 'Next: ' + byId[nextId].name, onclick: function () { go('level', nextId); } }) : null,
      el('button', { type: 'button', id: 'replay', class: 'btn', text: st === 'mastered' ? 'Play again' : 'Try again for mastery', onclick: function () { go('level', session.id); } }),
      el('button', { type: 'button', id: 'to-map', class: 'btn btn-quiet', text: 'Back to map', onclick: function () { go('map'); } }),
    ]));
  }

  /* ---------- progress ---------- */
  function ratio(p) { return p && p.n ? p.c + '/' + p.n : '—'; }
  function renderProgress() {
    const o = overall(), wrap = el('div', { class: 'stack' });
    let ap = { n: 0, c: 0 }, tr = { n: 0, c: 0 };
    playable.forEach(function (c) { const r = getRec(c.id); if (r) { ap.n += r.byPhase.apply.n; ap.c += r.byPhase.apply.c; tr.n += r.byPhase.transfer.n; tr.c += r.byPhase.transfer.c; } });
    const gap = ap.n && tr.n ? ap.c / ap.n - tr.c / tr.n : null;
    wrap.appendChild(el('h1', { text: 'Progress' }));
    wrap.appendChild(el('div', { class: 'tiles' }, [
      ['overall mastery', Math.round(o.m * 100) + '%'], ['concepts mastered', o.mastered + ' / ' + o.total], ['re-tests due', String(o.due)],
      ['familiar vs. unfamiliar problems', gap == null ? '—' : (ap.n ? Math.round(ap.c / ap.n * 100) : 0) + '% vs. ' + Math.round(tr.c / tr.n * 100) + '%'],
    ].map(function (t) { return el('div', { class: 'stat' }, [el('span', { class: 'stat-n', text: t[1] }), el('span', { class: 'stat-l', text: t[0] })]); })));
    if (gap != null && gap > 0.25) wrap.appendChild(el('p', { class: 'notice notice-warn', text: 'You do much better on familiar-format problems than on unfamiliar ones. That pattern usually means a procedure is memorised but the idea behind it is not yet secure. Replay the transfer steps of your weakest levels.' }));
    const started = playable.filter(function (c) { return getRec(c.id); }).sort(function (a, b) { return masteryOf(a.id) - masteryOf(b.id); });
    const focus = started.filter(function (c) { return statusOf(c.id) !== 'mastered'; }).slice(0, 3);
    if (focus.length) wrap.appendChild(el('section', {}, [el('h2', { text: 'Work on next' }), el('div', { class: 'btn-row' }, focus.map(function (c) {
      return el('button', { type: 'button', id: 'focus-' + c.id, class: 'btn', text: c.name + ' · ' + Math.round(masteryOf(c.id) * 100) + '%', onclick: function () { go('level', c.id); } });
    }))]));
    const rows = playable.map(function (c) {
      const r = getRec(c.id), st = statusOf(c.id);
      const misc = r ? Object.keys(r.misc).filter(function (k) { return r.misc[k] >= 2; }).map(function (k) { return k + ' ×' + r.misc[k]; }).join('; ') : '';
      const ret = r && r.retention.length ? r.retention.filter(function (x) { return x.ok; }).length + '/' + r.retention.length : '—';
      return el('tr', {}, [
        el('th', { scope: 'row', text: c.name }), el('td', {}, [statusPill(st)]),
        el('td', {}, [el('span', { class: 'card-bar' }, [bar(r ? r.m : 0, st), el('span', { class: 'num', text: Math.round((r ? r.m : 0) * 100) + '%' })])]),
        el('td', { class: 'num', text: r ? ratio(r.byPhase.predict) : '—' }), el('td', { class: 'num', text: r ? ratio(r.byPhase.apply) : '—' }), el('td', { class: 'num', text: r ? ratio(r.byPhase.transfer) : '—' }),
        el('td', { class: 'num', text: r ? String(r.attempts) : '—' }), el('td', { class: 'num', text: r ? String(r.hints) : '—' }),
        el('td', { class: 'num', text: r && r.answered ? Math.round(r.timeMs / r.answered / 1000) + ' s' : '—' }),
        el('td', { text: misc || '—' }), el('td', { class: 'num', text: ret }),
      ]);
    });
    wrap.appendChild(scrollTable('Progress by concept', el('table', {}, [
      el('thead', {}, [el('tr', {}, ['Concept', 'Status', 'Mastery', 'Predict', 'Apply', 'Transfer', 'Attempts', 'Hints', 'Avg. time', 'Repeated mistakes', 'Retained'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
      el('tbody', {}, rows),
    ])));
    wrap.appendChild(el('p', { class: 'muted', text: 'Predict, Apply and Transfer show first-try answers without a hint out of questions answered. Retained counts re-tests passed after a ' + C.RETEST_DAYS + '-day gap.' }));
    let armed = false;
    const reset = el('button', { type: 'button', id: 'reset-progress', class: 'btn btn-quiet', text: 'Reset progress', onclick: function () {
      if (!armed) { armed = true; reset.textContent = 'Click again to erase all progress'; reset.classList.add('danger'); say(reset.textContent); return; }
      store = { records: {}, last: null }; save(); go('progress'); say('All progress erased');
    } });
    const said = el('p', { id: 'backup-note', class: 'muted', 'aria-live': 'polite' });
    const file = el('input', { type: 'file', id: 'import-file', accept: '.json,application/json', hidden: '' });
    file.addEventListener('change', function () {
      const f = file.files[0]; if (!f) return;
      f.text().then(function (t) {
        file.value = '';
        const d = JSON.parse(t);
        if (!d || d.lgs !== spec.meta.id) { said.textContent = 'That file is not a progress backup for this game. Nothing was changed.'; return; }
        const got = C.cleanStore(d.store); let n = 0;
        Object.keys(got.records).forEach(function (id) { // per concept, the more recent record wins
          if (byId[id] && got.records[id].lastSeen > ((getRec(id) || {}).lastSeen || 0)) { store.records[id] = got.records[id]; n++; }
        });
        save(); go('progress');
        const note = document.getElementById('backup-note'); note.textContent = n ? 'Restored ' + n + (n === 1 ? ' concept.' : ' concepts.') : 'Everything in that backup was already here or older.'; say(note.textContent);
      }).catch(function () { said.textContent = 'That file could not be read. Nothing was changed.'; });
    });
    wrap.appendChild(el('div', { class: 'btn-row' }, [
      el('button', { type: 'button', id: 'export-progress', class: 'btn', text: 'Back up progress', onclick: function () {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ lgs: spec.meta.id, saved: new Date().toISOString(), store: store }, null, 1)], { type: 'application/json' }));
        const a = el('a', { href: url, download: spec.meta.id + '-progress.json' }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      } }),
      el('button', { type: 'button', id: 'import-progress', class: 'btn', text: 'Restore from backup', onclick: function () { file.click(); } }), reset, file]));
    wrap.appendChild(said);
    shell(wrap);
  }

  /* ---------- coverage ledger ---------- */
  function renderCoverage() {
    const wrap = el('div', { class: 'stack' }), counts = {};
    spec.concepts.forEach(function (c) { counts[c.tier] = (counts[c.tier] || 0) + 1; });
    wrap.appendChild(el('h1', { text: 'Coverage' }));
    wrap.appendChild(el('p', { class: 'muted', text: 'Every concept found in the material, how it was turned into a level, and how far to trust it. Nothing is left out silently.' }));
    wrap.appendChild(el('ul', { class: 'legend' }, Object.keys(C.TIERS).map(function (t) {
      return el('li', {}, [el('span', { class: 'badge tier-' + t, text: C.TIERS[t] }), el('span', { class: 'num', text: String(counts[t] || 0) }), el('span', { class: 'muted', text: TIER_NOTE[t] })]);
    })));
    wrap.appendChild(scrollTable('Coverage by concept', el('table', {}, [
      el('thead', {}, [el('tr', {}, ['Concept', 'Chapter', 'Trust', 'Where it comes from', 'Notes'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
      el('tbody', {}, spec.concepts.map(function (c) {
        const lv = spec.levels[c.id];
        return el('tr', {}, [el('th', { scope: 'row', text: c.name }), el('td', { text: chapterOf[c.id] || '—' }), el('td', {}, [tierBadge(c)]), el('td', {}, [sourceChip(c)]),
          el('td', { text: c.tier === 'T5' ? c.flagReason : (c.note || (lv && lv.sim ? 'Simulation: ' + (lv.sim.title || lv.sim.type) : 'Structured challenges')) })]);
      })),
    ])));
    if ((spec.meta.gaps || []).length) wrap.appendChild(el('section', {}, [el('h2', { text: 'Background the material assumes' }), el('ul', { class: 'plain' }, spec.meta.gaps.map(function (g) { return el('li', { text: g }); }))]));
    shell(wrap);
  }

  /* ---------- boot ---------- */
  const at = readHash(); view = at.view; levelId = at.id;
  window.addEventListener('popstate', followHash);
  window.addEventListener('hashchange', followHash);
  render();
})();
