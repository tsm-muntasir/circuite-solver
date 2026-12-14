import { CATEGORY_ORDER, COMPONENT_SPECS, createComponent } from '/shared/componentSpecs.js';
import { $$, h } from '../utils/dom.js';
import { drawSymbol } from '../symbols/symbols.js';

function iconFor(type) {
  const cv = document.createElement('canvas');
  cv.width = 112;
  cv.height = 68;
  const ctx = cv.getContext('2d');
  const [x0, y0, x1, y1] = COMPONENT_SPECS[type].bounds;
  const s = Math.min(46 / (x1 - x0), 26 / (y1 - y0), 1);
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.translate(28 - ((x0 + x1) / 2) * s, 17 - ((y0 + y1) / 2) * s);
  ctx.scale(s, s);
  ctx.strokeStyle = '#c9d1d9';
  ctx.fillStyle = '#c9d1d9';
  ctx.lineWidth = 1.8 / s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawSymbol(ctx, createComponent(type, 0, 0), {});
  return cv;
}

/** Builds the part palette and keeps its highlight in sync with the editor tool. */
export function createPalette(container, editor) {
  for (const category of CATEGORY_ORDER) {
    container.append(h('h5', {}, category));
    for (const [type, spec] of Object.entries(COMPONENT_SPECS)) {
      if (spec.category !== category) continue;
      container.append(h('button', {
        class: 'part',
        'data-type': type,
        title: spec.label,
        onclick: () => {
          if (editor.tool === 'place' && editor.placeType === type) { editor.setTool('select'); return; }
          editor.placeRot = 0;
          editor.setTool('place', type);
          editor.canvas.focus();
        },
      }, iconFor(type), h('span', {}, spec.short || spec.label)));
    }
  }
  return {
    highlight(tool, type) {
      $$('.part', container).forEach((b) => b.classList.toggle('active', tool === 'place' && b.dataset.type === type));
    },
  };
}
