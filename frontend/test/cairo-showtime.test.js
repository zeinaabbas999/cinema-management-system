import test from "node:test";
import assert from "node:assert/strict";
import { fromCairoDateTime, toCairoDateTime } from "../src/admin/cairoShowtime.js";

test("Cairo showtimes convert to UTC and back in winter and summer", () => {
  for (const [local, utc] of [
    ["2026-12-30T18:00", "2026-12-30T16:00:00.000Z"],
    ["2026-07-15T18:00", "2026-07-15T15:00:00.000Z"],
  ]) {
    assert.equal(fromCairoDateTime(local), utc);
    assert.equal(toCairoDateTime(utc), local);
  }
});
