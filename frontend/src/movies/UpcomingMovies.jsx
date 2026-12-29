import { useEffect, useState } from "react";
import MovieCard from "./MovieCard";

export default function UpcomingMovies({ onOpenMovie }) {
  const [result, setResult] = useState(null);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/movies?status=COMING_SOON", { signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load upcoming movies.");
        if (!controller.signal.aborted) setResult({ movies: data.movies });
      })
      .catch(error => { if (!controller.signal.aborted) setResult({ error: error.message }); });
    return () => controller.abort();
  }, []);

  const movies = result?.movies ?? [];
  const genres = [...new Set(movies.map(movie => movie.genre).filter(Boolean))].sort();
  const matching = movies.filter(movie => movie.title.toLowerCase().includes(query.trim().toLowerCase()) && (!genre || movie.genre === genre));

  return <section className="cinema-container catalog-page upcoming-movies">
    <h1>Upcoming movies</h1>
    <p>Discover what’s coming to Cairo National Cinema. Tickets will be available when bookings open.</p>
    <div className="catalog-filters">
      <label>Search movies <input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label>Genre <select value={genre} onChange={event => setGenre(event.target.value)}><option value="">All genres</option>{genres.map(value => <option key={value}>{value}</option>)}</select></label>
    </div>
    {!result && <p role="status">Loading upcoming movies…</p>}
    {result?.error && <p role="alert">{result.error}</p>}
    {result?.movies && (matching.length ? <div className="movie-grid">
      {matching.map(movie => <MovieCard key={movie.id} movie={movie} onOpenMovie={onOpenMovie} />)}
    </div> : <p>{movies.length ? "No movies match these filters." : "No upcoming movies have been announced yet."}</p>)}
  </section>;
}
