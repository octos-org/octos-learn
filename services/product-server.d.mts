import type { IncomingMessage, ServerResponse, Server } from "node:http";
import type { ByokOptions } from "./byok/server.mjs";
export interface ProductOptions extends ByokOptions { historyDatabasePath?: string; lessonsDatabasePath?: string;
  coursePacksDir?: string;
  trialDatabasePath?: string;
  trialEnv?: Record<string, string | undefined>;
  supplierFetch?: typeof fetch;
  /** Serves the worksheet prototype's routes. Off unless set. */
  worksheets?: boolean }
export function createProductHandler(options?: ProductOptions): ((request: IncomingMessage, response: ServerResponse) => Promise<boolean>) & { close(): void };
export function createProductServer(options?: ProductOptions): Server;
