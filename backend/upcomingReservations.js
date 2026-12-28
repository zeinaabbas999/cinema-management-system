async function hasUpcomingReservations(tx, { hallId, movieId, seatId }) {
  const now = new Date();
  const showtime = { status: "SCHEDULED", startTime: { gt: now },
    ...(hallId ? { hallId } : {}), ...(movieId ? { movieId } : {}) };
  const booking = await tx.booking.findFirst({
    where: { showtime, OR: [{ status: "CONFIRMED" }, { status: "PENDING", holdExpiresAt: { gt: now } }],
      ...(seatId ? { bookingSeats: { some: { seatId } } } : {}) },
    select: { id: true },
  });
  if (booking) return true;
  return Boolean(await tx.seatAllocation.findFirst({
    where: { showtime, ...(seatId ? { seatId } : {}), status: "OFFERED", expiresAt: { gt: now } },
    select: { id: true },
  }));
}

class ReservationConflict extends Error {}

module.exports = { hasUpcomingReservations, ReservationConflict };
