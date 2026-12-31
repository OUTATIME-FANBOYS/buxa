// ESLint flat config for the whole repo (packages, apps/web, scripts, tests).
// Run with `npm run lint`. CI runs it after typecheck and fails on any error.
//
// Layer-direction rules (which folder may import which) are NOT here yet. They come after the apps/web restructure.
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import eslintConfigPrettier from 'eslint-config-prettier/flat';

// Scripts, tests and command-line entry points may write to stdout and stderr; product code may only use console.warn and console.error (server logs).
const consoleAllowed = [
  'scripts/**',
  'test/**',
  '**/*.test.{ts,tsx,mts}',
  '**/__tests__/**',
  'libs/db/src/cli.ts', // the migration command's output
];

// Typed rules that already fire in the existing code. They are warnings until the debt is cleared (counts in the PR that added this file).
// Every other typescript-eslint rule keeps its recommended level.
const typedDebtAsWarnings = Object.fromEntries(
  tseslint.configs.recommendedTypeChecked
    .flatMap(config => Object.entries(config.rules ?? {}))
    .filter(
      ([name, setting]) =>
        name.startsWith('@typescript-eslint/') && (Array.isArray(setting) ? setting[0] : setting) === 'error',
    )
    .map(([name]) => [name, 'warn']),
);

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '.vercel/**',
      '**/.vercel/**',
      '**/dist/**',
      '**/coverage/**',
      '.claude/**',
      'apps/web/public/**',
      // The marketing site is a separate app with its own dependencies, which the root install does not have.
      'apps/site/**',
      'apps/web/next-env.d.ts',
      'next-env.d.ts',
    ],
  },

  // TypeScript: the recommended type-checked set, using each folder's own tsconfig.
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      ...typedDebtAsWarnings,
      // Type assertions must be needed, and written in the non-null form where that applies. These need type information.
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/non-nullable-type-assertion-style': 'error',
    },
  },

  // Plain JS and MJS files are not in any TypeScript project, so they get the untyped rules only.
  {
    files: ['**/*.{js,mjs,cjs,jsx}'],
    extends: [tseslint.configs.disableTypeChecked],
  },

  // React hooks and basic accessibility, for the TSX and JSX that renders UI.
  {
    files: ['**/*.{tsx,jsx}'],
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'jsx-a11y/alt-text': 'error',
      'jsx-a11y/label-has-associated-control': 'error',
    },
  },

  // Project rules that apply everywhere.
  {
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // Debt: 23 existing `!` assertions (down from 77) and 41 `require-await` warnings across test fakes and handlers. Warning until each one is restructured, not asserted away.
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/no-unused-vars': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },

  // Layout and brace rules from ESLint core. Every conditional and loop body is a block, braces are never on one line,
  // a return after other statements gets a blank line above it, and runs of blank lines collapse to one.
  {
    rules: {
      curly: ['error', 'all'],
      'brace-style': ['error', '1tbs', { allowSingleLine: false }],
      'padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: 'return' },
        // Function and class declarations (top-level or nested) start after a blank line.
        { blankLine: 'always', prev: '*', next: ['function', 'class'] },
      ],
      'no-multiple-empty-lines': ['error', { max: 1 }],
    },
  },

  // Server boundary: the web app talks to the server through composers (and the session and runtime helpers in shared/), never to a
  // repository, a Pg* class or a service directly. Type imports are fine. Tests may build what they like.
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', '**/__tests__/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@buxa/server/*/*Repository',
                '@buxa/server/*/Pg*',
                '@buxa/server/*/*Service',
                '@buxa/server/*/*/Pg*',
              ],
              message:
                'Go through a composer (@buxa/server/composers/<feature>) instead of reaching a repository or service.',
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  // Two existing direct uses, kept until each moves behind a composer.
  {
    files: [
      'apps/web/app/camps/[[]slug]/sessions/[[]sessionId]/page.tsx',
      'apps/web/app/api/cron/purge-deleted-board-rows/route.ts',
    ],
    rules: { '@typescript-eslint/no-restricted-imports': 'off' },
  },

  // Server code logs an error through logError or the runtime logger, which write its name and code only.
  {
    files: ['layers/server/src/**/*.ts'],
    ignores: ['**/*.test.ts', '**/__tests__/**', 'layers/server/src/shared/log.ts'],
    rules: { 'no-console': ['error', {}] },
  },

  // Scripts, tests and CLI entry points may use console.log.
  {
    files: consoleAllowed,
    rules: { 'no-console': 'off' },
  },

  // Last: turns off the ESLint style rules that conflict with Prettier. Formatting is Prettier's job.
  eslintConfigPrettier,
);
