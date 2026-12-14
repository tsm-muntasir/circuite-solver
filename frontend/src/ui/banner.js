import { h, mount } from '../utils/dom.js';

/** Shows circuit errors and warnings over the canvas. */
export function renderBanner(el, errors, warnings) {
  const rows = [
    ...errors.map((m) => h('div', { class: 'err' }, h('b', {}, 'Error: '), m)),
    ...warnings.map((m) => h('div', { class: 'warn' }, h('b', {}, 'Warning: '), m)),
  ];
  el.hidden = rows.length === 0;
  mount(el, ...rows);
}
