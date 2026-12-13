import { formatSI } from '/shared/units.js';

/** Short value text drawn under a part, e.g. "4.7 kΩ". */
export function valueLabel(c) {
  const p = c.props;
  switch (c.type) {
    case 'resistor': return formatSI(p.value, 'Ω');
    case 'capacitor': return formatSI(p.value, 'F');
    case 'inductor': return formatSI(p.value, 'H');
    case 'vdc': return formatSI(p.value, 'V');
    case 'vac': return `${formatSI(p.amp, 'V')} ${formatSI(p.freq, 'Hz')}`;
    case 'vpulse': return `${formatSI(p.v1, 'V')}…${formatSI(p.v2, 'V')} ${formatSI(p.freq, 'Hz')}`;
    case 'idc': return formatSI(p.value, 'A');
    case 'zener': return formatSI(p.vz, 'V');
    case 'switch': return p.closed ? 'closed' : 'open';
    case 'opamp': return `±${formatSI(p.vsat, 'V')}`;
    default: return '';
  }
}
