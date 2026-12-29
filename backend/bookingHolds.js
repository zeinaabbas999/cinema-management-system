const { matchWaitlistForShowtime } = require("./waitlistMatching");

async function releaseHold(tx, booking, now, expiredOnly = true) {
  const updated = await tx.booking.updateMany({
    where: { id: booking.id, status: "PENDING", ...(expiredOnly ? { holdExpiresAt: { lte: now } } : {}) },
    data: { status: "EXPIRED", ...(expiredOnly ? {} : { holdExpiresAt: now }) },
  });
  if (!updated.count) return false;
  await tx.snackOrder.updateMany({ where: { bookingId: booking.id, status: "PENDING" }, data: { status: "CANCELLED" } });
  const released = await tx.seatAllocation.deleteMany({ where: { bookingId: booking.id, status: "HELD" } });
  if (released.count && await tx.waitlistEntry.count({
    where: { showtimeId: booking.showtimeId, status: "WAITING", showtime: { startTime: { gt: now } } },
  })) await matchWaitlistForShowtime(tx, booking.showtimeId);
  return true;
}

async function expireBookingHolds(tx, scope, now = new Date()) {
  const expired = await tx.booking.findMany({
    where: { ...scope, status: "PENDING", holdExpiresAt: { lte: now } },
    select: { id: true, showtimeId: true },
  });
  for (const booking of expired) await releaseHold(tx, booking, now);
}

module.exports = { expireBookingHolds, releaseHold };
