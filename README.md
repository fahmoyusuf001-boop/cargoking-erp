# CargoKing ERP

Clearing, forwarding and accounts for **CARGOKING EXPRESS LIMITED**, a licensed customs agent at the Port of Mombasa which also runs its own truck fleet. Version 1 replaces the daily Excel sheets and QuickBooks. The bill of lading number is the file: open a BL and its containers, documents, clocks, trips, empties and (if you are allowed) the money are on one page.

Everything in this repository is **DEMO**. Consignees, amounts and container numbers are invented. Do not load a real client workbook into git.

## Run it locally

You need Node 22 and PostgreSQL 16.

```bash
cp .env.example .env
# DATABASE_URL=postgresql://cargoking:cargoking@localhost:5432/cargoking
# SESSION_SECRET=a long random string

docker compose up -d db          # or create the database yourself
npm install
npx prisma migrate deploy
npm run db:seed                  # wipes and loads DEMO data
npm run dev                      # http://localhost:3000
```

`npm test` runs the money, ready-gate, statement and access tests. It does not need a database.

Demo password for every account: `Demo#2026`

| Role | Email | Sees |
| --- | --- | --- |
| Owner | amina.owner@demo.cargoking.test | Everything, including override and close |
| Accounts | wanjiku.accounts@demo.cargoking.test | All money, and a view of the file |
| Clearing | halima.clearing@demo.cargoking.test | Clearing, port clocks, documents. No amounts |
| Field | omar.field@demo.cargoking.test | Own allocated files, phone layout. No amounts |
| Transport | kibet.transport@demo.cargoking.test | Fleet, trips, empty-drop status. No amounts |
| Guarantees | neema.guarantees@demo.cargoking.test | Depots, expiry, letters. No amounts |
| Read-only | leah.readonly@demo.cargoking.test | Operational view only |

The dashboard opens on the current ETA month (Africa/Nairobi). Search accepts a BL, container, consignee, entry number, or a month such as `Nov 2026`.

## Roles

Access is checked on the server. Hiding a menu is not the control. A user without Accounts gets **403** from the accounts APIs and the BL payload has no amounts, invoices, balances, profit or facilitation. They see a status word such as `Payment: pending`. The missing-items list on a BL is filtered to the modules that user can view. The Owner sees every gap. Mark Ready and Close stay disabled until the **full** list is clear; a transport user with nothing left in their own list still cannot mark the file ready. Only the Owner can override, and only with a reason, which is written to the audit log.

| Module | Owner | Clearing | Field | Transport | Guarantees | Accounts | Read-only |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Clearing & release | edit | edit | edit | — | — | view | view |
| Port & storage | edit | edit | view | view | view | view | view |
| Transport & fleet | edit | — | edit | edit | — | view | view |
| Guarantees & empties | edit | — | — | edit | edit | view | view |
| Accounts (all money, facilitation) | edit | — | — | — | — | edit | — |
| Documents | edit | edit | edit | edit | edit | edit | view |
| Admin (users, settings, audit) | edit | — | — | — | — | money audit only | — |

Field staff are also limited to BLs allocated to them. A person can hold more than one role; the Owner assigns them under Admin. The last Owner cannot be removed. Guarantee **amounts** and every other figure stay in Accounts even for someone who can edit the empty-return status. Financial attachments (shipping and CFS invoices, duty slips, payment proofs, client invoices, deposit slips) are Accounts-only. The shipper’s commercial invoice, the BL, the release order, the POD and the guarantee letter are operational documents.

Money views and money edits are written to the audit log.

## What v1 does

- BL file for containerised, loose and mixed cargo. Containers drop down on the BL. Loose lines show pieces, weight, CBM, delivered and remaining.
- Client (who pays) is separate from the consignee on the entry.
- Attachment under each document, amount and date, with version, person and time. Phone upload compresses the photo. Nothing is marked paid while “payment needs proof” is on, unless the proof is attached. The Owner can turn that rule off in settings.
- Clearing refs: IDF, iCMS, entry, release, KEBS, holds.
- Duty estimate: import duty %, excise, VAT 16%, IDF 3.5%, RDL 2%. VAT base defaults to customs value + duty + excise. All of those rates are settings.
- Free days default to 4 and can be changed per BL. The dashboard goes red when free days have a day or less left, or have expired, and flags storage / remarshalling risk.
- Transport load plan, destination list, Outside Nairobi flag. If the flag is yes, an extra charge with its attachment is required before the file can be ready. Trip costs: fuel, driver allowance, tolls / weighbridge, escort, offloading.
- Empty return and guarantee for containerised cargo only: depot, type (cash, bank guarantee, letter of undertaking), expiry, drop status, refund status.
- Facilitation log (internal): amount, date, office paid, staff, stage, reason, approval, billed or absorbed. It is in the BL profit. Absorbed lines are not on the client statement. Billed lines appear as PORT TIP.
- Double-entry ledger in KES and USD. Each USD entry stores its own rate and the reports convert it to KES. Chart of accounts, client deposits (a liability), disbursements (pass-through), invoices, receipts, statements, profit and loss, balance sheet, trial balance, profit per BL.
- Client statement in the current column layout: consignee, entry, BL, description, container quantity (`2X40`, `1X40 + LOOSE`, `LOOSE`), amount, charge sub-rows, **TOTAL WILL BE**, then payments and balance. Checks block locking: same-consignee price change, missing outside-Nairobi charge, missing per-consignee add-on, BL billed twice, registered but not billed, billed but not registered, unpriced / ANZAL / to-confirm. Versions are kept and a locked statement is not edited in place.
- Ready gate. **Missing items (n)** by cargo type. Mark Ready and Close stay disabled until n is 0. Only the Owner can override, with a logged reason. If a required item is later removed, the override no longer covers the file.
- Excel import for a BL list and for a statement workbook (including the `CONSGINEE` header spelling). Excel and PDF export of the month and of a statement.
- DEMO seed: one containerised file that is ready, one containerised file in the red free-day clock, one loose file part-delivered, one mixed file, plus a file in the previous month and one in the next.

## Deploy

The app is a Node server plus Postgres. Files sit on disk unless you set S3 variables.

**Render / Railway**

1. New Postgres and a web service from this repo.
2. Build: `npm install && npx prisma generate && npm run build`
3. Start: `npx prisma migrate deploy && npm start`
4. Environment: `DATABASE_URL`, `SESSION_SECRET` (long random), `STORAGE_DIR` (a persistent disk, e.g. `/data/uploads`).
5. Run `npm run db:seed` once against that database, then change the demo passwords or delete the demo users before real work.

**Fly.io**

```bash
fly postgres create
fly launch --no-deploy
fly secrets set DATABASE_URL=... SESSION_SECRET=...
fly volumes create cargoking_uploads
# mount the volume at /data/uploads and set STORAGE_DIR
fly deploy
fly ssh console -C "npx prisma migrate deploy && npx tsx prisma/seed.ts"
```

`docker compose up --build` runs Postgres and the app. The app applies migrations and starts. Seed is separate so a restart does not wipe the office:

```bash
docker compose run --rm app npx tsx prisma/seed.ts
```

**S3-compatible storage.** Leave the S3 variables unset to use the local disk. To use R2, MinIO or AWS, install `@aws-sdk/client-s3` in the image and set `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`. The storage module uses that SDK only when those variables are present.

## Assumptions to confirm

These are the open questions in blueprint section 20. The default is what v1 does until Amina says otherwise. Each one is a setting or a role, not a hard-coded policy.

1. **Free days.** Default 4 for port and CFS, editable per BL and stored per shipping line. No client-specific free-day table yet.
2. **Entry deadline.** Alert at 2 days after discharge with no entry number.
3. **Duty formula.** VAT base is customs value + import duty + excise. IDF and RDL are on the customs value and are not inside the VAT base. Switch `vatBase` to `CIF_ONLY` in Admin if KRA treatment differs. Excise defaults to zero and is typed per BL.
4. **Agency and transport rates.** A rate card per client, consignee, container size and commodity. DEMO Northline is KES 350,000 per 40'. Empty card means “rate needed”, not a guessed number.
5. **Invoicing.** One invoice per BL. Numbers look like `CK-INV-2026-0004`. VAT is added on CargoKing fees only, not on disbursements. KRA eTIMS is not in v1.
6. **Exchange rate.** Typed per transaction. The office default is 129 and is labelled manual — bank rate versus CBK is not chosen for you.
7. **Guarantees.** Cash deposit, bank guarantee and letter of undertaking are all on the form. No shipping-line default is assumed.
8. **Own trucks.** The fleet page says own trucks are for CFS loads. It does not block a trip. Outside transporters are just named on the leg.
9. **Destinations.** Nairobi is inside. Athi River, Bomas, Lunga Lunga, Mombasa, Kisumu, Eldoret and the rest of the seeded list are outside. Change the flag on the destination row when the boundary is confirmed.
10. **Users.** The seven DEMO logins above. Only the Owner closes a file or overrides the ready gate.
11. **Opening balances.** Post a manual journal (the seed posts a DEMO opening balance). There is no QuickBooks import wizard. Check the trial balance yourself at cut-over.
12. **Bank and M-Pesa.** Three cash accounts: Bank KES, Bank USD, M-Pesa. No real paybill numbers are stored.
13. **Alerts.** In-app only. No email, WhatsApp or SMS.
14. **Proof before paid.** On for every paid charge. The Owner can turn `paidRequiresProof` off.
15. **Section 18.** In v1: duplicate supplier-invoice warning, payment approval above KES 2,000,000, facilitation approval above KES 5,000, demurrage maths (see below), rate card, audit, truck insurance/inspection dates, Excel import. Not in v1: OCR, GPS, fuel cards, eTIMS, client portal, WhatsApp digest.
16. **Nairobi boundary.** See item 9. Athi River is outside until confirmed.
17. **Outside-Nairobi rates.** Taken from the rate card when one exists. Otherwise the leg shows “rate needed” and the ready gate still wants an amount plus an attachment, or an Owner/transport waiver with a reason.
18. **Facilitation.** Absorbed by default. If billed, the statement label is PORT TIP. Approval limit KES 5,000 unless the Owner records it. Field staff do **not** see or enter the log; Accounts does. Say if field staff should submit an entry without seeing the rest of the money.
19. **ANZAL.** Treated as “to confirm”. The statement cannot be locked while it, a blank amount, or “to confirm” remains.
20. **Loose cargo pricing.** The setting `loosePricingBasis` defaults to per tonne. The charge on the BL is still typed by Accounts. Free days for loose cargo use the same 4-day clock as containers, starting at arrival.
21. **Statements.** Any date range, not forced to weekly. Payments and the running balance are printed under TOTAL WILL BE. Turn `statementShowPayments` off if a client should see charges only.
22. **Add-on rules.** One DEMO rule: DEMO Ridge Plant Co, “RIDGE ADD-ON”, per container. Replace it with the real list. A statement that includes that consignee and omits the add-on cannot be locked.
23. **Ready versus closed.** Ready means the checklist is complete (Accounts can mark it). Close is a separate Owner action. Nobody but the Owner can override, and the override stores the missing keys. A new gap clears it.
24. **ETA month.** The BL moves to the new month. The old date, the new date, the person and the time are kept on the file.
25. **Checklist.** The gate enforces the items that can be read off the file (documents, IDF, entry, release, duty lines, deposits, storage when free days are blown, DO, pickup, gate pass, load plan, trip costs, POD, outside-Nairobi charge, empties and refunds for boxes, loose quantity, invoice, balance, facilitation decision, statement). Import permits (KEPHIS, PPB, scrap, origin) are **not** automatic blockers — attach them, or tell us which commodities must block — because requiring every permit on every BL would stop files that do not need them. CoC is required and can be waived with a reason.

Other defaults worth a yes or no:

- Detention tariff is not invented. `detentionDailyRateKes` is 0, so a late empty is “rate needed” rather than a made-up bill. Free days for detention default to 7, separate from the 4 port free days.
- The commercial invoice is a clearing document. CargoKing’s own invoice, the shipping invoice, the CFS invoice and the duty slip are accounts documents.
- A guarantee letter can be opened by the guarantees desk. The shilling amount next to it is not sent to them.

## Not in this version

- Live link to KRA iCMS, the shipping line, or the KPA portal.
- KRA eTIMS.
- Email, WhatsApp or SMS.
- Protrack GPS, fuel-card feeds, weighbridge feeds.
- OCR of invoices and guarantee letters.
- A client portal, an installable app, and offline capture.
- Automatic bank or M-Pesa statement feeds. Receipts and deposits are entered, and the method can be Bank or M-Pesa.
- A QuickBooks opening-balance wizard.
- The real fleet of about 70 trucks. The register will hold them; the seed has a handful of DEMO trucks.
- A separate demurrage screen. The calculation is in the code and covered by tests; the screen shows the free-day clock and the “rate needed” rule.

Screenshots of the DEMO office (dashboard, ETA month, a BL with its missing-items list, a client statement, and the field phone) are in `docs/screenshots/`.
