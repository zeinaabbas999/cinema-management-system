const { Router } = require("express");
const multer = require("multer");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const { uploadDirectory } = require("./uploadStorage");

const defaultTitle = "Avengers: Doomsday";
const defaultBanner = "/cnc-cinema-banner.jpg";
const settingsPath = path.join(uploadDirectory, ".homepage-banner.json");
const bannerDirectory = path.join(uploadDirectory, "homepage-banners");
const bannerUrlPattern = /^\/uploads\/homepage-banners\/([a-f0-9-]+\.(?:jpg|png|webp))$/;
const imageTypes = new Map([
  ["image/jpeg", { extension: ".jpg", valid: buffer => buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) }],
  ["image/png", { extension: ".png", valid: buffer => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) }],
  ["image/webp", { extension: ".webp", valid: buffer => buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP" }],
]);

async function readBanner() {
  try {
    const saved = JSON.parse(await fs.readFile(settingsPath, "utf8"));
    if (typeof saved.movieId !== "string") return null;
    if (saved.bannerUrl === defaultBanner) return saved;
    const filename = bannerUrlPattern.exec(saved.bannerUrl)?.[1];
    if (!filename || !(await fs.stat(path.join(bannerDirectory, filename))).isFile()) return null;
    return saved;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function saveBanner(settings) {
  await fs.mkdir(uploadDirectory, { recursive: true });
  const temporaryPath = path.join(uploadDirectory, `.homepage-banner-${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporaryPath, JSON.stringify(settings), { flag: "wx" });
    await fs.rename(temporaryPath, settingsPath);
  } finally {
    await fs.unlink(temporaryPath).catch(() => {});
  }
}

const homepageBanner = Router();

homepageBanner.get("/", async (_req, res) => {
  try {
    const banner = await readBanner();
    const movie = banner && await prisma.movie.findFirst({ where: { id: banner.movieId, status: "NOW_SHOWING" }, select: { title: true } });
    res.set("Cache-Control", "no-store");
    return res.json({ banner: movie && (banner.bannerUrl !== defaultBanner || movie.title === defaultTitle) ? banner : null });
  } catch (error) {
    console.error("Homepage banner lookup failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load the homepage banner." });
  }
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1 } });
const adminHomepageBanner = Router();
adminHomepageBanner.use(requireAuth, (req, res, next) => {
  if (req.user.role !== "ADMIN") return res.status(403).json({ message: "Admin access required." });
  next();
});

adminHomepageBanner.put("/", (req, res) => {
  upload.single("banner")(req, res, async error => {
    if (error) return res.status(400).json({ message: "Select one banner image no larger than 5 MB." });
    const movieId = req.body?.movieId;
    if (typeof movieId !== "string" || !movieId.trim() || movieId.length > 100) return res.status(400).json({ message: "Choose a Now Showing movie." });

    let newImagePath;
    try {
      const movie = await prisma.movie.findFirst({ where: { id: movieId, status: "NOW_SHOWING" }, select: { title: true } });
      if (!movie) return res.status(400).json({ message: "Choose a Now Showing movie." });

      let bannerUrl;
      if (req.file) {
        const type = imageTypes.get(req.file.mimetype);
        if (!type || !type.valid(req.file.buffer)) return res.status(400).json({ message: "Select a valid JPG, PNG or WEBP banner image." });
        await fs.mkdir(bannerDirectory, { recursive: true });
        const filename = randomUUID() + type.extension;
        const imagePath = path.join(bannerDirectory, filename);
        await fs.writeFile(imagePath, req.file.buffer, { flag: "wx" });
        newImagePath = imagePath;
        bannerUrl = `/uploads/homepage-banners/${filename}`;
      } else {
        const current = await readBanner();
        if (current?.movieId === movieId && (current.bannerUrl !== defaultBanner || movie.title === defaultTitle)) bannerUrl = current.bannerUrl;
        else if (movie.title === defaultTitle) bannerUrl = defaultBanner;
        else return res.status(400).json({ message: "Upload a landscape banner for this movie." });
      }

      const banner = { movieId, bannerUrl };
      await saveBanner(banner);
      return res.json({ banner });
    } catch (error) {
      if (newImagePath) await fs.unlink(newImagePath).catch(() => {});
      console.error("Homepage banner update failed:", error.code ?? error.name);
      return res.status(500).json({ message: "Could not save the homepage banner." });
    }
  });
});

module.exports = { homepageBanner, adminHomepageBanner };
