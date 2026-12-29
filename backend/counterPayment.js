const { randomUUID } = require("node:crypto");

// Counter payments use the existing simulated-payment enum and a distinct reference.
const methods = {
  CASH: { method: "SIMULATED_WALLET", prefix: "counter-cash:" },
  CARD: { method: "SIMULATED_CARD", prefix: "counter-card:" },
};

function counterPaymentKind(payment) {
  return Object.keys(methods).find(kind => payment.method === methods[kind].method && payment.transactionRef?.startsWith(methods[kind].prefix)) ?? null;
}

function counterPaymentData(kind) {
  return { method: methods[kind].method, transactionRef: methods[kind].prefix + randomUUID() };
}

function isWalkInBooking(db, bookingId) {
  return db.auditLog.findFirst({ where: { action: "STAFF_WALK_IN_RESERVED", entityType: "Booking", entityId: bookingId }, select: { id: true } });
}

module.exports = { counterPaymentKind, counterPaymentData, isWalkInBooking };
