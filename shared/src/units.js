/** SI-prefix formatting and parsing, shared by the UI and the API. */

const PREFIXES = [
  ['T', 1e12], ['G', 1e9], ['M', 1e6], ['k', 1e3], ['', 1],
  ['m', 1e-3], ['µ', 1e-6], ['n', 1e-9], ['p', 1e-12], ['f', 1e-15],
];

export function formatSI(v, unit = '', digits = 3) {
  if (v === undefined || v === null || Number.isNaN(v)) return `– ${unit}`.trim();
  if (!Number.isFinite(v)) return `${v > 0 ? '∞' : '−∞'} ${unit}`.trim();
  if (Math.abs(v) < 1e-15) return `0 ${unit}`.trim();
  const a = Math.abs(v);
  let p = PREFIXES[PREFIXES.length - 1];
  for (const q of PREFIXES) {
    if (a >= q[1] * 0.99995) { p = q; break; }
  }
  const n = +(v / p[1]).toPrecision(digits);
  return `${n} ${p[0]}${unit}`.trim();
}

/** Parses "4.7k", "10u", "2.2meg", "100nF", "5". Returns NaN when invalid. */
export function parseSI(str) {
  if (typeof str === 'number') return str;
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-zA-Zµμ°Ω%]*)/i.exec(String(str));
  if (!m) return NaN;
  const v = parseFloat(m[1]);
  const s = m[2];
  if (!s) return v;
  if (s.toLowerCase().startsWith('meg')) return v * 1e6;
  switch (s[0]) {
    case 'T': case 't': return v * 1e12;
    case 'G': case 'g': return v * 1e9;
    case 'M': return v * 1e6;
    case 'k': case 'K': return v * 1e3;
    case 'm': return v * 1e-3;
    case 'u': case 'µ': case 'μ': return v * 1e-6;
    case 'n': return v * 1e-9;
    case 'p': return v * 1e-12;
    case 'f': return v * 1e-15;
    default: return v;
  }
}
