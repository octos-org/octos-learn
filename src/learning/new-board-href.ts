const MAX_DRAFT_LENGTH = 2048;

function validatedDraft(value?: string | null): string | undefined {
  const draft = value?.trim();
  return draft && draft.length <= MAX_DRAFT_LENGTH ? draft : undefined;
}

export function readNewBoardDraft(search: string): string | undefined {
  return validatedDraft(new URLSearchParams(search).get("draft"));
}

/** A new board; a draft only fills its input box and is never sent by itself. */
export function newBoardHref(text?: string): string {
  const q = new URLSearchParams({ "new-board": "1" });
  const draft = validatedDraft(text);
  if (draft) q.set("draft", draft);
  return `/board?${q}`;
}
