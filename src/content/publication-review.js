// Exact-byte review binding. The host owns all authorization decisions.
const MAX_BYTES = 8 * 1024 * 1024, MAX_FILES = 64;
const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
const keysAre=(o,keys)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const refuse=()=>{throw new Error("Invalid publication review input");};
const token=s=>typeof s==="string"&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(s);
function pathIsValid(path) {
 return typeof path==="string"&&path.length<=240&&path.split("/").every(p=>/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(p)&&!p.endsWith(".")&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p));
}
function captureBytes(value,budget) {
 if(!(value instanceof Uint8Array)||!(value.buffer instanceof ArrayBuffer)||value.byteLength>budget) refuse();
 return new Uint8Array(value);
}
async function describe(bytes){return Object.freeze({sha256:await hash(bytes),bytes:bytes.byteLength});}
export async function capturePublicationReview({revisionBytes,files,policyVersion,audience}={}) {
 if(!token(policyVersion)||!token(audience)||!Array.isArray(files)||!files.length||files.length>MAX_FILES) refuse();
 // Capture all input bytes and labels before the first asynchronous operation.
 const revision=captureBytes(revisionBytes,MAX_BYTES);
 if(!revision.length) refuse();
 let budget=MAX_BYTES-revision.length;
 const paths=new Set();
 const captured=files.map(file=>{
  if(!keysAre(file,["path","mediaType","bytes"])||!pathIsValid(file.path)||typeof file.mediaType!=="string"||file.mediaType.length>100||! /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(file.mediaType)) refuse();
  const normalized=file.path.toLowerCase();
  for(const p of paths) if(p===normalized||p.startsWith(normalized+"/")||normalized.startsWith(p+"/")) refuse();
  paths.add(normalized);
  const bytes=captureBytes(file.bytes,budget);
  budget-=bytes.byteLength;
  return {path:file.path,mediaType:file.mediaType,bytes};
 });
 captured.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 const revisionDescriptor=await describe(revision);
 const projection=Object.freeze(await Promise.all(captured.map(async f=>Object.freeze({path:f.path,mediaType:f.mediaType,...await describe(f.bytes)}))));
 return Object.freeze({schema:"ragbaz.publication-review/v1",policyVersion,audience,revision:revisionDescriptor,projection});
}
const sameBytes=(a,b)=>keysAre(a,["sha256","bytes"])&&a.sha256===b.sha256&&a.bytes===b.bytes;
// Expected must come from the host's trusted review store, never the requester.
// A match is only an integrity/freshness check, not proof of consent or authority.
export async function matchesPublicationReview(expected,input){
 try {
  const actual=await capturePublicationReview(input);
  return keysAre(expected,["schema","policyVersion","audience","revision","projection"])&&
   expected.schema===actual.schema&&expected.policyVersion===actual.policyVersion&&expected.audience===actual.audience&&
   sameBytes(expected.revision,actual.revision)&&Array.isArray(expected.projection)&&expected.projection.length===actual.projection.length&&
   actual.projection.every((f,i)=>{const e=expected.projection[i];return keysAre(e,["path","mediaType","sha256","bytes"])&&e.path===f.path&&e.mediaType===f.mediaType&&e.sha256===f.sha256&&e.bytes===f.bytes;});
 } catch {return false;}
}
