import { formatSI, parseSI } from '/shared/units.js';
import { api } from '../../api/client.js';
import { errorText } from '../../api/http.js';
import { Chart } from '../../charts/Chart.js';
import { download, toCsv } from '../../utils/files.js';
import { SignalPanel } from '../SignalPanel.js';
import { createRunGuard, STALE_NOTE } from './runGuard.js';

const VOLTS = { fmt: (v) => formatSI(v, 'V'), label: 'Voltage' };
const AMPS = { fmt: (v) => formatSI(v, 'A'), label: 'Current' };
const compactSI = (v) => formatSI(v, '').replace(' ', '');

/** Transient tab: settings, run, signal list and time-domain plot. */
export function createTransientPanel(root, { getCircuit, getRevision }) {
  const guard = createRunGuard(getRevision);
  const q = (role) => root.querySelector(`[data-role=${role}]`);
  const msg = q('msg');
  const chart = new Chart(q('chart'));
  let last = null;
  const signals = new SignalPanel(q('signals'), () => draw());

  function series() {
    return signals.chosen().map((it) => (it.kind === 'v'
      ? { name: it.label, color: it.color, y: last.result.voltages[it.index], axis: 0 }
      : { name: it.label, color: it.color, y: last.result.currents[it.index], axis: 1, dash: [6, 3] }));
  }

  function draw() {
    if (!last) { chart.setData(null); return; }
    chart.setData({ x: last.result.time, xLabel: 't', xFmt: (v) => formatSI(v, 's'), series: series(), axes: [VOLTS, AMPS] });
  }

  async function run() {
    const tstop = parseSI(q('stop').value);
    const steps = Math.round(parseSI(q('steps').value));
    if (!(tstop > 0)) { msg.textContent = 'Stop time must be greater than zero.'; return; }
    if (!(steps >= 10 && steps <= 50000)) { msg.textContent = 'Steps must be between 10 and 50000.'; return; }
    msg.textContent = 'Running…';
    const started = performance.now();
    const circuit = getCircuit();
    const ticket = guard.start();
    let res;
    try {
      res = await api.simulate.transient(circuit, {
        tstop, steps, method: q('method').value, uic: q('init').value === 'uic',
      });
    } catch (e) { if (ticket.current()) msg.textContent = errorText(e); return; }
    if (!ticket.current()) return;
    last = res;
    signals.setup(last.meta, { currents: true });
    const freqs = circuit.components.filter((c) => c.props.freq > 0).map((c) => c.props.freq);
    const coarse = freqs.length && (tstop / steps) * Math.max(...freqs) > 0.05 ? ' Few points per period: increase Steps.' : '';
    msg.textContent = `${steps} steps in ${(performance.now() - started).toFixed(0)} ms.${coarse}${ticket.changed() ? STALE_NOTE : ''}`;
    draw();
  }

  q('run').addEventListener('click', run);
  q('csv').addEventListener('click', () => {
    if (!last) { msg.textContent = 'Run the analysis first.'; return; }
    download('transient.csv', toCsv('t', last.result.time, series()), 'text/csv');
  });

  return {
    run,
    redraw: () => chart.draw(),
    applyHints(hints) {
      q('stop').value = compactSI(hints.transientStop);
      q('steps').value = '2000';
    },
    markStale() { if (last) msg.textContent = 'The circuit changed since this run. Run again to refresh.'; },
    onAutoRange(handler) { q('auto').addEventListener('click', handler); },
  };
}
