# Tool 4: Outreach Cockpit

Part of the **Lead Engine**. Read `00-OVERVIEW-AND-SETUP.md` and `01-BUILD-SEQUENCE.md` first. Field names match `DOCUMENTATION-3` section 3 (Tool 3 wins). The cockpit is one page in `web/` plus a queue service in `server/`. **Build order: Phase 3 (after Tools 3 and 2).** **The cockpit never sends anything by itself.** A human presses Send in WhatsApp, the mail client or LinkedIn.

## 1. Purpose

Make one-to-one outreach fast and safe: show one lead at a time with the message ready, open the right app in one click, and record what happened. With WhatsApp, 30 leads take about 20 minutes. Email and LinkedIn take longer because they are manual.

## 2. Goals and non-goals

**Goals:** keyboard-first queue, WhatsApp click-to-chat, email compose, LinkedIn profile link, copy buttons, daily caps with ramp plan, follow-up mode, reply and bounce logging, undo, phone-friendly PWA.
**Non-goals:** automated sending, driving WhatsApp or LinkedIn with a bot, bulk broadcast, scraping, storing service passwords.

## 3. Queue rules (single source: `server/src/services/queueService.js`)

The cockpit queue and the Today counts both call `queueService`, so they always agree.

**Common exclusions:** `optedOut`, stage `do_not_contact`, `won`, `lost`, a lead with no usable contact for the chosen channel, a lead contacted on any channel in the last `Setting.minDaysBetweenContacts` days (default 3), and leads whose country is outside its working days or send window (shown as "later", sorted last).

**Channel eligibility**
- WhatsApp: `isWhatsAppCapable(lead)`.
- Email: `usableEmail(lead)` and no `bouncedAt` on that address. `verified: unknown` is shown as "unverified".
- LinkedIn: `social.linkedin` is set, or the lead has a company name (the card then shows **Find on LinkedIn**, see section 4). The scraper does not collect LinkedIn profiles.

**New mode:** leads in stage `new` only, a first-message draft exists for the channel (or can be generated), sorted by tier A, B, C, then score, then oldest. A lead that has been contacted on WhatsApp is in stage `contacted`, so it does not appear in the Email tab's New mode; further touches happen through follow-ups.
**Follow-up mode:** leads with an open follow-up `Task` whose `dueAt` is now or earlier, ordered by `dueAt`. Draft = template for `kind: followup, step`. The follow-up may use any eligible channel.

Counts shown in the header are the queue size **capped by the remaining daily cap** for the channel.

Time rules: send windows and working days use the **lead's country** from `Setting.countryConfig` (time zone, working days, optional window), falling back to `defaultTz` and `sendWindow`. Daily caps count `Message.sentAt` per channel in `defaultTz`, using `effectiveCap(channel, settings, today)` (the lower of the cap and the current ramp step).

## 4. Screen layout

- **Header:** mode (New, Follow-ups), channel tabs (WhatsApp, Email, LinkedIn), counter for the active channel, for example `WhatsApp 14 / 40`.
- **Lead card:** name, industry, city and country, the lead's local time and whether it is inside the send window, tier badge, one-line score reasons, website link, notes.
- **Message pane:** the draft, character count, `needsHumanReview` banner, variant label, **Regenerate** (calls `POST /leads/:id/regenerate`), editable text.
  - Editing creates a **copy** (`POST /messages/:id/edit-copy`, `copyOf` points to the original) so A/B stats stay clean.
  - The cockpit shows the **composed** text: draft body plus the signature block (below). The stored `body` never includes the signature.
- **Actions**
  - WhatsApp: **Open WhatsApp** (`https://wa.me/<digits>?text=<encoded>`).
  - Email: **Open in mail app** (`mailto:`), **Open in Gmail** (`https://mail.google.com/mail/?view=cm&fs=1&to=...&su=...&body=...`), **Copy subject**, **Copy body**; subject alternatives are selectable.
  - LinkedIn: **Find on LinkedIn** (opens a LinkedIn people search for the company plus a role such as HR manager or founder; you choose the person, connect by hand and paste the profile URL into the lead, which saves `social.linkedin`), **Open profile**, **Copy message**.
  - **Mark sent, Skip, Snooze 3 days, Replied, Not interested, Wrong person, Do not contact, Mark bounced** (email only).
- **Reply dialog:** reply type (positive, question, not now, not interested, wrong person) plus note.
- **Undo toast:** 30 seconds (`Setting.undoSeconds`).

## 5. Composing what the user actually sends

Built at send time from `Setting.sender` (`name, company, email, postalAddress, optOutLine, bookingUrl, websiteUrl`):

- **Email:** `body` + blank line + `sender.name`, `sender.company`, `sender.postalAddress`, `sender.optOutLine`. If `bookingUrl` is set it may follow the question as one line.
- **WhatsApp:** `body` + `sender.name` on its own line. The opt-out line is added in short form only on follow-ups (for example "Reply STOP to opt out").
- **LinkedIn:** `body` only, limited by `Setting.linkedinNoteLimit` (default 200, verify your account). If it is too long the buttons are disabled and a regenerate hint is shown.
- Encoding: `encodeURIComponent` for every parameter, line breaks as `%0D%0A` in `mailto:`. If a `mailto:` or Gmail link would exceed about 1,800 characters, show **Copy** only with a note.
- Before enabling "Open", re-run `checkMessage()` from `shared/guardrails.js` on the composed text. Failed checks show the plain reason and block opening.

## 6. What each button does (the reply table lives here)

All actions call Tool 3 endpoints; Tool 3 applies the rules.

| Action | API | Result |
| --- | --- | --- |
| Mark sent (first message) | `POST /messages/:id/sent` | message `sent`, `Activity`, stage `contacted`, `firstContactedAt`, `lastContactedAt`, follow-up tasks at +3, +7, +14 days |
| Mark sent (follow-up) | same | its task `done`, `lastContactedAt`; after the last step with no reply the lead moves to `nurture` |
| Second call to mark sent | same | `409` "Already sent", shown as a calm toast (another tab sent it) |
| Skip | `POST /leads/:id/skip` | sets `nextActionAt` (no open task) or leaves the task; lead leaves the queue for today |
| Snooze 3 days | `POST /leads/:id/snooze` | `nextActionAt` +3 days, or the task `dueAt` +3 days |
| Replied: positive | `POST /messages/:id/reply` | stage `replied`, tasks cancelled, new `demo` task due tomorrow |
| Replied: question | same | stage `replied`, tasks cancelled, `custom` task "Answer question" due today |
| Replied: not now | same | stage `nurture`, tasks cancelled, `custom` task "Revisit" in 30 days |
| Replied: not interested | same | stage `lost`, `lostReason: "not interested"`, tasks cancelled |
| Replied: wrong person | same | stage stays `contacted`, tasks cancelled, `custom` task "Find right contact" in 2 days |
| Do not contact | `POST /leads/:id/stage` (`do_not_contact`) | `OptOut` rows (emails, phones, domain), `optedOut`, tasks cancelled, lead hidden everywhere |
| Mark bounced | `POST /emails/bounced` | that address `verified: invalid`, `bouncedAt`, `Activity`; lead tagged `bounced` if no other usable email |
| Undo | `POST /activities/:id/undo` | within `undoSeconds`: message back to `draft`, created tasks removed, stage and dates restored from `Activity.meta` |
| Cap override | confirmation dialog | creates `Activity` type `cap_override` |

From stage `nurture`, a logged reply moves the lead to `replied`.

## 7. Daily caps, ramp and safety

- Starting caps: WhatsApp 40, email 40, LinkedIn 20, with a `rampPlan` for new numbers and domains (for example 10 a day in week 1, 20 in week 2, then the cap).
- A cap of **0** disables that channel's tab. Use it for WhatsApp until you have a dedicated number; phone-only leads stay in the database and appear in the queue once the cap is raised.
- At 80% the counter turns amber. At 100% the open and mark-sent buttons are disabled with a plain message; an explicit override is logged.
- Never auto-advance without an explicit Mark sent or Skip. Only one outbound action at a time.
- Do not open links for emails with `mxOk: false` or `verified: invalid`.
- Always keep the ramp plan on for email on a new domain.

## 8. Keyboard shortcuts

`O` open channel app, `C` copy, `S` mark sent and next, `K` skip, `Z` snooze, `R` replied, `N` not interested, `W` wrong person, `D` do not contact, `B` bounced, `U` undo, `1 2 3` switch channel, `G` regenerate, `?` help. Disabled while typing in the message box.

## 9. PWA and phone use

Manifest, icons, and a service worker that caches only the app shell, never lead data. Service workers need HTTPS (localhost is exempt). On a phone the WhatsApp button opens the app directly. Layout works at 375 px with large touch targets, in light and dark.

## 10. Security and privacy

Same Firebase sign-in and per-tenant authorization as Tool 3. Message text and phone numbers appear only in links the user opens by clicking. Logs record actions and ids, never message bodies or tokens. No analytics.

## 11. Folder structure

```text
web/src/pages/Cockpit.jsx
web/src/components/cockpit/{LeadCard,MessagePane,ChannelTabs,DailyCounter,ReplyDialog,UndoToast}.jsx
web/src/lib/{links.js,compose.js,shortcuts.js}
server/src/routes/cockpit.routes.js   server/src/services/queueService.js
```

## 12. Setup checklist (do before the first real send)

1. Settings screen: sender block (real name, company, email, postal address, opt-out line, booking and website URLs), caps, ramp plans, countries and working days, send window, follow-up days, LinkedIn limit.
2. Email: a mailbox on a **separate** domain with SPF, DKIM and DMARC, warmed up for 2 to 3 weeks; start at 10 a day. With no domain yet, use a new dedicated Gmail account (not your personal one) at 5 to 10 personalized emails a day.
3. WhatsApp: the WhatsApp Business app on a dedicated number, profile filled in. Skip this until you have a number and keep the WhatsApp cap at 0.
4. LinkedIn: your normal account; no automation.
5. Create test leads with your own phone and email and run the Phase 3 gate.
6. Phone use: host over HTTPS, or use a tunnel.

## 13. Workflow

**Operator, daily:** open Today, press Start cockpit, do New mode on WhatsApp up to the cap, then email, then LinkedIn, then Follow-ups; log replies and bounces as they come.
**System:** queue computed by `queueService`; each action writes Message, Activity and Task changes through Tool 3.

## 14. Testing

- Unit: `wa.me` digits and encoding (emoji, line breaks), `mailto:` and Gmail links, signature composition, link length fallback, queue exclusions and ordering, channel eligibility, send windows across countries, cap and ramp, undo window.
- Component: shortcuts, disabled buttons at cap, amber warning, reply dialog, 409 toast, guardrail block.
- API: queue never returns opted-out or bounced leads, simultaneous `sent` calls produce one `sent` and one `409`, reply table results, undo restores state.
- Manual on a phone: the WhatsApp link opens the app with the text filled in.

## 15. Build plan (about 2 days)

- Day 1: `queueService`, endpoints, lead card, message pane, link and compose helpers, mark sent, skip, snooze, counters.
- Day 2: follow-up mode, reply and bounce logging, undo, shortcuts, caps and ramp, PWA, tests, the integration gate.

## 16. Acceptance criteria

- With 40 seeded leads, 30 WhatsApp sends take about 20 minutes using the keyboard and the opened app.
- Opted-out, bounced, wrong-channel and recently contacted leads never appear.
- Nothing is sent without the user's own action in the external app.
- The 41st WhatsApp message is blocked until an explicit, logged override.
- The follow-up tasks exist only after the first message, and a reply cancels them.
- The Today counts equal the cockpit queue counts.
- Works at 375 px in light and dark.
