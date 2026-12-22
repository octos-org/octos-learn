/**
 * The worksheet prototype is opened on purpose only: /board?worksheet=prototype on a development server, or in a build
 * made with VITE_ENABLE_WORKSHEET_PROTOTYPE=true. Without either, nothing of it runs or asks the server.
 */
export const worksheetPrototypeEnabled = (): boolean =>
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_WORKSHEET_PROTOTYPE === "true";

const PACKS: Record<string, string> = { prototype: "prototype-three" };

/** The worksheet pack this address asks for, if any. */
export function requestedWorksheetPack(search: string): string | undefined {
  if (!worksheetPrototypeEnabled()) return undefined;
  const name = new URLSearchParams(search).get("worksheet");
  return name && Object.hasOwn(PACKS, name) ? PACKS[name] : undefined;
}
