// The round screen (plan §5.2): the game fills the screen; the fact sits on a
// torn paper strip, the answer on a sticky note, progress is a strip of
// notches, the streak an ink splash and the score ink drops. At the end the
// game's final scene plays for a moment before the results card (§5.1). In
// body mode (§7.6) the child answers by moving toward a side, in front of the
// camera.

import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { loadSoundSettings, saveSoundSettings, type RoundAudio, type SoundSettings } from "../audio/arcade-audio";
import { createRoundAudio } from "../audio/native-audio";
import { BODY_ROUND_TIMING, type BodyEvent } from "../body/body-control";
import { BodySession } from "../body/body-session";
import { createPoseSource } from "../body/native-pose-source";
import { deriveFactStates, localDay, stateOf, type AnswerRecord, type FactState } from "../core/fact-states";
import { promptText, skillById, type Skill } from "../core/facts";
import { createRng, randomSeed } from "../core/rng";
import { RoundEngine, type ItemOutcome, type RoundEvent, type RoundSnapshot, type RoundSummary } from "../core/round-engine";
import { planRound } from "../core/schedule";
import { roundGoalText, stampsFor, type RoundGoalText } from "../games/round-goals";
import { gameById, type ArcadeGame, type GameInfo } from "../games/types";
import { FrameWatchdog, isWeakDevice, lowerTier, poseDelegate, probeDevice, startTier, targetFps } from "../render/quality";
import { loadProgress, saveAnswer, saveRound, type DeviceProgress } from "../store/device-progress";
import { BodyLayer } from "../ui/body-ui";
import { NibDoodle } from "../ui/nib-doodle";
import { STAMP_DELAY_MS, STAMP_GAP_MS, StampRow } from "../ui/stamp";
import { InkDropIcon } from "./arcade-pages";

type Banner = { id: number; text: string };
type Gain = Banner & { quick: boolean };

/** How long the final scene plays before the results card (owner, 2026-11-28). A tap or key skips it. */
export const LINGER_MS = 3000;

function bannerFor(streak: number): string {
  if (streak >= 10) return tr("势不可挡！");
  if (streak >= 5) return tr("五连对！");
  return tr("三连对！");
}

/** The shared sounds (plan §5.9): the same in every game, from round events. */
function playShared(audio: RoundAudio, event: RoundEvent): void {
  switch (event.type) {
    case "countdown":
      audio.play("tick");
      return;
    case "item_shown":
      if (event.index === 0) {
        audio.play("go");
        audio.startMusic();
      }
      return;
    case "answer_correct":
      audio.play("correct", { level: event.streak });
      if (event.quick) audio.play("quick", { delay: 0.03 });
      audio.setStreak(event.streak);
      return;
    case "streak_milestone":
      audio.play("tier", { level: event.streak >= 10 ? 3 : event.streak >= 5 ? 2 : 1, delay: 0.14 });
      return;
    case "streak_lost":
      audio.play("streakLost", { delay: 0.3 });
      return;
    case "answer_wrong":
      audio.play("miss");
      audio.setStreak(0);
      return;
    case "answer_shown":
      audio.play("shown");
      audio.setStreak(0);
      return;
    case "answer_corrected":
      audio.play("fixed");
      return;
    case "round_end":
      if (event.summary.reason === "finished") {
        audio.stopMusic(1.2);
        audio.play("clear", { level: stampsFor(event.summary), delay: 0.25 });
      } else {
        audio.stopMusic(0.3);
      }
      return;
    default:
      return;
  }
}

/** The streak's ink splash. */
const SPLASH = "M30 6c6 7 15 2 18 9s-4 10 3 15-1 13-8 13-7 9-14 8-8-8-15-9-8-9-4-14-6-12 1-16 10 1 13-6z";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function ArcadePlayPage() {
  useLocale();
  const { skill: skillId, game: gameId } = useParams();
  const [query] = useSearchParams();
  const [roundKey, setRoundKey] = useState(0);
  const skill = skillById(skillId ?? "");
  const game = gameById(gameId ?? "");
  if (!skill || !game?.playable) return <Navigate to="/arcade/skills" replace />;
  const asked = query.get("input");
  const input: RoundInput = asked === "tap" || asked === "body" ? asked : "keypad";
  return <Round key={`${roundKey}-${input}`} skill={skill} game={game} input={input} onAgain={() => setRoundKey(value => value + 1)} />;
}

type RoundInput = "keypad" | "tap" | "body";

interface RoundProps {
  skill: Skill;
  game: GameInfo;
  input: RoundInput;
  onAgain: () => void;
}

interface Results {
  summary: RoundSummary;
  newlyQuick: number;
  personalBest: boolean;
  goal: RoundGoalText;
  stamps: number;
}

/** The progress strip (plan §5.2): one notch per item, inked when right, lighter when fixed, hollow with a cross when missed. */
function ProgressStrip({ total, index, phase, outcomes }: { total: number; index: number; phase: string; outcomes: readonly (ItemOutcome | undefined)[] }) {
  const done = outcomes.filter(Boolean).length;
  return (
    <ol className="arcade-progress-strip" aria-label={tr("第 {{index}} / {{total}} 题", { index: Math.min(total, Math.max(1, index + 1)), total })} data-done={done}>
      {Array.from({ length: total }, (_, i) => {
        const outcome = outcomes[i];
        const current = i === index && (phase === "asking" || phase === "feedback") && !outcome;
        return <li key={i} className={outcome ? `is-${outcome}` : current ? "is-current" : ""} />;
      })}
    </ol>
  );
}

function Round({ skill, game, input, onAgain }: RoundProps) {
  const navigate = useNavigate();
  const root = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const engineRef = useRef<RoundEngine | null>(null);
  const gameRef = useRef<ArcadeGame | null>(null);
  const audioRef = useRef<RoundAudio | null>(null);
  // What the device can do (plan §7.10): the tier the round starts at, the sound room and where the pose model runs.
  const [device] = useState(probeDevice);
  const [quality, setQuality] = useState(() => startTier(device));
  const qualityRef = useRef(quality);
  // Body mode's camera session (one per round; the round connects its events to the engine).
  const [body] = useState(() => (input === "body" ? new BodySession(createPoseSource({ delegate: poseDelegate(device) })) : null));
  /** Body mode: the camera is wanted (from Start until the round ends or the child switches to tapping). */
  const bodyWanted = useRef(false);
  const [bodyStarted, setBodyStarted] = useState(false);
  const [sound, setSound] = useState<SoundSettings>(loadSoundSettings);
  const before = useRef<{ states: Map<string, FactState>; progress: DeviceProgress } | null>(null);
  const answers = useRef<AnswerRecord[]>([]);
  const [snapshot, setSnapshot] = useState<RoundSnapshot | null>(null);
  const [ready, setReady] = useState(false);
  const [gameFailed, setGameFailed] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [gain, setGain] = useState<Gain | null>(null);
  const [lost, setLost] = useState<Banner | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [cardShown, setCardShown] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const mode = input === "keypad" ? "answer" : "choice";
  const [reducedMotion] = useState(prefersReducedMotion);

  // Plan the round from device progress, then load and mount the game.
  useEffect(() => {
    let cancelled = false;
    const seed = randomSeed();
    const rng = createRng(seed);
    // In the Android app the sound plays natively (native-audio.ts); elsewhere through Web Audio.
    const audio = createRoundAudio(game.id, loadSoundSettings(), { lite: isWeakDevice(device) });
    audioRef.current = audio;
    let unsubscribe = () => {};
    const session = body;
    session?.setHandler(onBodyEvent);
    void (async () => {
      const progress = await loadProgress().catch(() => ({ answers: [], rounds: [] }) as DeviceProgress);
      if (cancelled) return;
      const states = deriveFactStates(progress.answers);
      before.current = { states, progress };
      const plan = planRound(skill, states, rng, { today: localDay(Date.now()) });
      const engine = new RoundEngine({
        roundId: `r-${Date.now().toString(36)}-${seed.toString(36)}`,
        skill, gameId: game.id, plan, mode, input, rng,
        ...(input === "body" ? { timing: BODY_ROUND_TIMING } : {}),
        onAnswer: answer => { answers.current.push(answer); void saveAnswer(answer).catch(() => undefined); },
        onEnd: summary => {
          void saveRound(summary).catch(() => undefined);
          // Only this round's answers, on top of the states it started from.
          const after = deriveFactStates(answers.current, states);
          const newlyQuick = skill.facts.filter(fact => stateOf(states, fact.id).status !== "quick" && stateOf(after, fact.id).status === "quick").length;
          const best = Math.max(0, ...progress.rounds.filter(round => round.skillId === skill.id && round.reason === "finished").map(round => round.inkDrops));
          const finishedBefore = progress.rounds.some(round => round.skillId === skill.id && round.reason === "finished");
          setResults({
            summary, newlyQuick, personalBest: summary.reason === "finished" && finishedBefore && summary.inkDrops > best,
            goal: roundGoalText(game.id, summary, seed), stamps: stampsFor(summary),
          });
        },
      });
      engineRef.current = engine;
      unsubscribe = engine.subscribe((event, state) => {
        gameRef.current?.onEvent(event);
        setSnapshot(state);
        handleEvent(event);
      });
      setSnapshot(engine.snapshot());

      try {
        const instance = await game.load!();
        if (cancelled) { instance.dispose(); return; }
        gameRef.current = instance;
        if (host.current) await instance.mount(host.current, { quality: qualityRef.current, reducedMotion, mode, seed, audio });
      } catch {
        // The round continues with the HUD only (plan §7.8).
        if (!cancelled) setGameFailed(true);
      }
      if (!cancelled) setReady(true);
    })();

    /** Body mode: the child's moves drive the engine like taps (plan §7.6). */
    function onBodyEvent(event: BodyEvent) {
      const engine = engineRef.current;
      if (!engine) return;
      const state = engine.snapshot();
      switch (event.type) {
        case "calibrated":
          if (state.phase === "intro") engine.start();
          else if (state.paused && !document.hidden) engine.resume();
          return;
        case "lost":
          engine.pause();
          return;
        case "armed":
          engine.restartAnswerClock();
          return;
        case "select":
          engine.choose(event.side);
          return;
        case "show_me":
          engine.showMe();
          return;
      }
    }

    function handleEvent(event: RoundEvent) {
      playShared(audio, event);
      if (event.type === "item_shown") session?.newItem();
      if (event.type === "round_end") {
        bodyWanted.current = false;
        session?.stop();
      }
      if (event.type === "streak_milestone") setBanner({ id: Date.now(), text: bannerFor(event.streak) });
      if (event.type === "answer_correct") setGain({ id: Date.now(), text: `+${event.gained}`, quick: event.quick });
      if (event.type === "streak_lost") setLost({ id: Date.now(), text: String(event.streak) });
      if (event.type === "item_shown") setAnnouncement(promptText(event.item, tr("空格")));
    }

    return () => {
      cancelled = true;
      unsubscribe();
      bodyWanted.current = false;
      session?.stop();
      engineRef.current?.dispose();
      gameRef.current?.dispose();
      audio.dispose();
      engineRef.current = null;
      gameRef.current = null;
      audioRef.current = null;
    };
  }, [skill, game, input, mode, reducedMotion, body, device]);

  // The watchdog (plan §7.10): while the round runs, a frame rate below 85% of
  // the device's target for 3 s drops the game one tier.
  const watching = !!snapshot && !snapshot.paused && (snapshot.phase === "countdown" || snapshot.phase === "asking" || snapshot.phase === "feedback");
  const watchdog = useRef<FrameWatchdog | null>(null);
  useEffect(() => {
    if (!watching) return;
    watchdog.current ??= new FrameWatchdog(targetFps(device));
    const dog = watchdog.current;
    dog.reset();
    // Developer measurement (localStorage "octos-arcade-perf" = "1"): every 5 s
    // the console gets the frame rate, the tier and the pose model's rate.
    // Android's WebView copies the console to logcat, so it can be read on the
    // TV without attaching DevTools, which stalls the camera there.
    let perf = false;
    try { perf = localStorage.getItem("octos-arcade-perf") === "1"; } catch { perf = false; }
    let windowStart = performance.now();
    let frames = 0;
    let frame = requestAnimationFrame(function tick(now) {
      if (perf) {
        frames++;
        if (now - windowStart >= 5000) {
          const pose = body?.snapshot();
          const stats = body?.poseStats();
          console.info(`[arcade-perf] game=${game.id} input=${input} fps=${(frames / ((now - windowStart) / 1000)).toFixed(1)} tier=${qualityRef.current}${pose && stats ? ` pose_fps=${pose.fps} pose_ms_p50=${stats.p50Ms} pose_ms_p90=${stats.p90Ms} pose_seen=${Math.round(stats.seen * 100)}% pose_status=${pose.status} pose_runtime=${pose.runtime ?? "-"} pose_delegate=${pose.delegate ?? "-"}` : ""}`);
          windowStart = now;
          frames = 0;
        }
      }
      if (dog.frame(now)) {
        const next = lowerTier(qualityRef.current);
        if (next) {
          qualityRef.current = next;
          setQuality(next);
          gameRef.current?.setQuality(next);
        }
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [watching, device, body, game, input]);

  // Keep the game sized to its host.
  useEffect(() => {
    const element = host.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect;
      if (rect) gameRef.current?.resize(rect.width, rect.height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Pause while the page is hidden; paused time does not count (plan §4.5).
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        engineRef.current?.pause();
        audioRef.current?.pause();
        // The camera stops while the page is hidden; back on the page, the child stands in the middle again (§7.6).
        if (bodyWanted.current) body?.stop();
      } else {
        audioRef.current?.resume();
        if (bodyWanted.current && body) body.start();
        else engineRef.current?.resume();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [body]);

  // Body mode: a camera problem pauses the round until it is fixed or the child taps instead.
  useEffect(() => {
    if (!body) return;
    return body.subscribe(state => {
      if (state.status === "error") engineRef.current?.pause();
    });
  }, [body]);

  const startBody = () => {
    if (!body) return;
    bodyWanted.current = true;
    setBodyStarted(true);
    body.start();
  };
  const tapInstead = () => {
    bodyWanted.current = false;
    body?.stop();
    const engine = engineRef.current;
    if (!engine || engine.snapshot().phase === "intro") {
      // Not started yet: a plain tap round.
      navigate(`?input=tap`, { replace: true });
      return;
    }
    // Mid-round: carry on by tapping the answers.
    setBodyStarted(false);
    engine.resume();
  };

  // Physical keys: digits, Backspace and Enter; arrows in choice mode.
  const typed = snapshot?.typed ?? "";
  const press = useCallback((key: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    const current = engine.snapshot().typed;
    audioRef.current?.play("key");
    if (/^\d$/.test(key)) engine.type(current + key);
    else if (key === "Backspace") engine.type(current.slice(0, -1));
    else if (key === "Enter") engine.confirm();
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const engine = engineRef.current;
      if (!engine) return;
      if (mode === "choice") {
        if (event.key === "ArrowLeft") engine.choose("left");
        if (event.key === "ArrowRight") engine.choose("right");
        return;
      }
      if (/^\d$/.test(event.key) || event.key === "Backspace" || event.key === "Enter") {
        event.preventDefault();
        press(event.key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, press]);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 1400);
    return () => clearTimeout(timer);
  }, [banner]);
  useEffect(() => {
    if (!gain) return;
    const timer = setTimeout(() => setGain(null), 900);
    return () => clearTimeout(timer);
  }, [gain]);
  useEffect(() => {
    if (!lost) return;
    const timer = setTimeout(() => setLost(null), 1100);
    return () => clearTimeout(timer);
  }, [lost]);

  // The final scene plays for a moment before the results card; a tap or a key shows it at once.
  const lingering = snapshot?.phase === "results" && results !== null && results.summary.reason === "finished" && !cardShown;
  useEffect(() => {
    if (!lingering) return;
    const show = () => setCardShown(true);
    const timer = setTimeout(show, LINGER_MS);
    const skip = (event: Event) => {
      if (event instanceof KeyboardEvent && (event.metaKey || event.ctrlKey || event.altKey)) return;
      show();
    };
    // Not the tap or key that answered the last item: listen from the next frame.
    const frame = requestAnimationFrame(() => {
      window.addEventListener("pointerdown", skip);
      window.addEventListener("keydown", skip);
    });
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
  }, [lingering]);
  const showCard = snapshot?.phase === "results" && results !== null && (cardShown || results.summary.reason !== "finished");
  useEffect(() => {
    if (!showCard) return;
    gameRef.current?.showResults?.();
    // A thump for each stamp as it lands on the card.
    for (let i = 0; i < (results?.stamps ?? 0); i++) audioRef.current?.play("stamp", { delay: (STAMP_DELAY_MS + i * STAMP_GAP_MS + 120) / 1000 });
  }, [showCard, results]);

  const switchSound = (change: Partial<SoundSettings>) => {
    const next = { ...sound, ...change };
    setSound(next);
    if (audioRef.current) audioRef.current.setSettings(next); else saveSoundSettings(next);
  };

  const leave = () => {
    engineRef.current?.leave();
    navigate(`/arcade/skills/${skill.id}/games`);
  };

  const phase = snapshot?.phase ?? "intro";
  const outcome = snapshot?.outcome ?? null;
  const streakLevel = (snapshot?.streak ?? 0) >= 10 ? 3 : (snapshot?.streak ?? 0) >= 5 ? 2 : (snapshot?.streak ?? 0) >= 3 ? 1 : 0;

  return (
    <main ref={root} className={`arcade-round arcade-mode-${mode}${bodyStarted ? " is-body" : ""}${reducedMotion ? " is-reduced" : ""}`} data-phase={phase} data-index={snapshot?.index ?? -1} data-paused={snapshot?.paused ? "" : undefined} data-quality={quality}>
      <div ref={host} className="arcade-game-host" aria-hidden="true" />
      {gameFailed && <div className="arcade-game-fallback"><NibDoodle size={150} /></div>}

      <header className="arcade-hud-top">
        <button type="button" className="arcade-tab-button" onClick={leave}>{tr("← 返回")}</button>
        <div className="arcade-sound-switches">
          <button type="button" className={`arcade-sound-switch${sound.music ? "" : " is-off"}`} aria-pressed={sound.music} aria-label={tr("音乐")} title={tr("音乐")} onClick={() => switchSound({ music: !sound.music })}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5V5.5l10-2v12" /><circle cx="6.5" cy="17.5" r="2.6" fill="currentColor" /><circle cx="16.5" cy="15.5" r="2.6" fill="currentColor" /></svg>
          </button>
          <button type="button" className={`arcade-sound-switch${sound.effects ? "" : " is-off"}`} aria-pressed={sound.effects} aria-label={tr("音效")} title={tr("音效")} onClick={() => switchSound({ effects: !sound.effects })}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" /><path className="arcade-sound-wave" d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11" /></svg>
          </button>
        </div>
        <ProgressStrip total={snapshot?.total || 20} index={snapshot?.index ?? -1} phase={phase} outcomes={snapshot?.outcomes ?? []} />
        <div className="arcade-score" aria-label={tr("墨水滴数")}>
          {lost && !streakLevel ? (
            // A broken streak drains away instead of vanishing (plan §5.8).
            <span key={lost.id} className="arcade-streak arcade-streak-lost" aria-hidden="true">
              <svg viewBox="0 0 60 60"><path d={SPLASH} /><path className="arcade-streak-drip" d="M22 46c0 6-2 9-2 12M38 47c0 4 1 6 1 9" /></svg>
              <b>{lost.text}</b>
            </span>
          ) : (
            <span className={`arcade-streak arcade-streak-${streakLevel}`} aria-label={tr("连对 {{count}} 题", { count: snapshot?.streak ?? 0 })}>
              <svg viewBox="0 0 60 60" aria-hidden="true"><path d={SPLASH} /></svg>
              <b>{snapshot?.streak ?? 0}</b>
            </span>
          )}
          <InkDropIcon size={28} />
          <b className="arcade-score-value">{snapshot?.inkDrops ?? 0}</b>
          {gain && <span key={gain.id} className={`arcade-gain${gain.quick ? " is-quick" : ""}`}>{gain.text}{gain.quick && <i className="arcade-zip" aria-hidden="true" />}</span>}
        </div>
      </header>

      {snapshot?.item && phase !== "results" && (
        <div className={`arcade-fact-strip${snapshot.tokens.length > 5 ? " is-long" : ""}${outcome ? ` is-${outcome.result}` : ""}`}>
          <span className="arcade-paperclip" aria-hidden="true" />
          {snapshot.tokens.map((token, i) => token === null ? (
            <span key={i} className="arcade-blank">{outcome ? outcome.expected : mode === "answer" ? typed || "?" : "?"}</span>
          ) : (
            <span key={i} className="arcade-token">{token}</span>
          ))}
        </div>
      )}
      {snapshot?.item && phase === "feedback" && outcome?.result === "wrong" && <p className="arcade-fact-note">{tr("答案是 {{answer}}，记住它！", { answer: outcome.expected })}</p>}
      {snapshot?.item && phase === "feedback" && outcome?.result === "shown" && <p className="arcade-fact-note">{tr("看一眼，等会儿再来一次。")}</p>}

      {banner && <div key={banner.id} className="arcade-banner" role="status">{banner.text}</div>}

      {phase === "countdown" && <div className="arcade-countdown" aria-hidden="true">{snapshot?.countdown}</div>}

      {phase === "intro" && !bodyStarted && (
        <div className="arcade-intro">
          <NibDoodle size={140} />
          <p>{input === "body" ? tr("往正确答案那边走一大步，再回到中间。答对了小墨就跑过去！") : mode === "answer" ? tr("算出答案，用键盘输入。答对了小墨就跳过去！") : tr("选出正确的数字。答对了小墨就跑过去！")}</p>
          {input === "body" && <p className="arcade-body-note">{tr("会用到摄像头。画面只在这台设备上用来看你的动作，不录像，也不上传。")}</p>}
          <button
            type="button"
            className="arcade-play-button"
            disabled={!ready}
            onClick={() => {
              audioRef.current?.unlock();
              if (input === "body") startBody();
              else engineRef.current?.start();
            }}
          >
            {ready ? tr("开始") : tr("准备中…")}
          </button>
        </div>
      )}

      {body && bodyStarted && <BodyLayer session={body} phase={phase} rootRef={root} onRetry={() => body.start()} onTapInstead={tapInstead} />}

      {(phase === "asking" || phase === "feedback") && mode === "answer" && (
        <section className="arcade-sticky arcade-keypad" aria-label={tr("数字键盘")}>
          <div className="arcade-keypad-keys">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map(key => (
              <button key={key} type="button" className="arcade-key" onClick={() => press(key)}>{key}</button>
            ))}
            <button type="button" className="arcade-key is-soft" aria-label={tr("删除")} onClick={() => press("Backspace")}>⌫</button>
            <button type="button" className="arcade-key is-ok" aria-label={tr("确定")} onClick={() => press("Enter")}>✓</button>
          </div>
          <button type="button" className={`arcade-show-me${snapshot?.hint ? " is-offered" : ""}`} onClick={() => engineRef.current?.showMe()}>{tr("告诉我")}</button>
        </section>
      )}

      {(phase === "asking" || phase === "feedback") && mode === "choice" && snapshot?.choices && (
        <section className="arcade-choices" aria-label={tr("二选一")}>
          {(["left", "right"] as const).map((side, i) => {
            const value = snapshot.choices![i];
            // After a miss the wrong pick is crossed out and the right one invites a tap.
            const state = outcome ? (value === outcome.expected ? " is-right" : outcome.result === "wrong" && value === outcome.given ? " is-wrong" : "") : "";
            return (
              <button key={side} type="button" className={`arcade-sticky arcade-choice arcade-choice-${side}${state}`} aria-disabled={state === " is-wrong"} onClick={() => engineRef.current?.choose(side)}>
                {value}
              </button>
            );
          })}
          <button type="button" className={`arcade-show-me${snapshot.hint ? " is-offered" : ""}`} onClick={() => engineRef.current?.showMe()}>{tr("告诉我")}</button>
        </section>
      )}

      {lingering && <p className="arcade-linger-hint" aria-hidden="true">{tr("轻点一下看成绩")}</p>}

      {showCard && results && (
        <section className={`arcade-results${results.goal.reached ? " is-reached" : ""}`} aria-label={tr("本局结果")}>
          <div className="arcade-results-head">
            <NibDoodle size={84} mood="cheer" />
            <div>
              <h2>{results.goal.heading}</h2>
              {results.goal.line && <p className="arcade-results-goal">{results.goal.line}</p>}
            </div>
          </div>
          {results.summary.reason === "finished" && (
            <div className="arcade-results-stamps" aria-label={tr("{{count}} 个印章", { count: results.stamps })}>
              <StampRow game={game.id} count={results.stamps} size={58} animate={!reducedMotion} />
            </div>
          )}
          <ul className="arcade-results-list">
            <li><InkDropIcon /> {tr("墨水 {{count}} 滴", { count: results.summary.inkDrops })}{results.personalBest && <span className="arcade-tape">{tr("新纪录")}</span>}</li>
            <li>{tr("答对 {{correct}} / {{answered}} 题", { correct: results.summary.correct, answered: results.summary.answered })}</li>
            <li>{tr("最长连对 {{count}} 题", { count: results.summary.bestStreak })}</li>
            {results.newlyQuick > 0 && <li>{tr("{{count}} 道题变得很快了", { count: results.newlyQuick })}</li>}
          </ul>
          <div className="arcade-results-actions">
            <button type="button" className="arcade-play-button" onClick={onAgain}>{tr("再玩一局")}</button>
            <Link className="arcade-tab-button" to={`/arcade/skills/${skill.id}/games`}>{tr("换个游戏")}</Link>
            <Link className="arcade-tab-button" to="/arcade/skills">{tr("换个练习")}</Link>
          </div>
        </section>
      )}

      <div className="arcade-sr-only" aria-live="polite">{announcement}</div>
    </main>
  );
}
