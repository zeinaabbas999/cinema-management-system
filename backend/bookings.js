const { setTimeout: delay } = require("node:timers/promises");
const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const { expireBookingHolds, releaseHold } = require("./bookingHolds");
const { expireWaitlistEntries, matchWaitlistForShowtime } = require("./waitlistMatching");

const bookings = Router();
const HOLD_MS = 10 * 60 * 1000;
const MAX_BOOKING_ATTEMPTS = 8;

class BookingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isWriteConflict(error) {
  return error.code === "P2034" ||
    (error.name === "DriverAdapterError" && error.cause?.kind === "TransactionWriteConflict");
}

async function createBookingWithRetry(operation) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: "Serializable" });
    } catch (error) {
      if (!isWriteConflict(error) || attempt === MAX_BOOKING_ATTEMPTS) throw error;

      // Stagger retries so competing reservations do not all retry together.
      const backoff = Math.min(20 * 2 ** (attempt - 1), 160);
      await delay(backoff + Math.floor(Math.random() * backoff));
    }
  }
}

// Release only expired customer booking holds, never waitlist offers.
// Keep booking-seat history for later reporting and cancellation.
async function releaseExpiredHolds(tx, showtimeId, now) {
  // Clean up orphaned holds created by the former waitlist acceptance flow.
  await tx.seatAllocation.deleteMany({
    where: { showtimeId, bookingId: null, waitlistOfferId: { not: null }, status: "HELD", expiresAt: { lte: now } },
  });
  await expireBookingHolds(tx, { showtimeId }, now);
  if ((await expireWaitlistEntries(tx, now, showtimeId)).size) await matchWaitlistForShowtime(tx, showtimeId);
}

function bookableShowtime(id, now) {
  return {
    id,
    status: "SCHEDULED",
    startTime: { gt: now },
    hall: { isActive: true },
    movie: { status: "NOW_SHOWING" },
  };
}

const paymentBlockMessage = "Seats cannot be edited while a payment is in progress or has succeeded.";
const paymentBlocksEdit = ({ payments }) => payments.some(({ status }) => ["PENDING", "SUCCESS"].includes(status));
const editDetails = {
  bookingSeats: { select: { seatId: true, priceAtBooking: true } },
  payments: { select: { status: true } },
  snackOrder: { select: { totalAmount: true } },
};

bookings.get("/showtimes/:showtimeId/seats", (req, res, next) => {
  if (req.headers.authorization || req.query.bookingId) return requireAuth(req, res, next);
  next();
}, async (req, res) => {
  const { showtimeId } = req.params;

  try {
    const showtime = await prisma.showtime.findFirst({
      where: {
        id: showtimeId,
        status: "SCHEDULED",
        startTime: { gt: new Date() },
        hall: { isActive: true },
        movie: { status: "NOW_SHOWING" },
      },
      include: {
        movie: true,
        hall: true,
      },
    });

    if (!showtime) {
      return res.status(404).json({
        message: "Showtime not found or unavailable.",
      });
    }

    // Lazily expire booking holds before returning the current seat map.
    await prisma.$transaction((tx) => releaseExpiredHolds(tx, showtimeId, new Date()));
    const requestedId = req.query.bookingId;
    if (requestedId !== undefined && (typeof requestedId !== "string" || !requestedId.trim())) {
      return res.status(400).json({ message: "Invalid booking reference." });
    }
    const hold = req.user && await prisma.booking.findFirst({
      where: {
        userId: req.user.id, showtimeId, status: "PENDING", holdExpiresAt: { gt: new Date() },
        ...(typeof requestedId === "string" ? { id: requestedId } : {}),
      },
      include: editDetails,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (requestedId && !hold) return res.status(404).json({ message: "This seat hold is no longer available." });
    const heldPrices = new Map(hold?.bookingSeats.map(({ seatId, priceAtBooking }) => [seatId, priceAtBooking]));
    const seats = await prisma.seat.findMany({
      where: {
        hallId: showtime.hallId,
        isActive: true,
      },
      orderBy: [
        { rowLabel: "asc" },
        { seatNumber: "asc" },
      ],
      include: {
        allocations: {
          where: { showtimeId },
          select: { bookingId: true, status: true },
        },
      },
    });

    const seatList = seats.map((seat) => {
      const held = Boolean(hold && seat.allocations.some(
        allocation => allocation.bookingId === hold.id && allocation.status === "HELD"
      ));
      return {
        id: seat.id,
        rowLabel: seat.rowLabel,
        seatNumber: seat.seatNumber,
        type: seat.type,
        available: held || seat.allocations.length === 0,
        held,
        price: heldPrices.get(seat.id) ?? showtime.basePrice,
      };
    });

    return res.json({
      showtime: {
        id: showtime.id,
        movieTitle: showtime.movie.title,
        hallName: showtime.hall.name,
        startTime: showtime.startTime,
        basePrice: showtime.basePrice,
      },
      seats: seatList,
      hold: hold ? {
        id: hold.id,
        expiresAt: hold.holdExpiresAt,
        snackTotal: hold.snackOrder?.totalAmount ?? 0,
        editBlockedReason: paymentBlocksEdit(hold) ? paymentBlockMessage : null,
      } : null,
    });
  } catch (error) {
    console.error("Seat availability lookup failed:", error.code ?? error.name);

    return res.status(500).json({
      message: "Could not load seats.",
    });
  }
});

bookings.post("/switch-showtime", requireAuth, async (req, res) => {
  if (!["CUSTOMER", "STAFF"].includes(req.user.role)) return res.status(403).json({ message: "Customer or staff account required." });
  const { showtimeId, confirmed } = req.body ?? {};
  if (typeof showtimeId !== "string" || !showtimeId || typeof confirmed !== "boolean") return res.status(400).json({ message: "Invalid showtime selection." });
  try {
    const result = await createBookingWithRetry(async tx => {
      const now = new Date();
      if (!await tx.showtime.findFirst({ where: bookableShowtime(showtimeId, now), select: { id: true } })) throw new BookingError(404, "Showtime is unavailable.");
      await expireBookingHolds(tx, { userId: req.user.id }, now);
      const holds = await tx.booking.findMany({ where: { userId: req.user.id, showtimeId: { not: showtimeId }, status: "PENDING" }, include: { payments: true } });
      if (holds.some(paymentBlocksEdit)) throw new BookingError(409, "A payment needs verification before you can change screenings. Check My Bookings.");
      if (holds.length && !confirmed) return { requiresConfirmation: true };
      for (const hold of holds) await releaseHold(tx, hold, now, false);
      return { requiresConfirmation: false };
    });
    return res.json(result);
  } catch (error) {
    if (error instanceof BookingError) return res.status(error.status).json({ message: error.message });
    if (isWriteConflict(error)) return res.status(409).json({ message: "Reservation changed. Try again." });
    return res.status(500).json({ message: "Could not change screenings." });
  }
});

bookings.post("/", requireAuth, async (req, res) => {
  if (!["CUSTOMER", "STAFF"].includes(req.user.role)) {
    return res.status(403).json({ message: "Only customers and staff can create bookings." });
  }

  const { showtimeId, seatIds } = req.body ?? {};
  if (
    typeof showtimeId !== "string" || !showtimeId.trim() ||
    !Array.isArray(seatIds) || seatIds.length === 0 ||
    seatIds.some((id) => typeof id !== "string" || !id.trim()) ||
    new Set(seatIds).size !== seatIds.length
  ) {
    return res.status(400).json({ message: "Choose a showtime and distinct seats." });
  }

  try {
    const booking = await createBookingWithRetry(async (tx) => {
      const now = new Date();
      const showtime = await tx.showtime.findFirst({
        where: bookableShowtime(showtimeId, now),
        select: { id: true, hallId: true, basePrice: true, startTime: true },
      });
      if (!showtime) throw new BookingError(404, "Showtime not found or unavailable.");

      const seats = await tx.seat.findMany({
        where: { id: { in: seatIds }, hallId: showtime.hallId, isActive: true },
        select: { id: true },
      });
      if (seats.length !== seatIds.length) {
        throw new BookingError(400, "One or more seats are invalid for this showtime.");
      }

      await releaseExpiredHolds(tx, showtimeId, now);
      const conflict = await tx.seatAllocation.findFirst({
        where: { showtimeId, seatId: { in: seatIds } },
        select: { id: true },
      });
      if (conflict) throw new BookingError(409, "One or more seats are unavailable.");

      const holdExpiresAt = new Date(Math.min(now.getTime() + HOLD_MS, showtime.startTime.getTime()));
      const created = await tx.booking.create({
        data: {
          userId: req.user.id,
          showtimeId,
          status: "PENDING",
          totalAmount: showtime.basePrice.mul(seats.length),
          holdExpiresAt,
          bookingSeats: {
            create: seats.map(({ id }) => ({ seatId: id, priceAtBooking: showtime.basePrice })),
          },
          allocations: {
            create: seats.map(({ id }) => ({
              showtimeId,
              seatId: id,
              status: "HELD",
              expiresAt: holdExpiresAt,
            })),
          },
        },
        select: { id: true, showtimeId: true, status: true, totalAmount: true, holdExpiresAt: true },
      });
      if (req.user.role === "STAFF") await tx.auditLog.create({ data: { actorId: req.user.id, action: "STAFF_WALK_IN_RESERVED", entityType: "Booking", entityId: created.id, details: { showtimeId } } });
      return created;
    });

    return res.status(201).json({ booking });
  } catch (error) {
    if (error instanceof BookingError) {
      return res.status(error.status).json({ message: error.message });
    }
    if (error.code === "P2002" || isWriteConflict(error)) {
      return res.status(409).json({ message: "Seat availability changed. Please try again." });
    }
    console.error("Booking creation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not create booking." });
  }
});

bookings.patch("/:bookingId/seats", requireAuth, async (req, res) => {
  const { seatIds } = req.body ?? {};
  if (!Array.isArray(seatIds) || !seatIds.length ||
      seatIds.some(id => typeof id !== "string" || !id.trim()) ||
      new Set(seatIds).size !== seatIds.length) {
    return res.status(400).json({ message: "Choose distinct seats." });
  }

  try {
    const booking = await prisma.$transaction(async tx => {
      const now = new Date();
      const hold = await tx.booking.findFirst({
        where: { id: req.params.bookingId, userId: req.user.id },
        include: editDetails,
      });
      if (!hold) throw new BookingError(404, "Booking not found.");
      if (hold.status !== "PENDING" || !hold.holdExpiresAt || hold.holdExpiresAt <= now) {
        throw new BookingError(409, "Only active, unpaid holds can be edited.");
      }
      if (paymentBlocksEdit(hold)) throw new BookingError(409, paymentBlockMessage);

      const showtime = await tx.showtime.findFirst({ where: bookableShowtime(hold.showtimeId, now) });
      if (!showtime) throw new BookingError(409, "Showtime is unavailable.");
      const seats = await tx.seat.count({
        where: { id: { in: seatIds }, hallId: showtime.hallId, isActive: true },
      });
      if (seats !== seatIds.length) throw new BookingError(400, "One or more seats are invalid for this showtime.");

      await releaseExpiredHolds(tx, showtime.id, now);
      const original = new Map(hold.bookingSeats.map(seat => [seat.seatId, seat.priceAtBooking]));
      const held = await tx.seatAllocation.count({
        where: { bookingId: hold.id, showtimeId: showtime.id, status: "HELD",
          seatId: { in: [...original.keys()] }, expiresAt: { gt: now } },
      });
      if (!held || held !== original.size) throw new BookingError(409, "Your seat hold is no longer available.");

      const added = seatIds.filter(id => !original.has(id));
      const removed = [...original.keys()].filter(id => !seatIds.includes(id));
      if (added.length) {
        // The unique showtime/seat constraint arbitrates concurrent reservations.
        await tx.seatAllocation.createMany({ data: added.map(seatId => ({
          bookingId: hold.id, showtimeId: showtime.id, seatId, status: "HELD", expiresAt: hold.holdExpiresAt,
        })) });
        await tx.bookingSeat.createMany({ data: added.map(seatId => ({
          bookingId: hold.id, seatId, priceAtBooking: showtime.basePrice,
        })) });
      }
      await tx.seatAllocation.deleteMany({ where: { bookingId: hold.id, seatId: { in: removed } } });
      await tx.bookingSeat.deleteMany({ where: { bookingId: hold.id, seatId: { in: removed } } });

      const subtotal = seatIds.reduce(
        (sum, id) => sum.plus(original.get(id) ?? showtime.basePrice), showtime.basePrice.mul(0)
      );
      const changed = await tx.booking.updateMany({
        where: { id: hold.id, status: "PENDING", holdExpiresAt: { gt: new Date() } },
        data: { totalAmount: subtotal.plus(hold.snackOrder?.totalAmount ?? 0) },
      });
      if (!changed.count) throw new BookingError(409, "Your seat hold is no longer available.");
      if (removed.length && await tx.waitlistEntry.count({ where: { showtimeId: showtime.id, status: "WAITING" } })) {
        await matchWaitlistForShowtime(tx, showtime.id);
      }
      return tx.booking.findUnique({
        where: { id: hold.id },
        select: { id: true, showtimeId: true, status: true, totalAmount: true, holdExpiresAt: true },
      });
    }, { isolationLevel: "Serializable" });
    return res.json({ booking });
  } catch (error) {
    if (error instanceof BookingError) return res.status(error.status).json({ message: error.message });
    if (["P2002", "P2034"].includes(error.code)) {
      return res.status(409).json({ message: "Seat availability or booking status changed. Reload the seat map to try again." });
    }
    console.error("Seat edit failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not save seat changes." });
  }
});

bookings.post("/:bookingId/release", requireAuth, async (req, res) => {
  if (!["CUSTOMER", "STAFF"].includes(req.user.role)) return res.status(403).json({ message: "Customer or staff account required." });
  try {
    await createBookingWithRetry(async tx => {
      const booking = await tx.booking.findFirst({ where: { id: req.params.bookingId, userId: req.user.id }, include: { payments: true } });
      if (!booking) throw new BookingError(404, "Booking not found.");
      if (booking.status === "EXPIRED") return;
      if (booking.status !== "PENDING") throw new BookingError(409, "Only pending reservations can be released.");
      const now = new Date();
      if (booking.holdExpiresAt && booking.holdExpiresAt > now && paymentBlocksEdit(booking)) {
        throw new BookingError(409, "A payment is being verified. Check its status before releasing your seats.");
      }
      if (!await releaseHold(tx, booking, now, false)) throw new BookingError(409, "Booking changed. Please reload.");
    });
    return res.json({ message: "Reservation released." });
  } catch (error) {
    if (error instanceof BookingError) return res.status(error.status).json({ message: error.message });
    if (isWriteConflict(error)) return res.status(409).json({ message: "Booking changed. Please reload." });
    console.error("Reservation release failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not release your reservation." });
  }
});

module.exports = bookings;
