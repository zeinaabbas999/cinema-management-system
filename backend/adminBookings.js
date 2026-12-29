const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const { validateHoldAndPrice, confirmSeatsAndIssueTickets } = require("./checkout");
const { matchWaitlistForShowtime } = require("./waitlistMatching");
const { counterPaymentKind } = require("./counterPayment");
const adminBookings = Router();

adminBookings.use(requireAuth, (req, res, next) => {
  if (!["ADMIN", "STAFF"].includes(req.user.role)) return res.status(403).json({ message: "Staff or administrator access required." });
  next();
});
const statuses = ["PENDING", "CONFIRMED", "CANCELLED", "EXPIRED"];
const fields = {
  id: true, status: true, totalAmount: true, createdAt: true, holdExpiresAt: true, cancelledAt: true,
  userId: true, user: { select: { name: true, email: true, role: true } },
  showtime: { select: { id: true, startTime: true, endTime: true, status: true, movie: { select: { title: true } }, hall: { select: { name: true } } } },
  bookingSeats: { select: { priceAtBooking: true, seat: { select: { rowLabel: true, seatNumber: true } } } },
  snackOrder: { select: { totalAmount: true } },
  payments: { orderBy: { createdAt: "desc" }, select: { id: true, status: true, amount: true, method: true, paidAt: true,
    paymobOrderId: true, paymobTransactionId: true, transactionRef: true } },
};
const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" });
function localDate(d) {
  const parts = Object.fromEntries(dateFormat.formatToParts(d).map(p => [p.type, p.value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}
function boundary(date) {
  const center = Date.parse(date + "T00:00:00Z");
  let low = center - 36 * 3600000, high = center + 36 * 3600000;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (localDate(new Date(mid)) < date) low = mid; else high = mid;
  }
  return new Date(high);
}
function validDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(s + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === s;
}
function serialize({ snackOrder, userId, ...b }, viewer) {
  const totalAmount = b.status === "PENDING" && b.bookingSeats.length
    ? b.bookingSeats.reduce((total, seat) => total.plus(seat.priceAtBooking), b.totalAmount.mul(0)).plus(snackOrder?.totalAmount ?? 0)
    : b.totalAmount;
  const successful = b.payments.filter(payment => payment.status === "SUCCESS");
  const paymentRequiresReview = successful.some(payment => payment.method === "PAYMOB_CARD") &&
    (b.status !== "CONFIRMED" || successful.length > 1);
  const walkIn = b.user.role === "STAFF" || b.payments.some(counterPaymentKind);
  return { ...b, totalAmount: totalAmount.toFixed(2), paymentRequiresReview, walkIn, canOpenCheckout: walkIn && viewer.role === "STAFF" && viewer.id === userId,
    bookingSeats: b.bookingSeats.map(s => ({ ...s, priceAtBooking: s.priceAtBooking.toFixed(2) })),
    payments: b.payments.map(({ transactionRef, ...p }) => ({ ...p, method: counterPaymentKind({ ...p, transactionRef }) ?? p.method, amount: p.amount.toFixed(2) })) };
}
function fail(res, error) {
  console.error("Admin bookings lookup failed:", error.code ?? error.name);
  return res.status(500).json({ message: "Could not load bookings." });
}
adminBookings.get("/", async (req, res) => {
  const { search = "", status = "", date = "", page = "1", review = "", payment = "", showtimeId = "" } = req.query;
  if (typeof search !== "string" || search.length > 254 || typeof status !== "string" ||
      (status && status !== "ALL" && !statuses.includes(status)) || typeof date !== "string" || (date && !validDate(date)) ||
      typeof page !== "string" || !/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 100000 || !["", "true"].includes(review) || !["", "PENDING", "SUCCESS", "FAILED", "REFUNDED", "REVIEW", "NONE"].includes(payment) || typeof showtimeId !== "string" || showtimeId.length > 100) {
    return res.status(400).json({ message: "Invalid booking filters." });
  }
  const term = search.trim();
  const contains = { contains: term, mode: "insensitive" };
  const where = {};
  if (showtimeId) where.showtimeId = showtimeId;
  if (status && status !== "ALL") where.status = status;
  if (!status && review !== "true" && payment !== "REVIEW") where.AND = [{ OR: [{ status: { in: ["CONFIRMED", "CANCELLED"] } }, { status: "PENDING", holdExpiresAt: { gt: new Date() } }] }];
  if (status === "PENDING") where.holdExpiresAt = { gt: new Date() };
  if (date) {
    const next = new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
    where.showtime = { startTime: { gte: boundary(date), lt: boundary(next) } };
  }
  if (term) where.OR = [
    { id: contains }, { user: { name: contains } }, { user: { email: contains } },
    { showtime: { movie: { title: contains } } },
  ];
  try {
    const screening = showtimeId ? await prisma.showtime.findUnique({ where: { id: showtimeId }, select: { id: true, startTime: true, status: true, movie: { select: { title: true } }, hall: { select: { name: true } } } }) : null;
    if (showtimeId && !screening) return res.status(404).json({ message: "Showtime not found." });
    if (payment === "NONE") where.payments = { none: {} };
    else if (payment && payment !== "REVIEW") where.payments = { some: { status: payment } };
    if (review === "true" || payment === "REVIEW") {
      const duplicatePayments = await prisma.payment.groupBy({
        by: ["bookingId"], where: { status: "SUCCESS" },
        having: { bookingId: { _count: { gt: 1 } } },
      });
      where.AND = [
        ...(where.AND ?? []),
        { payments: { some: { status: "SUCCESS", method: "PAYMOB_CARD" } } },
        { OR: [{ status: { not: "CONFIRMED" } }, { id: { in: duplicatePayments.map(payment => payment.bookingId) } }] },
      ];
    }
    const pageNumber = Number(page), pageSize = 20;
    const [total, bookings] = await prisma.$transaction([
      prisma.booking.count({ where }),
      prisma.booking.findMany({ where, select: fields, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (pageNumber - 1) * pageSize, take: pageSize }),
    ], { isolationLevel: "RepeatableRead" });
    return res.json({ bookings: bookings.map(booking => serialize(booking, req.user)), total, page: pageNumber, pageSize, screening });
  } catch (error) { return fail(res, error); }
});
adminBookings.get("/:bookingId", async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({ where: { id: req.params.bookingId }, select: fields });
    if (!booking) return res.status(404).json({ message: "Booking not found." });
    return res.json({ booking: serialize(booking, req.user) });
  } catch (error) { return fail(res, error); }
});

adminBookings.post("/:bookingId/review", async (req, res) => {
  if (req.user.role !== "ADMIN") return res.status(403).json({ message: "Administrator access required." });
  const { action, reason, paymentId, confirmed } = req.body ?? {};
  if (!["CONFIRM", "DENY", "RECORD_REFUND"].includes(action) || confirmed !== true || typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) return res.status(400).json({ message: "Confirm the review decision and provide a reason." });
  try {
    const result = await prisma.$transaction(async tx => {
      const booking = await tx.booking.findUnique({ where: { id: req.params.bookingId }, include: { showtime: { include: { movie: true, hall: true } }, bookingSeats: { include: { seat: true, ticket: true } }, allocations: true, payments: true, snackOrder: { include: { items: { include: { snack: true } } } } } });
      if (!booking) return { status: 404, message: "Booking not found." };
      const successful = booking.payments.filter(p => p.status === "SUCCESS");
      const verified = successful.filter(p => p.method === "PAYMOB_CARD" && p.paymobTransactionId);
      if (!verified.length || (booking.status === "CONFIRMED" && successful.length < 2)) return { status: 409, message: "No verified Paymob payment requires review." };
      const now = new Date();
      if (action === "CONFIRM") {
        if (!["PENDING", "EXPIRED"].includes(booking.status) || successful.length !== 1 || booking.payments.some(p => p.status === "PENDING") || booking.showtime.status !== "SCHEDULED" || booking.showtime.startTime <= now || !booking.showtime.hall.isActive || !booking.bookingSeats.length || booking.bookingSeats.some(s => s.ticket || !s.seat.isActive || s.seat.hallId !== booking.showtime.hallId)) return { status: 409, message: "This booking cannot be safely confirmed. Deny it and review the refund." };
        const seatIds = booking.bookingSeats.map(s => s.seatId);
        const snapshot = await tx.auditLog.findFirst({ where: { action: "PAYMOB_CHECKOUT_STARTED", entityType: "Payment", entityId: verified[0].id }, select: { details: true } });
        const snacks = (booking.snackOrder?.items ?? []).map(item => `${item.snackId}:${item.quantity}:${item.unitPrice.toFixed(2)}`).sort();
        if (!snapshot || JSON.stringify(snapshot.details?.seatIds) !== JSON.stringify([...seatIds].sort()) || JSON.stringify(snapshot.details?.snacks) !== JSON.stringify(snacks)) return { status: 409, message: "The original payment selection cannot be verified. Deny the booking and review the refund." };
        const occupied = await tx.seatAllocation.findFirst({ where: { showtimeId: booking.showtimeId, seatId: { in: seatIds }, OR: [{ bookingId: { not: booking.id } }, { bookingId: null }] } });
        if (occupied) return { status: 409, message: "One or more original seats are no longer available." };
        const expiresAt = new Date(Math.min(now.getTime() + 60000, booking.showtime.startTime.getTime()));
        await tx.booking.update({ where: { id: booking.id }, data: { status: "PENDING", holdExpiresAt: expiresAt } });
        await tx.seatAllocation.deleteMany({ where: { bookingId: booking.id } });
        await tx.seatAllocation.createMany({ data: seatIds.map(seatId => ({ bookingId: booking.id, showtimeId: booking.showtimeId, seatId, status: "HELD", expiresAt })) });
        if (booking.snackOrder?.status === "CANCELLED") await tx.snackOrder.update({ where: { id: booking.snackOrder.id }, data: { status: "PENDING" } });
        const current = { ...booking, status: "PENDING", holdExpiresAt: expiresAt, allocations: await tx.seatAllocation.findMany({ where: { bookingId: booking.id } }), snackOrder: booking.snackOrder ? { ...booking.snackOrder, status: booking.snackOrder.status === "CANCELLED" ? "PENDING" : booking.snackOrder.status } : null };
        const quote = validateHoldAndPrice(current);
        if (!quote.total.eq(verified[0].amount)) throw Object.assign(new Error("Payment amount no longer matches the booking."), { status: 409 });
        await confirmSeatsAndIssueTickets(tx, current, quote);
      } else if (action === "DENY") {
        if (!["PENDING", "EXPIRED"].includes(booking.status)) return { status: 409, message: "Only unconfirmed bookings can be denied." };
        await tx.booking.update({ where: { id: booking.id }, data: { status: "CANCELLED", cancelledAt: now, holdExpiresAt: null } });
        await tx.snackOrder.updateMany({ where: { bookingId: booking.id, status: "PENDING" }, data: { status: "CANCELLED" } });
        await tx.seatAllocation.deleteMany({ where: { bookingId: booking.id, status: "HELD" } });
        await matchWaitlistForShowtime(tx, booking.showtimeId);
        await tx.notification.create({ data: { userId: booking.userId, type: "BOOKING_CANCELLED", title: "Booking review completed", message: `Your booking (${booking.id}) for ${booking.showtime.movie.title} could not be confirmed. Your Paymob Test payment requires refund review. Contact customer service through Contact Us.` } });
      } else {
        const target = verified.find(p => p.id === paymentId);
        if (!target || (booking.status !== "CANCELLED" && booking.status !== "CONFIRMED")) return { status: 409, message: "Deny an unconfirmed booking before recording its refund." };
        if (booking.status === "CONFIRMED" && !successful.some(p => p.id !== target.id && p.amount.eq(booking.totalAmount))) return { status: 409, message: "A confirmed booking must retain a successful payment matching its total." };
        await tx.payment.update({ where: { id: target.id }, data: { status: "REFUNDED" } });
        await tx.notification.create({ data: { userId: booking.userId, type: "GENERAL", title: "Payment refund recorded", message: `A Paymob Test refund of EGP ${target.amount.toFixed(2)} was recorded for ${booking.showtime.movie.title}. No real money is charged or refunded in Test mode.` } });
      }
      await tx.auditLog.create({ data: { actorId: req.user.id, action: `PAYMENT_REVIEW_${action}`, entityType: "Booking", entityId: booking.id, details: { reason: reason.trim(), ...(paymentId ? { paymentId } : {}) } } });
      return { status: 200, message: action === "DENY" ? "Booking denied. Payment remains flagged until its refund is recorded." : action === "CONFIRM" ? "Booking confirmed and tickets issued." : "Verified refund recorded." };
    }, { isolationLevel: "Serializable" });
    return res.status(result.status).json({ message: result.message });
  } catch (error) {
    if (error.status === 409 || error.status === 400) return res.status(error.status).json({ message: error.message });
    if (["P2002", "P2034"].includes(error.code)) return res.status(409).json({ message: "Booking or seat availability changed. Try again." });
    return fail(res, error);
  }
});
module.exports = adminBookings;
