
const express = require("express");
const multer = require("multer");
const path = require("node:path");
const fs = require("node:fs/promises");
const { randomUUID } = require("node:crypto");
const { uploadDirectory } = require("./uploadStorage");
const prisma = require("./db");
const { requireAuth } = require("./auth");

const adminSnacks = express.Router();

function requireAdmin(req, res, next) {
  if (req.user?.role !== "ADMIN") {
    return res.status(403).json({ message: "Admin access required." });
  }

  next();
}

adminSnacks.use(requireAuth, requireAdmin);

const imageTypes = new Map([
  ["image/jpeg", { extension: ".jpg", valid: buffer => buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) }],
  ["image/png", { extension: ".png", valid: buffer => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) }],
  ["image/webp", { extension: ".webp", valid: buffer => buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP" }],
  ["image/gif", { extension: ".gif", valid: buffer => ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6)) }],
]);
const uploadSnackImage = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

adminSnacks.post("/upload-image", (req, res) => {
  uploadSnackImage.single("image")(req, res, async error => {
    if (error) return res.status(400).json({ message: "Select one image no larger than 5 MB." });
    const type = imageTypes.get(req.file?.mimetype);
    if (!type || !type.valid(req.file.buffer)) {
      return res.status(400).json({ message: "Select a valid JPG, PNG, WEBP or GIF image." });
    }
    try {
      const directory = path.join(uploadDirectory, "snack-images");
      const filename = randomUUID() + type.extension;
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(path.join(directory, filename), req.file.buffer, { flag: "wx" });
      return res.status(201).json({ imageUrl: `/uploads/snack-images/${filename}` });
    } catch (err) {
      console.error("Snack image upload failed:", err.code ?? err.name);
      return res.status(500).json({ message: "Could not save the snack image." });
    }
  });
});

const orderStatuses = [
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "COLLECTED",
  "CANCELLED",
];

// List all snacks.
adminSnacks.get("/", async (req, res) => {
  try {
    const snacks = await prisma.snack.findMany({
      orderBy: { createdAt: "desc" },
    });

    return res.json({ snacks });
  } catch (error) {
    console.error("Snack listing failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load snacks." });
  }
});

// Add a snack.
adminSnacks.post("/", async (req, res) => {
  const {
    name,
    description,
    imageUrl,
    price,
    stockQuantity,
    isAvailable,
  } = req.body ?? {};

  const cleanName = typeof name === "string" ? name.trim() : "";
  const numericPrice = Number(price);
  const stock = stockQuantity === undefined ? 0 : stockQuantity;

  if (
    !cleanName ||
    cleanName.length > 100 ||
    price === undefined ||
    !Number.isFinite(numericPrice) ||
    numericPrice < 0 ||
    !Number.isInteger(stock) ||
    stock < 0
  ) {
    return res.status(400).json({ message: "Enter valid snack details." });
  }

  if (
    (description !== undefined && description !== null &&
      typeof description !== "string") ||
    (imageUrl !== undefined && imageUrl !== null &&
      typeof imageUrl !== "string") ||
    (isAvailable !== undefined && typeof isAvailable !== "boolean")
  ) {
    return res.status(400).json({ message: "Enter valid snack details." });
  }

  try {
    const snack = await prisma.snack.create({
      data: {
        name: cleanName,
        description: description ?? null,
        imageUrl: imageUrl ?? null,
        price: numericPrice,
        stockQuantity: stock,
        isAvailable: isAvailable ?? true,
      },
    });

    return res.status(201).json({ snack });
  } catch (error) {
    console.error("Snack creation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not add snack." });
  }
});

// Update a snack.
adminSnacks.patch("/:snackId", async (req, res) => {
  const allowedFields = [
    "name",
    "description",
    "imageUrl",
    "price",
    "stockQuantity",
    "isAvailable",
  ];

  const updates = req.body ?? {};
  const fields = Object.keys(updates);

  if (
    fields.length === 0 ||
    fields.some((field) => !allowedFields.includes(field))
  ) {
    return res.status(400).json({ message: "Invalid snack update fields." });
  }

  if (
    ("name" in updates &&
      (typeof updates.name !== "string" ||
        !updates.name.trim() ||
        updates.name.trim().length > 100)) ||
    ("description" in updates &&
      updates.description !== null &&
      typeof updates.description !== "string") ||
    ("imageUrl" in updates &&
      updates.imageUrl !== null &&
      typeof updates.imageUrl !== "string") ||
    ("price" in updates &&
      (!Number.isFinite(Number(updates.price)) || Number(updates.price) < 0)) ||
    ("stockQuantity" in updates &&
      (!Number.isInteger(updates.stockQuantity) ||
        updates.stockQuantity < 0)) ||
    ("isAvailable" in updates && typeof updates.isAvailable !== "boolean")
  ) {
    return res.status(400).json({ message: "Enter valid snack details." });
  }

  try {
    const data = { ...updates };

    if (data.name !== undefined) data.name = data.name.trim();
    if (data.price !== undefined) data.price = Number(data.price);

    const snack = await prisma.snack.update({
      where: { id: req.params.snackId },
      data,
    });

    return res.json({ snack });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ message: "Snack not found." });
    }

    console.error("Snack update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update snack." });
  }
});

// Delete a snack.
adminSnacks.delete("/:snackId", async (req, res) => {
  try {
    await prisma.snack.delete({
      where: { id: req.params.snackId },
    });

    return res.json({ message: "Snack deleted successfully." });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ message: "Snack not found." });
    }

    if (error.code === "P2003" || error.code === "P2014") {
      return res.status(409).json({
        message: "This snack has related orders and cannot be deleted.",
      });
    }

    console.error("Snack deletion failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not delete snack." });
  }
});

// List snack orders.
adminSnacks.get("/orders", async (req, res) => {
  try {
    const orders = await prisma.snackOrder.findMany({
      include: {
        items: {
          include: { snack: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return res.json({ orders });
  } catch (error) {
    console.error("Snack order listing failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load snack orders." });
  }
});

// Update a snack order status.
adminSnacks.patch("/orders/:orderId/status", async (req, res) => {
  const { status } = req.body ?? {};

  if (!orderStatuses.includes(status)) {
    return res.status(400).json({ message: "Invalid snack order status." });
  }

  try {
    const order = await prisma.snackOrder.update({
      where: { id: req.params.orderId },
      data: { status },
    });

    return res.json({ order });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ message: "Snack order not found." });
    }

    console.error("Snack order update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update snack order." });
  }
});

module.exports = adminSnacks;
