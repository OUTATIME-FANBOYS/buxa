import Link from 'next/link';
import { ROUTES, groupsPath, placementPath, sessionPath } from '@/config/routes';
import { Button } from '@/components/atoms';

/** The session's breadcrumb, and the links between its Groups and rooms page and its Placement board. */
export function SessionNav({
  sessionId,
  sessionName,
  current,
}: {
  sessionId: string;
  sessionName: string;
  current: 'groups' | 'placement';
}) {
  return (
    <>
      <nav aria-label="Breadcrumb" className="muted">
        <Link className="link" href={ROUTES.sessions}>
          Sessions
        </Link>{' '}
        /{' '}
        <Link className="link" href={sessionPath(sessionId)}>
          {sessionName}
        </Link>{' '}
        / {current === 'groups' ? 'Groups and rooms' : 'Placement'}
      </nav>
      <nav aria-label="Session pages" className="classes-actions">
        <Button
          variant={current === 'groups' ? 'primary' : 'glass'}
          size="sm"
          href={groupsPath(sessionId)}
          aria-current={current === 'groups' ? 'page' : undefined}
        >
          Groups and rooms
        </Button>
        <Button
          variant={current === 'placement' ? 'primary' : 'glass'}
          size="sm"
          href={placementPath(sessionId)}
          aria-current={current === 'placement' ? 'page' : undefined}
        >
          Placement
        </Button>
      </nav>
    </>
  );
}
