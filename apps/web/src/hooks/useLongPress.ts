import { useRef, type PointerEvent } from 'react';

const DELAY_MS = 500;
const SLOP_PX = 8;

/**
 * Long-press for touch and pen (mouse users get the context menu instead). `fired()` tells a
 * click handler to ignore the click that ends a long press.
 */
export function useLongPress(onLongPress: (x: number, y: number) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const didFire = useRef(false);

  const cancel = () => {
    clearTimeout(timer.current);
    start.current = null;
  };

  return {
    fired: () => {
      const f = didFire.current;
      didFire.current = false;
      return f;
    },
    handlers: {
      onPointerDown: (e: PointerEvent) => {
        didFire.current = false;
        if (e.pointerType === 'mouse') return;
        start.current = { x: e.clientX, y: e.clientY };
        const { clientX, clientY } = e;
        timer.current = setTimeout(() => {
          didFire.current = true;
          start.current = null;
          onLongPress(clientX, clientY);
        }, DELAY_MS);
      },
      onPointerMove: (e: PointerEvent) => {
        const s = start.current;
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > SLOP_PX) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
    },
  };
}
