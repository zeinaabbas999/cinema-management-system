import { useEffect, useState } from "react";
import MovieCard from "./MovieCard";
import MovieDetails from "./MovieDetails";
import { safeMediaUrl } from "./media";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Cairo",
});

export default function MovieBrowsing({ onBookShowtime, initialView = "home", onOpenMovie, onViewMovies }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState(initialView);
  const [selection, setSelection] = useState(null);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("");
  const [date, setDate] = useState("");
  const [finderMovie, setFinderMovie] = useState("");
  const [finderDate, setFinderDate] = useState("");

  function openMovie(movieId, chosenDate) {
    if (onOpenMovie) onOpenMovie(movieId, chosenDate);
    else setSelection({ movieId, date: chosenDate });
  }

  function viewMovies() {
    if (onViewMovies) onViewMovies();
    else setView("catalog");
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/movies", { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load movies.");
        if (!controller.signal.aborted) setResult({ attempt, movies: data.movies });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ attempt, error: error.message });
      });
    return () => controller.abort();
  }, [attempt]);

  if (selection) {
    return <MovieDetails key={selection.movieId} movieId={selection.movieId} initialDate={selection.date}
      onBack={() => setSelection(null)} onBookShowtime={onBookShowtime} />;
  }

  const current = result?.attempt === attempt ? result : null;
  const movies = current?.movies ?? [];
  const showing = movies.find((movie) => movie.showDates.length) ?? movies[0];
  const genres = [...new Set(movies.map(({ genre }) => genre).filter(Boolean))].sort();
  const search = query.trim().toLowerCase();
  const finderDates = movies.find(({ id }) => id === finderMovie)?.showDates ?? [];
  const matchingMovies = movies.filter((movie) =>
    movie.title.toLowerCase().includes(search) && (!genre || movie.genre === genre) &&
    (!date || movie.showDates.includes(date))
  );

  const listingMessage = !current
    ? <p role="status">Loading movies…</p>
    : current.error
      ? <><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button></>
      : null;

  if (view === "home") return (
    <>
      <section className="cinema-hero">
        {safeMediaUrl(showing?.posterUrl) && (
          <img key={showing.posterUrl} className="cinema-hero-poster" src={safeMediaUrl(showing.posterUrl)} alt=""
            onError={(event) => { event.currentTarget.hidden = true; }} />
        )}
        <div className="cinema-container cinema-hero-inner">
          <h1>{showing?.title ?? "Cairo National Cinema"}</h1>
          {showing?.description && <p>{showing.description}</p>}
          <button type="button" onClick={() => showing ? openMovie(showing.id) : viewMovies()}>
            {showing ? "Book tickets" : "Browse movies"}
          </button>
        </div>
      </section>

      <section className="showtime-finder" aria-labelledby="find-showtimes-heading">
        <form className="cinema-container showtime-finder-inner" onSubmit={(event) => {
          event.preventDefault();
          if (finderMovie) openMovie(finderMovie, finderDate);
        }}>
          <h2 id="find-showtimes-heading">Find showtimes</h2>
          <div className="finder-field"><label htmlFor="finder-movie">Movie</label>
            <select id="finder-movie" value={finderMovie} disabled={!movies.length} onChange={(event) => {
              setFinderMovie(event.target.value);
              setFinderDate("");
            }}>
              <option value="">{movies.length ? "Select a movie" : "No movies available"}</option>
              {movies.map((movie) => <option key={movie.id} value={movie.id}>{movie.title}</option>)}
            </select>
          </div>
          <div className="finder-field"><label htmlFor="finder-date">Date</label>
            <select id="finder-date" value={finderDate} disabled={!finderDates.length} onChange={(event) => setFinderDate(event.target.value)}>
              <option value="">{!finderMovie ? "Select a movie first" : finderDates.length ? "Any date" : "No dates available"}</option>
              {finderDates.map((value) => (
                <option key={value} value={value}>{dateFormat.format(new Date(value))}</option>
              ))}
            </select>
          </div>
          <button type="submit" disabled={!finderMovie}>Find showtimes</button>
        </form>
      </section>

      <section className="cinema-container now-showing">
        <div className="cinema-section-heading">
          <h2>Now showing</h2>
          <button type="button" className="text-button" onClick={viewMovies}>View all movies <span aria-hidden="true">→</span></button>
        </div>
        {listingMessage}
        {current?.movies && (movies.length ? (
          <div className="movie-grid">
            {movies.slice(0, 4).map((movie) => (
              <MovieCard key={movie.id} movie={movie} onOpenMovie={openMovie} />
            ))}
          </div>
        ) : (
          <>
            <p>No movies are showing yet.</p>
            <div className="movie-grid" aria-hidden="true">
              {Array.from({ length: 4 }, (_, index) => (
                <div className="movie-poster movie-poster-placeholder" key={index}><span>CNC</span></div>
              ))}
            </div>
          </>
        ))}
      </section>
    </>
  );

  return (
    <section className="cinema-container catalog-page">
      <h1>Now showing</h1>
      <div className="catalog-filters">
        <label>Search movies <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label>Genre
          <select value={genre} onChange={(event) => setGenre(event.target.value)}>
            <option value="">All genres</option>
            {genres.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label>Show date <input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      </div>
      {listingMessage}
      {current?.movies && (matchingMovies.length ? (
        <div className="movie-grid">
          {matchingMovies.map((movie) => (
            <MovieCard key={movie.id} movie={movie} onOpenMovie={(id) => openMovie(id, date)} />
          ))}
        </div>
      ) : <p>{movies.length ? "No movies match these filters." : "No movies are showing yet."}</p>)}
    </section>
  );
}
