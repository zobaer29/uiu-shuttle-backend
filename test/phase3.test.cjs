const {test}=require('node:test'),assert=require('node:assert/strict');
const {retentionPolicy,runGpsRetention}=require('../dist/retention');
const {listPage}=require('../dist/pagination');
const {historyParameters}=require('../dist/gps-history');
test('GPS retention is non-destructive by default and explicit deletion requires approval',()=>{
 assert.equal(retentionPolicy({}).mode,'observe');assert.equal(retentionPolicy({}).days,30);
 for(const env of [{GPS_RETENTION_MODE:'delete'},{GPS_RETENTION_MODE:'unknown'},{GPS_RETENTION_DAYS:'0'},{GPS_RETENTION_BATCHES:'101'}])assert.throws(()=>retentionPolicy(env));
 assert.equal(retentionPolicy({GPS_RETENTION_MODE:'delete',GPS_RETENTION_APPROVAL:'disposable-test-policy'}).mode,'delete');
});
test('observe retention only probes indexed expiry and never issues DELETE',async()=>{
 const calls=[];const report=await runGpsRetention(async(sql,values)=>{calls.push(sql);return {rows:[{expired:true,cutoff:'2026-10-20T00:00:00Z'}],rowCount:0};},retentionPolicy({}));
 assert.equal(calls.length,5);assert.ok(calls[0].includes('clock_timestamp'));assert.ok(calls.slice(1).every(sql=>sql.includes('SELECT EXISTS')));assert.ok(Object.values(report.tables).every(table=>table.deleted===0&&table.hasExpired));
});
test('retention delete batches have an outer cutoff recheck and bounded SKIP LOCKED selection',async()=>{
 let deletes=0;await runGpsRetention(async(sql)=>{if(sql.startsWith('DELETE')){assert.match(sql,/WHERE recorded_at<\$1 AND/);assert.match(sql,/LIMIT \$2 FOR UPDATE SKIP LOCKED/);deletes++;return {rowCount:5000,rows:[]};}return {rows:[{expired:true,cutoff:'2026-10-20T00:00:00Z'}],rowCount:0};},{...retentionPolicy({}),mode:'delete',batches:2});
 assert.equal(deletes,8);
});
test('directory pagination preserves arrays and supplies a bounded continuation cursor',async()=>{
 const headers={};const rows=await listPage(async(sql,values)=>{assert.deepEqual(values,[null,3]);assert.match(sql,/ORDER BY listing.id LIMIT/);return {rows:[{id:'a'},{id:'b'},{id:'c'}]};},'SELECT id FROM routes',[],{limit:2},{setHeader:(key,value)=>headers[key]=value});
 assert.deepEqual(rows,[{id:'a'},{id:'b'}]);assert.equal(headers['X-Next-Cursor'],'b');
});
test('legacy directories fail explicitly at 1000 rather than returning truncated records',async()=>{
 await assert.rejects(listPage(async()=>({rows:Array.from({length:1001},(_,id)=>({id}))}),'SELECT id FROM app_users',[],{}),/legacy response limit/);
 await assert.rejects(listPage(async()=>({rows:[]}),'SELECT id FROM routes',[],{after:'cursor'}),/explicit page limit/);
});
test('history requires a bounded valid time range and validated cursor',()=>{
 const query={from:'2026-11-01T00:00:00Z',to:'2026-11-02T00:00:00Z'};
 assert.equal(historyParameters(query).limit,100);
 for(const value of [{...query,to:query.from},{...query,to:'2026-12-01T00:00:00Z'},{...query,before:'garbage'},{...query,from:'invalid'}])assert.throws(()=>historyParameters(value));
});
test('concurrent oversized legacy snapshots all reject rather than leaking a truncated shared promise',async()=>{
 const {ShuttleController}=require('../dist/shuttle.controller');
 let resolve;const pending=new Promise(done=>resolve=done);
 const controller=new ShuttleController({query:()=>pending},{},{});
 const requests=[controller.activeTrips({user:{role:'admin'}}),controller.activeTrips({user:{role:'admin'}})];
 resolve({rows:Array.from({length:1001},(_,id)=>({id}))});
 const results=await Promise.allSettled(requests);assert.ok(results.every(result=>result.status==='rejected'&&result.reason.getStatus()===413));
});
