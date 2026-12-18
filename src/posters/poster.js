// Parametric A4 poster → SVG, rendered server-side (no browser).
//
// A poster is a pure function of (product × audience × verbosity × mode), drawn
// into a 210×297mm SVG with units in millimetres. The QR is bound to the
// product's canonical URL and materialized at render time via lib/posters/qr.mjs
// — nothing is pre-baked. Fonts are embedded (EB Garamond + JetBrains Mono) so
// the SVG is self-contained and prints identically anywhere.
import content from "./content.js";
import marks from "./marks.js";
import { FONT_FACE_CSS } from "./fonts.js";
import { qrMatrix, qrPath } from "./qr.js";

const SERIF = "'EB Garamond', Georgia, serif";
const MONO = "'JetBrains Mono', ui-monospace, monospace";
const INK = "#111111";
const INK_SOFT = "#3a3a3a";
const META = "#6f6f6f";
const ACCENT = "#b8521f";
const PT = 0.3527; // pt → mm

const PRODUCTS = Object.fromEntries(content.products.map((p) => [p.slug, p]));
const AUD_LABEL = content.audiences; // {tech:'Engineering', ...}

/** Parse "ephor-sales-terse-color[.svg]" → parts (or null). */
export function parsePiece(piece) {
  const m = String(piece).replace(/\.svg$/i, "").match(
    /^([a-z0-9]+)-(tech|sales|mgmt|research)-(verbose|terse|minimal)-(color|print)$/i);
  if (!m) return null;
  const [, slug, audience, verbosity, mode] = m;
  if (!PRODUCTS[slug]) return null;
  return { slug, audience: audience.toLowerCase(), verbosity: verbosity.toLowerCase(), mode: mode.toLowerCase() };
}

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const escAttr = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Coarse advance-width model (em fraction of font size) for line wrapping.
// Good enough for layout; refine with real metrics later.
const EM = { monoN: 0.6, serifN: 0.5, serifI: 0.49 };
function wrapText(text, maxMm, sizeMm, kind) {
  const em = kind === "mono" ? EM.monoN : kind === "italic" ? EM.serifI : EM.serifN;
  const maxChars = Math.max(8, Math.floor(maxMm / (sizeMm * em)));
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const cand = line ? line + " " + w : w;
    if (cand.length > maxChars && line) { lines.push(line); line = w; }
    else line = cand;
  }
  if (line) lines.push(line);
  return lines;
}

function textBlock(lines, x, y, { size, font, fill, weight = 400, italic = false, spacing = 0, lineMm, anchor = "start" } = {}) {
  const lh = lineMm ?? size * 1.4;
  const tspans = lines.map((ln, i) =>
    `<tspan x="${x}" dy="${i === 0 ? 0 : lh}">${esc(ln)}</tspan>`).join("");
  return `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" fill="${fill}"` +
    ` font-weight="${weight}"${italic ? ' font-style="italic"' : ""}` +
    (spacing ? ` letter-spacing="${spacing}"` : "") +
    (anchor !== "start" ? ` text-anchor="${anchor}"` : "") + `>${tspans}</text>`;
}

/** Nest a standalone mark <svg> into a positioned box, scaled to fit. */
function placeMark(svg, x, y, size) {
  const open = svg.match(/<svg[^>]*>/i)[0];
  const viewBox = (open.match(/viewBox="([^"]+)"/i) || [, "0 0 120 120"])[1];
  const inner = svg.slice(open.length).replace(/<\/svg>\s*$/i, "");
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${viewBox}" ` +
    `preserveAspectRatio="xMidYMid meet" overflow="visible">${inner}</svg>`;
}

function qrFragment(url, x, y, size) {
  const m = qrMatrix(url, "H");
  const extent = m.size + 8; // margin 4 each side
  const d = qrPath(m, 4);
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 ${extent} ${extent}" ` +
    `shape-rendering="crispEdges"><rect width="${extent}" height="${extent}" fill="#fff"/>` +
    `<path d="${d}" fill="${INK}"/></svg>`;
}

/** Render one poster to an SVG string. */
export function renderPosterSVG(parts) {
  const { slug, audience, verbosity, mode } = parts;
  const p = PRODUCTS[slug];
  const a = p.audiences[audience];
  const isColor = mode === "color";
  const accent = isColor ? ACCENT : INK;
  const ruleColor = isColor ? ACCENT : INK;
  const eyebrowColor = isColor ? ACCENT : META;
  const mark = marks[slug][isColor ? "color" : "print"];
  const isMonoName = (p.name_class || "").includes("mono");

  const W = 210, H = 297, M = 19;
  const x0 = M, x1 = W - M, colW = x1 - x0;
  const out = [];

  // page + registration ticks
  out.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);
  out.push(`<path d="M8,14 V8 H14 M${W - 8},${H - 14} V${H - 8} H${W - 14}" fill="none" stroke="${ruleColor}" stroke-width="0.3" opacity="0.55"/>`);

  // 1. header
  const eyebrow = `${p.category} · ${AUD_LABEL[audience]}`.toUpperCase();
  out.push(textBlock([eyebrow], x0, 24, { size: 3.1, font: MONO, fill: eyebrowColor, weight: 500, spacing: 0.6 }));
  out.push(textBlock([`${p.index} / ${content.total}`], x1, 24, { size: 3.1, font: MONO, fill: eyebrowColor, weight: 500, spacing: 0.4, anchor: "end" }));
  out.push(`<line x1="${x0}" y1="28" x2="${x1}" y2="28" stroke="${ruleColor}" stroke-width="0.3"/>`);

  // 2. identity — mark + wordmark
  const markSize = 36, markY = 50;
  out.push(placeMark(mark, x0, markY, markSize));
  const nameX = x0 + markSize + 10;
  if (isMonoName) {
    out.push(textBlock([p.name], nameX, markY + 23, { size: 18, font: MONO, fill: INK, weight: 700, spacing: 2.4 }));
  } else {
    out.push(textBlock([p.name], nameX, markY + 24, { size: 23, font: SERIF, fill: INK, weight: 500 }));
  }
  out.push(textBlock([p.system], nameX, markY + 32, { size: 3.3, font: MONO, fill: META, spacing: 0.5 }));

  // 3. body
  let y = 118;
  if (verbosity === "minimal") {
    const lines = wrapText(a.oneliner, colW - 10, 8, "italic");
    out.push(textBlock(lines, x0, y, { size: 8, font: SERIF, fill: INK, italic: true, lineMm: 11 }));
  } else {
    const tl = wrapText(a.tagline, colW, 6.7, "italic");
    out.push(textBlock(tl, x0, y, { size: 6.7, font: SERIF, fill: INK, italic: true, lineMm: 8.8 }));
    y += tl.length * 8.8 + 6;

    const desc = verbosity === "verbose" ? a.desc : a.desc_terse;
    const dl = wrapText(desc, colW - 6, 4.7, "serif");
    out.push(textBlock(dl, x0, y, { size: 4.7, font: SERIF, fill: INK_SOFT, lineMm: 7.5 }));
    y += dl.length * 7.5 + 8;

    if (verbosity === "verbose") {
      out.push(`<line x1="${x0}" y1="${y - 4.5}" x2="${x0}" y2="${y + 1}" stroke="${ruleColor}" stroke-width="0.5"/>`);
      out.push(textBlock([a.proof], x0 + 4, y, { size: 3.3, font: MONO, fill: INK, spacing: 0.2 }));
      y += 9;
    }

    const feats = (verbosity === "terse" ? a.features.slice(0, 4) : a.features);
    out.push(`<line x1="${x0}" y1="${y - 1}" x2="${x1}" y2="${y - 1}" stroke="${ruleColor}" stroke-width="0.3"/>`);
    y += 5;
    let fx = x0;
    const fsize = 3.3, gap = 6;
    for (const f of feats) {
      const w = (("— " + f).length) * fsize * EM.monoN;
      if (fx + w > x1) { fx = x0; y += 6; }
      out.push(`<text x="${fx}" y="${y}" font-family="${MONO}" font-size="${fsize}" fill="${INK}"><tspan fill="${META}">— </tspan>${esc(f)}</text>`);
      fx += w + gap;
    }
  }

  // 4. footer — QR (bound to product URL) + colophon
  const fy = 252;
  out.push(`<line x1="${x0}" y1="${fy}" x2="${x1}" y2="${fy}" stroke="${ruleColor}" stroke-width="0.3"/>`);
  const qrSize = 30, qrY = fy + 6;
  out.push(`<rect x="${x0}" y="${qrY}" width="${qrSize + 4}" height="${qrSize + 4}" fill="none" stroke="${accent}" stroke-width="0.3"/>`);
  out.push(qrFragment(p.url, x0 + 2, qrY + 2, qrSize));
  const metaX = x0 + qrSize + 12;
  out.push(textBlock(["SCAN → PRODUCT PAGE"], metaX, qrY + 8, { size: 2.6, font: MONO, fill: eyebrowColor, spacing: 0.55 }));
  out.push(textBlock([p.url.replace(/^https?:\/\//, "")], metaX, qrY + 14, { size: 3.6, font: MONO, fill: INK, weight: 500 }));

  const variant = `${AUD_LABEL[audience]} · ${verbosity} · ${isColor ? "colour" : "print"}`.toUpperCase();
  const colo = [
    `<text x="${x1}" y="${qrY + 8}" text-anchor="end" font-family="${MONO}" font-size="2.6" letter-spacing="0.6" fill="${INK}" font-weight="700">RAGBAZ</text>`,
    `<text x="${x1}" y="${qrY + 13}" text-anchor="end" font-family="${MONO}" font-size="2.5" letter-spacing="0.4" fill="${INK}">${esc(variant)}</text>`,
    `<text x="${x1}" y="${qrY + 18}" text-anchor="end" font-family="${MONO}" font-size="2.5" letter-spacing="0.3" fill="${META}">${isColor ? "COLOUR" : "MONOCHROME"} POSTER · A4 · ${content.date}</text>`,
    `<text x="${x1}" y="${qrY + 23}" text-anchor="end" font-family="${MONO}" font-size="2.5" letter-spacing="0.3" fill="${META}">SET IN EB GARAMOND &amp; JETBRAINS MONO</text>`,
  ].join("");
  out.push(colo);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 ${W} ${H}" ` +
    `role="img" aria-label="${escAttr(p.name)} poster — ${escAttr(AUD_LABEL[audience])} ${verbosity}">` +
    `<style>${FONT_FACE_CSS}</style>${out.join("")}</svg>`;
}

export function listPieces() {
  const out = [];
  for (const p of content.products)
    for (const aud of Object.keys(content.audiences))
      for (const v of content.verbosity)
        for (const m of content.modes)
          out.push(`${p.slug}-${aud}-${v}-${m}`);
  return out;
}
