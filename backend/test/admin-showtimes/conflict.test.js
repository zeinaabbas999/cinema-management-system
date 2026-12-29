const assert = require("node:assert/strict");
const test = require("node:test");
const { scheduleConflict, isScheduleWriteConflict } = require("../../showtimeConflict");

test("recognizes PostgreSQL exclusion violations wrapped by Prisma", () => {
  const error = { code: "P2039", meta: { driverAdapterError: { cause: { originalCode: "23P01", kind: "postgres" } } } };
  assert.equal(scheduleConflict(error), true);
  assert.equal(isScheduleWriteConflict(error), false);
  assert.equal(scheduleConflict({ code: "P2039", meta: { driverAdapterError: { cause: { originalCode: "XX000", kind: "postgres" } } } }), false);
});

test("recognizes Prisma and driver transaction write conflicts", () => {
  assert.equal(isScheduleWriteConflict({ code: "P2034" }), true);
  assert.equal(isScheduleWriteConflict({ cause: { kind: "TransactionWriteConflict" } }), true);
  assert.equal(isScheduleWriteConflict({ meta: { driverAdapterError: { cause: { kind: "TransactionWriteConflict" } } } }), true);
});
