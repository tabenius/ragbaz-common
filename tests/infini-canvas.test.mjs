import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { renderDocument } from '../src/content/markdoc-ragbaz.js';
import { infiniGraph } from '../src/content/visualizations.js';

const root = new URL('../demo/infini-fleet/', import.meta.url);
const data = readFileSync(new URL('fleet.json', root), 'utf8');
const options = { visualizations: { infini: { 'fleet.json': data }, interactive: ['cytoscape'] } };
test('infini projects authorized views into the shared graph renderer', async () => {
  const result = await renderDocument(readFileSync(new URL('fleet.mdoc', root), 'utf8'), options);
  assert.equal((result.html.match(/data-format="cytoscape"/g) || []).length, 2);
  assert.match(result.html, /Proposed · exports/);
  assert.match(result.html, /Mneme/);
  assert.doesNotMatch(result.html, /<script/);
  for (const src of ['../fleet.json', 'https://example.test/graph.json', 'missing.json']) {
    const bad = await renderDocument('{% infini src="' + src + '" /%}', options);
    assert.match(bad.html, /refusal/);
  }
  assert.throws(() => infiniGraph(data, 2));
  const graph = JSON.parse(data);
  graph.views[0].edges[0].target = 'absent';
  assert.throws(() => infiniGraph(JSON.stringify(graph)), /endpoint/);
});

const executablePath = '/usr/bin/google-chrome';
test('offline viewer switches maps, keeps focus and cycles palettes', { skip: !existsSync(executablePath) }, async () => {
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage({ offline: true, colorScheme: 'light' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(new URL('fleet.html#products', root).href);
    const focused = () => page.evaluate(() => document.activeElement === document.querySelector('svg:not([hidden])'));
    assert.equal(await focused(), true);
    assert.equal(await page.locator('#p').getAttribute('aria-pressed'), 'true');
    for (const key of ['1', '2']) {
      await page.keyboard.press(key);
      assert.equal(new URL(page.url()).hash, key === '1' ? '#storage' : '#products');
      await page.click('#plus');
      assert.equal(await focused(), true);
      await page.keyboard.press('h');
      await page.keyboard.press('0');
      assert.equal(await page.locator('svg:visible').getAttribute('viewBox'), '0 0 1240 825');
      await page.keyboard.press('n');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      assert.equal(await focused(), true);
    }
    await page.keyboard.press('f');
    await page.waitForSelector('body.ic-full.ic-idle', {timeout: 6000});
    await page.mouse.move(400, 280);
    await page.waitForSelector('body.ic-full:not(.ic-idle)');
    await page.keyboard.press('Escape');
    await page.waitForSelector('body:not(.ic-full)');
    assert.equal(await focused(), true);
    await page.evaluate(() => Object.defineProperty(document, 'fullscreenEnabled', {value:false}));
    await page.click('#screen');
    await page.waitForSelector('body.ic-full');
    await page.keyboard.press('f');
    await page.waitForSelector('body:not(.ic-full)');
    await page.keyboard.press('t');
    assert.equal(await page.locator('#skin').innerText(), 'Monochrome Paper');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
