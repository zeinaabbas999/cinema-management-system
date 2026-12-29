import { safeMediaUrl } from "./media.js";

export const defaultFeaturedTitle = "Avengers: Doomsday";
export const defaultHomepageBanner = "/cnc-cinema-banner.jpg";

export function featuredMovie(movies, banner) {
  const selected = banner && movies.find(movie => movie.id === banner.movieId);
  if (selected && safeMediaUrl(banner.bannerUrl)) return { movie: selected, image: banner.bannerUrl };
  return { movie: movies.find(movie => movie.title === defaultFeaturedTitle), image: defaultHomepageBanner };
}
