// Synthetic data only. Requires an empty disposable localhost database.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {Pool}=require('pg'),{migrate}=require('../scripts/migrate.cjs'),{runGpsRetention,retentionPolicy}=require('../dist/retention');
async function main(){
 const url=process.env.TEST_DATABASE_URL,parsed=new URL(url||'http://invalid');
 if(!/^\/shuttle_scalability_test(?:_[0-9]+)?$/.test(parsed.pathname)||!['localhost','127.0.0.1'].includes(parsed.hostname))throw new Error('Empty disposable localhost shuttle_scalability_test required');
 const pool=new Pool({connectionString:url,max:8,statement_timeout:120000}),output=path.join(await fs.mkdtemp(path.join(os.tmpdir(),'uiu-shuttle-benchmark-')),'results.json');
 const result={database:'disposable PostgreSQL',dataset:{students:2000,drivers:200,routes:50,historicalTrips:20000,activeTrips:50,tripGps:200000,studentGps:500000,occupancyEvents:20000},before:{},after:{},checks:0};
 const check=(condition)=>{assert.ok(condition);result.checks++;};
 try{
  check(!(await pool.query("SELECT to_regclass('public.trips') AS name")).rows[0].name);
  await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');await pool.query('ALTER SCHEMA public OWNER TO shuttle_migrator');await pool.query('CREATE SCHEMA shuttle_meta AUTHORIZATION shuttle_migrator');await pool.query('GRANT USAGE ON SCHEMA public TO shuttle_app');
  const migrationUrl=new URL(url);migrationUrl.username='shuttle_migrator';migrationUrl.password='';
  const setup=await pool.connect();try{await setup.query('SET ROLE shuttle_migrator');await setup.query(await fs.readFile(path.resolve(__dirname,'../schema.sql'),'utf8'));}finally{await setup.query('RESET ROLE');setup.release();}
  const previous=await fs.mkdtemp(path.join(os.tmpdir(),'shuttle-phase3-previous-'));
  for(const name of ['001-active-trip-uniqueness.sql','002-sessions-and-rate-limits.sql','003-operational-correctness.sql'])await fs.copyFile(path.resolve(__dirname,'../migrations',name),path.join(previous,name));
  const settings={connectionString:migrationUrl.toString(),target:'test',nodeEnv:'test'};await migrate({...settings,directory:previous});
  // Synthetic identity arrays are deterministic fixtures, not institutional data.
  await pool.query("INSERT INTO routes(route_number,name,origin_name,destination_name) SELECT 1000+g,'Synthetic route '||g,'A','B' FROM generate_series(1,46)g");
  await pool.query("INSERT INTO app_users(role,full_name,university_id) SELECT 'student','Synthetic student '||g,'bench-student-'||g FROM generate_series(1,2000)g");
  await pool.query("INSERT INTO app_users(role,full_name,university_id) SELECT 'driver','Synthetic driver '||g,'bench-driver-'||g FROM generate_series(1,200)g");
  await pool.query("INSERT INTO buses(registration_number,capacity) SELECT 'bench-bus-'||g,40 FROM generate_series(1,200)g");
  const students=(await pool.query("SELECT id FROM app_users WHERE role='student' ORDER BY university_id")).rows.map(row=>row.id),drivers=(await pool.query("SELECT id FROM app_users WHERE role='driver' ORDER BY university_id")).rows.map(row=>row.id),buses=(await pool.query("SELECT id FROM buses WHERE registration_number LIKE 'bench-bus-%' ORDER BY registration_number")).rows.map(row=>row.id),routes=(await pool.query('SELECT id FROM routes ORDER BY route_number')).rows.map(row=>row.id);
  await pool.query("INSERT INTO driver_assignments(driver_id,bus_id,route_id,direction) SELECT ($1::uuid[])[1+g%200],($2::uuid[])[1+g%200],($3::uuid[])[1+g%50],'outbound' FROM generate_series(0,199)g",[drivers,buses,routes]);
  await pool.query("INSERT INTO trips(route_id,bus_id,driver_id,direction,status,started_at,ended_at) SELECT ($1::uuid[])[1+g%50],($2::uuid[])[1+g%200],($3::uuid[])[1+g%200],'outbound','completed',now()-INTERVAL '40 days'+g*INTERVAL '30 seconds',now()-INTERVAL '40 days'+g*INTERVAL '30 seconds'+INTERVAL '1 hour' FROM generate_series(0,19999)g",[routes,buses,drivers]);
  const history=(await pool.query("SELECT id FROM trips WHERE status='completed' ORDER BY id")).rows.map(row=>row.id);
  await pool.query("INSERT INTO trips(route_id,bus_id,driver_id,direction) SELECT ($1::uuid[])[1+g%50],($2::uuid[])[1+g%200],($3::uuid[])[1+g%200],'outbound' FROM generate_series(0,49)g",[routes,buses,drivers]);
  const active=(await pool.query("SELECT id FROM trips WHERE status='active' ORDER BY id")).rows.map(row=>row.id);
  const tripIds=[...active,...history];
  const loadStart=performance.now();
  await pool.query("INSERT INTO trip_locations(trip_id,latitude,longitude,recorded_at) SELECT ($1::uuid[])[1+g%20050],23.7+(g%100)*0.0001,90.4,now()-INTERVAL '40 days'+(g%40)*INTERVAL '1 day'+g*INTERVAL '1 millisecond' FROM generate_series(0,199949)g",[tripIds]);
  await pool.query('INSERT INTO trip_locations(trip_id,latitude,longitude) SELECT unnest($1::uuid[]),23.7,90.4',[active]);
  await pool.query("INSERT INTO user_locations(user_id,latitude,longitude,recorded_at) SELECT ($1::uuid[])[1+g%2000],23.7,90.4,now()-INTERVAL '40 days'+(g%40)*INTERVAL '1 day'+g*INTERVAL '1 millisecond' FROM generate_series(0,499999)g",[students]);
  // Populate legitimate absolute occupancy events via the Phase 2 trigger.
  await pool.query("INSERT INTO occupancy_events(trip_id,passenger_count) SELECT ($1::uuid[])[1+g%50],g%41 FROM generate_series(0,19999)g",[active]);
  result.dataset.loadElapsedMs=Math.round(performance.now()-loadStart);
  await pool.query('ANALYZE');
  async function catalogue(){return (await pool.query(`SELECT t.relname AS table_name,i.relname AS index_name,pg_get_indexdef(i.oid) AS definition,
    x.indisunique AS unique_index,pg_relation_size(i.oid)::float8 AS bytes,COALESCE(s.idx_scan,0)::float8 AS scans
    FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    LEFT JOIN pg_stat_user_indexes s ON s.indexrelid=i.oid WHERE n.nspname='public' ORDER BY t.relname,i.relname`)).rows;}
  async function sizes(){return (await pool.query(`SELECT relname,pg_relation_size(relid)::float8 AS table_bytes,pg_indexes_size(relid)::float8 AS index_bytes,pg_total_relation_size(relid)::float8 AS total_bytes,n_live_tup::float8 AS estimated_rows FROM pg_stat_user_tables ORDER BY relname`)).rows;}
  async function plans(sql,values=[]){
   const executions=[];let raw;
   for(let i=0;i<9;i++){raw=(await pool.query('EXPLAIN (ANALYZE,BUFFERS,WAL,FORMAT JSON) '+sql,values)).rows[0]['QUERY PLAN'][0];if(i>0)executions.push(raw['Execution Time']);}
   executions.sort((a,b)=>a-b);const scans=[];
   function visit(node){if(/Scan/.test(node['Node Type']))scans.push({node:node['Node Type'],relation:node['Relation Name'],index:node['Index Name'],rows:node['Actual Rows'],loops:node['Actual Loops'],removed:node['Rows Removed by Filter']??0,sharedHitBlocks:node['Shared Hit Blocks']??0,sharedReadBlocks:node['Shared Read Blocks']??0});for(const child of node.Plans??[])visit(child);}
   visit(raw.Plan);return {medianExecutionMs:(executions[3]+executions[4])/2,maxExecutionMs:executions[7],samples:executions,scans,plan:raw};
  }
  const queries={
   latestTripBefore:['SELECT * FROM trip_locations WHERE trip_id=$1 ORDER BY recorded_at DESC LIMIT 1',[active[0]]],
   latestStudentBefore:['SELECT * FROM user_locations WHERE user_id=$1 ORDER BY recorded_at DESC LIMIT 1',[students[0]]],
   activeBefore:[`SELECT t.id,l.latitude,l.longitude FROM trips t LEFT JOIN LATERAL(SELECT latitude,longitude FROM trip_locations WHERE trip_id=t.id ORDER BY recorded_at DESC LIMIT 1)l ON true WHERE t.status='active'`,[]],
   routeBefore:[`SELECT t.id,l.latitude,l.longitude FROM trips t LEFT JOIN LATERAL(SELECT latitude,longitude FROM trip_locations WHERE trip_id=t.id ORDER BY recorded_at DESC LIMIT 1)l ON true WHERE t.status='active' AND t.route_id=$1`,[routes[0]]],
   reportBefore:[`SELECT r.id,count(DISTINCT t.id),sum(t.passenger_count) FILTER(WHERE t.status='active') FROM routes r LEFT JOIN trips t ON t.route_id=r.id GROUP BY r.id`,[]],
   history:[`SELECT id,latitude,longitude,recorded_at FROM user_locations WHERE user_id=$1 AND recorded_at>=now()-INTERVAL '7 days' ORDER BY recorded_at DESC,id DESC LIMIT 101`,[students[35]]],
   assignment:[`SELECT id FROM driver_assignments WHERE driver_id=$1 AND is_active ORDER BY id LIMIT 201`,[drivers[0]]],
   current:[`SELECT id,capacity,passenger_count,occupancy_version FROM trips WHERE driver_id=$1 AND status='active'`,[drivers[0]]]
  };
  for(const [key,[sql,values]]of Object.entries(queries))result.before[key]=await plans(sql,values);
  result.before.indexes=await catalogue();result.before.sizes=await sizes();
  async function insertBatch(){const walStart=(await pool.query('SELECT pg_current_wal_insert_lsn() AS lsn')).rows[0].lsn;const started=performance.now();const plan=(await pool.query(`EXPLAIN(ANALYZE,BUFFERS,WAL,FORMAT JSON) INSERT INTO user_locations(user_id,latitude,longitude) SELECT ($1::uuid[])[1+g%2000],23.7,90.4 FROM generate_series(0,4999)g`,[students])).rows[0]['QUERY PLAN'][0];const wallMs=performance.now()-started;const walDelta=Number((await pool.query('SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(),$1) AS bytes',[walStart])).rows[0].bytes);return {rows:5000,wallMs,clusterWalBytes:walDelta,rowsPerSecond:5000000/plan['Execution Time'],executionMs:plan['Execution Time'],walRecords:plan.Plan['WAL Records'],walBytes:plan.Plan['WAL Bytes'],plan};}
  const beforeOcc=performance.now();await Promise.all(Array.from({length:200},(_,i)=>pool.query('INSERT INTO occupancy_events(trip_id,passenger_count) VALUES($1,$2)',[active[i%50],i%41])));result.before.occupancyUpdates={rows:200,wallMs:performance.now()-beforeOcc};
  result.before.insertion=await insertBatch();
  const countBefore=(await pool.query('SELECT (SELECT count(*) FROM trip_locations)::text AS trips,(SELECT count(*) FROM user_locations)::text AS students')).rows[0];
  const migrationStart=performance.now();result.migration=await migrate(settings);result.migration.elapsedMs=performance.now()-migrationStart;
  check(JSON.stringify((await pool.query('SELECT (SELECT count(*) FROM trip_locations)::text AS trips,(SELECT count(*) FROM user_locations)::text AS students')).rows[0])===JSON.stringify(countBefore));
  await pool.query('ANALYZE');
  const afterQueries={latestTrip:['SELECT * FROM trip_latest_locations WHERE trip_id=$1',[active[0]]],latestStudent:['SELECT * FROM user_latest_locations WHERE user_id=$1',[students[0]]],active:[`SELECT t.id,l.latitude,l.longitude FROM trips t LEFT JOIN trip_latest_locations l ON l.trip_id=t.id WHERE t.status='active'`,[]],route:[`SELECT t.id,l.latitude,l.longitude FROM trips t LEFT JOIN trip_latest_locations l ON l.trip_id=t.id WHERE t.status='active' AND t.route_id=$1`,[routes[0]]],report:[`SELECT r.id,s.trip_count,(SELECT sum(t.passenger_count) FROM trips t WHERE t.route_id=r.id AND t.status='active') FROM routes r LEFT JOIN route_trip_totals s ON s.route_id=r.id`,[]],history:queries.history,assignment:queries.assignment,current:queries.current};
  for(const [key,[sql,values]]of Object.entries(afterQueries))result.after[key]=await plans(sql,values);
  result.after.insertion=await insertBatch();
  // Measure concurrent single-observation inserts through an eight-connection pool.
  let peak=0;const sampler=setInterval(()=>peak=Math.max(peak,pool.totalCount),1);const concurrentStart=performance.now();
  try{await Promise.all(Array.from({length:800},(_,i)=>pool.query('INSERT INTO user_locations(user_id,latitude,longitude) VALUES($1,23.7,90.4)',[students[i%students.length]])));}
  finally{clearInterval(sampler);}
  result.after.concurrentInsertion={rows:800,wallMs:performance.now()-concurrentStart,peakConnections:peak,maxConnections:8};
  const occStart=performance.now();await Promise.all(Array.from({length:200},(_,i)=>pool.query('INSERT INTO occupancy_events(trip_id,passenger_count) VALUES($1,$2)',[active[i%50],i%41])));result.after.occupancyUpdates={rows:200,wallMs:performance.now()-occStart};
  result.after.indexes=await catalogue();result.after.sizes=await sizes();
  const policy=retentionPolicy({});
  async function retentionPass(policy){
    const client=await pool.connect();
    try{await client.query('BEGIN');const report=await runGpsRetention((sql,values)=>client.query(sql,values),policy);await client.query('COMMIT');return report;}
    catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  const rowsBefore=(await pool.query('SELECT count(*)::int AS n FROM user_locations')).rows[0].n;result.retention={selectionPlan:await plans("SELECT id FROM user_locations WHERE recorded_at<$1 ORDER BY recorded_at LIMIT 1000 FOR UPDATE SKIP LOCKED",[(await pool.query("SELECT clock_timestamp()-INTERVAL '30 days' AS cutoff")).rows[0].cutoff]),observe:await retentionPass(policy)};check((await pool.query('SELECT count(*)::int AS n FROM user_locations')).rows[0].n===rowsBefore);
  const boundedStart=performance.now();result.retention.boundedPass=await retentionPass({...policy,mode:'delete',batches:2,batchSize:1000});result.retention.boundedPass.wallMs=performance.now()-boundedStart;
  check(Object.values(result.retention.boundedPass.tables).every(table=>table.deleted<=2000));
  check(result.retention.boundedPass.tables.user_locations.hasExpired);
  const catchupStart=performance.now();let passes=0,removed=0,report;
  do{report=await retentionPass({...policy,mode:'delete',batches:20});removed+=Object.values(report.tables).reduce((n,table)=>n+table.deleted,0);passes++;}while(Object.values(report.tables).some(table=>table.hasExpired)&&passes<50);
  check(!Object.values(report.tables).some(table=>table.hasExpired));result.retention.catchup={passes,removed,wallMs:performance.now()-catchupStart,remainingExpired:false};
  check((await pool.query('SELECT count(*)::int AS n FROM user_latest_locations')).rows[0].n===2000);
  // Retention never drops fresh coordinates or operational occupancy/session history.
  check((await pool.query('SELECT count(*)::int AS n FROM occupancy_events')).rows[0].n===20400);
  result.server=(await pool.query('SHOW server_version')).rows[0];
  result.environment={node:process.version,platform:process.platform,cpu:os.cpus()[0]?.model,logicalCpus:os.availableParallelism(),memoryBytes:os.totalmem(),warmSamples:8,sharedBuffers:(await pool.query('SHOW shared_buffers')).rows[0].shared_buffers};
  result.dataset.actualFinalCountsBeforeRetention={tripGps:Number(countBefore.trips),studentGps:Number(countBefore.students)+5800,occupancyEvents:20400};result.connections={total:pool.totalCount,idle:pool.idleCount,waiting:pool.waitingCount,max:8};
  result.disclaimer='Synthetic local warm-cache measurements; not production capacity or a latency SLO. EXPLAIN ANALYZE includes instrumentation overhead; write plans execute inserts. Cleanup deletes synthetic expired rows only.';
  await fs.writeFile(output,JSON.stringify(result,null,2)+'\n');
  console.log('Benchmark results:',output);
  console.log(JSON.stringify({checks:result.checks,dataset:result.dataset,migrationMs:result.migration.elapsedMs,beforeInsertsPerSecond:result.before.insertion.rowsPerSecond,afterInsertsPerSecond:result.after.insertion.rowsPerSecond,retention:result.retention.catchup,output},null,2));
 }finally{await pool.end();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
