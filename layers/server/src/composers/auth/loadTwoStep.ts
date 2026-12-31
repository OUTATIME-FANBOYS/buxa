import 'server-only';
import { redirect } from 'next/navigation';
import { ROUTES } from '@buxa/shared/config/routes';
import { getSession } from '../../shared/session/index';
import { requestSessionClient } from '../../shared/session/nextClient';
import { owesSecondFactor } from './secondFactor';

/** What the two-step page asks for: a code from the app already set up, or setting one up. Nothing owed goes to `onward`. */
export async function loadTwoStep(onward: string): Promise<'code' | 'enrol'> {
  const session = await getSession();
  const client = await requestSessionClient();
  if (!session || !client) {
    redirect(ROUTES.signIn);
  }
  if (await owesSecondFactor(client)) {
    return 'code';
  }
  if (session.secondStepRequired) {
    return 'enrol';
  }
  redirect(onward);
}
