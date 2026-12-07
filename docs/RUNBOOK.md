# Runbook

Everything a normal day needs, in order. Commands assume the repository root and Git Bash
(Windows) or any POSIX shell. `npm run dev` is for local use; on a host the API runs as a service
and the dashboard is the built `web/dist` (see `HOSTING.md`).

## One-time setup

1. `npm install`, `cp .env.example .env`, fill the three secrets (README has the commands).
2. `npm run seed`.
3. `npm run dev`, open `http://localhost:5173`, log in.
4. Fill **Settings** (the exact fields are below) and press Save.
5. Optional: Cal.com webhook URL `https://<your-origin>/api/webhooks/calcom` with the same secret as
   `CALCOM_WEBHOOK_SECRET`; Telegram bot token + chat id for the digest.
6. Optional: open the dashboard on your phone through the HTTPS tunnel and add it to the home
   screen (the PWA needs HTTPS).

## Settings to fill in

**Today → Settings**, or the Settings page, then Save:

- **Sender:** name, company, email, postal address (legally required in cold email), opt-out line
  (`Reply STOP to opt out.`), booking URL (your Cal.com link), website URL.
- **Daily caps:** WhatsApp 40, email 40, LinkedIn 20 by default; set the numbers you can honestly
  work through in a day. The queue stops at the cap; only an explicit override in the cockpit goes
  past it.
- **Send window:** for example 09:00–18:00, `Asia/Dubai` as the default time zone.
- **Country config:** time zone and working days per country (the Gulf defaults are seeded).
- **Priority countries:** AE and SA by default; they break score ties.
- **Follow-ups:** 3, 7, 14 days. **LinkedIn note limit:** 200 characters.
- **Minimum days between contacts:** 0 locally; raise it if you do not want a lead twice in a week.
- **Digest:** on, at 08:00, once `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are set.

## The daily routine (about 20 minutes of admin plus sending)

**Morning (5 minutes)**

```bash
git pull
npm run jobs                 # yesterday's runs and their status
npm run backup               # a dump before today's work
```

Open the dashboard: **Today** shows to-message counts per channel, follow-ups due, demos today and
replies waiting. Check **Pipeline** for a `blocked` or `failed` job.

If the pipeline ran overnight, skip to the cockpit. Otherwise:

```bash
# new leads: an Apify run or your own CSV export
npm run scrape -- --source apify --industry "construction companies" --city Dubai --country AE --max 150
npm run dedupe
npm run score
npm run personalize -- --tier A --limit 40 --channel email
npm run personalize -- --tier A --limit 20 --channel whatsapp
```

For a CSV: `npm run scrape -- --source csv --file leads.csv --city Dubai --country AE`.

**Sending (the actual work)**

1. **Cockpit → Email** (then WhatsApp, then LinkedIn). Read each lead card and the draft. Edit the
   copy if it needs it; the evidence excerpt is shown so you can keep the opener honest.
2. Press **Send**. Then send the same text from your own email client or WhatsApp - the tool never
   sends. The first send moves the lead to `contacted` and schedules the 3/7/14-day follow-ups.
3. When a reply arrives, open the lead and log it: **positive** (a demo task is created), **neutral**,
   **not interested**, or **unsubscribe/do-not-contact**. Logging a reply cancels the open
   follow-ups.
4. A booking made through Cal.com arrives by webhook and moves the lead to `demo_booked`; otherwise
   add the demo by hand.
5. A bounced address: the cockpit's bounce action marks it invalid and stops future drafts.

**End of day (5 minutes)**

- **Stats:** sends, replies and demos per channel; check the A/B variant numbers after ~30 sends.
- **Pipeline:** any `failed` enrichment or blocked scrape; retry only after reading the error.
- **Backups:** if you do not run a host cron, run `npm run backup` now.
- Log out if you are on a shared machine; close the tunnel if it was open.

**Weekly**

```bash
npm run restore:check        # must print "Counts match."
npm run eval                 # golden set: 0 problems, fallback under 20%
npm test                     # after any code change, before any deploy
npm run secret-scan          # no credential shapes in the tree or history
```

Copy the newest backup somewhere off the machine. Re-check caps and the send window against how
many messages you actually sent.

**Monthly or after a release**

```bash
git pull && npm ci && npm test && npm run build
# VM: sudo systemctl restart lead-engine
curl -s http://localhost:4000/api/health
```

Check the dashboard on the phone. If the laptop or phone was lost, disable that user in the
Firebase console (Authentication > Users), or revoke their refresh tokens; new ID tokens stop
working on the next refresh.

## Known limits

- **Nothing is sent for you.** WhatsApp, email and LinkedIn are sent by hand; logging is a click.
  This is deliberate: it keeps the accounts safe and the messages honest.
- **Accounts come from Firebase.** Anyone the Firebase console allows can sign in and gets their
  own workspace; disable a user there to revoke access. Protect the tunnel URL as well.
- **Single writer.** The API assumes one operator. Two people using it at once will work but the
  daily caps and "sent" decisions are shared.
- **WhatsApp and LinkedIn have no API here.** Drafts are copied out; no automation, no logged-in
  sites, ever.
- **Scraping is best-effort.** Sites change, `robots.txt` may forbid crawling (the lead is saved
  with `enrichStatus: skipped`), and some emails are never on the page. The email verifier is
  heuristic unless a provider key is set.
- **The public version has no Google Maps browser source.** Import a CSV or use an official API
  such as Apify, and follow that provider's terms.
- **AI openers cost money and can fail.** Empty `AI_API_KEY` means template-only mode. Any unsafe
  or failed opener falls back to the template; the daily call cap is enforced server-side.
- **Follow-ups are drafts, not sends.** The queue shows them when due; you still press Send.
- **Timezone:** all timestamps are stored in UTC; the window and digest use `defaultTz`.
- **Backups are plain gzipped JSON** in `BACKUP_DIR` (personal data). Keep them private, off git,
  and copy them off the machine; there is no encryption layer of our own.
- **Health** answers 503 when MongoDB is unreachable; the API itself stays up and reconnects.

## When something goes wrong

- **`Server failed to start: Missing required environment values: …`** - fill those keys in `.env`.
- **Health 503 / "Database is not connected"** - Mongo is down or the URI changed. Start it, or fix
  `MONGODB_URI`; the driver reconnects without a restart.
- **A scrape job says `blocked`** - the source refused the run. Stop for the day; do not change
  user agent, proxy or identity. Try a CSV export or Apify instead.
- **Enrichment failed for some leads** - Pipeline lists the reason; `npm run enrich -- --job <id>`
  retries only those websites.
- **A draft will not generate** - the guardrail message says which rule failed. Fix the template or
  the lead data; nothing unsafe is saved.
- **The phone cannot install the PWA** - it needs HTTPS (the tunnel), not a plain LAN address.
- **Lost the password** - reset it in the Firebase console (Authentication > Users), or send the
  provider's password reset email.
- **Restore needed** - stop the server, follow `docs/RESTORE.md`, run `npm run restore:check`
  before replacing the live database, and keep the old dump until the new data looks right.
