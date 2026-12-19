const express = require("express");
const prisma = require("./db"); // matches your repo's Prisma client export if named differently
const { requireAuth } = require("./auth");

const router = express.Router();

router.use(requireAuth);

// GET /api/notifications - list signed-in customer's notifications
router.get("/", async (req, res) => {
  try {
    const unreadOnly = req.query.unread === "true";

    const notifications = await prisma.notification.findMany({
      where: {
        userId: req.user.id,
        ...(unreadOnly ? { isRead: false } : {}),
      },
      orderBy: { createdAt: "desc" },
    });

    const unreadCount = await prisma.notification.count({
      where: {
        userId: req.user.id,
        isRead: false,
      },
    });

    return res.json({ notifications, unreadCount });
  } catch (err) {
    console.error("GET /api/notifications error:", err);
    return res.status(500).json({ error: "Failed to load notifications" });
  }
});

// PATCH /api/notifications/read-all - mark all of the signed-in user's notifications read
router.patch("/read-all", async (req, res) => {
  try {
    const result = await prisma.notification.updateMany({
      where: {
        userId: req.user.id,
        isRead: false,
      },
      data: { isRead: true },
    });

    return res.json({ updatedCount: result.count });
  } catch (err) {
    console.error("PATCH /api/notifications/read-all error:", err);
    return res.status(500).json({ error: "Failed to mark notifications as read" });
  }
});

// PATCH /api/notifications/:id/read - mark one owned notification read
router.patch("/:id/read", async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.notification.findFirst({
      where: { id, userId: req.user.id },
      select: { id: true, isRead: true },
    });

    if (!existing) {
      return res.status(404).json({ error: "Notification not found" });
    }

    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true },
    });

    return res.json({ notification: updated });
  } catch (err) {
    console.error("PATCH /api/notifications/:id/read error:", err);
    return res.status(500).json({ error: "Failed to mark notification as read" });
  }
});

module.exports = router;