import { useCallback, useEffect, useRef, useState } from "react";
import TableRegion from "../components/TableRegion";
import StatusBadge from "../components/StatusBadge";
import { toCairoDateTime, fromCairoDateTime, cairoShowtimeFormat } from "./cairoShowtime";
import { useDialog } from "../components/dialogContext";

const API_URL = "/api/admin/showtimes";

const EMPTY_FORM = {
  movieId: "",
  hallId: "",
  startTime: "",
  basePrice: "",
};

export default function ShowtimeScheduling({ token, onNavigate }) {
  const showDialog = useDialog();
  const [showtimes, setShowtimes] = useState([]);
  const [movies, setMovies] = useState([]);
  const [halls, setHalls] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const editorInput = useRef(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const apiRequest = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.message || "Something went wrong.");
    }

    return data;
  }, [token]);

  const loadData = useCallback(async (signal) => {
    if (!token) {
      setError("You must be logged in as an admin.");
      setLoading(false);
      return;
    }

    try {
      setError("");

      const [showtimeData, optionsData] = await Promise.all([
        apiRequest(API_URL, { signal }),
        apiRequest(`${API_URL}/options`, { signal }),
      ]);

      if (signal?.aborted) return;
      setShowtimes(showtimeData.showtimes);
      setMovies(optionsData.movies);
      setHalls(optionsData.halls);
    } catch (err) {
      if (!signal?.aborted) setError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [apiRequest, token]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => loadData(controller.signal), 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadData]);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (!form.movieId || !form.hallId || !form.startTime || !form.basePrice) {
      setError("Please complete all required fields.");
      return;
    }

    try {
      setSaving(true);

      const showtimeData = {
        ...form,
        startTime: fromCairoDateTime(form.startTime),
        basePrice: Number(form.basePrice),
      };

      if (editingId) {
        await apiRequest(`${API_URL}/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(showtimeData),
        });

        setMessage("Showtime updated successfully.");
      } else {
        await apiRequest(API_URL, {
          method: "POST",
          body: JSON.stringify(showtimeData),
        });

        setMessage("Showtime created successfully.");
      }

      resetForm();
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function handleEdit(showtime) {
    editorInput.current?.focus();
    setEditingId(showtime.id);

    setForm({
      movieId: showtime.movieId,
      hallId: showtime.hallId,
      startTime: toCairoDateTime(showtime.startTime),
      basePrice: String(showtime.basePrice),
    });

    setError("");
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function cancelShowtime(showtime) {
    const count = showtime._count?.bookings ?? 0;
    const waitlist = showtime._count?.waitlist ?? 0;
    const reason = await showDialog({ title: `Deactivate ${showtime.movie.title}?`, message: `This will affect up to ${count} booking(s) and ${waitlist} waitlist request(s). Seats will be released and customers notified. Successful Paymob Test payments must be reviewed for refund.`, input: { label: "Cancellation reason (visible to customers)", multiline: true }, confirmLabel: "Deactivate showtime", cancelLabel: "Keep showtime" });
    if (!reason) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const data = await apiRequest(`${API_URL}/${showtime.id}/cancel`, { method: "POST", body: JSON.stringify({ reason: reason.trim(), confirmed: true }) });
      if (editingId === showtime.id) resetForm();
      await loadData();
      setMessage(data.message);
    } catch (error) { setError(error.message); }
    finally { setSaving(false); }
  }

  if (loading) {
    return <p>Loading showtimes...</p>;
  }

  return (
    <section>
      <header className="admin-page-heading">
        <div><h1>Showtime Scheduling</h1><p>Schedule movies by hall and time.</p></div>
      </header>

      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      <section>
        <h2>{editingId ? "Edit Showtime" : "Create New Showtime"}</h2>

        <form className="admin-editor-grid" onSubmit={handleSubmit}>
          <div className="admin-editor-field">
            <label htmlFor="movieId">Movie *</label>
            <select
              id="movieId"
              ref={editorInput}
              name="movieId"
              value={form.movieId}
              onChange={handleChange}
              required
            >
              <option value="">Select a movie</option>
              {movies.map((movie) => (
                <option key={movie.id} value={movie.id}>
                  {movie.title} ({movie.durationMin} min)
                </option>
              ))}
            </select>
          </div>
          <div className="admin-editor-field">
            <label htmlFor="hallId">Hall *</label>
            <select
              id="hallId"
              name="hallId"
              value={form.hallId}
              onChange={handleChange}
              required
            >
              <option value="">Select a hall</option>
              {halls.map((hall) => (
                <option key={hall.id} value={hall.id}>
                  {hall.name}
                </option>
              ))}
            </select>
          </div>
          <div className="admin-editor-field">
            <label htmlFor="startTime">Start Time (Cairo) *</label>
            <input
              id="startTime"
              name="startTime"
              type="datetime-local"
              value={form.startTime}
              onChange={handleChange}
              required
            />
          </div>
          <div className="admin-editor-field">
            <label htmlFor="basePrice">Ticket Price *</label>
            <input
              id="basePrice"
              name="basePrice"
              type="number"
              min="0.01"
              step="0.01"
              value={form.basePrice}
              onChange={handleChange}
              required
            />
          </div>
          <div className="admin-editor-actions">
            <button type="submit" disabled={saving}>
              {saving
                ? "Saving..."
                : editingId
                  ? "Save Changes"
                  : "Create Showtime"}
            </button>

            {editingId && (
              <button type="button" onClick={resetForm} disabled={saving}>
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      </section>

      <section>
        <h2>All Showtimes ({showtimes.length})</h2>

        {showtimes.length === 0 ? (
          <p>No showtimes found. Create your first showtime above.</p>
        ) : (
          <TableRegion label="Scheduled showtimes"><table>
            <thead>
              <tr>
                <th>Movie</th>
                <th>Hall</th>
                <th>Start Time (Cairo)</th>
                <th>End Time (Cairo)</th>
                <th>Ticket Price</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {showtimes.map((showtime) => (
                <tr key={showtime.id}>
                  <td>{showtime.movie.title}</td>
                  <td>{showtime.hall.name}</td>
                  <td>{cairoShowtimeFormat.format(new Date(showtime.startTime))}</td>
                  <td>{cairoShowtimeFormat.format(new Date(showtime.endTime))}</td>
                  <td className="table-amount">{Number(showtime.basePrice).toFixed(2)}</td>
                  <td><StatusBadge status={showtime.status} /></td>
                  <td>
                    <div className="admin-actions">
                      <button type="button" disabled={saving} onClick={() => onNavigate?.("bookings?showtime=" + encodeURIComponent(showtime.id))}>View bookings</button>
                    {showtime.status === "SCHEDULED" && new Date(showtime.endTime) > new Date() && (
                      <>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleEdit(showtime)}
                      >
                        Edit
                      </button>
                      <button type="button" className="admin-danger" disabled={saving} onClick={() => cancelShowtime(showtime)}>Deactivate</button>
                      </>
                    )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></TableRegion>
        )}
      </section>
    </section>
  );
}
