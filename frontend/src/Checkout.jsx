import { useEffect, useRef, useState } from "react";
import SnackPreOrder from "./snacks/SnackPreOrder";
import ETickets from "./ETickets";
import StatusBadge from "./components/StatusBadge";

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
  const [paymobAvailable, setPaymobAvailable] = useState(false);
  const [paymobSession, setPaymobSession] = useState(null);
  const lock = useRef(false);
  const endpoint = "/api/bookings/" + encodeURIComponent(bookingId) + "/checkout";
  useEffect(() => {
    if (!bookingId || !token) return;
    const controller = new AbortController();
    fetch(endpoint, { headers: { Authorization: "Bearer " + token }, signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message);
        if (!controller.signal.aborted) {
          setBooking(data.booking);
          setPaymobAvailable(data.paymobTestAvailable === true);
        }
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
  async function startPaymobTest() {
    if (lock.current || booking?.status !== "PENDING") return;
    lock.current = true;
    setBusy(true);
    setError("");
    setPaymobSession(null);
    try {
      const response = await fetch(endpoint + "/paymob-test", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setPaymobSession(data);
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!bookingId || !token) return <p>Sign in and select seats to begin checkout.</p>;
  if (!booking) return <section>
    <h1>Checkout</h1>
    <p role={error ? "alert" : "status"}>{error || "Loading booking…"}</p>
    {error && <button type="button" onClick={() => { setError(""); setRefresh(x => x + 1); }}>Retry</button>}
  </section>;
  if (booking.status === "CONFIRMED") return <ETickets booking={booking} onBack={onBack} />;
  const pending = booking.status === "PENDING";
  function editSeats() {
    const search = new URLSearchParams({ booking: booking.id, movie: booking.movieId });
    const path = "/showtimes/" + encodeURIComponent(booking.showtimeId) + "/seats?" + search;
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.scrollTo(0, 0);
  }
  return <section>
    <h1>Checkout</h1>
    <div className="checkout-layout">
      <div className="checkout-options">
        <section>
          <h2>Booking details</h2>
          <dl className="customer-details">
            <dt>Movie</dt><dd>{booking.movie}</dd>
            <dt>Hall</dt><dd>{booking.hall}</dd>
            <dt>Showtime (Cairo time)</dt><dd>{new Date(booking.startTime).toLocaleString("en-GB", { timeZone: "Africa/Cairo" })}</dd>
            <dt>Seats</dt><dd>{booking.seats.join(", ")}</dd>
            <dt>Status</dt><dd><StatusBadge status={booking.status} /></dd>
            {pending && booking.holdExpiresAt && <>
              <dt>Hold expires</dt><dd>{new Date(booking.holdExpiresAt).toLocaleString("en-GB", { timeZone: "Africa/Cairo" })}</dd>
            </>}
          </dl>
        </section>
        {pending && <fieldset className="checkout-snacks" aria-label="Optional snacks" disabled={busy}>
          <SnackPreOrder bookingId={bookingId} token={token} onOrderSaved={() => { setPaymobSession(null); setRefresh(x => x + 1); }} />
        </fieldset>}
        <section>
          <h2>Payment method</h2>
          <fieldset className="customer-fields" disabled={!pending || busy}>
            <legend>Simulated payment only</legend>
              <div className="payment-methods">
                <label><input type="radio" name="method" checked={method === "SIMULATED_CARD"} onChange={() => setMethod("SIMULATED_CARD")} /> Simulated card</label>
                <label><input type="radio" name="method" checked={method === "SIMULATED_WALLET"} onChange={() => setMethod("SIMULATED_WALLET")} /> Simulated wallet</label>
              </div>
            <label>Payment outcome <select value={outcome} onChange={e => setOutcome(e.target.value)}><option value="SUCCESS">Successful payment</option><option value="FAILED">Failed payment</option></select></label>
          </fieldset>
        </section>
      </div>
      <section className="checkout-summary" aria-labelledby="checkout-summary-heading">
        <h2 id="checkout-summary-heading">Booking summary</h2>
        <dl className="customer-details">
          <dt>Tickets</dt><dd>EGP {booking.ticketSubtotal}</dd>
          <dt>Snacks</dt><dd>EGP {booking.snackSubtotal}</dd>
          <dt>Total</dt><dd><strong>EGP {booking.total}</strong></dd>
        </dl>
        {error && <p role="alert">{error}</p>}
        {pending && <p className="checkout-payment-note">Simulated payment. You won’t be charged.</p>}
        {pending && paymobAvailable && <section>
          <h3>Paymob Test</h3>
          <p>After paying in the Paymob tab, return here and check your booking status.</p>
          <button type="button" disabled={busy} onClick={startPaymobTest}>Prepare Paymob checkout</button>
          {paymobSession && <p>
            <a href={paymobSession.checkoutUrl} target="_blank" rel="noopener noreferrer">
              Pay EGP {paymobSession.total} with Paymob Test (opens in a new tab)
            </a>
          </p>}
          {paymobSession && <button type="button" onClick={() => setRefresh(value => value + 1)}>Check payment status</button>}
        </section>}
        <div className="customer-actions">
          <button type="button" disabled={!pending || busy} onClick={pay}>{busy ? "Confirming…" : "Confirm booking"}</button>
          {pending && <button type="button" className="nav-secondary" disabled={busy} onClick={editSeats}>Edit seats</button>}
        </div>
      </section>
    </div>
  </section>;
}
