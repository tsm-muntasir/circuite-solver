import { COMPONENT_SPECS, NAME_PATTERN } from '/shared/componentSpecs.js';
import { formatSI, parseSI } from '/shared/units.js';
import { h, mount } from '../utils/dom.js';

const inputText = (v) => formatSI(v, '', 6).replace(' ', '');

const stat = (label, value) => h('div', { class: 'stat' }, h('span', { class: 'muted' }, label), h('span', {}, value));
const field = (label, control, unit = '') => h('div', { class: 'field', title: label },
  h('label', {}, label), control, h('span', { class: 'unit' }, unit));

/**
 * Right-hand panel: circuit summary when nothing is selected, otherwise an editor for the selection.
 *
 * Re-rendering is frequent (every edit and every auto-solve reply), so when the same item stays
 * selected the panel is updated in place: inputs keep their DOM node, and the input the user is
 * typing in is never overwritten. A full rebuild only happens when the selection changes.
 *
 * context: { editor, getOperatingPoint(): {byId:{id:{v,i,p}}}|null, getNote(): string, say(text) }
 */
export function createInspector(container, context) {
  const { editor } = context;
  let shownKey = null;

  const actionRow = (...names) => {
    const buttons = {
      rotate: h('button', { onclick: () => editor.rotateSelected() }, 'Rotate'),
      duplicate: h('button', { onclick: () => { editor.copy(); editor.paste(); } }, 'Duplicate'),
      delete: h('button', { onclick: () => editor.deleteSelected() }, 'Delete'),
    };
    return h('div', { class: 'btn-row' }, ...names.map((n) => buttons[n]));
  };

  function operatingPointBlock(c) {
    const op = context.getOperatingPoint();
    const r = op && op.byId[c.id];
    if (!r) return [];
    return [
      h('h5', {}, 'Operating point'),
      stat('V (pin1−pin2)', formatSI(r.v, 'V', 4)),
      stat('Current', formatSI(r.i, 'A', 4)),
      stat('Power absorbed', formatSI(r.p, 'W', 3)),
    ];
  }

  function componentView(c) {
    const spec = COMPONENT_SPECS[c.type];
    const nameInput = h('input', {
      type: 'text', value: c.name, 'data-field': 'name', maxlength: '24',
      onchange: (e) => {
        const v = e.target.value.trim();
        if (!NAME_PATTERN.test(v)) {
          e.target.value = c.name;
          context.say('Names use letters, digits or _ and start with a letter (max 24).');
          return;
        }
        if (editor.circuit.components.some((x) => x !== c && x.name.toLowerCase() === v.toLowerCase())) {
          e.target.value = c.name;
          context.say(`Another part is already named ${v}.`);
          return;
        }
        editor.rename(c.id, v);
      },
    });
    const rows = spec.props.map((p) => {
      if (p.type === 'bool') {
        return field(p.label, h('input', {
          type: 'checkbox', checked: !!c.props[p.key], 'data-field': `prop:${p.key}`,
          onchange: (e) => editor.updateProp(c.id, p.key, e.target.checked),
        }));
      }
      return field(p.label, h('input', {
        type: 'text',
        value: inputText(c.props[p.key]),
        'data-field': `prop:${p.key}`,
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
    return [
      h('h3', { 'data-role': 'title' }, c.name),
      h('div', { class: 'tip' }, spec.label),
      h('h5', {}, 'Properties'),
      field('Name', nameInput),
      ...rows,
      h('div', { 'data-role': 'op' }, ...operatingPointBlock(c)),
      actionRow('rotate', 'duplicate', 'delete'),
    ];
  }

  /** Same component still selected: refresh values without replacing any input element. */
  function updateComponentView(c) {
    container.querySelector('[data-role=title]').textContent = c.name;
    const active = document.activeElement;
    for (const input of container.querySelectorAll('[data-field]')) {
      if (input === active) continue;
      const key = input.dataset.field;
      if (key === 'name') input.value = c.name;
      else if (input.type === 'checkbox') input.checked = !!c.props[key.slice(5)];
      else if (!input.classList.contains('bad')) input.value = inputText(c.props[key.slice(5)]);
    }
    mount(container.querySelector('[data-role=op]'), ...operatingPointBlock(c));
  }

  function probeView(p) {
    return [
      h('h3', {}, 'Probe'),
      h('div', { class: 'tip' }, 'Probes choose which nodes the plots show first.'),
      h('h5', {}, 'Properties'),
      field('Label', h('input', {
        type: 'text', value: p.label, maxlength: '24', 'data-field': 'label',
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
      const single = items.length === 1 ? items[0] : null;
      const key = single ? `${single.id}:${single.type || 'x'}` : `n:${items.length}`;

      if (single && single.type && key === shownKey) { updateComponentView(single); return; }
      if (single && single.label !== undefined && key === shownKey) {
        const input = container.querySelector('[data-field=label]');
        if (input && input !== document.activeElement) input.value = single.label;
        return;
      }

      let view;
      if (single && single.type) view = componentView(single);
      else if (single && single.label !== undefined) view = probeView(single);
      else if (single) view = [h('h3', {}, 'Wire'), actionRow('delete')];
      else if (items.length > 1) view = [h('h3', {}, `${items.length} items selected`), actionRow('rotate', 'duplicate', 'delete')];
      else view = summaryView();
      mount(container, ...view);
      shownKey = single ? key : null;
    },

    focusFirstField() {
      const input = container.querySelector('input[data-field^="prop:"][type=text]') || container.querySelector('input');
      if (input) { input.focus(); input.select(); }
    },
  };
}
