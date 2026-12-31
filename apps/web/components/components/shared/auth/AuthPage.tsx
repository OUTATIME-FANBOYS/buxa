import type { ReactNode } from 'react';
import { AuthHero } from './AuthHero';

/** The frame of the sign-in page, for the other pages of an account: the brand panel and one card with one thing to do. */
export function AuthPage({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <main className="auth">
      <AuthHero />
      <div className="auth-card">
        <h1>{title}</h1>
        <p className="muted">{lead}</p>
        {children}
      </div>
    </main>
  );
}
