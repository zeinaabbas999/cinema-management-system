require("dotenv").config();

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test(
  "Admin Showtime Scheduling API",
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

    const movieIds = [];
    const hallIds = [];
    const showtimeIds = [];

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
      return fetch(`${baseUrl}/api/admin/showtimes${path}`, {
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

    async function createMovie() {
      const movie = await prisma.movie.create({
        data: {
          title: `Test Movie ${randomUUID()}`,
          durationMin: 120,
        },
      });

      movieIds.push(movie.id);
      return movie;
    }

    async function createHall() {
      const hall = await prisma.hall.create({
        data: { name: `Test Hall ${randomUUID()}` },
      });

      hallIds.push(hall.id);
      return hall;
    }

    async function createShowtime(movieId, hallId, startTime) {
      const showtime = await prisma.showtime.create({
        data: {
          movieId,
          hallId,
          startTime,
          endTime: new Date(startTime.getTime() + 120 * 60 * 1000),
          basePrice: 100,
        },
      });

      showtimeIds.push(showtime.id);
      return showtime;
    }

    t.after(async () => {
      if (server) {
        server.close();
        await once(server, "close");
      }

      if (showtimeIds.length) {
        await prisma.showtime.deleteMany({
          where: { id: { in: showtimeIds } },
        });
      }

      if (movieIds.length) {
        await prisma.movie.deleteMany({
          where: { id: { in: movieIds } },
        });
      }

      if (hallIds.length) {
        await prisma.hall.deleteMany({
          where: { id: { in: hallIds } },
        });
      }

      await prisma.user.deleteMany({
        where: { id: { in: [adminId, staffId] } },
      });

      await prisma.$disconnect();
    });

    await prisma.user.createMany({
      data: [
        {
          id: adminId,
          name: "Test Admin",
          email: `${adminId}@test.local`,
          passwordHash: "test-password-hash",
          role: "ADMIN",
        },
        {
          id: staffId,
          name: "Test Staff",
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

    await t.test("returns movies and active halls for the form", async () => {
      const movie = await createMovie();
      const hall = await createHall();

      const response = await adminRequest("/options");
      assert.equal(response.status, 200);

      const data = await response.json();

      assert.ok(data.movies.some((item) => item.id === movie.id));
      assert.ok(data.halls.some((item) => item.id === hall.id));
    });

    await t.test("creates a showtime", async () => {
      const movie = await createMovie();
      const hall = await createHall();
      const startTime = new Date(Date.now() + 24 * 60 * 60 * 1000);

      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({
          movieId: movie.id,
          hallId: hall.id,
          startTime: startTime.toISOString(),
          basePrice: 100,
        }),
      });

      assert.equal(response.status, 201);

      const data = await response.json();

      assert.equal(data.showtime.movieId, movie.id);
      assert.equal(data.showtime.hallId, hall.id);
      assert.equal(
        new Date(data.showtime.endTime).getTime(),
        startTime.getTime() + 120 * 60 * 1000
      );

      showtimeIds.push(data.showtime.id);
    });

    await t.test("rejects an invalid ticket price", async () => {
      const movie = await createMovie();
      const hall = await createHall();

      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({
          movieId: movie.id,
          hallId: hall.id,
          startTime: new Date(
            Date.now() + 24 * 60 * 60 * 1000
          ).toISOString(),
          basePrice: -10,
        }),
      });

      assert.equal(response.status, 400);
    });

    await t.test("rejects scheduling in an inactive hall", async () => {
      const movie = await createMovie();
      const hall = await createHall();

      await prisma.hall.update({
        where: { id: hall.id },
        data: { isActive: false },
      });

      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({
          movieId: movie.id,
          hallId: hall.id,
          startTime: new Date(
            Date.now() + 24 * 60 * 60 * 1000
          ).toISOString(),
          basePrice: 100,
        }),
      });

      assert.equal(response.status, 400);
    });

    await t.test("rejects overlapping showtimes in the same hall", async () => {
      const movie = await createMovie();
      const anotherMovie = await createMovie();
      const hall = await createHall();

      const startTime = new Date(Date.now() + 48 * 60 * 60 * 1000);

      await createShowtime(movie.id, hall.id, startTime);

      const overlappingStart = new Date(
        startTime.getTime() + 60 * 60 * 1000
      );

      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({
          movieId: anotherMovie.id,
          hallId: hall.id,
          startTime: overlappingStart.toISOString(),
          basePrice: 100,
        }),
      });

      assert.equal(response.status, 409);
    });

    await t.test("simultaneous overlapping requests return one success and one clear conflict", async () => {
      const movie = await createMovie();
      const otherMovie = await createMovie();
      const hall = await createHall();
      const start = Date.now() + 96 * 60 * 60 * 1000;
      const results = await Promise.all([movie, otherMovie].map((item, i) => adminRequest("/", {
        method: "POST", body: JSON.stringify({ movieId: item.id, hallId: hall.id, startTime: new Date(start + i * 30 * 60 * 1000).toISOString(), basePrice: 100 }),
      })));
      const bodies = await Promise.all(results.map(response => response.json()));
      for (const body of bodies) if (body.showtime) showtimeIds.push(body.showtime.id);
      assert.deepEqual(results.map(response => response.status).sort(), [201, 409]);
      assert.match(bodies.find(body => body.message).message, /hall|conflict/i);
      assert.equal(await prisma.showtime.count({ where: { hallId: hall.id } }), 1);
    });

    await t.test("the same movie can screen simultaneously in different halls", async () => {
      const movie = await createMovie();
      const halls = [await createHall(), await createHall()];
      const startTime = new Date(Date.now() + 120 * 60 * 60 * 1000).toISOString();
      const responses = await Promise.all(halls.map(hall => adminRequest("/", {
        method: "POST", body: JSON.stringify({ movieId: movie.id, hallId: hall.id, startTime, basePrice: 100 }),
      })));
      const data = await Promise.all(responses.map(response => response.json()));
      for (const body of data) if (body.showtime) showtimeIds.push(body.showtime.id);
      assert.deepEqual(responses.map(response => response.status), [201, 201]);
    });

    await t.test("allows editing a showtime ticket price", async () => {
      const movie = await createMovie();
      const hall = await createHall();

      const startTime = new Date(Date.now() + 72 * 60 * 60 * 1000);
      const showtime = await createShowtime(
        movie.id,
        hall.id,
        startTime
      );

      const response = await adminRequest(`/${showtime.id}`, {
        method: "PATCH",
        body: JSON.stringify({ basePrice: 150 }),
      });

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(Number(data.showtime.basePrice), 150);
    });

    await t.test("lists showtimes", async () => {
      const response = await adminRequest("/");
      assert.equal(response.status, 200);

      const data = await response.json();
      assert.ok(Array.isArray(data.showtimes));
    });
    await t.test("administrator cancellation preserves history, releases seats and flags paid bookings", async () => {
      const movie = await createMovie();
      const hall = await createHall();
      const showtime = await createShowtime(movie.id, hall.id, new Date(Date.now() + 86400000));
      const customer = await prisma.user.create({ data: { name: "Test customer", email: `${randomUUID()}@test.local`, passwordHash: "unused" } });
      const seat = await prisma.seat.create({ data: { hallId: hall.id, rowLabel: "A", seatNumber: 1 } });
      const booking = await prisma.booking.create({ data: { userId: customer.id, showtimeId: showtime.id, status: "CONFIRMED", totalAmount: 100, bookingSeats: { create: { seatId: seat.id, priceAtBooking: 100 } }, allocations: { create: { showtimeId: showtime.id, seatId: seat.id, status: "CONFIRMED" } }, payments: { create: { method: "PAYMOB_CARD", amount: 100, status: "SUCCESS", paymobTransactionId: randomUUID() } } } });
      await prisma.waitlistEntry.create({ data: { userId: customer.id, showtimeId: showtime.id, seatCount: 1 } });
      try {
        const path = `/${showtime.id}/cancel`;
        const body = JSON.stringify({ reason: "Equipment unavailable", confirmed: true });
        assert.equal((await request(path, { method: "POST", body, headers: { Authorization: `Bearer ${staffToken}` } })).status, 403);
        assert.equal((await adminRequest(path, { method: "POST", body: JSON.stringify({ reason: "Equipment unavailable" }) })).status, 400);
        assert.equal((await adminRequest(path, { method: "POST", body })).status, 200);
        assert.equal((await prisma.showtime.findUnique({ where: { id: showtime.id } })).status, "CANCELLED");
        assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, "CANCELLED");
        assert.equal(await prisma.seatAllocation.count({ where: { showtimeId: showtime.id } }), 0);
        assert.equal(await prisma.payment.count({ where: { bookingId: booking.id, status: "SUCCESS" } }), 1);
        assert.equal(await prisma.waitlistEntry.count({ where: { showtimeId: showtime.id, status: "CANCELLED" } }), 1);
        const notice = await prisma.notification.findFirst({ where: { userId: customer.id, title: "Showtime cancelled" } });
        assert.match(notice.message, /A1.*Equipment unavailable.*refund/);
        assert.equal((await adminRequest(path, { method: "POST", body })).status, 409);
      } finally {
        await prisma.auditLog.deleteMany({ where: { entityId: showtime.id } });
        await prisma.notification.deleteMany({ where: { userId: customer.id } });
        await prisma.waitlistEntry.deleteMany({ where: { showtimeId: showtime.id } });
        await prisma.payment.deleteMany({ where: { bookingId: booking.id } });
        await prisma.seatAllocation.deleteMany({ where: { bookingId: booking.id } });
        await prisma.bookingSeat.deleteMany({ where: { bookingId: booking.id } });
        await prisma.booking.delete({ where: { id: booking.id } });
        await prisma.seat.delete({ where: { id: seat.id } });
        await prisma.user.delete({ where: { id: customer.id } });
      }
    });
  }
);
