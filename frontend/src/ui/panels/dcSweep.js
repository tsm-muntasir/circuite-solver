import { formatSI, parseSI } from '/shared/units.js';
import { api } from '../../api/client.js';
import { errorText } from '../../api/http.js';
import { Chart } from '../../charts/Chart.js';
import { h, mount } from '../../utils/dom.js';
import { download, toCsv } from '../../utils/files.js';
import { SignalPanel } from '../SignalPanel.js';
import { createRunGuard, STALE_NOTE } from './runGuard.js';

const VOLTS = { fmt: (v) => formatSI(v, 'V'), label: 'Voltage' };
const AMPS = { fmt: (v) => formatSI(v, 'A'), label: 'Current' };
const compactSI = (v) => formatSI(v, '').replace(' ', '');

/** DC sweep tab: sweep one source and plot nets or element currents. */
export function createDcSweepPanel(root, { getCircuit, getRevision }) {
  const guard = createRunGuard(getRevision);
  const q = (role) => root.querySelector(`[data-role=${role}]`);
  const msg = q('msg');
  const chart = new Chart(q('chart'));
  let last = null;
  const signals = new SignalPanel(q('signals'), () => draw());

  const sources = () => getCircuit().components.filter((c) => c.type === 'vdc' || c.type === 'idc');

  function series() {
    return signals.chosen().map((it) => (it.kind === 'v'
      ? { name: it.label, color: it.color, y: last.result.voltages[it.index], axis: 0 }
      : { name: it.label, color: it.color, y: last.result.currents[it.index], axis: 1, dash: [6, 3] }));
  }

  function draw() {
    if (!last) { chart.setData(null); return; }
    const { source } = last.result;
    chart.setData({ x: last.result.x, xLabel: source.name, xFmt: (v) => formatSI(v, source.unit), series: series(), axes: [VOLTS, AMPS] });
  }

  function suggestRange() {
    const c = sources().find((s) => s.id === q('source').value);
    if (!c) return;
    const v = Math.abs(c.props.value) || 1;
    q('start').value = '0';
    q('stop').value = compactSI(v * 2);
  }

  async function run() {
    const sourceId = q('source').value;
    if (!sourceId) { msg.textContent = 'Add a DC voltage or current source to sweep.'; return; }
    const start = parseSI(q('start').value);
    const stop = parseSI(q('stop').value);
    const points = Math.round(parseSI(q('points').value));
    if (!Number.isFinite(start) || !Number.isFinite(stop) || start === stop) { msg.textContent = 'Start and stop must be different numbers.'; return; }
    if (!(points >= 2 && points <= 20000)) { msg.textContent = 'Points must be between 2 and 20000.'; return; }
    msg.textContent = 'Running…';
    const started = performance.now();
    const ticket = guard.start();
    let res;
    try { res = await api.simulate.dcSweep(getCircuit(), { sourceId, start, stop, points }); } catch (e) { if (ticket.current()) msg.textContent = errorText(e); return; }
    if (!ticket.current()) return;
    last = res;
    signals.setup(last.meta, { currents: true });
    const bad = last.result.failedPoints;
    msg.textContent = `${points} points in ${(performance.now() - started).toFixed(0)} ms.${bad ? ` ${bad} point(s) did not converge (shown as gaps).` : ''}${ticket.changed() ? STALE_NOTE : ''}`;
    draw();
  }

  q('run').addEventListener('click', run);
  q('source').addEventListener('change', suggestRange);
  q('csv').addEventListener('click', () => {
    if (!last) { msg.textContent = 'Run the analysis first.'; return; }
    download('dc_sweep.csv', toCsv(last.result.source.name, last.result.x, series()), 'text/csv');
  });

  return {
    run,
    redraw: () => chart.draw(),
    /** Refreshes the source dropdown from the current schematic; keeps the choice when possible. */
    syncSources({ resetRange = false } = {}) {
      const list = sources();
      const select = q('source');
      const previous = select.value;
      mount(select, ...(list.length
        ? list.map((c) => h('option', { value: c.id }, c.name))
        : [h('option', { value: '' }, '(no DC source)')]));
      if (list.some((c) => c.id === previous)) select.value = previous;
      if (resetRange) suggestRange();
    },
    markStale() { if (last) msg.textContent = 'The circuit changed since this run. Run again to refresh.'; },
  };
}
