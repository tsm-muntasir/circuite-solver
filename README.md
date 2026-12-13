# EEE Circuit Solver

A browser-based schematic editor and circuit simulator. No build step and no dependencies:
open `index.html` in a modern browser (it also works from `file://`).

## Features
- Schematic editor: place, rotate, drag, box-select, copy/paste, undo/redo, zoom/pan, probes, PNG export
- Parts: resistor, capacitor, inductor, DC / sine / pulse voltage sources, DC current source,
  diode, LED, Zener, SPST switch, ideal op-amp with supply rails, ground
- Analyses (Modified Nodal Analysis, Newton iteration for diodes):
  - DC operating point with voltages, currents, power and a power-balance check, shown on the schematic
  - Transient (trapezoidal or backward Euler, zero-state or operating-point start)
  - AC sweep with Bode plots, -3 dB / peak / bandwidth / Q measurements and phasor tables
  - DC sweep of any source (diode curves, regulators, op-amp saturation)
- Diagnostics: missing ground, floating pins, shorted parts, unconnected islands, singular circuits
- SPICE netlist export, CSV export of plots, save/load `.json`, autosave in the browser
- Eight example circuits in the Examples menu

## Conventions
Part current is positive from pin 1 to pin 2 (for sources, into the + pin). Power is shown as
absorbed, so sources that deliver power show negative values. Wires that meet or cross at a grid
point are connected.

## Layout
`js/components.js` part library and SI helpers, `js/solver.js` netlist and analyses,
`js/editor.js` canvas editor, `js/plot.js` charts, `js/examples.js`, `js/app.js` UI.
