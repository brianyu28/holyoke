import { useEffect } from 'react';
import { gameStore } from '../state/game';

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/** Global keyboard navigation. Ignored while typing in a field or when a modal is open. */
export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const g = gameStore.getState();
      const mod = e.metaKey || e.ctrlKey;
      let handled = true;
      if (mod && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) g.redo();
        else g.undo();
      } else if (mod && e.key.toLowerCase() === 'y') g.redo();
      else if (mod) handled = false;
      else if (e.key === 'ArrowLeft') {
        if (e.shiftKey) g.previousBranch();
        else g.back();
      } else if (e.key === 'ArrowRight') {
        if (e.shiftKey) g.nextBranch();
        else g.forward();
      } else if (e.key === 'ArrowUp') g.previousSibling();
      else if (e.key === 'ArrowDown') g.nextSibling();
      else if (e.key === 'Home') g.toStart();
      else if (e.key === 'End') g.toEnd();
      else if (e.key === 'f' || e.key === 'F') g.flip();
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
