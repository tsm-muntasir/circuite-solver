import { COMPONENT_SPECS } from '@circuit-solver/shared/componentSpecs';
import { terminalPoints, wirePoints } from '@circuit-solver/shared/geometry';
import { DIODE_TYPES } from './constants.js';

class UnionFind {
  constructor() { this.parent = new Map(); }

  find(k) {
    const p = this.parent;
    if (!p.has(k)) { p.set(k, k); return k; }
    let r = k;
    while (p.get(r) !== r) r = p.get(r);
    while (p.get(k) !== r) { const n = p.get(k); p.set(k, r); k = n; }
    return r;
  }

  union(a, b) {
    a = this.find(a); b = this.find(b);
    if (a !== b) this.parent.set(a, b);
  }

  has(k) { return this.parent.has(k); }
}

const key = (x, y) => `${x},${y}`;

/**
 * Turns a schematic (components + wires) into electrical nets and elements.
 * Wires connect every grid point they cover; terminals sharing a point are joined.
 * Net 0 is ground. Returns diagnostics instead of throwing so the UI can show them.
 */
export function buildNetlist(circuit) {
  const errors = [];
  const warnings = [];
  const comps = circuit.components;
  if (!comps.length) errors.push('The schematic is empty. Place some components first.');

  const uf = new UnionFind();
  for (const w of circuit.wires) {
    let prev = null;
    for (const [x, y] of wirePoints(w)) {
      const k = key(x, y);
      uf.find(k);
      if (prev) uf.union(prev, k);
      prev = k;
    }
  }
  const terminalKeys = comps.map((c) => terminalPoints(c).map((p) => key(p.x, p.y)));
  terminalKeys.forEach((ks) => ks.forEach((k) => uf.find(k)));

  const groundRoots = new Set();
  comps.forEach((c, i) => { if (c.type === 'ground') groundRoots.add(uf.find(terminalKeys[i][0])); });
  if (comps.length && !groundRoots.size) errors.push('No ground reference. Add a Ground symbol to the circuit.');

  const netOfRoot = new Map();
  const netNames = ['0'];
  const anchors = [null];
  const netFor = (k, anchor) => {
    const r = uf.find(k);
    if (groundRoots.has(r)) return 0;
    if (!netOfRoot.has(r)) {
      netOfRoot.set(r, netNames.length);
      netNames.push(`N${netNames.length}`);
      anchors.push(anchor || null);
    }
    return netOfRoot.get(r);
  };

  const terminalCount = new Map();
  terminalKeys.forEach((ks) => ks.forEach((k) => {
    const r = uf.find(k);
    terminalCount.set(r, (terminalCount.get(r) || 0) + 1);
  }));

  const elements = [];
  comps.forEach((c, i) => {
    if (c.type === 'ground') return;
    const pts = terminalPoints(c);
    const nodes = terminalKeys[i].map((k, t) => netFor(k, pts[t]));
    elements.push({
      index: elements.length, comp: c, id: c.id, type: c.type, name: c.name || c.type,
      nodes, ni: nodes.map((n) => n - 1), p: c.props, k: -1,
    });
    terminalKeys[i].forEach((k, t) => {
      if (terminalCount.get(uf.find(k)) === 1) {
        warnings.push(`${c.name}: pin ${COMPONENT_SPECS[c.type].pins[t]} is not connected to anything.`);
      }
    });
    if (nodes.length === 2 && nodes[0] === nodes[1] && c.type !== 'switch') {
      warnings.push(`${c.name} has both terminals on the same net (it is shorted).`);
    }
  });

  validateValues(elements, errors);

  // Nets that cannot reach ground through any element are undefined.
  const adjacency = Array.from({ length: netNames.length }, () => []);
  for (const el of elements) {
    for (const a of el.nodes) for (const b of el.nodes) if (a !== b) adjacency[a].push(b);
  }
  const seen = new Array(netNames.length).fill(false);
  seen[0] = true;
  const stack = [0];
  while (stack.length) {
    const n = stack.pop();
    for (const m of adjacency[n]) if (!seen[m]) { seen[m] = true; stack.push(m); }
  }
  const floating = netNames.filter((_, i) => !seen[i]);
  if (floating.length) warnings.push(`Nets ${floating.join(', ')} are not connected to ground. Their voltages are undefined.`);

  /** Net index at a grid point, or -1 when nothing is connected there. */
  const netAt = (x, y) => {
    const k = key(x, y);
    if (!uf.has(k)) return -1;
    const r = uf.find(k);
    if (groundRoots.has(r)) return 0;
    return netOfRoot.has(r) ? netOfRoot.get(r) : -1;
  };

  return { errors, warnings, elements, nodeCount: netNames.length, netNames, anchors, netAt };
}

function validateValues(elements, errors) {
  for (const el of elements) {
    const p = el.p;
    const bad = (m) => errors.push(`${el.name}: ${m}`);
    if (['resistor', 'capacitor', 'inductor'].includes(el.type) && !(p.value > 0)) bad('value must be greater than zero.');
    if (DIODE_TYPES.has(el.type) && !(p.is > 0 && p.n > 0)) bad('saturation current and ideality factor must be positive.');
    if (el.type === 'zener' && !(p.vz > 0)) bad('Zener voltage must be positive.');
    if (el.type === 'opamp' && !(p.vsat > 0)) bad('saturation voltage must be positive.');
    if ((el.type === 'vac' || el.type === 'vpulse') && !(p.freq > 0)) bad('frequency must be positive.');
  }
}

/** Serializable description of nets and elements, returned with every simulation result. */
export function describeNetlist(net, probes = []) {
  return {
    nets: net.netNames.map((name, index) => ({ index, name, anchor: net.anchors[index] })),
    elements: net.elements.map((el) => ({
      index: el.index, id: el.id, name: el.name, type: el.type, nodes: el.nodes,
    })),
    probes: probes.map((p) => ({ id: p.id, label: p.label, net: net.netAt(p.x, p.y) })),
  };
}
