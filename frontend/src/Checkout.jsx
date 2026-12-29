import { Fragment, useEffect, useRef, useState } from "react";
import SnackPreOrder from "./snacks/SnackPreOrder";
import ETickets from "./ETickets";
import StatusBadge from "./components/StatusBadge";
import ReservationCountdown from "./components/ReservationCountdown";
import { useReservationSeconds } from "./components/useReservationSeconds";
import ReleaseReservationButton from "./components/ReleaseReservationButton";
import { compareSnackNames } from "./snacks/snackCatalog";
import { useDialog } from "./components/dialogContext";
import "./components/CounterPayment.css";
import "./components/CheckoutTimer.css";
import "./components/BookingActions.css";

export default function Checkout({ bookingId, token, role, onBack }) {
  return <CheckoutContent key={bookingId + ":" + token} bookingId={bookingId} token={token} role={role} onBack={onBack} />;
}

function savedPayment(bookingId, value) {
  const key = `cnc-paymob-${bookingId}`;
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else if (value !== undefined) window.sessionStorage.setItem(key, JSON.stringify(value));
    else return JSON.parse(window.sessionStorage.getItem(key));
  } catch { /* Storage can be disabled. */ }
  return null;
}

function CheckoutContent({ bookingId, token, role, onBack }) {
  const showDialog = useDialog();
  const staff = role === "STAFF";
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [paymobAvailable, setPaymobAvailable] = useState(false);
  const [counterAvailable, setCounterAvailable] = useState(false);
  const [counterMethod, setCounterMethod] = useState("CASH");
  const [paymobSession, setPaymobSession] = useState(() => savedPayment(bookingId));
  const [snacksDirty, setSnacksDirty] = useState(false);
  const [quoteRefreshing, setQuoteRefreshing] = useState(false);
  const lock = useRef(false);
  const endpoint = "/api/bookings/" + encodeURIComponent(bookingId) + "/checkout";
  const seconds = useReservationSeconds(booking?.status === "PENDING" ? booking.holdExpiresAt : null);

  useEffect(() => {
    if (seconds !== 0) return;
    const timer = setTimeout(() => setRefresh(value => value + 1), 0);
    return () => clearTimeout(timer);
  }, [seconds]);
  useEffect(() => {
    if (!bookingId || !token) return;
    const controller = new AbortController();
    let poll;
    fetch(endpoint, { headers: { Authorization: "Bearer " + token }, signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message);
        if (!controller.signal.aborted) {
          setBooking(data.booking);
          setPaymobAvailable(data.paymobTestAvailable === true);
          setCounterAvailable(data.staffCounterAvailable === true);
          setQuoteRefreshing(false);
          setError("");
          if (data.booking.status === "PENDING" && data.booking.paymentStatus === "PENDING") {
            poll = setTimeout(() => setRefresh(value => value + 1), 3000);
          } else {
            savedPayment(bookingId, null);
            setPaymobSession(null);
          }
        }
      }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => { controller.abort(); clearTimeout(poll); };
  }, [endpoint, bookingId, token, refresh]);
  async function startPaymobTest() {
    if (lock.current || snacksDirty || quoteRefreshing || booking?.status !== "PENDING" || seconds === 0 || ["PENDING", "SUCCESS"].includes(booking.paymentStatus)) return;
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
      savedPayment(bookingId, data);
      setPaymobSession(data);
      setBooking(current => ({ ...current, paymentStatus: "PENDING", holdExpiresAt: data.holdExpiresAt }));
      window.location.assign(data.checkoutUrl);
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function recordCounterPayment(outcome) {
    if (lock.current || snacksDirty || quoteRefreshing || booking?.status !== "PENDING" || seconds === 0 || !counterAvailable || ["PENDING", "SUCCESS"].includes(booking.paymentStatus)) return;
    const method = counterMethod;
    const confirmed = await showDialog({ title: method === "CASH" ? "Confirm cash payment?" : outcome === "SUCCESS" ? "Record card approval?" : "Record card decline?", message: `EGP ${booking.total}. ${method === "CASH" ? "Confirm cash received at the counter." : "Record the simulated terminal result. No card details or real payment are collected."}`, confirmLabel: method === "CASH" ? "Confirm cash" : outcome === "SUCCESS" ? "Record approval" : "Record decline" });
    if (!confirmed || lock.current) return;
    lock.current = true;
    setBusy(true); setError("");
    try {
      const response = await fetch(endpoint + "/counter-payment", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ method, outcome, confirmed: true, expectedTotal: booking.total }) });
      const data = await response.json();
      if (data.booking) setBooking(data.booking);
      if (!response.ok) throw new Error(data.message || "Could not record counter payment.");
    } catch (error) { setError(error.message); }
    finally { lock.current = false; setBusy(false); }
  }
  if (!bookingId || !token) return <p>Sign in and select seats to begin checkout.</p>;
  if (!booking) return <section>
    <h1>Checkout</h1>
    <p role={error ? "alert" : "status"}>{error || "Loading booking…"}</p>
    {error && <button type="button" onClick={() => { setError(""); setRefresh(x => x + 1); }}>Retry</button>}
  </section>;
  if (booking.status === "CONFIRMED") return <ETickets booking={booking} onBack={onBack} printable={staff && Boolean(booking.paymentMethod)} />;
  const pending = booking.status === "PENDING" && seconds !== 0;
  const paymentInProgress = booking.paymentStatus === "PENDING";
  const paymentRequiresReview = booking.paymentStatus === "SUCCESS" && booking.status !== "CONFIRMED";
  function editSeats(fresh = false) {
    const search = new URLSearchParams({ movie: booking.movieId });
    if (!fresh) search.set("booking", booking.id);
    const path = "/showtimes/" + encodeURIComponent(booking.showtimeId) + "/seats?" + search;
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.scrollTo(0, 0);
  }
  return <section>
    <h1>Checkout</h1>
    {booking.status === "PENDING" && <div className="checkout-hold-timer"><ReservationCountdown seconds={seconds} /></div>}
    {booking.status === "PENDING" && paymentInProgress && <p role="status">Your seats are protected during payment verification for up to two additional minutes, or until showtime begins.</p>}
    {(booking.status === "EXPIRED" || seconds === 0) && !paymentRequiresReview && (
      <><p role="status">Your seats have been released. Select seats again to make a new booking.</p>
        <button type="button" onClick={() => editSeats(true)}>Select seats again</button></>
    )}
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
        {pending && <fieldset className="checkout-snacks" aria-label="Optional snacks" disabled={busy || paymentInProgress || paymentRequiresReview}>
          <SnackPreOrder bookingId={bookingId} token={token} onDraftChange={setSnacksDirty} onOrderSaved={() => {
            setPaymobSession(null); setSnacksDirty(false); setQuoteRefreshing(true); setRefresh(x => x + 1);
          }} />
        </fieldset>}
      </div>
      <section className="checkout-summary" aria-labelledby="checkout-summary-heading">
        <h2 id="checkout-summary-heading">Booking summary</h2>
        <dl className="customer-details">
          <dt>Tickets ({booking.seats.length})</dt><dd>EGP {booking.ticketSubtotal}</dd>
          {[...(booking.snacks ?? [])].sort((a, b) => compareSnackNames(a.name, b.name)).map((snack, index) => (
            <Fragment key={`${snack.name}-${index}`}>
              <dt className="checkout-snack-summary-line">{snack.quantity} × {snack.name}</dt><dd className="checkout-snack-summary-line">EGP {(Math.round(Number(snack.unitPrice) * 100) * snack.quantity / 100).toFixed(2)}</dd>
            </Fragment>
          ))}
          <dt>Snack subtotal</dt><dd>EGP {booking.snackSubtotal}</dd>
          <dt>Total</dt><dd><strong>EGP {booking.total}</strong></dd>
        </dl>
        {error && <p role="alert">{error}</p>}
        {booking.paymentStatus === "FAILED" && pending && <p role="status">{staff ? "Card payment was declined. Try again or choose cash before the reservation expires." : "Payment was declined. You can try another card before your reservation expires."}</p>}
        {paymentRequiresReview && <p role="alert">Payment was received but the booking could not be confirmed. Contact customer service with booking reference {booking.id}.</p>}
        {pending && paymentInProgress && <section className="checkout-payment-actions">
          <p role="status">Waiting for payment verification. This page updates automatically.</p>
          {paymobSession && <a href={paymobSession.checkoutUrl}>Return to Paymob Test payment</a>}
          {error && <button type="button" onClick={() => setRefresh(value => value + 1)}>Retry status check</button>}
        </section>}
        {!staff && pending && !paymobAvailable && <p role="status">Paymob checkout is currently unavailable.</p>}
        {!staff && pending && paymobAvailable && !paymentInProgress && !paymentRequiresReview && <section className="checkout-payment-actions">
          <button type="button" disabled={busy || seconds < 60 || snacksDirty || quoteRefreshing} onClick={startPaymobTest}>
            {busy ? "Opening checkout…" : booking.paymentStatus === "FAILED" ? "Retry payment" : "Pay with Paymob Test"}
          </button>
          {seconds < 60 && <p>At least one minute must remain to start payment.</p>}
          {snacksDirty && <p>Save your snack selection before continuing to payment.</p>}
          {quoteRefreshing && <button type="button" onClick={() => setRefresh(value => value + 1)}>Refresh booking total</button>}
        </section>}
        {staff && pending && !paymentInProgress && !paymentRequiresReview && (counterAvailable ? <section className="counter-payment">
          <h3>Counter payment</h3>
          <label>Payment method <select value={counterMethod} disabled={busy} onChange={event => setCounterMethod(event.target.value)}><option value="CASH">Cash</option><option value="CARD">Card terminal</option></select></label>
          <div className="customer-actions">
            <button type="button" disabled={busy || snacksDirty || quoteRefreshing} onClick={() => recordCounterPayment("SUCCESS")}>{busy ? "Saving…" : counterMethod === "CASH" ? "Confirm cash payment" : "Record card approval"}</button>
            {counterMethod === "CARD" && <button type="button" className="nav-secondary" disabled={busy || snacksDirty || quoteRefreshing} onClick={() => recordCounterPayment("FAILED")}>Record card decline</button>}
          </div>
          {counterMethod === "CARD" && <p>Simulated terminal. No card details are required.</p>}
          {snacksDirty && <p>Save your snack selection before recording payment.</p>}
          {quoteRefreshing && <button type="button" onClick={() => setRefresh(value => value + 1)}>Refresh booking total</button>}
        </section> : <p role="status">Counter payment is available for walk-in reservations only.</p>)}
        <div className="customer-actions">
          {pending && <>
            <button type="button" className="nav-secondary" disabled={busy || paymentInProgress || paymentRequiresReview} onClick={() => editSeats()}>Edit seats</button>
            <ReleaseReservationButton bookingId={bookingId} token={token} disabled={busy || paymentInProgress || paymentRequiresReview} onReleased={onBack} />
          </>}
          {!pending && <button type="button" className="nav-secondary" onClick={onBack}>Back to movies</button>}
        </div>
      </section>
    </div>
  </section>;
}
