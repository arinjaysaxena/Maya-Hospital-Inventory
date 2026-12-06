@AGENTS.md

# Project rules (from the engineer handover)

- Work only inside this `inventory` folder; never change sibling apps or shared parent files.
- Commit and push every change in this repository.
- Keep the graphify output updated after significant code changes.
- Never show made-up figures or fake health checks; show "awaiting configuration" until real data or services are connected.
- Money is integer paise, GST rate is basis points, quantities are smallest units. Never use floats for money.
- Stock is only changed by inserting `stock_movements`; never update a stock number.
- Bills, credit notes, registers, movements and the audit log are never deleted, only cancelled with a reason.
- `src/lib/contracts/` (zod) is the API contract; update section 11 of `docs/ARCHITECTURE.md` with it.
- Theme: Royal Blue #245BFF primary; orange #FF8A00, #FFF7ED, #FED7AA accents; flat colours, no gradients.
