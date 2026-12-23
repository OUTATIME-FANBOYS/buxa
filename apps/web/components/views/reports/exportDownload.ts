import { staffReportResponse } from '@buxa/server/composers/index.server';

/** The staff report CSV's answer. Routes reach composers through this screens-layer function. */
export const staffReportDownload = (url: string): Promise<Response> => staffReportResponse(url);
