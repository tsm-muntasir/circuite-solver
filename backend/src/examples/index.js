import { createComponent } from '@circuit-solver/shared/componentSpecs';
import { terminalPoints } from '@circuit-solver/shared/geometry';

/**
 * Small DSL for laying out example schematics.
 * Rotation 0: pin 2 is to the right, 1: down, 2: left, 3: up. Coordinates are grid units.
 */
class Builder {
  constructor() { this.components = []; this.wires = []; this.probes = []; }

  add(type, name, x, y, rot = 0, props = {}) {
    const c = createComponent(type, x, y, rot, props);
    c.id = `c${this.components.length + 1}`;
    c.name = name;
    this.components.push(c);
    return c;
  }

  point(ref) {
    if (typeof ref[0] === 'string') {
      const c = this.components.find((k) => k.name === ref[0]);
      return terminalPoints(c)[ref[1]];
    }
    return { x: ref[0], y: ref[1] };
  }

  /** Polyline through [name, pin] or [x, y] refs; diagonal legs are routed horizontally first. */
  wire(...refs) {
    const pts = refs.map((r) => this.point(r));
    const seg = (p, q) => {
      if (p.x !== q.x || p.y !== q.y) this.wires.push({ id: `w${this.wires.length + 1}`, x1: p.x, y1: p.y, x2: q.x, y2: q.y });
    };
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (a.x === b.x || a.y === b.y) seg(a, b);
      else { const m = { x: b.x, y: a.y }; seg(a, m); seg(m, b); }
    }
  }

  probe(x, y, label) { this.probes.push({ id: `p${this.probes.length + 1}`, x, y, label }); }

  circuit() { return { components: this.components, wires: this.wires, probes: this.probes }; }
}

const DEFINITIONS = [
  {
    id: 'divider',
    title: 'Voltage divider (DC)',
    note: 'Vmid = 12 V × 2k / (1k + 2k) = 8 V. Press Solve to see node voltages.',
    build(b) {
      b.add('vdc', 'V1', 4, 4, 1, { value: 12 });
      b.add('resistor', 'R1', 10, 4, 0, { value: 1000 });
      b.add('resistor', 'R2', 14, 4, 1, { value: 2000 });
      b.add('ground', 'GND1', 4, 8);
      b.wire(['V1', 0], ['R1', 0]);
      b.wire(['R2', 1], ['V1', 1]);
      b.probe(14, 4, 'mid');
    },
  },
  {
    id: 'rc',
    title: 'RC low-pass filter (transient + AC)',
    note: 'τ = RC = 1 ms, fc = 159 Hz. Run the Transient tab for the step response and the AC Sweep tab for the Bode plot.',
    build(b) {
      b.add('vpulse', 'V1', 4, 4, 1, { v1: 0, v2: 5, freq: 100, duty: 50, ac: 1 });
      b.add('resistor', 'R1', 10, 4, 0, { value: 1000 });
      b.add('capacitor', 'C1', 14, 4, 1, { value: 1e-6 });
      b.add('ground', 'GND1', 4, 8);
      b.wire(['V1', 0], ['R1', 0]);
      b.wire(['C1', 1], ['V1', 1]);
      b.probe(7, 4, 'in');
      b.probe(14, 4, 'out');
    },
  },
  {
    id: 'rlc',
    title: 'Series RLC resonance (AC sweep)',
    note: 'f0 = 1/(2π·sqrt(LC)) = 1.59 kHz, Q = 10. Run an AC sweep and look at V(Vc): the peak is about +20 dB.',
    build(b) {
      b.add('vac', 'V1', 4, 4, 1, { amp: 1, freq: 1591 });
      b.add('resistor', 'R1', 10, 4, 0, { value: 10 });
      b.add('inductor', 'L1', 14, 4, 0, { value: 0.01 });
      b.add('capacitor', 'C1', 18, 4, 1, { value: 1e-6 });
      b.add('ground', 'GND1', 4, 8);
      b.wire(['V1', 0], ['R1', 0]);
      b.wire(['C1', 1], ['V1', 1]);
      b.probe(18, 4, 'Vc');
      b.probe(7, 4, 'Vin');
    },
  },
  {
    id: 'rectifier',
    title: 'Half-wave rectifier with filter (transient)',
    note: '10 V, 50 Hz source into a diode, 100 µF filter capacitor and 1 kΩ load. Run Transient (100 ms).',
    build(b) {
      b.add('vac', 'V1', 4, 4, 1, { amp: 10, freq: 50 });
      b.add('diode', 'D1', 10, 4, 0, {});
      b.add('capacitor', 'C1', 14, 4, 1, { value: 100e-6 });
      b.add('resistor', 'R1', 18, 4, 1, { value: 1000 });
      b.add('ground', 'GND1', 4, 8);
      b.wire(['V1', 0], ['D1', 0]);
      b.wire(['D1', 1], ['R1', 0]);
      b.wire(['R1', 1], ['V1', 1]);
      b.probe(7, 4, 'in');
      b.probe(14, 4, 'out');
    },
  },
  {
    id: 'opamp',
    title: 'Inverting op-amp amplifier (gain −10)',
    note: 'Gain = −R2/R1 = −10. Vin = 0.5 V DC gives −5 V out. Raise V1 above 1.5 V to see the output saturate at −15 V. Try a DC sweep of V1.',
    build(b) {
      b.add('vdc', 'V1', 2, 4, 1, { value: 0.5 });
      b.add('resistor', 'R1', 6, 4, 0, { value: 1000 });
      b.add('resistor', 'R2', 10, 0, 0, { value: 10000 });
      b.add('opamp', 'U1', 16, 5, 0, { vsat: 15 });
      b.add('ground', 'GND1', 2, 8);
      b.add('ground', 'GND2', 14, 6);
      b.wire(['V1', 0], ['R1', 0]);
      b.wire(['R1', 1], ['U1', 0]);
      b.wire([10, 4], [10, 0]);
      b.wire(['R2', 1], [22, 0], [22, 5], ['U1', 2]);
      b.wire(['U1', 1], ['GND2', 0]);
      b.probe(21, 5, 'Vout');
      b.probe(5, 4, 'Vin');
    },
  },
  {
    id: 'led',
    title: 'LED with series resistor',
    note: 'I = (5 V - 1.9 V) / 330 Ω = 9.4 mA. The LED glows on the schematic after solving.',
    build(b) {
      b.add('vdc', 'V1', 4, 4, 1, { value: 5 });
      b.add('resistor', 'R1', 10, 4, 0, { value: 330 });
      b.add('led', 'D1', 14, 4, 1, {});
      b.add('ground', 'GND1', 4, 8);
      b.wire(['V1', 0], ['R1', 0]);
      b.wire(['D1', 1], ['V1', 1]);
    },
  },
  {
    id: 'zener',
    title: 'Zener voltage regulator',
    note: '12 V input, 5.1 V Zener. Try a DC sweep of V1 from 0 to 20 V and plot the output node.',
    build(b) {
      b.add('vdc', 'V1', 4, 4, 1, { value: 12 });
      b.add('resistor', 'R1', 10, 4, 0, { value: 470 });
      b.add('zener', 'D1', 14, 8, 3, { vz: 5.1 });
      b.add('resistor', 'R2', 18, 4, 1, { value: 2200 });
      b.add('ground', 'GND1', 4, 8);
      b.wire(['V1', 0], ['R1', 0]);
      b.wire(['D1', 1], ['R2', 0]);
      b.wire(['R2', 1], ['V1', 1]);
      b.probe(18, 4, 'out');
    },
  },
  {
    id: 'bridge',
    title: 'Wheatstone bridge',
    note: 'R1/R3 = 1k/2k, R2/R4 = 1k/2.2k, so the bridge is slightly unbalanced. Change R4 to 2k to balance it (R5 current becomes 0).',
    build(b) {
      b.add('vdc', 'V1', 4, 8, 1, { value: 5 });
      b.add('resistor', 'R1', 10, 4, 1, { value: 1000 });
      b.add('resistor', 'R3', 10, 8, 1, { value: 2000 });
      b.add('resistor', 'R2', 22, 4, 1, { value: 1000 });
      b.add('resistor', 'R4', 22, 8, 1, { value: 2200 });
      b.add('resistor', 'R5', 14, 8, 0, { value: 10000 });
      b.add('ground', 'GND1', 4, 12);
      b.wire(['V1', 0], [4, 4], ['R1', 0]);
      b.wire(['R1', 0], ['R2', 0]);
      b.wire(['V1', 1], ['R3', 1]);
      b.wire(['R3', 1], ['R4', 1]);
      b.wire(['R3', 0], ['R5', 0]);
      b.wire(['R5', 1], ['R4', 0]);
      b.probe(10, 8, 'L');
      b.probe(22, 8, 'R');
    },
  },
];

function materialize(def) {
  const b = new Builder();
  def.build(b);
  return b.circuit();
}

export function listExamples() {
  return DEFINITIONS.map(({ id, title, note }) => ({ id, title, note }));
}

export function getExample(id) {
  const def = DEFINITIONS.find((d) => d.id === id);
  return def ? { id: def.id, title: def.title, note: def.note, circuit: materialize(def) } : null;
}
