import { expect, test } from "@playwright/test";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { Buffer } from "node:buffer";

let fixture, origin, email, staffEmail, adminEmail, password, movieTitle, movieId, showtimeId;

test.beforeAll(async () => {
  fixture = fork(fileURLToPath(new URL("./fixture.cjs", import.meta.url)));
  const result = await Promise.race([
    once(fixture, "message").then(([data]) => data),
    once(fixture, "exit").then(([code]) => { throw new Error("Browser test fixture exited: " + code); }),
  ]);
  ({ origin, email, staffEmail, adminEmail, password, movieTitle, movieId, showtimeId } = result);
});

test.afterAll(async () => {
  if (fixture?.connected) {
    const exit = once(fixture, "exit");
    fixture.send("cleanup");
    const [code] = await exit;
    expect(code).toBe(0);
  }
});

async function signIn(page, accountEmail = email) {
  await page.goto(`${origin}/login`);
  await page.getByLabel("Email").fill(accountEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
}

test("customer login survives refresh and logout removes the session", async ({ page }) => {
  await signIn(page);
  await page.reload();
  await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("customer selects, edits and releases a reservation through the browser", async ({ page }) => {
  await signIn(page);
  await page.goto(`${origin}/movies/${movieId}`);
  await expect(page.getByRole("heading", { name: movieTitle })).toBeVisible();
  await page.getByRole("radio").check();
  await page.getByRole("button", { name: "Book tickets" }).click();
  await page.getByRole("button", { name: "Seat A1, available" }).click();
  await expect(page.locator(".seat-map td.seat-aisle")).toHaveCount(1);
  await page.getByRole("button", { name: "3D auditorium" }).click();
  await expect(page.getByRole("button", { name: "Deselect seat A1" })).toBeVisible();
  const seatPerspective = page.getByRole("button", { name: "View from seat" });
  await expect(page.locator(".auditorium-3d")).toBeVisible();
  if (await page.locator(".auditorium-3d[data-ready=true]").isVisible()) {
    await seatPerspective.click();
    await expect(page.getByText("Seat A1 · Screen view")).toBeVisible();
    const canvas = page.locator(".auditorium-3d-viewport canvas");
    const before = await canvas.screenshot();
    await canvas.press("ArrowRight");
    const after = await canvas.screenshot();
    expect(before.equals(after)).toBe(false);
    await expect(page.getByRole("button", { name: "Deselect seat A1" })).toBeVisible();
    await page.getByRole("button", { name: "Reset view" }).click();
  }
  await page.getByRole("button", { name: "Deselect seat A1" }).click();
  await page.getByRole("button", { name: "2D seat map" }).click();
  await page.getByRole("button", { name: "Seat A1, available" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Booking summary" })).toBeVisible();
  await expect(page.getByRole("timer")).toBeVisible();
  await page.getByRole("button", { name: "Edit seats" }).click();
  await expect(page.getByRole("button", { name: "Seat A1, selected" })).toBeVisible();
  await page.getByRole("button", { name: "Seat A1, selected" }).click();
  await page.getByRole("button", { name: "Seat A2, available" }).click();
  await page.getByRole("button", { name: "Save and return to checkout" }).click();
  await expect(page.getByRole("button", { name: "Release reservation" })).toBeVisible();
  await page.getByRole("button", { name: "Release reservation" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Release reservation" }).click();
  await expect(page).toHaveURL(`${origin}/movies`);
  await page.goto(`${origin}/showtimes/${showtimeId}/seats?movie=${movieId}`);
  await expect(page.getByRole("button", { name: "Seat A2, available" })).toBeVisible();
});

test("staff can create a walk-in cash booking and view printable QR tickets", async ({ page }) => {
  await signIn(page, staffEmail);
  await page.getByRole("link", { name: "Admin panel" }).click();
  await expect(page.getByRole("navigation", { name: "Admin navigation" }).getByRole("link")).toHaveCount(1);
  await page.getByRole("button", { name: "Create walk-in booking" }).click();
  await page.goto(`${origin}/movies/${movieId}`);
  await page.getByRole("radio").check();
  await page.getByRole("button", { name: "Book tickets" }).click();
  await page.getByRole("button", { name: "Seat A1, available" }).click();
  await page.getByRole("button", { name: "Seat A2, available" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Confirm cash payment" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm cash", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Booking Confirmation" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Ticket QR code for seat A1" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Ticket QR code for seat A2" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Print tickets" })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  const printCards = page.locator(".counter-ticket-confirmation .ticket-card");
  await expect(printCards).toHaveCount(2);
  for (const card of await printCards.all()) {
    await expect(card.getByRole("heading", { name: movieTitle })).toBeVisible();
    await expect(card.getByText("Booking reference")).toBeVisible();
    await expect(card.getByRole("img", { name: /Ticket QR code/ })).toBeVisible();
  }
  const pdf = await page.pdf({ preferCSSPageSize: true });
  const pages = pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? [];
  expect(pages).toHaveLength(2);
});

test("administrator changes the homepage movie and uploads its matching banner", async ({ page }) => {
  await signIn(page, adminEmail);
  await page.goto(`${origin}/admin/movies`);
  await page.getByText("Homepage banner", { exact: true }).click();
  await page.getByLabel("Featured movie").selectOption(movieId);
  await page.getByLabel("Landscape banner").setInputFiles({
    name: "banner.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aUQ0AAAAASUVORK5CYII=", "base64"),
  });
  await expect(page.locator(".homepage-banner-preview strong")).toHaveText(movieTitle);
  await page.getByRole("button", { name: "Save homepage banner" }).click();
  await expect(page.getByText("Homepage banner updated.")).toBeVisible();
  await page.goto(origin);
  await expect(page.locator(".cinema-hero h1")).toHaveText(movieTitle);
  await expect(page.locator(".cinema-hero-artwork")).toHaveAttribute("src", /^\/uploads\/homepage-banners\//);
  await expect.poll(() => page.locator(".cinema-hero-artwork").evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  await page.reload();
  await expect(page.locator(".cinema-hero h1")).toHaveText(movieTitle);
});
