/* global require, process */
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const id = randomUUID();
const email = `${id}@e2e.test`;
const staffEmail = `staff-${id}@e2e.test`;
const adminEmail = `admin-${id}@e2e.test`;
const password = `Test-${id}`;
const movieTitle = `Browser test movie ${id}`;
let prisma, server, origin, customer, staff, admin, movie, hall, showtime, uploadRoot;

async function setup() {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  const url = new URL(databaseUrl || "postgresql://localhost/");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !/^\/cinema_test(?:_[a-z0-9_]+)?$/.test(url.pathname)) {
    throw new Error("Use a dedicated, migrated cinema_test database for browser tests.");
  }
  process.env.DATABASE_URL = databaseUrl;
  process.env.JWT_SECRET = randomUUID() + randomUUID();
  uploadRoot = await fs.mkdtemp(path.join(os.tmpdir(), "cnc-browser-uploads-"));
  process.env.CNC_UPLOAD_DIRECTORY = uploadRoot;
  prisma = require("../../backend/db");
  const { hashPassword } = require("../../backend/password");
  const app = require("../../backend/server");
  customer = await prisma.user.create({ data: { name: "Browser Test Customer", email, passwordHash: await hashPassword(password) } });
  staff = await prisma.user.create({ data: { name: "Browser Test Staff", email: staffEmail, passwordHash: await hashPassword(password), role: "STAFF" } });
  admin = await prisma.user.create({ data: { name: "Browser Test Admin", email: adminEmail, passwordHash: await hashPassword(password), role: "ADMIN" } });
  movie = await prisma.movie.create({ data: { title: movieTitle, durationMin: 120, status: "NOW_SHOWING" } });
  hall = await prisma.hall.create({ data: { name: `Browser hall ${id}` } });
  await prisma.seat.createMany({ data: [1, 2].map(seatNumber => ({ hallId: hall.id, rowLabel: "A", seatNumber })) });
  const startTime = new Date(Date.now() + 86_400_000);
  showtime = await prisma.showtime.create({ data: { movieId: movie.id, hallId: hall.id, startTime, endTime: new Date(startTime.getTime() + 7_200_000), basePrice: 150 } });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  process.send({ origin, email, staffEmail, adminEmail, password, movieTitle, movieId: movie.id, showtimeId: showtime.id });
}

async function cleanup() {
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  if (uploadRoot) await fs.rm(uploadRoot, { recursive: true, force: true });
  if (!prisma) return;
  try {
    if (showtime) await prisma.$transaction([
      prisma.payment.deleteMany({ where: { booking: { showtimeId: showtime.id } } }),
      prisma.ticket.deleteMany({ where: { bookingSeat: { booking: { showtimeId: showtime.id } } } }),
      prisma.snackOrder.deleteMany({ where: { booking: { showtimeId: showtime.id } } }),
      prisma.seatAllocation.deleteMany({ where: { showtimeId: showtime.id } }),
      prisma.bookingSeat.deleteMany({ where: { booking: { showtimeId: showtime.id } } }),
      prisma.booking.deleteMany({ where: { showtimeId: showtime.id } }),
      prisma.showtime.delete({ where: { id: showtime.id } }),
    ]);
    if (hall) {
      await prisma.seat.deleteMany({ where: { hallId: hall.id } });
      await prisma.hall.delete({ where: { id: hall.id } });
    }
    if (movie) await prisma.movie.delete({ where: { id: movie.id } });
    const userIds = [customer?.id, staff?.id, admin?.id].filter(Boolean);
    if (userIds.length) await prisma.$transaction([
      prisma.notification.deleteMany({ where: { userId: { in: userIds } } }),
      prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
    ]);
  } finally { await prisma.$disconnect(); }
}

setup().catch(async error => { console.error(error); await cleanup(); process.exit(1); });
process.once("message", async () => { try { await cleanup(); process.exit(0); } catch (error) { console.error(error); process.exit(1); } });
