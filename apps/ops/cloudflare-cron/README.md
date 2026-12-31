# Buxa scheduler Worker

A Cloudflare Worker that calls three routes of the Buxa web app hourly, on the hour, with `Authorization: Bearer <CRON_SECRET>`:

- `GET <CAMP_URL>/api/cron/close-visits`: the 23:00 check-out.
- `GET <CAMP_URL>/api/cron/release-expired-holds`: releases expired seat holds and promotes waitlists.
- `GET <CAMP_URL>/api/cron/purge-deleted-board-rows`: removes staff board items deleted more than 30 days ago.

`CAMP_URL` must be `https://` (plain `http://` is accepted for `localhost` only). The Worker does not follow redirects, so use the address that answers directly.

Vercel Hobby allows only daily cron jobs, so the schedule lives here instead. The Cloudflare free plan allows Cron Triggers at any frequency.

The routes are idempotent, so a run that finds nothing to do is harmless. The daily Vercel cron in `apps/web/vercel.json` can stay as a fallback.

The Worker is its own npm project. It does not use the web app's `package.json`.

## One-time setup (owner)

Run these from this folder (`apps/ops/cloudflare-cron`).

1. Install the dependencies:

   ```bash
   npm install
   ```

2. Log in to Cloudflare:

   ```bash
   npx wrangler login
   ```

3. Store the secret. Use the same value as the **Production** `CRON_SECRET` in Vercel (Project → Settings → Environment Variables), and a different value from the one Preview uses. Paste it at the prompt; do not put it in a file or a chat:

   ```bash
   npx wrangler secret put CRON_SECRET
   ```

4. Set the camp address. Open `wrangler.toml` and replace the placeholder in `CAMP_URL` with the live address, for example `https://buxa.app`. Use the origin only, with no trailing path.

5. Deploy:

   ```bash
   npx wrangler deploy
   ```

   The cron `0 * * * *` is active from the next full hour.

## Checking a run

Stream the logs of the deployed Worker:

```bash
npx wrangler tail
```

A good run logs `<route> ok: status=200` with the route's counts. A bad run logs `<route> failed: status=<code>` and the Worker run is marked failed in the Cloudflare dashboard. A 401 means the secret does not match Production `CRON_SECRET`. A 503 means `CRON_SECRET` is not set in Vercel Production.

## Changing things later

- Local checks: `npm run typecheck`.
- Redeploy after a change: `npx wrangler deploy`.
- Rotate the secret: change `CRON_SECRET` in Vercel Production, then run `npx wrangler secret put CRON_SECRET` again with the new value.
