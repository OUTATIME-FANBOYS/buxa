import { randomUUID } from 'node:crypto';
import type { Actor, Role } from '@buxa/domain';
import { as, CAMP_TZ, ORG, OTHER_ORG, setup } from '../../classes/__tests__/fixtures';
import { createKanbanService } from '../../kanban/KanbanService';
import { InMemoryKanbanRepository } from '../../kanban/InMemoryKanbanRepository';
import { createCampAssistant, type CampAssistant } from '../AssistantService';
import { InMemoryAssistantStore, InMemoryChatStore } from '../InMemoryAssistantStore';
import { FakeAssistantModel, type AssistantModel, type ModelTurn } from '../model';
import type { ModelRequest } from '../requestBuilder';

export { ORG, OTHER_ORG, as };

/** Records every request the model receives, so a test can read exactly what would have gone to a provider. */
export class RecordingModel implements AssistantModel {
  readonly requests: ModelRequest[] = [];
  constructor(private readonly inner: AssistantModel = new FakeAssistantModel()) {}

  async respond(request: ModelRequest): Promise<ModelTurn> {
    this.requests.push(structuredClone(request));

    return this.inner.respond(request);
  }
}

/** A JSON directive the fake model turns into one tool call. Tests use it to say exactly which tool the person asked for. */
export function ask(tool: string, args: Record<string, unknown>, prefix = 'Please do this:'): string {
  return `${prefix}\n\`\`\`json\n${JSON.stringify({ tool, args })}\n\`\`\``;
}

/** A test-only signing key for page cursors. Real keys come from ASSISTANT_CURSOR_KEY and are never written in code. */
export const TEST_CURSOR_KEY = 'test-only-cursor-key-0123456789abcdefghijkl';

/** `inner` stands in for the model when a test needs a reply the fake one does not give. */
export function world(inner?: AssistantModel) {
  const classStore = setup();
  const kanbanRepo = new InMemoryKanbanRepository();
  const kanban = createKanbanService({ repo: kanbanRepo });
  const store = new InMemoryAssistantStore();
  const model = new RecordingModel(inner);
  const chats = new InMemoryChatStore();
  const clock = { at: new Date('2027-07-01T09:00:00Z') };
  /** The camp's camper and household names, which a test fills. */
  const knownNames: string[] = [];
  const assistant: CampAssistant = createCampAssistant({
    classes: classStore.service,
    kanban,
    model,
    drafts: store,
    chats,
    killSwitch: store,
    audit: store,
    now: () => clock.at,
    newId: () => randomUUID(),
    cursorKey: TEST_CURSOR_KEY,
    timezoneOf: () => Promise.resolve(CAMP_TZ),
    knownNames: () => Promise.resolve([...knownNames]),
    // The in-memory repositories cannot roll back; the transaction is tested on Postgres.
    atomically: (_caller, work) => work(),
  });

  /** An actor in the camp, registered with the kanban repository under the same role the screen would see. */
  const actorFor = (role: Role | 'teacher', userId = `user-${role}`): Actor => {
    const actor = as(role, ORG, userId);
    kanbanRepo.addMember(ORG, actor.userId, actor.role);

    return actor;
  };

  return {
    classes: classStore.service,
    classRepo: classStore.repo,
    kanban,
    kanbanRepo,
    store,
    model,
    clock,
    knownNames,
    chats,
    assistant,
    actorFor,
  };
}

export type World = ReturnType<typeof world>;

/** Turns the camp's kill switch on as the owner, as the owner would from settings. */
export async function turnOn(w: World, owner: Actor = w.actorFor('owner')): Promise<void> {
  await w.assistant.setEnabled(owner, true);
  // Changing existing records is off by default; the tests of those tools switch it on, without an audit row of its own.
  await w.store.setSwitches(
    { userId: owner.userId, orgId: owner.orgId },
    { 'sessions.change': true, 'groups.change': true, 'projects.change': true },
  );
}
