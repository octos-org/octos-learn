import type { MapState } from "../../history/history-api";

const ray = "M0 -30C1.6 -9 9 -1.6 30 0C9 1.6 1.6 9 0 30C-1.6 9 -9 1.6 -30 0C-9 -1.6 -1.6 -9 0 -30Z";
const around = (count: number) => Array.from({ length: count }, (_, i) => i * 360 / count);

/** The chosen star seen up close, wearing exactly the marks it has on the map. */
export function StarPortrait({ state, frame, taught, course, domain }: {
  state?: MapState; frame: 0 | 1 | 2 | 3; taught: boolean; course: boolean; domain: number;
}) {
  return <svg className={`star-portrait is-${state ?? "unlit"}`} data-domain={domain} viewBox="-70 -62 140 124" aria-hidden="true">
    {state === "did-it" ? <><path className="portrait-ray" d={ray} transform="rotate(45)" /><path className="portrait-ray" d={ray} transform="scale(.5)" /></>
      : state === "practising" && <g className="portrait-seal">{around(3).map(a => <path key={a} d="M0 -24A24 24 0 0 1 23.4 -5.3" transform={`rotate(${a})`} />)}</g>}
    {course && <path className="portrait-course" d={ray} transform={state === "practising" ? "scale(.45 .65)" : "scale(.72 1)"} />}
    <circle className="portrait-core" r={state ? 7 : 4.5} />
    {frame >= 1 && <circle className="portrait-orbit" r="34" />}
    {frame >= 2 && <g>{around(6).map(a => <circle key={a} className="portrait-lamp" r="2.4" cy="-40" transform={`rotate(${a})`} />)}<circle className="portrait-orbit is-fine" r="40" /></g>}
    {frame >= 3 && <g>{around(12).map(a => <path key={a} className="portrait-petal" d="M0 -44Q4 -49 0 -56Q-4 -49 0 -44Z" transform={`rotate(${a + 15})`} />)}</g>}
    {taught && <g className="portrait-taught"><circle r="51" />{around(3).map(a => <circle key={a} className="portrait-bead" r="3" cy="-51" transform={`rotate(${a + 60})`} />)}</g>}
  </svg>;
}
