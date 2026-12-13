import { request } from './http.js';

const post = (path, circuit, options, signal) => request('POST', `/api/simulations/${path}`, { circuit, options }, { signal });

/** Typed wrappers over the REST API. `circuit` is {components, wires, probes}. */
export const api = {
  health: () => request('GET', '/api/health'),

  examples: {
    list: () => request('GET', '/api/examples'),
    get: (id) => request('GET', `/api/examples/${encodeURIComponent(id)}`),
  },

  circuits: {
    list: () => request('GET', '/api/circuits'),
    get: (id) => request('GET', `/api/circuits/${id}`),
    create: (name, circuit) => request('POST', '/api/circuits', { name, circuit }),
    update: (id, name, circuit) => request('PUT', `/api/circuits/${id}`, { name, circuit }),
    remove: (id) => request('DELETE', `/api/circuits/${id}`),
  },

  simulate: {
    check: (circuit, signal) => post('check', circuit, undefined, signal),
    operatingPoint: (circuit, signal) => post('operating-point', circuit, undefined, signal),
    transient: (circuit, options) => post('transient', circuit, options),
    ac: (circuit, options) => post('ac', circuit, options),
    dcSweep: (circuit, options) => post('dc-sweep', circuit, options),
  },

  spice: (circuit) => request('POST', '/api/netlist/spice', { circuit }),
};
