import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@buxa/domain';
import { InMemoryAccessLog } from '../../../shared/audit/accessLog';
import { RegistrationFileNotFoundError } from '../../../registration/errors';

const h = vi.hoisted(() => ({ services: {} }));
vi.mock('../../../shared/runtime', () => ({ getRuntime: () => ({ services: h.services }) }));
vi.mock('../../common/camp', () => ({ currentActor: () => Promise.resolve(ACTOR) }));

const ACTOR: Actor = { userId: 'u1', orgId: 'o1', role: 'staff' };
const FILE = '6f1c2b8e-9a3d-4c5e-8f70-1a2b3c4d5e6f';
const { documentResponse } = await import('../downloads');
const { loadFormPage } = await import('../loadRegistration');

const log = new InMemoryAccessLog();
const downloadDocument = vi.fn();

beforeEach(() => {
  vi.restoreAllMocks();
  log.entries.length = 0;
  downloadDocument
    .mockReset()
    .mockResolvedValue({ name: 'r.pdf', contentType: 'application/pdf', bytes: new Uint8Array([1]) });
  h.services = {
    accessLog: log,
    registration: {
      downloadDocument,
      getForm: () => Promise.resolve({ id: 'f1' }),
      listSubmissions: () => Promise.resolve([{ id: 'r1' }, { id: 'r2' }]),
    },
  };
});

describe('access to family records is logged', () => {
  it('records one entry for a document download, and none for a file that is refused', async () => {
    expect((await documentResponse(FILE)).status).toBe(200);
    expect(log.entries).toEqual([
      { userId: 'u1', orgId: 'o1', action: 'download', subject: 'registration_file', ids: [FILE] },
    ]);
    downloadDocument.mockRejectedValue(new RegistrationFileNotFoundError());
    expect((await documentResponse(FILE)).status).toBe(404);
    expect(log.entries).toHaveLength(1);
  });

  it('sends no document when the download cannot be recorded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(log, 'record').mockRejectedValue(new Error('log down'));
    expect((await documentResponse(FILE)).status).toBe(500);
  });

  it('records which registrations were shown, and still shows them when that fails', async () => {
    await loadFormPage(ACTOR, 'f1');
    expect(log.entries).toEqual([
      { userId: 'u1', orgId: 'o1', action: 'view', subject: 'registration', ids: ['r1', 'r2'] },
    ]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(log, 'record').mockRejectedValue(new Error('log down'));
    await expect(loadFormPage(ACTOR, 'f1')).resolves.toMatchObject({ ok: true });
  });
});
