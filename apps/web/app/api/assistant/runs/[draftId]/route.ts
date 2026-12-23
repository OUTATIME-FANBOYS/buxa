import { runProgress, stopRun } from '@buxa/server/composers/assistant/runs';

interface Context {
  params: Promise<{ draftId: string }>;
}

/** GET an applied proposal's progress. The signed-in person only, their own proposals. */
export async function GET(_request: Request, { params }: Context): Promise<Response> {
  return runProgress((await params).draftId);
}

/** POST to stop it before the next step. */
export async function POST(request: Request, { params }: Context): Promise<Response> {
  return stopRun(request, (await params).draftId);
}
