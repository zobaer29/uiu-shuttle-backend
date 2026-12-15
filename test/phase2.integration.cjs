// Only a disposable cluster provisioned by release-baseline.cjs. Never production.
const assert=require('node:assert/strict'),{randomBytes}=require('node:crypto'),{Pool}=require('pg');
require('reflect-metadata');
async function main(){
 const url=process.env.TEST_DATABASE_URL,parsed=new URL(url||'http://invalid');
 if(!['127.0.0.1','localhost'].includes(parsed.hostname)||parsed.pathname!=='/shuttle_baseline_test')throw new Error('Disposable localhost shuttle_baseline_test required');
 const runtime=new URL(url);runtime.username='shuttle_app';runtime.password='';
 Object.assign(process.env,{NODE_ENV:'test',DB_TARGET:'local',DB_SSL:'disable',DATABASE_URL:runtime.toString(),LOCAL_DATABASE_URL:runtime.toString(),JWT_SECRET:randomBytes(32).toString('hex'),TRUSTED_PROXIES:''});
 const pool=new Pool({connectionString:url}),suffix=randomBytes(4).toString('hex');let app,checks=0;
 try{
  const users={};for(const name of ['driver','other','student','admin'])users[name]=(await pool.query("INSERT INTO app_users(role,full_name,university_id) VALUES($1,$2,$2) RETURNING id",[name==='other'?'driver':name,'phase2-'+name+suffix])).rows[0].id;
  const routes=[];for(let i=0;i<2;i++)routes.push((await pool.query("INSERT INTO routes(route_number,name,origin_name,destination_name) VALUES($1,$2,'A','B') RETURNING id",[Math.floor(Math.random()*1000000000),'Phase2 '+suffix+i])).rows[0].id);
  const buses=[];for(let i=0;i<2;i++)buses.push((await pool.query('INSERT INTO buses(registration_number,capacity) VALUES($1,$2) RETURNING id',['phase2-'+suffix+i,i===0?32:40])).rows[0].id);
  const {NestFactory}=require('@nestjs/core'),{AppModule}=require('../dist/app.module'),{configureApp}=require('../dist/configure-app'),{JwtService}=require('@nestjs/jwt');
  app=await NestFactory.create(AppModule,{logger:false,bodyParser:false});configureApp(app);await app.listen(0,'127.0.0.1');const base=await app.getUrl(),jwt=app.get(JwtService);
  const tokens=Object.fromEntries(Object.entries(users).map(([name,sub])=>[name,jwt.sign({sub,role:name==='other'?'driver':name})]));
  async function req(path,role='driver',method='GET',body){const response=await fetch(base+path,{method,headers:{...(role?{Authorization:'Bearer '+tokens[role]}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});const text=await response.text();const value=text?JSON.parse(text):null;return {status:response.status,body:path==='/trips/current'&&response.ok?value.trip:value};}
  async function status(path,role,method,body,expected){const result=await req(path,role,method,body);assert.equal(result.status,expected,JSON.stringify(result));checks++;return result.body;}
  const combo={driverId:users.driver,busId:buses[0],routeId:routes[0],direction:'outbound'};
  await status('/trips','driver','POST',combo,403);
  await status('/assignments','student','POST',combo,403);await status('/assignments','driver','POST',combo,403);
  const assignment=await status('/assignments','admin','POST',combo,201);
  const returning=await status('/assignments','admin','POST',{...combo,direction:'return'},201);
  await status('/assignments','admin','POST',{...combo,driverId:users.student},400);
  for(const invalid of [{...combo,busId:buses[1]},{...combo,routeId:routes[1]},{...combo,driverId:users.other}])await status('/trips','driver','POST',invalid,403);
  await status('/trips','driver','POST',{...combo,direction:'inbound'},400);
  const trip=await status('/trips','driver','POST',combo,201);
  let recovered=await status('/trips/current','driver','GET',null,200);assert.equal(recovered.id,trip.id);assert.equal(recovered.capacity,32);assert.equal(recovered.passenger_count,null);checks++;
  const own=await status('/assignments','other','GET',null,200);assert.deepEqual(own,[]);checks++;
  await status('/trips/current','student','GET',null,403);
  await status('/assignments/'+assignment.id,'admin','DELETE',null,409);
  const appClient=await pool.connect();try{
   await appClient.query('SET ROLE shuttle_app');
   await assert.rejects(appClient.query('UPDATE driver_assignments SET driver_id=$1 WHERE id=$2',[users.other,assignment.id]),error=>error.code==='42501');checks++;
   await assert.rejects(appClient.query("INSERT INTO trips(route_id,bus_id,driver_id,direction) VALUES($1,$2,$3,'outbound')",[routes[1],buses[1],users.other]),error=>error.code==='42501');checks++;
  }finally{await appClient.query('RESET ROLE');appClient.release();}
  for(const count of [-1,33,1.5,'2'])await status('/trips/'+trip.id+'/occupancy','driver','POST',{passengerCount:count},400);
  await status('/trips/'+trip.id+'/occupancy','other','POST',{passengerCount:3},403);
  await status('/trips/'+trip.id+'/occupancy','student','POST',{passengerCount:3},403);
  const empty=await status('/trips/'+trip.id+'/occupancy','driver','POST',{passengerCount:0,expectedVersion:0},201);assert.equal(empty.revision,1);checks++;
  await status('/trips/'+trip.id+'/occupancy','driver','POST',{passengerCount:32,expectedVersion:1},201);
  await status('/trips/'+trip.id+'/occupancy','driver','POST',{passengerCount:1,expectedVersion:0},409);
  // Optimistic updates from the same version have exactly one winner.
  const race=await Promise.all(Array.from({length:12},(_,i)=>req('/trips/'+trip.id+'/occupancy','driver','POST',{passengerCount:i,expectedVersion:2})));
  assert.equal(race.filter(result=>result.status===201).length,1);assert.equal(race.filter(result=>result.status===409).length,11);checks++;
  recovered=await status('/trips/current','driver','GET',null,200);assert.equal(recovered.occupancy_version,3);assert.ok(recovered.passenger_count>=0&&recovered.passenger_count<=32);checks++;
  // Legacy clients submit absolute counts, serialized into unique monotonic revisions.
  const legacy=await Promise.all(Array.from({length:8},(_,i)=>req('/trips/'+trip.id+'/occupancy','driver','POST',{passengerCount:i})));
  assert.ok(legacy.every(result=>result.status===201));assert.equal(new Set(legacy.map(result=>result.body.revision)).size,8);checks++;
  const events=(await pool.query('SELECT revision FROM occupancy_events WHERE trip_id=$1 ORDER BY revision',[trip.id])).rows.map(event=>event.revision);assert.deepEqual(events,Array.from({length:11},(_,i)=>i+1));checks++;
  // Editing the fleet's current capacity does not rewrite a trip's capacity snapshot.
  await pool.query('UPDATE buses SET capacity=40 WHERE id=$1',[buses[0]]);await status('/trips/'+trip.id+'/occupancy','driver','POST',{passengerCount:33},400);
  await status('/trips/'+trip.id+'/end','admin','PUT',null,200);
  await status('/trips/'+trip.id+'/occupancy','driver','POST',{passengerCount:1},403);
  assert.equal(await status('/trips/current','driver','GET',null,200),null);checks++;
  await status('/assignments/'+assignment.id,'admin','DELETE',null,200);
  await status('/trips','driver','POST',combo,403);
  const back=await status('/trips','driver','POST',{...combo,direction:'return'},201);
  recovered=await status('/trips/current','driver','GET',null,200);assert.equal(recovered.direction,'return');assert.equal(recovered.capacity,40);assert.equal(recovered.passenger_count,null);checks++;
  await status('/trips/'+back.id+'/cancel','driver','PUT',null,200);
  await status('/assignments/'+returning.id,'admin','DELETE',null,200);
  const reassigned=await status('/assignments','admin','POST',{...combo,busId:buses[1],routeId:routes[1],direction:'return'},201);
  const changed=await status('/trips','driver','POST',{...combo,busId:buses[1],routeId:routes[1],direction:'return'},201);
  await status('/trips/'+changed.id+'/end','driver','PUT',null,200);
  await status('/assignments/'+reassigned.id,'admin','DELETE',null,200);
  const inactive=await status('/assignments','admin','POST',{...combo,busId:buses[1],routeId:routes[1]},201);
  await pool.query('UPDATE routes SET is_active=false WHERE id=$1',[routes[1]]);
  await status('/trips','driver','POST',{...combo,busId:buses[1],routeId:routes[1]},409);
  await pool.query('UPDATE routes SET is_active=true WHERE id=$1',[routes[1]]);
  await pool.query('UPDATE buses SET is_active=false WHERE id=$1',[buses[1]]);
  await status('/trips','driver','POST',{...combo,busId:buses[1],routeId:routes[1]},409);
  await pool.query('UPDATE buses SET is_active=true WHERE id=$1',[buses[1]]);
  await status('/assignments/'+inactive.id,'admin','DELETE',null,200);
  // Concurrent revocation/start must resolve to an active authorized trip or a denied start.
  const planned=await status('/assignments','admin','POST',combo,201);
  const outcomes=await Promise.all([req('/trips','driver','POST',combo),req('/assignments/'+planned.id,'admin','DELETE')]);
  const state=(await pool.query('SELECT is_active FROM driver_assignments WHERE id=$1',[planned.id])).rows[0];
  const running=(await pool.query("SELECT id FROM trips WHERE assignment_id=$1 AND status='active'",[planned.id])).rows;
  assert.ok(!running.length||state.is_active);assert.ok(outcomes.every(result=>[200,201,403,409].includes(result.status)));checks++;
  if(running.length)await status('/trips/'+running[0].id+'/end','driver','PUT',null,200);
  console.log(JSON.stringify({checks,assignmentAuthorization:'passed',reassignmentRaces:'passed',directionRoundTrip:'passed',occupancyBoundaries:'passed',concurrentOccupancy:'passed',uncachedRecovery:'passed',runtimeDatabaseIdentity:'shuttle_app'},null,2));
 }finally{if(app)await app.close();await pool.end();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
