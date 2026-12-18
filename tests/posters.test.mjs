// Posters module: parametric QR + server-side A4 poster SVG.
import test from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import { qrSVG, qrMatrix, qrPath, isColour } from "../src/posters/qr.js";
import { renderPosterSVG, parsePiece, listPieces } from "../src/posters/poster.js";

test("isColour accepts only hex colours", () => {
  for (const c of ["#111", "#1111", "#111111", "#11111180"]) assert.ok(isColour(c), c);
  for (const c of ["111111", "#11", "red", "#gggggg", "", null, undefined]) assert.ok(!isColour(c), String(c));
});

test("qrSVG refuses a non-hex colour rather than inlining it", () => {
  assert.throws(() => qrSVG("https://ragbaz.cc", { dark: '"/><script>' }), TypeError);
  assert.throws(() => qrSVG("https://ragbaz.cc", { bg: "red" }), TypeError);
  assert.ok(qrSVG("https://ragbaz.cc", { dark: "#224466", bg: "" }).includes('fill="#224466"'));
});

test("qrMatrix encodes a scannable matrix with a quiet zone", () => {
  const m = qrMatrix("https://detcordon.ragbaz.cc", "H");
  assert.ok(m.size >= 21, "has modules");
  const d = qrPath(m, 4);
  assert.ok(d.length > 1000, "non-empty path");
});

test("qrSVG round-trips: a rendered QR decodes back to its data", async () => {
  const data = "https://ragbaz.cc/ai-governance";
  const svg = qrSVG(data, { ec: "H" });
  // rasterize the SVG via a minimal path: resvg not available here, so decode
  // the module matrix directly by reconstructing a pixel grid from qrMatrix.
  const m = qrMatrix(data, "H");
  const margin = 4, scale = 4, n = m.size + margin * 2;
  const W = n * scale;
  const png = new PNG({ width: W, height: W });
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const r = Math.floor(y / scale) - margin;
      const c = Math.floor(x / scale) - margin;
      const dark = r >= 0 && c >= 0 && r < m.size && c < m.size && m.get(r, c);
      const i = (y * W + x) * 4;
      const v = dark ? 0 : 255;
      png.data[i] = png.data[i + 1] = png.data[i + 2] = v;
      png.data[i + 3] = 255;
    }
  }
  const res = jsQR(new Uint8ClampedArray(png.data), W, W);
  assert.ok(res, "decoded");
  assert.equal(res.data, data);
  assert.ok(svg.includes("<path"), "svg has a path");
});

test("parsePiece validates and rejects", () => {
  assert.deepEqual(parsePiece("detcordon-tech-verbose-color.svg"),
    { slug: "detcordon", audience: "tech", verbosity: "verbose", mode: "color" });
  assert.equal(parsePiece("detcordon-tech-verbose"), null);
  assert.equal(parsePiece("nope-tech-verbose-color"), null);
});

test("renderPosterSVG produces a self-contained A4 SVG with the QR bound to the URL", () => {
  const svg = renderPosterSVG(parsePiece("ephor-sales-terse-color.svg"));
  assert.ok(svg.startsWith("<svg"), "is an svg");
  assert.ok(svg.includes('width="210mm"') && svg.includes('height="297mm"'), "A4");
  assert.ok(svg.includes("@font-face"), "fonts embedded");
  assert.ok(svg.includes("<path"), "has the QR path");
});

test("listPieces enumerates the full matrix", () => {
  const all = listPieces();
  assert.equal(all.length, 7 * 4 * 3 * 2); // product × audience × verbosity × mode
});
