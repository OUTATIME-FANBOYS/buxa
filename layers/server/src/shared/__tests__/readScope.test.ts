import { describe, expect, it, vi } from 'vitest';
import { withReadScope, shareReads } from '../readScope';
import type { Repositories } from '../repositories';

/** A stand-in orgs repository that counts its reads. */
function build() {
  const get = vi.fn((userId: string, orgId: string) => Promise.resolve({ id: orgId, userId }));
  const rename = vi.fn(() => Promise.resolve());
  const repositories = shareReads({
    orgs: { get, rename },
    classes: {},
    users: {},
    people: {},
    attendance: {},
  } as unknown as Repositories);
  const orgs = repositories.orgs as unknown as { get: typeof get; rename: typeof rename };

  return { get, rename, orgs };
}

describe('withReadScope', () => {
  it('reads once for the same question in one scope, including from a nested scope', async () => {
    const { get, orgs } = build();

    await withReadScope(async () => {
      await Promise.all([orgs.get('u1', 'o1'), orgs.get('u1', 'o1')]);
      await withReadScope(() => orgs.get('u1', 'o1'));
    });

    expect(get).toHaveBeenCalledTimes(1);
  });

  it('never shares an answer between people, camps or loads', async () => {
    const { get, orgs } = build();

    await withReadScope(async () => {
      await orgs.get('u1', 'o1');
      await orgs.get('u2', 'o1');
      await orgs.get('u1', 'o2');
    });
    await withReadScope(() => orgs.get('u1', 'o1'));

    expect(get).toHaveBeenCalledTimes(4);
  });

  it('shares nothing outside a scope, and leaves other methods alone inside one', async () => {
    const { get, rename, orgs } = build();

    await orgs.get('u1', 'o1');
    await orgs.get('u1', 'o1');
    await withReadScope(async () => {
      await orgs.rename();
      await orgs.rename();
    });

    expect(get).toHaveBeenCalledTimes(2);
    expect(rename).toHaveBeenCalledTimes(2);
  });
});
