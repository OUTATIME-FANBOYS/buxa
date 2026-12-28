import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';

/** The load test (npm run load:test): the same module aliases as the tests, run against the local database. */
export default mergeConfig(
  base,
  defineConfig({ test: { include: ['scripts/load/**/*.load.ts'], testTimeout: 600_000, hookTimeout: 60_000 } }),
);
