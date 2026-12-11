# AuditPriority PH

AuditPriority PH helps a procurement planner choose document checks within a staff-hour budget. The prototype stores awards, score runs, saved plans and demo accounts in the current browser using IndexedDB.

## Run locally

Use Node.js 22.12 or later. In this directory run:

    npm ci
    npm run dev

Open the local URL printed by Vite and choose **Use Planner**. Start with the **Data** step, upload a procurement CSV or enter award records manually, then continue through scoring and optimization.

For manual entry or CSV import, open **Data**. Run **Scoring**, select a budget in **Optimizer**, and open the saved plan in **Recommendations** or **Reports**. The CSV template is in `public/fixture.csv`.

## Project checks

    npm run typecheck
    npm test
    npm run build
    npm run preview

The production build is written to `dist/`. Serve it over HTTP. Demo accounts and saved plans belong to the browser and origin used to open the app.
