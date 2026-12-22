import type { AssistantSettings } from '@buxa/server/assistant';
import { PageHeader } from '@/components/components';
import { Tag } from '@/components/elements';
import { AssistantSettingsForm } from '@/components/components/assistant';

const CAPABILITIES = [
  ['Read sessions, classes and schedules', 'Everyone allowed above', 'No', 'On'],
  ['Create sessions and classes', 'Admins', 'Always asks', 'On'],
  ['Change or delete sessions and classes', 'Nobody', 'Always asks', 'Off'],
  ['Read child details', 'Nobody', '', 'Off'],
  ['Message parents', 'Nobody', 'Always asks', 'Off'],
] as const;

const ACTION: Record<string, string> = {
  'assistant.create_session': 'Create',
  'assistant.discard': 'Discard',
  'assistant.undo': 'Undo',
  'assistant.apply': 'Apply changes',
};
const RESULT: Record<string, string> = {
  created: 'Created',
  discarded: 'Discarded',
  undone: 'Undone',
  refused: 'Refused',
  superseded: 'Replaced',
};

/** The assistant settings page: provider state, who can use it, what it can do, and recent activity. */
export function AssistantPage({ settings }: { settings: AssistantSettings }) {
  return (
    <div className="page">
      <PageHeader title="Assistant" />
      <div className="row">
        {settings.connected ? (
          <Tag tone="success">Connected</Tag>
        ) : (
          <Tag tone="warning">No model provider connected</Tag>
        )}
      </div>
      <AssistantSettingsForm enabled={settings.enabled} roles={settings.roles} isOwner={settings.isOwner} />
      <h2>What it can do</h2>
      <table className="table">
        <thead>
          <tr>
            <th>What it can do</th>
            <th>Who</th>
            <th>Confirmation</th>
            <th>State</th>
          </tr>
        </thead>
        <tbody>
          {CAPABILITIES.map(([what, who, confirmation, state]) => (
            <tr key={what}>
              <td>{what}</td>
              <td>{who}</td>
              <td>{confirmation || 'Not available'}</td>
              <td>{state}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Recent assistant activity</h2>
      {settings.activity.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Person</th>
              <th>Action</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {settings.activity.map((row, i) => (
              <tr key={i}>
                <td>{new Date(row.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td>{row.person}</td>
                <td>{ACTION[row.action] ?? row.action}</td>
                <td>{RESULT[row.result] ?? row.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted">
        The assistant sees only what the person can see. Creating needs a confirmation, every action is recorded, and
        task text that mentions children is never sent to the model.
      </p>
    </div>
  );
}
