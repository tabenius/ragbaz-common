import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {renderDocument} from '../src/content/markdoc-ragbaz.js';
import {dedup,placement,recovery,topology,evacuation,stream,hashChain,offset,LAB_IDS} from '../src/content/preservation-models.js';
import {buildPreservation} from '../scripts/build-preservation.mjs';

test('lab registration is explicit, authored fallback remains and uninstalled widgets refuse',async()=>{
 const source='---\ndialects: [labs@1]\n---\n{% lab ref="cas" title="Experiment" %}\nFallback.\n{% /lab %}';
 const yes=await renderDocument(source,{labs:['cas']});assert.equal(yes.clean,true,yes.diagnostics.join(';'));assert.match(yes.html,/data-lab="cas"/);assert.match(yes.html,/Fallback/);
 const no=await renderDocument(source);assert.equal(no.clean,false);assert.doesNotMatch(no.html,/<section[^>]*data-lab/);assert.match(no.html,/Fallback/);
 const wrong=await renderDocument(source.replace('ref="cas"','ref="https://evil.example/x"'),{labs:['cas']});assert.equal(wrong.clean,false);
});
test('educational model invariants',async()=>{
 assert.deepEqual([dedup(true,true).physical,dedup(false,true).physical],[5,8]);
 assert.equal(placement(true,false).filter(x=>x.available).length,1);assert.ok(placement(true,true).every(x=>x.available));
 assert.equal(recovery(3,true).at(-1).status,'failed');assert.equal(recovery(2,false).at(-1).status,'pending');
 assert.equal(topology(true,true,true).domains,0);
 for(const mode of ['lifeboat','balanced','continuity'])for(const seconds of [1,5,30,180]){
  const r=evacuation({mode,seconds,rate:4,capacity:350}),seen=new Set();assert.ok(r.elapsed<=seconds&&r.bytes<=350);
  for(const u of r.steps){assert.ok(u.requires.every(id=>seen.has(id)));seen.add(u.id);}
 }
 assert.equal(stream(5,3).prefix,12);assert.equal(stream(12,2).complete,true);
 const a=await hashChain(['a','b','c']),b=await hashChain(['a','B','c']);assert.equal(a[0].digest,b[0].digest);assert.notEqual(a[2].digest,b[2].digest);
 assert.equal(offset('9007199254740993').loss,true);assert.equal(offset('18446744073709551615').exact,'18446744073709551615');assert.throws(()=>offset('18446744073709551616'));
});
test('PWA build is deterministic and offline manifest pins exact bytes',async()=>{
 const root=await mkdtemp(join(tmpdir(),'atlas-'));try{
  const a=await buildPreservation({output:join(root,'a')}),b=await buildPreservation({output:join(root,'b')});assert.equal(a.release,b.release);
  const html=await readFile(join(a.directory,'index.html'),'utf8');for(const id of LAB_IDS)assert.match(html,new RegExp('data-lab="'+id+'"'));
  const r=JSON.parse(await readFile(join(a.directory,'release.json'),'utf8'));for(const [name,digest] of Object.entries(r.files))assert.equal(createHash('sha256').update(await readFile(join(a.directory,name))).digest('hex'),digest);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('real browser: eight labs, narrow layout, reactive change and offline reload',async t=>{
 const executable=['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
 if(!executable){if(process.env.CI)throw Error('Chromium required');t.skip('Chromium unavailable');return;}
 const {chromium}=await import('playwright-core');const root=await mkdtemp(join(tmpdir(),'atlas-browser-'));let browser,server;
 try{
  await buildPreservation({output:root});
  const mime={'html':'text/html','js':'text/javascript','css':'text/css','webmanifest':'application/manifest+json','json':'application/json','png':'image/png','md':'text/plain'};
  server=createServer(async(req,res)=>{const u=new URL(req.url,'http://localhost');const name=u.pathname==='/preservation/'?'index.html':u.pathname.slice('/preservation/'.length);if(!u.pathname.startsWith('/preservation/')||!/^[a-z0-9][a-z0-9.-]*$/.test(name)){res.writeHead(404).end();return;}try{res.setHeader('content-type',mime[name.split('.').at(-1)]||'application/octet-stream');res.setHeader('content-security-policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; img-src 'self'; base-uri 'none'");res.end(await readFile(join(root,name)));}catch{res.writeHead(404).end();}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({executablePath:executable,headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow'});const page=await context.newPage();const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/preservation/');
  await page.waitForFunction(()=>document.querySelectorAll('[data-ready=true]').length===8);
  await page.getByLabel('Shared deduplication domain').uncheck();
  const interruption=page.locator('[data-lab=evacuation] label').filter({hasText:'Actual interruption'}).locator('input[type=range]');
  await interruption.press('Home');
  assert.match(await page.locator('[data-lab=evacuation]').innerText(),/0 \/ [1-9]/);
  await interruption.press('End');
  assert.match(await page.locator('[data-lab=cas]').innerText(),/Separate security domains/);
  await page.getByLabel('Alter second observation').check();await page.getByLabel('Recompute entire chain').check();
  await page.waitForFunction(()=>document.querySelector('[data-lab=forensics]').innerText.includes('Mismatch'));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/preservation/sw.js'));
  await context.setOffline(true);await page.reload();await page.waitForFunction(()=>document.querySelectorAll('[data-ready=true]').length===8);
  assert.deepEqual(errors,[]);
  await context.setOffline(false);await page.setViewportSize({width:1440,height:1000});await page.reload();await page.waitForFunction(()=>document.querySelectorAll('[data-ready=true]').length===8);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});}
});
