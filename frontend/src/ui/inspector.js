import { COMPONENT_SPECS } from '/shared/componentSpecs.js';
import { formatSI, parseSI } from '/shared/units.js';
import { h, mount } from '../utils/dom.js';

const MAX_NAME = 24;
const inputText = (v) => formatSI(v, '', 6).replace(' ', '');

const stat = (label, value) => h('div', { class: 'stat' }, h('span', { class: 'muted' }, label), h('span', {}, value));
const field = (label, control, unit = '') => h('div', { class: 'field', title: label },
  h('label', {}, label), control, h('span', { class: 'unit' }, unit));

/**
 * Right-hand panel: circuit summary when nothing is selected, otherwise an editor for the selection.
 * context: { editor, getOperatingPoint(): {byId:{id:{v,i,p}}}|null, getNote(): string, say(text) }
 */
export function createInspector(container, context) {
  const { editor } = context;

  const actionRow = (...names) => {
    const buttons = {
      rotate: h('button', { onclick: () => editor.rotateSelected() }, 'Rotate'),
      duplicate: h('button', { onclick: () => { editor.copy(); editor.paste(); } }, 'Duplicate'),
      delete: h('button', { onclick: () => editor.deleteSelected() }, 'Delete'),
    };
    return h('div', { class: 'btn-row' }, ...names.map((n) => buttons[n]));
  };

  function componentView(c) {
    const spec = COMPONENT_SPECS[c.type];
    const nameInput = h('input', {
      type: 'text', value: c.name, maxlength: String(MAX_NAME),
      onchange: (e) => {
        const v = e.target.value.trim();
        if (!v || editor.circuit.components.some((x) => x !== c && x.name === v)) {
          e.target.value = c.name;
          context.say('Names must be unique and not empty.');
          return;
        }
        editor.rename(c.id, v);
      },
    });
    const rows = spec.props.map((p) => {
      if (p.type === 'bool') {
        return field(p.label, h('input', { type: 'checkbox', checked: !!c.props[p.key], onchange: (e) => editor.updateProp(c.id, p.key, e.target.checked) }));
      }
      return field(p.label, h('input', {
        type: 'text',
        value: inputText(c.props[p.key]),
        onchange: (e) => {
          const v = parseSI(e.target.value);
          if (!Number.isFinite(v)) {
            e.target.classList.add('bad');
            context.say(`"${e.target.value}" is not a number. Try 4.7k, 10u or 2.2meg.`);
            return;
          }
          e.target.classList.remove('bad');
          editor.updateProp(c.id, p.key, v);
        },
      }), p.unit);
    });
    const op = context.getOperatingPoint();
    const r = op && op.byId[c.id];
    return [
      h('h3', {}, c.name),
      h('div', { class: 'tip' }, spec.label),
      h('h5', {}, 'Properties'),
      field('Name', nameInput),
      ...rows,
      r && h('h5', {}, 'Operating point'),
      r && stat('V (pin1−pin2)', formatSI(r.v, 'V', 4)),
      r && stat('Current', formatSI(r.i, 'A', 4)),
      r && stat('Power absorbed', formatSI(r.p, 'W', 3)),
      actionRow('rotate', 'duplicate', 'delete'),
    ];
  }

  function probeView(p) {
    return [
      h('h3', {}, 'Probe'),
      h('div', { class: 'tip' }, 'Probes choose which nodes the plots show first.'),
      h('h5', {}, 'Properties'),
      field('Label', h('input', {
        type: 'text', value: p.label, maxlength: String(MAX_NAME),
        onchange: (e) => editor.relabelProbe(p.id, e.target.value.trim() || p.label),
      })),
      actionRow('delete'),
    ];
  }

  function summaryView() {
    const c = editor.circuit;
    return [
      h('h3', {}, 'Circuit'),
      stat('Parts', c.components.filter((x) => x.type !== 'ground').length),
      stat('Wires', c.wires.length),
      stat('Probes', c.probes.length),
      h('h5', {}, 'Tips'),
      h('div', { class: 'tip' }, h('ul', {},
        h('li', {}, 'Pick a part on the left, then click to place it. ', h('b', {}, 'R'), ' rotates.'),
        h('li', {}, 'Drag from a pin to draw a wire.'),
        h('li', {}, 'Every circuit needs a ', h('b', {}, 'Ground'), '.'),
        h('li', {}, 'Drop ', h('b', {}, 'probes'), ' on wires to choose what the plots show.'),
        h('li', {}, 'Shift+click or drag a box to select several parts.'))),
      h('div', { class: 'tip' }, context.getNote()),
    ];
  }

  return {
    render(ids = [...editor.sel]) {
      const items = ids.map((id) => editor.item(id)).filter(Boolean);
      let view;
      if (items.length === 1 && items[0].type) view = componentView(items[0]);
      else if (items.length === 1 && items[0].label !== undefined) view = probeView(items[0]);
      else if (items.length === 1) view = [h('h3', {}, 'Wire'), actionRow('delete')];
      else if (items.length > 1) view = [h('h3', {}, `${items.length} items selected`), actionRow('rotate', 'duplicate', 'delete')];
      else view = summaryView();
      mount(container, ...view);
    },
    focusFirstField() {
      const input = container.querySelector('input[type=text]:not([maxlength])') || container.querySelector('input');
      if (input) { input.focus(); input.select(); }
    },
  };
}
