import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '@buxa/domain';

// The preview action: it reads each chosen person's role from their record, asks the service for the dry run and the age fits, and
// turns the decisions into checks the dialog shows. Nothing is decided here; these tests check the mapping only.
const services = vi.hoisted(() => ({
  groups: { groupsFittingAges: vi.fn(), previewPlacements: vi.fn() },
  people: { list: vi.fn() },
}));

vi.mock('@buxa/server/shared/runtime', () => ({ getRuntime: () => ({ services }) }));
vi.mock('@buxa/server/composers/admin/people/camp', () => ({
  currentActor: () => settle(() => ({ userId: 'u1', orgId: 'o1', role: 'admin' })),
}));

const { previewPlacementAction } = await import('../previewPlacementAction');

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const ADA = '22222222-2222-4222-8222-222222222222';
const PAT = '99999999-9999-4999-8999-999999999999';
const HAWKS = '44444444-4444-4444-8444-444444444444';
const LODGE = '55555555-5555-4555-8555-555555555555';

beforeEach(() => {
  vi.clearAllMocks();
  services.people.list.mockResolvedValue([
    { id: ADA, givenName: 'Ada', familyName: 'Lovelace', roles: ['camper'] },
    { id: PAT, givenName: 'Pat', familyName: 'Quinn', roles: ['participant'] },
  ]);
  services.groups.groupsFittingAges.mockResolvedValue({ ok: true, value: [HAWKS] });
});

describe('previewPlacementAction', () => {
  it('returns the groups that fit the campers and no checks until a group and room are chosen', async () => {
    const state = await previewPlacementAction({
      sessionId: SESSION_ID,
      personIds: [ADA],
      groupId: null,
      roomId: null,
    });

    expect(state).toEqual({ ok: true, fitGroupIds: [HAWKS], canOverride: true, checks: null });
    expect(services.groups.previewPlacements).not.toHaveBeenCalled();
  });

  it('maps each decision to the check it belongs to, with the sentence for a refusal', async () => {
    services.groups.previewPlacements.mockResolvedValue({
      ok: true,
      value: {
        canOverride: true,
        items: [{ personId: ADA, role: 'camper', decision: { kind: 'refuse', reason: 'group_full', capacity: 4 } }],
      },
    });

    const state = await previewPlacementAction({
      sessionId: SESSION_ID,
      personIds: [ADA],
      groupId: HAWKS,
      roomId: LODGE,
    });

    expect(state).toEqual({
      ok: true,
      fitGroupIds: [HAWKS],
      canOverride: true,
      checks: [
        {
          personId: ADA,
          name: 'Ada Lovelace',
          kind: 'space',
          message: 'This group is full (4 campers). Move someone out, or choose another group.',
        },
      ],
    });
  });

  it('reports a participant as a check that cannot be placed, and does not send them to the service', async () => {
    services.groups.previewPlacements.mockResolvedValue({
      ok: true,
      value: {
        canOverride: false,
        items: [{ personId: ADA, role: 'camper', decision: { kind: 'allow', overrode: null } }],
      },
    });

    const state = await previewPlacementAction({
      sessionId: SESSION_ID,
      personIds: [ADA, PAT],
      groupId: HAWKS,
      roomId: LODGE,
    });

    expect(services.groups.previewPlacements).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ placements: [{ personId: ADA, role: 'camper' }] }),
    );
    expect(state.ok && state.checks).toEqual([
      { personId: ADA, name: 'Ada Lovelace', kind: 'ok', message: '' },
      {
        personId: PAT,
        name: 'Pat Quinn',
        kind: 'other',
        message: 'This person is not a camper or staff, so they cannot be placed in a group.',
      },
    ]);
  });

  it('asks for the age fits only for campers', async () => {
    await previewPlacementAction({ sessionId: SESSION_ID, personIds: [ADA, PAT], groupId: null, roomId: null });

    expect(services.groups.groupsFittingAges).toHaveBeenCalledWith(expect.anything(), SESSION_ID, [ADA]);
  });
});
