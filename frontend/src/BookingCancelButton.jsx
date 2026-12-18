import { useEffect, useId, useRef, useState } from "react";
import { canCancelBooking, cancellationDeadline } from "./cancellationPolicy";

const showtimeFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo",
});

export default function BookingCancelButton({ booking, token, onCancelled }) {
  const headingId = useId();
  const submittingRequest = useRef(false);
  const trigger = useRef(null);
  const panelHeading = useRef(null);
  const returnFocus = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const [showPanel, setShowPanel] = useState(false);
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

  useEffect(() => {
    if (showPanel) panelHeading.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [showPanel]);

  if (confirmation) return <p role="status">{confirmation}</p>;
  if (!token || !canCancelBooking(booking, now)) return null;

  function openPanel() {
    const openedAt = Date.now();
    setNow(openedAt);
    if (!canCancelBooking(booking, openedAt)) return;
    setError("");
    returnFocus.current = true;
    setShowPanel(true);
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
      {!showPanel ? (
        <button type="button" className="booking-cancel-trigger" ref={trigger} onClick={openPanel}>Cancel booking</button>
      ) : (
        <section aria-labelledby={headingId}>
          <h4 id={headingId} ref={panelHeading} tabIndex={-1}>Cancel this booking?</h4>
          <p>{booking.showtime.movie?.title || "Booking " + booking.id} · {showtimeFormat.format(new Date(booking.showtime.startTime))} (Cairo time)</p>
          <ul>
            <li>You can cancel at least 24 hours before the scheduled showtime.</li>
            <li>Confirming cancellation releases your seats.</li>
            <li>For paid bookings, the demo simulates a refund to your original payment method. The demo policy allows up to two days.</li>
          </ul>
          <div className="customer-actions">
            <button type="button" className="nav-secondary" disabled={submitting} onClick={() => setShowPanel(false)}>Keep booking</button>
            <button type="button" disabled={submitting} onClick={confirmCancellation}>
              {submitting ? "Cancelling…" : "Confirm cancellation"}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </section>
      )}
    </div>
  );
}
