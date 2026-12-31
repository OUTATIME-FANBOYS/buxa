import 'server-only';
import { z } from 'zod';
import type { LogLevel } from './log';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z
      .string({ error: 'is required (see apps/web/.env.example)' })
      .refine(v => /^postgres(ql)?:\/\//.test(v), 'must be a postgres:// URL'),
    // The same public values the browser uses; see config/env.ts.
    NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    // Shows the dev outbox (invite emails, not sent). Off unless set to 1, and ignored in production.
    ENABLE_DEV_OUTBOX: z.enum(['0', '1']).default('0'),
    // A ClamAV daemon as host:port. Set, uploads are scanned and nothing is downloaded until a scan passes. Unset, files are not
    // scanned.
    CLAMAV_ADDRESS: z
      .string()
      .regex(/^[^\s:]+:\d{1,5}$/, 'must look like host:port')
      .optional(),
    // Guards the scheduled job routes (Vercel Cron sends it as a bearer token). Unset or too short, the job refuses; see holds/cronAuth.ts.
    CRON_SECRET: z.string().optional(),
    // Keys the hashes of check-in codes and device tokens (layers/server/src/gate). Unset, check-in with a family's email does not run.
    GATE_PEPPER: z.string().min(32, 'must be at least 32 characters').optional(),
    // Lets the camp assistant see task text that mentions children, for the people who may see children's records. Off unless 1;
    // nothing is enabled until the child-data work (mentions, flag on save, backfill) is merged and the leak test passes.
    ASSISTANT_CHILD_DATA: z.enum(['0', '1']).default('0'),
    // Signs the camp assistant's page cursors (HMAC). Shared by every instance, or a page link from one instance fails on another.
    // Unset, the assistant issues no next-page cursors and refuses any it is given.
    ASSISTANT_CURSOR_KEY: z.string().min(32, 'must be at least 32 characters').optional(),
    // Uses the built-in stand-in model so the assistant screens can be tried without a provider. Ignored in production.
    ASSISTANT_FAKE_MODEL: z.enum(['0', '1']).default('0'),
    // The Vercel AI Gateway key. Set, the assistant calls the model below through the gateway; unset, no model is connected.
    AI_GATEWAY_API_KEY: z.string().min(1).optional(),
    // A gateway `creator/model` string.
    ASSISTANT_MODEL: z
      .string()
      .regex(/^[^/]+\/[^/]+$/, 'must look like creator/model')
      .default('anthropic/claude-sonnet-5.6'),
    // Session reminders (docs/phases/06-comms-extras.md; scheduled reminders are 1.x). Off unless 1: the reminder service refuses and the
    // job sends nothing. Never set in tests by default.
    REMINDERS_ENABLED: z.enum(['0', '1']).default('0'),
    // Turns on the parent portal (the guardian's area under /parent). Off unless 1. Off, every /parent route answers not found.
    // Turn it on only after the security review (docs/security.md) and the privacy review pass.
    PARENT_PORTAL: z.enum(['0', '1']).default('0'),
    // Makes owners, admins and staff use a second factor (TOTP through Supabase Auth). Off unless 1. See docs/auth.md.
    BUXA_REQUIRE_MFA: z.enum(['0', '1']).default('0'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.NEXT_PUBLIC_SUPABASE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['NEXT_PUBLIC_SUPABASE_URL'],
        message: 'is required (see apps/web/.env.example)',
      });
    }
  });

export interface Config {
  env: 'development' | 'test' | 'production';
  databaseUrl: string;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  /** Maximum database connections this instance opens. Keep (instances x this) under the database or pooler limit. */
  dbPoolMax: number;
  logLevel: LogLevel;
  /** True only when ENABLE_DEV_OUTBOX is 1 outside production. The dev outbox page answers not-found otherwise. */
  devOutboxEnabled: boolean;
  /** The malware scanner's host:port, or undefined: uploads are then not scanned. */
  clamavAddress?: string;
  /** The scheduled-job secret, if one is set. Read by the job routes only, never sent to a browser. */
  cronSecret?: string;
  /** The pepper for check-in codes and device tokens, if one is set. Never sent to a browser. */
  gatePepper?: string;
  /** True only when ASSISTANT_CHILD_DATA is 1. Off by default in every environment. */
  assistantChildData: boolean;
  /** Signs the assistant's page cursors, if one is set. Never sent to a browser. */
  assistantCursorKey?: string;
  /** True only when ASSISTANT_FAKE_MODEL is 1 outside production. With no provider and no stand-in, no model is connected. */
  assistantFakeModel: boolean;
  /** The gateway model to call, or undefined while AI_GATEWAY_API_KEY is unset. The key itself is read by the AI SDK. */
  assistantModel?: string;
  /** True only when REMINDERS_ENABLED is 1. Off by default in every environment. */
  remindersEnabled: boolean;
  /** True only when PARENT_PORTAL is 1. Off by default in every environment; off, the /parent routes answer not found. */
  parentPortal: boolean;
  /** True only when BUXA_REQUIRE_MFA is 1: owners, admins and staff must use a second factor. */
  requireMfa: boolean;
}

/** Reads and validates the environment once, so a bad deploy fails immediately and says why. Secrets are never echoed back. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  // The migration login is read only by the migrate command. If it is the only database URL set, say so, because the
  // web app must never fall back to it.
  if (!env.DATABASE_URL && env.MIGRATION_DATABASE_URL) {
    throw new Error(
      'Invalid configuration:\n  DATABASE_URL: is required for the web app (the restricted runtime login). ' +
        'MIGRATION_DATABASE_URL is read only by the migrate command and is never used by the web app.',
    );
  }
  const result = schema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map(i => `  ${i.path.join('.') || 'env'}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const e = result.data;

  return {
    env: e.NODE_ENV,
    databaseUrl: e.DATABASE_URL,
    supabaseUrl: e.NEXT_PUBLIC_SUPABASE_URL,
    supabasePublishableKey: e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    dbPoolMax: e.DB_POOL_MAX,
    logLevel: e.LOG_LEVEL,
    devOutboxEnabled: e.ENABLE_DEV_OUTBOX === '1' && e.NODE_ENV !== 'production',
    clamavAddress: e.CLAMAV_ADDRESS,
    cronSecret: e.CRON_SECRET,
    gatePepper: e.GATE_PEPPER,
    assistantChildData: e.ASSISTANT_CHILD_DATA === '1',
    assistantCursorKey: e.ASSISTANT_CURSOR_KEY,
    assistantFakeModel: e.ASSISTANT_FAKE_MODEL === '1' && e.NODE_ENV !== 'production',
    assistantModel: e.AI_GATEWAY_API_KEY ? e.ASSISTANT_MODEL : undefined,
    remindersEnabled: e.REMINDERS_ENABLED === '1',
    parentPortal: e.PARENT_PORTAL === '1',
    requireMfa: e.BUXA_REQUIRE_MFA === '1',
  };
}
