const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const { matchWaitlistForShowtime } = require("./waitlistMatching");

const waitlist = Router();

const ALLOWED_SEAT_TYPES = new Set(["STANDARD", "PREMIUM", "ACCESSIBLE"]);
const MAX_WAITLIST_SEATS = 10;

class WaitlistError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireCustomer(req, res, next) {
  if (req.user?.role !== "CUSTOMER") {
    return res
      .status(403)
      .json({ message: "Only customers can manage waitlist entries." });
  }
  return next();
}

/**
 * Releases any expired PENDING offers for a showtime so queue status and
 * seat availability reflect reality before reads or joins.
 */
async function expireStaleOffersForShowtime(tx, showtimeId, now) {
  const staleOffers = await tx.waitlistOffer.findMany({
    where: {
      status: "PENDING",
      expiresAt: { lte: now },
      waitlistEntry: { showtimeId },
    },
    select: {
      id: true,
      waitlistEntryId: true,
      waitlistEntry: { select: { userId: true } },
    },
  });

  if (staleOffers.length === 0) {
    return 0;
  }

  for (const offer of staleOffers) {
    const updated = await tx.waitlistOffer.updateMany({
      where: { id: offer.id, status: "PENDING" },
      data: { status: "EXPIRED", respondedAt: now },
    });

    if (updated.count === 1) {
      await tx.seatAllocation.deleteMany({
        where: { waitlistOfferId: offer.id, status: "OFFERED" },
      });

      await tx.waitlistEntry.updateMany({
        where: { id: offer.waitlistEntryId, status: "OFFERED" },
        data: { status: "EXPIRED" },
      });

      await tx.notification.create({
        data: {
          userId: offer.waitlistEntry.userId,
          type: "OFFER_EXPIRED",
          title: "Waitlist Offer Expired",
          message:
            "Your waitlist seat offer expired before it was accepted.",
          isRead: false,
        },
      });
    }
  }

  return staleOffers.length;
}

/**
 * Computes 1-based FIFO queue position for WAITING entries on a showtime.
 */
async function getQueuePosition(tx, entry) {
  if (entry.status !== "WAITING") {
    return null;
  }

  const aheadCount = await tx.waitlistEntry.count({
    where: {
      showtimeId: entry.showtimeId,
      status: "WAITING",
      OR: [
        { joinedAt: { lt: entry.joinedAt } },
        { joinedAt: entry.joinedAt, id: { lt: entry.id } },
      ],
    },
  });

  return aheadCount + 1;
}

/**
 * POST /api/waitlist
 * Joins the authenticated customer to a full, upcoming showtime's waitlist
 * with seatCount and optional preferredSeatType.
 */
waitlist.post("/", requireAuth, requireCustomer, async (req, res) => {
  const { showtimeId, seatCount, preferredSeatType } = req.body ?? {};

  const cleanShowtimeId =
    typeof showtimeId === "string" ? showtimeId.trim() : "";
  if (!cleanShowtimeId) {
    return res.status(400).json({ message: "Select a valid showtime." });
  }

  const parsedSeatCount = Number(seatCount);
  if (
    !Number.isInteger(parsedSeatCount) ||
    parsedSeatCount < 1 ||
    parsedSeatCount > MAX_WAITLIST_SEATS
  ) {
    return res.status(400).json({
      message: `Enter a seat count between 1 and ${MAX_WAITLIST_SEATS}.`,
    });
  }

  let normalizedSeatType = null;
  if (
    preferredSeatType !== undefined &&
    preferredSeatType !== null &&
    preferredSeatType !== ""
  ) {
    const upper =
      typeof preferredSeatType === "string"
        ? preferredSeatType.trim().toUpperCase()
        : "";
    if (!ALLOWED_SEAT_TYPES.has(upper)) {
      return res.status(400).json({
        message: "Preferred seat type must be STANDARD, PREMIUM, or ACCESSIBLE.",
      });
    }
    normalizedSeatType = upper;
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const showtime = await tx.showtime.findFirst({
        where: {
          id: cleanShowtimeId,
          status: "SCHEDULED",
          startTime: { gt: now },
          hall: { isActive: true },
          movie: { status: "NOW_SHOWING" },
        },
        include: {
          movie: { select: { id: true, title: true } },
          hall: { select: { id: true, name: true } },
        },
      });

      if (!showtime) {
        throw new WaitlistError(404, "Showtime not found or unavailable.");
      }

      const expiredCount = await expireStaleOffersForShowtime(
        tx,
        cleanShowtimeId,
        now
      );
      if (expiredCount > 0) {
        await matchWaitlistForShowtime(tx, cleanShowtimeId);
      }

      const [activeSeatCount, allocatedCount] = await Promise.all([
        tx.seat.count({
          where: { hallId: showtime.hallId, isActive: true },
        }),
        tx.seatAllocation.count({
          where: { showtimeId: cleanShowtimeId },
        }),
      ]);

      if (activeSeatCount === 0) {
        throw new WaitlistError(400, "This showtime has no bookable seats.");
      }

      if (allocatedCount < activeSeatCount) {
        throw new WaitlistError(
          409,
          "Seats are currently available for this showtime. Book directly instead of joining the waitlist."
        );
      }

      const existing = await tx.waitlistEntry.findFirst({
        where: {
          userId: req.user.id,
          showtimeId: cleanShowtimeId,
          status: { in: ["WAITING", "OFFERED"] },
        },
        select: { id: true, status: true },
      });

      if (existing) {
        throw new WaitlistError(
          409,
          "You already have an active waitlist entry for this showtime."
        );
      }

      const entry = await tx.waitlistEntry.create({
        data: {
          userId: req.user.id,
          showtimeId: cleanShowtimeId,
          seatCount: parsedSeatCount,
          preferredSeatType: normalizedSeatType,
          status: "WAITING",
        },
      });

      const queuePosition = await getQueuePosition(tx, entry);
      const totalWaiting = await tx.waitlistEntry.count({
        where: { showtimeId: cleanShowtimeId, status: "WAITING" },
      });

      return {
        entry: {
          ...entry,
          queuePosition,
          totalWaiting,
          showtime: {
            id: showtime.id,
            startTime: showtime.startTime,
            movieTitle: showtime.movie.title,
            hallName: showtime.hall.name,
          },
        },
      };
    });

    return res.status(201).json({
      message: `Joined the waitlist at position #${result.entry.queuePosition}.`,
      entry: result.entry,
    });
  } catch (error) {
    if (error instanceof WaitlistError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error("Join waitlist failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not join the waitlist." });
  }
});

/**
 * GET /api/waitlist/me
 * Lists the authenticated customer's waitlist entries along with live FIFO
 * queue position, showtime info, and any pending offer details.
 */
waitlist.get("/me", requireAuth, requireCustomer, async (req, res) => {
  try {
    const entries = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const rawEntries = await tx.waitlistEntry.findMany({
        where: { userId: req.user.id },
        orderBy: [{ joinedAt: "desc" }],
        select: { showtimeId: true },
      });

      const showtimeIds = [...new Set(rawEntries.map((e) => e.showtimeId))];
      for (const stId of showtimeIds) {
        const expired = await expireStaleOffersForShowtime(tx, stId, now);
        if (expired > 0) {
          await matchWaitlistForShowtime(tx, stId);
        }
      }

      const refreshedEntries = await tx.waitlistEntry.findMany({
        where: { userId: req.user.id },
        orderBy: [{ joinedAt: "desc" }],
        include: {
          showtime: {
            select: {
              id: true,
              startTime: true,
              status: true,
              movie: { select: { id: true, title: true } },
              hall: { select: { id: true, name: true } },
            },
          },
          offers: {
            orderBy: [{ createdAt: "desc" }],
            take: 1,
            include: {
              allocations: {
                include: {
                  seat: {
                    select: {
                      id: true,
                      rowLabel: true,
                      seatNumber: true,
                      type: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      const enriched = [];
      for (const item of refreshedEntries) {
        const queuePosition = await getQueuePosition(tx, item);
        const totalWaiting =
          item.status === "WAITING"
            ? await tx.waitlistEntry.count({
                where: { showtimeId: item.showtimeId, status: "WAITING" },
              })
            : null;

        const latestOffer = item.offers[0] ?? null;

        enriched.push({
          id: item.id,
          userId: item.userId,
          showtimeId: item.showtimeId,
          seatCount: item.seatCount,
          preferredSeatType: item.preferredSeatType,
          status: item.status,
          joinedAt: item.joinedAt,
          updatedAt: item.updatedAt,
          queuePosition,
          totalWaiting,
          showtime: {
            id: item.showtime.id,
            startTime: item.showtime.startTime,
            status: item.showtime.status,
            movieTitle: item.showtime.movie.title,
            hallName: item.showtime.hall.name,
          },
          activeOffer: latestOffer
            ? {
                id: latestOffer.id,
                status: latestOffer.status,
                expiresAt: latestOffer.expiresAt,
                seats: latestOffer.allocations.map((a) => a.seat),
              }
            : null,
        });
      }

      return enriched;
    });

    return res.json({ entries });
  } catch (error) {
    console.error("Load user waitlist failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load your waitlist." });
  }
});

/**
 * DELETE /api/waitlist/:id
 * Allows the authenticated customer to leave/cancel their active waitlist
 * entry. If seats were currently OFFERED to this entry, releases them and
 * immediately runs FIFO matching for the next person in line.
 */
waitlist.delete("/:id", requireAuth, requireCustomer, async (req, res) => {
  const entryId =
    typeof req.params.id === "string" ? req.params.id.trim() : "";

  if (!entryId) {
    return res.status(400).json({ message: "Invalid waitlist entry ID." });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const entry = await tx.waitlistEntry.findUnique({
        where: { id: entryId },
        include: {
          offers: {
            where: { status: "PENDING" },
            select: { id: true },
          },
        },
      });

      if (!entry) {
        throw new WaitlistError(404, "Waitlist entry not found.");
      }

      if (entry.userId !== req.user.id) {
        throw new WaitlistError(
          403,
          "You can only cancel your own waitlist entries."
        );
      }

      if (entry.status !== "WAITING" && entry.status !== "OFFERED") {
        throw new WaitlistError(
          409,
          `Cannot leave a waitlist entry with status ${entry.status}.`
        );
      }

      const now = new Date();
      let releasedSeatCount = 0;

      if (entry.offers.length > 0) {
        const offerIds = entry.offers.map((o) => o.id);
        await tx.waitlistOffer.updateMany({
          where: { id: { in: offerIds }, status: "PENDING" },
          data: { status: "DECLINED", respondedAt: now },
        });

        const deletedAllocations = await tx.seatAllocation.deleteMany({
          where: { waitlistOfferId: { in: offerIds }, status: "OFFERED" },
        });
        releasedSeatCount = deletedAllocations.count;
      }

      const cancelledEntry = await tx.waitlistEntry.update({
        where: { id: entry.id },
        data: { status: "CANCELLED" },
      });

      if (releasedSeatCount > 0) {
        await matchWaitlistForShowtime(tx, entry.showtimeId);
      }

      return { entry: cancelledEntry, releasedSeatCount };
    });

    return res.json({
      message: "Removed from the waitlist.",
      entry: result.entry,
      releasedSeatCount: result.releasedSeatCount,
    });
  } catch (error) {
    if (error instanceof WaitlistError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error("Leave waitlist failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not leave the waitlist." });
  }
});

module.exports = waitlist;