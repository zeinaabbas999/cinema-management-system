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
const categories = ["Popcorn", "Slushies", "Hot snacks", "Chocolates & Sweets", "Chips", "Drinks", "Other snacks"];
const featuredOrder = ["Salted Popcorn", "Caramel Popcorn", "Cheese Popcorn", "Blueberry Slushie", "Raspberry Slushie", "Nachos", "Cola", "Sprite", "Red Bull"];

export function snackCategory(name) {
  if (/\b(chicken|nachos?|hot dogs?|fries|nuggets?|pizza|burgers?|pretzels?|mozzarella sticks?)\b/i.test(name)) return "Hot snacks";
  if (/popcorn/i.test(name)) return "Popcorn";
  if (/slush/i.test(name)) return "Slushies";
  if (/\b(chips|crisps|crackers|lay['’]?s|takis|doritos|pringles|cheetos|ruffles)\b/i.test(name)) return "Chips";
  if (/\b(chocolates?|sweets?|cand(?:y|ies)|gumm(?:y|ies)|bounty|kinder|bueno|twix|snickers|mars|kit[ -]?kat|skittles|oreo|maltesers|m\s*&\s*m['’]?s?)\b/i.test(name)) return "Chocolates & Sweets";
  if (/\b(cola|coke|pepsi|sprite|red bull|iced tea|tea|coffee|juice|water|soda|fanta|mirinda|7[ -]?up|drink|lemonade|milkshake|energy drink)\b/i.test(name)) return "Drinks";
  return "Other snacks";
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
