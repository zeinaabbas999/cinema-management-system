const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const { pickSeatsForEntry } = require("../../waitlistMatching");

test("waitlist groups require consecutive seat numbers in the same row", () => {
  const seats = [
    { rowLabel: "A", seatNumber: 1, type: "STANDARD" },
    { rowLabel: "A", seatNumber: 3, type: "PREMIUM" },
    { rowLabel: "B", seatNumber: 1, type: "STANDARD" },
    { rowLabel: "B", seatNumber: 2, type: "PREMIUM" },
    { rowLabel: "B", seatNumber: 3, type: "PREMIUM" },
  ];
  assert.deepEqual(pickSeatsForEntry(seats.slice(0, 2), 2), []);
  assert.deepEqual(pickSeatsForEntry(seats, 2, "PREMIUM"), seats.slice(3));
  assert.deepEqual(pickSeatsForEntry(seats, 3), seats.slice(2));
  assert.deepEqual(pickSeatsForEntry(seats, 4), []);
});

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test(
  "matchWaitlistForShowtime matches WAITING entries in FIFO order and creates offers, allocations, and notifications",
  {
    skip: testDatabaseUrl
      ? false
      : "Set TEST_DATABASE_URL to a separate migrated database",
  },
  async (t) => {
    process.env.DATABASE_URL = testDatabaseUrl;
    const secret = randomUUID() + randomUUID();
    process.env.JWT_SECRET = secret;

    const prisma = require("../../db");
    const { matchWaitlistForShowtime } = require("../../waitlistMatching");

    const suffix = randomUUID().slice(0, 8);
    const createdUserIds = [];
    let movie;
    let hall;
    let showtime;
    let seats = [];
    let occupantBooking;
    let entry1;
    let entry2;
    let entry3;

    t.after(async () => {
      try {
        const entryIds = [entry1?.id, entry2?.id, entry3?.id].filter(Boolean);
        if (entryIds.length > 0) {
          const offers = await prisma.waitlistOffer.findMany({
            where: { waitlistEntryId: { in: entryIds } },
            select: { id: true },
          });
          const offerIds = offers.map((o) => o.id);
          if (offerIds.length > 0) {
            await prisma.seatAllocation.deleteMany({
              where: { waitlistOfferId: { in: offerIds } },
            });
            await prisma.waitlistOffer.deleteMany({
              where: { id: { in: offerIds } },
            });
          }
          await prisma.waitlistEntry.deleteMany({
            where: { id: { in: entryIds } },
          });
        }

        if (occupantBooking?.id) {
          await prisma.seatAllocation.deleteMany({
            where: { bookingId: occupantBooking.id },
          });
          await prisma.bookingSeat.deleteMany({
            where: { bookingId: occupantBooking.id },
          });
          await prisma.booking.deleteMany({
            where: { id: occupantBooking.id },
          });
        }

        if (showtime?.id) {
          await prisma.seatAllocation.deleteMany({
            where: { showtimeId: showtime.id },
          });
          await prisma.showtime.deleteMany({
            where: { id: showtime.id },
          });
        }

        if (seats.length > 0) {
          await prisma.seat.deleteMany({
            where: { id: { in: seats.map((s) => s.id) } },
          });
        }

        if (hall?.id) {
          await prisma.hall.deleteMany({ where: { id: hall.id } });
        }

        if (movie?.id) {
          await prisma.movie.deleteMany({ where: { id: movie.id } });
        }

        if (createdUserIds.length > 0) {
          await prisma.notification.deleteMany({
            where: { userId: { in: createdUserIds } },
          });
          await prisma.user.deleteMany({
            where: { id: { in: createdUserIds } },
          });
        }
      } finally {
        await prisma.$disconnect();
      }
    });

    const makeUser = async (label) => {
      const user = await prisma.user.create({
        data: {
          name: `Waitlist ${label} ${suffix}`,
          email: `waitlist-${label}-${suffix}-${randomUUID().slice(0, 6)}@example.com`,
          passwordHash: "test-hash-not-used",
          role: "CUSTOMER",
        },
      });
      createdUserIds.push(user.id);
      return user;
    };

    const user1 = await makeUser("u1");
    const user2 = await makeUser("u2");
    const user3 = await makeUser("u3");
    const occupantUser = await makeUser("occupant");

    movie = await prisma.movie.create({
      data: {
        title: `Waitlist Movie ${suffix}`,
        durationMin: 120,
        status: "NOW_SHOWING",
      },
    });

    hall = await prisma.hall.create({
      data: {
        name: `Hall ${suffix}`,
        isActive: true,
      },
    });

    seats = await Promise.all([
      prisma.seat.create({
        data: { hallId: hall.id, rowLabel: "A", seatNumber: 1, type: "STANDARD" },
      }),
      prisma.seat.create({
        data: { hallId: hall.id, rowLabel: "A", seatNumber: 2, type: "STANDARD" },
      }),
      prisma.seat.create({
        data: { hallId: hall.id, rowLabel: "A", seatNumber: 3, type: "PREMIUM" },
      }),
    ]);

    const occupiedSeat = await prisma.seat.create({
      data: { hallId: hall.id, rowLabel: "A", seatNumber: 4, type: "STANDARD" },
    });
    seats.push(occupiedSeat);

    const startTime = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const endTime = new Date(startTime.getTime() + 2 * 60 * 60 * 1000);

    showtime = await prisma.showtime.create({
      data: {
        movieId: movie.id,
        hallId: hall.id,
        startTime,
        endTime,
        basePrice: "15.00",
        status: "SCHEDULED",
      },
    });

    occupantBooking = await prisma.booking.create({
      data: {
        userId: occupantUser.id,
        showtimeId: showtime.id,
        status: "CONFIRMED",
        totalAmount: "15.00",
      },
    });

    await prisma.bookingSeat.create({
      data: {
        bookingId: occupantBooking.id,
        seatId: occupiedSeat.id,
        priceAtBooking: "15.00",
      },
    });

    await prisma.seatAllocation.create({
      data: {
        showtimeId: showtime.id,
        seatId: occupiedSeat.id,
        bookingId: occupantBooking.id,
        status: "CONFIRMED",
      },
    });

    const t0 = Date.now();
    entry1 = await prisma.waitlistEntry.create({
      data: {
        userId: user1.id,
        showtimeId: showtime.id,
        seatCount: 2,
        preferredSeatType: "STANDARD",
        status: "WAITING",
        joinedAt: new Date(t0 - 3000),
      },
    });

    entry2 = await prisma.waitlistEntry.create({
      data: {
        userId: user2.id,
        showtimeId: showtime.id,
        seatCount: 2,
        status: "WAITING",
        joinedAt: new Date(t0 - 2000),
      },
    });

    entry3 = await prisma.waitlistEntry.create({
      data: {
        userId: user3.id,
        showtimeId: showtime.id,
        seatCount: 1,
        status: "WAITING",
        joinedAt: new Date(t0 - 1000),
      },
    });

    // 3 open seats: entry1 takes 2 seats, entry2 needs 2 (skipped, only 1 left), entry3 takes 1 seat
    const result = await matchWaitlistForShowtime(prisma, showtime.id, {
      offerTtlMs: 10 * 60 * 1000,
    });

    assert.equal(result.matchedCount, 2);
    assert.equal(result.offers[0].waitlistEntryId, entry1.id);
    assert.equal(result.offers[0].seats.length, 2);
    assert.equal(result.offers[1].waitlistEntryId, entry3.id);
    assert.equal(result.offers[1].seats.length, 1);

    const [updated1, updated2, updated3] = await Promise.all([
      prisma.waitlistEntry.findUnique({ where: { id: entry1.id } }),
      prisma.waitlistEntry.findUnique({ where: { id: entry2.id } }),
      prisma.waitlistEntry.findUnique({ where: { id: entry3.id } }),
    ]);

    assert.equal(updated1.status, "OFFERED");
    assert.equal(updated2.status, "WAITING");
    assert.equal(updated3.status, "OFFERED");

    const notifications = await prisma.notification.findMany({
      where: { userId: { in: createdUserIds }, type: "WAITLIST_OFFER" },
    });
    assert.equal(notifications.length, 2);
    assert.ok(notifications.every(notification => notification.message.includes(movie.title) && notification.message.includes(hall.name)));
    assert.ok(notifications.every(notification => /^Seats \w+\d+/.test(notification.message)));
  }
);

test(
  "cancelling a confirmed booking via POST /api/bookings/:id/cancel releases seats and triggers waitlist matching",
  {
    skip: testDatabaseUrl
      ? false
      : "Set TEST_DATABASE_URL to a separate migrated database",
  },
  async (t) => {
    process.env.DATABASE_URL = testDatabaseUrl;
    const secret = randomUUID() + randomUUID();
    process.env.JWT_SECRET = secret;

    const app = require("../../server");
    const prisma = require("../../db");
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const suffix = randomUUID().slice(0, 8);
    const createdUserIds = [];
    let movie;
    let hall;
    let seat;
    let showtime;
    let booking;
    let waitlistEntry;

    t.after(async () => {
      try {
        await new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
          server.closeAllConnections();
        });
      } finally {
        try {
          if (waitlistEntry?.id) {
            const offers = await prisma.waitlistOffer.findMany({
              where: { waitlistEntryId: waitlistEntry.id },
              select: { id: true },
            });
            const offerIds = offers.map((o) => o.id);
            if (offerIds.length > 0) {
              await prisma.seatAllocation.deleteMany({
                where: { waitlistOfferId: { in: offerIds } },
              });
              await prisma.waitlistOffer.deleteMany({
                where: { id: { in: offerIds } },
              });
            }
            await prisma.waitlistEntry.deleteMany({
              where: { id: waitlistEntry.id },
            });
          }

          if (booking?.id) {
            await prisma.seatAllocation.deleteMany({
              where: { bookingId: booking.id },
            });
            await prisma.bookingSeat.deleteMany({
              where: { bookingId: booking.id },
            });
            await prisma.payment.deleteMany({
              where: { bookingId: booking.id },
            });
            await prisma.auditLog.deleteMany({
              where: { entityId: booking.id },
            });
            await prisma.booking.deleteMany({
              where: { id: booking.id },
            });
          }

          if (showtime?.id) {
            await prisma.seatAllocation.deleteMany({
              where: { showtimeId: showtime.id },
            });
            await prisma.showtime.deleteMany({
              where: { id: showtime.id },
            });
          }

          if (seat?.id) {
            await prisma.seat.deleteMany({ where: { id: seat.id } });
          }

          if (hall?.id) {
            await prisma.hall.deleteMany({ where: { id: hall.id } });
          }

          if (movie?.id) {
            await prisma.movie.deleteMany({ where: { id: movie.id } });
          }

          if (createdUserIds.length > 0) {
            await prisma.notification.deleteMany({
              where: { userId: { in: createdUserIds } },
            });
            await prisma.user.deleteMany({
              where: { id: { in: createdUserIds } },
            });
          }
        } finally {
          await prisma.$disconnect();
        }
      }
    });

    const makeUser = async (label) => {
      const user = await prisma.user.create({
        data: {
          name: `Cancel Match ${label} ${suffix}`,
          email: `cancel-match-${label}-${suffix}-${randomUUID().slice(0, 6)}@example.com`,
          passwordHash: "test-hash-not-used",
          role: "CUSTOMER",
        },
      });
      createdUserIds.push(user.id);
      return user;
    };

    const booker = await makeUser("booker");
    const waitlistedUser = await makeUser("waitlist");

    movie = await prisma.movie.create({
      data: {
        title: `Cancel Match Movie ${suffix}`,
        durationMin: 110,
        status: "NOW_SHOWING",
      },
    });

    hall = await prisma.hall.create({
      data: {
        name: `Cancel Hall ${suffix}`,
        isActive: true,
      },
    });

    seat = await prisma.seat.create({
      data: {
        hallId: hall.id,
        rowLabel: "B",
        seatNumber: 1,
        type: "STANDARD",
      },
    });

    const startTime = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
    const endTime = new Date(startTime.getTime() + 2 * 60 * 60 * 1000);

    showtime = await prisma.showtime.create({
      data: {
        movieId: movie.id,
        hallId: hall.id,
        startTime,
        endTime,
        basePrice: "12.00",
        status: "SCHEDULED",
      },
    });

    booking = await prisma.booking.create({
      data: {
        userId: booker.id,
        showtimeId: showtime.id,
        status: "CONFIRMED",
        totalAmount: "12.00",
      },
    });

    await prisma.bookingSeat.create({
      data: {
        bookingId: booking.id,
        seatId: seat.id,
        priceAtBooking: "12.00",
      },
    });

    await prisma.seatAllocation.create({
      data: {
        showtimeId: showtime.id,
        seatId: seat.id,
        bookingId: booking.id,
        status: "CONFIRMED",
      },
    });

    waitlistEntry = await prisma.waitlistEntry.create({
      data: {
        userId: waitlistedUser.id,
        showtimeId: showtime.id,
        seatCount: 1,
        status: "WAITING",
      },
    });

    const token = jwt.sign({}, secret, {
      algorithm: "HS256",
      subject: booker.id,
      expiresIn: "1h",
    });

    const res = await fetch(`${baseUrl}/api/bookings/${booking.id}/cancel`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    assert.equal(res.status, 200);

    const updatedEntry = await prisma.waitlistEntry.findUnique({
      where: { id: waitlistEntry.id },
    });
    assert.equal(updatedEntry.status, "OFFERED");

    const offeredAllocations = await prisma.seatAllocation.findMany({
      where: {
        showtimeId: showtime.id,
        seatId: seat.id,
        status: "OFFERED",
      },
    });
    assert.equal(offeredAllocations.length, 1);
  }
);
