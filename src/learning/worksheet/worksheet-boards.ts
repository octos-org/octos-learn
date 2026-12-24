import { getSelectedProfileId, getToken } from "@/api/client";
import { isDeletedBoard } from "../deleted-boards";
import { DeviceHistoryQueue } from "../history/device-queue";
import { signedInAccount } from "../history/signed-in-account";
import { listWorksheetSessions } from "../learning-session-store";
import { sessionTimestamp } from "../learning-session-sync";
import { openWorksheetApi } from "./worksheet-api";
import { worksheetPrototypeEnabled } from "./worksheet-entry";

/** The most the service lists. */
const LISTED = 200;

/**
 * Puts the account's boards that hold a worksheet, from any device, on this device's list. For the lists of boards: a
 * board being opened never waits for this. Nothing is asked while the prototype is off, or before this device knows whose
 * list it is, and a failure changes nothing.
 */
export async function findWorksheetBoards(connect = openWorksheetApi, protectedId?: (id: string) => boolean): Promise<void> {
  const token = getToken();
  if (!worksheetPrototypeEnabled() || !token || !getSelectedProfileId()) return;
  const { check } = signedInAccount();
  const api = await connect(token);
  check(api.owner);
  const { boards } = await api.boards();
  check(api.owner);
  const deleted = new Set(await new DeviceHistoryQueue().deletedSessionIds(api.owner).catch(() => []));
  check(api.owner);
  listWorksheetSessions(boards.filter(({ session_id: id }) => !deleted.has(id) && !isDeletedBoard(api.owner, id)).map(({ session_id: id, title }) =>
    ({ id, status: "paused", title, createdAt: sessionTimestamp(id), updatedAt: sessionTimestamp(id) })), boards.length < LISTED, protectedId, api.owner);
}
