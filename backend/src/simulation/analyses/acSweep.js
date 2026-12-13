import { GMIN, OPAMP_GAIN, SINGULAR_MESSAGE, TWO_PI, VSOURCE_TYPES } from '../constants.js';
import { solveComplex } from '../linalg.js';
import { diodeEval } from '../models/diode.js';
import { acMagnitude } from '../models/sources.js';
import { resistanceOf, Simulator } from '../Simulator.js';

/** Log-spaced frequency list from f1 to f2. */
export function logSpace(f1, f2, perDecade) {
  const n = Math.max(2, Math.round(Math.log10(f2 / f1) * perDecade) + 1);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = f1 * (f2 / f1) ** (i / (n - 1));
  return out;
}

/**
 * Small-signal frequency response. Diodes are linearised at the DC operating point,
 * DC sources are shorted, current sources opened. Phasors are peak values.
 */
export function acSweep(net, freqs) {
  const sim = new Simulator(net);
  if (!sim.solveDC()) return { ok: false, error: sim.error };
  sim.curT = null;
  sim.computeElementValues(sim.x);

  const sources = sim.els.filter((el) => VSOURCE_TYPES.has(el.type) && acMagnitude(el) > 0);
  if (!sources.length) {
    return { ok: false, error: 'No AC source. Add an AC Voltage Source, or set "AC magnitude" on a DC or pulse source.' };
  }

  const { N, nn } = sim;
  const nf = freqs.length;
  const per = () => new Float64Array(nf);
  const Vre = Array.from({ length: nn }, per);
  const Vim = Array.from({ length: nn }, per);
  const mk = () => sim.els.map(per);
  const Ire = mk(); const Iim = mk(); const Ere = mk(); const Eim = mk();
  const Ar = new Float64Array(N * N); const Ai = new Float64Array(N * N);
  const br = new Float64Array(N); const bi = new Float64Array(N);
  const diodeG = (el) => diodeEval(el.m, el.vdOld).g;

  for (let fi = 0; fi < nf; fi++) {
    const w = TWO_PI * freqs[fi];
    Ar.fill(0); Ai.fill(0); br.fill(0); bi.fill(0);
    const add = (r, c, re, im = 0) => { if (r >= 0 && c >= 0) { Ar[r * N + c] += re; Ai[r * N + c] += im; } };
    const admittance = (a, c, re, im = 0) => { add(a, a, re, im); add(c, c, re, im); add(a, c, -re, -im); add(c, a, -re, -im); };
    for (let i = 0; i < nn; i++) add(i, i, GMIN);

    for (const el of sim.els) {
      const [a, c, d] = el.ni;
      const k = el.k;
      const p = el.p;
      switch (el.type) {
        case 'resistor': admittance(a, c, 1 / resistanceOf(el)); break;
        case 'switch': admittance(a, c, p.closed ? 1e3 : 1e-9); break;
        case 'capacitor': admittance(a, c, 0, w * p.value); break;
        case 'inductor': add(a, k, 1); add(c, k, -1); add(k, a, 1); add(k, c, -1); add(k, k, 0, -w * p.value); break;
        case 'vdc': case 'vac': case 'vpulse': {
          add(a, k, 1); add(c, k, -1); add(k, a, 1); add(k, c, -1);
          const mag = acMagnitude(el);
          const ph = el.type === 'vac' ? (p.phase * Math.PI) / 180 : 0;
          br[k] = mag * Math.cos(ph);
          bi[k] = mag * Math.sin(ph);
          break;
        }
        case 'diode': case 'led': case 'zener': admittance(a, c, diodeG(el)); break;
        case 'opamp':
          add(d, k, 1); add(k, d, 1);
          if (!el.sat) { add(k, c, -OPAMP_GAIN); add(k, a, OPAMP_GAIN); }
          break;
        default: break;
      }
    }

    const s = solveComplex(Ar, Ai, br, bi, N);
    if (!s) return { ok: false, error: SINGULAR_MESSAGE };
    const vr = (n) => (n >= 0 ? s.xr[n] : 0);
    const vi = (n) => (n >= 0 ? s.xi[n] : 0);
    for (let i = 0; i < nn; i++) { Vre[i][fi] = s.xr[i]; Vim[i][fi] = s.xi[i]; }

    sim.els.forEach((el, j) => {
      const [a, c, d] = el.ni;
      let er = vr(a) - vr(c);
      let ei = vi(a) - vi(c);
      let ir = 0;
      let ii = 0;
      switch (el.type) {
        case 'resistor': { const r = resistanceOf(el); ir = er / r; ii = ei / r; break; }
        case 'switch': { const g = el.p.closed ? 1e3 : 1e-9; ir = er * g; ii = ei * g; break; }
        case 'capacitor': { const wc = w * el.p.value; ir = -wc * ei; ii = wc * er; break; }
        case 'diode': case 'led': case 'zener': { const g = diodeG(el); ir = er * g; ii = ei * g; break; }
        case 'opamp': er = vr(d); ei = vi(d); ir = -s.xr[el.k]; ii = -s.xi[el.k]; break;
        case 'idc': break;
        default: ir = s.xr[el.k]; ii = s.xi[el.k];
      }
      Ere[j][fi] = er; Eim[j][fi] = ei; Ire[j][fi] = ir; Iim[j][fi] = ii;
    });
  }

  return {
    ok: true,
    frequencies: freqs,
    voltages: { re: Vre, im: Vim },
    elementVoltages: { re: Ere, im: Eim },
    elementCurrents: { re: Ire, im: Iim },
    acSources: sources.map((el) => ({ name: el.name, magnitude: acMagnitude(el) })),
  };
}
