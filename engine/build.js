/* Build a playable game from a spec.
   Usage: node build.js <spec.json> <out-dir>
   Writes <id>.html (standalone, opens from disk) and <id>.fragment.html (for publishing as a page).
   Refuses to build if the core tests fail, the spec is invalid, or a formula check fails. */
const fs = require('fs'), path = require('path'), cp = require('child_process');
const here = __dirname, C = require('./core.js');
const [specPath, outDir] = process.argv.slice(2);
if (!specPath || !outDir) { console.error('Usage: node build.js <spec.json> <out-dir>'); process.exit(2); }

cp.execFileSync(process.execPath, [path.join(here, 'verify.js')], { stdio: 'inherit' });

const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const SIM_TYPES = ['paramPlot', 'distribution', 'sampling', 'matrix2d', 'circuit', 'logic'];
const errs = C.validateSpec(spec, SIM_TYPES);

/* Formula checks: a paramPlot whose formula was transcribed from the material carries `checks`
   (worked examples from the source). All must pass for T2; a T2 level with no checks is rejected. */
Object.keys(spec.levels || {}).forEach(function (id) {
  const lv = spec.levels[id], c = (spec.concepts || []).find((x) => x.id === id);
  if (!lv.sim || !c) return;
  const cfg = lv.sim.config || {};
  try {
    if (lv.sim.type === 'paramPlot') {
      const f = C.compile(cfg.expr); if (cfg.reference) C.compile(cfg.reference);
      (cfg.readouts || []).forEach((r) => C.compile(r.expr));
      /* run every formula once: a misspelt parameter only fails when evaluated, and would draw an empty plot */
      const at = {}; (cfg.params || []).forEach((p) => { at[p.name] = (cfg.values && cfg.values[p.name] != null) ? cfg.values[p.name] : p.value; });
      if (!cfg.x || !(cfg.x.max > cfg.x.min)) errs.push(id + ': x needs min < max');
      else {
        const x = (cfg.x.min + cfg.x.max) / 2; f(Object.assign({ x: x }, at));
        if (cfg.reference) C.compile(cfg.reference)(Object.assign({ x: x }, cfg.referenceValues || {}));
      }
      (cfg.readouts || []).forEach((r) => C.compile(r.expr)(at));
      const checks = cfg.checks || [];
      if (c.tier === 'T2' && !checks.length) errs.push(id + ': T2 needs at least one check from the source');
      checks.forEach(function (k, i) {
        const got = (k.expr ? C.compile(k.expr) : f)(k.scope);
        const tol = k.tol != null ? k.tol : Math.abs(k.expect) * 1e-6 + 1e-12;
        if (!(Math.abs(got - k.expect) <= tol)) errs.push(id + ': check ' + (i + 1) + ' failed (got ' + got + ', source says ' + k.expect + ')');
      });
    }
    if ((lv.sim.type === 'distribution' || lv.sim.type === 'sampling') && !C.dist[cfg.family]) errs.push(id + ': unknown distribution ' + cfg.family);
    if (lv.sim.type === 'circuit') {
      const ce = C.validateCircuit(cfg);
      ce.forEach((m) => errs.push(id + ': ' + m));
      /* Circuit checks: a quantity the source states (a worked answer) must come out of the solver.
         {output, expect, tol?, set?: {elementId: value}, off?: [elementId]} — `off` opens switches too. */
      if (!ce.length) (cfg.checks || []).forEach(function (k, i) {
        const bad = C.circuitCheckErrors(cfg, k);
        if (bad.length) { bad.forEach((m) => errs.push(id + ': circuit check ' + (i + 1) + ': ' + m)); return; }
        const els = cfg.elements.map(function (e) {
          const c = Object.assign({}, e);
          if (k.set && k.set[e.id] != null) c.value = k.set[e.id];
          if ((k.off || []).indexOf(e.id) >= 0) { if (e.type === 'S') c.closed = false; else c.off = true; }
          return c;
        });
        const got = C.circuitOutputs(Object.assign({}, cfg, { elements: els })).outputs[k.output];
        const tol = k.tol != null ? k.tol : Math.abs(k.expect) * 1e-6 + 1e-9;
        if (!(Math.abs(got - k.expect) <= tol)) errs.push(id + ': circuit check ' + (i + 1) + ' failed (' + k.output + ' = ' + got + ', source says ' + k.expect + ')');
      });
      if (c.tier === 'T2' && !(cfg.checks || []).length) errs.push(id + ': T2 circuit needs at least one check from the source');
    }
    if (lv.sim.type === 'logic') C.validateLogic(cfg).forEach((m) => errs.push(id + ': ' + m));
  } catch (e) { errs.push(id + ': ' + e.message); }
  /* every output named in a goal or target must exist on the simulation */
  const known = { paramPlot: (cfg.params || []).map((p) => p.name).concat((cfg.readouts || []).map((r) => r.name)),
    distribution: ['mean', 'variance', 'sd', 'prob', 'a', 'b'].concat(((C.dist[cfg.family] || {}).params || []).map((p) => p.name)),
    sampling: ['n', 'reps', 'meanOfMeans', 'sdOfMeans', 'theoreticalSE', 'popMean', 'popSd'],
    matrix2d: ['a', 'b', 'c', 'd', 'det', 'trace', 'eig1', 'eig2', 'area', 'complex'],
    circuit: lv.sim.type === 'circuit' && !C.validateCircuit(cfg).length ? Object.keys(C.circuitOutputs(cfg).outputs) : [],
    logic: lv.sim.type === 'logic' ? (cfg.inputs || []).map((p) => p.name).concat((cfg.gates || []).map((g) => g.id), (cfg.outputs || []).map((o) => o.name), (cfg.targets || []).map((t) => t.name)) : [] }[lv.sim.type] || [];
  const conds = [];
  (lv.explore || []).forEach((e) => (e.goals || []).forEach((g) => conds.push(g)));
  (lv.items || []).forEach((it) => (it.conditions || []).forEach((g) => conds.push(g)));
  /* an explore step that is already solved when the level opens teaches nothing */
  const start = startOutputs(lv.sim.type, cfg), first = (lv.explore || [])[0];
  if (start && first && (first.goals || []).length && C.checkConditions(start, first.goals).every(Boolean)) errs.push(id + ': the first explore goal is already met by the starting state');
  conds.forEach(function (g) { if (known.indexOf(g.output) < 0) errs.push(id + ': condition uses unknown output "' + g.output + '"'); if (!g.label) errs.push(id + ': every condition needs a label'); });
});
if (errs.length) { console.error('Spec rejected:\n - ' + errs.join('\n - ')); process.exit(1); }

/* what the simulation reports before the learner touches it (null when it cannot be known without a browser) */
function startOutputs(type, cfg) {
  const val = (p) => (cfg.values && cfg.values[p.name] != null) ? cfg.values[p.name] : p.value;
  try {
    if (type === 'circuit') return C.circuitOutputs(cfg).outputs;
    if (type === 'logic') { const v = {}; cfg.inputs.forEach((p) => { v[p.name] = cfg.values && cfg.values[p.name] ? 1 : 0; }); return Object.assign(C.logicEval(cfg, v), C.logicTargetsMatch(cfg, cfg.targets)); }
    if (type === 'paramPlot') { const o = {}; (cfg.params || []).forEach((p) => { o[p.name] = val(p); }); const s = Object.assign({}, o); (cfg.readouts || []).forEach((r) => { o[r.name] = C.compile(r.expr)(s); }); return o; }
    if (type === 'matrix2d') { const v = Object.assign({ a: 1, b: 0, c: 0, d: 1 }, cfg.values), m = C.mat2(v.a, v.b, v.c, v.d); return Object.assign(v, { det: m.det, trace: m.trace, eig1: m.eig1, eig2: m.eig2, area: Math.abs(m.det), complex: m.complex ? 1 : 0 }); }
    if (type === 'distribution' && cfg.interval) {
      const d = C.dist[cfg.family], o = {}; d.params.forEach((p) => { o[p.name] = val(Object.assign({}, p, (cfg.paramRanges || {})[p.name])); });
      const prob = C.prob(cfg.family, o, cfg.interval.a, cfg.interval.b), variance = d.variance(o), mean = d.mean(o);
      return Object.assign(o, cfg.interval, { mean: mean, variance: variance, sd: Math.sqrt(variance), prob: prob });
    }
  } catch (e) { /* reported by the checks above */ }
  return null;
}

const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
['core.js', 'sims.js', 'runtime.js'].forEach(function (f) { // a syntax error here would ship as a blank page
  try { new (require('vm').Script)(read(f), { filename: f }); } catch (e) { console.error('Engine file ' + f + ' does not parse: ' + e.message); process.exit(1); }
});
/* Fonts travel inside the page, so a game looks the same offline and contacts no one. Greek is added only when the
   game uses it. Both families are under the SIL Open Font License (engine/fonts/). */
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+2009,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2044,U+20AC,U+2122,U+2191,U+2193,U+2212';
const FONTS = [
  { family: 'Inter', file: 'inter-latin.woff2', weight: '100 900', range: LATIN },
  { family: 'Inter', file: 'inter-greek.woff2', weight: '100 900', range: 'U+0370-03FF', only: /[\u0370-\u03ff]/ },
  { family: 'Space Grotesk', file: 'space-grotesk-latin.woff2', weight: '300 700', range: LATIN },
];
const shownText = JSON.stringify(spec) + read('sims.js') + (/"(poisson|exponential|normal)"/.test(JSON.stringify(spec)) ? read('core.js') : '');
const fontCss = FONTS.filter((f) => !f.only || f.only.test(shownText)).map((f) =>
  '@font-face{font-family:"' + f.family + '";font-weight:' + f.weight + ';font-display:swap;unicode-range:' + f.range +
  ';src:url(data:font/woff2;base64,' + fs.readFileSync(path.join(here, 'fonts', f.file)).toString('base64') + ') format("woff2")}').join('\n');
const fragment = [
  '<title>' + esc(spec.meta.title) + '</title>',
  '<meta name="claude:viewport-fit-sides" content="cover">',
  '<style>\n' + fontCss + '\n' + read('style.css') + '</style>',
  '<div id="app"></div>',
  '<script type="application/json" id="lgs-spec">' + JSON.stringify(spec).replace(/</g, '\\u003c') + '</script>',
  '<script>\n' + read('core.js') + '\n' + read('sims.js') + '\n' + read('runtime.js') + '</script>',
].join('\n');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, spec.meta.id + '.fragment.html'), fragment);
fs.writeFileSync(path.join(outDir, spec.meta.id + '.html'),
  '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' + fragment.replace('<div id="app">', '</head>\n<body>\n<div id="app">') + '\n</body>\n</html>\n');
const tiers = {}; spec.concepts.forEach((c) => { tiers[c.tier] = (tiers[c.tier] || 0) + 1; });
console.log('Built ' + spec.meta.id + ': ' + spec.concepts.length + ' concepts ' + JSON.stringify(tiers));
