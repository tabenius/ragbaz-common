import { parseVisualization } from '../../src/content/visualizations.js';
export function createVisualizationLifecycle() {
  const mounted = new Map();
  function mount(figure, adapter, libraries) {
    if (mounted.has(figure) || figure.dataset.adapter) return false;
    const template = figure.querySelector(':scope > template[data-visualization="spec"]');
    const host = figure.querySelector(':scope > .visualization-interactive');
    if (!template || !host) return false;
    const format = template.dataset.format;
    let record;
    try { record = parseVisualization(format, template.content.textContent, { alt: figure.querySelector('figcaption')?.textContent || '' }); }
    catch { figure.dataset.adapter = 'failed'; return false; }
    figure.dataset.adapter = 'mounting';
    try {
      mounted.set(figure, adapter.mount(host, record, libraries) || (() => {}));
      figure.dataset.adapter = 'ready';
      figure.querySelector('.visualization-adapter-note')?.remove();
      return true;
    } catch { delete figure.dataset.adapter; host.replaceChildren(); host.setAttribute('aria-hidden', 'true'); unavailable(figure, format); return false; }
  }
  function dispose(root) {
    for (const [figure, cleanup] of mounted) {
      if (!root || root.contains(figure)) {
        try { cleanup(); } catch { /* Continue releasing independent views. */ }
        finally { mounted.delete(figure); delete figure.dataset.adapter; }
      }
    }
  }
  return { mount, dispose };
}
export function unavailable(figure, format) {
  if (figure.querySelector('.visualization-adapter-note')) return;
  const note = figure.ownerDocument.createElement('p');
  note.className = 'visualization-adapter-note';
  note.textContent = 'Interactive '+format+' unavailable; the static fallback remains.';
  figure.querySelector('figcaption')?.after(note);
}
