# CargoKing ERP

A small office system for **CARGOKING EXPRESS LIMITED**. This version has two modules.

- **Updates** records a file when the documents arrive. The BL number is the unique key.
- **Accounting** opens automatically once a gate-in date is entered. It costs the file in KSH.

Clearing, port, fleet, guarantees and the older admin screens are still in the repository, but they are not in the menu. The field lists in `src/lib/office.ts` (`UPDATE_FIELDS`, `ACCOUNTING_FIELDS`) are what the forms, lists and exports read, so a new column is added in one place.

DEMO data only. No real client names.

## Run it

Node 22 and PostgreSQL 16.

```bash
cp .env.example .env
docker compose up -d db
npm install
npx prisma migrate deploy
npm run db:seed
npm run dev
```

Open http://localhost:3000. Password for every demo login: `Demo#2026`

| Role | Email | What they see |
| --- | --- | --- |
| Owner | amina.owner@demo.cargoking.test | Both modules, and the USD rate |
| Updates | updates.team@demo.cargoking.test | Updates only. No amounts, and the accounting export returns 403 |
| Accounts | wanjiku.accounts@demo.cargoking.test | Accounting, plus the updates list (read-only) |

`npm test` covers the duty and ready-gate maths from the first build, and the new rules: 3×40FT lines, duplicate BLs, priority awaiting discharge, loose port/CFS, extra transport outside Nairobi, and USD × 135.

## How a file moves

1. Updates records date received, consignee, BL, cargo, and ETA.
2. Containerised cargo: a count and a size (20FT or 40FT) builds one line per box, size already filled. The summary reads `3X40FT`. A container number that is not 4 letters + 7 digits gets a warning and can still be saved.
3. Loose cargo: weight in KGS and total CBM. No containers.
4. **Awaiting discharge** is every BL with no gate-in date. If the ETA is today or earlier it is marked **Priority** and sorted first.
5. Entering a gate-in date moves the BL to **Discharged** and it appears in Accounting.
6. Accounting adds port/CFS (required for loose cargo), shipping (KSH or USD), KRA facilitations, operations, transportation, destination, and any number of other charges. Empty amounts save as 0. Anything other than NAIROBI requires extra transport before save. USD converts at **1 USD = 135 KSH** (owner setting `usdToKsh`). The total is in KSH, and a USD line shows both figures.
7. Port/CFS and shipping each have an invoice slot under the amount (`requiresAttachment` on the field). If that amount is above zero, the file cannot be saved complete until the invoice is attached. The accounting list highlights **Invoice required**. Replacing an invoice keeps the older version, with who uploaded it and when. Only Accounts and the Owner can open those files. Updates gets 403. Files go to Cloudflare R2 when `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` are set, and stay on local disk otherwise.

Excel and PDF exports sit on each list. A per-consignee statement for an ETA range is on the Accounting page. Updates exports have no money columns. PDFs start with CARGOKING EXPRESS LIMITED.

## Deploy

Build `npm install && npx prisma generate && npm run build`. Start `npx prisma migrate deploy && npm start`. Set `DATABASE_URL`, `SESSION_SECRET`, and `STORAGE_DIR`. Seed once, then change the demo passwords. `docker compose up --build` does the same; seed is a separate command so a restart does not wipe the office.

## Not in this menu

iCMS, eTIMS, email or WhatsApp, GPS, and bank feeds. The earlier clearing, fleet and ledger screens remain in the code for later, and are not linked.
