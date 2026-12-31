/*
 * Feature flags for work that is built but not yet switched on. One place, so the flag is easy to find and to audit.
 *
 * The instructor portal (1.x) is OFF by default. It is switched on by one environment variable, BUXA_INSTRUCTOR_PORTAL=on, and
 * must not be set anywhere until the privacy and safeguarding review in docs/ROLES.md (the release gate) has passed. Anything other
 * than exactly "on" leaves the portal off.
 */

export const INSTRUCTOR_PORTAL_ENV = 'BUXA_INSTRUCTOR_PORTAL';

/** True only when the flag is exactly "on". Unset, empty, "off" and "1" all leave the portal off. */
export function isInstructorPortalOn(value: string | undefined): boolean {
  return value === 'on';
}

/** The portal's switch, read on the server. Off unless the environment sets it to "on". */
export const instructorPortalOn = (): boolean => isInstructorPortalOn(process.env[INSTRUCTOR_PORTAL_ENV]);

/*
 * The agent screens (#507) are design screens on sample data: nothing runs and nothing is saved. OFF unless exactly "on", so no
 * camp sees them by accident.
 */

export const AGENT_SCREENS_ENV = 'BUXA_AGENT_SCREENS';

export const agentScreensOn = (): boolean => process.env[AGENT_SCREENS_ENV] === 'on';
