import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { LessonText } from "@/learning/oll/lesson-text";
import "./trial-access.css";

const TrialLesson = lazy(() => import("./trial-lesson"));

interface TrialStatus {
  enabled: boolean;
  active: boolean;
  remainingCredits: number;
  dailyCapReached: boolean;
  error?: string;
}
interface Result {
  title?: string;
  steps?: string[];
  feedback?: string;
}

async function trial<T>(action: string, body?: Record<string, string>): Promise<T> {
  const response = await fetch(`/api/trial/${action}`, {
    credentials: "same-origin", cache: "no-store", redirect: "error",
    ...(body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function message(error: string) {
  switch (error) {
    case "expired": return tr("体验码已过期，请换一个。");
    case "invalid": return tr("体验码无效，请检查后再试。");
    case "exhausted": return tr("体验次数已用完，仍可免费试听精品课。");
    case "rate_limit": return tr("尝试次数过多，请稍后再试。");
    case "daily_cap": return tr("今天的免费体验名额已满，请明天再来。");
    case "disabled": return tr("体验码暂未开放，仍可免费试听精品课。");
    default: return tr("暂时无法完成，请稍后再试。");
  }
}

export function TrialAccess({ open, onOpenChange, loginRedirect, board = false }: {
  open: boolean; onOpenChange: (open: boolean) => void; board?: boolean; loginRedirect?: string;
}) {
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<TrialStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [grading, setGrading] = useState(false);
  const [result, setResult] = useState<Result>();
  const [step, setStep] = useState(0);
  const version = useRef(0);
  useEffect(() => {
    // Playing a reviewed lesson needs no trial service. Check its status
    // only when the learner explicitly opens the question dialog.
    if (board && !open) return;
    const current = ++version.current;
    void trial<TrialStatus>("status").then(value => {
      if (current === version.current) setStatus(value);
    }).catch(() => {
      if (current === version.current) setStatus(undefined);
    });
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [board, open]);

  async function submit(action: "redeem" | "clear" | "grade" | "lesson", data: Record<string, string>) {
    if (busy) return;
    ++version.current;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      if (action === "redeem" || action === "clear") {
        setStatus(await trial<TrialStatus>(action, data));
      } else {
        setStep(0);
        setResult(await trial<Result>(action, { ...data, locale: locale === "zh-CN" ? locale : "en" }));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "unavailable");
    } finally {
      if (action === "grade" || action === "lesson") {
        setStatus(await trial<TrialStatus>("status").catch(() => undefined));
      }
      setBusy(false);
    }
  }
  const badge = status?.active ? tr("剩余 {{count}} 次", { count: status.remainingCredits }) : "";
  const issue = error || (status?.enabled === false ? "disabled" : status?.dailyCapReached ? "daily_cap" : status?.error);
  return <>
    <button type="button" className="trial-trigger" onClick={() => onOpenChange(true)}>
      {badge || (board ? tr("问老师") : tr("输入体验码"))}
    </button>
    {open && createPortal(<dialog ref={dialog} className="trial-dialog" aria-labelledby="trial-heading"
      onCancel={() => onOpenChange(false)}>
      <button className="trial-close" type="button" aria-label={tr("关闭")} onClick={() => onOpenChange(false)}><X size={20}/></button>
      <h2 id="trial-heading">{status?.active ? tr("向 AI 老师提问") : tr("输入体验码免费试用")}</h2>
      {status?.active && <strong>{badge}</strong>}
      {!status?.active && status?.enabled !== false && !status?.dailyCapReached &&
        <form onSubmit={event => {
          event.preventDefault();
          void submit("redeem", { code: String(new FormData(event.currentTarget).get("code")) });
        }}>
          <input name="code" required maxLength={80} autoComplete="off" spellCheck={false}
            placeholder={tr("输入体验码")} aria-label={tr("输入体验码")} />
          <button disabled={busy}>{tr("立即兑换")}</button>
        </form>}
      {status?.active && !status.dailyCapReached && <form onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void submit(grading ? "grade" : "lesson", {
          question: String(fields.get("question")), ...(grading && { answer: String(fields.get("answer")) }),
        });
      }}>
        <label><input type="checkbox" checked={grading} disabled={busy} onChange={event => {
          setGrading(event.target.checked);
          setResult(undefined);
        }} /> {tr("分析解题思路")}</label>
        <textarea name="question" required maxLength={600} placeholder={tr("写下你的问题")} aria-label={tr("写下你的问题")} />
        {grading && <input name="answer" required maxLength={300} placeholder={tr("你的答案")} aria-label={tr("你的答案")} />}
        <small>{tr("每次请求扣 1 次，发送后即使失败也会计次。")}</small>
        <button disabled={busy}>{grading ? tr("获取参考反馈") : tr("生成小课")}</button>
      </form>}
      {busy && <p role="status">{tr("请稍候…")}</p>}
      {result && <section aria-live="polite">
        {result.steps && <>
          <h3>{result.title}</h3>
          {result.title && <Suspense fallback={null}>
            <TrialLesson title={result.title} steps={result.steps} language={locale} />
          </Suspense>}
          <LessonText text={result.steps[step]} />
          <div className="trial-steps">
            <button disabled={!step} onClick={() => setStep(step - 1)}>{tr("上一步")}</button>
            {step + 1} / {result.steps.length}
            <button disabled={step === result.steps.length - 1} onClick={() => setStep(step + 1)}>{tr("下一步")}</button>
          </div>
        </>}
        {result.feedback && <>
          <h3>{tr("AI 参考反馈")}</h3>
          <LessonText text={result.feedback} />
        </>}
      </section>}
      {issue && <p role="status">{message(issue)}</p>}
      <footer>
        <Link to={loginRedirect ? `/login?redirect=${encodeURIComponent(loginRedirect)}` : "/login"}>{tr("登录账号")}</Link>
        <Link to="/settings?tab=llm">{tr("高级：自带 API Key")}</Link>
        {(status?.active || status?.error) && <button disabled={busy} onClick={() => void submit("clear", {})}>{tr("退出体验")}</button>}
      </footer>
    </dialog>, document.body)}
  </>;
}
