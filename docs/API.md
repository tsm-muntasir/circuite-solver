# REST API

Base path `/api`. All bodies are JSON. Errors have the shape
`{ "error": { "code": "...", "message": "...", "details": ... } }`.

| Status | Codes | Meaning |
|---|---|---|
| 400 | `BAD_REQUEST` | Malformed JSON or a field failed validation (`details` lists up to 20 problems) |
| 404 / 405 | `NOT_FOUND`, `METHOD_NOT_ALLOWED` | Unknown route or saved circuit |
| 413 / 415 | `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE` | Body over `MAX_BODY_BYTES`, or not `application/json` |
| 422 | `CIRCUIT_INVALID` | Schematic has errors (no ground, bad values). `details: { errors, warnings }` |
| 422 | `SIMULATION_FAILED` | Singular matrix, no convergence, unbounded node |
| 422 | `TOO_EXPENSIVE` | Estimated work exceeds the server budget; reduce steps or points |
| 429 | `RATE_LIMITED` | Too many requests from one address |

## Schematic format

```json
{
  "components": [{ "id": "c1", "type": "resistor", "x": 10, "y": 4, "rot": 0, "name": "R1", "props": { "value": 1000 } }],
  "wires":      [{ "id": "w1", "x1": 4, "y1": 4, "x2": 10, "y2": 4 }],
  "probes":     [{ "id": "p1", "x": 7, "y": 4, "label": "in" }]
}
```

Coordinates are integer grid units (|n| <= 2000). `rot` is 0-3 (quarter turns clockwise). Wires are horizontal or vertical.
Wires connect at every grid point they cover. Part types and their `props` are defined in `shared/src/componentSpecs.js`.
Limits: 300 components, 3000 wires, 50 probes.

## Endpoints

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/health` | | `{ status, uptimeSeconds }` |
| GET | `/api/examples` | | `[{ id, title, note }]` |
| GET | `/api/examples/:id` | | `{ id, title, note, circuit }` |
| GET | `/api/circuits` | | `[{ id, name, createdAt, updatedAt }]` |
| POST | `/api/circuits` | `{ name, circuit }` | 201 saved record |
| GET / PUT / DELETE | `/api/circuits/:id` | PUT: `{ name, circuit }` | record / record / 204 |
| POST | `/api/simulations/check` | `{ circuit }` | `{ errors, warnings, meta, hints }` (no solve) |
| POST | `/api/simulations/operating-point` | `{ circuit }` | `{ meta, hints, warnings, result }` |
| POST | `/api/simulations/transient` | `{ circuit, options: { tstop, steps, method?, uic? } }` | `result: { time, voltages, currents }` |
| POST | `/api/simulations/ac` | `{ circuit, options: { start, stop, pointsPerDecade? } }` | `result: { frequencies, voltages, elementVoltages, elementCurrents, acSources }` (re/im arrays) |
| POST | `/api/simulations/dc-sweep` | `{ circuit, options: { sourceId, start, stop, points? } }` | `result: { source, x, voltages, currents, failedPoints }` |
| POST | `/api/netlist/spice` | `{ circuit }` | `{ netlist, warnings }` |

`meta` describes the solved netlist: `nets[{index,name,anchor}]`, `elements[{index,id,name,type,nodes}]`,
`probes[{id,label,net}]`. In results, `voltages[k]` belongs to net `k+1` (net 0 is ground) and
`currents[k]` to `meta.elements[k]`. Current is positive from pin 1 to pin 2; power is absorbed power.
`hints` suggests `transientStop`, `acStart`, `acStop`, `sourceFrequency`.
