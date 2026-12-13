/** Suggested analysis ranges derived from the circuit, used by the UI's "Auto range" buttons. */
export function analysisHints(net) {
  let fmin = Infinity;
  let rsum = 0;
  let rmin = Infinity;
  let tau = 0;
  for (const el of net.elements) {
    if ((el.type === 'vac' || el.type === 'vpulse') && el.p.freq > 0) fmin = Math.min(fmin, el.p.freq);
    if (el.type === 'resistor') { rsum += el.p.value; rmin = Math.min(rmin, el.p.value); }
  }
  for (const el of net.elements) {
    if (el.type === 'capacitor') tau = Math.max(tau, el.p.value * Math.max(rsum, 1));
    if (el.type === 'inductor') tau = Math.max(tau, el.p.value / Math.max(Number.isFinite(rmin) ? rmin : 1, 1e-3));
  }
  const sourceFreq = Number.isFinite(fmin) ? fmin : 1000;
  let transientStop = 0.01;
  if (Number.isFinite(fmin)) transientStop = 5 / fmin;
  else if (tau > 0) transientStop = 5 * tau;
  return { transientStop, acStart: sourceFreq / 100, acStop: sourceFreq * 100, sourceFrequency: sourceFreq };
}
