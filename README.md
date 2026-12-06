# Maya Hospital — Pharmacy & Inventory

Offline-first pharmacy billing (GST invoices) and package tabs for Maya Hospital & Multi Speciality
Centre. Installed on counter PCs as a PWA.

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- API contracts: [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md) (zod source: `src/lib/contracts/`)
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

Apply the schema to a Supabase project with the Supabase CLI (`supabase db push`) or by running the
files in `supabase/migrations/` in order in the SQL editor.

## Status

Phase 1 foundation: schema, contracts, GST/numbering domain logic, app shell, PWA manifest and
service worker, `/api/v1/health`. Billing screens, sync worker and `apply_command` RPCs are next.
