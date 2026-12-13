import { HttpError } from '../http/HttpError.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const SIM_LIMITS = Object.freeze({
  maxTransientSteps: 50_000,
  maxDcPoints: 20_000,
  maxAcPoints: 5_000,
  maxWork: 4e9,           // ~ N^3/3 flops summed over all solves
});

function asObject(o) {
  if (o === undefined || o === null) return {};
  if (typeof o !== 'object' || Array.isArray(o)) throw HttpError.badRequest('options must be an object');
  return o;
}

function collect(fn) {
  const problems = [];
  fn((m) => problems.push(m));
  if (problems.length) throw HttpError.badRequest('Invalid simulation options', problems);
}

export function validateTransientOptions(raw) {
  const o = asObject(raw);
  const out = { tstop: o.tstop, steps: o.steps, method: o.method ?? 'trap', uic: o.uic ?? true };
  collect((fail) => {
    if (!isNum(out.tstop) || out.tstop <= 0 || out.tstop > 1e4) fail('tstop must be a number in (0, 10000] seconds');
    if (!Number.isInteger(out.steps) || out.steps < 10 || out.steps > SIM_LIMITS.maxTransientSteps) fail(`steps must be an integer from 10 to ${SIM_LIMITS.maxTransientSteps}`);
    if (!['trap', 'be'].includes(out.method)) fail('method must be "trap" or "be"');
    if (typeof out.uic !== 'boolean') fail('uic must be true or false');
  });
  return out;
}

export function validateAcOptions(raw) {
  const o = asObject(raw);
  const out = { start: o.start, stop: o.stop, pointsPerDecade: o.pointsPerDecade ?? 40 };
  collect((fail) => {
    if (!isNum(out.start) || out.start < 1e-3) fail('start must be a frequency of at least 0.001 Hz');
    if (!isNum(out.stop) || out.stop > 1e12) fail('stop must be a frequency of at most 1e12 Hz');
    if (isNum(out.start) && isNum(out.stop) && out.stop <= out.start) fail('stop must be greater than start');
    if (!Number.isInteger(out.pointsPerDecade) || out.pointsPerDecade < 2 || out.pointsPerDecade > 500) fail('pointsPerDecade must be an integer from 2 to 500');
    if (isNum(out.start) && isNum(out.stop) && out.stop > out.start
      && Math.log10(out.stop / out.start) * out.pointsPerDecade > SIM_LIMITS.maxAcPoints) fail(`the sweep would exceed ${SIM_LIMITS.maxAcPoints} frequency points`);
  });
  return out;
}

export function validateDcSweepOptions(raw) {
  const o = asObject(raw);
  const out = { sourceId: o.sourceId, start: o.start, stop: o.stop, points: o.points ?? 101 };
  collect((fail) => {
    if (typeof out.sourceId !== 'string' || !out.sourceId) fail('sourceId must be the id of a DC voltage or current source');
    if (!isNum(out.start) || !isNum(out.stop) || out.start === out.stop) fail('start and stop must be different finite numbers');
    if (!Number.isInteger(out.points) || out.points < 2 || out.points > SIM_LIMITS.maxDcPoints) fail(`points must be an integer from 2 to ${SIM_LIMITS.maxDcPoints}`);
  });
  return out;
}
