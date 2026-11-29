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
    <p>{booking.movie} · {booking.hall}</p>
    <p>{new Date(booking.startTime).toLocaleString("en-GB", { timeZone: "Africa/Cairo" })}</p>
    <p>Seats: {booking.seats.join(", ")}</p>
    <p>Status: {booking.status}</p>
    {pending && booking.holdExpiresAt && <p>Hold expires: {new Date(booking.holdExpiresAt).toLocaleString("en-GB", { timeZone: "Africa/Cairo" })}</p>}
    {pending && <fieldset disabled={busy}><legend>Optional snacks</legend><SnackPreOrder bookingId={bookingId} token={token} onOrderSaved={() => setRefresh(x => x + 1)} /></fieldset>}
    <h2>Payment Method</h2>
    <fieldset disabled={!pending || busy}>
      <legend>Simulated payment only</legend>
      <label><input type="radio" name="method" checked={method === "SIMULATED_CARD"} onChange={() => setMethod("SIMULATED_CARD")} /> Simulated card</label>
      <label><input type="radio" name="method" checked={method === "SIMULATED_WALLET"} onChange={() => setMethod("SIMULATED_WALLET")} /> Simulated wallet</label>
      <label>Test result <select value={outcome} onChange={e => setOutcome(e.target.value)}><option value="SUCCESS">Successful payment</option><option value="FAILED">Failed payment</option></select></label>
    </fieldset>
    <h2>Your Booking</h2>
    <p>Tickets: EGP {booking.ticketSubtotal}</p><p>Snacks: EGP {booking.snackSubtotal}</p><p>Total: EGP {booking.total}</p>
    {error && <p role="alert">{error}</p>}
    <button disabled={!pending || busy} onClick={pay}>{busy ? "Confirming…" : "Confirm Booking"}</button>
    {onBack && <button disabled={busy} onClick={onBack}>Back</button>}
  </section>;
}
