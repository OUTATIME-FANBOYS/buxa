import { getHomeData } from '@buxa/server/composers/home/getHomeData';
import type { Session } from '@buxa/server/shared/auth/session';

/** The signed-in person's home data, loaded on the server (getHomeData chooses the shape for their landing). */
export const loadHomeData = (session: Session) => getHomeData(session);
