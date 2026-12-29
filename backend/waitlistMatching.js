const DEFAULT_OFFER_TTL_MS = 15 * 60 * 1000;
const cairoTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });

function isPrismaClient(client) {
  return Boolean(client && typeof client.$transaction === 'function');
}

async function expireWaitlistEntries(tx, now = new Date(), showtimeId) {
  const scope = showtimeId ? { showtimeId } : {};
  const unavailable = { OR: [{ startTime: { lte: now } }, { status: { not: 'SCHEDULED' } },
    { hall: { isActive: false } }, { movie: { status: { not: 'NOW_SHOWING' } } }] };
  const stale = await tx.waitlistOffer.findMany({
    where: { status: 'PENDING', waitlistEntry: scope, OR: [
      { expiresAt: { lte: now } }, { waitlistEntry: { showtime: unavailable } },
    ] },
    select: { id: true, waitlistEntryId: true, waitlistEntry: { select: { userId: true, showtimeId: true } } },
  });
  const releasedShowtimes = new Set();
  for (const offer of stale) {
    const updated = await tx.waitlistOffer.updateMany({ where: { id: offer.id, status: 'PENDING' }, data: { status: 'EXPIRED', respondedAt: now } });
    if (!updated.count) continue;
    await tx.seatAllocation.deleteMany({ where: { waitlistOfferId: offer.id, status: 'OFFERED' } });
    await tx.waitlistEntry.updateMany({ where: { id: offer.waitlistEntryId, status: 'OFFERED' }, data: { status: 'EXPIRED' } });
    await tx.notification.create({ data: {
      userId: offer.waitlistEntry.userId, type: 'OFFER_EXPIRED', title: 'Waitlist offer expired',
      message: 'Your waitlist seat offer expired before it was accepted.',
    } });
    releasedShowtimes.add(offer.waitlistEntry.showtimeId);
  }
  // Unmatched requests are retained as history without sending an offer notification.
  await tx.waitlistEntry.updateMany({
    where: { ...scope, status: 'WAITING', showtime: unavailable }, data: { status: 'EXPIRED' },
  });
  return releasedShowtimes;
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
    const now = new Date();
    await expireWaitlistEntries(tx, now, showtimeId);
    const showtime = await tx.showtime.findUnique({
      where: { id: showtimeId },
      select: { id: true, hallId: true, status: true, startTime: true,
        hall: { select: { isActive: true, name: true } }, movie: { select: { status: true, title: true } } },
    });

    if (!showtime || showtime.status !== 'SCHEDULED' || showtime.startTime <= now ||
        !showtime.hall.isActive || showtime.movie.status !== 'NOW_SHOWING') {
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

    const expiresAt = new Date(Math.min(now.getTime() + offerTtlMs, showtime.startTime.getTime()));
    const createdOffers = [];

    for (const entry of waitingEntries) {
      if (entry.seatCount <= 0 || availableSeats.length < entry.seatCount) {
        continue;
      }

      const chosenSeats = pickSeatsForEntry(availableSeats, entry.seatCount, entry.preferredSeatType);
      if (chosenSeats.length < entry.seatCount) {
        continue;
      }

      const claimed = await tx.waitlistEntry.updateMany({ where: { id: entry.id, status: 'WAITING' }, data: { status: 'OFFERED' } });
      if (!claimed.count) continue;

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

      await tx.notification.create({
        data: {
          userId: entry.userId,
          type: 'WAITLIST_OFFER',
          title: 'Waitlist Seat Offer Available',
          message: `Seats ${chosenSeats.map(seat => seat.rowLabel + seat.seatNumber).join(', ')} are available for ${showtime.movie.title} in ${showtime.hall.name}, ${cairoTime.format(showtime.startTime)}. Accept before ${cairoTime.format(expiresAt)} (Cairo time).`,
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
  if (seatCount < 1) return [];
  const ordered = [...availableSeats].sort((a, b) => a.rowLabel.localeCompare(b.rowLabel) || a.seatNumber - b.seatNumber);
  let best = [];
  let bestPreference = -1;
  for (let i = 0; i <= ordered.length - seatCount; i++) {
    const group = ordered.slice(i, i + seatCount);
    if (!group.every((seat, index) => seat.rowLabel === group[0].rowLabel && seat.seatNumber === group[0].seatNumber + index)) continue;
    const preference = group.filter(seat => seat.type === preferredSeatType).length;
    if (preference > bestPreference) { best = group; bestPreference = preference; }
    if (!preferredSeatType || bestPreference === seatCount) break;
  }
  return best;
}

module.exports = {
  matchWaitlistForShowtime,
  pickSeatsForEntry,
  expireWaitlistEntries,
  DEFAULT_OFFER_TTL_MS,
};
