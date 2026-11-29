const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");

const bookings = Router();
const HOLD_MS = 10 * 60 * 1000;

class BookingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Release only expired customer booking holds, never waitlist offers.
// Keep booking-seat history for later reporting and cancellation.
async function releaseExpiredHolds(tx, showtimeId, now) {
  const expired = await tx.booking.findMany({
    where: { showtimeId, status: "PENDING", holdExpiresAt: { lte: now } },
    select: { id: true },
  });
  for (const { id } of expired) {
    const updated = await tx.booking.updateMany({
      where: { id, status: "PENDING", holdExpiresAt: { lte: now } },
      data: { status: "EXPIRED" },
    });
    if (updated.count === 1) {
      await tx.seatAllocation.deleteMany({
        where: { bookingId: id, status: "HELD" },
      });
    }
  }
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

bookings.get("/showtimes/:showtimeId/seats", async (req, res) => {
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
          select: { id: true },
        },
      },
    });

    const seatList = seats.map((seat) => ({
      id: seat.id,
      rowLabel: seat.rowLabel,
      seatNumber: seat.seatNumber,
      type: seat.type,
      available: seat.allocations.length === 0,
    }));

    return res.json({
      showtime: {
        id: showtime.id,
        movieTitle: showtime.movie.title,
        hallName: showtime.hall.name,
        startTime: showtime.startTime,
        basePrice: showtime.basePrice,
      },
      seats: seatList,
    });
  } catch (error) {
    console.error("Seat availability lookup failed:", error.code ?? error.name);

    return res.status(500).json({
      message: "Could not load seats.",
    });
  }
});

bookings.post("/", requireAuth, async (req, res) => {
  if (req.user.role !== "CUSTOMER") {
    return res.status(403).json({ message: "Only customers can create bookings." });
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
    const booking = await prisma.$transaction(async (tx) => {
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
      return created;
    }, { isolationLevel: "Serializable" });

    return res.status(201).json({ booking });
  } catch (error) {
    if (error instanceof BookingError) {
      return res.status(error.status).json({ message: error.message });
    }
    if (error.code === "P2002" || error.code === "P2034") {
      return res.status(409).json({ message: "Seat availability changed. Please try again." });
    }
    console.error("Booking creation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not create booking." });
  }
});

module.exports = bookings;
