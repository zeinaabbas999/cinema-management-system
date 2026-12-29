import { useCallback, useEffect, useRef, useState } from "react";
import TableRegion from "../components/TableRegion";
import StatusBadge from "../components/StatusBadge";
import { useDialog } from "../components/dialogContext";
import { confirmScreeningCancellation, screeningDetails } from "./confirmScreeningCancellation";

const EMPTY_FORM = {
  title: "",
  description: "",
  durationMin: "",
  genre: "",
  language: "",
  ageRating: "",
  posterUrl: "",
  trailerUrl: "",
  status: "COMING_SOON",
};

const API_URL = "/api/admin/movies";

export default function AdminMovieManagement({ token }) {
  const showDialog = useDialog();
  const [movies, setMovies] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [posterFile, setPosterFile] = useState(null);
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

  const loadMovies = useCallback(async (signal) => {
    if (!token) {
      setError("You must be logged in as an admin.");
      setLoading(false);
      return;
    }

    try {
      setError("");
      const data = await apiRequest(API_URL, { signal });
      if (signal?.aborted) return;
      setMovies(data.movies);
    } catch (err) {
      if (!signal?.aborted) setError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [apiRequest, token]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => loadMovies(controller.signal), 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadMovies]);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setPosterFile(null);
    setEditingId(null);
  }

  async function uploadPoster() {
    if (!posterFile) {
      return form.posterUrl;
    }

    const formData = new FormData();
    formData.append("poster", posterFile);

    const response = await fetch(`${API_URL}/upload-poster`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.message || "Could not upload the poster.");
    }

    return data.posterUrl;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (!form.title.trim() || !form.durationMin) {
      setError("Movie title and duration are required.");
      return;
    }

    const movieData = {
      ...form,
      title: form.title.trim(),
      durationMin: Number(form.durationMin),
    };

    try {
      setSaving(true);

      const original = movies.find(movie => movie.id === editingId);
      if (original && form.status !== original.status && form.status !== "NOW_SHOWING") {
        const confirmation = await confirmScreeningCancellation(apiRequest, showDialog, `${API_URL}/${editingId}/cancellation-impact`, { title: `Update ${original.title}?`, action: "Change movie status", emptyMessage: "This movie will no longer be available for booking." });
        if (!confirmation) return;
        Object.assign(movieData, confirmation);
      }
      movieData.posterUrl = await uploadPoster();

      if (editingId) {
        await apiRequest(`${API_URL}/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(movieData),
        });
        setMessage("Movie updated successfully.");
      } else {
        await apiRequest(API_URL, {
          method: "POST",
          body: JSON.stringify(movieData),
        });
        setMessage("Movie added successfully.");
      }

      resetForm();
      await loadMovies();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function handleEdit(movie) {
    editorInput.current?.focus();
    setEditingId(movie.id);
    setForm({
      title: movie.title ?? "",
      description: movie.description ?? "",
      durationMin: String(movie.durationMin ?? ""),
      genre: movie.genre ?? "",
      language: movie.language ?? "",
      ageRating: movie.ageRating ?? "",
      posterUrl: movie.posterUrl ?? "",
      trailerUrl: movie.trailerUrl ?? "",
      status: movie.status,
    });

    setPosterFile(null);
    setError("");
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleArchive(movieId) {
    try {
      setError("");
      setMessage("");
      const movie = movies.find(item => item.id === movieId);
      const confirmation = await confirmScreeningCancellation(apiRequest, showDialog, `${API_URL}/${movieId}/cancellation-impact`, { title: `Archive ${movie?.title ?? "movie"}?`, action: "Archive movie", emptyMessage: "The movie will be removed from the public catalog." });
      if (!confirmation) return;
      await apiRequest(`${API_URL}/${movieId}/archive`, {
        method: "PATCH",
        body: JSON.stringify(confirmation),
      });
      setMessage("Movie archived successfully.");
      await loadMovies();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRestore(movie) {
    const status = await showDialog({ title: "Restore movie", message: `Choose the status for ${movie.title}.`, confirmLabel: "Restore movie", input: { label: "Movie status", defaultValue: "COMING_SOON", choices: [{ value: "COMING_SOON", label: "Coming soon" }, { value: "NOW_SHOWING", label: "Now showing" }] } });

    if (status === null) return;

    const selectedStatus = status.trim().toUpperCase();

    if (!["COMING_SOON", "NOW_SHOWING"].includes(selectedStatus)) {
      setError("Enter COMING_SOON or NOW_SHOWING.");
      return;
    }

    try {
      setError("");
      setMessage("");
      await apiRequest(`${API_URL}/${movie.id}/restore`, {
        method: "PATCH",
        body: JSON.stringify({ status: selectedStatus }),
      });
      setMessage("Movie restored successfully.");
      await loadMovies();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(movie) {
    try {
      setError("");
      setMessage("");
      const impact = await apiRequest(`${API_URL}/${movie.id}/cancellation-impact`);
      if (impact.relatedShowtimes > 0) {
        const archived = movie.status === "ARCHIVED";
        const archiveInstead = await showDialog({ title: `Cannot delete ${movie.title}`, message: `This movie has ${impact.relatedShowtimes} linked showtime(s). Its schedule and booking history must be preserved. ${archived ? "The movie is already archived." : "Archiving is available instead, with customer notifications for upcoming cancellations."}`, details: screeningDetails(impact.screenings), ...(archived ? { dismissOnly: true } : { confirmLabel: "Archive instead" }) });
        if (archiveInstead && !archived) await handleArchive(movie.id);
        return;
      }
      if (!await showDialog({ title: `Delete ${movie.title}?`, message: "This permanently removes the movie from the catalog. There are no linked showtimes. This cannot be undone.", confirmLabel: "Delete movie" })) return;
      await apiRequest(`${API_URL}/${movie.id}`, {
        method: "DELETE",
      });
      setMessage("Movie deleted successfully.");
      await loadMovies();
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) {
    return <p>Loading movies...</p>;
  }

  return (
    <section className="admin-catalog-management">
      <header className="admin-page-heading">
        <div><h1>Movie Management</h1><p>Manage movies and their listing status.</p></div>
      </header>

      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      <section>
        <h2>{editingId ? "Edit Movie" : "Add New Movie"}</h2>

        <form className="admin-editor-grid" onSubmit={handleSubmit}>
          <div className="admin-editor-field admin-editor-field-wide">
            <label htmlFor="title">Movie Title *</label>
            <input
              id="title"
              ref={editorInput}
              name="title"
              value={form.title}
              onChange={handleChange}
              required
            />
          </div>
          <div className="admin-editor-field admin-editor-field-wide">
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              name="description"
              value={form.description}
              onChange={handleChange}
            />
          </div>
          <div className="admin-editor-field">
            <label htmlFor="durationMin">Duration (minutes) *</label>
            <input
              id="durationMin"
              name="durationMin"
              type="number"
              min="1"
              value={form.durationMin}
              onChange={handleChange}
              required
            />
          </div>
          <div className="admin-editor-field">
            <label htmlFor="genre">Genre</label>
            <input
              id="genre"
              name="genre"
              value={form.genre}
              onChange={handleChange}
            />
          </div>
          <div className="admin-editor-field">
            <label htmlFor="language">Language</label>
            <input
              id="language"
              name="language"
              value={form.language}
              onChange={handleChange}
            />
          </div>
          <div className="admin-editor-field">
            <label htmlFor="ageRating">Age Rating</label>
            <input
              id="ageRating"
              name="ageRating"
              value={form.ageRating}
              onChange={handleChange}
            />
          </div>
          <div className="admin-editor-field">
            <label htmlFor="poster">Movie Poster</label>
            <input
              id="poster"
              name="poster"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(event) => setPosterFile(event.target.files?.[0] || null)}
            />

            {posterFile && <p>Selected: {posterFile.name}</p>}

            {!posterFile && form.posterUrl && (
              <p>Current poster: {form.posterUrl}</p>
            )}
          </div>
          <div className="admin-editor-field admin-editor-field-wide">
            <label htmlFor="trailerUrl">Trailer URL</label>
            <input
              id="trailerUrl"
              name="trailerUrl"
              type="url"
              value={form.trailerUrl}
              onChange={handleChange}
            />
          </div>
          <div className="admin-editor-field">
            <label htmlFor="status">Movie Status</label>
            <select
              id="status"
              name="status"
              value={form.status}
              onChange={handleChange}
            >
              <option value="COMING_SOON">Coming Soon</option>
              <option value="NOW_SHOWING">Now Showing</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>
          <div className="admin-editor-actions">
            <button type="submit" disabled={saving}>
              {saving ? "Saving..." : editingId ? "Save Changes" : "Add Movie"}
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
        <h2>All Movies ({movies.length})</h2>

        {movies.length === 0 ? (
          <p>No movies found. Add your first movie above.</p>
        ) : (
          <TableRegion label="Movies"><table>
            <thead>
              <tr>
                <th>Poster</th>
                <th>Title</th>
                <th>Duration</th>
                <th>Genre</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {movies.map((movie) => (
                <tr key={movie.id}>
                  <td>
                    {movie.posterUrl ? (
                      <img
                        src={movie.posterUrl}
                        alt={`${movie.title} poster`}
                        className="table-poster"
                      />
                    ) : (
                      "No poster"
                    )}
                  </td>

                  <td>{movie.title}</td>
                  <td className="table-amount">{movie.durationMin} min</td>
                  <td>{movie.genre || "—"}</td>
                  <td><StatusBadge status={movie.status} /></td>
                  <td><div className="admin-row-actions">
                    <button type="button" onClick={() => handleEdit(movie)}>
                      Edit
                    </button>

                    {movie.status === "ARCHIVED" ? (
                      <button
                        type="button"
                        onClick={() => handleRestore(movie)}
                      >
                        Restore
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleArchive(movie.id)}
                      >
                        Archive
                      </button>
                    )}

                    <button type="button" className="admin-danger" onClick={() => handleDelete(movie)}>
                      Delete
                    </button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table></TableRegion>
        )}
      </section>
    </section>
  );
}
