// Synchronous compatibility facade for the self-contained standalone bundle.
import * as chart from './visualization-chart.js';
import * as graph from './visualization-graph.js';
import * as geometry from './visualization-geometry.js';
import { createVisualizationLifecycle } from './visualization-lifecycle.js';
const lifecycle = createVisualizationLifecycle();
const adapters = new Map([['chartjs',chart],['cytoscape',graph],['three-scene',geometry],['cad-model',geometry]]);
let libraries;
export function configureGeometryAdapter(THREE, OrbitControls) { libraries = THREE && OrbitControls ? { THREE, OrbitControls } : undefined; }
export function disposeVisualizations(root) { lifecycle.dispose(root); }
export function mountVisualizations(root) {
  for (const figure of root.querySelectorAll('figure.visualization')) {
    const adapter = adapters.get(figure.querySelector(':scope > template[data-visualization="spec"]')?.dataset.format);
    if (adapter) lifecycle.mount(figure, adapter, libraries);
  }
}
