import { useEffect, useRef, useState } from "react";
import { canCancelBooking, cancellationDeadline } from "./cancellationPolicy";
import { useDialog } from "./components/dialogContext";

const showtimeFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo",
});

export default function BookingCancelButton({ booking, token, onCancelled }) {
  const showDialog = useDialog();
  const submittingRequest = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const deadline = cancellationDeadline(booking);

  useEffect(() => {
    if (deadline === null) return;
    let timeout;

    function schedule() {
      const remaining = deadline - Date.now();
      if (remaining < 0) {
        setNow(Date.now());
        return;
      }
      timeout = setTimeout(schedule, Math.min(remaining + 1, 2_147_483_647));
    }

    // Run the first check asynchronously and again when the cutoff passes.
    timeout = setTimeout(schedule, 0);
    return () => clearTimeout(timeout);
  }, [deadline]);

  if (confirmation) return <p role="status">{confirmation}</p>;
  if (!token || !canCancelBooking(booking, now)) return null;

  async function openPanel() {
    if (!canCancelBooking(booking, now)) return;
    setError("");
    const screening = `${booking.showtime.movie?.title || "Booking " + booking.id} · ${showtimeFormat.format(new Date(booking.showtime.startTime))} (Cairo time)`;
    if (await showDialog({ title: "Cancel this booking?", message: `${screening}. Confirming cancellation releases your seats. You can cancel at least 24 hours before the scheduled showtime. If a simulated payment succeeded, it will be marked as refunded. No money is returned.`, confirmLabel: "Confirm cancellation", cancelLabel: "Keep booking" })) await confirmCancellation();
  }

  async function confirmCancellation() {
    if (submittingRequest.current) return;
    const confirmedAt = Date.now();
    setNow(confirmedAt);
    if (!canCancelBooking(booking, confirmedAt)) return;

    submittingRequest.current = true;
    setSubmitting(true);
    setError("");

    let cancelled;
    try {
      const response = await fetch("/api/bookings/" + encodeURIComponent(booking.id) + "/cancel", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
      });
      const data = await response.json();
      if (response.ok) {
        setConfirmation(data.notification?.message || "Booking cancelled.");
        cancelled = data;
      } else {
        setError(data.message || "Could not cancel booking.");
      }
    } catch {
      setError("Could not reach the cancellation service. Try again.");
    } finally {
      submittingRequest.current = false;
      setSubmitting(false);
    }

    if (cancelled) onCancelled?.(cancelled);
  }

  return (
    <div className="booking-cancel">
      <button type="button" className="booking-cancel-trigger" disabled={submitting} onClick={openPanel}>{submitting ? "Cancelling…" : "Cancel booking"}</button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
