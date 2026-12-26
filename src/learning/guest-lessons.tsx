import { memo, useRef, useState, type ReactNode, type PointerEvent } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Pencil, RotateCcw, Undo2 } from "lucide-react";
import { Link } from "react-router-dom";
import { plotPathData, samplePlotExpression } from "octos-lesson-language/web-runtime";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import "./guest-lessons.css";

// These short, local exercises never resolve a pack ID or open a learner session.
const examples = [
  {
    id: "wave", subject: "三角函数", title: "改变波的振幅", variable: "A", label: "振幅",
    min: 0.5, max: 3, start: 2, target: 1, reference: 1,
    rule: "振幅是波峰到中线的距离。拖动滑块，观察波峰和波谷。",
    task: "试一试，让波峰落在 y = 1 上。",
    question: "振幅减半后，两个相邻波峰的水平距离怎么变？",
    answer: "保持不变", distractor: "也减半",
    why: "A 只改变纵坐标。相邻波峰始终相隔 2π。", hint: "再拖动滑块，注意波峰的横坐标。",
  },
  {
    id: "vertex", subject: "代数", title: "平移抛物线", variable: "h", label: "水平位移",
    min: -3, max: 3, start: 1.5, target: -2, reference: 0,
    rule: "在 y = (x − h)² 中，当 x = h 时，括号里的值为零。这就是最低点的位置。",
    task: "把顶点移到 (−2, 0)。",
    question: "哪个方程与现在的抛物线对应？",
    answer: "y = (x + 2)²", distractor: "y = (x − 2)²",
    why: "减去负数相当于加上正数。当 x = −2 时，(x + 2)² = 0。", hint: "把 x = −2 代入，看看哪个式子等于零。",
  },
  {
    id: "circle", subject: "几何", title: "从半径看面积", variable: "r", label: "半径",
    min: 0.5, max: 3, start: 1, target: 2, reference: 1,
    rule: "圆的面积是 πr²。虚线圆的半径为 1，面积是 π。",
    task: "把半径增加到原来的两倍。",
    question: "现在圆的面积是原来的几倍？",
    answer: "4 倍", distractor: "2 倍",
    why: "半径变为 2，面积变为 π × 2² = 4π。", hint: "面积公式中，半径要先平方。",
  },
] as const;

type Example = typeof examples[number];
const X = (x: number) => 280 + 36 * x;
const Y = (y: number) => 140 - 36 * y;
const ticks = [-6, -4, -2, 2, 4, 6];
const waveTicks = [-4, -2, 2, 4];
const grid = Array.from({ length: 15 }, (_, i) => `M${X(i - 7)} 0v280`).join("")
  + Array.from({ length: 7 }, (_, i) => `M0 ${Y(i - 3)}h560`).join("");

function curve(example: Example, value: number) {
  const expression = example.id === "wave" ? "a*sin(x)" : "(x-a)^2";
  const segments = samplePlotExpression(expression, { min: -7.5, max: 7.5 }, { min: -4, max: 4 }, 201, { a: value });
  return plotPathData(segments, X, Y);
}

function equation(example: Example, value: number) {
  if (example.id === "wave") return `y = ${value} sin(x)`;
  if (example.id === "circle") return `A = πr² = ${value ** 2}π`;
  return value === 0 ? "y = x²" : `y = (x ${value < 0 ? "+" : "−"} ${Math.abs(value)})²`;
}

const Graph = memo(function Graph({ example, value, small = false }: { example: Example; value: number; small?: boolean }) {
  const circle = example.id === "circle";
  const wave = example.id === "wave";
  const px = X(wave ? Math.PI / 2 : value);
  const py = Y(wave ? value : 0);
  const vertex = example.id === "vertex";
  const labelY = vertex ? py + 54 : py - 12;
  const labelLeft = vertex && value < 0;
  // Leave room for the radius and the circle at both axis crossings.
  const xTicks = circle ? [-6, -4, 4, 6] : wave ? waveTicks : ticks;
  const yTicks = circle ? [] : [-3, -2, -1, 1, 2, 3];
  return <svg viewBox={small ? "90 0 380 280" : "0 0 560 280"} aria-hidden="true" className="sample-graph">
    {!small && <path d={grid} stroke="currentColor" opacity=".11"/>}
    <g stroke="currentColor" strokeWidth={small ? 4 : 1.4} opacity=".45">
      <path d="M8 140H552l-8 -4m8 4 -8 4 M280 273V7l-4 8m4 -8 4 8" />
    </g>
    {!small && <g fill="currentColor" fontSize="15" textAnchor="middle">
      {xTicks.map(n => <text key={n} x={X(n)} y={wave && Math.sin(n) < 0 ? 128 : 161}>{n}</text>)}
      {yTicks.map(n => <text key={n} x="264" y={Y(n) + 5}>{n}</text>)}
      <text x="544" y="128">x</text><text x="296" y="18">y</text>
    </g>}
    <g fill="none" stroke="currentColor" strokeWidth={small ? 6 : 2} strokeDasharray={small ? "14 13" : "5 6"} opacity=".55">
      {circle ? <circle cx="280" cy="140" r="36"/> : <path d={curve(example, example.reference)}/>}
    </g>
    <g stroke="var(--line)" strokeWidth={small ? 11 : 4} fill="none" strokeLinecap="round">
      {circle ? <circle cx="280" cy="140" r={36 * value} fill="var(--line)" fillOpacity=".12"/> : <path d={curve(example, value)} />}
    </g>
    <path d={`M${wave ? px : 280} 140L${px} ${py}`} stroke="var(--point)" strokeWidth={small ? 7 : 2.5} />
    <circle cx={px} cy={py} r={small ? 16 : 6} fill="var(--point)" />
    {!small && <text x={px + (labelLeft ? -14 : 14)} textAnchor={labelLeft ? "end" : "start"} y={labelY} stroke="#182b45" strokeWidth="5" paintOrder="stroke" fontSize="19" fontWeight="600" fill="var(--point)">{example.variable} = {value}</text>}
  </svg>;
});

// Keep sketches in plot coordinates across resizes. No profile, storage or upload.
function SampleBoard({ example, value, change, quiz }: {
  example: Example; value: number; change: (n: number) => void; quiz: boolean;
}) {
  const [drawing, setDrawing] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const pending = useRef<SVGPathElement>(null);
  const pointer = useRef<number | null>(null);
  function draw(event: PointerEvent<SVGSVGElement>) {
    const svg = event.currentTarget;
    if (!drawing || !pending.current || !event.isPrimary) return;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const coords = `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    if (event.type === "pointerdown") {
      svg.setPointerCapture(event.pointerId);
      pointer.current = event.pointerId;
      pending.current.setAttribute("d", `M${coords}l0 0`);
    } else if (pointer.current === event.pointerId) {
      pending.current.setAttribute("d", pending.current.getAttribute("d") + "L" + coords);
    }
  }
  function finish(event: PointerEvent<SVGSVGElement>) {
    if (event.pointerId !== pointer.current) return;
    pointer.current = null;
    const d = pending.current?.getAttribute("d");
    if (d) setLines(previous => [...previous, d]);
    pending.current?.removeAttribute("d");
  }
  const formula = quiz && example.id === "circle" ? "A = πr²"
    : quiz && example.id === "vertex" ? "y = (x − h)²" : equation(example, value);
  return <section className="sample-board" aria-label={tr("互动示例白板")}>
    <div className="sample-tools">
      <strong>{formula}</strong>
      <button type="button" title={tr("在图上书写")} aria-pressed={drawing} onClick={() => setDrawing(!drawing)}><Pencil size={18}/></button>
      <button type="button" title={tr("撤销上一笔")} disabled={!lines.length} onClick={() => setLines(lines.slice(0,-1))}><Undo2 size={18}/></button>
      <button type="button" title={tr("重置示例")} onClick={() => { setLines([]); setDrawing(false); change(example.start); }}><RotateCcw size={17}/></button>
    </div>
    <div className="sample-plot">
      <Graph example={example} value={value}/>
      <svg className="sample-ink" viewBox="0 0 560 280" data-drawing={drawing} aria-hidden="true"
        onPointerDown={draw} onPointerMove={draw} onLostPointerCapture={finish}
        fill="none" stroke="#ffe79b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        {lines.map((d, i) => <path key={i} d={d}/>)}
        <path ref={pending}/>
      </svg>
    </div>
    <label className="sample-range">
      <span>{tr(example.label)}</span>
      <input type="range" aria-label={tr(example.label)} min={example.min} max={example.max} step={0.5}
        value={value} onChange={event => change(event.currentTarget.valueAsNumber)}/>
      <b>{value.toFixed(1)}</b>
    </label>
  </section>;
}

export function GuestLessons({ featured, onAsk, children }: { featured?: string; onAsk?: (intent: "ask" | "board") => void; children?: ReactNode }) {
  useLocale();
  const [index, setIndex] = useState(0);
  const example = examples[index];
  const [value, setValue] = useState<number>(example.start);
  const [guided, setGuided] = useState(false);
  const [answer, setAnswer] = useState<boolean | null>(null);
  const lesson = useRef<HTMLDivElement>(null);
  const reached = value === example.target;
  const answers = example.id === "vertex" ? [example.answer, example.distractor] : [example.distractor, example.answer];
  function change(next: number) {
    setValue(next);
    setAnswer(null);
  }
  function close() {
    setGuided(false);
    lesson.current?.closest(".course-launcher")?.scrollTo?.(0, 0);
  }
  function open(next: number) {
    setIndex(next);
    change(examples[next].start);
    setGuided(true);
    lesson.current?.focus({ preventScroll: true });
    lesson.current?.scrollIntoView?.({ block: "start" });
  }
  return <>
    <div className="sample-stage" ref={lesson} tabIndex={-1}>
      {!guided ? <section className="sample-intro">
        {onAsk ? <>
          <strong className="showcase-kicker">{tr("免登录免费试听")}</strong>
          <h1>{tr("和 AI 老师在互动白板上")}<em>{tr("探索 K–12 知识")}</em></h1>
          <p>{tr("听老师逐步讲解，拖动图形，看看公式里的数字怎样改变曲线。")}</p>
          <div className="sample-actions">
            {featured ? <>
              <Link className="sample-primary" to={featured}>{tr("立即免费试听")} <ArrowRight size={18}/></Link>
              <button className="sample-back" onClick={() => onAsk("ask")}>{tr("向 AI 老师提问")} <ArrowUpRight size={16}/></button>
            </> : <>
              <button type="button" className="sample-primary" onClick={() => open(index)}>{tr("立即免费试听")} <ArrowRight size={18}/></button>
              <Link to="/board?new-board=1" onClick={event => { event.preventDefault(); onAsk("board"); }}>{tr("新建空白白板")} <ArrowUpRight size={16}/></Link>
            </>}
          </div>
        </> : <>
        <h1>{tr("和 AI 老师一起，")} <em>{tr("动手学数学。")}</em></h1>
        <p>{tr("写下算式、说出问题，或拍下习题。Octos Learn 的 AI 老师会在无限白板上逐步讲解，让你边听边画、边调整图形边理解。")}</p>
        <div className="sample-actions">
          <button type="button" className="sample-primary" onClick={() => open(index)}>{tr("体验示例课")} <ArrowRight size={18}/></button>
          <Link to="/board?new-board=1">{tr("新建空白白板")} <ArrowUpRight size={16}/></Link>
        </div>
        <small>{tr("示例课无需注册，也无需 API Key。")}</small>
      </>}</section> : <section className="sample-guide">
        <button type="button" className="sample-back" onClick={close}><ArrowLeft size={16}/>{tr("返回首页")}</button>
        <h1>{tr(example.title)}</h1>
        <p>{tr(example.rule)}</p>
        <div aria-live="polite">
          {!reached ? <strong>{tr(example.task)}</strong> : <>
            <strong><Check size={18}/> {tr(example.question)}</strong>
            <div className="sample-answers">{answers.map(option =>
              <button type="button" key={option} aria-pressed={answer === (option === example.answer)}
                onClick={() => setAnswer(option === example.answer)}>{tr(option)}</button>)}</div>
            {answer !== null && <p>{tr(answer ? example.why : example.hint)}</p>}
            {answer && <button type="button" className="sample-primary" onClick={() => index === examples.length - 1 ? close() : open(index + 1)}>
              {index === examples.length - 1 ? tr("完成体验") : tr("下一个示例")} <ArrowRight size={17}/>
            </button>}
          </>}
        </div>
      </section>}
      <SampleBoard key={example.id} example={example} value={value} change={change}
        quiz={guided && reached && !answer}/>
    </div>
    {children}
    <section className="sample-list" aria-labelledby="sample-title">
      <h2 id="sample-title">{tr("互动示例课")}</h2>
      <div>{examples.map((item, i) => <button type="button" key={item.id} className={`sample-choice ${item.id}`} aria-pressed={guided && i === index} onClick={() => open(i)}>
        <Graph example={item} value={item.id === "circle" ? 2.5 : item.start} small/>
        <span><small>{tr(item.subject)}</small>{tr(item.title)}</span><ArrowUpRight size={18}/>
      </button>)}</div>
    </section>
  </>;
}

const contact = "yy@pitun.cc";
export function GuestFooter() {
  useLocale();
  return <footer className="guest-footer">
    <details><summary>{tr("如何用自己的问题上课？")}</summary>
      <p>{tr("示例在浏览器内运行，不调用 AI，也不保存进度。要让 AI 老师根据你的问题生成课程，请登录并连接自己的模型。模型和语音服务的费用由所选服务商按用量收取。")}</p>
    </details>
    <a href={`mailto:${contact}`}>{contact}</a>
  </footer>;
}
