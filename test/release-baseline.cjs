// Requires a FRESH disposable cluster and TEST_DATABASE_URL ending /shuttle_baseline_test.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { migrate } = require('../scripts/migrate.cjs');
async function main() {
 const connectionString = process.env.TEST_DATABASE_URL;
 if (!connectionString) throw new Error('TEST_DATABASE_URL is required');
 const url = new URL(connectionString);
 if (url.pathname !== '/shuttle_baseline_test' || !['127.0.0.1','localhost'].includes(url.hostname)) throw new Error('Use a disposable localhost shuttle_baseline_test database');
 const admin = new Client({connectionString});
 await admin.connect();
 let checks = 0;
 const appPassword = randomBytes(24).toString('hex');
 const migratorPassword = randomBytes(24).toString('hex');
 const appUrl = new URL(url);appUrl.username='shuttle_app';appUrl.password=appPassword;
 const migrationUrl = new URL(url);migrationUrl.username='shuttle_migrator';migrationUrl.password=migratorPassword;
 const connections=[];
 async function connect(uri) {const client=new Client({connectionString:uri.toString()});await client.connect();connections.push(client);return client;}
 async function denied(client,sql) {await assert.rejects(client.query(sql),error=>error.code==='42501');checks++;}
 try {
  assert.equal((await admin.query("SELECT count(*)::int AS n FROM pg_roles WHERE rolname IN ('shuttle_app','shuttle_migrator')")).rows[0].n,0,'Cluster must be fresh; existing roles are never overwritten');
  const bootstrap = spawnSync('psql',['--no-psqlrc','--dbname',url.toString(),'--set','ON_ERROR_STOP=1','--file',path.join(__dirname,'../db/init.sql')],{
   env:{...process.env,DB_APP_PASSWORD:appPassword,DB_MIGRATOR_PASSWORD:migratorPassword},encoding:'utf8',maxBuffer:1024*1024,
  });
  // Never echo bootstrap SQL/errors: provisioning involves credential-bearing statements.
  assert.equal(bootstrap.status,0,'Fresh initialization failed (details suppressed to protect credentials)');checks++;
  const app=await connect(appUrl), migrator=await connect(migrationUrl);
  const roles=(await admin.query("SELECT rolname,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname IN ('shuttle_app','shuttle_migrator')")).rows;
  assert.equal(roles.length,2);
  assert.ok(roles.every(role=>!role.rolsuper&&!role.rolcreatedb&&!role.rolcreaterole&&!role.rolreplication&&!role.rolbypassrls));checks++;
  assert.equal((await app.query("SELECT pg_has_role(current_user,'shuttle_migrator','MEMBER') AS member")).rows[0].member,false);checks++;
  assert.equal((await app.query('SELECT count(*)::int AS n FROM app_users')).rows[0].n,0);checks++;
  const student=(await app.query("INSERT INTO app_users(role,full_name,university_id) VALUES('student','Baseline student','baseline-student') RETURNING id")).rows[0].id;
  const driver=(await app.query("INSERT INTO app_users(role,full_name,university_id) VALUES('driver','Baseline driver','baseline-driver') RETURNING id")).rows[0].id;
  const route=(await app.query('SELECT id FROM routes LIMIT 1')).rows[0].id;
  const bus=(await app.query("INSERT INTO buses(registration_number,capacity) VALUES('baseline-bus',40) RETURNING id")).rows[0].id;
  const schedule=(await app.query("INSERT INTO schedules(route_id,direction,departure_time) VALUES($1,'outbound','12:00') RETURNING id",[route])).rows[0].id;
  const trip=(await app.query("INSERT INTO trips(route_id,bus_id,driver_id,direction) VALUES($1,$2,$3,'outbound') RETURNING id",[route,bus,driver])).rows[0].id;
  await app.query('INSERT INTO trip_locations(trip_id,latitude,longitude) VALUES($1,23.7,90.4)',[trip]);
  await app.query('INSERT INTO user_locations(user_id,latitude,longitude) VALUES($1,23.7,90.4)',[student]);
  await app.query('INSERT INTO occupancy_events(trip_id,passenger_count) VALUES($1,3)',[trip]);
  await app.query("UPDATE trips SET status='completed',ended_at=now() WHERE id=$1",[trip]);
  for(const table of ['app_users','routes','schedules','service_contacts','buses','trips','trip_locations','occupancy_events','user_locations']) await app.query(`SELECT * FROM ${table} LIMIT 1`);
  await app.query('DELETE FROM schedules WHERE id=$1',[schedule]);
  await app.query("DELETE FROM trip_locations WHERE id IN (SELECT id FROM trip_locations WHERE trip_id=$1 LIMIT 5000 FOR UPDATE SKIP LOCKED)",[trip]);
  await app.query("DELETE FROM user_locations WHERE id IN (SELECT id FROM user_locations WHERE user_id=$1 LIMIT 5000 FOR UPDATE SKIP LOCKED)",[student]);checks++;
  for(const sql of ['CREATE TABLE public.forbidden(id int)','CREATE SCHEMA forbidden','CREATE TEMP TABLE forbidden(id int)','TRUNCATE trips','DELETE FROM app_users',"UPDATE app_users SET status='inactive'",'DROP TABLE trips','CREATE ROLE forbidden','SET ROLE shuttle_migrator','CREATE DATABASE forbidden']) await denied(app,sql);
  await migrator.query('CREATE TABLE public.baseline_owned(id int)');
  await migrator.query('ALTER TABLE public.baseline_owned ADD COLUMN checked boolean');checks++;
  const settings={connectionString:migrationUrl.toString(),target:'test',nodeEnv:'test'};
  // Legacy SQL remains directly repeatable, while the runner records it exactly once.
  const legacy=await fs.readFile(path.join(__dirname,'../migrations/001-active-trip-uniqueness.sql'),'utf8');
  await migrator.query(legacy);await migrator.query(legacy);checks++;
  // Verify migration 003 itself rolls back every DDL change on invalid legacy capacity.
  const previous=await fs.mkdtemp(path.join(os.tmpdir(),'shuttle-pre-phase2-'));
  for(const name of ['001-active-trip-uniqueness.sql','002-sessions-and-rate-limits.sql'])await fs.copyFile(path.join(__dirname,'../migrations',name),path.join(previous,name));
  assert.equal((await migrate({...settings,directory:previous})).applied.length,2);checks++;
  await admin.query('UPDATE buses SET capacity=0 WHERE id=$1',[bus]);
  await assert.rejects(migrate(settings),error=>error.code==='P0001');
  assert.equal((await admin.query("SELECT to_regclass('public.driver_assignments') AS name")).rows[0].name,null);
  assert.equal((await admin.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='trips' AND column_name='capacity'")).rows[0].n,0);checks++;
  await admin.query('UPDATE buses SET capacity=40 WHERE id=$1',[bus]);
  const race=await Promise.all([migrate(settings),migrate(settings)]);
  assert.equal(race.reduce((n,result)=>n+result.applied.length,0),2);checks++;
  assert.equal((await migrate(settings)).applied.length,0);checks++;
  assert.equal((await migrator.query('SELECT count(*)::int AS n FROM shuttle_meta.schema_migrations')).rows[0].n,4);checks++;
  const session=(await app.query("INSERT INTO auth_sessions(user_id,expires_at) VALUES($1,now()+INTERVAL '2 hours') RETURNING id",[student])).rows[0].id;
  await app.query('UPDATE auth_sessions SET revoked_at=now() WHERE id=$1',[session]);
  await denied(app,"UPDATE auth_sessions SET expires_at=now()+INTERVAL '1 day'");
  await denied(app,'TRUNCATE auth_sessions');
  await app.query("INSERT INTO rate_limit_counters(key,hits,expires_at) VALUES($1,1,now()+INTERVAL '1 minute')",['a'.repeat(64)]);
  checks++;
  await denied(app,'SELECT * FROM shuttle_meta.schema_migrations');
  await denied(app,"DELETE FROM shuttle_meta.schema_migrations");
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'shuttle-migration-fixtures-'));
  await fs.writeFile(path.join(temp,'001-active-trip-uniqueness.sql'),legacy+'\n-- unexpected edit\n');
  await fs.copyFile(path.join(__dirname,'../migrations/002-sessions-and-rate-limits.sql'),path.join(temp,'002-sessions-and-rate-limits.sql'));
  await fs.copyFile(path.join(__dirname,'../migrations/003-operational-correctness.sql'),path.join(temp,'003-operational-correctness.sql'));
  await fs.copyFile(path.join(__dirname,'../migrations/004-latest-location-and-integrity.sql'),path.join(temp,'004-latest-location-and-integrity.sql'));
  await assert.rejects(migrate({...settings,directory:temp}),/modified applied migration/);checks++;
  await fs.writeFile(path.join(temp,'001-active-trip-uniqueness.sql'),legacy);
  await fs.copyFile(path.join(__dirname,'../migrations/002-sessions-and-rate-limits.sql'),path.join(temp,'002-sessions-and-rate-limits.sql'));
  await fs.writeFile(path.join(temp,'005-rollback-test.sql'),'CREATE TABLE public.rollback_probe(id int); SELECT 1/0;');
  await assert.rejects(migrate({...settings,directory:temp}),error=>error.code==='22012');
  assert.equal((await migrator.query("SELECT to_regclass('public.rollback_probe') AS name")).rows[0].name,null);
  assert.equal((await migrator.query('SELECT count(*)::int AS n FROM shuttle_meta.schema_migrations')).rows[0].n,4);checks++;
  await fs.writeFile(path.join(temp,'005-rollback-test.sql'),'CREATE TABLE public.rollback_probe(id int);');
  assert.equal((await migrate({...settings,directory:temp})).applied.length,1);checks++;
  await denied(app,'SELECT * FROM rollback_probe'); // Future tables do not auto-expand runtime privileges.
  await assert.rejects(migrate({...settings,nodeEnv:'production'}),/explicit MIGRATION_TARGET/);checks++;
  await assert.rejects(migrate({...settings,target:undefined}),/explicit MIGRATION_TARGET/);checks++;
  await assert.rejects(migrate({...settings,connectionString:appUrl.toString()}),/dedicated shuttle_migrator/);checks++;
  const reinit=spawnSync('psql',['--no-psqlrc','--dbname',url.toString(),'--set','ON_ERROR_STOP=1','--file',path.join(__dirname,'../db/init.sql')],{env:{...process.env,DB_APP_PASSWORD:'replacement',DB_MIGRATOR_PASSWORD:'replacement'},encoding:'utf8'});
  assert.notEqual(reinit.status,0); // Existing credentials/roles must never be overwritten.
  assert.equal((await app.query('SELECT count(*)::int AS n FROM app_users')).rows[0].n,2);checks++;
  console.log(JSON.stringify({checks,freshInitialization:'passed',applicationPermissions:'passed',migrationConcurrency:'passed',checksumDrift:'rejected',migrationRollbackAndRetry:'passed',productionExecution:'refused',existingRoles:'preserved'},null,2));
 } finally {await Promise.all(connections.map(client=>client.end()));await admin.end();}
}
main().catch(error=>{console.error('Release baseline verification failed:',error.code||error.message);process.exitCode=1;});
