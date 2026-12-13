import { api } from '../api/client.js';
import { h, mount } from '../utils/dom.js';

/**
 * Dialog listing circuits stored on the server.
 * callbacks: onOpen(record), onError(message).
 */
export function createLibrary(dialog, { onOpen, onError }) {
  const list = dialog.querySelector('[data-role=list]');

  async function refresh() {
    try {
      const items = await api.circuits.list();
      if (!items.length) { mount(list, h('p', { class: 'muted' }, 'No saved circuits yet. Use Save to store the current one on the server.')); return; }
      mount(list, ...items.map((it) => h('div', { class: 'lib-row' },
        h('button', {
          class: 'lib-open',
          onclick: async () => {
            try { onOpen(await api.circuits.get(it.id)); dialog.close(); } catch (e) { onError(e.message); }
          },
        }, h('b', {}, it.name), h('span', { class: 'muted' }, ` ${new Date(it.updatedAt).toLocaleString()}`)),
        h('button', {
          title: 'Delete',
          onclick: async () => {
            if (!confirm(`Delete "${it.name}" from the server?`)) return;
            try { await api.circuits.remove(it.id); refresh(); } catch (e) { onError(e.message); }
          },
        }, 'Delete'))));
    } catch (e) {
      mount(list, h('p', { class: 'err' }, e.message));
    }
  }

  dialog.querySelector('[data-role=close]').addEventListener('click', () => dialog.close());
  return { show() { refresh(); dialog.showModal(); } };
}
