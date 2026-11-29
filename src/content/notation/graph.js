// Plain-text node/arrow graphs for prose documents:
//   Agent A -> Clock : move      (directed, labelled)
//   Clock <-> Bridge             (both directions)
//   Scoresheet -- Typesetter     (undirected)
//   Lonely node                  (node only)
// Nodes sit on an ellipse in order of first mention. For data-driven graphs
// use the cytoscape visualization profile instead.
import { el, n, fail, caption, lines, TEXT_FONT } from './tree.js';

const INK = '#1b1612', MUTED = '#6b625a', PAPER = '#ffffff', FILL = '#f4ecdf';

export function parseGraph(body) {
  const nodes = [], index = new Map(), edges = [];
  const node = (name) => {
    const label = name.trim();
    if (!label || label.length > 40) fail(`node names must be 1–40 characters: "${label}"`);
    if (!index.has(label)) { index.set(label, nodes.length); nodes.push(label); }
    return index.get(label);
  };
  for (const line of lines(body, 300)) {
    if (line.startsWith('#')) continue;
    const m = /^(.+?)\s*(<->|->|--)\s*(.+?)(?:\s*:\s*(.+))?$/.exec(line);
    if (m) edges.push({ from: node(m[1]), to: node(m[3]), kind: m[2], label: (m[4] || '').slice(0, 60) });
    else node(line);
  }
  if (!nodes.length) fail('empty graph');
  if (nodes.length > 40) fail('more than 40 nodes; use the cytoscape profile');
  return { nodes, edges };
}

export const plugin = Object.freeze({
  id: 'graph',
  version: '1',
  formats: ['graph'],
  attributes: { graph: ['caption'] },
  render(format, body, attrs) {
    const { nodes, edges } = parseGraph(body);
    const count = nodes.length, W = 640, H = count > 6 ? 460 : 380, cx = W / 2, cy = H / 2, rx = W / 2 - 70, ry = H / 2 - 30;
    const at = nodes.map((_, i) => {
      if (count === 1) return [cx, cy];
      const t = (i / count) * 2 * Math.PI - Math.PI / 2;
      return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
    });
    const width = nodes.map((s) => Math.max(48, s.length * 7.6 + 24));
    const c = [el('title', {}, [`Graph of ${count} nodes and ${edges.length} edges`]),
      el('defs', {}, [el('marker', { id: 'notation-arrow', markerWidth: '8', markerHeight: '8', refX: '9', refY: '5', orient: 'auto', markerUnits: 'strokeWidth' }, [el('path', { d: 'M 0 0 L 10 5 L 0 10 Z', fill: INK })])])];
    // Clip each edge where it leaves its endpoint's pill so arrows stay visible.
    const clip = (dx, dy, len, w) => Math.min(Math.abs((w / 2 + 4) * len / (Math.abs(dx) || 1e-6)), Math.abs(19 * len / (Math.abs(dy) || 1e-6)));
    for (const e of edges) {
      const [x1, y1] = at[e.from], [x2, y2] = at[e.to], dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
      // Keep at least a short visible segment when pills nearly touch.
      let a = clip(dx, dy, len, width[e.from]), b = clip(dx, dy, len, width[e.to]);
      if (a + b > len - 14) { const k = Math.max(0, len - 14) / (a + b); a *= k; b *= k; }
      const sx = x1 + dx / len * a, sy = y1 + dy / len * a, ex = x2 - dx / len * b, ey = y2 - dy / len * b;
      const arrow = e.kind === '--' ? {} : { 'marker-end': 'url(#notation-arrow)' };
      c.push(el('line', { x1: n(sx), y1: n(sy), x2: n(ex), y2: n(ey), stroke: INK, 'stroke-width': '1.4', ...arrow }));
      if (e.kind === '<->') c.push(el('line', { x1: n(ex), y1: n(ey), x2: n(sx), y2: n(sy), stroke: INK, 'stroke-width': '1.4', 'marker-end': 'url(#notation-arrow)' }));
      if (e.label) {
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, lw = e.label.length * 6.6 + 12;
        c.push(el('rect', { x: n(mx - lw / 2), y: n(my - 10), width: n(lw), height: '20', rx: '4', fill: PAPER }));
        c.push(el('text', { x: n(mx), y: n(my + 4), 'font-size': '11.5', 'text-anchor': 'middle', 'font-family': TEXT_FONT, fill: MUTED, class: 'edge-label' }, [e.label]));
      }
    }
    nodes.forEach((label, i) => {
      const [x, y] = at[i];
      c.push(el('rect', { x: n(x - width[i] / 2), y: n(y - 15), width: n(width[i]), height: '30', rx: '15', fill: FILL, stroke: INK, 'stroke-width': '1.4', class: 'node' }));
      c.push(el('text', { x: n(x), y: n(y + 5), 'font-size': '13', 'text-anchor': 'middle', 'font-family': TEXT_FONT, 'font-weight': 'bold', fill: INK }, [label]));
    });
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: String(W), height: String(H), role: 'img', class: 'notation-graph' }, c);
    const table = el('table', { class: 'notation-fallback' }, [
      el('thead', {}, [el('tr', {}, [el('th', {}, ['From']), el('th', {}, ['Edge']), el('th', {}, ['To']), el('th', {}, ['Label'])])]),
      el('tbody', {}, edges.map((e) => el('tr', {}, [el('td', {}, [nodes[e.from]]), el('td', {}, [e.kind]), el('td', {}, [nodes[e.to]]), el('td', {}, [e.label])]))),
    ]);
    return el('figure', {}, [svg, edges.length ? table : null, caption(attrs.caption)]);
  },
});
export default plugin;
