const { createHash } = require("node:crypto");
const path = require("node:path");
const { hashPassword } = require("../password");
const movies = require("./seed-movies");

const halls = [
  { name: "Standard 1", rows: 10, seatsPerRow: 15, price: "150.00" },
  { name: "Standard 2", rows: 10, seatsPerRow: 15, price: "150.00" },
  { name: "IMAX", rows: 15, seatsPerRow: 20, price: "220.00" },
  { name: "4DX", rows: 5, seatsPerRow: 10, price: "260.00" },
];

const snackSizes = [
  ["nachos", "Nachos", "Tortilla chips served with cheese sauce and salsa.", "75.00", "90.00"],
  ["blueberry-slushie", "Blueberry Slushie", "Frozen blueberry-flavored drink.", "45.00", "55.00"],
  ["raspberry-slushie", "Raspberry Slushie", "Frozen raspberry-flavored drink.", "45.00", "55.00"],
];

const snacks = [
  ["salted-popcorn-small", "Salted Popcorn (Small)", "Freshly popped popcorn tossed with salt.", "50.00", "salted-popcorn"],
  ["salted-popcorn", "Salted Popcorn (Medium)", "Freshly popped popcorn tossed with salt.", "65.00", "salted-popcorn"],
  ["salted-popcorn-large", "Salted Popcorn (Large)", "Freshly popped popcorn tossed with salt.", "80.00", "salted-popcorn"],
  ["caramel-popcorn-small", "Caramel Popcorn (Small)", "Crunchy popcorn coated in caramel.", "60.00", "salted-popcorn"],
  ["caramel-popcorn-medium", "Caramel Popcorn (Medium)", "Crunchy popcorn coated in caramel.", "75.00", "salted-popcorn"],
  ["caramel-popcorn-large", "Caramel Popcorn (Large)", "Crunchy popcorn coated in caramel.", "90.00", "salted-popcorn"],
  ["cheese-popcorn-small", "Cheese Popcorn (Small)", "Fresh popcorn tossed with cheese seasoning.", "60.00", "salted-popcorn"],
  ["cheese-popcorn-medium", "Cheese Popcorn (Medium)", "Fresh popcorn tossed with cheese seasoning.", "75.00", "salted-popcorn"],
  ["cheese-popcorn-large", "Cheese Popcorn (Large)", "Fresh popcorn tossed with cheese seasoning.", "90.00", "salted-popcorn"],
  ["cola", "Cola", "Chilled Coca-Cola.", "35.00", "cola"],
  ["sprite", "Sprite", "Chilled lemon-lime soda.", "35.00", "sprite"],
  ["red-bull", "Red Bull", "Original Red Bull served chilled.", "55.00", "red-bull"],
].map(([slug, name, description, price, image]) => ({
  slug, name, description, price, imageUrl: image ? "/demo/snacks/" + image + ".png" : null,
}));

function demoId(key) {
  const hex = createHash("sha256").update("cnc-demo:" + key).digest("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16),
    "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}

async function seedSnackSizes(tx) {
  for (const [slug, name, description, regularPrice, mediumPrice] of snackSizes) {
    const shared = { description, imageUrl: `/demo/snacks/${slug}.png`, isAvailable: true, stockQuantity: 60 };
    const regularName = `${name} (Regular)`;
    if (!await tx.snack.findFirst({ where: { name: regularName }, select: { id: true } })) {
      const existing = await tx.snack.findFirst({ where: { name }, select: { id: true } });
      if (existing) {
        // Preserve existing order references, prices and inventory.
        await tx.snack.update({ where: { id: existing.id }, data: { name: regularName } });
      } else {
        await tx.snack.createMany({ data: [{ ...shared, id: demoId(`snack:${slug}`), name: regularName, price: regularPrice }], skipDuplicates: true });
      }
    }
    const mediumName = `${name} (Medium)`;
    if (!await tx.snack.findFirst({ where: { name: mediumName }, select: { id: true } })) {
      await tx.snack.createMany({ data: [{ ...shared, id: demoId(`snack:${slug}-medium`), name: mediumName, price: mediumPrice }], skipDuplicates: true });
    }
    await tx.snack.updateMany({
      where: { name: { in: [regularName, mediumName] }, OR: [{ imageUrl: null }, { imageUrl: `/demo/snacks/${slug}.jpg` }] },
      data: { imageUrl: shared.imageUrl },
    });
  }
}

function demoSchedule(now) {
  const cairoDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const firstDay = new Date(cairoDay + "T00:00:00Z");
  return movies.flatMap((movie, index) => [11, 15, 19].map((hour, screening) => {
    const hall = halls[(index + screening) % halls.length];
    const startTime = new Date(firstDay);
    startTime.setUTCDate(startTime.getUTCDate() + 2 + Math.floor(index / halls.length));
    startTime.setUTCHours(hour + (index + screening) % 2);
    return {
      id: demoId("showtime:" + movie.slug + ":" + screening),
      movieId: demoId("movie:" + movie.slug),
      hallId: demoId("hall:" + hall.name),
      startTime,
      endTime: new Date(startTime.getTime() + movie.durationMin * 60_000),
      basePrice: hall.price,
      status: "SCHEDULED",
    };
  }));
}

async function seed(db, now) {
  const snackData = snacks.map(({ slug, ...snack }) => ({
    ...snack, id: demoId("snack:" + slug), isAvailable: true, stockQuantity: 60,
  }));
  const users = await Promise.all(["Admin", "Sarah", "Jana", "Sheraz", "Zeina"].map(async (name) => ({
    name, email: name.toLowerCase() + "@cnc-demo.example",
    role: name === "Admin" ? "ADMIN" : "CUSTOMER",
    passwordHash: await hashPassword("testtest12345678"),
  })));
  await db.$transaction(async (tx) => {
    await tx.user.createMany({ data: users, skipDuplicates: true });
    await tx.movie.createMany({
      data: movies.map(({ slug, ...movie }) => ({
        ...movie, id: demoId("movie:" + slug), status: "NOW_SHOWING",
        posterUrl: "/demo/movies/" + slug + ".jpg",
      })),
      skipDuplicates: true,
    });
    await tx.snack.createMany({
      data: snackData,
      skipDuplicates: true,
    });
    await seedSnackSizes(tx);
    await tx.snack.updateMany({
      where: { id: demoId("snack:salted-popcorn"), name: "Salted Popcorn" },
      data: { name: "Salted Popcorn (Medium)" },
    });
    for (const { id, imageUrl } of snackData) {
      if (!imageUrl) continue;
      await tx.snack.updateMany({
        where: { id, OR: [{ imageUrl: null }, { imageUrl: imageUrl.replace(/\.png$/, ".jpg") }] },
        data: { imageUrl },
      });
    }
    for (const hall of halls) {
      const id = demoId("hall:" + hall.name);
      await tx.hall.upsert({
        where: { id }, update: {},
        create: { id, name: hall.name, seats: { createMany: {
          data: Array.from({ length: hall.rows * hall.seatsPerRow }, (_, index) => ({
            rowLabel: String.fromCharCode(65 + Math.floor(index / hall.seatsPerRow)),
            seatNumber: index % hall.seatsPerRow + 1,
          })),
        } } },
      });
    }
    for (const showtime of demoSchedule(now)) {
      await tx.showtime.upsert({ where: { id: showtime.id }, update: {}, create: showtime });
    }
  }, { timeout: 30_000 });
}

async function main() {
  require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL in backend/.env first.");
  const url = new URL(process.env.DATABASE_URL);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Run this demo seed against a local PostgreSQL database.");
  }
  const db = require("../db");
  try {
    await seed(db, new Date());
    console.log(`Demo seed ready: ${movies.length} movies, ${movies.length * 3} showtimes, 4 halls, 650 seats, ${snacks.length + snackSizes.length * 2} snacks and 5 demo accounts.`);
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { demoSchedule, seed, seedSnackSizes };
