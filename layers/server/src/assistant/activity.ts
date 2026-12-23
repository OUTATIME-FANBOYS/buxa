/** The audit actions the settings list shows. Reads are recorded too, and left out here: there is one per tool call. */
export const ACTIVITY_ACTIONS = [
  'assistant.propose',
  'assistant.apply',
  'assistant.create_session',
  'assistant.change',
  'assistant.confirm',
  'assistant.discard',
  'assistant.undo',
  'assistant.refuse',
  'assistant.settings',
  'assistant.kill_switch',
];
