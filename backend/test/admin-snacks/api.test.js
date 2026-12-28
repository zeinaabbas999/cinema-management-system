
require("dotenv").config();

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const fs = require("node:fs/promises");
const path = require("node:path");

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test(
  "Admin Snack Management API",
  {
    skip: testDatabaseUrl
      ? false
      : "Set TEST_DATABASE_URL to a separate migrated test database",
  },
  async (t) => {
    process.env.DATABASE_URL = testDatabaseUrl;

    const secret = randomUUID() + randomUUID();
    process.env.JWT_SECRET = secret;

    const prisma = require("../../db");
    const app = require("../../server");

    const adminId = randomUUID();
    const staffId = randomUUID();

    let server;
    let baseUrl;

    const adminToken = jwt.sign({}, secret, {
      subject: adminId,
      algorithm: "HS256",
    });

    const staffToken = jwt.sign({}, secret, {
      subject: staffId,
      algorithm: "HS256",
    });

    async function request(path, options = {}) {
      return fetch(`${baseUrl}/api/admin/snacks${path}`, {
        ...options,
        headers: {
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers ?? {}),
        },
      });
    }

    async function adminRequest(path, options = {}) {
      return request(path, {
        ...options,
        headers: {
          Authorization: `Bearer ${adminToken}`,
          ...(options.headers ?? {}),
        },
      });
    }

    const snackIds = [];

    async function createSnack(name = "Admin Test Snack") {
      const snack = await prisma.snack.create({
        data: {
          name,
          price: "50.00",
          stockQuantity: 10,
        },
      });

      snackIds.push(snack.id);
      return snack;
    }

    t.after(async () => {
      if (server) {
        server.close();
        await once(server, "close");
      }

      await prisma.snackOrderItem.deleteMany({
        where: { snackId: { in: snackIds } },
      });

      await prisma.snackOrder.deleteMany({
        where: { items: { some: { snackId: { in: snackIds } } } },
      });

      await prisma.snack.deleteMany({
        where: { id: { in: snackIds } },
      });

      await prisma.user.deleteMany({
        where: { id: { in: [adminId, staffId] } },
      });

      await prisma.$disconnect();
    });

    await prisma.user.createMany({
      data: [
        {
          id: adminId,
          name: "Snack Test Admin",
          email: `${adminId}@test.local`,
          passwordHash: "test-password-hash",
          role: "ADMIN",
        },
        {
          id: staffId,
          name: "Snack Test Staff",
          email: `${staffId}@test.local`,
          passwordHash: "test-password-hash",
          role: "STAFF",
        },
      ],
    });

    server = app.listen(0);
    await once(server, "listening");

    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;

    await t.test("rejects requests without authentication", async () => {
      const response = await request("/");
      assert.equal(response.status, 401);
    });

    await t.test("rejects non-admin users", async () => {
      const response = await request("/", {
        headers: { Authorization: `Bearer ${staffToken}` },
      });

      assert.equal(response.status, 403);
    });

    await t.test("only admins can upload validated snack images and the image is served", async () => {
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL9sAAAAASUVORK5CYII=", "base64");
      function imageForm(content = png, type = "image/png") {
        const form = new FormData();
        form.append("image", new Blob([content], { type }), "snack.png");
        return form;
      }
      const upload = (token, body) => fetch(`${baseUrl}/api/admin/snacks/upload-image`, {
        method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body,
      });
      assert.equal((await upload(null, imageForm())).status, 401);
      assert.equal((await upload(staffToken, imageForm())).status, 403);
      assert.equal((await upload(adminToken, imageForm(Buffer.from("not an image")))).status, 400);
      const response = await upload(adminToken, imageForm());
      assert.equal(response.status, 201);
      const { imageUrl } = await response.json();
      assert.match(imageUrl, /^\/uploads\/snack-images\/[a-f0-9-]+\.png$/);
      try {
        const image = await fetch(baseUrl + imageUrl);
        assert.equal(image.status, 200);
        assert.equal(image.headers.get("content-type"), "image/png");
        assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
        const added = await adminRequest("/", { method: "POST", body: JSON.stringify({ name: "Uploaded image snack", price: 40, imageUrl }) });
        assert.equal(added.status, 201);
        const { snack } = await added.json();
        snackIds.push(snack.id);
        assert.equal(snack.imageUrl, imageUrl);
      } finally {
        await fs.unlink(path.join(__dirname, "../../uploads/snack-images", path.basename(imageUrl)));
      }
    });

    await t.test("creates a snack", async () => {
      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({
          name: "Admin Test Snack Create",
          price: 45.5,
          stockQuantity: 20,
        }),
      });

      assert.equal(response.status, 201);

      const data = await response.json();
      assert.equal(data.snack.name, "Admin Test Snack Create");
      assert.equal(Number(data.snack.price), 45.5);
      assert.equal(data.snack.stockQuantity, 20);

      snackIds.push(data.snack.id);
    });

    await t.test("rejects invalid snack data", async () => {
      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({
          name: "",
          price: -10,
          stockQuantity: -1,
        }),
      });

      assert.equal(response.status, 400);
    });

    await t.test("lists snacks", async () => {
      const snack = await createSnack("Admin Test Snack List");

      const response = await adminRequest("/");
      assert.equal(response.status, 200);

      const data = await response.json();
      assert.ok(data.snacks.some((item) => item.id === snack.id));
    });

    await t.test("updates a snack", async () => {
      const snack = await createSnack("Admin Test Snack Update");

      const response = await adminRequest(`/${snack.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: "Admin Test Snack Updated",
          price: 65,
          stockQuantity: 15,
          isAvailable: false,
        }),
      });

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(data.snack.name, "Admin Test Snack Updated");
      assert.equal(Number(data.snack.price), 65);
      assert.equal(data.snack.stockQuantity, 15);
      assert.equal(data.snack.isAvailable, false);
    });

    await t.test("rejects invalid update fields", async () => {
      const snack = await createSnack("Admin Test Snack Invalid");

      const response = await adminRequest(`/${snack.id}`, {
        method: "PATCH",
        body: JSON.stringify({ unknownField: "value" }),
      });

      assert.equal(response.status, 400);
    });

    await t.test("lists snack orders", async () => {
      const response = await adminRequest("/orders");

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.ok(Array.isArray(data.orders));
    });

    await t.test("returns 404 when updating a missing snack", async () => {
      const response = await adminRequest(`/${randomUUID()}`, {
        method: "PATCH",
        body: JSON.stringify({ name: "Missing Snack" }),
      });

      assert.equal(response.status, 404);
    });

    await t.test("deletes a snack", async () => {
      const snack = await createSnack("Admin Test Snack Delete");

      const response = await adminRequest(`/${snack.id}`, {
        method: "DELETE",
      });

      assert.equal(response.status, 200);

      const deletedSnack = await prisma.snack.findUnique({
        where: { id: snack.id },
      });

      assert.equal(deletedSnack, null);
      snackIds.splice(snackIds.indexOf(snack.id), 1);
    });
  },
);
