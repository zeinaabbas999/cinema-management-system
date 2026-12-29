const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const adminBookings = Router();

adminBookings.use(requireAuth, (req, res, next) => {
  if (!["ADMIN", "STAFF"].includes(req.user.role)) return res.status(403).json({ message: "Staff or administrator access required." });
  next();
});
const statuses = ["PENDING", "CONFIRMED", "CANCELLED", "EXPIRED"];
const fields = {
  id: true, status: true, totalAmount: true, createdAt: true, holdExpiresAt: true, cancelledAt: true,
  user: { select: { name: true, email: true } },
  showtime: { select: { id: true, startTime: true, endTime: true, status: true, movie: { select: { title: true } }, hall: { select: { name: true } } } },
  bookingSeats: { select: { priceAtBooking: true, seat: { select: { rowLabel: true, seatNumber: true } } } },
  snackOrder: { select: { totalAmount: true } },
  payments: { orderBy: { createdAt: "desc" }, select: { id: true, status: true, amount: true, method: true, paidAt: true,
    paymobOrderId: true, paymobTransactionId: true } },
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
function serialize({ snackOrder, ...b }) {
  const totalAmount = b.status === "PENDING" && b.bookingSeats.length
    ? b.bookingSeats.reduce((total, seat) => total.plus(seat.priceAtBooking), b.totalAmount.mul(0)).plus(snackOrder?.totalAmount ?? 0)
    : b.totalAmount;
  const successful = b.payments.filter(payment => payment.status === "SUCCESS");
  const paymentRequiresReview = successful.some(payment => payment.method === "PAYMOB_CARD") &&
    (b.status !== "CONFIRMED" || successful.length > 1);
  return { ...b, totalAmount: totalAmount.toFixed(2), paymentRequiresReview,
    bookingSeats: b.bookingSeats.map(s => ({ ...s, priceAtBooking: s.priceAtBooking.toFixed(2) })),
    payments: b.payments.map(p => ({ ...p, amount: p.amount.toFixed(2) })) };
}
function fail(res, error) {
  console.error("Admin bookings lookup failed:", error.code ?? error.name);
  return res.status(500).json({ message: "Could not load bookings." });
}
adminBookings.get("/", async (req, res) => {
  const { search = "", status = "", date = "", page = "1", review = "" } = req.query;
  if (typeof search !== "string" || search.length > 254 || typeof status !== "string" ||
      (status && !statuses.includes(status)) || typeof date !== "string" || (date && !validDate(date)) ||
      typeof page !== "string" || !/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 100000 || !["", "true"].includes(review)) {
    return res.status(400).json({ message: "Invalid booking filters." });
  }
  const term = search.trim();
  const contains = { contains: term, mode: "insensitive" };
  const where = {};
  if (status) where.status = status;
  if (date) {
    const next = new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
    where.showtime = { startTime: { gte: boundary(date), lt: boundary(next) } };
  }
  if (term) where.OR = [
    { id: contains }, { user: { name: contains } }, { user: { email: contains } },
    { showtime: { movie: { title: contains } } },
  ];
  try {
    if (review === "true") {
      const duplicatePayments = await prisma.payment.groupBy({
        by: ["bookingId"], where: { status: "SUCCESS" },
        having: { bookingId: { _count: { gt: 1 } } },
      });
      where.AND = [
        { payments: { some: { status: "SUCCESS", method: "PAYMOB_CARD" } } },
        { OR: [{ status: { not: "CONFIRMED" } }, { id: { in: duplicatePayments.map(payment => payment.bookingId) } }] },
      ];
    }
    const pageNumber = Number(page), pageSize = 20;
    const [total, bookings] = await prisma.$transaction([
      prisma.booking.count({ where }),
      prisma.booking.findMany({ where, select: fields, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (pageNumber - 1) * pageSize, take: pageSize }),
    ], { isolationLevel: "RepeatableRead" });
    return res.json({ bookings: bookings.map(serialize), total, page: pageNumber, pageSize });
  } catch (error) { return fail(res, error); }
});
adminBookings.get("/:bookingId", async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({ where: { id: req.params.bookingId }, select: fields });
    if (!booking) return res.status(404).json({ message: "Booking not found." });
    return res.json({ booking: serialize(booking) });
  } catch (error) { return fail(res, error); }
});
module.exports = adminBookings;
