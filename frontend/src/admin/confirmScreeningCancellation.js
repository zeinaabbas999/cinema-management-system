import { cairoShowtimeFormat } from "./cairoShowtime";

export async function confirmScreeningCancellation(apiRequest, showDialog, impactPath, { title, action, emptyMessage }) {
  const { screenings } = await apiRequest(impactPath);
  const details = screenings.map(s => `${s.movie.title} · ${s.hall.name} · ${cairoShowtimeFormat.format(new Date(s.startTime))} · ${s._count.bookings} booking(s), ${s._count.waitlist} waitlist request(s)`);
  const result = await showDialog({ title, confirmLabel: action,
    message: screenings.length ? "The following screenings will be cancelled. Customers will be notified, seats released and successful Paymob Test payments flagged for refund review." : emptyMessage,
    details,
    ...(screenings.length ? { input: { label: "Cancellation reason (visible to customers)", multiline: true } } : {}),
  });
  if (!result) return null;
  if (!screenings.length) return {};
  return { cancellation: { confirmed: true, reason: result, screenings: screenings.map(s => ({ id: s.id, updatedAt: s.updatedAt, bookings: s._count.bookings, waitlist: s._count.waitlist })) } };
}
