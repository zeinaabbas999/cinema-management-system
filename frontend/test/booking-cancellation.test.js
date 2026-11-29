import assert from "node:assert/strict";
import test from "node:test";
import { canCancelBooking } from "../src/cancellationPolicy.js";

const showtime = "2027-01-02T18:00:00.000Z";
const cutoff = Date.parse("2027-01-01T18:00:00.000Z");
const booking = { id: "test", status: "CONFIRMED", showtime: { status: "SCHEDULED", startTime: showtime } };

test("the cutoff includes exactly 24 hours, and closes immediately afterward", () => {
  assert.equal(canCancelBooking(booking, cutoff - 1), true);
  assert.equal(canCancelBooking(booking, cutoff), true);
  assert.equal(canCancelBooking(booking, cutoff + 1), false);
});

test("only pending or confirmed bookings at scheduled showtimes can be cancelled", () => {
  for (const [status, expected] of [["PENDING", true], ["CONFIRMED", true], ["CANCELLED", false], ["EXPIRED", false]]) {
    assert.equal(canCancelBooking({ ...booking, status }, cutoff), expected);
  }

  for (const status of ["CANCELLED", "COMPLETED"]) {
    assert.equal(canCancelBooking({ ...booking, showtime: { ...booking.showtime, status } }, cutoff), false);
  }
});

test("missing or invalid booking data cannot enable cancellation", () => {
  assert.equal(canCancelBooking(null, cutoff), false);
  assert.equal(canCancelBooking({ ...booking, showtime: null }, cutoff), false);
  assert.equal(canCancelBooking({ ...booking, showtime: { ...booking.showtime, startTime: "invalid" } }, cutoff), false);
});
