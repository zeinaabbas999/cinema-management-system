import { useEffect, useRef, useState } from "react";
import SnackPreOrder from "./snacks/SnackPreOrder";
import ETickets from "./ETickets";
import StatusBadge from "./components/StatusBadge";
import ReservationCountdown from "./components/ReservationCountdown";
import { useReservationSeconds } from "./components/useReservationSeconds";
import ReleaseReservationButton from "./components/ReleaseReservationButton";

export default function Checkout({ bookingId, token, onBack }) {
  return <CheckoutContent key={bookingId + ":" + token} bookingId={bookingId} token={token} onBack={onBack} />;
}
function CheckoutContent({ bookingId, token, onBack }) {
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [paymobAvailable, setPaymobAvailable] = useState(false);
  const [paymobSession, setPaymobSession] = useState(null);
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
  const pending = booking.status === "PENDING" && seconds !== 0;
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
    {booking.status === "PENDING" && <ReservationCountdown seconds={seconds} />}
    {(booking.status === "EXPIRED" || seconds === 0) && (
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
        {pending && <fieldset className="checkout-snacks" aria-label="Optional snacks" disabled={busy}>
          <SnackPreOrder bookingId={bookingId} token={token} onOrderSaved={() => { setPaymobSession(null); setRefresh(x => x + 1); }} />
        </fieldset>}
      </div>
      <section className="checkout-summary" aria-labelledby="checkout-summary-heading">
        <h2 id="checkout-summary-heading">Booking summary</h2>
        <dl className="customer-details">
          <dt>Tickets</dt><dd>EGP {booking.ticketSubtotal}</dd>
          <dt>Snacks</dt><dd>EGP {booking.snackSubtotal}</dd>
          <dt>Total</dt><dd><strong>EGP {booking.total}</strong></dd>
        </dl>
        {error && <p role="alert">{error}</p>}
        {pending && !paymobAvailable && <p role="status">Paymob checkout is currently unavailable.</p>}
        {pending && paymobAvailable && <section>
          <button type="button" disabled={busy} onClick={startPaymobTest}>Prepare Paymob checkout</button>
          {paymobSession && <p>
            <a href={paymobSession.checkoutUrl} target="_blank" rel="noopener noreferrer">
              Pay EGP {paymobSession.total} with Paymob Test (opens in a new tab)
            </a>
          </p>}
          {paymobSession && <>
            <p>After completing the test payment, return here to check your booking status.</p>
            <button type="button" onClick={() => setRefresh(value => value + 1)}>Check payment status</button>
          </>}
        </section>}
        <div className="customer-actions">
          {pending && <>
            <button type="button" className="nav-secondary" disabled={busy} onClick={() => editSeats()}>Edit seats</button>
            <ReleaseReservationButton bookingId={bookingId} token={token} disabled={busy} onReleased={() => editSeats(true)} />
          </>}
        </div>
      </section>
    </div>
  </section>;
}
