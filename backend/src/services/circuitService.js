import { HttpError } from '../http/HttpError.js';
import { CircuitRepository } from '../repositories/circuitRepository.js';
import { validateCircuit } from '../validation/circuitSchema.js';

function parsePayload(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw HttpError.badRequest('Body must be a JSON object');
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 80) throw HttpError.badRequest('name must be 1 to 80 characters');
  return { name, circuit: validateCircuit(body.circuit) };
}

/** Use cases for saved circuits. */
export function createCircuitService(repository) {
  const getOrThrow = async (id) => {
    const record = await repository.get(id);
    if (!record) throw HttpError.notFound(`Circuit ${id} not found`);
    return record;
  };
  return {
    list: () => repository.list(),
    get: getOrThrow,
    create: (body) => repository.create(parsePayload(body)),
    async update(id, body) {
      const record = await repository.update(id, parsePayload(body));
      if (!record) throw HttpError.notFound(`Circuit ${id} not found`);
      return record;
    },
    async remove(id) {
      if (!(await repository.remove(id))) throw HttpError.notFound(`Circuit ${id} not found`);
    },
  };
}
