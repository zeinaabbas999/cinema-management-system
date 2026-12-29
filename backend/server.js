
const express = require("express");
const cors = require("cors");
const path = require("path");
require("dotenv").config();
const prisma = require("./db");
const { snacks, snackMenu } = require("./snackPreorders");
const { hashPassword, verifyPassword } = require("./password");
const jwt = require("jsonwebtoken");
const { getJwtSecret, requireAuth } = require("./auth");
const { matchWaitlistForShowtime, expireWaitlistEntries } = require("./waitlistMatching");
const { expireBookingHolds } = require("./bookingHolds");
const { uploadDirectory, bundledUploads } = require("./uploadStorage");
const { homepageBanner, adminHomepageBanner } = require("./homepageBanner");

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use("/uploads", express.static(uploadDirectory));
if (uploadDirectory !== bundledUploads) {
  app.use("/uploads", express.static(bundledUploads));
}

// Test route
app.get("/api/health", (req, res) => {
  res.json({
    status: "success",
    message: "Cinema Management System API is running!",
  });
});

app.post("/api/auth/register", async (req, res) => {
  const { name, email, password } = req.body ?? {};

  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanEmail =
    typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!cleanName || cleanName.length > 100) {
    return res
      .status(400)
      .json({ message: "Enter a name of 1 to 100 characters." });
  }

  if (
    cleanEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
  ) {
    return res.status(400).json({ message: "Enter a valid email address." });
  }

  if (
    typeof password !== "string" ||
    password.length < 8 ||
    password.length > 128
  ) {
    return res
      .status(400)
      .json({ message: "Use a password of 8 to 128 characters." });
  }

  try {
    const passwordHash = await hashPassword(password);

    const user = await prisma.user.create({
      data: {
        name: cleanName,
        email: cleanEmail,
        passwordHash,
        role: "CUSTOMER",
      },
      select: { id: true, name: true, email: true, role: true },
    });

    return res.status(201).json({ user });
  } catch (error) {
    if (error.code === "P2002") {
      return res
        .status(409)
        .json({ message: "An account with that email already exists." });
    }

    console.error("Registration failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not create the account." });
  }
});

const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_ATTEMPT_LIMIT = 10;

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body ?? {};
  const cleanEmail =
    typeof email === "string" ? email.trim().toLowerCase() : "";

  if (
    !cleanEmail ||
    cleanEmail.length > 254 ||
    typeof password !== "string" ||
    !password ||
    password.length > 128
  ) {
    return res.status(400).json({ message: "Enter your email and password." });
  }

  const jwtSecret = getJwtSecret();

  if (!jwtSecret) {
    console.error("JWT_SECRET must be at least 32 bytes.");
    return res.status(500).json({ message: "Login is unavailable." });
  }

  const now = Date.now();
  const attemptKey = `${req.ip}:${cleanEmail}`;
  const previous = loginAttempts.get(attemptKey);
  const attempts = previous && previous.expiresAt > now ? previous : { count: 0, expiresAt: now + LOGIN_WINDOW_MS };
  if (attempts.count >= LOGIN_ATTEMPT_LIMIT) {
    res.set("Retry-After", String(Math.ceil((attempts.expiresAt - now) / 1000)));
    return res.status(429).json({ message: "Too many login attempts. Please try again in a few minutes." });
  }
  if (loginAttempts.size >= 5000) {
    for (const [key, value] of loginAttempts) if (value.expiresAt <= now) loginAttempts.delete(key);
    if (loginAttempts.size >= 5000) loginAttempts.delete(loginAttempts.keys().next().value);
  }
  attempts.count++;
  loginAttempts.set(attemptKey, attempts);

  try {
    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        passwordHash: true,
      },
    });

    if (
      !user ||
      !user.isActive ||
      !(await verifyPassword(password, user.passwordHash))
    ) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const token = jwt.sign({}, jwtSecret, {
      algorithm: "HS256",
      subject: user.id,
      expiresIn: "1h",
    });
    loginAttempts.delete(attemptKey);

    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("Login failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not log in." });
  }
});

app.use("/api/account", require("./customerAccount"));

app.get("/api/auth/me", requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

const CANCELLATION_WINDOW_MS = 24 * 60 * 60 * 1000;

app.post("/api/bookings/:id/cancel", requireAuth, async (req, res) => {
  const bookingId =
    typeof req.params.id === "string" ? req.params.id.trim() : "";

  if (!bookingId) {
    return res.status(400).json({ message: "Invalid booking ID." });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          showtime: {
            include: {
              movie: { select: { title: true } },
            },
          },
          payments: { where: { status: "SUCCESS" }, select: { id: true, method: true } },
          bookingSeats: { select: { seat: { select: { rowLabel: true, seatNumber: true } } } },
          allocations: { select: { seat: { select: { rowLabel: true, seatNumber: true } } } },
        },
      });

      if (!booking) {
        return { error: { status: 404, message: "Booking not found." } };
      }

      const isOwner = booking.userId === req.user.id;
      const isStaffOrAdmin =
        req.user.role === "STAFF" || req.user.role === "ADMIN";

      if (!isOwner && !isStaffOrAdmin) {
        return {
          error: {
            status: 403,
            message: "You are not allowed to cancel this booking.",
          },
        };
      }

      if (booking.status !== "PENDING" && booking.status !== "CONFIRMED") {
        return {
          error: {
            status: 409,
            message: `Cannot cancel a booking with status ${booking.status}.`,
          },
        };
      }

      if ((booking.status === "PENDING" && booking.payments.length) ||
          (booking.payments.length > 1 && booking.payments.some(payment => payment.method === "PAYMOB_CARD"))) {
        return { error: { status: 409, message: "This payment requires review before the booking can be cancelled." } };
      }
      if (booking.status === "PENDING" && await tx.payment.count({ where: { bookingId: booking.id, method: "PAYMOB_CARD", status: "PENDING" } })) {
        return { error: { status: 409, message: "Wait for payment verification before cancelling the booking." } };
      }

      if (booking.showtime.status !== "SCHEDULED") {
        return {
          error: {
            status: 409,
            message: "Cannot cancel a booking for an unavailable showtime.",
          },
        };
      }

      const now = new Date();
      const msUntilShowtime =
        new Date(booking.showtime.startTime).getTime() - now.getTime();

      if (msUntilShowtime < CANCELLATION_WINDOW_MS) {
        return {
          error: {
            status: 400,
            message:
              "Bookings can only be cancelled at least 24 hours before the showtime.",
          },
        };
      }

      const updated = await tx.booking.updateMany({
        where: {
          id: booking.id,
          status: booking.status,
        },
        data: {
          status: "CANCELLED",
          cancelledAt: now,
        },
      });

      if (updated.count === 0) {
        return {
          error: {
            status: 409,
            message: "Booking status changed before cancellation could complete.",
          },
        };
      }

      const snackOrder = await tx.snackOrder.findUnique({
        where: { bookingId: booking.id },
        select: {
          id: true,
          status: true,
          items: {
            orderBy: { snackId: "asc" },
            select: { snackId: true, quantity: true },
          },
        },
      });

      // Once preparation has started, staff handles the order and its stock.
      if (snackOrder && ["PENDING", "CONFIRMED"].includes(snackOrder.status)) {
        await tx.snackOrder.update({
          where: { id: snackOrder.id },
          data: { status: "CANCELLED" },
        });

        // Only a successful checkout deducts inventory.
        if (snackOrder.status === "CONFIRMED" && booking.status === "CONFIRMED" && booking.payments.length) {
          for (const item of snackOrder.items) {
            await tx.snack.update({
              where: { id: item.snackId },
              data: { stockQuantity: { increment: item.quantity } },
            });
          }
        }
      }

      const cancelledBooking = await tx.booking.findUnique({
        where: { id: booking.id },
        select: {
          id: true,
          userId: true,
          showtimeId: true,
          status: true,
          totalAmount: true,
          cancelledAt: true,
        },
      });

      const releasedAllocations = await tx.seatAllocation.deleteMany({
        where: { bookingId: booking.id },
      });

      const waitlistResult =
        releasedAllocations.count > 0
          ? await matchWaitlistForShowtime(tx, booking.showtimeId)
          : { matchedCount: 0, offers: [] };

      await tx.payment.updateMany({
        where: { bookingId: booking.id, status: "SUCCESS" },
        data: { status: "REFUNDED" },
      });

      await tx.payment.updateMany({
        where: { bookingId: booking.id, status: "PENDING" },
        data: { status: "FAILED" },
      });

      const movieTitle = booking.showtime.movie?.title ?? "your movie";
      const seatLabels = (booking.bookingSeats.length ? booking.bookingSeats : booking.allocations)
        .map(({ seat }) => seat.rowLabel + seat.seatNumber).join(", ");
      const notification = await tx.notification.create({
        data: {
          userId: booking.userId,
          type: "BOOKING_CANCELLED",
          title: "Booking Cancelled",
          message: `Your booking (${booking.id}) for ${movieTitle} has been cancelled. ${seatLabels ? `Seats ${seatLabels}` : "Your seats"} have been released.`,
        },
        select: {
          id: true,
          userId: true,
          type: true,
          title: true,
          message: true,
          isRead: true,
          createdAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: "BOOKING_CANCELLED",
          entityType: "Booking",
          entityId: booking.id,
          details: {
            releasedSeats: releasedAllocations.count,
            notificationId: notification.id,
          },
        },
      });

      return {
        data: {
          booking: cancelledBooking,
          releasedSeatsCount: releasedAllocations.count,
          notification,
        },
      };
    }, { isolationLevel: "Serializable" });

    if (result.error) {
      return res
        .status(result.error.status)
        .json({ message: result.error.message });
    }

    return res.status(200).json(result.data);
  } catch (error) {
    if (error.code === "P2034") {
      return res.status(409).json({ message: "The booking changed. Refresh and try again." });
    }
    console.error("Booking cancellation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not cancel the booking." });
  }
});

app.use("/api/movies", require("./movies"));
app.use("/api/homepage-banner", homepageBanner);
app.use("/api/admin/homepage-banner", adminHomepageBanner);
app.use("/api/bookings", require("./bookings"));
app.use("/api/waitlist", require("./waitlist"));
app.use("/api/notifications", require("./notifications"));
app.use("/api/admin/movies", require("./adminMovies"));
app.use("/api/bookings/:bookingId/snacks", snacks);
app.use("/api/snacks", snackMenu);
app.post("/api/paymob/webhook", require("./checkout").paymobWebhook);
app.use("/api/bookings/:bookingId/checkout", require("./checkout"));
app.use("/api/admin/snacks", require("./adminSnacks"));
app.use("/api/admin/halls", require("./adminHalls"));
app.use("/api/admin/dashboard", require("./adminDashboard"));
app.use("/api/admin/showtimes", require("./adminShowtimes"));
app.use("/api/admin/bookings", require("./adminBookings"));
app.use("/api/admin/users", require("./adminUsers"));

// Serve the React frontend in production.
const frontendDistPath = path.join(__dirname, "..", "frontend", "dist");

app.use(express.static(frontendDistPath));

// Send the React app for frontend routes.
app.use((req, res, next) => {
  if (
    req.method !== "GET" ||
    req.path.startsWith("/api/") ||
    req.path.startsWith("/uploads/")
  ) {
    return next();
  }

  res.sendFile(path.join(frontendDistPath, "index.html"), (error) => {
    if (error) next(error);
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
  let cleaningHolds = false;
  async function cleanExpiredHolds() {
    if (cleaningHolds) return;
    cleaningHolds = true;
    try {
      await prisma.$transaction(async tx => {
        await expireBookingHolds(tx, {});
        await expireWaitlistEntries(tx);
      });
      const waiting = await prisma.waitlistEntry.findMany({
        where: { status: "WAITING", showtime: { status: "SCHEDULED", startTime: { gt: new Date() } } },
        select: { showtimeId: true }, distinct: ["showtimeId"],
      });
      for (const { showtimeId } of waiting) await matchWaitlistForShowtime(prisma, showtimeId);
    } catch (error) {
      console.error("Expired hold cleanup failed:", error.code ?? error.name);
    } finally {
      cleaningHolds = false;
    }
  }
  void cleanExpiredHolds();
  setInterval(cleanExpiredHolds, 30_000).unref();
}

module.exports = app;
