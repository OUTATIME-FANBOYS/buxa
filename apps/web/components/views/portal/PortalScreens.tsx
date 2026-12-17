import Link from 'next/link';
import type { RosterRow } from '@buxa/contracts';
import type { AssignedSession } from '@buxa/server/classes/ClassService';
import { portalRosterPath, ROUTES } from '@buxa/shared/config/routes';

/*
 * The instructor portal's two screens (behind BUXA_INSTRUCTOR_PORTAL, off by default). Plain markup in the design tokens of
 * apps/web/styles/tokens.css. They show names and ages only: the data already has no other fields (RosterRow).
 */

const panel: React.CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 12,
  boxShadow: 'var(--card-shadow)',
  padding: 16,
  color: 'var(--text)',
  fontFamily: 'var(--font)',
  fontSize: 'var(--fs-b)',
};

const heading: React.CSSProperties = { fontSize: 'var(--fs-h)', margin: '0 0 12px', fontFamily: 'var(--font)' };

export function PortalSessions({ sessions }: { sessions: AssignedSession[] }) {
  return (
    <section aria-labelledby="portal-sessions" style={{ display: 'grid', gap: 16, fontFamily: 'var(--font)' }}>
      <h1 id="portal-sessions" style={heading}>
        My sessions
      </h1>
      {sessions.length === 0 ? (
        <p style={panel}>You have no classes assigned.</p>
      ) : (
        sessions.map(session => (
          <div key={session.id} style={panel}>
            <h2 style={{ fontSize: 'var(--fs-b)', margin: '0 0 8px' }}>{session.name}</h2>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
              {session.classes.map(cls => (
                <li key={cls.id}>
                  <Link href={portalRosterPath(cls.id)} style={{ color: 'var(--accent)' }}>
                    {cls.name}
                  </Link>
                  <span style={{ color: 'var(--text)', marginLeft: 8 }}>{cls.location}</span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

export function PortalRoster({ className, rows }: { className: string; rows: RosterRow[] }) {
  return (
    <section aria-labelledby="portal-roster" style={{ display: 'grid', gap: 16, fontFamily: 'var(--font)' }}>
      <h1 id="portal-roster" style={heading}>
        {className}
      </h1>
      <div style={panel}>
        {rows.length === 0 ? (
          <p style={{ margin: 0 }}>No campers are enrolled in this class.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th scope="col" style={{ textAlign: 'left', padding: '6px 0' }}>
                  Camper
                </th>
                <th scope="col" style={{ textAlign: 'right', padding: '6px 0' }}>
                  Age
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.camperId}>
                  <td style={{ padding: '6px 0' }}>{row.name}</td>
                  <td style={{ padding: '6px 0', textAlign: 'right' }}>{row.age ?? 'Unknown'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p style={{ margin: 0, display: 'flex', gap: 16 }}>
        <Link href={ROUTES.portal} style={{ color: 'var(--accent)' }}>
          Back to my sessions
        </Link>
        {/* Check-in is recorded on the Students page, through the existing attendance:record path (not a second write path). */}
        <Link href={ROUTES.students} style={{ color: 'var(--accent)' }}>
          Record check-in on Students
        </Link>
      </p>
    </section>
  );
}
