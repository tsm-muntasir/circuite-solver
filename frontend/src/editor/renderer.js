import { COMPONENT_SPECS } from '/shared/componentSpecs.js';
import {
  GRID as G, rotateVec, terminalPoints, wirePoints,
} from '/shared/geometry.js';
import { drawSymbol } from '../symbols/symbols.js';
import { valueLabel } from './labels.js';

const FONT = 'ui-sans-serif, system-ui, sans-serif';

/** World-space bounding box of a rotated component. */
export function componentBounds(c) {
  const [x0, y0, x1, y1] = COMPONENT_SPECS[c.type].bounds;
  const xs = [];
  const ys = [];
  for (const [px, py] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
    const [rx, ry] = rotateVec(px, py, c.rot);
    xs.push(c.x * G + rx);
    ys.push(c.y * G + ry);
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Number of things meeting at each grid point (wire ends count 1, pass-through 2, pins 1). */
function connectionDegrees(circuit) {
  const deg = new Map();
  const bump = (x, y, n) => deg.set(`${x},${y}`, (deg.get(`${x},${y}`) || 0) + n);
  for (const w of circuit.wires) {
    const pts = wirePoints(w);
    pts.forEach(([x, y], i) => bump(x, y, i === 0 || i === pts.length - 1 ? 1 : 2));
  }
  for (const c of circuit.components) for (const t of terminalPoints(c)) bump(t.x, t.y, 1);
  return deg;
}

function drawGrid(ctx, W, H, view, th) {
  const step = view.s < 0.5 ? G * 5 : G;
  const x0 = Math.floor(-view.x / view.s / step) * step;
  const x1 = (W - view.x) / view.s;
  const y0 = Math.floor(-view.y / view.s / step) * step;
  const y1 = (H - view.y) / view.s;
  const size = 1.6 / Math.max(view.s, 0.6);
  ctx.fillStyle = th.grid;
  for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) ctx.fillRect(x - size / 2, y - size / 2, size, size);
}

function drawLabels(ctx, c, th, info, showValues) {
  const b = componentBounds(c);
  const lines = [{ t: c.name, col: th.text, bold: true }];
  const v = valueLabel(c);
  if (v) lines.push({ t: v, col: th.sub });
  if (info && info.text && showValues) lines.push({ t: info.text, col: th.cur, bold: true });
  const lineHeight = 14;
  const font = (bold) => `${bold ? 'bold ' : ''}12px ${FONT}`;
  ctx.textBaseline = 'middle';
  if (c.rot % 2 === 0) {
    ctx.textAlign = 'center';
    const cx = (b.x0 + b.x1) / 2;
    ctx.font = font(true);
    ctx.fillStyle = lines[0].col;
    ctx.fillText(lines[0].t, cx, b.y0 - 8);
    let y = b.y1 + 9;
    for (let i = 1; i < lines.length; i++, y += lineHeight) {
      ctx.font = font(lines[i].bold);
      ctx.fillStyle = lines[i].col;
      ctx.fillText(lines[i].t, cx, y);
    }
  } else {
    ctx.textAlign = 'left';
    let y = (b.y0 + b.y1) / 2 - ((lines.length - 1) * lineHeight) / 2;
    for (const l of lines) {
      ctx.font = font(l.bold);
      ctx.fillStyle = l.col;
      ctx.fillText(l.t, b.x1 + 8, y);
      y += lineHeight;
    }
  }
}

function drawNetLabels(ctx, overlay, th) {
  ctx.font = '600 11px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const n of overlay.nets) {
    const w = ctx.measureText(n.text).width + 8;
    const x = n.x * G + 7;
    const y = n.y * G - 13;
    ctx.fillStyle = th.netBg;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y - 8, w, 16, 4); else ctx.rect(x, y - 8, w, 16);
    ctx.fill();
    ctx.fillStyle = th.netText;
    ctx.fillText(n.text, x + 4, y + 0.5);
  }
}

function drawInteraction(ed, ctx, th) {
  const { mouse } = ed;
  if (ed.wiring) {
    const r = ed.route(ed.wiring.start, { x: mouse.gx, y: mouse.gy });
    ctx.strokeStyle = th.sel;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(r[0].x * G, r[0].y * G);
    for (let i = 1; i < r.length; i++) ctx.lineTo(r[i].x * G, r[i].y * G);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = th.sel;
    ctx.beginPath();
    ctx.arc(ed.wiring.start.x * G, ed.wiring.start.y * G, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (ed.tool === 'place' && ed.placeType && mouse.inside) {
    ctx.save();
    ctx.globalAlpha = 0.65;
    ctx.translate(mouse.gx * G, mouse.gy * G);
    ctx.rotate((ed.placeRot * Math.PI) / 2);
    ctx.strokeStyle = th.sel;
    ctx.fillStyle = th.sel;
    ctx.lineWidth = 2;
    drawSymbol(ctx, { type: ed.placeType, props: { closed: true } }, {});
    ctx.restore();
  }
  if ((ed.tool === 'wire' || ed.tool === 'probe') && mouse.inside) {
    ctx.strokeStyle = th.sel;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(mouse.gx * G, mouse.gy * G, 5, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (ed.box) {
    const b = ed.box;
    ctx.fillStyle = 'rgba(88,166,255,0.12)';
    ctx.strokeStyle = 'rgba(88,166,255,0.8)';
    ctx.lineWidth = 1;
    ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  }
}

/**
 * Paints the whole schematic. `opts.interactive` adds grid, selection and tool previews;
 * the PNG export calls it with interactive:false and a light theme.
 */
export function drawScene(ed, ctx, W, H, view, th, opts) {
  const interactive = opts.interactive;
  const { circuit, overlay } = ed;
  const showOverlay = overlay && ed.showOverlay;
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(view.s, view.s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (interactive && ed.showGrid) drawGrid(ctx, W, H, view, th);

  const sel = interactive ? ed.sel : new Set();
  ctx.lineWidth = 2;
  for (const w of circuit.wires) {
    ctx.strokeStyle = sel.has(w.id) ? th.sel : th.wire;
    ctx.beginPath();
    ctx.moveTo(w.x1 * G, w.y1 * G);
    ctx.lineTo(w.x2 * G, w.y2 * G);
    ctx.stroke();
  }

  const degrees = connectionDegrees(circuit);
  ctx.fillStyle = th.junction;
  for (const [k, n] of degrees) {
    if (n < 3) continue;
    const [x, y] = k.split(',').map(Number);
    ctx.beginPath();
    ctx.arc(x * G, y * G, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const c of circuit.components) {
    const info = showOverlay ? overlay.comps[c.id] : null;
    ctx.save();
    ctx.translate(c.x * G, c.y * G);
    ctx.rotate((c.rot * Math.PI) / 2);
    ctx.strokeStyle = sel.has(c.id) ? th.sel : th.comp;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 2;
    drawSymbol(ctx, c, { info });
    ctx.restore();
    for (const t of terminalPoints(c)) {
      if (degrees.get(`${t.x},${t.y}`) !== 1) continue;
      ctx.strokeStyle = th.pin;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(t.x * G, t.y * G, 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (!COMPONENT_SPECS[c.type].noLabel) drawLabels(ctx, c, th, info, ed.showOverlay);
  }

  for (const p of circuit.probes) {
    const px = p.x * G;
    const py = p.y * G;
    ctx.fillStyle = th.probe;
    ctx.strokeStyle = sel.has(p.id) ? th.sel : th.probe;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `bold 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(p.label, px + 11, py - 6);
  }

  if (showOverlay) drawNetLabels(ctx, overlay, th);
  if (interactive) drawInteraction(ed, ctx, th);
  ctx.restore();
}
