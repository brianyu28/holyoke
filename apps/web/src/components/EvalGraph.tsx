import { useLayoutEffect, useRef, useState } from 'react';
import type { Judgment } from '../state/review';
import styles from './EvalGraph.module.scss';

export interface GraphPoint {
  /** White's winning chances, −1…1 (undefined: not evaluated yet). */
  value?: number;
  judgment?: Judgment;
  /** Shown on hover (e.g. "12… Qxe5?? −3.9"). */
  label: string;
}

/**
 * White's winning chances across the game, lichess-style: White's share is the light area.
 * Marks show inaccuracies, mistakes and blunders. Click or drag to go to a move.
 */
export function EvalGraph({
  points,
  current,
  height,
  onSelect,
}: {
  /** One per position: the start, then after each move. */
  points: GraphPoint[];
  current: number;
  height: number;
  onSelect: (index: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const n = Math.max(points.length - 1, 1);
  const x = (i: number) => (i / n) * width;
  const y = (v: number) => height / 2 - v * (height / 2 - 2);
  const known = points.flatMap((p, i) =>
    p.value === undefined ? [] : [[x(i), y(p.value)] as const],
  );
  const area = known.length
    ? `M${known[0]![0]},${height} ${known.map(([a, b]) => `L${a},${b}`).join(' ')} L${known.at(-1)![0]},${height} Z`
    : '';
  const indexAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.round(((clientX - r.left) / r.width) * n);
  };
  const shown = hover ?? current;

  return (
    <div className={styles.root}>
      <div
        ref={ref}
        className={styles.graph}
        style={{ height }}
        role="slider"
        aria-label="Evaluation graph"
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={current}
        aria-valuetext={points[current]?.label}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          onSelect(Math.min(points.length - 1, Math.max(0, indexAt(e.clientX))));
        }}
        onPointerMove={(e) => {
          const i = Math.min(points.length - 1, Math.max(0, indexAt(e.clientX)));
          setHover(i);
          if (e.buttons === 1) onSelect(i);
        }}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
          if (!d) return;
          e.preventDefault();
          e.stopPropagation();
          onSelect(Math.min(points.length - 1, Math.max(0, current + d)));
        }}
      >
        {width > 0 && (
          <svg width={width} height={height}>
            <path d={area} className={styles.white} />
            <line x1={0} x2={width} y1={height / 2} y2={height / 2} className={styles.middle} />
            <line x1={x(current)} x2={x(current)} y1={0} y2={height} className={styles.cursor} />
            {points.map((p, i) =>
              p.judgment && p.value !== undefined ? (
                <circle
                  key={i}
                  cx={x(i)}
                  cy={y(p.value)}
                  r={3.5}
                  className={styles.mark}
                  data-judgment={p.judgment}
                />
              ) : null,
            )}
          </svg>
        )}
      </div>
      <div className={styles.readout} aria-hidden>
        {points[shown]?.label}
      </div>
    </div>
  );
}
