import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultHomepageBanner, featuredMovie } from "../src/movies/homepageBannerDefaults.js";

const avengers = { id: "avengers", title: "Avengers: Doomsday", showDates: [] };
const dune = { id: "dune", title: "Dune: Part Three", showDates: ["2026-12-30"] };

test("default artwork stays paired with Avengers independently of showtime ordering", () => {
  assert.deepEqual(featuredMovie([dune, avengers], null), { movie: avengers, image: defaultHomepageBanner });
  assert.deepEqual(featuredMovie([dune], null), { movie: undefined, image: defaultHomepageBanner });
});

test("saved homepage banner features the selected now-showing movie", () => {
  const banner = { movieId: dune.id, bannerUrl: "/uploads/homepage-banners/movie.jpg" };
  assert.deepEqual(featuredMovie([avengers, dune], banner), { movie: dune, image: banner.bannerUrl });
  assert.deepEqual(featuredMovie([avengers], banner), { movie: avengers, image: defaultHomepageBanner });
});
