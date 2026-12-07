# Tool 1: Lead Scraper and Enricher

Part of the **Lead Engine**. Read `00-OVERVIEW-AND-SETUP.md` first. Field names here match `DOCUMENTATION-3` section 3 exactly. **Build Tool 3 first.**

## 1. Purpose

Turn "industry + city" into a clean list of real businesses with a website, phone, public business email and a few signals about whether they need an HR and attendance tool. Output goes straight into the database as `Lead` records through the shared models.

## 2. Goals and non-goals

**Goals:** discover businesses, deduplicate, visit each website politely, extract contact data and signals, check email addresses, resume safely after a crash, run from the command line, run several jobs from a plan file, and make it easy to swap the data source.

**Non-goals:** sending messages, scraping LinkedIn or any logged-in site, collecting private personal data, solving captchas, rotating proxies to evade blocks, building our own email verifier.

## 3. Pipeline

1. **Discover:** a `SearchJob` (industry, city, country, maxResults) is run by a source adapter.
2. **Normalize:** names trimmed and NFC-normalized; phones converted to E.164 with `libphonenumber-js`, and typed (`getType()` MOBILE and FIXED_LINE_OR_MOBILE give `mobile`, FIXED_LINE gives `landline`, anything else `unknown`); website reduced to a canonical `domain` **only if it is a real business website** (links to hosts in `BLOCKED_DOMAINS` from `shared/constants.js`, such as facebook.com, instagram.com or linktr.ee, go to `social` and leave `domain` empty); `tz` set from the country config.
3. **Opt-out check:** skip any domain, email or phone in `optouts` before anything is saved.
4. **Deduplicate:** match on `domain` (when set), then `phones.e164`, then fuzzy `name + city` (threshold configurable). On a match, merge arrays (phones, emails, social) and keep the earliest `source`.
5. **Enrich** (only leads with a website):
   - Fetch the home page, then up to 5 pages whose URL or link text contains contact, about, careers, jobs, team, locations.
   - Extract `mailto:` links, visible emails (including simple obfuscations like "name [at] domain"), phone numbers, social links, and page language.
   - Classify each email: `generic` (info@, hr@, admin@, contact@, sales@), `personal` (name-like local part), or `unknown`. Prefer generic business addresses.
   - Detect signals: number of branch or location entries, careers page present, hiring HR or admin roles, shifts, sites or field staff, and `sizeHint` from team and location counts.
   - **Store `signals.excerpt`:** up to 1,500 characters of cleaned text from the home and about pages (scripts, styles and HTML stripped). Tool 2 depends on it.
6. **Check email:** MX lookup with `node:dns/promises`. If the domain has no MX and no address record: `mxOk: false`, `verified: invalid`. If it resolves: `mxOk: true`, `verified: unknown`. If an `EMAIL_VERIFY_PROVIDER` adapter is configured, its answer sets `verified` to `valid`, `invalid` or `risky`. With no provider, emails stay `unknown`, which Tools 2 and 4 still treat as usable (labeled "unverified").
7. **Save:** upsert into `leads` with `stage: "new"`, `enrichStatus`, `source`; write the `SearchJob` summary; log counts.

## 4. Source adapters (pluggable)

Interface: `discover(job) -> AsyncIterable<RawBusiness>`.

- `apify`: calls the actor in `APIFY_ACTOR_ID` with `APIFY_TOKEN` (via `apify-client`) and maps its output to `RawBusiness`. Recommended for volume; check the actor's and Apify's terms.
- Later, optional: `directory-csv` (a chamber of commerce CSV) and `jobs-signal` (hiring signals).

`source.type` values written: `apify`, `csv` (the dashboard also writes `manual`).

## 5. Politeness and compliance rules

- Obey `robots.txt` for every host (`robots-parser`) and skip disallowed paths.
- One request every 2 seconds per host, global concurrency 3, timeout 15 s, user agent from `SCRAPER_USER_AGENT` including a contact address.
- Respect each source's terms; if a source forbids scraping, do not use it.
- Store only business contact data published for business use. No home addresses or private social profiles. Keep `source.url` and `source.fetchedAt` on every lead.
- Add a README note that cold-outreach rules differ by country and the operator is responsible for following them.

## 6. Data produced

`name, industry, country, city, address, tz, website, domain, phones[{e164, type, source}], emails[{address, type, mxOk, verified, sourceUrl}], social{linkedin, facebook, instagram}, source{type, url, fetchedAt, jobId}, signals{branches, hasCareersPage, hiringHr, shiftIndustry, sizeHint, languages, excerpt}, enrichStatus, enrichRetries, enrichError, stage:"new", createdAt, updatedAt`. Scoring is Tool 2's job.

## 7. Command line

```text
npm run scrape -- --industry "construction companies" --city Dubai --country AE --max 150 --source apify
npm run scrape -- --plan plan.json            # run several jobs one after another
npm run scrape -- ... --dry-run               # print what would be saved, write nothing
npm run enrich -- --job <jobId>               # re-run enrichment for a job
npm run enrich -- --lead <leadId>             # re-run for one lead
npm run jobs                                  # list jobs, status, counts
npm run dedupe                                # merge duplicates across the database
```

`plan.json`:
```json
[
  { "industry": "construction companies", "city": "Dubai",  "country": "AE", "max": 150, "source": "apify" },
  { "industry": "clinics",                "city": "Riyadh", "country": "SA", "max": 150, "source": "apify" }
]
```

Exit codes: 0 done, 2 blocked by source, 3 partial (see log). Every run writes a `SearchJob` with `status` (`queued`, `running`, `done`, `blocked`, `failed`), counts (found, new, merged, enriched, with-email, failed) and an error list.

## 8. Reliability

- Resumable: each lead has `enrichStatus` (`pending`, `done`, `failed`, `skipped`) and `enrichRetries` (max 2). Restarting a job continues pending leads only.
- A failing site never stops the job; the error goes in `enrichError` and the run continues.
- Structured logs with job id; no secrets or full page bodies in logs.

## 9. Folder structure

```text
workers/scraper/
  package.json  README.md
  src/cli.js  src/jobs/  src/sources/{apify.js,csv.js}
  src/normalize/  src/dedupe/  src/enrich/{crawl.js,extract.js,signals.js,excerpt.js}
  src/verify/{mx.js,adapter.js,providers/}  src/robots.js  src/db.js
  test/fixtures/*.html  test/*.test.js
```
`src/db.js` only connects with `MONGODB_URI` and imports the models from `@lead-engine/shared`.

## 10. Setup (step by step)

1. Tool 3 is finished and `npm run seed` works against the same `MONGODB_URI`.
2. In `workers/scraper`, name the package `@lead-engine/scraper`, add `"@lead-engine/shared": "*"` as a dependency.
3. Install: `apify-client`, `cheerio`, `libphonenumber-js`, `p-queue`, `robots-parser`, `pino`, `zod`, `string-similarity` (or similar for fuzzy match); dev: `vitest`.
4. Set `.env`: `MONGODB_URI`, `SCRAPER_USER_AGENT` (with your real contact email), and for Apify `APIFY_TOKEN` and `APIFY_ACTOR_ID`. Optional: `EMAIL_VERIFY_PROVIDER` and key.
5. Add scripts: `scrape`, `enrich`, `jobs`, `dedupe`, `test`, each run with `node --env-file=../../.env src/cli.js <command>`.
6. Run `npm test` (fixture tests need no network).
8. First real run, small: `npm run scrape -- --industry clinics --city Dubai --country AE --max 20 --source apify --dry-run`, then without `--dry-run`. Open the Leads screen and check the data.

## 11. Workflow

**Operator (weekly, about 20 minutes of attention):**
1. Choose 3 to 6 industry-and-city pairs. Gulf shift-heavy industries: construction, facilities and cleaning, security, logistics, restaurants and hospitality, retail chains, clinics, staffing agencies, schools and training centres.
2. Write `plan.json`.
3. `npm run scrape -- --plan plan.json --dry-run`, check counts, then run it for real.
4. `npm run jobs`: look for `blocked` (exit code 2). If blocked, stop; do not retry from another identity. Try a different source or a different day.
5. `npm run enrich -- --job <id>` for jobs with pending leads.
6. `npm run dedupe`.
7. Hand over to Tool 2 (`npm run score`).

**System, per job:** discover, normalize, opt-out check, dedupe, enrich with polite rate limits, check email, upsert, write the job summary. A crash is safe: rerun the same command and only pending leads continue.

## 12. Testing

- Unit: phone normalization and typing, domain canonicalization, email classification, signal detection, excerpt cleaning and length, dedupe thresholds, robots handling, MX result mapping.
- Fixture tests: 10 saved HTML pages (good, no contact page, many branches, obfuscated email, non-English) produce the expected output with no network calls.
- Integration: pipeline against a local mock site and an in-memory Mongo; resume after a forced crash; suppression list.
- A dry-run flag prints what would be saved without writing.

## 13. Build plan (about 3 days)

- Day 1: normalize, dedupe, database layer, CLI skeleton, tests.
- Day 2: crawler, extractors, signals, excerpt, robots, rate limiting, fixture tests.
- Day 3: Maps adapter, Apify adapter, MX and verification adapter, resume logic, plan files, README with legal notes.

## 14. Acceptance criteria

- One command produces 100+ deduplicated leads for a city and industry, at least 60% with a website and at least 30% with a usable business email (`usableEmail` helper).
- Every enriched lead with a website has `signals.excerpt`.
- Mobile phones are typed `mobile`, so "WhatsApp-capable" filters work.
- A Facebook, Instagram or link-in-bio URL given as a website never becomes a `domain`, and two unrelated businesses never merge because they share such a link.
- Re-running the same job creates no duplicates.
- A blocked source stops cleanly with exit code 2 and no evasion.
- Opted-out entries are never saved.
- All tests pass and no secrets appear in logs or git.
