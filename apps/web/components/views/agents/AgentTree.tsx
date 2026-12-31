import { Tag, type TagTone } from '@/components/elements';
import { TEAMS, type AgentState } from './sample';

const STATE: Record<AgentState, { label: string; tone: TagTone }> = {
  ready: { label: 'Ready', tone: 'neutral' },
  waiting: { label: 'Waiting for a person', tone: 'warning' },
  done: { label: 'Drafted', tone: 'success' },
  problem: { label: 'Clash found', tone: 'danger' },
};

/** How a request is routed: in once, to one team by its kind, then to an agent. Each agent says why it runs. */
export function AgentTree() {
  return (
    <div className="agent-tree">
      <p className="agent-node agent-root">
        <strong>Incoming email</strong>
        <span className="muted">Sorted by what it asks for</span>
      </p>
      <ul className="agent-teams" aria-label="Teams">
        {TEAMS.map(team => (
          <li key={team.name}>
            <p className="agent-node">
              <strong>{team.name}</strong>
              <span className="muted">{team.handles}</span>
            </p>
            <ul className="agent-leaves" aria-label={`${team.name} agents`}>
              {team.agents.map(agent => (
                <li key={agent.name} className="agent-node">
                  <strong>{agent.name}</strong>
                  <span className="muted">{agent.trigger}</span>
                  <Tag tone={STATE[agent.state].tone}>{STATE[agent.state].label}</Tag>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
