const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

function signToken(secret, userId, role = "CUSTOMER") {
  return jwt.sign({ role }, secret, {
    algorithm: "HS256",
    subject: userId,
    expiresIn: "1h",
  });
}

test(
  "POST /api/waitlist/offers/:offerId/accept enforces auth, ownership, and converts allocations",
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
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const suffix = randomUUID().slice(0, 8);
    const createdUserIds = [];
    let movie;
    let hall;
    let seat;
    let showtime;
    let entryA;
    let offerA;
    let expiredEntry;
    let expiredOffer;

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
            await prisma.seatAllocation.deleteMany({
              where: { showtimeId: showtime.id },
            });
            await prisma.bookingSeat.deleteMany({ where: { booking: { showtimeId: showtime.id } } });
            await prisma.booking.deleteMany({ where: { showtimeId: showtime.id } });
            await prisma.showtime.deleteMany({ where: { id: showtime.id } });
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
        } catch (err) {
          console.error("Cleanup error:", err);
        }
      }
    });

    const userA = await prisma.user.create({
      data: {
        email: `waitlist-a-${suffix}@example.com`,
        name: "Waitlist User A",
        passwordHash: "test-hash",
        role: "CUSTOMER",
      },
    });
    const userB = await prisma.user.create({
      data: {
        email: `waitlist-b-${suffix}@example.com`,
        name: "Waitlist User B",
        passwordHash: "test-hash",
        role: "CUSTOMER",
      },
    });
    createdUserIds.push(userA.id, userB.id);

    movie = await prisma.movie.create({
      data: {
        title: `Offer Test Movie ${suffix}`,
        durationMin: 110,
        status: "NOW_SHOWING",
      },
    });
    hall = await prisma.hall.create({
      data: {
        name: `Offer Hall ${suffix}`,
        isActive: true,      },
    });
    seat = await prisma.seat.create({
      data: {
        hallId: hall.id,
        rowLabel: "A",
        seatNumber: 1,
        type: "STANDARD",
        isActive: true,      },
    });
    showtime = await prisma.showtime.create({
      data: {
        movieId: movie.id,
        hallId: hall.id,
        startTime: new Date(Date.now() + 72 * 3600 * 1000),
        endTime: new Date(Date.now() + 74 * 3600 * 1000),
        basePrice: 12.0,
        status: "SCHEDULED",
      },
    });

    entryA = await prisma.waitlistEntry.create({
      data: {
        userId: userA.id,
        showtimeId: showtime.id,
        seatCount: 1,
        status: "OFFERED",
      },
    });
    offerA = await prisma.waitlistOffer.create({
      data: {
        waitlistEntryId: entryA.id,
        status: "PENDING",
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
    await prisma.seatAllocation.create({
      data: {
        showtimeId: showtime.id,
        seatId: seat.id,
        waitlistOfferId: offerA.id,
        status: "OFFERED",
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    expiredEntry = await prisma.waitlistEntry.create({
      data: {
        userId: userB.id,
        userId: userB.id,
        showtimeId: showtime.id,
        seatCount: 1,
        status: "OFFERED",
      },
    });
    expiredOffer = await prisma.waitlistOffer.create({
      data: {
        waitlistEntryId: expiredEntry.id,
        status: "PENDING",
        expiresAt: new Date(Date.now() - 60 * 1000),
      },
    });

    // Unauthenticated -> 401
    const unauthRes = await fetch(
      `${baseUrl}/api/waitlist/offers/${encodeURIComponent(offerA.id)}/accept`,
      { method: "POST" }
    );
    assert.equal(unauthRes.status, 401);

    const tokenA = signToken(secret, userA.id);
    const tokenB = signToken(secret, userB.id);

    // Wrong owner -> 403 or 404
    const wrongOwnerRes = await fetch(
      `${baseUrl}/api/waitlist/offers/${encodeURIComponent(offerA.id)}/accept`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenB}` },
      }
    );
    assert.ok(wrongOwnerRes.status === 403 || wrongOwnerRes.status === 404);

    // Expired offer -> 400 or 409 or 410
    const expiredRes = await fetch(
      `${baseUrl}/api/waitlist/offers/${encodeURIComponent(expiredOffer.id)}/accept`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenB}` },
      }
    );
    assert.ok([400, 409, 410].includes(expiredRes.status));

    // Valid accept -> 200
    const acceptRes = await fetch(
      `${baseUrl}/api/waitlist/offers/${encodeURIComponent(offerA.id)}/accept`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}` },
      }
    );
    assert.equal(acceptRes.status, 200);
    const { bookingId } = await acceptRes.json();
    assert.ok(bookingId);

    const updatedOffer = await prisma.waitlistOffer.findUnique({
      where: { id: offerA.id },
    });
    const updatedEntry = await prisma.waitlistEntry.findUnique({
      where: { id: entryA.id },
    });
    const updatedAlloc = await prisma.seatAllocation.findFirst({
      where: { bookingId },
    });
    assert.equal(updatedOffer.status, "ACCEPTED");
    assert.equal(updatedEntry.status, "FULFILLED");
    assert.equal(updatedAlloc.status, "HELD");
    assert.equal(updatedAlloc.waitlistOfferId, null);
    const checkout = await fetch(`${baseUrl}/api/bookings/${bookingId}/checkout`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(checkout.status, 200);
    const { booking } = await checkout.json();
    assert.equal(booking.status, "PENDING");
    assert.equal(booking.ticketSubtotal, "12.00");
    assert.deepEqual(booking.seats, ["A1"]);

    // Re-accepting already accepted offer -> 400 or 409
    const replayRes = await fetch(
      `${baseUrl}/api/waitlist/offers/${encodeURIComponent(offerA.id)}/accept`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}` },
      }
    );
    assert.ok([400, 409].includes(replayRes.status));
  }
);
