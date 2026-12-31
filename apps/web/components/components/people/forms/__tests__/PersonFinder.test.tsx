import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PersonFinder } from '@/components/components/people/forms';

vi.mock('next/navigation', async original => ({ ...(await original()), useRouter: () => ({ replace: vi.fn() }) }));

describe('PersonFinder', () => {
  it('searches on the page it is given, keeps the query and never submits it as a GET', () => {
    const html = renderToStaticMarkup(<PersonFinder action="/camp/households/h-1" query="Jo" />);
    expect(html).toContain('role="search"');
    expect(html).toContain('method="post"');
    expect(html).toContain('action="/camp/households/h-1"');
    expect(html).toContain('name="q" value="Jo"');
  });
});
