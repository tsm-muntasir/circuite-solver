import { formatSI } from '/shared/units.js';
import { COMPONENT_SPECS } from '/shared/componentSpecs.js';
import { h, mount } from '../../utils/dom.js';

const th = (text, right = false) => h('th', { class: right ? 'r' : '' }, text);
const td = (content, cls = '') => h('td', { class: cls }, content);

/** DC operating point tab: summary line plus node and part tables. */
export function createOperatingPointPanel(root) {
  const summary = root.querySelector('[data-role=summary]');
  const nodes = root.querySelector('[data-role=nodes]');
  const parts = root.querySelector('[data-role=parts]');
  const clearTables = () => { mount(nodes); mount(parts); };

  return {
    message(text, kind = 'muted') {
      mount(summary, h('span', { class: kind }, text));
      clearTables();
    },

    /** response: the /operating-point payload { meta, result }. */
    show(response, solveMs) {
      const { meta, result } = response;
      const { power } = result;
      mount(summary,
        h('span', { class: 'ok' }, 'Solved'),
        ` in ${solveMs.toFixed(0)} ms (including network). ${meta.nets.length - 1} nets + ground, ${meta.elements.length} parts. `,
        'Power supplied ', h('b', {}, formatSI(power.supplied, 'W')),
        ', dissipated ', h('b', {}, formatSI(power.dissipated, 'W')),
        ` (mismatch ${formatSI(Math.abs(power.supplied - power.dissipated), 'W')}).`);

      const probeNames = (net) => meta.probes.filter((p) => p.net === net).map((p) => p.label).join(', ');
      mount(nodes, h('thead', {}, h('tr', {}, th('Net'), th('Probe'), th('Voltage', true))),
        h('tbody', {}, ...meta.nets.map((n) => h('tr', {},
          td(n.index === 0 ? '0 (GND)' : n.name), td(probeNames(n.index)),
          td(n.index === 0 ? '0 V' : formatSI(result.nodeVoltages[n.index], 'V', 4), 'num')))));

      mount(parts, h('thead', {}, h('tr', {}, th('Part'), th('Type'), th('V (pin1−pin2)', true), th('I (pin1 to pin2)', true), th('P absorbed', true))),
        h('tbody', {}, ...result.elements.map((e) => {
          const el = meta.elements[e.index];
          const spec = COMPONENT_SPECS[el.type];
          return h('tr', {},
            td(el.name), td(spec.short || spec.label),
            td(formatSI(e.v, 'V', 4), 'num'), td(formatSI(e.i, 'A', 4), 'num'),
            td(formatSI(e.p, 'W', 3), e.p < -1e-12 ? 'num neg' : 'num'));
        })));
    },
  };
}
