# Cairo National Cinema Technical Guide

## Architecture

| Layer | Location | Responsibility |
| --- | --- | --- |
| Web client | [`frontend/src/`](../frontend/src/) | React pages for movies, showtimes, seats, checkout, accounts, and the admin workspace. |
| HTTP API | [`backend/server.js`](../backend/server.js) | Express routes, request validation, authentication, authorization, and access to the cinema services. |
| Data access | [`backend/db.js`](../backend/db.js), [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma) | Prisma Client with the PostgreSQL adapter. The schema and migrations define persistent data and constraints. |
| Hosting | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | GitHub Actions builds and tests the application, then deploys it to Azure App Service from `main`. |

In development, Vite serves the frontend and proxies `/api` and `/uploads` to Express on port 5000. In Azure, Express serves both the API and the built frontend from `frontend/dist`. This keeps the deployed UI and API on the same origin.

Customers can browse movies, reserve seats, pre-order snacks, use checkout, view tickets, and manage their own bookings and waitlist entries. Staff have access to booking management. Administrators also manage the catalog, halls, showtimes, stock, and account access. The API checks roles and ownership on protected operations.

## Booking and checkout

1. The movie and showtime APIs expose the schedule. The seat endpoint returns availability for the selected showtime and can include the signed-in customer's active hold.
2. A reservation creates a pending booking and holds its seats for up to ten minutes or until the screening starts, whichever comes first. PostgreSQL enforces a unique allocation per seat and showtime.
3. **Edit seats** updates the existing pending booking and preserves its hold deadline. The API recalculates the ticket amount. Optional snacks are attached to the booking, and the server checks their availability and price at checkout.
4. The checkout page starts a Paymob **sandbox** session. The backend checks the processed callback at `/api/paymob/webhook` before confirming the booking and issuing an e-ticket for each confirmed seat. A browser redirect alone does not confirm a payment.
5. Booking cancellation follows the 24-hour cutoff in the current implementation. A cancellation can release seats and trigger waitlist matching. The waitlist service handles joining, leaving, offering available seats, and expiring offers.

| Area | Main endpoints or modules |
| --- | --- |
| Authentication and account | `/api/auth`, `/api/account` |
| Catalog and showtimes | `/api/movies`, `/api/admin/showtimes` |
| Reservations and seat edits | `POST /api/bookings`, `PATCH /api/bookings/:bookingId/seats` |
| Snacks and checkout | `/api/snacks`, `/api/bookings/:bookingId/snacks`, `/api/bookings/:bookingId/checkout` |
| Waitlist | [`backend/waitlist.js`](../backend/waitlist.js), [`backend/waitlistMatching.js`](../backend/waitlistMatching.js) |

See the [class diagram](domain-class-diagram.drawio), [use case diagram](use-case-diagram.drawio), and the sequences for [reserving seats](sequence-reserve-seats.drawio), [checkout](sequence-checkout.drawio), and [cancellation](sequence-cancel-booking.drawio).

## Configuration

Start with the [local setup instructions](../README.md#local-setup) and [environment template](../backend/.env.example). Store values in `backend/.env` for local development or in App Service settings for the deployed backend.

| Variable | Use |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string for the environment being run. |
| `JWT_SECRET` | Application signing secret of at least 32 bytes. |
| `PORT` | Backend port. Defaults to 5000 in local development. |
| `PAYMOB_PUBLIC_KEY`, `PAYMOB_SECRET_KEY`, `PAYMOB_INTEGRATION_ID` | Sandbox credentials and integration ID for Paymob. |
| `PAYMOB_CALLBACK_URL`, `PAYMOB_HMAC_SECRET` | Public HTTPS callback URL ending in `/api/paymob/webhook` and the sandbox callback verification secret. |
| `TEST_DATABASE_URL` | Separate migrated PostgreSQL database for backend integration tests. |

Use your own approved database account for direct hosted database access. Ask the deployment owner for the endpoint, database name, TLS requirements, and access procedure. A read-only account is sufficient for inspection. Keep credentials out of docs, logs, and Git.

## Tests

The [backend tests](../backend/test/) cover authentication, the public catalog, reservation and checkout, cancellation, snacks, waitlist, notification routing, account management, and staff and admin operations. The notification tests mount the router directly, so they do not verify that the customer UI reaches it.

Create a **separate local PostgreSQL database named `cinema_test`** and set `TEST_DATABASE_URL` in your PowerShell session to its connection string. From the repository root, run:

```powershell
Set-Location backend
$testTarget = [uri]$env:TEST_DATABASE_URL
if (-not $testTarget -or $testTarget.Host -notin @('localhost', '127.0.0.1', '[::1]') -or $testTarget.AbsolutePath -ne '/cinema_test') {
    throw 'Set TEST_DATABASE_URL to your separate local cinema_test database.'
}
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npx prisma migrate deploy
npx prisma generate
node --test --test-concurrency=1
```

Afterward, close that terminal so its database override does not carry into the development server. In a separate terminal at the repository root, run:

```powershell
Set-Location frontend
node --test
npm run lint
npm run build
```

The CI workflow runs the backend tests, frontend lint, and frontend build. Run the frontend unit tests separately. Browser flows and higher-concurrency checks are currently verified outside the workflow.

## CI and Azure deployment

1. Push a feature branch and open a PR targeting `main`. GitHub Actions starts a temporary PostgreSQL service, applies Prisma migrations, and runs the backend suite and frontend checks.
2. After review, merge the PR. The workflow runs again on `main`, builds a ZIP containing the backend and `frontend/dist`, and deploys the ZIP to App Service after the checks pass. The deploy job uses the repository's `AZURE_WEBAPP_PUBLISH_PROFILE` secret.
3. When a release includes a migration, coordinate `npx prisma migrate deploy` against the hosted database from a trusted environment with network access and the migration tooling installed. The current CI migration step targets the temporary test database, and the Azure deploy job only ships the app package.
4. Verify that the [live site](https://cinema-management-system-632006-a9ckd2ehcghgbyef.spaincentral-01.azurewebsites.net/), [health route](https://cinema-management-system-632006-a9ckd2ehcghgbyef.spaincentral-01.azurewebsites.net/api/health), and [movie API](https://cinema-management-system-632006-a9ckd2ehcghgbyef.spaincentral-01.azurewebsites.net/api/movies) respond. For checkout changes, also complete a sandbox payment and verify the booking and e-ticket. Use the admin workspace to manage the live catalog.

## Performance evidence

On December 21, 2026, three read-only requests per endpoint returned HTTP 200 on the deployed site. Total response times were **0.26–0.53 seconds** for `/api/health` and **0.30–0.59 seconds** for `/api/movies`. These were small samples and did not measure sign-in or sustained traffic.

The local audit at commit [`4714b07`](https://github.com/zeinaabbas999/cinema-management-system/commit/4714b0748c03c29dc6567484cfcf89e0e01ac5f8), before the Paymob and seat-edit changes merged, ran bursts of 24 concurrent requests against a disposable PostgreSQL database:

- **Same seat.** One reservation succeeded and 23 returned a conflict. The database contained one allocation for that seat.
- **Same simulated checkout.** All 24 requests returned HTTP 200 and created one successful payment record and one ticket in total.
- **Different seats at one screening.** Two runs produced HTTP 500 responses for otherwise distinct requests. All 19 unsuccessful requests in the second run succeeded when retried sequentially. Repeat this scenario after booking changes to measure progress.

For login latency, use the browser Network panel to time `POST /api/auth/login` separately from the page or dashboard that loads after sign-in. Record the first request after inactivity and several subsequent requests, including the date, commit, environment, and status codes. If server-side monitoring is enabled, compare the slow requests with database dependency timings before choosing a performance fix.
