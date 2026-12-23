import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { Backpack } from "lucide-react";
import { LearnerProfileForm } from "@/learning/learner-profile/learner-profile-form";
import { worksheetPrototypeEnabled } from "@/learning/worksheet/worksheet-entry";
import { useLearnerProfile } from "@/learning/learner-profile/use-learner-profile";

export function LearnerProfileTab() {
  useLocale();
  const { account, phase, view, save, reload } = useLearnerProfile();
  return (
    <section className="glass-section p-5">
      <div className="flex items-start gap-3">
        <div className="workbench-icon-tile flex h-10 w-10 shrink-0 items-center justify-center"><Backpack size={18} /></div>
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-text-strong">{tr("学生档案")}</h3>
          <p className="mt-1 text-sm text-muted">{tr("告诉老师你在读几年级、喜欢什么，讲解和题目就会更合适。随时可以改。")}</p>
        </div>
      </div>
      {phase === "ready" ? <LearnerProfileForm account={account} view={view} save={save} counts={worksheetPrototypeEnabled()} />
        : phase === "loading" ? <p role="status" className="mt-4 text-sm text-muted">{tr("正在打开学生档案…")}</p>
          : <div className="mt-4 text-sm"><p role="alert" className="text-muted">{tr("暂时读不到学生档案，请检查网络后重试。")}</p>
            <button type="button" className="workbench-button mt-3 px-4" onClick={reload}>{tr("重试")}</button></div>}
    </section>
  );
}
