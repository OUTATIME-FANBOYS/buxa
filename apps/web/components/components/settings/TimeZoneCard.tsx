'use client';

import { useActionState, useEffect, useState } from 'react';
import { CAMP_TIME_ZONE_OPTIONS } from '@buxa/domain';
import { HiddenField, Select } from '@/components/atoms';
import { Button } from '@/components/elements';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { fieldError, idle } from '@buxa/shared';
import { setTimeZoneAction } from '@/actions/camp';
import { NAME_BUTTON, NAME_FORM, SETTINGS_TILE_HEADING } from './styles';

const HELP = 'Changing the time zone changes how days and the 23:00 check-out are counted. Stored times do not change.';

/**
 * Camp time zone. Everyone who can see settings reads the zone. An owner or admin (org:update) also sees a select of the zones
 * the runtime lists, with the current one chosen, and an Update button. The server checks the zone again and writes the audit
 * entry; the camp id travels in a hidden field but is checked against the person's memberships.
 */
export function TimeZoneCard({
  campId,
  currentZone,
  canChange,
}: {
  campId: string;
  currentZone: string;
  canChange: boolean;
}) {
  const [state, formAction, pending] = useActionState(setTimeZoneAction, idle);
  const [zone, setZone] = useState(currentZone);
  const { toast } = useUi();
  const done = state.status === 'success';

  useEffect(() => {
    if (done) {
      toast('Camp time zone saved');
    }
  }, [done, toast]);

  const formMessage = state.status === 'error' && !state.fieldErrors ? state.message : undefined;
  const options = CAMP_TIME_ZONE_OPTIONS.map(option => ({ value: option.zone, label: option.label }));

  return (
    <section className="panel settings-tile" aria-labelledby="camp-timezone-title">
      <h2 id="camp-timezone-title" className={SETTINGS_TILE_HEADING}>
        Camp time zone
      </h2>
      <p className="muted">Camp time zone: {currentZone}</p>
      {canChange ? (
        <>
          <form className={`settings-name ${NAME_FORM}`} action={formAction}>
            <HiddenField name="campId" value={campId} />
            <Select
              label="Camp time zone"
              name="timezone"
              options={options}
              value={zone}
              onChange={value => setZone(value ?? '')}
              error={fieldError(state, 'timezone')}
              isRequired
            />
            <Button type="submit" variant="glass" disabled={pending || zone === currentZone} className={NAME_BUTTON}>
              Update
            </Button>
          </form>
          <p className="muted">{HELP}</p>
          {formMessage && (
            <p className="field-error buxa:text-[length:var(--fs-s)] buxa:text-[var(--crit)]" role="alert">
              {formMessage}
            </p>
          )}
        </>
      ) : (
        <p className="muted">{HELP}</p>
      )}
    </section>
  );
}
