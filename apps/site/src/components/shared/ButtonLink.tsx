import Link from 'next/link';

interface ButtonLinkProps {
  link?: { label?: string | null; href?: string | null };
  secondary?: boolean;
}

/** A call to action from the CMS. It renders nothing until both its text and its address are filled in. */
export function ButtonLink({ link, secondary = false }: ButtonLinkProps) {
  if (!link?.label || !link.href) {
    return null;
  }

  return (
    <Link href={link.href} className={secondary ? 'button button-secondary' : 'button'}>
      {link.label}
    </Link>
  );
}
