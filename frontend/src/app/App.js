import { COMPONENT_SPECS } from '/shared/componentSpecs.js';
import { formatSI } from '/shared/units.js';
import { api } from '../api/client.js';
import { ApiError, errorText } from '../api/http.js';
import { Editor } from '../editor/Editor.js';
import { renderBanner } from '../ui/banner.js';
import { createInspector } from '../ui/inspector.js';
import { createLibrary } from '../ui/library.js';
import { createPalette } from '../ui/palette.js';
import { createAcPanel } from '../ui/panels/ac.js';
import { createDcSweepPanel } from '../ui/panels/dcSweep.js';
import { createNetlistPanel } from '../ui/panels/netlist.js';
import { createOperatingPointPanel } from '../ui/panels/operatingPoint.js';
import { createTransientPanel } from '../ui/panels/transient.js';
import { $, $$, h } from '../utils/dom.js';
import { download } from '../utils/files.js';

const STORAGE_KEY = 'eee-circuit-solver-v2';
const AUTO_SOLVE_DELAY_MS = 150;
const AUTOSAVE_DELAY_MS = 400;

/** Wires the editor, the REST API and the analysis panels together. */
export class App {
  constructor() {
    this.diagnostics = { errors: [], warnings: [] };
    this.op = null;              // latest /operating-point response
    this.hints = null;           // suggested analysis ranges from the backend
    this.applyHintsNext = false; // set when a new circuit is loaded
    this.note = '';
    this.serverId = null;        // id of the circuit currently stored on the server
    this.serverName = '';
    this.activeTab = 'op';
    this.sequence = 0;
    this.revision = 0;           // bumped on every edit; panels use it to flag stale runs
    this.abort = null;
    this.timers = { refresh: 0, save: 0 };

    this.editor = new Editor($('#board'), {
      onChange: (label) => this.onCircuitChanged(label),
      onSelect: (ids) => this.inspector.render(ids),
      onTool: (tool, type) => this.onToolChanged(tool, type),
      onView: (scale) => { $('#zoomLabel').textContent = `${Math.round(scale * 100)}%`; },
      onEdit: () => this.inspector.focusFirstField(),
      onStatus: (text, grid) => {
        if (text) this.say(text); else if (grid) $('#stCoord').textContent = `x: ${grid.x}, y: ${grid.y}`;
      },
    });

    const getCircuit = () => this.editor.circuit;
    const getRevision = () => this.revision;
    const say = (t) => this.say(t);
    this.palette = createPalette($('#palette'), this.editor);
    this.inspector = createInspector($('#inspector'), {
      editor: this.editor,
      say,
      getNote: () => this.note,
      getOperatingPoint: () => this.operatingPointById(),
    });
    this.opPanel = createOperatingPointPanel($('#tab-op'));
    this.transient = createTransientPanel($('#tab-tran'), { getCircuit, getRevision });
    this.ac = createAcPanel($('#tab-ac'), { getCircuit, getRevision });
    this.dc = createDcSweepPanel($('#tab-dc'), { getCircuit, getRevision });
    this.netlist = createNetlistPanel($('#tab-net'), { getCircuit, say });
    this.library = createLibrary($('#library'), {
      onOpen: (record) => this.openServerRecord(record),
      onError: say,
    });

    this.bindToolbar();
    this.bindTabs();
    this.bindPanelShortcuts();
    this.bindSplitter();
  }

  /* ---------- startup ---------- */
  async start() {
    await this.populateExamples();
    let restored = false;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const data = JSON.parse(saved);
        if (data.components && data.components.length) {
          this.applyHintsNext = true;
          this.editor.load(data);
          this.say('Restored your last circuit.');
          restored = true;
        }
      }
    } catch { /* storage unavailable or corrupt: ignore */ }
    if (!restored) await this.loadExample('rc');
    this.updateUndoButtons();
    this.inspector.render([]);
  }

  async populateExamples() {
    const select = $('#examples');
    try {
      const examples = await api.examples.list();
      examples.forEach((e) => select.append(h('option', { value: e.id }, e.title)));
    } catch (e) {
      this.say(errorText(e));
    }
    select.addEventListener('change', () => {
      if (select.value) this.loadExample(select.value);
      select.value = '';
    });
  }

  async loadExample(id) {
    try {
      const ex = await api.examples.get(id);
      this.note = ex.note;
      this.serverId = null;
      this.applyHintsNext = true;
      this.editor.load(ex.circuit);
      this.say(`${ex.title}: ${ex.note}`);
      this.inspector.render([]);
    } catch (e) {
      this.say(errorText(e));
    }
  }

  /* ---------- helpers ---------- */
  say(text) { $('#stMsg').textContent = text || ''; }

  operatingPointById() {
    if (!this.op) return null;
    const byId = {};
    for (const e of this.op.result.elements) byId[this.op.meta.elements[e.index].id] = e;
    return { byId };
  }

  updateUndoButtons() {
    $('#btnUndo').disabled = !this.editor.canUndo();
    $('#btnRedo').disabled = !this.editor.canRedo();
  }

  onToolChanged(tool, type) {
    $$('#toolbar [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    this.palette.highlight(tool, type);
    const hints = {
      wire: 'Wire tool: click to start, click to add points. Double-click or Esc to finish.',
      probe: 'Probe tool: click on a wire or pin to add or remove a probe.',
    };
    this.say(tool === 'place' ? `Placing ${COMPONENT_SPECS[type].label}. Click to place, R to rotate, Esc to stop.` : hints[tool] || '');
  }

  /* ---------- reacting to edits ---------- */
  onCircuitChanged(label) {
    this.revision += 1;
    this.updateUndoButtons();
    this.dc.syncSources({ resetRange: label === 'load' });
    if (label !== 'load') [this.transient, this.ac, this.dc].forEach((p) => p.markStale());
    clearTimeout(this.timers.refresh);
    this.timers.refresh = setTimeout(() => this.refresh(), label === 'load' ? 0 : AUTO_SOLVE_DELAY_MS);
    clearTimeout(this.timers.save);
    this.timers.save = setTimeout(() => this.saveLocal(), AUTOSAVE_DELAY_MS);
    this.netlist.schedule(this.activeTab === 'net');
    this.inspector.render();
  }

  saveLocal() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.editor.serialize())); } catch { /* quota or disabled */ }
  }

  /**
   * Asks the backend for diagnostics (and a solution when auto-solve is on or `force` is set).
   * Stale responses are dropped: only the latest request may update the UI.
   */
  async refresh({ force = false } = {}) {
    const mine = ++this.sequence;
    if (this.abort) this.abort.abort();
    this.abort = new AbortController();
    const { signal } = this.abort;
    const circuit = this.editor.circuit;

    if (!circuit.components.length) {
      this.diagnostics = { errors: [], warnings: [] };
      this.clearSolution();
      this.opPanel.message('The schematic is empty. Pick a part on the left or load an example.');
      renderBanner($('#banner'), [], []);
      return;
    }

    const solve = force || $('#chkAuto').checked;
    const started = performance.now();
    try {
      if (solve) {
        const res = await api.simulate.operatingPoint(circuit, signal);
        if (mine !== this.sequence) return;
        this.diagnostics = { errors: [], warnings: res.warnings };
        this.useHints(res.hints);
        this.showSolution(res, performance.now() - started);
      } else {
        const res = await api.simulate.check(circuit, signal);
        if (mine !== this.sequence) return;
        this.diagnostics = { errors: res.errors, warnings: res.warnings };
        this.useHints(res.hints);
        this.clearSolution();
        this.opPanel.message(res.errors.length ? `Cannot solve: ${res.errors[0]}` : 'Auto-solve is off. Press Solve to compute the operating point.', res.errors.length ? 'bad' : 'muted');
      }
    } catch (e) {
      if (e.name === 'AbortError' || mine !== this.sequence) return;
      this.clearSolution();
      if (e instanceof ApiError && e.code === 'CIRCUIT_INVALID') {
        this.diagnostics = { errors: e.details.errors, warnings: e.details.warnings };
        this.opPanel.message(`Cannot solve: ${e.message}`, 'bad');
      } else if (e instanceof ApiError && e.code === 'BAD_REQUEST' && Array.isArray(e.details)) {
        this.diagnostics = { errors: e.details, warnings: [] };
        this.opPanel.message(`Cannot solve: ${e.message}`, 'bad');
      } else if (e instanceof ApiError && e.code === 'SIMULATION_FAILED') {
        this.diagnostics = { errors: [], warnings: (e.details && e.details.warnings) || [] };
        this.opPanel.message(`Solve failed: ${e.message}`, 'bad');
      } else {
        this.diagnostics = { errors: [], warnings: [] };
        this.opPanel.message(errorText(e), 'bad');
      }
    }
    renderBanner($('#banner'), this.diagnostics.errors, this.diagnostics.warnings);
    this.inspector.render();
  }

  useHints(hints) {
    if (!hints) return;
    this.hints = hints;
    if (this.applyHintsNext) {
      this.transient.applyHints(hints);
      this.ac.applyHints(hints);
      this.applyHintsNext = false;
    }
  }

  clearSolution() {
    this.op = null;
    this.editor.setOverlay(null);
  }

  showSolution(res, ms) {
    this.op = res;
    const { meta, result } = res;
    const nets = [];
    for (const n of meta.nets) {
      if (n.index > 0 && n.anchor) nets.push({ x: n.anchor.x, y: n.anchor.y, text: formatSI(result.nodeVoltages[n.index], 'V', 3) });
    }
    const comps = {};
    for (const e of result.elements) comps[meta.elements[e.index].id] = { text: formatSI(e.i, 'A', 3), i: e.i, v: e.v };
    this.editor.setOverlay({ nets, comps });
    this.opPanel.show(res, ms);
    renderBanner($('#banner'), [], res.warnings);
  }

  /* ---------- toolbar, tabs, shortcuts ---------- */
  bindToolbar() {
    const ed = this.editor;
    $('#btnNew').onclick = () => this.newCircuit();
    $('#btnOpen').onclick = () => this.library.show();
    $('#btnOpenFile').onclick = () => $('#fileInput').click();
    $('#fileInput').onchange = (e) => { if (e.target.files[0]) this.openFile(e.target.files[0]); e.target.value = ''; };
    $('#btnSave').onclick = () => this.saveToServer();
    $('#btnExport').onclick = () => this.exportFile();
    $('#btnPng').onclick = () => {
      const url = ed.exportPng();
      if (!url) { this.say('Nothing to export.'); return; }
      const a = h('a', { href: url, download: 'circuit.png' });
      a.click();
    };
    $('#btnUndo').onclick = () => ed.undo();
    $('#btnRedo').onclick = () => ed.redo();
    $('#btnSolve').onclick = () => { this.activateTab('op'); this.refresh({ force: true }); };
    $('#chkAuto').onchange = () => this.refresh();
    $$('#toolbar [data-tool]').forEach((b) => { b.onclick = () => ed.setTool(b.dataset.tool); });
    $('#btnRotate').onclick = () => {
      if (ed.tool === 'place') { ed.placeRot = (ed.placeRot + 1) & 3; ed.requestRender(); } else ed.rotateSelected();
    };
    $('#btnDelete').onclick = () => ed.deleteSelected();
    $('#btnZoomIn').onclick = () => ed.zoomBy(1.25);
    $('#btnZoomOut').onclick = () => ed.zoomBy(0.8);
    $('#btnFit').onclick = () => ed.fit();
    $('#chkValues').onchange = (e) => { ed.showOverlay = e.target.checked; ed.requestRender(); };
    $('#chkGrid').onchange = (e) => { ed.showGrid = e.target.checked; ed.requestRender(); };
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.saveToServer(); }
    });
  }

  bindTabs() {
    $$('.tabs button').forEach((b) => { b.onclick = () => this.activateTab(b.dataset.tab); });
    this.transient.onAutoRange(() => { if (this.hints) this.transient.applyHints(this.hints); });
  }

  activateTab(id) {
    this.activeTab = id;
    $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === id));
    $$('.panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${id}`));
    if (id === 'net') this.netlist.refresh();
    requestAnimationFrame(() => [this.transient, this.ac, this.dc].forEach((p) => p.redraw()));
  }

  bindPanelShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target.matches || !e.target.matches('.controls input')) return;
      if (e.target.dataset.role === 'phasorFreq') { this.ac.phasors(); return; }
      const panel = { 'tab-tran': this.transient, 'tab-ac': this.ac, 'tab-dc': this.dc }[e.target.closest('.panel').id];
      if (panel) panel.run();
    });
  }

  bindSplitter() {
    const dock = $('#dock');
    $('#splitter').addEventListener('mousedown', (e) => {
      e.preventDefault();
      const y0 = e.clientY;
      const h0 = dock.offsetHeight;
      const move = (ev) => { dock.style.height = `${Math.max(120, Math.min(window.innerHeight - 260, h0 - (ev.clientY - y0)))}px`; };
      const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); this.editor.resize(); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
  }

  /* ---------- files and server storage ---------- */
  newCircuit() {
    if (this.editor.circuit.components.length && !confirm('Discard the current circuit and start a new one?')) return;
    this.note = '';
    this.serverId = null;
    this.applyHintsNext = true;
    this.editor.load({ components: [], wires: [], probes: [] });
    this.say('');
  }

  exportFile() {
    download('circuit.json', JSON.stringify(this.editor.serialize(), null, 2), 'application/json');
    this.say('Exported circuit.json to your downloads.');
  }

  openFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.components) || !Array.isArray(data.wires)) throw new Error('missing components or wires');
        this.note = '';
        this.serverId = null;
        this.applyHintsNext = true;
        this.editor.load(data);
        this.say(`Opened ${file.name}.`);
        $('#library').close();
      } catch (e) {
        this.say(`Could not open file: ${e.message}`);
      }
    };
    reader.readAsText(file);
  }

  async saveToServer() {
    if (!this.editor.circuit.components.length) { this.say('Nothing to save yet.'); return; }
    let name = this.serverName;
    if (!this.serverId) {
      name = (window.prompt('Name for this circuit:', name || 'My circuit') || '').trim();
      if (!name) return;
    }
    try {
      const circuit = this.editor.serialize();
      let record;
      try {
        record = this.serverId
          ? await api.circuits.update(this.serverId, name, circuit)
          : await api.circuits.create(name, circuit);
      } catch (e) {
        // Someone deleted the stored copy: save as a new record instead of failing forever.
        if (!(e instanceof ApiError && e.status === 404 && this.serverId)) throw e;
        record = await api.circuits.create(name, circuit);
      }
      this.serverId = record.id;
      this.serverName = record.name;
      this.say(`Saved "${record.name}" to the server.`);
    } catch (e) {
      this.say(errorText(e));
    }
  }

  openServerRecord(record) {
    this.note = '';
    this.serverId = record.id;
    this.serverName = record.name;
    this.applyHintsNext = true;
    this.editor.load(record.circuit);
    this.say(`Opened "${record.name}" from the server.`);
  }
}
