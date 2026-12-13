import { Simulator } from '../Simulator.js';

/** DC operating point. Capacitors are open, inductors shorted. */
export function operatingPoint(net) {
  const sim = new Simulator(net);
  if (!sim.solveDC()) return { ok: false, error: sim.error };
  sim.curT = null;
  sim.computeElementValues(sim.x);
  const nodeVoltages = [0, ...sim.x.slice(0, sim.nn)];
  let supplied = 0;
  let dissipated = 0;
  for (const el of sim.els) {
    if (el.pw < 0) supplied -= el.pw; else dissipated += el.pw;
  }
  return {
    ok: true,
    nodeVoltages,
    elements: sim.els.map((el) => ({ index: el.index, v: el.v, i: el.i, p: el.pw })),
    power: { supplied, dissipated },
  };
}
