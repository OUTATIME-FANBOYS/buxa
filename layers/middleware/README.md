# layers/middleware

The `@buxa/middleware` package: the React hooks and providers that connect the UI in `apps/web` to the logic in `@buxa/shared`. It runs in the browser. It holds the staff board store (its data comes from the server through server actions the web app passes in), the toast and dialog state, the theme, and the hooks that screens use for check-in, task commands and drag and drop.

## What it may import

The rules are in `test/architecture/packages.test.ts`. `layers/middleware` may import from `middleware`, `shared`, `domain` and `contracts`. It must not import `server`, `db`, `pg` or `server-only`, and never `apps/web`. The package is client code, so nothing it reaches may import `@buxa/server`.

## Folders

- `providers/`: the React providers and their state.
  - `store.tsx`: `StoreProvider` and `useStore()`, which returns the state, the actions and `deriveView`. It loads the boards once, then checks the open board for changes every 20 seconds.
  - `boardActions.ts`: every board write. Each calls a server action on `BoardApi` and puts only the server's answer in the state. A version conflict shows a reload notice.
  - `useTheme.ts`: applies the theme to `<html data-theme>`.
  - `UiProvider.tsx`: toasts and the confirm dialog. The web app passes its own `Dialog` in.
  - `TaskDrawerContext.tsx`: which task the drawer shows.
  - `AppProviders.tsx`, `WorkProviders.tsx`, `WorkGate.tsx`: the app-wide providers and the work-page providers. `WorkGate` renders nothing until the first load is done.
- `hooks/`: screen hooks. For example `useCheckIn.ts` runs the check-in flow through actions the web app passes in, `useTaskCommands.ts` covers board task commands with their toasts, and `useBoardDnd.ts` handles drag and drop.
- `testing/`: a fake board API for tests.

## Entry points

- `hooks/hooks.ts`: the hooks barrel, imported as `@buxa/middleware/hooks/hooks`.
- `providers/providers.ts`: the providers barrel, imported as `@buxa/middleware/providers/providers`.
- `providers/store.tsx`: `useStore()`.

## Tests

From the repository root:

- `npm test` runs every test.
- `npm run test:unit` runs them all (this package has no database tests).

Tests sit in the `__tests__/` folders beside the code (`hooks/__tests__/`, `providers/__tests__/`).

## Diagrams

Each preview links to the interactive diagram, which you can explore in the browser. The standalone HTML files are in `docs/diagrams/` if you want to download them.

### Folders and import direction

[![Folders and import direction, preview](docs/diagrams/middleware-structure.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/middleware/docs/diagrams/middleware-structure.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/middleware/docs/diagrams/middleware-structure.html)

### Moving a task on the board

[![Moving a task on the board, preview](docs/diagrams/middleware-action.png)](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/middleware/docs/diagrams/middleware-action.html)

[Open the interactive diagram](https://htmlpreview.github.io/?https://github.com/OUTATIME-FANBOYS/buxa/blob/develop/layers/middleware/docs/diagrams/middleware-action.html)
