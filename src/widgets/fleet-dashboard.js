/** Portable, read-only fleet dashboard projections. No fetching or authority. */
import {projectFleetDocument} from './fleet-observations.js';
import {summarizeOciInspection} from '../content/oci-inspection.js';
import {inspectEvidence} from '../content/evidence-inspector.js';
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const string=(x,n=255)=>typeof x==='string'&&x.length>0&&x.length<=n&&!/[\x00-\x1f\x7f]/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const commit=x=>typeof x==='string'&&/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(x);
const timestamp=x=>string(x,40)&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(x)&&Number.isFinite(Date.parse(x));
const bounded=(x,n)=>Array.isArray(x)&&x.length<=n;
const reject=()=>{throw new TypeError('Invalid fleet dashboard document');};
const row=(kind,title,state,fields)=>({kind,title,state,fields});
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const repoName=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(x);
const workflow=x=>typeof x==='string'&&/^[A-Za-z0-9._-]{1,250}\.ya?ml$/.test(x);

export function projectCiSnapshot(value,{now=Date.now(),maxAgeMs=300000}={}){
 if(!isObject(value)||value.schema!=='ragbaz.ci.snapshot/1'||!timestamp(value.started_at)||!timestamp(value.observed_at)||!bounded(value.pairs,16)||!value.pairs.length||!Number.isFinite(now)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0)reject();
 const start=Date.parse(value.started_at), end=Date.parse(value.observed_at);
 if(start>end)reject();
 const freshness=t=>t>now+30000?'clock-skew':now-t>maxAgeMs?'stale':'current';
 const seen=new Set();
 const pairs=value.pairs.map(p=>{
  if(!isObject(p)||!repoName(p.repository)||!workflow(p.workflow)||!commit(p.commit)||!bounded(p.observations,2)||!p.observations.length)reject();
  const id=JSON.stringify([p.repository,p.workflow,p.commit]);if(seen.has(id))reject();seen.add(id);
  const providers=new Map();
  for(const o of p.observations){
   if(!isObject(o)||o.schema!=='ragbaz.ci.run-observation/1'||o.workflow!==p.workflow||o.commit!==p.commit||!isObject(o.repository)||!['github','fleet-forge'].includes(o.repository.forge)||providers.has(o.repository.forge)||!timestamp(o.observed_at))reject();
   if(o.repository.forge==='github'&&o.repository.owner+'/'+o.repository.name!==p.repository)reject();
   const projected=projectFleetDocument(o), observed=Date.parse(o.observed_at);
   if(observed<start||observed>end)reject();
   const age=freshness(observed), match=o.availability==='available'?o.run.commit===p.commit:null;
   const qualification=age!=='current'?age:match===false?'commit mismatch':o.availability!=='available'?o.availability:o.run.status==='completed'?o.run.conclusion:o.run.status;
   providers.set(o.repository.forge,{provider:o.repository.forge,availability:o.availability,freshness:age,match,qualification,observed_at:o.observed_at,run:o.availability==='available'?{id:o.run.id,commit:o.run.commit,status:o.run.status,conclusion:o.run.conclusion??null}:null,fields:projected.fields});
  }
  if(!providers.has('github'))reject();
  return {repository:p.repository,workflow:p.workflow,commit:p.commit,github:providers.get('github'),local:providers.get('fleet-forge')??null};
 });
 return {schema:value.schema,observed_at:value.observed_at,freshness:freshness(end),pairs};
}

export function projectEvidenceDocument(value){
 if(!isObject(value))reject();
 if(value.schemaVersion==='ragbaz.oci-inspection/v1'){
  const s=summarizeOciInspection(value);
  return s.artifacts.map(a=>row('oci',a.artifactType??'Unspecified OCI artifact','reported-verified',[
   ['Manifest',a.digest],['Subject',a.subjectDigest??'none'],['Association',a.subjectStatus],['Referrers',String(a.referrerCount)],['Signature','not verified'],['Publication','not authorized']]));
 }
 if(value.schema==='ragbaz.evidence-inspector/1'){
  const s=inspectEvidence(value);
  return [row('evidence',s.subject.kind,'reported',[
   ['Subject SHA-256',s.subject.sha256],['Entries',String(s.entries.length)],['Verification','host required'],['Release','not authorized'],
   ...s.entries.map(e=>[e.type+' · '+e.label,e.status+(e.sha256?' · '+e.sha256:'')])])];
 }
 if(value.bomFormat==='CycloneDX'){
  const graph=projectDependencyGraph(value);
  const host=graph.nodes.filter(n=>n.providedBy==='host');
  return [row('sbom','CycloneDX '+value.specVersion,'declared inventory',[
   ['Components',String(graph.nodes.length)],['Declared dependency edges',String(graph.edges.length)],['Unresolved references',String(graph.unresolved)],['Host-provided components',String(host.length)],['Verification','not independently checked'],...host.slice(0,32).map(n=>['Host requirement',n.name+(n.version?' '+n.version:'')])])];
 }
 return [projectFleetDocument(value)];
}

export function projectDependencyGraph(value){
 if(!isObject(value))reject();
 if(value.schemaVersion==='ragbaz.oci-inspection/v1'){
  const s=summarizeOciInspection(value);
  return {kind:'oci',nodes:s.artifacts.map(a=>({id:a.digest,name:a.artifactType??'OCI artifact',providedBy:'unknown'})),edges:s.artifacts.filter(a=>a.subjectStatus==='verified-local-association').map(a=>({from:a.digest,to:a.subjectDigest,relation:'refers to'})),unresolved:s.artifacts.filter(a=>a.subjectStatus==='unresolved').length,authority:'reported'};
 }
 if(value.bomFormat!=='CycloneDX'||!['1.4','1.5','1.6','1.7'].includes(value.specVersion)||!bounded(value.components??[],10000)||!bounded(value.dependencies??[],10000))reject();
 const nodes=[],byRef=new Map();
 const root=value.metadata?.component;
 const stack=[...(value.components??[])];if(root!==undefined)stack.unshift(root);
 while(stack.length){
  const c=stack.shift();if(!isObject(c)||!string(c.name,512)||nodes.length>=10000||!bounded(c.components??[],10000))reject();
  if(stack.length+(c.components??[]).length+nodes.length>=10000)reject();
  stack.push(...(c.components??[]));
  const ref=c['bom-ref'];if(ref!==undefined&&(!string(ref,1024)||byRef.has(ref)))reject();
  const properties=c.properties??[];if(!bounded(properties,256))reject();
  const provided=properties.filter(x=>x?.name==='ragbaz:provided-by');
  if(provided.length>1)reject();
  const providedBy=['host','image'].includes(provided[0]?.value)?provided[0].value:'unknown';
  const node={id:'component-'+nodes.length,name:c.name,version:string(c.version,128)?c.version:null,providedBy};
  nodes.push(node);if(ref!==undefined)byRef.set(ref,node.id);
 }
 let unresolved=0,edges=[];const seen=new Set(),sources=new Set();
 for(const d of value.dependencies??[]){
  if(!isObject(d)||!string(d.ref,1024)||sources.has(d.ref)||!bounded(d.dependsOn??[],10000))reject();sources.add(d.ref);
  for(const child of d.dependsOn??[]){
   if(!string(child,1024)||edges.length+unresolved>=20000)reject();
   const id=JSON.stringify([d.ref,child]);if(seen.has(id))reject();seen.add(id);
   if(!byRef.has(d.ref)||!byRef.has(child)){unresolved++;continue;}
   edges.push({from:byRef.get(d.ref),to:byRef.get(child),relation:'declared depends on'});
  }
 }
 return {kind:'sbom',nodes,edges,unresolved,authority:'declared'};
}

/** Static portable Markdoc: no URLs, custom tags, data fetch or executable code.
 * All dynamic content is escaped as plain text; the caller owns disclosure. */
export function fleetSnapshotMarkdoc(snapshot,options){
 const report=projectCiSnapshot(snapshot,options);
 const lines=['---','schema: ragbaz.document/1','document:','  title: Fleet CI observations','---','','# Fleet CI observations','','Private operator snapshot; review disclosure before sharing. Reported outcomes are not attestations.','','Observed UTC: '+report.observed_at+' ('+report.freshness+')','','| Repository | Workflow | Requested commit | GitHub | Local Forge |','| --- | --- | --- | --- | --- |'];
 for(const p of report.pairs)lines.push('| '+[p.repository,p.workflow,p.commit,p.github.qualification,p.local?.qualification??'not configured'].map(v=>v.replace(/([\\|*_])/g,'\\$1')).join(' | ')+' |');
 return lines.join('\n')+'\n';
}
