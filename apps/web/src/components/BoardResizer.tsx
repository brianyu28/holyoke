import { useEffect, useRef } from 'react';
import { useSettings } from '../state/settings';
import styles from './BoardResizer.module.scss';

const MIN = 0.45;
const SMALL = 0.65; // what a tap switches to from full size

const setVar = (scale: number) =>
  document.documentElement.style.setProperty('--hk-board-scale', String(scale));

/**
 * A grab handle under the board on phones and portrait tablets: drag up to shrink the board
 * (more room for the panel), down to grow it; tap to switch between full size and small.
 */
export function BoardResizer() {
  const scale = useSettings((s) => s.boardScale);
  const drag = useRef<{ y: number; width: number; moved: boolean } | null>(null);
  useEffect(() => setVar(scale), [scale]);

  const clamp = (v: number) => Math.min(1, Math.max(MIN, v));
  const save = (v: number) => useSettings.getState().set({ boardScale: Math.round(v * 100) / 100 });

  return (
    <div
      className={styles.handle}
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize board"
      aria-valuemin={MIN * 100}
      aria-valuemax={100}
      aria-valuenow={Math.round(scale * 100)}
      tabIndex={0}
      onPointerDown={(e) => {
        const board = document.querySelector('[data-board-box]');
        drag.current = { y: e.clientY, width: board?.clientWidth ?? innerWidth, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = e.clientY - d.y;
        if (Math.abs(dy) > 4) d.moved = true;
        if (d.moved) setVar(clamp((d.width + dy) / innerWidth));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        if (d.moved) save(clamp((d.width + e.clientY - d.y) / innerWidth));
        else save(scale < 1 ? 1 : SMALL);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setVar(scale);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') save(clamp(scale - 0.05));
        else if (e.key === 'ArrowDown') save(clamp(scale + 0.05));
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <span className={styles.grip} />
    </div>
  );
}
