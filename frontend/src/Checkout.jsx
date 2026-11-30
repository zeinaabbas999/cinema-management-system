import { useEffect, useRef, useState } from "react";
import SnackPreOrder from "./snacks/SnackPreOrder";
import ETickets from "./ETickets";

export default function Checkout({ bookingId, token, onBack }) {
  return <CheckoutContent key={bookingId + ":" + token} bookingId={bookingId} token={token} onBack={onBack} />;
}
function CheckoutContent({ bookingId, token, onBack }) {
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState("");
  const [method, setMethod] = useState("SIMULATED_CARD");
  const [outcome, setOutcome] = useState("SUCCESS");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const lock = useRef(false);
  const endpoint = "/api/bookings/" + encodeURIComponent(bookingId) + "/checkout";
  useEffect(() => {
    if (!bookingId || !token) return;
    const controller = new AbortController();
    fetch(endpoint, { headers: { Authorization: "Bearer " + token }, signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message);
        if (!controller.signal.aborted) setBooking(data.booking);
      }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [endpoint, bookingId, token, refresh]);
  async function pay() {
    if (lock.current || !booking || booking.status !== "PENDING") return;
    lock.current = true; setBusy(true); setError("");
    try {
      const response = await fetch(endpoint + "/confirm", { method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ method, outcome }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setBooking(data.booking);
    } catch (e) { setError(e.message); }
    finally { lock.current = false; setBusy(false); }
  }
  if (!bookingId || !token) return <p>Sign in and select seats to begin checkout.</p>;
  if (!booking) return <section><h1>Checkout</h1><p role={error ? "alert" : "status"}>{error || "Loading booking…"}</p><button onClick={() => { setError(""); setRefresh(x => x + 1); }}>Retry</button></section>;
  if (booking.status === "CONFIRMED") return <ETickets booking={booking} onBack={onBack} />;
  const pending = booking.status === "PENDING";
  return <section>
    <h1>Checkout</h1>
    <h2>Booking Details</h2>
    <dl className="customer-details">
      <dt>Movie</dt><dd>{booking.movie}</dd>
      <dt>Hall</dt><dd>{booking.hall}</dd>
      <dt>Showtime (Cairo time)</dt><dd>{new Date(booking.startTime).toLocaleString("en-GB", { timeZone: "Africa/Cairo" })}</dd>
      <dt>Seats</dt><dd>{booking.seats.join(", ")}</dd>
      <dt>Status</dt><dd>{booking.status}</dd>
      {pending && booking.holdExpiresAt && <>
        <dt>Hold expires</dt><dd>{new Date(booking.holdExpiresAt).toLocaleString("en-GB", { timeZone: "Africa/Cairo" })}</dd>
      </>}
    </dl>
    {pending && <fieldset disabled={busy}><legend>Optional snacks</legend><SnackPreOrder bookingId={bookingId} token={token} onOrderSaved={() => setRefresh(x => x + 1)} /></fieldset>}
    <h2>Payment Method</h2>
    <fieldset className="customer-fields" disabled={!pending || busy}>
      <legend>Simulated payment only</legend>
      <label><input type="radio" name="method" checked={method === "SIMULATED_CARD"} onChange={() => setMethod("SIMULATED_CARD")} /> Simulated card</label>
      <label><input type="radio" name="method" checked={method === "SIMULATED_WALLET"} onChange={() => setMethod("SIMULATED_WALLET")} /> Simulated wallet</label>
      <label>Test result <select value={outcome} onChange={e => setOutcome(e.target.value)}><option value="SUCCESS">Successful payment</option><option value="FAILED">Failed payment</option></select></label>
    </fieldset>
    <h2>Your Booking</h2>
    <dl className="customer-details">
      <dt>Tickets</dt><dd>EGP {booking.ticketSubtotal}</dd>
      <dt>Snacks</dt><dd>EGP {booking.snackSubtotal}</dd>
      <dt>Total</dt><dd><strong>EGP {booking.total}</strong></dd>
    </dl>
    {error && <p role="alert">{error}</p>}
    <div className="customer-actions">
      <button disabled={!pending || busy} onClick={pay}>{busy ? "Confirming…" : "Confirm Booking"}</button>
      {onBack && <button className="nav-secondary" disabled={busy} onClick={onBack}>Back</button>}
    </div>
  </section>;
}
