# Buxa website

The public marketing site: a Next.js app with [Payload CMS](https://payloadcms.com/docs) built in. It is separate from the camp app. It has its own `package.json` and lockfile, its own database, and no access to camp data. It runs locally only; it is not deployed.

## Run it

You need Node `^22.23.5`, `^24.22.3` or `>=26.13.1` (Payload's supported versions) and a local Postgres. The repo's Docker database works.

All commands run in `apps/site`.

1. `npm ci`
2. Create a database for the site only: `docker exec kanban-db-1 createdb -U buxa buxa_site` (use your container's name if it differs).
3. `cp .env.example .env.local` and fill in the values. `.env.local` is git-ignored.
4. `npm run seed` fills both pages with placeholder copy. It overwrites any edits to them.
5. `npm run dev`, then open <http://localhost:5174>. From the repo root, `npm run site:dev` does the same.
6. Make the first owner: `OWNER_EMAIL=you@example.com OWNER_PASSWORD='<12 or more characters>' npm run seed:owner`.

## Users

Nobody can register from a browser: the first owner comes from `npm run seed:owner`, and an owner adds everyone else at `/admin`. An owner manages users. An editor edits content, media and their own account. An owner cannot delete their own account or lower their own role, so an owner always remains.

Uploads are public. They are limited to 5 MB, and their metadata (such as the place a photo was taken) is removed.

## Other commands

| Command                      | What it does                                             |
| ---------------------------- | -------------------------------------------------------- |
| `npm run typecheck`          | Route types and TypeScript                               |
| `npm run build`, `npm start` | Production build and server on port 5174                 |
| `npm run generate:types`     | Rewrites `src/payload-types.ts` after a schema change    |
| `npm run generate:importmap` | Rewrites the admin import map after adding admin modules |

In development Payload updates the database tables to match the schema by itself. There are no migrations yet; add them before this site is hosted anywhere.

## Where things are

| Page       | Schema                   | Placeholder copy      | Markup and styles         |
| ---------- | ------------------------ | --------------------- | ------------------------- |
| `/`        | `src/globals/Landing.ts` | `src/seed/landing.ts` | `src/components/landing/` |
| `/pricing` | `src/globals/Pricing.ts` | `src/seed/pricing.ts` | `src/components/pricing/` |

Shared by both pages: `src/app/(site)/layout.tsx`, `src/components/shared/` and `src/styles/`. The colours in `src/styles/tokens.css` are copied from `apps/web/styles/tokens.css`; add no new ones. Light or dark follows the device setting.

Uploaded images are stored in `media/` (git-ignored). Use mock images only: this repository is public.
