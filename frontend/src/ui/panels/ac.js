import { formatSI, parseSI } from '/shared/units.js';
import { api } from '../../api/client.js';
import { errorText } from '../../api/http.js';
import { Chart } from '../../charts/Chart.js';
import { h, mount } from '../../utils/dom.js';
import { download, toCsv } from '../../utils/files.js';
import { bodeMetrics, unwrapPhase } from '../../utils/response.js';
import { SignalPanel } from '../SignalPanel.js';
import { createRunGuard, STALE_NOTE } from './runGuard.js';

const compactSI = (v) => formatSI(v, '').replace(' ', '');
const angle = (re, im) => `${((Math.atan2(im, re) * 180) / Math.PI).toFixed(1)}°`;
const th = (t, right) => h('th', { class: right ? 'r' : '' }, t);

/** AC tab: Bode plots, -3 dB metrics and a phasor table at one frequency. */
export function createAcPanel(root, { getCircuit, getRevision }) {
  const sweepGuard = createRunGuard(getRevision);
  const phasorGuard = createRunGuard(getRevision);
  const q = (role) => root.querySelector(`[data-role=${role}]`);
  const msg = q('msg');
  const magChart = new Chart(q('mag'));
  const phaseChart = new Chart(q('phase'));
  let last = null;
  const signals = new SignalPanel(q('signals'), () => draw());

  /** Gain, dB and unwrapped phase for one node signal. */
  function signalData(it) {
    const re = last.result.voltages.re[it.index];
    const im = last.result.voltages.im[it.index];
    const sources = last.result.acSources;
    const norm = q('normalize').checked && sources.length === 1 ? sources[0].magnitude : 1;
    const mag = re.map((x, k) => Math.hypot(x, im[k]) / norm);
    const db = mag.map((m) => 20 * Math.log10(Math.max(m, 1e-30)));
    const phase = unwrapPhase(re.map((x, k) => (Math.atan2(im[k], x) * 180) / Math.PI));
    return { mag, db, phase };
  }

  function draw() {
    if (!last) { magChart.setData(null); phaseChart.setData(null); mount(q('metrics')); return; }
    const linear = q('scale').value === 'lin';
    const chosen = signals.chosen().map((it) => ({ it, d: signalData(it) }));
    const sources = last.result.acSources;
    const normalized = q('normalize').checked && sources.length === 1;
    const f = last.result.frequencies;
    const base = { x: f, xLog: true, xLabel: 'f', xFmt: (v) => formatSI(v, 'Hz') };
    magChart.setData({
      ...base,
      series: chosen.map(({ it, d }) => ({ name: it.label, color: it.color, y: linear ? d.mag : d.db, axis: 0 })),
      axes: [{
        fmt: linear ? (v) => formatSI(v, '') : (v) => `${+v.toPrecision(3)} dB`,
        label: (normalized ? 'Gain' : 'Magnitude') + (linear ? '' : ' (dB)'),
      }],
    });
    phaseChart.setData({
      ...base,
      series: chosen.map(({ it, d }) => ({ name: it.label, color: it.color, y: d.phase, axis: 0 })),
      axes: [{ fmt: (v) => `${+v.toPrecision(3)}°`, label: 'Phase' }],
    });

    const rows = [h('div', { class: 'muted' }, normalized
      ? `Normalized to ${sources[0].name} (${formatSI(sources[0].magnitude, 'V')}).`
      : 'Absolute magnitude (dB re 1 V).')];
    for (const { it, d } of chosen) {
      const m = bodeMetrics(f, d.db);
      if (!m) continue;
      let text = `: peak ${m.peakDb.toFixed(2)} dB at ${formatSI(m.peakFreq, 'Hz')}`;
      if (m.cross.length) text += `; −3 dB at ${m.cross.map((x) => formatSI(x, 'Hz')).join(' and ')}`;
      if (m.cross.length === 2 && m.peakFreq > m.cross[0] && m.peakFreq < m.cross[1]) {
        const bw = m.cross[1] - m.cross[0];
        text += `; bandwidth ${formatSI(bw, 'Hz')}, Q ≈ ${(m.peakFreq / bw).toFixed(2)}`;
      }
      rows.push(h('div', {}, h('b', { style: { color: it.color } }, it.label), text));
    }
    mount(q('metrics'), ...rows);
  }

  async function phasors() {
    const f = parseSI(q('phasorFreq').value);
    if (!(f > 0)) { msg.textContent = 'Enter a frequency for the phasor table.'; return; }
    const ticket = phasorGuard.start();
    let res;
    try {
      res = await api.simulate.ac(getCircuit(), { start: f, stop: f * 1.0001, pointsPerDecade: 2 });
    } catch (e) { if (ticket.current()) msg.textContent = errorText(e); return; }
    if (!ticket.current()) return;
    const { meta, result } = res;
    const netRows = meta.nets.slice(1).map((n) => {
      const p = meta.probes.find((x) => x.net === n.index);
      const re = result.voltages.re[n.index - 1][0];
      const im = result.voltages.im[n.index - 1][0];
      return h('tr', {}, h('td', {}, `V(${p ? p.label : n.name})`),
        h('td', { class: 'num' }, formatSI(Math.hypot(re, im), 'V')), h('td', { class: 'num' }, angle(re, im)));
    });
    const partRows = meta.elements.map((el) => {
      const ir = result.elementCurrents.re[el.index][0];
      const ii = result.elementCurrents.im[el.index][0];
      const vr = result.elementVoltages.re[el.index][0];
      const vi = result.elementVoltages.im[el.index][0];
      return h('tr', {}, h('td', {}, el.name),
        h('td', { class: 'num' }, formatSI(Math.hypot(ir, ii), 'A')), h('td', { class: 'num' }, angle(ir, ii)),
        h('td', { class: 'num' }, formatSI(0.5 * (vr * ir + vi * ii), 'W')));
    });
    mount(q('phasors'),
      h('thead', {}, h('tr', {}, th('Net'), th('|V| peak', true), th('∠V', true))), h('tbody', {}, ...netRows),
      h('thead', {}, h('tr', {}, th('Part'), th('|I| peak', true), th('∠I', true), th('P avg', true))), h('tbody', {}, ...partRows));
    msg.textContent = `Phasors at ${formatSI(f, 'Hz')} (peak values; angles relative to the source phase).${ticket.changed() ? STALE_NOTE : ''}`;
  }

  async function run() {
    const start = parseSI(q('start').value);
    const stop = parseSI(q('stop').value);
    const pointsPerDecade = Math.round(parseSI(q('ppd').value));
    if (!(start > 0 && stop > start)) { msg.textContent = 'Need 0 < start < stop.'; return; }
    msg.textContent = 'Running…';
    const started = performance.now();
    const ticket = sweepGuard.start();
    let res;
    try {
      res = await api.simulate.ac(getCircuit(), { start, stop, pointsPerDecade });
    } catch (e) { if (ticket.current()) msg.textContent = errorText(e); return; }
    if (!ticket.current()) return;
    last = res;
    signals.setup(last.meta, { currents: false });
    const elapsed = (performance.now() - started).toFixed(0);
    draw();
    await phasors();
    if (!ticket.current()) return;
    msg.textContent = `${last.result.frequencies.length} frequencies in ${elapsed} ms. ${msg.textContent}`;
  }

  q('run').addEventListener('click', run);
  q('phasorRun').addEventListener('click', phasors);
  q('scale').addEventListener('change', draw);
  q('normalize').addEventListener('change', draw);
  q('csv').addEventListener('click', () => {
    if (!last) { msg.textContent = 'Run the analysis first.'; return; }
    const cols = signals.chosen().flatMap((it) => {
      const d = signalData(it);
      return [{ name: `${it.label} dB`, y: d.db }, { name: `${it.label} phase_deg`, y: d.phase }];
    });
    download('ac_sweep.csv', toCsv('f', last.result.frequencies, cols), 'text/csv');
  });

  return {
    run,
    phasors,
    redraw: () => { magChart.draw(); phaseChart.draw(); },
    applyHints(hints) {
      q('start').value = compactSI(hints.acStart);
      q('stop').value = compactSI(hints.acStop);
      q('phasorFreq').value = compactSI(hints.sourceFrequency);
    },
    markStale() { if (last) msg.textContent = 'The circuit changed since this run. Run again to refresh.'; },
  };
}
