'use client';

import type { AssistantSettings } from '@buxa/server/assistant';
import { AssistantSettingsSection } from '@/components/components/assistant';
import { Button } from '@/components/atoms';
import { ROUTES } from '@/config/routes';
import {
  CampNameCard,
  HoldLengthCard,
  SETTINGS_GRID,
  SETTINGS_TILE_HEADING,
  TimeZoneCard,
} from '@/components/components/camp/settings';
import { ArchivedCampsCard, CalendarLinkCard, DangerZone } from '@/components/components/camp';
import type { ArchivedCamp } from '@/actions/camp';

/**
 * The camp the settings are for. `canRename` (org:update) and `canArchive` (org:archive) are the owner and admins; `canDelete`
 * (org:delete) is the owner only. An archived camp shows no camp name card and no danger zone.
 */
export interface SettingsCamp {
  id: string;
  name: string;
  /** The seat hold length in minutes, or null for the default (15). */
  holdMinutes: number | null;
  /** The camp's IANA time zone (orgs.timezone). Everyone who sees settings reads it; org:update changes it. */
  timezone: string;
  canRename: boolean;
  canArchive: boolean;
  canDelete: boolean;
  /** The owner and admins (org:update). Staff and teachers do not see the camp calendar link. */
  canManageFeed: boolean;
  /** A teacher sees a personal calendar link here, for their own assigned classes only. */
  isInstructor: boolean;
  archived: boolean;
}

/**
 * Camp settings: one grid of cards for the camp this person is working in. The person's own settings (name, email, time
 * format, appearance) are on the Profile page, which a link at the top points to. Then the shortcut card, the camp calendar link,
 * archived camps and the danger zone. On a phone every card stacks.
 */
export function Settings({
  camp,
  archivedCamps = [],
  assistant,
}: {
  camp?: SettingsCamp;
  archivedCamps?: readonly ArchivedCamp[];
  /** The assistant's settings, for the people who may change them. */
  assistant?: AssistantSettings | null;
}) {
  return (
    // Settings: every setting is a full-width card, stacked in one column, as Cloudflare's account settings. Cards share
    // .panel, so padding and style match. The page is as wide as the window, not the 1240px page width (forced: .page is
    // unlayered CSS).
    <div className="page settings-page buxa:max-w-none!">
      <header className="page-head">
        <div className="page-title">
          <h1>Settings</h1>
        </div>
        <Button variant="glass" href={ROUTES.account}>
          Your profile
        </Button>
      </header>
      <div className={`settings-grid ${SETTINGS_GRID}`}>
        {camp?.canRename && !camp.archived && <CampNameCard campId={camp.id} currentName={camp.name} />}
        {/* The hold length and the camp time zone sit side by side, each half the width; they stack on a narrow screen. */}
        {camp && (
          <div className="settings-pair">
            {camp.canRename && !camp.archived && <HoldLengthCard campId={camp.id} currentMinutes={camp.holdMinutes} />}
            <TimeZoneCard campId={camp.id} currentZone={camp.timezone} canChange={camp.canRename && !camp.archived} />
          </div>
        )}
        <section className="panel settings-tile">
          <h2 className={SETTINGS_TILE_HEADING}>Keyboard shortcuts</h2>
          <dl className="keys">
            <div>
              <dt>
                <kbd className="kbd">C</kbd>
              </dt>
              <dd>Create a task</dd>
            </div>
            <div>
              <dt>
                <kbd className="kbd">/</kbd> or <kbd className="kbd">⌘K</kbd>
              </dt>
              <dd>Search</dd>
            </div>
            <div>
              <dt>
                <kbd className="kbd">Alt</kbd> <kbd className="kbd">←</kbd> <kbd className="kbd">→</kbd>
              </dt>
              <dd>Move a focused card between columns</dd>
            </div>
            <div>
              <dt>
                <kbd className="kbd">Esc</kbd>
              </dt>
              <dd>Close menus and panels</dd>
            </div>
          </dl>
        </section>
        {camp?.canManageFeed && !camp.archived && <CalendarLinkCard />}
        {camp?.isInstructor && !camp.archived && <CalendarLinkCard own />}
        {assistant && <AssistantSettingsSection settings={assistant} />}
        <ArchivedCampsCard camps={archivedCamps} />
        {(camp?.canArchive || camp?.canDelete) && !camp.archived && (
          <DangerZone campId={camp.id} campName={camp.name} canArchive={camp.canArchive} canDelete={camp.canDelete} />
        )}
      </div>
    </div>
  );
}
