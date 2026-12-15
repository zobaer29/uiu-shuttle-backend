// Run only against a disposable database: TEST_DATABASE_URL=... npm run test:integration
const { randomBytes } = require("node:crypto");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { Pool } = require("pg");
const { hash } = require("bcryptjs");
const { JwtService } = require("@nestjs/jwt");
require("reflect-metadata");

async function main() {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    new URL(url).pathname !== "/shuttle_audit_test" ||
    !["127.0.0.1", "localhost"].includes(new URL(url).hostname)
  )
    throw new Error(
      "TEST_DATABASE_URL must name disposable database shuttle_audit_test",
    );
  Object.assign(process.env, {
    NODE_ENV: "test",
    DB_TARGET: "local",
    DB_SSL: "disable",
    DATABASE_URL: url,
    LOCAL_DATABASE_URL: url,
    JWT_SECRET: randomBytes(32).toString("hex"),
    ALLOWED_ORIGINS: "https://shuttle.example.edu",
  });
  const pool = new Pool({ connectionString: url });
  let app;
  try {
    await pool.query(fs.readFileSync("schema.sql", "utf8"));
    await pool.query(
      fs.readFileSync("migrations/001-active-trip-uniqueness.sql", "utf8"),
    );
    await pool.query(fs.readFileSync('migrations/002-sessions-and-rate-limits.sql','utf8'));
    if(!(await pool.query("SELECT to_regclass('public.driver_assignments') AS name")).rows[0].name)await pool.query(fs.readFileSync('migrations/003-operational-correctness.sql','utf8'));
    if(!(await pool.query("SELECT to_regclass('public.trip_latest_locations') AS name")).rows[0].name)await pool.query(fs.readFileSync('migrations/004-latest-location-and-integrity.sql','utf8'));
    await pool.query('TRUNCATE rate_limit_counters');
    const passwordHash = await hash("test-password-only", 12);
    const ids = {};
    for (const role of ["admin", "driver", "student"]) {
      const result = await pool.query(
        "INSERT INTO app_users (role,full_name,university_id,password_hash) VALUES ($1,$1,$2,$3) ON CONFLICT (university_id) DO UPDATE SET status='active' RETURNING id",
        [role, "audit-" + role, passwordHash],
      );
      ids[role] = result.rows[0].id;
    }
    const route = (await pool.query("SELECT id FROM routes LIMIT 1")).rows[0]
      .id;
    const bus = (await pool.query("SELECT id FROM buses LIMIT 1")).rows[0].id;
    await pool.query(
      "UPDATE trips SET status='completed',ended_at=now() WHERE status='active'",
    );
    for(const direction of ['outbound','return'])await pool.query(`INSERT INTO driver_assignments(driver_id,bus_id,route_id,direction) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[ids.driver,bus,route,direction]);
    const { NestFactory } = require("@nestjs/core");
    const { AppModule } = require("../dist/app.module");
    const { configureApp } = require("../dist/configure-app");
    app = await NestFactory.create(AppModule, {
      bodyParser: false,
      logger: false,
    });
    configureApp(app);
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const jwt = app.get(JwtService);
    const tokens = Object.fromEntries(
      Object.entries(ids).map(([role, sub]) => [role, jwt.sign({ sub, role })]),
    );
    let checks = 0;
    async function request(
      path,
      { role, body, method = "GET", token, origin } = {},
    ) {
      const response = await fetch(base + path, {
        method,
        headers: {
          ...(role || token
            ? { Authorization: "Bearer " + (token || tokens[role]) }
            : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(origin ? { Origin: origin } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return response;
    }
    async function status(path, options, expected) {
      const r = await request(path, options);
      assert.equal(r.status, expected, path + " " + (await r.text()));
      checks++;
    }
    await status("/health/ready", {}, 200);
    await status("/drivers", {}, 401);
    await status("/drivers", { role: "student" }, 403);
    await status("/drivers", { role: "admin" }, 200);
    await status(
      "/drivers",
      { token: jwt.sign({ sub: ids.admin, role: "admin" }, { expiresIn: -1 }) },
      401,
    );
    await status(
      "/drivers",
      { token: tokens.admin.slice(0, -8) + "tampered" },
      401,
    );
    const blocked = await request("/routes", { origin: "https://evil.test" });
    assert.equal(blocked.headers.get("access-control-allow-origin"), null);
    checks++;
    const allowed = await request("/routes", {
      origin: "https://shuttle.example.edu",
    });
    assert.equal(
      allowed.headers.get("access-control-allow-origin"),
      "https://shuttle.example.edu",
    );
    checks++;
    assert.equal(allowed.headers.get("x-content-type-options"), "nosniff");
    checks++;
    assert.equal(allowed.headers.get('x-frame-options'),'SAMEORIGIN');checks++;
    const preflight=await fetch(base+'/students/location',{method:'OPTIONS',headers:{Origin:'https://shuttle.example.edu','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'}});
    assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),'https://shuttle.example.edu');assert.match(preflight.headers.get('access-control-allow-headers'),/Authorization/i);checks++;

    await status(
      "/trips",
      {
        role: "driver",
        method: "POST",
        body: {
          driverId: ids.admin,
          routeId: route,
          busId: bus,
          direction: "outbound",
        },
      },
      403,
    );
    await status(
      "/trips",
      {
        role: "driver",
        method: "POST",
        body: {
          driverId: "bad",
          routeId: route,
          busId: bus,
          direction: "outbound",
        },
      },
      400,
    );
    const start = await request("/trips", {
      role: "driver",
      method: "POST",
      body: {
        driverId: ids.driver,
        routeId: route,
        busId: bus,
        direction: "outbound",
      },
    });
    assert.equal(start.status, 201);
    const trip = await start.json();
    checks++;
    const ownLocation = { latitude: 23.7979, longitude: 90.4497 };
    await status(
      "/trips/" + trip.id + "/location",
      { role: "driver", method: "POST", body: ownLocation },
      201,
    );
    await status(
      "/trips/" + trip.id + "/location",
      {
        role: "driver",
        method: "POST",
        body: { latitude: 999, longitude: 90 },
      },
      400,
    );
    await status(
      "/trips/" + trip.id + "/location",
      {
        role: "driver",
        method: "POST",
        body: { ...ownLocation, unexpected: true },
      },
      400,
    );
    // A distinct active driver must not mutate this trip.
    const other = (
      await pool.query(
        "INSERT INTO app_users(role,full_name,university_id) VALUES('driver','Other','audit-other') ON CONFLICT(university_id) DO UPDATE SET status='active' RETURNING id",
      )
    ).rows[0].id;
    for(const direction of ['outbound','return'])await pool.query(`INSERT INTO driver_assignments(driver_id,bus_id,route_id,direction) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[other,bus,route,direction]);
    const otherToken = jwt.sign({ sub: other, role: "driver" });
    await status(
      "/trips/" + trip.id + "/location",
      { token: otherToken, method: "POST", body: ownLocation },
      403,
    );
    const forbiddenEnd = await request("/trips/" + trip.id + "/end", {
      token: otherToken,
      method: "PUT",
    });
    assert.equal(forbiddenEnd.status, 403);
    checks++;
    assert.equal(
      (await pool.query("SELECT status FROM trips WHERE id=$1", [trip.id]))
        .rows[0].status,
      "active",
    );
    checks++;
    await status(
      "/trips/" + trip.id + "/occupancy",
      {
        token: otherToken,
        method: "POST",
        body: { ...ownLocation, passengerCount: 2 },
      },
      403,
    );
    await status(
      "/students/location",
      {
        role: "driver",
        method: "POST",
        body: { ...ownLocation, studentId: ids.student },
      },
      403,
    );
    await status(
      "/students/location",
      {
        role: "student",
        method: "POST",
        body: { ...ownLocation, studentId: ids.student },
      },
      201,
    );
    await pool.query("UPDATE app_users SET status='suspended' WHERE id=$1", [
      ids.driver,
    ]);
    await status(
      "/trips/" + trip.id + "/location",
      { role: "driver", method: "POST", body: ownLocation },
      401,
    );
    await pool.query("UPDATE app_users SET status='active' WHERE id=$1", [
      ids.driver,
    ]);
    await assert.rejects(
      pool.query(
        "INSERT INTO trips(route_id,bus_id,driver_id,direction,status) VALUES($1,$2,$3,'outbound','active')",
        [route, bus, ids.driver],
      ),
      (err) => err.code === "23505",
    );
    checks++;
    await status(
      "/trips/" + trip.id + "/end",
      { role: "driver", method: "PUT" },
      200,
    );
    const race = await Promise.allSettled(
      Array.from({ length: 16 }, () =>
        pool.query(
          "INSERT INTO trips(route_id,bus_id,driver_id,direction,status) VALUES($1,$2,$3,'outbound','active') RETURNING id",
          [route, bus, ids.driver],
        ),
      ),
    );
    assert.equal(
      race.filter((result) => result.status === "fulfilled").length,
      1,
    );
    checks++;
    assert.ok(
      race
        .filter((result) => result.status === "rejected")
        .every((result) => result.reason.code === "23505"),
    );
    checks++;
    await pool.query(
      "UPDATE trips SET status='completed',ended_at=now() WHERE driver_id=$1 AND status='active'",
      [ids.driver],
    );
    await status(
      "/trips/" + trip.id + "/location",
      { role: "driver", method: "POST", body: ownLocation },
      403,
    );
    await status(
      "/auth/login",
      {
        method: "POST",
        body: { username: "audit-admin", password: "test-password-only" },
      },
      201,
    );
    for (let i = 0; i < 4; i++)
      await status(
        "/auth/login",
        {
          method: "POST",
          body: { username: "audit-admin", password: "wrong" },
        },
        401,
      );
    await status(
      "/auth/login",
      { method: "POST", body: { username: "audit-admin", password: "wrong" } },
      429,
    );
    // Phase 1 additions: retain the original security assertions above.
    const { sign: signRaw } = require("jsonwebtoken");
    const now = Math.floor(Date.now() / 1000);
    assert.equal(
      jwt.decode(tokens.admin, { complete: true }).header.alg,
      "HS256",
    );
    checks++;
    for (const payload of [
      { sub: ids.admin, role: "admin" },
      { sub: "not-a-uuid", role: "admin", exp: now + 60 },
      { sub: ids.admin, role: "root", exp: now + 60 },
      { sub: ids.student, role: "admin", exp: now + 60 },
      { sub: ids.admin, role: "admin", exp: now + 60, iat: now + 600 },
      { sub: ids.admin, role: "admin", exp: now + 60.5 },
    ])
      await status(
        "/drivers",
        {
          token: signRaw(payload, process.env.JWT_SECRET, {
            algorithm: "HS256",
          }),
        },
        401,
      );
    await status(
      "/drivers",
      {
        token: signRaw(
          { sub: ids.admin, role: "admin", exp: now + 60 },
          process.env.JWT_SECRET,
          { algorithm: "HS256", noTimestamp: true },
        ),
      },
      401,
    );
    await status(
      "/drivers",
      {
        token: jwt.sign(
          { sub: ids.admin, role: "admin" },
          { algorithm: "HS384" },
        ),
      },
      401,
    );
    // No Origin header is legitimate for native clients, but grants no identity.
    await status("/drivers", {}, 401);
    const endpoints = [
      ["GET", "/students"],
      ["GET", "/reports/summary"],
      ["POST", "/drivers"],
      ["POST", "/buses"],
      ["POST", "/schedules"],
      ["POST", "/schedules/pdf"],
      ["DELETE", "/schedules/pdf"],
      ["DELETE", "/schedules/" + trip.id],
    ];
    for (const role of ["student", "driver"])
      for (const [method, path] of endpoints)
        await status(path, { role, method }, 403);
    await status(
      "/trips",
      {
        role: "student",
        method: "POST",
        body: {
          driverId: ids.student,
          routeId: route,
          busId: bus,
          direction: "outbound",
        },
      },
      403,
    );
    await status(
      "/students/" + ids.admin + "/location",
      { role: "student" },
      403,
    );
    await status(
      "/students/" + ids.student + "/location",
      { role: "driver" },
      403,
    );
    await status(
      "/students/" + ids.student + "/location",
      { role: "admin" },
      200,
    );
    await status(
      "/students/location",
      {
        role: "student",
        method: "POST",
        body: { ...ownLocation, studentId: ids.admin },
      },
      403,
    );
    await status(
      "/students/location",
      {
        role: "student",
        method: "POST",
        body: { ...ownLocation, studentId: ids.student, role: "admin" },
      },
      400,
    );
    for (const role of ["student", "driver", "admin"]) {
      await pool.query("UPDATE app_users SET status='suspended' WHERE id=$1", [
        ids[role],
      ]);
      await status("/drivers", { role }, 401);
      await pool.query("UPDATE app_users SET status='active' WHERE id=$1", [
        ids[role],
      ]);
    }
    const active = await request("/trips", {
      role: "driver",
      method: "POST",
      body: {
        driverId: ids.driver,
        routeId: route,
        busId: bus,
        direction: "outbound",
      },
    });
    assert.equal(active.status, 201);
    const activeTrip = await active.json();
    checks++;
    await status(
      "/trips/" + activeTrip.id + "/cancel",
      { token: otherToken, method: "PUT" },
      403,
    );
    await status(
      "/trips/" + activeTrip.id + "/occupancy",
      {
        role: "driver",
        method: "POST",
        body: { ...ownLocation, passengerCount: 3 },
      },
      201,
    );
    for (const body of [
      { latitude: "23.7", longitude: 90.4 },
      { latitude: 23.7, longitude: "90.4" },
      { latitude: null, longitude: 90.4 },
      { latitude: 23.7, longitude: -181 },
      { ...ownLocation, accuracyMeters: -1 },
      { ...ownLocation, accuracyMeters: 1e20 },
      { ...ownLocation, recordedAt: "not-a-timestamp" },
      { ...ownLocation, recordedAt: new Date().toISOString() },
    ])
      await status(
        "/trips/" + activeTrip.id + "/location",
        { role: "driver", method: "POST", body },
        400,
      );
    await status(
      "/trips/not-a-uuid/location",
      { role: "driver", method: "POST", body: ownLocation },
      400,
    );
    for (const capacity of [0, 1001, 1.5, "40", null])
      await status(
        "/buses",
        {
          role: "admin",
          method: "POST",
          body: { registrationNumber: "new-bus", capacity },
        },
        400,
      );
    for (const departureTime of ["24:00", "12:60", "12:00:60", "12:00\n", 42])
      await status(
        "/schedules",
        {
          role: "admin",
          method: "POST",
          body: { routeId: route, direction: "outbound", departureTime },
        },
        400,
      );
    for (const departureTime of ["12:00", "12:00:00"])
      await status(
        "/schedules",
        {
          role: "admin",
          method: "POST",
          body: { routeId: route, direction: "outbound", departureTime },
        },
        201,
      );
    await status(
      "/buses",
      {
        role: "admin",
        method: "POST",
        body: { registrationNumber: "x".repeat(101), capacity: 40 },
      },
      400,
    );
    await status(
      "/drivers",
      {
        role: "admin",
        method: "POST",
        body: {
          universityId: "x".repeat(51),
          fullName: "Example driver",
          email: "driver@example.edu",
          password: "safe-example-password",
        },
      },
      400,
    );
    await status(
      "/drivers",
      {
        role: "admin",
        method: "POST",
        body: {
          universityId: "new-driver",
          fullName: "Example driver",
          email: "driver@example.edu",
          password: "😀".repeat(20),
        },
      },
      400,
    );
    // Malformed/oversized requests must be rejected before the login limiter.
    for (const [body, expected] of [
      ['{"username":', 400],
      [JSON.stringify({ username: "x".repeat(110000), password: "x" }), 413],
    ]) {
      const r = await fetch(base + "/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      assert.equal(r.status, expected);
      const error = await r.json();
      assert.equal(error.statusCode, expected);
      assert.ok(!("stack" in error));
      checks++;
    }
    await status(
      "/students/location",
      { role: "student", method: "POST", body: [ownLocation] },
      400,
    );
    // Real database duplicate errors retain a safe, consistent public envelope.
    const registration = (
      await pool.query("SELECT registration_number FROM buses WHERE id=$1", [
        bus,
      ])
    ).rows[0].registration_number;
    const duplicate = await request("/buses", {
      role: "admin",
      method: "POST",
      body: { registrationNumber: registration, capacity: 40 },
    });
    assert.equal(duplicate.status, 409);
    assert.deepEqual(await duplicate.json(), {
      statusCode: 409,
      message: "Resource already exists",
      error: "Conflict",
    });
    checks++;
    // Safe failure handling without touching infrastructure or leaking error content.
    const { DatabaseService } = require("../dist/database.service");
    const db = app.get(DatabaseService);
    const originalQuery = db.query;
    try {
      db.query = () => {
        throw new Error("postgresql://internal:DO_NOT_LEAK@host/db");
      };
      const r = await request("/routes");
      assert.equal(r.status, 503);
      assert.deepEqual(await r.json(), {
        statusCode: 503,
        message: "Service unavailable",
        error: "Service Unavailable",
      });
      checks++;
    } finally {
      db.query = originalQuery;
    }
    // Socket.IO handshake origin checks are identical for polling and websocket.
    const http = require("node:http");
    async function wsStatus(origin) {
      return new Promise((resolve, reject) => {
        const req = http.request(
          base + "/socket.io/?EIO=4&transport=websocket",
          {
            headers: {
              Connection: "Upgrade",
              Upgrade: "websocket",
              "Sec-WebSocket-Version": "13",
              "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
              ...(origin ? { Origin: origin } : {}),
            },
          },
        );
        req.on("upgrade", (r, socket) => {
          socket.destroy();
          resolve({status:r.statusCode,body:""});
        });
        req.on("response", (r) => {
          let body="";r.on("data",chunk=>body+=chunk);r.on("end",()=>resolve({status:r.statusCode,body}));
        });
        req.on("error", reject);
        req.setTimeout(3000, () => req.destroy(new Error("handshake timeout")));
        req.end();
      });
    }
    for (const origin of [
      undefined,
      "https://shuttle.example.edu",
      "https://evil.test",
      "null",
    ]) {
      const permitted = !origin || origin === "https://shuttle.example.edu";
      const r = await fetch(base + "/socket.io/?EIO=4&transport=polling", {
        headers: origin ? { Origin: origin } : {},
      });
      assert.equal(r.status, permitted ? 200 : 403);
      await r.text();
      checks++;
      const upgrade=await wsStatus(origin);
      assert.equal(upgrade.status, permitted ? 101 : 400);
      if(!permitted)assert.match(upgrade.body,/Forbidden/);
      checks++;
    }
    // Termination races: an insert waiting on an ended trip must recheck status.
    const holder = await pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(
        "UPDATE trips SET status='completed',ended_at=now() WHERE id=$1",
        [activeTrip.id],
      );
      const waiting = Promise.all([
        request('/trips/'+activeTrip.id+'/location',{role:'driver',method:'POST',body:ownLocation}),
        request('/trips/'+activeTrip.id+'/occupancy',{role:'driver',method:'POST',body:{...ownLocation,passengerCount:2}}),
      ]);
      let observed = false;
      for (let i = 0; i < 100; i++) {
        const locks = await pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%authorized_trip%'",
        );
        if (locks.rows.length>=2) {
          observed = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await holder.query("COMMIT");
      assert.ok((await waiting).every(response=>response.status===403));
      assert.ok(
        observed,
        "GPS and occupancy inserts should serialize against trip termination",
      );
      checks++;
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM trip_locations WHERE trip_id=$1',[activeTrip.id])).rows[0].n,0);checks++;
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM occupancy_events WHERE trip_id=$1',[activeTrip.id])).rows[0].n,1);checks++;
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    for (const [method, suffix, body] of [
      ["POST", "location", ownLocation],
      ["POST", "occupancy", { ...ownLocation, passengerCount: 1 }],
      ["PUT", "end", undefined],
      ["PUT", "cancel", undefined],
    ])
      await status(
        "/trips/" + activeTrip.id + "/" + suffix,
        { role: "driver", method, body },
        403,
      );

    const cancelled=await request('/trips',{role:'driver',method:'POST',body:{driverId:ids.driver,routeId:route,busId:bus,direction:'return'}});
    assert.equal(cancelled.status,201);const cancelledTrip=await cancelled.json();checks++;
    await status('/trips/'+cancelledTrip.id+'/cancel',{role:'driver',method:'PUT'},200);
    await status('/trips/'+cancelledTrip.id+'/location',{role:'driver',method:'POST',body:ownLocation},403);
    const managed=await request('/trips',{role:'admin',method:'POST',body:{driverId:other,routeId:route,busId:bus,direction:'outbound'}});
    assert.equal(managed.status,201);const managedTrip=await managed.json();checks++;
    await status('/trips/'+managedTrip.id+'/location',{role:'admin',method:'POST',body:ownLocation},201);
    await status('/trips/'+managedTrip.id+'/occupancy',{role:'admin',method:'POST',body:{...ownLocation,passengerCount:4}},201);
    await status('/trips/'+managedTrip.id+'/end',{role:'admin',method:'PUT'},200);
    const started = performance.now();
    const reads = await Promise.all(
      Array.from({ length: 50 }, () => request("/trips/active",{role:"student"})),
    );
    assert.ok(reads.every((r) => r.status === 200));
    checks++;
    console.log(
      JSON.stringify(
        {
          checks,
          concurrentSnapshotReads: 50,
          elapsedMs: Math.round(performance.now() - started),
          note: "Local functional smoke test; not a production capacity benchmark",
        },
        null,
        2,
      ),
    );
  } finally {
    if (app) await app.close();
    await pool.end();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
