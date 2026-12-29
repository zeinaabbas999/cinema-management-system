import test from "node:test";
import assert from "node:assert/strict";
import { youtubeTrailer } from "../src/movies/trailerUrl.js";

test("supported YouTube trailer URLs resolve to a privacy-enhanced embed", () => {
  const id = "AbCdEf123_-";
  for (const url of [
    `https://www.youtube.com/watch?v=${id}&t=30s`,
    `https://youtu.be/${id}?si=example`,
    `https://m.youtube.com/shorts/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
  ]) {
    assert.deepEqual(youtubeTrailer(url), { embedUrl: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`, watchUrl: `https://www.youtube.com/watch?v=${id}` });
  }
});

test("invalid and non-YouTube URLs never become embedded players", () => {
  for (const url of [null, "", "javascript:alert(1)", "https://youtube.com.example.test/watch?v=AbCdEf123_-", "https://youtube.com@evil.test/watch?v=AbCdEf123_-", "https://evil.test/watch?v=AbCdEf123_-", "http://youtu.be/AbCdEf123_-", "https://youtu.be/too-short", "https://www.youtube.com/playlist?list=AbCdEf123_-"]) assert.equal(youtubeTrailer(url), null);
});
