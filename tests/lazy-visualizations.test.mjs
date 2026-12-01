import test from 'node:test';
import assert from 'node:assert/strict';
import {createLazyVisualizationHost,visualizationFormats} from '../demo/markdoc-ragbaz/lazy-visualizations.js';

const root = formats => ({
  isConnected:true,
  querySelectorAll(){return formats.map(format=>({dataset:{format}}));}
});
test('lazy host does not load dependencies for prose-only pages',async()=>{
  let count=0;
  const host=createLazyVisualizationHost({load:()=>{count++;throw Error('must not load');}});
  assert.equal(await host.mount(root([])),false);
  assert.equal(count,0);
});
test('lazy host loads only for recognized visualizations and reuses one adapter',async()=>{
  let calls=0,mounts=0,disposes=0;
  const adapter={mountVisualizations(){mounts++;},disposeVisualizations(){disposes++;}};
  const host=createLazyVisualizationHost({load:async()=>{calls++;return adapter;}});
  assert.deepEqual(visualizationFormats(root(['bogus','chartjs','chartjs','cad-model'])),['chartjs','cad-model']);
  assert.equal(await host.mount(root(['chartjs'])),true);
  assert.equal(await host.mount(root(['cytoscape'])),true);
  await host.dispose(root([]));
  assert.equal(calls,1);assert.equal(mounts,2);assert.equal(disposes,1);
});
test('disposed generation does not mount a stale asynchronous renderer',async()=>{
  let release,mounts=0;
  const host=createLazyVisualizationHost({load:()=>new Promise(r=>{release=r;})});
  const page=root(['three-scene']);
  const pending=host.mount(page);
  await Promise.resolve();
  const disposal=host.dispose(page);
  release({mountVisualizations(){mounts++;},disposeVisualizations(){}});
  assert.equal(await pending,false);
  await disposal;
  assert.equal(mounts,0);
});

test('failed visualization import does not poison retry or disposal', async()=>{
  let attempts=0;
  const host=createLazyVisualizationHost({load:async()=>{
    if (++attempts===1) throw Error('offline');
    return {mountVisualizations(){},disposeVisualizations(){}};
  }});
  const page=root(['chartjs']);
  await assert.rejects(host.mount(page), /offline/);
  await host.dispose(page);
  assert.equal(await host.mount(page),true);
  assert.equal(attempts,2);
});

test('split host resolves only requested installed engines and shares geometry loader', async()=>{
  const counts={chart:0,graph:0,geometry:0};
  const loader=key=>async()=>{counts[key]++;return {mount(){throw Error('not reached for missing host');}};};
  const geometry=loader('geometry');
  const host=createLazyVisualizationHost({loaders:{chartjs:loader('chart'),cytoscape:loader('graph'),'three-scene':geometry,'cad-model':geometry}});
  const page=formats=>{
    const figures=formats.map(format=>({dataset:{},querySelector(selector){return selector.includes('template')?{dataset:{format}}:null;}}));
    return {isConnected:true,contains:f=>figures.includes(f),querySelectorAll:()=>figures};
  };
  await host.mount(page([]));
  await host.mount(page(['chartjs','chartjs','unknown']));
  assert.deepEqual(counts,{chart:1,graph:0,geometry:0});
  await host.mount(page(['cad-model','three-scene']));
  assert.deepEqual(counts,{chart:1,graph:0,geometry:1});
  await host.dispose();
});

test('public rendering entrypoints resolve without loading optional engines',async()=>{
  const visual = await import('@ragbaz/common/rendering/lazy-visualizations');
  const notation = await import('@ragbaz/common/rendering/lazy-notations');
  assert.equal(typeof visual.createLazyVisualizationHost,'function');
  assert.equal(typeof notation.createLazyNotationHost,'function');
  assert.equal(notation.NOTATION_ADAPTERS.srt,notation.NOTATION_ADAPTERS.vtt);
  assert.equal(notation.NOTATION_ADAPTERS.vtt,notation.NOTATION_ADAPTERS.subtitles);
});
