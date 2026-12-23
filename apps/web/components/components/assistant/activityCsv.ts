import { BYTE_ORDER_MARK, encodeCsv } from '@buxa/shared';
import type { ActivityView } from './activityRow';

/** The activity as a CSV file. Cells a spreadsheet would run as a formula are written as text. */
export function activityCsv(rows: readonly ActivityView[]): string {
  return (
    BYTE_ORDER_MARK +
    encodeCsv([
      ['Time (UTC)', 'Person', 'What happened', 'Area', 'Result'],
      ...rows.map(row => [row.at, row.person, row.title, row.area, row.status.label]),
    ])
  );
}
