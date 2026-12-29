import { useEffect, useRef, useState } from "react";
import TableRegion from "../components/TableRegion";
import StatusBadge from "../components/StatusBadge";
import "./AdminRefinements.css";
import { useDialog } from "../components/dialogContext";
import ReleaseReservationButton from "../components/ReleaseReservationButton";
import ReservationCountdown from "../components/ReservationCountdown";

const money = new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" });
const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" });
const states = ["PENDING", "CONFIRMED", "CANCELLED", "EXPIRED"];
const seats = booking => booking.bookingSeats.map(s => s.seat.rowLabel + s.seat.seatNumber).join(", ") || "—";
async function request(path, token, options = {}) {
  const r = await fetch(path, { ...options, headers: { Authorization: "Bearer " + token, ...options.headers } });
  const data = await r.json();
  if (!r.ok) throw new Error(data.message || "Could not complete request.");
  return data;
}
export default function AdminBookingManagement({ token, role, showtimeId = "", onNavigate, onStartBooking, onOpenCheckout }) {
  return <BookingManagement key={token ?? ""} token={token} role={role} showtimeId={showtimeId} onNavigate={onNavigate} onStartBooking={onStartBooking} onOpenCheckout={onOpenCheckout} />;
}
function BookingManagement({ token, role, showtimeId, onNavigate, onStartBooking, onOpenCheckout }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [date, setDate] = useState("");
  const [payment, setPayment] = useState("");
  const [query, setQuery] = useState({ search: "", status: "", date: "", payment: "", page: 1 });
  const [result, setResult] = useState(null);
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    request("/api/admin/bookings?" + new URLSearchParams({ ...query, showtimeId }), token, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setResult({ query, reload, data }); })
      .catch(error => { if (!controller.signal.aborted) setResult({ query, reload, error: error.message }); });
    return () => controller.abort();
  }, [query, reload, token, showtimeId]);
  if (!token) return <p>Sign in with an authorized staff account.</p>;
  const current = result?.query === query && result.reload === reload ? result : null;
  const page = current?.data;
  function apply(e) { e.preventDefault(); setSelectedId(null); setQuery({ search, status, date, payment, page: 1 }); }
  function changePage(n) { setSelectedId(null); setQuery(q => ({ ...q, page: n })); }
  return <section>
    <header className="admin-page-heading"><h1>Booking Management</h1>{role === "STAFF" && <button type="button" className="admin-primary" onClick={onStartBooking}>Create walk-in booking</button>}</header>
    {showtimeId && <div className="admin-panel-heading">
      <p>{page?.screening ? `${page.screening.movie.title} · ${page.screening.hall.name} · ${dateTime.format(new Date(page.screening.startTime))} (Cairo time)` : "Selected screening"}</p>
      <button type="button" onClick={() => onNavigate?.("bookings")}>View all bookings</button>
    </div>}
    <form className="booking-filters" onSubmit={apply}>
      <label>Search bookings <input value={search} maxLength={254} onChange={e => setSearch(e.target.value)} placeholder="Booking ID, customer or movie" /></label>
      <label>Status <select value={status} onChange={e => setStatus(e.target.value)}><option value="">{payment === "REVIEW" ? "All statuses (including expired)" : "All except expired"}</option><option value="ALL">All bookings</option>{states.map(s => <option key={s}>{s}</option>)}</select></label>
      <label>Showtime date <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>Payment status <select value={payment} onChange={e => setPayment(e.target.value)}><option value="">All payments</option><option value="REVIEW">Requires review</option><option value="PENDING">Pending</option><option value="SUCCESS">Successful</option><option value="FAILED">Failed</option><option value="REFUNDED">Refunded</option><option value="NONE">No payment</option></select></label>
      <div className="admin-actions">
        <button type="submit">Apply filters</button>
        <button type="button" onClick={() => { setSearch(""); setStatus(""); setDate(""); setPayment(""); setSelectedId(null); setQuery({ search: "", status: "", date: "", payment: "", page: 1 }); }}>Clear filters</button>
      </div>
    </form>
    {notice && <p role="status">{notice}</p>}
    {!current && <p role="status">Loading bookings…</p>}
    {current?.error && <><p role="alert">{current.error}</p><button type="button" onClick={() => setReload(n => n + 1)}>Retry</button></>}
    {page && <>
      <p>{page.total} bookings</p>
      {!page.bookings.length ? <p>No matching bookings.</p> : <TableRegion label="Bookings"><table><thead><tr>
        {["Booking ID", "Customer", "Movie", "Showtime", "Seats", "Total", "Status", "Payment", "Actions"].map(x => <th scope="col" key={x}>{x}</th>)}
      </tr></thead><tbody>{page.bookings.map(b => <tr key={b.id}>
        <td><span className="table-reference" title={b.id}>{b.id}</span></td><td>{b.walkIn ? "Walk-in" : b.user.name}</td><td>{b.showtime.movie.title}</td><td>{dateTime.format(new Date(b.showtime.startTime))}</td><td>{seats(b)}</td><td className="table-amount">{money.format(Number(b.totalAmount))}</td><td><StatusBadge status={b.status} /></td><td>{b.paymentRequiresReview ? <strong>Review required</strong> : b.payments.map(p => ["CASH", "CARD"].includes(p.method) ? `${p.method === "CASH" ? "Cash" : "Card"} · ${p.status}` : p.status).join(", ") || "No payment"}</td><td><button type="button" onClick={() => setSelectedId(b.id)}>View details</button></td>
      </tr>)}</tbody></table></TableRegion>}
      <nav className="admin-pagination" aria-label="Booking pages">
        <button type="button" disabled={query.page <= 1} onClick={() => changePage(query.page - 1)}>Previous</button>
        <span>Page {query.page} of {Math.max(1, Math.ceil(page.total / page.pageSize))}</span>
        <button type="button" disabled={query.page * page.pageSize >= page.total} onClick={() => changePage(query.page + 1)}>Next</button>
      </nav>
    </>}
    {selectedId && <BookingDetails key={selectedId} bookingId={selectedId} token={token} role={role} onOpenCheckout={onOpenCheckout} onClose={() => setSelectedId(null)} onChanged={() => setReload(n => n + 1)} onReleased={() => { setSelectedId(null); setNotice("Reservation released."); setReload(n => n + 1); }} />}
  </section>;
}
function BookingDetails({ bookingId, token, role, onOpenCheckout, onClose, onChanged, onReleased }) {
  const showDialog = useDialog();
  const [booking, setBooking] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    request("/api/admin/bookings/" + encodeURIComponent(bookingId), token, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setBooking(data.booking); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [bookingId, token]);
  async function cancel() {
    if (busy) return;
    if (!await showDialog({ title: "Cancel this booking?", message: "This will release its seats and notify the customer.", confirmLabel: "Confirm cancellation", cancelLabel: "Keep booking" })) return;
    setBusy(true); setError("");
    try {
      await request("/api/bookings/" + encodeURIComponent(bookingId) + "/cancel", token, { method: "POST" });
      setMessage("Booking cancelled.");
      onChanged();
      const data = await request("/api/admin/bookings/" + encodeURIComponent(bookingId), token);
      setBooking(data.booking);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function review(action, paymentId) {
    if (busy) return;
    const warning = action === "CONFIRM" ? "Confirm only after reviewing the verified payment and original booking selection." : action === "DENY" ? "Deny this booking, release its remaining seats and notify the customer. The payment will remain flagged until its refund is recorded." : "Record this refund only after confirming it was processed in Paymob Test. This button does not initiate a refund.";
    const title = action === "CONFIRM" ? "Confirm booking" : action === "DENY" ? "Deny booking" : "Record verified refund";
    const reason = await showDialog({ title, message: warning, input: { label: "Reason for this decision", multiline: true }, confirmLabel: title });
    if (!reason?.trim()) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await request(`/api/admin/bookings/${encodeURIComponent(bookingId)}/review`, token, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, reason: reason.trim(), confirmed: true, paymentId }) });
      setMessage(result.message);
      onChanged();
      const data = await request("/api/admin/bookings/" + encodeURIComponent(bookingId), token);
      setBooking(data.booking);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  const seconds = booking?.status === "PENDING" && booking.holdExpiresAt ? Math.max(0, Math.ceil((new Date(booking.holdExpiresAt).getTime() - now) / 1000)) : null;
  const ownWalkInHold = booking?.canOpenCheckout && booking.status === "PENDING";
  const paymentBlocksRelease = booking?.payments.some(payment => ["PENDING", "SUCCESS"].includes(payment.status));
  const canCancel = booking && !ownWalkInHold && !booking.paymentRequiresReview && ["PENDING", "CONFIRMED"].includes(booking.status) && booking.showtime.status === "SCHEDULED" && new Date(booking.showtime.startTime).getTime() - now >= 24 * 60 * 60 * 1000;
  return <section className="admin-panel admin-booking-details" aria-labelledby="admin-booking-details">
    <div className="admin-panel-heading">
      <h2 id="admin-booking-details" tabIndex={-1} ref={heading}>Booking details</h2>
      <button type="button" onClick={onClose} disabled={busy}>Close details</button>
    </div>
    {!booking && !error && <p role="status">Loading booking…</p>}
    {booking && <>
      <dl className="admin-details"><dt>Reference</dt><dd>{booking.id}</dd><dt>{booking.walkIn ? "Recorded by" : "Customer"}</dt><dd>{booking.user.name} {booking.walkIn ? "(Walk-in booking)" : `(${booking.user.email})`}</dd><dt>Movie and hall</dt><dd>{booking.showtime.movie.title} · {booking.showtime.hall.name}</dd><dt>Showtime</dt><dd>{dateTime.format(new Date(booking.showtime.startTime))}</dd><dt>Seats</dt><dd>{seats(booking)}</dd><dt>Total</dt><dd>{money.format(Number(booking.totalAmount))}</dd><dt>Status</dt><dd><StatusBadge status={booking.status} /></dd></dl>
      <h3>Payments</h3>
      {booking.paymentRequiresReview && <p role="alert">{booking.status === "CONFIRMED" ? "More than one successful payment was recorded for this booking." : "Paymob reported a successful payment, but this booking was not confirmed."} Review the payment in Paymob Test before taking further action.</p>}
      {role === "ADMIN" && booking.paymentRequiresReview && ["PENDING", "EXPIRED"].includes(booking.status) && <div className="admin-actions">
        <button type="button" disabled={busy} onClick={() => review("CONFIRM")}>Confirm booking</button>
        <button type="button" className="admin-danger" disabled={busy} onClick={() => review("DENY")}>Deny booking</button>
      </div>}
      {!booking.payments.length ? <p>No payments recorded.</p> : <ul>{booking.payments.map(p => <li key={p.id}>
        {p.status} · {p.method === "CASH" ? "Cash" : p.method === "CARD" ? "Card" : p.method} · {money.format(Number(p.amount))}
        {p.paymobOrderId && <><br />Paymob order: {p.paymobOrderId}</>}
        {p.paymobTransactionId && <><br />Paymob transaction: {p.paymobTransactionId}</>}
        {role === "ADMIN" && booking.paymentRequiresReview && ["CONFIRMED", "CANCELLED"].includes(booking.status) && p.method === "PAYMOB_CARD" && p.status === "SUCCESS" && p.paymobTransactionId && <div><button type="button" disabled={busy} onClick={() => review("RECORD_REFUND", p.id)}>Record verified refund</button></div>}
      </li>)}</ul>}
      {ownWalkInHold && <ReservationCountdown seconds={seconds} />}
      {ownWalkInHold && seconds > 0 && <div className="admin-actions">
        <button type="button" disabled={busy} onClick={() => onOpenCheckout?.(booking.id)}>Continue checkout</button>
        <ReleaseReservationButton bookingId={booking.id} token={token} disabled={busy || paymentBlocksRelease} onReleased={onReleased} />
      </div>}
      {booking.canOpenCheckout && booking.status === "CONFIRMED" && <div className="admin-actions"><button type="button" disabled={busy} onClick={() => onOpenCheckout?.(booking.id)}>View / print tickets</button></div>}
      {canCancel && <button type="button" disabled={busy} onClick={cancel}>Cancel booking</button>}
      {!canCancel && !ownWalkInHold && <p>Cancellation is unavailable for this booking under the current rules.</p>}
    </>}
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}
