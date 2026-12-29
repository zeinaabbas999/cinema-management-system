const { Router } = require("express");
const { Prisma } = require("./generated/prisma/client.mts");
const prisma = require("./db");
const { requireAuth } = require("./auth");

const snacks = Router({ mergeParams: true });
const snackMenu = Router();
const snackFields = { id: true, name: true, description: true, price: true, stockQuantity: true };
const orderFields = {
  status: true,
  totalAmount: true,
  items: {
    orderBy: { snackId: "asc" },
    select: { snackId: true, quantity: true, unitPrice: true, snack: { select: { name: true, imageUrl: true } } },
  },
};

const bookingFields = {
  id: true,
  status: true,
  holdExpiresAt: true,
  showtime: { select: { status: true, startTime: true } },
  snackOrder: { select: orderFields },
  bookingSeats: { select: { priceAtBooking: true } },
  payments: { select: { status: true } },
};

async function readBooking(db, bookingId, userId) {
  return db.booking.findFirst({
    where: { id: bookingId, userId },
    select: bookingFields,
  });
}

function bookingProblem(booking) {
  const now = new Date();
  if (!booking) return { status: 404, message: "Booking not found." };
  if (
    booking.status !== "PENDING" ||
    !booking.holdExpiresAt || booking.holdExpiresAt <= now ||
    booking.showtime.status !== "SCHEDULED" || booking.showtime.startTime <= now ||
    (booking.snackOrder && booking.snackOrder.status !== "PENDING")
  ) {
    return { status: 409, message: "Snacks can only be edited for an active booking hold." };
  }
  return null;
}

function ticketTotal(booking) {
  return booking.bookingSeats.reduce((total, seat) => total.plus(seat.priceAtBooking), new Prisma.Decimal(0));
}

function summary(booking, order) {
  const ticketSubtotal = ticketTotal(booking);
  const snackSubtotal = order?.totalAmount ?? new Prisma.Decimal(0);

  return {
    order,
    ticketSubtotal: ticketSubtotal.toFixed(2),
    snackSubtotal: snackSubtotal.toFixed(2),
    estimatedTotal: ticketSubtotal.plus(snackSubtotal).toFixed(2),
  };
}

function handleError(error, res) {
  if (error.code === "P2034" || error.code === "P2002") {
    return res.status(409).json({ message: "The booking changed. Reload it and try again." });
  }
  console.error("Snack pre-order failed:", error.code ?? error.name);
  return res.status(500).json({ message: "Could not process the snack pre-order." });
}

snackMenu.get("/", async (_req, res) => {
  try {
    const catalog = await prisma.snack.findMany({
      where: { isAvailable: true, stockQuantity: { gt: 0 } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, description: true, price: true, imageUrl: true },
    });
    return res.json({ catalog });
  } catch (error) {
    console.error("Public snack menu failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load the snack menu." });
  }
});

snacks.get("/", requireAuth, async (req, res) => {
  try {
    const booking = await readBooking(prisma, req.params.bookingId, req.user.id);
    const problem = bookingProblem(booking);
    if (problem) return res.status(problem.status).json({ message: problem.message });

    const catalog = await prisma.snack.findMany({
      where: { isAvailable: true, stockQuantity: { gt: 0 } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { ...snackFields, imageUrl: true },
    });

    return res.json({ catalog, ...summary(booking, booking.snackOrder) });
  } catch (error) {
    return handleError(error, res);
  }
});

// Serializable transactions can be rolled back by PostgreSQL on concurrent writes.
// Retry only that explicit retryable error; all business validation remains unchanged.
async function retrySnackTransaction(operation) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error.code !== "P2034" || attempt >= 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
}

async function saveSnackOrder(tx, booking, items) {
  if (booking.payments.some(payment => ["PENDING", "SUCCESS"].includes(payment.status))) {
    return { problem: { status: 409, message: "Snacks cannot be changed while payment is being verified." } };
  }
  // Serialize draft changes with checkout preparation and seat edits.
  const locked = await tx.booking.updateMany({
    where: { id: booking.id, status: "PENDING", holdExpiresAt: { gt: new Date() } },
    data: { updatedAt: new Date() },
  });
  if (!locked.count) return { problem: { status: 409, message: "Your reservation has expired." } };
  if (items.length === 0) {
    if (booking.snackOrder) await tx.snackOrder.delete({ where: { bookingId: booking.id } });
    await tx.booking.update({ where: { id: booking.id }, data: { totalAmount: ticketTotal(booking) } });
    return { data: summary(booking, null) };
  }

  const available = await tx.snack.findMany({
    where: { id: { in: items.map(({ snackId }) => snackId) }, isAvailable: true },
    select: snackFields,
  });
  const catalog = new Map(available.map((snack) => [snack.id, snack]));
  const lines = [];
  let totalAmount = new Prisma.Decimal(0);

  for (const { snackId, quantity } of items) {
    const snack = catalog.get(snackId);
    if (!snack || quantity > snack.stockQuantity) {
      return { problem: { status: 409, message: snack
        ? "Only " + snack.stockQuantity + " available for " + snack.name + "."
        : "A selected snack is no longer available." } };
    }
    totalAmount = totalAmount.plus(snack.price.mul(quantity));
    lines.push({ snackId, quantity, unitPrice: snack.price });
  }

  const bookingTotal = ticketTotal(booking).plus(totalAmount);
  if (bookingTotal.gt("99999999.99")) {
    return { problem: { status: 400, message: "The booking total is too large." } };
  }

  // A pending order is a draft. Checkout must recheck and reserve stock atomically.
  const order = await tx.snackOrder.upsert({
    where: { bookingId: booking.id },
    create: { bookingId: booking.id, totalAmount, items: { create: lines } },
    update: { totalAmount, items: { deleteMany: {}, create: lines } },
    select: orderFields,
  });
  await tx.booking.update({ where: { id: booking.id }, data: { totalAmount: bookingTotal } });
  return { data: summary(booking, order) };
}

snacks.put("/", requireAuth, async (req, res) => {
  const items = req.body?.items;
  if (!Array.isArray(items) || !items.every((item) =>
    item && typeof item.snackId === "string" && item.snackId.length > 0 &&
    Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 2_147_483_647
  ) || new Set(items.map(({ snackId }) => snackId)).size !== items.length) {
    return res.status(400).json({ message: "Send unique snack IDs with positive whole-number quantities." });
  }

  try {
    const result = await retrySnackTransaction(async (tx) => {
      const booking = await readBooking(tx, req.params.bookingId, req.user.id);
      const problem = bookingProblem(booking);
      if (problem) return { problem };

      return saveSnackOrder(tx, booking, items);
    });

    if (result.problem) return res.status(result.problem.status).json({ message: result.problem.message });
    return res.json(result.data);
  } catch (error) {
    return handleError(error, res);
  }
});

snackMenu.post("/:snackId/cart", requireAuth, async (req, res) => {
  if (req.user.role !== "CUSTOMER") {
    return res.status(403).json({ message: "A customer account is required." });
  }

  try {
    const result = await retrySnackTransaction(async (tx) => {
      const now = new Date();
      const booking = await tx.booking.findFirst({
        where: {
          userId: req.user.id,
          status: "PENDING",
          holdExpiresAt: { gt: now },
          showtime: { status: "SCHEDULED", startTime: { gt: now } },
          OR: [{ snackOrder: { is: null } }, { snackOrder: { is: { status: "PENDING" } } }],
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: bookingFields,
      });

      if (!booking || bookingProblem(booking)) return null;

      const quantities = new Map(booking.snackOrder?.items.map(({ snackId, quantity }) => [snackId, quantity]));
      const { snackId } = req.params;
      quantities.set(snackId, (quantities.get(snackId) ?? 0) + 1);
      const items = Array.from(quantities, ([snackId, quantity]) => ({ snackId, quantity }));
      return { bookingId: booking.id, ...await saveSnackOrder(tx, booking, items) };
    });

    if (!result) {
      return res.status(409).json({ code: "NO_ACTIVE_BOOKING", message: "Select seats before adding snacks." });
    }
    if (result.problem) return res.status(result.problem.status).json({ message: result.problem.message });
    return res.json({ bookingId: result.bookingId, ...result.data });
  } catch (error) {
    return handleError(error, res);
  }
});

module.exports = { snacks, snackMenu };
