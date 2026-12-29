import { cairoShowtimeFormat } from "./cairoShowtime";

export function screeningDetails(screenings) {
  return screenings.map(s => `${s.movie.title} · ${s.hall.name} · ${cairoShowtimeFormat.format(new Date(s.startTime))} · ${s._count.bookings} booking(s), ${s._count.waitlist} waitlist request(s)`);
}

export async function reviewScreeningCancellation(showDialog, screenings, { title, action, emptyMessage, warning = "", requireReason = false }) {
  const needsReason = screenings.length > 0 || requireReason;
  const result = await showDialog({ title, confirmLabel: action,
    message: screenings.length ? `${warning ? warning + " " : ""}The following screenings will be cancelled. Customers will be notified, seats released and successful Paymob Test payments flagged for refund review.` : emptyMessage,
    details: screeningDetails(screenings),
    ...(needsReason ? { input: { label: screenings.length ? "Cancellation reason (visible to customers)" : "Reason for seating reset", multiline: true } } : {}),
  });
  if (!result) return null;
  if (!needsReason) return {};
  return { cancellation: { confirmed: true, reason: result, screenings: screenings.map(s => ({ id: s.id, updatedAt: s.updatedAt, bookings: s._count.bookings, waitlist: s._count.waitlist })) } };
}

export async function confirmScreeningCancellation(apiRequest, showDialog, impactPath, options) {
  const { screenings } = await apiRequest(impactPath);
  return reviewScreeningCancellation(showDialog, screenings, options);
}
