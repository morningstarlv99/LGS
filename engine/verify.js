/* Known-answer tests for the LGS core. Run: node verify.js — exit code 1 on any failure. */
const C = require('./core.js');
let pass = 0, fail = 0;
function near(name, got, want, tol) {
  const ok = Math.abs(got - want) <= (tol == null ? 1e-9 : tol);
  ok ? pass++ : (fail++, console.log('FAIL ' + name + ': got ' + got + ', want ' + want));
}
function truthy(name, v) { v ? pass++ : (fail++, console.log('FAIL ' + name)); }
const ev = (s, sc) => C.compile(s)(sc || {});

// expression compiler
near('precedence', ev('2+3*4'), 14);
near('power right-assoc', ev('2^3^2'), 512);
near('unary minus vs power', ev('-2^2'), -4);
near('negative exponent', ev('2^-1'), 0.5);
near('parens', ev('(1+2)*(3-1)/4'), 1.5);
near('functions', ev('sin(pi/2)+ln(e)+sqrt(16)'), 6);
near('variables', ev('A*sin(w*x+p)', { A: 2, w: 1, x: Math.PI / 2, p: 0 }), 2);
near('sci notation', ev('1.5e3/3'), 500);
near('multi-arg', ev('max(1,7,3)-min(4,2)'), 5);
let threw = false; try { ev('2*(3+'); } catch (e) { threw = true; } truthy('syntax error throws', threw);
threw = false; try { ev('q+1'); } catch (e) { threw = true; } truthy('unknown variable throws', threw);

// special functions (reference values: standard tables)
near('erfc(0)', C.erfc(0), 1, 1e-14);
near('erfc(0.5)', C.erfc(0.5), 0.4795001221869535, 1e-12);
near('erfc(1)', C.erfc(1), 0.15729920705028513, 1e-12);
near('erfc(2.4)', C.erfc(2.4), 6.885138966450786e-4, 1e-11);
near('erfc(3)', C.erfc(3), 2.209049699858544e-5, 1e-14);
near('erfc(-1)', C.erfc(-1), 1.8427007929497148, 1e-12);
near('Phi(0)', C.normCdf(0), 0.5, 1e-14);
near('Phi(1)', C.normCdf(1), 0.8413447460685429, 1e-12);
near('Phi(1.96)', C.normCdf(1.96), 0.9750021048517795, 1e-12);
near('Phi(-2.5)', C.normCdf(-2.5), 0.006209665325776132, 1e-12);
near('Phi(4)', C.normCdf(4), 0.9999683287581669, 1e-12);
near('lgamma(5)=ln 24', C.lgamma(5), Math.log(24), 1e-11);
near('lgamma(0.5)=ln sqrt(pi)', C.lgamma(0.5), 0.5 * Math.log(Math.PI), 1e-11);
near('lgamma(101)=ln 100!', C.lgamma(101), 363.73937555556347, 1e-9);

// distributions
const D = C.dist;
near('normal 68%', C.prob('normal', { mu: 0, sigma: 1 }, -1, 1), 0.6826894921370859, 1e-12);
near('normal 95%', C.prob('normal', { mu: 10, sigma: 2 }, 6.08, 13.92), 0.9500042097035591, 1e-12);
near('normal pdf peak', D.normal.pdf(0, { mu: 0, sigma: 1 }), 0.3989422804014327, 1e-14);
near('exp cdf', D.exponential.cdf(1, { lambda: 2 }), 1 - Math.exp(-2), 1e-14);
near('exp mean', D.exponential.mean({ lambda: 4 }), 0.25);
near('uniform prob', C.prob('uniform', { a: 0, b: 4 }, 1, 2), 0.25, 1e-14);
near('uniform var', D.uniform.variance({ a: 0, b: 6 }), 3);
near('binom pmf(10,.5,5)', D.binomial.pdf(5, { n: 10, p: 0.5 }), 252 / 1024, 1e-12);
near('binom pmf(20,.3,0)', D.binomial.pdf(0, { n: 20, p: 0.3 }), Math.pow(0.7, 20), 1e-13);
near('binom P(X<=2), n=5 p=.5', C.prob('binomial', { n: 5, p: 0.5 }, 0, 2), 0.5, 1e-12);
let s = 0; for (let k = 0; k <= 40; k++) s += D.binomial.pdf(k, { n: 40, p: 0.37 }); near('binom sums to 1', s, 1, 1e-11);
near('poisson pmf(3;2)', D.poisson.pdf(3, { lambda: 2 }), Math.exp(-2) * 8 / 6, 1e-13);
near('poisson P(X<=1), l=1', C.prob('poisson', { lambda: 1 }, 0, 1), 2 * Math.exp(-1), 1e-12);
near('prob empty interval', C.prob('normal', { mu: 0, sigma: 1 }, 2, 1), 0);
// numerical integration of each continuous pdf agrees with its cdf
[['normal', { mu: 1, sigma: 1.5 }, -1, 2.5], ['exponential', { lambda: 0.7 }, 0.2, 3], ['uniform', { a: -1, b: 3 }, 0, 2]].forEach(function (t) {
  const n = 20000, h = (t[3] - t[2]) / n; let a = 0;
  for (let i = 0; i < n; i++) a += D[t[0]].pdf(t[2] + (i + 0.5) * h, t[1]) * h;
  near(t[0] + ' pdf integrates to cdf difference', a, C.prob(t[0], t[1], t[2], t[3]), 1e-7);
});
// samplers: seeded, reproducible, and consistent with the stated mean and variance
Object.keys(D).forEach(function (f) {
  const p = {}; D[f].params.forEach((q) => { p[q.name] = q.value; });
  const r = C.rng(12345), N = 200000; let m = 0, v = 0; const xs = [];
  for (let i = 0; i < N; i++) { const x = D[f].sample(p, r); xs.push(x); m += x; }
  m /= N; xs.forEach((x) => { v += (x - m) * (x - m); }); v /= N - 1;
  const se = Math.sqrt(D[f].variance(p) / N);
  near(f + ' sample mean', m, D[f].mean(p), 5 * se);
  near(f + ' sample variance', v, D[f].variance(p), 0.03 * D[f].variance(p));
});
truthy('rng reproducible', C.rng(7)() === C.rng(7)());

// matrices
let m2 = C.mat2(2, 0, 0, 3); near('det diag', m2.det, 6); near('eig1 diag', m2.eig1, 3); near('eig2 diag', m2.eig2, 2);
m2 = C.mat2(2, 1, 1, 2); near('eig symmetric', m2.eig1, 3); near('eig symmetric 2', m2.eig2, 1);
m2 = C.mat2(0, -1, 1, 0); truthy('rotation has complex eigenvalues', m2.complex && Math.abs(m2.im - 1) < 1e-12 && m2.det === 1);
m2 = C.mat2(1, 2, 2, 4); near('singular det', m2.det, 0); near('singular eig', m2.eig2, 0);

// answer checking
truthy('numeric within tol', C.checkNumeric(0.16, { answer: 0.1587, tol: 0.005 }));
truthy('numeric outside tol', !C.checkNumeric(0.17, { answer: 0.1587, tol: 0.005 }));
truthy('numeric relTol', C.checkNumeric(102, { answer: 100, relTol: 0.02 }));
truthy('numeric NaN', !C.checkNumeric(NaN, { answer: 1, tol: 1 }));
truthy('conditions', C.checkConditions({ a: 0.5, b: 3 }, [{ output: 'a', target: 0.5, tol: 0.01 }, { output: 'b', min: 4 }]).join() === 'true,false');
truthy('condition on missing output fails', C.checkConditions({}, [{ output: 'x', min: 0 }])[0] === false);

// mastery model
const now = 1e12, day = 864e5;
let rec = C.newRecord();
truthy('new', C.status(rec, now) === 'new');
C.updateMastery(rec, { phase: 'predict', correct: true, attempts: 1, hints: 0, difficulty: 1 }, now);
C.updateMastery(rec, { phase: 'apply', correct: true, attempts: 1, hints: 0, difficulty: 1 }, now);
C.updateMastery(rec, { phase: 'transfer', correct: true, attempts: 1, hints: 0, difficulty: 1 }, now);
rec.completed = true;
truthy('completing an easy level is not mastery', C.status(rec, now) === 'completed' && !C.isMastered(rec));
C.updateMastery(rec, { phase: 'transfer', correct: true, attempts: 1, hints: 0, difficulty: 2 }, now);
C.updateMastery(rec, { phase: 'transfer', correct: true, attempts: 1, hints: 0, difficulty: 3 }, now);
truthy('clean hard transfer gives mastery', C.status(rec, now) === 'mastered');
truthy('due after 7 days', C.status(rec, now + 8 * day) === 'due');
C.updateMastery(rec, { phase: 'transfer', correct: true, attempts: 1, hints: 0, difficulty: 2 }, now + 8 * day);
truthy('retention logged on re-test', rec.retention.length === 1 && rec.retention[0].ok);
rec = C.newRecord();
for (let i = 0; i < 6; i++) C.updateMastery(rec, { phase: 'transfer', correct: true, attempts: 2, hints: 1, difficulty: 3 }, now);
truthy('hinted answers never reach mastery', !C.isMastered(rec) && rec.m <= 0.5);
rec = C.newRecord();
C.updateMastery(rec, { phase: 'apply', correct: false, attempts: 2, hints: 1, difficulty: 2, misconceptions: ['a', 'a'] }, now);
truthy('misconceptions counted', rec.misc.a === 2 && rec.m === 0);
near('outcome clean', C.outcome({ correct: true, attempts: 1, hints: 0 }), 1);
near('outcome second try', C.outcome({ correct: true, attempts: 2, hints: 0 }), 0.5);
near('outcome wrong', C.outcome({ correct: false, attempts: 2, hints: 0 }), 0);
const items = [{ id: 'a', phase: 'apply', difficulty: 1 }, { id: 'b', phase: 'apply', difficulty: 2 }, { id: 'c', phase: 'apply', difficulty: 3 }];
truthy('pick easy for low mastery', C.pickItem(items, 'apply', 0.1, []).id === 'a');
truthy('pick hard for high mastery', C.pickItem(items, 'apply', 0.9, []).id === 'c');
truthy('pick skips used', C.pickItem(items, 'apply', 0.9, ['c']).id === 'b');
truthy('pick easier after failure', C.pickItem(items, 'apply', 0.9, ['b'], 1).id === 'a');
truthy('pick none left', C.pickItem(items, 'predict', 0.5, []) === null);

// ---------- linear solver ----------
let xs = C.solveLinear([[2, 1], [1, 3]], [3, 5]); near('2x2 solve x', xs[0], 0.8, 1e-12); near('2x2 solve y', xs[1], 1.4, 1e-12);
xs = C.solveLinear([[0, 2, 1], [1, 1, 1], [2, 0, 3]], [5, 6, 13]); // zero first pivot forces a row swap; exact answer (2, 1, 3)
near('pivoted solve x0', xs[0], 2, 1e-12); near('pivoted solve x1', xs[1], 1, 1e-12); near('pivoted solve x2', xs[2], 3, 1e-12);
truthy('singular detected', C.solveLinear([[1, 2], [2, 4]], [1, 2]) === null);

// ---------- DC circuits: textbook known answers ----------
const R = (id, a, b, value) => ({ id: id, type: 'R', a: a, b: b, value: value });
const Vs = (id, plus, minus, value) => ({ id: id, type: 'V', plus: plus, minus: minus, value: value });
const Is = (id, from, to, value) => ({ id: id, type: 'I', from: from, to: to, value: value });
let r = C.solveCircuit({ ground: 'g', elements: [Vs('V1', 'a', 'g', 12), R('R1', 'a', 'm', 4), R('R2', 'm', 'g', 8)] });
truthy('divider solves', r.ok); near('divider V_m', r.V.m, 8, 1e-12); near('divider I', r.I.R1, 1, 1e-12);
near('source current out of +', r.I.V1, 1, 1e-12); near('source absorbs -12 W', r.P.V1, -12, 1e-12); near('delivered 12 W', r.Pdelivered, 12, 1e-12);
const lvl1 = { ground: 'g', elements: [Vs('V1', 'a', 'g', 12), R('R1', 'a', 'b', 4), R('R2', 'b', 'g', 6), R('R3', 'b', 'g', 12)] };
r = C.solveCircuit(lvl1);
near('series-parallel V_b', r.V.b, 6, 1e-12); near('I_R1', r.I.R1, 1.5, 1e-12); near('I_R2', r.I.R2, 1, 1e-12); near('I_R3', r.I.R3, 0.5, 1e-12);
const sup = { ground: 'g', elements: [Vs('V1', 'a', 'g', 12), R('R1', 'a', 'b', 6), R('R2', 'b', 'g', 3), Is('I1', 'g', 'b', 2)] };
near('superposition both', C.solveCircuit(sup).V.b, 8, 1e-12);
near('superposition V only', C.solveCircuit({ ground: 'g', elements: sup.elements.map((e) => e.id === 'I1' ? Object.assign({}, e, { off: true }) : e) }).V.b, 4, 1e-12);
near('superposition I only', C.solveCircuit({ ground: 'g', elements: sup.elements.map((e) => e.id === 'V1' ? Object.assign({}, e, { off: true }) : e) }).V.b, 4, 1e-12);
near('power is not superposable', C.solveCircuit(sup).P.R2, 64 / 3, 1e-9);
const thv = { ground: 'g', elements: [Vs('V1', 'a', 'g', 18), R('R1', 'a', 'b', 6), R('R2', 'b', 'g', 3), R('R3', 'b', 'c', 2), R('RL', 'c', 'g', 4)] };
let t = C.thevenin(thv, 'c', 'g', ['RL']);
near('Vth', t.Vth, 6, 1e-12); near('Rth', t.Rth, 4, 1e-12); near('Norton I_N', t.In, 1.5, 1e-12); near('Pmax', t.Pmax, 2.25, 1e-12);
const pAt = (rl) => C.solveCircuit({ ground: 'g', elements: thv.elements.map((e) => e.id === 'RL' ? R('RL', 'c', 'g', rl) : e) }).P.RL;
truthy('max power at RL = Rth', pAt(4) > pAt(3.9) && pAt(4) > pAt(4.1)); near('P at RL = Rth', pAt(4), 2.25, 1e-12);
const delta = { elements: [R('Rab', 'a', 'b', 6), R('Rbc', 'b', 'c', 9), R('Rca', 'c', 'a', 3)] };
near('delta R a-b', C.reqCircuit(delta, 'a', 'b'), 4, 1e-12); near('delta R b-c', C.reqCircuit(delta, 'b', 'c'), 4.5, 1e-12); near('delta R c-a', C.reqCircuit(delta, 'c', 'a'), 2.5, 1e-12);
const star = { elements: [R('Ra', 'x', 'n', 1), R('Rb', 'y', 'n', 3), R('Rc', 'z', 'n', 1.5)] };
near('star R x-y', C.reqCircuit(star, 'x', 'y'), 4, 1e-12); near('star R y-z', C.reqCircuit(star, 'y', 'z'), 4.5, 1e-12); near('star R z-x', C.reqCircuit(star, 'z', 'x'), 2.5, 1e-12);
const bridge = { elements: [R('R1', 'A', 'C', 6), R('R2', 'A', 'D', 3), R('R3', 'C', 'D', 9), R('R4', 'C', 'B', 5), R('R5', 'D', 'B', 6.5)] };
near('unbalanced bridge R_AB', C.reqCircuit(bridge, 'A', 'B'), 5, 1e-12);
r = C.solveCircuit({ ground: 'B', elements: [Vs('V1', 'A', 'B', 10), R('R1', 'A', 'C', 10), R('R2', 'C', 'B', 20), R('R3', 'A', 'D', 5), R('R4', 'D', 'B', 10), R('R5', 'C', 'D', 7)] });
near('balanced bridge carries no current', r.I.R5, 0, 1e-12);
r = C.solveCircuit({ ground: 'g', elements: [Is('I1', 'g', 'a', 3), R('R1', 'a', 'g', 4)] });
near('current source into R', r.V.a, 12, 1e-12); near('current source absorbs -36 W', r.P.I1, -36, 1e-12);
r = C.solveCircuit({ ground: 'g', elements: [Vs('V1', 'a', 'g', 12), R('R1', 'a', 'b', 6), { id: 'S1', type: 'S', a: 'b', b: 'g', closed: true }] });
near('closed switch shorts', r.V.b, 0, 1e-12); near('switch current', r.I.S1, 2, 1e-12);
r = C.solveCircuit({ ground: 'g', elements: [Vs('V1', 'a', 'g', 12), R('R1', 'a', 'b', 6), { id: 'S1', type: 'S', a: 'b', b: 'g', closed: false }] });
near('open switch: no current', r.I.R1, 0, 1e-12); near('open switch: V_b floats to 12', r.V.b, 12, 1e-12);
// source transformation: 3 A ∥ 4 Ω behaves like 12 V in series with 4 Ω for any load
[1, 4, 10].forEach(function (rl) {
  const a1 = C.solveCircuit({ ground: 'g', elements: [Is('I1', 'g', 'a', 3), R('Rp', 'a', 'g', 4), R('RL', 'a', 'g', rl)] }).V.a;
  const a2 = C.solveCircuit({ ground: 'g', elements: [Vs('V1', 'x', 'g', 12), R('Rs', 'x', 'a', 4), R('RL', 'a', 'g', rl)] }).V.a;
  near('source transformation, load ' + rl + ' Ω', a1, a2, 1e-12);
});
// failure modes are reported, not hidden
truthy('parallel voltage sources rejected', !C.solveCircuit({ ground: 'g', elements: [Vs('V1', 'a', 'g', 5), Vs('V2', 'a', 'g', 6)] }).ok);
truthy('current source with no path rejected', !C.solveCircuit({ ground: 'g', elements: [Is('I1', 'g', 'a', 1), R('R1', 'b', 'g', 1)] }).ok);
truthy('zero resistance rejected', !C.solveCircuit({ ground: 'g', elements: [Vs('V1', 'a', 'g', 5), R('R1', 'a', 'g', 0)] }).ok);
truthy('shorted source rejected', !C.solveCircuit({ ground: 'g', elements: [Vs('V1', 'a', 'g', 5), { id: 'W1', type: 'W', a: 'a', b: 'g' }] }).ok);
truthy('disconnected terminals give infinite resistance', C.reqCircuit({ elements: [R('R1', 'a', 'b', 1), R('R2', 'c', 'd', 1)] }, 'a', 'c') === Infinity);
r = C.solveCircuit({ ground: 'g', elements: [Vs('V1', 'a', 'g', 5), R('R1', 'a', 'g', 5), R('R2', 'p', 'q', 2), Is('I1', 'q', 'p', 1)] });
truthy('floating sub-network solved relative to itself', r.ok && Math.abs(r.V.p - r.V.q - 2) < 1e-12 && r.floating.indexOf('p') >= 0 && r.floating.indexOf('a') < 0);

// ---------- DC circuits: randomized invariants (KCL, Ohm, source constraints, Tellegen, superposition, Norton = Vth/Rth) ----------
(function () {
  const rnd = C.rng(424242), pick = (k) => Math.floor(rnd() * k);
  let checked = 0, worst = 0;
  for (let trial = 0; trial < 300; trial++) {
    const nn = 3 + pick(5), nodes = ['g']; for (let i = 1; i < nn; i++) nodes.push('n' + i);
    const els = [];
    for (let i = 1; i < nn; i++) els.push(R('T' + i, nodes[i], nodes[pick(i)], 0.5 + rnd() * 20)); // spanning tree keeps it connected
    const extra = pick(nn + 2);
    for (let i = 0; i < extra; i++) { const a = pick(nn), b = pick(nn); if (a !== b) els.push(R('X' + i, nodes[a], nodes[b], 0.5 + rnd() * 20)); }
    const nv = 1 + pick(2), ni = pick(3);
    for (let i = 0; i < nv; i++) { const a = pick(nn), b = pick(nn); if (a !== b) els.push(Vs('V' + i, nodes[a], nodes[b], -20 + rnd() * 40)); }
    for (let i = 0; i < ni; i++) { const a = pick(nn), b = pick(nn); if (a !== b) els.push(Is('I' + i, nodes[a], nodes[b], -5 + rnd() * 10)); }
    const ckt = { ground: 'g', elements: els }, s = C.solveCircuit(ckt);
    if (!s.ok) continue; // a random voltage-source loop; rejection is tested above
    checked++;
    const leave = {}; nodes.forEach((n) => { leave[n] = 0; });
    els.forEach(function (e) {
      if (e.type === 'R') { leave[e.a] += s.I[e.id]; leave[e.b] -= s.I[e.id]; worst = Math.max(worst, Math.abs(s.V[e.a] - s.V[e.b] - s.I[e.id] * e.value)); }
      if (e.type === 'V') { leave[e.plus] -= s.I[e.id]; leave[e.minus] += s.I[e.id]; worst = Math.max(worst, Math.abs(s.V[e.plus] - s.V[e.minus] - e.value)); }
      if (e.type === 'I') { leave[e.from] += e.value; leave[e.to] -= e.value; }
    });
    nodes.forEach((n) => { worst = Math.max(worst, Math.abs(leave[n])); });
    worst = Math.max(worst, Math.abs(s.Ptotal) / 1000);
    const srcs = els.filter((e) => e.type === 'V' || e.type === 'I');
    const sum = {}; nodes.forEach((n) => { sum[n] = 0; });
    srcs.forEach(function (only) {
      const part = C.solveCircuit({ ground: 'g', elements: els.map((e) => (e.type === 'V' || e.type === 'I') && e !== only ? Object.assign({}, e, { off: true }) : e) });
      nodes.forEach((n) => { sum[n] += part.V[n]; });
    });
    nodes.forEach((n) => { worst = Math.max(worst, Math.abs(sum[n] - s.V[n]) / 100); });
    const a = nodes[1 + pick(nn - 1)], th = C.thevenin(ckt, a, 'g', []);
    if (isFinite(th.Rth) && th.Rth > 1e-6 && isFinite(th.In)) worst = Math.max(worst, Math.abs(th.In - th.Vth / th.Rth) / 100);
    if (isFinite(th.Vth)) worst = Math.max(worst, Math.abs(th.Vth - (s.V[a] - s.V.g)));
  }
  truthy('random circuits: at least 200 solved (' + checked + ')', checked >= 200);
  near('random circuits: worst residual across all invariants', worst, 0, 1e-9);
})();

// ---------- Boolean expressions ----------
const bv = (s, sc) => C.compileBool(s)(sc);
truthy('AND binds tighter than OR', bv('A | B & C', { A: 0, B: 1, C: 0 }) === 0);
truthy('NOT binds tightest', bv('!A & B', { A: 0, B: 1 }) === 1);
truthy('postfix complement', bv("A' & B'", { A: 0, B: 0 }) === 1 && bv("A' & B'", { A: 1, B: 0 }) === 0 && bv("(A & B)'", { A: 1, B: 1 }) === 0);
truthy('XOR chain is parity', [0, 1, 2, 3, 4, 5, 6, 7].every((k) => bv('A ^ B ^ C', { A: k >> 2 & 1, B: k >> 1 & 1, C: k & 1 }) === ((k >> 2 & 1) ^ (k >> 1 & 1) ^ (k & 1))));
truthy('word operators', bv('A AND NOT B OR C', { A: 1, B: 0, C: 0 }) === 1 && bv('a xor b', { a: 1, b: 1 }) === 0);
truthy('plus and times notation', bv('A*B + C', { A: 1, B: 0, C: 1 }) === 1);
threw = false; try { bv('A & (B', { A: 1, B: 1 }); } catch (e) { threw = true; } truthy('bool syntax error throws', threw);
threw = false; try { bv('A & Q', { A: 1 }); } catch (e) { threw = true; } truthy('bool unknown signal throws', threw);
truthy('trailing spaces allowed', bv('A & B  ', { A: 1, B: 1 }) === 1);

// ---------- logic gates ----------
const defs = { AND: (a, b) => a & b, OR: (a, b) => a | b, XOR: (a, b) => a ^ b, NAND: (a, b) => 1 - (a & b), NOR: (a, b) => 1 - (a | b), XNOR: (a, b) => 1 - (a ^ b) };
Object.keys(defs).forEach(function (g) {
  truthy(g + ' truth table', [0, 1, 2, 3].every((k) => C.GATES[g]([k >> 1, k & 1]) === defs[g](k >> 1, k & 1)));
});
truthy('3-input AND/OR/XOR', [0, 1, 2, 3, 4, 5, 6, 7].every(function (k) {
  const v = [k >> 2 & 1, k >> 1 & 1, k & 1];
  return C.GATES.AND(v) === (k === 7 ? 1 : 0) && C.GATES.OR(v) === (k ? 1 : 0) && C.GATES.XOR(v) === (v[0] ^ v[1] ^ v[2]);
}));
truthy('NOT', C.GATES.NOT([0]) === 1 && C.GATES.NOT([1]) === 0);
const net = (gates, outs, ins) => ({ inputs: (ins || ['A', 'B']).map((n) => ({ name: n })), gates: gates, outputs: outs });
const nandXor = net([{ id: 'g1', type: 'NAND', in: ['A', 'B'] }, { id: 'g2', type: 'NAND', in: ['A', 'g1'] }, { id: 'g3', type: 'NAND', in: ['B', 'g1'] }, { id: 'g4', type: 'NAND', in: ['g2', 'g3'] }], [{ name: 'Y', from: 'g4' }]);
truthy('XOR from four NAND gates', C.logicTargetsMatch(nandXor, [{ name: 'x', output: 'Y', expr: 'A ^ B' }]).x === 1);
truthy('De Morgan: NOT(A AND B) = NOT A OR NOT B', C.logicTargetsMatch(net([{ id: 'g', type: 'NAND', in: ['A', 'B'] }], [{ name: 'Y', from: 'g' }]), [{ name: 'd', output: 'Y', expr: '!A | !B' }]).d === 1);
truthy('mismatch detected', C.logicTargetsMatch(nandXor, [{ name: 'x', output: 'Y', expr: 'A | B' }]).x === 0);
const fa = net([{ id: 'x1', type: 'XOR', in: ['A', 'B'] }, { id: 's', type: 'XOR', in: ['x1', 'C'] }, { id: 'c1', type: 'AND', in: ['A', 'B'] }, { id: 'c2', type: 'AND', in: ['x1', 'C'] }, { id: 'co', type: 'OR', in: ['c1', 'c2'] }],
  [{ name: 'S', from: 's' }, { name: 'Cout', from: 'co' }], ['A', 'B', 'C']);
truthy('full adder equals arithmetic', C.truthTable(fa).every((row) => row.values.S + 2 * row.values.Cout === row.inputs.A + row.inputs.B + row.inputs.C));
truthy('truth table order: first input is the high bit', JSON.stringify(C.truthTable(nandXor).map((r) => r.inputs.A + '' + r.inputs.B)) === '["00","01","10","11"]');
truthy('feedback loop rejected', C.validateLogic(net([{ id: 'g1', type: 'AND', in: ['A', 'g2'] }, { id: 'g2', type: 'OR', in: ['B', 'g1'] }], [{ name: 'Y', from: 'g2' }])).length > 0);
truthy('NOT with two inputs rejected', C.validateLogic(net([{ id: 'g1', type: 'NOT', in: ['A', 'B'] }], [{ name: 'Y', from: 'g1' }])).length > 0);
truthy('valid network accepted', C.validateLogic(nandXor).length === 0);

// regressions
const thrown = (f) => { try { f(); return false; } catch (e) { return true; } };
truthy('built-in object names are not functions', thrown(() => C.compile('constructor(1)')) && thrown(() => C.compile('toString()')));
near('binomial p = 1', D.binomial.pdf(5, { n: 5, p: 1 }), 1, 1e-12); near('binomial p = 0', D.binomial.pdf(0, { n: 5, p: 0 }), 1, 1e-12);
near('poisson rate 0', D.poisson.pdf(0, { lambda: 0 }), 1, 1e-12);
let falseComplex = 0;
for (let a = -30; a <= 30; a++) for (let k = -30; k <= 30; k++) if (k) { const m = C.mat2(+((a + k) / 10).toFixed(1), k / 10, -k / 10, +((a - k) / 10).toFixed(1)); if (m.complex || m.eig1 !== m.eig2) falseComplex++; }
near('repeated eigenvalue never reported as complex or split', falseComplex, 0);
const reads = (text, answer, unit, tol) => C.parseAnswer(text, unit).some((v) => C.checkNumeric(v, { answer: answer, tol: tol || 1e-9 }));
truthy('1,000 is a thousand', reads('1,000', 1000)); truthy('2,400 is 2400', reads('2,400', 2400)); truthy('1,234,567.5', reads('1,234,567.5', 1234567.5));
truthy('0,25 is a decimal comma', reads('0,25', 0.25)); truthy('1,571 may be pi/2', reads('1,571', Math.PI / 2, null, 0.01)); truthy('0,250 is not 250', !reads('0,250', 250));
truthy('max(1,2) keeps its comma', reads('max(1,2)', 2)); truthy('unit, minus sign, percent, pi', reads('50 Hz', 50, 'Hz') && reads('\u22123', -3) && reads('15%', 0.15) && reads('π/2', Math.PI / 2));
truthy('words and blanks are not answers', !C.parseAnswer('abc').length && !C.parseAnswer('').length && !C.parseAnswer('1/0').length);
const big = C.solveCircuit({ ground: 'G', elements: [{ id: 'V', type: 'V', plus: 'A', minus: 'G', value: 10 }, { id: 'R1', type: 'R', a: 'A', b: 'B', value: 1e13 }, { id: 'R2', type: 'R', a: 'B', b: 'G', value: 1e13 }] });
truthy('very large resistors still solve', big.ok); near('very large resistors divide', big.ok ? big.V.B : NaN, 5, 1e-9);
const odd = C.solveCircuit({ ground: 'G', nodes: ['G', 'A', 'constructor'], elements: [{ id: 'V', type: 'V', plus: 'A', minus: 'G', value: 10 }, { id: 'R', type: 'R', a: 'A', b: 'G', value: 5 }] });
truthy('a node may have any name', odd.isolated.length === 1 && Number.isNaN(odd.V.constructor));
const good = require('../games/demo-spec.json'), broken = (f) => { const s = JSON.parse(JSON.stringify(good)); f(s); return C.validateSpec(s).length > 0; };
truthy('demo spec valid', C.validateSpec(good).length === 0);
[['no sources', (s) => { delete s.meta.sources; }], ['id with a path', (s) => { s.meta.id = '../x'; }], ['concept in two chapters', (s) => { s.chapters[1].levels.push(s.chapters[0].levels[0]); }],
  ['prerequisite loop', (s) => { s.concepts[0].prereqs = [s.concepts[1].id]; s.concepts[1].prereqs = [s.concepts[0].id]; }], ['flagged concept in a chapter', (s) => { s.chapters[0].levels.push('mgf'); }],
  ['difficulty 4', (s) => { s.levels.normal.items[0].difficulty = 4; }], ['unknown phase', (s) => { s.levels.normal.items.push(Object.assign({}, s.levels.normal.items[0], { id: 'zz', phase: 'aply' })); }],
  ['unmasterable level', (s) => { s.levels.normal.items.forEach((i) => { if (i.phase === 'transfer') i.difficulty = 1; }); }], ['level without a concept', (s) => { s.levels.ghost = s.levels.normal; }],
].forEach((t) => truthy('spec rejected: ' + t[0], broken(t[1])));
const rec0 = C.updateMastery(C.newRecord(), { phase: 'apply', correct: true, attempts: 1, hints: 0 }, 1);
truthy('good progress survives cleaning', JSON.stringify(C.cleanStore({ records: { a: rec0 }, last: 'a' })) === JSON.stringify({ records: { a: rec0 }, last: 'a' }));
truthy('damaged progress is dropped, not fatal', [null, 5, 'x', [], { records: null }, { records: { a: null } }].every((r) => !Object.keys(C.cleanStore(r).records).length));
const mended = C.cleanStore({ records: { a: { m: 9, answered: 'x' } } }).records.a;
truthy('a partial record is repaired', mended.m === 1 && mended.answered === 0 && mended.byPhase.apply.n === 0);
const r0 = C.rng(99), landed = [0, 0, 0, 0]; let whole = true;
for (let i = 0; i < 4000; i++) { const p = C.shuffle(4, r0); landed[p.indexOf(0)]++; whole = whole && p.slice().sort().join() === '0,1,2,3'; }
truthy('shuffle keeps every option and spreads them evenly', whole && landed.every((n) => Math.abs(n - 1000) < 150));
const ckt1 = { elements: [{ id: 'V1' }, { id: 'R1' }] };
truthy('worked-answer check with a misspelt element rejected', C.circuitCheckErrors(ckt1, { expect: 6, set: { R9: 1 } }).length === 1 && C.circuitCheckErrors(ckt1, { expect: 6, off: ['Vx'] }).length === 1 && !C.circuitCheckErrors(ckt1, { expect: 6, set: { R1: 4 }, off: ['V1'] }).length);
truthy('missing prompt rejected', broken((s) => { delete s.levels.normal.items[0].prompt; }));

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
