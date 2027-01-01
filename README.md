# Maya Hospital — Pharmacy & Inventory

Offline-first pharmacy billing (GST invoices) and package tabs for Maya Hospital & Multi Speciality
Centre. Installed on counter PCs as a PWA.

- Architecture and API contracts: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (contracts in §11; zod source: `src/lib/contracts/`)
- Database: [supabase/migrations/](supabase/migrations/)

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · lucide-react · Supabase
(Postgres, Auth, Storage) · Dexie (IndexedDB) · zod · Vercel.

## Run

```bash
cp .env.example .env.local   # fill in when Supabase is ready; app shows "awaiting configuration" until then
npm install
npm run dev                  # http://localhost:3000
npm test                     # domain unit tests (GST maths, invoice numbers)
npm run typecheck && npm run lint
```

### Demo data

`npm run dev` fills every screen with made-up records so the pages can be reviewed without Supabase.
They live only in your browser (`localStorage`); reset them in Admin → Settings. Builds show
"Awaiting configuration" instead, unless `NEXT_PUBLIC_DEMO_DATA=1` is set at build time.

Apply the schema to a Supabase project with the Supabase CLI (`supabase db push`) or by running the
files in `supabase/migrations/` in order in the SQL editor.

## Status

Phase 1 foundation: schema, contracts, GST/numbering domain logic, app shell, PWA manifest and
service worker, `/api/v1/health`. All screens are built against the dummy database in `src/lib/demo/`.
Next: connect them to the local database, then the sync worker and `apply_command` RPCs.

## Daily update to the owner

Around 9 pm IST the owner gets the day's pharmacy and inventory update on WhatsApp and Gmail. Recipients and
keys are environment variables. Set-up steps: [docs/DAILY_UPDATE.md](docs/DAILY_UPDATE.md). Preview and test it in
**Admin → Owner update**.
