import type { Project, Task } from '@buxa/shared';
import { type MenuItem } from '@/components/components';
import type { TaskCommands } from '@buxa/middleware/hooks/hooks';

/** The ⋯ menu for a task card. Read-only members only get "Open". */
export function taskMenuItems(t: Task, project: Project, readOnly: boolean, cmd: TaskCommands): (MenuItem | false)[] {
  if (readOnly) {
    return [{ label: 'Open', icon: 'edit', onSelect: () => cmd.open(t) }];
  }

  return [
    { label: 'Open', icon: 'edit', onSelect: () => cmd.open(t) },
    { label: 'Duplicate', icon: 'copy', onSelect: () => void cmd.duplicate(t) },
    ...project.columns
      .filter(c => c.id !== t.columnId)
      .map(c => ({ label: `Move to ${c.name}`, icon: 'arrowRight', onSelect: () => void cmd.moveTo(t, c) })),
    { label: t.archived ? 'Restore' : 'Archive', icon: 'archive', onSelect: () => void cmd.toggleArchive(t) },
    { label: 'Delete', icon: 'trash', danger: true, onSelect: () => void cmd.remove(t) },
  ];
}
