import type { Resource } from '@buxa/contracts';
import { Empty } from '@/components/components/shared';
import { EditPoolButton } from './PoolDialogButtons';

/** The camp's resources and how many units each has. Each row opens the edit dialog. */
export function PoolsTable({ pools }: { pools: readonly Resource[] }) {
  if (pools.length === 0) {
    return (
      <Empty
        icon="package"
        title="No resources yet"
        body="Add the things that can clash, such as canoes, rooms or kiln slots."
      />
    );
  }

  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="sr-only">Resources and their units</caption>
        <thead>
          <tr>
            <th scope="col">Resource</th>
            <th scope="col">Units</th>
            <th scope="col">Notes</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {pools.map(pool => (
            <tr key={pool.id}>
              <td>{pool.name}</td>
              <td>{pool.units}</td>
              <td>{pool.notes ?? <span className="muted">None</span>}</td>
              <td>
                <EditPoolButton pool={{ id: pool.id, name: pool.name, units: pool.units, notes: pool.notes ?? null }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
