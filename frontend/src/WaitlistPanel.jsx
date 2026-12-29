import { useEffect, useId, useRef, useState } from "react";
import "./components/BookingActions.css";

const seatTypes = {
  STANDARD: "Standard",
  PREMIUM: "Premium",
  ACCESSIBLE: "Accessible",
};
const activeStatuses = ["WAITING", "OFFERED"];
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Cairo",
});

async function requestWaitlist(token, path = "", options = {}) {
  const response = await fetch("/api/waitlist" + path, {
    ...options,
    headers: { ...options.headers, Authorization: "Bearer " + token },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Could not update the waitlist.");
  return data;
}

export default function WaitlistPanel({
  showtimeId,
  showtimeLabel = "",
  isShowtimeFull = true,
  availableSeatsCount,
  token,
  onUpdated,
}) {
  if (!token) return <p>Sign in to use the waitlist.</p>;

  const full = typeof availableSeatsCount === "number"
    ? availableSeatsCount <= 0
    : isShowtimeFull;

  return (
    <WaitlistContent
      key={JSON.stringify([token, showtimeId])}
      token={token}
      showtimeId={showtimeId}
      showtimeLabel={showtimeLabel}
      full={full}
      onUpdated={onUpdated}
    />
  );
}

function WaitlistContent({ token, showtimeId, showtimeLabel, full, onUpdated }) {
  const seatTypeId = useId();
  const request = useRef(null);
  const [seatCount, setSeatCount] = useState("1");
  const [preferredSeatType, setPreferredSeatType] = useState("");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function load() {
      try {
        const { entries } = await requestWaitlist(token, "/me", { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ revision, entries });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ revision, error: error.message });
      }
      if (!controller.signal.aborted) timer = setTimeout(load, 15000);
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [token, revision]);

  useEffect(() => () => request.current?.abort(), []);

  const current = result?.revision === revision ? result : null;
  const entries = current?.entries?.filter((entry) =>
    activeStatuses.includes(entry.status) && (!showtimeId || entry.showtimeId === showtimeId)
  ) ?? [];
  const history = showtimeId ? [] : (current?.entries ?? []).filter(entry => !activeStatuses.includes(entry.status));

  function reload() {
    setRevision((value) => value + 1);
  }

  async function changeWaitlist(path, options) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setMessage("");

    let data;
    try {
      data = await requestWaitlist(token, path, { ...options, signal: controller.signal });
      if (controller.signal.aborted) return;
      setMessage(data.message);
      reload();
    } catch (error) {
      if (!controller.signal.aborted) setError(error.message);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
    if (data) onUpdated?.(data);
  }

  function join(event) {
    event.preventDefault();
    return changeWaitlist("", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        showtimeId,
        seatCount: Number(seatCount),
        preferredSeatType: preferredSeatType || null,
      }),
    });
  }

  return (
    <section className="waitlist">
      <h2>Waitlist{showtimeLabel ? " — " + showtimeLabel : ""}</h2>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {!current && <p role="status">Loading your waitlist…</p>}
      {current?.error && (
        <>
          <p role="alert">{current.error}</p>
          <button type="button" onClick={reload}>Retry</button>
        </>
      )}
      {current?.entries && (
        <>
          {entries.length ? (
            <ul>
              {entries.map((entry) => (
                <li key={entry.id}>
                  <h3>{entry.showtime.movieTitle}</h3>
                  <p>{entry.showtime.hallName} · {dateFormat.format(new Date(entry.showtime.startTime))} (Cairo time)</p>
                  <p>Requested seats: {entry.seatCount} · {seatTypes[entry.preferredSeatType] ?? "Any seat type"}</p>
                  {entry.queuePosition !== null && <p>Queue position: {entry.queuePosition}</p>}
                  <p>Status: {entry.status === "OFFERED" ? "Offered" : "Waiting"}</p>
                  {entry.activeOffer?.status === "PENDING" && (
                    <div>
                      <p>
                        Offered seats:{" "}
                        {entry.activeOffer.seats
                          .map((s) => `${s.rowLabel}${s.seatNumber} (${seatTypes[s.type] ?? s.type})`)
                          .join(", ")}
                      </p>
                      <p>
                        Expires: {dateFormat.format(new Date(entry.activeOffer.expiresAt))} (Cairo time)
                      </p>
                    </div>
                  )}
                  <div className="customer-actions waitlist-actions">
                    {entry.activeOffer?.status === "PENDING" && <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        changeWaitlist(
                          "/offers/" + encodeURIComponent(entry.activeOffer.id) + "/accept",
                          { method: "POST" }
                        )
                      }
                    >
                      {busy ? "Accepting…" : "Accept Offer"}
                    </button>}
                    <button
                      type="button"
                      className="nav-secondary"
                      disabled={busy}
                      onClick={() => changeWaitlist("/" + encodeURIComponent(entry.id), { method: "DELETE" })}
                    >
                      Leave waitlist
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p>You have no active waitlist entries{showtimeId ? " for this showtime" : ""}.</p>}

          {showtimeId && full && entries.length === 0 && (
            <form onSubmit={join}>
              <fieldset disabled={busy}>
                <legend>Join the waitlist</legend>
                <label>
                  Number of seats
                  <input type="number" min={1} max={10} step={1} required value={seatCount}
                    onChange={(event) => setSeatCount(event.target.value)} />
                </label>
                <label htmlFor={seatTypeId}>Preferred seat type
                  <select id={seatTypeId} value={preferredSeatType}
                    onChange={(event) => setPreferredSeatType(event.target.value)}>
                    <option value="">Any seat type</option>
                    {Object.entries(seatTypes).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </label>
                <p>Seats requested together will be next to each other in the same row.</p>
                <button type="submit">{busy ? "Joining…" : "Join waitlist"}</button>
              </fieldset>
            </form>
          )}
          {!showtimeId && history.length > 0 && (
            <section>
              <h3>Waitlist history</h3>
              <ul className="customer-card-list">
                {history.map(entry => (
                  <li key={entry.id}>
                    <h4>{entry.showtime.movieTitle}</h4>
                    <p>{entry.showtime.hallName} · {dateFormat.format(new Date(entry.showtime.startTime))}</p>
                    <p>Requested seats: {entry.seatCount}</p>
                    <p>{entry.status === "EXPIRED" ? (entry.activeOffer ? "Offer expired" : "Showtime ended or unavailable — no seats offered") :
                      entry.status === "FULFILLED" ? "Offer accepted" : "Request cancelled"}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  );
}
