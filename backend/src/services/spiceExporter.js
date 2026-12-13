/** Renders a SPICE-style netlist (ngspice / LTspice compatible) from a built netlist. */
export function toSpice(net, title = 'EEE Circuit Solver export') {
  const node = (i) => net.netNames[i];
  const lines = [`* ${title}`];
  const models = [];
  for (const el of net.elements) {
    const p = el.p;
    const N = el.nodes.map(node);
    const id = el.name;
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
      case 'switch': lines.push(`R_${id} ${N[0]} ${N[1]} ${p.closed ? '1m' : '1G'}`); break;
      case 'opamp':
        lines.push(`* ${id}: ideal op-amp; the +/-${p.vsat} V output limit is not modelled in SPICE`);
        lines.push(`E_${id} ${N[2]} 0 ${N[1]} ${N[0]} 1e6`);
        break;
      default: break;
    }
  }
  return [...lines, ...models, '.op', '.end'].join('\n');
}
