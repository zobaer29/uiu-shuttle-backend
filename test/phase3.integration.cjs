const assert=require('node:assert/strict'),{randomBytes}=require('node:crypto'),{Pool}=require('pg');
require('reflect-metadata');
async function main(){
 const url=process.env.TEST_DATABASE_URL,parsed=new URL(url||'http://invalid');
 if(parsed.pathname!=='/shuttle_baseline_test'||!['localhost','127.0.0.1'].includes(parsed.hostname))throw new Error('Disposable localhost shuttle_baseline_test required');
 const runtime=new URL(url);runtime.username='shuttle_app';runtime.password='';
 Object.assign(process.env,{NODE_ENV:'test',DB_TARGET:'local',DB_SSL:'disable',DATABASE_URL:runtime.toString(),LOCAL_DATABASE_URL:runtime.toString(),JWT_SECRET:randomBytes(32).toString('hex'),TRUSTED_PROXIES:'',GPS_RETENTION_MODE:'observe'});
 const pool=new Pool({connectionString:url}),suffix=randomBytes(4).toString('hex');let app,checks=0;
 const check=(value,message)=>{assert.ok(value,message);checks++;};
 try{
  const users={};for(const role of ['student','driver','admin'])users[role]=(await pool.query('INSERT INTO app_users(role,full_name,university_id) VALUES($1,$2,$2) RETURNING id',[role,'phase3-'+role+suffix])).rows[0].id;
  const route=(await pool.query('SELECT id FROM routes ORDER BY route_number LIMIT 1')).rows[0].id;
  const bus=(await pool.query("INSERT INTO buses(registration_number,capacity) VALUES($1,40) RETURNING id",['phase3-'+suffix])).rows[0].id;
  await pool.query("INSERT INTO driver_assignments(driver_id,bus_id,route_id,direction) VALUES($1,$2,$3,'outbound')",[users.driver,bus,route]);
  const trip=(await pool.query("INSERT INTO trips(route_id,bus_id,driver_id,direction) VALUES($1,$2,$3,'outbound') RETURNING id",[route,bus,users.driver])).rows[0].id;
  const {NestFactory}=require('@nestjs/core'),{AppModule}=require('../dist/app.module'),{configureApp}=require('../dist/configure-app'),{JwtService}=require('@nestjs/jwt');
  app=await NestFactory.create(AppModule,{bodyParser:false,logger:false});configureApp(app);await app.listen(0,'127.0.0.1');const base=await app.getUrl(),jwt=app.get(JwtService);
  const tokens=Object.fromEntries(Object.entries(users).map(([role,sub])=>[role,jwt.sign({sub,role})]));
  async function req(path,role='admin',method='GET',body){const response=await fetch(base+path,{method,headers:{Authorization:'Bearer '+tokens[role],...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});const text=await response.text();return {status:response.status,body:text?JSON.parse(text):null,next:response.headers.get('X-Next-Cursor')};}
  await req('/students/location','student','POST',{studentId:users.student,latitude:23.7,longitude:90.4});
  const latest=await req('/students/'+users.student+'/location','student');check(latest.status===200&&Number(latest.body.latitude)===23.7,'Student reads own live state');
  check((await req('/students/'+users.student+'/location','driver')).status===403,'Driver cannot read student coordinates');
  check((await req('/trips/'+trip+'/location','driver','POST',{latitude:23.8,longitude:90.5})).status===201);
  check((await req('/trips/'+trip+'/location','student')).status===200);
  // Delayed observation commits after the newer observation without replacing it.
  const older=await pool.connect();try{
   await older.query('BEGIN');
   await older.query("INSERT INTO trip_locations(trip_id,latitude,longitude,recorded_at) VALUES($1,22,90,now()-INTERVAL '1 hour')",[trip]);
   // Different transactions on the same latest row serialize. Use reverse commit order
   // through an older source timestamp inserted after the newer committed update.
   await older.query('COMMIT');
  }finally{older.release();}
  check(Number((await req('/trips/'+trip+'/location','student')).body.latitude)===23.8,'Delayed older timestamp cannot replace latest coordinates');
  const time=new Date().toISOString();
  const updates=await Promise.all(Array.from({length:24},(_,i)=>pool.query('INSERT INTO user_locations(user_id,latitude,longitude,recorded_at) VALUES($1,$2,90,$3::timestamptz+$4*INTERVAL \'1 microsecond\') RETURNING id,recorded_at::text AS recorded_at',[users.student,20+i/100,time,i])));
  const newest=(await pool.query('SELECT id FROM user_locations WHERE user_id=$1 ORDER BY recorded_at DESC,id DESC LIMIT 1',[users.student])).rows[0];
  check((await pool.query('SELECT id FROM user_latest_locations WHERE user_id=$1',[users.student])).rows[0].id===newest.id,'Concurrent GPS ordering matches history maximum');
  const from=new Date(Date.now()-86400000).toISOString(),to=new Date(Date.now()+86400000).toISOString(),path=`/students/${users.student}/locations/history?from=${from}&to=${to}&limit=7`;
  check((await req(path,'student')).status===403,'Students do not gain history access');check((await req(path,'driver')).status===403);
  let cursor='',ids=[];do{const result=await req(path+(cursor?'&before='+cursor:''));check(result.status===200&&result.body.items.length<=7,'Bounded authorized history');ids.push(...result.body.items.map(row=>row.id));cursor=result.body.nextCursor;}while(cursor);
  check(ids.length===25&&new Set(ids).size===25,'Microsecond keyset pagination has no omissions or duplicates');
  check((await req(path+'&before=invalid')).status===400);check((await req(`/trips/${trip}/locations/history?from=${from}&to=${to}`,'student')).status===403);
  check((await req(`/trips/${trip}/locations/history?from=${from}&to=${to}`,'admin')).status===200);
  // Legacy cap is explicit; paginated access retains all records without exposing hashes.
  await pool.query("INSERT INTO app_users(role,full_name,university_id) SELECT 'student','Paging test', $1||g FROM generate_series(1,1005)g",['page-'+suffix]);
  check((await req('/students')).status===413,'Oversized legacy response refuses truncation');
  let after='',seen=new Set();do{const result=await req('/students?limit=200'+(after?'&after='+after:''));check(result.status===200&&result.body.length<=200);for(const row of result.body){check(!seen.has(row.id)&&!('password_hash'in row));seen.add(row.id);}after=result.next??'';}while(after);
  check(seen.size>=1006);check((await req('/students?limit=201')).status===400);check((await req('/students?after='+users.student)).status===400);
  const page=await req('/trips/active?limit=2','student');check(page.status===200&&page.body.every(row=>!('driver_id'in row)),'Paged snapshot preserves student privacy');
  const source=await pool.query('SELECT count(*)::int AS n FROM trips WHERE route_id=$1',[route]);const total=await pool.query('SELECT trip_count FROM route_trip_totals WHERE route_id=$1',[route]);check(Number(total.rows[0].trip_count)===source.rows[0].n,'Dashboard totals equal authoritative history');
  await assert.rejects(pool.query('UPDATE trips SET capacity=41 WHERE id=$1',[trip]),error=>error.code==='23514');checks++;
  await assert.rejects(pool.query("UPDATE trips SET status='completed' WHERE id=$1",[trip]),error=>error.code==='23514');checks++;
  await pool.query("UPDATE trips SET status='completed',ended_at=clock_timestamp() WHERE id=$1",[trip]);
  await assert.rejects(pool.query("UPDATE trips SET status='active',ended_at=NULL WHERE id=$1",[trip]),error=>error.code==='23514');checks++;
  await assert.rejects(pool.query('INSERT INTO user_locations(user_id,latitude,longitude) VALUES($1,91,90)',[users.student]),error=>error.code==='23514');checks++;
  const {DatabaseService}=require('../dist/database.service'),{SessionService}=require('../dist/auth/session.service'),db=app.get(DatabaseService);
  await assert.rejects(db.withMaintenanceLease(719284605,async query=>{await query("INSERT INTO auth_token_revocations(token_hash,expires_at) VALUES($1,now()+INTERVAL '1 day')",['c'.repeat(64)]);throw new Error('Disposable rollback probe');}));checks++;
  check(!(await pool.query('SELECT 1 FROM auth_token_revocations WHERE token_hash=$1',['c'.repeat(64)])).rows.length,'Failed maintenance pass rolls back fully');
  const held=await pool.connect();try{await held.query('SELECT pg_advisory_lock($1)',[719284603]);check(await db.withMaintenanceLease(719284603,async()=>false)===null,'Replica maintenance lease prevents duplicate jobs');}finally{await held.query('SELECT pg_advisory_unlock($1)',[719284603]);held.release();}
  const blocked='f'.repeat(64),expired='e'.repeat(64);
  await pool.query("INSERT INTO rate_limit_counters(key,hits,expires_at,blocked_until) VALUES($1,1,now()-INTERVAL '2 days',now()+INTERVAL '1 day'),($2,1,now()-INTERVAL '2 days',NULL) ON CONFLICT(key) DO UPDATE SET expires_at=EXCLUDED.expires_at,blocked_until=EXCLUDED.blocked_until",[blocked,expired]);
  await app.get(SessionService).pruneExpiredSecurityMetadata();
  check((await pool.query('SELECT key FROM rate_limit_counters WHERE key=ANY($1::text[])',[[blocked,expired]])).rows.some(row=>row.key===blocked),'Live blocked counters survive cleanup');
  check(!(await pool.query('SELECT key FROM rate_limit_counters WHERE key=$1',[expired])).rows.length,'Expired metadata is cleaned');
  const before=(await pool.query('SELECT count(*)::int AS n FROM user_locations')).rows[0].n;await db.pruneOldGpsData();check((await pool.query('SELECT count(*)::int AS n FROM user_locations')).rows[0].n===before,'Observe cleanup preserves history');
  check(db.poolMetrics().max===20,'Existing bounded connection pool preserved');
  const result={checks,latestOrdering:'passed',historyAuthorization:'passed',pagination:'passed',integrity:'passed',metadataSafety:'passed',runtimeRole:'shuttle_app'};
  console.log(JSON.stringify(result,null,2));
 }finally{if(app)await app.close();await pool.end();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
