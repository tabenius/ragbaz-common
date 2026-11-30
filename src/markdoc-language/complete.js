// Completion from the editor schema. Cases follow the official Markdoc language
// server (markdoc/language-server server/plugins/completion.ts): tag names after
// `{%`, closing tags, attribute names inside a tag; plus our notation fences.

const TAG = /\{%\s*(\/?)([\w-]*)$/;
const ATTRIBUTE = /\{%\s*([A-Za-z][\w-]*)((?:\s+[\w-]+=(?:"[^"]*"|[^\s%]+))*)\s+([\w-]*)$/;
const FENCE = /^(\s*)(```|~~~)([\w-]*)$/;

/**
 * @returns {{from: number, to: number, options: {label: string, kind: string, detail?: string, apply?: string}[]} | null}
 */
export function complete(source, offset, schema) {
  const text = String(source ?? '');
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const before = text.slice(lineStart, offset);
  let match;

  if ((match = ATTRIBUTE.exec(before))) {
    const tag = schema.tags[match[1]];
    if (!tag) return null;
    const present = new Set([...match[2].matchAll(/([\w-]+)=/g)].map(m => m[1]));
    const options = Object.keys(tag.attributes).filter(name => !present.has(name) && name.startsWith(match[3]))
      .map(name => ({ label: name, kind: 'attribute', detail: `${match[1]} attribute`, apply: `${name}=""`, ...(tag.docs ? { info: tag.docs } : {}) }));
    return options.length ? { from: offset - match[3].length, to: offset, options } : null;
  }
  if ((match = TAG.exec(before))) {
    const closing = match[1] === '/';
    const options = Object.entries(schema.tags)
      .filter(([name, tag]) => name.startsWith(match[2]) && !(closing && tag.selfClosing))
      .map(([name, tag]) => ({ label: name, kind: 'tag', detail: tag.summary ?? tag.description, apply: closing ? `${name} %}` : tag.selfClosing ? `${name} /%}` : `${name} %}`, ...(tag.docs ? { info: tag.docs } : {}) }));
    return options.length ? { from: offset - match[2].length, to: offset, options } : null;
  }
  if ((match = FENCE.exec(before))) {
    const options = schema.notations.flatMap(n => n.formats.map(format => ({ label: format, kind: 'notation', detail: n.summary ?? `${n.id} notation`, ...(n.docs ? { info: n.docs } : {}) })))
      .filter(option => option.label.startsWith(match[3]));
    return options.length ? { from: offset - match[3].length, to: offset, options } : null;
  }
  return null;
}

const TAG_AT = /\{%\s*\/?\s*([A-Za-z][\w-]*)/g;
const FENCE_AT = /^(\s*)(```|~~~)([\w-]+)/;

/** Documentation for the tag name or fence language under `offset`, or null. */
export function hover(source, offset, schema) {
  const text = String(source ?? '');
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const lineEnd = text.indexOf('\n', offset) < 0 ? text.length : text.indexOf('\n', offset);
  const line = text.slice(lineStart, lineEnd);
  for (const match of line.matchAll(TAG_AT)) {
    const from = lineStart + match.index + match[0].length - match[1].length, to = from + match[1].length;
    const tag = schema.tags[match[1]];
    if (tag && offset >= from && offset <= to) return { from, to, title: match[1], summary: tag.summary ?? tag.description, docs: tag.docs ?? '', examples: tag.examples ?? [] };
  }
  const fence = FENCE_AT.exec(line);
  if (fence) {
    const from = lineStart + fence[1].length + fence[2].length, to = from + fence[3].length;
    const notation = schema.notations.find(n => n.formats.includes(fence[3]));
    if (notation && offset >= from && offset <= to) return { from, to, title: `${fence[3]} · ${notation.id} notation`, summary: notation.summary ?? '', docs: notation.docs ?? '', examples: notation.examples ?? [] };
  }
  return null;
}

/** Everything that can be inserted, grouped by family, with docs and examples (for an insert palette). */
export function insertables(schema) {
  const tags = Object.entries(schema.tags).map(([name, tag]) => ({ family: `${tag.dialect} dialect`, id: name, title: name, summary: tag.summary ?? tag.description, docs: tag.docs ?? '', examples: tag.examples ?? [] }));
  const notations = schema.notations.map(n => ({ family: 'notations', id: n.id, title: `${n.id} (${n.formats.join(', ')})`, summary: n.summary ?? '', docs: n.docs ?? '', examples: n.examples ?? [] }));
  return [...notations, ...tags].filter(entry => entry.examples.length);
}
