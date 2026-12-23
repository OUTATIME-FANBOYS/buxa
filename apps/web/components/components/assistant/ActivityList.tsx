import { Avatar, Tag } from '@/components/elements';
import type { ActivityView } from './activityRow';

/** The activity, one line each: who, what, where, when and how it ended. */
export function ActivityList({ rows }: { rows: readonly ActivityView[] }) {
  return (
    <ul className="assistant-feed">
      {rows.map((row, i) => (
        <li key={`${row.at}-${i}`}>
          <Avatar user={{ name: row.person }} size={32} />
          <span className="assistant-feed-what">
            {row.title}
            <span className="muted">
              {row.person} · {row.area}
            </span>
          </span>
          <span className="assistant-feed-when muted">{row.when}</span>
          <Tag tone={row.status.tone} glass>
            {row.status.label}
          </Tag>
        </li>
      ))}
    </ul>
  );
}
