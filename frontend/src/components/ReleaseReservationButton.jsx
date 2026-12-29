import { useState } from "react";
import { useDialog } from "./dialogContext";

export default function ReleaseReservationButton({ bookingId, token, onReleased, disabled = false }) {
  const showDialog = useDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function release() {
    if (!await showDialog({ title: "Release reservation?", message: "Your reserved seats and saved snacks will be released.", confirmLabel: "Release reservation", cancelLabel: "Keep reservation" })) return;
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
