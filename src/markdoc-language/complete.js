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
      .map(name => ({ label: name, kind: 'attribute', detail: `${match[1]} attribute`, apply: `${name}=""` }));
    return options.length ? { from: offset - match[3].length, to: offset, options } : null;
  }
  if ((match = TAG.exec(before))) {
    const closing = match[1] === '/';
    const options = Object.entries(schema.tags)
      .filter(([name, tag]) => name.startsWith(match[2]) && !(closing && tag.selfClosing))
      .map(([name, tag]) => ({ label: name, kind: 'tag', detail: tag.description, apply: closing ? `${name} %}` : tag.selfClosing ? `${name} /%}` : `${name} %}` }));
    return options.length ? { from: offset - match[2].length, to: offset, options } : null;
  }
  if ((match = FENCE.exec(before))) {
    const options = schema.notations.flatMap(n => n.formats.map(format => ({ label: format, kind: 'notation', detail: `${n.id} notation` })))
      .filter(option => option.label.startsWith(match[3]));
    return options.length ? { from: offset - match[3].length, to: offset, options } : null;
  }
  return null;
}
