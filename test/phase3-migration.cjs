const {Pool}=require('pg'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {migrate}=require('../scripts/migrate.cjs');
async function main(){
 const url=process.env.TEST_DATABASE_URL,parsed=new URL(url||'http://invalid');
 if(!/^\/shuttle_migration_test(?:_[0-9]+)?$/.test(parsed.pathname)||!['localhost','127.0.0.1'].includes(parsed.hostname))throw new Error('Empty disposable localhost shuttle_migration_test required');
 const pool=new Pool({connectionString:url});let checks=0;
 try{
  assert.equal((await pool.query("SELECT to_regclass('public.trips') AS name")).rows[0].name,null);checks++;
  await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');await pool.query('ALTER SCHEMA public OWNER TO shuttle_migrator');await pool.query('CREATE SCHEMA shuttle_meta AUTHORIZATION shuttle_migrator');await pool.query('GRANT USAGE ON SCHEMA public TO shuttle_app');
  const c=await pool.connect();try{await c.query('SET ROLE shuttle_migrator');await c.query(await fs.readFile(path.resolve(__dirname,'../schema.sql'),'utf8'));}finally{await c.query('RESET ROLE');c.release();}
  const student=(await pool.query("INSERT INTO app_users(role,full_name) VALUES('student','Synthetic legacy') RETURNING id")).rows[0].id;
  const driver=(await pool.query("INSERT INTO app_users(role,full_name) VALUES('driver','Synthetic driver') RETURNING id")).rows[0].id;
  const trip=(await pool.query("INSERT INTO trips(route_id,bus_id,driver_id,direction,status,started_at,ended_at) SELECT r.id,b.id,$1,'outbound','completed',now()-INTERVAL '2 hours',now()-INTERVAL '1 hour' FROM routes r,buses b LIMIT 1 RETURNING id",[driver])).rows[0].id;
  const ids=['00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000042','00000000-0000-4000-8000-000000000043'];
  for(const [table,key,id] of [['trip_locations','trip_id',trip],['user_locations','user_id',student]])for(let i=0;i<3;i++)await pool.query(`INSERT INTO ${table}(id,${key},latitude,longitude,recorded_at) VALUES($1,$2,$3,90,$4)`,[ids[i],id,i===2?99:23+i,'2026-11-18T00:00:00.123456Z']);
  const uri=new URL(url);uri.username='shuttle_migrator';uri.password='';
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'shuttle-phase3-migration-'));
  for(const name of ['001-active-trip-uniqueness.sql','002-sessions-and-rate-limits.sql','003-operational-correctness.sql'])await fs.copyFile(path.resolve(__dirname,'../migrations',name),path.join(directory,name));
  const settings={connectionString:uri.toString(),target:'test',nodeEnv:'test'};await migrate({...settings,directory});
  // A same-named custom expression index must survive the conservative index audit.
  await pool.query('DROP INDEX idx_app_users_email');await pool.query('CREATE INDEX idx_app_users_email ON app_users(lower(email))');
  await pool.query('ALTER TABLE app_users DROP CONSTRAINT app_users_university_id_key');
  const file='004-latest-location-and-integrity.sql',source=await fs.readFile(path.resolve(__dirname,'../migrations',file),'utf8');
  await fs.writeFile(path.join(directory,file),source+'\nSELECT 1/0;');
  await assert.rejects(migrate({...settings,directory}),error=>error.code==='22012');checks++;
  assert.equal((await pool.query("SELECT to_regclass('public.trip_latest_locations') AS name")).rows[0].name,null);checks++;
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM trip_locations')).rows[0].n,3);checks++;
  assert.ok((await pool.query("SELECT to_regclass('public.idx_trip_locations_trip_time') AS name")).rows[0].name);checks++;
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM shuttle_meta.schema_migrations')).rows[0].n,3);checks++;
  // An in-flight trip GPS transaction must be able to finish while migration
  // waits on the trip lock; history-first locking would deadlock this writer.
  const holder=await pool.connect();let pending;
  try{
    await holder.query('BEGIN');await holder.query("SET LOCAL lock_timeout='2s'");
    await holder.query('SELECT id FROM trips WHERE id=$1 FOR SHARE',[trip]);
    pending=migrate(settings);
    let waiting=false;
    for(let i=0;i<100;i++){
      const locks=await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND application_name='shuttle-migration-runner' AND wait_event_type='Lock'");
      if(locks.rows.length){waiting=true;break;}await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.ok(waiting);checks++;
    await holder.query("INSERT INTO trip_locations(trip_id,latitude,longitude,recorded_at) VALUES($1,23,90,'2020-01-01T00:00:00Z')",[trip]);
    await holder.query('COMMIT');await pending;checks++;
  }finally{await holder.query('ROLLBACK');holder.release();if(pending)await pending;}
  for(const [table,key,id]of [['trip_latest_locations','trip_id',trip],['user_latest_locations','user_id',student]]){
   assert.equal((await pool.query(`SELECT id FROM ${table} WHERE ${key}=$1`,[id])).rows[0].id,ids[1]);checks++;
  }
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM trip_locations WHERE latitude=99')).rows[0].n,1);checks++;
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM user_locations')).rows[0].n,3);checks++;
  assert.ok((await pool.query("SELECT to_regclass('public.idx_app_users_email') AS name")).rows[0].name);checks++;
  assert.equal((await pool.query("SELECT to_regclass('public.idx_trip_locations_trip_time') AS name")).rows[0].name,null);checks++;
  assert.ok((await pool.query("SELECT to_regclass('public.idx_app_users_university_id') AS name")).rows[0].name);checks++;
  assert.equal((await migrate(settings)).applied.length,0);checks++;
  console.log(JSON.stringify({checks,existingHistory:'preserved',invalidLegacyCoordinates:'preserved but excluded from latest state',microsecondTieBreak:'passed',customIndex:'preserved',migration004RollbackAndRetry:'passed'},null,2));
 }finally{await pool.end();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
