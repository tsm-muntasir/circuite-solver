import { HttpError } from '../http/HttpError.js';
import { SIM_LIMITS } from '../validation/simulationOptions.js';
import { acSweep, logSpace } from '../simulation/analyses/acSweep.js';
import { dcSweep } from '../simulation/analyses/dcSweep.js';
import { analysisHints } from '../simulation/analyses/hints.js';
import { operatingPoint } from '../simulation/analyses/operatingPoint.js';
import { transient } from '../simulation/analyses/transient.js';
import { BRANCH_TYPES } from '../simulation/constants.js';
import { buildNetlist, describeNetlist } from '../simulation/netlist.js';
import { toSpice } from './spiceExporter.js';

/** Typed array -> plain array with 9 significant digits (keeps payloads small). */
const compact = (arr) => Array.from(arr, (v) => (Number.isFinite(v) ? Number(v.toPrecision(9)) : null));
const compactAll = (list) => list.map(compact);

/** Builds the netlist or throws 422 with every diagnostic. */
function compile(circuit) {
  const net = buildNetlist(circuit);
  if (net.errors.length) {
    throw HttpError.unprocessable('CIRCUIT_INVALID', net.errors[0], { errors: net.errors, warnings: net.warnings });
  }
  return net;
}

function envelope(net, circuit, result) {
  return {
    meta: describeNetlist(net, circuit.probes),
    hints: analysisHints(net),
    warnings: net.warnings,
    result,
  };
}

function ensureOk(r, net) {
  if (!r.ok) throw HttpError.unprocessable('SIMULATION_FAILED', r.error, { warnings: net.warnings });
  return r;
}

/** Rough cost of `solves` dense solves for this netlist; refuses requests that would block the server. */
function guardWork(net, solves) {
  const branches = net.elements.filter((e) => BRANCH_TYPES.has(e.type)).length;
  const n = net.nodeCount - 1 + branches;
  const work = (n ** 3 / 3 + n * n) * solves;
  if (work > SIM_LIMITS.maxWork) {
    throw HttpError.unprocessable('TOO_EXPENSIVE', 'This analysis is too large. Reduce the steps/points or simplify the circuit.');
  }
}

export const simulationService = {
  operatingPoint(circuit) {
    const net = compile(circuit);
    guardWork(net, 60);
    const r = ensureOk(operatingPoint(net), net);
    return envelope(net, circuit, {
      nodeVoltages: compact(r.nodeVoltages),
      elements: r.elements.map((e) => ({ index: e.index, v: e.v, i: e.i, p: e.p })),
      power: r.power,
    });
  },

  transient(circuit, options) {
    const net = compile(circuit);
    guardWork(net, options.steps * 2);
    const r = ensureOk(transient(net, options), net);
    return envelope(net, circuit, {
      time: compact(r.time), voltages: compactAll(r.voltages), currents: compactAll(r.currents),
    });
  },

  dcSweep(circuit, options) {
    const net = compile(circuit);
    const src = net.elements.find((e) => e.id === options.sourceId);
    if (!src || !['vdc', 'idc'].includes(src.type)) {
      throw HttpError.badRequest('sourceId must be the id of a DC voltage or current source in this circuit');
    }
    guardWork(net, options.points * 2);
    const r = ensureOk(dcSweep(net, options), net);
    return envelope(net, circuit, {
      source: { id: src.id, name: src.name, unit: src.type === 'idc' ? 'A' : 'V' },
      x: compact(r.x), voltages: compactAll(r.voltages), currents: compactAll(r.currents), failedPoints: r.failedPoints,
    });
  },

  acSweep(circuit, options) {
    const net = compile(circuit);
    const freqs = options.frequencies
      ? Float64Array.from(options.frequencies)
      : logSpace(options.start, options.stop, options.pointsPerDecade);
    guardWork(net, freqs.length * 4 + 60);
    const r = ensureOk(acSweep(net, freqs), net);
    const pair = (p) => ({ re: compactAll(p.re), im: compactAll(p.im) });
    return envelope(net, circuit, {
      frequencies: compact(r.frequencies),
      voltages: pair(r.voltages),
      elementVoltages: pair(r.elementVoltages),
      elementCurrents: pair(r.elementCurrents),
      acSources: r.acSources,
    });
  },

  netlist(circuit) {
    const net = compile(circuit);
    return { netlist: toSpice(net), warnings: net.warnings };
  },

  /** Diagnostics only: no solve. Used for the live problem banner. */
  check(circuit) {
    const net = buildNetlist(circuit);
    return { errors: net.errors, warnings: net.warnings, meta: describeNetlist(net, circuit.probes), hints: net.errors.length ? null : analysisHints(net) };
  },
};
