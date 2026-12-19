const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

function signToken(secret, userId) {
  return jwt.sign({}, secret, {
    algorithm: "HS256",
    subject: userId,
    expiresIn: "1h",
  });
}

test(
  "notifications API enforces auth, scopes to user, filters unread, and marks read",
  {
    skip: testDatabaseUrl
      ? false
      : "Set TEST_DATABASE_URL to a separate migrated database",
  },
  async (t) => {
    process.env.DATABASE_URL = testDatabaseUrl;
    const secret = randomUUID() + randomUUID();
    process.env.JWT_SECRET = secret;

    const notificationsRouter = require("../../notifications");
    const prisma = require("../../db");

    const app = express();
    app.use(express.json());
    app.use("/api/notifications", notificationsRouter);

    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const suffix = randomUUID().slice(0, 8);
    const createdUserIds = [];

    t.after(async () => {
      try {
        await new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
          server.closeAllConnections();
        });
      } finally {
        if (createdUserIds.length > 0) {
          await prisma.notification.deleteMany({
            where: { userId: { in: createdUserIds } },
          });
          await prisma.user.deleteMany({
            where: { id: { in: createdUserIds } },
          });
        }
      }
    });

    const userA = await prisma.user.create({
      data: {
        email: `notif-a-${suffix}@example.com`,
        name: "Notif User A",
        passwordHash: "test-hash",
        role: "CUSTOMER",
      },
    });
    createdUserIds.push(userA.id);

    const userB = await prisma.user.create({
      data: {
        email: `notif-b-${suffix}@example.com`,
        name: "Notif User B",
        passwordHash: "test-hash",
        role: "CUSTOMER",
      },
    });
    createdUserIds.push(userB.id);

    const notifA1 = await prisma.notification.create({
      data: {
        userId: userA.id,
        type: "GENERAL",
        title: "Unread 1",
        message: "First unread notification",
        isRead: false,
      },
    });

    const notifA2 = await prisma.notification.create({
      data: {
        userId: userA.id,
        type: "GENERAL",
        title: "Already Read",
        message: "Read notification",
        isRead: true,
      },
    });

    const notifB1 = await prisma.notification.create({
      data: {
        userId: userB.id,
        type: "GENERAL",
        title: "Other User",
        message: "Belongs to user B",
        isRead: false,
      },
    });

    const unauthRes = await fetch(`${baseUrl}/api/notifications`);
    assert.equal(unauthRes.status, 401);

    const tokenA = signToken(secret, userA.id);
    const tokenB = signToken(secret, userB.id);

    const listRes = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    const listIds = (listBody.notifications ?? listBody).map((n) => n.id);
    assert.ok(listIds.includes(notifA1.id));
    assert.ok(listIds.includes(notifA2.id));
    assert.ok(!listIds.includes(notifB1.id));
    if (typeof listBody.unreadCount === "number") {
      assert.equal(listBody.unreadCount, 1);
    }

    const unreadRes = await fetch(`${baseUrl}/api/notifications?unread=true`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(unreadRes.status, 200);
    const unreadBody = await unreadRes.json();
    const unreadList = unreadBody.notifications ?? unreadBody;
    assert.ok(unreadList.some((n) => n.id === notifA1.id));
    assert.ok(!unreadList.some((n) => n.id === notifA2.id));

    const crossReadRes = await fetch(
      `${baseUrl}/api/notifications/${encodeURIComponent(notifA1.id)}/read`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${tokenB}` },
      }
    );
    assert.ok(crossReadRes.status === 403 || crossReadRes.status === 404);

    const readRes = await fetch(
      `${baseUrl}/api/notifications/${encodeURIComponent(notifA1.id)}/read`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${tokenA}` },
      }
    );
    assert.equal(readRes.status, 200);

    await prisma.notification.create({
      data: {
        userId: userA.id,
        type: "GENERAL",
        title: "Unread 2",
        message: "Second unread notification",
        isRead: false,
      },
    });

    const readAllRes = await fetch(`${baseUrl}/api/notifications/read-all`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(readAllRes.status, 200);

    const afterRes = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(afterRes.status, 200);
    const afterBody = await afterRes.json();
    const afterList = afterBody.notifications ?? afterBody;
    assert.ok(afterList.every((n) => n.isRead === true));
    if (typeof afterBody.unreadCount === "number") {
      assert.equal(afterBody.unreadCount, 0);
    }
  }
);
