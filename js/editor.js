/* Schematic editor: canvas rendering and interaction. */
(function () {
  'use strict';
  const EE = (globalThis.EE = globalThis.EE || {});
  const { GRID: G, DEFS, terminalPoints, wirePoints, rotateVec, unrotateVec, valueLabel } = EE;

  const THEMES = {
    dark: { bg: '#0d1117', grid: '#232a33', wire: '#3fb9a0', comp: '#e6edf3', text: '#c9d1d9', sub: '#8b949e', sel: '#ffb020', pin: '#f0883e', junction: '#3fb9a0', netBg: '#1f6feb', netText: '#fff', cur: '#f0883e', probe: '#d2a8ff' },
    light: { bg: '#ffffff', grid: '#e5e7eb', wire: '#0a7a5c', comp: '#111827', text: '#111827', sub: '#4b5563', sel: '#d97706', pin: '#d97706', junction: '#0a7a5c', netBg: '#1d4ed8', netText: '#fff', cur: '#b45309', probe: '#7c3aed' },
  };

  class Editor {
    constructor(canvas, hooks = {}) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.hooks = hooks;
      this.circuit = { components: [], wires: [], probes: [] };
      this.view = { x: 80, y: 80, s: 1 };
      this.tool = 'select'; this.placeType = null; this.placeRot = 0;
      this.sel = new Set();
      this.mouse = { sx: 0, sy: 0, gx: 0, gy: 0, inside: false };
      this.wiring = null; this.drag = null; this.box = null; this.pan = null; this.space = false;
      this.overlay = null; this.showOverlay = true; this.theme = THEMES.dark; this.showGrid = true;
      this.idCounter = 1; this.history = []; this.hIndex = -1; this.clipboard = null; this._raf = 0;
      this.w = 100; this.h = 100; this.dpr = 1;
      this.bind();
      this.resize();
      this.pushHistory();
    }

    /* ---------- setup ---------- */
    bind() {
      const cv = this.canvas;
      cv.addEventListener('mousedown', (e) => this.onDown(e));
      window.addEventListener('mousemove', (e) => this.onMove(e));
      window.addEventListener('mouseup', (e) => this.onUp(e));
      cv.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      cv.addEventListener('dblclick', (e) => this.onDbl(e));
      cv.addEventListener('mouseleave', () => { this.mouse.inside = false; this.requestRender(); });
      window.addEventListener('keydown', (e) => this.onKey(e));
      window.addEventListener('keyup', (e) => { if (e.code === 'Space') { this.space = false; this.updateCursor(); } });
      if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe(cv.parentElement);
    }
    resize() {
      const p = this.canvas.parentElement;
      this.dpr = window.devicePixelRatio || 1;
      this.w = Math.max(50, p.clientWidth); this.h = Math.max(50, p.clientHeight);
      this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
      this.canvas.style.width = this.w + 'px'; this.canvas.style.height = this.h + 'px';
      this.requestRender();
    }
    requestRender() { if (!this._raf) this._raf = requestAnimationFrame(() => this.render()); }
    newId(prefix) { return prefix + this.idCounter++; }

    /* ---------- coordinates ---------- */
    evPos(e) { const r = this.canvas.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; }
    toWorld(sx, sy) { return { x: (sx - this.view.x) / this.view.s, y: (sy - this.view.y) / this.view.s }; }
    snap(w) { return { x: Math.round(w.x / G), y: Math.round(w.y / G) }; }

    /* ---------- model access ---------- */
    item(id) {
      const c = this.circuit;
      return c.components.find(x => x.id === id) || c.wires.find(x => x.id === id) || c.probes.find(x => x.id === id) || null;
    }
    nextName(type) {
      const pre = DEFS[type].prefix;
      const used = new Set(this.circuit.components.map(c => c.name));
      let n = 1; while (used.has(pre + n)) n++;
      return pre + n;
    }
    selectedComps() { return this.circuit.components.filter(c => this.sel.has(c.id)); }

    /* ---------- tools ---------- */
    setTool(tool, type = null) {
      this.tool = tool; this.placeType = tool === 'place' ? type : null;
      this.wiring = null;
      if (tool !== 'select') this.setSelection([]);
      this.updateCursor(); this.requestRender();
      if (this.hooks.onTool) this.hooks.onTool(tool, type);
    }
    updateCursor() {
      const cv = this.canvas;
      cv.style.cursor = this.pan || this.space ? 'grabbing' : this.tool === 'select' ? 'default' : 'crosshair';
    }
    setSelection(ids) {
      this.sel = new Set(ids);
      if (this.hooks.onSelect) this.hooks.onSelect([...this.sel]);
      this.requestRender();
    }

    /* ---------- history ---------- */
    serialize() {
      const c = this.circuit;
      return JSON.parse(JSON.stringify({ version: 1, components: c.components, wires: c.wires, probes: c.probes }));
    }
    pushHistory() {
      const s = JSON.stringify(this.serialize());
      if (this.history[this.hIndex] === s) return false;
      this.history.length = this.hIndex + 1;
      this.history.push(s); this.hIndex++;
      if (this.history.length > 200) { this.history.shift(); this.hIndex--; }
      return true;
    }
    commit(label) { if (this.pushHistory() && this.hooks.onChange) this.hooks.onChange(label); this.requestRender(); }
    restore(json) {
      const d = JSON.parse(json);
      this.circuit = { components: d.components || [], wires: d.wires || [], probes: d.probes || [] };
      let max = 0;
      for (const it of [...this.circuit.components, ...this.circuit.wires, ...this.circuit.probes]) max = Math.max(max, parseInt(String(it.id).slice(1), 10) || 0);
      this.idCounter = max + 1;
      this.wiring = null; this.drag = null; this.box = null;
      this.setSelection([]);
      if (this.hooks.onChange) this.hooks.onChange('history');
    }
    undo() { if (this.hIndex > 0) { this.hIndex--; this.restore(this.history[this.hIndex]); } }
    redo() { if (this.hIndex < this.history.length - 1) { this.hIndex++; this.restore(this.history[this.hIndex]); } }
    canUndo() { return this.hIndex > 0; }
    canRedo() { return this.hIndex < this.history.length - 1; }

    loadData(data, fit = true) {
      const comps = (data.components || []).map(c => Object.assign({}, c, { props: Object.assign(EE.createComponent(c.type, 0, 0).props, c.props || {}) }))
        .filter(c => DEFS[c.type]);
      this.idCounter = 1;
      this.circuit = {
        components: comps.map(c => Object.assign(c, { id: this.newId('c'), name: c.name || '' })),
        wires: (data.wires || []).map(w => ({ id: this.newId('w'), x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 })),
        probes: (data.probes || []).map(p => ({ id: this.newId('p'), x: p.x, y: p.y, label: p.label })),
      };
      for (const c of this.circuit.components) if (!c.name) c.name = this.nextName(c.type);
      this.history = []; this.hIndex = -1; this.pushHistory();
      this.wiring = null; this.drag = null; this.box = null;
      this.setSelection([]); this.overlay = null;
      if (fit) this.fit();
      if (this.hooks.onChange) this.hooks.onChange('load');
      this.requestRender();
    }

    /* ---------- editing operations ---------- */
    placeAt(g) {
      const c = EE.createComponent(this.placeType, g.x, g.y, this.placeRot);
      c.id = this.newId('c'); c.name = this.nextName(this.placeType);
      this.circuit.components.push(c);
      this.commit('place');
    }
    deleteSelected() {
      if (!this.sel.size) return;
      const c = this.circuit, s = this.sel;
      c.components = c.components.filter(x => !s.has(x.id));
      c.wires = c.wires.filter(x => !s.has(x.id));
      c.probes = c.probes.filter(x => !s.has(x.id));
      this.setSelection([]); this.commit('delete');
    }
    rotateSelected() {
      const comps = this.selectedComps();
      const wires = this.circuit.wires.filter(w => this.sel.has(w.id));
      const probes = this.circuit.probes.filter(p => this.sel.has(p.id));
      if (!comps.length && !wires.length && !probes.length) return;
      const pts = [];
      comps.forEach(c => pts.push([c.x, c.y]));
      wires.forEach(w => pts.push([w.x1, w.y1], [w.x2, w.y2]));
      probes.forEach(p => pts.push([p.x, p.y]));
      const cx = Math.round(pts.reduce((a, p) => a + p[0], 0) / pts.length), cy = Math.round(pts.reduce((a, p) => a + p[1], 0) / pts.length);
      const rot = (x, y) => [cx - (y - cy), cy + (x - cx)];
      comps.forEach(c => { [c.x, c.y] = rot(c.x, c.y); c.rot = (c.rot + 1) & 3; });
      wires.forEach(w => { [w.x1, w.y1] = rot(w.x1, w.y1); [w.x2, w.y2] = rot(w.x2, w.y2); });
      probes.forEach(p => { [p.x, p.y] = rot(p.x, p.y); });
      this.commit('rotate');
    }
    nudge(dx, dy) {
      if (!this.sel.size) return;
      this.moveItems(new Map([...this.sel].map(id => [id, this.snapshotItem(this.item(id))])), dx, dy);
      this.commit('move');
    }
    snapshotItem(it) { return JSON.parse(JSON.stringify(it)); }
    moveItems(orig, dx, dy) {
      for (const [id, o] of orig) {
        const it = this.item(id); if (!it) continue;
        if (id[0] === 'w') { it.x1 = o.x1 + dx; it.y1 = o.y1 + dy; it.x2 = o.x2 + dx; it.y2 = o.y2 + dy; }
        else { it.x = o.x + dx; it.y = o.y + dy; }
      }
    }
    updateProp(id, key, value) { const c = this.item(id); if (c) { c.props[key] = value; this.commit('prop'); } }
    rename(id, name) { const c = this.item(id); if (c) { c.name = name; this.commit('rename'); } }
    toggleSwitch(id) { const c = this.item(id); if (c && c.type === 'switch') { c.props.closed = !c.props.closed; this.commit('switch'); } }
    copy() {
      const comps = this.selectedComps(), wires = this.circuit.wires.filter(w => this.sel.has(w.id));
      if (!comps.length && !wires.length) return;
      this.clipboard = JSON.parse(JSON.stringify({ comps, wires }));
    }
    paste() {
      if (!this.clipboard) return;
      const ids = [];
      for (const c0 of this.clipboard.comps) {
        const c = JSON.parse(JSON.stringify(c0)); c.id = this.newId('c'); c.x += 2; c.y += 2; c.name = this.nextName(c.type);
        this.circuit.components.push(c); ids.push(c.id);
      }
      for (const w0 of this.clipboard.wires) {
        const w = { id: this.newId('w'), x1: w0.x1 + 2, y1: w0.y1 + 2, x2: w0.x2 + 2, y2: w0.y2 + 2 };
        this.circuit.wires.push(w); ids.push(w.id);
      }
      this.clipboard = JSON.parse(JSON.stringify({ comps: this.clipboard.comps.map(c => Object.assign(c, { x: c.x + 2, y: c.y + 2 })), wires: this.clipboard.wires.map(w => Object.assign(w, { x1: w.x1 + 2, y1: w.y1 + 2, x2: w.x2 + 2, y2: w.y2 + 2 })) }));
      this.setSelection(ids); this.commit('paste');
    }
    selectAll() { const c = this.circuit; this.setSelection([...c.components, ...c.wires, ...c.probes].map(i => i.id)); }

    toggleProbe(g) {
      const ex = this.circuit.probes.find(p => p.x === g.x && p.y === g.y);
      if (ex) this.circuit.probes = this.circuit.probes.filter(p => p !== ex);
      else {
        let n = 1; const used = new Set(this.circuit.probes.map(p => p.label));
        while (used.has('P' + n)) n++;
        this.circuit.probes.push({ id: this.newId('p'), x: g.x, y: g.y, label: 'P' + n });
      }
      this.commit('probe');
    }

    /* ---------- wiring ---------- */
    route(a, b) {
      if (a.x === b.x || a.y === b.y) return [a, b];
      const hFirst = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      return [a, hFirst ? { x: b.x, y: a.y } : { x: a.x, y: b.y }, b];
    }
    pointConnected(g) {
      for (const c of this.circuit.components) for (const t of terminalPoints(c)) if (t.x === g.x && t.y === g.y) return true;
      for (const w of this.circuit.wires) {
        if (w.x1 === w.x2 && w.x1 === g.x && g.y >= Math.min(w.y1, w.y2) && g.y <= Math.max(w.y1, w.y2)) return true;
        if (w.y1 === w.y2 && w.y1 === g.y && g.x >= Math.min(w.x1, w.x2) && g.x <= Math.max(w.x1, w.x2)) return true;
      }
      return false;
    }
    commitLeg(g) {
      const a = this.wiring.start;
      if (a.x === g.x && a.y === g.y) return;
      const ends = this.pointConnected(g);
      const r = this.route(a, g);
      for (let i = 1; i < r.length; i++) {
        this.circuit.wires.push({ id: this.newId('w'), x1: r[i - 1].x, y1: r[i - 1].y, x2: r[i].x, y2: r[i].y });
      }
      this.wiring.start = g;
      if (ends || this.wiring.fromDrag) this.wiring = null;
      this.commit('wire');
    }

    /* ---------- hit testing ---------- */
    compBBox(c) {
      const [x0, y0, x1, y1] = DEFS[c.type].bounds;
      const xs = [], ys = [];
      for (const [px, py] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { const [rx, ry] = rotateVec(px, py, c.rot); xs.push(c.x * G + rx); ys.push(c.y * G + ry); }
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    }
    hitComp(c, w) {
      const [lx, ly] = unrotateVec(w.x - c.x * G, w.y - c.y * G, c.rot);
      const [x0, y0, x1, y1] = DEFS[c.type].bounds;
      return lx >= x0 - 4 && lx <= x1 + 4 && ly >= y0 - 4 && ly <= y1 + 4;
    }
    hitTest(w) {
      const cc = this.circuit;
      for (const p of cc.probes) if (Math.hypot(w.x - p.x * G, w.y - p.y * G) <= 9) return p.id;
      for (let i = cc.components.length - 1; i >= 0; i--) if (this.hitComp(cc.components[i], w)) return cc.components[i].id;
      const tol = 6 / this.view.s;
      for (let i = cc.wires.length - 1; i >= 0; i--) {
        const k = cc.wires[i];
        const x0 = Math.min(k.x1, k.x2) * G, x1 = Math.max(k.x1, k.x2) * G, y0 = Math.min(k.y1, k.y2) * G, y1 = Math.max(k.y1, k.y2) * G;
        if (w.x >= x0 - tol && w.x <= x1 + tol && w.y >= y0 - tol && w.y <= y1 + tol) return k.id;
      }
      return null;
    }
    terminalAt(w) {
      for (const c of this.circuit.components) for (const t of terminalPoints(c)) {
        if (Math.hypot(w.x - t.x * G, w.y - t.y * G) <= 7) return { x: t.x, y: t.y };
      }
      return null;
    }

    /* ---------- mouse ---------- */
    onDown(e) {
      this.canvas.focus && this.canvas.focus();
      const { sx, sy } = this.evPos(e);
      if (e.button === 1 || e.button === 2 || (e.button === 0 && this.space)) {
        this.pan = { sx, sy, vx: this.view.x, vy: this.view.y }; this.updateCursor(); e.preventDefault(); return;
      }
      if (e.button !== 0) return;
      const w = this.toWorld(sx, sy), g = this.snap(w);
      if (this.tool === 'place') { this.placeAt(g); return; }
      if (this.tool === 'wire') {
        if (!this.wiring) this.wiring = { start: g, fromDrag: false }; else this.commitLeg(g);
        this.requestRender(); return;
      }
      if (this.tool === 'probe') {
        if (this.pointConnected(g)) this.toggleProbe(g); else if (this.hooks.onStatus) this.hooks.onStatus('Click on a wire or a component pin to place a probe.');
        return;
      }
      // select tool
      const term = this.terminalAt(w);
      if (term && !e.shiftKey) { this.wiring = { start: term, fromDrag: true }; this.requestRender(); return; }
      const hit = this.hitTest(w);
      if (hit) {
        if (e.shiftKey && this.sel.has(hit)) { const s = new Set(this.sel); s.delete(hit); this.setSelection([...s]); return; }
        if (!this.sel.has(hit)) this.setSelection(e.shiftKey ? [...this.sel, hit] : [hit]);
        this.drag = { start: g, moved: false, orig: new Map([...this.sel].map(id => [id, this.snapshotItem(this.item(id))])) };
      } else {
        if (!e.shiftKey) this.setSelection([]);
        this.box = { x0: w.x, y0: w.y, x1: w.x, y1: w.y, base: e.shiftKey ? new Set(this.sel) : new Set() };
      }
    }
    onMove(e) {
      const { sx, sy } = this.evPos(e);
      const r = this.canvas.getBoundingClientRect();
      this.mouse.inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      const w = this.toWorld(sx, sy), g = this.snap(w);
      this.mouse.sx = sx; this.mouse.sy = sy; this.mouse.gx = g.x; this.mouse.gy = g.y;
      if (this.pan) {
        this.view.x = this.pan.vx + (sx - this.pan.sx); this.view.y = this.pan.vy + (sy - this.pan.sy);
      } else if (this.drag) {
        const dx = g.x - this.drag.start.x, dy = g.y - this.drag.start.y;
        if (dx || dy) this.drag.moved = true;
        this.moveItems(this.drag.orig, dx, dy);
      } else if (this.box) {
        this.box.x1 = w.x; this.box.y1 = w.y;
        const x0 = Math.min(this.box.x0, this.box.x1), x1 = Math.max(this.box.x0, this.box.x1), y0 = Math.min(this.box.y0, this.box.y1), y1 = Math.max(this.box.y0, this.box.y1);
        const ids = new Set(this.box.base);
        for (const c of this.circuit.components) { const b = this.compBBox(c); if ((b.x0 + b.x1) / 2 >= x0 && (b.x0 + b.x1) / 2 <= x1 && (b.y0 + b.y1) / 2 >= y0 && (b.y0 + b.y1) / 2 <= y1) ids.add(c.id); }
        for (const k of this.circuit.wires) if (Math.min(k.x1, k.x2) * G >= x0 && Math.max(k.x1, k.x2) * G <= x1 && Math.min(k.y1, k.y2) * G >= y0 && Math.max(k.y1, k.y2) * G <= y1) ids.add(k.id);
        for (const p of this.circuit.probes) if (p.x * G >= x0 && p.x * G <= x1 && p.y * G >= y0 && p.y * G <= y1) ids.add(p.id);
        this.sel = ids;
      } else if (this.mouse.inside && this.tool === 'select') {
        this.canvas.style.cursor = this.terminalAt(w) ? 'crosshair' : this.hitTest(w) ? 'move' : 'default';
      }
      if (this.hooks.onStatus && this.mouse.inside) this.hooks.onStatus(null, g);
      this.requestRender();
    }
    onUp(e) {
      const wasBox = !!this.box;
      if (this.pan) { this.pan = null; this.updateCursor(); }
      if (this.drag) { const moved = this.drag.moved; this.drag = null; if (moved) this.commit('move'); }
      if (this.box) { this.box = null; }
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
      const { sx, sy } = this.evPos(e);
      this.zoomAt(sx, sy, Math.exp(-e.deltaY * 0.0015));
    }
    zoomAt(sx, sy, f) {
      const v = this.view, ns = Math.min(3, Math.max(0.25, v.s * f)), k = ns / v.s;
      v.x = sx - (sx - v.x) * k; v.y = sy - (sy - v.y) * k; v.s = ns;
      this.requestRender(); if (this.hooks.onView) this.hooks.onView(ns);
    }
    zoomBy(f) { this.zoomAt(this.w / 2, this.h / 2, f); }
    onDbl(e) {
      const { sx, sy } = this.evPos(e), w = this.toWorld(sx, sy);
      if (this.wiring) { this.wiring = null; this.requestRender(); return; }
      if (this.tool !== 'select') return;
      const hit = this.hitTest(w);
      if (!hit || hit[0] !== 'c') return;
      const c = this.item(hit);
      if (c.type === 'switch') this.toggleSwitch(c.id); else if (this.hooks.onEdit) this.hooks.onEdit(c.id);
    }

    /* ---------- keyboard ---------- */
    onKey(e) {
      const t = e.target;
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      const k = e.key, ctrl = e.ctrlKey || e.metaKey;
      if (e.code === 'Space') { this.space = true; this.updateCursor(); e.preventDefault(); return; }
      if (ctrl) {
        const l = k.toLowerCase();
        if (l === 'z') { e.shiftKey ? this.redo() : this.undo(); e.preventDefault(); }
        else if (l === 'y') { this.redo(); e.preventDefault(); }
        else if (l === 'c') { this.copy(); e.preventDefault(); }
        else if (l === 'x') { this.copy(); this.deleteSelected(); e.preventDefault(); }
        else if (l === 'v') { this.paste(); e.preventDefault(); }
        else if (l === 'd') { this.copy(); this.paste(); e.preventDefault(); }
        else if (l === 'a') { this.selectAll(); e.preventDefault(); }
        return;
      }
      if (k === 'Escape') {
        if (this.wiring) this.wiring = null; else { this.setTool('select'); this.setSelection([]); }
        this.requestRender();
      } else if (k === 'Delete' || k === 'Backspace') { this.deleteSelected(); e.preventDefault(); }
      else if (k === 'r' || k === 'R') {
        if (this.tool === 'place') this.placeRot = (this.placeRot + 1) & 3; else this.rotateSelected();
        this.requestRender();
      } else if (k === 'w' || k === 'W') this.setTool('wire');
      else if (k === 'v' || k === 'V') this.setTool('select');
      else if (k === 'p' || k === 'P') this.setTool('probe');
      else if (k === 'f' || k === 'F') this.fit();
      else if (k === '+' || k === '=') this.zoomBy(1.2);
      else if (k === '-') this.zoomBy(1 / 1.2);
      else if (k === 'ArrowLeft') { this.nudge(-1, 0); e.preventDefault(); }
      else if (k === 'ArrowRight') { this.nudge(1, 0); e.preventDefault(); }
      else if (k === 'ArrowUp') { this.nudge(0, -1); e.preventDefault(); }
      else if (k === 'ArrowDown') { this.nudge(0, 1); e.preventDefault(); }
    }

    /* ---------- view ---------- */
    worldBounds() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const ext = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
      for (const c of this.circuit.components) { const b = this.compBBox(c); ext(b.x0, b.y0); ext(b.x1, b.y1); }
      for (const w of this.circuit.wires) { ext(w.x1 * G, w.y1 * G); ext(w.x2 * G, w.y2 * G); }
      for (const p of this.circuit.probes) ext(p.x * G, p.y * G);
      return isFinite(x0) ? { x0, y0, x1, y1 } : null;
    }
    fit() {
      const b = this.worldBounds();
      if (!b) { this.view = { x: 80, y: 80, s: 1 }; this.requestRender(); return; }
      const pad = 70, bw = b.x1 - b.x0 + pad * 2, bh = b.y1 - b.y0 + pad * 2;
      const s = Math.min(1.2, Math.max(0.25, Math.min(this.w / bw, this.h / bh)));
      this.view = { s, x: (this.w - (b.x1 - b.x0) * s) / 2 - b.x0 * s, y: (this.h - (b.y1 - b.y0) * s) / 2 - b.y0 * s };
      this.requestRender(); if (this.hooks.onView) this.hooks.onView(s);
    }
    setOverlay(o) { this.overlay = o; this.requestRender(); }

    exportPNG() {
      const b = this.worldBounds(); if (!b) return null;
      const pad = 60, k = 2, w = Math.ceil((b.x1 - b.x0 + pad * 2)), h = Math.ceil((b.y1 - b.y0 + pad * 2));
      const cv = document.createElement('canvas'); cv.width = w * k; cv.height = h * k;
      const ctx = cv.getContext('2d'); ctx.setTransform(k, 0, 0, k, 0, 0);
      this.drawScene(ctx, w, h, { s: 1, x: pad - b.x0, y: pad - b.y0 }, THEMES.light, { interactive: false });
      return cv.toDataURL('image/png');
    }

    /* ---------- rendering ---------- */
    render() {
      this._raf = 0;
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.drawScene(ctx, this.w, this.h, this.view, this.theme, { interactive: true });
    }

    degreeMap() {
      const deg = new Map(), key = (x, y) => x + ',' + y;
      const bump = (x, y, n) => deg.set(key(x, y), (deg.get(key(x, y)) || 0) + n);
      for (const w of this.circuit.wires) {
        const pts = wirePoints(w);
        pts.forEach(([x, y], i) => bump(x, y, i === 0 || i === pts.length - 1 ? 1 : 2));
      }
      const tdeg = new Map();
      for (const c of this.circuit.components) for (const t of terminalPoints(c)) { bump(t.x, t.y, 1); tdeg.set(key(t.x, t.y), true); }
      return { deg, key };
    }

    drawScene(ctx, W, H, view, th, opt) {
      const inter = opt.interactive;
      ctx.fillStyle = th.bg; ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(view.x, view.y); ctx.scale(view.s, view.s);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';

      if (inter && this.showGrid) {
        const step = view.s < 0.5 ? G * 5 : G;
        const gx0 = Math.floor(-view.x / view.s / step) * step, gx1 = (W - view.x) / view.s;
        const gy0 = Math.floor(-view.y / view.s / step) * step, gy1 = (H - view.y) / view.s;
        ctx.fillStyle = th.grid;
        const sz = 1.6 / Math.max(view.s, 0.6);
        for (let x = gx0; x <= gx1; x += step) for (let y = gy0; y <= gy1; y += step) ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      }

      const sel = inter ? this.sel : new Set();
      // wires
      ctx.lineWidth = 2;
      for (const w of this.circuit.wires) {
        ctx.strokeStyle = sel.has(w.id) ? th.sel : th.wire;
        ctx.beginPath(); ctx.moveTo(w.x1 * G, w.y1 * G); ctx.lineTo(w.x2 * G, w.y2 * G); ctx.stroke();
      }
      // junction dots and dangling pins
      const { deg, key } = this.degreeMap();
      ctx.fillStyle = th.junction;
      for (const [k, n] of deg) {
        if (n >= 3) { const [x, y] = k.split(',').map(Number); ctx.beginPath(); ctx.arc(x * G, y * G, 3.6, 0, Math.PI * 2); ctx.fill(); }
      }
      // components
      for (const c of this.circuit.components) {
        const d = DEFS[c.type], info = this.overlay && this.showOverlay && inter ? this.overlay.comps[c.id] : null;
        ctx.save();
        ctx.translate(c.x * G, c.y * G); ctx.rotate((c.rot * Math.PI) / 2);
        ctx.strokeStyle = sel.has(c.id) ? th.sel : th.comp; ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 2;
        d.draw(ctx, c, { info, th });
        ctx.restore();
        for (const t of terminalPoints(c)) {
          if (deg.get(key(t.x, t.y)) === 1) {
            ctx.strokeStyle = th.pin; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(t.x * G, t.y * G, 4, 0, Math.PI * 2); ctx.stroke();
          }
        }
        if (!d.noLabel) this.drawLabels(ctx, c, th, info);
      }
      // probes
      this.circuit.probes.forEach((p, i) => {
        const px = p.x * G, py = p.y * G;
        ctx.fillStyle = th.probe; ctx.strokeStyle = sel.has(p.id) ? th.sel : th.probe; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.stroke();
        ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillStyle = th.probe; ctx.fillText(p.label, px + 11, py - 6);
      });
      // net voltage labels
      if (this.overlay && this.showOverlay && (inter || opt.overlay !== false)) {
        ctx.font = '600 11px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        for (const n of this.overlay.nets) {
          const tw = ctx.measureText(n.text).width + 8, x = n.x * G + 7, y = n.y * G - 13;
          ctx.fillStyle = th.netBg; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y - 8, tw, 16, 4) : ctx.rect(x, y - 8, tw, 16); ctx.fill();
          ctx.fillStyle = th.netText; ctx.fillText(n.text, x + 4, y + 0.5);
        }
      }
      if (inter) this.drawInteraction(ctx, th);
      ctx.restore();
    }

    drawLabels(ctx, c, th, info) {
      const b = this.compBBox(c);
      const lines = [{ t: c.name, col: th.text, bold: true }];
      const v = valueLabel(c); if (v) lines.push({ t: v, col: th.sub });
      if (info && info.text && this.showOverlay) lines.push({ t: info.text, col: th.cur, bold: true });
      ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      const lh = 14;
      if (c.rot % 2 === 0) {
        ctx.textAlign = 'center';
        const cx = (b.x0 + b.x1) / 2;
        let y = b.y0 - 8;
        ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif'; ctx.fillStyle = lines[0].col; ctx.fillText(lines[0].t, cx, y);
        y = b.y1 + 9;
        for (let i = 1; i < lines.length; i++, y += lh) { ctx.font = `${lines[i].bold ? 'bold ' : ''}12px ui-sans-serif, system-ui, sans-serif`; ctx.fillStyle = lines[i].col; ctx.fillText(lines[i].t, cx, y); }
      } else {
        ctx.textAlign = 'left';
        const x = b.x1 + 8, cy = (b.y0 + b.y1) / 2;
        let y = cy - ((lines.length - 1) * lh) / 2;
        for (const l of lines) { ctx.font = `${l.bold ? 'bold ' : ''}12px ui-sans-serif, system-ui, sans-serif`; ctx.fillStyle = l.col; ctx.fillText(l.t, x, y); y += lh; }
      }
    }

    drawInteraction(ctx, th) {
      // wiring preview
      if (this.wiring) {
        const g = { x: this.mouse.gx, y: this.mouse.gy };
        const r = this.route(this.wiring.start, g);
        ctx.strokeStyle = th.sel; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(r[0].x * G, r[0].y * G); for (let i = 1; i < r.length; i++) ctx.lineTo(r[i].x * G, r[i].y * G); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = th.sel; ctx.beginPath(); ctx.arc(this.wiring.start.x * G, this.wiring.start.y * G, 3.5, 0, Math.PI * 2); ctx.fill();
      }
      // placement ghost
      if (this.tool === 'place' && this.placeType && this.mouse.inside) {
        const c = EE.createComponent(this.placeType, this.mouse.gx, this.mouse.gy, this.placeRot);
        ctx.save(); ctx.globalAlpha = 0.65;
        ctx.translate(c.x * G, c.y * G); ctx.rotate((c.rot * Math.PI) / 2);
        ctx.strokeStyle = th.sel; ctx.fillStyle = th.sel; ctx.lineWidth = 2;
        DEFS[c.type].draw(ctx, c, {});
        ctx.restore();
      }
      if ((this.tool === 'wire' || this.tool === 'probe') && this.mouse.inside) {
        ctx.strokeStyle = th.sel; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(this.mouse.gx * G, this.mouse.gy * G, 5, 0, Math.PI * 2); ctx.stroke();
      }
      if (this.box) {
        const b = this.box;
        ctx.fillStyle = 'rgba(88,166,255,0.12)'; ctx.strokeStyle = 'rgba(88,166,255,0.8)'; ctx.lineWidth = 1;
        ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      }
    }
  }

  EE.Editor = Editor;
  EE.THEMES = THEMES;
})();
