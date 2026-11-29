import { validateScene } from './schema.js';

const array = value => JSON.stringify(value);

// THREE's default Euler order is XYZ: R = Rx * Ry * Rz. OpenSCAD's
// rotate([x,y,z]) uses a different composition; preserve it with a matrix.
function transform(part) {
  const [x, y, z] = part.rot ?? [0, 0, 0];
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y);
  const e = Math.cos(z), f = Math.sin(z);
  return [
    [c * e, -c * f, d, part.pos[0]],
    [a * f + b * d * e, a * e - b * d * f, -b * c, part.pos[1]],
    [b * f - a * d * e, b * e + a * d * f, a * c, part.pos[2]],
    [0, 0, 0, 1],
  ];
}

/** Export validated rest-pose geometry, never authored code or animated state.
 * Units are deliberately required: v1 scenes do not declare physical units.
 * Coordinates retain the viewer's Y-up convention (not OpenSCAD's usual Z-up).
 */
export function exportOpenScad(input, { units } = {}) {
  if (units !== 'mm') throw new TypeError('Explicit units: "mm" required for conceptual CAD export');
  const scene = validateScene(input);
  const lines = [
    '// Conceptual CAD study; not manufacturing or engineering validation.',
    '// Rest pose only. Caller declares millimetres; coordinates remain Y-up.',
    '// Motion, hotspots, tolerances and physical properties are not exported.',
    '$fn = 32;',
  ];
  for (const part of scene.parts) {
    // IDs are schema-restricted; arbitrary labels must never enter source code.
    lines.push(`// Part: ${part.id}`);
    const rgb = [1, 3, 5].map(i => parseInt(part.color.slice(i, i + 2), 16) / 255);
    lines.push(`color(${array([...rgb, part.opacity ?? 1])})`);
    lines.push(`multmatrix(${array(transform(part))})`);
    if (part.shape === 'box') lines.push(`cube(${array(part.size)}, center=true);`);
    else if (part.shape === 'cylinder') {
      lines.push(`rotate([90,0,0]) cylinder(h=${part.size[1]}, r=${part.size[0]}, center=true);`);
    } else {
      lines.push(`rotate([90,0,0]) linear_extrude(height=${part.size[0]}, center=true) polygon(points=${array(part.points)});`);
    }
  }
  return lines.join('\n') + '\n';
}
