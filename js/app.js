/* Application glue: UI, analyses, results display. */
(function () {
  'use strict';
  const EE = globalThis.EE;
  const { DEFS, CATEGORIES, formatSI, parseSI } = EE;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const STORE_KEY = 'eee-circuit-solver-v1';
  const COLORS = EE.PLOT_COLORS;
  const UNITS = { resistor: 'A', capacitor: 'A', inductor: 'A' };

  /* ---------------- state ---------------- */
  let net = null;            // latest compiled netlist
  let op = null;             // latest operating point
  let tran = null, acRes = null, dcRes = null;
  let saveTimer = 0, autoTimer = 0;

  const editor = new EE.Editor($('#board'), {
    onChange: () => onCircuitChange(),
    onSelect: (ids) => renderInspector(ids),
    onTool: (tool, type) => syncToolUI(tool, type),
    onView: (s) => { $('#zoomLabel').textContent = Math.round(s * 100) + '%'; },
    onEdit: () => { const i = $('#inspector input'); if (i) { i.focus(); i.select(); } },
    onStatus: (text, g) => { if (text) setMsg(text); else if (g) $('#stCoord').textContent = `x: ${g.x}, y: ${g.y}`; },
  });

  function setMsg(t) { $('#stMsg').textContent = t || ''; }

  /* ---------------- palette ---------------- */
  function iconFor(type) {
    const cv = document.createElement('canvas'); cv.width = 112; cv.height = 68;
    const ctx = cv.getContext('2d'); const d = DEFS[type];
    const [x0, y0, x1, y1] = d.bounds, w = x1 - x0, h = y1 - y0;
    const s = Math.min(46 / w, 26 / h, 1);
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.translate(28 - ((x0 + x1) / 2) * s, 17 - ((y0 + y1) / 2) * s); ctx.scale(s, s);
    ctx.strokeStyle = ctx.fillStyle = '#c9d1d9'; ctx.lineWidth = 1.8 / s; ctx.lineCap = ctx.lineJoin = 'round';
    d.draw(ctx, EE.createComponent(type, 0, 0), {});
    return cv;
  }
  function buildPalette() {
    const pal = $('#palette');
    for (const [cat, types] of CATEGORIES) {
      const h = document.createElement('h5'); h.textContent = cat; pal.appendChild(h);
      for (const t of types) {
        const b = document.createElement('button'); b.className = 'part'; b.dataset.type = t; b.title = DEFS[t].label;
        b.appendChild(iconFor(t));
        const sp = document.createElement('span'); sp.textContent = DEFS[t].short || DEFS[t].label; b.appendChild(sp);
        b.addEventListener('click', () => {
          if (editor.tool === 'place' && editor.placeType === t) { editor.setTool('select'); return; }
          editor.placeRot = 0; editor.setTool('place', t); $('#board').focus();
        });
        pal.appendChild(b);
      }
    }
  }
  function syncToolUI(tool, type) {
    $$('#toolbar [data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
    $$('#palette .part').forEach(b => b.classList.toggle('active', tool === 'place' && b.dataset.type === type));
    if (tool === 'place') setMsg(`Placing ${DEFS[type].label}. Click to place, R to rotate, Esc to stop.`);
    else if (tool === 'wire') setMsg('Wire tool: click to start, click to add points. Double-click or Esc to finish.');
    else if (tool === 'probe') setMsg('Probe tool: click on a wire or pin to add or remove a probe.');
    else setMsg('');
  }

  /* ---------------- compile / refresh ---------------- */
  function compile() {
    net = EE.buildNetlist(editor.circuit);
    if (!editor.circuit.components.length) net.errors = [];
    return net;
  }

  function onCircuitChange() {
    compile();
    $('#btnUndo').disabled = !editor.canUndo(); $('#btnRedo').disabled = !editor.canRedo();
    renderBanner();
    $('#netText').textContent = net.errors.length ? '* Fix the errors listed on the schematic first.' : EE.toSpice(net);
    refreshSourceList();
    tran = acRes = dcRes = null;
    if ($('#chkAuto').checked) solveOP(); else { op = null; editor.setOverlay(null); }
    renderInspector([...editor.sel]);
    clearTimeout(saveTimer); saveTimer = setTimeout(autosave, 400);
  }

  function renderBanner() {
    const b = $('#banner');
    const items = [...net.errors.map(m => `<div class="err"><b>Error:</b> ${esc(m)}</div>`), ...net.warnings.map(m => `<div class="warn"><b>Warning:</b> ${esc(m)}</div>`)];
    b.hidden = !items.length; b.innerHTML = items.join('');
  }

  /* ---------------- operating point ---------------- */
  function solveOP() {
    if (!net) compile();
    const sum = $('#opSummary');
    if (!editor.circuit.components.length) { sum.innerHTML = '<span class="muted">The schematic is empty. Pick a part on the left or load an example.</span>'; $('#tblNodes').innerHTML = $('#tblComps').innerHTML = ''; editor.setOverlay(null); return; }
    if (net.errors.length) { sum.innerHTML = `<span class="bad">Cannot solve: ${esc(net.errors[0])}</span>`; $('#tblNodes').innerHTML = $('#tblComps').innerHTML = ''; op = null; editor.setOverlay(null); return; }
    const t0 = performance.now();
    op = EE.analyzeOP(net);
    if (!op.ok) { sum.innerHTML = `<span class="bad">Solve failed: ${esc(op.error)}</span>`; $('#tblNodes').innerHTML = $('#tblComps').innerHTML = ''; editor.setOverlay(null); return; }
    const ms = performance.now() - t0;
    const err = Math.abs(op.supplied - op.dissipated);
    sum.innerHTML = `<span class="ok">Solved</span> in ${ms.toFixed(1)} ms. ${net.nodeCount - 1} nets + ground, ${op.elems.length} parts. ` +
      `Power supplied <b>${formatSI(op.supplied, 'W')}</b>, dissipated <b>${formatSI(op.dissipated, 'W')}</b> (mismatch ${formatSI(err, 'W')}).`;
    const probeAt = (n) => editor.circuit.probes.filter(p => net.netAt(p.x, p.y) === n).map(p => p.label).join(', ');
    let nt = '<tr><th>Net</th><th>Probe</th><th style="text-align:right">Voltage</th></tr>';
    nt += `<tr><td>0 (GND)</td><td>${esc(probeAt(0))}</td><td class="num">0 V</td></tr>`;
    for (let n = 1; n < net.nodeCount; n++) nt += `<tr><td>${net.netNames[n]}</td><td>${esc(probeAt(n))}</td><td class="num">${formatSI(op.nodeV[n], 'V', 4)}</td></tr>`;
    $('#tblNodes').innerHTML = nt;
    let ct = '<tr><th>Part</th><th>Type</th><th style="text-align:right">V (pin1−pin2)</th><th style="text-align:right">I (pin1→pin2)</th><th style="text-align:right">P absorbed</th></tr>';
    for (const el of op.elems) {
      ct += `<tr><td>${esc(el.name)}</td><td>${esc(DEFS[el.type].short || DEFS[el.type].label)}</td><td class="num">${formatSI(el.v, 'V', 4)}</td><td class="num">${formatSI(el.i, 'A', 4)}</td><td class="num ${el.pw < -1e-12 ? 'neg' : ''}">${formatSI(el.pw, 'W', 3)}</td></tr>`;
    }
    $('#tblComps').innerHTML = ct;
    const comps = {};
    for (const el of op.elems) comps[el.comp.id] = { text: formatSI(el.i, 'A', 3), i: el.i, v: el.v };
    const nets = [];
    for (let n = 1; n < net.nodeCount; n++) if (net.anchors[n]) nets.push({ x: net.anchors[n].x, y: net.anchors[n].y, text: formatSI(op.nodeV[n], 'V', 3) });
    editor.setOverlay({ nets, comps });
  }

  /* ---------------- signal selection panels ---------------- */
  function netLabel(n) {
    const p = editor.circuit.probes.find(p => net.netAt(p.x, p.y) === n);
    return p ? `V(${p.label})` : `V(${net.netNames[n]})`;
  }
  class SignalPanel {
    constructor(el, onChange) { this.el = el; this.onChange = onChange; this.sel = new Set(); this.items = []; }
    setup(withCurrents) {
      const prev = this.sel; this.items = [];
      for (let n = 1; n < net.nodeCount; n++) this.items.push({ id: 'v:' + n, label: netLabel(n), group: 'Voltages', n });
      if (withCurrents) net.elements.forEach((el, j) => this.items.push({ id: 'i:' + j, label: `I(${el.name})`, group: 'Currents', j }));
      this.items.forEach((it, k) => { it.color = COLORS[k % COLORS.length]; });
      let keep = [...prev].filter(id => this.items.some(i => i.id === id));
      if (!keep.length) {
        const pn = new Set(editor.circuit.probes.map(p => net.netAt(p.x, p.y)).filter(n => n > 0));
        keep = (pn.size ? [...pn] : Array.from({ length: Math.min(6, net.nodeCount - 1) }, (_, i) => i + 1)).map(n => 'v:' + n);
      }
      this.sel = new Set(keep); this.render();
    }
    render() {
      let html = '', group = null;
      for (const it of this.items) {
        if (it.group !== group) { group = it.group; html += `<h6>${group}</h6>`; }
        html += `<label><input type="checkbox" data-id="${it.id}" ${this.sel.has(it.id) ? 'checked' : ''}><span class="dot" style="background:${it.color}"></span>${esc(it.label)}</label>`;
      }
      this.el.innerHTML = html || '<span class="muted">No signals</span>';
      $$('input', this.el).forEach(i => i.addEventListener('change', () => {
        i.checked ? this.sel.add(i.dataset.id) : this.sel.delete(i.dataset.id); this.onChange();
      }));
    }
    chosen() { return this.items.filter(i => this.sel.has(i.id)); }
  }

  const trPanel = new SignalPanel($('#trSignals'), () => drawTran());
  const dcPanel = new SignalPanel($('#dcSignals'), () => drawDC());
  const acPanel = new SignalPanel($('#acSignals'), () => drawAC());
  const trChart = new EE.Chart($('#trChart')), dcChart = new EE.Chart($('#dcChart'));
  const acMag = new EE.Chart($('#acMag')), acPhase = new EE.Chart($('#acPhase'));
  const VAX = { fmt: (v) => formatSI(v, 'V'), label: 'Voltage' }, IAX = { fmt: (v) => formatSI(v, 'A'), label: 'Current' };

  function seriesFor(panel, res) {
    return panel.chosen().map(it => it.n
      ? { name: it.label, color: it.color, y: res.V[it.n - 1], axis: 0 }
      : { name: it.label, color: it.color, y: res.I[it.j], axis: 1, dash: [6, 3] });
  }

  function canRun(msgEl) {
    compile(); renderBanner();
    if (!editor.circuit.components.length) { msgEl.textContent = 'The schematic is empty.'; return false; }
    if (net.errors.length) { msgEl.textContent = net.errors[0]; return false; }
    return true;
  }

  /* ---------------- transient ---------------- */
  function autoTransient() {
    compile();
    $('#trStop').value = formatSI(EE.suggestTransient(net), '').replace(' ', '');
    $('#trSteps').value = '2000';
  }
  function runTran() {
    const msg = $('#trMsg');
    if (!canRun(msg)) return;
    const tstop = parseSI($('#trStop').value), steps = Math.round(parseSI($('#trSteps').value));
    if (!(tstop > 0)) { msg.textContent = 'Stop time must be greater than zero.'; return; }
    if (!(steps >= 10 && steps <= 100000)) { msg.textContent = 'Steps must be between 10 and 100000.'; return; }
    msg.textContent = 'Running…';
    setTimeout(() => {
      const t0 = performance.now();
      const res = EE.runTransient(net, { tstop, steps, method: $('#trMethod').value, uic: $('#trInit').value === 'uic' });
      if (!res.ok) { msg.innerHTML = `<span style="color:var(--err)">${esc(res.error)}</span>`; return; }
      tran = res; trPanel.setup(true);
      const fper = net.elements.filter(e => e.p.freq > 0).map(e => e.p.freq);
      const warn = fper.length && (tstop / steps) * Math.max(...fper) > 0.05 ? ' Few points per period: increase Steps.' : '';
      msg.textContent = `${steps} steps in ${(performance.now() - t0).toFixed(0)} ms.${warn}`;
      drawTran();
    }, 20);
  }
  function drawTran() {
    if (!tran) { trChart.setData(null); return; }
    trChart.setData({ x: tran.x, xLabel: 't', xFmt: (v) => formatSI(v, 's'), series: seriesFor(trPanel, tran), axes: [VAX, IAX] });
  }

  /* ---------------- AC ---------------- */
  function autoAC() {
    compile();
    const f = net.elements.filter(e => (e.type === 'vac' || e.type === 'vpulse') && e.p.freq > 0).map(e => e.p.freq)[0] || 1000;
    $('#acF1').value = formatSI(f / 100, '').replace(' ', ''); $('#acF2').value = formatSI(f * 100, '').replace(' ', '');
    $('#phF').value = formatSI(f, '').replace(' ', '');
  }
  function runAC() {
    const msg = $('#acMsg');
    if (!canRun(msg)) return;
    const f1 = parseSI($('#acF1').value), f2 = parseSI($('#acF2').value), ppd = Math.round(parseSI($('#acPts').value));
    if (!(f1 > 0 && f2 > f1)) { msg.textContent = 'Need 0 < start < stop.'; return; }
    if (!(ppd >= 2 && ppd <= 500)) { msg.textContent = 'Points per decade must be 2 to 500.'; return; }
    const t0 = performance.now();
    const res = EE.runAC(net, EE.logSpace(f1, f2, ppd));
    if (!res.ok) { msg.innerHTML = `<span style="color:var(--err)">${esc(res.error)}</span>`; return; }
    acRes = res; acPanel.setup(false);
    msg.textContent = `${res.freqs.length} frequencies in ${(performance.now() - t0).toFixed(0)} ms.`;
    drawAC();
  }
  function unwrap(deg) {
    const out = new Float64Array(deg.length); let off = 0;
    for (let i = 0; i < deg.length; i++) {
      if (i) { const d = deg[i] - deg[i - 1]; if (d > 180) off -= 360; else if (d < -180) off += 360; }
      out[i] = deg[i] + off;
    }
    return out;
  }
  function acSignalData(it) {
    const r = acRes, n = r.freqs.length, re = r.Vre[it.n - 1], im = r.Vim[it.n - 1];
    const norm = $('#acNorm').checked && r.acSources.length === 1 ? r.acSources[0].mag : 1;
    const mag = new Float64Array(n), db = new Float64Array(n), ph = new Float64Array(n);
    for (let i = 0; i < n; i++) { mag[i] = Math.hypot(re[i], im[i]) / norm; db[i] = 20 * Math.log10(Math.max(mag[i], 1e-30)); ph[i] = (Math.atan2(im[i], re[i]) * 180) / Math.PI; }
    return { mag, db, ph: unwrap(ph), norm };
  }
  function drawAC() {
    if (!acRes) { acMag.setData(null); acPhase.setData(null); $('#acMetrics').innerHTML = ''; return; }
    const lin = $('#acScale').value === 'lin', sel = acPanel.chosen();
    const data = sel.map(it => ({ it, d: acSignalData(it) }));
    const normed = $('#acNorm').checked && acRes.acSources.length === 1;
    const base = { x: acRes.freqs, xLog: true, xLabel: 'f', xFmt: (v) => formatSI(v, 'Hz') };
    acMag.setData(Object.assign({}, base, {
      series: data.map(({ it, d }) => ({ name: it.label, color: it.color, y: lin ? d.mag : d.db, axis: 0 })),
      axes: [{ fmt: lin ? (v) => formatSI(v, '') : (v) => `${+v.toPrecision(3)} dB`, label: (normed ? 'Gain' : 'Magnitude') + (lin ? '' : ' (dB)') }],
    }));
    acPhase.setData(Object.assign({}, base, {
      series: data.map(({ it, d }) => ({ name: it.label, color: it.color, y: d.ph, axis: 0 })),
      axes: [{ fmt: (v) => `${+v.toPrecision(3)}°`, label: 'Phase' }],
    }));
    let html = normed ? `<div class="muted">Normalized to ${esc(acRes.acSources[0].name)} (${formatSI(acRes.acSources[0].mag, 'V')}).</div>` : '<div class="muted">Absolute magnitude (dB re 1 V).</div>';
    for (const { it, d } of data) {
      const m = EE.bodeMetrics(acRes.freqs, d.db); if (!m) continue;
      html += `<div><b style="color:${it.color}">${esc(it.label)}</b>: peak ${m.peakDb.toFixed(2)} dB at ${formatSI(m.peakFreq, 'Hz')}`;
      if (m.cross.length) html += `; −3 dB at ${m.cross.map(f => formatSI(f, 'Hz')).join(' and ')}`;
      if (m.cross.length === 2 && m.peakFreq > m.cross[0] && m.peakFreq < m.cross[1]) {
        html += `; bandwidth ${formatSI(m.cross[1] - m.cross[0], 'Hz')}, Q ≈ ${(m.peakFreq / (m.cross[1] - m.cross[0])).toFixed(2)}`;
      }
      html += '</div>';
    }
    $('#acMetrics').innerHTML = html;
  }
  function runPhasor() {
    const msg = $('#acMsg');
    if (!canRun(msg)) return;
    const f = parseSI($('#phF').value);
    if (!(f > 0)) { msg.textContent = 'Enter a frequency for the phasor table.'; return; }
    const r = EE.runAC(net, [f]);
    if (!r.ok) { msg.innerHTML = `<span style="color:var(--err)">${esc(r.error)}</span>`; return; }
    const ang = (re, im) => ((Math.atan2(im, re) * 180) / Math.PI).toFixed(1) + '°';
    let h = '<tr><th>Net</th><th style="text-align:right">|V| peak</th><th style="text-align:right">∠V</th></tr>';
    for (let n = 1; n < net.nodeCount; n++) h += `<tr><td>${esc(netLabel(n))}</td><td class="num">${formatSI(Math.hypot(r.Vre[n - 1][0], r.Vim[n - 1][0]), 'V')}</td><td class="num">${ang(r.Vre[n - 1][0], r.Vim[n - 1][0])}</td></tr>`;
    h += '<tr><th>Part</th><th style="text-align:right">|I| peak</th><th style="text-align:right">∠I</th><th style="text-align:right">P avg</th></tr>';
    r.els.forEach((el, j) => {
      const ir = r.Ire[j][0], ii = r.Iim[j][0], vr = r.Ere[j][0], vi = r.Eim[j][0];
      const p = 0.5 * (vr * ir + vi * ii);
      h += `<tr><td>${esc(el.name)}</td><td class="num">${formatSI(Math.hypot(ir, ii), 'A')}</td><td class="num">${ang(ir, ii)}</td><td class="num">${formatSI(p, 'W')}</td></tr>`;
    });
    $('#tblPhasor').innerHTML = h;
    msg.textContent = `Phasors at ${formatSI(f, 'Hz')} (peak values; angles relative to the source phase).`;
  }

  /* ---------------- DC sweep ---------------- */
  function refreshSourceList() {
    const sel = $('#dcSrc'), prev = sel.value;
    const srcs = net.elements.filter(e => ['vdc', 'idc'].includes(e.type));
    sel.innerHTML = srcs.length ? srcs.map(e => `<option value="${e.comp.id}">${esc(e.name)}</option>`).join('') : '<option value="">(no DC source)</option>';
    if (srcs.some(e => e.comp.id === prev)) sel.value = prev;
  }
  function runDC() {
    const msg = $('#dcMsg');
    if (!canRun(msg)) return;
    const srcId = $('#dcSrc').value;
    if (!srcId) { msg.textContent = 'Add a DC voltage or current source to sweep.'; return; }
    const start = parseSI($('#dcStart').value), stop = parseSI($('#dcStop').value), points = Math.round(parseSI($('#dcPts').value));
    if (!isFinite(start) || !isFinite(stop) || start === stop) { msg.textContent = 'Start and stop must be different numbers.'; return; }
    if (!(points >= 2 && points <= 20000)) { msg.textContent = 'Points must be between 2 and 20000.'; return; }
    const t0 = performance.now();
    const res = EE.runDCSweep(net, { srcId, start, stop, points });
    if (!res.ok) { msg.innerHTML = `<span style="color:var(--err)">${esc(res.error)}</span>`; return; }
    dcRes = res; dcRes.unit = net.elements.find(e => e.comp.id === srcId).type === 'idc' ? 'A' : 'V';
    dcRes.srcName = net.elements.find(e => e.comp.id === srcId).name;
    dcPanel.setup(true);
    msg.textContent = `${points} points in ${(performance.now() - t0).toFixed(0)} ms.` + (res.failed ? ` ${res.failed} point(s) did not converge.` : '');
    drawDC();
  }
  function drawDC() {
    if (!dcRes) { dcChart.setData(null); return; }
    dcChart.setData({ x: dcRes.x, xLabel: dcRes.srcName, xFmt: (v) => formatSI(v, dcRes.unit), series: seriesFor(dcPanel, dcRes), axes: [VAX, IAX] });
  }

  /* ---------------- CSV ---------------- */
  function download(name, text, type = 'text/plain') {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function csv(xName, x, cols) {
    const lines = [[xName, ...cols.map(c => c.name)].join(',')];
    for (let i = 0; i < x.length; i++) lines.push([x[i], ...cols.map(c => c.y[i])].join(','));
    return lines.join('\n');
  }
  function exportCSV(kind) {
    if (kind === 'tran' && tran) download('transient.csv', csv('t', tran.x, seriesFor(trPanel, tran)), 'text/csv');
    else if (kind === 'dc' && dcRes) download('dc_sweep.csv', csv(dcRes.srcName, dcRes.x, seriesFor(dcPanel, dcRes)), 'text/csv');
    else if (kind === 'ac' && acRes) {
      const cols = [];
      for (const it of acPanel.chosen()) { const d = acSignalData(it); cols.push({ name: it.label + ' dB', y: d.db }, { name: it.label + ' phase_deg', y: d.ph }); }
      download('ac_sweep.csv', csv('f', acRes.freqs, cols), 'text/csv');
    } else setMsg('Run the analysis first.');
  }

  /* ---------------- inspector ---------------- */
  const fmtIn = (v) => formatSI(v, '', 6).replace(' ', '');
  function renderInspector(ids) {
    const el = $('#inspector');
    const items = ids.map(id => editor.item(id)).filter(Boolean);
    if (items.length === 1 && items[0].type) return renderCompInspector(el, items[0]);
    if (items.length === 1 && items[0].label !== undefined) {
      const p = items[0];
      el.innerHTML = `<h3>Probe</h3><div class="tip">Probes pick nodes to plot in Transient, AC and DC sweeps.</div><h5>Properties</h5><div class="field"><label>Label</label><input type="text" id="probeLabel" value="${esc(p.label)}"><span></span></div><div class="btn-row"><button id="inDel">Delete</button></div>`;
      $('#probeLabel').addEventListener('change', (e) => { p.label = e.target.value.trim() || p.label; editor.commit('probe'); });
      $('#inDel').addEventListener('click', () => editor.deleteSelected());
      return;
    }
    if (items.length > 1) {
      el.innerHTML = `<h3>${items.length} items selected</h3><div class="btn-row"><button id="inRot">Rotate</button><button id="inDup">Duplicate</button><button id="inDel">Delete</button></div>`;
      $('#inRot').onclick = () => editor.rotateSelected(); $('#inDup').onclick = () => { editor.copy(); editor.paste(); }; $('#inDel').onclick = () => editor.deleteSelected();
      return;
    }
    if (items.length === 1) { el.innerHTML = '<h3>Wire</h3><div class="btn-row"><button id="inDel">Delete</button></div>'; $('#inDel').onclick = () => editor.deleteSelected(); return; }
    const c = editor.circuit;
    el.innerHTML = `<h3>Circuit</h3>
      <div class="stat"><span class="muted">Parts</span><span>${c.components.filter(x => x.type !== 'ground').length}</span></div>
      <div class="stat"><span class="muted">Nets</span><span>${net ? net.nodeCount : 0}</span></div>
      <div class="stat"><span class="muted">Wires</span><span>${c.wires.length}</span></div>
      <div class="stat"><span class="muted">Probes</span><span>${c.probes.length}</span></div>
      <h5>Tips</h5><div class="tip"><ul>
      <li>Pick a part on the left, click to place it. <b>R</b> rotates.</li>
      <li>Drag from a pin to draw a wire.</li>
      <li>Every circuit needs a <b>Ground</b>.</li>
      <li>Drop <b>probes</b> on wires to choose what the plots show.</li>
      <li>Shift+click or drag a box to select several parts.</li></ul></div>
      <div class="tip" id="exNote"></div>`;
    $('#exNote').textContent = currentNote;
  }
  function renderCompInspector(el, c) {
    const d = DEFS[c.type];
    let html = `<h3>${esc(c.name)}</h3><div class="tip">${esc(d.label)}</div><h5>Properties</h5>
      <div class="field"><label>Name</label><input type="text" id="pName" value="${esc(c.name)}"><span></span></div>`;
    for (const p of d.props) {
      if (p.type === 'bool') html += `<div class="field"><label>${esc(p.label)}</label><input type="checkbox" data-key="${p.key}" ${c.props[p.key] ? 'checked' : ''}><span></span></div>`;
      else html += `<div class="field" title="${esc(p.label)}"><label>${esc(p.label)}</label><input type="text" data-key="${p.key}" value="${esc(fmtIn(c.props[p.key]))}"><span class="unit">${esc(p.unit)}</span></div>`;
    }
    if (op && op.ok) {
      const e = op.elems.find(x => x.comp.id === c.id);
      if (e) html += `<h5>Operating point</h5><div class="stat"><span class="muted">V (pin1−pin2)</span><span>${formatSI(e.v, 'V', 4)}</span></div><div class="stat"><span class="muted">Current</span><span>${formatSI(e.i, 'A', 4)}</span></div><div class="stat"><span class="muted">Power absorbed</span><span>${formatSI(e.pw, 'W', 3)}</span></div>`;
    }
    html += `<div class="btn-row"><button id="inRot">Rotate</button><button id="inDup">Duplicate</button><button id="inDel">Delete</button></div>`;
    el.innerHTML = html;
    $('#pName').addEventListener('change', (e) => {
      const v = e.target.value.trim();
      if (!v || editor.circuit.components.some(x => x !== c && x.name === v)) { e.target.value = c.name; setMsg('Names must be unique and not empty.'); return; }
      editor.rename(c.id, v);
    });
    $$('input[data-key]', el).forEach(inp => inp.addEventListener('change', () => {
      const p = d.props.find(x => x.key === inp.dataset.key);
      if (p.type === 'bool') { editor.updateProp(c.id, p.key, inp.checked); return; }
      const v = parseSI(inp.value);
      if (!isFinite(v)) { inp.classList.add('bad'); setMsg(`"${inp.value}" is not a number. Try 4.7k, 10u or 2.2meg.`); return; }
      inp.classList.remove('bad'); editor.updateProp(c.id, p.key, v);
    }));
    $('#inRot').onclick = () => editor.rotateSelected(); $('#inDup').onclick = () => { editor.copy(); editor.paste(); }; $('#inDel').onclick = () => editor.deleteSelected();
  }

  /* ---------------- file operations ---------------- */
  let currentNote = '';
  function autosave() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(editor.serialize())); } catch (e) { /* storage unavailable */ }
  }
  function loadExample(id) {
    const ex = EE.buildExample(id); if (!ex) return;
    currentNote = ex.note;
    editor.loadData(ex.data);
    autoTransient(); autoAC(); resetDcRange();
    setMsg(`${ex.title}: ${ex.note}`);
    renderInspector([]);
  }
  function resetDcRange() {
    compile();
    const s = net.elements.find(e => ['vdc', 'idc'].includes(e.type));
    if (s) { $('#dcSrc').value = s.comp.id; const v = Math.abs(s.p.value) || 1; $('#dcStart').value = '0'; $('#dcStop').value = formatSI(v * 2, '').replace(' ', ''); }
  }
  function newCircuit() {
    if (editor.circuit.components.length && !confirm('Discard the current circuit and start a new one?')) return;
    currentNote = ''; editor.loadData({ components: [], wires: [], probes: [] }, true); setMsg('');
  }
  function saveFile() { download('circuit.json', JSON.stringify(editor.serialize(), null, 2), 'application/json'); setMsg('Saved circuit.json to your downloads.'); }
  function openFile(file) {
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const d = JSON.parse(rd.result);
        if (!Array.isArray(d.components) || !Array.isArray(d.wires)) throw new Error('missing components/wires');
        currentNote = ''; editor.loadData(d); autoTransient(); autoAC(); resetDcRange(); setMsg(`Opened ${file.name}.`);
      } catch (e) { setMsg('Could not open file: ' + e.message); alert('That file is not a valid circuit: ' + e.message); }
    };
    rd.readAsText(file);
  }

  /* ---------------- wiring up the page ---------------- */
  function init() {
    buildPalette();
    const exSel = $('#examples');
    EE.EXAMPLES.forEach(e => { const o = document.createElement('option'); o.value = e.id; o.textContent = e.title; exSel.appendChild(o); });
    exSel.addEventListener('change', () => { if (exSel.value) loadExample(exSel.value); exSel.value = ''; });

    $('#btnNew').onclick = newCircuit;
    $('#btnOpen').onclick = () => $('#fileInput').click();
    $('#fileInput').onchange = (e) => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; };
    $('#btnSave').onclick = saveFile;
    $('#btnPng').onclick = () => { const u = editor.exportPNG(); if (!u) { setMsg('Nothing to export.'); return; } const a = document.createElement('a'); a.href = u; a.download = 'circuit.png'; a.click(); };
    $('#btnUndo').onclick = () => editor.undo(); $('#btnRedo').onclick = () => editor.redo();
    $('#btnSolve').onclick = () => { solveOP(); activateTab('op'); };
    $('#chkAuto').onchange = () => { if ($('#chkAuto').checked) solveOP(); };
    $$('#toolbar [data-tool]').forEach(b => b.onclick = () => editor.setTool(b.dataset.tool));
    $('#btnRotate').onclick = () => (editor.tool === 'place' ? (editor.placeRot = (editor.placeRot + 1) & 3, editor.requestRender()) : editor.rotateSelected());
    $('#btnDelete').onclick = () => editor.deleteSelected();
    $('#btnZoomIn').onclick = () => editor.zoomBy(1.25); $('#btnZoomOut').onclick = () => editor.zoomBy(0.8); $('#btnFit').onclick = () => editor.fit();
    $('#chkValues').onchange = (e) => { editor.showOverlay = e.target.checked; editor.requestRender(); };
    $('#chkGrid').onchange = (e) => { editor.showGrid = e.target.checked; editor.requestRender(); };

    $$('.tabs button').forEach(b => b.onclick = () => activateTab(b.dataset.tab));
    $('#trAuto').onclick = autoTransient; $('#trRun').onclick = runTran; $('#trCsv').onclick = () => exportCSV('tran');
    $('#acRun').onclick = () => { runAC(); runPhasor(); }; $('#acCsv').onclick = () => exportCSV('ac'); $('#phRun').onclick = runPhasor;
    $('#acScale').onchange = drawAC; $('#acNorm').onchange = drawAC;
    $('#dcRun').onclick = runDC; $('#dcCsv').onclick = () => exportCSV('dc');
    $('#dcSrc').onchange = () => {
      compile(); const s = net.elements.find(e => e.comp.id === $('#dcSrc').value);
      if (s) { const v = Math.abs(s.p.value) || 1; $('#dcStart').value = '0'; $('#dcStop').value = formatSI(v * 2, '').replace(' ', ''); }
    };
    $('#btnCopyNet').onclick = () => { navigator.clipboard && navigator.clipboard.writeText($('#netText').textContent).then(() => setMsg('Netlist copied.'), () => setMsg('Copy failed. Select the text manually.')); };

    // splitter
    const sp = $('#splitter'), dock = $('#dock');
    sp.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const y0 = e.clientY, h0 = dock.offsetHeight;
      const mv = (ev) => { dock.style.height = Math.max(120, Math.min(window.innerHeight - 260, h0 - (ev.clientY - y0))) + 'px'; };
      const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); editor.resize(); };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });

    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveFile(); }
      if (e.key === 'Enter' && e.target.matches && e.target.matches('.controls input')) { const p = e.target.closest('.panel').id; ({ 'tab-tran': runTran, 'tab-ac': () => { runAC(); runPhasor(); }, 'tab-dc': runDC })[p]?.(); }
    });

    // restore previous session or show a starter example
    let restored = false;
    try {
      const s = localStorage.getItem(STORE_KEY);
      if (s) { const d = JSON.parse(s); if (d.components && d.components.length) { editor.loadData(d); autoTransient(); autoAC(); resetDcRange(); restored = true; setMsg('Restored your last circuit.'); } }
    } catch (e) { /* ignore corrupt storage */ }
    if (!restored) loadExample('rc');
    renderInspector([]);
    $('#btnUndo').disabled = !editor.canUndo(); $('#btnRedo').disabled = !editor.canRedo();
  }

  function activateTab(id) {
    $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
    $$('.panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + id));
    requestAnimationFrame(() => { trChart.draw(); dcChart.draw(); acMag.draw(); acPhase.draw(); });
  }

  // test hook for automated checks
  EE.app = { editor, solveOP, runTran, runAC, runDC, runPhasor, loadExample, activateTab, getState: () => ({ net, op, tran, acRes, dcRes }) };

  init();
})();
