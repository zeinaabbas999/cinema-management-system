const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);

export function youtubeTrailer(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    let id;
    if (url.hostname === "youtu.be") {
      id = /^\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
    } else if (youtubeHosts.has(url.hostname)) {
      id = url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:embed|shorts)\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
    }
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    return { embedUrl: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`, watchUrl: `https://www.youtube.com/watch?v=${id}` };
  } catch { return null; }
}
