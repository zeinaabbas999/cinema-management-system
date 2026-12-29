
const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const { cancelShowtime } = require("./showtimeCancellation");

const adminShowtimes = Router();

function requireAdmin(req, res, next) {
  if (req.user.role !== "ADMIN") {
    return res.status(403).json({ message: "Admin access required." });
  }

  next();
}

adminShowtimes.use(requireAuth, requireAdmin);

// Get movies and active halls for the showtime form.
adminShowtimes.get("/options", async (req, res) => {
  try {
    const [movies, halls] = await Promise.all([
      prisma.movie.findMany({
        where: { status: { not: "ARCHIVED" } },
        select: {
          id: true,
          title: true,
          durationMin: true,
          status: true,
        },
        orderBy: { title: "asc" },
      }),
      prisma.hall.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
        },
        orderBy: { name: "asc" },
      }),
    ]);

    return res.json({ movies, halls });
  } catch (error) {
    console.error("Showtime options lookup failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load showtime options." });
  }
});

// Get all showtimes.
adminShowtimes.get("/", async (req, res) => {
  try {
    const showtimes = await prisma.showtime.findMany({
      include: {
        movie: {
          select: { id: true, title: true, durationMin: true },
        },
        hall: {
          select: { id: true, name: true },
        },
        _count: { select: { bookings: { where: { OR: [{ status: { in: ["PENDING", "CONFIRMED"] } }, { status: "EXPIRED", payments: { some: { method: "PAYMOB_CARD", status: { in: ["PENDING", "SUCCESS"] } } } }] } }, waitlist: { where: { status: { in: ["WAITING", "OFFERED"] } } } } },
      },
      orderBy: { startTime: "asc" },
    });

    return res.json({ showtimes });
  } catch (error) {
    console.error("Showtime lookup failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load showtimes." });
  }
});

// Validate and prepare showtime data.
async function prepareShowtimeData(db, body, excludeId = null) {
  const { movieId, hallId, startTime, basePrice } = body;

  if (
    typeof movieId !== "string" ||
    !movieId.trim() ||
    typeof hallId !== "string" ||
    !hallId.trim() ||
    typeof startTime !== "string" ||
    !startTime.trim() ||
    basePrice === undefined ||
    basePrice === null ||
    String(basePrice).trim() === ""
  ) {
    return { error: "Movie, hall, start time, and ticket price are required." };
  }

  const parsedStart = new Date(startTime);
  const price = Number(basePrice);

  if (
    Number.isNaN(parsedStart.getTime()) ||
    parsedStart <= new Date()
  ) {
    return { error: "Choose a valid future start time." };
  }

  if (!Number.isFinite(price) || price <= 0 || price > 99999999) {
    return { error: "Enter a valid positive ticket price." };
  }

  const [movie, hall] = await Promise.all([
    db.movie.findUnique({ where: { id: movieId } }),
    db.hall.findUnique({ where: { id: hallId } }),
  ]);

  if (!movie || movie.status === "ARCHIVED") {
    return { error: "Movie not found or archived.", status: 404 };
  }

  if (!hall) {
    return { error: "Hall not found.", status: 404 };
  }

  if (!hall.isActive) {
    return { error: "Cannot schedule a showtime in an inactive hall." };
  }

  const endTime = new Date(
    parsedStart.getTime() + movie.durationMin * 60 * 1000,
  );

  const conflict = await db.showtime.findFirst({
    where: {
      hallId,
      status: "SCHEDULED",
      startTime: { lt: endTime },
      endTime: { gt: parsedStart },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });

  if (conflict) {
    return {
      error: "This hall already has a showtime during that period.",
      status: 409,
    };
  }

  return {
    data: {
      movieId,
      hallId,
      startTime: parsedStart,
      endTime,
      basePrice: price,
    },
  };
}

function scheduleConflict(error) {
  return ["P2002", "P2004", "P2034"].includes(error.code) ||
    error.cause?.originalCode === "23P01" || error.cause?.kind === "TransactionWriteConflict";
}

async function scheduleTransaction(operation) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: "Serializable" });
    } catch (error) {
      if (attempt >= 3 || (error.code !== "P2034" && error.cause?.kind !== "TransactionWriteConflict")) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
}

const conflictMessage = "The hall already has a conflicting showtime or the schedule changed. Please reload and try again.";

// Create a showtime.
adminShowtimes.post("/", async (req, res) => {
  try {
    const result = await scheduleTransaction(async tx => {
      const prepared = await prepareShowtimeData(tx, req.body ?? {});
      if (prepared.error) return prepared;
      const showtime = await tx.showtime.create({
        data: prepared.data,
        include: {
          movie: { select: { id: true, title: true, durationMin: true } },
          hall: { select: { id: true, name: true } },
        },
      });
      return { showtime };
    });

    if (result.error) {
      return res.status(result.status || 400).json({
        message: result.error,
      });
    }

    return res.status(201).json(result);
  } catch (error) {
    if (scheduleConflict(error)) return res.status(409).json({ message: conflictMessage });

    console.error("Showtime creation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not create showtime." });
  }
});

// Edit a showtime.
adminShowtimes.patch("/:showtimeId", async (req, res) => {
  try {
    const showtimeId = req.params.showtimeId;
    const result = await scheduleTransaction(async tx => {
      const existing = await tx.showtime.findUnique({
        where: { id: showtimeId },
        include: {
          _count: {
            select: {
              bookings: true,
              allocations: true,
              waitlist: { where: { status: { in: ["WAITING", "OFFERED"] } } },
            },
          },
        },
      });

      if (!existing) return { error: "Showtime not found.", status: 404 };
      if (existing.status !== "SCHEDULED") return { error: "Only scheduled showtimes can be edited.", status: 409 };

      const body = req.body ?? {};
      const allowedFields = ["movieId", "hallId", "startTime", "basePrice"];

      if (Object.keys(body).length === 0 || Object.keys(body).some(field => !allowedFields.includes(field))) {
        return { error: "Provide valid showtime fields to update.", status: 400 };
      }

      const updatedValues = {
        movieId: body.movieId ?? existing.movieId,
        hallId: body.hallId ?? existing.hallId,
        startTime: body.startTime ?? existing.startTime.toISOString(),
        basePrice: body.basePrice ?? Number(existing.basePrice),
      };

      const scheduleChanged = updatedValues.movieId !== existing.movieId ||
        updatedValues.hallId !== existing.hallId ||
        new Date(updatedValues.startTime).getTime() !== existing.startTime.getTime();

      if (scheduleChanged && (existing._count.bookings > 0 || existing._count.allocations > 0 || existing._count.waitlist > 0)) {
        return { error: "Cannot change the schedule because this showtime has bookings, seat allocations or active waitlist requests.", status: 409 };
      }

      const prepared = await prepareShowtimeData(tx, updatedValues, showtimeId);
      if (prepared.error) return prepared;

      const showtime = await tx.showtime.update({
        where: { id: showtimeId },
        data: prepared.data,
        include: {
          movie: { select: { id: true, title: true, durationMin: true } },
          hall: { select: { id: true, name: true } },
        },
      });
      return { showtime };
    });
    if (result.error) return res.status(result.status || 400).json({ message: result.error });
    return res.json(result);
  } catch (error) {
    if (scheduleConflict(error)) return res.status(409).json({ message: conflictMessage });

    console.error("Showtime update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update showtime." });
  }
});

adminShowtimes.post("/:showtimeId/cancel", async (req, res) => {
  const { reason, confirmed } = req.body ?? {};
  if (confirmed !== true || typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) return res.status(400).json({ message: "Confirm cancellation and provide a reason (up to 500 characters)." });
  try {
    const result = await scheduleTransaction(async tx => {
      const now = new Date();
      const showtime = await tx.showtime.findUnique({ where: { id: req.params.showtimeId }, include: { movie: true, hall: true } });
      if (!showtime) return { status: 404, error: "Showtime not found." };
      if (showtime.status !== "SCHEDULED" || showtime.endTime <= now) return { status: 409, error: "Only scheduled screenings that have not ended can be cancelled." };
      const { bookings, waitlist } = await cancelShowtime(tx, showtime, { actorId: req.user.id, reason, now });
      return { message: `Showtime cancelled. ${bookings} booking(s) and ${waitlist} waitlist request(s) were notified.` };
    });
    return res.status(result.status ?? 200).json(result.error ? { message: result.error } : result);
  } catch (error) {
    if (scheduleConflict(error)) return res.status(409).json({ message: conflictMessage });
    console.error("Showtime cancellation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not cancel showtime." });
  }
});

module.exports = adminShowtimes;
