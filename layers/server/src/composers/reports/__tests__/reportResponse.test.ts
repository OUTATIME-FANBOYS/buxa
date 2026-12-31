import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@buxa/domain';
import { staffReportResponse } from '../reportResponse';

const h = vi.hoisted(() => ({
  campActor: vi.fn(),
  campClock: vi.fn(),
  listSessions: vi.fn(),
  listClasses: vi.fn(),
  log: vi.fn(),
  getCamp: vi.fn(),
}));
vi.mock('../../attendance/campActor', () => ({ campActor: h.campActor, campClock: h.campClock }));
vi.mock('../../../shared/runtime', () => ({
  getRuntime: () => ({
    services: {
      accessLog: { record: () => Promise.resolve() },
      classes: { listSessions: h.listSessions, listClasses: h.listClasses },
      attendance: { log: h.log },
      orgs: { getCamp: h.getCamp },
    },
  }),
}));

const STAFF: Actor = { userId: 'u-staff', orgId: 'o-1', role: 'staff' };
const VIEWER: Actor = { userId: 'u-viewer', orgId: 'o-1', role: 'viewer' };
const url = (query: string) => `https://camp.test/camp/reports/export?${query}`;

describe('staffReportResponse', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.campClock.mockResolvedValue({ timeZone: 'UTC', clockFormat: '24h' });
    h.getCamp.mockResolvedValue({ timezone: 'UTC' });
    h.listSessions.mockResolvedValue({ ok: true, value: [] });
    h.listClasses.mockResolvedValue({ ok: true, value: [] });
    h.log.mockResolvedValue([]);
  });

  it('answers 404 when no camp is selected', async () => {
    h.campActor.mockResolvedValueOnce(null);
    const res = await staffReportResponse(url('report=capacity'));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('Choose a camp first.');
  });

  it('answers 400 for a report it does not know', async () => {
    h.campActor.mockResolvedValueOnce(STAFF);
    const res = await staffReportResponse(url('report=parents'));
    expect(res.status).toBe(400);
    expect(await res.text()).toBe('Choose a report from the list.');
  });

  it('answers 400 for an attendance range it cannot read, without reading the log', async () => {
    h.campActor.mockResolvedValueOnce(STAFF);
    const res = await staffReportResponse(url('report=attendance&from=not-a-date&to=2027-07-03'));
    expect(res.status).toBe(400);
    expect(h.log).not.toHaveBeenCalled();
  });

  it('sends the capacity CSV with a byte-order mark and a file name', async () => {
    h.campActor.mockResolvedValueOnce(STAFF);
    const res = await staffReportResponse(url('report=capacity'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="staff-capacity-by-class.csv"');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe(
      'Session,Class,Location,Starts,Ends,Capacity,Enrolled,Waitlisted,Places left\r\n',
    );
  });

  it('answers 403 when the service refuses the actor (a viewer)', async () => {
    h.campActor.mockResolvedValueOnce(VIEWER);
    const res = await staffReportResponse(url('report=enrolment'));
    expect(res.status).toBe(403);
    expect(h.listSessions).not.toHaveBeenCalled();
  });
});
