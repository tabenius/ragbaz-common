import test from 'node:test';
import assert from 'node:assert/strict';
import {graphDiagram} from '../src/widgets/fleet-dashboard-widget.js';
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.textContent='';}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(k,v){this.attrs[k]=v;}
}
const doc={createElement:t=>new Node(t),createElementNS:(_,t)=>new Node(t)};
const flatten=n=>[n,...n.children.flatMap(flatten)];
test('bounded visual graph renders arrows, literal names, and disclosed truncation',()=>{
 const nodes=Array.from({length:80},(_,i)=>({id:String(i),name:i===0?'<script>literal</script>':'node '+i}));
 const edges=nodes.slice(1).map(n=>({from:'0',to:n.id,relation:'declared input'}));
 const result=flatten(graphDiagram(doc,{kind:'provenance',nodes,edges}));
 const svg=result.find(n=>n.tag==='svg');
 assert.match(svg.attrs['aria-label'],/24 of 80 nodes/);
 assert.equal(result.filter(n=>n.tag==='polygon').length,23);
 assert.ok(result.some(n=>n.textContent==='<script>literal</script>'));
 assert.ok(!result.some(n=>n.tag==='script'));
 assert.ok(result.some(n=>n.textContent.includes('23 of 79 declared edges')));
});
