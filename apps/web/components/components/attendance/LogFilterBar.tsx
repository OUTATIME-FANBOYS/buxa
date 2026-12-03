'use client';

import type { PersonSummary } from '@buxa/contracts';
import type { LogFilterChoices } from '@buxa/shared';
import { ROUTES } from '@/config/routes';
import { AddFilterBar, type FilterValues } from '@/components/components/shared/filters';
import { logFilterKinds } from './logFilterKinds';

/**
 * The attendance log's filters, as the "Add filter" bar. The kinds are built here, on the client, because they hold functions;
 * the page passes only plain data (the people, the choices and the applied values from the address).
 */
export function LogFilterBar({
  values,
  people,
  choices,
}: {
  values: FilterValues;
  people: readonly PersonSummary[];
  choices: LogFilterChoices;
}) {
  return <AddFilterBar action={ROUTES.attendance} kinds={logFilterKinds(people, choices)} values={values} />;
}
