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
  await t.test("releases expired booking holds", async () => {
    const past = new Date(Date.now() - 1000);
    await prisma.booking.update({ where: { id: bookingId }, data: { holdExpiresAt: past } });
    await prisma.seatAllocation.updateMany({ where: { bookingId }, data: { expiresAt: past } });
    const response = await getSeats();
    assert.equal(response.status, 200);
    assert.ok((await response.json()).seats.every((seat) => seat.available));
    assert.equal((await prisma.booking.findUnique({ where: { id: bookingId } })).status, "EXPIRED");
    assert.equal(await prisma.seatAllocation.count({ where: { bookingId } }), 0);
  });
  await t.test("concurrent requests cannot hold the same seat", async () => {
    const results = await Promise.all([reserve([seatIds[2]]), reserve([seatIds[2]], otherUserId)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    assert.equal(await prisma.seatAllocation.count({ where: { showtimeId, seatId: seatIds[2] } }), 1);
  });
});
