// The only hand-written grammar in the Markdoc editor support: a @lezer/markdown
// extension that recognises `{% … %}` tags inside Markdown text, so CodeMirror
// can highlight them incrementally. Everything semantic (validation, schema,
// completion) comes from Markdoc itself via ../markdoc-language. A conformance
// test checks these spans against Markdoc.parse on the corpus.
import { tags as t, styleTags } from '@lezer/highlight';

const OPEN = 123, PERCENT = 37, CLOSE = 125;  // { % }

function scanTag(cx, start) {
  // start points at "{%"; find the matching "%}" on the same block text.
  for (let i = start + 2; i < cx.end - 1; i += 1) {
    const c = cx.char(i);
    if (c === 34) { i += 1; while (i < cx.end && cx.char(i) !== 34) i += 1; continue; }  // skip "strings"
    if (c === PERCENT && cx.char(i + 1) === CLOSE) return i;
  }
  return -1;
}

function parts(cx, from, to) {
  const children = [cx.elt('MarkdocTagMark', from, from + 2)];
  const text = cx.slice(from + 2, to);
  const base = from + 2;
  const name = /^\s*(\/?)([A-Za-z][\w-]*)/.exec(text);
  let at = 0;
  if (name) {
    const start = base + name[0].length - name[2].length;
    children.push(cx.elt('MarkdocTagName', start, start + name[2].length));
    at = name[0].length;
  }
  const attribute = /([A-Za-z][\w-]*)=("[^"]*"|[^\s%"]+)|"[^"]*"|\$[A-Za-z][\w-]*/g;
  attribute.lastIndex = at;
  for (let m; (m = attribute.exec(text));) {
    const s = base + m.index;
    if (m[1]) {
      children.push(cx.elt('MarkdocAttributeName', s, s + m[1].length));
      const v = s + m[1].length + 1;
      children.push(cx.elt(m[2].startsWith('"') ? 'MarkdocString' : m[2].startsWith('$') ? 'MarkdocVariable' : 'MarkdocValue', v, v + m[2].length));
    } else children.push(cx.elt(m[0].startsWith('$') ? 'MarkdocVariable' : 'MarkdocString', s, s + m[0].length));
  }
  children.push(cx.elt('MarkdocTagMark', to, to + 2));
  return children;
}

/** @lezer/markdown extension: `{% tag attr="…" %}`, `{% /tag %}`, `{% tag /%}`. */
export const markdocTags = {
  defineNodes: ['MarkdocTag', 'MarkdocTagMark', 'MarkdocTagName', 'MarkdocAttributeName', 'MarkdocString', 'MarkdocValue', 'MarkdocVariable'],
  parseInline: [{
    name: 'MarkdocTag',
    parse(cx, next, pos) {
      if (next !== OPEN || cx.char(pos + 1) !== PERCENT) return -1;
      const close = scanTag(cx, pos);
      if (close < 0) return -1;
      return cx.addElement(cx.elt('MarkdocTag', pos, close + 2, parts(cx, pos, close)));
    },
    before: 'Emphasis',
  }],
  props: [styleTags({
    MarkdocTagMark: t.processingInstruction,
    MarkdocTagName: t.tagName,
    MarkdocAttributeName: t.attributeName,
    MarkdocString: t.string,
    MarkdocValue: t.literal,
    MarkdocVariable: t.variableName,
  })],
};
