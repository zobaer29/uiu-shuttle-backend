// Run against an authorized staging environment, never production by default.
// LOAD_TEST_URL=https://staging.example CONCURRENCY=50 REQUESTS=1000 node scripts/load-test.cjs
const { performance } = require('node:perf_hooks');
async function main() {
 const base = process.env.LOAD_TEST_URL;
 if (!base) throw new Error('Set LOAD_TEST_URL to an authorized staging environment');
 const concurrency = Number(process.env.CONCURRENCY || 50);
 const requests = Number(process.env.REQUESTS || 1000);
 if (![concurrency,requests].every(Number.isInteger) || concurrency<1 || concurrency>500 || requests<1 || requests>100000) throw new Error('Use concurrency 1–500 and requests 1–100000');
 let next=0, failures=0;
 const latency=[], statuses={};
 const started=performance.now();
 await Promise.all(Array.from({length:concurrency},async()=>{
  while(next++<requests){
   const start=performance.now();
   try {
    const response=await fetch(new URL('/trips/active',base),{signal:AbortSignal.timeout(15000)});
    await response.arrayBuffer();
    statuses[response.status]=(statuses[response.status]||0)+1;
    if(!response.ok) failures++;
   } catch {failures++;statuses.network=(statuses.network||0)+1;}
   latency.push(performance.now()-start);
  }
 }));
 const elapsed=(performance.now()-started)/1000;
 latency.sort((a,b)=>a-b);
 const percentile = p => Math.round(latency[Math.min(latency.length-1,Math.ceil(latency.length*p)-1)]);
 console.log(JSON.stringify({requests,concurrency,elapsedSeconds:+elapsed.toFixed(2),requestsPerSecond:+(requests/elapsed).toFixed(2),p50Ms:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99),failures,statuses,note:'Single-endpoint HTTP test from one source IP. 429 responses count as failures. Does not measure WebSocket delivery, GPS writes, or full user journeys.'},null,2));
 if(failures) process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
