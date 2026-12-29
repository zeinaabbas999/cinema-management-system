
require("dotenv").config();

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test(
  "Admin Hall Management API",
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

    const hallIds = [];
    const seatIds = [];
    const movieIds = [];
    const showtimeIds = [];
    const bookingIds = [];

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
      return fetch(`${baseUrl}/api/admin/halls${path}`, {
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

    async function createHall() {
      const hall = await prisma.hall.create({
        data: { name: `Test Hall ${randomUUID()}` },
      });

      hallIds.push(hall.id);
      return hall;
    }

    async function createSeat(hallId) {
      const seat = await prisma.seat.create({
        data: {
          hallId,
          rowLabel: "A",
          seatNumber: 1,
        },
      });

      seatIds.push(seat.id);
      return seat;
    }

    async function createShowtime(hallId) {
      const movie = await prisma.movie.create({
        data: {
          title: `Test Movie ${randomUUID()}`,
          durationMin: 120,
        },
      });

      movieIds.push(movie.id);

      const startTime = new Date(Date.now() + 24 * 60 * 60 * 1000);

      const showtime = await prisma.showtime.create({
        data: {
          movieId: movie.id,
          hallId,
          startTime,
          endTime: new Date(startTime.getTime() + 2 * 60 * 60 * 1000),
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

      await prisma.notification.deleteMany({ where: { userId: { in: [adminId, staffId] } } });
      await prisma.auditLog.deleteMany({ where: { actorId: adminId } });

      if (seatIds.length > 0) {
        await prisma.seatAllocation.deleteMany({
          where: { seatId: { in: seatIds } },
        });

        await prisma.bookingSeat.deleteMany({
          where: { seatId: { in: seatIds } },
        });
      }

      if (bookingIds.length > 0) {
        await prisma.booking.deleteMany({
          where: { id: { in: bookingIds } },
        });
      }

      if (showtimeIds.length > 0) {
        await prisma.showtime.deleteMany({
          where: { id: { in: showtimeIds } },
        });
      }

      if (movieIds.length > 0) {
        await prisma.movie.deleteMany({
          where: { id: { in: movieIds } },
        });
      }

      if (hallIds.length > 0) {
        await prisma.seat.deleteMany({
          where: { hallId: { in: hallIds } },
        });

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

    await t.test("creates a hall", async () => {
      const name = `Test Hall Create ${randomUUID()}`;

      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({ name }),
      });

      assert.equal(response.status, 201);

      const data = await response.json();
      assert.equal(data.hall.name, name);
      hallIds.push(data.hall.id);
    });

    await t.test("rejects an empty hall name", async () => {
      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({ name: " " }),
      });

      assert.equal(response.status, 400);
    });
    await t.test("duplicates a hall layout without copying its showtimes", async () => {
      const source = await createHall();
      const seat = await createSeat(source.id);
      await prisma.seat.update({ where: { id: seat.id }, data: { type: "PREMIUM", isActive: false } });
      await createShowtime(source.id);
      const name = `${source.name} Copy`;
      const response = await adminRequest(`/${source.id}/duplicate`, { method: "POST", body: JSON.stringify({ name }) });
      assert.equal(response.status, 201);
      const { hall } = await response.json();
      hallIds.push(hall.id);
      const copied = await prisma.seat.findMany({ where: { hallId: hall.id } });
      seatIds.push(...copied.map(item => item.id));
      assert.equal(copied.length, 1);
      assert.notEqual(copied[0].id, seat.id);
      assert.equal(copied[0].type, "PREMIUM");
      assert.equal(copied[0].isActive, false);
      assert.equal(await prisma.showtime.count({ where: { hallId: hall.id } }), 0);
      assert.equal((await adminRequest(`/${source.id}/duplicate`, { method: "POST", body: JSON.stringify({ name }) })).status, 409);
    });

    await t.test("lists halls with their seats", async () => {
      const hall = await createHall();

      const response = await adminRequest("/");
      assert.equal(response.status, 200);

      const data = await response.json();
      const listedHall = data.halls.find((item) => item.id === hall.id);

      assert.ok(listedHall);
      assert.ok(Array.isArray(listedHall.seats));
    });

    await t.test("renames a hall", async () => {
      const hall = await createHall();

      const response = await adminRequest(`/${hall.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: "Test Hall Renamed" }),
      });

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(data.hall.name, "Test Hall Renamed");
    });

    await t.test("changes hall status", async () => {
      const hall = await createHall();

      const response = await adminRequest(`/${hall.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: false }),
      });

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(data.hall.isActive, false);
    });

    await t.test("adds a seat", async () => {
      const hall = await createHall();

      const response = await adminRequest(`/${hall.id}/seats`, {
        method: "POST",
        body: JSON.stringify({
          rowLabel: "a",
          seatNumber: 1,
          type: "PREMIUM",
        }),
      });

      assert.equal(response.status, 201);

      const data = await response.json();
      assert.equal(data.seat.rowLabel, "A");
      assert.equal(data.seat.seatNumber, 1);
      assert.equal(data.seat.type, "PREMIUM");
    });

    await t.test("rejects a duplicate seat position", async () => {
      const hall = await createHall();

      await prisma.seat.create({
        data: {
          hallId: hall.id,
          rowLabel: "A",
          seatNumber: 1,
        },
      });

      const response = await adminRequest(`/${hall.id}/seats`, {
        method: "POST",
        body: JSON.stringify({
          rowLabel: "A",
          seatNumber: 1,
        }),
      });

      assert.equal(response.status, 409);
    });

    await t.test("rejects invalid seat details", async () => {
      const hall = await createHall();

      const response = await adminRequest(`/${hall.id}/seats`, {
        method: "POST",
        body: JSON.stringify({
          rowLabel: "",
          seatNumber: -1,
          type: "INVALID",
        }),
      });

      assert.equal(response.status, 400);
    });

    await t.test("updates a seat", async () => {
      const hall = await createHall();
      const seat = await createSeat(hall.id);

      const response = await adminRequest(
        `/${hall.id}/seats/${seat.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            rowLabel: "B",
            seatNumber: 2,
            type: "ACCESSIBLE",
          }),
        }
      );

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(data.seat.rowLabel, "B");
      assert.equal(data.seat.seatNumber, 2);
      assert.equal(data.seat.type, "ACCESSIBLE");
    });

    await t.test("changes seat status", async () => {
      const hall = await createHall();
      const seat = await createSeat(hall.id);

      const response = await adminRequest(
        `/${hall.id}/seats/${seat.id}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({ isActive: false }),
        }
      );

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(data.seat.isActive, false);
    });

    await t.test("resets all seats in a hall", async () => {
      const hall = await createHall();

      await prisma.seat.createMany({
        data: [
          {
            hallId: hall.id,
            rowLabel: "A",
            seatNumber: 1,
          },
          {
            hallId: hall.id,
            rowLabel: "A",
            seatNumber: 2,
          },
        ],
      });

      const response = await adminRequest(`/${hall.id}/seats`, {
        method: "DELETE",
      });

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(data.message, "2 seats removed successfully.");

      const remainingSeats = await prisma.seat.count({
        where: { hallId: hall.id },
      });

      assert.equal(remainingSeats, 0);
    });

    await t.test("rejects resetting seats for a nonexistent hall", async () => {
      const response = await adminRequest(
        `/${randomUUID()}/seats`,
        {
          method: "DELETE",
        }
      );

      assert.equal(response.status, 404);
    });

    await t.test("resetting unused seating requires cancelling affected screenings explicitly", async () => {
      const hall = await createHall();
      await createSeat(hall.id);
      const showtime = await createShowtime(hall.id);
      const waitlist = await prisma.waitlistEntry.create({ data: { userId: adminId, showtimeId: showtime.id, seatCount: 1 } });
      try {
        const { screenings, linkedSeats, totalSeats } = await (await adminRequest(`/${hall.id}/seats/reset-impact`)).json();
        assert.equal(linkedSeats, 0);
        assert.equal(totalSeats, 1);
        assert.equal(screenings.length, 1);
        assert.equal(screenings[0]._count.waitlist, 1);
        const path = `/${hall.id}/seats`;
        assert.equal((await adminRequest(path, { method: "DELETE" })).status, 409);
        const cancellation = { confirmed: true, reason: "Layout replacement", screenings: screenings.map(s => ({ id: s.id, updatedAt: s.updatedAt, bookings: s._count.bookings, waitlist: s._count.waitlist })) };
        assert.equal((await adminRequest(path, { method: "DELETE", body: JSON.stringify({ cancellation, expectedSeatCount: 2 }) })).status, 409);
        assert.equal((await adminRequest(path, { method: "DELETE", body: JSON.stringify({ cancellation, expectedSeatCount: 1 }) })).status, 200);
        assert.equal(await prisma.seat.count({ where: { hallId: hall.id } }), 0);
        assert.equal((await prisma.showtime.findUnique({ where: { id: showtime.id } })).status, "CANCELLED");
        assert.equal((await prisma.waitlistEntry.findUnique({ where: { id: waitlist.id } })).status, "CANCELLED");
        assert.equal(await prisma.notification.count({ where: { userId: adminId, message: { contains: "Layout replacement" } } }), 1);
      } finally { await prisma.waitlistEntry.delete({ where: { id: waitlist.id } }); }
    });

    await t.test("requires confirmation to reset seats linked to bookings and preserves their history", async () => {
      const hall = await createHall();
      const seat = await createSeat(hall.id);
      const showtime = await createShowtime(hall.id);

      const booking = await prisma.booking.create({
        data: {
          userId: adminId,
          showtimeId: showtime.id,
          status: "CONFIRMED",
        },
      });

      bookingIds.push(booking.id);

      await prisma.bookingSeat.create({
        data: {
          bookingId: booking.id,
          seatId: seat.id,
          priceAtBooking: 100,
        },
      });
      await prisma.seatAllocation.create({ data: { bookingId: booking.id, showtimeId: showtime.id, seatId: seat.id, status: "CONFIRMED" } });
      const unused = await prisma.seat.create({ data: { hallId: hall.id, rowLabel: "A", seatNumber: 2 } });
      seatIds.push(unused.id);

      const response = await adminRequest(`/${hall.id}/seats`, {
        method: "DELETE",
      });

      assert.equal(response.status, 409);

      const remainingSeat = await prisma.seat.findUnique({
        where: { id: seat.id },
      });

      assert.ok(remainingSeat);
      const impact = await (await adminRequest(`/${hall.id}/seats/reset-impact`)).json();
      assert.equal(impact.totalSeats, 2);
      assert.equal(impact.linkedSeats, 1);
      assert.equal(impact.screenings[0]._count.bookings, 1);
      const cancellation = { confirmed: true, reason: "Emergency layout change", screenings: impact.screenings.map(s => ({ id: s.id, updatedAt: s.updatedAt, bookings: s._count.bookings, waitlist: s._count.waitlist })) };
      const accepted = await adminRequest(`/${hall.id}/seats`, { method: "DELETE", body: JSON.stringify({ cancellation, expectedSeatCount: 2, expectedLinkedSeats: 1 }) });
      assert.equal(accepted.status, 200);
      assert.equal((await prisma.seat.findUnique({ where: { id: seat.id } })).isActive, false);
      assert.equal(await prisma.seat.findUnique({ where: { id: unused.id } }), null);
      assert.equal(await prisma.bookingSeat.count({ where: { bookingId: booking.id, seatId: seat.id } }), 1);
      assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, "CANCELLED");
      assert.equal(await prisma.seatAllocation.count({ where: { bookingId: booking.id } }), 0);
      assert.equal(await prisma.notification.count({ where: { userId: adminId, message: { contains: "Emergency layout change" } } }), 1);
    });

    await t.test("protects halls, seats and movies associated with upcoming bookings", async () => {
      const hall = await createHall();
      const seat = await createSeat(hall.id);
      const showtime = await createShowtime(hall.id);
      await prisma.movie.update({ where: { id: showtime.movieId }, data: { status: "NOW_SHOWING" } });
      const booking = await prisma.booking.create({ data: { userId: adminId, showtimeId: showtime.id, status: "CONFIRMED", totalAmount: 100 } });
      bookingIds.push(booking.id);
      await prisma.bookingSeat.create({ data: { bookingId: booking.id, seatId: seat.id, priceAtBooking: 100 } });
      for (const [url, body] of [
        [`/${hall.id}/status`, { isActive: false }],
        [`/${hall.id}/seats/${seat.id}/status`, { isActive: false }],
        [`/${hall.id}/seats/${seat.id}`, { seatNumber: 2 }],
      ]) assert.equal((await adminRequest(url, { method: "PATCH", body: JSON.stringify(body) })).status, 409);
      for (const [suffix, body] of [["/archive", {}], ["", { status: "COMING_SOON" }], ["", { durationMin: 130 }]]) {
        const response = await fetch(`${baseUrl}/api/admin/movies/${showtime.movieId}${suffix}`, {
          method: "PATCH", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        assert.equal(response.status, 409);
      }
      const impact = await fetch(`${baseUrl}/api/admin/movies/${showtime.movieId}/cancellation-impact`, { headers: { Authorization: `Bearer ${adminToken}` } });
      assert.equal((await impact.json()).relatedShowtimes, 1);
      const deletion = await fetch(`${baseUrl}/api/admin/movies/${showtime.movieId}`, { method: "DELETE", headers: { Authorization: `Bearer ${adminToken}` } });
      assert.equal(deletion.status, 409);
      assert.equal((await prisma.hall.findUnique({ where: { id: hall.id } })).isActive, true);
      assert.equal((await prisma.seat.findUnique({ where: { id: seat.id } })).seatNumber, 1);
      assert.equal((await prisma.movie.findUnique({ where: { id: showtime.movieId } })).status, "NOW_SHOWING");
    });

    await t.test("hall deactivation and movie archiving cancel reviewed screenings and notify customers", async () => {
      for (const target of ["hall", "movie"]) {
        const hall = await createHall();
        const seat = await createSeat(hall.id);
        const showtime = await createShowtime(hall.id);
        await prisma.movie.update({ where: { id: showtime.movieId }, data: { status: "NOW_SHOWING" } });
        const booking = await prisma.booking.create({ data: { userId: adminId, showtimeId: showtime.id, status: "CONFIRMED", totalAmount: 100, bookingSeats: { create: { seatId: seat.id, priceAtBooking: 100 } }, allocations: { create: { showtimeId: showtime.id, seatId: seat.id, status: "CONFIRMED" } } } });
        bookingIds.push(booking.id);
        const root = target === "hall" ? `/api/admin/halls/${hall.id}` : `/api/admin/movies/${showtime.movieId}`;
        const send = (suffix, method, body) => fetch(baseUrl + root + suffix, { method, headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
        const { screenings } = await (await send("/cancellation-impact", "GET")).json();
        assert.equal(screenings.length, 1);
        assert.equal(screenings[0]._count.bookings, 1);
        const reviewed = screenings.map(s => ({ id: s.id, updatedAt: s.updatedAt, bookings: s._count.bookings, waitlist: s._count.waitlist }));
        const suffix = target === "hall" ? "/status" : "/archive";
        const body = { ...(target === "hall" ? { isActive: false } : {}), cancellation: { confirmed: true, reason: `Test ${target} closure`, screenings: reviewed } };
        assert.equal((await send(suffix, "PATCH", { ...body, cancellation: { ...body.cancellation, screenings: [] } })).status, 409);
        assert.equal((await send(suffix, "PATCH", body)).status, 200);
        assert.equal((await prisma.showtime.findUnique({ where: { id: showtime.id } })).status, "CANCELLED");
        assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, "CANCELLED");
        assert.equal(await prisma.seatAllocation.count({ where: { showtimeId: showtime.id } }), 0);
        assert.equal(await prisma.notification.count({ where: { userId: adminId, message: { contains: `Test ${target} closure` } } }), 1);
        if (target === "hall") assert.equal((await prisma.hall.findUnique({ where: { id: hall.id } })).isActive, false);
        else assert.equal((await prisma.movie.findUnique({ where: { id: showtime.movieId } })).status, "ARCHIVED");
      }
    });

    await t.test("rejects resetting seats linked to allocations", async () => {
      const hall = await createHall();
      const seat = await createSeat(hall.id);
      const showtime = await createShowtime(hall.id);

      const booking = await prisma.booking.create({
        data: {
          userId: adminId,
          showtimeId: showtime.id,
        },
      });

      bookingIds.push(booking.id);

      await prisma.seatAllocation.create({
        data: {
          showtimeId: showtime.id,
          seatId: seat.id,
          bookingId: booking.id,
          status: "HELD",
        },
      });

      const response = await adminRequest(`/${hall.id}/seats`, {
        method: "DELETE",
      });

      assert.equal(response.status, 409);

      const remainingSeat = await prisma.seat.findUnique({
        where: { id: seat.id },
      });

      assert.ok(remainingSeat);
    });

    await t.test("rejects a seat belonging to another hall", async () => {
      const hall = await createHall();
      const anotherHall = await createHall();

      const seat = await createSeat(anotherHall.id);

      const response = await adminRequest(
        `/${hall.id}/seats/${seat.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ seatNumber: 2 }),
        }
      );

      assert.equal(response.status, 404);
    });
  }
);
