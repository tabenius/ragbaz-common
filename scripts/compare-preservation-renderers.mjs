import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareStandaloneAssets} from './build-markdoc-ragbaz.mjs';
import {buildStandaloneBytes} from '../demo/markdoc-ragbaz/standalone.js';
const prev=resolve(process.argv[2]);
const previous=await import(pathToFileURL(resolve(prev,'scripts/build-markdoc-ragbaz.mjs')));
const prevStandalone=await import(pathToFileURL(resolve(prev,'demo/markdoc-ragbaz/standalone.js')));
const base=JSON.parse(await readFile(new URL('../demo/markdoc-ragbaz/registry.json',import.meta.url),'utf8'));
const source='# Portable fixture\n\nExact **åäö** words.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>window.INJECTED=true</script>\n';
const sourceBytes=new TextEncoder().encode(source);
const assets=await prepareStandaloneAssets(),oldAssets=await previous.prepareStandaloneAssets();
const stripScripts=html=>html.replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi,'$1$2');
for(const id of ['markdoc-ragbaz-sci-tufte','heartfulness','aether-prima-materia','aether-sun-and-moon','aether-blackening']){
 const config={...base,metaDocument:{id,version:1},policy:{...base.policy,origins:[]}};
 const old=await prevStandalone.buildStandaloneBytes({sourceBytes,config,assets:oldAssets});
 const next=await buildStandaloneBytes({sourceBytes,config,assets});
 assert.equal(stripScripts(next.html),stripScripts(old.html),id+' static HTML changed');
 assert.equal(next.payload.source,old.payload.source);
 console.log(id+' unchanged outside embedded scripts');
}
