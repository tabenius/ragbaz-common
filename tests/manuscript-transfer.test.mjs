import test from 'node:test';
import assert from 'node:assert/strict';
import {createManuscriptTransfer,readManuscriptTransfer} from '../src/manuscript-transfer.js';
const origin='https://pieces.ragbaz.cc';
const draft={id:'local-1',title:'Example',source:'# Notes',theme:'heartfulness'};
test('portable manuscript transfer roundtrips without network or authority',async()=>{
  const bundle=await createManuscriptTransfer(origin,[draft]);
  assert.deepEqual(await readManuscriptTransfer(JSON.stringify(bundle)),bundle.payload);
  assert.equal(bundle.sha256.length,64);
});
test('refuses credential fields, foreign origins, duplicate IDs and oversized sources',async()=>{
  for(const [host,items] of [[origin,[{...draft,token:'secret'}]],['https://evil.example',[draft]],[origin,[draft,draft]],[origin,[{...draft,source:'å'.repeat(65537)}]]]){
    await assert.rejects(createManuscriptTransfer(host,items));
  }
});
test('detects changed bytes and rejects excess envelope fields',async()=>{
  const bundle=await createManuscriptTransfer(origin,[draft]);
  bundle.payload.manuscripts[0].source='changed';
  await assert.rejects(readManuscriptTransfer(JSON.stringify(bundle)),/integrity/);
  await assert.rejects(readManuscriptTransfer(JSON.stringify({...bundle,ownerToken:'secret'})));
});
