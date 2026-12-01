import * as bundledTHREE from 'three';
import { OrbitControls as BundledOrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mountThreeScene } from '../../src/content/three-adapter.js';
export function mount(host, record, libraries) {
  const { THREE, OrbitControls } = libraries || { THREE: bundledTHREE, OrbitControls: BundledOrbitControls };
  return mountThreeScene(host, record.data, THREE, OrbitControls);
}
