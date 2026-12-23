import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, poolConfigFor } from '../src';

const url = process.env.DATABASE_URL;

// Form attachments (migration 0062) and registration documents (migration 0063) are part of the baseline. This test builds a
// fresh database, stores a form with its published version and a registration with its answers, and checks that the answers
// come back unchanged and that the document tables are in place and empty. It used to check an upgrade from 0059; the squash
// removed those files, so the upgrade path no longer exists to test.
describe.skipIf(!url)('registration documents on a fresh database', () => {
  const tag = randomBytes(4).toString('hex');
  const dbName = `buxa_docs_${tag}`;
  let root: pg.Pool | null = null;
  let pool: pg.Pool | null = null;
  let applied: string[] = [];
  let registrationId = '';
  const answers = {
    standard: { camperFirstName: 'Ada', camperLastName: 'Lovelace', camperBirthDate: '2014-03-09' },
    custom: { photos: true },
  };

  beforeAll(async () => {
    if (!url) {
      return;
    }
    root = new pg.Pool(poolConfigFor(url));
    root.on('error', () => {});
    await root.query(`CREATE DATABASE "${dbName}"`);
    const parsed = new URL(url);
    parsed.pathname = `/${dbName}`;
    pool = new pg.Pool(poolConfigFor(parsed.toString()));
    pool.on('error', () => {});
    applied = await migrate(pool);

    const org = await pool.query<{ id: string }>(`INSERT INTO orgs (name, slug) VALUES ($1, $2) RETURNING id`, [
      `Docs ${tag}`,
      `docs-${tag}`,
    ]);
    const orgId = org.rows[0].id;
    const form = await pool.query<{ id: string }>(
      `INSERT INTO registration_forms (org_id, name, draft_name) VALUES ($1, 'Summer', 'Summer') RETURNING id`,
      [orgId],
    );
    const formId = form.rows[0].id;
    await pool.query(
      `INSERT INTO registration_form_versions (org_id, form_id, version, fields) VALUES ($1, $2, 1, '[]'::jsonb)`,
      [orgId, formId],
    );
    await pool.query('UPDATE registration_forms SET published_version = 1 WHERE id = $1', [formId]);
    const registration = await pool.query<{ id: string }>(
      `INSERT INTO registrations (org_id, form_id, form_version, answers) VALUES ($1, $2, 1, $3::jsonb) RETURNING id`,
      [orgId, formId, JSON.stringify(answers)],
    );
    registrationId = registration.rows[0].id;
  });

  afterAll(async () => {
    if (pool) {
      await pool.end().catch(() => {});
    }
    if (root) {
      await root.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch(() => {});
      await root.end().catch(() => {});
    }
  });

  it('applies the baseline, which includes the form attachment and document tables, then the staff board migration', () => {
    if (!pool) {
      return;
    }
    expect(applied).toEqual([
      '0001_baseline.sql',
      '0002_staff_board_tasks.sql',
      '0003_task_version.sql',
      '0004_remove_class_prices.sql',
      '0005_staff_board_integrity.sql',
      '0006_session_price_purchases.sql',
      '0007_project_members.sql',
      '0008_purge_per_camp.sql',
      '0009_session_discount.sql',
      '0010_board_seed_marker.sql',
      '0011_project_access.sql',
      '0012_project_access_update.sql',
      '0013_owner_sees_all_projects.sql',
      '0014_board_revision.sql',
      '0015_foreign_key_indexes.sql',
      '0016_meeting_participation.sql',
      '0017_calendar_tokens.sql',
      '0018_camp_name_aliases.sql',
      '0019_rename_class_tables.sql',
      '0020_project_invites.sql',
      '0021_camp_assistant.sql',
      '0022_task_child_mentions.sql',
      '0023_parent_portal.sql',
      '0024_org_default_ratio.sql',
      '0025_agent_proposals.sql',
      '0026_project_summaries.sql',
      '0027_guardian_camp_timezone.sql',
      '0028_groups_rooms_delete.sql',
      '0029_accept_invite_org_id.sql',
      '0030_member_options_projects.sql',
      '0031_instructor_check_in_option.sql',
      '0032_waivers.sql',
      '0033_guardian_update_own_contact.sql',
      '0034_session_reminders.sql',
      '0035_camp_messages.sql',
      '0036_backfill_session_memberships.sql',
      '0037_member_role_rules.sql',
      '0038_ended_memberships.sql',
      '0039_guardian_own_contact_read.sql',
      '0040_assistant_plans.sql',
      '0041_assistant_chats.sql',
      '0042_assistant_retention.sql',
      '0043_assistant_runs.sql',
      '0044_assistant_switches.sql',
    ]);
  });

  it('keeps the stored answers exactly as they were written, and the document tables are empty', async () => {
    if (!pool) {
      return;
    }
    const row = await pool.query<{ answers: unknown }>('SELECT answers FROM registrations WHERE id = $1', [
      registrationId,
    ]);
    expect(row.rows[0]?.answers).toEqual(answers);

    const files = await pool.query<{ forms: string; registrations: string }>(
      `SELECT (SELECT count(*) FROM registration_form_files)::text AS forms,
              (SELECT count(*) FROM registration_files)::text AS registrations`,
    );
    expect(files.rows[0]).toEqual({ forms: '0', registrations: '0' });
  });
});
