const cairoParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export const cairoShowtimeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short",
});

export function toCairoDateTime(value) {
  const parts = Object.fromEntries(cairoParts.formatToParts(new Date(value)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function fromCairoDateTime(value) {
  const wallTime = Date.parse(value + ":00Z");
  if (!Number.isFinite(wallTime)) throw new Error("Choose a valid Cairo showtime.");
  // Sample both sides of the date to account for Cairo's daylight saving transitions.
  const day = 24 * 60 * 60 * 1000;
  const offsets = new Set([wallTime - day, wallTime, wallTime + day].map(instant =>
    Date.parse(toCairoDateTime(instant) + ":00Z") - instant
  ));
  const candidates = [...offsets].map(offset => wallTime - offset)
    .filter(instant => toCairoDateTime(instant) === value);
  if (candidates.length !== 1) throw new Error("Choose a Cairo time outside the daylight saving transition.");
  return new Date(candidates[0]).toISOString();
}
