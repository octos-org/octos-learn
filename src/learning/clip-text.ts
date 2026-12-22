/** The first `max` UTF-16 units, never half of a surrogate pair: an unpaired surrogate is refused by the server's JSON
 * parser with the whole request. */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/** On one line, and no longer than `max` before the "…" that marks a cut. */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${cutText(flat, max)}…` : flat;
}
