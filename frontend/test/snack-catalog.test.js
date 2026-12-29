import assert from "node:assert/strict";
import { test } from "node:test";
import { compareSnackNames, groupSnacks, snackCategory } from "../src/snacks/snackCatalog.js";

test("automatically separates newly added products by their names", () => {
  const examples = {
    "Salted Lays": "Chips", "Takis": "Chips", "Potato Chips": "Chips", "Lay's Salt & Vinegar": "Chips",
    "M&Ms Peanuts": "Chocolates & Sweets", "Kinder Bueno": "Chocolates & Sweets", Bounty: "Chocolates & Sweets", Twix: "Chocolates & Sweets",
    "Coke Zero": "Drinks", "Diet Pepsi": "Drinks", "Lipton Iced Tea": "Drinks", "Mineral Water": "Drinks",
    "Popcorn Chicken": "Hot snacks", Nachos: "Hot snacks", "Salted Popcorn (Medium)": "Popcorn",
    "Blueberry Slushie": "Slushies", "Mystery Snack": "Other snacks",
  };
  for (const [name, category] of Object.entries(examples)) assert.equal(snackCategory(name), category, name);
});

test("menu and checkout share category ordering while preserving popcorn sizes", () => {
  const names = ["Sprite", "Takis", "Twix", "Nachos", "Blueberry Slushie", "Salted Popcorn (Medium)", "Salted Popcorn (Small)"];
  assert.deepEqual([...names].sort(compareSnackNames), ["Salted Popcorn (Small)", "Salted Popcorn (Medium)", "Blueberry Slushie", "Nachos", "Twix", "Takis", "Sprite"]);
  const groups = groupSnacks(names.map((name, index) => ({ id: String(index), name })));
  assert.deepEqual(groups[0].options.map(option => option.size), ["Small", "Medium"]);
});
