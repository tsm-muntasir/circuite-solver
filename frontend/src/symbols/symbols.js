/**
 * Schematic symbols. Each draw function paints in the part's local frame:
 * pin 1 at the origin, the part extending along +x, canvas stroke style already set.
 */
const line = (ctx, pts) => {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
};
const circle = (ctx, x, y, r, fill) => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) ctx.fill(); else ctx.stroke();
};
const polygon = (ctx, pts, fill) => {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  if (fill) ctx.fill(); else ctx.stroke();
};

function diodeBody(ctx) {
  line(ctx, [0, 0, 30, 0]);
  polygon(ctx, [30, -13, 30, 13, 52, 0]);
  line(ctx, [52, -13, 52, 13]);
  line(ctx, [52, 0, 80, 0]);
}

const SYMBOLS = {
  resistor(ctx) {
    line(ctx, [0, 0, 20, 0, 25, -9, 32.5, 9, 40, -9, 47.5, 9, 55, -9, 60, 0, 80, 0]);
  },

  capacitor(ctx) {
    line(ctx, [0, 0, 35, 0]);
    line(ctx, [35, -14, 35, 14]);
    line(ctx, [45, -14, 45, 14]);
    line(ctx, [45, 0, 80, 0]);
  },

  inductor(ctx) {
    line(ctx, [0, 0, 15, 0]);
    ctx.beginPath();
    ctx.moveTo(15, 0);
    for (let i = 0; i < 4; i++) ctx.ellipse(15 + 6.25 + 12.5 * i, 0, 6.25, 9, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    line(ctx, [65, 0, 80, 0]);
  },

  vdc(ctx) {
    line(ctx, [0, 0, 34, 0]);
    line(ctx, [34, -14, 34, 14]);
    ctx.save();
    ctx.lineWidth *= 1.8;
    line(ctx, [46, -8, 46, 8]);
    ctx.restore();
    line(ctx, [46, 0, 80, 0]);
    line(ctx, [20, -10, 28, -10]);
    line(ctx, [24, -14, 24, -6]);
    line(ctx, [52, -10, 60, -10]);
  },

  vac(ctx) {
    line(ctx, [0, 0, 20, 0]);
    line(ctx, [60, 0, 80, 0]);
    circle(ctx, 40, 0, 20);
    ctx.beginPath();
    ctx.moveTo(28, 0);
    for (let x = -12; x <= 12; x++) ctx.lineTo(40 + x, -8 * Math.sin((x / 12) * Math.PI));
    ctx.stroke();
  },

  vpulse(ctx) {
    line(ctx, [0, 0, 20, 0]);
    line(ctx, [60, 0, 80, 0]);
    circle(ctx, 40, 0, 20);
    line(ctx, [27, 6, 27, -6, 40, -6, 40, 6, 53, 6]);
  },

  idc(ctx) {
    line(ctx, [0, 0, 20, 0]);
    line(ctx, [60, 0, 80, 0]);
    circle(ctx, 40, 0, 20);
    line(ctx, [28, 0, 50, 0]);
    polygon(ctx, [54, 0, 45, -5, 45, 5], true);
  },

  diode: diodeBody,

  led(ctx, comp, opts) {
    diodeBody(ctx);
    line(ctx, [46, -18, 58, -30]);
    line(ctx, [52, -30, 58, -30, 58, -24]);
    line(ctx, [56, -14, 68, -26]);
    line(ctx, [62, -26, 68, -26, 68, -20]);
    const current = opts && opts.info ? Math.abs(opts.info.i) : 0;
    if (current > 1e-5) {
      const a = Math.min(1, current / 0.015);
      const g = ctx.createRadialGradient(40, 0, 2, 40, 0, 34);
      g.addColorStop(0, `rgba(255,190,60,${0.75 * a})`);
      g.addColorStop(1, 'rgba(255,190,60,0)');
      ctx.save();
      ctx.fillStyle = g;
      circle(ctx, 40, 0, 34, true);
      ctx.restore();
    }
  },

  zener(ctx) {
    diodeBody(ctx);
    line(ctx, [52, -13, 48, -17]);
    line(ctx, [52, 13, 56, 17]);
  },

  switch(ctx, comp) {
    line(ctx, [0, 0, 20, 0]);
    line(ctx, [60, 0, 80, 0]);
    circle(ctx, 20, 0, 3, true);
    circle(ctx, 60, 0, 3, true);
    if (comp.props.closed) line(ctx, [20, 0, 60, 0]); else line(ctx, [20, 0, 56, -20]);
  },

  opamp(ctx) {
    polygon(ctx, [0, -40, 0, 40, 80, 0]);
    line(ctx, [8, -20, 16, -20]);
    line(ctx, [8, 20, 16, 20]);
    line(ctx, [12, 16, 12, 24]);
  },

  ground(ctx) {
    line(ctx, [0, 0, 0, 14]);
    line(ctx, [-14, 14, 14, 14]);
    line(ctx, [-9, 20, 9, 20]);
    line(ctx, [-4, 26, 4, 26]);
  },
};

export function drawSymbol(ctx, comp, opts = {}) {
  SYMBOLS[comp.type](ctx, comp, opts);
}
