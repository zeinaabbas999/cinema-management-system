const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");

const dashboard = Router();
const timeZone = "Africa/Cairo";
const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
});
function dateKey(date) {
  const parts = Object.fromEntries(dateFormatter.formatToParts(date).map(p => [p.type, p.value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}
// Find the UTC boundaries of a local calendar day, including DST transitions.
function boundary(day) {
  const center = Date.parse(day + "T00:00:00Z");
  let low = center - 36 * 3600000, high = center + 36 * 3600000;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (dateKey(new Date(mid)) < day) low = mid;
    else high = mid;
  }
  return new Date(high);
}
function todayRange(now = new Date()) {
  const day = dateKey(now);
  const tomorrow = new Date(Date.parse(day + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  return { day, start: boundary(day), end: boundary(tomorrow) };
}
const rate = (booked, capacity) => capacity ? Math.round(booked * 1000 / capacity) / 10 : 0;

dashboard.use(requireAuth, (req, res, next) => {
  if (req.user.role !== "ADMIN") return res.status(403).json({ message: "Admin access required." });
  next();
});

dashboard.get("/", async (_req, res) => {
  try {
    const { day, start, end } = todayRange();
    const data = await prisma.$transaction(async tx => {
      const totalBookings = await tx.booking.count();
      const revenue = await tx.payment.aggregate({
        where: { status: "SUCCESS", paidAt: { gte: start, lt: end } },
        _sum: { amount: true },
      });
      const screenings = await tx.showtime.findMany({
        where: { startTime: { gte: start, lt: end } },
        orderBy: [{ startTime: "asc" }, { id: "asc" }],
        select: {
          id: true, startTime: true, status: true,
          movie: { select: { title: true } },
          hall: { select: { id: true, name: true, seats: { where: { isActive: true }, select: { id: true } } } },
          allocations: { where: { status: "CONFIRMED", booking: { status: "CONFIRMED" } }, select: { seatId: true } },
        },
      });
      const recent = await tx.booking.findMany({
        where: { OR: [{ status: { in: ["CONFIRMED", "CANCELLED"] } }, { status: "PENDING", holdExpiresAt: { gt: new Date() } }] },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 10,
        select: {
          id: true, status: true, totalAmount: true, createdAt: true,
          user: { select: { name: true, role: true } },
          showtime: { select: { startTime: true, movie: { select: { title: true } } } },
          bookingSeats: { select: { seat: { select: { rowLabel: true, seatNumber: true } } } },
        },
      });
      return { totalBookings, revenue, screenings, recent };
    }, { isolationLevel: "RepeatableRead" });
    const halls = new Map();
    let booked = 0, capacity = 0;
    const showtimes = data.screenings.map(s => {
      if (s.status === "CANCELLED") return { id: s.id, movie: s.movie.title, hall: s.hall.name, startTime: s.startTime, status: s.status, booked: 0, capacity: 0, occupancy: 0 };
      const active = new Set(s.hall.seats.map(x => x.id));
      const confirmed = new Set(s.allocations.map(x => x.seatId));
      // Preserve confirmed historical seats even if their layout was later deactivated.
      const availableCapacity = new Set([...active, ...confirmed]).size;
      const count = confirmed.size;
      booked += count; capacity += availableCapacity;
      const hall = halls.get(s.hall.id) || { id: s.hall.id, name: s.hall.name, booked: 0, capacity: 0 };
      hall.booked += count; hall.capacity += availableCapacity; halls.set(hall.id, hall);
      return { id: s.id, movie: s.movie.title, hall: s.hall.name, startTime: s.startTime,
        status: s.status, booked: count, capacity: availableCapacity, occupancy: rate(count, availableCapacity) };
    });
    return res.json({
      date: day, timeZone,
      metrics: { totalBookings: data.totalBookings, audience: booked, revenue: data.revenue._sum.amount?.toFixed(2) ?? "0.00",
        booked, capacity, occupancy: rate(booked, capacity) },
      showtimes, halls: [...halls.values()].map(h => ({ ...h, occupancy: rate(h.booked, h.capacity) })),
      recentBookings: data.recent.map(b => ({ id: b.id, customer: b.user.role === "STAFF" ? "Walk-in" : b.user.name, movie: b.showtime.movie.title,
        startTime: b.showtime.startTime, status: b.status, total: b.totalAmount.toFixed(2), createdAt: b.createdAt,
        seats: b.bookingSeats.map(({ seat }) => seat.rowLabel + seat.seatNumber).join(", ") })),
    });
  } catch (error) {
    console.error("Dashboard lookup failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load dashboard." });
  }
});
module.exports = dashboard;
