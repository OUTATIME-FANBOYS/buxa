import { Icon } from '@/components/atoms';
import { Menu } from '@/components/components/shared';
import { rosterCsvPath, rosterPrintPath } from '@/config/routes';

/**
 * The Roster menu in a session's groups and rooms header: Print roster and Export CSV. Both open the existing roster pages, which
 * apply the access rules themselves, so the menu only links to them.
 */
export function RosterMenu({ sessionId }: { sessionId: string }) {
  return (
    <Menu
      label="Roster"
      iconOnly={false}
      triggerVariant="secondary"
      triggerSize="header"
      align="end"
      trigger={
        <>
          <Icon name="print" size={16} />
          Roster
          <Icon name="down" size={14} />
        </>
      }
      items={[
        { label: 'Print roster…', icon: 'print', href: rosterPrintPath(sessionId) },
        { label: 'Export CSV…', icon: 'download', href: rosterCsvPath(sessionId) },
      ]}
    />
  );
}
