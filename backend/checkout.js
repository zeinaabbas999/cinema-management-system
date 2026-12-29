const { Router } = require("express");
const { randomUUID } = require("node:crypto");
const { Prisma } = require("./generated/prisma/client.mts");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const { expireBookingHolds } = require("./bookingHolds");
const { createTestCheckout, hasTestCheckout, minimumCheckoutSeconds, verifyTransaction, webhookConfig } = require("./paymob");
const { counterPaymentKind, counterPaymentData, isWalkInBooking } = require("./counterPayment");
const checkout = Router({ mergeParams: true });
checkout.use(requireAuth);
const paymentGraceMs = 2 * 60 * 1000;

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
  const paymentStatus = ["SUCCESS", "PENDING", "FAILED", "REFUNDED"].find(status => b.payments.some(payment => payment.status === status)) ?? null;
  return { id: b.id, showtimeId: b.showtimeId, movieId: b.showtime.movieId, status: b.status, holdExpiresAt: b.holdExpiresAt,
    movie: b.showtime.movie.title, hall: b.showtime.hall.name, startTime: b.showtime.startTime,
    seats: b.bookingSeats.map(s => s.seat.rowLabel + s.seat.seatNumber),
    ticketSubtotal: subtotal(b).toFixed(2), snackSubtotal: snackTotal.toFixed(2),
    total: subtotal(b).plus(snackTotal).toFixed(2), snacks, tickets, paymentStatus,
    paymentMethod: b.payments.filter(p => p.status === "SUCCESS").map(counterPaymentKind).find(Boolean) ?? null };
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
    await prisma.$transaction(tx => expireBookingHolds(tx, { id: req.params.bookingId, userId: req.user.id }));
    const b = await read(prisma, req.params.bookingId, req.user.id);
    if (!b) throw new Problem(404, "Booking not found.");
    const walkIn = Boolean(await isWalkInBooking(prisma, b.id));
    return res.json({ booking: view(b), paymobTestAvailable: req.user.role === "CUSTOMER" && !walkIn && hasTestCheckout() && Boolean(webhookConfig()), staffCounterAvailable: req.user.role === "STAFF" && walkIn });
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
function validateHoldAndPrice(b) {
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
  return { now, ids, snackTotal, total };
}

function ensureNoActivePayment(booking) {
  if (booking.payments.some(payment => ["PENDING", "SUCCESS"].includes(payment.status))) {
    throw new Problem(409, "A payment already exists for this booking. Check its status before trying again.");
  }
}

checkout.post("/paymob-test", async (req, res) => {
  if (req.user.role !== "CUSTOMER") {
    return res.status(403).json({ message: "Customer account required." });
  }
  const callback = webhookConfig();
  if (!hasTestCheckout() || !callback) {
    return res.status(503).json({ message: "Paymob Test checkout is unavailable." });
  }
  try {
    const booking = await read(prisma, req.params.bookingId, req.user.id);
    if (!booking) throw new Problem(404, "Booking not found.");
    if (await isWalkInBooking(prisma, booking.id)) throw new Problem(403, "Walk-in bookings use staff counter checkout.");
    ensureNoActivePayment(booking);
    const { now, total } = validateHoldAndPrice(booking);
    const deadline = Math.min(booking.holdExpiresAt.getTime(), booking.showtime.startTime.getTime());
    const reference = `cnc-${deadline}-${randomUUID()}`;
    const expiresInSeconds = Math.floor((deadline - now.getTime()) / 1000);
    if (expiresInSeconds < minimumCheckoutSeconds) {
      throw new Problem(409, "Paymob needs at least one minute remaining on your seat hold. Start a fresh booking.");
    }
    const amountPiasters = total.mul(100).toNumber();
    if (amountPiasters <= 0) throw new Problem(400, "Paymob requires a positive booking total.");
    let checkoutSession;
    try {
      checkoutSession = await createTestCheckout({
        amountPiasters,
        description: "CNC test booking",
        expiresInSeconds,
        reference,
        callbackUrl: callback.url,
        returnUrl: new URL(`/bookings/${encodeURIComponent(booking.id)}/checkout`, callback.url).href,
        billingData: {
          first_name: "CNC", last_name: "Test", email: "checkout@example.test",
          phone_number: "+201000000000", country: "EG", city: "Cairo",
          street: "Test", building: "1", floor: "0", apartment: "1",
        },
      });
    } catch {
      throw new Problem(502, "Could not open Paymob Test checkout. Try again.");
    }
    const holdExpiresAt = await checkoutTransaction(async tx => {
      const current = await read(tx, booking.id, req.user.id);
      if (!current) throw new Problem(404, "Booking not found.");
      ensureNoActivePayment(current);
      const quote = validateHoldAndPrice(current);
      const originalSeats = new Set(booking.bookingSeats.map(seat => seat.seatId));
      if (current.holdExpiresAt.getTime() !== booking.holdExpiresAt.getTime() || !quote.total.eq(total) || quote.ids.size !== originalSeats.size ||
          [...quote.ids].some(id => !originalSeats.has(id))) {
        throw new Problem(409, "Your booking changed while Paymob was opening. Start checkout again.");
      }

      // A seat edit and session registration must both write the booking row.
      const verificationDeadline = new Date(Math.min(deadline + paymentGraceMs, current.showtime.startTime.getTime()));
      const locked = await tx.booking.updateMany({
        where: { id: booking.id, status: "PENDING", holdExpiresAt: { gt: new Date() } },
        data: { holdExpiresAt: verificationDeadline },
      });
      if (!locked.count) throw new Problem(409, "Your seat hold is no longer available.");
      const allocations = await tx.seatAllocation.updateMany({ where: { bookingId: booking.id, status: "HELD", expiresAt: { gt: new Date() } }, data: { expiresAt: verificationDeadline } });
      if (allocations.count !== quote.ids.size) throw new Problem(409, "Your seat hold is no longer available.");
      const payment = await tx.payment.create({ data: {
        bookingId: booking.id,
        amount: total,
        method: "PAYMOB_CARD",
        transactionRef: reference,
        paymobOrderId: checkoutSession.orderId,
        paymobIntegrationId: Number(process.env.PAYMOB_INTEGRATION_ID),
      } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: "PAYMOB_CHECKOUT_STARTED", entityType: "Payment", entityId: payment.id, details: { seatIds: [...quote.ids].sort(), snacks: (current.snackOrder?.items ?? []).map(item => `${item.snackId}:${item.quantity}:${item.unitPrice.toFixed(2)}`).sort() } } });
      return verificationDeadline;
    });
    return res.json({ checkoutUrl: checkoutSession.checkoutUrl, total: total.toFixed(2), holdExpiresAt });
  } catch (error) {
    return fail(res, error);
  }
});

async function confirmSeatsAndIssueTickets(tx, b, { ids, total, snackTotal }, { notifyCustomer = true } = {}) {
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
  await tx.ticket.createMany({ data: b.bookingSeats.map(s => ({ bookingSeatId: s.id, ticketCode: randomUUID() })) });
  if (notifyCustomer) await tx.notification.create({ data: {
    userId: b.userId,
    type: "BOOKING_CONFIRMED",
    title: "Booking confirmed",
    message: `Your booking (${b.id}) for ${b.showtime.movie.title} is confirmed. Seats: ${b.bookingSeats.map(({ seat }) => seat.rowLabel + seat.seatNumber).join(", ")}. Your e-tickets are available in My Bookings.`,
  } });
}

checkout.post("/counter-payment", async (req, res) => {
  if (req.user.role !== "STAFF") return res.status(403).json({ message: "Staff access required." });
  const { method, outcome, confirmed, expectedTotal } = req.body ?? {};
  if (confirmed !== true || !["CASH", "CARD"].includes(method) || !["SUCCESS", "FAILED"].includes(outcome) || (method === "CASH" && outcome !== "SUCCESS") || typeof expectedTotal !== "string" || !/^\d+\.\d{2}$/.test(expectedTotal)) return res.status(400).json({ message: "Confirm a valid counter payment and total." });
  try {
    const result = await checkoutTransaction(async tx => {
      const booking = await read(tx, req.params.bookingId, req.user.id);
      if (!booking) throw new Problem(404, "Booking not found.");
      if (!await isWalkInBooking(tx, booking.id)) throw new Problem(403, "Only staff walk-in bookings can use counter checkout.");
      if (booking.status === "CONFIRMED" && booking.payments.some(payment => payment.status === "SUCCESS" && counterPaymentKind(payment))) return { booking: view(booking) };
      ensureNoActivePayment(booking);
      const quote = validateHoldAndPrice(booking);
      if (quote.total.toFixed(2) !== expectedTotal) throw new Problem(409, "The booking total changed. Reload checkout before recording payment.");
      if (outcome === "SUCCESS") await confirmSeatsAndIssueTickets(tx, booking, quote, { notifyCustomer: false });
      const payment = await tx.payment.create({ data: { bookingId: booking.id, amount: quote.total, ...counterPaymentData(method), status: outcome, ...(outcome === "SUCCESS" ? { paidAt: quote.now } : {}) } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: "STAFF_COUNTER_PAYMENT", entityType: "Booking", entityId: booking.id, details: { paymentId: payment.id, amount: quote.total.toFixed(2), method, outcome, simulated: true } } });
      return { booking: view(await read(tx, booking.id, req.user.id)), ...(outcome === "FAILED" ? { message: "Card payment was declined. Try again or choose cash." } : {}) };
    });
    return res.status(result.message ? 402 : 200).json(result);
  } catch (error) { return fail(res, error); }
});

checkout.post("/confirm", async (req, res) => {
  if (process.env.NODE_ENV !== "test") return res.status(404).json({ message: "Checkout action unavailable." });
  if (req.user.role !== "CUSTOMER") return res.status(403).json({ message: "Customer account required." });
  const { method, outcome } = req.body ?? {};
  if (!["SIMULATED_CARD", "SIMULATED_WALLET"].includes(method) || !["SUCCESS", "FAILED"].includes(outcome))
    return res.status(400).json({ message: "Choose a simulated payment method and result." });
  try {
    const result = await checkoutTransaction(async tx => {
      const b = await read(tx, req.params.bookingId, req.user.id);
      if (!b) throw new Problem(404, "Booking not found.");
      if (b.status === "CONFIRMED") return { booking: view(b) };
      ensureNoActivePayment(b);
      const { now, ids, snackTotal, total } = validateHoldAndPrice(b);
      if (outcome === "FAILED") {
        await tx.payment.create({ data: { bookingId: b.id, amount: total, method, status: "FAILED", transactionRef: randomUUID() } });
        return { failed: true };
      }
      await confirmSeatsAndIssueTickets(tx, b, { ids, total, snackTotal });
      await tx.payment.create({ data: { bookingId: b.id, amount: total, method, status: "SUCCESS", transactionRef: randomUUID(), paidAt: now } });
      return { booking: view(await read(tx, b.id, req.user.id)) };
    });
    if (result.failed) return res.status(402).json({ message: "Simulated payment failed. You may retry before the hold expires." });
    return res.json(result);
  } catch (e) { return fail(res, e); }
});
async function paymobWebhook(req, res) {
  const config = webhookConfig();
  if (!config || !hasTestCheckout()) return res.sendStatus(503);
  if (!verifyTransaction(req.body, req.query.hmac, config.secret)) return res.sendStatus(401);
  const event = req.body.obj;
  if (event.pending !== false || typeof event.success !== "boolean" ||
      (event.success && event.error_occured !== false) ||
      event.has_parent_transaction !== false || event.is_auth !== false ||
      event.is_voided !== false || event.is_refunded !== false) return res.sendStatus(200);
  if (!Number.isSafeInteger(event.id) || event.id <= 0 ||
      !Number.isSafeInteger(event.order.id) || event.order.id <= 0 ||
      !Number.isSafeInteger(event.amount_cents) || event.amount_cents <= 0 ||
      event.currency !== "EGP") return res.sendStatus(400);

  try {
    const payment = await prisma.payment.findUnique({ where: { paymobOrderId: String(event.order.id) } });
    if (!payment || payment.method !== "PAYMOB_CARD" ||
        payment.paymobIntegrationId !== event.integration_id ||
        !payment.amount.mul(100).eq(event.amount_cents)) return res.sendStatus(400);

    const transactionId = String(event.id);
    if (!event.success) {
      await checkoutTransaction(async tx => {
        const changed = await tx.payment.updateMany({
          where: { id: payment.id, status: "PENDING", paymobTransactionId: null },
          data: { status: "FAILED", paymobTransactionId: transactionId },
        });
        if (!changed.count) return;
        const original = /^cnc-(\d+)-[0-9a-f-]+$/.exec(payment.transactionRef ?? "");
        if (!original) return;
        const deadline = new Date(Number(original[1]));
        const restored = await tx.booking.updateMany({ where: { id: payment.bookingId, status: "PENDING", holdExpiresAt: { gt: deadline } }, data: { holdExpiresAt: deadline } });
        if (!restored.count) return;
        await tx.seatAllocation.updateMany({ where: { bookingId: payment.bookingId, status: "HELD" }, data: { expiresAt: deadline } });
        await expireBookingHolds(tx, { id: payment.bookingId });
      });
      return res.sendStatus(200);
    }
    const settled = { paymobTransactionId: transactionId, paidAt: new Date(), status: "SUCCESS" };
    try {
      await checkoutTransaction(async tx => {
        const b = await tx.booking.findUnique({ where: { id: payment.bookingId }, include });
        const current = b?.payments.find(item => item.id === payment.id);
        // A declined checkout can be replaced after a seat edit. Never confirm from that old order.
        if (current?.status === "FAILED") {
          await tx.payment.updateMany({ where: { id: current.id, status: "FAILED" }, data: settled });
          console.warn("Late Paymob Test success after decline requires review:", current.id);
          return;
        }
        if (current?.paymobTransactionId === transactionId) return;
        if (!current || current.paymobTransactionId) throw new Problem(400, "Payment already recorded.");
        const quote = validateHoldAndPrice(b);
        if (!quote.total.eq(payment.amount)) throw new Problem(409, "Booking total changed.");
        await confirmSeatsAndIssueTickets(tx, b, quote);
        await tx.payment.update({ where: { id: payment.id }, data: settled });
      });
    } catch (error) {
      if (!(error instanceof Problem) || error.status !== 409) throw error;
      // Paymob reported success, but the booking can no longer be fulfilled.
      // Keep the payment for reconciliation and leave the seats untouched.
      const result = await prisma.payment.updateMany({
        where: { id: payment.id, status: "PENDING", paymobTransactionId: null }, data: settled,
      });
      if (result.count) console.warn("Paymob Test payment requires review:", payment.id);
    }
    return res.sendStatus(200);
  } catch (error) {
    if (error instanceof Problem && error.status === 400) return res.sendStatus(400);
    console.error("Paymob webhook failed:", error.code ?? error.name);
    return res.sendStatus(500);
  }
}

module.exports = checkout;
module.exports.paymobWebhook = paymobWebhook;
module.exports.validateHoldAndPrice = validateHoldAndPrice;
module.exports.confirmSeatsAndIssueTickets = confirmSeatsAndIssueTickets;
