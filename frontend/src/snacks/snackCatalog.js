import { safeMediaUrl } from "../movies/media.js";

export const popcornPhoto = "/demo/snacks/salted-popcorn.png";

const legacySnackPhoto = /^(\/demo\/snacks\/(?:cola|sprite|blueberry-slushie|raspberry-slushie))\.jpg$/;
const defaultSnackPhotos = new Map([
  ["Blueberry Slushie", "/demo/snacks/blueberry-slushie.png"],
  ["Cola", "/demo/snacks/cola.png"],
  ["Raspberry Slushie", "/demo/snacks/raspberry-slushie.png"],
  ["Sprite", "/demo/snacks/sprite.png"],
  ["Red Bull", "/demo/snacks/red-bull.png"],
  ["Nachos", "/demo/snacks/nachos.png"],
]);

export function snackPhoto(group, imageUrl) {
  if (group.isPopcorn) return popcornPhoto;
  return safeMediaUrl(imageUrl)?.replace(legacySnackPhoto, "$1.png") ?? defaultSnackPhotos.get(group.name);
}

const popcornName = /^(Salted|Caramel|Cheese) Popcorn(?: \((Small|Medium|Large)\))?$/;
const sizes = ["Small", "Medium", "Large"];

export function groupSnacks(catalog) {
  const groups = new Map();
  for (const snack of catalog) {
    const match = popcornName.exec(snack.name);
    const name = match ? match[1] + " Popcorn" : snack.name;
    const key = match ? name : snack.id;
    if (!groups.has(key)) groups.set(key, { key, name, isPopcorn: Boolean(match), options: [] });
    groups.get(key).options.push({ ...snack, size: match ? (match[2] ?? "Medium") : null });
  }
  for (const { options } of groups.values()) {
    options.sort((a, b) => sizes.indexOf(a.size) - sizes.indexOf(b.size));
  }
  return [...groups.values()];
}

export function selectedSnack(group, id) {
  return group.options.find((snack) => snack.id === id)
    ?? group.options.find((snack) => snack.size === "Medium" && snack.stockQuantity !== 0)
    ?? group.options.find((snack) => snack.stockQuantity !== 0)
    ?? group.options[0];
}
