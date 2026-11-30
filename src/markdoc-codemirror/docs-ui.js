// Documentation UI for the Markdoc editor: docs rendered as text (never HTML),
// hover tooltips, and an insert palette of every documented tag and notation.
import { StateEffect, StateField } from '@codemirror/state';
import { EditorView, hoverTooltip, showPanel, keymap } from '@codemirror/view';
import { hover, insertables } from '../markdoc-language/index.js';

/** Plain-text docs → DOM: blank lines separate paragraphs; two-space lines are code. */
export function renderDocs(docs, { title, summary } = {}) {
  const root = document.createElement('div');
  root.className = 'cm-markdoc-docs';
  if (title) { const h = document.createElement('strong'); h.textContent = title; root.append(h); }
  if (summary) { const p = document.createElement('p'); p.textContent = summary; root.append(p); }
  for (const block of String(docs ?? '').split(/\n\s*\n/)) {
    if (!block.trim()) continue;
    const lines = block.split('\n');
    const el = document.createElement(lines.every(line => line.startsWith('  ')) ? 'pre' : 'p');
    el.textContent = el.tagName === 'PRE' ? lines.map(line => line.slice(2)).join('\n') : block;
    root.append(el);
  }
  return root;
}

export function markdocHover(schema) {
  return hoverTooltip((view, pos) => {
    const found = hover(view.state.doc.toString(), pos, schema);
    if (!found) return null;
    return { pos: found.from, end: found.to, above: true, create: () => ({ dom: renderDocs(found.docs, { title: found.title, summary: found.summary }) }) };
  });
}

const togglePalette = StateEffect.define();
const paletteOpen = StateField.define({
  create: () => false,
  update: (open, tr) => tr.effects.reduce((value, effect) => (effect.is(togglePalette) ? effect.value : value), open),
});

function insertExample(view, source) {
  const { from } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const before = line.text.trim() ? '\n\n' : (line.number > 1 && view.state.doc.line(line.number - 1).text.trim() ? '\n' : '');
  const insert = before + source.replace(/\n?$/, '\n');
  const at = line.text.trim() ? line.to : from;
  view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, effects: togglePalette.of(false), scrollIntoView: true });
  view.focus();
}

function palettePanel(schema) {
  return view => {
    const entries = insertables(schema);
    const dom = document.createElement('div');
    dom.className = 'cm-markdoc-palette';
    dom.setAttribute('role', 'dialog');
    dom.setAttribute('aria-label', 'Insert a notation or tag');
    const search = document.createElement('input');
    search.type = 'search'; search.placeholder = 'Search notations and tags'; search.setAttribute('aria-label', 'Search notations and tags');
    const list = document.createElement('ul');
    const close = document.createElement('button');
    close.type = 'button'; close.textContent = 'Close'; close.onclick = () => { view.dispatch({ effects: togglePalette.of(false) }); view.focus(); };
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren();
      for (const entry of entries.filter(e => !q || `${e.title} ${e.summary} ${e.family}`.toLowerCase().includes(q))) {
        for (const example of entry.examples) {
          const li = document.createElement('li'), button = document.createElement('button');
          button.type = 'button';
          button.textContent = `${entry.title} · ${example.title}`;
          button.title = entry.summary;
          button.onclick = () => insertExample(view, example.source);
          const family = document.createElement('small'); family.textContent = ` ${entry.family}`;
          li.append(button, family, renderDocs(entry.docs, { summary: entry.summary }));
          list.append(li);
        }
      }
    };
    search.oninput = draw;
    dom.onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); close.onclick(); } };
    dom.append(search, close, list);
    draw();
    return { dom, top: true, mount: () => search.focus() };
  };
}

/** Command: open (or close) the insert palette. Hosts can call it from a button. */
export const openInsertPalette = view => { view.dispatch({ effects: togglePalette.of(!view.state.field(paletteOpen, false)) }); return true; };

export function markdocPalette(schema) {
  const panel = palettePanel(schema);
  return [
    paletteOpen,
    showPanel.computeN([paletteOpen], state => [state.field(paletteOpen) ? panel : null]),
    keymap.of([{ key: 'Mod-Alt-i', run: openInsertPalette }]),
    EditorView.baseTheme({
      '.cm-markdoc-docs': { maxWidth: '28rem', padding: '6px 10px', fontSize: '13px', lineHeight: '1.5' },
      '.cm-markdoc-docs pre': { margin: '4px 0', whiteSpace: 'pre-wrap' },
      '.cm-markdoc-palette': { maxHeight: '45vh', overflow: 'auto', padding: '8px 10px' },
      '.cm-markdoc-palette ul': { listStyle: 'none', margin: '6px 0 0', padding: '0' },
      '.cm-markdoc-palette li': { margin: '0 0 8px' },
      '.cm-markdoc-palette input': { width: '60%', marginRight: '8px' },
    }),
  ];
}
