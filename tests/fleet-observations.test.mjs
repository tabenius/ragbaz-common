import test from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetDocument as project,projectFleetDocuments} from '../src/widgets/fleet-observations.js';
import {mountFleetObservations} from '../src/widgets/fleet-widget.js';
const repository={forge:'github',owner:'tabenius',name:'artifacts'};
const stamp='2026-12-01T22:00:00Z',commit='a'.repeat(40),sha='b'.repeat(64);
const run={schema:'ragbaz.ci.run-observation/1',repository,workflow:'CI',availability:'available',observed_at:stamp,commit,run:{id:'1',status:'completed',commit,conclusion:'passed',web_url:'https://example.test/secret?token=hidden'}};
test('availability is not failure and commit mismatch is not hidden',()=>{
 assert.equal(project(run).state,'passed');
 assert.equal(project({...run,run:{...run.run,commit:'c'.repeat(40)}}).fields.find(x=>x[0]==='Commit match')[1],'different');
 for(const availability of ['missing','unsupported','unavailable']){
   const {run:_,...base}=run;
   assert.equal(project({...base,availability,reason:'private diagnostic'}).state,availability);
   assert.throws(()=>project({...run,availability,reason:'private diagnostic'}));
 }
 assert.throws(()=>project({...run,run:{...run.run,status:'queued'}}));
 assert.throws(()=>project({...run,repository:{owner:'x',name:'x'}}));
 assert.doesNotMatch(JSON.stringify(project(run)),/token=hidden/);
});
test('outputs are declared only; storage locations never rendered',()=>{
 const o={schema:'ragbaz.ci.outputs/1',repository,workflow:'CI',run_id:'1',commit,created_at:stamp,bucket:'private',prefix:'private/',objects:[{key:'sbom.json',sha256:sha,size:12}],sbom:'sbom.json'};
 const out=project(o);
 assert.equal(out.state,'reported');assert.doesNotMatch(JSON.stringify(out),/private|sbom.json/);
 assert.throws(()=>project({...o,objects:[...o.objects,...o.objects]}));
 assert.throws(()=>project({...o,sbom:'missing'}));
 assert.throws(()=>project({...o,objects:[{key:'../secret',size:1,sha256:sha}]}));
});
test('forge capability, placement and mirror are distinct observations',()=>{
 const endpoint={schema:'ragbaz.forge.endpoint/1',id:'local',dialect:'forgejo',credential_ref:'file:/secret',capabilities:{workflow_runs:true,workflow_dispatch:true,variables:true,pull_mirrors:true,oci_registry:true}};
 assert.doesNotMatch(JSON.stringify(project(endpoint)),/secret/);
 const local={...repository,forge:'fleet-forge'};
 assert.equal(project({schema:'ragbaz.ci.placement/1',repository,local,target:'both',updated_at:stamp}).state,'both');
 assert.equal(project({schema:'ragbaz.forge.mirror-observation/1',source:repository,destination:local,mode:'host-push',availability:'available',observed_at:stamp,verified:false,refs_sha256:sha,ref_count:2}).state,'available');
});
test('Akka provenance is unsigned and does not display recipe arguments',()=>{
 const a={_type:'https://in-toto.io/Statement/v1',predicateType:'https://slsa.dev/provenance/v1',subject:[{name:'output',digest:{sha256:sha}}],predicate:{buildDefinition:{buildType:'https://ragbaz.cc/akka/ci/v1',externalParameters:{recipe:'secret command'},internalParameters:{target:'core'},resolvedDependencies:[{uri:'oci://ragbaz-akka:core',digest:{sha256:sha}}]},runDetails:{builder:{id:'https://ragbaz.cc/akka/core'},metadata:{startedOn:stamp,finishedOn:stamp},byproducts:[{name:'outcome',content:'failure (act exit 1)'}]}}};
 const out=project(a);assert.equal(out.state,'reported failure');assert.doesNotMatch(JSON.stringify(out),/secret command/);assert.match(JSON.stringify(out),/not verified/);
 assert.throws(()=>project({...a,predicateType:'other'}));
});
test('bounds and invalid documents fail closed',()=>{
 assert.throws(()=>projectFleetDocuments(Array(257).fill(run)));
 assert.throws(()=>projectFleetDocuments([run,{schema:'ragbaz.ci.dispatch/1'}]));
});
test('DOM mounts use text, filter and unmount',()=>{
 class Node{constructor(tag){this.tag=tag;this.children=[];this.value='';this.listeners={};this.textContent='';}append(...xs){for(const x of xs){x.parentNode=this;this.children.push(x);}}replaceChildren(...xs){this.children=[];this.append(...xs);}setAttribute(){}addEventListener(k,f){this.listeners[k]=f;}removeEventListener(k){delete this.listeners[k];}}
 const root=new Node('root');root.ownerDocument={createElement:t=>new Node(t)};
 const dispose=mountFleetObservations(root,[{...run,workflow:'<img onerror=alert(1)>'}]);
 const flatten=n=>[n,...n.children.flatMap(flatten)];
 assert.ok(flatten(root).some(n=>n.textContent==='<img onerror=alert(1)>'));
 assert.ok(!flatten(root).some(n=>n.tag==='img'));
 const filter=flatten(root).find(n=>n.tag==='input');filter.value='nonexistent';filter.listeners.input();
 assert.ok(flatten(root).some(n=>n.textContent==='No matching observations.'));
 dispose();assert.equal(root.children.length,0);
});
