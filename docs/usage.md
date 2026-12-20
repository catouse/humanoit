# Humanoit usage

Open [the private dashboard](https://humanoit.dev/usage/) after reporting is enabled. Enter the 64-character password from the Railway web service variable `HUMANOIT_USAGE_PASSWORD`. The browser stays signed in for 30 days from sign-in. **Sign out** revokes this session. Rotating the password invalidates existing sessions. Refresh to update the totals. The dashboard shows the latest 30 UTC days. [Download the full history](https://humanoit.dev/usage/daily.csv) or read the same aggregates at [report.json](https://humanoit.dev/usage/report.json) in the same signed-in browser.

## Reading the numbers

| Metric | What counts once per browser per UTC day |
| --- | --- |
| Visitor | The visible web app started, including direct editor links and people who stopped during setup. |
| Editor ready | The editor finished opening successfully. |
| Active | The browser reported a trusted pointer press, key press or wheel event after the editor was ready. An open, idle tab alone does not qualify. |
| New visitor | The first recorded visit for this browser. |
| New active | The first recorded interaction, even if the browser first visited on an earlier day. |
| Returning | The rest of the corresponding daily total. Repeat visits on the first day still count as new only once. |

Seven and 30 days include today so far. Each window counts distinct browsers, so adding daily totals will usually overcount. The first day can be partial. All time starts when reporting is enabled. There is no historical backfill. An interaction in a tab left open overnight also counts as ready and visited for the new day.

There are no sign-ins for editor users. A shared browser can undercount people. New devices, profiles, private sessions and clearing site data can overcount. Privacy controls, blocked requests and network failures can reduce counts. These are usage estimates, not audited accounts, completed projects or confirmed downloads.

## Data and controls

The official website uses one random ID in local storage (`humanoit.usage`). To stop future reporting and remove that ID, switch off **About Humanoit → Include this browser in usage counts**. Re-enabling starts with a fresh identity on the next load. The client skips other origins, automation marked by WebDriver, Do Not Track, Global Privacy Control and unavailable storage.

For usage counts the browser sends only the ID and milestone to the same site without credentials or a referrer. The database retains a SHA-256 hash of the ID and the latest UTC day for each milestone, plus aggregate daily totals. It keeps these across releases to recognize returning browsers. There is no click history, recording, project data, URL, typed content or IP address in that database. The HTTP handler uses addresses in memory for up to one minute to limit submissions. This feature operates independently of the optional Stripe payment webhook and sends nothing to PostHog.

The dashboard uses a separate 30-day session cookie scoped to `/usage/` with `Secure`, `HttpOnly` and `SameSite=Lax`. The server stores a keyed digest of a random session token and its absolute expiry in SQLite. Reloading or restarting the server does not extend the session. The editor needs no dashboard credentials.

## Donation form diagnostics

Count `POST /donate` requests in the web service's HTTP logs to measure submissions. A 303 sends the browser to Stripe. Check Stripe for payment status. A 400 produces a `donation_form_rejected` event in the server logs with a fixed reason such as `below_minimum`, `currency_symbol` or `invalid_request`. These diagnostics omit form contents and identifiers. The `ambiguous_separator` reason means a single separator is followed by three digits. The form offers the grouped amount and, when exact to the cent, the decimal amount. The donor chooses before continuing. It accepts decimal points or commas, an optional dollar sign or USD label on either side, and explicit grouped amounts such as `1,234.56` and `1.234,56`.

One person can submit repeatedly. A click blocked by the browser's required-field check produces no request. The editor's fixed tiers use a separate route, `POST /coffee/checkout`.

## Enable on the authorized website release

1. Use the [prepared release](companion.md#hosting-the-prepared-editor) for Humanoit production, service `web`. Keep a single replica. Attach a dedicated [Railway volume](https://docs.railway.com/volumes/reference) at `/data` and enable daily backups. A volume can briefly interrupt service on redeploy. Keep the existing Companion bucket separate.
2. Set a fresh random server-only `HUMANOIT_USAGE_PASSWORD` (32 cryptographically random bytes encoded as 64 lowercase hexadecimal characters). Keep it in Railway. Never put it in a URL, a Vite variable or a build. The server uses Railway's automatic `RAILWAY_VOLUME_MOUNT_PATH` and will not write to an ephemeral fallback. The Docker image defaults to user `node`. For a root-owned volume use Railway's `RAILWAY_RUN_UID=0` override with this build. Startup prepares only `/data/usage` and drops privileges to the image's Node UID and GID 1000 before serving requests. Remove that override before reverting to a build without this startup code.
3. Verify deployment success. Expect a 204 for `HEAD /activity`, a sign-in form at `/usage/`, a 401 for unauthenticated `GET /usage/report.json` and a 200 for the signed-in report. Check the totals and CSV without creating synthetic production activity. Confirm persistence on the next deployment. If storage is missing or initialization fails, the usage endpoints return 404 and the editor remains available. Review the web service startup logs.
4. Back up the volume before replacing it. Retain the SQLite database with its WAL files. A CSV contains aggregates only and cannot restore browser deduplication.

## Test without contacting production

Use Node 24 and Chrome. Run `npm run test:public`, `npm run build:web`, `node scripts/qa/usage.mjs` and `npm run packages:audit`. The browser check intercepts the official origin inside a fresh test context, opens the built launcher, simulates editor readiness and exercises a temporary in-memory report. The server tests use synthetic browser IDs and a temporary SQLite database. Use `npm run publish:companion -- --dry-run` to check the hosted bundle without deploying.
