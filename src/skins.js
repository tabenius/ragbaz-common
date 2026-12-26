// ragbaz.skin.v1 — the suite's shared skin contract. A skin names a look as
// composable layers: a palette and a palette-driven background texture. It is
// self-contained *data*, never a pointer to anything fetchable — there is no
// external image or font URL anywhere — so a consumer can render it inside a
// strict no-third-party CSP (e.g. Dash). Imported or shared skins are validated
// against this schema and the fixed pattern set before they are stored or shown.
//
// This module is portable: no DOM, storage, or network. Each consumer maps the
// palette keys to its own CSS custom properties and provides the texture CSS;
// the fixed backdrop ids and palette keys below are the shared vocabulary.
//
// Reconciliation plan: artifacts doc/plans/THEMING-RECONCILIATION.md (TH-B lifts
// this here; TH-C/TH-D bring the Pieces presentation and dialogdoc themes onto it).

export const SCHEMA = 'ragbaz.skin.v1';

// The built-in chrome themes. 'system' follows the OS light/dark preference; the
// rest force a base palette. Consumers may add custom skins on top.
export const THEMES = ['system', 'light', 'dark', 'explorer'];

// The fixed backdrop set. Each is a pure CSS pattern (the consumer supplies the
// rules) tinted from the active palette, so it adapts to any skin and loads
// nothing. 'none' means no texture.
export const BACKDROPS = ['none', 'grid', 'dots', 'weave', 'topo', 'mesh'];

// The one shared palette vocabulary. A skin may set any subset; a consumer maps
// each to its own token names and derives the rest.
export const PALETTE_KEYS = ['bg', 'surface', 'fg', 'muted', 'accent', 'edge'];

export const MAX_INTENSITY = 1;

// Signature backdrops for the built-in themes — subtle, palette-driven.
export const BUILTIN_BACKDROP = { system: 'dots', light: 'grid', dark: 'dots', explorer: 'topo' };

// The canonical palettes for the forced built-in themes, as ragbaz.skin.v1 data.
// 'system' has no fixed palette (it follows the OS), so it is not listed here.
// Explorer's palette is the navy/amber operator look (see widgets/operator-theme.css).
export const BUILTINS = [
  { schema: SCHEMA, id: 'light', label: 'Light', base: 'light',
    palette: { bg: '#f6f5f1', surface: '#ffffff', fg: '#1b1b20', muted: '#5b5b66', accent: '#28634d', edge: '#e4e2da' },
    backdrop: { pattern: BUILTIN_BACKDROP.light, intensity: 0.33 } },
  { schema: SCHEMA, id: 'dark', label: 'Dark', base: 'dark',
    palette: { bg: '#0e0f15', surface: '#171923', fg: '#eceef5', muted: '#a4a9bb', accent: '#8f82f2', edge: '#2e2e36' },
    backdrop: { pattern: BUILTIN_BACKDROP.dark, intensity: 0.33 } },
  { schema: SCHEMA, id: 'explorer', label: 'Explorer', base: 'dark',
    palette: { bg: '#0e1621', surface: '#151f2c', fg: '#f4efe6', muted: '#a7b3c2', accent: '#f0b666', edge: '#465970' },
    backdrop: { pattern: BUILTIN_BACKDROP.explorer, intensity: 0.33 } },
];

// Strict hex only (#rgb / #rrggbb / #rrggbbaa). Because it cannot contain ';' or
// '}', a palette value is safe to interpolate into injected CSS text, and a
// consumer's style API would drop anything else anyway.
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * Validate an untrusted value (a stored entry or a decoded shared skin) against
 * the schema and the fixed sets. Returns a clean, normalised skin or null — it
 * never throws, and never passes anything unchecked to storage or the DOM.
 * @param {unknown} value
 * @returns {object | null}
 */
export function parseSkin(value) {
  if (!value || typeof value !== 'object') return null;
  const v = /** @type {Record<string, unknown>} */ (value);
  if (v.schema !== SCHEMA) return null;
  if (typeof v.id !== 'string' || !ID.test(v.id)) return null;
  if (typeof v.label !== 'string' || !v.label.trim() || v.label.length > 60) return null;
  if (v.base !== 'light' && v.base !== 'dark') return null;
  const bd = /** @type {Record<string, unknown>} */ (v.backdrop);
  if (!bd || typeof bd !== 'object' || Array.isArray(bd)) return null;
  if (!BACKDROPS.includes(/** @type {string} */ (bd.pattern))) return null;
  const intensity = typeof bd.intensity === 'number' && Number.isFinite(bd.intensity)
    ? Math.min(MAX_INTENSITY, Math.max(0, bd.intensity)) : 0.5;
  const pal = /** @type {Record<string, unknown>} */ (v.palette);
  if (!pal || typeof pal !== 'object' || Array.isArray(pal)) return null;
  if (Object.keys(pal).some((k) => !PALETTE_KEYS.includes(k))) return null; // no unknown keys
  const palette = {};
  for (const key of PALETTE_KEYS) {
    const c = pal[key];
    if (c === undefined) continue;
    if (typeof c !== 'string' || !HEX.test(c)) return null; // a bad colour rejects the whole skin
    palette[key] = c.toLowerCase();
  }
  // Optional: the reading-copy presentation a consumer should prefer for this
  // skin (so a piece and its dashboard can share one look). A safe id only; the
  // shared module does not know any consumer's template catalogue, so the
  // consumer checks membership. A present-but-malformed value rejects the skin.
  let document;
  if (v.document !== undefined) {
    if (typeof v.document !== 'string' || !ID.test(v.document)) return null;
    document = v.document;
  }
  const skin = { schema: SCHEMA, id: v.id, label: v.label.trim(), base: v.base, palette, backdrop: { pattern: bd.pattern, intensity } };
  if (document !== undefined) skin.document = document;
  return skin;
}

const toBytes = (text) => new TextEncoder().encode(text);
const fromBytes = (bytes) => new TextDecoder().decode(bytes);

/** base64url of the skin JSON — the skin travels *in* the code, not referenced by it. */
export function encodeSkin(skin) {
  const b64 = btoa(String.fromCharCode(...toBytes(JSON.stringify(skin))));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode and validate a base64url skin code; null if malformed or invalid. */
export function decodeSkin(code) {
  try {
    const b64 = String(code).replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return parseSkin(JSON.parse(fromBytes(bytes)));
  } catch { return null; }
}

/** Pull a skin out of a `#skin=<code>` share link, a `?skin=` query, or a bare code. */
export function skinFromShare(input) {
  const m = String(input).match(/[#?&]skin=([^#?&\s]+)/);
  return decodeSkin(m ? m[1] : String(input).trim());
}
