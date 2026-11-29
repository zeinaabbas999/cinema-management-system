const DEFAULT_OFFER_TTL_MS = 15 * 60 * 1000;

function isPrismaClient(client) {
  return Boolean(client && typeof client.$transaction === 'function');
}

/**
 * Matches WAITING entries for a showtime in FIFO (joinedAt asc) order
 * against currently unallocated seats in the showtime's hall.
 *
 * Can run inside an existing Prisma transaction (`tx`) or open its own
 * `prisma.$transaction` when given the top-level Prisma client.
 */
async function matchWaitlistForShowtime(clientOrTx, showtimeId, options = {}) {
  if (!showtimeId) {
    throw new Error('showtimeId is required to match waitlist entries');
  }

  const offerTtlMs =
    typeof options.offerTtlMs === 'number' && options.offerTtlMs > 0
      ? options.offerTtlMs
      : DEFAULT_OFFER_TTL_MS;

  const runMatching = async (tx) => {
    const showtime = await tx.showtime.findUnique({
      where: { id: showtimeId },
      select: { id: true, hallId: true, status: true },
    });

    if (!showtime || showtime.status !== 'SCHEDULED') {
      return { matchedCount: 0, offers: [] };
    }

    const [hallSeats, existingAllocations, waitingEntries] = await Promise.all([
      tx.seat.findMany({
        where: { hallId: showtime.hallId, isActive: true },
        orderBy: [{ rowLabel: 'asc' }, { seatNumber: 'asc' }],
        select: { id: true, rowLabel: true, seatNumber: true, type: true },
      }),
      tx.seatAllocation.findMany({
        where: { showtimeId },
        select: { seatId: true },
      }),
      tx.waitlistEntry.findMany({
        where: { showtimeId, status: 'WAITING' },
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          userId: true,
          seatCount: true,
          preferredSeatType: true,
        },
      }),
    ]);

    const allocatedSeatIds = new Set(existingAllocations.map((a) => a.seatId));
    const availableSeats = hallSeats.filter((s) => !allocatedSeatIds.has(s.id));

    if (availableSeats.length === 0 || waitingEntries.length === 0) {
      return { matchedCount: 0, offers: [] };
    }

    const expiresAt = new Date(Date.now() + offerTtlMs);
    const createdOffers = [];

    for (const entry of waitingEntries) {
      if (entry.seatCount <= 0 || availableSeats.length < entry.seatCount) {
        continue;
      }

      const chosenSeats = pickSeatsForEntry(availableSeats, entry.seatCount, entry.preferredSeatType);
      if (chosenSeats.length < entry.seatCount) {
        continue;
      }

      const chosenIds = new Set(chosenSeats.map((s) => s.id));
      for (let i = availableSeats.length - 1; i >= 0; i -= 1) {
        if (chosenIds.has(availableSeats[i].id)) {
          availableSeats.splice(i, 1);
        }
      }

      const offer = await tx.waitlistOffer.create({
        data: {
          waitlistEntryId: entry.id,
          status: 'PENDING',
          expiresAt,
        },
      });

      await tx.seatAllocation.createMany({
        data: chosenSeats.map((seat) => ({
          showtimeId,
          seatId: seat.id,
          waitlistOfferId: offer.id,
          status: 'OFFERED',
          expiresAt,
        })),
      });

      await tx.waitlistEntry.update({
        where: { id: entry.id },
        data: { status: 'OFFERED' },
      });

      await tx.notification.create({
        data: {
          userId: entry.userId,
          type: 'WAITLIST_OFFER',
          title: 'Waitlist Seat Offer Available',
          message: `We reserved ${chosenSeats.length} seat(s) for your waitlist request. Respond before ${expiresAt.toISOString()}.`,
          isRead: false,
        },
      });

      createdOffers.push({
        offer,
        waitlistEntryId: entry.id,
        userId: entry.userId,
        seats: chosenSeats,
      });

      if (availableSeats.length === 0) {
        break;
      }
    }

    return {
      matchedCount: createdOffers.length,
      offers: createdOffers,
    };
  };

  if (isPrismaClient(clientOrTx)) {
    return clientOrTx.$transaction(runMatching);
  }

  return runMatching(clientOrTx);
}

function pickSeatsForEntry(availableSeats, seatCount, preferredSeatType) {
  if (!preferredSeatType) {
    return availableSeats.slice(0, seatCount);
  }

  const preferred = availableSeats.filter((s) => s.type === preferredSeatType);
  if (preferred.length >= seatCount) {
    return preferred.slice(0, seatCount);
  }

  const fallback = availableSeats.filter((s) => s.type !== preferredSeatType);
  return [...preferred, ...fallback].slice(0, seatCount);
}

module.exports = {
  matchWaitlistForShowtime,
  pickSeatsForEntry,
  DEFAULT_OFFER_TTL_MS,
};