// Portable, user-selected manuscript transfer. No credentials, grants or network I/O.
// Integrity is not authenticity: a digest does not establish ownership.
const ORIGINS = new Set(['https://pieces.ragbaz.cc','https://dash.ragbaz.cc','https://app.ragbaz.cc','https://ragbaz.cc']);
const SCHEMA = 'ragbaz.local-manuscript-transfer/v1';
const MAX_BYTES = 2 * 1024 * 1024;
const encoder = new TextEncoder();
const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k));
const bounded = (v, max) => typeof v === 'string' && encoder.encode(v).length <= max;
function normalize(input) {
  if (!exact(input,['schema','origin','manuscripts']) || input.schema !== SCHEMA || !ORIGINS.has(input.origin) || !Array.isArray(input.manuscripts) || input.manuscripts.length > 100) throw Error('Invalid transfer envelope');
  const ids = new Set();
  const manuscripts = input.manuscripts.map(m => {
    if (!exact(m,['id','title','source','theme']) || typeof m.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(m.id) || ids.has(m.id) || !bounded(m.title,800) || !bounded(m.source,128*1024) || !bounded(m.theme,80)) throw Error('Invalid manuscript');
    ids.add(m.id);
    return {id:m.id,title:m.title,source:m.source,theme:m.theme};
  });
  const result = {schema:SCHEMA,origin:input.origin,manuscripts};
  if (encoder.encode(JSON.stringify(result)).length > MAX_BYTES) throw Error('Transfer too large');
  return result;
}
async function digest(payload) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(payload)))), b => b.toString(16).padStart(2,'0')).join('');
}
export async function createManuscriptTransfer(origin, manuscripts) {
  const payload = normalize({schema:SCHEMA,origin,manuscripts});
  return {payload,sha256:await digest(payload)};
}
export async function readManuscriptTransfer(text) {
  if (!bounded(text,MAX_BYTES+1024)) throw Error('Transfer too large');
  const envelope = JSON.parse(text);
  if (!exact(envelope,['payload','sha256']) || typeof envelope.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(envelope.sha256)) throw Error('Invalid digest');
  const payload = normalize(envelope.payload);
  if (await digest(payload) !== envelope.sha256) throw Error('Transfer integrity check failed');
  return payload;
}
