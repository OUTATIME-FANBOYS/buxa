# layers/shared

The `@buxa/shared` package: pure logic that the web app, the middleware and the server all use. It holds the staff board's state and how the board view is derived from it, the camp navigation items, the attendance and class rules, dates and text helpers, and the help and install content. It has no React, no Next.js and no database code.

## What it may import

The rules are in `test/architecture/packages.test.ts`. `layers/shared` may import from `shared`, `domain` and `contracts`. It must not import `react`, `react-dom`, `next`, `pg`, `server-only` or `@buxa/db`, and it must never import `apps/web`, `layers/middleware` or `layers/server`.

## Folders

- `kanban/`: the staff board. `types.ts` (the data types come from `@buxa/contracts`), `state.ts` (`BoardState` and the `with*` helpers), `derive.ts` (`deriveView`, which builds what the screens read from the state and the camp role), plus helpers such as `boardDnd.ts`, `cardDrag.ts`, `stats.ts` and `taskValidation.ts`. The actions are in `layers/middleware`.
- `attendance/`: check-in and check-out rules and state.
- `classes/`, `groups/`: class parsing, import state and placement.
- `camp/`: the camp and family navigation items (`navItems.ts`), abilities and input rules.
- `people/`, `registration/`: parsing and copy.
- `invites/`, `gate/`: invite links and email, and check-in with a family's email.
- `home/`, `notifications/`, `lists/`, `files/`, `brand/`: the home data shape, notification text, pagination, download headers and the mark.
- `auth/`: credential rules and messages.
- `help/`, `install/`: help content and the install prompt rules.
- `qr/`, `scanner/`: QR codes and the scanner logic.
- `config/`: routes (`routes.ts`), feature flags (`features.ts`), environment reading (`env.ts`) and the theme storage key.
- Root files: `index.ts` (the barrel) and helpers such as `dates.ts`, `time.ts`, `text.ts`, `csv.ts`, `name.ts`, `tones.ts`, `theme.ts`, `motion.ts`, `focus.ts` and `actionState.ts`.

## Entry points

- `src/index.ts`: the barrel, imported as `@buxa/shared`.
- Subpath imports, for example `@buxa/shared/invites/invitePath` and `@buxa/shared/config/routes`.
- `kanban/derive.ts`: `deriveView`.

## Tests

From the repository root:

- `npm test` runs every test.
- `npm run test:unit` runs all of them except the database tests (this package has none).

Tests sit in `__tests__/` folders beside the code (`src/__tests__/`, `src/kanban/__tests__/`, and so on).

## Diagrams

Each preview links to the interactive diagram, which you can explore in the browser. The standalone HTML files are in `docs/diagrams/` if you want to download them.

### Folders and main imports

[![Folders and main imports, preview](docs/diagrams/shared-structure.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/shared/docs/diagrams/shared-structure.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/shared/docs/diagrams/shared-structure.html)

### From server data to the board view

[![From server data to the board view, preview](docs/diagrams/shared-state-derivation.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/shared/docs/diagrams/shared-state-derivation.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/shared/docs/diagrams/shared-state-derivation.html)
