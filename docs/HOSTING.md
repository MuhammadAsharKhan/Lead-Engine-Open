# Hosting

The tool is one Node process, one MongoDB database and a static dashboard build. It is sized for
one operator: a small VM or a Railway service is enough.

## 1. Locally (the default)

```bash
npm install
npm run seed
npm run dev
```

- API: `http://localhost:4000` (`/api/health`).
- Dashboard: `http://localhost:5173`, which proxies `/api` to the API (set `PORT` to change it).
- MongoDB: local Docker or Atlas; put the URI in `MONGODB_URI`.
- The dashboard is a PWA: open it on your phone over the same network (or the tunnel below) and use
  the browser's "Add to Home Screen" for the cockpit on the go. It needs a secure context, so use
  the HTTPS tunnel for the phone, not a bare LAN IP.

## 2. A small VM (recommended: 1 vCPU, 1 GB RAM, Ubuntu 24.04)

1. Install Node 24 and MongoDB 7, or use a free MongoDB Atlas cluster (M0). Atlas is simpler and
   gives you backups; set `MONGODB_URI` to its connection string.
2. Put the repo in `/srv/lead-engine`, run `npm ci`, build the dashboard with `npm run build`, and
   write `/srv/lead-engine/.env` (mode `600`, owned by the service user).
3. Run the API with systemd, `/etc/systemd/system/lead-engine.service`:

   ```ini
   [Unit]
   Description=Lead Engine API
   After=network.target

   [Service]
   WorkingDirectory=/srv/lead-engine
   EnvironmentFile=/srv/lead-engine/.env
   ExecStart=/usr/bin/node server/src/index.js
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   ```

   `server/index.js` loads `.env` itself; `EnvironmentFile` is a second, harmless source. The
   service shuts down cleanly on `systemctl restart` (bounded at 10 s).
4. Serve the dashboard build and reverse-proxy the API with nginx:

   ```nginx
   server {
     listen 443 ssl;
     server_name leads.example.com;
     # ssl_certificate ... (certbot)

     root /srv/lead-engine/web/dist;
     index index.html;

     location /api/ {
       proxy_pass http://127.0.0.1:4000;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-Proto $scheme;
     }

     location / {
       try_files $uri /index.html;
     }
   }
   ```

   One origin for both means Firebase sign-in and the PWA work without CORS at all. Allow only
   your own addresses (firewall or nginx `allow`/`deny`). The login page is public otherwise, so
   disable self sign-up in Firebase and restrict the Google provider if the tool is private.
5. `DASHBOARD_ORIGIN` must be that HTTPS origin; the server only accepts it for CORS.
6. Backups: a nightly cron job at 06:00 that runs `npm run backup` and keeps its own copy off the
   VM (see below).

### Railway (alternative)

- Create a project with two services from the same repo, or one service that runs the API and one
  static site for `web/dist`.
- API service: build `npm ci`, start `node server/src/index.js`, set the environment variables from
  the table below. Add a volume for `BACKUP_DIR` (Railway disks are ephemeral otherwise).
- Static site: build `npm run build`, publish `web/dist`, and point `/api` at the API service with
  a rewrite. Keep both on one custom domain so sign-in and the API share one origin.
- MongoDB Atlas M0 for the database. Atlas takes its own snapshots, but keep `npm run backup` too:
  the dump restores without any MongoDB tools.

## 3. Free tunnel for the webhook and the phone

Cal.com must reach the webhook from the internet, and the phone needs HTTPS. Cloudflare Tunnel
(free) is the simplest:

```bash
cloudflared tunnel --url http://localhost:4000
```

Then put the public HTTPS origin in `DASHBOARD_ORIGIN` and set that URL + `/api/webhooks/calcom`
as the Cal.com webhook URL, with the same secret as `CALCOM_WEBHOOK_SECRET`. `ngrok http 4000`
works the same way. Tunnel URLs change when restarted; a named Cloudflare tunnel on your own domain
does not. Close the tunnel when you are not using it.

The Telegram digest is **outbound only** - it does not need a tunnel. A tunnel is only for Cal.com
callbacks, the phone dashboard, and any other inbound request.

## 4. Environment variables

| Variable | Meaning |
| --- | --- |
| `MONGODB_URI` | Database connection string. Default local `lead_engine`. |
| `NODE_ENV` | `production` on a host: quietens test paths and enables production logging. |
| `PORT` | API port, default 4000. On a VM keep it on loopback behind nginx. |
| `DASHBOARD_ORIGIN` | The exact web origin allowed by CORS, e.g. `https://leads.example.com`. |
| `FIREBASE_PROJECT_ID` | Firebase project whose ID tokens the API verifies. |
| `FIREBASE_SERVICE_ACCOUNT` | Optional Admin service account JSON, inline. Prefer ADC on a host. |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Optional path to the Admin service account JSON file. |
| `AUTH_ALLOWED_DOMAINS` | Comma-separated email domains that may create a workspace on first sign-in. Empty allows any account. |
| `VITE_FIREBASE_*` | Public web app config, built into the dashboard. Not secrets; keep them in `web/.env`. |
| `BACKUP_DIR` | Dump folder, default `./backups`. Must be writable and private. |
| `SCRAPER_USER_AGENT` | Bot identity with a contact address, e.g. `LeadEngineBot/1.0 (+mailto:you@…)`. |
| `SCRAPER_REQUEST_DELAY_MS` | Delay per host, default 2000 ms. Do not lower it. |
| `APIFY_TOKEN`, `APIFY_ACTOR_ID` | Apify source for volume scraping. Empty means off. |
| `EMAIL_VERIFY_PROVIDER`, `EMAIL_VERIFY_API_KEY` | Optional email verification; `none` means heuristics only. |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | OpenAI-compatible endpoint for openers. Empty = template-only mode. |
| `AI_DAILY_CALL_CAP` | Hard cap on AI calls per day, default 200. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Daily digest and alerts. Empty means off; failures never break a request. |
| `CALCOM_WEBHOOK_SECRET` | HMAC secret for `POST /api/webhooks/calcom`. Empty answers 503. |

Secrets belong in `.env` on the host (mode `600`) or in the host's secret store - never in git, a
screenshot, a chat message or the dashboard build.

## 5. Backup cadence and monitoring

- **Backup:** daily after the day's work, e.g. cron at 06:00:
  `0 6 * * * cd /srv/lead-engine && /usr/bin/npm run backup >> /var/log/lead-engine-backup.log 2>&1`
  Keep 14 local dumps (the script prunes) and copy the newest off the machine weekly.
- **Verify:** weekly `npm run restore:check`; it must print `Counts match.`
- **Monitor:** `GET /api/health` returns 200 with `database: "up"` or 503 with `"down"`; point your
  uptime monitor (or a phone shortcut) at it. The server logs actions with ids and counts, never
  message bodies. Watch for `job blocked`, `MongoDB disconnected`, and failed starts.
- **Upgrade:** `git pull`, `npm ci`, `npm test`, `npm run build`, `systemctl restart lead-engine`,
  then open Today and check `/api/health`.
