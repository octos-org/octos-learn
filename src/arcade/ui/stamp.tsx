// A rubber-stamp mark for the results card and the game cards (plan §5.8): a
// little Nib face in a double ring, pressed in the game's own art medium. The
// word is "stamp", never "star" (§5.4).

import { useId } from "react";

interface Medium {
  color: string;
  /** How rough the stamp's edge is. */
  rough: number;
  /** Where the ink skipped: [x, y] noise frequency, and how much of the stamp it eats. */
  skip: [number, number, number];
  /** Soft, bled edges (watercolor). */
  blur?: number;
}

const MEDIA: Record<string, Medium> = {
  "margin-run": { color: "#28408f", rough: 1.2, skip: [1.4, 1.4, 0.1] },
  "paper-glider": { color: "#d9604a", rough: 1.6, skip: [0.5, 0.5, 0.08], blur: 0.35 },
  "star-sketch": { color: "#7c5cc9", rough: 1.8, skip: [2.2, 2.2, 0.2] },
  "up-the-page": { color: "#c2412d", rough: 1.4, skip: [0.12, 2.4, 0.18] },
};

export function Stamp({ game, filled, size = 56, className = "", style }: { game: string; filled: boolean; size?: number; className?: string; style?: React.CSSProperties }) {
  const id = useId().replace(/:/g, "");
  const medium = MEDIA[game] ?? MEDIA["margin-run"];
  if (!filled) {
    return (
      <svg className={`arcade-stamp is-empty ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={style}>
        <circle cx="32" cy="32" r="27" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 5" opacity="0.3" />
      </svg>
    );
  }
  const [fx, fy, eaten] = medium.skip;
  return (
    <svg className={`arcade-stamp ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={style}>
      <defs>
        <filter id={`stamp-${id}`} x="-10%" y="-10%" width="120%" height="120%">
          {medium.blur ? <feGaussianBlur in="SourceGraphic" stdDeviation={medium.blur} result="soft" /> : null}
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="edge" />
          <feDisplacementMap in={medium.blur ? "soft" : "SourceGraphic"} in2="edge" scale={medium.rough} xChannelSelector="R" yChannelSelector="G" result="rough" />
          <feTurbulence type="fractalNoise" baseFrequency={`${fx} ${fy}`} numOctaves="2" seed="11" result="speck" />
          <feColorMatrix in="speck" type="matrix" values={`0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -6 0 0 0 ${(3.4 + (0.5 - eaten) * 4).toFixed(2)}`} result="mask" />
          <feComposite in="rough" in2="mask" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#stamp-${id})`} fill={medium.color} stroke={medium.color}>
        <circle cx="32" cy="32" r="28" fill="none" strokeWidth="4.2" />
        <circle cx="32" cy="32" r="22.6" fill="none" strokeWidth="1.6" />
        {/* Nib: a round head, big eyes and four curly tentacles. */}
        <path d="M17.5 33C17.5 17.5 46.5 17.5 46.5 33v2.2c0 1.8-1.4 3-3.2 3H20.7c-1.8 0-3.2-1.2-3.2-3z" stroke="none" />
        <path d="M21.5 37.6c-.4 4-2.2 6.2-5 7M28 38.4c-.2 3.6-1 6.2-2.6 8M36 38.4c.2 3.6 1 6.2 2.6 8M42.5 37.6c.4 4 2.2 6.2 5 7" fill="none" strokeWidth="3.4" strokeLinecap="round" />
        <circle cx="26.4" cy="29" r="3.3" fill="#fffdf7" stroke="none" />
        <circle cx="37.6" cy="29" r="3.3" fill="#fffdf7" stroke="none" />
        <circle cx="27" cy="29.6" r="1.4" stroke="none" />
        <circle cx="38.2" cy="29.6" r="1.4" stroke="none" />
        <path d="M28.6 33.8q3.4 2.6 6.8 0" fill="none" stroke="#fffdf7" strokeWidth="1.8" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** A row of three stamp places, `count` of them pressed. */
export function StampRow({ game, count, size, animate = false, className = "" }: { game: string; count: number; size?: number; animate?: boolean; className?: string }) {
  return (
    <span className={`arcade-stamp-row ${className}`}>
      {[0, 1, 2].map(i => (
        <Stamp
          key={i}
          game={game}
          filled={i < count}
          size={size}
          className={animate && i < count ? "is-pressed" : ""}
          style={animate && i < count ? { animationDelay: `${STAMP_DELAY_MS + i * STAMP_GAP_MS}ms` } : undefined}
        />
      ))}
    </span>
  );
}

/** When the first stamp lands after the card shows, and the gap between stamps (sounds keep to the same beat). */
export const STAMP_DELAY_MS = 350;
export const STAMP_GAP_MS = 380;
