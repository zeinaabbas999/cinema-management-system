import { useEffect, useId, useState } from "react";
import BookingCancelButton from "../BookingCancelButton";
import { TicketGrid } from "../ETickets";
import StatusBadge from "../components/StatusBadge";
import NotificationsSection from "./NotificationsSection";
import WaitlistPanel from "../WaitlistPanel";
import ReservationCountdown from "../components/ReservationCountdown";
import { useReservationSeconds } from "../components/useReservationSeconds";
import ReleaseReservationButton from "../components/ReleaseReservationButton";
import "./CustomerAccount.css";

const showtimeFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo",
});
const money = new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" });

async function requestAccount(token, path, options) {
  const response = await fetch("/api/account" + path, {
    ...options,
    headers: { Authorization: "Bearer " + token, ...options?.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Could not load your account.");
  return data;
}

function useAccountData(token, path) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    requestAccount(token, path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, attempt, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ path, attempt, error: error.message });
      });
    return () => controller.abort();
  }, [token, path, attempt]);

  return {
    result: result?.path === path && result.attempt === attempt ? result : null,
    retry: () => setAttempt((value) => value + 1),
  };
}

export default function CustomerAccount({ token, onProfileUpdated, onOpenCheckout }) {
  if (!token) return <p>Sign in to view your account and bookings.</p>;
  return <AccountContent key={token} token={token} onProfileUpdated={onProfileUpdated} onOpenCheckout={onOpenCheckout} />;
}

function AccountContent({ token, onProfileUpdated, onOpenCheckout }) {
  const [view, setView] = useState("details");

  return (
    <section>
      <h1>My Account</h1>
      <nav className="account-nav" aria-label="Account">
        <button type="button" aria-current={view === "details" ? "page" : undefined}
          onClick={() => setView("details")}>Account Details</button>
        <button type="button" aria-current={view === "bookings" ? "page" : undefined}
          onClick={() => setView("bookings")}>My Bookings</button>
        <button type="button" aria-current={view === "notifications" ? "page" : undefined}
          onClick={() => setView("notifications")}>Notifications</button>
        <button type="button" aria-current={view === "waitlist" ? "page" : undefined}
          onClick={() => setView("waitlist")}>Waitlist</button>
      </nav>
      {view === "details" ? (
        <AccountDetails token={token} onProfileUpdated={onProfileUpdated} />
      ) : view === "bookings" ? <MyBookings token={token} onOpenCheckout={onOpenCheckout} /> : view === "notifications" ? (
        <NotificationsSection token={token} onOpenWaitlist={() => setView("waitlist")} />
      ) : <WaitlistPanel token={token} onUpdated={result => { if (result.bookingId) onOpenCheckout(result.bookingId); }} />}
    </section>
  );
}

function AccountDetails({ token, onProfileUpdated }) {
  const { result, retry } = useAccountData(token, "");
  return (
    <section>
      <h2>Account Details</h2>
      {!result && <p role="status">Loading account details…</p>}
      {result?.error && <LoadError message={result.error} retry={retry} />}
      {result?.data && <ProfileEditor user={result.data.user} token={token} onProfileUpdated={onProfileUpdated} />}
    </section>
  );
}

function ProfileEditor({ user, token, onProfileUpdated }) {
  const [profile, setProfile] = useState(user);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const changingName = name.trim() !== profile.name;
  const changingEmail = email.trim().toLowerCase() !== profile.email;

  function startEditing() {
    setName(profile.name);
    setEmail(profile.email);
    setError("");
    setMessage("");
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");

    let updated;
    try {
      const data = {};
      if (changingName) data.name = name;
      if (changingEmail) {
        data.email = email;
        data.currentPassword = password;
      }
      ({ user: updated } = await requestAccount(token, "", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }));
      setProfile(updated);
      setEditing(false);
      setMessage("Account details saved.");
    } catch (error) {
      setError(error.message);
    } finally {
      setPassword("");
      setSaving(false);
    }

    if (updated) onProfileUpdated?.(updated);
  }

  return (
    <>
      {editing ? (
        <form onSubmit={save}>
          <fieldset className="customer-fields" disabled={saving}>
            <legend>Edit account details</legend>
            <p><label>Name <input required maxLength={100} autoComplete="name"
              value={name} onChange={(event) => setName(event.target.value)} /></label></p>
            <p><label>Email <input required type="email" maxLength={254} autoComplete="email"
              value={email} onChange={(event) => { setEmail(event.target.value); setPassword(""); }} /></label></p>
            {changingEmail && <p><label>Current password <input required type="password"
              autoComplete="current-password" maxLength={128} value={password}
              onChange={(event) => setPassword(event.target.value)} /></label></p>}
            <div className="customer-actions">
              <button type="submit" disabled={!changingName && !changingEmail}>{saving ? "Saving…" : "Save details"}</button>
              <button type="button" className="nav-secondary" onClick={() => { setPassword(""); setEditing(false); }}>Discard changes</button>
            </div>
          </fieldset>
          {error && <p role="alert">{error}</p>}
        </form>
      ) : (
        <>
          <dl className="customer-details">
            <dt>Name</dt><dd>{profile.name}</dd>
            <dt>Email</dt><dd>{profile.email}</dd>
          </dl>
          <button type="button" onClick={startEditing}>Edit details</button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </>
  );
}

function MyBookings({ token, onOpenCheckout }) {
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState("");
  const { result, retry } = useAccountData(token, "/bookings?page=" + page);
  const data = result?.data;

  return (
    <section>
      <h2>My Bookings</h2>
      {message && <p role="status">{message}</p>}
      {!result && <p role="status">Loading bookings…</p>}
      {result?.error && <LoadError message={result.error} retry={retry} />}
      {data && (
        <>
          {data.bookings.length ? (
            <ul className="customer-card-list">
              {data.bookings.map((booking) => (
                <li key={booking.id}>
                  <article>
                    <header className="booking-card-heading">
                      <h3>{booking.showtime.movie.title}</h3>
                      <StatusBadge status={booking.status} />
                    </header>
                    <dl className="customer-details">
                      <dt>Booking reference</dt><dd>{booking.id}</dd>
                      <dt>Showtime (Cairo time)</dt>
                      <dd>{showtimeFormat.format(new Date(booking.showtime.startTime))}</dd>
                      <dt>Hall</dt><dd>{booking.showtime.hall.name}</dd>
                      <dt>Seats</dt><dd>{booking.bookingSeats.map(({ seat }) => seat.rowLabel + seat.seatNumber).join(", ") || "No seats listed"}</dd>
                      <dt>Total</dt><dd>{money.format(Number(booking.totalAmount))}</dd>
                    </dl>
                    {booking.status === "CONFIRMED" && <BookingTickets bookingId={booking.id} token={token} />}
                    {booking.status === "PENDING" && <PendingBookingActions booking={booking} token={token}
                      onOpenCheckout={onOpenCheckout} onChanged={retry} />}
                    {booking.status === "CONFIRMED" && booking.showtime.status === "SCHEDULED" && (
                      <BookingCancelButton
                        booking={booking}
                        token={token}
                        onCancelled={({ notification }) => {
                          setMessage(notification?.message || "Booking cancelled.");
                          retry();
                        }}
                      />
                    )}
                  </article>
                </li>
              ))}
            </ul>
          ) : <p>{page === 1 ? "You have no bookings yet." : "No bookings on this page."}</p>}
          {(data.total > data.pageSize || page > 1) && (
            <nav className="customer-actions" aria-label="Booking pages">
              <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span> Page {page} </span>
              <button type="button" disabled={page * data.pageSize >= data.total}
                onClick={() => setPage(page + 1)}>Next</button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

function PendingBookingActions({ booking, token, onOpenCheckout, onChanged }) {
  const seconds = useReservationSeconds(booking.holdExpiresAt);
  useEffect(() => {
    if (seconds !== 0) return;
    const timer = setTimeout(onChanged, 0);
    return () => clearTimeout(timer);
  }, [seconds, onChanged]);
  return <>
    <ReservationCountdown seconds={seconds} />
    {seconds > 0 && <div className="customer-actions">
      <button type="button" onClick={() => onOpenCheckout(booking.id)}>Continue to checkout</button>
      <ReleaseReservationButton bookingId={booking.id} token={token} onReleased={onChanged} disabled={booking.paymentBlocksRelease} />
    </div>}
  </>;
}

function BookingTickets({ bookingId, token }) {
  const panelId = useId();
  const [showTickets, setShowTickets] = useState(false);

  return <div className="booking-tickets">
    <button type="button" className="nav-secondary" aria-expanded={showTickets} aria-controls={panelId}
      onClick={() => setShowTickets((showing) => !showing)}>
      {showTickets ? "Hide e-tickets" : "Show e-tickets"}
    </button>
    <div id={panelId} hidden={!showTickets}>
      {showTickets && <BookingTicketContent bookingId={bookingId} token={token} />}
    </div>
  </div>;
}

function BookingTicketContent({ bookingId, token }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadTickets() {
      try {
        const response = await fetch("/api/bookings/" + encodeURIComponent(bookingId) + "/checkout", {
          headers: { Authorization: "Bearer " + token },
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Could not load your e-tickets.");
        const { booking } = await response.json();
        if (!controller.signal.aborted) setResult({ attempt, tickets: booking.tickets });
      } catch {
        if (!controller.signal.aborted) setResult({ attempt, error: "Could not load your e-tickets." });
      }
    }

    loadTickets();
    return () => controller.abort();
  }, [attempt, bookingId, token]);

  if (result?.attempt !== attempt) return <p role="status">Loading e-tickets…</p>;
  if (result.error) return <LoadError message={result.error} retry={() => setAttempt((value) => value + 1)} />;
  if (!result.tickets.length) return <p>No e-tickets are available for this booking.</p>;
  return <TicketGrid tickets={result.tickets} />;
}

function LoadError({ message, retry }) {
  return <><p role="alert">{message}</p><button type="button" onClick={retry}>Retry</button></>;
}
