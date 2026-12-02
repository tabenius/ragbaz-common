import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCiSnapshot,projectEvidenceDocument,projectDependencyGraph,fleetSnapshotMarkdoc} from '../src/widgets/fleet-dashboard.js';
import {parseDocument} from '../src/content/markdoc-ragbaz.js';
import {mountFleetDashboard} from '../src/widgets/fleet-dashboard-widget.js';
const at='2026-12-01T22:00:00Z',now=Date.parse(at),sha='a'.repeat(64),commit='b'.repeat(40);
const observation={schema:'ragbaz.ci.run-observation/1',repository:{forge:'github',owner:'tabenius',name:'artifacts'},workflow:'ci.yml',commit,observed_at:at,availability:'available',run:{id:'1',status:'completed',commit,conclusion:'passed'}};
const local={...observation,repository:{forge:'fleet-forge',owner:'mirrors',name:'artifacts'},run:{...observation.run,commit:'c'.repeat(40)}};
const snapshot={schema:'ragbaz.ci.snapshot/1',started_at:at,observed_at:at,pairs:[{repository:'tabenius/artifacts',workflow:'ci.yml',commit,observations:[observation,local]}]};
test('qualify each provider independently, never accept a different or stale commit',()=>{
 const p=projectCiSnapshot(snapshot,{now}).pairs[0];
 assert.equal(p.github.qualification,'passed');
 assert.equal(p.local.qualification,'commit mismatch');
 assert.equal(projectCiSnapshot(snapshot,{now:now+301000}).pairs[0].github.qualification,'stale');
 assert.equal(projectCiSnapshot(snapshot,{now:now-31000}).freshness,'clock-skew');
 const {run:_,...missing}=local;
 assert.equal(projectCiSnapshot({...snapshot,pairs:[{...snapshot.pairs[0],observations:[observation,{...missing,availability:'unavailable',reason:'hidden'}]}]},{now}).pairs[0].local.qualification,'unavailable');
 for(const observations of [[local],[observation,observation],[{...observation,commit:'d'.repeat(40)}]])assert.throws(()=>projectCiSnapshot({...snapshot,pairs:[{...snapshot.pairs[0],observations}]},{now}));
});
test('portable Markdoc has no provider URLs, executable tags or external assets',()=>{
 const doc=fleetSnapshotMarkdoc(snapshot,{now});
 const parsed=parseDocument(doc);
 assert.equal(parsed.manifest.schema,'ragbaz.document/1');
 assert.equal(parsed.tags.length,0);
 assert.equal(parsed.manifest.assets.length,0);
 assert.match(doc,/commit mismatch/);
 assert.doesNotMatch(doc,/https?:\/\//);
});
test('OCI and WeftMark evidence use shared conservative inspectors',()=>{
 const manifest='sha256:'+sha;
 const oci={schemaVersion:'ragbaz.oci-inspection/v1',artifacts:[{digest:manifest,artifactType:'application/zip',subjectStatus:'none',referrers:[],layers:[],integrity:'verified',signature:'not-verified',identity:'not-verified',trust:'not-assessed',publication:'not-authorized'}]};
 assert.equal(projectEvidenceDocument(oci)[0].state,'reported-verified');
 assert.equal(projectDependencyGraph(oci).nodes.length,1);
 assert.throws(()=>projectEvidenceDocument({...oci,artifacts:[{...oci.artifacts[0],publication:'authorized'}]}));
 const ev={schema:'ragbaz.evidence-inspector/1',subject:{kind:'artifact',sha256:sha},entries:[{type:'check',label:'CI',status:'passed',subject_sha256:'d'.repeat(64)}]};
 assert.match(JSON.stringify(projectEvidenceDocument(ev)),/stale/);
});
test('SBOM dependency graph distinguishes host requirements and unresolved references',()=>{
 const sbom={bomFormat:'CycloneDX',specVersion:'1.6',metadata:{component:{name:'builder','bom-ref':'root'}},components:[{name:'linux','bom-ref':'kernel',properties:[{name:'ragbaz:provided-by',value:'host'}]}],dependencies:[{ref:'root',dependsOn:['kernel','absent']}]};
 const g=projectDependencyGraph(sbom);
 assert.equal(g.nodes[1].providedBy,'host');
 assert.equal(g.edges.length,1);assert.equal(g.unresolved,1);
 assert.match(JSON.stringify(projectEvidenceDocument(sbom)),/Host requirement/);
 assert.throws(()=>projectDependencyGraph({...sbom,components:[...sbom.components,...sbom.components]}));
});
test('Akka doctor and RebSync preservation never claim runner or remote availability',()=>{
 const doctor={schema:'ragbaz.akka.doctor/1',observed_at:at,target:'core',kernel:'linux',source:{mounted:true,read_only:true},out:{mounted:true,writable:true},tools:{rustc:'1.98.1'},recipes:['auto'],runner_availability:'not-assessed',image_digest:null};
 assert.match(JSON.stringify(projectEvidenceDocument(doctor)),/not assessed/);
 const report={schema:'rbq.ci-output-preservation.v1',observed_at:at,manifest_sha256:sha,commit,run_id:'1',objects:2,declared_bytes:6,verified_objects:1,verified_bytes:3,not_bound:0,not_verified:1,scope:'selected-store-original-bytes',remote_recovery:'not-assessed'};
 assert.equal(projectEvidenceDocument(report)[0].state,'incomplete');
 assert.throws(()=>projectEvidenceDocument({...report,verified_objects:2}));
});
test('dashboard DOM safely renders comparison and supports explicit static export',()=>{
 class Node{constructor(tag){this.tag=tag;this.children=[];this.value='';this.listeners={};this.textContent='';}append(...xs){for(const x of xs){x.parentNode=this;this.children.push(x);}}replaceChildren(...xs){this.children=[];this.append(...xs);}setAttribute(){}addEventListener(k,f){this.listeners[k]=f;}removeEventListener(k){delete this.listeners[k];}}
 const root=new Node('root');root.ownerDocument={createElement:t=>new Node(t)};
 const dispose=mountFleetDashboard(root,[snapshot,{...observation,workflow:'<img onerror=alert(1)>'}]);
 const flatten=n=>[n,...n.children.flatMap(flatten)];
 assert.ok(flatten(root).some(n=>n.textContent==='Exact-commit CI comparison'));
 assert.ok(flatten(root).some(n=>n.textContent==='<img onerror=alert(1)>'));
 assert.ok(!flatten(root).some(n=>n.tag==='img'));
 flatten(root).find(n=>n.textContent==='Prepare portable Markdoc').listeners.click();
 assert.match(flatten(root).find(n=>n.tag==='textarea').value,/ragbaz.document\/1/);
 dispose();assert.equal(root.children.length,0);
});

test('provider runner report never turns unavailable into zero runners',()=>{
 const report={schema:'ragbaz.akka.runner-observation/1',repository:{forge:'github',owner:'fixture',name:'repo'},observed_at:at,coverage:'first-page-only',availability:'available',counts:{idle:1,busy:2,offline:3,unknown:4}};
 assert.equal(projectEvidenceDocument(report)[0].state,'available');
 const {counts:_,...base}=report;
 assert.equal(projectEvidenceDocument({...base,availability:'unavailable'})[0].state,'unavailable');
 assert.throws(()=>projectEvidenceDocument({...report,availability:'unavailable'}));
 assert.throws(()=>projectEvidenceDocument({...report,counts:{...report.counts,idle:101}}));
});
