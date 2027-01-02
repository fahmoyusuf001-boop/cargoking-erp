# CargoKing ERP

A small office system for **CARGOKING EXPRESS LIMITED**. A file moves Updates → Delivery Order → Empty Return (containerised only) → Accounting statements.

- **Updates** records the file. The BL number is the unique key. CLIENT is required (KAISH, SMART, ORIENT, SUMMER, BASHIR, or OTHER plus a specify line).
- **Delivery Order** opens when gate in is entered. Shipping must be paid within 2 days, with an invoice, before Pay works.
- **Empty Return** is containerised files whose DO payment is approved. Loose cargo skips it.
- **Accounting** approves or rejects those payments, then writes the statement. CFS amount and the CFS invoice are required.

Each role sees only its module. Admins see everything, approve sign-ups and can edit a locked month. The lists in `src/lib/office.ts` drive the forms, lists and exports.

DEMO data only. No real client names.

## Run it

Node 22 and PostgreSQL 16.

```bash
cp .env.example .env
docker compose up -d db
npm install
npx prisma migrate deploy
ALLOW_DEMO_SEED=1 npm run db:seed
npm run dev
```

`npm run db:seed` refuses to run unless `ALLOW_DEMO_SEED=1`, and it also refuses when `NODE_ENV=production`. It deletes rows. Do not set `ALLOW_DEMO_SEED` on Render.

Open http://localhost:3000. Password for every demo login: `Demo#2026`

| Role | Email | What they see |
| --- | --- | --- |
| Admin | amina.owner@demo.cargoking.test | Every module, user approval, locked months |
| Updates | updates.team@demo.cargoking.test | Updates only. No amounts |
| Delivery Order | do.team@demo.cargoking.test | Delivery Order only |
| Accounts | wanjiku.accounts@demo.cargoking.test | Accounting only |
| Empty Return | empty.team@demo.cargoking.test | Empty Return only |

`npm test` covers the duty and ready-gate maths from the first build, and the new rules: 3×40FT lines, duplicate BLs, priority awaiting discharge, loose port/CFS, extra transport outside Nairobi, and USD × 135.

Own-fleet allocation: an admin opens Users, ticks Own-fleet allocator on the fleet manager, and can change the destination weight rules there. Athi River defaults to any weight. Nairobi defaults to under 25,000 kg. The dashboard panel **Light loads for CK trucks** lists matching containers, including Entry registered — D.O. pending. Flagged users get one email when entry is registered and the D.O. is still missing, one email when the container is ready to load, and an 8:00 AM Africa/Nairobi digest. Those emails go to the login email and, when set, the Extra alert email on that user. Login and sign-in stay on the login email.

## How a file moves

1. Updates records date received, consignee, BL, cargo, ETA and CLIENT. The file cannot be saved without a client.
2. Containerised cargo: a count and a size (20FT or 40FT) builds one line per box. Loose cargo is weight in KGS and total CBM.
3. **Awaiting discharge** has no gate in. ETA today or earlier is **Priority**.
4. Gate in moves the BL to Delivery Order. Shipping (KSH or USD, USD × 135) needs an invoice before Pay. If gate in is already 2 or more days old, the row is **Urgent** and sorted first. Pay goes to Accounting → Pending approval.
5. Accounts approves, or rejects with a reason. Rejected items show the reason and a Re-do button that returns them to Pending Payment.
6. Approved containerised BLs also appear on Empty Return. Each container has a 7-day clock from gate in, a return date, who confirmed it, an interchange (EIR) and a depot. The BL reaches Confirmed Returns only when every container is confirmed. DO and guarantee expiry show alerts 2 days before and when overdue.
7. The DO team can add extra charges (Detention, Guarantee Validation, or Other) at any time. Each needs an invoice, is labelled with its type, and is billed on the statement once approved.
8. Statements open with the shipping charge and invoice already filled. Entry number sits after the date. Port/CFS amount and the CFS invoice are required before save. Outside Nairobi still needs extra transport. Approved extras appear as billed lines. Statements group by gate-in month and by client, with Excel and PDF for each. A closed or complete month locks. Only an admin can change it. In the first week of a new month, the previous month's incomplete statements are listed.
9. People sign themselves up and pick a role. The account stays inactive until an admin approves it. The dashboard shows that person's own tasks. Every create, edit, approval, rejection and upload is on the file's audit trail.

Invoice versions stay. Money files stay with Accounts, Delivery Order and Admin. Updates gets 403. Files go to Cloudflare R2 when the S3 settings are set, and stay on local disk otherwise. `GET /healthz` needs no login. The first admin is created with `OWNER_EMAIL`, `OWNER_NAME` and `OWNER_PASSWORD`.

## Deploy (Render)

Node runtime. Postgres 18. Prisma 6.19.3 applies the migrations on Postgres 18. The first migration does not try to create the `public` schema, which managed Postgres rejects. If an earlier deploy failed on that statement, run `npx prisma migrate resolve --rolled-back 20261129120000_init` once, then start again.

Build: `npm ci && npx prisma generate && npm run build`

Start: `npx prisma migrate deploy && npm start`

`npm start` also runs the owner bootstrap. It creates the first owner only when the users table is empty and the three owner variables below are set. If anyone already exists, it does nothing. It never deletes rows.

Required environment:

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Render Postgres connection string |
| `SESSION_SECRET` | Long random string for login cookies |
| `OWNER_EMAIL` | First owner's email |
| `OWNER_NAME` | First owner's name |
| `OWNER_PASSWORD` | At least 8 characters |
| `ALLOWED_EMAIL_DOMAIN` | Optional. Self-registration domain. Defaults to `cargokingexp.co.ke`. The `OWNER_EMAIL` account is exempt. |
| `SMTP_HOST` | Password-reset mail server. If this, `SMTP_USER` or `SMTP_PASS` is missing, mail is skipped and the app keeps running. |
| `SMTP_PORT` | Optional. Defaults to `465`. |
| `SMTP_SECURE` | Optional. Defaults to `true`. |
| `SMTP_USER` | SMTP username. |
| `SMTP_PASS` | SMTP password. |
| `MAIL_FROM` | Optional. Defaults to `Cargoking ERP <noreply@cargokingexp.co.ke>`. |
| `APP_URL` | Optional. Used in reset links. Defaults to `https://erp.cargokingexp.co.ke`. |
| `CRON_SECRET` | Optional. The web service already runs the reminder sweep every hour, and the own-fleet load mail every 5 minutes. Set this if you also want a manual `GET` or `POST /api/cron/reminders` or `/api/cron/own-fleet` with header `Authorization: Bearer <CRON_SECRET>`. If it is unset, those endpoints are disabled. Do not commit the secret. On Render, add a cron job that `POST`s `/api/cron/own-fleet` every 15 minutes so ready-to-load and entry-registered mail still go out if the web service has spun down, and so the 8:00 AM Africa/Nairobi digest is sent. |
| `OWNER_ALERT_EMAILS` | Optional. Comma-separated copies on every reminder. Defaults to `fahmoyusuf001@gmail.com,Yusuf.Hajj@cargokingexp.co.ke`. |
| `OPENAI_API_KEY` / `XAI_API_KEY` / `ANTHROPIC_API_KEY` | Optional. Enables the Customs Desk packing-list instruction planner and the dashboard AI Assistant. Default chat model is `XAI_MODEL=grok-4.3` when `XAI_API_KEY` is set. The ERP duty engine still calculates every tax. If none is set, staff can still tick lines, use the built-in planner, and the assistant replies with a no-key notice plus live role-scoped facts. |
| `AI_CHAT_DAILY_LIMIT` | Optional. Per-user AI Assistant messages per Nairobi day. Defaults to 30. Admins can override it on the Users page. The count resets at midnight Africa/Nairobi. |

Uploaded files are stored in Postgres. A restart does not remove them.

Health check: `GET /healthz` returns `200` and `ok` with no login.

To create the owner yourself in the Render shell, after migrations:

```bash
npm run create-owner
```

That reads `OWNER_EMAIL`, `OWNER_NAME` and `OWNER_PASSWORD`. Run it again and it leaves the existing owner in place, including the password. Do not run `npm run db:seed` on Render.

`docker compose up --build` uses the same start path. The demo seed stays a separate command.

## Not in this menu

iCMS, eTIMS, email or WhatsApp, GPS, and bank feeds. The earlier clearing, fleet and ledger screens remain in the code for later, and are not linked.
