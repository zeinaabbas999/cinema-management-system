export const CANCELLATION_WINDOW_MS = 24 * 60 * 60 * 1000;

export function cancellationDeadline(booking) {
  if (!booking?.id || !["PENDING", "CONFIRMED"].includes(booking.status) ||
      booking.showtime?.status !== "SCHEDULED" || !booking.showtime.startTime) {
    return null;
  }

  const startTime = Date.parse(booking.showtime.startTime);
  return Number.isFinite(startTime) ? startTime - CANCELLATION_WINDOW_MS : null;
}

export function canCancelBooking(booking, now) {
  const deadline = cancellationDeadline(booking);
  return deadline !== null && now <= deadline;
}
