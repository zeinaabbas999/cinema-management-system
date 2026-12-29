import { useEffect, useRef, useState } from "react";
import { defaultFeaturedTitle, defaultHomepageBanner } from "../movies/homepageBannerDefaults.js";
import "./HomepageBannerManagement.css";

export default function HomepageBannerManagement({ token, movies }) {
  const [saved, setSaved] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const fileInput = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/homepage-banner", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Could not load the homepage banner.");
        const data = await response.json();
        if (!controller.signal.aborted) setSaved(data.banner);
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const available = movies.filter(movie => movie.status === "NOW_SHOWING");
  const defaultMovie = available.find(movie => movie.title === defaultFeaturedTitle);
  const movie = available.find(item => item.id === (selectedId ?? saved?.movieId ?? defaultMovie?.id));
  const existingImage = movie && (saved?.movieId === movie.id ? saved.bannerUrl : movie.id === defaultMovie?.id ? defaultHomepageBanner : null);
  const preview = photo?.url ?? existingImage;

  function selectMovie(event) {
    setSelectedId(event.target.value);
    setPhoto(null);
    if (fileInput.current) fileInput.current.value = "";
    setMessage("");
    setError("");
  }

  function selectPhoto(event) {
    const file = event.target.files?.[0];
    setPhoto(file ? { file, url: URL.createObjectURL(file) } : null);
    setMessage("");
    setError("");
  }

  async function save(event) {
    event.preventDefault();
    if (!movie || (!photo && !existingImage)) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const form = new FormData();
      form.append("movieId", movie.id);
      if (photo) form.append("banner", photo.file);
      const response = await fetch("/api/admin/homepage-banner", { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not save the homepage banner.");
      setSaved(data.banner);
      setPhoto(null);
      if (fileInput.current) fileInput.current.value = "";
      setMessage("Homepage banner updated.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return <details className="homepage-banner-management">
    <summary>Homepage banner</summary>
    <form onSubmit={save} className="homepage-banner-form">
      <div className="homepage-banner-fields">
        <label>Featured movie
          <select value={movie?.id ?? ""} onChange={selectMovie} disabled={loading || saving} required>
            <option value="">Select a Now Showing movie</option>
            {available.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <label>Landscape banner
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={selectPhoto} disabled={loading || saving} required={!existingImage} />
        </label>
        <small>Use a wide JPG, PNG or WEBP image up to 5 MB.</small>
        <div className="admin-actions"><button type="submit" disabled={loading || saving || !movie || (!photo && !existingImage)}>{saving ? "Saving…" : "Save homepage banner"}</button></div>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
      </div>
      {preview && <div className="homepage-banner-preview">
        <img src={preview} alt="" />
        <strong>{movie?.title}</strong>
      </div>}
    </form>
  </details>;
}
