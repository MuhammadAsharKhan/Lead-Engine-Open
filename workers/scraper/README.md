# @lead-engine/scraper (Tool 1)

Turns a CSV export or an Apify actor run into deduplicated, enriched `Lead` records with
`signals.excerpt`, using the shared models from `@lead-engine/shared`. It never sends anything and
never logs in anywhere.

The Google Maps browser sources of the private build are not part of this release. See the note in
the repository README.

## Commands

```bash
# CSV: name, phone, website, address, city, country, industry, email
npm run scrape -- --source csv --file test/fixtures/businesses.csv \
  --industry "clinics" --city Dubai --country AE --max 30
npm run scrape -- --source csv --file leads.csv --dry-run      # prints, writes nothing

# Apify actor (APIFY_TOKEN and APIFY_ACTOR_ID in .env)
npm run scrape -- --source apify --industry "construction companies" --city Dubai --country AE --max 150

# Several jobs in order, stops at the first blocked source
npm run scrape -- --plan plan.json

npm run enrich -- --job <jobId>    # resumes pending leads of a job
npm run enrich -- --lead <leadId>  # one lead
npm run enrich -- --failed         # retries leads whose crawl failed (add --job to narrow it)
npm run jobs                       # status and counts of the last 50 jobs
npm run dedupe                     # merges duplicates across the database
```

Exit codes: `0` done, `2` blocked by the source, `3` partial (some sites failed; see the log and
`enrichError`), `1` anything else.

A killed run cannot write its own ending, so it would otherwise stay `running` forever. A running
job refreshes `heartbeatAt` every 60 s, and one silent for more than five minutes
(`SCRAPER_STALE_JOB_MS` to change it) is marked `failed` with the reason in `job.errors`. The check
runs at the start of every `scrape` and `enrich` run, and before `npm run jobs` prints the list.

`plan.json`:

```json
[
  { "industry": "construction companies", "city": "Dubai",  "country": "AE", "max": 150, "source": "apify" },
  { "industry": "clinics",                "city": "Riyadh", "country": "SA", "max": 150, "source": "apify" }
]
```

A plan entry may add `"file": "leads.csv"` for `"source": "csv"`.

## Environment

| Variable | Meaning |
| --- | --- |
| `MONGODB_URI` | same database as the dashboard |
| `SCRAPER_USER_AGENT` | bot user agent **with your contact address**, e.g. `LeadEngineBot/1.0 (+mailto:you@yourdomain.com)` |
| `APIFY_TOKEN`, `APIFY_ACTOR_ID` | only for `--source apify`; field mapping and cost notes in [`docs/APIFY-SETUP.md`](../../docs/APIFY-SETUP.md) |
| `EMAIL_VERIFY_PROVIDER` | `none` by default; add an adapter under `src/verify/providers/` to return `valid`/`invalid`/`risky` |
| `SCRAPER_REQUEST_DELAY_MS` | **tests only**; default 2000 ms per host. Lower it only for a local mock server, never for real sites |

## Politeness

- `robots.txt` is fetched once per host; a missing file allows crawling, any other failure blocks
  that host for the run.
- One request every 2 seconds per host, at most 3 page fetches at once, 15 s timeout.
- Every host receives `SCRAPER_USER_AGENT`; pages over 2 MB and non-HTML responses are skipped.
- No captcha solving, no proxy rotation, no logged-in sites, no LinkedIn automation.

## Legal note

Cold-outreach rules differ by country (consent, opt-out wording, B2B limits). You are responsible
for following the rules of every country you contact and the terms of every data source you use.
Only business contact data published for business use is stored; the opt-out list is checked before
anything is saved.

## Tests

```bash
npm test -w @lead-engine/scraper
```

The fixture tests read `test/fixtures/*.html` and call no network. The integration test runs the
whole pipeline against a local mock website and an in-memory MongoDB, including a duplicate re-run,
a resume after a forced crash, an opt-out and a Facebook-only website.

`test/mock-site.js` can also serve the 30 sample businesses from `test/fixtures/businesses.csv` for a
manual CLI run:

```bash
node workers/scraper/test/mock-site.js 4517 &
SCRAPER_REQUEST_DELAY_MS=0 npm run scrape -- --source csv \
  --file test/fixtures/businesses.csv \
  --industry "clinics" --city Dubai --country AE --max 30
```
