const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const { hashPassword } = require("../../password");

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("customer account API", {
  skip: testDatabaseUrl ? false : "Set TEST_DATABASE_URL to a separate migrated database",
}, async (t) => {
  process.env.DATABASE_URL = testDatabaseUrl;
  const secret = randomUUID() + randomUUID();
  process.env.JWT_SECRET = secret;
  const prisma = require("../../db");
  const app = require("../../server");
  const server = app.listen(0, "127.0.0.1");
  const ids = Object.fromEntries(
    ["customer", "other", "staff", "movie", "hall", "seat", "showtime"].map((key) => [key, randomUUID()]),
  );
  const bookingIds = Array.from({ length: 12 }, () => randomUUID());
  const password = "Account test password";
  const oldEmail = ids.customer + "@example.com";
  const otherEmail = ids.other + "@example.com";
  const newEmail = randomUUID() + "@example.com";

  t.after(async () => {
    try {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
      await prisma.$transaction([
        prisma.bookingSeat.deleteMany({ where: { bookingId: { in: bookingIds } } }),
        prisma.booking.deleteMany({ where: { id: { in: bookingIds } } }),
        prisma.showtime.deleteMany({ where: { id: ids.showtime } }),
        prisma.seat.deleteMany({ where: { id: ids.seat } }),
        prisma.hall.deleteMany({ where: { id: ids.hall } }),
        prisma.movie.deleteMany({ where: { id: ids.movie } }),
        prisma.user.deleteMany({ where: { id: { in: [ids.customer, ids.other, ids.staff] } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });

  await once(server, "listening");
  const endpoint = "http://127.0.0.1:" + server.address().port + "/api/account";
  const passwordHash = await hashPassword(password);
  await prisma.user.createMany({ data: [
    { id: ids.customer, email: oldEmail, name: "Account test customer", passwordHash },
    { id: ids.other, email: otherEmail, name: "Other customer", passwordHash },
    { id: ids.staff, email: ids.staff + "@example.com", name: "Test employee", role: "STAFF", passwordHash },
  ] });
  await prisma.movie.create({ data: { id: ids.movie, title: "Account test movie " + ids.movie, durationMin: 95 } });
  await prisma.hall.create({ data: { id: ids.hall, name: "Account test hall " + ids.hall } });
  await prisma.seat.create({ data: { id: ids.seat, hallId: ids.hall, rowLabel: "B", seatNumber: 3 } });
  const startTime = new Date(Date.now() + 48 * 3_600_000);
  await prisma.showtime.create({ data: {
    id: ids.showtime, movieId: ids.movie, hallId: ids.hall,
    startTime, endTime: new Date(startTime.getTime() + 2 * 3_600_000), basePrice: "125.50",
  } });
  await prisma.booking.createMany({ data: bookingIds.map((id, index) => ({
    id, userId: index === 11 ? ids.other : ids.customer, showtimeId: ids.showtime,
    status: index === 10 ? "CANCELLED" : "CONFIRMED", totalAmount: "125.50", createdAt: new Date(1700000000000 + index),
  })) });
  await prisma.bookingSeat.create({ data: {
    bookingId: bookingIds[10], seatId: ids.seat, priceAtBooking: "125.50",
  } });

  async function request(path = "", { userId = ids.customer, changes } = {}) {
    const headers = {};
    if (userId) headers.Authorization = "Bearer " + jwt.sign({}, secret, { subject: userId, expiresIn: "5m" });
    if (changes !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(endpoint + path, {
      method: changes === undefined ? "GET" : "PATCH",
      headers, body: changes === undefined ? undefined : JSON.stringify(changes),
    });
    return { status: response.status, data: await response.json(), cache: response.headers.get("Cache-Control") };
  }

  await t.test("requires a signed-in customer on account and booking endpoints", async () => {
    for (const [userId, status] of [[null, 401], [ids.staff, 403]]) {
      assert.equal((await request("", { userId })).status, status);
      assert.equal((await request("", { userId, changes: { name: "Someone" } })).status, status);
      assert.equal((await request("/bookings", { userId })).status, status);
    }
    const { status, data, cache } = await request();
    assert.equal(status, 200);
    assert.equal(cache, "no-store");
    assert.deepEqual(data.user, { id: ids.customer, name: "Account test customer", email: oldEmail, role: "CUSTOMER" });
  });

  await t.test("updates only the signed-in customer and rejects invalid or privileged fields", async () => {
    for (const changes of [{}, { name: " " }, { email: "invalid" }, { role: "ADMIN" }, { userId: ids.other, name: "Changed" }]) {
      assert.equal((await request("", { changes })).status, 400);
    }

    const saved = await request("", { changes: { name: "  Updated name  " } });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.user.name, "Updated name");
    assert.equal((await request("", { userId: ids.other })).data.user.name, "Other customer");
  });

  await t.test("verifies the current password, handles duplicate emails, and normalizes a new email", async () => {
    assert.equal((await request("", { changes: { email: newEmail } })).status, 400);
    assert.equal((await request("", { changes: { email: newEmail, currentPassword: "wrong" } })).status, 403);
    assert.equal((await request("", { changes: { email: otherEmail, currentPassword: password } })).status, 409);
    assert.equal((await request()).data.user.email, oldEmail);

    const saved = await request("", { changes: { email: " " + newEmail.toUpperCase() + " ", currentPassword: password } });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.data.user, { id: ids.customer, name: "Updated name", email: newEmail, role: "CUSTOMER" });
    assert.equal((await request()).data.user.email, newEmail);
  });

  await t.test("returns only the caller's bookings and paginates without leaking private details", async () => {
    const first = await request("/bookings?userId=" + ids.other);
    assert.equal(first.status, 200);
    assert.equal(first.data.total, 11);
    assert.deepEqual(first.data.bookings.map(({ id }) => id), bookingIds.slice(1, 11).reverse());
    assert.equal(first.data.bookings[0].totalAmount, "125.50");
    assert.equal(first.data.bookings[0].status, "CANCELLED");
    assert.equal(first.data.bookings[0].showtime.startTime, startTime.toISOString());
    assert.deepEqual(first.data.bookings[0].bookingSeats, [{ seat: { rowLabel: "B", seatNumber: 3 } }]);
    assert.equal(first.data.bookings[0].userId, undefined);
    assert.equal(first.data.bookings[0].payments, undefined);

    const second = await request("/bookings?page=2");
    assert.deepEqual(second.data.bookings.map(({ id }) => id), [bookingIds[0]]);
    assert.deepEqual((await request("/bookings", { userId: ids.other })).data.bookings.map(({ id }) => id), [bookingIds[11]]);
    assert.equal((await request("/bookings?page=0")).status, 400);
  });
});
