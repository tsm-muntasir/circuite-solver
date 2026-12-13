import { Simulator } from '../Simulator.js';

/** Sweeps one DC source linearly from start to stop and records every net and element current. */
export function dcSweep(net, { sourceId, start, stop, points }) {
  const sim = new Simulator(net);
  const nn = sim.nn;
  const xs = new Float64Array(points);
  const V = Array.from({ length: nn }, () => new Float64Array(points).fill(NaN));
  const I = sim.els.map(() => new Float64Array(points).fill(NaN));
  let failed = 0;
  let lastError = null;
  for (let j = 0; j < points; j++) {
    const value = start + ((stop - start) * j) / (points - 1);
    xs[j] = value;
    if (!sim.solveDC({ id: sourceId, value })) {
      failed++;
      lastError = sim.error;
      if (j === 0 && /singular/.test(lastError || '')) return { ok: false, error: lastError };
      sim.x.fill(0);
      continue;
    }
    sim.curT = null;
    sim.computeElementValues(sim.x);
    for (let i = 0; i < nn; i++) V[i][j] = sim.x[i];
    sim.els.forEach((el, k) => { I[k][j] = el.i; });
  }
  if (failed === points) return { ok: false, error: lastError };
  return { ok: true, x: xs, voltages: V, currents: I, failedPoints: failed };
}
