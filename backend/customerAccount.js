const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const { verifyPassword } = require("./password");
const { expireBookingHolds } = require("./bookingHolds");

const account = Router();
const profileFields = { id: true, name: true, email: true, role: true };
const pageSize = 10;

account.use(requireAuth, (req, res, next) => {
  if (req.user.role !== "CUSTOMER") {
    return res.status(403).json({ message: "A customer account is required." });
  }

  res.set("Cache-Control", "no-store");
  return next();
});

account.get("/", (req, res) => res.json({ user: req.user }));

account.patch("/", async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["name", "email", "currentPassword"].includes(key)) ||
      (!Object.hasOwn(body, "name") && !Object.hasOwn(body, "email"))) {
    return res.status(400).json({ message: "Send a name or email to update." });
  }

  const data = {};
  if (Object.hasOwn(body, "name")) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 100) {
      return res.status(400).json({ message: "Enter a name of 1 to 100 characters." });
    }
    data.name = name;
  }

  if (Object.hasOwn(body, "email")) {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: "Enter a valid email address." });
    }
    if (email !== req.user.email) data.email = email;
  }

  try {
    const where = { id: req.user.id, isActive: true, role: "CUSTOMER", email: req.user.email };
    if (data.email) {
      const currentPassword = body.currentPassword;
      if (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 128) {
        return res.status(400).json({ message: "Enter your current password to change your email." });
      }

      const credentials = await prisma.user.findUnique({ where, select: { passwordHash: true } });
      if (!credentials || !(await verifyPassword(currentPassword, credentials.passwordHash))) {
        return res.status(403).json({ message: "The current password could not be verified." });
      }
      where.passwordHash = credentials.passwordHash;
    }

    if (!Object.keys(data).length) return res.json({ user: req.user });
    const user = await prisma.user.update({ where, data, select: profileFields });
    return res.json({ user });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({ message: "An account with that email already exists." });
    }
    if (error.code === "P2025") {
      return res.status(409).json({ message: "Your account changed. Reload and try again." });
    }
    console.error("Customer account update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update your account." });
  }
});

account.get("/bookings", async (req, res) => {
  const { page = "1" } = req.query;
  if (typeof page !== "string" || !/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 100000) {
    return res.status(400).json({ message: "Invalid bookings page." });
  }

  try {
    const pageNumber = Number(page);
    const now = new Date();
    await prisma.$transaction(tx => expireBookingHolds(tx, { userId: req.user.id }, now));
    const where = { userId: req.user.id, OR: [
      { status: { in: ["CONFIRMED", "CANCELLED"] } },
      { status: "PENDING", holdExpiresAt: { gt: now } },
    ] };
    const [total, bookings] = await prisma.$transaction([
      prisma.booking.count({ where }),
      prisma.booking.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (pageNumber - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          status: true,
          totalAmount: true,
          holdExpiresAt: true,
          payments: { where: { status: { in: ["PENDING", "SUCCESS"] } }, select: { status: true } },
          snackOrder: { select: { totalAmount: true } },
          showtime: {
            select: {
              startTime: true,
              status: true,
              movie: { select: { title: true } },
              hall: { select: { name: true } },
            },
          },
          bookingSeats: {
            orderBy: [{ seat: { rowLabel: "asc" } }, { seat: { seatNumber: "asc" } }],
            select: { priceAtBooking: true, seat: { select: { rowLabel: true, seatNumber: true } } },
          },
        },
      }),
    ], { isolationLevel: "RepeatableRead" });

    return res.json({
      bookings: bookings.map(({ snackOrder, bookingSeats, payments, ...booking }) => {
        const totalAmount = booking.status === "PENDING" && bookingSeats.length
          ? bookingSeats.reduce((total, seat) => total.plus(seat.priceAtBooking), booking.totalAmount.mul(0)).plus(snackOrder?.totalAmount ?? 0)
          : booking.totalAmount;
        return { ...booking, paymentBlocksRelease: booking.status === "PENDING" && payments.length > 0, totalAmount: totalAmount.toFixed(2), bookingSeats: bookingSeats.map(({ seat }) => ({ seat })) };
      }),
      total, page: pageNumber, pageSize,
    });
  } catch (error) {
    console.error("Customer bookings lookup failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load your bookings." });
  }
});

module.exports = account;
