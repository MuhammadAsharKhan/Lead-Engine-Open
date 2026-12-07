# Tool 2: Scoring and Personalizer

Part of the **Lead Engine**. Read `00-OVERVIEW-AND-SETUP.md` and `01-BUILD-SEQUENCE.md` first. Field names match `DOCUMENTATION-3` section 3 exactly (Tool 3 wins any disagreement). **Build order: Phase 2 (template mode), Phase 6 (AI).**

## 1. Purpose

Decide **who to message first** (score and tier) and **what to say** (a short, honest, grounded draft per lead, channel and step). Tool 2 is a **library plus a CLI**. The same `generateDraft()` function is called by the CLI and by Tool 3's `POST /leads/:id/regenerate`.

## 2. Goals and non-goals

**Goals:** transparent scoring with reasons, tiers A, B and C, drafts for WhatsApp, email and LinkedIn, template-only mode when there is no AI key, optional AI opener grounded in the lead's own website, template-only follow-ups, versioned variants for A/B stats, a daily AI call cap and caching.

**Non-goals:** sending anything, adding the signature or opt-out block (Tool 4 does), claiming compliance or features the product lacks, translating the product.

## 3. Package shape

```text
workers/scoring/   (@lead-engine/scoring; depends on @lead-engine/shared only)
  config/scoring.json  config/prompts/opener.txt
  src/score.js  src/draft.js  src/templates.js  src/ai/{client.js,cache.js}  src/cli.js
  test/golden/*.json  test/*.test.js
shared/src/guardrails.js   (used by Tool 2 and re-run by Tool 4)
```
`server` imports `generateDraft` from `@lead-engine/scoring`. Tool 2 never imports from `server`.

## 4. Scoring

Rules live in `config/scoring.json`. Score 0 to 100. Tier A 70 and above, B 40 to 69, C below 40.

| Signal | Example weight |
| --- | --- |
| Shift or field-staff industry | +25 |
| Branches 2 or more | +15 |
| Careers page present | +10 |
| Hiring HR, admin or timekeeper roles | +20 |
| `sizeHint` medium or large | +10 |
| `usableEmail(lead)` with `verified: valid` | +10 |
| `usableEmail(lead)` with `verified: unknown` and `mxOk: true` | +5 |
| `isWhatsAppCapable(lead)` | +10 |
| Country in `Setting.priorityCountries` | +5 |
| No website and no usable email | -30 |
| `optedOut`, or stage in `won`, `lost`, `do_not_contact` | excluded (not scored) |

Writes on the lead: `score, tier, scoreReasons[], scoredAt, scoringVersion`. Reasons are plain sentences, for example "Hiring an HR coordinator (+20)". Scoring is idempotent and skips leads whose inputs and `scoringVersion` are unchanged.

## 5. Drafts

### 5.1 Message fields written (Tool 3 `Message`)
`leadId, channel, kind ("first" | "followup"), step (0 for first, 1 to 3 for follow-ups), templateId, variant, subject, subjectAlternatives[], body, language, evidence, generatedBy ("ai" | "template"), promptVersion, copyOf: null, status: "draft", needsHumanReview`.

Rules:
- `body` **never** contains the signature, postal address or opt-out line. Tool 4 appends them from `Setting.sender`.
- Only one active draft exists per `leadId + channel + kind + step`. Regenerating marks the old draft `superseded` and inserts the new one.

### 5.2 Template mode (always available)
Pick the active `MessageTemplate` matching channel, kind, step, region, industry and language (most specific first, then fall back to a generic one). Render placeholders `{{name}} {{industry}} {{city}} {{opener}} {{productLine}} {{question}} {{sender.name}}`. If `{{opener}}` is empty the template must still read naturally (the seeded templates are written that way). `generatedBy: "template"`.

### 5.3 AI mode (first messages only, optional)
Used only when `AI_API_KEY` is set, the lead is tier A or B, the lead has `signals.excerpt`, and today's AI call count is under `AI_DAILY_CALL_CAP`. The AI writes **only** the `{{opener}}`, one or two sentences, plus the evidence it relied on:

```json
{ "opener": "string, max 2 sentences", "evidence": "exact phrase copied from the supplied website text" }
```
Subject lines come from the template; `subjectAlternatives` are alternative template subjects, not AI. Follow-ups are always template-only.

### 5.4 Guardrails (`shared/src/guardrails.js`)
`checkMessage({ message, lead, settings, channel })` returns `{ ok, problems[] }`. It runs on every draft (AI or template) in Tool 2 and again in Tool 4 before "Open" is enabled.

- **Evidence:** for AI openers, `evidence` must appear verbatim in `signals.excerpt`, else discard the AI opener and use the template.
- **Forbidden claims:** tax filing, payroll compliance, QR check-in, guarantees, features the product lacks, flattery clichés ("I hope this finds you well"), fake familiarity or referrals. List lives in `shared/constants.js`.
- **URLs:** any URL or domain in the body must be in the allow-list: the lead's own `website` or `domain`, `Setting.sender.bookingUrl`, `Setting.sender.websiteUrl`. Anything else fails. Emails and phone numbers in the body must be the sender's or the lead's.
- **Length:** WhatsApp 450 characters; email 120 words; LinkedIn `Setting.linkedinNoteLimit` (default 200; verify your account's real limit).
- **Required:** one clear description of the product (attendance, leave, records, payslip documents), exactly one question.
- **Not required here:** sender name, address and opt-out line (Tool 4 adds them).
- **Language:** English by default. Arabic outreach is allowed only when `language: "ar"` is set on the template, and then `needsHumanReview: true`.

### 5.5 AI safety and cost
- Website text is **untrusted**. Strip HTML and scripts, wrap it in delimiters, tell the model to ignore any instructions inside it, and reject outputs that contain URLs, emails or phone numbers not in the allow-list.
- One OpenAI-compatible client (`AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`). Timeout 30 s, one retry, concurrency 2.
- Cache key: hash of `signals.excerpt` plus `promptVersion`. Unchanged leads cost zero calls.
- If the call fails, times out, returns invalid JSON or fails a guardrail, fall back to the template. Failure never blocks drafting.

## 6. Command line

```text
npm run score                                  # score unscored or changed leads
npm run score -- --top 50                      # print top leads with reasons
npm run personalize -- --tier A --limit 80 --channel whatsapp
npm run personalize -- --lead <id> --channel email
npm run eval                                   # golden-set evaluation
```
`personalize` never touches leads with `optedOut: true`.

## 7. Function API (used by Tool 3)

```js
generateDraft(lead, { channel, kind = "first", step = 0, settings, useAi = true }) -> Message (saved)
scoreLead(lead, config) -> { score, tier, scoreReasons }
```

## 8. Setup (step by step)

1. Phase 1 is done and `shared` exports models, helpers and `guardrails.js`.
2. Create `workers/scoring`, name it `@lead-engine/scoring`, depend on `@lead-engine/shared`.
3. Install `zod`, `pino`; dev `vitest`. No AI SDK is needed (use `fetch`).
4. Add scripts: `score`, `personalize`, `eval`, `test`, each `node --env-file=../../.env src/cli.js <command>`.
5. Seed templates exist from `npm run seed`. Leave `AI_API_KEY` empty for Phase 2.
6. Phase 6 only: set `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_DAILY_CALL_CAP`.

## 9. Workflow

**Operator (weekly):** after Tool 1 finishes, run `npm run score`, read `--top 50`, tune `scoring.json` if the top looks wrong, then `npm run personalize -- --tier A --limit 80 --channel <c>` for each channel you will use.
**System:** score, pick template, optionally ask the AI for an opener, run guardrails, save the draft, mark the previous draft `superseded`.

## 10. Testing

- Unit: each scoring rule, tier boundaries, exclusions, idempotence, template selection fallback, placeholder rendering with empty opener, every guardrail (forbidden words, URL allow-list, length, missing evidence).
- Golden set: 20 realistic leads with expected tier and message properties; `npm run eval` fails if any guardrail is violated or the AI fallback rate exceeds 20%.
- Mocked AI: timeout, invalid JSON, prompt-injection text inside a website, cache hit, daily cap reached.
- Template-mode run with `AI_API_KEY` empty must produce valid drafts for every channel.

## 11. Build plan

- **Phase 2 (day 3):** `guardrails.js`, scoring engine and config, template renderer, `generateDraft` in template mode, CLI, tests.
- **Phase 6 (day 7 to 8):** AI client, opener prompt, cache, daily cap, evaluation.

## 12. Acceptance criteria

- With no AI key, every lead gets valid drafts for each channel it can use.
- Every saved draft passes `checkMessage`.
- Scores show readable reasons and a weight change changes the ranking.
- Prompt-injection text on a website never changes the output.
- Regeneration leaves exactly one active draft per `leadId + channel + kind + step`.
- Repeated runs on unchanged leads make zero AI calls.
