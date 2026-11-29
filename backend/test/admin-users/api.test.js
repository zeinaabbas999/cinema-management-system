const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("admin user management API", {
  skip: testDatabaseUrl ? false : "Set TEST_DATABASE_URL to a separate migrated database",
}, async (t) => {
  process.env.DATABASE_URL = testDatabaseUrl;
  const secret = randomUUID() + randomUUID();
  process.env.JWT_SECRET = secret;
  const app = require("../../server");
  const prisma = require("../../db");
  const server = app.listen(0, "127.0.0.1");
  const marker = randomUUID();
  const ids = {
    admin: randomUUID(), otherAdmin: randomUUID(), customer: randomUUID(),
    staff: randomUUID(), inactive: randomUUID(),
  };
  const fixtures = [
    { id: ids.admin, name: "Administrator", role: "ADMIN" },
    { id: ids.otherAdmin, name: "Another administrator", role: "ADMIN" },
    { id: ids.customer, name: "Customer 100%", role: "CUSTOMER" },
    { id: ids.staff, name: "Staff", role: "STAFF" },
    { id: ids.inactive, name: "Inactive administrator", role: "ADMIN", isActive: false },
    ...Array.from({ length: 20 }, (_, index) => ({
      id: randomUUID(), name: "Page user " + String(index).padStart(2, "0"), role: "CUSTOMER",
    })),
  ];
  const fixtureIds = fixtures.map(({ id }) => id);

  t.after(async () => {
    try {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
      await prisma.$transaction([
        prisma.auditLog.deleteMany({ where: { entityType: "User", entityId: { in: fixtureIds } } }),
        prisma.user.deleteMany({ where: { id: { in: fixtureIds } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });

  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  await prisma.user.createMany({
    data: fixtures.map((user) => ({
      ...user, name: user.name + " " + marker,
      email: user.id + "." + marker + "@example.com", passwordHash: "test-only-hash",
    })),
  });

  function token(userId) {
    return jwt.sign({}, secret, { subject: userId, algorithm: "HS256", expiresIn: "5m" });
  }

  async function request(url, { userId = ids.admin, changes } = {}) {
    const headers = {};
    if (userId) headers.Authorization = "Bearer " + token(userId);
    if (changes !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(origin + url, {
      method: changes === undefined ? "GET" : "PATCH",
      headers,
      body: changes === undefined ? undefined : JSON.stringify(changes),
    });
    return { status: response.status, data: await response.json() };
  }

  const endpoint = "/api/admin/users";
  const customerPath = endpoint + "/" + ids.customer;

  await t.test("allows active admins only on both endpoints", async () => {
    for (const [userId, status] of [[null, 401], [ids.inactive, 401], [ids.customer, 403], [ids.staff, 403]]) {
      assert.equal((await request(endpoint, { userId })).status, status);
      assert.equal((await request(customerPath, { userId, changes: { role: "ADMIN" } })).status, status);
    }
  });

  await t.test("searches name and email, paginates, and excludes password data", async () => {
    const filter = endpoint + "?search=" + marker;
    const first = await request(filter);
    const second = await request(filter + "&page=2");
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(first.data.currentUserId, ids.admin);
    assert.equal(first.data.total, fixtures.length);
    assert.equal(first.data.users.length, 20);
    assert.equal(second.data.users.length, 5);
    assert.equal(new Set([...first.data.users, ...second.data.users].map(({ id }) => id)).size, 25);
    for (const user of first.data.users) {
      assert.deepEqual(Object.keys(user).sort(), ["email", "id", "isActive", "name", "role"]);
    }

    const name = await request(endpoint + "?search=" + encodeURIComponent("CUSTOMER 100% " + marker));
    assert.deepEqual(name.data.users.map(({ id }) => id), [ids.customer]);
    const email = await request(endpoint + "?search=" + encodeURIComponent(ids.customer.toUpperCase() + "." + marker));
    assert.deepEqual(email.data.users.map(({ id }) => id), [ids.customer]);
    assert.equal((await request(endpoint + "?page=0")).status, 400);
    assert.equal((await request(endpoint + "?search=a&search=b")).status, 400);
  });

  await t.test("validates edits, prevents self-lockout, and reports missing accounts", async () => {
    for (const changes of [{}, { role: "OWNER" }, { isActive: "false" }, { passwordHash: "new" }]) {
      assert.equal((await request(customerPath, { changes })).status, 400);
    }
    assert.equal((await request(endpoint + "/" + ids.admin, { changes: { isActive: false } })).status, 409);
    assert.equal((await request(endpoint + "/" + ids.admin, { changes: { role: "STAFF" } })).status, 409);
    assert.equal((await request(endpoint + "/" + randomUUID(), { changes: { isActive: true } })).status, 404);
  });

  await t.test("applies access changes immediately and audits only actual changes", async () => {
    const result = await request(customerPath, { changes: { role: "STAFF", isActive: false } });
    assert.equal(result.status, 200);
    assert.deepEqual(Object.keys(result.data.user).sort(), ["email", "id", "isActive", "name", "role"]);
    assert.equal(result.data.user.role, "STAFF");
    assert.equal((await request("/api/auth/me", { userId: ids.customer })).status, 401);

    assert.equal((await request(customerPath, { changes: { isActive: false } })).status, 200);
    const logs = await prisma.auditLog.findMany({ where: {
      actorId: ids.admin, entityId: ids.customer, action: "USER_ACCESS_UPDATED",
    } });
    assert.equal(logs.length, 1);
    assert.deepEqual(logs[0].details, {
      before: { role: "CUSTOMER", isActive: true },
      after: { role: "STAFF", isActive: false },
    });

    assert.equal((await request(customerPath, { changes: { isActive: true } })).status, 200);
    assert.equal((await request("/api/auth/me", { userId: ids.customer })).data.user.role, "STAFF");
  });

  await t.test("simultaneous deactivations cannot lock out both administrators", async () => {
    const responses = await Promise.all([
      request(endpoint + "/" + ids.otherAdmin, { changes: { isActive: false } }),
      request(endpoint + "/" + ids.admin, { userId: ids.otherAdmin, changes: { isActive: false } }),
    ]);
    assert.equal(responses.filter(({ status }) => status === 200).length, 1);
    assert.ok(responses.some(({ status }) => [401, 403, 409].includes(status)));
    assert.equal(await prisma.user.count({ where: {
      id: { in: [ids.admin, ids.otherAdmin] }, role: "ADMIN", isActive: true,
    } }), 1);
  });
});
