const { randomBytes } = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { ConfigService } = require('@nestjs/config');
const { allowedOrigin, jwtSecret } = require('../dist/security-config');
const { ShuttleController } = require('../dist/shuttle.controller');
const { ShuttleGateway } = require('../dist/shuttle.gateway');
const { AuthController, RegisterStudentDto } = require('../dist/auth.controller');
const { validateSync } = require('class-validator');
const { plainToInstance } = require('class-transformer');
const driver = { user: { role: 'driver', id: '11111111-1111-4111-8111-111111111111' } };
const tripId = '22222222-2222-4222-8222-222222222222';
const location = { latitude: 23.7, longitude: 90.4 };

test('CORS requires exact allowlist entries; originless native requests work', () => {
 const previous = process.env.ALLOWED_ORIGINS;
 process.env.ALLOWED_ORIGINS = 'https://shuttle.example.edu';
 try {
  assert.equal(allowedOrigin(undefined), true);
  assert.equal(allowedOrigin('https://shuttle.example.edu'), true);
  for (const origin of ['https://evil.test', 'https://localhost.evil.test', 'https://evil.vercel.app', 'https://shuttle.example.edu.evil.test']) assert.equal(allowedOrigin(origin), false);
 } finally { if (previous === undefined) delete process.env.ALLOWED_ORIGINS; else process.env.ALLOWED_ORIGINS = previous; }
});

test('missing, short and former fallback JWT secrets fail closed', () => {
 for (const secret of [undefined, 'short', 'local-development-secret-change-me', 'x'.repeat(48), ' '.repeat(64), '0123456789abcdef'.repeat(4), 'replace_with_this_long_placeholder_value_123456789', 'correct-horse-battery-staple-example-secret']) assert.throws(() => jwtSecret(new ConfigService({JWT_SECRET: secret})));
 const strong = randomBytes(32).toString('hex');
 assert.equal(jwtSecret(new ConfigService({JWT_SECRET: strong})), strong);
});

for (const method of ['endTrip', 'cancelTrip', 'recordLocation']) {
 test(`${method} constrains mutation to active trip and authenticated owner`, async () => {
  const calls = [];
  const controller = new ShuttleController({query: async (sql, params) => { calls.push({sql,params}); return {rows: []}; }}, {});
  const action = method === 'recordLocation' ? controller[method](tripId, location, driver)
   : controller[method](tripId, driver);
  await assert.rejects(action, /not owned/);
  assert.match(calls[0].sql, /status = 'active'/);
  assert.match(calls[0].sql, /driver_id = \$[36]::uuid/);
  assert.match(calls[0].sql, /::text = 'admin'/);
  assert.ok(calls[0].params.includes(driver.user.id));
 });
}

test('drivers cannot impersonate other users or start conflicting trips', async () => {
 const controller = new ShuttleController({query: async () => ({rows:[{driver_id:'other',bus_id:'bus'}]})}, {});
 assert.throws(() => controller.startTrip({driverId:'other'}, driver), /only start/);
 await assert.rejects(controller.startTrip({driverId:driver.user.id,busId:'bus'}, driver), /already has/);
 assert.throws(() => controller.recordStudentLocation({studentId:'other'}, {user:{role:'student',id:'student'}}), /another user/);
});

test('1000 concurrent cold snapshot reads share one database request', async () => {
 let queries = 0;
 let resolve;
 const pending = new Promise(done => {resolve = done;});
 const controller = new ShuttleController({query: () => {queries++; return pending;}}, {});
 const requests = Array.from({length: 1000}, () => controller.activeTrips({user:{role:"admin"}}));
 assert.equal(queries, 1);
 resolve({rows:[{id:tripId}]});
 const results = await Promise.all(requests);
 assert.ok(results.every(result => result[0].id === tripId));
 await controller.activeTrips({user:{role:"admin"}});
 assert.equal(queries, 1);
});

test('cache retries database failures', async () => {
 let queries = 0;
 const controller = new ShuttleController({query: async () => {if (++queries === 1) throw new Error('offline'); return {rows:[]};}}, {});
 await assert.rejects(controller.activeTrips({user:{role:"admin"}}), /offline/);
 assert.deepEqual(await controller.activeTrips({user:{role:"admin"}}), []);
 assert.equal(queries, 2);
});

test('GPS delivery checks current authorization and uses volatile per-socket delivery', async () => {
 let deliveries=0;
 const identity={authorizedRecipients:async()=>new Set(['allowed'])};
 const gateway=new ShuttleGateway(identity,{},{});
 const clients=['allowed','denied','unsubscribed'].map(id=>({id,rooms:new Set(id==='unsubscribed'?[]:[`route_${tripId}`]),data:{identity:{claims:{},tokenHash:'hash'}},volatile:{emit:()=>deliveries++},leave(){}}));
 gateway.server={sockets:new Map(clients.map(client=>[client.id,client]))};
 await gateway.broadcastLocationUpdate({tripId,routeId:tripId,...location,recordedAt:new Date().toISOString()});
 assert.equal(deliveries,1);
 identity.authorizedRecipients=async()=>{throw new Error('offline');};
 await gateway.broadcastLocationUpdate({tripId,routeId:tripId,...location,recordedAt:new Date().toISOString()});
 assert.equal(deliveries,1);
});

test('malformed and excessive room subscriptions are rejected', () => {
 const gateway = new ShuttleGateway();
 const client = {rooms: new Set(Array.from({length:10}, (_,i) => String(i))), join: () => {throw new Error('room limit bypass');}};
 gateway.handleJoinRoute(client, tripId);
 gateway.handleJoinRoute(client, {});
 gateway.handleJoinRoute(client, 'invalid');
});

test('PDF uploads reject non-PDF contents before writing files', () => {
 const controller = new ShuttleController({}, {});
 assert.throws(() => controller.uploadSchedulePdf({buffer:Buffer.from('<script>')}, {}), /No PDF/);
});

test('student signup requires uiu.ac.bd email and creates student role only', async () => {
 for (const bad of ['user@gmail.com', 'user@fakeuiu.ac.bd', 'user@uiu.ac.bd.evil.com']) {
  const dto = plainToInstance(RegisterStudentDto, { fullName: 'Test Student', email: bad, password: 'password123' });
  assert.ok(validateSync(dto).length > 0, `Expected rejection for ${bad}`);
 }
 for (const good of ['student@bscse.uiu.ac.bd', 'student@uiu.ac.bd']) {
  const dto = plainToInstance(RegisterStudentDto, { fullName: 'Test Student', email: good, password: 'password123' });
  assert.equal(validateSync(dto).length, 0, `Expected acceptance for ${good}`);
 }
 let insertedSql = '';
 const auth = new AuthController(
  { query: async (sql, params) => { insertedSql = sql; return { rows: [{ id: tripId, role: 'student', full_name: params[0], email: params[1], university_id: params[2] }] }; } },
  { signAsync: async () => 'signed-token' },
  { create: async () => ({ id: 'sid', expires_at: new Date(Date.now() + 3600000) }) },
 );
 const res = await auth.register({ fullName: 'UIU Student', email: 'Test@BSCSE.UIU.AC.BD', password: 'password123' });
 assert.match(insertedSql, /VALUES \('student'/);
 assert.equal(res.user.role, 'student');
 assert.equal(res.user.email, 'test@bscse.uiu.ac.bd');
});
