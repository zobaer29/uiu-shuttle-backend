// Disposable localhost database only; initialize with release-baseline first.
const assert = require("node:assert/strict");
const { randomBytes, createHash } = require("node:crypto");
const { Pool } = require("pg");
const { hash } = require("bcryptjs");
const { io } = require("socket.io-client");
require("reflect-metadata");
async function main() {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    new URL(url).pathname !== "/shuttle_audit_test" ||
    !["localhost", "127.0.0.1"].includes(new URL(url).hostname)
  )
    throw new Error("Disposable localhost shuttle_audit_test required");
  Object.assign(process.env, {
    NODE_ENV: "test",
    DB_TARGET: "local",
    DB_SSL: "disable",
    DATABASE_URL: url,
    LOCAL_DATABASE_URL: url,
    JWT_SECRET: randomBytes(32).toString("hex"),
    TRUSTED_PROXIES: "",
  });
  const pool = new Pool({ connectionString: url });
  const apps = [],
    sockets = [];
  let checks = 0;
  const check = (value, message) => {
    assert.ok(value, message);
    checks++;
  };
  try {
    await pool.query("TRUNCATE rate_limit_counters");
    const password = await hash("phase11-password", 4),
      users = {};
    for (const name of ["student", "driver", "other", "admin"])
      users[name] = (
        await pool.query(
          "INSERT INTO app_users(role,full_name,university_id,password_hash) VALUES($1,$2,$2,$3) ON CONFLICT(university_id) DO UPDATE SET status='active',password_hash=EXCLUDED.password_hash RETURNING id",
          [name === "other" ? "driver" : name, "phase11-" + name, password],
        )
      ).rows[0].id;
    await pool.query(
      "UPDATE trips SET status='completed',ended_at=now() WHERE driver_id=ANY($1::uuid[]) AND status='active'",
      [Object.values(users)],
    );
    const route = (
      await pool.query(
        "INSERT INTO routes(route_number,name,origin_name,destination_name) VALUES(911,'Phase 11','A','B') ON CONFLICT(route_number) DO UPDATE SET is_active=true RETURNING id",
      )
    ).rows[0].id;
    const restricted = (
      await pool.query(
        "INSERT INTO routes(route_number,name,origin_name,destination_name,is_active) VALUES(912,'Hidden','A','B',false) ON CONFLICT(route_number) DO UPDATE SET is_active=false RETURNING id",
      )
    ).rows[0].id;
    const bus = (
      await pool.query(
        "INSERT INTO buses(registration_number,capacity) VALUES('phase11-bus',40) ON CONFLICT(registration_number) DO UPDATE SET capacity=40 RETURNING id",
      )
    ).rows[0].id;
    await pool.query(
      "INSERT INTO driver_assignments(driver_id,bus_id,route_id,direction) VALUES($1,$2,$3,'outbound') ON CONFLICT DO NOTHING",
      [users.driver,bus,route],
    );
    const trip = (
      await pool.query(
        "INSERT INTO trips(route_id,bus_id,driver_id,direction) VALUES($1,$2,$3,'outbound') RETURNING id",
        [route, bus, users.driver],
      )
    ).rows[0].id;
    const { NestFactory } = require("@nestjs/core"),
      { AppModule } = require("../dist/app.module"),
      { configureApp } = require("../dist/configure-app"),
      { JwtService } = require("@nestjs/jwt");
    for (let i = 0; i < 2; i++) {
      const app = await NestFactory.create(AppModule, {
        bodyParser: false,
        logger: false,
      });
      configureApp(app);
      await app.listen(0, "127.0.0.1");
      apps.push(app);
    }
    const bases = await Promise.all(apps.map((app) => app.getUrl())),
      jwt = apps[0].get(JwtService);
    const tokens = Object.fromEntries(
      Object.entries(users).map(([name, sub]) => [
        name,
        jwt.sign({ sub, role: name === "other" ? "driver" : name }),
      ]),
    );
    async function req(
      path,
      token,
      method = "GET",
      body,
      index = 0,
      headers = {},
    ) {
      return fetch(bases[index] + path, {
        method,
        headers: {
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    }
    async function status(
      path,
      token,
      expected,
      method = "GET",
      body,
      index = 0,
      headers,
    ) {
      const r = await req(path, token, method, body, index, headers);
      assert.equal(r.status, expected, path + ": " + (await r.text()));
      checks++;
    }
    async function connect(token, expected = true, index = 0) {
      return new Promise((resolve, reject) => {
        const socket = io(bases[index] + "/shuttle-stream", {
          auth: token ? { token } : {},
          transports: ["websocket"],
          reconnection: false,
          timeout: 3000,
        });
        sockets.push(socket);
        socket.once("connect", () =>
          expected
            ? resolve(socket)
            : reject(new Error("Unexpected socket connection")),
        );
        socket.once("connect_error", (error) =>
          expected ? reject(error) : resolve(socket),
        );
      });
    }
    async function join(socket, event, value) {
      return new Promise((resolve, reject) =>
        socket
          .timeout(3000)
          .emit(event, value, (error, response) =>
            error ? reject(error) : resolve(response),
          ),
      );
    }
    await status("/trips/active", null, 401);
    const login = await req("/auth/login", null, "POST", {
      username: "phase11-student",
      password: "phase11-password",
    });
    assert.equal(login.status, 201);
    const sessionToken = (await login.json()).access_token;
    checks++;
    const payload = jwt.decode(sessionToken);
    await status(
      "/trips/active",
      jwt.sign({ sub: users.admin, role: "admin", sid: payload.sid }),
      401,
    );
    check(
      payload.sid && payload.exp - payload.iat <= 7200,
      "Session ID and bounded lifetime",
    );
    const student = await connect(sessionToken),
      driver = await connect(tokens.driver),
      other = await connect(tokens.other),
      admin = await connect(tokens.admin);
    check((await join(student, "joinRoute", route)).status === "joined");
    check((await join(driver, "joinRoute", route)).status === "joined");
    check((await join(other, "joinRoute", route)).status === "error");
    check((await join(student, "joinRoute", restricted)).status === "error");
    check((await join(student, "joinAllRoutes")).status === "error");
    check((await join(driver, "joinAllRoutes")).status === "error");
    check((await join(admin, "joinAllRoutes")).status === "joined");
    for (const token of [
      undefined,
      "invalid",
      jwt.sign({ sub: users.student, role: "student" }, { expiresIn: -1 }),
      jwt.sign({ sub: users.student, role: "admin" }),
    ]) {
      await connect(token, false);
      checks++;
    }
    await pool.query("UPDATE app_users SET status='suspended' WHERE id=$1", [
      users.other,
    ]);
    await connect(tokens.other, false);
    checks++;
    await pool.query("UPDATE app_users SET status='active' WHERE id=$1", [
      users.other,
    ]);
    const snapshots = await Promise.all(
      ["student", "driver", "other", "admin"].map(async (name) =>
        (await req("/trips/active", tokens[name])).json(),
      ),
    );
    check(
      snapshots[0].some((t) => t.id === trip && !("driver_id" in t)),
      "Student visibility without driver identifier",
    );
    check(
      snapshots[1].some((t) => t.id === trip) &&
        !snapshots[2].some((t) => t.id === trip) &&
        snapshots[3].some((t) => t.id === trip),
      "Ownership and administrator snapshots",
    );
    await status("/trips/" + trip + "/location", tokens.other, 403);
    await status("/trips/" + trip + "/location", tokens.student, 200);
    const { ShuttleGateway } = require("../dist/shuttle.gateway");
    const gateway = apps[0].get(ShuttleGateway);
    let received = { student: 0, driver: 0, other: 0, admin: 0 };
    for (const [name, socket] of Object.entries({
      student,
      driver,
      other,
      admin,
    }))
      socket.on("shuttle:locationUpdate", () => received[name]++);
    const broadcast = () =>
      gateway.broadcastLocationUpdate({
        tripId: trip,
        routeId: route,
        latitude: 23.7,
        longitude: 90.4,
        recordedAt: new Date().toISOString(),
      });
    await broadcast();
    await new Promise((r) => setTimeout(r, 100));
    check(
      received.student === 1 &&
        received.driver === 1 &&
        received.other === 0 &&
        received.admin === 1,
      "Authorized route delivery only",
    );
    await pool.query("UPDATE app_users SET status='suspended' WHERE id=$1", [
      users.student,
    ]);
    await broadcast();
    await new Promise((r) => setTimeout(r, 100));
    check(
      received.student === 1,
      "Suspended connected account receives no GPS",
    );
    await connect(sessionToken, false);
    checks++;
    await pool.query("UPDATE app_users SET status='active' WHERE id=$1", [
      users.student,
    ]);
    await status("/auth/logout", sessionToken, 201, "POST");
    await status("/trips/active", sessionToken, 401);
    await status("/trips/active", sessionToken, 401, "GET", undefined, 1);
    await connect(sessionToken, false, 1);
    checks++;
    await broadcast();
    await new Promise((r) => setTimeout(r, 100));
    check(received.student === 1, "Revoked connected session receives no GPS");
    // Legacy Phase 1 credentials also support logout via a SHA-256 denylist.
    await status("/auth/logout", tokens.driver, 201, "POST");
    await status("/trips/active", tokens.driver, 401);
    await connect(tokens.driver, false);
    checks++;
    await status("/trips/active", tokens.admin, 200);
    const expiring = await connect(
      jwt.sign({ sub: users.admin, role: "admin" }, { expiresIn: 1 }),
    );
    await new Promise((r) => setTimeout(r, 1200));
    check(!expiring.connected, "Existing socket expires");
    const { PgRateLimitStore } = require("../dist/auth/rate-limit.store");
    const key = createHash("sha256").update("phase11-shared").digest("hex");
    const hits = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        apps[i % 2].get(PgRateLimitStore).increment(key, 60000, 10, 60000),
      ),
    );
    check(
      hits.filter((h) => !h.isBlocked).length === 10,
      "Atomic shared counter across two backends",
    );
    // Same account budget is shared across instances despite forwarding-header changes.
    for (let i = 0; i < 5; i++)
      await status(
        "/auth/login",
        null,
        401,
        "POST",
        { username: "phase11-unknown", password: "wrong" },
        i % 2,
        { "X-Forwarded-For": `198.51.100.${i}` },
      );
    await status(
      "/auth/login",
      null,
      429,
      "POST",
      { username: "phase11-unknown", password: "wrong" },
      1,
      { "X-Forwarded-For": "203.0.113.99" },
    );
    await status("/auth/login", null, 201, "POST", {
      username: "phase11-admin",
      password: "phase11-password",
    });
    // Inspect the actual HTTP-derived source key, not merely a proxy configuration helper.
    const { DatabaseService } = require("../dist/database.service");
    const db = apps[0].get(DatabaseService),
      query = db.query.bind(db);
    let sourceKeys = [];
    db.query = (sql, params) => {
      if (sql.includes("INSERT INTO rate_limit_counters"))
        sourceKeys.push(params[0]);
      return query(sql, params);
    };
    await req("/health", null, "GET", undefined, 0, {
      "X-Forwarded-For": "198.51.100.1",
      Forwarded: "for=198.51.100.1",
      "X-Real-IP": "198.51.100.1",
    });
    const first = sourceKeys.pop();
    sourceKeys = [];
    await req("/health", null, "GET", undefined, 0, {
      "X-Forwarded-For": "203.0.113.2",
    });
    check(
      first && first === sourceKeys.pop(),
      "Untrusted forwarding headers do not alter client IP",
    );
    db.query = query;
    console.log(
      JSON.stringify(
        {
          checks,
          instances: 2,
          sessionRevocation: "passed",
          socketPrivacy: "passed",
          sharedRateLimits: "passed",
          spoofedHeaders: "passed",
        },
        null,
        2,
      ),
    );
  } finally {
    for (const socket of sockets) socket.disconnect();
    for (const app of apps) await app.close();
    await pool.end();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
