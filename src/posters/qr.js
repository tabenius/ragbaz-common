// Parametric QR — a pure function of the target URL. No browser, no stored
// asset: the QR materializes from the data at request time.
//
// Uses the `qrcode` package's core encoder only (Worker-safe — no fs/png),
// and emits the dark modules as a single SVG <path>.
// Uses the `qrcode` package's pure core encoder ONLY (qrcode/lib/core) — not
// the package index, which pulls in Node-only renderers (fs/zlib/pngjs). This
// keeps the module safe to bundle into a Cloudflare Worker.
import QRCore from "qrcode/lib/core/qrcode.js";

const ECLEVELS = new Set(["L", "M", "Q", "H"]);

/** Encode `data` into a QR module matrix. */
export function qrMatrix(data, ec = "H") {
  const errorCorrectionLevel = ECLEVELS.has(ec) ? ec : "H";
  const qr = QRCore.create(String(data), { errorCorrectionLevel });
  const size = qr.modules.size;
  const get = (r, c) => !!qr.modules.get(r, c); // BitMatrix.get returns 0/1
  return { size, get, version: qr.version, ec: errorCorrectionLevel };
}

/** The dark modules as an SVG path `d`, in a coordinate space of
 *  (size + 2*margin) units with the quiet zone included. */
export function qrPath(matrix, margin = 4) {
  const { size, get } = matrix;
  let d = "";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (get(r, c)) d += `M${c + margin},${r + margin}h1v1h-1z`;
    }
  }
  return d;
}

/** A standalone, self-contained QR as an SVG string.
 *  Scales to 100% of its box; `dark` is the module colour (ink by default). */
export function qrSVG(data, { ec = "H", margin = 4, dark = "#111111", bg = "#ffffff" } = {}) {
  const matrix = qrMatrix(data, ec);
  const extent = matrix.size + margin * 2;
  const path = qrPath(matrix, margin);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${extent} ${extent}" ` +
    `shape-rendering="crispEdges" role="img" aria-label="QR code for ${escapeAttr(data)}">` +
    (bg ? `<rect width="${extent}" height="${extent}" fill="${bg}"/>` : "") +
    `<path d="${path}" fill="${dark}"/>` +
    `</svg>`
  );
}

function escapeAttr(s) {
  return String(s).replace(/[&<>"]/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
}
