/* Minimal canvas line chart with linear/log x axis, two y axes and hover readout. */
(function () {
  'use strict';
  const EE = (globalThis.EE = globalThis.EE || {});

  const COLORS = ['#58a6ff', '#f78166', '#3fb950', '#d29922', '#bc8cff', '#39c5cf', '#ff7b72', '#a5d6ff', '#ffa657', '#7ee787'];

  function niceStep(raw) {
    const e = Math.floor(Math.log10(raw)), f = raw / Math.pow(10, e);
    const n = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
    return n * Math.pow(10, e);
  }
  function ticks(min, max, count) {
    const step = niceStep((max - min) / count);
    const out = [];
    for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return out;
  }

  class Chart {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.data = null;
      this.hoverX = null;
      canvas.addEventListener('mousemove', (e) => {
        const r = canvas.getBoundingClientRect();
        this.hoverX = e.clientX - r.left; this.draw();
      });
      canvas.addEventListener('mouseleave', () => { this.hoverX = null; this.draw(); });
      if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.draw()).observe(canvas);
    }

    /** data: {x, xLog, xFmt, xLabel, series:[{name,color,y,axis,dash}], axes:[{fmt,label}]} */
    setData(data) { this.data = data; this.draw(); }

    draw() {
      const cv = this.canvas, ctx = this.ctx;
      const dpr = window.devicePixelRatio || 1;
      const W = cv.clientWidth, H = cv.clientHeight;
      if (!W || !H) return;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const d = this.data;
      ctx.font = '11px ui-monospace, Menlo, Consolas, monospace';
      if (!d || !d.series.length || !d.x.length) {
        ctx.fillStyle = '#6e7681'; ctx.textAlign = 'center';
        ctx.fillText(d && d.empty ? d.empty : 'No data. Run the analysis and select signals.', W / 2, H / 2);
        return;
      }
      const hasAxis1 = d.series.some(s => s.axis === 1);
      const m = { l: 62, r: hasAxis1 ? 62 : 24, t: 12, b: 26 };
      const pw = W - m.l - m.r, ph = H - m.t - m.b;
      if (pw < 20 || ph < 20) return;
      const xs = d.x, n = xs.length;
      const tx = d.xLog ? Math.log10 : (v) => v;
      let x0 = tx(xs[0]), x1 = tx(xs[n - 1]);
      if (x1 === x0) x1 = x0 + 1;
      const X = (v) => m.l + ((tx(v) - x0) / (x1 - x0)) * pw;

      const ranges = [null, null];
      for (const s of d.series) {
        const a = s.axis || 0;
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < n; i++) { const v = s.y[i]; if (isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
        if (!isFinite(lo)) continue;
        const r = ranges[a] || (ranges[a] = [Infinity, -Infinity]);
        r[0] = Math.min(r[0], lo); r[1] = Math.max(r[1], hi);
      }
      ranges.forEach((r) => {
        if (!r) return;
        if (r[1] - r[0] < 1e-12 * Math.max(1, Math.abs(r[1]))) { const c = r[0]; const e = Math.abs(c) * 0.1 || 1; r[0] = c - e; r[1] = c + e; }
        const pad = (r[1] - r[0]) * 0.06; r[0] -= pad; r[1] += pad;
      });
      const Y = (v, a) => { const r = ranges[a] || [0, 1]; return m.t + (1 - (v - r[0]) / (r[1] - r[0])) * ph; };

      // grid + y ticks
      ctx.lineWidth = 1; ctx.textBaseline = 'middle';
      for (let a = 0; a < 2; a++) {
        const r = ranges[a]; if (!r) continue;
        const fmt = (d.axes && d.axes[a] && d.axes[a].fmt) || ((v) => EE.formatSI(v));
        for (const t of ticks(r[0], r[1], Math.max(2, Math.floor(ph / 40)))) {
          const y = Y(t, a);
          if (a === 0) { ctx.strokeStyle = '#21262d'; ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(m.l + pw, y); ctx.stroke(); }
          ctx.fillStyle = '#8b949e'; ctx.textAlign = a === 0 ? 'right' : 'left';
          ctx.fillText(fmt(t), a === 0 ? m.l - 6 : m.l + pw + 6, y);
        }
      }
      // x ticks
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const xfmt = d.xFmt || ((v) => EE.formatSI(v));
      let xt = [];
      if (d.xLog) { for (let e = Math.ceil(x0 - 1e-9); e <= x1 + 1e-9; e++) xt.push(Math.pow(10, e)); }
      else xt = ticks(xs[0], xs[n - 1], Math.max(2, Math.floor(pw / 90)));
      for (const t of xt) {
        const x = X(t);
        if (x < m.l - 1 || x > m.l + pw + 1) continue;
        ctx.strokeStyle = '#21262d'; ctx.beginPath(); ctx.moveTo(x, m.t); ctx.lineTo(x, m.t + ph); ctx.stroke();
        ctx.fillStyle = '#8b949e'; ctx.fillText(xfmt(t), x, m.t + ph + 6);
      }
      ctx.strokeStyle = '#30363d'; ctx.strokeRect(m.l, m.t, pw, ph);

      // series
      ctx.save();
      ctx.beginPath(); ctx.rect(m.l, m.t, pw, ph); ctx.clip();
      for (const s of d.series) {
        const a = s.axis || 0;
        ctx.strokeStyle = s.color; ctx.lineWidth = 1.6; ctx.setLineDash(s.dash || []);
        ctx.beginPath();
        let started = false;
        const dense = n > pw * 3;
        let curPx = null, mn = 0, mx = 0, first = 0, last = 0;
        const flush = () => {
          if (curPx === null) return;
          for (const v of [first, mn, mx, last]) { const y = Y(v, a); if (!started) { ctx.moveTo(curPx, y); started = true; } else ctx.lineTo(curPx, y); }
        };
        for (let i = 0; i < n; i++) {
          const v = s.y[i];
          if (!isFinite(v)) { flush(); curPx = null; started = false; continue; }
          if (!dense) {
            const px = X(xs[i]), py = Y(v, a);
            if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
          } else {
            const px = Math.floor(X(xs[i]));
            if (px !== curPx) { flush(); curPx = px; mn = mx = first = last = v; }
            else { if (v < mn) mn = v; if (v > mx) mx = v; last = v; }
          }
        }
        if (dense) flush();
        ctx.stroke();
      }
      ctx.restore(); ctx.setLineDash([]);

      // hover readout
      if (this.hoverX !== null && this.hoverX >= m.l && this.hoverX <= m.l + pw) {
        const target = x0 + ((this.hoverX - m.l) / pw) * (x1 - x0);
        let lo = 0, hi = n - 1;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tx(xs[mid]) < target) lo = mid; else hi = mid; }
        const idx = Math.abs(tx(xs[lo]) - target) < Math.abs(tx(xs[hi]) - target) ? lo : hi;
        const cx = X(xs[idx]);
        ctx.strokeStyle = '#8b949e'; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(cx, m.t); ctx.lineTo(cx, m.t + ph); ctx.stroke(); ctx.setLineDash([]);
        const lines = [`${d.xLabel || 'x'} = ${xfmt(xs[idx])}`];
        for (const s of d.series) {
          const fmt = (d.axes && d.axes[s.axis || 0] && d.axes[s.axis || 0].fmt) || ((v) => EE.formatSI(v));
          const v = s.y[idx];
          lines.push(`${s.name} = ${isFinite(v) ? fmt(v) : '–'}`);
          if (isFinite(v)) { ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(cx, Y(v, s.axis || 0), 3.5, 0, Math.PI * 2); ctx.fill(); }
        }
        const shown = lines.slice(0, 9);
        const bw = Math.max(...shown.map(l => ctx.measureText(l).width)) + 14, bh = shown.length * 15 + 8;
        let bx = cx + 12; if (bx + bw > m.l + pw) bx = cx - 12 - bw;
        ctx.fillStyle = 'rgba(22,27,34,0.94)'; ctx.strokeStyle = '#30363d';
        ctx.fillRect(bx, m.t + 6, bw, bh); ctx.strokeRect(bx, m.t + 6, bw, bh);
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        shown.forEach((l, i) => { ctx.fillStyle = i === 0 ? '#c9d1d9' : d.series[i - 1].color; ctx.fillText(l, bx + 7, m.t + 6 + 12 + i * 15); });
      }
      if (d.axes && d.axes[0] && d.axes[0].label) {
        ctx.save(); ctx.translate(12, m.t + ph / 2); ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = '#6e7681'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(d.axes[0].label, 0, 0); ctx.restore();
      }
    }
  }

  EE.Chart = Chart;
  EE.PLOT_COLORS = COLORS;
})();
