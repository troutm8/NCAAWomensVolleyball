# Cardinal Volleyball 2026

A personal dashboard for the 2026 NCAA Division I women's volleyball season, centered on
Stanford: live scores, schedule and results, AVCA poll and RPI, conference standings,
box scores, national stat leaders, and the December tournament.

Plan and design notes: [docs/PLAN.md](docs/PLAN.md).

## How it works

- **Data sources** (unofficial, personal use): ncaa.com via the
  [henrygd/ncaa-api](https://github.com/henrygd/ncaa-api) JSON mirror for scores, box
  scores, RPI, polls and stat leaders; ESPN's site API for set-by-set live scores and logos.
- **Database**: Postgres. Locally an embedded [PGlite](https://pglite.dev) file in
  `.data/pglite` is used when `DATABASE_URL` is unset; in production point `DATABASE_URL`
  at a free Neon database.
- **Ingestion**: `pnpm ingest <job>` (see `src/ingest/cli.ts`), run by the GitHub Actions
  workflow `.github/workflows/ingest.yml`. An external cron service triggers the score
  refresh every 10 minutes on match days (see [Scheduled ingest](#scheduled-ingest));
  GitHub's own schedule is only a backstop.
- **Web app**: Next.js 15 App Router, server-rendered from the database. The home page and
  scores page overlay live set scores from `/api/live` while matches are in progress.
- **Tournament**: from selection day `/bracket` shows the real 64-team bracket from ncaa.com,
  with results read from the same `matches` rows as the scores pages and winners advanced
  as they finish. The pre-selection projection stays at `/bracket?view=projection`.
- **Bracketology**: `/bracket?view=projection` projects the 64-team field, seeds 1–16 and the conference
  automatic bids (32 in 2026) from RPI, the AVCA poll and stored results. The weights live in
  `src/lib/bracketology.ts` and are published on the page; hand-fix a conference's automatic
  qualifier in `src/lib/auto-bid-overrides.ts` when the derived answer is wrong.

## Local development

```bash
pnpm install                  # pnpm 10; the repo's .npmrc pins the public npm registry
cp .env.example .env          # optional; defaults work with PGlite
pnpm db:migrate               # reads .env; "(postgres)" means Neon, "(pglite)" means local
pnpm ingest backfill          # whole season: ~15 minutes, most of it box scores
pnpm dev                      # http://localhost:3000
```

Day to day:

```bash
pnpm ingest today             # yesterday + today scores, then live set scores from ESPN
pnpm ingest boxscores         # box scores for any finished match that lacks one
pnpm ingest rankings          # AVCA poll, RPI, committee top 16
pnpm ingest stats             # national individual and team leaders
pnpm ingest bracket           # NCAA tournament bracket (also refreshed by today/nightly from selection day)
pnpm ingest nightly           # all of the above for the last 3 days
```

Checks: `pnpm typecheck`, `pnpm test`, `pnpm build`, then `pnpm test:e2e` (Playwright smoke tests against a running server).

`pnpm db:migrate` and `pnpm ingest` load `.env` themselves via Node's
`--env-file-if-exists`, so they target whatever `DATABASE_URL` names. An exported
`DATABASE_URL` takes precedence over the file, which is how GitHub Actions passes its secret.
Without either, they fall back to PGlite — check the `(postgres)` / `(pglite)` suffix that
`db:migrate` prints if you are unsure which database you just wrote to.

**One process at a time with PGlite.** The embedded database cannot be opened by two
processes at once: stop `pnpm dev` before running an ingest job, and vice versa. With a
real `DATABASE_URL` (Neon) this restriction goes away.

## Team identity

ncaa.com and ESPN name teams differently. `data/team-crosswalk.csv` maps ncaa.com slugs
to ESPN ids and is committed; `data/team-crosswalk-overrides.csv` holds hand fixes.
Rebuild with `pnpm ingest teams --rebuild` and audit with `pnpm tsx scripts/audit-crosswalk.ts`.

## Deploying (cheap)

1. Create a free Postgres database on [Neon](https://neon.tech) and copy its connection string.
2. Add it as the `DATABASE_URL` secret in the GitHub repository (Settings → Secrets → Actions),
   then run the **Ingest data** workflow manually with job `backfill` once.
3. Import the repo in [Vercel](https://vercel.com) (hobby plan), set `DATABASE_URL` as an
   environment variable, and deploy. Optionally set `NEXT_PUBLIC_DISPLAY_TZ`
   (default `America/Los_Angeles`) and `FEATURED_TEAM` (default `stanford`).
4. Optional but recommended: self-host the ncaa-api mirror (it ships a Dockerfile) and set
   `NCAA_API_BASE` as a repository variable so ingestion does not depend on the public demo host.

## Scheduled ingest

GitHub's built-in schedule is unreliable: in November 2026 it ran about 4 of the 46 scheduled
ingests a day. The workflow's schedules stay as a backstop, and an outside timer starts the
workflow through GitHub's API instead, which GitHub runs within seconds.

1. **A GitHub token that can only start workflows.** GitHub → Settings → Developer settings →
   Fine-grained tokens → Generate new token. Repository access: *only this repository*.
   Permissions: *Actions: Read and write*, nothing else. Give it an expiry after the season.
2. **A job on [cron-job.org](https://cron-job.org)** (free):
   - URL: `https://api.github.com/repos/troutm8/NCAAWomensVolleyball/actions/workflows/ingest.yml/dispatches`
   - Method `POST`, body `{"ref":"main","inputs":{"job":"today"}}`
   - Headers: `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`,
     `X-GitHub-Api-Version: 2022-11-28`
   - Schedule: every 10 minutes, 12:00–23:59 Pacific, on match days.
   - Success is HTTP `204` with an empty body.
3. Optionally a second job with `"job":"nightly"` once a day around 03:30 Central, so box
   scores and rankings do not wait on GitHub's schedule either.

To try the token by hand:

```bash
curl -i -X POST \
  -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  https://api.github.com/repos/troutm8/NCAAWomensVolleyball/actions/workflows/ingest.yml/dispatches \
  -d '{"ref":"main","inputs":{"job":"today"}}'
```

Each job type has its own queue: one run and at most one waiting. When a third request
arrives, GitHub cancels the waiting one, so a few **cancelled** `today` runs in the Actions
list are expected and harmless. The `job` input is a fixed list; anything else is rejected.

