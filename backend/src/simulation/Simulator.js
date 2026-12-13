import {
  BRANCH_TYPES, DIODE_TYPES, GMIN, MIN_RESISTANCE, OPAMP_GAIN, SINGULAR_MESSAGE,
} from './constants.js';
import { solveLinear } from './linalg.js';
import { createDiodeModel, diodeEval, limitDiode } from './models/diode.js';
import { sourceValue } from './models/sources.js';

const MAX_NEWTON_ITERATIONS = 200;
const MAX_OPAMP_PASSES = 30;
const MAX_ENUMERATED_OPAMPS = 4; // 3^4 = 81 state combinations

export const resistanceOf = (el) => Math.max(el.p.value, MIN_RESISTANCE);

/** Types that carry DC current between their first two pins. Capacitors and current sources do not. */
const DC_CONDUCTORS = new Set(['resistor', 'inductor', 'vdc', 'vac', 'vpulse', 'diode', 'led', 'zener']);

/**
 * Finds a non-zero current source with no DC return path (for example one that only charges a
 * capacitor). The DC equations then have no finite solution. Returns the source name or null.
 */
function findUndrainedCurrentSource(net) {
  const parent = Array.from({ length: net.nodeCount }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const join = (a, b) => { parent[find(a)] = find(b); };
  for (const el of net.elements) {
    if (DC_CONDUCTORS.has(el.type) || (el.type === 'switch' && el.p.closed)) join(el.nodes[0], el.nodes[1]);
    if (el.type === 'opamp') join(el.nodes[2], 0); // output is driven against ground
  }
  const src = net.elements.find((el) => el.type === 'idc' && el.p.value !== 0 && find(el.nodes[0]) !== find(el.nodes[1]));
  return src ? src.name : null;
}

/**
 * Modified Nodal Analysis engine for DC and transient solves.
 * Unknowns: node voltages (nets 1..n) followed by branch currents of
 * voltage sources, inductors and op-amp outputs.
 */
export class Simulator {
  constructor(net) {
    this.net = net;
    this.nn = net.nodeCount - 1;
    this.els = net.elements.map((e) => ({ ...e }));
    this.diodes = [];
    this.opamps = [];
    let k = this.nn;
    for (const el of this.els) {
      el.k = BRANCH_TYPES.has(el.type) ? k++ : -1;
      Object.assign(el, { vPrev: 0, iPrev: 0, Gc: 0, Ieq: 0, sat: 0, vdOld: 0, v: 0, i: 0, pw: 0 });
      if (DIODE_TYPES.has(el.type)) { el.m = createDiodeModel(el); this.diodes.push(el); }
      if (el.type === 'opamp') this.opamps.push(el);
    }
    this.N = k;
    this.A = new Float64Array(k * k);
    this.b = new Float64Array(k);
    this.x = new Float64Array(k);
    this.scale = 1;        // source stepping factor (convergence aid)
    this.override = null;  // {id, value} replaces one source (DC sweep)
    this.curT = null;
    this.error = null;
    this.limited = false;
    this.undrainedSource = findUndrainedCurrentSource(net);
  }

  sourceAt(el, t) {
    if (this.override && this.override.id === el.id) return this.override.value * this.scale;
    return sourceValue(el.comp, t) * this.scale;
  }

  /** Stamps the linear system for the current guess in this.x. */
  assemble(o) {
    const { A, b, N, x } = this;
    A.fill(0);
    b.fill(0);
    this.limited = false;
    const add = (r, c, v) => { if (r >= 0 && c >= 0) A[r * N + c] += v; };
    const conductance = (a, c, g) => { add(a, a, g); add(c, c, g); add(a, c, -g); add(c, a, -g); };
    const current = (a, c, i) => { if (a >= 0) b[a] -= i; if (c >= 0) b[c] += i; };
    const volt = (n) => (n >= 0 ? x[n] : 0);
    for (let i = 0; i < this.nn; i++) A[i * N + i] += GMIN;
    const tran = o.mode === 'tran';

    for (const el of this.els) {
      const [a, c, d] = el.ni;
      const k = el.k;
      const p = el.p;
      switch (el.type) {
        case 'resistor': conductance(a, c, 1 / resistanceOf(el)); break;
        case 'switch': conductance(a, c, p.closed ? 1e3 : 1e-9); break;
        case 'capacitor':
          if (tran) {
            el.Gc = ((o.trap ? 2 : 1) * p.value) / o.h;
            el.Ieq = el.Gc * el.vPrev + (o.trap ? el.iPrev : 0);
            conductance(a, c, el.Gc);
            current(a, c, -el.Ieq);
          } else { el.Gc = 0; el.Ieq = 0; }
          break;
        case 'inductor': {
          let Req = 0;
          let Veq = 0;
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
          b[k] = this.sourceAt(el, o.t);
          break;
        case 'idc': current(a, c, this.sourceAt(el, o.t)); break;
        case 'diode': case 'led': case 'zener': {
          const v = volt(a) - volt(c);
          const vd = limitDiode(el.m, v, el.vdOld);
          if (Math.abs(vd - v) > 1e-9) this.limited = true;
          el.vdOld = vd;
          const r = diodeEval(el.m, vd);
          conductance(a, c, r.g);
          current(a, c, r.i - r.g * vd);
          break;
        }
        case 'opamp': // nodes: a = in-, c = in+, d = out
          add(d, k, 1); add(k, d, 1);
          if (el.sat) b[k] = el.sat * p.vsat;
          else { add(k, c, -OPAMP_GAIN); add(k, a, OPAMP_GAIN); }
          break;
        default: break;
      }
    }
  }

  newton(o) {
    const nonlinear = this.diodes.length > 0;
    const { N } = this;
    for (let it = 0; it < (nonlinear ? MAX_NEWTON_ITERATIONS : 1); it++) {
      this.assemble(o);
      const xn = solveLinear(this.A, this.b, N);
      if (!xn) { this.error = SINGULAR_MESSAGE; return false; }
      let converged = !this.limited;
      for (let i = 0; i < N; i++) {
        if (!Number.isFinite(xn[i])) { this.error = 'Numerical overflow while solving.'; return false; }
        const tol = 1e-6 * Math.max(Math.abs(xn[i]), Math.abs(this.x[i])) + (i < this.nn ? 1e-7 : 1e-10);
        if (Math.abs(xn[i] - this.x[i]) > tol) converged = false;
      }
      this.x = xn;
      if (!nonlinear || (converged && it > 0)) return true;
    }
    this.error = 'The nonlinear solver (diodes) did not converge.';
    return false;
  }

  /**
   * Desired state of one op-amp for the current solution: 0 = linear, ±1 = on a rail.
   * Linear is valid while |out| <= vsat. A rail is valid while the open-loop output
   * A·(v+ − v−) still points past that rail.
   */
  opampTarget(el) {
    const volt = (n) => (n >= 0 ? this.x[n] : 0);
    const [m, p, out] = el.ni;
    const vsat = el.p.vsat;
    if (el.sat === 0) return Math.abs(volt(out)) > vsat * (1 + 1e-9) ? Math.sign(volt(out)) : 0;
    const linear = OPAMP_GAIN * (volt(p) - volt(m));
    if (el.sat * linear >= vsat) return el.sat;
    return Math.abs(linear) >= vsat ? Math.sign(linear) : 0;
  }

  /** One operating point: Newton for diodes, outer loop for op-amp saturation states. */
  solvePoint(o) {
    this.error = null;
    if (!this.opamps.length) return this.newton(o);
    for (let pass = 0; pass < MAX_OPAMP_PASSES; pass++) {
      if (!this.newton(o)) return false;
      let changed = false;
      for (const el of this.opamps) {
        const target = this.opampTarget(el);
        if (target !== el.sat) { el.sat = target; changed = true; }
      }
      if (!changed) return true;
    }
    return this.enumerateOpampStates(o);
  }

  /** Fallback when the state loop cycles: try every combination, fewest saturated first. */
  enumerateOpampStates(o) {
    const k = this.opamps.length;
    if (k <= MAX_ENUMERATED_OPAMPS) {
      const combos = [];
      for (let code = 0; code < 3 ** k; code++) {
        const states = [];
        for (let i = 0, c = code; i < k; i++, c = Math.floor(c / 3)) states.push([0, 1, -1][c % 3]);
        combos.push(states);
      }
      combos.sort((a, b) => a.filter(Boolean).length - b.filter(Boolean).length);
      for (const states of combos) {
        this.opamps.forEach((el, i) => { el.sat = states[i]; });
        if (!this.newton(o)) continue;
        if (this.opamps.every((el) => this.opampTarget(el) === el.sat)) { this.error = null; return true; }
      }
    }
    this.error = 'The op-amp outputs did not settle into a consistent state (check the feedback polarity).';
    return false;
  }

  /** DC solve with source stepping as a fallback for hard diode circuits. */
  solveDC(override = null) {
    this.override = override;
    if (this.undrainedSource) {
      this.error = `No DC solution: current source ${this.undrainedSource} has no DC return path (for example it only charges a capacitor). `
        + 'Add a resistor to ground, or run a transient analysis starting from initial values.';
      return false;
    }
    const o = { mode: 'dc', t: null, h: 0, trap: false };
    this.scale = 1;
    if (this.solvePoint(o)) return this.checkBounded();
    if (this.diodes.length) {
      this.x.fill(0);
      this.diodes.forEach((d) => { d.vdOld = 0; });
      let ok = true;
      for (let s = 0.05; s < 1.0001 && ok; s += 0.05) {
        this.scale = Math.min(s, 1);
        ok = this.solvePoint(o);
      }
      this.scale = 1;
      if (ok) return this.checkBounded();
    }
    return false;
  }

  checkBounded() {
    for (let i = 0; i < this.nn; i++) {
      if (!Number.isFinite(this.x[i]) || Math.abs(this.x[i]) > 1e9) {
        this.error = 'No DC solution: a node voltage is unbounded (for example a current source driving only capacitors or an open circuit).';
        return false;
      }
    }
    return true;
  }

  /** Voltage across (pin1 - pin2) of an element for the current solution vector. */
  across(el) {
    const v = (n) => (n >= 0 ? this.x[n] : 0);
    return v(el.ni[0]) - v(el.ni[1]);
  }

  /** Fills el.v, el.i, el.pw (power absorbed) for the solution x. */
  computeElementValues(x) {
    const volt = (n) => (n >= 0 ? x[n] : 0);
    for (const el of this.els) {
      const [a, c, d] = el.ni;
      let v = volt(a) - volt(c);
      let i = 0;
      switch (el.type) {
        case 'resistor': i = v / resistanceOf(el); break;
        case 'switch': i = v * (el.p.closed ? 1e3 : 1e-9); break;
        case 'capacitor': i = el.Gc * v - el.Ieq; break;
        case 'inductor': case 'vdc': case 'vac': case 'vpulse': i = x[el.k]; break;
        case 'idc': i = this.sourceAt(el, this.curT); break;
        case 'diode': case 'led': case 'zener': i = diodeEval(el.m, v).i; break;
        case 'opamp': v = volt(d); i = -x[el.k]; break;
        default: break;
      }
      el.v = v;
      el.i = i;
      el.pw = el.type === 'opamp' ? -v * i : v * i;
    }
  }
}
