# Authentication (Supabase)

Supabase owns sign-up, passwords, email verification and sessions. The API never sees a password: it checks the
signed access token a browser sends as `Authorization: Bearer <token>`.

## How a request is trusted

1. Signature is checked against the project's public keys (`<NEXT_PUBLIC_SUPABASE_URL>/auth/v1/.well-known/jwks.json`).
   Only ES256/RS256 are accepted; `none` and shared-secret tokens are rejected.
2. Issuer must be `<NEXT_PUBLIC_SUPABASE_URL>/auth/v1`, audience `authenticated`, and the token must not be expired.
3. The user is found by the provider's user id (never by email), or created on first sign-in.
4. The organisation comes from the `x-org-id` header and is honoured only if the user is a member.
   Unknown and forbidden organisations get the same 403 so ids can't be probed.
5. The role in that organisation is checked with `authorize()` (`libs/domain`), then data is read through
   `withOrg()` so row-level security applies as well.

## Set up Supabase

1. In the Supabase dashboard: **Project Settings → JWT Keys**, make sure an asymmetric (ECC/RSA) signing key is current.
   Projects still on the legacy shared secret must migrate; the API deliberately does not accept shared-secret tokens.
2. Copy the project URL (**Project Settings → API**) into `apps/web/.env.local` as `NEXT_PUBLIC_SUPABASE_URL` (with the publishable key as `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). Both are public. The browser and the server read the same two values.
3. Do not put the service-role key anywhere in this repo. The API does not need it.

## Try it

```bash
npm run db:migrate && npm run dev
TOKEN=...   # a user's access token from your app, or:
# curl -s "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/token?grant_type=password" -H "apikey: <anon key>" \
#      -H 'content-type: application/json' -d '{"email":"you@example.com","password":"..."}' | jq -r .access_token
curl -s localhost:5173/v1/me -H "authorization: Bearer $TOKEN"
curl -s -X POST localhost:5173/v1/orgs -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
     -d '{"name":"My Camp","slug":"my-camp"}'
curl -s localhost:5173/v1/org -H "authorization: Bearer $TOKEN" -H "x-org-id: <id from above>"
```

## Sample accounts

There are no browser-only accounts and no shared demo password. Sample accounts for each persona will come from a later seed step that creates real Supabase accounts; until then, sign up with a real email address.

## Endpoints (v1)

| Route             | Needs                  | Does                                                                              |
| ----------------- | ---------------------- | --------------------------------------------------------------------------------- |
| `GET /v1/me`      | token                  | Your user and the organisations you belong to                                     |
| `POST /v1/orgs`   | token                  | Create an organisation; you become its owner. Owners, admins and first camps only |
| `GET /v1/org`     | member, `org:read`     | The selected organisation                                                         |
| `PATCH /v1/org`   | admin+, `org:update`   | Rename it (audited)                                                               |
| `GET /v1/members` | member, `members:read` | Members of the selected organisation                                              |

## Roles and permissions

Each login has one **organization access** level in a camp: **viewer**, **staff**, **admin** or **owner**. They form a ladder: a higher level has everything the lower ones have. The keys, labels and order are defined once, in `libs/domain/src/roles/roles.ts`. The agreed rules are in `docs/ROLES.md`, the first place to read before changing any role. There is no teacher access level. Teaching is the **instructor** person role, which is separate: a viewer whose person holds it gets the teaching view (below). The grant matrix is `libs/domain/src/permissions.ts`. Services check it on every read and write, and the screens only hide controls.

| Area                                              | Viewer                          | Staff                              | Admin                                                         | Owner                                                                                          |
| ------------------------------------------------- | ------------------------------- | ---------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Check-in and on site (`attendance:*`)             | none                            | read, record                       | also override and export                                      | as admin                                                                                       |
| People (`people:*`, memberships, badges)          | read people, no contact details | also read contacts, create, update | also archive, authorise pickup, manage memberships and badges | as admin, and delete a person (owner only)                                                     |
| Classes and events (`classes:manage`, `events:*`) | read events                     | manage classes                     | also create, update and delete events                         | as admin                                                                                       |
| Staff board (`tasks:*`)                           | read                            | create, edit, move and comment     | also delete tasks and manage boards                           | as admin                                                                                       |
| Team (`members:*`)                                | read members, leave             | as viewer, and invite people       | also read contacts, invite people, change roles               | as admin, and make or remove an owner                                                          |
| Camp (`org:*`, `audit:read`, `data:*`)            | read the camp                   | as viewer                          | also rename the camp and read the audit log                   | also delete the camp (owner), archive and unarchive it. Transfer, export and erase are planned |

Showing a badge is wider than this table: the person themself, and a guardian of a child in their household, may also show it (see `docs/security.md`, section 2). Issuing, reprinting, reissuing and revoking stay with `credentials:manage`.

The teaching view is not in this table. A viewer whose person holds the instructor role sees only the classes it is assigned to and the people in them, and can rename its own classes. It records check-in and check-out only when an admin turns on that option for it (`member_options`, migration `0030`). It has no People, Team access, Work or Admin screens, and teaching gives it no staff or admin right.

The full category table, with what is built and what is planned, is in `docs/phases/03-registration.md`.

**Built:** the portal switch and the offer to change access when roles change, the class assignments and the per-person options (migrations `0027` and `0030`), invites by email for viewer access with the instructor role (migration `0038`, as changed by `0069`), the retirement of the teacher access level into viewer access plus the instructor role (migration `0069`), changing a member's role on Manage access (migration `0039`, owner-only changes to owners), deleting a person (owner only, migration `0040`), and renaming, archiving, unarchiving and deleting a camp in Settings. Rename and archive are for admins and the owner; delete is for the owner only, from the Danger zone.

An invite is sent from Add person with the Instructor role. The invited person opens the link, signs in with the same email, and joins with viewer access and the instructor role. Invites for the other roles show "Invites for this role are coming soon." A new account confirms its email first (see "Set up Supabase").

**Planned, not built:**

- **Transfer ownership, the audit-log screen, and exporting or erasing a camp's data** (`org:transfer_ownership`, `audit:read`, `data:export`, `data:erase`). Erase is owner-only and no code for it exists yet. Phase 0 requires that deleting an organisation still works while audit rows stay append-only.
- **Family sign-in links.** The family portal accepts a guardian link, but no screen or service creates one. A guardian holds no camp access level; the portal reads through row-level security (`docs/specs/parent-portal.md`).
- **Invitations for other roles, and removing a member.** Only instructor invites exist. `members:remove` has no screen or service yet.
- **Team access expiry** (a time limit on a person's access to a camp) is built, migration `0043`: an expired membership is refused on the server, as a non-member. See `docs/security.md` and `docs/phases/03-registration.md`. (The valid, expired and not-yet-started status of a person's season membership is built; see `docs/phases/01-members-checkin.md`.)

**What the database enforces, and what it does not.** The matrix is enforced in the app, and since migrations `0009` and `0010` the database repeats it for the camp tables (who may write each one, and who reads answers, documents and payments); `docs/security.md` section 2 lists the rules and their limits. A camp admin's rename of a member changes the camp's roster name (`people`), not the login's name (`users`).

## Code map

`apps/web/app/v1/*/route.ts` (thin) → `layers/server/src/shared/http/route.ts` (request id, authentication, error shape, logging) → the feature's service in `layers/server/src/<feature>/` (permissions, then storage)
→ `layers/server/src/orgs/` and `layers/server/src/users/` (repository interface + Postgres adapter) → `@buxa/db`. Every response shape is defined once in `libs/contracts`.
`GET /v1/org` returns `{ id, name, slug, createdAt, memberCount, timezone, clockFormat }`.

## Known limits (to fix before release)

- Rate limits cover sign-in, sign-up, password reset and change, two-step codes, starting a camp, badge scans and `/ready` (`layers/server/src/shared/rateLimit/limiter.ts`). Other API routes have no limit yet (see `docs/security.md`, section 3). The publishable key is public, so Supabase can also be called directly: its own rate limits must stay on too.
- The sign-in user row and membership lookup run as `SECURITY DEFINER` functions (`buxa_upsert_user`, `buxa_memberships_of`, migration `0009`), called as `buxa_app`. They do not need a login that bypasses row-level security. The runtime login itself is still to be set up as `docs/deploy.md` describes.
- Session membership (migrations `0032` and `0034`) moves the signed-in user out of the function arguments: the functions read it from `current_user_id()`, which `withOrg` sets. Migration `0034` (the contract step) drops the older overloads that took a user id, including the `buxa_memberships_of(uuid)` form. Whether `0034` has run on production is not confirmed in the repo (see `docs/security.md`, section 2).
- Email verification relies on Supabase's "Confirm email" setting, not on a claim in the token (`user_metadata` is user-editable, so `email_verified` there proves nothing). In production, if that setting is off, anonymous sign-ins are on, or the settings cannot be read, the API answers 503 on every route and the app shows a maintenance page instead of its pages and forms. A check that could not run is tried again on the next request. Revisit when invitations link people by email.
- `org_members` is read-only for request handling (migration `0006`); the only write path is organisation creation, through the `buxa_create_org` function. Member-management routes must add narrow write policies, not widen the read one.
- The second factor for owners, admins and staff is off until `BUXA_REQUIRE_MFA=1`. It is enforced by the app, not by row-level security. A person who has not set one up yet does so with their password alone, the first time.
- There is no screen to remove a lost authenticator: delete the factor in the Supabase dashboard (Authentication, Users).
- Signing out and changing a password revoke refresh tokens at once. An access token already issued stays valid until it expires, so keep its lifetime short.

## Accounts and sessions

- **Passwords** are at least 12 characters when chosen (sign-up, reset and change). Existing shorter passwords still sign in.
- **Reset:** `/forgot-password` sends an email. Its link opens `/auth/confirm`, where a button spends the token, then `/new-password`. That page changes the password only within 15 minutes of such a link.
- **Change:** `/account/password` asks for the current password. Reset and change both sign out every other device.
- **Sessions** end after 7 days without use (cookie age) and 30 days after signing in (checked on the server from the token's `amr` times).
- **Sign-out** always removes the session cookies, even if Supabase cannot be reached.
- **Two-step sign-in** (`BUXA_REQUIRE_MFA=1`, off by default): owners, admins and staff need a code from an authenticator app (TOTP). Until the session is `aal2` it holds none of their camps, `/v1` answers 403, and pages lead to `/two-step`. Anyone who has set one up is asked for it at sign-in.

## Settings the owner turns on in Supabase

The app cannot set these. Do them before real data.

1. **Authentication, Sign In / Providers, Email:** "Confirm email" and "Secure email change" on. Anonymous sign-ins off.
2. **Authentication, URL Configuration, Site URL:** the address of the deployed app.
3. **Authentication, Email Templates:** make the links carry the token hash:
   - Confirm signup: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
   - Reset password: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`
4. **Authentication, Passwords:** minimum length 12, leaked-password protection on.
5. **Authentication, Multi-Factor:** TOTP enrol and verify on, before setting `BUXA_REQUIRE_MFA=1`.
6. **Authentication, Attack Protection and Rate Limits:** review the limits. Turning on CAPTCHA needs app work first (the forms send no CAPTCHA token), so leave it off until then.
7. **Authentication, Sessions and JWT:** access token lifetime of 1 hour or less; inactivity and time-box limits if the plan has them.
8. **Custom SMTP:** the built-in mailer sends only a few emails an hour.

Do not put the project URL or any key in the repo while you do this.

## In the browser: cookie sessions

The browser never holds a token. Sign-in, sign-up, sign-out, password and two-step forms are Server Actions (`apps/web/actions/auth.ts`, with the composers in `layers/server/src/composers/auth/`); Supabase's session lives in **HttpOnly cookies**
(`@supabase/ssr`, with HttpOnly forced on every cookie), so a script that got into the page cannot read it. `proxy.ts` refreshes the session on each request.
Pages are Server Components: `layers/server/src/shared/session` (`getSession`, `requireSession`, `getCurrentCamp`) reads the access token from the cookie and verifies it with
**our** verifier (the same one the bearer API uses; one definition in `layers/server/src/shared/auth/sessionFromToken.ts`), so a tampered or expired cookie means signed out.
The selected camp is an HttpOnly `buxa-camp` cookie, checked against the person's memberships on every request. Changes go through Server Actions, which Next.js
protects with an origin check. `/v1` stays bearer-token only (for non-browser clients), so cookies never authenticate the REST API and it has no CSRF surface.
Tested in a real browser: every session cookie is HttpOnly and SameSite Lax, no Supabase session token is in local or session storage, a forged camp cookie is ignored, and tampered or garbage session cookies lead to sign-in.
The page also ships a strict Content-Security-Policy (a fresh nonce per request, no inline scripts without it, no framing).
