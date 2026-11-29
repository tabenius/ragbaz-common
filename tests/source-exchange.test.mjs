import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { importPiecesSource, exportPiecesSource, createSourceBundle, readSourceBundle } from "../src/content/source-exchange.js";
const piece = {title:"Synthetic fixture",source:"# Exact\r\nÅ å 😀\r\n",theme:"heartfulness"};
test("existing Pieces source format round trips without normalization", async () => {
  const draft = importPiecesSource(exportPiecesSource(piece));
  assert.deepEqual(draft,piece);
  const bundle = await createSourceBundle(draft);
  assert.equal(bundle.sourceIntegrity.digest,createHash("sha256").update(piece.source,"utf8").digest("hex"));
  assert.equal(bundle.sourceIntegrity.bytes,Buffer.byteLength(piece.source));
  assert.deepEqual(await readSourceBundle(JSON.stringify(bundle)),piece);
});
test("styled source import cannot carry its supplied HTML into the new draft", () => {
  const text=JSON.stringify({schema:"ragbaz.piece-export/v2",piece,readingCopy:{html:"<!doctype html><p>Example</p>"}});
  assert.deepEqual(importPiecesSource(text),piece);
  assert.equal(JSON.parse(exportPiecesSource(importPiecesSource(text))).readingCopy,undefined);
});
test("unknown fields and noncanonical surrogate data are refused", () => {
  for(const field of ["accountId","readingKey","release","__proto__"]) {
    assert.throws(()=>importPiecesSource(JSON.stringify({schema:"ragbaz.piece-export/v1",piece:{...piece,[field]:"unexpected"}})));
  }
  assert.throws(()=>exportPiecesSource({...piece,source:"\ud800"}));
  assert.throws(()=>exportPiecesSource({...piece,source:"é".repeat(65537)}));
});
test("integrity mismatch and extra metadata refuse import", async () => {
  const bundle=await createSourceBundle(piece);
  await assert.rejects(readSourceBundle(JSON.stringify({...bundle,piece:{...piece,source:"changed"}})));
  await assert.rejects(readSourceBundle(JSON.stringify({...bundle,grant:"not a grant"})));
  await assert.rejects(readSourceBundle(JSON.stringify({...bundle,sourceIntegrity:{...bundle.sourceIntegrity,bytes:0}})));
});
