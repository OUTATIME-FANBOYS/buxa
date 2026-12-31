# Launch checklist: before the holding page is turned off

The owner's checklist for turning off the holding page (in Production it stays on unless `BUXA_HOLDING_PAGE` is `off`, see `docs/deploy.md`). Work top to bottom. Each step ends with a check you can run. Until every step is done, do not set `BUXA_HOLDING_PAGE=off` in Production.

Related issues: [#423](https://github.com/OUTATIME-FANBOYS/buxa/issues/423) (separate production from staging), [#424](https://github.com/OUTATIME-FANBOYS/buxa/issues/424) (this checklist), [#421](https://github.com/OUTATIME-FANBOYS/buxa/issues/421) (scheduler for the 23:00 check-out), [#425](https://github.com/OUTATIME-FANBOYS/buxa/issues/425) (browser walkthrough of the Phase 4 screens).

## a. A separate production database (issue #423)

- [ ] Create a new Supabase project for real camp data. Do not reuse the staging project.
- [ ] Save the migration login of that project as the secret `MIGRATION_DATABASE_URL` in the GitHub environment `production`, not in Vercel (`docs/deploy.md`, "Moving migrations to CI").
      Check: `vercel env ls` (or the Vercel dashboard) lists `MIGRATION_DATABASE_URL` for no environment.
- [ ] Check that Preview's `DATABASE_URL` points at the staging project, not at the production one.

## b. Production runtime values (all Production scope)

Each value is a production value, not a copy of the staging one. Set it in Vercel's form only.

- [ ] `DATABASE_URL`: the session-pooler URI for the restricted runtime login, pointing at the production database.
      Check: `curl -s https://<address>/ready` answers `{"status":"ready"}`.
- [ ] `BADGE_ENCRYPTION_KEY`: 32 random bytes, base64 encoded, not reused from another environment.
      Check: a badge can be issued and shown on the production build.
- [ ] `DATA_ENCRYPTION_KEY`: 32 random bytes, base64 encoded, different from the badge key, with a copy kept safely.
      Check: a registration with a document can be saved and opened.
- [ ] `CLAMAV_ADDRESS`: a private ClamAV daemon, before families' files are accepted.
      Check: the server log no longer warns that no scanner is configured.
- [ ] Sign-in values `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the production project's values.
      Check: the sign-in page loads on the production build (step e).
- [ ] `GATE_PEPPER`: at least 32 characters.
      Check: the camp's check-in link page does not answer 503.
- [ ] `CRON_SECRET`: 16 characters or more.
      Check: `GET /api/cron/close-visits` with no bearer token answers 401, not 503.

## c. Migrations 0074 and 0075

Migrations 0074 and 0075 are now part of the squashed baseline `libs/db/migrations/0001_baseline.sql` (see `docs/deploy.md`, "Squashed history"). The checks below still hold on a database built from it.

- [ ] **Before the first production build that includes 0074**, count the people who lack a date of birth or a phone. Migration 0074 makes both required, and its change fails while any person lacks one. It writes no values itself.
      Run in the production database:

      ```sql
      SELECT count(*) FROM people WHERE date_of_birth IS NULL OR phone IS NULL;
      ```

      Expect `0`. If the answer is more, enter the real values for those people first, then count again.

- [ ] Check that migration 0075 applied: `SELECT proname FROM pg_proc WHERE proname = 'buxa_camps_with_open_camper_visits';` returns one row.

## d. Each camp's time zone

- [ ] Set each camp's time zone in the camp settings. A new camp is `UTC` until it is changed; Camp Birchwood is `UTC` by default.
      Check: the settings show the camp's own zone, and the next 23:00 check-out closes campers at 23:00 in that zone.

## e. Sign-in and the first camp on the production build (run after step f)

- [ ] Check `https://<address>/ready`: `{"status":"ready"}`.
- [ ] Sign in with a real owner or admin account, and open the first camp's home page and its check-in page.

The holding page hides sign-in while it is on, so run this step only after step f has taken effect. Work through steps a to d and f first, then this one. If it fails, set `BUXA_HOLDING_PAGE` back to `on` and redeploy Production.

## f. Remove the holding page from Production

- [ ] Set `BUXA_HOLDING_PAGE` to `off` in Production, then redeploy Production (a variable change takes effect on the next deploy).
      Check: `curl -sI https://<address>/sign-in` has no `location` header that contains `notice=building`, and the home address shows the sign-in page, not the holding page.
