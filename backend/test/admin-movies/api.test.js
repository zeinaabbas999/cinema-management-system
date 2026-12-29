require("dotenv").config();

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test(
  "Admin Movie Management API",
  {
    skip: testDatabaseUrl
      ? false
      : "Set TEST_DATABASE_URL to a separate migrated test database",
  },
  async (t) => {
    process.env.DATABASE_URL = testDatabaseUrl;

    const secret = randomUUID() + randomUUID();
    process.env.JWT_SECRET = secret;

    const uploadRoot = await fs.mkdtemp(path.join(os.tmpdir(), "cnc-poster-test-"));
    process.env.CNC_UPLOAD_DIRECTORY = uploadRoot;
    t.after(async () => {
      delete process.env.CNC_UPLOAD_DIRECTORY;
      await fs.rm(uploadRoot, { recursive: true, force: true });
    });

    const prisma = require("../../db");
    const app = require("../../server");

    const adminId = randomUUID();
    const staffId = randomUUID();
    const movieIds = [];

    let server;
    let baseUrl;

    const adminToken = jwt.sign({}, secret, {
      subject: adminId,
      algorithm: "HS256",
    });

    const staffToken = jwt.sign({}, secret, {
      subject: staffId,
      algorithm: "HS256",
    });

    async function request(path, options = {}) {
      return fetch(`${baseUrl}/api/admin/movies${path}`, {
        ...options,
        headers: {
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers ?? {}),
        },
      });
    }

    async function adminRequest(path, options = {}) {
      return request(path, {
        ...options,
        headers: {
          Authorization: `Bearer ${adminToken}`,
          ...(options.headers ?? {}),
        },
      });
    }

    async function createMovie(title, fields = {}) {
      const id = randomUUID();
      movieIds.push(id);
      return prisma.movie.create({
        data: { id, title, durationMin: 120, ...fields },
      });
    }

    t.after(async () => {
      if (server) {
        server.close();
        await once(server, "close");
      }

      await prisma.movie.deleteMany({
        where: { id: { in: movieIds } },
      });

      await prisma.user.deleteMany({
        where: { id: { in: [adminId, staffId] } },
      });

      await prisma.$disconnect();
    });

    await prisma.user.createMany({
      data: [
        {
          id: adminId,
          name: "Test Admin",
          email: `${adminId}@test.local`,
          passwordHash: "test-password-hash",
          role: "ADMIN",
        },
        {
          id: staffId,
          name: "Test Staff",
          email: `${staffId}@test.local`,
          passwordHash: "test-password-hash",
          role: "STAFF",
        },
      ],
    });

    server = app.listen(0);
    await once(server, "listening");

    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;

    await t.test("rejects requests without authentication", async () => {
      const response = await request("/");
      assert.equal(response.status, 401);
    });

    await t.test("rejects non-admin users", async () => {
      const response = await request("/", {
        headers: { Authorization: `Bearer ${staffToken}` },
      });

      assert.equal(response.status, 403);
    });

    await t.test("only an administrator can set a featured now-showing movie and persist its banner", async () => {
      const movie = await createMovie("Featured test movie", { status: "NOW_SHOWING" });
      const upcoming = await createMovie("Upcoming test movie", { status: "COMING_SOON" });
      const endpoint = `${baseUrl}/api/admin/homepage-banner`;
      const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aUQ0AAAAASUVORK5CYII=", "base64");
      function save(token, movieId, bytes) {
        const form = new FormData();
        form.append("movieId", movieId);
        if (bytes) form.append("banner", new Blob([bytes], { type: "image/png" }), "banner.png");
        return fetch(endpoint, { method: "PUT", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
      }
      assert.equal((await save(null, movie.id, image)).status, 401);
      assert.equal((await save(staffToken, movie.id, image)).status, 403);
      assert.equal((await save(adminToken, upcoming.id, image)).status, 400);
      assert.equal((await save(adminToken, movie.id, Buffer.from("not an image"))).status, 400);
      assert.equal((await save(adminToken, movie.id)).status, 400);
      const response = await save(adminToken, movie.id, image);
      assert.equal(response.status, 200);
      const { banner } = await response.json();
      assert.equal(banner.movieId, movie.id);
      assert.match(banner.bannerUrl, /^\/uploads\/homepage-banners\/[a-f0-9-]+\.png$/);
      assert.deepEqual(JSON.parse(await fs.readFile(path.join(uploadRoot, ".homepage-banner.json"), "utf8")), banner);
      const publicResponse = await fetch(`${baseUrl}/api/homepage-banner`);
      assert.deepEqual((await publicResponse.json()).banner, banner);
      const publicImage = await fetch(`${baseUrl}${banner.bannerUrl}`);
      assert.equal(publicImage.status, 200);
      assert.deepEqual(Buffer.from(await publicImage.arrayBuffer()), image);
      assert.equal((await save(adminToken, movie.id)).status, 200);
      await prisma.movie.update({ where: { id: movie.id }, data: { status: "ARCHIVED" } });
      assert.equal((await (await fetch(`${baseUrl}/api/homepage-banner`)).json()).banner, null);
    });

    await t.test("uploads posters into the persistent directory and serves the original URL", async () => {
      const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aUQ0AAAAASUVORK5CYII=", "base64");
      const form = new FormData();
      form.append("poster", new Blob([image], { type: "image/png" }), "poster.png");
      const response = await fetch(`${baseUrl}/api/admin/movies/upload-poster`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: form,
      });
      assert.equal(response.status, 201);
      const { posterUrl } = await response.json();
      assert.match(posterUrl, /^\/uploads\/movie-posters\/[a-f0-9-]+\.png$/);
      assert.deepEqual(await fs.readFile(path.join(uploadRoot, "movie-posters", path.basename(posterUrl))), image);
      const publicImage = await fetch(`${baseUrl}${posterUrl}`);
      assert.equal(publicImage.status, 200);
      assert.deepEqual(Buffer.from(await publicImage.arrayBuffer()), image);
    });

    await t.test("creates a movie", async () => {
      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({
          title: "Test Movie Create",
          durationMin: 120,
          genre: "Action",
        }),
      });

      assert.equal(response.status, 201);

      const data = await response.json();
      movieIds.push(data.movie.id);
      assert.equal(data.movie.title, "Test Movie Create");
      assert.equal(data.movie.durationMin, 120);
      assert.equal(data.movie.genre, "Action");
    });

    await t.test("rejects invalid movie data", async () => {
      const response = await adminRequest("/", {
        method: "POST",
        body: JSON.stringify({
          title: "",
          durationMin: -10,
        }),
      });

      assert.equal(response.status, 400);
    });

    await t.test("lists movies", async () => {
      const movie = await createMovie("Test Movie List");

      const response = await adminRequest("/");
      assert.equal(response.status, 200);

      const data = await response.json();
      assert.ok(data.movies.some((item) => item.id === movie.id));
    });

    await t.test("updates a movie", async () => {
      const movie = await createMovie("Test Movie Update");

      const response = await adminRequest(`/${movie.id}`, {
        method: "PATCH",
        body: JSON.stringify({ title: "Test Movie Updated" }),
      });

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(data.movie.title, "Test Movie Updated");
    });

    await t.test("rejects invalid update fields", async () => {
      const movie = await createMovie("Test Movie Invalid Update");

      const response = await adminRequest(`/${movie.id}`, {
        method: "PATCH",
        body: JSON.stringify({ unknownField: "value" }),
      });

      assert.equal(response.status, 400);
    });

    await t.test("archives a movie", async () => {
      const movie = await createMovie("Test Movie Archive");

      const response = await adminRequest(`/${movie.id}/archive`, {
        method: "PATCH",
      });

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(data.movie.status, "ARCHIVED");
    });

    await t.test("restores an archived movie", async () => {
      const movie = await createMovie("Test Movie Restore", {
        durationMin: 100,
        status: "ARCHIVED",
      });

      const response = await adminRequest(`/${movie.id}/restore`, {
        method: "PATCH",
        body: JSON.stringify({ status: "NOW_SHOWING" }),
      });

      assert.equal(response.status, 200);

      const data = await response.json();
      assert.equal(data.movie.status, "NOW_SHOWING");
    });

    await t.test("rejects restoring a movie with an invalid status", async () => {
      const movie = await createMovie("Test Movie Invalid Restore");

      const response = await adminRequest(`/${movie.id}/restore`, {
        method: "PATCH",
        body: JSON.stringify({ status: "ARCHIVED" }),
      });

      assert.equal(response.status, 400);
    });

    await t.test("deletes a movie", async () => {
      const movie = await createMovie("Test Movie Delete");

      const response = await adminRequest(`/${movie.id}`, {
        method: "DELETE",
      });

      assert.equal(response.status, 200);

      const deletedMovie = await prisma.movie.findUnique({
        where: { id: movie.id },
      });

      assert.equal(deletedMovie, null);
    });

    await t.test("returns 404 when updating a missing movie", async () => {
      const response = await adminRequest(`/${randomUUID()}`, {
        method: "PATCH",
        body: JSON.stringify({ title: "Missing Movie" }),
      });

      assert.equal(response.status, 404);
    });
  }
);
