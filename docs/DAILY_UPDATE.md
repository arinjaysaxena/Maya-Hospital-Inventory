# Daily update to the owner

Every evening around 9 pm IST the owner gets the day's pharmacy and inventory update on WhatsApp and
Gmail: net sales, bills, payment modes, returns, cancelled bills, purchases, low stock, batches
expiring in 30 days, and anything waiting for attention. Preview it in **Admin → Owner update**.

## Environment variables

Put these in `.env.local` for local testing, and in Vercel → Project → Settings → Environment
Variables for the live app. Never commit them.

| Variable | Value |
|---|---|
| `OWNER_WHATSAPP_NUMBER` | Owner's number with country code, e.g. `919800000000` |
| `OWNER_EMAIL` | Owner's Gmail address |
| `GMAIL_USER` | Gmail account that sends the update |
| `GMAIL_APP_PASSWORD` | App password of that account |
| `WHATSAPP_PROVIDER` | `meta` |
| `WHATSAPP_API_KEY` | Permanent access token from Meta |
| `WHATSAPP_PHONE_NUMBER_ID` | Phone number ID from Meta (not the phone number) |
| `CRON_SECRET` | Any long random text; Vercel sends it with the daily job |
| `SUPABASE_SERVICE_ROLE_KEY` and the two public Supabase values | From the Supabase project |

A channel that is not configured is skipped; the other one still sends.

## Gmail

1. Turn on 2-Step Verification for the sending account.
2. Create an app password at <https://myaccount.google.com/apppasswords>.
3. Set `GMAIL_USER` and `GMAIL_APP_PASSWORD`.

## WhatsApp

1. At <https://developers.facebook.com>, create a Business app and add WhatsApp.
2. Add the hospital's sending number, and copy its **phone number ID**.
3. Create a system user token with `whatsapp_business_messaging` permission.
4. In WhatsApp Manager → Message templates, create this template and wait for approval:

   - Name: `pharmacy_daily_update` · Category: Utility · Language: English (`en`)
   - Body, exactly:

```
Maya Hospital Pharmacy update for {{1}}.

Net sales: {{2}} from {{3}} bills
Payments: {{4}}
Returns and cancelled: {{5}}
Purchases: {{6}}

Low stock: {{7}}
Expiring in 30 days: {{8}}
Needs attention: {{9}}

This is an automatic daily update.
```

Meta asks for a sample value for each `{{number}}`; copy them from the preview in Admin.
The name, language and body must match `WHATSAPP_TEMPLATE` in `src/lib/digest/summary.ts`.

## Going live

1. Apply `supabase/migrations/` (this adds `daily_digests`).
2. Set the variables in Vercel and deploy. `vercel.json` holds the schedule: `30 15 * * *` is 15:30 UTC,
   9 pm IST. On Vercel's free plan the job can run at any time within that UTC hour (8:30 to 9:29 pm IST).
3. Sales made after the update are not in that day's message.

To run it by hand, for example after fixing a failed send:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<your-app>/api/cron/daily-digest
```

It sends only what has not been sent today. Each send is recorded in `daily_digests`.
