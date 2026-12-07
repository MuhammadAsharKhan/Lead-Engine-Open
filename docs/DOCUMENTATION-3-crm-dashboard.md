# Tool 3: Mini CRM and Daily Dashboard

Part of the **Lead Engine**. Read `00-OVERVIEW-AND-SETUP.md` first. **This tool owns the database, the shared models and the API.** Section 3 is the authoritative data model for all four tools. No tool auto-sends messages. Every record keeps its source.

## 1. Purpose

One place that holds every lead, every message sent, every reply and every task, and tells you each morning exactly what to do. It also answers "what is working?" with a few honest numbers.

## 2. Goals and non-goals

**Goals:** single-user internal CRM, a Today home screen, lead list with filters, lead detail with timeline, pipeline board, statistics by country, industry, template and variant, automatic follow-up tasks, an opt-out list, CSV import and export, backup and restore, an optional Telegram digest and Cal.com booking webhook.

**Non-goals:** multi-user permissions, sending email, automatic reply detection, invoicing, public signup.

## 3. Data model (authoritative)

Mongoose models and Zod schemas live in `shared/src/models/` and `shared/src/schemas.js`. All collections have `createdAt` and `updatedAt`.

**Lead**
```text
name, industry, country (ISO-2), city, address, tz (IANA, derived from country, overridable)
website, domain
phones[{ e164, type: mobile|landline|unknown, source }]
emails[{ address, type: generic|personal|unknown, mxOk: true|false|null,
         verified: unknown|valid|invalid|risky, bouncedAt, sourceUrl }]
social{ linkedin, facebook, instagram }
source{ type: apify|directory|signal|csv|manual, url, fetchedAt, jobId }
signals{ branches, hasCareersPage, hiringHr, shiftIndustry,
         sizeHint: small|medium|large|unknown, languages[], excerpt }
enrichStatus: pending|done|failed|skipped, enrichRetries, enrichError
score, tier (A|B|C), scoreReasons[], scoredAt, scoringVersion
stage, nextActionAt, firstContactedAt, lastContactedAt
tags[], notes, owner, lostReason, optedOut (bool)
```

**Stage** (single controlled field): `new, contacted, replied, demo_booked, demo_done, trial, won, lost, nurture, do_not_contact`. `won` means paid. Rank order for automatic moves: `new < contacted < replied < demo_booked < demo_done < trial < won`.

**Message**
```text
leadId, channel (whatsapp|email|linkedin), kind (first|followup), step (0 for first, 1..3 for follow-ups)
templateId, variant, subject, subjectAlternatives[], body, language, evidence
generatedBy (ai|template|human), promptVersion, copyOf (messageId|null)
status (draft|sent|superseded), sentAt
replyType (positive|question|not_now|not_interested|wrong_person|null), replyNote, repliedAt
needsHumanReview
```
`body` never includes the email signature block. The cockpit composes it at send time from `Setting.sender`. One active draft per `leadId + channel + kind + step` (unique partial index on `status: draft`).

**Activity** (timeline)
```text
leadId, type (sent|reply|call|demo|note|stage_change|task_done|cap_override|undo|bounce),
channel, summary, at, meta{} (holds undo snapshot), undoneAt
```

**Task**
```text
leadId, kind (followup|demo|custom), step, dueAt, status (open|done|snoozed|cancelled),
ruleId, sourceMessageId
```

**MessageTemplate**
```text
name, channel, kind (first|followup), step, region, industry, language,
body, subject, variant, version, active
```
Placeholders: `{{name}} {{industry}} {{city}} {{opener}} {{productLine}} {{question}} {{sender.name}}`.

**SearchJob** (written by Tool 1) `industry, city, country, source, status, counts, errors, startedAt, finishedAt`

**OptOut** `type (email|phone|domain), value, reason, at`. Checked by every tool before saving, scoring or showing a lead.

**Setting** (one document)
```text
sender{ name, company, email, postalAddress, optOutLine, bookingUrl, websiteUrl }
dailyCaps{ whatsapp, email, linkedin }
rampPlan{ <channel>: { startDate, steps:[{ days, cap }] } }   (optional per channel)
defaultTz, sendWindow{ start, end }
countryConfig[{ country, tz, workingDays[0-6], sendWindow? }]
priorityCountries[], followUpDays[3,7,14]
linkedinNoteLimit (default 200, verify for your account), undoSeconds (30),
minDaysBetweenContacts (3), aiDailyCallCap, digest{ enabled, time }
```
Seeded defaults for the Gulf (editable, check them): AE `Asia/Dubai`, SA `Asia/Riyadh`, QA `Asia/Qatar`, KW `Asia/Kuwait`, OM `Asia/Muscat`, BH `Asia/Bahrain`; working days Sunday to Thursday for SA, QA, KW, OM, BH and Monday to Friday for AE.

**Domain rule:** `domain` is set only for real business websites. Social, link-in-bio and aggregator hosts (the `BLOCKED_DOMAINS` list in `shared/constants.js`: facebook.com, instagram.com, linktr.ee, wa.me, google.com, maps.app.goo.gl, and site builders that host many unrelated businesses) go to `social` and leave `domain` empty.

**Indexes:** unique **partial** `domain` (`partialFilterExpression: { domain: { $type: "string" } }`; never store `domain: null`); `phones.e164`; `stage`; `tier`; `nextActionAt`; `country`; text on `name`; `Message(leadId, channel, kind, step)`; `Task(status, dueAt)`; `Message(sentAt)`.

**Shared helpers** (`shared/src/helpers.js`), used by every tool:
- `isWhatsAppCapable(lead)`: any phone with `type: mobile` (Tool 1 stores libphonenumber's `FIXED_LINE_OR_MOBILE` as `mobile`). (WhatsApp registration cannot be checked; this is a best guess.)
- `usableEmail(lead)`: an email with `verified` of `valid` or `unknown`, and `mxOk !== false`. Cockpit labels `unknown` as "unverified".
- `effectiveCap(channel, settings, today)`: the lower of the daily cap and the current ramp step.

## 4. Behavior rules

- **Stage moves:** automatic moves only go forward by rank. Terminal states (`lost`, `nurture`, `do_not_contact`) can be entered from anywhere. From `nurture`, logging a reply moves the lead to `replied` automatically. Manual changes can set any stage. Every change writes an `Activity` of type `stage_change`.
- **Follow-up tasks** are created **only when the first message of a lead is marked sent** (lead was `new`): tasks for each `followUpDays` value, counted from that send. Marking a follow-up sent completes its due task and creates nothing new. Sending on a second channel creates nothing new. After the last follow-up is sent with no reply, the lead moves to `nurture` and stops.
- **Reply handling:** see the table in section 6 of `DOCUMENTATION-4`. `replied` and `do_not_contact` cancel all open tasks.
- **Opt-out:** `do_not_contact` adds the lead's emails, phones and domain to `OptOut` and sets `optedOut`. Tools 1, 2 and 4 refuse to save, score or show such leads.
- **Duplicates:** unique domain index plus a merge command (`POST /leads/merge`).
- **Daily caps** count `Message.sentAt` per channel in `defaultTz`, using `effectiveCap`.
- **Snooze and skip:** for leads without an open task, both set `lead.nextActionAt`. For follow-ups, snooze moves the task `dueAt`.
- **Counts for Today** use the same function as the cockpit queue (`queueService.count`), so the two never disagree. "To message" is capped by the remaining daily cap.
- **Delete lead:** `DELETE /leads/:id` removes the lead and its messages, activities and tasks; the opt-out list is untouched.

## 5. API

All under `/api`, JSON, Zod-validated, `{ success, data }`.

| Area | Routes |
| --- | --- |
| Auth | `GET /auth/me` (Firebase Bearer token), `PATCH /workspace` |
| Leads | `GET/POST /leads`, `GET/PATCH/DELETE /leads/:id`, `POST /leads/:id/stage`, `POST /leads/:id/skip`, `POST /leads/:id/snooze`, `POST /leads/:id/regenerate` (body: `{ channel, kind: "first"|"followup", step }`; the old draft becomes `superseded`), `POST /emails/bounced` (body: `{ leadId, address }`: sets that address to `verified: invalid` with `bouncedAt`, writes a `bounce` activity, tags the lead `bounced` if no other usable email remains), `POST /leads/merge`, `POST /leads/import`, `GET /leads/export` |
| Dashboard | `GET /today` |
| Cockpit (Tool 4) | `GET /cockpit/queue?mode=new\|followup&channel=&limit=&cursor=`, `GET /cockpit/counters` |
| Messages | `GET/POST /messages`, `PATCH /messages/:id` (drafts only), `POST /messages/:id/edit-copy`, `POST /messages/:id/sent`, `POST /messages/:id/reply` |
| Undo | `POST /activities/:id/undo` (within `undoSeconds`) |
| Tasks | `GET/PATCH /tasks` |
| Templates | `GET/POST/PATCH /templates` |
| Stats | `GET /stats?from=&to=&groupBy=country\|industry\|template\|variant` |
| Opt-outs | `GET/POST /optouts` |
| Settings | `GET/PATCH /settings` |
| Admin | `POST /admin/backup`, `GET /health` |
| Webhook | `POST /webhooks/calcom` (no login; signature checked with `CALCOM_WEBHOOK_SECRET`) |

Status codes 400, 401, 404, 409 (for example a message already sent), 422. `POST /messages/:id/sent` is atomic: it flips `draft` to `sent` with one `findOneAndUpdate`; a second call returns 409.

## 6. Dashboard screens (web)

1. **Today:** to message, follow-ups due, demos today, replies waiting; "Start cockpit"; caps used so far (for example `WhatsApp 14 / 40`).
2. **Leads:** table, search, filters (country, industry, tier, stage, has usable email, has WhatsApp-capable phone, source), bulk actions (tag, change stage, snooze, do not contact).
3. **Lead detail:** all data, score reasons, drafts, timeline, notes, tasks, quick stage buttons, delete.
4. **Pipeline:** board by stage with counts.
5. **Stats:** reply rate, demo-booked rate, close rate and average days to close, by country, industry, template and variant, for a date range. Groups under 30 messages show "not enough data".
6. **Templates:** edit templates, activate or retire variants.
7. **Settings:** sender block, caps, ramp plan, countries and working days, send window, follow-up days, priority countries, LinkedIn limit, digest, backup button.

Phone-friendly, light and dark tokens, loading, empty and error states on every screen.

**Stats formulas** (cohort = leads whose first message was sent inside the range):
- Reply rate = leads with a reply / leads in cohort.
- Demo-booked rate = leads that reached `demo_booked` or later / leads in cohort.
- Close rate = leads in `won` / leads that reached `demo_done`.
- Average days to close = mean(`won` date minus `firstContactedAt`).
- Template and variant grouping uses the **first** message's `templateId` and `variant`; an edited copy inherits them from `copyOf`.

## 7. Integrations (optional)

- **Telegram digest:** daily at `digest.time` in `defaultTz`, a message like "Today: 30 to message, 12 follow-ups, 2 demos" (a `node-cron` job in `server/src/jobs/`). Uses the Telegram Bot API `sendMessage`.
- **Cal.com booking webhook:** on a created booking, match the attendee email against `leads.emails.address`. Match: stage `demo_booked`, a `demo` task at the meeting time, an `Activity`, a Telegram alert. No match: Telegram alert "unmatched booking". Verify the signature with `CALCOM_WEBHOOK_SECRET` as described in Cal.com's webhook documentation.
- Replies are logged by hand. Automatic reply detection is out of scope.

## 8. Security

Firebase Authentication with Google and email/password sign-in. The API verifies the Bearer ID token with the Firebase Admin SDK, resolves the tenant from the `User` record, and creates a `Workspace` and owner `User` on first sign-in. No cookies, server session or CSRF token. CORS is locked to `DASHBOARD_ORIGIN` and `helmet` sets the response headers. Run on localhost or behind HTTPS; never expose the database port. No secrets in the repo. Lead data is business contact data: keep `source` and date on every lead and support deletion.

## 9. Import, export and backup

CSV import with a dry run and row-level error report (rows go through the same opt-out and dedupe rules as scraped leads). Export of any filtered view. `npm run backup` writes a dated gzip dump to `BACKUP_DIR` and keeps the last 14. The restore command is in `00-OVERVIEW-AND-SETUP.md` section 10.

## 10. Setup (step by step)

1. Complete overview sections 3 to 5. Create `shared`, `server`, `web` packages.
2. Install:
   - `shared`: `zod`, `mongoose`.
   - `server`: `express`, `cors`, `helmet`, `firebase-admin`, `pino`, `pino-http`, `node-cron`, `csv-parse`, `csv-stringify`, `multer`; dev: `supertest`, `mongodb-memory-server`, `vitest`.
   - `web`: `react`, `react-dom`, `react-router-dom`, `@tanstack/react-query`, `tailwindcss`, `vite`, `@vitejs/plugin-react`; dev: `vitest`, `@testing-library/react`.
3. Add scripts to `server`: `dev` (`node --watch --env-file=../.env src/index.js`), `seed`, `backup`, `test`. Add `dev`, `build`, `test` to `web` (Vite proxies `/api` to `PORT`).
4. Set `FIREBASE_PROJECT_ID` in `.env`, copy the `VITE_FIREBASE_*` values from the Firebase web app config into `web/.env`, and enable the Google and Email/Password providers.
5. `npm run seed` loads settings, templates, country config and 200 sample leads.
6. `npm run dev`, open `http://localhost:5173`, log in.
7. Fill the Settings screen (overview section 8.1).
8. Optional: create a Telegram bot with BotFather, put token and chat id in `.env`. Optional: add the Cal.com webhook pointing to `https://<your host>/api/webhooks/calcom`. The Telegram digest and the webhook need the server running and reachable over HTTPS; locally use a free tunnel such as Cloudflare Tunnel, or host it.
9. `npm test` is green before moving to Tool 1.

## 11. Workflow

**What the operator does:** open Today, press Start cockpit, work the queue, log replies, review Pipeline during the day, review Stats weekly, edit Templates when a variant underperforms.

**What the system does on each event:**

| Event | Result |
| --- | --- |
| First message marked sent | message `sent`, `Activity`, stage `contacted`, `firstContactedAt`, `lastContactedAt`, follow-up tasks at +3, +7, +14 days |
| Follow-up marked sent | task `done`, `Activity`, `lastContactedAt`; after the last step stage `nurture` |
| Reply logged | reply fields set, tasks cancelled, stage per reply table (Tool 4 section 6) |
| Cal.com booking | stage `demo_booked`, demo task, Telegram alert |
| Do not contact | `OptOut` rows, `optedOut`, tasks cancelled, lead hidden everywhere |
| Undo within 30 s | message back to `draft`, created tasks removed, stage and dates restored from `Activity.meta` |
| Morning digest time | Telegram summary |

## 12. Folder structure

```text
shared/src/{schemas.js,constants.js,helpers.js,guardrails.js,models/}
server/src/{app.js,index.js,models/ (re-export),routes/,services/{queueService.js,statsService.js,followupService.js},validators/,jobs/}
web/src/{pages/,components/,api/,lib/}
```

## 13. Testing

- Unit: stage rank rules, follow-up generation (first message only), opt-out propagation, cap counting across time zones, ramp calculation, stats formulas, `usableEmail`, `isWhatsAppCapable`.
- API: every route with valid and invalid input, auth required, no 500 on bad input, 409 on a second `sent`.
- UI: Today, Leads filters, Lead detail with loading, empty and error states.
- Seed: 200 sample leads.

## 14. Build plan (about 3 days)

- Day 1: shared schemas and models, auth, leads, messages, tasks, opt-outs, settings, tests.
- Day 2: Today, Leads, Lead detail, Templates, Settings screens; queue service and counters.
- Day 3: Pipeline, Stats, import and export, backup, Telegram and Cal.com, seed data, polish.

## 15. Acceptance criteria

- Today is correct after importing 200 sample leads and marking 10 as sent (follow-up tasks exist only for the first message of each).
- A reply cancels follow-ups; do-not-contact blocks the lead everywhere.
- Stats match hand-calculated numbers on the sample data.
- Every screen works at 375 px, light and dark, with loading, empty and error states.
- All tests pass and a restore from a backup reproduces the data.
