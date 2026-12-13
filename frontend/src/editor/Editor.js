import {
  COMPONENT_SPECS, createComponent, isComponentType, NAME_PATTERN,
} from '/shared/componentSpecs.js';
import {
  GRID as G, terminalPoints, unrotateVec,
} from '/shared/geometry.js';
import { History } from './History.js';
import { componentBounds, drawScene } from './renderer.js';
import { THEMES } from './themes.js';

const clone = (v) => JSON.parse(JSON.stringify(v));

/**
 * Schematic editor: owns the circuit model, selection, undo history and all pointer/keyboard input.
 * Drawing is delegated to renderer.js. The app reacts through the callbacks in `hooks`:
 * onChange(label), onSelect(ids), onTool(tool, type), onView(scale), onEdit(id), onStatus(text, gridPoint).
 */
export class Editor {
  constructor(canvas, hooks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hooks = hooks;
    this.circuit = { components: [], wires: [], probes: [] };
    this.view = { x: 80, y: 80, s: 1 };
    this.tool = 'select';
    this.placeType = null;
    this.placeRot = 0;
    this.sel = new Set();
    this.mouse = { sx: 0, sy: 0, gx: 0, gy: 0, inside: false };
    this.wiring = null;
    this.drag = null;
    this.box = null;
    this.pan = null;
    this.space = false;
    this.overlay = null;
    this.showOverlay = true;
    this.showGrid = true;
    this.theme = THEMES.dark;
    this.idCounter = 1;
    this.history = new History();
    this.clipboard = null;
    this.w = 100;
    this.h = 100;
    this.dpr = 1;
    this.raf = 0;
    this.bind();
    this.resize();
    this.history.reset(JSON.stringify(this.serialize()));
  }

  /* ---------- lifecycle ---------- */
  bind() {
    const cv = this.canvas;
    cv.addEventListener('mousedown', (e) => this.onDown(e));
    window.addEventListener('mousemove', (e) => this.onMove(e));
    window.addEventListener('mouseup', () => this.onUp());
    cv.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    cv.addEventListener('mouseleave', () => { this.mouse.inside = false; this.requestRender(); });
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') { this.space = false; this.updateCursor(); } });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe(cv.parentElement);
  }

  resize() {
    const p = this.canvas.parentElement;
    this.dpr = window.devicePixelRatio || 1;
    this.w = Math.max(50, p.clientWidth);
    this.h = Math.max(50, p.clientHeight);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.requestRender();
  }

  requestRender() {
    if (!this.raf) this.raf = requestAnimationFrame(() => this.render());
  }

  render() {
    this.raf = 0;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawScene(this, this.ctx, this.w, this.h, this.view, this.theme, { interactive: true });
  }

  newId(prefix) { const id = `${prefix}${this.idCounter}`; this.idCounter += 1; return id; }

  /* ---------- coordinates ---------- */
  eventPos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  }

  toWorld(sx, sy) { return { x: (sx - this.view.x) / this.view.s, y: (sy - this.view.y) / this.view.s }; }

  snap(w) { return { x: Math.round(w.x / G), y: Math.round(w.y / G) }; }

  /* ---------- model access ---------- */
  item(id) {
    const c = this.circuit;
    return c.components.find((x) => x.id === id)
      || c.wires.find((x) => x.id === id)
      || c.probes.find((x) => x.id === id)
      || null;
  }

  nextName(type) {
    const prefix = COMPONENT_SPECS[type].prefix;
    const used = new Set(this.circuit.components.map((c) => String(c.name).toLowerCase()));
    let n = 1;
    while (used.has(`${prefix}${n}`.toLowerCase())) n += 1;
    return `${prefix}${n}`;
  }

  selectedComponents() { return this.circuit.components.filter((c) => this.sel.has(c.id)); }

  /* ---------- tools and selection ---------- */
  setTool(tool, type = null) {
    this.tool = tool;
    this.placeType = tool === 'place' ? type : null;
    this.wiring = null;
    if (tool !== 'select') this.setSelection([]);
    this.updateCursor();
    this.requestRender();
    if (this.hooks.onTool) this.hooks.onTool(tool, type);
  }

  updateCursor() {
    this.canvas.style.cursor = this.pan || this.space ? 'grabbing' : this.tool === 'select' ? 'default' : 'crosshair';
  }

  setSelection(ids) {
    this.sel = new Set(ids);
    if (this.hooks.onSelect) this.hooks.onSelect([...this.sel]);
    this.requestRender();
  }

  /* ---------- persistence and history ---------- */
  serialize() {
    const c = this.circuit;
    return clone({ version: 1, components: c.components, wires: c.wires, probes: c.probes });
  }

  /** Records the current model; notifies the app when it differs from the last snapshot. */
  commit(label) {
    if (this.history.push(JSON.stringify(this.serialize())) && this.hooks.onChange) this.hooks.onChange(label);
    this.requestRender();
  }

  restore(json) {
    if (json === null) return;
    const d = JSON.parse(json);
    this.circuit = { components: d.components || [], wires: d.wires || [], probes: d.probes || [] };
    let max = 0;
    for (const it of [...this.circuit.components, ...this.circuit.wires, ...this.circuit.probes]) {
      max = Math.max(max, parseInt(String(it.id).slice(1), 10) || 0);
    }
    this.idCounter = max + 1;
    this.cancelInteractions();
    this.setSelection([]);
    if (this.hooks.onChange) this.hooks.onChange('history');
  }

  undo() { this.restore(this.history.undo()); }

  redo() { this.restore(this.history.redo()); }

  canUndo() { return this.history.canUndo(); }

  canRedo() { return this.history.canRedo(); }

  cancelInteractions() { this.wiring = null; this.drag = null; this.box = null; }

  /** Replaces the whole circuit (new / open / example). Assigns fresh ids and unique names. */
  load(data, fit = true) {
    const components = (data.components || [])
      .filter((c) => c && isComponentType(c.type))
      .map((c) => ({
        ...c,
        props: { ...createComponent(c.type, 0, 0).props, ...(c.props || {}) },
      }));
    this.idCounter = 1;
    this.circuit = {
      components: components.map((c) => ({ ...c, id: this.newId('c'), name: c.name || '' })),
      wires: (data.wires || []).map((w) => ({ id: this.newId('w'), x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 })),
      probes: (data.probes || []).map((p) => ({ id: this.newId('p'), x: p.x, y: p.y, label: p.label })),
    };
    // Keep valid, unique names (case-insensitive); give the rest fresh ones.
    const taken = new Set();
    const needName = [];
    for (const c of this.circuit.components) {
      const n = typeof c.name === 'string' ? c.name.trim() : '';
      if (NAME_PATTERN.test(n) && !taken.has(n.toLowerCase())) { c.name = n; taken.add(n.toLowerCase()); } else needName.push(c);
    }
    for (const c of needName) { c.name = ''; c.name = this.nextName(c.type); }
    this.history.reset(JSON.stringify(this.serialize()));
    this.cancelInteractions();
    this.setSelection([]);
    this.overlay = null;
    if (fit) this.fit();
    if (this.hooks.onChange) this.hooks.onChange('load');
    this.requestRender();
  }

  /* ---------- editing operations ---------- */
  placeAt(g) {
    const c = createComponent(this.placeType, g.x, g.y, this.placeRot);
    c.id = this.newId('c');
    c.name = this.nextName(this.placeType);
    this.circuit.components.push(c);
    this.commit('place');
  }

  deleteSelected() {
    if (!this.sel.size) return;
    const s = this.sel;
    const c = this.circuit;
    c.components = c.components.filter((x) => !s.has(x.id));
    c.wires = c.wires.filter((x) => !s.has(x.id));
    c.probes = c.probes.filter((x) => !s.has(x.id));
    this.setSelection([]);
    this.commit('delete');
  }

  /** Rotates the selection 90° clockwise about its (grid-snapped) centre. */
  rotateSelected() {
    const comps = this.selectedComponents();
    const wires = this.circuit.wires.filter((w) => this.sel.has(w.id));
    const probes = this.circuit.probes.filter((p) => this.sel.has(p.id));
    const pts = [];
    comps.forEach((c) => pts.push([c.x, c.y]));
    wires.forEach((w) => pts.push([w.x1, w.y1], [w.x2, w.y2]));
    probes.forEach((p) => pts.push([p.x, p.y]));
    if (!pts.length) return;
    const cx = Math.round(pts.reduce((a, p) => a + p[0], 0) / pts.length);
    const cy = Math.round(pts.reduce((a, p) => a + p[1], 0) / pts.length);
    const turn = (x, y) => [cx - (y - cy), cy + (x - cx)];
    comps.forEach((c) => { [c.x, c.y] = turn(c.x, c.y); c.rot = (c.rot + 1) & 3; });
    wires.forEach((w) => { [w.x1, w.y1] = turn(w.x1, w.y1); [w.x2, w.y2] = turn(w.x2, w.y2); });
    probes.forEach((p) => { [p.x, p.y] = turn(p.x, p.y); });
    this.commit('rotate');
  }

  snapshotOf(ids) { return new Map([...ids].map((id) => [id, clone(this.item(id))])); }

  moveItems(orig, dx, dy) {
    for (const [id, o] of orig) {
      const it = this.item(id);
      if (!it) continue;
      if (id[0] === 'w') { it.x1 = o.x1 + dx; it.y1 = o.y1 + dy; it.x2 = o.x2 + dx; it.y2 = o.y2 + dy; } else { it.x = o.x + dx; it.y = o.y + dy; }
    }
  }

  nudge(dx, dy) {
    if (!this.sel.size) return;
    this.moveItems(this.snapshotOf(this.sel), dx, dy);
    this.commit('move');
  }

  updateProp(id, key, value) {
    const c = this.item(id);
    if (c) { c.props[key] = value; this.commit('prop'); }
  }

  rename(id, name) {
    const c = this.item(id);
    if (c) { c.name = name; this.commit('rename'); }
  }

  relabelProbe(id, label) {
    const p = this.item(id);
    if (p) { p.label = label; this.commit('probe'); }
  }

  toggleSwitch(id) {
    const c = this.item(id);
    if (c && c.type === 'switch') { c.props.closed = !c.props.closed; this.commit('switch'); }
  }

  copy() {
    const comps = this.selectedComponents();
    const wires = this.circuit.wires.filter((w) => this.sel.has(w.id));
    if (comps.length || wires.length) this.clipboard = clone({ comps, wires });
  }

  paste() {
    if (!this.clipboard) return;
    const ids = [];
    for (const src of this.clipboard.comps) {
      const c = clone(src);
      c.id = this.newId('c'); c.x += 2; c.y += 2; c.name = this.nextName(c.type);
      this.circuit.components.push(c);
      ids.push(c.id);
    }
    for (const w of this.clipboard.wires) {
      const copy = { id: this.newId('w'), x1: w.x1 + 2, y1: w.y1 + 2, x2: w.x2 + 2, y2: w.y2 + 2 };
      this.circuit.wires.push(copy);
      ids.push(copy.id);
    }
    // Next paste lands another step down-right.
    this.clipboard.comps.forEach((c) => { c.x += 2; c.y += 2; });
    this.clipboard.wires.forEach((w) => { w.x1 += 2; w.y1 += 2; w.x2 += 2; w.y2 += 2; });
    this.setSelection(ids);
    this.commit('paste');
  }

  selectAll() {
    const c = this.circuit;
    this.setSelection([...c.components, ...c.wires, ...c.probes].map((i) => i.id));
  }

  toggleProbe(g) {
    const existing = this.circuit.probes.find((p) => p.x === g.x && p.y === g.y);
    if (existing) {
      this.circuit.probes = this.circuit.probes.filter((p) => p !== existing);
    } else {
      const used = new Set(this.circuit.probes.map((p) => p.label));
      let n = 1;
      while (used.has(`P${n}`)) n += 1;
      this.circuit.probes.push({ id: this.newId('p'), x: g.x, y: g.y, label: `P${n}` });
    }
    this.commit('probe');
  }

  /* ---------- wiring ---------- */
  route(a, b) {
    if (a.x === b.x || a.y === b.y) return [a, b];
    const horizontalFirst = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    return [a, horizontalFirst ? { x: b.x, y: a.y } : { x: a.x, y: b.y }, b];
  }

  pointConnected(g) {
    for (const c of this.circuit.components) for (const t of terminalPoints(c)) if (t.x === g.x && t.y === g.y) return true;
    return this.circuit.wires.some((w) => (w.x1 === w.x2 && w.x1 === g.x && g.y >= Math.min(w.y1, w.y2) && g.y <= Math.max(w.y1, w.y2))
      || (w.y1 === w.y2 && w.y1 === g.y && g.x >= Math.min(w.x1, w.x2) && g.x <= Math.max(w.x1, w.x2)));
  }

  commitLeg(g) {
    const a = this.wiring.start;
    if (a.x === g.x && a.y === g.y) return;
    const endsOnConnection = this.pointConnected(g);
    const r = this.route(a, g);
    for (let i = 1; i < r.length; i++) {
      this.circuit.wires.push({ id: this.newId('w'), x1: r[i - 1].x, y1: r[i - 1].y, x2: r[i].x, y2: r[i].y });
    }
    this.wiring.start = g;
    if (endsOnConnection || this.wiring.fromDrag) this.wiring = null;
    this.commit('wire');
  }

  /* ---------- hit testing ---------- */
  hitComponent(c, w) {
    const [lx, ly] = unrotateVec(w.x - c.x * G, w.y - c.y * G, c.rot);
    const [x0, y0, x1, y1] = COMPONENT_SPECS[c.type].bounds;
    return lx >= x0 - 4 && lx <= x1 + 4 && ly >= y0 - 4 && ly <= y1 + 4;
  }

  hitTest(w) {
    const cc = this.circuit;
    for (const p of cc.probes) if (Math.hypot(w.x - p.x * G, w.y - p.y * G) <= 9) return p.id;
    for (let i = cc.components.length - 1; i >= 0; i--) if (this.hitComponent(cc.components[i], w)) return cc.components[i].id;
    const tol = 6 / this.view.s;
    for (let i = cc.wires.length - 1; i >= 0; i--) {
      const k = cc.wires[i];
      const x0 = Math.min(k.x1, k.x2) * G;
      const x1 = Math.max(k.x1, k.x2) * G;
      const y0 = Math.min(k.y1, k.y2) * G;
      const y1 = Math.max(k.y1, k.y2) * G;
      if (w.x >= x0 - tol && w.x <= x1 + tol && w.y >= y0 - tol && w.y <= y1 + tol) return k.id;
    }
    return null;
  }

  terminalAt(w) {
    for (const c of this.circuit.components) {
      for (const t of terminalPoints(c)) if (Math.hypot(w.x - t.x * G, w.y - t.y * G) <= 7) return { x: t.x, y: t.y };
    }
    return null;
  }

  /* ---------- pointer input ---------- */
  onDown(e) {
    this.canvas.focus();
    const { sx, sy } = this.eventPos(e);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && this.space)) {
      this.pan = { sx, sy, vx: this.view.x, vy: this.view.y };
      this.updateCursor();
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    const w = this.toWorld(sx, sy);
    const g = this.snap(w);
    if (this.tool === 'place') { this.placeAt(g); return; }
    if (this.tool === 'wire') {
      if (!this.wiring) this.wiring = { start: g, fromDrag: false }; else this.commitLeg(g);
      this.requestRender();
      return;
    }
    if (this.tool === 'probe') {
      if (this.pointConnected(g)) this.toggleProbe(g);
      else if (this.hooks.onStatus) this.hooks.onStatus('Click on a wire or a component pin to place a probe.');
      return;
    }
    const pin = this.terminalAt(w);
    if (pin && !e.shiftKey) { this.wiring = { start: pin, fromDrag: true }; this.requestRender(); return; }
    const hit = this.hitTest(w);
    if (hit) {
      if (e.shiftKey && this.sel.has(hit)) {
        const s = new Set(this.sel);
        s.delete(hit);
        this.setSelection([...s]);
        return;
      }
      if (!this.sel.has(hit)) this.setSelection(e.shiftKey ? [...this.sel, hit] : [hit]);
      this.drag = { start: g, moved: false, orig: this.snapshotOf(this.sel) };
    } else {
      if (!e.shiftKey) this.setSelection([]);
      this.box = { x0: w.x, y0: w.y, x1: w.x, y1: w.y, base: e.shiftKey ? new Set(this.sel) : new Set() };
    }
  }

  onMove(e) {
    const { sx, sy } = this.eventPos(e);
    const r = this.canvas.getBoundingClientRect();
    this.mouse.inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    const w = this.toWorld(sx, sy);
    const g = this.snap(w);
    Object.assign(this.mouse, { sx, sy, gx: g.x, gy: g.y });
    if (this.pan) {
      this.view.x = this.pan.vx + (sx - this.pan.sx);
      this.view.y = this.pan.vy + (sy - this.pan.sy);
    } else if (this.drag) {
      const dx = g.x - this.drag.start.x;
      const dy = g.y - this.drag.start.y;
      if (dx || dy) this.drag.moved = true;
      this.moveItems(this.drag.orig, dx, dy);
    } else if (this.box) {
      this.box.x1 = w.x;
      this.box.y1 = w.y;
      this.sel = this.itemsInBox(this.box);
    } else if (this.mouse.inside && this.tool === 'select') {
      this.canvas.style.cursor = this.terminalAt(w) ? 'crosshair' : this.hitTest(w) ? 'move' : 'default';
    }
    if (this.hooks.onStatus && this.mouse.inside) this.hooks.onStatus(null, g);
    this.requestRender();
  }

  itemsInBox(b) {
    const x0 = Math.min(b.x0, b.x1);
    const x1 = Math.max(b.x0, b.x1);
    const y0 = Math.min(b.y0, b.y1);
    const y1 = Math.max(b.y0, b.y1);
    const ids = new Set(b.base);
    for (const c of this.circuit.components) {
      const bb = componentBounds(c);
      const cx = (bb.x0 + bb.x1) / 2;
      const cy = (bb.y0 + bb.y1) / 2;
      if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) ids.add(c.id);
    }
    for (const k of this.circuit.wires) {
      if (Math.min(k.x1, k.x2) * G >= x0 && Math.max(k.x1, k.x2) * G <= x1
        && Math.min(k.y1, k.y2) * G >= y0 && Math.max(k.y1, k.y2) * G <= y1) ids.add(k.id);
    }
    for (const p of this.circuit.probes) if (p.x * G >= x0 && p.x * G <= x1 && p.y * G >= y0 && p.y * G <= y1) ids.add(p.id);
    return ids;
  }

  onUp() {
    const wasBox = !!this.box;
    if (this.pan) { this.pan = null; this.updateCursor(); }
    if (this.drag) {
      const { moved } = this.drag;
      this.drag = null;
      if (moved) this.commit('move');
    }
    this.box = null;
    if (wasBox && this.hooks.onSelect) this.hooks.onSelect([...this.sel]);
    if (this.wiring && this.wiring.fromDrag) {
      const g = { x: this.mouse.gx, y: this.mouse.gy };
      if (g.x !== this.wiring.start.x || g.y !== this.wiring.start.y) this.commitLeg(g);
      else this.wiring.fromDrag = false;
    }
    this.requestRender();
  }

  onWheel(e) {
    e.preventDefault();
    const { sx, sy } = this.eventPos(e);
    this.zoomAt(sx, sy, Math.exp(-e.deltaY * 0.0015));
  }

  zoomAt(sx, sy, factor) {
    const v = this.view;
    const s = Math.min(3, Math.max(0.25, v.s * factor));
    const k = s / v.s;
    v.x = sx - (sx - v.x) * k;
    v.y = sy - (sy - v.y) * k;
    v.s = s;
    this.requestRender();
    if (this.hooks.onView) this.hooks.onView(s);
  }

  zoomBy(factor) { this.zoomAt(this.w / 2, this.h / 2, factor); }

  onDoubleClick(e) {
    const { sx, sy } = this.eventPos(e);
    if (this.wiring) { this.wiring = null; this.requestRender(); return; }
    if (this.tool !== 'select') return;
    const hit = this.hitTest(this.toWorld(sx, sy));
    if (!hit || hit[0] !== 'c') return;
    const c = this.item(hit);
    if (c.type === 'switch') this.toggleSwitch(c.id);
    else if (this.hooks.onEdit) this.hooks.onEdit(c.id);
  }

  /* ---------- keyboard ---------- */
  /**
   * Editor shortcuts apply only when the schematic is the context: not while typing, not inside
   * the results dock or inspector, not while a dialog is open. Space and Enter on a focused
   * button keep their normal meaning, and copy/select-all defer to any selected page text.
   */
  shortcutsApply(e) {
    const t = e.target;
    if (document.querySelector('dialog[open]')) return false;
    if (t && (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName))) return false;
    if (t && t.closest && t.closest('#dock, #inspector')) return false;
    if (t && /^(BUTTON|A|SUMMARY)$/.test(t.tagName) && (e.key === ' ' || e.key === 'Enter')) return false;
    const sel = window.getSelection && window.getSelection();
    if ((e.ctrlKey || e.metaKey) && /^[ca]$/i.test(e.key) && sel && !sel.isCollapsed) return false;
    return true;
  }

  onKey(e) {
    if (!this.shortcutsApply(e)) return;
    const k = e.key;
    if (e.code === 'Space') { this.space = true; this.updateCursor(); e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey) {
      const handled = {
        z: () => (e.shiftKey ? this.redo() : this.undo()),
        y: () => this.redo(),
        c: () => this.copy(),
        x: () => { this.copy(); this.deleteSelected(); },
        v: () => this.paste(),
        d: () => { this.copy(); this.paste(); },
        a: () => this.selectAll(),
      }[k.toLowerCase()];
      if (handled) { handled(); e.preventDefault(); }
      return;
    }
    const actions = {
      Escape: () => { if (this.wiring) this.wiring = null; else { this.setTool('select'); this.setSelection([]); } this.requestRender(); },
      Delete: () => this.deleteSelected(),
      Backspace: () => this.deleteSelected(),
      r: () => { if (this.tool === 'place') { this.placeRot = (this.placeRot + 1) & 3; this.requestRender(); } else this.rotateSelected(); },
      w: () => this.setTool('wire'),
      v: () => this.setTool('select'),
      p: () => this.setTool('probe'),
      f: () => this.fit(),
      '+': () => this.zoomBy(1.2),
      '=': () => this.zoomBy(1.2),
      '-': () => this.zoomBy(1 / 1.2),
      ArrowLeft: () => this.nudge(-1, 0),
      ArrowRight: () => this.nudge(1, 0),
      ArrowUp: () => this.nudge(0, -1),
      ArrowDown: () => this.nudge(0, 1),
    };
    const fn = actions[k] || actions[k.toLowerCase()];
    if (fn) { fn(); if (k.startsWith('Arrow') || k === 'Backspace' || k === 'Delete') e.preventDefault(); }
  }

  /* ---------- view ---------- */
  worldBounds() {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    const extend = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    for (const c of this.circuit.components) { const b = componentBounds(c); extend(b.x0, b.y0); extend(b.x1, b.y1); }
    for (const w of this.circuit.wires) { extend(w.x1 * G, w.y1 * G); extend(w.x2 * G, w.y2 * G); }
    for (const p of this.circuit.probes) extend(p.x * G, p.y * G);
    return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
  }

  fit() {
    const b = this.worldBounds();
    if (!b) { this.view = { x: 80, y: 80, s: 1 }; this.requestRender(); return; }
    const pad = 70;
    const bw = b.x1 - b.x0 + pad * 2;
    const bh = b.y1 - b.y0 + pad * 2;
    const s = Math.min(1.2, Math.max(0.25, Math.min(this.w / bw, this.h / bh)));
    this.view = {
      s,
      x: (this.w - (b.x1 - b.x0) * s) / 2 - b.x0 * s,
      y: (this.h - (b.y1 - b.y0) * s) / 2 - b.y0 * s,
    };
    this.requestRender();
    if (this.hooks.onView) this.hooks.onView(s);
  }

  /** Simulation results to draw on the schematic: { nets: [{x,y,text}], comps: {id: {text,i,v}} } or null. */
  setOverlay(overlay) { this.overlay = overlay; this.requestRender(); }

  /** Light-theme PNG of the whole circuit, or null when empty. */
  exportPng() {
    const b = this.worldBounds();
    if (!b) return null;
    const pad = 60;
    const scale = 2;
    const w = Math.ceil(b.x1 - b.x0 + pad * 2);
    const h = Math.ceil(b.y1 - b.y0 + pad * 2);
    const cv = document.createElement('canvas');
    cv.width = w * scale;
    cv.height = h * scale;
    const ctx = cv.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawScene(this, ctx, w, h, { s: 1, x: pad - b.x0, y: pad - b.y0 }, THEMES.light, { interactive: false });
    return cv.toDataURL('image/png');
  }
}
