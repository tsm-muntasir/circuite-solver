import { HttpError } from '../http/HttpError.js';
import { Reply } from '../http/respond.js';
import { Router } from '../http/Router.js';
import { getExample, listExamples } from '../examples/index.js';
import { validateCircuit } from '../validation/circuitSchema.js';
import {
  validateAcOptions, validateDcSweepOptions, validateTransientOptions,
} from '../validation/simulationOptions.js';

const requireObject = (body) => {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw HttpError.badRequest('Body must be a JSON object');
  return body;
};

/**
 * Declares the REST API. A handler receives { params, body } and returns
 * either a value (sent as 200 JSON) or a Reply for another status.
 */
export function createRouter({ circuitService, simulationService }) {
  const router = new Router();
  const simulate = (run, validateOptions) => ({ body }) => {
    const b = requireObject(body);
    const circuit = validateCircuit(b.circuit);
    return run(circuit, validateOptions ? validateOptions(b.options) : undefined);
  };

  router.get('/api/health', () => ({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) }));

  router.get('/api/examples', () => listExamples());
  router.get('/api/examples/:id', ({ params }) => {
    const ex = getExample(params.id);
    if (!ex) throw HttpError.notFound(`Example "${params.id}" not found`);
    return ex;
  });

  router.get('/api/circuits', () => circuitService.list());
  router.post('/api/circuits', async ({ body }) => new Reply(201, await circuitService.create(body)));
  router.get('/api/circuits/:id', ({ params }) => circuitService.get(params.id));
  router.put('/api/circuits/:id', ({ params, body }) => circuitService.update(params.id, body));
  router.delete('/api/circuits/:id', async ({ params }) => {
    await circuitService.remove(params.id);
    return new Reply(204);
  });

  router.post('/api/simulations/check', simulate((c) => simulationService.check(c)));
  router.post('/api/simulations/operating-point', simulate((c) => simulationService.operatingPoint(c)));
  router.post('/api/simulations/transient', simulate((c, o) => simulationService.transient(c, o), validateTransientOptions));
  router.post('/api/simulations/ac', simulate((c, o) => simulationService.acSweep(c, o), validateAcOptions));
  router.post('/api/simulations/dc-sweep', simulate((c, o) => simulationService.dcSweep(c, o), validateDcSweepOptions));
  router.post('/api/netlist/spice', simulate((c) => simulationService.netlist(c)));

  return router;
}
