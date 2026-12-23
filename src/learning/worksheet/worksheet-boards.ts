import { getToken } from "@/api/client";
import { openWorksheetApi, WorksheetRequestError } from "./worksheet-api";
import { worksheetPrototypeEnabled } from "./worksheet-entry";

/**
 * The account's boards that hold a worksheet, from any device. None while the prototype is off, here or in the service.
 * Any other failure is thrown: a list that may be incomplete must not be taken for the whole.
 */
export async function listWorksheetBoards(): Promise<{ session_id: string; title: string }[]> {
  if (!worksheetPrototypeEnabled()) return [];
  const token = getToken();
  if (!token) return [];
  try { return (await (await openWorksheetApi(token)).boards()).boards; }
  catch (error) {
    if (error instanceof WorksheetRequestError && error.status === 404) return [];
    throw error;
  }
}
