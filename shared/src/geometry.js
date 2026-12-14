import { COMPONENT_SPECS } from './componentSpecs.js';

/** Schematic grid pitch in pixels. Component and wire coordinates are integer grid units. */
export const GRID = 20;

/** Rotates a vector by rot * 90° clockwise on screen (y axis points down). */
export function rotateVec(dx, dy, rot) {
  switch (rot & 3) {
    case 0: return [dx, dy];
    case 1: return [-dy, dx];
    case 2: return [-dx, -dy];
    default: return [dy, -dx];
  }
}

export function unrotateVec(dx, dy, rot) {
  switch (rot & 3) {
    case 0: return [dx, dy];
    case 1: return [dy, -dx];
    case 2: return [-dx, -dy];
    default: return [-dy, dx];
  }
}

/** Absolute grid positions of a component's terminals. */
export function terminalPoints(c) {
  return COMPONENT_SPECS[c.type].terminals.map(([dx, dy]) => {
    const [rx, ry] = rotateVec(dx, dy, c.rot);
    return { x: c.x + rx, y: c.y + ry };
  });
}

/** Every grid point covered by an axis-aligned wire, endpoints included. */
export function wirePoints(w) {
  const pts = [];
  if (w.x1 === w.x2) {
    const s = Math.sign(w.y2 - w.y1) || 1;
    for (let y = w.y1; s > 0 ? y <= w.y2 : y >= w.y2; y += s) pts.push([w.x1, y]);
  } else if (w.y1 === w.y2) {
    const s = Math.sign(w.x2 - w.x1) || 1;
    for (let x = w.x1; s > 0 ? x <= w.x2 : x >= w.x2; x += s) pts.push([x, w.y1]);
  } else {
    pts.push([w.x1, w.y1], [w.x2, w.y2]);
  }
  return pts;
}
