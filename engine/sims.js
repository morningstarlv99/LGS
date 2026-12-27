/* LGS simulation building blocks. Each one: create(host, config, onChange, uid) -> { outputs(), draw() }.
   All numbers come from LGSCore, which verify.js checks against known answers. */
const LGSSims = (function () {
  const C = LGSCore;
  const active = [];

  function el(tag, attrs, kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (k) { if (k) e.appendChild(k); });
    return e;
  }
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function fmt(v, d) {
    if (v === Infinity) return '∞';
    if (v === -Infinity) return '−∞';
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a < 1e-12) return '0';
    if (a !== 0 && (a < 0.001 || a >= 1e5)) return v.toExponential(2);
    return String(+v.toFixed(d == null ? 3 : d));
  }
  function slider(uid, p, value, oninput) {
    const id = 'sim-' + uid + '-' + p.name;
    const out = el('output', { for: id, text: fmt(value) });
    const inp = el('input', { type: 'range', id: id, min: p.min, max: p.max, step: p.step, value: value });
    const speak = function () { inp.setAttribute('aria-valuetext', fmt(+inp.value)); }; speak();
    inp.addEventListener('input', function () { out.textContent = fmt(+inp.value); speak(); oninput(+inp.value); });
    return el('div', { class: 'slider' }, [el('label', { for: id, text: p.label || p.name }), inp, out]);
  }
  function readouts(host) {
    const box = el('dl', { class: 'readouts' }); host.appendChild(box);
    return function (pairs) {
      box.textContent = '';
      pairs.forEach(function (p) { // [label, value, digits, unit]
        const v = typeof p[1] === 'string' ? p[1] : fmt(p[1], p[2]);
        const unit = p[3] && v !== '—' && v !== '∞' && v !== '−∞' ? ' ' + p[3] : '';
        box.appendChild(el('div', {}, [el('dt', { text: p[0] }), el('dd', { text: v + unit })]));
      });
    };
  }
  function ticks(lo, hi, n) {
    const span = hi - lo; if (!(span > 0)) return [lo];
    const s0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(s0))), r = s0 / mag;
    const step = (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag, out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9 * span; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return out;
  }
  function Plot(host, height, label) {
    const cv = el('canvas', { class: 'plot', role: 'img', 'aria-label': label || 'Simulation plot' });
    host.appendChild(el('div', { class: 'plot-wrap' }, [cv]));
    const ctx = cv.getContext('2d');
    const P = { W: 0, H: height, ctx: ctx, cv: cv };
    P.fit = function () {
      const w = Math.max(240, Math.floor(cv.parentElement.clientWidth)), dpr = window.devicePixelRatio || 1;
      P.W = w; cv.style.height = P.H + 'px'; cv.width = Math.round(w * dpr); cv.height = Math.round(P.H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, P.H);
      ctx.font = '11px ' + (css('--font-body') || 'sans-serif'); ctx.lineJoin = 'round';
      return P;
    };
    P.frame = function (xr, yr, xl, yl) {
      const L = 46, R = 12, T = 10, B = 34, W = P.W, H = P.H;
      const X = (x) => L + (x - xr[0]) / (xr[1] - xr[0]) * (W - L - R);
      const Y = (y) => H - B - (y - yr[0]) / (yr[1] - yr[0]) * (H - T - B);
      ctx.strokeStyle = css('--line'); ctx.fillStyle = css('--muted'); ctx.lineWidth = 1;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ticks(xr[0], xr[1], Math.max(3, Math.floor(W / 80))).forEach(function (t) {
        ctx.beginPath(); ctx.moveTo(X(t), T); ctx.lineTo(X(t), H - B); ctx.stroke(); ctx.fillText(fmt(t, 4), X(t), H - B + 5);
      });
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ticks(yr[0], yr[1], 5).forEach(function (t) {
        ctx.beginPath(); ctx.moveTo(L, Y(t)); ctx.lineTo(W - R, Y(t)); ctx.stroke(); ctx.fillText(fmt(t, 4), L - 6, Y(t));
      });
      ctx.strokeStyle = css('--muted'); ctx.strokeRect(L + 0.5, T + 0.5, W - L - R - 1, H - T - B - 1);
      ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      if (xl) ctx.fillText(xl, W - R, H - 2);
      if (yl) { ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = css('--ink'); ctx.fillText(yl, L + 6, T + 5); }
      ctx.save(); ctx.beginPath(); ctx.rect(L, T, W - L - R, H - T - B); ctx.clip();
      return { X: X, Y: Y, end: function () { ctx.restore(); } };
    };
    P.curve = function (f, pts, color, dash, width) {
      ctx.beginPath(); let pen = false;
      pts.forEach(function (p) {
        if (!isFinite(p[1])) { pen = false; return; }
        pen ? ctx.lineTo(f.X(p[0]), f.Y(p[1])) : ctx.moveTo(f.X(p[0]), f.Y(p[1])); pen = true;
      });
      ctx.strokeStyle = color; ctx.lineWidth = width || 2.25; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
    };
    return P;
  }
  function initValues(defs, config) {
    const v = {}; defs.forEach(function (p) { v[p.name] = (config.values && config.values[p.name] != null) ? config.values[p.name] : p.value; }); return v;
  }
  function mergeDefs(defs, config) { // config.paramRanges: {name:{min,max,step}} overrides; config.locked: [names]
    return defs.map(function (p) { return Object.assign({}, p, (config.paramRanges || {})[p.name] || {}); });
  }
  const isLocked = (config, name) => (config.locked || []).indexOf(name) >= 0;

  const types = {};

  /* paramPlot — any formula y = f(x; parameters). The general-purpose block for closed-form relationships. */
  types.paramPlot = function (host, config, onChange, uid) {
    const f = C.compile(config.expr), ref = config.reference ? C.compile(config.reference) : null;
    const vals = initValues(config.params, config);
    const outs = (config.readouts || []).map(function (r) { return { name: r.name, label: r.label, fn: C.compile(r.expr), digits: r.digits }; });
    const plot = Plot(host, 280, config.title || 'Plot of ' + config.expr);
    const ctl = el('div', { class: 'controls' }); host.appendChild(ctl);
    config.params.forEach(function (p) { if (!isLocked(config, p.name)) ctl.appendChild(slider(uid, p, vals[p.name], function (v) { vals[p.name] = v; draw(); onChange(); })); });
    const show = readouts(host);
    function series(fn, scope) {
      const pts = [], N = 400, x0 = config.x.min, x1 = config.x.max;
      for (let i = 0; i <= N; i++) { const x = x0 + (x1 - x0) * i / N; let y; try { y = fn(Object.assign({ x: x }, scope)); } catch (e) { y = NaN; } pts.push([x, y]); }
      return pts;
    }
    function outputs() { const o = Object.assign({}, vals); outs.forEach(function (r) { try { o[r.name] = r.fn(vals); } catch (e) { o[r.name] = NaN; } }); return o; }
    function draw() {
      const pts = series(f, vals), rp = ref ? series(ref, config.referenceValues || {}) : null;
      let lo = config.y && config.y.min, hi = config.y && config.y.max;
      if (lo == null || hi == null) {
        const ys = pts.concat(rp || []).map((p) => p[1]).filter(isFinite);
        if (!ys.length) ys.push(0, 1); // formula undefined everywhere at these settings
        const a = Math.min.apply(null, ys), b = Math.max.apply(null, ys), pad = (b - a || 1) * 0.08;
        if (lo == null) lo = a - pad; if (hi == null) hi = b + pad;
      }
      plot.fit(); const fr = plot.frame([config.x.min, config.x.max], [lo, hi], config.x.label, config.y && config.y.label);
      if (rp) plot.curve(fr, rp, css('--plot2'), [6, 5]);
      plot.curve(fr, pts, css('--accent')); fr.end();
      const o = outputs(); show(outs.map((r) => [r.label, o[r.name], r.digits]));
    }
    /* the curve in words: its height at five evenly spaced points */
    function describe() {
      const at = [0, 1, 2, 3, 4].map(function (i) { const x = config.x.min + (config.x.max - config.x.min) * i / 4; let y; try { y = f(Object.assign({ x: x }, vals)); } catch (e) { y = NaN; } return fmt(y, 2) + ' at ' + fmt(x, 2); });
      return 'Curve height: ' + at.join(', ');
    }
    draw(); return { outputs: outputs, draw: draw, describe: describe };
  };

  /* distribution — density / mass function with an adjustable interval probability. */
  types.distribution = function (host, config, onChange, uid) {
    const d = C.dist[config.family], defs = mergeDefs(d.params, config), vals = initValues(defs, config);
    let xr = config.x ? [config.x.min, config.x.max] : (function () { const r = d.range(vals), w = r[1] - r[0]; return d.discrete ? r : [r[0] - 0.35 * w, r[1] + 0.35 * w]; })();
    const iv = { a: config.interval ? config.interval.a : xr[0], b: config.interval ? config.interval.b : xr[1] };
    const xr0 = xr, ivMax = [];
    const plot = Plot(host, 280, d.label + ' distribution');
    const ctl = el('div', { class: 'controls' }); host.appendChild(ctl);
    const upd = function (obj, k) { return function (v) { obj[k] = v; draw(); onChange(); }; };
    defs.forEach(function (p) { if (!isLocked(config, p.name)) ctl.appendChild(slider(uid, p, vals[p.name], upd(vals, p.name))); });
    if (config.interval) {
      const st = d.discrete ? 1 : (xr[1] - xr[0]) / 400;
      ['a', 'b'].forEach(function (k) { if (!isLocked(config, k)) {
        const row = slider(uid, { name: k, label: k === 'a' ? 'interval from a' : 'interval to b', min: xr[0], max: xr[1], step: st }, iv[k], upd(iv, k));
        ivMax.push(row.querySelector('input')); ctl.appendChild(row);
      } });
    }
    const show = readouts(host);
    function outputs() {
      const o = Object.assign({}, vals, iv);
      o.mean = d.mean(vals); o.variance = d.variance(vals); o.sd = Math.sqrt(o.variance); o.prob = C.prob(config.family, vals, iv.a, iv.b);
      return o;
    }
    function draw() {
      /* counts: when n or λ grows, the axis and the interval sliders grow with it, or the bars would leave the plot */
      if (d.discrete && !config.x) { xr = [xr0[0], Math.max(xr0[1], d.range(vals)[1], iv.a, iv.b)]; ivMax.forEach(function (inp) { inp.max = xr[1]; }); }
      const pts = []; let peak = 0;
      if (d.discrete) for (let k = Math.ceil(xr[0]); k <= xr[1]; k++) { const y = d.pdf(k, vals); pts.push([k, y]); peak = Math.max(peak, y); }
      else for (let i = 0; i <= 400; i++) { const x = xr[0] + (xr[1] - xr[0]) * i / 400, y = d.pdf(x, vals); pts.push([x, y]); if (isFinite(y)) peak = Math.max(peak, y); }
      const yr = [0, (config.yMax || peak * 1.15) || 1];
      plot.fit(); const pad = d.discrete ? 0.6 : 0;
      const fr = plot.frame([xr[0] - pad, xr[1] + pad], yr, config.xLabel || 'x', d.discrete ? 'P(X = x)' : 'density'), ctx = plot.ctx;
      if (d.discrete) {
        const bw = Math.max(2, Math.min(26, (fr.X(1) - fr.X(0)) * 0.7));
        pts.forEach(function (p) {
          const inI = config.interval && p[0] >= iv.a && p[0] <= iv.b;
          ctx.fillStyle = inI ? css('--accent') : css('--accent-soft');
          ctx.fillRect(fr.X(p[0]) - bw / 2, fr.Y(p[1]), bw, fr.Y(0) - fr.Y(p[1]));
        });
      } else {
        if (config.interval && iv.b > iv.a) {
          ctx.beginPath(); ctx.moveTo(fr.X(iv.a), fr.Y(0));
          pts.forEach(function (p) { if (p[0] >= iv.a && p[0] <= iv.b) ctx.lineTo(fr.X(p[0]), fr.Y(p[1])); });
          ctx.lineTo(fr.X(iv.b), fr.Y(0)); ctx.closePath(); ctx.fillStyle = css('--accent-soft'); ctx.fill();
        }
        plot.curve(fr, pts, css('--accent'));
      }
      fr.end();
      const o = outputs(), rows = [['mean', o.mean], ['variance', o.variance], ['std. dev.', o.sd]];
      if (config.interval) rows.push(['P(' + fmt(iv.a, 2) + ' ≤ X ≤ ' + fmt(iv.b, 2) + ')', o.prob, 4]);
      show(rows);
    }
    draw(); return { outputs: outputs, draw: draw };
  };

  /* sampling — repeated sampling from a population; distribution of the sample mean (CLT, Monte Carlo). */
  types.sampling = function (host, config, onChange, uid) {
    const d = C.dist[config.family], pv = initValues(d.params, config);
    const nDef = Object.assign({ name: 'n', label: 'sample size n', min: 1, max: 200, step: 1, value: 5 }, config.n || {});
    let n = nDef.value, means = [], rng = C.rng(config.seed || 20261112);
    const mu = d.mean(pv), sd = Math.sqrt(d.variance(pv)), xr = [mu - 3 * sd, mu + 3 * sd], BINS = 45;
    const plot = Plot(host, 280, 'Histogram of sample means');
    const ctl = el('div', { class: 'controls' }); host.appendChild(ctl);
    if (!isLocked(config, 'n')) ctl.appendChild(slider(uid, nDef, n, function (v) { n = v; reset(); }));
    function run(k) { for (let i = 0; i < k; i++) { let s = 0; for (let j = 0; j < n; j++) s += d.sample(pv, rng); means.push(s / n); } draw(); onChange(); }
    function reset() { means = []; rng = C.rng(config.seed || 20261112); draw(); onChange(); }
    host.appendChild(el('div', { class: 'btn-row' }, [
      el('button', { type: 'button', class: 'btn', id: 'sim-' + uid + '-run1', text: 'Draw 1 sample', onclick: function () { run(1); } }),
      el('button', { type: 'button', class: 'btn', id: 'sim-' + uid + '-run500', text: 'Draw 500 samples', onclick: function () { run(500); } }),
      el('button', { type: 'button', class: 'btn btn-quiet', id: 'sim-' + uid + '-reset', text: 'Reset', onclick: reset }),
    ]));
    const show = readouts(host);
    function outputs() {
      const k = means.length; let m = NaN, s = NaN;
      if (k) { m = means.reduce((a, b) => a + b, 0) / k; }
      if (k > 1) { s = Math.sqrt(means.reduce((a, b) => a + (b - m) * (b - m), 0) / (k - 1)); }
      return { n: n, reps: k, meanOfMeans: m, sdOfMeans: s, theoreticalSE: sd / Math.sqrt(n), popMean: mu, popSd: sd };
    }
    function draw() {
      const bw = (xr[1] - xr[0]) / BINS, counts = new Array(BINS).fill(0);
      means.forEach(function (m) { const i = Math.floor((m - xr[0]) / bw); if (i >= 0 && i < BINS) counts[i]++; });
      const se = sd / Math.sqrt(n), k = means.length;
      const theoPeak = k * bw / (se * Math.sqrt(2 * Math.PI)), top = Math.max(4, Math.max.apply(null, counts), config.showTheory === false ? 0 : theoPeak) * 1.12;
      plot.fit(); const fr = plot.frame(xr, [0, top], 'sample mean', 'count'), ctx = plot.ctx;
      ctx.fillStyle = css('--accent');
      counts.forEach(function (c, i) { if (c) ctx.fillRect(fr.X(xr[0] + i * bw) + 0.5, fr.Y(c), fr.X(xr[0] + (i + 1) * bw) - fr.X(xr[0] + i * bw) - 1, fr.Y(0) - fr.Y(c)); });
      if (k && config.showTheory !== false) {
        const pts = []; for (let i = 0; i <= 300; i++) { const x = xr[0] + (xr[1] - xr[0]) * i / 300; pts.push([x, k * bw * Math.exp(-0.5 * Math.pow((x - mu) / se, 2)) / (se * Math.sqrt(2 * Math.PI))]); }
        plot.curve(fr, pts, css('--plot2'), [6, 5]);
      }
      ctx.strokeStyle = css('--ink'); ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(fr.X(mu), fr.Y(0)); ctx.lineTo(fr.X(mu), fr.Y(top)); ctx.stroke(); ctx.setLineDash([]);
      fr.end();
      const o = outputs();
      show([['samples drawn', o.reps, 0], ['mean of sample means', o.meanOfMeans], ['spread of sample means (SD)', o.sdOfMeans], ['σ / √n', o.theoreticalSE], ['population mean', mu], ['population SD', sd]]);
    }
    draw(); return { outputs: outputs, draw: draw };
  };

  /* matrix2d — a 2×2 matrix acting on the plane: unit square, basis vectors, determinant, eigenvalues. */
  types.matrix2d = function (host, config, onChange, uid) {
    const names = ['a', 'b', 'c', 'd'], labels = { a: 'a (row 1, col 1)', b: 'b (row 1, col 2)', c: 'c (row 2, col 1)', d: 'd (row 2, col 2)' };
    const defs = names.map(function (k) { return Object.assign({ name: k, label: labels[k], min: -3, max: 3, step: 0.1, value: (k === 'a' || k === 'd') ? 1 : 0 }, (config.paramRanges || {})[k] || {}); });
    const v = initValues(defs, config), R = config.extent || 4.5;
    const plot = Plot(host, 320, 'Plane transformed by the matrix');
    const ctl = el('div', { class: 'controls controls-2' }); host.appendChild(ctl);
    defs.forEach(function (p) { if (!isLocked(config, p.name)) ctl.appendChild(slider(uid, p, v[p.name], function (x) { v[p.name] = x; draw(); onChange(); })); });
    const show = readouts(host);
    function outputs() { const m = C.mat2(v.a, v.b, v.c, v.d); return Object.assign({}, v, { det: m.det, trace: m.trace, eig1: m.eig1, eig2: m.eig2, area: Math.abs(m.det), complex: m.complex ? 1 : 0 }); }
    function draw() {
      plot.fit(); const ctx = plot.ctx, W = plot.W, H = plot.H, s = Math.min(W, H) / (2 * R), cx = W / 2, cy = H / 2;
      const X = (x) => cx + x * s, Y = (y) => cy - y * s, T = (x, y) => [v.a * x + v.b * y, v.c * x + v.d * y];
      ctx.lineWidth = 1; ctx.strokeStyle = css('--line');
      for (let k = -Math.ceil(W / s); k <= Math.ceil(W / s); k++) { ctx.beginPath(); ctx.moveTo(X(k), 0); ctx.lineTo(X(k), H); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, Y(k)); ctx.lineTo(W, Y(k)); ctx.stroke(); }
      ctx.strokeStyle = css('--muted'); ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
      ctx.setLineDash([5, 4]); ctx.strokeRect(X(0), Y(1), s, s); ctx.setLineDash([]);
      const p = [T(0, 0), T(1, 0), T(1, 1), T(0, 1)];
      ctx.beginPath(); p.forEach(function (q, i) { i ? ctx.lineTo(X(q[0]), Y(q[1])) : ctx.moveTo(X(q[0]), Y(q[1])); }); ctx.closePath();
      ctx.fillStyle = css('--accent-soft'); ctx.fill(); ctx.strokeStyle = css('--accent'); ctx.lineWidth = 1.5; ctx.stroke();
      function arrow(q, color, lab) {
        const x = X(q[0]), y = Y(q[1]), ang = Math.atan2(y - cy, x - cx);
        ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 9 * Math.cos(ang - 0.4), y - 9 * Math.sin(ang - 0.4)); ctx.lineTo(x - 9 * Math.cos(ang + 0.4), y - 9 * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill();
        ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(lab, x + 6, y - 4);
      }
      arrow(T(1, 0), css('--accent'), 'image of (1, 0)'); arrow(T(0, 1), css('--plot2'), 'image of (0, 1)');
      const o = outputs(), m = C.mat2(v.a, v.b, v.c, v.d);
      show([['determinant', o.det], ['area of image of unit square', o.area], ['trace', o.trace],
        ['eigenvalues', m.complex ? fmt(m.re) + ' ± ' + fmt(m.im) + 'i (no real eigenvectors)' : fmt(m.eig1) + ' and ' + fmt(m.eig2)]]);
    }
    draw(); return { outputs: outputs, draw: draw };
  };

  /* shared canvas setup for blocks that size their own height */
  function sizeCanvas(cv, W, H) {
    const dpr = window.devicePixelRatio || 1;
    cv.style.height = H + 'px'; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    return ctx;
  }
  function haloText(ctx, str, x, y, align, base, color, weight, size) {
    ctx.font = (weight || 400) + ' ' + size + 'px ' + (css('--font-body') || 'sans-serif');
    ctx.textAlign = align; ctx.textBaseline = base;
    ctx.lineWidth = 4; ctx.strokeStyle = css('--surface'); ctx.strokeText(str, x, y);
    ctx.fillStyle = color; ctx.fillText(str, x, y);
  }
  /* place text on side (dx, dy) of a point: horizontal sides align left/right, vertical sides align top/bottom */
  function sideText(ctx, str, x, y, dx, dy, color, weight, size) {
    if (Math.abs(dx) > Math.abs(dy)) haloText(ctx, str, x, y, dx > 0 ? 'left' : 'right', 'middle', color, weight, size);
    else haloText(ctx, str, x, y, 'center', dy < 0 ? 'bottom' : 'top', color, weight, size);
  }
  function arrowHead(ctx, x, y, ux, uy, size) {
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x - size * ux + size * 0.55 * uy, y - size * uy - size * 0.55 * ux);
    ctx.lineTo(x - size * ux - size * 0.55 * uy, y - size * uy + size * 0.55 * ux);
    ctx.closePath(); ctx.fill();
  }

  /* circuit — a DC network drawn from node positions, with live node voltages, branch currents and power.
     The learner changes element values with sliders and switches sources, loads and switches on and off. */
  types.circuit = function (host, config, onChange, uid) {
    const cfg = { ground: config.ground, nodes: config.nodes, thevenin: config.thevenin, req: config.req, readouts: config.readouts,
      elements: config.elements.map(function (e) { return Object.assign({}, e); }) };
    const byId = {}; cfg.elements.forEach(function (e) { byId[e.id] = e; });
    const show = config.show || {};
    const wrap = el('div', { class: 'plot-wrap' });
    const cv = el('canvas', { class: 'plot', role: 'img', 'aria-label': config.title || 'Circuit diagram' });
    wrap.appendChild(cv); host.appendChild(wrap);
    const errBox = el('p', { class: 'sim-error', hidden: '' }); host.appendChild(errBox);
    const ctl = el('div', { class: 'controls' }); host.appendChild(ctl);
    (config.adjust || []).forEach(function (a) {
      const e = byId[a.id];
      ctl.appendChild(slider(uid, { name: a.id, label: a.label || (a.id + ' (' + C.CKT_UNITS[e.type] + ')'), min: a.min, max: a.max, step: a.step }, e.value, function (v) { e.value = v; update(); }));
    });
    const isOn = (e) => e.type === 'S' ? !!e.closed : !e.off;
    function stateWord(e) {
      if (e.type === 'S') return e.closed ? 'closed' : 'open';
      if (e.type === 'V') return e.off ? 'off (replaced by a short)' : 'on';
      if (e.type === 'I') return e.off ? 'off (replaced by an open)' : 'on';
      return e.off ? 'disconnected' : 'connected';
    }
    if ((config.toggles || []).length) {
      const row = el('div', { class: 'btn-row toggles' });
      config.toggles.forEach(function (t) {
        const e = byId[t.id];
        const b = el('button', { type: 'button', class: 'btn toggle', id: 'sim-' + uid + '-tog-' + t.id });
        const paint = function () { b.setAttribute('aria-pressed', isOn(e) ? 'true' : 'false'); b.textContent = (t.label || e.id) + ': ' + stateWord(e); };
        b.addEventListener('click', function () { if (e.type === 'S') e.closed = !e.closed; else e.off = !e.off; paint(); update(); });
        paint(); row.appendChild(b);
      });
      ctl.appendChild(row);
    }
    const showR = readouts(host);
    let last = null;
    const compute = function () { last = C.circuitOutputs(cfg); return last; };
    function outputs() { return Object.assign({}, (last || compute()).outputs); }
    function update() { compute(); draw(); onChange(); }

    function draw() {
      if (!last) compute();
      const res = last.result, o = last.outputs, solved = res.ok;
      errBox.hidden = solved; errBox.textContent = solved ? '' : res.error;
      const pts = [];
      Object.keys(cfg.nodes).forEach(function (n) { pts.push(cfg.nodes[n].at); (cfg.nodes[n].wires || []).forEach(function (w) { w.forEach(function (p) { pts.push(p); }); }); });
      cfg.elements.forEach(function (e) { (e.draw || []).forEach(function (p) { pts.push(p); }); });
      const xsG = pts.map((p) => p[0]), ysG = pts.map((p) => p[1]);
      const minX = Math.min.apply(null, xsG), maxX = Math.max.apply(null, xsG), minY = Math.min.apply(null, ysG), maxY = Math.max.apply(null, ysG);
      const spanX = Math.max(maxX - minX, 1), spanY = Math.max(maxY - minY, 1);
      const W = Math.max(260, Math.floor(wrap.clientWidth)), fs = W < 460 ? 11 : 12, lh = fs + 4, MAXH = 440;
      const font = css('--font-body') || 'sans-serif';
      const ink = css('--ink'), muted = css('--muted'), accent = css('--accent'), volt = css('--plot2'), surf = css('--surface');
      const mctx = cv.getContext('2d');
      const textW = function (s, size) { mctx.font = '600 ' + size + 'px ' + font; return mctx.measureText(s).width; };
      const DIRS = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0], ne: [1, -1], nw: [-1, -1], se: [1, 1], sw: [-1, 1] };
      const anchor = function (x, y, dx, dy) {
        return Math.abs(dx) > Math.abs(dy) ? { x: x, y: y, align: dx > 0 ? 'left' : 'right', base: 'middle' }
          : { x: x, y: y, align: 'center', base: dy < 0 ? 'bottom' : 'top' };
      };

      /* per-element annotation text and directions (scale-independent) */
      const ann = cfg.elements.map(function (e) {
        const t = C.CKT_TERMS[e.type];
        const pa = e.draw ? e.draw[0] : cfg.nodes[e[t[0]]].at, pb = e.draw ? e.draw[1] : cfg.nodes[e[t[1]]].at;
        const lg = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1, ux = (pb[0] - pa[0]) / lg, uy = (pb[1] - pa[1]) / lg;
        let nx = -uy, ny = ux;
        if (ny > 0.01 || (Math.abs(ny) <= 0.01 && nx < 0)) { nx = -nx; ny = -ny; } // default label side: above or to the right
        if (e.labelFlip) { nx = -nx; ny = -ny; }
        const on = isOn(e);
        let lab = null;
        if (e.type !== 'W' || e.label) {
          const unit = C.CKT_UNITS[e.type];
          lab = e.label || e.id;
          if (e.value != null && unit) lab += ' ' + fmt(e.value) + ' ' + unit;
          if (!on) lab += e.type === 'V' ? ' off: short' : e.type === 'I' ? ' off: open' : e.type === 'S' ? '' : ' removed';
        }
        let curTxt = null, dux = ux, duy = uy;
        if (solved && show.currents !== false && on && (e.type === 'R' || e.type === 'V' || e.type === 'S' || (e.type === 'W' && e.showCurrent))) {
          const i = res.I[e.id];
          if (e.type === 'V') { dux = -ux; duy = -uy; } // positive I_V leaves the + terminal: inside the source it runs minus → plus
          if (i < 0) { dux = -dux; duy = -duy; }
          curTxt = Math.abs(i) > 1e-9 ? fmt(Math.abs(i)) + ' A' : '0 A';
        }
        return { e: e, pa: pa, pb: pb, ux: ux, uy: uy, nx: nx, ny: ny, on: on, lab: lab, curTxt: curTxt, dux: dux, duy: duy, vertical: Math.abs(uy) > Math.abs(ux) };
      });

      /* geometry and label requests at a given scale. Each label lists candidate spots, best first. */
      function geometry(sc, ox, oy) {
        const X = (x) => ox + (x - minX) * sc, Y = (y) => oy + (y - minY) * sc;
        const els = ann.map(function (a) {
          const x1 = X(a.pa[0]), y1 = Y(a.pa[1]), x2 = X(a.pb[0]), y2 = Y(a.pb[1]), len = Math.hypot(x2 - x1, y2 - y1) || 1;
          const half = a.e.type === 'W' ? 0 : Math.min(a.e.type === 'R' ? 22 : 15, len * 0.3);
          return Object.assign({}, a, { x1: x1, y1: y1, x2: x2, y2: y2, mx: (x1 + x2) / 2, my: (y1 + y2) / 2, half: half, ext: a.e.type === 'R' ? 6 : half });
        });
        const reqs = [];
        els.forEach(function (g) {
          if (g.vertical) { // name, value and current stacked on one side, arrow beside them
            const lines = [];
            if (g.lab) lines.push({ text: g.lab, color: g.on ? ink : muted });
            if (g.curTxt) lines.push({ text: g.curTxt, color: accent });
            if (!lines.length) return;
            const off = g.ext + (g.curTxt ? 19 : 9), s0 = g.nx >= 0 ? 1 : -1;
            reqs.push({ pri: 3, lines: lines, size: fs, g: g, cands: [s0, -s0].map(function (sd) { return { x: g.mx + sd * off, y: g.my, align: sd > 0 ? 'left' : 'right', base: 'middle', side: sd }; }) });
          } else {
            if (g.lab) reqs.push({ pri: 3, lines: [{ text: g.lab, color: g.on ? ink : muted }], size: fs,
              cands: [0, 1].map(function (k) { const d = g.ext + 8 + k * lh; return anchor(g.mx + g.nx * d, g.my + g.ny * d, g.nx, g.ny); }) });
            if (g.curTxt) reqs.push({ pri: 2, lines: [{ text: g.curTxt, color: accent }], size: fs, g: g,
              cands: [0, 1].map(function (k) { const d = g.ext + 17 + k * lh; return anchor(g.mx - g.nx * d, g.my - g.ny * d, -g.nx, -g.ny); }) });
          }
        });
        Object.keys(cfg.nodes).forEach(function (n) {
          const nd = cfg.nodes[n];
          if (nd.label === false || n === cfg.ground) return;
          const wantV = show.nodeVoltages !== false, wantName = !!show.nodeNames;
          if (!wantV && !wantName) return;
          const v = solved ? res.V[n] : NaN;
          const str = wantV ? (nd.name || n) + ': ' + (isFinite(v) ? fmt(v) + ' V' : '—') : (nd.name || n);
          const px = X(nd.at[0]), py = Y(nd.at[1]), pref = nd.labelAt || 'ne', cands = [];
          [pref].concat(['n', 'ne', 'nw', 's', 'se', 'sw', 'e', 'w'].filter((d) => d !== pref)).forEach(function (dn, i) {
            const d = DIRS[dn];
            (i === 0 ? [8, 8 + lh] : [8]).forEach(function (dist) {
              cands.push({ x: px + d[0] * dist, y: py + d[1] * dist, align: d[0] > 0 ? 'left' : d[0] < 0 ? 'right' : 'center', base: d[1] < 0 ? 'bottom' : d[1] > 0 ? 'top' : 'middle' });
            });
          });
          reqs.push({ pri: 1, lines: [{ text: str, color: wantV ? volt : ink }], size: fs + (wantV ? 0 : 1), cands: cands });
        });
        reqs.forEach(function (q) { q.w = Math.max.apply(null, q.lines.map((l) => textW(l.text, q.size))); q.h = q.lines.length * lh; });
        return { X: X, Y: Y, els: els, reqs: reqs };
      }
      const boxOf = function (q, c) {
        const l = c.align === 'left' ? c.x : c.align === 'right' ? c.x - q.w : c.x - q.w / 2;
        const t = c.base === 'top' ? c.y : c.base === 'bottom' ? c.y - q.h : c.y - q.h / 2;
        return { l: l, t: t, r: l + q.w, b: t + q.h };
      };

      /* pass 1 at a provisional scale: how far do labels reach beyond the drawing? Size the margins to fit them. */
      const pm = 70;
      let sc = Math.min((W - 2 * pm) / spanX, (MAXH - 80) / spanY);
      let geo = geometry(sc, pm, 40);
      let needL = 0, needR = 0, needT = 0, needB = 0;
      geo.reqs.forEach(function (q) {
        const b = boxOf(q, q.cands[0]);
        needL = Math.max(needL, pm - b.l); needR = Math.max(needR, b.r - (pm + spanX * sc));
        needT = Math.max(needT, 40 - b.t); needB = Math.max(needB, b.b - (40 + spanY * sc));
      });
      const mL = Math.max(20, needL + 6), mR = Math.max(20, needR + 6), mT = Math.max(20, needT + 6), mB = Math.max(26, needB + 6);
      sc = Math.max(12, Math.min((W - mL - mR) / spanX, (MAXH - mT - mB) / spanY));
      const ox = mL + Math.max(0, (W - mL - mR) - spanX * sc) / 2, H = Math.round(spanY * sc + mT + mB);
      geo = geometry(sc, ox, mT);
      const X = geo.X, Y = geo.Y, ctx = sizeCanvas(cv, W, H);
      const line = function (ax, ay, bx, by, color, dash, w) {
        ctx.strokeStyle = color || ink; ctx.lineWidth = w || 2; ctx.setLineDash(dash || []);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
      };
      Object.keys(cfg.nodes).forEach(function (n) {
        (cfg.nodes[n].wires || []).forEach(function (w) {
          ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.beginPath();
          w.forEach(function (p, i) { i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])); });
          ctx.stroke();
        });
      });

      /* symbols; each also reserves its box so labels avoid it */
      const obstacles = [];
      geo.els.forEach(function (g) {
        const e = g.e, ux = g.ux, uy = g.uy, mx = g.mx, my = g.my, half = g.half, on = g.on;
        const ax = mx - ux * half, ay = my - uy * half, bx = mx + ux * half, by = my + uy * half;
        const P = (lx, ly) => [mx + ux * lx - uy * ly, my + uy * lx + ux * ly]; // local (along, across) → canvas
        if (e.type === 'W') { line(g.x1, g.y1, g.x2, g.y2, on ? ink : muted, on ? null : [4, 4]); return; }
        const across = e.type === 'R' ? 7 : half;
        obstacles.push({ l: mx - Math.abs(ux) * half - Math.abs(uy) * across, r: mx + Math.abs(ux) * half + Math.abs(uy) * across,
          t: my - Math.abs(uy) * half - Math.abs(ux) * across, b: my + Math.abs(uy) * half + Math.abs(ux) * across });
        if (e.type === 'R') {
          line(g.x1, g.y1, ax, ay, on ? ink : muted, on ? null : [4, 4]); line(bx, by, g.x2, g.y2, on ? ink : muted, on ? null : [4, 4]);
          ctx.strokeStyle = on ? ink : muted; ctx.lineWidth = 2; ctx.setLineDash(on ? [] : [3, 3]); ctx.beginPath();
          const n = 6, step = 2 * half / n; let p = P(-half, 0); ctx.moveTo(p[0], p[1]);
          for (let k = 0; k < n; k++) { p = P(-half + (k + 0.5) * step, k % 2 ? 6 : -6); ctx.lineTo(p[0], p[1]); }
          p = P(half, 0); ctx.lineTo(p[0], p[1]); ctx.stroke(); ctx.setLineDash([]);
        } else if (e.type === 'V' || e.type === 'I') {
          if (e.type === 'V' && e.off) line(g.x1, g.y1, g.x2, g.y2, ink); // switched-off voltage source is a short
          else { line(g.x1, g.y1, ax, ay, ink); line(bx, by, g.x2, g.y2, ink); } // switched-off current source leaves a gap
          ctx.strokeStyle = on ? ink : muted; ctx.lineWidth = 2; ctx.setLineDash(on ? [] : [3, 3]);
          ctx.beginPath(); ctx.arc(mx, my, half, 0, 2 * Math.PI);
          if (on) { ctx.fillStyle = surf; ctx.fill(); }
          ctx.stroke(); ctx.setLineDash([]);
          if (e.type === 'V' && on) {
            ctx.strokeStyle = ink; ctx.lineWidth = 1.6;
            const pl = P(-half * 0.45, 0), mi = P(half * 0.45, 0), s4 = 3.5;
            ctx.beginPath(); ctx.moveTo(pl[0] - s4, pl[1]); ctx.lineTo(pl[0] + s4, pl[1]); ctx.moveTo(pl[0], pl[1] - s4); ctx.lineTo(pl[0], pl[1] + s4);
            ctx.moveTo(mi[0] - s4, mi[1]); ctx.lineTo(mi[0] + s4, mi[1]); ctx.stroke();
          }
          if (e.type === 'I' && on) {
            const s0 = P(-half * 0.55, 0), s1 = P(half * 0.35, 0);
            line(s0[0], s0[1], s1[0], s1[1], ink, null, 1.8);
            const tip = P(half * 0.6, 0); ctx.fillStyle = ink; arrowHead(ctx, tip[0], tip[1], ux, uy, 7);
          }
        } else if (e.type === 'S') {
          line(g.x1, g.y1, ax, ay, ink); line(bx, by, g.x2, g.y2, ink);
          const lever = e.closed ? P(half, 0) : P(half * 0.75, -half * 0.9);
          line(ax, ay, lever[0], lever[1], ink, null, 2.2);
          ctx.fillStyle = ink; [[ax, ay], [bx, by]].forEach(function (c) { ctx.beginPath(); ctx.arc(c[0], c[1], 2.6, 0, 2 * Math.PI); ctx.fill(); });
        }
      });
      const groundAt = cfg.ground != null && cfg.nodes[cfg.ground] ? cfg.nodes[cfg.ground].at : null;
      if (groundAt && show.ground !== false) {
        const gx = X(groundAt[0]), gy = Y(groundAt[1]);
        line(gx, gy, gx, gy + 8, ink);
        [[10, 8], [6.5, 12], [3, 16]].forEach(function (s) { line(gx - s[0], gy + s[1], gx + s[0], gy + s[1], ink, null, 2); });
        obstacles.push({ l: gx - 11, r: gx + 11, t: gy, b: gy + 18 });
      }
      Object.keys(cfg.nodes).forEach(function (n) {
        const nd = cfg.nodes[n], px = X(nd.at[0]), py = Y(nd.at[1]);
        if (nd.dot === false) return;
        ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(px, py, 3.6, 0, 2 * Math.PI); ctx.fill();
        obstacles.push({ l: px - 4, r: px + 4, t: py - 4, b: py + 4 });
      });

      /* labels: most important first, each at the first candidate spot that does not collide */
      const placed = obstacles.slice();
      const area = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
      const drawArrow = function (g, cx0, cy0) {
        line(cx0 - g.dux * 8, cy0 - g.duy * 8, cx0 + g.dux * 4, cy0 + g.duy * 4, accent, null, 1.8);
        ctx.fillStyle = accent; arrowHead(ctx, cx0 + g.dux * 8, cy0 + g.duy * 8, g.dux, g.duy, 6);
      };
      geo.reqs.slice().sort((a, b) => b.pri - a.pri).forEach(function (q) {
        let best = null, bestCost = Infinity;
        q.cands.forEach(function (c, i) {
          const bx = boxOf(q, c);
          let cost = i * 20;
          placed.forEach(function (p) { cost += area(bx, p); });
          cost += (Math.max(0, -bx.l) + Math.max(0, bx.r - W) + Math.max(0, -bx.t) + Math.max(0, bx.b - H)) * q.h * 4;
          if (cost < bestCost) { bestCost = cost; best = { c: c, bx: bx }; }
        });
        placed.push(best.bx);
        const g = q.g;
        if (g && g.curTxt && g.curTxt !== '0 A') {
          if (g.vertical) drawArrow(g, g.mx + best.c.side * (g.ext + 9), g.my);
          else drawArrow(g, g.mx - g.nx * (g.ext + 9), g.my - g.ny * (g.ext + 9));
        }
        q.lines.forEach(function (ln, k) {
          const tx = best.c.align === 'left' ? best.bx.l : best.c.align === 'right' ? best.bx.r : (best.bx.l + best.bx.r) / 2;
          haloText(ctx, ln.text, tx, best.bx.t + lh * (k + 0.5), best.c.align, 'middle', ln.color, 600, q.size);
        });
      });

      const rows = [];
      (config.readouts || []).forEach(function (q) { if (q.show !== false) rows.push([q.label || q.name, o[q.name], q.digits, q.unit]); });
      (config.req || []).forEach(function (q) { if (q.show !== false) rows.push([q.label || ('resistance ' + q.a + '–' + q.b), o[q.name], q.digits, 'Ω']); });
      if (config.thevenin && config.thevenin.show !== false) rows.push(['Thévenin voltage', o.Vth, 3, 'V'], ['Thévenin resistance', o.Rth, 3, 'Ω'], ['Norton current', o.In, 3, 'A']);
      showR(rows);
    }
    compute(); draw();
    return { outputs: outputs, draw: draw };
  };

  /* logic — a gate network with switchable inputs, gates whose type the learner can change, and a live truth table. */
  types.logic = function (host, config, onChange, uid) {
    const net = {
      inputs: config.inputs.map(function (p) { return Object.assign({}, p); }),
      gates: config.gates.map(function (g) { return Object.assign({}, g, { in: g.in.slice() }); }),
      outputs: config.outputs.map(function (o) { return Object.assign({}, o); }),
    };
    const vals = {}; net.inputs.forEach(function (p) { vals[p.name] = config.values && config.values[p.name] ? 1 : 0; });
    const gateById = {}; net.gates.forEach(function (g) { gateById[g.id] = g; });
    const editable = {}; (config.editable || []).forEach(function (ed) { editable[ed.id] = ed; });
    const targets = config.targets || [];
    const wrap = el('div', { class: 'plot-wrap' });
    const cv = el('canvas', { class: 'plot', role: 'img', 'aria-label': (config.title || 'Logic circuit') + '. The truth table below lists every input combination.' });
    wrap.appendChild(cv); host.appendChild(wrap);
    const ctl = el('div', { class: 'controls' }); host.appendChild(ctl);
    const inRow = el('div', { class: 'btn-row toggles' }), inBtns = {};
    net.inputs.forEach(function (p) {
      const b = el('button', { type: 'button', class: 'btn toggle', id: 'sim-' + uid + '-in-' + p.name, onclick: function () { vals[p.name] ^= 1; update(); } });
      inBtns[p.name] = b; inRow.appendChild(b);
    });
    ctl.appendChild(inRow);
    if ((config.editable || []).length) {
      const grid = el('div', { class: 'gate-pickers' });
      config.editable.forEach(function (ed) {
        const g = gateById[ed.id], id = 'sim-' + uid + '-gate-' + ed.id;
        const sel = el('select', { id: id });
        ed.types.forEach(function (t) { const op = el('option', { value: t, text: t }); if (t === g.type) op.selected = true; sel.appendChild(op); });
        sel.addEventListener('change', function () { g.type = sel.value; update(); });
        grid.appendChild(el('div', { class: 'picker' }, [el('label', { for: id, text: 'Gate ' + (ed.label || ed.id) }), sel]));
      });
      ctl.appendChild(grid);
    }
    const tt = el('div', { class: 'table-wrap tt-wrap' }); host.appendChild(tt);
    let cur = null, rows = null, matches = {};
    function compute() { cur = C.logicEval(net, vals); rows = C.truthTable(net); matches = C.logicTargetsMatch(net, targets); }
    function outputs() { const o = Object.assign({}, cur); targets.forEach(function (t) { o[t.name] = matches[t.name]; }); return o; }
    function update() { compute(); draw(); onChange(); }

    function renderTable() {
      const shown = targets.filter(function (t) { return t.show; }), fns = shown.map(function (t) { return C.compileBool(t.expr); });
      const head = el('tr', {}, net.inputs.map(function (p) { return el('th', { scope: 'col', text: p.name }); })
        .concat(net.outputs.map(function (o) { return el('th', { scope: 'col', class: 'tt-out', text: o.name }); }))
        .concat(shown.map(function (t) { return el('th', { scope: 'col', class: 'tt-target', text: t.label || t.expr }); })));
      const body = rows.map(function (r) {
        const isCur = net.inputs.every(function (p) { return r.inputs[p.name] === vals[p.name]; });
        const cells = net.inputs.map(function (p) { return el('td', { text: String(r.inputs[p.name]) }); });
        net.outputs.forEach(function (o) {
          const miss = shown.some(function (t, j) { return t.output === o.name && fns[j](r.inputs) !== r.values[o.name]; });
          cells.push(el('td', { class: 'tt-out' + (miss ? ' miss' : ''), text: String(r.values[o.name]) }, [miss ? el('span', { class: 'sr', text: ', does not match the target' }) : null]));
        });
        shown.forEach(function (t, j) { cells.push(el('td', { class: 'tt-target', text: String(fns[j](r.inputs)) })); });
        const tr = el('tr', { class: isCur ? 'cur' : '', tabindex: '0', 'aria-current': isCur ? 'true' : null, title: 'Set the inputs to this row' }, cells);
        tr.addEventListener('click', function () { net.inputs.forEach(function (p) { vals[p.name] = r.inputs[p.name]; }); update(); });
        tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); const at = rows.indexOf(r); tr.click(); const again = tt.querySelectorAll('tbody tr')[at]; if (again) again.focus(); } });
        return tr;
      });
      tt.textContent = '';
      tt.appendChild(el('table', { class: 'tt' }, [el('caption', { text: 'Truth table. Choose a row to set the inputs.' }), el('thead', {}, [head]), el('tbody', {}, body)]));
    }

    function draw() {
      if (!cur) compute();
      net.inputs.forEach(function (p) { const b = inBtns[p.name]; b.textContent = p.name + ' = ' + vals[p.name]; b.setAttribute('aria-pressed', vals[p.name] ? 'true' : 'false'); });
      renderTable();
      const W = Math.max(260, Math.floor(wrap.clientWidth)), fs = W < 460 ? 11 : 12;
      const allRows = net.inputs.map((p) => p.row).concat(net.gates.map((g) => g.row), net.outputs.map((o) => o.row));
      const maxRow = Math.max.apply(null, allRows), rowH = 56, mY = 22;
      const H = Math.round(2 * mY + (maxRow + 1) * rowH);
      const yOf = (row) => mY + rowH / 2 + row * rowH;
      const maxCol = Math.max.apply(null, net.gates.map((g) => g.col || 1).concat([1]));
      const ctx = sizeCanvas(cv, W, H);
      /* margins wide enough for the longest input and output name */
      ctx.font = '700 ' + (fs + 1) + 'px ' + (css('--font-body') || 'sans-serif');
      const widest = (list) => Math.max.apply(null, list.map((p) => ctx.measureText(p.name).width));
      const xIn = Math.max(40, Math.ceil(widest(net.inputs)) + 24), xOut = W - Math.max(44, Math.ceil(widest(net.outputs)) + 24);
      const span0 = xIn + 26, span1 = xOut - 30, colW = (span1 - span0) / maxCol;
      const gw = Math.max(34, Math.min(54, colW * 0.42));
      const ink = css('--ink'), muted = css('--muted'), accent = css('--accent'), surf = css('--surface');
      const hi = (v) => v ? accent : muted;
      const geo = {};
      net.gates.forEach(function (g) {
        const n = g.in.length, gh = Math.max(30, 12 * n + 8), cx = span0 + ((g.col || 1) - 0.5) * colW, cy = yOf(g.row);
        const inv = ['NAND', 'NOR', 'XNOR', 'NOT'].indexOf(g.type) >= 0, orish = ['OR', 'NOR', 'XOR', 'XNOR'].indexOf(g.type) >= 0;
        const x0 = cx - gw / 2, x1 = cx + gw / 2, y0 = cy - gh / 2, y1 = cy + gh / 2;
        const pins = g.in.map(function (s, k) {
          const py = y0 + gh * (k + 1) / (n + 1), tt0 = (py - y0) / gh;
          return { x: orish ? x0 + 0.5 * gw * 0.5 * tt0 * (1 - tt0) * 2 : x0, y: py };
        });
        geo[g.id] = { g: g, cx: cx, cy: cy, x0: x0, x1: x1, y0: y0, y1: y1, gh: gh, inv: inv, orish: orish, pins: pins, out: { x: x1 + (inv ? 8 : 0), y: cy } };
      });
      const srcPos = function (s) { if (geo[s]) return geo[s].out; const p = net.inputs.find((q) => q.name === s); return { x: xIn + 12, y: yOf(p.row) }; };
      const wires = [];
      net.gates.forEach(function (g) { g.in.forEach(function (s, k) { wires.push({ s: s, to: geo[g.id].pins[k], k: k }); }); });
      net.outputs.forEach(function (o) { wires.push({ s: o.from, to: { x: xOut - 11, y: yOf(o.row) }, k: 0 }); });
      const fan = {}; wires.forEach(function (w) { fan[w.s] = (fan[w.s] || 0) + 1; });
      const turn = {};
      wires.forEach(function (w) {
        const a = srcPos(w.s), b = w.to;
        let midX = b.x - 12 - 7 * w.k;
        if (midX < a.x + 8) midX = (a.x + b.x) / 2;
        const v = cur[w.s];
        ctx.strokeStyle = hi(v); ctx.lineWidth = v ? 2.6 : 2; ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(midX, a.y); ctx.lineTo(midX, b.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        if (fan[w.s] > 1) (turn[w.s] = turn[w.s] || []).push({ x: midX, y0: a.y, y1: b.y, v: v });
      });
      /* junction dots where one signal branches; wires that cross without a dot are not connected */
      Object.keys(turn).forEach(function (s) {
        const list = turn[s], dots = [];
        list.forEach(function (w) {
          const dir = Math.sign(w.y1 - w.y0);
          const passes = list.some((o) => o !== w && o.x > w.x + 0.5);
          const same = list.filter((o) => o !== w && Math.abs(o.x - w.x) <= 0.5);
          if (passes || same.some((o) => Math.sign(o.y1 - o.y0) !== dir)) dots.push([w.x, w.y0, w.v]);
          if (dir !== 0 && same.some((o) => Math.sign(o.y1 - o.y0) === dir && Math.abs(o.y1 - o.y0) > Math.abs(w.y1 - w.y0) + 0.5)) dots.push([w.x, w.y1, w.v]);
        });
        dots.forEach(function (d) { ctx.fillStyle = hi(d[2]); ctx.beginPath(); ctx.arc(d[0], d[1], 3.4, 0, 2 * Math.PI); ctx.fill(); });
      });
      net.gates.forEach(function (g) {
        const q = geo[g.id], ed = !!editable[g.id];
        ctx.lineWidth = 2; ctx.strokeStyle = ed ? accent : ink; ctx.fillStyle = surf;
        ctx.beginPath();
        if (g.type === 'NOT' || g.type === 'BUF') { ctx.moveTo(q.x0, q.y0); ctx.lineTo(q.x1, q.cy); ctx.lineTo(q.x0, q.y1); ctx.closePath(); }
        else if (q.orish) {
          const bx = g.type === 'XOR' || g.type === 'XNOR' ? q.x0 + 6 : q.x0;
          ctx.moveTo(bx, q.y0); ctx.quadraticCurveTo(bx + (q.x1 - bx) * 0.55, q.y0, q.x1, q.cy);
          ctx.quadraticCurveTo(bx + (q.x1 - bx) * 0.55, q.y1, bx, q.y1); ctx.quadraticCurveTo(bx + gw * 0.25, q.cy, bx, q.y0); ctx.closePath();
        } else {
          const r = q.gh / 2, xm = q.x1 - r;
          ctx.moveTo(q.x0, q.y0); ctx.lineTo(xm, q.y0); ctx.arc(xm, q.cy, r, -Math.PI / 2, Math.PI / 2); ctx.lineTo(q.x0, q.y1); ctx.closePath();
        }
        ctx.fill(); ctx.stroke();
        if (g.type === 'XOR' || g.type === 'XNOR') { ctx.beginPath(); ctx.moveTo(q.x0, q.y0); ctx.quadraticCurveTo(q.x0 + gw * 0.25, q.cy, q.x0, q.y1); ctx.stroke(); }
        if (q.inv) { ctx.beginPath(); ctx.arc(q.x1 + 4, q.cy, 4, 0, 2 * Math.PI); ctx.fillStyle = surf; ctx.fill(); ctx.stroke(); }
        haloText(ctx, (ed ? g.id + ' · ' : '') + g.type, q.cx, q.y1 + 5, 'center', 'top', ed ? accent : muted, ed ? 600 : 500, fs - 1);
      });
      net.inputs.forEach(function (p) {
        const y = yOf(p.row), v = vals[p.name];
        ctx.fillStyle = v ? accent : surf; ctx.strokeStyle = v ? accent : ink; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.rect(xIn - 12, y - 11, 24, 22); ctx.fill(); ctx.stroke();
        haloText(ctx, String(v), xIn, y + 1, 'center', 'middle', v ? surf : ink, 700, fs);
        haloText(ctx, p.name, xIn - 18, y, 'right', 'middle', ink, 700, fs + 1);
      });
      net.outputs.forEach(function (o) {
        const y = yOf(o.row), v = cur[o.name];
        ctx.fillStyle = v ? accent : surf; ctx.strokeStyle = v ? accent : ink; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(xOut, y, 11, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
        haloText(ctx, String(v), xOut, y + 1, 'center', 'middle', v ? surf : ink, 700, fs);
        haloText(ctx, o.name, xOut + 16, y, 'left', 'middle', ink, 700, fs + 1);
      });
    }
    function describe() { return net.inputs.map(function (p) { return p.name + ' = ' + vals[p.name]; }).join(', ') + ' gives ' + net.outputs.map(function (o) { return o.name + ' = ' + cur[o.name]; }).join(', '); }
    compute(); draw();
    return { outputs: outputs, draw: draw, describe: describe };
  };

  let uidN = 0;
  function create(type, host, config, onChange) {
    if (!types[type]) throw new Error('Unknown simulation type: ' + type);
    const sim = types[type](host, config || {}, function () { label(); if (onChange) onChange(); }, ++uidN);
    /* the picture in words, for people who cannot see it: any error, what the block itself says, then the readouts */
    const cv = host.querySelector('canvas'), base = cv ? cv.getAttribute('aria-label') : '';
    sim.words = function () {
      const err = host.querySelector('.sim-error'); if (err && !err.hidden) return err.textContent;
      const rows = [...host.querySelectorAll('.readouts > div')].map(function (d) { return d.firstChild.textContent + ' ' + d.lastChild.textContent; });
      return (sim.describe ? [sim.describe()] : []).concat(rows).join('; ');
    };
    function label() { if (cv) cv.setAttribute('aria-label', base.replace(/\.$/, '') + '. ' + sim.words()); }
    label(); active.push(sim); return sim;
  }
  function redrawAll() { active.forEach(function (s) { try { s.draw(); } catch (e) { /* host removed */ } }); }
  function clear() { active.length = 0; }
  let t = null; const later = function () { clearTimeout(t); t = setTimeout(redrawAll, 80); };
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', later);
    if (window.matchMedia) { const mq = window.matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', later); }
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', later); // canvas text drawn before the font was ready
    if (window.MutationObserver) new MutationObserver(later).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  return { types: types, create: create, redrawAll: redrawAll, clear: clear, el: el, fmt: fmt };
})();
