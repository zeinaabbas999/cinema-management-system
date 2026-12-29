const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("seat selection and booking API", {
  skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a separate migrated database",
}, async (t) => {
  const testUrl = new URL(testDatabaseUrl);
  assert.notEqual(testUrl.pathname, "/cinema_db", "Never use the development database");
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.JWT_SECRET = randomUUID() + randomUUID();
  const prisma = require("../../db");
  const app = require("../../server");
  const jwt = require("jsonwebtoken");
  const movieId = randomUUID(), hallId = randomUUID(), otherHallId = randomUUID();
  const showtimeId = randomUUID(), userId = randomUUID(), otherUserId = randomUUID();
  const seatIds = Array.from({ length: 4 }, () => randomUUID());
  const server = app.listen(0, "127.0.0.1");

  t.after(async () => {
    try {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
      await prisma.$transaction([
        prisma.payment.deleteMany({ where: { booking: { showtimeId } } }),
        prisma.snackOrder.deleteMany({ where: { booking: { showtimeId } } }),
        prisma.seatAllocation.deleteMany({ where: { showtimeId } }),
        prisma.bookingSeat.deleteMany({ where: { booking: { showtimeId } } }),
        prisma.booking.deleteMany({ where: { showtimeId } }),
        prisma.seat.deleteMany({ where: { id: { in: seatIds } } }),
        prisma.showtime.deleteMany({ where: { id: showtimeId } }),
        prisma.movie.deleteMany({ where: { id: movieId } }),
        prisma.hall.deleteMany({ where: { id: { in: [hallId, otherHallId] } } }),
        prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });
  await once(server, "listening");
  const endpoint = "http://127.0.0.1:" + server.address().port + "/api/bookings";
  const token = (id) => jwt.sign({}, process.env.JWT_SECRET, {
    subject: id, algorithm: "HS256", expiresIn: "1h",
  });
  const startTime = new Date(Date.now() + 3_600_000);
  await prisma.user.createMany({ data: [userId, otherUserId].map((id) => ({
    id, name: "Booking test", email: id + "@example.test", passwordHash: "not-used-in-test",
  })) });
  await prisma.movie.create({ data: { id: movieId, title: "Booking test " + movieId, durationMin: 120, status: "NOW_SHOWING" } });
  await prisma.hall.createMany({ data: [hallId, otherHallId].map((id) => ({ id, name: "Test hall " + id })) });
  await prisma.seat.createMany({ data: seatIds.map((id, i) => ({
    id, hallId: i === 3 ? otherHallId : hallId, rowLabel: "A", seatNumber: i + 1,
  })) });
  await prisma.showtime.create({ data: {
    id: showtimeId, movieId, hallId, startTime,
    endTime: new Date(startTime.getTime() + 7_200_000), basePrice: "125.50",
  } });

  const getSeats = (id = showtimeId) => fetch(endpoint + "/showtimes/" + id + "/seats");
  const reserve = (ids, customer = userId) => fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(customer ? { Authorization: "Bearer " + token(customer) } : {}) },
    body: JSON.stringify({ showtimeId, seatIds: ids }),
  });
  let bookingId;
  await t.test("lists only the requested hall's seats", async () => {
    const response = await getSeats();
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.showtime.id, showtimeId);
    assert.deepEqual(data.seats.map((seat) => seat.id), seatIds.slice(0, 3));
    assert.ok(data.seats.every((seat) => seat.available));
  });
  await t.test("unknown showtime returns 404", async () => {
    assert.equal((await getSeats(randomUUID())).status, 404);
  });
  await t.test("coming-soon movies cannot be booked even if a screening is scheduled", async () => {
    await prisma.movie.update({ where: { id: movieId }, data: { status: "COMING_SOON" } });
    try {
      assert.equal((await getSeats()).status, 404);
      assert.equal((await reserve([seatIds[0]])).status, 404);
    } finally { await prisma.movie.update({ where: { id: movieId }, data: { status: "NOW_SHOWING" } }); }
  });
  await t.test("requires authentication and rejects wrong-hall and duplicate seats", async () => {
    assert.equal((await reserve([seatIds[0]], null)).status, 401);
    assert.equal((await reserve([seatIds[3]])).status, 400);
    assert.equal((await reserve([seatIds[0], seatIds[0]])).status, 400);
  });
  await t.test("creates pending booking and holds seats at the server-calculated price", async () => {
    const before = Date.now();
    const response = await reserve(seatIds.slice(0, 2));
    assert.equal(response.status, 201);
    const { booking } = await response.json();
    bookingId = booking.id;
    assert.equal(booking.status, "PENDING");
    assert.equal(Number(booking.totalAmount), 251);
    const expiry = new Date(booking.holdExpiresAt).getTime();
    assert.ok(expiry >= before + 600_000 && expiry <= Date.now() + 600_000);
    assert.equal(await prisma.seatAllocation.count({ where: { bookingId, status: "HELD" } }), 2);
    assert.equal(await prisma.bookingSeat.count({ where: { bookingId } }), 2);
    const data = await (await getSeats()).json();
    assert.equal(data.seats[0].available, false);
    assert.equal(data.seats[1].available, false);
  });
  await t.test("rejects a seat held by another customer", async () => {
    assert.equal((await reserve([seatIds[0]], otherUserId)).status, 409);
  });
  const changeSeats = (id, seats, customer = userId) => fetch(endpoint + "/" + id + "/seats", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token(customer) },
    body: JSON.stringify({ seatIds: seats }),
  });
  await t.test("restores the customer's hold and atomically swaps seats with saved snacks", async () => {
    const ownerMap = await fetch(endpoint + "/showtimes/" + showtimeId + "/seats", {
      headers: { Authorization: "Bearer " + token(userId) },
    });
    const data = await ownerMap.json();
    assert.equal(data.hold.id, bookingId);
    assert.deepEqual(data.seats.filter(seat => seat.held).map(seat => seat.id), seatIds.slice(0, 2));
    assert.equal((await (await getSeats()).json()).hold, null);
    assert.equal((await changeSeats(bookingId, [seatIds[2]], otherUserId)).status, 404);
    const original = await prisma.booking.findUnique({ where: { id: bookingId } });
    const snacks = await prisma.snackOrder.create({ data: { bookingId, totalAmount: "15.00" } });
    const competing = await reserve([seatIds[2]], otherUserId);
    assert.equal(competing.status, 201);
    const other = (await competing.json()).booking;
    assert.equal((await changeSeats(bookingId, [seatIds[2]])).status, 409);
    assert.equal(await prisma.seatAllocation.count({ where: { bookingId, status: "HELD" } }), 2);
    await prisma.booking.update({ where: { id: other.id }, data: { holdExpiresAt: new Date(0) } });

    const saved = await changeSeats(bookingId, [seatIds[2]]);
    assert.equal(saved.status, 200);
    const { booking } = await saved.json();
    assert.equal(booking.id, bookingId);
    assert.equal(booking.holdExpiresAt, original.holdExpiresAt.toISOString());
    assert.equal(Number(booking.totalAmount), 140.50);
    assert.deepEqual(await prisma.snackOrder.findUnique({ where: { bookingId } }), snacks);
    const allocations = await prisma.seatAllocation.findMany({ where: { bookingId } });
    assert.deepEqual(allocations.map(seat => seat.seatId), [seatIds[2]]);
    assert.deepEqual(allocations[0].expiresAt, original.holdExpiresAt);
    assert.equal(await prisma.seatAllocation.count({ where: { showtimeId, seatId: { in: seatIds.slice(0, 2) } } }), 0);

    const payment = await prisma.payment.create({ data: { bookingId, method: "SIMULATED_CARD", amount: 140.50 } });
    assert.equal((await changeSeats(bookingId, [seatIds[0]])).status, 409);
    await prisma.payment.delete({ where: { id: payment.id } });
    await prisma.booking.update({ where: { id: bookingId }, data: { status: "CONFIRMED" } });
    assert.equal((await changeSeats(bookingId, [seatIds[0]])).status, 409);
    await prisma.booking.update({ where: { id: bookingId }, data: { status: "PENDING" } });
  });
  await t.test("releases expired booking holds", async () => {
    const past = new Date(Date.now() - 1000);
    await prisma.booking.update({ where: { id: bookingId }, data: { holdExpiresAt: past } });
    await prisma.seatAllocation.updateMany({ where: { bookingId }, data: { expiresAt: past } });
    assert.equal((await changeSeats(bookingId, [seatIds[0]])).status, 409);
    const history = await fetch(endpoint.replace("/api/bookings", "/api/account/bookings"), {
      headers: { Authorization: "Bearer " + token(userId) },
    });
    assert.equal(history.status, 200);
    assert.ok(!(await history.json()).bookings.some(b => b.id === bookingId));
    assert.equal((await prisma.snackOrder.findUnique({ where: { bookingId } })).status, "CANCELLED");
    const response = await getSeats();
    assert.equal(response.status, 200);
    assert.ok((await response.json()).seats.every((seat) => seat.available));
    assert.equal((await prisma.booking.findUnique({ where: { id: bookingId } })).status, "EXPIRED");
    assert.equal(await prisma.seatAllocation.count({ where: { bookingId } }), 0);
  });
  await t.test("an unpaid reservation can be released immediately by its owner", async () => {
    const { booking } = await (await reserve([seatIds[0]])).json();
    const release = customer => fetch(`${endpoint}/${booking.id}/release`, { method: "POST", headers: { Authorization: "Bearer " + token(customer) } });
    assert.equal((await release(otherUserId)).status, 404);
    assert.equal((await release(userId)).status, 200);
    assert.equal((await release(userId)).status, 200);
    assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, "EXPIRED");
    assert.equal(await prisma.seatAllocation.count({ where: { bookingId: booking.id } }), 0);
    assert.equal((await (await getSeats()).json()).seats[0].available, true);
  });
  await t.test("changing screenings releases only the customer's holds after confirmation", async () => {
    const target = randomUUID();
    await prisma.showtime.create({ data: { id: target, movieId, hallId: otherHallId, startTime, endTime: new Date(startTime.getTime() + 7200000), basePrice: "125.50" } });
    try {
      const { booking: old } = await (await reserve([seatIds[0]])).json();
      const { booking: other } = await (await reserve([seatIds[1]], otherUserId)).json();
      const change = (confirmed, id = target) => fetch(`${endpoint}/switch-showtime`, { method: "POST", headers: { Authorization: "Bearer " + token(userId), "Content-Type": "application/json" }, body: JSON.stringify({ showtimeId: id, confirmed }) });
      assert.equal((await (await change(false, showtimeId)).json()).requiresConfirmation, false);
      assert.equal((await (await change(false)).json()).requiresConfirmation, true);
      const payment = await prisma.payment.create({ data: { bookingId: old.id, method: "PAYMOB_CARD", amount: "125.50" } });
      assert.equal((await change(true)).status, 409);
      assert.equal((await prisma.booking.findUnique({ where: { id: old.id } })).status, "PENDING");
      await prisma.payment.delete({ where: { id: payment.id } });
      assert.equal((await change(true)).status, 200);
      assert.equal((await prisma.booking.findUnique({ where: { id: old.id } })).status, "EXPIRED");
      assert.equal(await prisma.seatAllocation.count({ where: { bookingId: old.id } }), 0);
      assert.equal((await prisma.booking.findUnique({ where: { id: other.id } })).status, "PENDING");
      await prisma.booking.update({ where: { id: other.id }, data: { holdExpiresAt: new Date(0) } });
    } finally {
      await prisma.showtime.delete({ where: { id: target } });
    }
  });
  await t.test("concurrent requests cannot hold the same seat", async () => {
    const results = await Promise.all([reserve([seatIds[2]]), reserve([seatIds[2]], otherUserId)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    assert.equal(await prisma.seatAllocation.count({ where: { showtimeId, seatId: seatIds[2] } }), 1);
  });
  await t.test("concurrent requests for different seats can all reserve a hold", async () => {
    const availableSeatIds = Array.from({ length: 8 }, () => randomUUID());
    seatIds.push(...availableSeatIds);
    await prisma.seat.createMany({
      data: availableSeatIds.map((id, index) => ({ id, hallId, rowLabel: "B", seatNumber: index + 1 })),
    });

    const responses = await Promise.all(availableSeatIds.map(async (id, index) => {
      const response = await reserve([id], index % 2 === 0 ? userId : otherUserId);
      return { status: response.status, data: await response.json() };
    }));
    for (const { status, data } of responses) assert.equal(status, 201, JSON.stringify(data));
    assert.equal(new Set(responses.map(({ data }) => data.booking.id)).size, availableSeatIds.length);
    assert.equal(await prisma.seatAllocation.count({
      where: { showtimeId, seatId: { in: availableSeatIds }, status: "HELD" },
    }), availableSeatIds.length);
  });
});
