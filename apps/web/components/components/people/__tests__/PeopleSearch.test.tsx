import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PeopleSearch } from '@/components/components/people';

vi.mock('next/navigation', async original => ({ ...(await original()), useRouter: () => ({ replace: vi.fn() }) }));

describe('PeopleSearch', () => {
  it('is a bookmarkable GET search with the current name and role kept in the fields', () => {
    const html = renderToStaticMarkup(<PeopleSearch params={{ q: 'Lee', role: 'camper', page: 1 }} />);
    expect(html).toContain('role="search"');
    expect(html).toContain('action="/camp/people"');
    expect(html).toContain('action="/camp/people"');
    expect(html).toContain('name="q" value="Lee"');
    expect(html).toMatch(/<option value="camper" selected="">/);
    expect(html).toContain('<option value="">All roles</option>');
  });
});
