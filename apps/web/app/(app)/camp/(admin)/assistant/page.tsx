import { redirect } from 'next/navigation';
import { ROUTES } from '@/config/routes';

/** The assistant's settings are a section of camp settings. */
export default function Page() {
  redirect(`${ROUTES.settings}#assistant`);
}
