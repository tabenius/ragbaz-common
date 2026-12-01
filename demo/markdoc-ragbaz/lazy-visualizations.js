import { createVisualizationLifecycle, unavailable } from './visualization-lifecycle.js';
const geometry = () => import('./visualization-geometry.js');
export const VISUALIZATION_LOADERS = Object.freeze({
  chartjs: () => import('./visualization-chart.js'),
  cytoscape: () => import('./visualization-graph.js'),
  'three-scene': geometry,
  'cad-model': geometry,
});
const VALID = new Set(['chartjs','cytoscape','three-scene','cad-model']);
export function visualizationFormats(root) {
  if (!root?.querySelectorAll) return [];
  const found = new Set();
  for (const t of root.querySelectorAll('figure.visualization template[data-visualization="spec"]')) {
    if (VALID.has(t.dataset.format)) found.add(t.dataset.format);
  }
  return [...found];
}

function legacyHost(load) {
  let modulePromise;
  let generation = 0;
  const resolveModule = () => modulePromise ||= Promise.resolve().then(load).catch(error => { modulePromise = undefined; throw error; });
  return {
    async mount(root) {
      const turn = ++generation;
      if (!visualizationFormats(root).length) return false;
      const adapter = await resolveModule();
      if (turn !== generation || !root?.isConnected) return false;
      adapter.mountVisualizations(root);
      return true;
    },
    async dispose(root) {
      ++generation;
      if (modulePromise) {
        const adapter = await modulePromise.catch(() => null);
        adapter?.disposeVisualizations(root);
      }
    },
    async configureGeometry(THREE, OrbitControls) {
      const adapter = await resolveModule();
      adapter.configureGeometryAdapter(THREE, OrbitControls);
    },
  };
}

export function createLazyVisualizationHost({ load, loaders = VISUALIZATION_LOADERS } = {}) {
  // Retain the injected whole-module API for existing hosts.
  if (load) return legacyHost(load);
  const lifecycle = createVisualizationLifecycle();
  const modules = new Map();
  let generation = 0, libraries;
  function resolve(loader) {
    if (!modules.has(loader)) modules.set(loader, Promise.resolve().then(loader).catch(error => { modules.delete(loader); throw error; }));
    return modules.get(loader);
  }
  return {
    async mount(root) {
      const turn = ++generation;
      const figures = [...(root?.querySelectorAll('figure.visualization') || [])];
      const targets = figures.map(figure => ({figure, format: figure.querySelector(':scope > template[data-visualization="spec"]')?.dataset.format}))
        .filter(({figure, format}) => !figure.dataset.adapter && Object.hasOwn(loaders, format));
      let count = 0;
      await Promise.all(targets.map(async ({figure, format}) => {
        let adapter;
        try { adapter = await resolve(loaders[format]); }
        catch {
          if (turn === generation && root.isConnected && root.contains(figure)) unavailable(figure, format);
          return;
        }
        if (turn === generation && root.isConnected && root.contains(figure) && lifecycle.mount(figure, adapter, libraries)) count++;
      }));
      return count > 0;
    },
    async dispose(root) { ++generation; lifecycle.dispose(root); },
    async configureGeometry(THREE, OrbitControls) { libraries = THREE && OrbitControls ? { THREE, OrbitControls } : undefined; },
  };
}
