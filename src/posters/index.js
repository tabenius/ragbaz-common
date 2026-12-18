// @ragbaz/common/posters — server-side RAGBAZ poster rendering + parametric QR.
//
// Browserless A4 poster SVGs and a QR-from-URL binding, shared across RAGBAZ
// Cloudflare Workers. One implementation, several products. See README.md.
export { qrSVG, qrMatrix, qrPath, isColour } from "./qr.js";
export { renderPosterSVG, parsePiece, listPieces } from "./poster.js";
export { default as posterContent } from "./content.js";
