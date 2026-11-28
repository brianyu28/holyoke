import { create } from 'zustand';
import type { Brush } from '@holyoke/board';
import type { NodeId } from '@holyoke/core';
import { cleanLayout } from './layout';
import { useSettings } from './settings';

interface UiState {
  /** Variations shown collapsed, by their first move. */
  collapsed: ReadonlySet<NodeId>;
  toggleCollapsed: (id: NodeId) => void;
  /** Open context menu for a move, at viewport coordinates. */
  menu: { id: NodeId; x: number; y: number } | null;
  openMenu: (id: NodeId, x: number, y: number) => void;
  closeMenu: () => void;
  /** Brush for drawing arrows/circles without modifier keys (and on touch). */
  brush: Extract<Brush, 'green' | 'red' | 'blue' | 'yellow'>;
  setBrush: (brush: UiState['brush']) => void;
  /** Index of the side panel's open tab (see settings.panelLayout). */
  panelTab: number;
  setPanelTab: (tab: number) => void;
  /** The Games tab's search. */
  gamesQuery: string;
  setGamesQuery: (q: string) => void;
  treeZoom: number;
  setTreeZoom: (zoom: number) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  /** Editing the panel's tabs and views in place. */
  customizing: boolean;
  setCustomizing: (on: boolean) => void;
  dialog: 'paste' | 'library' | 'import' | 'setup' | 'merge' | 'recent' | null;
  setDialog: (dialog: UiState['dialog']) => void;
}

export const useUi = create<UiState>()((set) => ({
  collapsed: new Set(),
  toggleCollapsed: (id) =>
    set((s) => {
      const next = new Set(s.collapsed);
      if (!next.delete(id)) next.add(id);
      return { collapsed: next };
    }),
  menu: null,
  openMenu: (id, x, y) => set({ menu: { id, x, y } }),
  closeMenu: () => set({ menu: null }),
  brush: 'green',
  setBrush: (brush) => set({ brush }),
  panelTab: 0,
  setPanelTab: (panelTab) => set({ panelTab }),
  gamesQuery: '',
  setGamesQuery: (gamesQuery) => set({ gamesQuery }),
  treeZoom: 1,
  setTreeZoom: (z) => set({ treeZoom: Math.min(2, Math.max(0.4, z)) }),
  customizing: false,
  setCustomizing: (customizing) => set({ customizing }),
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  dialog: null,
  setDialog: (dialog) => set({ dialog }),
}));

/** Focus the comment editor (it registers itself under this id). */
export const COMMENT_EDITOR_ID = 'holyoke-comment-editor';
export function focusCommentEditor() {
  // switch to a tab with the comment editor, unless this one has it
  const tabs = cleanLayout(useSettings.getState().panelLayout);
  const { panelTab, setPanelTab } = useUi.getState();
  const hasEditor = (t: (typeof tabs)[number] | undefined) =>
    !!t?.views.some((v) => v.view === 'annotate');
  if (!hasEditor(tabs[panelTab])) {
    const i = tabs.findIndex(hasEditor);
    if (i < 0) return;
    setPanelTab(i);
  }
  requestAnimationFrame(() => document.getElementById(COMMENT_EDITOR_ID)?.focus());
}
