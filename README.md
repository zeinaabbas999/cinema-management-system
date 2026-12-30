# Cairo National Cinema

Cairo National Cinema is a single-cinema management system for browsing films, scheduling screenings, reserving seats, ordering snacks, and issuing electronic tickets. Customers use the cinema site to book and manage visits. Staff and administrators use the admin workspace to manage bookings and cinema operations.

The UGRF extension adds an interactive 3D view from a selected seat. Customers and staff select seats on the existing 2D map, preview the auditorium from the selected position, and return to the same selection before checkout. The 3D scene uses Three.js and React Three Fiber and loads on demand.

**[Open the live cinema site on Azure](https://cinema-management-system-632006-a9ckd2ehcghgbyef.spaincentral-01.azurewebsites.net/)**

## Local setup

The project uses React and Vite, Node.js and Express, and PostgreSQL with Prisma. GitHub Actions uses Node.js 22 and PostgreSQL 16 for CI. Use a recent Node.js 22 LTS release (22.13 or newer) and a PostgreSQL instance that supports `btree_gist`.

### Backend

Create an empty **local** PostgreSQL database named `cinema_db`. From the repository root in PowerShell, run:

```powershell
Set-Location backend
npm ci
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
```

Set `DATABASE_URL` in `backend/.env` to your local PostgreSQL connection string and set `JWT_SECRET` to a unique, randomly generated secret of at least 32 bytes. Keep `.env` out of Git.

```powershell
npx prisma migrate deploy
npx prisma generate
npm run dev
```

The backend defaults to [localhost:5000](http://localhost:5000/api/health). If a migration cannot enable `btree_gist`, ask the database administrator to enable it.

To populate an empty local environment with demo films, halls, snacks, and accounts, run `node prisma/seed.js` from `backend` in another terminal. The seed is for local PostgreSQL. It creates shared demo accounts and keeps existing showtime dates on reruns.

### Frontend

Open a second terminal at the repository root:

```powershell
Set-Location frontend
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). Keep both terminals running. The Vite development server proxies API and upload requests to the backend.

## Testing and documentation

- [Technical guide](docs/TECHNICAL_GUIDE.md) covers the architecture, booking and payment behavior, test commands, CI/CD, and performance checks.
- The [3D seat benchmark](docs/TECHNICAL_GUIDE.md#3d-seat-preview-performance) measures preview loading and interaction on simulated desktop and mobile viewports with up to 300 seats.
- [Software Requirements Specification](docs/SRS.md) defines the system scope, permissions, functional requirements and non-functional requirements.
- [Project milestones](docs/MILESTONES.md) and [Scrum meeting notes](docs/SCRUM_MEETINGS.md) record the team's progress.
- [Class diagram](docs/UML.drawio) and [use case diagram](docs/Use%20case%20%281%29.drawio) describe the data model and user roles.
- The sequence diagrams cover [seat reservations](docs/Sequence%20for%20reserving.drawio), [checkout](docs/Sequence%20for%20payment%20and%20checkout.drawio), and [booking cancellation](docs/Sequence%20for%20booking%20cancellation.drawio).

GitHub Actions runs backend tests, frontend unit and component tests, lint, build and Playwright browser tests on pull requests targeting `main`. A successful run after a push to `main` deploys the application to Azure. See the [workflow](.github/workflows/ci.yml) and [recent runs](https://github.com/zeinaabbas999/cinema-management-system/actions).
