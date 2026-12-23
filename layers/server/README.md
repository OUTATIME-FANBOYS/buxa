# layers/server

The `@buxa/server` package: the server logic for the camp app. It holds the composers that the web app calls, the services that run each use case, the Postgres repositories, authentication and sessions, the HTTP helpers for route handlers, the Ask Buxa assistant and the audit log writer. It runs only on the server.

## What it may import

The rules are in `test/architecture/packages.test.ts`. `layers/server` may import from `server`, `shared`, `domain`, `contracts` and `db`. It must not import from `web` or `middleware`. The runtime modules import `server-only`, so a client bundle that reaches them fails at build time.

## Folders

- `composers/`: entry points the web app calls (`index.server.ts` re-exports many of them; others are imported by subpath). For example, `composers/attendance/checkIn.ts` passes `CheckInInputSchema` to `runAttendanceAction` in `runAction.ts`.
- Feature folders such as `attendance/`, `classes/`, `people/`, `memberships/`, `credentials/`, `registration/`, `groups/`, `holds/`, `invites/`, `gate/`, `guardian/`, `kanban/`, `orgs/` and `users/`: the services (`create*Service` functions that receive their repositories and clock), the repository interfaces (`*Repository.ts`) and the Postgres implementations (`Pg*Repository.ts`). Several also have an in-memory repository for tests. For example, `attendance/createAttendanceService.ts` contains `checkIn`.
- `assistant/`: Ask Buxa. The tool rules (`catalogue.ts`), the camp switches (`switches.ts`), the request builder and name masking (`requestBuilder.ts`, `nameMask.ts`), the model behind an interface (`model.ts`, `gatewayModel.ts`), proposals (`planService.ts`, `changeService.ts`) and saved chats (`chatService.ts`). See `docs/assistant-privacy.md`.
- `waivers/`, `reminders/`, `messages/`, `proposals/`: server code with no screen that calls it yet.
- `shared/`: what every feature uses.
  - `runtime.ts`: `getRuntime()` builds the repositories and services once, and `createRuntime()` wires them. Tests can install a runtime of their own.
  - `repositories.ts`: connects each feature's Postgres repository to its interface.
  - `auth/`: `authenticate.ts` and `authorize.ts` (`assertAllowed`), the token verifier and email confirmation.
  - `session/`: session cookies, refresh (`refresh.ts`, used by `proxy.ts` in the web app), and the Supabase and Next.js clients.
  - `http/`: helpers for route handlers. `route.ts` has `authedRoute`, `errors.ts` the `HttpError` type and error body, `parse.ts` the body size limit, and `requestId.ts` the request id.
  - `audit/recordAudit.ts`: writes `audit_log` rows.
  - `rateLimit/`: the Postgres rate limiter.
  - `config.ts`, `log.ts`: configuration from the environment, and the logger.

## Entry points

- `src/index.ts`: re-exports `composers/index.server.ts`. Import by subpath, for example `@buxa/server/composers/index.server`.
- `composers/index.server.ts`: composers the web app uses.
- `shared/runtime.ts`: `getRuntime()`.
- `shared/http/route.ts`: `authedRoute` and the route helpers.

The check-in path is shown in the diagrams below. The web app calls `checkInAction` through a server action. The service decides, then the repository (`attendance/PgCheckInWrites.ts`) writes the `check_ins` row and its audit rows.

## Tests

From the repository root:

- `npm test` runs every test.
- `npm run test:unit` skips the database tests.
- `npm run test:db` runs the database tests: the `pg.test` files, `limiter.test.ts`, `PgOrgRepository` tests, and the integration tests. They need `DATABASE_URL` set, for example `postgres://buxa:buxa@localhost:5433/buxa`.

Tests sit beside the code and in `__tests__/` folders.

## Diagrams

Each preview links to the interactive diagram, which you can explore in the browser. The standalone HTML files are in `docs/diagrams/` if you want to download them.

### Folders and import direction

[![Folders and import direction, preview](docs/diagrams/server-structure.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/server/docs/diagrams/server-structure.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/server/docs/diagrams/server-structure.html)

### A check-in, from the action to the database and audit log

[![A check-in, from the action to the database and audit log, preview](docs/diagrams/server-checkin.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/server/docs/diagrams/server-checkin.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/server/docs/diagrams/server-checkin.html)
