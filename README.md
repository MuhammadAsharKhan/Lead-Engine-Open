# Lead Engine

[![CI](https://github.com/MuhammadAsharKhan/Lead-Engine-Open/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/MuhammadAsharKhan/Lead-Engine-Open/actions/workflows/ci.yml)
![Node.js 24](https://img.shields.io/badge/Node.js-24-5FA04E?logo=nodedotjs&logoColor=white)
![License MIT](https://img.shields.io/badge/License-MIT-3DA639)
![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![MongoDB 7](https://img.shields.io/badge/MongoDB-7-47A248?logo=mongodb&logoColor=white)
![Firebase Auth](https://img.shields.io/badge/Firebase-Auth-FFCA28?logo=firebase&logoColor=black)

<img src="assets/01-dashboard.png" alt="Lead Engine Today dashboard with counters, daily caps and a start button" width="100%">

Lead Engine is a self-hosted B2B outreach workspace. It imports business leads, scores them, drafts the first message and follow-ups, and gives one operator a queue to send from by hand.

Nothing is sent automatically.

## What it looks like

**Cockpit.** One lead at a time, with the draft, the contact and the send actions on one screen.

![Cockpit queue with a Tier A lead and its email draft](assets/02-cockpit.png)

**Pipeline.** Every lead by stage, with tier and stage on each card.

![Pipeline board with New, Contacted and Replied columns](assets/03-pipeline.png)

**Leads.** Filter the list, check contacts and scores, then open a lead for the full history.

![Leads table with country, industry, tier, stage, contacts and score columns](assets/04-leads.png)

Screenshots come from a demo workspace with sample data: the 200 leads, templates and drafts from `npm run seed`, plus the stages, contacts and tasks a working week leaves behind. They are not customer data.

## Top features

- 🚀 **Multi-tenant workspaces.** Firebase sign-in; every query is filtered by workspace id.
- 📥 **CSV and Apify import.** Dry run, header aliases and duplicate detection by domain, phone and name.
- 🔍 **Site enrichment.** Emails, phones, social links, branches, careers page and an excerpt for drafting.
- 📊 **Transparent scoring.** A numeric score, A/B/C tier and the reasons behind both.
- ✍️ **Template and AI drafts.** 13 templates, an optional AI opener and guardrails before saving.
- 🔁 **Follow-ups.** Tasks at 3, 7 and 14 days, created on the first send and cancelled on a reply.
- 🎯 **Cockpit queue.** Daily caps, ramp plans, country send windows and a logged cap override.
- 💬 **Reply handling.** Stage changes, opt-out rows, bounce marking and a 30 second undo.
- 📈 **Today, Pipeline and Stats.** Reply, demo and close rates by country, industry, template and variant.
- 🛠️ **Operations.** Backup, restore check, health endpoint, Cal.com webhook and Telegram digest.

## About the Google Maps scraper

> The private build included Google Maps browser scrapers. They are not in this repository, because automated collection from Google Maps conflicts with its Terms of Service. Use a CSV export from a source you are allowed to use, or an API provider such as Apify. Setup: [docs/APIFY-SETUP.md](docs/APIFY-SETUP.md).

## Architecture

```text
CSV export or Apify actor
        |
        v
Tool 1: scraper  ->  normalize, opt-out gate, dedupe, enrich
        |
        v
MongoDB  ->  Tool 2: scoring and drafts
        |            |
        |            v
        +------> Tool 3: Express API and React dashboard
                     |
                     v
                Tool 4: cockpit queue
```

- **Tool 1, scraper** (`workers/scraper`): CSV and Apify sources, dedupe, site enrichment.
- **Tool 2, scoring** (`workers/scoring`): scores, tiers, template selection and drafts.
- **Tool 3, CRM** (`server`, `web`): API, auth, data model and dashboard.
- **Tool 4, cockpit** (`server/src/services/queueService.js`): queue, caps, windows and send actions.

All four share the Mongoose models in `shared/`.

## Quick start

1. **Install the prerequisites.** Node.js 24, MongoDB 7 (local or Atlas), and a Firebase project with Google and Email/Password sign-in enabled.

2. **Clone and install.**

   ```bash
   git clone https://github.com/MuhammadAsharKhan/Lead-Engine-Open.git
   cd Lead-Engine-Open
   npm install
   ```

3. **Create the environment files.**

   ```bash
   cp .env.example .env
   ```

   Set `MONGODB_URI` and `FIREBASE_PROJECT_ID` in `.env`, plus `SCRAPER_USER_AGENT` with your contact address. Then create `web/.env` with the public Firebase web config:

   ```bash
   VITE_FIREBASE_API_KEY=
   VITE_FIREBASE_AUTH_DOMAIN=
   VITE_FIREBASE_PROJECT_ID=
   VITE_FIREBASE_STORAGE_BUCKET=
   VITE_FIREBASE_MESSAGING_SENDER_ID=
   VITE_FIREBASE_APP_ID=
   ```

4. **Seed and run.**

   ```bash
   npm run seed
   npm run dev
   ```

   Open <http://localhost:5173> and sign in. The API health check is at <http://localhost:4000/api/health>.

`npm run seed` fills the default workspace. A new sign-in creates its own workspace, so to seed yours, copy the workspace id from `/api/auth/me` and run `WORKSPACE_ID=<id> npm run seed`.

Workers use the same database and a workspace id:

```bash
WORKSPACE_ID=<id> npm run scrape -- --source csv --file leads.csv --city Dubai --country AE
WORKSPACE_ID=<id> npm run score
WORKSPACE_ID=<id> npm run personalize -- --tier A --limit 40 --channel email
```

Checks: `npm test`, `npm run build`, `npm run acceptance`.

## License and responsible use

MIT. See [LICENSE](LICENSE).

Cold outreach rules differ by country. You are responsible for consent, opt-out handling, data protection law and the terms of every source and provider you connect.


