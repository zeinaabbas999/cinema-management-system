
const { Router } = require("express");
const prisma = require("./db");
const { requireAuth } = require("./auth");
const { hasUpcomingReservations, ReservationConflict } = require("./upcomingReservations");
const { affectedScreenings, cancelAffectedScreenings } = require("./showtimeCancellation");

const adminHalls = Router();

const VALID_SEAT_TYPES = ["STANDARD", "PREMIUM", "ACCESSIBLE"];

function requireAdmin(req, res, next) {
  if (req.user.role !== "ADMIN") {
    return res.status(403).json({ message: "Admin access required." });
  }

  next();
}

adminHalls.use(requireAuth, requireAdmin);

// Get all halls and their seats.
adminHalls.get("/", async (req, res) => {
  try {
    const halls = await prisma.hall.findMany({
      include: {
        seats: {
          orderBy: [{ rowLabel: "asc" }, { seatNumber: "asc" }],
        },
      },
      orderBy: { name: "asc" },
    });

    return res.json({ halls });
  } catch (error) {
    console.error("Hall lookup failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not load halls." });
  }
});

// Create a hall.
adminHalls.post("/", async (req, res) => {
  try {
    const { name } = req.body ?? {};

    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ message: "A hall name is required." });
    }

    const hall = await prisma.hall.create({
      data: { name: name.trim() },
    });

    return res.status(201).json({ hall });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({
        message: "A hall with this name already exists.",
      });
    }

    console.error("Hall creation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not create hall." });
  }
});

// Reset all seats in a hall.
adminHalls.post("/:hallId/duplicate", async (req, res) => {
  const { name } = req.body ?? {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100) return res.status(400).json({ message: "Enter a valid name for the new hall." });
  try {
    const hall = await prisma.$transaction(async tx => {
      const source = await tx.hall.findUnique({ where: { id: req.params.hallId }, include: { seats: { select: { rowLabel: true, seatNumber: true, type: true, isActive: true } } } });
      if (!source) return null;
      return tx.hall.create({ data: { name: name.trim(), seats: { createMany: { data: source.seats } } } });
    }, { isolationLevel: "Serializable" });
    if (!hall) return res.status(404).json({ message: "Hall not found." });
    return res.status(201).json({ hall });
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ message: "A hall with this name already exists." });
    if (error.code === "P2034") return res.status(409).json({ message: "Hall changed. Try again." });
    return res.status(500).json({ message: "Could not duplicate hall." });
  }
});

function linkedSeatFilter(hallId) {
  return { hallId, OR: [{ bookingSeats: { some: {} } }, { allocations: { some: {} } }] };
}

adminHalls.get("/:hallId/seats/reset-impact", async (req, res) => {
  try {
    const hallId = req.params.hallId;
    const hall = await prisma.hall.findUnique({ where: { id: hallId }, select: { id: true } });
    if (!hall) return res.status(404).json({ message: "Hall not found." });
    const [screenings, linkedSeats, totalSeats] = await Promise.all([
      affectedScreenings(prisma, { hallId }),
      prisma.seat.count({ where: linkedSeatFilter(hallId) }),
      prisma.seat.count({ where: { hallId } }),
    ]);
    return res.json({ screenings, linkedSeats, totalSeats });
  } catch (error) { return res.status(500).json({ message: "Could not load seating reset details." }); }
});

adminHalls.delete("/:hallId/seats", async (req, res) => {
  try {
    const result = await prisma.$transaction(async tx => {
      const hall = await tx.hall.findUnique({ where: { id: req.params.hallId }, select: { id: true } });
      if (!hall) return null;
      if (req.body?.expectedSeatCount !== undefined && await tx.seat.count({ where: { hallId: hall.id } }) !== req.body.expectedSeatCount) throw new ReservationConflict("The seating layout changed. Review the reset again.");
      const linkedSeats = await tx.seat.count({ where: linkedSeatFilter(hall.id) });
      if (req.body?.expectedLinkedSeats !== undefined && linkedSeats !== req.body.expectedLinkedSeats) throw new ReservationConflict("The linked reservations changed. Review the reset again.");
      if (linkedSeats && !req.body?.cancellation) throw new ReservationConflict("Review and confirm the reset before changing seats linked to bookings or allocations.");
      await cancelAffectedScreenings(tx, { hallId: hall.id }, req.body?.cancellation, req.user.id);
      const removed = await tx.seat.deleteMany({ where: { hallId: hall.id, bookingSeats: { none: {} }, allocations: { none: {} } } });
      const retained = await tx.seat.updateMany({ where: { hallId: hall.id }, data: { isActive: false } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: "HALL_SEATS_RESET", entityType: "Hall", entityId: hall.id, details: { reason: req.body?.cancellation?.reason?.trim() || "Seating reset", removed: removed.count, retained: retained.count } } });
      return { removed: removed.count, retained: retained.count };
    }, { isolationLevel: "Serializable", timeout: 60000 });
    if (!result) return res.status(404).json({ message: "Hall not found." });

    return res.json({
      message: `${result.removed} seats removed successfully.${result.retained ? ` ${result.retained} seats retained as inactive to preserve booking history.` : ""}`,
    });
  } catch (error) {
    if (error instanceof ReservationConflict || ["P2034", "P2003"].includes(error.code)) return res.status(409).json({ message: error instanceof ReservationConflict ? error.message : "The seating layout or reservations changed. Review and try again." });
    console.error("Seat reset failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not reset seats." });
  }
});

// Rename a hall.
adminHalls.patch("/:hallId", async (req, res) => {
  try {
    const { name } = req.body ?? {};

    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ message: "A valid hall name is required." });
    }

    const hall = await prisma.hall.update({
      where: { id: req.params.hallId },
      data: { name: name.trim() },
    });

    return res.json({ hall });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ message: "Hall not found." });
    }

    if (error.code === "P2002") {
      return res.status(409).json({
        message: "A hall with this name already exists.",
      });
    }

    console.error("Hall update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update hall." });
  }
});

// Activate or deactivate a hall.
adminHalls.get("/:hallId/cancellation-impact", async (req, res) => {
  try {
    const hall = await prisma.hall.findUnique({ where: { id: req.params.hallId }, select: { id: true } });
    if (!hall) return res.status(404).json({ message: "Hall not found." });
    return res.json({ screenings: await affectedScreenings(prisma, { hallId: hall.id }) });
  } catch (error) { return res.status(500).json({ message: "Could not load affected screenings." }); }
});

adminHalls.patch("/:hallId/status", async (req, res) => {
  try {
    const { isActive } = req.body ?? {};

    if (typeof isActive !== "boolean") {
      return res.status(400).json({ message: "A valid active status is required." });
    }

    const hall = await prisma.$transaction(async tx => {
      if (!isActive) await cancelAffectedScreenings(tx, { hallId: req.params.hallId }, req.body?.cancellation, req.user.id);
      return tx.hall.update({ where: { id: req.params.hallId }, data: { isActive } });
    }, { isolationLevel: "Serializable", timeout: 60000 });

    return res.json({ hall });
  } catch (error) {
    if (error instanceof ReservationConflict || error.code === "P2034") return res.status(409).json({ message: error instanceof ReservationConflict ? error.message : "The schedule changed. Try again." });
    if (error.code === "P2025") {
      return res.status(404).json({ message: "Hall not found." });
    }

    console.error("Hall status update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update hall status." });
  }
});

// Add a seat to a hall.
adminHalls.post("/:hallId/seats", async (req, res) => {
  try {
    const { rowLabel, seatNumber, type } = req.body ?? {};

    if (
      typeof rowLabel !== "string" ||
      !rowLabel.trim() ||
      !Number.isInteger(seatNumber) ||
      seatNumber <= 0 ||
      (type !== undefined && !VALID_SEAT_TYPES.includes(type))
    ) {
      return res.status(400).json({
        message: "Provide a valid row, positive seat number, and seat type.",
      });
    }

    const hall = await prisma.hall.findUnique({
      where: { id: req.params.hallId },
    });

    if (!hall) {
      return res.status(404).json({ message: "Hall not found." });
    }

    const seat = await prisma.seat.create({
      data: {
        hallId: hall.id,
        rowLabel: rowLabel.trim().toUpperCase(),
        seatNumber,
        ...(type !== undefined ? { type } : {}),
      },
    });

    return res.status(201).json({ seat });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({
        message: "This seat position already exists in the hall.",
      });
    }

    console.error("Seat creation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not create seat." });
  }
});

// Add multiple seats to a hall.
adminHalls.post("/:hallId/seats/bulk", async (req, res) => {
  try {
    const { rows, seatsPerRow, type } = req.body ?? {};

    if (
      !Number.isInteger(rows) ||
      rows < 1 ||
      rows > 26 ||
      !Number.isInteger(seatsPerRow) ||
      seatsPerRow < 1 ||
      seatsPerRow > 100 ||
      (type !== undefined && !VALID_SEAT_TYPES.includes(type))
    ) {
      return res.status(400).json({
        message: "Provide valid row count, seats per row, and seat type.",
      });
    }

    const hall = await prisma.hall.findUnique({
      where: { id: req.params.hallId },
      include: { seats: true },
    });

    if (!hall) {
      return res.status(404).json({ message: "Hall not found." });
    }

    const seats = [];

    for (let row = 0; row < rows; row++) {
      const rowLabel = String.fromCharCode(65 + row);

      for (let number = 1; number <= seatsPerRow; number++) {
        seats.push({
          hallId: hall.id,
          rowLabel,
          seatNumber: number,
          ...(type !== undefined ? { type } : {}),
        });
      }
    }

    const createdSeats = await prisma.$transaction(async (tx) => {
      const existingSeats = await tx.seat.findMany({
        where: {
          hallId: hall.id,
          OR: seats.map((seat) => ({
            rowLabel: seat.rowLabel,
            seatNumber: seat.seatNumber,
          })),
        },
        select: { rowLabel: true, seatNumber: true },
      });

      if (existingSeats.length > 0) {
        const conflict = existingSeats[0];
        const error = new Error(
          `Seat ${conflict.rowLabel}${conflict.seatNumber} already exists.`,
        );
        error.status = 409;
        throw error;
      }

      await tx.seat.createMany({ data: seats });

      return tx.seat.findMany({
        where: { hallId: hall.id },
        orderBy: [{ rowLabel: "asc" }, { seatNumber: "asc" }],
      });
    });

    return res.status(201).json({
      message: `${seats.length} seats created successfully.`,
      seats: createdSeats,
    });
  } catch (error) {
    if (error.status === 409) {
      return res.status(409).json({ message: error.message });
    }

    console.error("Bulk seat creation failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not create seats." });
  }
});

// Edit a seat.
adminHalls.patch("/:hallId/seats/:seatId", async (req, res) => {
  try {
    const body = req.body ?? {};
    const allowedFields = ["rowLabel", "seatNumber", "type"];

    if (
      Object.keys(body).length === 0 ||
      Object.keys(body).some((field) => !allowedFields.includes(field))
    ) {
      return res.status(400).json({
        message: "Provide valid seat fields to update.",
      });
    }

    if (
      (body.rowLabel !== undefined &&
        (typeof body.rowLabel !== "string" || !body.rowLabel.trim())) ||
      (body.seatNumber !== undefined &&
        (!Number.isInteger(body.seatNumber) || body.seatNumber <= 0)) ||
      (body.type !== undefined && !VALID_SEAT_TYPES.includes(body.type))
    ) {
      return res.status(400).json({ message: "Invalid seat details." });
    }

    const existingSeat = await prisma.seat.findFirst({
      where: {
        id: req.params.seatId,
        hallId: req.params.hallId,
      },
    });

    if (!existingSeat) {
      return res.status(404).json({ message: "Seat not found in this hall." });
    }

    const data = { ...body };

    if (data.rowLabel !== undefined) {
      data.rowLabel = data.rowLabel.trim().toUpperCase();
    }

    const seat = await prisma.$transaction(async tx => {
      if (Object.entries(data).some(([key, value]) => existingSeat[key] !== value) &&
          await hasUpcomingReservations(tx, { hallId: req.params.hallId, seatId: existingSeat.id })) {
        throw new ReservationConflict("Cannot change a seat with upcoming reservations or waitlist offers.");
      }
      return tx.seat.update({ where: { id: existingSeat.id }, data });
    }, { isolationLevel: "Serializable" });

    return res.json({ seat });
  } catch (error) {
    if (error instanceof ReservationConflict || error.code === "P2034") return res.status(409).json({ message: error instanceof ReservationConflict ? error.message : "The schedule changed. Try again." });
    if (error.code === "P2002") {
      return res.status(409).json({
        message: "This seat position already exists in the hall.",
      });
    }

    console.error("Seat update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update seat." });
  }
});

// Activate or deactivate a seat.
adminHalls.patch("/:hallId/seats/:seatId/status", async (req, res) => {
  try {
    const { isActive } = req.body ?? {};

    if (typeof isActive !== "boolean") {
      return res.status(400).json({ message: "A valid active status is required." });
    }

    const existingSeat = await prisma.seat.findFirst({
      where: {
        id: req.params.seatId,
        hallId: req.params.hallId,
      },
    });

    if (!existingSeat) {
      return res.status(404).json({ message: "Seat not found in this hall." });
    }

    const seat = await prisma.$transaction(async tx => {
      if (!isActive && await hasUpcomingReservations(tx, { hallId: req.params.hallId, seatId: existingSeat.id })) {
        throw new ReservationConflict("Cannot deactivate a seat with upcoming reservations or waitlist offers.");
      }
      return tx.seat.update({ where: { id: existingSeat.id }, data: { isActive } });
    }, { isolationLevel: "Serializable" });

    return res.json({ seat });
  } catch (error) {
    if (error instanceof ReservationConflict || error.code === "P2034") return res.status(409).json({ message: error instanceof ReservationConflict ? error.message : "The schedule changed. Try again." });
    console.error("Seat status update failed:", error.code ?? error.name);
    return res.status(500).json({ message: "Could not update seat status." });
  }
});

module.exports = adminHalls;
