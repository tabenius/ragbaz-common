import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {capturePublicationReview,matchesPublicationReview} from "../src/content/publication-review.js";
const bytes=s=>new TextEncoder().encode(s);
const file=(path="read.md",text="# A\r\n")=>({path,mediaType:"text/markdown",bytes:bytes(text)});
const input=()=>({revisionBytes:bytes('{"title":"Private fixture","source":"A"}'),files:[file("z.md"),file("a.md","Public excerpt")],policyVersion:"policy:1",audience:"public"});
test("binding is exact-byte, ordered, and contains no content",async()=>{
 const i=input(),r=await capturePublicationReview(i);
 assert.deepEqual(r.projection.map(f=>f.path),["a.md","z.md"]);
 assert.equal(r.revision.sha256,createHash("sha256").update(i.revisionBytes).digest("hex"));
 assert.equal(r.projection[0].sha256,createHash("sha256").update(i.files[1].bytes).digest("hex"));
 assert.ok(!JSON.stringify(r).includes("Private fixture"));
 assert.ok(Object.isFrozen(r.projection[0]));
 assert.equal(await matchesPublicationReview(JSON.parse(JSON.stringify(r)),{...i,files:[...i.files].reverse()}),true);
});
test("revision, metadata, policy, audience and projection changes invalidate binding",async()=>{
 const i=input(),r=await capturePublicationReview(i);
 for(const change of [{revisionBytes:bytes('{"title":"Changed","source":"A"}')},{policyVersion:"policy:2"},{audience:"other"},{files:[file("a.md","Public excerpt")]},{files:[...i.files.slice(0,1),file("a.md","Changed")]},{files:i.files.map(f=>({...f,mediaType:"text/plain"}))}])
  assert.equal(await matchesPublicationReview(r,{...i,...change}),false);
 assert.equal(await matchesPublicationReview({...r,approved:true},i),false);
});
test("captures immutable snapshots before awaiting",async()=>{
 const i=input(),original=input(),p=capturePublicationReview(i);
 i.revisionBytes.fill(0);i.files[0].bytes.fill(0);i.files[1].path="different.md";i.audience="other";
 assert.deepEqual(await p,await capturePublicationReview(original));
});
test("refuses unsafe or conflicting paths, media types, budgets and inputs",async()=>{
 for(const name of ["../a","a/../b","a%2fb","/absolute","a\\b","a//b","con.txt","a."])
  await assert.rejects(capturePublicationReview({...input(),files:[file(name)]}));
 for(const names of [["a.md","A.md"],["a","a/b"],["a/b","A"]])
  await assert.rejects(capturePublicationReview({...input(),files:names.map(n=>file(n))}));
 for(const patch of [{revisionBytes:bytes("")},{files:[]},{files:Array.from({length:65},(_,i)=>file(i+".md"))},{files:[{...file(),mediaType:"text/html; charset=utf-8"}]},{files:[{...file(),bytes:new Uint8Array(8*1024*1024)}]},{audience:""},{files:[{...file(),grant:true}]}])
  await assert.rejects(capturePublicationReview({...input(),...patch}));
});
