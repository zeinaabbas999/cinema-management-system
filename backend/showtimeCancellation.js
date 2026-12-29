const { ReservationConflict } = require("./upcomingReservations");

function affectedBookings(now) {
  return { OR: [{ status: "CONFIRMED" }, { status: "PENDING", holdExpiresAt: { gt: now } }, { status: { in: ["PENDING", "EXPIRED"] }, payments: { some: { method: "PAYMOB_CARD", status: { in: ["PENDING", "SUCCESS"] } } } }] };
}

function affectedScreenings(tx, scope, now = new Date()) {
  return tx.showtime.findMany({ where: { ...scope, status: "SCHEDULED", endTime: { gt: now } }, orderBy: [{ startTime: "asc" }, { id: "asc" }], include: { movie: { select: { title: true } }, hall: { select: { name: true } }, _count: { select: { bookings: { where: affectedBookings(now) }, waitlist: { where: { status: { in: ["WAITING", "OFFERED"] } } } } } } });
}

async function cancelAffectedScreenings(tx, scope, cancellation, actorId) {
  const now = new Date();
  const screenings = await affectedScreenings(tx, scope, now);
  if (!screenings.length && !cancellation) return;
  const expected = screenings.map(s => ({ id: s.id, updatedAt: s.updatedAt.toISOString(), bookings: s._count.bookings, waitlist: s._count.waitlist }));
  const reviewed = cancellation?.screenings;
  const matches = Array.isArray(reviewed) && reviewed.length === expected.length && expected.every((s, index) => {
    const item = reviewed[index];
    return item && item.id === s.id && item.updatedAt === s.updatedAt && item.bookings === s.bookings && item.waitlist === s.waitlist;
  });
  if (!cancellation || cancellation.confirmed !== true || typeof cancellation.reason !== "string" || !cancellation.reason.trim() || cancellation.reason.length > 500 || !matches) {
    throw new ReservationConflict("Review and confirm the affected screenings before continuing. The schedule or reservations may have changed.");
  }
  for (const showtime of screenings) await cancelShowtime(tx, showtime, { actorId, reason: cancellation.reason, now });
}

async function cancelShowtime(tx, showtime, { actorId, reason, now }) {
  const bookings = await tx.booking.findMany({ where: { showtimeId: showtime.id, ...affectedBookings(now) }, include: { bookingSeats: { include: { seat: true } }, payments: true, snackOrder: { include: { items: true } } } });
  const waitlist = await tx.waitlistEntry.findMany({ where: { showtimeId: showtime.id, status: { in: ["WAITING", "OFFERED"] } } });
  await tx.showtime.update({ where: { id: showtime.id }, data: { status: "CANCELLED" } });
  const screening = `${showtime.movie.title} in ${showtime.hall.name} on ${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(showtime.startTime)} (Cairo time)`;
  for (const booking of bookings) {
    const paid = booking.payments.some(payment => payment.status === "SUCCESS");
    const paymob = booking.payments.some(payment => payment.method === "PAYMOB_CARD" && ["PENDING", "SUCCESS"].includes(payment.status));
    await tx.booking.update({ where: { id: booking.id }, data: { status: "CANCELLED", cancelledAt: now, holdExpiresAt: null } });
    if (booking.snackOrder && ["PENDING", "CONFIRMED"].includes(booking.snackOrder.status)) {
      if (booking.snackOrder.status === "CONFIRMED" && booking.status === "CONFIRMED" && paid) {
        for (const item of booking.snackOrder.items) await tx.snack.update({ where: { id: item.snackId }, data: { stockQuantity: { increment: item.quantity } } });
      }
      await tx.snackOrder.update({ where: { id: booking.snackOrder.id }, data: { status: "CANCELLED" } });
    }
    await tx.payment.updateMany({ where: { bookingId: booking.id, status: "SUCCESS", method: { not: "PAYMOB_CARD" } }, data: { status: "REFUNDED" } });
    const seats = booking.bookingSeats.map(({ seat }) => seat.rowLabel + seat.seatNumber).join(", ");
    const compensation = paymob ? "Your Paymob Test payment will be reviewed for a full refund if successful. No real money is charged in Test mode." : paid ? "Your simulated payment has been refunded in full." : "No payment was collected. You may book another screening.";
    await tx.notification.create({ data: { userId: booking.userId, type: "BOOKING_CANCELLED", title: "Showtime cancelled", message: `${screening}${seats ? `, seats ${seats}` : ""}, has been cancelled. Reason: ${reason.trim()}. ${compensation} Contact customer service through Contact Us for help.` } });
  }
  await tx.booking.updateMany({ where: { showtimeId: showtime.id, status: "PENDING", holdExpiresAt: { lte: now } }, data: { status: "EXPIRED" } });
  await tx.snackOrder.updateMany({ where: { booking: { showtimeId: showtime.id, status: "EXPIRED" }, status: "PENDING" }, data: { status: "CANCELLED" } });
  await tx.waitlistOffer.updateMany({ where: { waitlistEntry: { showtimeId: showtime.id }, status: "PENDING" }, data: { status: "EXPIRED", respondedAt: now } });
  await tx.waitlistEntry.updateMany({ where: { showtimeId: showtime.id, status: { in: ["WAITING", "OFFERED"] } }, data: { status: "CANCELLED" } });
  await tx.seatAllocation.deleteMany({ where: { showtimeId: showtime.id } });
  for (const entry of waitlist) await tx.notification.create({ data: { userId: entry.userId, type: "GENERAL", title: "Waitlist screening cancelled", message: `${screening} has been cancelled. Reason: ${reason.trim()}. Your waitlist request was closed. You may choose another screening.` } });
  await tx.auditLog.create({ data: { actorId, action: "SHOWTIME_CANCELLED", entityType: "Showtime", entityId: showtime.id, details: { reason: reason.trim(), bookings: bookings.length, waitlist: waitlist.length } } });
  return { bookings: bookings.length, waitlist: waitlist.length };
}

module.exports = { cancelShowtime, affectedScreenings, cancelAffectedScreenings };
