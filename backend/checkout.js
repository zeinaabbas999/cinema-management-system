const { Router } = require("express");
const { randomUUID } = require("node:crypto");
const { Prisma } = require("./generated/prisma/client.mts");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const checkout = Router({ mergeParams: true });
checkout.use(requireAuth);

const include = {
  showtime: { include: { movie: true, hall: true } },
  bookingSeats: { include: { seat: true, ticket: true } },
  allocations: true,
  snackOrder: { include: { items: { include: { snack: true } } } },
  payments: true,
};
const read = (db, id, userId) => db.booking.findFirst({ where: { id, userId }, include });
const subtotal = b => b.bookingSeats.reduce((sum, s) => sum.plus(s.priceAtBooking), new Prisma.Decimal(0));
function view(b) {
  const tickets = b.status === "CONFIRMED" ? b.bookingSeats.filter(s => s.ticket).map(s => ({
    code: s.ticket.ticketCode, seat: s.seat.rowLabel + s.seat.seatNumber,
  })) : [];
  const snacks = b.snackOrder?.items.map(i => ({ name: i.snack.name, quantity: i.quantity, unitPrice: i.unitPrice.toFixed(2) })) ?? [];
  const snackTotal = b.snackOrder?.totalAmount ?? new Prisma.Decimal(0);
  return { id: b.id, showtimeId: b.showtimeId, movieId: b.showtime.movieId, status: b.status, holdExpiresAt: b.holdExpiresAt,
    movie: b.showtime.movie.title, hall: b.showtime.hall.name, startTime: b.showtime.startTime,
    seats: b.bookingSeats.map(s => s.seat.rowLabel + s.seat.seatNumber),
    ticketSubtotal: subtotal(b).toFixed(2), snackSubtotal: snackTotal.toFixed(2),
    total: subtotal(b).plus(snackTotal).toFixed(2), snacks, tickets };
}
class Problem extends Error { constructor(status, message) { super(message); this.status = status; } }
function fail(res, e) {
  if (e instanceof Problem) return res.status(e.status).json({ message: e.message });
  if (["P2034", "P2002"].includes(e.code)) return res.status(409).json({ message: "Booking changed. Reload checkout." });
  console.error("Checkout failed:", e.code ?? e.name);
  return res.status(500).json({ message: "Could not process checkout." });
}
checkout.get("/", async (req, res) => {
  try {
    const b = await read(prisma, req.params.bookingId, req.user.id);
    if (!b) throw new Problem(404, "Booking not found.");
    return res.json({ booking: view(b) });
  } catch (e) { return fail(res, e); }
});
async function checkoutTransaction(operation) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error.code !== "P2034" || attempt >= 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
}
checkout.post("/confirm", async (req, res) => {
  if (req.user.role !== "CUSTOMER") return res.status(403).json({ message: "Customer account required." });
  const { method, outcome } = req.body ?? {};
  if (!["SIMULATED_CARD", "SIMULATED_WALLET"].includes(method) || !["SUCCESS", "FAILED"].includes(outcome))
    return res.status(400).json({ message: "Choose a simulated payment method and result." });
  try {
    const result = await checkoutTransaction(async tx => {
      const b = await read(tx, req.params.bookingId, req.user.id);
      if (!b) throw new Problem(404, "Booking not found.");
      if (b.status === "CONFIRMED") return { booking: view(b) };
      const now = new Date();
      if (b.status !== "PENDING" || !b.holdExpiresAt || b.holdExpiresAt <= now ||
          b.showtime.startTime <= now || b.showtime.status !== "SCHEDULED" || !b.showtime.hall.isActive)
        throw new Problem(409, "Booking hold is no longer valid.");
      const ids = new Set(b.bookingSeats.map(s => s.seatId));
      if (!ids.size || b.allocations.length !== ids.size || b.allocations.some(a =>
          !ids.has(a.seatId) || a.showtimeId !== b.showtimeId || a.status !== "HELD" || !a.expiresAt || a.expiresAt <= now) ||
          b.bookingSeats.some(s => !s.seat.isActive || s.seat.hallId !== b.showtime.hallId))
        throw new Problem(409, "Seat holds are no longer valid.");
      if (b.snackOrder && b.snackOrder.status !== "PENDING") throw new Problem(409, "Snack order changed.");
      let snackTotal = new Prisma.Decimal(0);
      for (const item of b.snackOrder?.items ?? []) {
        if (!item.snack.isAvailable || item.snack.stockQuantity < item.quantity ||
            !item.snack.price.eq(item.unitPrice)) throw new Problem(409, "Snack availability or price changed. Update your order.");
        snackTotal = snackTotal.plus(item.unitPrice.mul(item.quantity));
      }
      const total = subtotal(b).plus(snackTotal);
      if (total.gt("99999999.99")) throw new Problem(400, "Booking total exceeds the supported limit.");
      if (outcome === "FAILED") {
        await tx.payment.create({ data: { bookingId: b.id, amount: total, method, status: "FAILED", transactionRef: randomUUID() } });
        return { failed: true };
      }
      const changed = await tx.booking.updateMany({ where: { id: b.id, status: "PENDING", holdExpiresAt: { gt: new Date() } },
        data: { status: "CONFIRMED", totalAmount: total, holdExpiresAt: null } });
      if (changed.count !== 1) throw new Problem(409, "Booking hold changed.");
      const held = await tx.seatAllocation.updateMany({ where: { bookingId: b.id, status: "HELD", expiresAt: { gt: new Date() } },
        data: { status: "CONFIRMED", expiresAt: null } });
      if (held.count !== ids.size) throw new Problem(409, "Seat holds changed.");
      for (const item of b.snackOrder?.items ?? []) {
        const updated = await tx.snack.updateMany({ where: { id: item.snackId, isAvailable: true, stockQuantity: { gte: item.quantity }, price: item.unitPrice },
          data: { stockQuantity: { decrement: item.quantity } } });
        if (updated.count !== 1) throw new Problem(409, "Snack stock changed.");
      }
      if (b.snackOrder) await tx.snackOrder.update({ where: { bookingId: b.id }, data: { status: "CONFIRMED", totalAmount: snackTotal } });
      await tx.payment.create({ data: { bookingId: b.id, amount: total, method, status: "SUCCESS", transactionRef: randomUUID(), paidAt: now } });
      await tx.ticket.createMany({ data: b.bookingSeats.map(s => ({ bookingSeatId: s.id, ticketCode: randomUUID() })) });
      return { booking: view(await read(tx, b.id, req.user.id)) };
    });
    if (result.failed) return res.status(402).json({ message: "Simulated payment failed. You may retry before the hold expires." });
    return res.json(result);
  } catch (e) { return fail(res, e); }
});
module.exports = checkout;
