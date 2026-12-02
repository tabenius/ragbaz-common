// @ts-check
import { spatialRecordIndex } from './keyboard-contract.js';

/** @typedef {{ id: string, label: string, detail: string, x: number, y: number, kind?: 'computer' | 'phone' | 'cloud', selected?: boolean }} TopologyNode */
/** @typedef {{ id: string, from: string, to: string, label: string, shortLabel?: string, up: boolean, blocked?: boolean, x: number, y: number }} TopologyLink */
/** @typedef {{ nodes: TopologyNode[], links: TopologyLink[] }} Topology */

const svgNS = 'http://www.w3.org/2000/svg';
const symbols = {
  computer: 'M4 4h16v12H4z M4 16l-2 4h20l-2-4',
  phone: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M11 18h2',
  cloud: 'M7 18.5h11a4 4 0 0 0 .4-8A6 6 0 0 0 7 9a4.8 4.8 0 0 0 0 9.5Z',
};

const percent = (/** @type {number} */ value) => Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 50;

/**
 * Render device and link observations with native controls. The caller owns all state,
 * permissions and transfer decisions. No transport is opened by this widget.
 * @param {HTMLElement} root
 * @param {{label?: string, selectNode: (id: string) => void, toggleLink: (id: string) => void}} options
 */
export function mountSyncTopology(root, { label = 'Network topology', selectNode, toggleLink }) {
  const d = root.ownerDocument;
  const map = d.createElement('div');
  map.className = 'ragbaz-sync-topology';
  map.setAttribute('role', 'group');
  map.setAttribute('aria-label', label);
  const lines = d.createElementNS(svgNS, 'svg');
  lines.classList.add('ragbaz-sync-lines');
  lines.setAttribute('viewBox', '0 0 100 100');
  lines.setAttribute('preserveAspectRatio', 'none');
  lines.setAttribute('aria-hidden', 'true');
  root.replaceChildren(map);

  /** @param {'node'|'link'} kind @param {TopologyNode|TopologyLink} value */
  function button(kind, value) {
    const control = d.createElement('button');
    control.type = 'button';
    control.className = 'ragbaz-sync-' + kind;
    control.dataset.item = kind + ':' + value.id;
    control.style.left = percent(value.x) + '%';
    control.style.top = percent(value.y) + '%';
    return control;
  }

  /** @param {Topology} topology */
  function update({ nodes, links }) {
    const focused = /** @type {HTMLElement|null} */ (d.activeElement);
    const previous = map.contains(focused) ? focused?.dataset.item : undefined;
    const byId = new Map(nodes.map(node => [node.id, node]));
    const controls = [];
    lines.replaceChildren();
    for (const link of links) {
      const from = byId.get(link.from);
      const to = byId.get(link.to);
      if (!from || !to) continue;
      const line = d.createElementNS(svgNS, 'line');
      for (const [key, value] of Object.entries({ x1: from.x, y1: from.y, x2: to.x, y2: to.y })) {
        line.setAttribute(key, String(percent(value)));
      }
      line.dataset.state = link.blocked ? 'blocked' : link.up ? 'up' : 'down';
      lines.append(line);
      const control = button('link', link);
      const state = link.up ? 'up' : 'down';
      control.setAttribute('aria-label', link.label);
      control.setAttribute('aria-pressed', String(link.up));
      control.textContent = (link.shortLabel || link.label) + ' · ' + state;
      control.title = link.label + ' · ' + state;
      controls.push(control);
    }
    for (const node of nodes) {
      const control = button('node', node);
      control.setAttribute('aria-pressed', String(Boolean(node.selected)));
      if (node.kind && Object.hasOwn(symbols, node.kind)) {
        const icon = d.createElementNS(svgNS, 'svg');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('aria-hidden', 'true');
        const path = d.createElementNS(svgNS, 'path');
        path.setAttribute('d', symbols[node.kind]);
        icon.append(path);
        control.append(icon);
      }
      const title = d.createElement('strong');
      title.textContent = node.label;
      const detail = d.createElement('small');
      detail.textContent = node.detail;
      control.append(title, detail);
      controls.push(control);
    }
    map.replaceChildren(lines, ...controls);
    if (previous) controls.find(control => control.dataset.item === previous)?.focus({ preventScroll: true });
  }

  /** @param {Event} event */
  function onClick(event) {
    const item = /** @type {Element|null} */ (event.target)?.closest('button')?.dataset.item;
    if (item?.startsWith('node:')) selectNode(item.slice(5));
    if (item?.startsWith('link:')) toggleLink(item.slice(5));
  }

  /** @param {KeyboardEvent} event */
  function onKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const group = Array.from(map.querySelectorAll('button'));
    const index = group.indexOf(/** @type {HTMLButtonElement} */ (event.target));
    if (index < 0) return;
    const next = spatialRecordIndex(event.key, index, group.map(control => control.getBoundingClientRect()), true);
    if (next === null || next < 0) return;
    event.preventDefault();
    group[next]?.focus({ preventScroll: true });
  }

  map.addEventListener('click', onClick);
  map.addEventListener('keydown', onKey);
  return {
    update,
    dispose() {
      map.removeEventListener('click', onClick);
      map.removeEventListener('keydown', onKey);
      map.remove();
    },
  };
}
