import { canvasScreen, screenCSS } from './canvas-screen.js';
import cytoscape from 'cytoscape';
const COLORS = Object.freeze(['#2f6f8f', '#b5651d', '#4f7d3a', '#8a4f8f', '#8c2f2f', '#5a5a8c', '#7a5c2e', '#2f7a6f']);
const observers = new WeakMap();
function graph(host, record) {
  const nodes = record.data.nodes;
  const edges = record.data.edges;
  if (!nodes.length) {
    host.textContent = 'No nodes in this graph.';
    return null;
  }
  const ids = new Map(nodes.map((node, index) => [node.id, `n${index}`]));
  const elements = [
    ...nodes.map((node, index) => ({ data: { id: `n${index}`, label: node.label, color: COLORS[index % COLORS.length] } })),
    ...edges.map((edge, index) => ({ data: { id: `e${index}`, source: ids.get(edge.source), target: ids.get(edge.target), label: edge.label || '' } })),
  ];
  const instance = cytoscape({
    container: host,
    elements,
    style: [
      {
        selector: 'node',
        style: {
          'background-color': 'data(color)',
          label: 'data(label)',
          color: '#222222',
          'font-family': 'system-ui, sans-serif',
          'font-size': '11px',
          'text-valign': 'bottom',
          'text-halign': 'center',
          'text-margin-y': 6,
          'text-wrap': 'ellipsis',
          'text-max-width': '110px',
          width: 28,
          height: 28,
          'border-width': 2,
          'border-color': '#ffffff',
        },
      },
      {
        selector: 'edge',
        style: {
          width: 1.5,
          'line-color': '#888888',
          'target-arrow-color': '#888888',
          'target-arrow-shape': 'triangle',
          'arrow-scale': 0.8,
          'curve-style': 'bezier',
          label: 'data(label)',
          color: '#555555',
          'font-family': 'system-ui, sans-serif',
          'font-size': '9px',
          'text-background-color': '#ffffff',
          'text-background-opacity': 0.85,
          'text-background-padding': '2px',
          'text-rotation': 'autorotate',
        },
      },
    ],
    layout: { name: 'breadthfirst', directed: true, padding: 24, spacingFactor: 1.2, animate: false },
    minZoom: 0.2,
    maxZoom: 3,
    wheelSensitivity: 0.2,
    boxSelectionEnabled: false,
    autounselectify: true,
    userPanningEnabled: true,
    userZoomingEnabled: true,
  });
  instance.resize();
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(host);
    observers.set(host, observer);
  }
  return instance;
}


export function mount(host, record) {
  const instance = graph(host, record);
  if (!instance) return () => {};
  const doc = host.ownerDocument;
  const frame = doc.createElement('div');
  const controls = doc.createElement('div');
  const button = doc.createElement('button');
  const style = doc.createElement('style');
  style.textContent = screenCSS;
  controls.className = 'ic-top';
  button.type = 'button';
  button.setAttribute('aria-keyshortcuts', 'f');
  button.setAttribute('aria-pressed', 'false');
  const label = doc.createElement('span');
  label.textContent = 'Fullscreen';
  const key = doc.createElement('kbd');
  key.textContent = 'F';
  button.append(label, ' ', key);
  controls.append(button);
  const oldTab = host.getAttribute('tabindex');
  host.tabIndex = 0;
  host.classList.add('ic-surface');
  host.before(frame);
  frame.append(style, controls, host);
  const focus = () => host.focus({preventScroll:true});
  host.addEventListener('pointerdown', focus);
  const dispose = canvasScreen(frame, button, () => host);
  instance.resize();
  return () => {
    dispose();
    host.removeEventListener('pointerdown', focus);
    host.classList.remove('ic-surface');
    if (oldTab === null) host.removeAttribute('tabindex');
    else host.setAttribute('tabindex', oldTab);
    frame.replaceWith(host);
    observers.get(host)?.disconnect();
    observers.delete(host);
    instance.destroy();
  };
}
