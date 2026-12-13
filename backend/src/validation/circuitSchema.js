import { COMPONENT_SPECS } from '@circuit-solver/shared/componentSpecs';
import { HttpError } from '../http/HttpError.js';

export const LIMITS = Object.freeze({
  components: 300,
  wires: 3000,
  probes: 50,
  coordinate: 2000,       // grid units, either axis
  wireLength: 500,        // grid units
  propMagnitude: 1e15,
  nameLength: 24,
});

const ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCoord = (v) => Number.isInteger(v) && Math.abs(v) <= LIMITS.coordinate;

/**
 * Validates and normalises a schematic received over the wire.
 * Unknown properties are dropped, missing ones take spec defaults.
 * Throws HttpError 400 listing up to 20 problems.
 */
export function validateCircuit(input) {
  const problems = [];
  const fail = (m) => { if (problems.length < 20) problems.push(m); };

  if (!isObject(input)) throw HttpError.badRequest('circuit must be an object');
  const rawComps = input.components ?? [];
  const rawWires = input.wires ?? [];
  const rawProbes = input.probes ?? [];
  if (!Array.isArray(rawComps) || !Array.isArray(rawWires) || !Array.isArray(rawProbes)) {
    throw HttpError.badRequest('circuit.components, circuit.wires and circuit.probes must be arrays');
  }
  if (rawComps.length > LIMITS.components) fail(`at most ${LIMITS.components} components are allowed`);
  if (rawWires.length > LIMITS.wires) fail(`at most ${LIMITS.wires} wires are allowed`);
  if (rawProbes.length > LIMITS.probes) fail(`at most ${LIMITS.probes} probes are allowed`);
  if (problems.length) throw HttpError.badRequest('Circuit is too large', problems);

  const ids = new Set();
  const names = new Set();
  const components = rawComps.map((c, i) => {
    const at = `components[${i}]`;
    if (!isObject(c)) { fail(`${at} must be an object`); return null; }
    const spec = COMPONENT_SPECS[c.type];
    if (!spec) { fail(`${at}.type "${String(c.type).slice(0, 30)}" is not a known component`); return null; }
    if (typeof c.id !== 'string' || !ID_PATTERN.test(c.id)) fail(`${at}.id must match ${ID_PATTERN}`);
    else if (ids.has(c.id)) fail(`${at}.id "${c.id}" is duplicated`);
    else ids.add(c.id);
    if (!isCoord(c.x) || !isCoord(c.y)) fail(`${at}.x and .y must be integers within ±${LIMITS.coordinate}`);
    if (!Number.isInteger(c.rot) || c.rot < 0 || c.rot > 3) fail(`${at}.rot must be an integer 0-3`);
    let name = typeof c.name === 'string' ? c.name.trim() : '';
    if (name.length > LIMITS.nameLength) { fail(`${at}.name is longer than ${LIMITS.nameLength} characters`); name = name.slice(0, LIMITS.nameLength); }
    if (!name) name = `${spec.prefix}${i + 1}`;
    if (names.has(name)) fail(`${at}.name "${name}" is not unique`);
    names.add(name);
    const given = isObject(c.props) ? c.props : {};
    const props = {};
    for (const p of spec.props) {
      const v = given[p.key] === undefined ? p.def : given[p.key];
      if (p.type === 'bool') {
        if (typeof v !== 'boolean') fail(`${at}.props.${p.key} must be true or false`);
        props[p.key] = v === true;
      } else {
        if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > LIMITS.propMagnitude) fail(`${at}.props.${p.key} must be a finite number`);
        props[p.key] = Number.isFinite(v) ? v : p.def;
      }
    }
    return { id: c.id, type: c.type, x: c.x, y: c.y, rot: c.rot, name, props };
  });

  const wires = rawWires.map((w, i) => {
    const at = `wires[${i}]`;
    if (!isObject(w)) { fail(`${at} must be an object`); return null; }
    const { x1, y1, x2, y2 } = w;
    if (![x1, y1, x2, y2].every(isCoord)) { fail(`${at} coordinates must be integers within ±${LIMITS.coordinate}`); return null; }
    if (x1 !== x2 && y1 !== y2) { fail(`${at} must be horizontal or vertical`); return null; }
    if (Math.abs(x2 - x1) + Math.abs(y2 - y1) > LIMITS.wireLength) { fail(`${at} is longer than ${LIMITS.wireLength} grid units`); return null; }
    return { id: typeof w.id === 'string' && ID_PATTERN.test(w.id) ? w.id : `w${i}`, x1, y1, x2, y2 };
  });

  const probes = rawProbes.map((p, i) => {
    const at = `probes[${i}]`;
    if (!isObject(p)) { fail(`${at} must be an object`); return null; }
    if (!isCoord(p.x) || !isCoord(p.y)) { fail(`${at} coordinates must be integers within ±${LIMITS.coordinate}`); return null; }
    const label = typeof p.label === 'string' ? p.label.trim().slice(0, LIMITS.nameLength) : '';
    return { id: typeof p.id === 'string' && ID_PATTERN.test(p.id) ? p.id : `p${i}`, x: p.x, y: p.y, label: label || `P${i + 1}` };
  });

  if (problems.length) throw HttpError.badRequest('Invalid circuit', problems);
  return { components, wires, probes };
}
