const LETTER = {
  resistor: 'R', capacitor: 'C', inductor: 'L', vdc: 'V', vac: 'V', vpulse: 'V',
  idc: 'I', diode: 'D', led: 'D', zener: 'D', switch: 'R', opamp: 'E',
};

/**
 * SPICE picks the element type from the first letter and ignores case, so a part named "Load"
 * must not be exported as an inductor. Names are reduced to [A-Za-z0-9_] as defence in depth.
 */
function elementTokens(elements) {
  const used = new Set();
  const tokens = new Map();
  for (const el of elements) {
    const letter = LETTER[el.type];
    const safe = String(el.name).replace(/[^A-Za-z0-9_]/g, '_') || 'X';
    let token = safe[0].toUpperCase() === letter && el.type !== 'switch' && el.type !== 'opamp' ? safe : `${letter}_${safe}`;
    let n = 2;
    const base = token;
    while (used.has(token.toUpperCase())) token = `${base}_${n++}`;
    used.add(token.toUpperCase());
    tokens.set(el, token);
  }
  return tokens;
}

/** Renders a SPICE-style netlist (ngspice / LTspice compatible) from a built netlist. */
export function toSpice(net, title = 'EEE Circuit Solver export') {
  const node = (i) => net.netNames[i];
  const lines = [`* ${title}`];
  const models = [];
  const tokens = elementTokens(net.elements);
  for (const el of net.elements) {
    const p = el.p;
    const N = el.nodes.map(node);
    const id = tokens.get(el);
    switch (el.type) {
      case 'resistor': lines.push(`${id} ${N[0]} ${N[1]} ${p.value}`); break;
      case 'capacitor': lines.push(`${id} ${N[0]} ${N[1]} ${p.value}${p.ic ? ` IC=${p.ic}` : ''}`); break;
      case 'inductor': lines.push(`${id} ${N[0]} ${N[1]} ${p.value}${p.ic ? ` IC=${p.ic}` : ''}`); break;
      case 'vdc': lines.push(`${id} ${N[0]} ${N[1]} DC ${p.value}${p.ac ? ` AC ${p.ac}` : ''}`); break;
      case 'vac': lines.push(`${id} ${N[0]} ${N[1]} DC ${p.offset} SIN(${p.offset} ${p.amp} ${p.freq} 0 0 ${p.phase}) AC ${p.amp} ${p.phase}`); break;
      case 'vpulse': {
        const width = +((p.duty / 100) / p.freq).toPrecision(6);
        const period = +(1 / p.freq).toPrecision(6);
        lines.push(`${id} ${N[0]} ${N[1]} PULSE(${p.v1} ${p.v2} 0 1n 1n ${width} ${period})${p.ac ? ` AC ${p.ac}` : ''}`);
        break;
      }
      case 'idc': lines.push(`${id} ${N[0]} ${N[1]} DC ${p.value}`); break;
      case 'diode': case 'led': case 'zener': {
        const model = `M_${id}`;
        lines.push(`${id} ${N[0]} ${N[1]} ${model}`);
        models.push(`.model ${model} D(IS=${p.is} N=${p.n}${el.type === 'zener' ? ` BV=${p.vz} IBV=5m` : ''})`);
        break;
      }
      case 'switch': lines.push(`${id} ${N[0]} ${N[1]} ${p.closed ? '1m' : '1G'}`); break;
      case 'opamp':
        lines.push(`* ${id}: ideal op-amp; the +/-${p.vsat} V output limit is not modelled in SPICE`);
        lines.push(`${id} ${N[2]} 0 ${N[1]} ${N[0]} 1e6`);
        break;
      default: break;
    }
  }
  return [...lines, ...models, '.op', '.end'].join('\n');
}
