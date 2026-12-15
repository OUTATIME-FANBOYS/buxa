import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AutoPlacementRow } from '@buxa/shared';
import { NothingFits } from '../NothingFits';

const row = (personId: string, name: string, reason: AutoPlacementRow['reason']): AutoPlacementRow => ({
  personId,
  name,
  groupId: null,
  groupName: null,
  roomId: null,
  roomName: null,
  ready: false,
  message: 'why',
  reason,
});

describe('NothingFits', () => {
  it('gives one card per reason, with its count, and not one per camper', () => {
    const html = renderToStaticMarkup(
      <NothingFits
        groupsHref="/camp/sessions/s1/groups"
        rows={[row('a', 'Ada', 'no-group'), row('b', 'Ben', 'no-group'), row('c', 'Cy', 'ratio')]}
      />,
    );

    expect(html.match(/nothing-fits__card/g)).toHaveLength(2);
    expect(html).toContain('2 campers');
    expect(html).toContain('1 camper');
    expect(html).toContain('Are outside every group');
    expect(html).toContain('Would fit, but no staff yet');
  });

  it('offers the action that fixes each reason, linked to the groups page', () => {
    const html = renderToStaticMarkup(
      <NothingFits groupsHref="/camp/sessions/s1/groups" rows={[row('a', 'Ada', 'age'), row('c', 'Cy', 'ratio')]} />,
    );

    expect(html).toContain('Set up groups');
    expect(html).toContain('Add staff');
    expect(html).toContain('href="/camp/sessions/s1/groups"');
  });

  it('lists the names behind each count', () => {
    const html = renderToStaticMarkup(
      <NothingFits groupsHref="/g" rows={[row('a', 'Ada Lovelace', 'space'), row('b', 'Ben', 'space')]} />,
    );

    expect(html).toContain('Ada Lovelace');
    expect(html).toContain('Ben');
    expect(html).toContain('Show the 2 campers');
  });
});
