import { describe, expect, it } from 'vitest';
import type { Actor, SummaryInput } from '@buxa/domain';
import { createProjectSummaryService } from './ProjectSummaryService';
import type { NewProjectSummary, ProjectSummaryRepository, StoredProjectSummary } from './ProjectSummaryRepository';

const ORG = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';

const actor = (over: Partial<Actor> = {}): Actor => ({ userId: USER, orgId: ORG, role: 'staff', ...over });

const input: SummaryInput = {
  projectName: 'Summer registration',
  today: '2026-12-14',
  columns: [{ name: 'To do' }, { name: 'Blocked' }],
  tasks: [{ title: 'Waiting', columnName: 'Blocked', dueOn: null, done: false }],
  moves: [],
};

/** A repository that keeps what it was asked to store, and can be told which projects are visible. */
function fakeRepo(visible = true) {
  const stored: NewProjectSummary[] = [];
  const rows: StoredProjectSummary[] = [];
  const repo: ProjectSummaryRepository = {
    readInput: () => Promise.resolve(visible ? input : null),
    isVisible: () => Promise.resolve(visible),
    store(_actor, summary) {
      if (!visible) {
        return Promise.resolve(null);
      }
      stored.push(summary);
      const row: StoredProjectSummary = {
        id: `s${rows.length + 1}`,
        projectId: summary.projectId,
        agentKey: summary.agentKey,
        generatedAt: '2026-12-14T09:00:00.000Z',
        generatedBy: USER,
        body: summary.body,
      };
      rows.unshift(row);

      return Promise.resolve(row);
    },
    list: (_actor, _projectId, limit) => Promise.resolve(rows.slice(0, limit)),
  };

  return { repo, stored, rows };
}

describe('project summary service: generate', () => {
  it('builds the summary from the input and stores it as the summary agent output', async () => {
    const { repo, stored } = fakeRepo();
    const service = createProjectSummaryService({ repo });

    const result = await service.generate(actor(), PROJECT);

    expect(stored).toHaveLength(1);
    expect(stored[0].agentKey).toBe('summary');
    expect(stored[0].projectId).toBe(PROJECT);
    expect(stored[0].body.producedBy).toEqual({ kind: 'agent', agentKey: 'summary', name: 'Summary agent' });
    expect(stored[0].body.sections.find(s => s.key === 'blocked')?.items).toEqual([
      { title: 'Waiting', note: 'In Blocked' },
    ]);
    expect(result.generatedBy).toBe(USER);
  });

  it('a project the person cannot see is not found, and nothing is stored', async () => {
    const { repo, stored } = fakeRepo(false);
    const service = createProjectSummaryService({ repo });

    await expect(service.generate(actor(), PROJECT)).rejects.toMatchObject({ statusCode: 404 });
    expect(stored).toHaveLength(0);
  });

  it('refuses a generation in an archived camp, and stores nothing', async () => {
    const { repo, stored } = fakeRepo();
    const service = createProjectSummaryService({ repo });

    await expect(service.generate(actor({ archived: true }), PROJECT)).rejects.toMatchObject({ statusCode: 403 });
    expect(stored).toHaveLength(0);
  });
});

describe('project summary service: who may generate', () => {
  it('refuses read-only access, and stores nothing', async () => {
    const { repo, stored } = fakeRepo();
    const service = createProjectSummaryService({ repo });

    await expect(service.generate(actor({ role: 'viewer' }), PROJECT)).rejects.toMatchObject({ statusCode: 403 });
    expect(stored).toHaveLength(0);
  });
});

describe('project summary service: list', () => {
  it('returns the project summaries, newest first', async () => {
    const { repo } = fakeRepo();
    const service = createProjectSummaryService({ repo });
    await service.generate(actor(), PROJECT);
    await service.generate(actor(), PROJECT);

    const list = await service.list(actor(), PROJECT);
    expect(list.map(s => s.id)).toEqual(['s2', 's1']);
  });

  it('a project the person cannot see is not found', async () => {
    const { repo } = fakeRepo(false);
    const service = createProjectSummaryService({ repo });

    await expect(service.list(actor(), PROJECT)).rejects.toMatchObject({ statusCode: 404 });
  });
});
