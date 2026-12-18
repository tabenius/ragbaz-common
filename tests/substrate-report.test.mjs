import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSubstrateReport,validateSubstrateReport,projectSubstrateReport} from '../src/widgets/substrate-report.js';
const source={id:'memory',configured:null,atomic_create_if_absent:true,durable_publication:false,range_reads:true,range_mode:'buffered-verified',transactions:false,maximum_object_bytes:'18446744073709551615',encrypted_at_rest:false,independent_recovery:false,resumable:false};
test('exact u64 declarations and conservative projection',()=>{
 const report=makeSubstrateReport('fixture',[source]);assert.deepEqual(validateSubstrateReport(report),report);
 const row=projectSubstrateReport(report)[0];assert.equal(row.state,'implementation declaration');assert.ok(row.fields.some(([k,v])=>k==='Independent recovery'&&v==='not guaranteed'));
 assert.ok(row.fields.some(([k,v])=>k==='Maximum logical object bytes'&&v===source.maximum_object_bytes));
 for(const update of [{maximum_object_bytes:9007199254740992},{maximum_object_bytes:'18446744073709551616'},{range_mode:'none'},{credential:'secret'},{id:'https://example.test'}])assert.throws(()=>makeSubstrateReport('fixture',[{...source,...update}]));
 assert.throws(()=>makeSubstrateReport('fixture',[source,source]));
 assert.throws(()=>makeSubstrateReport('fixture',[{...source,configured:'available'}]));
});
