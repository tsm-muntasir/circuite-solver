/** Frequency-response helpers for the AC panel. */

/** Removes ±360° jumps so phase plots stay continuous. */
export function unwrapPhase(deg) {
  const out = new Array(deg.length);
  let offset = 0;
  for (let i = 0; i < deg.length; i++) {
    if (i) {
      const d = deg[i] - deg[i - 1];
      if (d > 180) offset -= 360; else if (d < -180) offset += 360;
    }
    out[i] = deg[i] + offset;
  }
  return out;
}

/** Peak and -3 dB crossings of a magnitude response given in dB. */
export function bodeMetrics(freqs, db) {
  let peak = -Infinity;
  let peakIndex = 0;
  for (let i = 0; i < db.length; i++) if (Number.isFinite(db[i]) && db[i] > peak) { peak = db[i]; peakIndex = i; }
  if (!Number.isFinite(peak)) return null;
  const target = peak - 3.0103;
  const cross = [];
  for (let i = 1; i < db.length; i++) {
    const a = db[i - 1] - target;
    const b = db[i] - target;
    if (Number.isFinite(a) && Number.isFinite(b) && a * b < 0) {
      const f = a / (a - b);
      cross.push(Math.exp(Math.log(freqs[i - 1]) + f * (Math.log(freqs[i]) - Math.log(freqs[i - 1]))));
    }
  }
  return { peakDb: peak, peakFreq: freqs[peakIndex], cross };
}
