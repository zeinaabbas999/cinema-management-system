import { safeMediaUrl } from "./media";

export default function MovieCard({ movie, onOpenMovie }) {
  const poster = safeMediaUrl(movie.posterUrl);
  const metadata = [movie.genre, movie.language, movie.ageRating, movie.durationMin + " min"];

  return (
    <article className="movie-card">
      <h3>
        <button type="button" className="movie-card-link" onClick={() => onOpenMovie(movie.id)}
          aria-label={(movie.status === "COMING_SOON" ? "View details for " : "View showtimes for ") + movie.title}>
          <span className="movie-poster">
            {poster ? <img src={poster} alt="" loading="lazy" /> : <span>CNC</span>}
          </span>
          <span className="movie-card-title">{movie.title}</span>
        </button>
      </h3>
      <p>{metadata.filter(Boolean).join(" · ")}</p>
    </article>
  );
}
