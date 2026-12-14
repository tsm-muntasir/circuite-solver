import { TWO_PI } from '../constants.js';

/** Source value at time t. t = null means the DC (operating point) value. */
export function sourceValue(comp, t) {
  const p = comp.props;
  switch (comp.type) {
    case 'vdc':
    case 'idc':
      return p.value;
    case 'vac':
      return t == null
        ? p.offset
        : p.offset + p.amp * Math.sin(TWO_PI * p.freq * t + (p.phase * Math.PI) / 180);
    case 'vpulse': {
      if (t == null) return p.v1;
      const phase = (t * p.freq + 1e-9) % 1;
      return phase < Math.min(Math.max(p.duty / 100, 0), 1) ? p.v2 : p.v1;
    }
    default:
      return 0;
  }
}

/** Small-signal magnitude of a voltage source for AC analysis. */
export function acMagnitude(el) {
  if (el.type === 'vac') return el.p.amp;
  if (el.type === 'vdc' || el.type === 'vpulse') return el.p.ac || 0;
  return 0;
}
