/**
 * What the camp lets the assistant do in each area. Reading and creating are on until switched off; changing existing records is
 * off until switched on. Nothing deletes.
 */

export const AREAS = ['sessions', 'placement', 'groups', 'attendance', 'projects', 'people', 'reports'] as const;
export type Area = (typeof AREAS)[number];
export const OPERATIONS = ['read', 'create', 'change'] as const;
export type Operation = (typeof OPERATIONS)[number];

export type Switches = Partial<Record<`${Area}.${Operation}`, boolean>>;

/** The operations each area has a tool for. */
export const AREA_OPERATIONS: Record<Area, readonly Operation[]> = {
  sessions: ['read', 'create', 'change'],
  placement: ['read', 'create'],
  groups: ['read', 'create', 'change'],
  attendance: ['read'],
  projects: ['read', 'create', 'change'],
  people: ['read'],
  reports: ['read'],
};

export const isOn = (switches: Switches, area: Area, operation: Operation): boolean =>
  switches[`${area}.${operation}`] ?? operation !== 'change';

/** Only known switches with true or false, from anything the browser or the database holds. */
export function cleanSwitches(value: unknown): Switches {
  const given = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

  return Object.fromEntries(
    AREAS.flatMap(area => AREA_OPERATIONS[area].map(operation => `${area}.${operation}`))
      .filter(key => typeof given[key] === 'boolean')
      .map(key => [key, given[key]]),
  );
}
