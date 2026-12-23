import type { IncomingMessage, ServerResponse } from "node:http";
export interface HistoryOptions { octosBaseUrl?: string; databasePath?: string; analysisControlDirectory?: string; sharedStore?: () => unknown;
  /** Serves the worksheet prototype's routes. Off unless set. */
  worksheets?: boolean;
  /** Chance for picking questions; tests give their own, to get the same quiz every time. */
  worksheetRandom?: () => number }
export function createHistoryHandler(options?: HistoryOptions): ((request: IncomingMessage, response: ServerResponse) => Promise<boolean>) & { close(): void };
