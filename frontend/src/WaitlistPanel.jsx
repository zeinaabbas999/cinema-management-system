import { useCallback, useEffect, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";

function normalizeCollection(payload, keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
}

export default function WaitlistPanel({
  showtimeId,
  showtimeLabel = "",
  isShowtimeFull = true,
  availableSeatsCount,
  token,
  onUpdated,
}) {
  const showFullTrigger =
    typeof availableSeatsCount === "number"
      ? availableSeatsCount <= 0
      : Boolean(isShowtimeFull);

  const [isPreferenceOpen, setIsPreferenceOpen] = useState(false);
  const [seatCount, setSeatCount] = useState(1);
  const [preferredArea, setPreferredArea] = useState("ANY");
  const [adjacentSeats, setAdjacentSeats] = useState(true);
  const [entries, setEntries] = useState([]);
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const authHeaders = useCallback(
    () => ({
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Content-Type": "application/json",
    }),
    [token]
  );

  const loadWaitlistState = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");

    try {
      const [entriesRes, offersRes] = await Promise.all([
        fetch(`${API_BASE}/api/waitlist/me`, { headers: authHeaders() }),
        fetch(`${API_BASE}/api/waitlist/offers/me`, { headers: authHeaders() }),
      ]);

      if (entriesRes.ok) {
        const entriesData = await entriesRes.json();
        setEntries(
          normalizeCollection(entriesData, ["entries", "waitlist", "items", "data"])
        );
      }

      if (offersRes.ok) {
        const offersData = await offersRes.json();
        setOffers(
          normalizeCollection(offersData, ["offers", "items", "data"])
        );
      }
    } catch {
      setError("Could not load waitlist status.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders, token]);

  useEffect(() => {
    loadWaitlistState();
  }, [loadWaitlistState]);

  function handleOpenPreferences() {
    setError("");
    setStatusMessage("");
    setIsPreferenceOpen(true);
  }

  function handleClosePreferences() {
    setIsPreferenceOpen(false);
  }

  async function handleJoinWaitlist(event) {
    event.preventDefault();
    setError("");
    setStatusMessage("");

    if (!showtimeId) {
      setError("Select a showtime before joining the waitlist.");
      return;
    }

    setSubmitting(true);
    try {
      const normalizedCount = Math.max(1, Number(seatCount) || 1);
      const body = {
        showtimeId,
        seatCount: normalizedCount,
        preferredArea: preferredArea === "ANY" ? null : preferredArea,
        adjacentSeats: normalizedCount > 1 ? Boolean(adjacentSeats) : false,
      };

      const response = await fetch(`${API_BASE}/api/waitlist`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(body),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.message || data.error || "Could not join waitlist.");
        return;
      }

      setStatusMessage(data.message || "Added to the waitlist.");
      setIsPreferenceOpen(false);
      await loadWaitlistState();
      if (typeof onUpdated === "function") {
        onUpdated(data);
      }
    } catch {
      setError("Network error while joining waitlist.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLeaveWaitlist(entryId) {
    setError("");
    setStatusMessage("");
    setBusyId(entryId);

    try {
      const response = await fetch(
        `${API_BASE}/api/waitlist/${encodeURIComponent(entryId)}`,
        {
          method: "DELETE",
          headers: authHeaders(),
        }
      );

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.message || data.error || "Could not leave waitlist.");
        return;
      }

      setStatusMessage(data.message || "Removed from waitlist.");
      await loadWaitlistState();
      if (typeof onUpdated === "function") {
        onUpdated(data);
      }
    } catch {
      setError("Network error while leaving waitlist.");
    } finally {
      setBusyId("");
    }
  }

  async function handleOfferAction(offerId, action) {
    setError("");
    setStatusMessage("");
    setBusyId(offerId);

    try {
      const response = await fetch(
        `${API_BASE}/api/waitlist/offers/${encodeURIComponent(offerId)}/${action}`,
        {
          method: "POST",
          headers: authHeaders(),
        }
      );

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(
          data.message || data.error || `Could not ${action} waitlist offer.`
        );
        return;
      }

      setStatusMessage(
        data.message ||
          (action === "accept" ? "Offer accepted." : "Offer declined.")
      );
      await loadWaitlistState();
      if (typeof onUpdated === "function") {
        onUpdated(data);
      }
    } catch {
      setError(`Network error while trying to ${action} offer.`);
    } finally {
      setBusyId("");
    }
  }

  const visibleEntries = showtimeId
    ? entries.filter((item) => item.showtimeId === showtimeId)
    : entries;

  return (
    <section aria-label="Waitlist">
      <h2>Waitlist{showtimeLabel ? ` — ${showtimeLabel}` : ""}</h2>

      {!token ? (
        <p>Sign in to join the waitlist or manage seat offers.</p>
      ) : (
        <>
          {showFullTrigger && !isPreferenceOpen && (
            <div>
              <p>This showtime is currently full.</p>
              <button
                type="button"
                onClick={handleOpenPreferences}
                disabled={!showtimeId}
              >
                Join Waitlist
              </button>
            </div>
          )}

          {isPreferenceOpen && (
            <div role="dialog" aria-label="Waitlist preferences">
              <h3>Waitlist Preferences</h3>
              <form onSubmit={handleJoinWaitlist}>
                <div>
                  <label htmlFor="waitlist-seat-count">Number of seats</label>
                  <input
                    id="waitlist-seat-count"
                    type="number"
                    min={1}
                    max={10}
                    value={seatCount}
                    onChange={(e) => setSeatCount(e.target.value)}
                    disabled={submitting}
                  />
                </div>

                <div>
                  <label htmlFor="waitlist-area">Seating area</label>
                  <select
                    id="waitlist-area"
                    value={preferredArea}
                    onChange={(e) => setPreferredArea(e.target.value)}
                    disabled={submitting}
                  >
                    <option value="ANY">Any area</option>
                    <option value="FRONT">Front</option>
                    <option value="MIDDLE">Middle</option>
                    <option value="BACK">Back</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="waitlist-adjacent-seats">
                    <input
                      id="waitlist-adjacent-seats"
                      type="checkbox"
                      checked={adjacentSeats}
                      onChange={(e) => setAdjacentSeats(e.target.checked)}
                      disabled={submitting || Number(seatCount) <= 1}
                    />
                    Seats must be next to each other (adjacent)
                  </label>
                </div>

                <div>
                  <button type="submit" disabled={submitting || !showtimeId}>
                    {submitting ? "Saving..." : "Confirm Waitlist"}
                  </button>
                  <button
                    type="button"
                    onClick={handleClosePreferences}
                    disabled={submitting}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {loading && <p>Loading waitlist...</p>}
          {error && <p role="alert">{error}</p>}
          {statusMessage && <p role="status">{statusMessage}</p>}

          <div>
            <h3>Your Waitlist Entries</h3>
            {visibleEntries.length === 0 ? (
              <p>No active waitlist entries.</p>
            ) : (
              <ul>
                {visibleEntries.map((entry) => (
                  <li key={entry.id}>
                    <span>
                      Showtime: {entry.showtimeId} — Seats: {entry.seatCount}
                      {entry.preferredArea ? ` — Area: ${entry.preferredArea}` : ""}
                      {typeof entry.adjacentSeats === "boolean"
                        ? ` — Adjacent: ${entry.adjacentSeats ? "Yes" : "No"}`
                        : ""}{" "}
                      — Status: {entry.status}
                    </span>
                    {(entry.status === "WAITING" ||
                      entry.status === "OFFERED") && (
                      <button
                        type="button"
                        onClick={() => handleLeaveWaitlist(entry.id)}
                        disabled={busyId === entry.id}
                      >
                        {busyId === entry.id ? "Leaving..." : "Leave Waitlist"}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3>Seat Offers</h3>
            {offers.length === 0 ? (
              <p>No waitlist offers right now.</p>
            ) : (
              <ul>
                {offers.map((offer) => (
                  <li key={offer.id}>
                    <span>
                      Offer #{offer.id} — Status: {offer.status}
                      {offer.expiresAt
                        ? ` — Expires: ${new Date(offer.expiresAt).toLocaleString()}`
                        : ""}
                    </span>
                    {offer.status === "PENDING" && (
                      <div>
                        <button
                          type="button"
                          onClick={() => handleOfferAction(offer.id, "accept")}
                          disabled={busyId === offer.id}
                        >
                          Accept Offer
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOfferAction(offer.id, "decline")}
                          disabled={busyId === offer.id}
                        >
                          Decline Offer
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}