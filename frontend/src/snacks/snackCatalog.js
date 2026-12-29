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

const popcornName = /^((?:Salted|Caramel|Cheese) Popcorn)(?: \((Small|Medium|Large)\))?$/;
const otherSizedName = /^((?:Blueberry|Raspberry) Slushie|Nachos)(?: \((Regular|Medium)\))?$/;
const sizes = ["Small", "Regular", "Medium", "Large"];
const categories = ["Popcorn", "Slushies", "Nachos", "Drinks"];
const featuredOrder = ["Salted Popcorn", "Caramel Popcorn", "Cheese Popcorn", "Blueberry Slushie", "Raspberry Slushie", "Nachos", "Cola", "Sprite", "Red Bull"];

export function snackCategory(name) {
  if (/popcorn/i.test(name)) return "Popcorn";
  if (/slush/i.test(name)) return "Slushies";
  if (/nacho/i.test(name)) return "Nachos";
  return "Drinks";
}

export function compareSnackNames(a, b) {
  const categoryOrder = categories.indexOf(snackCategory(a)) - categories.indexOf(snackCategory(b));
  if (categoryOrder) return categoryOrder;
  const baseName = name => name.replace(/ \((Small|Regular|Medium|Large)\)$/, "");
  const rank = name => {
    const index = featuredOrder.indexOf(baseName(name));
    return index === -1 ? featuredOrder.length : index;
  };
  const nameOrder = rank(a) - rank(b) || baseName(a).localeCompare(baseName(b));
  if (nameOrder) return nameOrder;
  const sizeRank = name => sizes.indexOf(/\((Small|Regular|Medium|Large)\)$/.exec(name)?.[1] ?? (otherSizedName.test(name) ? "Regular" : "Medium"));
  return sizeRank(a) - sizeRank(b) || a.localeCompare(b);
}

export function groupSnacks(catalog) {
  const groups = new Map();
  for (const snack of catalog) {
    const popcorn = popcornName.exec(snack.name);
    const match = popcorn ?? otherSizedName.exec(snack.name);
    const name = match ? match[1] : snack.name;
    const key = match ? name : snack.id;
    if (!groups.has(key)) groups.set(key, { key, name, isPopcorn: Boolean(popcorn), hasSizes: Boolean(match), options: [] });
    groups.get(key).options.push({ ...snack, size: match ? (match[2] ?? (popcorn ? "Medium" : "Regular")) : null });
  }
  for (const { options } of groups.values()) {
    options.sort((a, b) => sizes.indexOf(a.size) - sizes.indexOf(b.size));
  }
  return [...groups.values()].sort((a, b) => compareSnackNames(a.name, b.name));
}

export function selectedSnack(group, id) {
  return group.options.find((snack) => snack.id === id)
    ?? group.options.find((snack) => snack.size === (group.isPopcorn ? "Medium" : "Regular") && snack.stockQuantity !== 0)
    ?? group.options.find((snack) => snack.stockQuantity !== 0)
    ?? group.options[0];
}
