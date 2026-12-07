# Lead Engine

Lead Engine is a self-hosted B2B outreach workspace. It imports business leads, deduplicates and
scores them, drafts first messages and follow-ups, and gives one operator a queue to send from by
hand. Nothing is sent automatically.

It runs as one Node process, one MongoDB database and one React dashboard, plus two command-line
workers for discovery, scoring and drafting.

## A note on the Google Maps scraper

The private build of this tool shipped two Google Maps browser adapters. Both are removed from this
public release. Automated
collection from Google Maps conflicts with Google's Terms of Service for many uses, so this
repository does not drive that site at all.

Use one of these instead:

- Import a CSV export from a source whose terms allow it. The importer reads name, phone, website,
  address, city, country, industry and email columns, with aliases and per-row errors.
- Use an API from a data provider. The Apify source is included: it calls the actor in
  `APIFY_ACTOR_ID` with `APIFY_TOKEN` and maps the results into the same pipeline. See
  `docs/APIFY-SETUP.md`.

Review the terms of every data source you use. That decision belongs to the operator.

## Top 10 features

1. **Multi-tenant workspaces.** Firebase sign-in, a workspace provisioned on first sign-in, and
   every database query filtered by the workspace id from the verified token.
2. **Lead import from CSV or Apify.** Dry run, duplicate detection by domain and phone, fuzzy name
   matching, and an opt-out gate before anything is saved.
3. **Site enrichment.** Fetches the business site and reads emails, phones and social links, then
   records branches, careers page, hiring signals and a text excerpt for drafting.
4. **Transparent scoring.** A numeric score, an A/B/C tier and stored score reasons, with exclusions
   for opted-out and do-not-contact leads.
5. **Template and AI drafting.** 13 seeded templates by channel and step, an optional AI opener for
   qualified leads, and guardrail checks that reject unsafe or malformed copy before saving.
6. **Follow-up scheduling.** Three follow-up tasks (3, 7 and 14 days by default) created on the
   first real send, completed when the next message goes out, and cancelled on a reply.
7. **Cockpit queue.** One lead at a time, per-channel daily caps, a ramp plan, country send windows
   and a logged override when a cap has to be passed by hand.
8. **Reply handling.** Reply types drive stage changes, opt-out rows, bounced-address marking and a
   short undo window for a send that was logged by mistake.
9. **Today, Pipeline and Stats.** Counts for the day, a stage board, and reply, demo and close rates
   by country, industry, template and variant.
10. **Operations.** Tenant-scoped backup, a restore check that needs no MongoDB tools, a health
    endpoint, an optional Cal.com webhook and an optional Telegram digest.

## Architecture

Data flow:

```text
CSV export / Apify actor
          |
          v
Tool 1: scraper (normalize -> opt-out gate -> dedupe -> enrich)
          |
          v
MongoDB (shared models, one workspace per tenant)
          |
          +--> Tool 2: scoring and drafting (CLI + server-side regenerate)
          |
          +--> Tool 3: Express API and React dashboard (CRM)
          |            |
          |            v
          +--> Tool 4: cockpit queue (same API, one page in the dashboard)
```

All four tools use the same Mongoose models from `shared/`. The API is the only writer for
dashboard actions; the workers write through the same models with an explicit workspace id.

### Tool 1: scraper and enricher (`workers/scraper`)

Turns a CSV or an Apify run into `Lead` records.

- Sources: `csv` (header aliases, dry run) and `apify` (actor input, field mapping, blocked run
  handling). The CLI rejects any other source.
- Normalization: business names, websites, business domains, phones (libphonenumber), email types.
- Duplicates: unique domain index, phone index, fuzzy name plus city, and a `dedupe` command that
  merges fields, messages, tasks and activities onto one lead.
- Enrichment: crawl the home page and a few contact or about pages with `robots.txt`, a 2 second
  per-host delay, concurrency 3 and a 15 second timeout. Extract emails, phones, social profiles,
  branch counts, careers pages and an excerpt.
- Opt-outs: a lead matching the opt-out list is skipped, never saved.
- Commands: `scrape`, `enrich`, `jobs` (with stale job reaping) and `dedupe`. Every job writes a
  `SearchJob` row with counts and errors.

### Tool 2: scoring and drafting (`workers/scoring`)

- `score` assigns a score, an A/B/C tier and score reasons from the lead data and signals.
- `personalize` picks the most specific active template for channel, kind, step, region, industry
  and language, renders the placeholders, and saves a draft.
- An optional AI opener is used only for tier A or B leads with site text. Any failure, unsafe
  output or missing evidence falls back to the template, and `checkMessage` runs on every draft.
- `eval` runs a golden set against the scoring and drafting rules.
- The API can regenerate one draft for a lead through the same functions.

### Tool 3: API and CRM (`server`, `web`, `shared`)

- Express 4 API under `/api`, one router per resource, behind a Firebase ID token middleware. The
  middleware verifies the token with the Admin SDK, finds the `User`, and sets the workspace from
  that record. Only `/api/health` and the signature-checked `/api/webhooks/calcom` are open. A
  first-time uid gets a `Workspace`, a default `Setting` document and the 13 message templates
  before the owner `User` is created.
- Every input is parsed by a Zod schema. Query operators in a query string or body are rejected.
- Models: leads, messages, tasks, activities, opt-outs, message templates, settings, search jobs,
  users, workspaces, and the AI cache and usage counters. Every tenant-owned document carries
  `workspaceId`, and every query filters by it.
- Dashboard: React 18 with routes for Today, Leads, Lead detail, Pipeline, Stats, Templates,
  Settings and Onboarding. `/onboarding` collects the workspace name on first sign-in.

### Tool 4: cockpit (`server/src/services/queueService.js`, `web/src/pages/CockpitPage.jsx`)

- New and follow-up queues per channel, ordered by tier, score and age.
- Daily caps from settings, optionally ramped by start date, and send windows per country and time
  zone. Leads outside the window are returned last with `window.open: false`.
- Send is an atomic draft to sent transition. A second call, from any tab, gets 409.
- The first send of a lead moves it to contacted and creates the follow-up tasks. A later send
  completes the matching task. A logged reply cancels open tasks and applies the reply rule.
- Undo restores the message and lead fields inside the configured window and writes an activity.

## Setup

Requirements:

- Node.js 24 and npm 10 or newer.
- MongoDB 7, local or Atlas.
- A Firebase project with Google and Email/Password sign-in enabled.

Install and configure:

```bash
git clone https://github.com/<your-username>/Lead-Engine-Open.git
cd Lead-Engine-Open
npm install
cp .env.example .env
```

Fill `.env`:

- `MONGODB_URI`: your database.
- `FIREBASE_PROJECT_ID`: the Firebase project. Alternatively set `FIREBASE_SERVICE_ACCOUNT_PATH`
  to a service account JSON file.
- `SCRAPER_USER_AGENT`: a bot identity with a contact address, for example
  `LeadEngineBot/1.0 (+mailto:you@yourdomain.com)`.
- `AUTH_ALLOWED_DOMAINS`: optional comma-separated email domains allowed to create a workspace.

Create `web/.env` with the public Firebase web config. Vite reads env files from `web/`, so the
same values in the root `.env` are not used by the dashboard:

```bash
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
```

Run:

```bash
npm run seed     # default workspace, 13 templates, country config, 200 sample leads
npm run dev      # API on :4000 and dashboard on :5173
```

Open `http://localhost:5173` and sign in. `GET http://localhost:4000/api/health` should answer 200
with `{"success":true,"data":{"status":"ok","database":"up","time":"..."}}`. A stopped database
answers 503 with `"database":"down"`.

`npm run seed` fills the default workspace. A new Firebase sign-in creates its own workspace, so to
put the sample data in yours, copy the workspace id from `GET /api/auth/me` and run:

```bash
WORKSPACE_ID=<id> npm run seed
```

Workers need the same database and a workspace:

```bash
WORKSPACE_ID=<id> npm run scrape -- --source csv --file leads.csv --city Dubai --country AE
WORKSPACE_ID=<id> npm run score
WORKSPACE_ID=<id> npm run personalize -- --tier A --limit 40 --channel email
```

Checks:

```bash
npm test            # every package's Vitest suite
npm run acceptance  # end-to-end run on an in-memory database, no sends
npm run build       # production build of the dashboard
```

Deployment notes are in `docs/HOSTING.md`. Backup and restore are in `docs/RESTORE.md`. Daily
operation is in `docs/RUNBOOK.md`.

## Tech stack

| Layer | Tools |
| --- | --- |
| Runtime | Node.js 24, npm workspaces |
| API | Express 4, Zod 3, Pino and pino-http, node-cron |
| Database | MongoDB 7, Mongoose 8 |
| Auth | Firebase Authentication, Firebase Admin SDK, Firebase Web SDK |
| Dashboard | React 18, Vite 5, Tailwind CSS 3, TanStack Query 5, React Router 6 |
| Scraper | Cheerio, robots-parser, p-queue, apify-client, csv-parse |
| Scoring | Pure JavaScript rules, optional OpenAI-compatible API over fetch |
| Tests | Vitest, Testing Library, Supertest, mongodb-memory-server |
| Export | csv-stringify |

## Documentation

- `docs/DOCUMENTATION-1-lead-scraper-enricher.md`: Tool 1 data flow, sources, enrichment rules.
- `docs/DOCUMENTATION-2-scoring-personalizer.md`: Tool 2 scoring, templates, AI fallback.
- `docs/DOCUMENTATION-3-crm-dashboard.md`: data model, API reference, screens.
- `docs/DOCUMENTATION-4-outreach-cockpit.md`: queue, caps, reply rules, undo.
- `docs/APIFY-SETUP.md`, `docs/HOSTING.md`, `docs/RUNBOOK.md`, `docs/RESTORE.md`,
  `docs/SECURITY_REVIEW.md`.

## License and responsible use

No license file is included yet. Add one before publishing if you intend the code to be reused.
Cold outreach rules differ by country. You are responsible for consent, opt-out handling, data
protection law and the terms of every source and provider you connect.
