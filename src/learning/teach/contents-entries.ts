import type { CanonicalEvent } from "octos-lesson-language";
import { tr } from "@/i18n";
import { lessonCards } from "./lesson-cards";

/** One card of a learner lesson, as the contents list names it; it plays from its first beat. */
export interface ContentsEntry { beatId: string; beatIds: string[]; label: string }

const SNIPPET = 28;

/**
 * The lesson's cards in order. A card is named by its title when the page
 * knows it (the learner's own draft), else by the first words said on it.
 */
export function lessonContents(events: CanonicalEvent[], titleOf?: (cardKey: string) => string | undefined): ContentsEntry[] {
  return lessonCards(events).flatMap((card, index) => {
    const said = card.said;
    const label = titleOf?.(card.key) || (said.length > SNIPPET ? `${said.slice(0, SNIPPET)}…` : said) || tr("卡片 {{v0}}", { v0: index + 1 });
    return card.beatIds.length ? [{ beatId: card.beatIds[0]!, beatIds: card.beatIds, label }] : [];
  });
}
