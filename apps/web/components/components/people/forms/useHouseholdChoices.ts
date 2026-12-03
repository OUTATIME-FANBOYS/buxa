'use client';

import { useEffect, useState } from 'react';
import type { HouseholdChoice } from '@buxa/shared';
import { loadHouseholdChoicesAction } from '@/actions/people';

/** The camp's households for a pop-up: loading until they arrive, then ready, or failed when the server refused. */
export type HouseholdLoad =
  { status: 'loading' } | { status: 'ready'; choices: readonly HouseholdChoice[] } | { status: 'failed' };

/**
 * Loads the household list when the calling component mounts. The Add and Edit person pop-ups mount their form only while open, so the
 * list is fetched when a pop-up opens, not when the People page loads, and a new open always shows the current households.
 */
export function useHouseholdChoices(): HouseholdLoad {
  const [load, setLoad] = useState<HouseholdLoad>({ status: 'loading' });
  useEffect(() => {
    let current = true;
    loadHouseholdChoicesAction().then(
      choices => {
        if (current) {
          setLoad({ status: 'ready', choices });
        }
      },
      () => {
        if (current) {
          setLoad({ status: 'failed' });
        }
      },
    );

    return () => {
      current = false;
    };
  }, []);

  return load;
}
