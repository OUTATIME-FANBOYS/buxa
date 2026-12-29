import Link from 'next/link';

import { BrandMark } from './BrandMark';

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="site-brand">
          <BrandMark />
          Buxa
        </Link>
        <nav aria-label="Main" className="site-nav">
          <Link href="/">Home</Link>
          <Link href="/pricing">Pricing</Link>
        </nav>
      </div>
    </header>
  );
}
