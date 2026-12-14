export const VT = 0.025852;          // thermal voltage at 300 K (V)
export const GMIN = 1e-12;           // shunt conductance on every node (S)
export const OPAMP_GAIN = 1e6;       // open-loop gain of the ideal op-amp
export const ZENER_TEST_CURRENT = 5e-3;
export const PIVOT_MIN = 1e-13;
export const TWO_PI = Math.PI * 2;

/** Element types that add a branch-current unknown to the MNA system. */
export const BRANCH_TYPES = new Set(['vdc', 'vac', 'vpulse', 'inductor', 'opamp']);
export const DIODE_TYPES = new Set(['diode', 'led', 'zener']);
export const VSOURCE_TYPES = new Set(['vdc', 'vac', 'vpulse']);

export const SINGULAR_MESSAGE =
  'The circuit equations are singular. Look for a loop made only of voltage sources and inductors, ' +
  'a shorted voltage source, or a diode connected straight across a voltage source with no series resistance.';

/** Smallest resistance used anywhere in the solver (ohms). */
export const MIN_RESISTANCE = 1e-9;
