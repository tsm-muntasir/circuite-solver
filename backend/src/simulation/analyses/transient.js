import { formatSI } from '@circuit-solver/shared/units';
import { Simulator } from '../Simulator.js';

/**
 * Fixed-step transient analysis with companion models for C and L.
 * method: 'trap' (trapezoidal) or 'be' (backward Euler). The first step is always backward Euler.
 * uic: start from capacitor/inductor initial values instead of the DC operating point.
 */
export function transient(net, { tstop, steps, method, uic }) {
  const sim = new Simulator(net);
  const h = tstop / steps;
  const nn = sim.nn;
  const time = new Float64Array(steps + 1);
  const V = Array.from({ length: nn }, () => new Float64Array(steps + 1));
  const I = sim.els.map(() => new Float64Array(steps + 1));

  const record = (idx, t) => {
    time[idx] = t;
    sim.curT = t;
    for (let n = 0; n < nn; n++) V[n][idx] = sim.x[n];
    sim.computeElementValues(sim.x);
    sim.els.forEach((el, j) => { I[j][idx] = el.i; });
  };

  if (!uic) {
    if (!sim.solveDC()) return { ok: false, error: sim.error };
    for (const el of sim.els) {
      if (el.type === 'capacitor') { el.vPrev = sim.across(el); el.iPrev = 0; }
      if (el.type === 'inductor') { el.iPrev = sim.x[el.k]; el.vPrev = 0; }
    }
  } else {
    for (const el of sim.els) {
      if (el.type === 'capacitor') { el.vPrev = el.p.ic || 0; el.iPrev = 0; }
      if (el.type === 'inductor') { el.iPrev = el.p.ic || 0; el.vPrev = 0; }
    }
    // t = 0 sample: a vanishingly short backward-Euler step pins C and L to their initial values.
    if (!sim.solvePoint({ mode: 'tran', t: 0, h: h * 1e-6, trap: false })) return { ok: false, error: sim.error };
  }
  record(0, 0);

  for (let n = 1; n <= steps; n++) {
    const t = n * h;
    if (!sim.solvePoint({ mode: 'tran', t, h, trap: method === 'trap' && n > 1 })) {
      return { ok: false, error: `${sim.error} (at t = ${formatSI(t, 's')})` };
    }
    for (const el of sim.els) {
      if (el.type === 'capacitor') {
        const v = sim.across(el);
        el.iPrev = el.Gc * v - el.Ieq;
        el.vPrev = v;
      }
      if (el.type === 'inductor') { el.iPrev = sim.x[el.k]; el.vPrev = sim.across(el); }
    }
    record(n, t);
  }
  return { ok: true, time, voltages: V, currents: I };
}
