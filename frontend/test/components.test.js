import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("React presentation components", async t => {
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => vite.close());
  const render = (Component, props) => renderToStaticMarkup(createElement(Component, props));
  const { default: Countdown } = await vite.ssrLoadModule("/src/components/ReservationCountdown.jsx");
  const { default: Badge } = await vite.ssrLoadModule("/src/components/StatusBadge.jsx");
  const { default: TableRegion } = await vite.ssrLoadModule("/src/components/TableRegion.jsx");

  await t.test("countdown formats remaining time and displays expiry", () => {
    assert.match(render(Countdown, { seconds: 65 }), /role="timer">1:05/);
    assert.match(render(Countdown, { seconds: 0 }), /role="status">Your reservation has expired/);
    assert.equal(render(Countdown, { seconds: null }), "");
  });
  await t.test("booking status badge exposes the status and readable text", () => {
    assert.match(render(Badge, { status: "PENDING" }), /data-status="PENDING">pending/);
    assert.match(render(Badge, { status: "COMING_SOON" }), /data-status="COMING_SOON">coming soon/);
  });
  await t.test("management table wrapper is labeled and keyboard accessible", () => {
    const html = render(TableRegion, { label: "Bookings", children: createElement("table") });
    assert.match(html, /role="region"/);
    assert.match(html, /aria-label="Bookings"/);
    assert.match(html, /tabindex="0"/);
    assert.match(html, /<table><\/table>/);
  });
});
