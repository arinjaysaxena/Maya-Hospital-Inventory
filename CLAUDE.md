@AGENTS.md

# Project rules (from the engineer handover)

- Work only inside this `inventory` folder; never change sibling apps or shared parent files.
- Commit and push every change in this repository.
- Keep the graphify output updated after significant code changes.
- Never show made-up figures or fake health checks; show "awaiting configuration" until real data or services are connected. The one exception is the dummy database in `src/lib/demo/`: on in `npm run dev`, off in builds unless `NEXT_PUBLIC_DEMO_DATA=1`, and always labelled "Demo data, not real".
- Money is integer paise, GST rate is basis points, quantities are smallest units. Never use floats for money.
- Stock is only changed by inserting `stock_movements`; never update a stock number.
- Bills, credit notes, registers, movements and the audit log are never deleted, only cancelled with a reason.
- `src/lib/contracts/` (zod) is the API contract; update section 11 of `docs/ARCHITECTURE.md` with it.
- Theme: same as the Maya Hospital Reception app (navy #12314E / #123F7A, soft blue gradients, Cinzel + Montserrat + Montserrat Alternates, caduceus emblem). Tokens are in `src/app/globals.css`; shared styles in `src/components/styles/`.
