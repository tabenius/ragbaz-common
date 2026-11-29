import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { exportOpenScad } from '../src/cad-study/scad.js';

function scene() {
  return { schema: 'ragbaz.cad-study/v1', id: 'fixture', name: 'Fixture',
    parts: [{ id: 'block', label: 'Block', shape: 'box', pos: [2, 3, 4], size: [10, 20, 30], color: '#123456' }],
    groups: [], hotspots: [] };
}
const options = { units: 'mm' };

test('SCAD export is deterministic, explicit about units and leaves input untouched', () => {
  const input = scene(), before = structuredClone(input);
  const output = exportOpenScad(input, options);
  assert.equal(output, exportOpenScad(input, options));
  assert.match(output, /cube\(\[10,20,30\], center=true\);/);
  assert.match(output, /coordinates remain Y-up/);
  assert.match(output, /Rest pose only/);
  assert.deepEqual(input, before);
  assert.throws(() => exportOpenScad(input), /Explicit units/);
  assert.throws(() => exportOpenScad(input, { units: 'm' }), /Explicit units/);
});

test('SCAD matrices match the viewer XYZ Euler transform, including combined rotations', () => {
  for (const rot of [[0, 0, 0], [Math.PI / 2, 0, 0], [.3, -.7, 1.2], [-3, 2, -1]]) {
    const input = scene(); input.parts[0].rot = rot;
    const output = exportOpenScad(input, options);
    const matrix = JSON.parse(output.match(/multmatrix\(([^\n]+)\)/)[1]);
    const expected = new THREE.Matrix4().compose(new THREE.Vector3(2, 3, 4),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot, 'XYZ')), new THREE.Vector3(1, 1, 1));
    matrix.forEach((row, r) => row.forEach((value, c) =>
      assert.ok(Math.abs(value - expected.elements[c * 4 + r]) < 1e-12)));
  }
});

test('cylinders and profiles retain viewer geometry axes and centered depth', () => {
  const input = scene();
  input.parts[0] = { ...input.parts[0], shape: 'cylinder', size: [3, 12] };
  assert.match(exportOpenScad(input, options), /rotate\(\[90,0,0\]\) cylinder\(h=12, r=3, center=true\)/);
  input.parts[0] = { ...input.parts[0], shape: 'profile', size: [5], points: [[0, 0], [10, 0], [0, 10]] };
  assert.match(exportOpenScad(input, options), /linear_extrude\(height=5, center=true\) polygon\(points=\[\[0,0\],\[10,0\],\[0,10\]\]\)/);
});

test('group pivots do not shift rest pose; authored labels cannot inject SCAD', () => {
  const input = scene();
  input.groups = [{ id: 'slide', label: 'Slide', pivot: [100, 200, 300], stage: [0, 1], path: [[0, 0, 0], [1, 0, 0], [2, 0, 0]] }];
  input.parts[0].group = 'slide';
  const expected = exportOpenScad(input, options);
  input.name = input.parts[0].label = '\ninclude <malicious.scad>; //';
  assert.equal(exportOpenScad(input, options), expected);
  assert.doesNotMatch(expected, /100,200,300/);
});

test('invalid scenes are refused before source generation', () => {
  for (const mutate of [
    s => { s.parts[0].pos[0] = Infinity; },
    s => { s.parts[0].id = 'x\ninclude <bad>;'; },
    s => { s.parts[0].size[0] = -1; },
    s => { s.parts[0].source = 'cube(100);'; },
    s => { s.parts[0].group = 'missing'; },
    s => { s.parts = Array(257).fill(s.parts[0]); },
  ]) {
    const input = scene(); mutate(input);
    assert.throws(() => exportOpenScad(input, options), /Invalid bounded CAD study/);
  }
});
