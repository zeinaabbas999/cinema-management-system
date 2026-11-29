const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");

const adminUsers = Router();
const roles = ["CUSTOMER", "STAFF", "ADMIN"];
const pageSize = 20;
const userFields = { id: true, name: true, email: true, role: true, isActive: true };

adminUsers.use(requireAuth, (req, res, next) => {
  if (req.user.role !== "ADMIN") {
    return res.status(403).json({ message: "Admin access required." });
  }
  return next();
});

adminUsers.get("/", async (req, res) => {
  const { search = "", page = "1" } = req.query;
  if (
    typeof search !== "string" || search.length > 254 ||
    typeof page !== "string" || !/^\d+$/.test(page) ||
    Number(page) < 1 || Number(page) > 100000
  ) {
    return res.status(400).json({ message: "Invalid user search or page." });
  }

  const term = search.trim().replace(/[\\%_]/g, "\\$&");
  const match = { contains: term, mode: "insensitive" };
  const where = term ? { OR: [{ name: match }, { email: match }] } : {};
  const pageNumber = Number(page);

  try {
    const [total, users] = await prisma.$transaction([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where, select: userFields, orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (pageNumber - 1) * pageSize, take: pageSize,
      }),
    ], { isolationLevel: "RepeatableRead" });

    return res.json({ users, total, page: pageNumber, pageSize, currentUserId: req.user.id });
  } catch (error) {
    console.error("Admin user lookup failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load users." });
  }
});

adminUsers.patch("/:userId", async (req, res) => {
  const body = req.body ?? {};
  const keys = Object.keys(body);
  const { role, isActive } = body;
  if (
    !keys.length || keys.some((key) => key !== "role" && key !== "isActive") ||
    (keys.includes("role") && !roles.includes(role)) ||
    (keys.includes("isActive") && typeof isActive !== "boolean")
  ) {
    return res.status(400).json({ message: "Send a valid role, account status, or both." });
  }

  const { userId } = req.params;
  if (userId === req.user.id) {
    return res.status(409).json({ message: "You cannot change your own role or account status here." });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Read authorization again inside the transaction so simultaneous demotions cannot lock out the team.
      const actor = await tx.user.findFirst({
        where: { id: req.user.id, role: "ADMIN", isActive: true },
        select: { id: true },
      });
      if (!actor) return { status: 403, message: "Admin access required." };

      const target = await tx.user.findUnique({ where: { id: userId }, select: userFields });
      if (!target) return { status: 404, message: "User not found." };

      const data = {};
      if (role !== undefined && role !== target.role) data.role = role;
      if (isActive !== undefined && isActive !== target.isActive) data.isActive = isActive;
      if (!Object.keys(data).length) return { user: target };

      const user = await tx.user.update({ where: { id: userId }, data, select: userFields });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          entityType: "User",
          entityId: user.id,
          action: "USER_ACCESS_UPDATED",
          details: {
            before: { role: target.role, isActive: target.isActive },
            after: { role: user.role, isActive: user.isActive },
          },
        },
      });

      return { user };
    }, { isolationLevel: "Serializable" });

    if (result.status) return res.status(result.status).json({ message: result.message });
    return res.json({ user: result.user });
  } catch (error) {
    if (error.code === "P2034") {
      return res.status(409).json({ message: "User access changed. Refresh and try again." });
    }
    console.error("Admin user update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update this user." });
  }
});

module.exports = adminUsers;
