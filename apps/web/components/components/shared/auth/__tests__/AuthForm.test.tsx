import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AuthForm } from '@/components/components/shared/auth';
import { settle } from '@buxa/domain';

vi.mock('@buxa/server/composers/shared/auth/signIn', () => ({ signIn: () => settle(() => ({ status: 'idle' })) }));
vi.mock('@buxa/server/composers/shared/auth/signUp', () => ({ signUp: () => settle(() => ({ status: 'idle' })) }));

describe('AuthForm', () => {
  it('signs in with an email and password only', () => {
    const html = renderToStaticMarkup(<AuthForm mode="in" next="/camp" />);
    expect(html).toMatch(/<label[^>]*>Email<\/label>/);
    expect(html).toMatch(/<label[^>]*>Password<\/label>/);
    expect(html).not.toMatch(/<label[^>]*>Name<\/label>/);
    expect(html).toContain('current-password');
    expect(html).toContain('>Sign in</button>');
  });
  it('creates an account with a name too', () => {
    const html = renderToStaticMarkup(<AuthForm mode="up" next="/camp" />);
    expect(html).toMatch(/<label[^>]*>Name<\/label>/);
    expect(html).toContain('>Create account</button>');
  });
});
