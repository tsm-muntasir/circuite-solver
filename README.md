# EEE Circuit Solver

Draw a circuit, then solve it: DC operating point, transient, AC sweep (Bode) and DC sweep.
A browser frontend draws the schematic; a Node backend validates it and runs the simulations.

```
circuite-solver/
├── package.json           npm workspaces: shared, backend, frontend
├── .env.example           optional server settings
├── shared/                code used by both sides (no dependencies)
│   └── src/
│       ├── componentSpecs.js   part catalogue: pins, geometry, editable properties
│       ├── geometry.js         grid, rotation, terminal and wire points
│       └── units.js            SI formatting and parsing ("4.7k", "10u")
├── backend/               REST API + static file server (node:http, no dependencies)
│   ├── data/circuits/     saved circuits, one JSON file each (git-ignored)
│   └── src/
│       ├── server.js           process entry: listen, graceful shutdown
│       ├── app.js              composes config, repository, services, routes
│       ├── config/             environment settings
│       ├── http/               router, errors, JSON/gzip responses, static files, rate limit
│       ├── routes/             endpoint table
│       ├── validation/         request validation and size limits
│       ├── services/           use cases: simulations, saved circuits, SPICE export
│       ├── repositories/       file-backed circuit storage
│       ├── simulation/         MNA engine, netlist extraction, models, analyses
│       └── examples/           example circuits
├── frontend/              browser app (native ES modules, no build step)
│   ├── index.html
│   └── src/
│       ├── main.js
│       ├── app/                App controller: API calls, auto-solve, files, tabs
│       ├── api/                fetch wrapper and typed endpoint client
│       ├── editor/             canvas editor, renderer, undo history
│       ├── symbols/            schematic symbols
│       ├── charts/             plot widget
│       ├── ui/                 palette, inspector, banner, dialog, analysis panels
│       ├── utils/              DOM, file and signal helpers
│       └── styles/
└── docs/API.md            endpoint reference
```

## Run

Requires Node 20 or newer. There are no third-party packages.

```bash
npm install     # links the workspaces; downloads nothing
npm start       # serves http://127.0.0.1:3000
```

Open http://127.0.0.1:3000. The backend serves the frontend and `/shared/*`, so one process is enough.
For development, `npm run dev` restarts the server when backend files change.
Settings are environment variables, see `.env.example`.

## Design notes

- **Solving happens on the server.** Every analysis is a `POST /api/simulations/*` call with the schematic;
  the frontend never solves anything. The editor needs the API running to show results.
- **Shared part catalogue.** `shared/` is the single source for pins, geometry and property defaults, so the
  drawing code and the simulator cannot disagree about a part.
- **Validation at the boundary.** Schematics are checked for types, integer coordinates, axis-aligned wires,
  property ranges and counts before any simulation runs. Heavy requests are refused up front (`TOO_EXPENSIVE`).
- **Strict CSP.** The frontend uses no inline scripts or style attributes, so the server sends
  `script-src 'self'; style-src 'self'`.
- **Stale responses are dropped.** Auto-solve aborts the previous request and ignores out-of-order replies.

## Limits to know

- Simulations run on the server's main thread. Work is capped per request, but concurrent heavy requests
  queue behind each other. Worker threads would be the next step for multi-user hosting.
- There is no authentication; saved circuits are shared by everyone who can reach the server.
  Bind to `127.0.0.1` (the default) unless you add auth in front.
- The op-amp is ideal with output rails (no bandwidth limit). No transistors yet.
