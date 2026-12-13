/**
 * Data-only description of every part: pins, geometry and editable properties.
 * Drawing code lives in the frontend, simulation code in the backend.
 * Terminal and bounds units: terminals in grid units, bounds in pixels (local, unrotated).
 */

const num = (key, label, unit, def) => ({ key, label, unit, def, type: 'number' });
const bool = (key, label, def) => ({ key, label, def, type: 'bool' });

const two = { terminals: [[0, 0], [4, 0]], bounds: [0, -16, 80, 16] };

export const COMPONENT_SPECS = {
  resistor: {
    ...two, label: 'Resistor', prefix: 'R', pins: ['1', '2'], category: 'Passive',
    props: [num('value', 'Resistance', 'Ω', 1000)],
  },
  capacitor: {
    ...two, label: 'Capacitor', prefix: 'C', pins: ['1', '2'], category: 'Passive',
    props: [num('value', 'Capacitance', 'F', 1e-6), num('ic', 'Initial voltage', 'V', 0)],
  },
  inductor: {
    ...two, label: 'Inductor', prefix: 'L', pins: ['1', '2'], category: 'Passive',
    props: [num('value', 'Inductance', 'H', 1e-2), num('ic', 'Initial current', 'A', 0)],
  },
  vdc: {
    ...two, label: 'DC Voltage Source', short: 'DC Voltage', prefix: 'V', pins: ['+', '−'], category: 'Sources',
    props: [num('value', 'Voltage', 'V', 5), num('ac', 'AC magnitude (AC sweep)', 'V', 0)],
  },
  vac: {
    ...two, bounds: [0, -22, 80, 22], label: 'AC Voltage Source (sine)', short: 'AC Voltage', prefix: 'V', pins: ['+', '−'], category: 'Sources',
    props: [num('amp', 'Amplitude (peak)', 'V', 5), num('freq', 'Frequency', 'Hz', 1000),
      num('phase', 'Phase', '°', 0), num('offset', 'DC offset', 'V', 0)],
  },
  vpulse: {
    ...two, bounds: [0, -22, 80, 22], label: 'Pulse / Square Source', short: 'Pulse Source', prefix: 'V', pins: ['+', '−'], category: 'Sources',
    props: [num('v1', 'Low level', 'V', 0), num('v2', 'High level', 'V', 5),
      num('freq', 'Frequency', 'Hz', 1000), num('duty', 'Duty cycle', '%', 50),
      num('ac', 'AC magnitude (AC sweep)', 'V', 0)],
  },
  idc: {
    ...two, bounds: [0, -22, 80, 22], label: 'DC Current Source', short: 'DC Current', prefix: 'I', pins: ['in', 'out'], category: 'Sources',
    props: [num('value', 'Current', 'A', 1e-3)],
  },
  diode: {
    ...two, label: 'Diode', prefix: 'D', pins: ['A', 'K'], category: 'Semiconductors',
    props: [num('is', 'Saturation current', 'A', 1e-14), num('n', 'Ideality factor', '', 1)],
  },
  led: {
    ...two, bounds: [0, -32, 80, 16], label: 'LED', prefix: 'D', pins: ['A', 'K'], category: 'Semiconductors',
    props: [num('is', 'Saturation current', 'A', 1e-18), num('n', 'Ideality factor', '', 2)],
  },
  zener: {
    ...two, label: 'Zener Diode', prefix: 'D', pins: ['A', 'K'], category: 'Semiconductors',
    props: [num('vz', 'Zener voltage', 'V', 5.1), num('is', 'Saturation current', 'A', 1e-14), num('n', 'Ideality factor', '', 1)],
  },
  opamp: {
    label: 'Op-Amp (ideal, with rails)', short: 'Op-Amp', prefix: 'U', pins: ['−', '+', 'OUT'], category: 'Active',
    terminals: [[0, -1], [0, 1], [4, 0]], bounds: [0, -40, 80, 40],
    props: [num('vsat', 'Output saturation (±)', 'V', 15)],
  },
  switch: {
    ...two, bounds: [0, -26, 80, 12], label: 'Switch (SPST)', prefix: 'S', pins: ['1', '2'], category: 'Other',
    props: [bool('closed', 'Closed', true)],
  },
  ground: {
    label: 'Ground', prefix: 'GND', pins: ['G'], category: 'Other', noLabel: true,
    terminals: [[0, 0]], bounds: [-16, -4, 16, 30], props: [],
  },
};

/** Palette order. */
export const CATEGORY_ORDER = ['Passive', 'Sources', 'Semiconductors', 'Active', 'Other'];

/** True only for real part types (rejects inherited keys such as "constructor"). */
export function isComponentType(type) {
  return typeof type === 'string' && Object.hasOwn(COMPONENT_SPECS, type);
}

/** Part names: letters, digits and underscore, starting with a letter. Safe as SPICE tokens. */
export const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;

export function componentTypes() {
  return Object.keys(COMPONENT_SPECS);
}

/** Builds a new component with default property values. */
export function createComponent(type, x, y, rot = 0, props = {}) {
  const spec = isComponentType(type) ? COMPONENT_SPECS[type] : null;
  if (!spec) throw new Error(`Unknown component type: ${type}`);
  const p = {};
  for (const pr of spec.props) p[pr.key] = pr.def;
  return { type, x, y, rot, name: '', props: { ...p, ...props } };
}
