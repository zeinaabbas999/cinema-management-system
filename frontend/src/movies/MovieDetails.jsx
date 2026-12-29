import { useEffect, useState } from "react";
import { safeMediaUrl } from "./media";
import { youtubeTrailer } from "./trailerUrl";
import TrailerDialog from "./TrailerDialog";

const cinemaTimeZone = "Africa/Cairo";
const dateLabel = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "full",
  timeZone: cinemaTimeZone,
});
const timeLabel = new Intl.DateTimeFormat("en-EG", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: cinemaTimeZone,
});
const priceLabel = new Intl.NumberFormat("en-EG", {
  style: "currency",
  currency: "EGP",
});

export default function MovieDetails({ movieId, initialDate, onBack, onBookShowtime }) {
  const [result, setResult] = useState({});
  const [day, setDay] = useState(initialDate ?? "");
  const [showtimeId, setShowtimeId] = useState("");
  const [bookingSelection, setBookingSelection] = useState("");
  const [trailerOpen, setTrailerOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadMovie() {
      try {
        const response = await fetch("/api/movies/" + encodeURIComponent(movieId), {
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load this movie.");
        setResult({ movie: data.movie });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ error: error.message });
      }
    }

    loadMovie();
    return () => controller.abort();
  }, [movieId]);

  const { movie, error } = result;
  if (!movie) {
    return (
      <section className="cinema-container movie-detail-page">
        <button type="button" onClick={onBack}>Back to movies</button>
        <p role={error ? "alert" : "status"}>{error || "Loading movie…"}</p>
      </section>
    );
  }

  const poster = safeMediaUrl(movie.posterUrl);
  const trailer = youtubeTrailer(movie.trailerUrl);
  const dates = new Map();
  for (const showtime of movie.showtimes) {
    const date = showtime.cinemaDate;
    if (!dates.has(date)) dates.set(date, []);
    dates.get(date).push(showtime);
  }
  const selectedDay = dates.has(day) ? day : dates.keys().next().value;
  const showtimes = dates.get(selectedDay) ?? [];
  const selectedShowtime = showtimes.find((showtime) => showtime.id === showtimeId);
  const showtimesByHall = new Map();
  for (const showtime of showtimes) {
    const hallName = showtime.hall.name;
    if (!showtimesByHall.has(hallName)) showtimesByHall.set(hallName, []);
    showtimesByHall.get(hallName).push(showtime);
  }

  function bookTickets() {
    if (onBookShowtime) {
      onBookShowtime({ movieId: movie.id, showtimeId: selectedShowtime.id });
      return;
    }

    setBookingSelection(
      "Selected " + timeLabel.format(new Date(selectedShowtime.startTime)) +
      " in " + selectedShowtime.hall.name + ". Seat selection will be connected during integration."
    );
  }

  return (
    <section className="cinema-container movie-detail-page">
      <button type="button" onClick={() => onBack(movie.status)}>Back to movies</button>
      {poster && <img className="movie-detail-poster" src={poster} alt="" width="190" />}
      <header className="movie-detail-intro">
        <h1>{movie.title}</h1>
        <p className="movie-detail-meta">{[movie.genre, movie.durationMin + " min", movie.language, movie.ageRating]
          .filter(Boolean).join(" · ")}</p>
        {movie.description && <p>{movie.description}</p>}
        {trailer && <button type="button" className="watch-trailer" onClick={() => setTrailerOpen(true)}>Watch trailer</button>}
      </header>
      <section className="movie-showtimes" aria-labelledby="showtimes-heading">
        <h2 id="showtimes-heading">{movie.status === "COMING_SOON" ? "Coming soon" : "Showtimes"}</h2>
        {movie.status === "COMING_SOON" ? <p>Tickets are not available yet. Check back when bookings open.</p> : showtimes.length === 0 ? <p>No upcoming showtimes for this movie.</p> : (
          <>
            <div className="showtime-date">
              <label htmlFor="showtime-date">Date</label>
              <select id="showtime-date" value={selectedDay} onChange={(event) => {
                setDay(event.target.value);
                setShowtimeId("");
                setBookingSelection("");
              }}>
                {Array.from(dates.keys(), (date) => <option key={date} value={date}>{dateLabel.format(new Date(date))}</option>)}
              </select>
            </div>
            <fieldset className="showtime-options">
              <legend>Select a showtime (Cairo time)</legend>
              {Array.from(showtimesByHall, ([hallName, hallShowtimes]) => (
                <section key={hallName} className="showtime-hall" aria-label={hallName}>
                  <h3>{hallName}</h3>
                  <div className="showtime-slots">
                    {hallShowtimes.map((showtime) => (
                      <label key={showtime.id} className="showtime-slot">
                        <input type="radio" name="showtime" value={showtime.id}
                          checked={showtimeId === showtime.id}
                          aria-label={`${timeLabel.format(new Date(showtime.startTime))}, ${hallName}, ${priceLabel.format(Number(showtime.basePrice))}`}
                          onChange={() => {
                            setShowtimeId(showtime.id);
                            setBookingSelection("");
                          }} />
                        <span>
                          <strong>{timeLabel.format(new Date(showtime.startTime))}</strong>
                          <small>{priceLabel.format(Number(showtime.basePrice))}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                </section>
              ))}
            </fieldset>
            <div className="customer-actions">
              <button type="button" disabled={!selectedShowtime} onClick={bookTickets}>Book tickets</button>
              {selectedShowtime && <span className="showtime-choice">{selectedShowtime.hall.name} · {timeLabel.format(new Date(selectedShowtime.startTime))}</span>}
            </div>
            {bookingSelection && <p role="status">{bookingSelection}</p>}
          </>
        )}
      </section>
      {trailerOpen && trailer && <TrailerDialog trailer={trailer} movieTitle={movie.title} onClose={() => setTrailerOpen(false)} />}
    </section>
  );
}
