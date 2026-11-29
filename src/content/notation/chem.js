// Chemical formulae and equations, in the spirit of mhchem but deliberately
// small: subscript counts, ^charges, state symbols, hydrate dots, reaction
// arrows with an optional condition, e.g. `CaCO3 ->[Δ] CaO + CO2`.
import { el, fail, caption, lines } from './tree.js';

const ARROWS = { '->': '→', '<-': '←', '<->': '↔', '<=>': '⇌', '=': '=', '+': '+' };

function formula(token) {
  if (token.length > 80) fail('formula token exceeds 80 characters');
  const parts = [];
  const coefficient = /^(\d+(?:\/\d+)?)(?=[A-Z(\[])/.exec(token);
  let rest = token;
  if (coefficient) { parts.push(el('span', { class: 'coefficient' }, [coefficient[1]])); rest = token.slice(coefficient[1].length); }
  // Tokens: charge (^2+, ^-), count after element/bracket, everything else.
  const re = /\^\{?([0-9]*[+\-−])\}?|(?<=[A-Za-z)\]])(\d+)|\*|[^^*\d]+|\d+/g;
  let m;
  while ((m = re.exec(rest))) {
    if (m[1] !== undefined) parts.push(el('sup', {}, [m[1].replace('-', '−')]));
    else if (m[2] !== undefined) parts.push(el('sub', {}, [m[2]]));
    else if (m[0] === '*') parts.push('·');
    else parts.push(m[0]);
  }
  return parts;
}

export function equationTree(text) {
  const children = [];
  String(text).trim().split(/\s+/).forEach((token, i) => {
    if (i) children.push(' ');
    const arrow = /^(->|<=>)\[([^\]]{1,40})\]$/.exec(token);
    if (arrow) children.push(el('span', { class: 'chem-arrow' }, [el('span', { class: 'chem-condition' }, [arrow[2]]), arrow[1] === '->' ? '⟶' : '⇌']));
    else if (ARROWS[token]) children.push(el('span', { class: 'chem-operator' }, [ARROWS[token]]));
    else children.push(...formula(token));
  });
  return el('span', { class: 'chem' }, children);
}

export const plugin = Object.freeze({
  id: 'chem',
  version: '1',
  formats: ['chem'],
  attributes: { chem: ['caption'] },
  render(format, body, attrs) {
    const rows = lines(body, 200);
    if (!rows.length) fail('empty chemistry block');
    return el('figure', {}, [el('div', { class: 'chem-lines' }, rows.map((row) => el('p', { class: 'chem-line' }, [equationTree(row)]))), caption(attrs.caption)]);
  },
  renderInline: (prefix, text) => equationTree(text),
});
export default plugin;
