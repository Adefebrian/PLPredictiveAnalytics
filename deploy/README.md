# pl.adefebrian.com on Cloudflare Workers

Two parts, updated on their own:

| Part | What it is | Where it comes from | Changes |
|---|---|---|---|
| Pages, figures, base forecast | Files Cloudflare hands out by itself | `deploy/ship.sh`, from the laptop | when you publish |
| Live forecast | One pack in R2, read by a small Hono worker (`prototype/edge/worker.ts`) | `.github/workflows/live.yml` | by itself after matches |

The Rust engine never runs at Cloudflare. It runs on a GitHub machine for the live forecast and on the laptop for a new base.
Free limits: 20,000 files of 25 MiB, 100,000 worker requests a day ([Workers](https://developers.cloudflare.com/workers/platform/limits/)), 10 GB in R2 ([R2](https://developers.cloudflare.com/r2/pricing/)), $12 of GitHub machine time a month for private repositories ([GitHub](https://docs.github.com/en/billing/concepts/product-billing/github-actions)).

## Once

1. Turn R2 on once in the Cloudflare dashboard (R2 Object Storage), then make two stores. The second one is closed: third-party data and the state of live mode, never handed out.

```bash
npx wrangler@4.177.0 r2 bucket create pl-adefebrian-live
```

```bash
npx wrangler@4.177.0 r2 bucket create pl-adefebrian-engine
```

2. Fill them: the engine's data, then the live forecast of now.

```bash
bun scripts/live/cloud.ts data-up
```

```bash
(cd prototype && bun run build && bun tools/live-pack.ts ../data/processed/live/out) && bun scripts/live/cloud.ts push data/processed/live/out
```

3. Publish the site. The address `pl.adefebrian.com` is made by this step.

```bash
bash deploy/ship.sh
```

4. A key for GitHub: Cloudflare dashboard, My Profile, API Tokens, Create Token, Custom token, permission `Account / Workers R2 Storage / Edit`, only this account. Then give it to the repository; each command asks for the value and shows nothing. The account's number stands in the dashboard under Workers & Pages.

```bash
gh secret set CLOUDFLARE_API_TOKEN --repo Adefebrian/PLPredictiveAnalytics
```

```bash
gh secret set CLOUDFLARE_ACCOUNT_ID --repo Adefebrian/PLPredictiveAnalytics
```

The schedule is switched off until then. Switch it on and let it run once:

```bash
gh workflow enable live.yml --repo Adefebrian/PLPredictiveAnalytics
```

```bash
gh workflow run live.yml --repo Adefebrian/PLPredictiveAnalytics -f always=true
```

5. Refusal of AI readers: adefebrian.com in the dashboard, Security, Settings, AI Crawler and Agent access policies, block Training and Agents. Files alone can only ask them to stay away.

## Every time you publish

```bash
bash deploy/ship.sh
```

```bash
bun deploy/check.ts https://pl.adefebrian.com
```

To go back: `npx wrangler@4.177.0 rollback --config deploy/wrangler.jsonc`.

## Live mode

It looks three times a day (18:10, 23:20 and 06:40 UTC) and does nothing when no match has been played in the last two days that it has not learned from. A run took 1,475 seconds of processor time and 3.8 GB of memory on the laptop with two threads; a GitHub machine has two cores and 8 GB. With the movements and the packing that should be about three quarters of an hour there, to be seen on the first run. GitHub sends an e-mail when a run fails; the last forecast then stays on the site. To start one by hand: the repository, Actions, Live forecast, Run workflow.

A new base (v3.3): publish it, run `data-up` again, commit `deploy/engine-data.json` and `deploy/calendar.json`, and make its live base first (`docs/model/live.md`).

The laptop is behind the store after the first automatic run. `bun scripts/live/cloud.ts pull --state-only` brings it level; do that before running live mode here.
