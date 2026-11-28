import { useEffect } from 'react';
import { MOVE_NAGS } from '@holyoke/core';
import { actions } from '../state/actions';
import { useEngine } from '../state/engine';
import { gameStore } from '../state/game';
import { focusCommentEditor } from '../state/ui';
import { openDialog, save, saveAs } from '../files/actions';

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/**
 * Global shortcuts: open/save, navigation, undo/redo, NAGs (1–6), delete, comment (C),
 * flip (F), engine (Space). Apart from open/save, ignored while typing in a field or when a dialog or menu
 * is open.
 */
export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === 's' || key === 'o')) {
        e.preventDefault();
        if (key === 'o') void openDialog();
        else if (e.shiftKey) void saveAs();
        else void save();
        return;
      }
      if (isTyping(e.target) || e.altKey) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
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
      else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement))
        useEngine.getState().toggle();
      else if (e.key === 'c' || e.key === 'C') focusCommentEditor();
      else if (e.key === 'Delete' || e.key === 'Backspace') actions.deleteFrom(g.currentId);
      else if (/^[1-6]$/.test(e.key)) actions.toggleNag(g.currentId, MOVE_NAGS[Number(e.key) - 1]!);
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
