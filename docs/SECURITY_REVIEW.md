# Security review (prompt 7)

Date: 2026-12-07, after the Firebase Authentication migration, the first-login onboarding flow and
the multi-tenant isolation review. Scope: the whole repository.
Method: read every route, middleware and outbound client; add the checks below as automated
tests; run `npm audit`, the secret scan and the acceptance run. Nothing here is a claim that was
not run.

## 1. Authentication

- Firebase Authentication is the only identity source. The web app signs in with Google or
  email/password in the Firebase client SDK; every API request carries the current ID token as
  `Authorization: Bearer <token>`.
- `verifyFirebaseToken`, mounted once on the whole `/api` router, verifies the token with the
  Firebase Admin SDK. A missing, malformed or expired token answers 401; a verified account with
  no email answers 403.
- Authorization is per tenant. The middleware looks the Firebase uid up in `User`; the workspace
  comes from that record, never from the request. A first-time uid gets a `Workspace` and an owner
  `User` automatically, and the unique `firebaseUid` index settles a race between two first
  requests. A first sign-in that fails partway deletes the workspace it started, so no half-built
  tenant is left behind.
- `GET /api/auth/me` returns the caller's workspace (`id` and `name`) and is marked `no-store`.
  `PATCH /api/workspace` renames only the workspace of the token: the id comes from
  `req.workspaceId`, never the body, and `workspacePatchSchema` trims the name to 1-120
  characters, so a blank name answers 400.
- There are no cookies, no server session and no CSRF token. The API is stateless; sign-out is the
  Firebase SDK dropping its own token, and the API rejects the next request that has no valid one.
- Evidence: `server/test/auth.test.js` (401 without a token, 401 with a forged token, `/auth/me`,
  automatic provisioning, one tenant per uid), `server/test/workspace.test.js` (a rename touches
  only the caller's workspace and shows up in `/auth/me`) and `server/test/security.test.js`
  (every protected route answers 401 to a forged Bearer token; the list is explicit, the router
  mount still covers a new route).

Accepted: Firebase owns password policy, rate limiting, MFA and revocation. Accounts are created
on first sign-in, so the Firebase console and its providers are the access control surface. See
residual risk 1 for the allowlist that stops arbitrary accounts from provisioning workspaces.

## 2. Authorization and public endpoints

- `/api/health` and `/api/webhooks/calcom` are the only unauthenticated routes. `/api/auth/me`,
  `/api/workspace` and every other `/api` route sit behind `verifyFirebaseToken` at the router
  mount.
- The Cal.com webhook is the only public write. It verifies `x-cal-signature-256` =
  HMAC-SHA256(raw body, `CALCOM_WEBHOOK_SECRET`) in constant time before parsing, rejects a missing
  or wrong signature with 401, and is rate limited. It only books a demo for a lead matched by the
  attendee email; it cannot change any other field.

## 3. Injection and input handling

- Every query string and body is parsed by a zod schema (`parseQuery` / `parseBody`). Unknown keys
  are stripped, enums are closed, ids are validated as Mongo ids and dates as ISO dates.
- Query operators are refused: `?q[$ne]=`, `?stage[$ne]=`, `?limit[$gt]=`, `?country[$regex]=` and
  a body like `{ name: { $ne: null } }` all answer 400 (tested).
- No route builds a Mongo filter from a raw user object; list filters are assembled from validated
  scalar fields.
- `PATCH /api/workspace` accepts a name only: the tenant comes from the token, unknown body keys
  are stripped, and a blank name answers 400 (tested).
- Invalid ids, unknown ids, malformed JSON, invalid enums, negative caps and unknown routes answer
  4xx, never 5xx (tested as a table in `server/test/security.test.js`).
- Body size: `express.json({ limit: '1mb' })` besides the two exceptions (CSV import, which accepts
  a larger text body through its own route limit); an oversized body answers 413, not a crash.
- CSV/JSON import: at most 5,000 rows per request (`Import at most 5000 rows at a time`), 5 MB text
  cap in the schema, per-row validation with a report of skipped rows instead of a partial write.

## 4. Outbound safety (scraping and sending)

- Nothing is sent automatically. Every message is created as a draft and becomes `sent` only when
  the operator presses the button; the acceptance run asserts that the draft count is unchanged
  after a full pipeline run.
- Sends and drafts pass through the opt-out check. `do_not_contact`, `optedOut`, a bounce-marked
  address and a tenant-level do-not-contact domain are refused at draft time, at queue time and at
  send time; the acceptance run checks the refusal and the scraper's skip of the same business.
- The scraper obeys `robots.txt`, identifies itself with a contact URL in the user agent, waits 2 s
  between requests to the same host by default, allows one request at a time per host and stops on
  a block page. The public version has no Google Maps browser source: leads come from a CSV the
  operator owns or from an official API such as Apify.
- No logged-in sites, no LinkedIn, no captcha solving, no proxy rotation.

## 5. Secrets

- Server secrets come from `.env` (git-ignored) or the process environment. `.env.example` has
  empty values. `FIREBASE_PROJECT_ID` is not a secret; the optional `FIREBASE_SERVICE_ACCOUNT`
  JSON is, and it never reaches the browser.
- The `VITE_FIREBASE_*` values are the public web app config. They identify the project and grant
  no access; authorization is the ID token, which is never written to a log, the database or a
  response.
- `npm run secret-scan` scans 228 tracked files and the whole history for Mongo URIs with
  passwords, AWS keys, private keys, `sk-` keys, Telegram/GitHub/Slack tokens and long values
  assigned to secret-named variables (ignoring values computed at runtime). Result on this tree:
  `Scanned 235 tracked files and 37921 history lines. No credential shapes found.`
- AI and Apify keys are server-side only; the browser calls our own API.

## 6. Logging and personal data

- `pino-http` logs method, path, status and duration. Request bodies are never logged; the
  authorization header is redacted and no token reaches an application log. Application logs record actions (`job blocked`, `seed
  complete`) and counts, not message bodies, phone numbers or email addresses.
- The AI provider receives the business name, category, city and the scraped page excerpt when
  personalisation runs. That is stated in `docs/HOSTING.md`; the data is public business data.
- Error responses use the shared envelope and never include a stack trace in production.

## 7. Backups and restore

- `npm run backup` writes a gzipped JSON dump into `BACKUP_DIR` (default `./backups`, git-ignored).
  It contains all leads and messages, i.e. personal data: keep the folder private and out of any
  sync that is not yours.
- `npm run restore:check -- --file <dump>` restores into a throwaway database and compares counts;
  the Node restore path is the default so it works without MongoDB tools installed.
- The backup route is authenticated; the response is a summary, never the dump.

## 8. Robustness

- `GET /api/health` answers 200 with `database: "up"` and 503 with `database: "down"` when Mongo is
  not connected (tested by mocking the connection state).
- The server handles `SIGINT`/`SIGTERM` with a bounded shutdown (forced exit after 10 s), logs
  unhandled rejections instead of dying silently, and exits on an uncaught exception after closing.
  The Mongo driver reconnects on its own; disconnects are logged without URIs.
- The web app has an error boundary with a reload action, an offline banner, and a global 401
  handler that drops the Firebase session and returns to the login screen (all tested).
- A signed-in user whose workspace still has its placeholder name is sent to `/onboarding`, which
  asks for the company or agency name, saves it with `PATCH /api/workspace` and opens Today. The
  route sends signed-out visitors back to `/login` and skips a workspace that already has a name
  (tested in `web/src/test/onboarding.test.jsx`).

## 9. Dependency audit (real output)

`npm audit fix` (non-breaking only) was run: it removed the vulnerable `proxy-agent` chain by
downgrading `apify-client` within its existing semver range (2.26.0 → 2.20.0). It did not touch the
major-version findings. `npm audit fix --force` was **not** run.

After that, `npm audit --omit=dev` still exits 1 with:

```
6 vulnerabilities (5 moderate, 1 high)

csv-parse  <7.0.2          moderate (prototype replacement via columns path)
react-router 6.0.0-7.17.0  moderate (open redirect via backslash; SSR deserializeErrors)
uuid  <11.1.1              moderate (buffer bounds check in v3/v5/v6 with buf)
  via node-cron 3.0.3
zod  <4.6.6                high    (memory exhaustion on oversized constrained collections)
```

The full `npm audit` (including dev dependencies) adds Vitest's `tinypool` 1.1.1 (critical,
prototype-pollution gadget in worker options) and the Vite/esbuild dev-server advisories. They are
not in the shipped server or build and are only reachable while running the test suite or the Vite
dev server on an untrusted machine; the fix is Vitest 5 / Vite 8, a major toolchain upgrade.

What each production finding means here, and why nothing was force-upgraded:

- `csv-parse` parses our own scrape output and imported CSVs. The advisory needs the `columns`
  callback on hostile headers; we pass a header-trimming callback and limit imports to 5,000 rows.
  The fixed version is a major bump; schedule it deliberately.
- `react-router` advisories are a crafted `<Link>` target and SSR hydration; this is a client-only
  dashboard with no user-controlled links and no SSR. Fix needs react-router 7 (breaking).
- `uuid` is used by `node-cron` for ids, not with a caller-supplied buffer. The fix arrives with
  `node-cron` 4, a breaking change for the digest job.
- `zod` memory exhaustion needs a huge constrained collection; every schema here is small and the
  body is capped at 1 MB (import text at 5 MB). Fix is zod 4, a breaking change across every
  schema.

No `--force` upgrade was run. Recommended follow-up, in order: a planned zod 4 + react-router 7 +
node-cron 4 upgrade with the test suite as the guard, then Vitest 5/Vite 8 as a separate toolchain
change. Until then these are known, unreached-by-design findings, not hidden ones.

## 10. Residual risks (accepted, with the mitigation that exists)

1. Firebase sign-in itself is open to any account the enabled providers accept. Workspace
   creation is allowlisted: `AUTH_ALLOWED_DOMAINS` holds comma-separated email domains, and a
   first-time uid from any other domain gets 403 before anything is written. Existing users are
   never re-checked, so changing the list cannot lock anyone out. Leaving the value empty allows
   any verified account, so set it on a private deployment. Tested in `server/test/auth.test.js`.
2. The tunnel URL is public to anyone who has it. Mitigation: no indexing metadata for the app,
   a Firebase ID token on every API route, rate limits at Firebase and the host; unpublish the
   tunnel when not in use.
3. The host, tunnel provider, Mongo instance and backup folder are trusted. There is no encryption
   at rest beyond what those providers do; backups are plain gzipped JSON.
4. Scraping terms and AI provider terms are the operator's responsibility; the README and RUNBOOK
   repeat this.
5. The private build had a Google Maps browser source. It is removed here for terms-of-service
   compliance; CSV import and Apify cover discovery instead. Review the terms of any source you
   add back.
6. **Telegram alerts are server-wide.** `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are single
   process values, so Cal.com booking alerts and the daily digest for every workspace go to the
   same chat. Anyone in that chat sees business names and counts from all tenants. Mitigation:
   keep the chat operator-only and do not add customer staff to it; run one server per customer
   group, or add per-workspace chat ids, if unrelated tenants ever share the server.
7. **The Cal.com webhook URL carries the workspace id.** `?workspace=<id>` is a lookup key, not an
   authenticator: the request also needs a valid `x-cal-signature-256` HMAC over the raw body with
   the shared `CALCOM_WEBHOOK_SECRET`. Someone with the URL but not the secret cannot write, and a
   signed booking can only touch leads of that one workspace. Mitigation: keep the URL out of
   public pages and rotate the secret if it leaks; per-workspace secrets would contain a leaked
   URL to one tenant.
