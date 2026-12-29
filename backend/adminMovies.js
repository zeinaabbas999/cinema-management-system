
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { randomUUID } = require("crypto");
const { uploadDirectory } = require("./uploadStorage");

const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const { ReservationConflict } = require("./upcomingReservations");
const { affectedScreenings, cancelAffectedScreenings } = require("./showtimeCancellation");

const adminMovies = Router();

const VALID_STATUSES = ["COMING_SOON", "NOW_SHOWING", "ARCHIVED"];

const STRING_FIELDS = [
  "description",
  "genre",
  "language",
  "ageRating",
  "posterUrl",
  "trailerUrl",
];

// Only administrators can access these routes.
function requireAdmin(req, res, next) {
  if (req.user.role !== "ADMIN") {
    return res.status(403).json({ message: "Admin access required." });
  }

  next();
}

adminMovies.use(requireAuth, requireAdmin);

async function updateMovieScheduleSafely(movieId, data, cancellation, actorId) {
  return prisma.$transaction(async tx => {
    const existing = await tx.movie.findUnique({ where: { id: movieId } });
    if (!existing) return null;
    if (data.status !== undefined && data.status !== "NOW_SHOWING" && (data.status !== existing.status || cancellation)) await cancelAffectedScreenings(tx, { movieId }, cancellation, actorId);
    if (data.durationMin !== undefined && data.durationMin !== existing.durationMin && await tx.showtime.count({
      where: { movieId, status: "SCHEDULED", startTime: { gt: new Date() } },
    })) throw new ReservationConflict("Cannot change movie duration while future showtimes are scheduled.");
    return tx.movie.update({ where: { id: movieId }, data });
  }, { isolationLevel: "Serializable", timeout: 60000 });
}

// Configure movie poster uploads.
const uploadStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(uploadDirectory, "movie-posters");

    fs.mkdir(uploadDir, { recursive: true }, (error) => {
      cb(error, uploadDir);
    });
  },
  filename: (req, file, cb) => {
    const extensions = {
      "image/jpeg": ".jpg",
      "image/png": ".png",
      "image/webp": ".webp",
      "image/gif": ".gif",
    };

    cb(null, randomUUID() + extensions[file.mimetype]);
  },
});

const uploadPoster = multer({
  storage: uploadStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      return cb(
        new Error("Only JPG, PNG, WEBP, and GIF images are allowed.")
      );
    }

    cb(null, true);
  },
});

// Upload a movie poster.
adminMovies.post("/upload-poster", (req, res) => {
  uploadPoster.single("poster")(req, res, (error) => {
    if (error) {
      return res.status(400).json({ message: error.message });
    }

    if (!req.file) {
      return res.status(400).json({
        message: "Please select a poster image.",
      });
    }

    return res.status(201).json({
      posterUrl: `/uploads/movie-posters/${req.file.filename}`,
    });
  });
});

// Validate optional movie fields.
function validateOptionalFields(body) {
  for (const field of STRING_FIELDS) {
    if (
      body[field] !== undefined &&
      body[field] !== null &&
      typeof body[field] !== "string"
    ) {
      return `Invalid value for ${field}.`;
    }
  }

  if (
    body.status !== undefined &&
    !VALID_STATUSES.includes(body.status)
  ) {
    return "Invalid movie status.";
  }

  return null;
}

// Get all movies, including archived movies.
adminMovies.get("/", async (req, res) => {
  try {
    const movies = await prisma.movie.findMany({
      orderBy: { title: "asc" },
    });

    return res.json({ movies });
  } catch (error) {
    console.error("Admin movie lookup failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load movies." });
  }
});

// Add a new movie.
adminMovies.post("/", async (req, res) => {
  try {
    const body = req.body ?? {};
    const {
      title,
      durationMin,
      status,
    } = body;

    if (
      typeof title !== "string" ||
      !title.trim() ||
      !Number.isInteger(durationMin) ||
      durationMin <= 0
    ) {
      return res.status(400).json({
        message: "A title and a positive whole-number duration are required.",
      });
    }

    const validationError = validateOptionalFields(body);

    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    const data = {
      title: title.trim(),
      durationMin,
    };

    for (const field of STRING_FIELDS) {
      if (body[field] !== undefined) {
        data[field] = body[field];
      }
    }

    if (status !== undefined) {
      data.status = status;
    }

    const movie = await prisma.movie.create({ data });

    return res.status(201).json({ movie });
  } catch (error) {
    console.error("Movie creation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not create movie." });
  }
});

// Edit an existing movie.
adminMovies.patch("/:movieId", async (req, res) => {
  try {
    const body = req.body ?? {};
    const {
      title,
      durationMin,
    } = body;

    const allowedFields = [
      "title",
      "durationMin",
      ...STRING_FIELDS,
      "status",
      "cancellation",
    ];

    const hasUnknownField = Object.keys(body).some(
      (field) => !allowedFields.includes(field)
    );

    if (hasUnknownField || Object.keys(body).length === 0) {
      return res.status(400).json({
        message: "Provide valid movie fields to update.",
      });
    }

    if (
      (title !== undefined &&
        (typeof title !== "string" || !title.trim())) ||
      (durationMin !== undefined &&
        (!Number.isInteger(durationMin) || durationMin <= 0))
    ) {
      return res.status(400).json({
        message: "Invalid title or duration.",
      });
    }

    const validationError = validateOptionalFields(body);

    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    const data = {};

    for (const field of STRING_FIELDS) {
      if (body[field] !== undefined) {
        data[field] = body[field];
      }
    }

    if (title !== undefined) data.title = title.trim();
    if (durationMin !== undefined) data.durationMin = durationMin;
    if (body.status !== undefined) data.status = body.status;

    const movie = await updateMovieScheduleSafely(req.params.movieId, data, body.cancellation, req.user.id);
    if (!movie) return res.status(404).json({ message: "Movie not found." });

    return res.json({ movie });
  } catch (error) {
    if (error instanceof ReservationConflict || error.code === "P2034") return res.status(409).json({ message: error instanceof ReservationConflict ? error.message : "The schedule changed. Try again." });
    if (error.code === "P2025") {
      return res.status(404).json({ message: "Movie not found." });
    }

    console.error("Movie update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update movie." });
  }
});

// Archive a movie.
adminMovies.get("/:movieId/cancellation-impact", async (req, res) => {
  try {
    const movie = await prisma.movie.findUnique({ where: { id: req.params.movieId }, select: { id: true } });
    if (!movie) return res.status(404).json({ message: "Movie not found." });
    const [screenings, relatedShowtimes] = await Promise.all([
      affectedScreenings(prisma, { movieId: movie.id }),
      prisma.showtime.count({ where: { movieId: movie.id } }),
    ]);
    return res.json({ screenings, relatedShowtimes });
  } catch (error) { return res.status(500).json({ message: "Could not load affected screenings." }); }
});

adminMovies.patch("/:movieId/archive", async (req, res) => {
  try {
    const movie = await updateMovieScheduleSafely(req.params.movieId, { status: "ARCHIVED" }, req.body?.cancellation, req.user.id);
    if (!movie) return res.status(404).json({ message: "Movie not found." });

    return res.json({ movie });
  } catch (error) {
    if (error instanceof ReservationConflict || error.code === "P2034") return res.status(409).json({ message: error instanceof ReservationConflict ? error.message : "The schedule changed. Try again." });
    if (error.code === "P2025") {
      return res.status(404).json({ message: "Movie not found." });
    }

    console.error("Movie archive failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not archive movie." });
  }
});

// Restore an archived movie to the status specified by the admin.
adminMovies.patch("/:movieId/restore", async (req, res) => {
  try {
    const { status } = req.body ?? {};

    if (!["COMING_SOON", "NOW_SHOWING"].includes(status)) {
      return res.status(400).json({
        message: "Choose COMING_SOON or NOW_SHOWING as the restore status.",
      });
    }

    const existingMovie = await prisma.movie.findUnique({
      where: { id: req.params.movieId },
    });

    if (!existingMovie) {
      return res.status(404).json({ message: "Movie not found." });
    }

    if (existingMovie.status !== "ARCHIVED") {
      return res.status(409).json({
        message: "Only archived movies can be restored.",
      });
    }

    const movie = await prisma.movie.update({
      where: { id: req.params.movieId },
      data: { status },
    });

    return res.json({ movie });
  } catch (error) {
    console.error("Movie restore failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not restore movie." });
  }
});

// Delete a movie.
adminMovies.delete("/:movieId", async (req, res) => {
  try {
    await prisma.movie.delete({
      where: { id: req.params.movieId },
    });

    return res.json({ message: "Movie deleted successfully." });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ message: "Movie not found." });
    }

    if (error.code === "P2003" || error.code === "P2014") {
      return res.status(409).json({
        message: "This movie has related records and cannot be deleted. Archive it instead.",
      });
    }

    console.error("Movie deletion failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not delete movie." });
  }
});

module.exports = adminMovies;
