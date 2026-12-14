import { GMIN, VT, ZENER_TEST_CURRENT } from '../constants.js';

/** Builds the Shockley model parameters for a diode, LED or Zener element. */
export function createDiodeModel(el) {
  const nvt = el.p.n * VT;
  const is = el.p.is;
  const zener = el.type === 'zener';
  return {
    is,
    nvt,
    vcrit: nvt * Math.log(nvt / (Math.SQRT2 * is)),
    zener,
    // Reverse knee chosen so the Zener conducts ZENER_TEST_CURRENT at -vz.
    vk: zener ? el.p.vz - nvt * Math.log(ZENER_TEST_CURRENT / is) : 0,
  };
}

/** SPICE junction voltage limiting; keeps Newton steps from overflowing exp(). */
export function pnjlim(vnew, vold, vt, vcrit) {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      vnew = arg > 0 ? vold + vt * Math.log(arg) : vcrit;
    } else {
      vnew = vt * Math.log(vnew / vt);
    }
  }
  return vnew;
}

export function limitDiode(m, v, vold) {
  if (m.zener && v < -m.vk) {
    const vr = pnjlim(-v - m.vk, -vold - m.vk, m.nvt, m.vcrit);
    return -vr - m.vk;
  }
  return pnjlim(v, vold, m.nvt, m.vcrit);
}

/** Returns current and small-signal conductance at junction voltage v. */
export function diodeEval(m, v) {
  const e = Math.exp(Math.min(v / m.nvt, 80));
  let i = m.is * (e - 1);
  let g = (m.is * e) / m.nvt;
  if (m.zener) {
    const er = Math.exp(Math.min((-v - m.vk) / m.nvt, 80));
    i -= m.is * (er - 1);
    g += (m.is * er) / m.nvt;
  }
  return { i: i + GMIN * v, g: g + GMIN };
}
