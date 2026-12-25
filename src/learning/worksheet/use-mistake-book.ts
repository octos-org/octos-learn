import { useEffect, useState } from "react";
import { getSelectedProfileId, getToken } from "@/api/client";
import { tr } from "@/i18n";
import { useSelectedProfile, useSignedInToken } from "../history/use-signed-in-token";
import { openWorksheetApi, type MistakeBookData } from "./worksheet-api";
import { worksheetPrototypeEnabled, type QuizChoice } from "./worksheet-entry";

export const worksheetTopicLabel = (id: QuizChoice["topic"] | "arithmetic"): string => ({
  arithmetic: tr("口算"), mixed: tr("综合"), intervals: tr("间隔与植树"), queues: tr("排队与重叠"), equalizing: tr("移多补少"),
  patterns: tr("找规律"), substitution: tr("代换与倒推"), reasoning: tr("巧算与推理"), geometry: tr("图形与空间"),
})[id];

export type BookIdentity = { token: string; owner: string };
export const isCurrentBook = ({ token, owner }: BookIdentity) => getToken() === token && getSelectedProfileId() === owner;

// Only mounted while the dialog or book is visible. An old account's
// response must disappear on the render that observes the new account.
export function useMistakeBook() {
  const token = useSignedInToken(), profile = useSelectedProfile();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ token: string; profile: string | null; attempt: number; identity?: BookIdentity; data: MistakeBookData | null }>();
  const enabled = worksheetPrototypeEnabled() && !!token;
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void openWorksheetApi(token).then(async api => {
      if (!active || getToken() !== token || getSelectedProfileId() !== profile) return;
      if (profile && api.owner !== profile) throw new Error("Worksheet account changed");
      const data = await api.mistakes();
      if (active) setResult({ token, profile, attempt, identity: { token, owner: api.owner }, data });
    }).catch(() => {
      if (active) setResult({ token, profile, attempt, data: null });
    });
    return () => { active = false; };
  }, [enabled, token, profile, attempt]);
  const data = !enabled ? null : result?.token === token && result.profile === profile && result.attempt === attempt ? result.data : undefined;
  return { data, identity: data && profile ? result?.identity : undefined, retry: () => setAttempt(n => n + 1) };
}
