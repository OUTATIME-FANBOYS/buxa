'use server';

import { isUuid } from '@buxa/domain';
import type { PlacementLine } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import { currentActor } from '../../admin/people/camp';
import { NO_CAMP } from '../../admin/people/failures';
import { registrationFailure } from './failures';

/** The placement a family would get for their choices, or the reason it cannot be shown. */
export type PlacementPreview = { ok: true; lines: PlacementLine[] } | { ok: false; message: string };

/**
 * Where each chosen child would go, before the family records it. The same rule the submit runs (the service's planRegistration), so
 * the preview and the submission cannot disagree. Read-only: nothing is held or written. Needs the same access as submitting.
 */
export async function previewPlacementAction(formId: string, picks: unknown): Promise<PlacementPreview> {
  const actor = await currentActor();
  if (!actor) {
    return { ok: false, message: NO_CAMP };
  }
  if (!isUuid(formId)) {
    return { ok: false, message: 'That form no longer exists.' };
  }
  try {
    const lines = await getRuntime().services.registration.previewPlacement(actor, formId, picks);

    return { ok: true, lines };
  } catch (error) {
    const state = registrationFailure(error, 'Could not show where the children would go.');

    return {
      ok: false,
      message: state.status === 'error' ? state.message : 'Could not show where the children would go.',
    };
  }
}
