// Run from backend with TEST_DATABASE_URL pointing to a migrated local cinema_stress database:
// node --test stress/booking-concurrency.js
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { performance } = require("node:perf_hooks");
const test = require("node:test");
const jwt = require("jsonwebtoken");

const requestCount = 24;

function report(name, responses, t) {
  const statuses = {};
  const durations = responses.map(({ elapsedMs }) => elapsedMs).sort((a, b) => a - b);
  for (const { status } of responses) statuses[status] = (statuses[status] ?? 0) + 1;
  const p95Ms = Math.round(durations[Math.ceil(durations.length * 0.95) - 1]);
  t.diagnostic(JSON.stringify({ scenario: name, requests: responses.length, statuses, p95Ms }));
  return statuses;
}

test("booking concurrency on PostgreSQL", async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgresql://localhost/");
  assert.ok(
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      /^\/cinema_stress(?:_[a-z0-9_]+)?$/.test(url.pathname),
    "Set TEST_DATABASE_URL to a migrated local cinema_stress database.",
  );
  process.env.DATABASE_URL = url.href;
  process.env.JWT_SECRET = randomUUID() + randomUUID();
  const prisma = require("../db");
  const app = require("../server");

  const hallId = randomUUID();
  const movieId = randomUUID();
  const showtimeId = randomUUID();
  const userIds = Array.from({ length: requestCount }, () => randomUUID());
  const seatIds = Array.from({ length: requestCount + 1 }, () => randomUUID());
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
        prisma.showtime.deleteMany({ where: { id: showtimeId } }),
        prisma.seat.deleteMany({ where: { id: { in: seatIds } } }),
        prisma.movie.deleteMany({ where: { id: movieId } }),
        prisma.hall.deleteMany({ where: { id: hallId } }),
        prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });

  await once(server, "listening");
  await prisma.user.createMany({
    data: userIds.map((id) => ({ id, email: id + "@example.test", name: "Stress customer", passwordHash: "unused" })),
  });
  await prisma.movie.create({ data: { id: movieId, title: "Stress booking " + movieId, durationMin: 120, status: "NOW_SHOWING" } });
  await prisma.hall.create({ data: { id: hallId, name: "Stress hall " + hallId } });
  await prisma.seat.createMany({
    data: seatIds.map((id, index) => ({ id, hallId, rowLabel: "A", seatNumber: index + 1 })),
  });
  const startTime = new Date(Date.now() + 3_600_000);
  await prisma.showtime.create({ data: {
    id: showtimeId, hallId, movieId, startTime,
    endTime: new Date(startTime.getTime() + 7_200_000), basePrice: "150.00",
  } });

  const endpoint = "http://127.0.0.1:" + server.address().port + "/api/bookings";
  const tokens = userIds.map((id) => jwt.sign({}, process.env.JWT_SECRET, { subject: id }));
  async function reserve(seatId, token) {
    const start = performance.now();
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ showtimeId, seatIds: [seatId] }),
      signal: AbortSignal.timeout(20_000),
    });
    await response.arrayBuffer();
    return { status: response.status, elapsedMs: performance.now() - start };
  }

  await t.test("competing for one seat produces exactly one hold", async (sameSeat) => {
    const responses = await Promise.all(tokens.map((token) => reserve(seatIds[0], token)));
    const statuses = report("same seat", responses, sameSeat);
    const allocations = await prisma.seatAllocation.count({ where: { showtimeId, seatId: seatIds[0] } });
    assert.equal(allocations, 1);
    assert.deepEqual(statuses, { 201: 1, 409: requestCount - 1 });
  });

  await t.test("simultaneous requests for different seats all succeed", async (distinctSeats) => {
    const availableSeatIds = seatIds.slice(1);
    const responses = await Promise.all(tokens.map((token, index) => reserve(availableSeatIds[index], token)));
    const statuses = report("different seats", responses, distinctSeats);
    const allocations = await prisma.seatAllocation.count({
      where: { showtimeId, seatId: { in: availableSeatIds }, status: "HELD" },
    });
    distinctSeats.diagnostic(allocations + " of " + requestCount + " distinct seats held");
    assert.deepEqual(statuses, { 201: requestCount });
    assert.equal(allocations, requestCount);
  });
});
