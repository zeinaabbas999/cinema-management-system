import { useEffect, useState } from "react";
import { featuredMovie } from "./homepageBannerDefaults.js";

export default function HomepageHero({ movies, onOpenMovie, onBrowse }) {
  const [banner, setBanner] = useState(null);
  const [failedImage, setFailedImage] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/homepage-banner", { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (!controller.signal.aborted) setBanner(data?.banner ?? null); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const { movie, image } = featuredMovie(movies, banner?.bannerUrl === failedImage ? null : banner);
  return <section className="cinema-hero">
    {image !== failedImage && <img className="cinema-hero-artwork" src={image} alt="" fetchPriority="high" onError={() => setFailedImage(image)} />}
    <div className="cinema-container cinema-hero-inner">
      <h1>{movie?.title ?? "Cairo National Cinema"}</h1>
      {movie?.description && <p>{movie.description}</p>}
      <button type="button" onClick={() => movie ? onOpenMovie(movie.id) : onBrowse()}>
        {movie ? (movie.showDates?.length ? "Book tickets" : "View movie") : "Browse movies"}
      </button>
    </div>
  </section>;
}
