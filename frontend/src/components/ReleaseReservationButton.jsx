import { useState } from "react";

export default function ReleaseReservationButton({ bookingId, token, onReleased, disabled = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function release() {
    if (!window.confirm("Release your reserved seats and saved snacks?")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/release`, {
        method: "POST", headers: { Authorization: "Bearer " + token },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not release your reservation.");
      onReleased();
    } catch (err) {
      setError(err.message || "Could not release your reservation.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="nav-secondary" disabled={disabled || busy} onClick={release}>
      {busy ? "Releasing…" : "Release reservation"}
    </button>
    {error && <p role="alert">{error}</p>}
  </>;
}
