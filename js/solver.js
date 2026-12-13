/* Circuit solver: netlist extraction + Modified Nodal Analysis (DC, transient, DC sweep, AC). */
(function () {
  'use strict';
  const EE = (globalThis.EE = globalThis.EE || {});
  const { terminalPoints, wirePoints } = EE;

  const VT = 0.025852, GMIN = 1e-12, OPAMP_A = 1e6, IZT = 5e-3, TWO_PI = Math.PI * 2;
  const PIVOT_MIN = 1e-13;
  const BRANCH = new Set(['vdc', 'vac', 'vpulse', 'inductor', 'opamp']);
  const DIODES = new Set(['diode', 'led', 'zener']);
  const VSOURCES = new Set(['vdc', 'vac', 'vpulse']);
  const SINGULAR_MSG = 'The circuit equations are singular. Look for a loop made only of voltage sources and inductors, a shorted voltage source, or a node with no path to ground.';

  /* ---------------- Netlist extraction ---------------- */
  class UnionFind {
    constructor() { this.p = new Map(); }
    find(k) {
      const p = this.p;
      if (!p.has(k)) { p.set(k, k); return k; }
      let r = k;
      while (p.get(r) !== r) r = p.get(r);
      while (p.get(k) !== r) { const n = p.get(k); p.set(k, r); k = n; }
      return r;
    }
    union(a, b) { a = this.find(a); b = this.find(b); if (a !== b) this.p.set(a, b); }
  }

  function buildNetlist(circuit) {
    const errors = [], warnings = [];
    const comps = circuit.components;
    if (!comps.length) errors.push('The schematic is empty. Place some components first.');
    const uf = new UnionFind();
    const K = (x, y) => x + ',' + y;
    for (const w of circuit.wires) {
      let prev = null;
      for (const [x, y] of wirePoints(w)) {
        const k = K(x, y); uf.find(k);
        if (prev) uf.union(prev, k);
        prev = k;
      }
    }
    const tkeys = comps.map(c => terminalPoints(c).map(p => K(p.x, p.y)));
    tkeys.forEach(ks => ks.forEach(k => uf.find(k)));

    const groundRoots = new Set();
    comps.forEach((c, i) => { if (c.type === 'ground') groundRoots.add(uf.find(tkeys[i][0])); });
    if (comps.length && !groundRoots.size) errors.push('No ground reference. Add a Ground symbol to the circuit.');

    const netOfRoot = new Map();
    const netNames = ['0'];
    const anchors = [null];
    const netFor = (k, anchorPt) => {
      const r = uf.find(k);
      if (groundRoots.has(r)) return 0;
      if (!netOfRoot.has(r)) {
        netOfRoot.set(r, netNames.length);
        netNames.push('N' + netNames.length);
        anchors.push(anchorPt || null);
      }
      return netOfRoot.get(r);
    };

    const termCount = new Map();
    comps.forEach((c, i) => tkeys[i].forEach(k => {
      const r = uf.find(k); termCount.set(r, (termCount.get(r) || 0) + 1);
    }));

    const elements = [];
    comps.forEach((c, i) => {
      if (c.type === 'ground') return;
      const pts = terminalPoints(c);
      const nodes = tkeys[i].map((k, t) => netFor(k, pts[t]));
      elements.push({ index: elements.length, comp: c, type: c.type, name: c.name || c.type, nodes, ni: nodes.map(n => n - 1), p: c.props, k: -1 });
      tkeys[i].forEach((k, t) => {
        if (termCount.get(uf.find(k)) === 1) {
          warnings.push(`${c.name}: pin ${EE.DEFS[c.type].pins[t]} is not connected to anything.`);
        }
      });
      if (nodes.length === 2 && nodes[0] === nodes[1] && c.type !== 'switch') {
        warnings.push(`${c.name} has both terminals on the same net (it is shorted).`);
      }
    });

    // value validation
    for (const el of elements) {
      const p = el.p, bad = (m) => errors.push(`${el.name}: ${m}`);
      if (['resistor', 'capacitor', 'inductor'].includes(el.type) && !(p.value > 0)) bad('value must be greater than zero.');
      if (DIODES.has(el.type) && !(p.is > 0 && p.n > 0)) bad('saturation current and ideality factor must be positive.');
      if (el.type === 'zener' && !(p.vz > 0)) bad('Zener voltage must be positive.');
      if (el.type === 'opamp' && !(p.vsat > 0)) bad('saturation voltage must be positive.');
      if (el.type === 'vac' && !(p.freq > 0)) bad('frequency must be positive.');
      if (el.type === 'vpulse' && !(p.freq > 0)) bad('frequency must be positive.');
    }

    // islands not connected to ground
    const nNets = netNames.length;
    const adj = Array.from({ length: nNets }, () => []);
    for (const el of elements) for (const a of el.nodes) for (const b of el.nodes) if (a !== b) adj[a].push(b);
    const seen = new Array(nNets).fill(false); seen[0] = true;
    const stack = [0];
    while (stack.length) { const n = stack.pop(); for (const m of adj[n]) if (!seen[m]) { seen[m] = true; stack.push(m); } }
    const floating = netNames.filter((_, i) => !seen[i]);
    if (floating.length) warnings.push(`Nets ${floating.join(', ')} are not connected to ground. Their voltages are undefined.`);

    const netAt = (x, y) => {
      const k = K(x, y);
      if (!uf.p.has(k)) return -1;
      const r = uf.find(k);
      if (groundRoots.has(r)) return 0;
      return netOfRoot.has(r) ? netOfRoot.get(r) : -1;
    };

    return { errors, warnings, elements, nodeCount: nNets, netNames, anchors, netAt };
  }

  /* ---------------- Source waveforms ---------------- */
  function sourceValue(c, t) {
    const p = c.props;
    switch (c.type) {
      case 'vdc': case 'idc': return p.value;
      case 'vac':
        return t == null ? p.offset : p.offset + p.amp * Math.sin(TWO_PI * p.freq * t + (p.phase * Math.PI) / 180);
      case 'vpulse': {
        if (t == null) return p.v1;
        const ph = (t * p.freq + 1e-9) % 1;
        return ph < Math.min(Math.max(p.duty / 100, 0), 1) ? p.v2 : p.v1;
      }
    }
    return 0;
  }

  /* ---------------- Diode model ---------------- */
  function pnjlim(vnew, vold, vt, vcrit) {
    if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
      if (vold > 0) {
        const arg = 1 + (vnew - vold) / vt;
        vnew = arg > 0 ? vold + vt * Math.log(arg) : vcrit;
      } else vnew = vt * Math.log(vnew / vt);
    }
    return vnew;
  }
  function limitDiode(m, v, vold) {
    if (m.zener && v < -m.vk) {
      const vr = pnjlim(-v - m.vk, -vold - m.vk, m.nvt, m.vcrit);
      return -vr - m.vk;
    }
    return pnjlim(v, vold, m.nvt, m.vcrit);
  }
  function diodeEval(m, v) {
    const e = Math.exp(Math.min(v / m.nvt, 80));
    let i = m.is * (e - 1), g = (m.is * e) / m.nvt;
    if (m.zener) {
      const er = Math.exp(Math.min((-v - m.vk) / m.nvt, 80));
      i -= m.is * (er - 1); g += (m.is * er) / m.nvt;
    }
    return { i: i + GMIN * v, g: g + GMIN };
  }

  /* ---------------- Linear algebra ---------------- */
  function solveLinear(A, b, N) {
    for (let c = 0; c < N; c++) {
      let p = c, max = Math.abs(A[c * N + c]);
      for (let r = c + 1; r < N; r++) { const v = Math.abs(A[r * N + c]); if (v > max) { max = v; p = r; } }
      if (!(max > PIVOT_MIN)) return null;
      if (p !== c) {
        for (let k = c; k < N; k++) { const t = A[c * N + k]; A[c * N + k] = A[p * N + k]; A[p * N + k] = t; }
        const t = b[c]; b[c] = b[p]; b[p] = t;
      }
      const piv = A[c * N + c];
      for (let r = c + 1; r < N; r++) {
        const f = A[r * N + c] / piv;
        if (f === 0) continue;
        A[r * N + c] = 0;
        for (let k = c + 1; k < N; k++) A[r * N + k] -= f * A[c * N + k];
        b[r] -= f * b[c];
      }
    }
    const x = new Float64Array(N);
    for (let r = N - 1; r >= 0; r--) {
      let s = b[r];
      for (let k = r + 1; k < N; k++) s -= A[r * N + k] * x[k];
      x[r] = s / A[r * N + r];
    }
    return x;
  }

  function solveComplex(Ar, Ai, br, bi, N) {
    for (let c = 0; c < N; c++) {
      let p = c, max = Math.hypot(Ar[c * N + c], Ai[c * N + c]);
      for (let r = c + 1; r < N; r++) { const v = Math.hypot(Ar[r * N + c], Ai[r * N + c]); if (v > max) { max = v; p = r; } }
      if (!(max > PIVOT_MIN)) return null;
      if (p !== c) {
        for (let k = c; k < N; k++) {
          let t = Ar[c * N + k]; Ar[c * N + k] = Ar[p * N + k]; Ar[p * N + k] = t;
          t = Ai[c * N + k]; Ai[c * N + k] = Ai[p * N + k]; Ai[p * N + k] = t;
        }
        let t = br[c]; br[c] = br[p]; br[p] = t; t = bi[c]; bi[c] = bi[p]; bi[p] = t;
      }
      const pr = Ar[c * N + c], pi = Ai[c * N + c], d = pr * pr + pi * pi;
      for (let r = c + 1; r < N; r++) {
        const ar = Ar[r * N + c], ai = Ai[r * N + c];
        if (ar === 0 && ai === 0) continue;
        const fr = (ar * pr + ai * pi) / d, fi = (ai * pr - ar * pi) / d;
        Ar[r * N + c] = 0; Ai[r * N + c] = 0;
        for (let k = c + 1; k < N; k++) {
          const cr = Ar[c * N + k], ci = Ai[c * N + k];
          Ar[r * N + k] -= fr * cr - fi * ci;
          Ai[r * N + k] -= fr * ci + fi * cr;
        }
        br[r] -= fr * br[c] - fi * bi[c];
        bi[r] -= fr * bi[c] + fi * br[c];
      }
    }
    const xr = new Float64Array(N), xi = new Float64Array(N);
    for (let r = N - 1; r >= 0; r--) {
      let sr = br[r], si = bi[r];
      for (let k = r + 1; k < N; k++) {
        const ar = Ar[r * N + k], ai = Ai[r * N + k];
        sr -= ar * xr[k] - ai * xi[k];
        si -= ar * xi[k] + ai * xr[k];
      }
      const pr = Ar[r * N + r], pi = Ai[r * N + r], d = pr * pr + pi * pi;
      xr[r] = (sr * pr + si * pi) / d;
      xi[r] = (si * pr - sr * pi) / d;
    }
    return { xr, xi };
  }

  /* ---------------- Simulator ---------------- */
  class Sim {
    constructor(net) {
      this.net = net;
      this.nn = net.nodeCount - 1;
      this.els = net.elements.map(e => Object.assign({}, e));
      let k = this.nn;
      this.diodes = []; this.opamps = [];
      for (const el of this.els) {
        el.k = BRANCH.has(el.type) ? k++ : -1;
        el.vPrev = 0; el.iPrev = 0; el.Gc = 0; el.Ieq = 0; el.sat = 0; el.vdOld = 0;
        el.v = 0; el.i = 0; el.pw = 0;
        if (DIODES.has(el.type)) {
          const nvt = el.p.n * VT, is = el.p.is;
          el.m = {
            is, nvt, vcrit: nvt * Math.log(nvt / (Math.SQRT2 * is)),
            zener: el.type === 'zener',
            vk: el.type === 'zener' ? el.p.vz - nvt * Math.log(IZT / is) : 0,
          };
          this.diodes.push(el);
        }
        if (el.type === 'opamp') this.opamps.push(el);
      }
      this.N = k;
      this.A = new Float64Array(k * k);
      this.b = new Float64Array(k);
      this.x = new Float64Array(k);
      this.scale = 1; this.override = null; this.error = null; this.limited = false;
    }

    srcVal(el, t) {
      if (this.override && this.override.id === el.comp.id) return this.override.value * this.scale;
      return sourceValue(el.comp, t) * this.scale;
    }

    assemble(o) {
      const { A, b, N, x } = this;
      A.fill(0); b.fill(0);
      this.limited = false;
      const add = (r, c, v) => { if (r >= 0 && c >= 0) A[r * N + c] += v; };
      const g = (a, c, gv) => { add(a, a, gv); add(c, c, gv); add(a, c, -gv); add(c, a, -gv); };
      const cur = (a, c, i) => { if (a >= 0) b[a] -= i; if (c >= 0) b[c] += i; };
      const V = (n) => (n >= 0 ? x[n] : 0);
      for (let i = 0; i < this.nn; i++) A[i * N + i] += GMIN;
      const tran = o.mode === 'tran';
      for (const el of this.els) {
        const [a, c, d] = el.ni, k = el.k, p = el.p;
        switch (el.type) {
          case 'resistor': g(a, c, 1 / Math.max(p.value, 1e-9)); break;
          case 'switch': g(a, c, p.closed ? 1e3 : 1e-9); break;
          case 'capacitor':
            if (tran) {
              const trap = o.trap ? 2 : 1;
              el.Gc = (trap * p.value) / o.h;
              el.Ieq = el.Gc * el.vPrev + (o.trap ? el.iPrev : 0);
              g(a, c, el.Gc); cur(a, c, -el.Ieq);
            } else { el.Gc = 0; el.Ieq = 0; }
            break;
          case 'inductor': {
            let Req = 0, Veq = 0;
            if (tran) {
              Req = ((o.trap ? 2 : 1) * p.value) / o.h;
              Veq = Req * el.iPrev + (o.trap ? el.vPrev : 0);
            }
            add(a, k, 1); add(c, k, -1); add(k, a, 1); add(k, c, -1); add(k, k, -Req);
            b[k] = -Veq;
            break;
          }
          case 'vdc': case 'vac': case 'vpulse':
            add(a, k, 1); add(c, k, -1); add(k, a, 1); add(k, c, -1);
            b[k] = this.srcVal(el, o.t);
            break;
          case 'idc': cur(a, c, this.srcVal(el, o.t)); break;
          case 'diode': case 'led': case 'zener': {
            const v = V(a) - V(c);
            const vd = limitDiode(el.m, v, el.vdOld);
            if (Math.abs(vd - v) > 1e-9) this.limited = true;
            el.vdOld = vd;
            const r = diodeEval(el.m, vd);
            g(a, c, r.g); cur(a, c, r.i - r.g * vd);
            break;
          }
          case 'opamp': // nodes: a = in-, c = in+, d = out
            add(d, k, 1); add(k, d, 1);
            if (el.sat) b[k] = el.sat * p.vsat;
            else { add(k, c, -OPAMP_A); add(k, a, OPAMP_A); }
            break;
        }
      }
    }

    newton(o) {
      const nl = this.diodes.length > 0;
      const N = this.N;
      for (let it = 0; it < (nl ? 200 : 1); it++) {
        this.assemble(o);
        const xn = solveLinear(this.A, this.b, N);
        if (!xn) { this.error = SINGULAR_MSG; return false; }
        let conv = !this.limited;
        for (let i = 0; i < N; i++) {
          if (!isFinite(xn[i])) { this.error = 'Numerical overflow while solving.'; return false; }
          const tol = 1e-6 * Math.max(Math.abs(xn[i]), Math.abs(this.x[i])) + (i < this.nn ? 1e-7 : 1e-10);
          if (Math.abs(xn[i] - this.x[i]) > tol) conv = false;
        }
        this.x = xn;
        if (!nl || (conv && it > 0)) return true;
      }
      this.error = 'The nonlinear solver (diodes) did not converge.';
      return false;
    }

    solvePoint(o) {
      this.error = null;
      for (let outer = 0; outer < 30; outer++) {
        if (!this.newton(o)) return false;
        let changed = false;
        for (const el of this.opamps) {
          const [m, p, out] = el.ni;
          const xv = (n) => (n >= 0 ? this.x[n] : 0);
          const lin = OPAMP_A * (xv(p) - xv(m));
          if (el.sat === 0) {
            if (Math.abs(xv(out)) > el.p.vsat * (1 + 1e-9)) { el.sat = Math.sign(xv(out)); changed = true; }
          } else if (el.sat * lin < el.p.vsat) { el.sat = 0; changed = true; }
        }
        if (!changed) return true;
      }
      return true;
    }

    solveDC(override) {
      this.override = override || null;
      const o = { mode: 'dc', t: null, h: 0, trap: false };
      this.scale = 1;
      if (this.solvePoint(o)) return this.sanity();
      if (this.diodes.length) { // source stepping fallback
        this.x.fill(0); this.diodes.forEach(d => { d.vdOld = 0; });
        let ok = true;
        for (let s = 0.05; s < 1.0001 && ok; s += 0.05) { this.scale = Math.min(s, 1); ok = this.solvePoint(o); }
        this.scale = 1;
        if (ok) return this.sanity();
      }
      return false;
    }

    sanity() {
      for (let i = 0; i < this.nn; i++) {
        if (!isFinite(this.x[i]) || Math.abs(this.x[i]) > 1e9) {
          this.error = 'No DC solution: a node voltage is unbounded (for example a current source driving only capacitors or an open circuit).';
          return false;
        }
      }
      return true;
    }

    computeElementValues(x) {
      const V = (n) => (n >= 0 ? x[n] : 0);
      for (const el of this.els) {
        const [a, c, d] = el.ni, p = el.p;
        let v = V(a) - V(c), i = 0;
        switch (el.type) {
          case 'resistor': i = v / p.value; break;
          case 'switch': i = v * (p.closed ? 1e3 : 1e-9); break;
          case 'capacitor': i = el.Gc * v - el.Ieq; break;
          case 'inductor': case 'vdc': case 'vac': case 'vpulse': i = x[el.k]; break;
          case 'idc': i = this.srcVal(el, this.curT); break;
          case 'diode': case 'led': case 'zener': i = diodeEval(el.m, v).i; break;
          case 'opamp': v = V(d); i = -x[el.k]; break;
        }
        el.v = v; el.i = i;
        el.pw = el.type === 'opamp' ? -v * i : v * i; // power absorbed
      }
    }
  }

  /* ---------------- Analyses ---------------- */
  function analyzeOP(net, override) {
    const sim = new Sim(net);
    if (!sim.solveDC(override)) return { ok: false, error: sim.error };
    sim.curT = null;
    sim.computeElementValues(sim.x);
    const nodeV = [0]; for (let i = 0; i < sim.nn; i++) nodeV.push(sim.x[i]);
    let supplied = 0, dissipated = 0;
    for (const el of sim.els) { if (el.pw < 0) supplied -= el.pw; else dissipated += el.pw; }
    return { ok: true, nodeV, elems: sim.els, supplied, dissipated };
  }

  function runTransient(net, o) {
    const sim = new Sim(net);
    const { tstop, steps } = o;
    const h = tstop / steps, nn = sim.nn;
    const t = new Float64Array(steps + 1);
    const V = []; for (let n = 0; n < nn; n++) V.push(new Float64Array(steps + 1));
    const I = sim.els.map(() => new Float64Array(steps + 1));
    const rec = (idx, tt) => {
      t[idx] = tt; sim.curT = tt;
      for (let n = 0; n < nn; n++) V[n][idx] = sim.x[n];
      sim.computeElementValues(sim.x);
      sim.els.forEach((el, j) => { I[j][idx] = el.i; });
    };
    const vAcross = (el) => (el.ni[0] >= 0 ? sim.x[el.ni[0]] : 0) - (el.ni[1] >= 0 ? sim.x[el.ni[1]] : 0);
    if (!o.uic) {
      if (!sim.solveDC()) return { ok: false, error: sim.error };
      for (const el of sim.els) {
        if (el.type === 'capacitor') { el.vPrev = vAcross(el); el.iPrev = 0; }
        if (el.type === 'inductor') { el.iPrev = sim.x[el.k]; el.vPrev = 0; }
      }
      rec(0, 0);
    } else {
      for (const el of sim.els) {
        if (el.type === 'capacitor') { el.vPrev = el.p.ic || 0; el.iPrev = 0; }
        if (el.type === 'inductor') { el.iPrev = el.p.ic || 0; el.vPrev = 0; }
      }
      if (!sim.solvePoint({ mode: 'tran', t: 0, h: h * 1e-6, trap: false })) return { ok: false, error: sim.error };
      rec(0, 0);
    }
    for (let n = 1; n <= steps; n++) {
      const tn = n * h;
      if (!sim.solvePoint({ mode: 'tran', t: tn, h, trap: o.method === 'trap' && n > 1 })) {
        return { ok: false, error: `${sim.error} (at t = ${EE.formatSI(tn, 's')})` };
      }
      for (const el of sim.els) {
        if (el.type === 'capacitor') { const v = vAcross(el); el.iPrev = el.Gc * v - el.Ieq; el.vPrev = v; }
        if (el.type === 'inductor') { el.iPrev = sim.x[el.k]; el.vPrev = vAcross(el); }
      }
      rec(n, tn);
    }
    return { ok: true, x: t, V, I, els: sim.els, h };
  }

  function runDCSweep(net, o) {
    const sim = new Sim(net);
    const n = o.points, nn = sim.nn;
    const xs = new Float64Array(n);
    const V = []; for (let i = 0; i < nn; i++) V.push(new Float64Array(n).fill(NaN));
    const I = sim.els.map(() => new Float64Array(n).fill(NaN));
    let failed = 0, lastErr = null;
    for (let j = 0; j < n; j++) {
      const val = n === 1 ? o.start : o.start + ((o.stop - o.start) * j) / (n - 1);
      xs[j] = val;
      if (!sim.solveDC({ id: o.srcId, value: val })) {
        failed++; lastErr = sim.error;
        if (failed === 1 && j === 0 && /singular/.test(lastErr || '')) return { ok: false, error: lastErr };
        sim.x.fill(0); continue;
      }
      sim.curT = null;
      sim.computeElementValues(sim.x);
      for (let i = 0; i < nn; i++) V[i][j] = sim.x[i];
      sim.els.forEach((el, k) => { I[k][j] = el.i; });
    }
    if (failed === n) return { ok: false, error: lastErr };
    return { ok: true, x: xs, V, I, els: sim.els, failed };
  }

  function runAC(net, freqs) {
    const sim = new Sim(net);
    if (!sim.solveDC()) return { ok: false, error: sim.error };
    sim.curT = null;
    sim.computeElementValues(sim.x);
    const acMag = (el) => (el.type === 'vac' ? el.p.amp : (el.type === 'vdc' || el.type === 'vpulse') ? (el.p.ac || 0) : 0);
    if (!sim.els.some(el => VSOURCES.has(el.type) && acMag(el) > 0)) {
      return { ok: false, error: 'No AC source. Add an AC Voltage Source, or set "AC magnitude" on a DC/pulse source.' };
    }
    const { N, nn } = sim, nf = freqs.length;
    const Vre = [], Vim = [];
    for (let i = 0; i < nn; i++) { Vre.push(new Float64Array(nf)); Vim.push(new Float64Array(nf)); }
    const Ire = sim.els.map(() => new Float64Array(nf)), Iim = sim.els.map(() => new Float64Array(nf));
    const Ere = sim.els.map(() => new Float64Array(nf)), Eim = sim.els.map(() => new Float64Array(nf));
    const Ar = new Float64Array(N * N), Ai = new Float64Array(N * N), br = new Float64Array(N), bi = new Float64Array(N);
    const gdOf = (el) => diodeEval(el.m, el.vdOld).g;

    for (let fi = 0; fi < nf; fi++) {
      const w = TWO_PI * freqs[fi];
      Ar.fill(0); Ai.fill(0); br.fill(0); bi.fill(0);
      const add = (r, c, re, im = 0) => { if (r >= 0 && c >= 0) { Ar[r * N + c] += re; Ai[r * N + c] += im; } };
      const y = (a, c, re, im = 0) => { add(a, a, re, im); add(c, c, re, im); add(a, c, -re, -im); add(c, a, -re, -im); };
      for (let i = 0; i < nn; i++) add(i, i, GMIN);
      for (const el of sim.els) {
        const [a, c, d] = el.ni, k = el.k, p = el.p;
        switch (el.type) {
          case 'resistor': y(a, c, 1 / p.value); break;
          case 'switch': y(a, c, p.closed ? 1e3 : 1e-9); break;
          case 'capacitor': y(a, c, 0, w * p.value); break;
          case 'inductor': add(a, k, 1); add(c, k, -1); add(k, a, 1); add(k, c, -1); add(k, k, 0, -w * p.value); break;
          case 'vdc': case 'vac': case 'vpulse': {
            add(a, k, 1); add(c, k, -1); add(k, a, 1); add(k, c, -1);
            const m = acMag(el), ph = el.type === 'vac' ? (p.phase * Math.PI) / 180 : 0;
            br[k] = m * Math.cos(ph); bi[k] = m * Math.sin(ph);
            break;
          }
          case 'diode': case 'led': case 'zener': y(a, c, gdOf(el)); break;
          case 'opamp':
            add(d, k, 1); add(k, d, 1);
            if (!el.sat) { add(k, c, -OPAMP_A); add(k, a, OPAMP_A); }
            break;
        }
      }
      const s = solveComplex(Ar, Ai, br, bi, N);
      if (!s) return { ok: false, error: SINGULAR_MSG };
      const vr = (n) => (n >= 0 ? s.xr[n] : 0), vi = (n) => (n >= 0 ? s.xi[n] : 0);
      for (let i = 0; i < nn; i++) { Vre[i][fi] = s.xr[i]; Vim[i][fi] = s.xi[i]; }
      sim.els.forEach((el, j) => {
        const [a, c, d] = el.ni;
        let er = vr(a) - vr(c), ei = vi(a) - vi(c), ir = 0, ii = 0;
        switch (el.type) {
          case 'resistor': ir = er / el.p.value; ii = ei / el.p.value; break;
          case 'switch': { const g = el.p.closed ? 1e3 : 1e-9; ir = er * g; ii = ei * g; break; }
          case 'capacitor': { const wc = w * el.p.value; ir = -wc * ei; ii = wc * er; break; }
          case 'diode': case 'led': case 'zener': { const g = gdOf(el); ir = er * g; ii = ei * g; break; }
          case 'opamp': er = vr(d); ei = vi(d); ir = -s.xr[el.k]; ii = -s.xi[el.k]; break;
          case 'idc': break;
          default: ir = s.xr[el.k]; ii = s.xi[el.k];
        }
        Ere[j][fi] = er; Eim[j][fi] = ei; Ire[j][fi] = ir; Iim[j][fi] = ii;
      });
    }
    const acSources = sim.els.filter(el => VSOURCES.has(el.type) && acMag(el) > 0);
    return { ok: true, freqs, Vre, Vim, Ire, Iim, Ere, Eim, els: sim.els, acSources: acSources.map(e => ({ name: e.name, mag: acMag(e) })) };
  }

  /* ---------------- Helpers ---------------- */
  function logSpace(f1, f2, perDecade) {
    const n = Math.max(2, Math.round(Math.log10(f2 / f1) * perDecade) + 1);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = f1 * Math.pow(f2 / f1, i / (n - 1));
    return out;
  }

  /** -3 dB metrics of a magnitude response in dB. */
  function bodeMetrics(freqs, db) {
    let pk = -Infinity, pi = 0;
    for (let i = 0; i < db.length; i++) if (isFinite(db[i]) && db[i] > pk) { pk = db[i]; pi = i; }
    if (!isFinite(pk)) return null;
    const target = pk - 3.0103, cross = [];
    for (let i = 1; i < db.length; i++) {
      const a = db[i - 1] - target, b = db[i] - target;
      if (isFinite(a) && isFinite(b) && a * b < 0) {
        const f = a / (a - b);
        cross.push(Math.exp(Math.log(freqs[i - 1]) + f * (Math.log(freqs[i]) - Math.log(freqs[i - 1]))));
      }
    }
    return { peakDb: pk, peakFreq: freqs[pi], cross };
  }

  function suggestTransient(net) {
    let fmin = Infinity, rmax = 0, rmin = Infinity, tau = 0;
    for (const el of net.elements) {
      if ((el.type === 'vac' || el.type === 'vpulse') && el.p.freq > 0) fmin = Math.min(fmin, el.p.freq);
      if (el.type === 'resistor') { rmax += el.p.value; rmin = Math.min(rmin, el.p.value); }
    }
    for (const el of net.elements) {
      if (el.type === 'capacitor') tau = Math.max(tau, el.p.value * Math.max(rmax, 1));
      if (el.type === 'inductor') tau = Math.max(tau, el.p.value / Math.max(isFinite(rmin) ? rmin : 1, 1e-3));
    }
    if (isFinite(fmin)) return 5 / fmin;
    return tau > 0 ? 5 * tau : 0.01;
  }

  function toSpice(net, title) {
    const nm = (i) => net.netNames[i];
    const n = (v) => String(v);
    const lines = [`* ${title || 'EEE Circuit Solver export'}`], models = [];
    for (const el of net.elements) {
      const p = el.p, N = el.nodes.map(nm), id = el.name;
      switch (el.type) {
        case 'resistor': lines.push(`${id} ${N[0]} ${N[1]} ${n(p.value)}`); break;
        case 'capacitor': lines.push(`${id} ${N[0]} ${N[1]} ${n(p.value)}${p.ic ? ' IC=' + p.ic : ''}`); break;
        case 'inductor': lines.push(`${id} ${N[0]} ${N[1]} ${n(p.value)}${p.ic ? ' IC=' + p.ic : ''}`); break;
        case 'vdc': lines.push(`${id} ${N[0]} ${N[1]} DC ${n(p.value)}${p.ac ? ' AC ' + p.ac : ''}`); break;
        case 'vac': lines.push(`${id} ${N[0]} ${N[1]} DC ${n(p.offset)} SIN(${n(p.offset)} ${n(p.amp)} ${n(p.freq)} 0 0 ${n(p.phase)}) AC ${n(p.amp)} ${n(p.phase)}`); break;
        case 'vpulse': lines.push(`${id} ${N[0]} ${N[1]} PULSE(${n(p.v1)} ${n(p.v2)} 0 1n 1n ${n(+((p.duty / 100) / p.freq).toPrecision(6))} ${n(+(1 / p.freq).toPrecision(6))})${p.ac ? ' AC ' + p.ac : ''}`); break;
        case 'idc': lines.push(`${id} ${N[0]} ${N[1]} DC ${n(p.value)}`); break;
        case 'diode': case 'led': case 'zener': {
          const mn = 'M_' + id;
          lines.push(`${id} ${N[0]} ${N[1]} ${mn}`);
          models.push(`.model ${mn} D(IS=${p.is} N=${p.n}${el.type === 'zener' ? ` BV=${p.vz} IBV=5m` : ''})`);
          break;
        }
        case 'switch': lines.push(`R_${id} ${N[0]} ${N[1]} ${p.closed ? '1m' : '1G'}`); break;
        case 'opamp': lines.push(`* ${id}: ideal op-amp, output limits of +/-${p.vsat} V are not modelled in SPICE`);
          lines.push(`E_${id} ${N[2]} 0 ${N[1]} ${N[0]} 1e6`); break;
      }
    }
    return lines.concat(models, ['.op', '.end']).join('\n');
  }

  Object.assign(EE, { buildNetlist, analyzeOP, runTransient, runDCSweep, runAC, logSpace, bodeMetrics, suggestTransient, toSpice, sourceValue, Sim });
})();
