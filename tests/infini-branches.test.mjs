import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { infiniGraph } from '../src/content/visualizations.js';

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
test('offline branches merge atomically and export to Infini', {
  skip: !existsSync(executablePath),
}, async t => {
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, viewport: { width: 1024, height: 660 } });
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(new URL('../demo/infini-fleet/mindmap.html', import.meta.url).href);
  const save = async button => {
    const pending = page.waitForEvent('download');
    await page.click(button);
    return JSON.parse(readFileSync(await (await pending).path(), 'utf8'));
  };
  const merge = async doc => {
    await page.setInputFiles('#file', { name:'input.json', mimeType:'application/json',
      buffer: Buffer.from(JSON.stringify(doc)) });
    await page.waitForFunction(() => document.getElementById('status').textContent.match(/new nodes|No merge/));
    const msg = await page.textContent('#status');
    await page.evaluate(() => { document.getElementById('status').textContent = ''; });
    return msg;
  };
  await page.click('#fresh');
  await page.fill('#idea','Crostini');
  await page.press('#idea','Enter');
  const base = await save('#save');
  await page.fill('#idea','Keep offline');
  await page.press('#idea','Enter');
  const first = await save('#save');
  const other = { ...base, nodes:[...base.nodes,{...first.nodes[1],id:'second',agent:'Reviewer',idea:'<img src=x>'}] };
  assert.match(await merge(other),/^1 new/);
  assert.match(await merge(first),/^0 new/);
  assert.equal(await page.locator('img').count(),0);
  const both = await save('#save');
  assert.equal(both.nodes.length,3);
  for (const patch of [{idea:'Overwrite'}, {id:'cycle',parent:'cycle'}, {id:'lost',parent:'unknown'}]) {
    assert.match(await merge({...base,nodes:[{...first.nodes[1],...patch}]}),/^No merge/);
    assert.deepEqual(await save('#save'),both);
  }
  const graph = infiniGraph(JSON.stringify(await save('#export')));
  assert.equal(graph.data.edges.length,2);
  assert.equal(graph.data.nodes.length,3);
  await page.setViewportSize({width:390,height:780});
  assert.equal(await page.evaluate(()=>document.body.scrollWidth),390);
  await page.press('#idea','Escape');
  const before = await page.getAttribute('svg','viewBox');
  await page.keyboard.press('h');
  assert.notEqual(await page.getAttribute('svg','viewBox'),before);
  assert.deepEqual(errors,[]);
});