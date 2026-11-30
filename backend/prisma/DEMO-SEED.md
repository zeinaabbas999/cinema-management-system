# Shared local demo seed

From the backend directory, with PostgreSQL running and DATABASE_URL set in .env:

```powershell
npm ci
npx prisma migrate deploy
npx prisma generate
node prisma/seed.js
```

The seed adds nine bookable demo movies, three screenings per movie, four halls with 650 seats, and two snacks. Images ship with the frontend under public/demo. Start the normal frontend and backend and open Movies or Snacks & Drinks.

The local demo logins are admin, sarah, jana, sheraz, and zeina at cnc-demo.example. All use the shared demo password supplied for the project. These accounts and the simulated schedule are for local development.

The schedule starts two calendar days after the initial run and varies across halls. Reruns keep existing schedules, stock, account details and uploaded poster replacements. Use the admin scheduling feature to change dates if the screenings have passed. Use a fresh local database if you want to recreate the original demo from scratch.

Film metadata is for the demo. TBC means the rating was unverified. The 165-minute running times for Dune: Part Three and Avengers: Doomsday are scheduling estimates.
