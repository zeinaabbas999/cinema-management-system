const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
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
  "waitlist API supports joining with seat preferences, viewing FIFO queue status, and leaving/cascading offers",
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
    const { matchWaitlistForShowtime } = require("../../waitlistMatching");

    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const suffix = randomUUID().slice(0, 8);
    const createdUserIds = [];
    let movie;
    let hall;
    let seats = [];
    let showtime;
    let fullBooking;

    t.after(async () => {
      try {
        await new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
          server.closeAllConnections();
        });
      } finally {
        try {
          if (showtime?.id) {
            const entries = await prisma.waitlistEntry.findMany({
              where: { showtimeId: showtime.id },
              select: { id: true },
            });
            const entryIds = entries.map((e) => e.id);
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
          }

          if (fullBooking?.id) {
            await prisma.seatAllocation.deleteMany({
              where: { bookingId: fullBooking.id },
            });
            await prisma.bookingSeat.deleteMany({
              where: { bookingId: fullBooking.id },
            });
            await prisma.booking.deleteMany({
              where: { id: fullBooking.id },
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
      }
    });

    const makeUser = async (label, role = "CUSTOMER") => {
      const user = await prisma.user.create({
        data: {
          name: `WL ${label} ${suffix}`,
          email: `wl-${label}-${suffix}-${randomUUID().slice(0, 6)}@example.com`,
          passwordHash: "test-hash-not-used",
          role,
        },
      });
      createdUserIds.push(user.id);
      return user;
    };

    const customer1 = await makeUser("c1");
    const customer2 = await makeUser("c2");
    const occupant = await makeUser("occ");
    const staffUser = await makeUser("staff", "STAFF");

    movie = await prisma.movie.create({
      data: {
        title: `WL Movie ${suffix}`,
        durationMin: 120,
        status: "NOW_SHOWING",
      },
    });

    hall = await prisma.hall.create({
      data: { name: `WL Hall ${suffix}`, isActive: true },
    });

    seats = await Promise.all([
      prisma.seat.create({
        data: { hallId: hall.id, rowLabel: "A", seatNumber: 1, type: "STANDARD" },
      }),
      prisma.seat.create({
        data: { hallId: hall.id, rowLabel: "A", seatNumber: 2, type: "PREMIUM" },
      }),
    ]);

    const startTime = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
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

    const token1 = signToken(secret, customer1.id);
    const token2 = signToken(secret, customer2.id);
    const staffToken = signToken(secret, staffUser.id);

    // 1. Rejects joining when seats are still open
    const notFullRes = await fetch(`${baseUrl}/api/waitlist`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token1}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ showtimeId: showtime.id, seatCount: 1 }),
    });
    assert.equal(notFullRes.status, 409);

    // Fill all seats so showtime is full
    fullBooking = await prisma.booking.create({
      data: {
        userId: occupant.id,
        showtimeId: showtime.id,
        status: "CONFIRMED",
        totalAmount: "30.00",
      },
    });

    for (const s of seats) {
      await prisma.bookingSeat.create({
        data: {
          bookingId: fullBooking.id,
          seatId: s.id,
          priceAtBooking: "15.00",
        },
      });
      await prisma.seatAllocation.create({
        data: {
          showtimeId: showtime.id,
          seatId: s.id,
          bookingId: fullBooking.id,
          status: "CONFIRMED",
        },
      });
    }

    // 2. Rejects non-customer role and invalid preference inputs
    const staffJoinRes = await fetch(`${baseUrl}/api/waitlist`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${staffToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ showtimeId: showtime.id, seatCount: 1 }),
    });
    assert.equal(staffJoinRes.status, 403);

    const badPrefRes = await fetch(`${baseUrl}/api/waitlist`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token1}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        showtimeId: showtime.id,
        seatCount: 1,
        preferredSeatType: "VIP_LOUNGE",
      }),
    });
    assert.equal(badPrefRes.status, 400);

    // 3. Customer 1 joins with PREMIUM seat preference -> queuePosition #1
    const join1Res = await fetch(`${baseUrl}/api/waitlist`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token1}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        showtimeId: showtime.id,
        seatCount: 1,
        preferredSeatType: "PREMIUM",
      }),
    });
    assert.equal(join1Res.status, 201);
    const join1Data = await join1Res.json();
    assert.equal(join1Data.entry.queuePosition, 1);
    assert.equal(join1Data.entry.preferredSeatType, "PREMIUM");

    // Duplicate join for same showtime is rejected
    const dupRes = await fetch(`${baseUrl}/api/waitlist`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token1}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ showtimeId: showtime.id, seatCount: 1 }),
    });
    assert.equal(dupRes.status, 409);

    // 4. Customer 2 joins with no seat type preference -> queuePosition #2
    const join2Res = await fetch(`${baseUrl}/api/waitlist`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token2}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        showtimeId: showtime.id,
        seatCount: 1,
        preferredSeatType: null,
      }),
    });
    assert.equal(join2Res.status, 201);
    const join2Data = await join2Res.json();
    assert.equal(join2Data.entry.queuePosition, 2);

    // 5. GET /api/waitlist/me reports accurate queue positions
    const me2Res = await fetch(`${baseUrl}/api/waitlist/me`, {
      headers: { Authorization: `Bearer ${token2}` },
    });
    assert.equal(me2Res.status, 200);
    const me2Data = await me2Res.json();
    assert.equal(me2Data.entries.length, 1);
    assert.equal(me2Data.entries[0].queuePosition, 2);
    assert.equal(me2Data.entries[0].totalWaiting, 2);

    // 6. Release 1 seat and run matching -> Customer 1 gets OFFERED, then leaves -> cascades to Customer 2
    await prisma.seatAllocation.deleteMany({
      where: { showtimeId: showtime.id, seatId: seats[1].id },
    });
    await matchWaitlistForShowtime(prisma, showtime.id);

    // Customer 2 cannot delete Customer 1's entry
    const forbiddenDel = await fetch(
      `${baseUrl}/api/waitlist/${join1Data.entry.id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token2}` },
      }
    );
    assert.equal(forbiddenDel.status, 403);

    // Customer 1 leaves while OFFERED -> releases seat and automatically offers to Customer 2
    const leave1Res = await fetch(
      `${baseUrl}/api/waitlist/${join1Data.entry.id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token1}` },
      }
    );
    assert.equal(leave1Res.status, 200);
    const leave1Data = await leave1Res.json();
    assert.equal(leave1Data.entry.status, "CANCELLED");

    const me2AfterCascade = await fetch(`${baseUrl}/api/waitlist/me`, {
      headers: { Authorization: `Bearer ${token2}` },
    });
    const me2AfterData = await me2AfterCascade.json();
    assert.equal(me2AfterData.entries[0].status, "OFFERED");
    assert.equal(me2AfterData.entries[0].activeOffer.seats.length, 1);

    // A buyer viewing seats releases an expired offer even if the recipient never visits the waitlist.
    const offerId = me2AfterData.entries[0].activeOffer.id;
    await prisma.waitlistOffer.update({ where: { id: offerId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const seatMap = await fetch(`${baseUrl}/api/bookings/showtimes/${showtime.id}/seats`);
    assert.equal(seatMap.status, 200);
    assert.equal(await prisma.seatAllocation.count({ where: { waitlistOfferId: offerId } }), 0);
    assert.equal((await prisma.waitlistEntry.findUnique({ where: { id: join2Data.entry.id } })).status, "EXPIRED");

    // An unmatched request remains in history with no offer notification after its screening ends.
    const missed = await prisma.waitlistEntry.create({ data: { userId: customer1.id, showtimeId: showtime.id, seatCount: 2 } });
    const before = await prisma.notification.count({ where: { userId: customer1.id } });
    const past = new Date(Date.now() - 3 * 60 * 60 * 1000);
    await prisma.showtime.update({ where: { id: showtime.id }, data: { startTime: past, endTime: new Date(past.getTime() + 2 * 60 * 60 * 1000) } });
    const history = await fetch(`${baseUrl}/api/waitlist/me`, { headers: { Authorization: `Bearer ${token1}` } });
    const { entries } = await history.json();
    const ended = entries.find(entry => entry.id === missed.id);
    assert.equal(ended.status, "EXPIRED");
    assert.equal(ended.activeOffer, null);
    assert.equal(await prisma.notification.count({ where: { userId: customer1.id } }), before);
  }
);
