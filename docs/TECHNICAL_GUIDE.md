# Cairo National Cinema Technical Guide

## Architecture

| Layer | Location | Responsibility |
| --- | --- | --- |
| Web client | [`frontend/src/`](../frontend/src/) | React pages for movies, showtimes, seats, checkout, accounts, and the admin workspace. |
| HTTP API | [`backend/server.js`](../backend/server.js) | Express routes, request validation, authentication, authorization, and access to the cinema services. |
| Data access | [`backend/db.js`](../backend/db.js), [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma) | Prisma Client with the PostgreSQL adapter. The schema and migrations define persistent data and constraints. |
| Hosting | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | GitHub Actions builds and tests the application, then deploys it to Azure App Service from `main`. |

In development, Vite serves the frontend and proxies `/api` and `/uploads` to Express on port 5000. In Azure, Express serves both the API and the built frontend from `frontend/dist`. This keeps the deployed UI and API on the same origin.

Customers can browse movies and trailers, reserve seats, pre-order snacks, use checkout, view tickets, and manage their own bookings, notifications and waitlist entries. Staff manage bookings and create walk-in bookings without customer accounts. Administrators also manage the catalog, halls, showtimes, stock, payments requiring review and account access. The API checks roles and ownership on protected operations. The [SRS](SRS.md) defines the requirements and business rules.

## Booking and checkout

1. The movie and showtime APIs expose the schedule. The seat endpoint returns availability for the selected showtime and can include the signed-in customer's active hold.
2. A reservation creates a pending booking and holds its seats for up to ten minutes or until the screening starts, whichever comes first. PostgreSQL enforces a unique allocation per seat and showtime. Expired holds are also cleaned by a scheduled backend task every 30 seconds.
3. **Edit seats** updates the existing pending booking, retaining its deadline and saved snacks. The API recalculates the amount and preserves the original seats if a swap cannot complete. The owner can release an unpaid reservation or confirm a screening change that releases the previous hold. Expired bookings are excluded from customer history.
4. Checkout creates a Paymob Test session with at least one minute left on the hold. A verified webhook confirms the booking, deducts snack stock and issues one ticket per reserved seat. Payment verification may protect seats for up to two additional minutes, ending by showtime. A decline permits retry while the original hold is valid. Late or inconsistent successful payments are flagged for administrative review. The browser polls checkout status when verification is pending.
5. Staff walk-in reservations are owned by the assisting staff account. Counter checkout records cash or a simulated card terminal outcome. A confirmed sale produces QR e-tickets with a print option. The final UI branch formats each ticket on an individual 80 mm × 170 mm receipt page.
6. Cancellation requires at least 24 hours before the screening, with additional payment-state checks. Unpaid reservation release is separate. The waitlist matches adjacent available seats in waiting order. An offer expires after 15 minutes or at the screening start. Acceptance creates a pending booking and opens checkout. Notifications and waitlist history are visible in the customer account.
7. Administrative screening cancellation, movie archiving and hall deactivation require review of affected bookings and waitlist requests. The backend preserves historical records, releases allocations and notifies affected users. Payment review decisions and screening changes are audited.

| Area | Main endpoints or modules |
| --- | --- |
| Authentication and account | `/api/auth`, `/api/account` |
| Catalog and showtimes | `GET /api/movies?status=NOW_SHOWING`, `GET /api/movies?status=COMING_SOON`, `/api/admin/showtimes` |
| Homepage banner | `GET /api/homepage-banner`, `PUT /api/admin/homepage-banner` |
| Reservations and seat edits | `POST /api/bookings`, `PATCH /api/bookings/:bookingId/seats`, `POST /api/bookings/:bookingId/release`, `POST /api/bookings/switch-showtime` |
| Snacks and checkout | `/api/snacks`, `/api/bookings/:bookingId/snacks`, `/api/bookings/:bookingId/checkout` |
| Online and counter payments | `POST /api/bookings/:bookingId/checkout/paymob-test`, `POST /api/paymob/webhook`, `POST /api/bookings/:bookingId/checkout/counter-payment` |
| Waitlist and offers | `/api/waitlist`, `/api/waitlist/me`, `POST /api/waitlist/offers/:offerId/accept` |
| Notifications | `/api/notifications`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all` |
| Booking operations | `/api/admin/bookings`, `POST /api/admin/bookings/:bookingId/review`, `POST /api/bookings/:id/cancel` |
| Administration | `/api/admin/movies`, `/api/admin/halls`, `/api/admin/showtimes`, `/api/admin/snacks`, `/api/admin/users`, `/api/admin/dashboard` |

See the [class diagram](UML.drawio), [use case diagram](Use%20case%20%281%29.drawio), and the sequences for [reserving seats](Sequence%20for%20reserving.drawio), [checkout](Sequence%20for%20payment%20and%20checkout.drawio), and [cancellation](Sequence%20for%20booking%20cancellation.drawio).

## 3D seat perspective

The seat selection page uses the existing showtime seat response and selected seat IDs. The 2D map and the 3D room share the layout calculation in [`frontend/src/seat3d/auditoriumLayout.js`](../frontend/src/seat3d/auditoriumLayout.js), including a central aisle and gaps for missing seats. The 3D view uses a procedurally modeled auditorium, instanced seat meshes and a fixed seated camera. Existing reservation, checkout and waitlist APIs require no schema or endpoint changes.

Select a seat and choose **View from seat** to replace the map with the inline 3D perspective. A short fade and eased camera transition introduce the view. Drag, swipe or use arrow keys to look around. The lens stays fixed during the seated view. **Back to seat map** restores the same selection, and checkout continues through the existing booking flow.

The scene loads on demand using Three.js and React Three Fiber, installed by `npm ci`. The layout uses illustrative dimensions of 0.64 m seat pitch, 1.08 m row pitch, 0.20 m row rise and a 1.25 m central aisle. Room and screen sizes scale with the recorded seating layout. These dimensions are design assumptions because the database does not contain surveyed hall measurements. Actual sightlines depend on the physical auditorium.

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
| `CNC_UPLOAD_DIRECTORY` | Optional absolute directory for uploaded posters and snack images. Set this to persistent storage in Azure. |

Use an approved database account for direct hosted database access. Ask the deployment owner for the endpoint, database name, TLS requirements and access procedure. A read-only account is sufficient for inspection. Keep credentials out of docs, logs and Git. Uploaded catalog image references are stored in PostgreSQL, while uploaded files reside in the configured directory and are served under `/uploads`. Homepage banner selection is stored in the same persistent upload directory with its selected movie ID and landscape image. In Azure App Service, persistent storage is enabled and `CNC_UPLOAD_DIRECTORY` can point to `/home/data/cnc/uploads` on Linux. An image upload and restart check succeeded according to the deployment owner on December 29. Earlier missing uploads need to be re-uploaded. The bundled demo images remain part of the deployment package.

## Tests

The [backend tests](../backend/test/) cover authentication, the public catalog, reservation and checkout, cancellation, snacks, waitlist, notification routing, account management, and staff and admin operations. Frontend tests cover cancellation rules, Cairo time conversion, YouTube URL validation, snack categories and rendered React components. Playwright browser tests exercise session refresh, reservation editing and release, and staff cash checkout with printable QR tickets. Paymob integration tests exercise mocked gateway responses and signed callbacks. A real sandbox checkout is a separate deployed-site check.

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
npx playwright install chromium
npm run test:e2e
```

For the browser tests, set `TEST_DATABASE_URL` to the same dedicated, migrated local `cinema_test` database in that terminal. The Playwright fixture starts a separate Express server, inserts test records and removes them after the tests. The CI workflow runs the backend suite, frontend unit and component tests, lint, build, and browser tests against its temporary PostgreSQL service. Stress tests are run separately against a migrated local `cinema_stress` database:

```powershell
Set-Location backend
# Set TEST_DATABASE_URL to the connection string for the local cinema_stress database.
node --test stress/booking-concurrency.js
```

The stress script validates the local database name before running. Use dedicated test databases for all automated tests.

The frontend layout and camera tests cover missing seats, consistent aisle positioning, fixed viewing angle and screen visibility. The Playwright reservation workflow also opens and exits the inline perspective and verifies that the chosen seats remain selected.

## CI and Azure deployment

1. Push a feature branch and open a PR targeting `main`. GitHub Actions starts a temporary PostgreSQL service, applies Prisma migrations, runs the backend suite, frontend tests, lint and build, installs Chromium and runs the browser workflows.
2. After review, merge the PR. The workflow runs again on `main`, builds a ZIP containing the backend and `frontend/dist`, and deploys the ZIP to App Service after all checks pass. The deploy job uses the repository's `AZURE_WEBAPP_PUBLISH_PROFILE` secret. The concurrency group `azure-production` serializes deployments to the same app.
3. When a release includes a migration, coordinate `npx prisma migrate deploy` against the hosted database from a trusted environment with network access and the migration tooling installed. The current CI migration step targets the temporary test database, and the Azure deploy job only ships the app package.
4. Verify that the [live site](https://cinema-management-system-632006-a9ckd2ehcghgbyef.spaincentral-01.azurewebsites.net/), [health route](https://cinema-management-system-632006-a9ckd2ehcghgbyef.spaincentral-01.azurewebsites.net/api/health), and [movie API](https://cinema-management-system-632006-a9ckd2ehcghgbyef.spaincentral-01.azurewebsites.net/api/movies) respond. For checkout changes, also complete a sandbox payment and verify the booking and e-ticket. Use the admin workspace to manage the live catalog. If Azure returns a stopped-app 403, check App Service status and subscription or resource quotas.

## Performance evidence

On December 21, 2026, three read-only requests per endpoint returned HTTP 200 on the deployed site. Total response times were **0.26–0.53 seconds** for `/api/health` and **0.30–0.59 seconds** for `/api/movies`. These were small samples and did not measure sign-in or sustained traffic.

The local stress test on December 29, 2026, used a dedicated PostgreSQL database and issued two bursts of 24 parallel requests. The distinct-seat failure from the December 21 audit was addressed by retrying serialization conflicts.

| Scenario | Result | p95 response time |
| --- | --- | --- |
| 24 simultaneous requests for one seat | 1 HTTP 201, 23 HTTP 409, one hold | 599 ms |
| 24 simultaneous requests for different available seats | 24 HTTP 201, 24 distinct holds | 1,327 ms |

These results describe the local stress environment. Production capacity has not been measured. The full local backend suite subsequently passed 155 tests, and the December 29 [main workflow](https://github.com/zeinaabbas999/cinema-management-system/actions/runs/52516467282) completed successfully and deployed to Azure. The final UI and homepage banner changes passed 14 frontend tests, four browser tests (including receipt pagination and updating the public homepage), lint and build locally. These final changes await review and deployment.

For login latency, use the browser Network panel to time `POST /api/auth/login` separately from the page or dashboard that loads after sign-in. Record the first request after inactivity and several subsequent requests, including the date, commit, environment, and status codes. If server-side monitoring is enabled, compare the slow requests with database dependency timings before choosing a performance fix.

### 3D seat preview performance

Run `npm run benchmark:seats` in `frontend` after installing Chromium and setting `TEST_DATABASE_URL` to the dedicated, migrated local `cinema_test` database. The benchmark uses the browser test fixture and exercises halls with 50, 150 and 300 seats.

Local results on an Intel Iris Xe laptop using Chromium at 1366×768 and a mobile-emulated 390×844 viewport are shown below. Preview timing includes browser automation and the camera transition. Estimated FPS is based on the browser's animation-frame cadence during a look gesture.

| Seats | Viewport | First frame | Preview ready | Estimated FPS | 2D selection |
| --- | --- | ---: | ---: | ---: | ---: |
| 50 | Desktop | 870 ms | 1,184 ms | 60 | 58 ms |
| 50 | Mobile emulation | 891 ms | 1,210 ms | 60 | 87 ms |
| 150 | Desktop | 911 ms | 1,142 ms | 60 | 87 ms |
| 150 | Mobile emulation | 912 ms | 1,126 ms | 59 | 74 ms |
| 300 | Desktop | 913 ms | 1,241 ms | 60 | 110 ms |
| 300 | Mobile emulation | 906 ms | 1,127 ms | 60 | 66 ms |

All six cases met the two-second preview and 30 FPS targets. The benchmark also checked that scroll and pinch gestures did not zoom the seated camera. The UGRF implementation passed 18 frontend tests, four Playwright browser tests, lint and production build locally. The lazy 3D bundle is approximately 251 kB compressed. These measurements apply to the reference laptop; real mobile hardware and production network conditions require separate testing.
