/* LGS engine core — pure functions only (no DOM). Everything here is covered by verify.js. */
const LGSCore = (function () {
  const M = {};
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const dict = () => Object.create(null); // lookup keyed by names from a spec: a node called "constructor" is just a name

  /* ---------- expression compiler: numbers, + - * / ^, unary minus, parentheses, functions, variables ---------- */
  const CONSTS = { pi: Math.PI, e: Math.E };
  const FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, log: Math.log10,
    log2: Math.log2, sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max, floor: Math.floor,
    ceil: Math.ceil, round: Math.round, sign: Math.sign, pow: Math.pow,
    erf: (x) => 1 - M.erfc(x), normcdf: (z) => M.normCdf(z), normpdf: (z) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI),
  };
  M.compile = function (src) {
    const s = String(src).replace(/\s+/g, '');
    let i = 0;
    const err = (m) => { throw new Error('Expression "' + src + '": ' + m + ' at position ' + i); };
    function expr() {
      let n = term();
      while (s[i] === '+' || s[i] === '-') {
        const op = s[i++], l = n, r = term();
        n = op === '+' ? (sc) => l(sc) + r(sc) : (sc) => l(sc) - r(sc);
      }
      return n;
    }
    function term() {
      let n = unary();
      while (s[i] === '*' || s[i] === '/') {
        const op = s[i++], l = n, r = unary();
        n = op === '*' ? (sc) => l(sc) * r(sc) : (sc) => l(sc) / r(sc);
      }
      return n;
    }
    function unary() {
      if (s[i] === '-') { i++; const r = unary(); return (sc) => -r(sc); }
      if (s[i] === '+') { i++; return unary(); }
      return power();
    }
    function power() {
      const b = atom();
      if (s[i] === '^') { i++; const e = unary(); return (sc) => Math.pow(b(sc), e(sc)); }
      return b;
    }
    function atom() {
      if (s[i] === '(') { i++; const n = expr(); if (s[i] !== ')') err('missing )'); i++; return n; }
      let m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
      if (m) { i += m[0].length; const v = parseFloat(m[0]); return () => v; }
      m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
      if (!m) err('unexpected "' + (s[i] || 'end') + '"');
      const name = m[0]; i += name.length;
      if (s[i] === '(') {
        i++;
        if (!own(FUNCS, name)) err('unknown function ' + name);
        const f = FUNCS[name];
        const args = [];
        if (s[i] !== ')') { args.push(expr()); while (s[i] === ',') { i++; args.push(expr()); } }
        if (s[i] !== ')') err('missing )'); i++;
        return (sc) => f.apply(null, args.map((a) => a(sc)));
      }
      return (sc) => {
        if (sc && Object.prototype.hasOwnProperty.call(sc, name)) return sc[name];
        if (Object.prototype.hasOwnProperty.call(CONSTS, name)) return CONSTS[name];
        throw new Error('Expression "' + src + '": unknown variable ' + name);
      };
    }
    const fn = expr();
    if (i < s.length) err('unexpected "' + s[i] + '"');
    return fn;
  };

  /* ---------- special functions ---------- */
  M.erfc = function (x) {
    if (x < 0) return 2 - M.erfc(-x);
    if (x < 2.5) { // Taylor series for erf
      let sum = x, t = x;
      for (let n = 1; n < 80; n++) { t *= -x * x / n; const add = t / (2 * n + 1); sum += add; if (Math.abs(add) < 1e-17) break; }
      return 1 - 2 / Math.sqrt(Math.PI) * sum;
    }
    let t = x; // continued fraction for erfc
    for (let k = 80; k >= 1; k--) t = x + (k / 2) / t;
    return Math.exp(-x * x) / (Math.sqrt(Math.PI) * t);
  };
  M.normCdf = (z) => 0.5 * M.erfc(-z / Math.SQRT2);
  M.lgamma = function (x) { // Lanczos, g = 7
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
      12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - M.lgamma(1 - x);
    x -= 1; let a = c[0]; const t = x + 7.5;
    for (let i = 1; i < 9; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  };

  /* ---------- distributions ---------- */
  M.rng = function (seed) { // mulberry32
    let a = seed >>> 0;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  };
  const xlogy = (x, y) => x === 0 ? 0 : x * Math.log(y); // 0·log 0 = 0, so p = 0, p = 1 and λ = 0 give certain outcomes, not NaN
  M.dist = {
    normal: {
      label: 'Normal', discrete: false,
      params: [{ name: 'mu', label: 'mean μ', min: -5, max: 5, step: 0.1, value: 0 }, { name: 'sigma', label: 'std. dev. σ', min: 0.2, max: 4, step: 0.05, value: 1 }],
      pdf: (x, p) => Math.exp(-0.5 * Math.pow((x - p.mu) / p.sigma, 2)) / (p.sigma * Math.sqrt(2 * Math.PI)),
      cdf: (x, p) => M.normCdf((x - p.mu) / p.sigma),
      mean: (p) => p.mu, variance: (p) => p.sigma * p.sigma,
      range: (p) => [p.mu - 4 * p.sigma, p.mu + 4 * p.sigma],
      sample: (p, r) => p.mu + p.sigma * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()),
    },
    exponential: {
      label: 'Exponential', discrete: false,
      params: [{ name: 'lambda', label: 'rate λ', min: 0.1, max: 5, step: 0.05, value: 1 }],
      pdf: (x, p) => x < 0 ? 0 : p.lambda * Math.exp(-p.lambda * x),
      cdf: (x, p) => x < 0 ? 0 : 1 - Math.exp(-p.lambda * x),
      mean: (p) => 1 / p.lambda, variance: (p) => 1 / (p.lambda * p.lambda),
      range: (p) => [0, 6 / p.lambda],
      sample: (p, r) => -Math.log(1 - r()) / p.lambda,
    },
    uniform: {
      label: 'Uniform', discrete: false,
      params: [{ name: 'a', label: 'lower a', min: -5, max: 4, step: 0.1, value: 0 }, { name: 'b', label: 'upper b', min: -4, max: 10, step: 0.1, value: 1 }],
      pdf: (x, p) => (p.b > p.a && x >= p.a && x <= p.b) ? 1 / (p.b - p.a) : 0,
      cdf: (x, p) => p.b <= p.a ? NaN : x <= p.a ? 0 : x >= p.b ? 1 : (x - p.a) / (p.b - p.a),
      mean: (p) => (p.a + p.b) / 2, variance: (p) => Math.pow(p.b - p.a, 2) / 12,
      range: (p) => { const w = Math.max(p.b - p.a, 0.5); return [p.a - 0.25 * w, p.b + 0.25 * w]; },
      sample: (p, r) => p.a + (p.b - p.a) * r(),
    },
    binomial: {
      label: 'Binomial', discrete: true,
      params: [{ name: 'n', label: 'trials n', min: 1, max: 60, step: 1, value: 10 }, { name: 'p', label: 'success prob. p', min: 0.01, max: 0.99, step: 0.01, value: 0.5 }],
      pdf: (k, p) => (k < 0 || k > p.n || k !== Math.floor(k)) ? 0 :
        Math.exp(M.lgamma(p.n + 1) - M.lgamma(k + 1) - M.lgamma(p.n - k + 1) + xlogy(k, p.p) + xlogy(p.n - k, 1 - p.p)),
      mean: (p) => p.n * p.p, variance: (p) => p.n * p.p * (1 - p.p),
      range: (p) => [0, p.n],
      sample: (p, r) => { let k = 0; for (let i = 0; i < p.n; i++) if (r() < p.p) k++; return k; },
    },
    poisson: {
      label: 'Poisson', discrete: true,
      params: [{ name: 'lambda', label: 'rate λ', min: 0.1, max: 20, step: 0.1, value: 3 }],
      pdf: (k, p) => (k < 0 || k !== Math.floor(k)) ? 0 : Math.exp(-p.lambda + xlogy(k, p.lambda) - M.lgamma(k + 1)),
      mean: (p) => p.lambda, variance: (p) => p.lambda,
      range: (p) => [0, Math.max(8, Math.ceil(p.lambda + 5 * Math.sqrt(p.lambda)))],
      sample: (p, r) => { const L = Math.exp(-p.lambda); let k = 0, q = 1; do { k++; q *= r(); } while (q > L); return k - 1; },
    },
  };
  /* P(a <= X <= b) */
  M.prob = function (family, p, a, b) {
    const d = M.dist[family];
    if (b < a) return 0;
    if (!d.discrete) return d.cdf(b, p) - d.cdf(a, p);
    let s = 0; const hi = Math.min(Math.floor(b), d.range(p)[1] + 200);
    for (let k = Math.max(0, Math.ceil(a)); k <= hi; k++) s += d.pdf(k, p);
    return s;
  };

  /* ---------- 2x2 matrices ---------- */
  M.mat2 = function (a, b, c, d) {
    const det = a * d - b * c, tr = a + d;
    let disc = (a - d) * (a - d) + 4 * b * c;
    /* a repeated eigenvalue has disc = 0; rounding must not turn it into a complex pair */
    if (Math.abs(disc) <= 1e-12 * ((a - d) * (a - d) + 4 * Math.abs(b * c))) disc = 0;
    const out = { det: det, trace: tr, complex: disc < 0 };
    if (disc >= 0) { const r = Math.sqrt(disc); out.eig1 = (tr + r) / 2; out.eig2 = (tr - r) / 2; }
    else { out.re = tr / 2; out.im = Math.sqrt(-disc) / 2; out.eig1 = NaN; out.eig2 = NaN; }
    return out;
  };

  /* ---------- answer checking ---------- */
  M.checkNumeric = function (value, q) {
    if (typeof value !== 'number' || !isFinite(value)) return false;
    const tol = q.tol != null ? q.tol : (q.relTol != null ? Math.abs(q.answer) * q.relTol : 1e-9);
    return Math.abs(value - q.answer) <= tol + 1e-12;
  };
  /* What a learner typed → the numbers it could mean, or [] if it is not a number. "1,000" can be a thousand or a decimal
     comma, so both readings are returned and either may match the answer. */
  M.parseAnswer = function (text, unit) {
    let s = String(text).trim().replace(/[\u2212\u2013]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi');
    if (unit && s.length > unit.length && s.slice(-unit.length) === unit) s = s.slice(0, -unit.length).trim();
    const percent = /%$/.test(s) && unit !== '%';
    if (percent) s = s.slice(0, -1);
    const readings = [];
    if (s.indexOf('(') < 0 && /(^|[^\d.,])[1-9]\d{0,2}(,\d{3})+(?![\d,])/.test(s)) readings.push(s.replace(/,/g, ''));
    readings.push(s.indexOf('(') < 0 ? s.replace(/,/g, '.') : s);
    const out = [];
    readings.forEach(function (r) {
      try { const v = M.compile(r)({}); if (typeof v === 'number' && isFinite(v)) out.push(percent ? v / 100 : v); } catch (e) { /* not a number read this way */ }
    });
    return out;
  };
  /* A shuffled [0..n-1], so the correct option is not always in the place it was written. */
  M.shuffle = function (n, rand) {
    const a = []; for (let i = 0; i < n; i++) a.push(i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  };
  M.checkConditions = function (outputs, conds) {
    return conds.map(function (c) {
      const v = outputs[c.output];
      let ok = typeof v === 'number' && isFinite(v);
      if (ok && c.target != null) ok = Math.abs(v - c.target) <= (c.tol != null ? c.tol : 1e-9) + 1e-12;
      if (ok && c.min != null) ok = v >= c.min - 1e-12;
      if (ok && c.max != null) ok = v <= c.max + 1e-12;
      return ok;
    });
  };

  /* ---------- mastery model ----------
     Completing a level is not mastery. Mastery needs a high running score AND a clean
     (first try, no hint) answer on a transfer item of difficulty >= 2. */
  M.WEIGHTS = { predict: 0.25, apply: 0.35, transfer: 0.45 };
  M.RETEST_DAYS = 7;
  M.newRecord = function () {
    return { m: 0, answered: 0, attempts: 0, hints: 0, timeMs: 0, completed: false, transferClean: 0,
      byPhase: { predict: { n: 0, c: 0 }, apply: { n: 0, c: 0 }, transfer: { n: 0, c: 0 } },
      misc: {}, lastSeen: 0, retention: [] };
  };
  /* Saved progress can be from an older version, a file, or damaged: keep the records, repair what is missing or wrong. */
  M.cleanStore = function (raw) {
    const out = { records: {}, last: null };
    if (!raw || typeof raw !== 'object') return out;
    if (typeof raw.last === 'string') out.last = raw.last;
    const num = (v) => typeof v === 'number' && isFinite(v) && v >= 0 ? v : 0;
    const recs = raw.records && typeof raw.records === 'object' ? raw.records : {};
    Object.keys(recs).forEach(function (id) {
      const r = recs[id]; if (!r || typeof r !== 'object' || id === '__proto__') return;
      const n = M.newRecord();
      ['answered', 'attempts', 'hints', 'timeMs', 'transferClean', 'lastSeen'].forEach(function (k) { n[k] = num(r[k]); });
      n.m = Math.min(1, num(r.m)); n.completed = r.completed === true;
      Object.keys(n.byPhase).forEach(function (p) { const q = (r.byPhase || {})[p] || {}; n.byPhase[p] = { n: num(q.n), c: Math.min(num(q.n), num(q.c)) }; });
      Object.keys(r.misc || {}).forEach(function (k) { if (k !== '__proto__' && num(r.misc[k])) n.misc[k] = num(r.misc[k]); });
      if (Array.isArray(r.retention)) n.retention = r.retention.filter((x) => x && typeof x === 'object').map((x) => ({ t: num(x.t), ok: x.ok === true }));
      out.records[id] = n;
    });
    return out;
  };
  M.outcome = function (r) { // r: {correct, attempts, hints}
    if (!r.correct) return 0;
    if (r.attempts <= 1 && !r.hints) return 1;
    if (r.attempts <= 2 && r.hints <= 1) return 0.5;
    return 0.25;
  };
  M.updateMastery = function (rec, r, now) { // r: {phase, correct, attempts, hints, difficulty, timeMs, misconceptions[]}
    const o = M.outcome(r), w = M.WEIGHTS[r.phase] || 0.25;
    const wasDue = M.status(rec, now) === 'due';
    rec.m += w * (o - rec.m);
    rec.answered++; rec.attempts += r.attempts; rec.hints += r.hints || 0; rec.timeMs += r.timeMs || 0;
    const ph = rec.byPhase[r.phase]; if (ph) { ph.n++; if (o === 1) ph.c++; }
    if (r.phase === 'transfer' && o === 1 && (r.difficulty || 1) >= 2) rec.transferClean++;
    (r.misconceptions || []).forEach(function (t) { rec.misc[t] = (rec.misc[t] || 0) + 1; });
    if (wasDue) rec.retention.push({ t: now, ok: o === 1 });
    rec.lastSeen = now;
    return rec;
  };
  M.isMastered = (rec) => rec.m >= 0.8 && rec.transferClean >= 1;
  M.status = function (rec, now) {
    if (!rec || !rec.answered) return 'new';
    const done = rec.completed || M.isMastered(rec);
    if (done && now - rec.lastSeen > M.RETEST_DAYS * 864e5) return 'due';
    if (M.isMastered(rec)) return 'mastered';
    return rec.completed ? 'completed' : 'learning';
  };
  M.targetDifficulty = (m) => m < 0.4 ? 1 : m < 0.75 ? 2 : 3;
  /* pick the unused item of a phase closest to the target difficulty; `easier` caps it below a failed item */
  M.pickItem = function (items, phase, m, usedIds, maxDifficulty) {
    const pool = items.filter((it) => it.phase === phase && usedIds.indexOf(it.id) < 0 && (maxDifficulty == null || (it.difficulty || 1) <= maxDifficulty));
    if (!pool.length) return null;
    const t = M.targetDifficulty(m);
    pool.sort((a, b) => Math.abs((a.difficulty || 1) - t) - Math.abs((b.difficulty || 1) - t) || (a.difficulty || 1) - (b.difficulty || 1));
    return pool[0];
  };

  /* ---------- spec validation: every concept accounted for, nothing playable without a source ---------- */
  M.TIERS = { T1: 'Verified', T2: 'Checked', T3: 'Unverified', T4: 'Source-grounded', T5: 'Flagged' };
  M.validateSpec = function (spec, simTypes) {
    const errs = [], ids = dict(), levels = spec.levels || {};
    const ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
    if (!spec.meta || !spec.meta.id || !spec.meta.title) errs.push('meta.id and meta.title are required');
    else {
      if (!ID.test(spec.meta.id)) errs.push('meta.id becomes the file name: use letters, digits, - and _ only');
      if (!Array.isArray(spec.meta.sources) || !spec.meta.sources.length || !spec.meta.sources.every((s) => s && s.title)) errs.push('meta.sources needs at least one entry, each with a title');
    }
    if (!(spec.concepts || []).length) errs.push('spec has no concepts');
    (spec.concepts || []).forEach(function (c) {
      if (!ID.test(c.id || '') || c.id in {}) errs.push('concept id "' + c.id + '" must be letters, digits, - and _, and not a JavaScript built-in name');
      if (ids[c.id]) errs.push('duplicate concept id ' + c.id); ids[c.id] = c;
      if (!c.name) errs.push(c.id + ': name is required');
      if (!own(M.TIERS, c.tier)) errs.push(c.id + ': tier must be T1..T5');
      if (['stated', 'inferred', 'external'].indexOf(c.provenance) < 0) errs.push(c.id + ': provenance must be stated|inferred|external');
      if (!c.source || !c.source.doc || !c.source.loc) errs.push(c.id + ': source.doc and source.loc are required');
      if (c.tier === 'T5' && !c.flagReason) errs.push(c.id + ': T5 needs flagReason');
    });
    (spec.concepts || []).forEach(function (c) {
      (c.prereqs || []).forEach(function (p) { if (!ids[p]) errs.push(c.id + ': unknown prerequisite ' + p); });
      const lv = levels[c.id];
      if (c.tier === 'T5') { if (lv) errs.push(c.id + ': flagged concepts must not have a level'); return; }
      if (!lv) { errs.push(c.id + ': no level (every non-flagged concept needs one)'); return; }
      const hasSim = !!lv.sim;
      if ((c.tier === 'T1' || c.tier === 'T2' || c.tier === 'T3') !== hasSim) errs.push(c.id + ': tiers T1-T3 need a simulation, T4 must not have one');
      if (hasSim && simTypes && simTypes.indexOf(lv.sim.type) < 0) errs.push(c.id + ': unknown simulation type ' + lv.sim.type);
      if (c.tier === 'T1' && hasSim && lv.sim.type === 'custom') errs.push(c.id + ': custom simulations cannot be T1');
      if (!lv.explain) errs.push(c.id + ': explain text is required');
      if ((lv.items || []).length && !(lv.items || []).some((it) => it.phase === 'transfer' && it.difficulty >= 2)) errs.push(c.id + ': mastery needs a transfer item of difficulty 2 or 3, so this level could never be mastered');
      const seen = dict();
      ['predict', 'apply', 'transfer'].forEach(function (ph) {
        if (!(lv.items || []).some((it) => it.phase === ph)) errs.push(c.id + ': needs at least one ' + ph + ' item');
      });
      (lv.items || []).forEach(function (it) {
        if (!it.id || seen[it.id]) errs.push(c.id + ': item ids must be unique and present'); seen[it.id] = 1;
        if (['predict', 'apply', 'transfer'].indexOf(it.phase) < 0) errs.push(c.id + '/' + it.id + ': phase must be predict, apply or transfer');
        if (it.difficulty != null && [1, 2, 3].indexOf(it.difficulty) < 0) errs.push(c.id + '/' + it.id + ': difficulty must be 1, 2 or 3');
        if (it.type === 'choice' && (it.options || []).length < 2) errs.push(c.id + '/' + it.id + ': needs at least two options');
        if (it.type === 'choice' && (it.options || []).filter((o) => o.correct).length !== 1) errs.push(c.id + '/' + it.id + ': exactly one correct option');
        if (it.type === 'numeric' && typeof it.answer !== 'number') errs.push(c.id + '/' + it.id + ': numeric answer required');
        if (it.type === 'simTarget' && (!hasSim || !(it.conditions || []).length)) errs.push(c.id + '/' + it.id + ': simTarget needs a simulation and conditions');
        if (['choice', 'numeric', 'simTarget'].indexOf(it.type) < 0) errs.push(c.id + '/' + it.id + ': unknown item type');
        if (!it.prompt) errs.push(c.id + '/' + it.id + ': prompt required');
        if (!it.explanation) errs.push(c.id + '/' + it.id + ': explanation required');
      });
    });
    Object.keys(levels).forEach(function (id) { if (!ids[id]) errs.push('level ' + id + ': no concept with this id'); });
    /* prerequisites must not lead back to themselves */
    const mark = dict();
    const walk = function (id, trail) {
      if (mark[id] === 2 || !ids[id]) return;
      if (mark[id] === 1) { errs.push('prerequisites form a loop: ' + trail.slice(trail.indexOf(id)).concat([id]).join(' → ')); return; }
      mark[id] = 1; (ids[id].prereqs || []).forEach((p) => walk(p, trail.concat([id]))); mark[id] = 2;
    };
    Object.keys(ids).forEach((id) => walk(id, []));
    const inChapters = dict();
    (spec.chapters || []).forEach(function (ch) {
      if (!ch.title) errs.push('chapter ' + ch.id + ': title is required');
      (ch.levels || []).forEach(function (id) {
        if (!ids[id]) errs.push('chapter ' + ch.id + ': unknown concept ' + id);
        else if (ids[id].tier === 'T5') errs.push('chapter ' + ch.id + ': ' + id + ' is flagged, so it has no level to place');
        if (inChapters[id]) errs.push(id + ': placed in more than one chapter'); inChapters[id] = 1;
      });
    });
    Object.keys(ids).forEach(function (id) { if (ids[id].tier !== 'T5' && !inChapters[id]) errs.push(id + ': not placed in any chapter'); });
    return errs;
  };

  /* ---------- linear systems: Gaussian elimination with partial pivoting; null when singular ---------- */
  M.solveLinear = function (A, b) {
    const n = b.length;
    if (!n) return [];
    /* each row is scaled to a largest entry of 1, so a circuit of very large resistors is not mistaken for a singular one */
    const a = [], tiny = 1e-13;
    for (let i = 0; i < n; i++) {
      let big = 0; for (let j = 0; j < n; j++) big = Math.max(big, Math.abs(A[i][j]));
      if (!(big > 0)) return null;
      a.push(A[i].slice(0, n).concat([b[i]]).map((v) => v / big));
    }
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      if (Math.abs(a[p][c]) <= tiny) return null;
      if (p !== c) { const t = a[p]; a[p] = a[c]; a[c] = t; }
      for (let r = c + 1; r < n; r++) {
        const f = a[r][c] / a[c][c];
        if (f !== 0) for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k];
      }
    }
    const x = new Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let s = a[r][n];
      for (let k = r + 1; k < n; k++) s -= a[r][k] * x[k];
      x[r] = s / a[r][r];
    }
    return x;
  };

  /* ---------- DC circuits (modified nodal analysis) ----------
     Element types and terminals:
       R {a, b, value Ω}       current I_R flows a → b through the resistor
       W {a, b}                ideal wire; I_W flows a → b
       S {a, b, closed}        switch; a wire when closed, absent when open
       V {plus, minus, value}  V(plus) − V(minus) = value; I_V is the current leaving the + terminal
       I {from, to, value}     pushes `value` amps through itself from → to; I_I = value
     `off: true` deactivates an element: V becomes a short, I and R are removed (open).
     P_x is power absorbed (passive sign convention), so a source that delivers power has P < 0. */
  const CKT_TERMS = { R: ['a', 'b'], W: ['a', 'b'], S: ['a', 'b'], V: ['plus', 'minus'], I: ['from', 'to'] };
  M.CKT_TERMS = CKT_TERMS;
  M.CKT_UNITS = { R: 'Ω', V: 'V', I: 'A' };
  M.IDENT = /^[A-Za-z][A-Za-z0-9]*$/;
  M.circuitNodes = function (ckt) {
    const seen = dict(), out = [];
    const add = function (n) { if (n != null && !seen[n]) { seen[n] = 1; out.push(n); } };
    if (ckt.ground != null) add(ckt.ground);
    if (Array.isArray(ckt.nodes)) ckt.nodes.forEach(add); else if (ckt.nodes) Object.keys(ckt.nodes).forEach(add);
    (ckt.elements || []).forEach(function (e) { (CKT_TERMS[e.type] || []).forEach(function (t) { add(e[t]); }); });
    return out;
  };
  function unionFind(nodes) {
    const parent = dict(); nodes.forEach(function (n) { parent[n] = n; });
    const find = function (n) { while (parent[n] !== n) { parent[n] = parent[parent[n]]; n = parent[n]; } return n; };
    return { find: find, join: function (a, b) { const x = find(a), y = find(b); if (x !== y) parent[x] = y; } };
  }
  function activeElements(ckt) {
    const act = [];
    for (const e of ckt.elements || []) {
      const t = CKT_TERMS[e.type];
      if (!t) return { error: 'Unknown element type "' + e.type + '"' };
      if (e.type === 'S' && !e.closed) continue;
      if (e.off && (e.type === 'R' || e.type === 'W' || e.type === 'S' || e.type === 'I')) continue;
      const p = e[t[0]], n = e[t[1]];
      if (e.type === 'R') {
        if (!(e.value > 0)) return { error: (e.id || 'resistor') + ': resistance must be greater than 0' };
        act.push({ e: e, kind: 'G', p: p, n: n, val: 1 / e.value });
      } else if (e.type === 'I') act.push({ e: e, kind: 'I', p: p, n: n, val: +e.value || 0 });
      else act.push({ e: e, kind: 'E', p: p, n: n, val: (e.type === 'V' && !e.off) ? (+e.value || 0) : 0 });
    }
    return { act: act };
  }
  M.SINGULAR_MSG = 'No unique solution. A voltage source or wire is shorted, voltage sources form a loop, or a current source has no closed path.';
  M.solveCircuit = function (ckt) {
    const nodes = M.circuitNodes(ckt), ae = activeElements(ckt);
    if (ae.error) return { ok: false, error: ae.error };
    const act = ae.act, uf = unionFind(nodes), touched = dict();
    act.forEach(function (x) { uf.join(x.p, x.n); touched[x.p] = touched[x.n] = 1; });
    const ref = dict(), floating = [], isolated = [];
    if (ckt.ground != null && touched[ckt.ground]) ref[uf.find(ckt.ground)] = ckt.ground;
    nodes.forEach(function (n) {
      if (!touched[n]) { isolated.push(n); return; }
      const r = uf.find(n);
      if (ref[r] == null) ref[r] = n;
      if (ckt.ground == null || uf.find(ckt.ground) !== r || !touched[ckt.ground]) floating.push(n);
    });
    const idx = dict(); let N = 0;
    nodes.forEach(function (n) { if (touched[n] && ref[uf.find(n)] !== n) idx[n] = N++; });
    const E = act.filter(function (x) { return x.kind === 'E'; });
    const size = N + E.length, A = [], b = new Array(size).fill(0);
    for (let i = 0; i < size; i++) A.push(new Array(size).fill(0));
    act.forEach(function (x) {
      const p = idx[x.p], n = idx[x.n];
      if (x.kind === 'G') {
        if (p != null) A[p][p] += x.val;
        if (n != null) A[n][n] += x.val;
        if (p != null && n != null) { A[p][n] -= x.val; A[n][p] -= x.val; }
      } else if (x.kind === 'I') {
        if (p != null) b[p] -= x.val;
        if (n != null) b[n] += x.val;
      }
    });
    E.forEach(function (x, j) {
      const k = N + j, p = idx[x.p], n = idx[x.n];
      if (p != null) { A[p][k] += 1; A[k][p] += 1; }
      if (n != null) { A[n][k] -= 1; A[k][n] -= 1; }
      b[k] = x.val;
    });
    const sol = M.solveLinear(A, b);
    if (!sol) return { ok: false, error: M.SINGULAR_MSG };
    const V = {};
    nodes.forEach(function (n) { V[n] = !touched[n] ? NaN : (idx[n] == null ? 0 : sol[idx[n]]); });
    const I = {}, P = {}, branch = new Map();
    E.forEach(function (x, j) { branch.set(x.e, sol[N + j]); });
    let Ptotal = 0, Pdelivered = 0;
    (ckt.elements || []).forEach(function (e) {
      const t = CKT_TERMS[e.type], vp = V[e[t[0]]], vn = V[e[t[1]]];
      let i = 0, p = 0;
      if (e.type === 'R') { if (!e.off) { i = (vp - vn) / e.value; p = (vp - vn) * i; } }
      else if (e.type === 'I') { if (!e.off) { i = +e.value || 0; p = (vp - vn) * i; } }
      else if (branch.has(e)) {
        const j = branch.get(e);
        if (e.type === 'V') { i = -j; p = (e.off ? 0 : (+e.value || 0)) * j; } else i = j;
      }
      I[e.id] = i; P[e.id] = p; Ptotal += p;
      if (e.type === 'V' || e.type === 'I') Pdelivered -= p;
    });
    return { ok: true, V: V, I: I, P: P, Ptotal: Ptotal, Pdelivered: Pdelivered, floating: floating, isolated: isolated };
  };
  M.circuitConnected = function (ckt, a, b) {
    const ae = activeElements(ckt); if (ae.error) return false;
    const uf = unionFind(M.circuitNodes(ckt).concat([a, b]));
    ae.act.forEach(function (x) { uf.join(x.p, x.n); });
    return uf.find(a) === uf.find(b);
  };
  /* Resistance seen between nodes a and b with every independent source switched off (V → short, I → open). */
  M.reqCircuit = function (ckt, a, b) {
    if (a === b) return 0;
    const els = (ckt.elements || []).filter(function (e) { return e.type !== 'I'; }).map(function (e) {
      return e.type === 'V' ? Object.assign({}, e, { value: 0, off: false }) : e;
    });
    const dead = { nodes: ckt.nodes, elements: els };
    if (!M.circuitConnected(dead, a, b)) return Infinity;
    const r = M.solveCircuit({ ground: b, nodes: ckt.nodes, elements: els.concat([{ id: '__test', type: 'I', from: b, to: a, value: 1 }]) });
    return r.ok ? r.V[a] - r.V[b] : NaN;
  };
  /* Thévenin / Norton equivalent of the network seen from terminals a (+) and b, with `exclude` (the load) removed. */
  M.thevenin = function (ckt, a, b, exclude) {
    const ex = exclude || [];
    const els = (ckt.elements || []).filter(function (e) { return ex.indexOf(e.id) < 0; });
    const base = { ground: ckt.ground, nodes: ckt.nodes, elements: els };
    const Rth = M.reqCircuit(base, a, b);
    const out = { Vth: NaN, Rth: Rth, In: NaN, Pmax: NaN };
    if (!isFinite(Rth)) return out;
    const r = M.solveCircuit(base);
    if (r.ok) out.Vth = r.V[a] - r.V[b];
    const s = M.solveCircuit({ ground: ckt.ground, nodes: ckt.nodes, elements: els.concat([{ id: '__short', type: 'W', a: a, b: b }]) });
    if (s.ok) out.In = s.I.__short;
    if (Rth > 0 && isFinite(out.Vth)) out.Pmax = out.Vth * out.Vth / (4 * Rth);
    return out;
  };
  /* A worked answer from the source. A misspelt element would otherwise be skipped and the check would test the wrong circuit. */
  M.circuitCheckErrors = function (cfg, k) {
    const ids = dict(), errs = []; (cfg.elements || []).forEach(function (e) { ids[e.id] = e; });
    Object.keys(k.set || {}).forEach(function (id) { if (!ids[id]) errs.push('"set" names unknown element ' + id); else if (typeof k.set[id] !== 'number') errs.push('"set" value for ' + id + ' must be a number'); });
    (k.off || []).forEach(function (id) { if (!ids[id]) errs.push('"off" names unknown element ' + id); });
    if (typeof k.expect !== 'number') errs.push('"expect" must be a number');
    return errs;
  };
  /* Structural check of a circuit simulation config (used at build time). */
  M.validateCircuit = function (cfg) {
    const errs = [], ids = dict(), nodes = Object.assign(dict(), cfg.nodes);
    const elements = cfg.elements || [];
    if (!elements.length) errs.push('circuit has no elements');
    Object.keys(nodes).forEach(function (n) {
      if (!M.IDENT.test(n)) errs.push('node name "' + n + '" must be letters and digits, starting with a letter');
      const at = nodes[n].at;
      if (!Array.isArray(at) || at.length !== 2 || !at.every(isFinite)) errs.push('node ' + n + ': "at" must be [x, y]');
    });
    elements.forEach(function (e) {
      const t = CKT_TERMS[e.type];
      if (!e.id || !M.IDENT.test(e.id)) errs.push('element id "' + e.id + '" must be letters and digits, starting with a letter');
      if (ids[e.id]) errs.push('duplicate element id ' + e.id); ids[e.id] = e;
      if (!t) { errs.push((e.id || '?') + ': unknown type ' + e.type); return; }
      t.forEach(function (k) { if (!nodes[e[k]]) errs.push(e.id + ': terminal "' + k + '" must name a node listed in "nodes"'); });
      if (e[t[0]] === e[t[1]]) errs.push(e.id + ': both terminals are the same node');
      if ((e.type === 'R' || e.type === 'V' || e.type === 'I') && typeof e.value !== 'number') errs.push(e.id + ': numeric value required');
      if (e.type === 'R' && !(e.value > 0)) errs.push(e.id + ': resistance must be greater than 0');
      if (e.type === 'S' && typeof e.closed !== 'boolean') errs.push(e.id + ': switch needs closed: true or false');
    });
    if (cfg.ground != null && !nodes[cfg.ground]) errs.push('ground "' + cfg.ground + '" is not a node');
    (cfg.adjust || []).forEach(function (a) {
      const e = ids[a.id];
      if (!e || ['R', 'V', 'I'].indexOf(e.type) < 0) { errs.push('adjust: ' + a.id + ' is not an R, V or I element'); return; }
      if (!(a.max > a.min) || !(a.step > 0)) errs.push('adjust ' + a.id + ': needs min < max and step > 0');
      if (e.type === 'R' && !(a.min > 0)) errs.push('adjust ' + a.id + ': resistance slider must start above 0');
    });
    (cfg.toggles || []).forEach(function (t) { if (!ids[t.id]) errs.push('toggle: unknown element ' + t.id); });
    if (cfg.thevenin) {
      const th = cfg.thevenin;
      if (!nodes[th.a] || !nodes[th.b]) errs.push('thevenin: a and b must be nodes');
      (th.exclude || []).forEach(function (x) { if (!ids[x]) errs.push('thevenin: unknown excluded element ' + x); });
    }
    (cfg.req || []).forEach(function (q) {
      if (!M.IDENT.test(q.name || '')) errs.push('req: name "' + q.name + '" must be letters and digits');
      if (!nodes[q.a] || !nodes[q.b]) errs.push('req ' + q.name + ': a and b must be nodes');
    });
    (cfg.readouts || []).forEach(function (r) {
      if (!M.IDENT.test(r.name || '')) errs.push('readout name "' + r.name + '" must be letters and digits');
      try { M.compile(r.expr); } catch (e) { errs.push('readout ' + r.name + ': ' + e.message); }
    });
    if (!errs.length) { const s = M.solveCircuit(cfg); if (!s.ok) errs.push('starting circuit does not solve: ' + s.error); }
    return errs;
  };
  /* Every named quantity a circuit simulation exposes (goals, conditions, readout formulas). */
  M.circuitOutputs = function (cfg) {
    const o = {}, els = cfg.elements || [];
    const r = M.solveCircuit(cfg);
    M.circuitNodes(cfg).forEach(function (n) { o['V_' + n] = r.ok ? r.V[n] : NaN; });
    els.forEach(function (e) {
      if (e.value != null) o[e.id] = e.value;
      o['on_' + e.id] = e.type === 'S' ? (e.closed ? 1 : 0) : (e.off ? 0 : 1);
      o['I_' + e.id] = r.ok ? r.I[e.id] : NaN;
      o['P_' + e.id] = r.ok ? r.P[e.id] : NaN;
    });
    o.Ptotal = r.ok ? r.Ptotal : NaN; o.Pdelivered = r.ok ? r.Pdelivered : NaN;
    if (cfg.thevenin) {
      const t = M.thevenin(cfg, cfg.thevenin.a, cfg.thevenin.b, cfg.thevenin.exclude);
      o.Vth = t.Vth; o.Rth = t.Rth; o.In = t.In; o.Pmax = t.Pmax;
    }
    (cfg.req || []).forEach(function (q) { o[q.name] = M.reqCircuit(cfg, q.a, q.b); });
    (cfg.readouts || []).forEach(function (q) { try { o[q.name] = M.compile(q.expr)(o); } catch (e) { o[q.name] = NaN; } });
    return { outputs: o, result: r };
  };

  /* ---------- Boolean expressions: NOT (! ~ NOT, postfix ') > AND (& * · AND) > XOR (^ XOR) > OR (| + OR) ---------- */
  M.compileBool = function (src) {
    const toks = [], re = /\s*(?:([A-Za-z_][A-Za-z0-9_]*)|([01])|(\S))/y;
    let m; const s = String(src).trim();
    while ((m = re.exec(s)) && m[0].length) {
      if (m[1]) {
        const w = m[1].toUpperCase();
        toks.push(['AND', 'OR', 'XOR', 'NOT'].indexOf(w) >= 0 ? { op: w } : { id: m[1] });
      } else if (m[2]) toks.push({ k: +m[2] });
      else if (m[3]) {
        const c = m[3], map = { '&': 'AND', '*': 'AND', '·': 'AND', '|': 'OR', '+': 'OR', '^': 'XOR', '!': 'NOT', '~': 'NOT', "'": 'POST', '(': '(', ')': ')' };
        if (!map[c]) throw new Error('Boolean expression "' + src + '": unexpected "' + c + '"');
        toks.push({ op: map[c] });
      }
    }
    let i = 0;
    const err = function (msg) { throw new Error('Boolean expression "' + src + '": ' + msg); };
    const isOp = function (o) { return toks[i] && toks[i].op === o; };
    function orE() { let l = xorE(); while (isOp('OR')) { i++; const a = l, b = xorE(); l = function (sc) { return a(sc) | b(sc); }; } return l; }
    function xorE() { let l = andE(); while (isOp('XOR')) { i++; const a = l, b = andE(); l = function (sc) { return a(sc) ^ b(sc); }; } return l; }
    function andE() { let l = notE(); while (isOp('AND')) { i++; const a = l, b = notE(); l = function (sc) { return a(sc) & b(sc); }; } return l; }
    function notE() { if (isOp('NOT')) { i++; const a = notE(); return function (sc) { return 1 - a(sc); }; } return post(); }
    function post() { let a = atom(); while (isOp('POST')) { i++; const x = a; a = function (sc) { return 1 - x(sc); }; } return a; }
    function atom() {
      const t = toks[i];
      if (!t) err('ends too early');
      if (t.op === '(') { i++; const a = orE(); if (!isOp(')')) err('missing )'); i++; return a; }
      if (t.k != null) { i++; return function () { return t.k; }; }
      if (t.id) {
        i++;
        return function (sc) {
          if (!sc || !Object.prototype.hasOwnProperty.call(sc, t.id)) throw new Error('Boolean expression "' + src + '": unknown signal ' + t.id);
          return sc[t.id] ? 1 : 0;
        };
      }
      return err('unexpected ' + (t.op || '?'));
    }
    const f = orE();
    if (i < toks.length) err('unexpected ' + (toks[i].op || toks[i].id || toks[i].k));
    return f;
  };

  /* ---------- logic gate networks ---------- */
  M.GATES = {
    AND: function (v) { return v.every(Boolean) ? 1 : 0; },
    OR: function (v) { return v.some(Boolean) ? 1 : 0; },
    XOR: function (v) { return v.reduce(function (a, x) { return a ^ (x ? 1 : 0); }, 0); },
    NAND: function (v) { return 1 - M.GATES.AND(v); },
    NOR: function (v) { return 1 - M.GATES.OR(v); },
    XNOR: function (v) { return 1 - M.GATES.XOR(v); },
    NOT: function (v) { return v[0] ? 0 : 1; },
    BUF: function (v) { return v[0] ? 1 : 0; },
  };
  M.gateFits = function (type, n) { return (type === 'NOT' || type === 'BUF') ? n === 1 : (!!M.GATES[type] && n >= 2); };
  M.logicEval = function (net, inVals) {
    const val = {}, byId = dict(), state = dict();
    (net.inputs || []).forEach(function (p) { val[p.name] = inVals && inVals[p.name] ? 1 : 0; });
    (net.gates || []).forEach(function (g) { byId[g.id] = g; });
    function ev(id) {
      if (Object.prototype.hasOwnProperty.call(val, id)) return val[id];
      const g = byId[id];
      if (!g) throw new Error('Unknown signal ' + id);
      if (state[id] === 1) throw new Error('Feedback loop through gate ' + id);
      state[id] = 1;
      const v = M.GATES[g.type](g.in.map(ev));
      state[id] = 2; val[id] = v; return v;
    }
    (net.gates || []).forEach(function (g) { ev(g.id); });
    (net.outputs || []).forEach(function (o) { val[o.name] = ev(o.from); });
    return val;
  };
  M.truthTable = function (net) {
    const ins = net.inputs || [], n = ins.length, rows = [];
    for (let k = 0; k < (1 << n); k++) {
      const iv = {};
      ins.forEach(function (p, j) { iv[p.name] = (k >> (n - 1 - j)) & 1; });
      rows.push({ inputs: iv, values: M.logicEval(net, iv) });
    }
    return rows;
  };
  M.logicTargetsMatch = function (net, targets) { // {name: 1|0}
    const rows = M.truthTable(net), out = {};
    (targets || []).forEach(function (t) {
      const f = M.compileBool(t.expr);
      out[t.name] = rows.every(function (r) { return r.values[t.output] === f(r.inputs); }) ? 1 : 0;
    });
    return out;
  };
  M.validateLogic = function (cfg) {
    const errs = [], names = dict();
    const ins = cfg.inputs || [], gates = cfg.gates || [], outs = cfg.outputs || [];
    if (!ins.length || ins.length > 6) errs.push('logic: needs 1 to 6 inputs');
    const claim = function (n, what) {
      if (!M.IDENT.test(n || '')) errs.push(what + ' name "' + n + '" must be letters and digits');
      if (names[n]) errs.push('name ' + n + ' is used twice'); names[n] = what;
    };
    ins.forEach(function (p) { claim(p.name, 'input'); });
    gates.forEach(function (g) {
      claim(g.id, 'gate');
      if (!M.GATES[g.type]) errs.push('gate ' + g.id + ': unknown type ' + g.type);
      else if (!M.gateFits(g.type, (g.in || []).length)) errs.push('gate ' + g.id + ': ' + g.type + ' cannot take ' + (g.in || []).length + ' inputs');
    });
    outs.forEach(function (o) { claim(o.name, 'output'); });
    gates.forEach(function (g) { (g.in || []).forEach(function (s) { if (names[s] !== 'input' && names[s] !== 'gate') errs.push('gate ' + g.id + ': unknown input signal ' + s); }); });
    outs.forEach(function (o) { if (names[o.from] !== 'gate' && names[o.from] !== 'input') errs.push('output ' + o.name + ': unknown source ' + o.from); });
    (cfg.editable || []).forEach(function (ed) {
      const g = gates.find(function (x) { return x.id === ed.id; });
      if (!g) { errs.push('editable: unknown gate ' + ed.id); return; }
      (ed.types || []).forEach(function (t) { if (!M.gateFits(t, g.in.length)) errs.push('editable ' + ed.id + ': ' + t + ' does not fit ' + g.in.length + ' inputs'); });
      if ((ed.types || []).indexOf(g.type) < 0) errs.push('editable ' + ed.id + ': starting type ' + g.type + ' must be in its list');
    });
    (cfg.targets || []).forEach(function (t) {
      claim(t.name, 'target');
      if (!outs.some(function (o) { return o.name === t.output; })) errs.push('target ' + t.name + ': unknown output ' + t.output);
    });
    if (!errs.length) {
      try { M.truthTable(cfg); } catch (e) { errs.push('logic: ' + e.message); }
      (cfg.targets || []).forEach(function (t) {
        try { const f = M.compileBool(t.expr); M.truthTable(cfg).forEach(function (r) { f(r.inputs); }); } catch (e) { errs.push('target ' + t.name + ': ' + e.message); }
      });
    }
    return errs;
  };

  return M;
})();
if (typeof module !== 'undefined') module.exports = LGSCore;
