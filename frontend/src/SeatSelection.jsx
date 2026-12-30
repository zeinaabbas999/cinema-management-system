import { lazy, Suspense, useEffect, useRef, useState } from "react";
import WaitlistPanel from "./WaitlistPanel";
import ReservationCountdown from "./components/ReservationCountdown";
import { useReservationSeconds } from "./components/useReservationSeconds";
import { useDialog } from "./components/dialogContext";
import "./seat3d/SeatAuditorium3D.css";
import AuditoriumBoundary from "./seat3d/AuditoriumBoundary";
import { createSeatGrid } from "./seat3d/auditoriumLayout";

const loadAuditorium = () => import("./seat3d/SeatAuditorium3D");
const SeatAuditorium3D = lazy(loadAuditorium);
function prepareAuditorium() { loadAuditorium().catch(() => {}); }

const priceLabel = new Intl.NumberFormat("en-EG", {
  style: "currency",
  currency: "EGP",
});
const showtimeLabel = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "full",
  timeStyle: "short",
  timeZone: "Africa/Cairo",
});

// Explicit, display-only fixture for local development.
const previewData = {
  showtime: {
    movieTitle: "Test Movie",
    hallName: "Hall 1",
    basePrice: "130.00",
  },
  seats: ["A", "B", "C", "D"].flatMap((rowLabel) =>
    Array.from({ length: 8 }, (_, index) => {
      const seatNumber = index + 1;
      const id = rowLabel + seatNumber;
      return {
        id,
        rowLabel,
        seatNumber,
        available: !["B3", "B4", "D7"].includes(id),
      };
    })
  ),
};

export default function SeatSelection({ showtimeId, token, role, onBack, onBookingCreated, preview = false }) {
  const bookingId = new URLSearchParams(window.location.search).get("booking");
  return (
    <SeatSelectionContent
      key={preview ? "preview" : "showtime:" + (showtimeId ?? "") + ":" + (bookingId ?? "")}
      showtimeId={showtimeId}
      bookingId={bookingId}
      onBack={onBack}
      token={token}
      role={role}
      onBookingCreated={onBookingCreated}
      preview={preview}
    />
  );
}

function SeatSelectionContent({ showtimeId, bookingId, token, role, onBack, onBookingCreated, preview }) {
  const showDialog = useDialog();
  const [result, setResult] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [attempt, setAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState("");
  const [booking, setBooking] = useState(null);
  const [seatView, setSeatView] = useState("2d");
  const submission = useRef(false);

  useEffect(() => {
    if (preview || !showtimeId) return;

    const controller = new AbortController();
    async function loadSeats() {
      try {
        const response = await fetch(
          "/api/bookings/showtimes/" + encodeURIComponent(showtimeId) + "/seats" +
            (bookingId ? "?" + new URLSearchParams({ bookingId }) : ""),
          { signal: controller.signal, headers: token ? { Authorization: "Bearer " + token } : {} }
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load seats.");
        if (!controller.signal.aborted) {
          setSelectedSeats(data.seats.filter(seat => seat.held).map(seat => seat.id));
          setResult({ data });
        }
      } catch (error) {
        if (!controller.signal.aborted) setResult({ error: error.message });
      }
    }
    loadSeats();
    return () => controller.abort();
  }, [showtimeId, bookingId, token, preview, attempt]);

  function retry() {
    setResult(null);
    setSelectedSeats([]);
    setAttempt((current) => current + 1);
  }

  function chooseSeatsAgain() {
    const url = new URL(window.location.href);
    url.searchParams.delete("booking");
    window.history.replaceState(window.history.state, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
    retry();
  }

  function toggleSeat(seat) {
    if (!seat.available || submission.current || booking || data?.hold?.editBlockedReason) return;
    setSelectedSeats((current) =>
      current.includes(seat.id)
        ? current.filter((id) => id !== seat.id)
        : [...current, seat.id]
    );
  }

  const data = preview ? previewData : result?.data;
  const seats = data?.seats ?? [];
  const seatGrid = createSeatGrid(seats);
  const selection = seats.filter((seat) => seat.available && selectedSeats.includes(seat.id));
  const hold = data?.hold;
  const seconds = useReservationSeconds(hold?.expiresAt);
  const expired = seconds === 0;
  const ticketTotal = selection.reduce((sum, seat) => sum + Number(seat.price ?? data.showtime.basePrice), 0);
  const total = ticketTotal + Number(hold?.snackTotal ?? 0);

  async function changeShowtime() {
    if (submission.current) return;
    if (!hold || expired) { onBack(); return; }
    if (hold.editBlockedReason || !await showDialog({ title: "Change showtime?", message: "Your reserved seats and saved snacks will be released.", confirmLabel: "Change showtime", cancelLabel: "Keep reservation" })) return;
    submission.current = true;
    setSubmitting(true);
    setBookingError("");
    try {
      const response = await fetch(`/api/bookings/${encodeURIComponent(hold.id)}/release`, {
        method: "POST", headers: { Authorization: "Bearer " + token },
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not release your reservation.");
      onBack();
    } catch (error) {
      setBookingError(error.message);
    } finally {
      submission.current = false;
      setSubmitting(false);
    }
  }

  async function createBooking() {
    if (preview || !token || !showtimeId || !selection.length || submission.current || booking || hold?.editBlockedReason || expired) return;
    submission.current = true;
    setSubmitting(true);
    setBookingError("");
    let created;
    try {
      const response = await fetch(hold ? "/api/bookings/" + encodeURIComponent(hold.id) + "/seats" : "/api/bookings", {
        method: hold ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({ showtimeId, seatIds: selection.map((seat) => seat.id) }),
      });
      const payload = await response.json();
      if (!response.ok) {
        if (response.status === 409) retry();
        throw new Error(payload.message || "Could not reserve seats.");
      }
      created = payload.booking;
      setBooking(created);
    } catch (error) {
      setBookingError(error.message);
    } finally {
      submission.current = false;
      setSubmitting(false);
    }
    if (created && onBookingCreated) {
      const seatPage = new URL(window.location.href);
      seatPage.searchParams.set("booking", created.id);
      window.history.replaceState(window.history.state, "", seatPage);
      onBookingCreated(created);
    }
  }

  return (
    <section>
      {onBack && <button type="button" onClick={changeShowtime} disabled={submitting || Boolean(hold?.editBlockedReason) || (!preview && Boolean(showtimeId) && !result)}>Change showtime</button>}
      <h1>Select Your Seats</h1>
      {preview && <p>Preview only — sample showtime and seats.</p>}
      {!preview && !showtimeId && <p>Select a showtime from the movie details page.</p>}
      {!preview && showtimeId && !result && <p role="status">Loading seats…</p>}
      {!preview && result?.error && (
        <>
          <p role="alert">{result.error}</p>
          <button type="button" onClick={bookingId ? chooseSeatsAgain : retry}>
            {bookingId ? "Choose seats again" : "Try again"}
          </button>
        </>
      )}
      {data && (
        <>
          <header className="seat-showtime">
            <h2>{data.showtime.movieTitle}</h2>
            <p>
              {data.showtime.hallName}
              {data.showtime.startTime && <> · {showtimeLabel.format(new Date(data.showtime.startTime))}</>}
            </p>
          </header>
          <div className="seat-layout">
            <div className="seat-auditorium">
              {seats.length === 0 ? <p>No seats found for this showtime.</p> : (
                <>
                  <div className="seat-view-switch" role="group" aria-label="Seat map view">
                    <button type="button" aria-pressed={seatView === "2d"} onClick={() => setSeatView("2d")}>2D seat map</button>
                    <button type="button" aria-pressed={seatView === "3d"} onPointerEnter={prepareAuditorium}
                      onFocus={prepareAuditorium} onClick={() => setSeatView("3d")}>3D auditorium</button>
                  </div>
                  {seatView === "3d" ? (
                    <AuditoriumBoundary fallback={<p role="alert">3D unavailable. Select the 2D seat map.</p>}>
                      <Suspense fallback={<p role="status">Loading auditorium…</p>}>
                        <SeatAuditorium3D seats={seats} selectedIds={selectedSeats} onSelect={toggleSeat}
                          disabled={submitting || Boolean(booking) || Boolean(hold?.editBlockedReason) || expired} />
                      </Suspense>
                    </AuditoriumBoundary>
                  ) : <div className="seat-map">
                    <p className="seat-screen">Screen</p>
                    <div className="seat-map-scroll" role="region" aria-label="Auditorium seating" tabIndex={0}>
                      <table aria-label="Seat map">
                        <tbody>
                          {seatGrid.rows.map(({rowLabel,cells}) => (
                            <tr key={rowLabel}>
                              <th scope="row">{rowLabel}</th>
                              {cells.map(({kind,key,seat}) => {
                                if (kind === "aisle") return <td key={key} className="seat-aisle" aria-hidden="true" />;
                                if (!seat) return <td key={key} className="seat-gap" aria-hidden="true" />;
                                const selected = selection.some((item) => item.id === seat.id);
                                const label = seat.rowLabel + seat.seatNumber;
                                const state = !seat.available ? "unavailable" : selected ? "selected" : "available";
                                return (
                                  <td key={key}>
                                    <button
                                      type="button"
                                      className="seat-button"
                                      disabled={!seat.available || submitting || Boolean(booking) || Boolean(hold?.editBlockedReason) || expired}
                                      aria-pressed={selected}
                                      aria-label={`Seat ${label}, ${state}`}
                                      onClick={() => toggleSeat(seat)}
                                    >
                                      <span className="seat-chair" data-state={state} aria-hidden="true">
                                        {seat.seatNumber}{selected ? " ✓" : !seat.available ? " ×" : ""}
                                      </span>
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <ul className="seat-legend" aria-label="Seat legend">
                      <li><span className="seat-chair" aria-hidden="true" />Available</li>
                      <li><span className="seat-chair" data-state="selected" aria-hidden="true">✓</span>Selected</li>
                      <li><span className="seat-chair" data-state="unavailable" aria-hidden="true">×</span>Unavailable</li>
                    </ul>
                  </div>}
                  {!seats.some((seat) => seat.available) && <p>No seats are currently available.</p>}
                </>
              )}
              {!preview && token && role !== "STAFF" && showtimeId && seats.length > 0 && !seats.some(seat => seat.available) && (
                <WaitlistPanel showtimeId={showtimeId} showtimeLabel={data.showtime.movieTitle}
                  token={token} availableSeatsCount={0}
                  onUpdated={result => { if (result.bookingId) onBookingCreated?.({ id: result.bookingId }); }} />
              )}
            </div>
            <section className="seat-summary" aria-labelledby="seat-summary-heading">
              <h2 id="seat-summary-heading">Booking Summary</h2>
              <dl className="customer-details">
                <dt>Selected seats</dt><dd>{selection.map((seat) => seat.rowLabel + seat.seatNumber).join(", ") || "None"}</dd>
                <dt>Tickets</dt><dd>{selection.length}</dd>
                <dt>Ticket subtotal</dt><dd>{priceLabel.format(ticketTotal)}</dd>
                {hold && <><dt>Saved snacks</dt><dd>{priceLabel.format(Number(hold.snackTotal))}</dd></>}
                <dt>Total</dt><dd><strong>{priceLabel.format(total)}</strong></dd>
              </dl>
              <button
                type="button"
                disabled={preview || !token || !selection.length || submitting || Boolean(booking) || Boolean(hold?.editBlockedReason) || expired}
                onClick={createBooking}
              >
                {submitting ? "Saving…" : hold ? "Save and return to checkout" : "Continue"}
              </button>
              {preview && <p>Preview mode cannot create reservations.</p>}
              {!preview && !token && <p>Sign in to reserve seats.</p>}
              {booking && (
                <p role="status">Seats held until {showtimeLabel.format(new Date(booking.holdExpiresAt))}. Booking reference: {booking.id}</p>
              )}
              {hold?.editBlockedReason && <p role="status">{hold.editBlockedReason}</p>}
              <ReservationCountdown seconds={seconds} />
              {expired && <button type="button" onClick={chooseSeatsAgain}>Choose seats again</button>}
              {bookingError && <p role="alert">{bookingError}</p>}
            </section>
          </div>
        </>
      )}
    </section>
  );
}
