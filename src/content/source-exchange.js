// Portable source-only exchange. Not a release, grant, attestation or identity.
const THEMES = Object.freeze(["heartfulness","markdoc-ragbaz-sci-tufte","aether-prima-materia","aether-sun-and-moon","aether-blackening"]);
const SOURCE_MAX = 128 * 1024, FILE_MAX = 3 * 1024 * 1024, HTML_MAX = 2 * 1024 * 1024;
const encoder = new TextEncoder();
const keysAre = (obj, keys) => obj !== null && typeof obj === "object" && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj,key));
function refuse() { throw new Error("Unsupported or invalid source exchange"); }
function utf8(text, max) {
  if (typeof text !== "string" || text.length > max || /[\uD800-\uDFFF]/u.test(text)) refuse();
  const bytes = encoder.encode(text);
  if (bytes.length > max) refuse();
  return bytes;
}
function parseJSON(text) {
  utf8(text, FILE_MAX);
  try { return JSON.parse(text); } catch { return refuse(); }
}
function validatePiece(piece) {
  if (!keysAre(piece, ["title","source","theme"]) ||
      typeof piece.title !== "string" || !piece.title.trim() || piece.title.length > 200 ||
      typeof piece.source !== "string" || !piece.source.trim() || !THEMES.includes(piece.theme)) refuse();
  utf8(piece.title, 800);
  utf8(piece.source, SOURCE_MAX);
  return { title: piece.title, source: piece.source, theme: piece.theme };
}
export function importPiecesSource(text) {
  const input = parseJSON(text);
  const styled = input?.schema === "ragbaz.piece-export/v2";
  if (!keysAre(input, styled ? ["schema","piece","readingCopy"] : ["schema","piece"]) ||
      (!styled && input.schema !== "ragbaz.piece-export/v1")) refuse();
  if (styled) {
    if (!keysAre(input.readingCopy, ["html"]) || typeof input.readingCopy.html !== "string" ||
        !/^\s*<!doctype html>/i.test(input.readingCopy.html)) refuse();
    utf8(input.readingCopy.html, HTML_MAX);
  }
  // Never transfer embedded HTML, identity, capabilities, or consent.
  return validatePiece(input.piece);
}
export function exportPiecesSource(piece) {
  return JSON.stringify({schema:"ragbaz.piece-export/v1",piece:validatePiece(piece)},null,2) + "\n";
}
async function digest(bytes) {
  const hash = await globalThis.crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("");
}
// Describe the exact UTF-8 source only, not the title, theme, or package bytes.
// A hash match is integrity, not identity, authenticity, or permission.
export async function describeSource(piece) {
  const draft = validatePiece(piece);
  const bytes = utf8(draft.source,SOURCE_MAX);
  return {algorithm:"sha-256",digest:await digest(bytes),bytes:bytes.length};
}
export async function createSourceBundle(piece) {
  const draft = validatePiece(piece);
  return {schema:"ragbaz.source-bundle/v1",piece:draft,sourceIntegrity:await describeSource(draft)};
}
export async function readSourceBundle(text) {
  const input = parseJSON(text);
  if (!keysAre(input,["schema","piece","sourceIntegrity"]) ||
      input.schema !== "ragbaz.source-bundle/v1" ||
      !keysAre(input.sourceIntegrity,["algorithm","digest","bytes"])) refuse();
  const draft = validatePiece(input.piece);
  const actual = await describeSource(draft);
  const expected = input.sourceIntegrity;
  if (expected.algorithm !== actual.algorithm || expected.digest !== actual.digest ||
      expected.bytes !== actual.bytes) refuse();
  return draft;
}
