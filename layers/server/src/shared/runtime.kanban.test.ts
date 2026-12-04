import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Actor } from '@buxa/domain';
import { createInMemoryRepositories } from './__tests__/fakes';
import { createServices } from './runtime';
import { systemClock } from './clock';
import { createPgRepositories } from './repositories';
import { PgKanbanRepository } from '../kanban/PgKanbanRepository';
import { fakeDb } from '../classes/__tests__/fakeDb';

describe('runtime wiring: staff board', () => {
  it('the kanban service is on the runtime and reads from the kanban repository it was given', async () => {
    const repositories = createInMemoryRepositories();
    const listBoards = vi.spyOn(repositories.kanban, 'listBoards');
    const actor: Actor = { userId: randomUUID(), orgId: randomUUID(), role: 'viewer' };

    const services = createServices(repositories, systemClock);
    const boards = await services.kanban.listBoards(actor);

    expect(listBoards).toHaveBeenCalledWith(actor.userId, actor.orgId);
    expect(boards).toEqual([]);
  });

  it('production wires the Postgres kanban repository', () => {
    const { pool } = fakeDb();

    expect(createPgRepositories(pool).kanban).toBeInstanceOf(PgKanbanRepository);
  });
});
