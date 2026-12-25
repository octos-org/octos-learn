import { memo, type ReactNode } from "react";
import { describeWorksheetDiagram } from "../../../services/learning-history/worksheet-request.mjs";
import { placeIn } from "./worksheet-geometry";
import type { WorksheetDiagramData, WorksheetItem } from "./worksheet-contract";

const green = "#176b62", ink = "#2c3531", amber = "#d97706", pale = "#e6f2ef", paper = "#fffdf8";
const indices = (length: number) => Array.from({ length }, (_, i) => i);
const label = (x: number, y: number, text: string | number, size = 18) =>
  <text x={x} y={y} textAnchor="middle" fill={ink} stroke="none" fontWeight="600" fontSize={size}>{text}</text>;

function picture(width: number, height: number, children: ReactNode) {
  return { viewBox: `0 0 ${width} ${height}`, children };
}

function segments(gaps: number[]) {
  const positions = [0];
  for (const gap of gaps) positions.push(positions[positions.length - 1] + gap);
  const scale = 260 / positions[gaps.length];
  return picture(288, 64, <>
    <path d="M14 39H274" strokeWidth={3} />
    {positions.map((p, i) => <g key={i} transform={`translate(${14 + p * scale} 0)`}>
      {label(0, 24, String.fromCharCode(65 + i))}
      <circle cy={39} r={4.5} fill={amber} stroke={ink} strokeWidth={1.5} />
    </g>)}
  </>);
}

function fan(rays: number, bars: number) {
  return picture(220, 100, <>
    <path d="M110 4L6 96H214Z" fill={pale} />
    {indices(rays - 2).map(i => <line key={i} x1={110} y1={4} x2={6 + 208 * (i + 1) / (rays - 1)} y2={96} />)}
    {indices(bars).map(i => {
      const t = (i + 1) / (bars + 1);
      return <line key={i} x1={110 - 104 * t} x2={110 + 104 * t} y1={4 + 92 * t} y2={4 + 92 * t} />;
    })}
  </>);
}

function grid({ rows, cols, shaded, axis }: Extract<WorksheetDiagramData, { kind: "grid" }>) {
  const size = Math.min(94 / rows, 260 / cols), w = cols * size, h = rows * size;
  return picture(w + 12, h + 12, <g transform="translate(6 6)" strokeWidth={1.5}>
    <rect width={w} height={h} fill={paper} />
    {shaded?.map(i => <rect key={i} x={(i % cols) * size} y={Math.floor(i / cols) * size} width={size} height={size} fill="#68b5a7" stroke="none" />)}
    {indices(rows + 1).map(i => <line key={i} x2={w} y1={i * size} y2={i * size} />)}
    {indices(cols + 1).map(i => axis && i === cols / 2 ? null : <line key={i} x1={i * size} x2={i * size} y2={h} />)}
    {axis && <line x1={w / 2} x2={w / 2} y1={-4} y2={h + 4} stroke={amber} strokeWidth={3} strokeDasharray="5 5" />}
  </g>);
}

function cubes(heights: number[][]) {
  // Project three equal edges 120° apart. Depth along the viewing diagonal is row + column + z.
  // Equal-depth cells never overlap in area. Omit faces buried against a neighbour.
  const dx = 10 * Math.sqrt(3), rows = heights.length, cols = heights[0].length;
  const top = 20 * Math.max(...heights.flat());
  const layers: ReactNode[][] = [];
  heights.forEach((row, r) => row.forEach((height, c) => {
    for (let z = 1; z <= height; z++) {
      const left = z > (heights[r + 1]?.[c] ?? 0), right = z > (row[c + 1] ?? 0);
      if (!left && !right && z < height) continue;
      const x = 3 + (rows + c - r) * dx, y = 3 + top + 10 * (r + c) - 20 * z;
      const depth = r + c + z;
      (layers[depth] ??= []).push(<g key={`${r}-${c}-${z}`} transform={`translate(${x} ${y})`}>
        {left && <path d={`M0 20L${-dx} 10v20L0 40Z`} fill="#8cc9bd" />}
        {right && <path d={`M0 20L${dx} 10v20L0 40Z`} fill="#459589" />}
        {z === height && <path d={`M0 0L${dx} 10L0 20L${-dx} 10Z`} fill={pale} />}
      </g>);
    }
  }));
  return picture((rows + cols) * dx + 6, top + (rows + cols) * 10 + 6, <g stroke={ink} strokeWidth={1.6}>{layers.flat()}</g>);
}

function perimeter({ width, height, steps, cuts }: Extract<WorksheetDiagramData, { kind: "rectilinear_perimeter" }>) {
  const w = 72 * width / height, h = 72;
  const outline = steps ? indices(steps).map(i => `H${w * (i + 1) / steps}V${h * (i + 1) / steps}`).join("") : `H${w}V${h}`;
  return picture(w + 32, 106, <g transform="translate(26 4)">
    <path d={`M0 0${outline}H0Z`} fill={pale} strokeWidth={2.5} />
    {cuts && indices(cuts).map(i => {
      const x = w * (i + 1) / (cuts + 1);
      return <line key={i} x1={x} x2={x} y2={h} stroke={amber} strokeDasharray="5 5" strokeWidth={2.5} />;
    })}
    {label(-14, h / 2 + 6, height)}
    {label(w / 2, h + 19, width)}
  </g>);
}

function joined(count: number, side: number) {
  const size = Math.min(65, 260 / count);
  return picture(size * count + 12, size + 34, <>
    <rect x={6} y={5} width={size * count} height={size} fill={pale} />
    {indices(count - 1).map(i => <path key={i} d={`M${6 + (i + 1) * size} 5v${size}`} />)}
    <path d={`M6 ${size + 5}h${size}`} stroke={amber} strokeWidth={3} />
    {label(6 + size / 2, size + 26, side)}
  </>);
}

function clock(hour: number, minute: number) {
  return picture(120, 120, <g transform="translate(60 60)">
    <circle r={57} fill={paper} strokeWidth={3} />
    {indices(12).map(i => <path key={i} d="M0 -54V-49" transform={`rotate(${30 * i})`} strokeWidth={i % 3 ? 2 : 3} />)}
    {label(0, -32, 12, 16)}{label(40, 6, 3, 16)}{label(0, 46, 6, 16)}{label(-40, 6, 9, 16)}
    <path d="M0 0V-19" stroke={ink} strokeWidth={5} transform={`rotate(${30 * hour + minute / 2})`} />
    <path d="M0 0V-30" stroke={amber} strokeWidth={3} transform={`rotate(${6 * minute})`} />
    <circle r={3} fill={ink} stroke="none" />
  </g>);
}

function matches(triangles: boolean) {
  const side = triangles ? 54 : 36, h = triangles ? side * Math.sqrt(3) / 2 : side;
  return picture(300, 90, [1, 2, 3].map(n => {
    const w = triangles ? side * (n + 1) / 2 : side * n;
    const sticks = [triangles ? `M0 ${h}L${side / 2} 0` : `M0 0V${h}`];
    for (let i = 0; i < n; i++) {
      if (triangles) {
        const x = i * side / 2, y = i % 2 ? 0 : h;
        sticks.push(`M${x} ${y}h${side}`, `M${x + side / 2} ${h - y}L${x + side} ${y}`);
      } else {
        const x = i * side;
        sticks.push(`M${x} 0h${side}`, `M${x} ${h}h${side}`, `M${x + side} 0v${h}`);
      }
    }
    return <g key={n} transform={`translate(${[36, 120, 236][n - 1] - w / 2} ${32 - h / 2})`}>
      {sticks.map((d, i) => <path key={i} d={d} stroke={amber} strokeWidth={4} strokeDasharray={`0 4 ${side - 8} 4`} />)}
      {label(w / 2, 49 + h / 2, n)}
    </g>;
  }));
}

function drawing(diagram: WorksheetDiagramData) {
  switch (diagram.kind) {
    case "segments": return segments(diagram.gaps);
    case "triangles_fan": return fan(diagram.rays, diagram.bars);
    case "grid": return grid(diagram);
    case "unit_cubes": return cubes(diagram.heights);
    case "rectilinear_perimeter": return perimeter(diagram);
    case "joined_squares": return joined(diagram.count, diagram.side);
    case "clock": return clock(diagram.hour, diagram.minute);
    case "matchsticks": return matches(diagram.shape === "triangles");
  }
}

/** Static vector content. Never spread data onto elements or accept SVG instructions over the wire. */
export const WorksheetDiagram = memo(function WorksheetDiagram({ diagram }: { diagram: WorksheetDiagramData }) {
  const description = describeWorksheetDiagram(diagram);
  if (!description) return null;
  const { viewBox, children } = drawing(diagram);
  return <svg className="learning-worksheet-diagram" viewBox={viewBox} preserveAspectRatio="xMidYMid meet"
    fill="none" stroke={green} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={description}>
    {children}
  </svg>;
});

/** Keep the original five-line text layout for questions without a picture. */
export function WorksheetPagePrompt({ item, label }: { item: WorksheetItem; label: string }) {
  const diagram = item.diagram && typeof item.diagram === "object" ? item.diagram : null;
  const variant = diagram ? " has-diagram" : item.prompt.length > 50 ? " is-long" : "";
  return (
    <div className={`learning-worksheet-prompt${variant}`} style={placeIn(item.prompt_bbox!, item.item_bbox)}>
      <b>{label}</b><span>{item.prompt}</span>
      {diagram ? <WorksheetDiagram diagram={diagram} /> : null}
    </div>
  );
}
