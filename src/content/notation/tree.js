// Shared helpers for notation plugins. Plugins return plain element trees
// `{name, attributes, children}`; the Markdoc renderer re-checks every element
// and attribute against its allowlist, so a plugin cannot emit markup directly.

export const el = (name, attributes = {}, children = []) => ({ name, attributes, children: children.filter((c) => c !== null && c !== undefined && c !== false) });
export const n = (value) => Number(Number(value).toFixed(2)).toString();
export const fail = (message) => { throw new Error(`Notation refused: ${message}`); };
export const SYMBOL_FONT = "Noto Sans Symbols 2,Segoe UI Symbol,Apple Symbols,DejaVu Sans,sans-serif";
export const MUSIC_FONT = 'Noto Music,Bravura Text,Segoe UI Symbol,serif';
export const TEXT_FONT = 'system-ui,sans-serif';

/** Leading `@name value` lines are fence attributes; the rest is the body. */
export function splitHeader(source, allowed = []) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const attributes = Object.create(null);
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^@([a-z][a-z-]{0,30})(?:\s*[:=]?\s+(.*))?$/.exec(lines[i].trim());
    if (!m) break;
    if (!allowed.includes(m[1])) fail(`unknown attribute @${m[1]} (allowed: ${allowed.map((a) => '@' + a).join(', ') || 'none'})`);
    if (m[1] in attributes) fail(`duplicate attribute @${m[1]}`);
    const value = (m[2] ?? 'true').trim();
    if (value.length > 300) fail(`attribute @${m[1]} exceeds 300 characters`);
    attributes[m[1]] = value;
  }
  return { attributes, body: lines.slice(i).join('\n').replace(/^\n+/, '') };
}

export const flag = (value) => value === 'true' || value === 'yes' || value === '';
export function boundedNumber(value, fallback, min, max, name) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) fail(`@${name} must be between ${min} and ${max}`);
  return number;
}
export const lines = (body, max = 500) => {
  const out = String(body).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('%'));
  if (out.length > max) fail(`more than ${max} lines`);
  return out;
};
export const caption = (text) => (text ? el('figcaption', {}, [text]) : null);
