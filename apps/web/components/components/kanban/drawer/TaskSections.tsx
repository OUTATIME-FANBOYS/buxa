import type { Task } from '@buxa/shared';
import { AttachmentsPlaceholder } from './AttachmentsPlaceholder';
import { Discussion } from './Discussion';
import { SubtaskList } from './SubtaskList';

interface TaskSectionsProps {
  task: Task;
  ro: boolean;
  members: { id: string; name: string }[];
  userById: (id?: string | null) => { name: string } | undefined;
}

/** Everything below the properties of a saved task. */
export function TaskSections({ task, ro, members, userById }: TaskSectionsProps) {
  return (
    <>
      <SubtaskList task={task} ro={ro} />
      <Discussion task={task} ro={ro} members={members} userById={userById} />
      <AttachmentsPlaceholder />
    </>
  );
}
