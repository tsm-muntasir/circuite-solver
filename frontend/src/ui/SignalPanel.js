import { PLOT_COLORS } from '../charts/Chart.js';
import { h, mount } from '../utils/dom.js';

/**
 * Checkbox list of plottable signals built from a simulation's `meta`:
 * node voltages V(label) and, optionally, element currents I(name).
 */
export class SignalPanel {
  constructor(container, onChange) {
    this.container = container;
    this.onChange = onChange;
    this.selected = new Set();
    this.items = [];
  }

  /** Rebuilds the list. Keeps the previous selection where ids still exist. */
  setup(meta, { currents }) {
    const probeLabelFor = (net) => {
      const p = meta.probes.find((q) => q.net === net);
      return p ? p.label : null;
    };
    this.items = [];
    for (const net of meta.nets.slice(1)) {
      const label = probeLabelFor(net.index);
      this.items.push({ id: `v:${net.index}`, kind: 'v', index: net.index - 1, label: `V(${label || net.name})`, group: 'Voltages' });
    }
    if (currents) {
      for (const el of meta.elements) this.items.push({ id: `i:${el.index}`, kind: 'i', index: el.index, label: `I(${el.name})`, group: 'Currents' });
    }
    this.items.forEach((it, k) => { it.color = PLOT_COLORS[k % PLOT_COLORS.length]; });

    let keep = [...this.selected].filter((id) => this.items.some((i) => i.id === id));
    if (!keep.length) {
      const probed = [...new Set(meta.probes.map((p) => p.net).filter((n) => n > 0))];
      const nets = probed.length ? probed : meta.nets.slice(1, 7).map((n) => n.index);
      keep = nets.map((n) => `v:${n}`);
    }
    this.selected = new Set(keep);
    this.render();
  }

  chosen() { return this.items.filter((i) => this.selected.has(i.id)); }

  render() {
    if (!this.items.length) { mount(this.container, h('span', { class: 'muted' }, 'No signals')); return; }
    const nodes = [];
    let group = null;
    for (const it of this.items) {
      if (it.group !== group) { group = it.group; nodes.push(h('h6', {}, group)); }
      nodes.push(h('label', {},
        h('input', {
          type: 'checkbox',
          checked: this.selected.has(it.id),
          onchange: (e) => {
            if (e.target.checked) this.selected.add(it.id); else this.selected.delete(it.id);
            this.onChange();
          },
        }),
        h('span', { class: 'dot', style: { background: it.color } }),
        it.label));
    }
    mount(this.container, ...nodes);
  }
}
