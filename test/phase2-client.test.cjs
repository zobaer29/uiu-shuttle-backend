const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),Module=require('node:module');
const ts=require('typescript');
const path=require('node:path');
const file=path.resolve(__dirname,'../../uiu_shattle/src/services/operations.ts');
const loaded=new Module(file);loaded._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const {createLocationLease,mergeSnapshot,newerFix,gpsState,recoverTrip,reconcileSnapshot}=loaded.exports;
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;return {promise:new Promise(r=>resolve=r),resolve:value=>resolve(value)};}
test('student map and uploader share one watcher; final unsubscribe removes it',async()=>{
 let watches=0,removed=0;
 const lease=createLocationLease({permission:async()=>true,enabled:async()=>true,watch:async()=>{watches++;return {remove:()=>removed++};}});
 const one=lease.subscribe(()=>{}),two=lease.subscribe(()=>{});await tick();assert.equal(watches,1);
 one();assert.equal(removed,0);two();assert.equal(removed,1);
});
test('unmount during permission does not register a watcher',async()=>{
 const permission=deferred();let watches=0;
 const lease=createLocationLease({permission:()=>permission.promise,enabled:async()=>true,watch:async()=>{watches++;return {remove(){}};}});
 const stop=lease.subscribe(()=>{});stop();permission.resolve(true);await tick();assert.equal(watches,0);
});
test('late asynchronous watcher is removed, and remount waits rather than creating a duplicate',async()=>{
 const pending=deferred();let watches=0,removed=0;
 const lease=createLocationLease({permission:async()=>true,enabled:async()=>true,watch:async()=>{watches++;return watches===1?pending.promise:{remove:()=>removed++};}});
 const stop=lease.subscribe(()=>{});await tick();stop();const next=lease.subscribe(()=>{});assert.equal(watches,1);
 pending.resolve({remove:()=>removed++});await tick();assert.equal(removed,1);assert.equal(watches,2);next();assert.equal(removed,2);
});
for(const [name,permission,enabled] of [['permission denial',false,true],['GPS disabled',true,false]])test(name+' is visible without starting a watcher',async()=>{
 let error,watches=0;const lease=createLocationLease({permission:async()=>permission,enabled:async()=>enabled,watch:async()=>{watches++;return {remove(){}};}});
 const stop=lease.subscribe((p,e)=>error=e);await tick();assert.match(error,/denied|disabled/);assert.equal(watches,0);stop();
});
test('watcher initialization and runtime service failures are visible',async()=>{
 let error,callback;
 const failed=createLocationLease({permission:async()=>true,enabled:async()=>true,watch:async()=>{throw new Error('Device GPS failure');}});
 const stop=failed.subscribe((p,e)=>error=e);await tick();assert.equal(error,'Device GPS failure');stop();
 const lease=createLocationLease({permission:async()=>true,enabled:async()=>true,watch:async(next,onError)=>{callback=onError;return {remove(){}};}});
 const done=lease.subscribe((p,e)=>error=e);await tick();callback('GPS service lost');assert.equal(error,'GPS service lost');done();
});
const trip={id:'trip',route_id:'route',latitude:1,longitude:2,recorded_at:'2026-11-19T08:00:20Z'};
test('stale snapshots and out-of-order events cannot overwrite a newer fix, including null GPS',()=>{
 const old={...trip,latitude:0,recorded_at:'2026-11-19T08:00:00Z'};
 assert.equal(mergeSnapshot([trip],[old])[0].latitude,1);assert.equal(newerFix(trip,old).latitude,1);
 assert.equal(mergeSnapshot([trip],[{...old,recorded_at:null}])[0].latitude,1);
});
test('terminal events survive stale snapshots and a new event survives an overlapping snapshot',()=>{
 assert.deepEqual(reconcileSnapshot([trip],[trip],true,new Set(['trip'])),[]);
 assert.deepEqual(reconcileSnapshot([trip],[],false,new Set()),[trip]);
 assert.deepEqual(reconcileSnapshot([trip],[],true,new Set()),[]);
});
test('reconnect reconciliation retains newer coordinates; GPS state ages and disconnects explicitly',()=>{
 const now=Date.parse(trip.recorded_at);assert.equal(gpsState(trip,true,now),'live');
 assert.equal(gpsState(trip,true,now+30001),'stale');assert.equal(gpsState(trip,false,now),'disconnected');
 assert.equal(gpsState({...trip,latitude:null},true,now),'unavailable');
 assert.equal(mergeSnapshot([trip],[{...trip,latitude:3,recorded_at:'2026-11-19T08:00:25Z'}])[0].latitude,3);
});
test('server state overrides any locally persisted trip and rejects cross-driver or ended recovery',()=>{
 assert.equal(recoverTrip(null,'driver'),null);
 assert.deepEqual(recoverTrip({id:'server-trip',driver_id:'driver',status:'active',direction:'return',capacity:32,passenger_count:null,occupancy_version:0},'driver').id,'server-trip');
 for(const value of [{id:'local-trip'}, {id:'ended',driver_id:'driver',status:'completed'},{id:'wrong-driver',driver_id:'other',status:'active'}, {message:'Unauthorized'},{id:'bad-count',driver_id:'driver',status:'active',direction:'outbound',capacity:32,passenger_count:33,occupancy_version:0}])assert.throws(()=>recoverTrip(value,'driver'));
});
test('retry restarts a failed GPS service without creating concurrent watchers',async()=>{
 let enabled=false,watches=0,removed=0,error;
 const lease=createLocationLease({permission:async()=>true,enabled:async()=>enabled,watch:async()=>{watches++;return {remove:()=>removed++};}});
 const stop=lease.subscribe((p,e)=>error=e);await tick();assert.match(error,/disabled/);
 enabled=true;lease.retry();await tick();assert.equal(watches,1);lease.retry();await tick();assert.equal(removed,1);assert.equal(watches,2);stop();assert.equal(removed,2);
});
