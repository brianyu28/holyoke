import { squareToXY } from './geometry';
import { BRUSH_COLORS } from './themes';
import type { BoardShape, Brush, Color } from './types';

interface Props {
  shapes: readonly BoardShape[];
  orientation: Color;
  /** Prefix for marker ids, unique per board. */
  idPrefix: string;
  /** Default line width in squares. */
  width: number;
}

const BRUSHES = Object.keys(BRUSH_COLORS) as Brush[];

/** Arrows and circles, in the style of lichess (and the PGN `[%cal]`/`[%csl]` commands). */
export function Shapes({ shapes, orientation, idPrefix, width }: Props) {
  if (!shapes.length) return null;
  return (
    <g pointerEvents="none">
      <defs>
        {BRUSHES.map((b) => (
          <marker
            key={b}
            id={`${idPrefix}-${b}`}
            orient="auto"
            markerWidth="4"
            markerHeight="4"
            refX="2.05"
            refY="2"
            markerUnits="strokeWidth"
          >
            <path d="M0,0 V4 L3,2 Z" fill={BRUSH_COLORS[b]} />
          </marker>
        ))}
      </defs>
      {shapes.map((s, i) => {
        const color = BRUSH_COLORS[s.brush];
        const opacity = s.opacity ?? 1;
        const w = s.width ?? width;
        const [x1, y1] = squareToXY(s.from, orientation).map((v) => v + 0.5) as [number, number];
        if (s.from === s.to) {
          return (
            <circle
              key={i}
              cx={x1}
              cy={y1}
              r={0.5 - w / 2}
              fill="none"
              stroke={color}
              strokeWidth={w * 0.6}
              opacity={opacity}
            />
          );
        }
        const [x2, y2] = squareToXY(s.to, orientation).map((v) => v + 0.5) as [number, number];
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        // stop short so the head (≈3 stroke widths long) ends near the target square's center
        const shorten = w * 3 * 0.9;
        return (
          <line
            key={i}
            x1={x1}
            y1={y1}
            x2={x2 - (dx / len) * shorten}
            y2={y2 - (dy / len) * shorten}
            stroke={color}
            strokeWidth={w}
            strokeLinecap={s.dashed ? 'butt' : 'round'}
            strokeDasharray={s.dashed ? `${w * 1.4} ${w * 0.9}` : undefined}
            opacity={opacity}
            markerEnd={`url(#${idPrefix}-${s.brush})`}
          />
        );
      })}
    </g>
  );
}
