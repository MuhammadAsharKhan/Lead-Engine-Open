# Apify setup (`--source apify`)

The Apify source is optional. It gets volume without maintaining a browser scraper, and it runs
against an actor you choose and pay for.

## 1. Get a token and an actor

1. Create an account at <https://console.apify.com> and copy an API token from Settings >
   Integrations.
2. Pick an actor you are allowed to use and whose terms permit your use of its output. It has to
   return the fields below; if it does not, edit `APIFY_FIELD_MAP`.
3. Put both values in `.env`:

   ```bash
   APIFY_TOKEN=your-token
   APIFY_ACTOR_ID=your-actor-id
   ```

`apify-cli` is not required. If you want it for local actor development, `npm install -g apify-cli`
and `apify auth login` are enough; the Lead Engine only calls the API with the token.

## 2. How the source works

`workers/scraper/src/sources/apify.js` reads `APIFY_TOKEN` and `APIFY_ACTOR_ID` and calls

```js
api.actor(APIFY_ACTOR_ID).call(buildApifyInput(job))
```

with this input, built from the CLI flags:

```json
{
  "searchStringsArray": ["coffee shops in Dubai"],
  "locationQuery": "Dubai, AE",
  "maxCrawledPlacesPerSearch": 3,
  "language": "en"
}
```

Those keys are the input schema of one common actor family. If your actor expects different keys,
change `buildApifyInput`; the field mapping and the rest of the pipeline stay the same. Check the
actor page for its input schema and pricing before a run.

The run must end `SUCCEEDED`; anything else raises `SourceBlockedError` and exits with code 2
instead of retrying blind. Items from the run's default dataset are then mapped through
`APIFY_FIELD_MAP`:

| Lead Engine field | Actor field |
| --- | --- |
| `name` | `title` |
| `industry` | `categoryName` |
| `address` | `address` |
| `city` | `city` |
| `country` | `countryCode` |
| `phone` | `phone` |
| `website` | `website` |
| `emails` | `emails` |
| `sourceUrl` | `url` |

If your actor uses different output fields, edit `APIFY_FIELD_MAP` to match its keys. Nothing else
in the pipeline has to change.

## 3. Running it

Validate the shape of a small run first, then write to the database:

```bash
npm run scrape -- --source apify --industry "coffee shops" --city Dubai --country AE --max 3 --dry-run
npm run scrape -- --source apify --industry "construction companies" --city Dubai --country AE --max 150
npm run jobs          # status and counts of the last 50 jobs
npm run enrich -- --job <jobId>
```

`--dry-run` still pays for the actor run because the scrape really happens; it only means "do not
save to MongoDB".

## 4. Cost

Apify bills per place and per compute unit. Keep `--max` small while you tune a search, check the
console before a large run, and remember that a blocked or failed run exits with code 2 and is
recorded on the job. Do not retry it the same day with another identity, proxy or user agent.

## 5. The CSV route

If you never want a cloud run, skip Apify entirely. Export a CSV from a source whose terms allow
it, and feed it in:

```bash
npm run scrape -- --source csv --file your-data.csv --industry "clinics" --city Dubai --country AE --max 30
npm run scrape -- --source csv --file your-data.csv --dry-run     # prints, writes nothing
```

Header names are matched case-insensitively, with these aliases:

| Field | Accepted columns |
| --- | --- |
| name | `name`, `business`, `company`, `title` |
| phone | `phone`, `telephone`, `mobile`, `phone number` |
| website | `website`, `site`, `url`, `web` |
| address | `address`, `street` |
| city | `city`, `town` |
| country | `country`, `country code` |
| industry | `industry`, `category`, `sector` |
| email | `email`, `e-mail`, `mail` |

A JSON array also works through `--plan plan.json`, which mixes sources per line.
