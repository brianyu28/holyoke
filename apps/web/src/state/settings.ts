import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_BOARD_THEME, DEFAULT_PIECE_SET } from '@holyoke/board';
import type { TreeLayoutMode } from './treeLayout';
import {
  LAYOUT_PRESETS,
  cleanLayout,
  presetLayout,
  sameShape,
  type LayoutPreset,
  type PanelLayout,
} from './layout';

/** What happens when a played move differs from the moves already in the game. */
export type MoveEntryMode = 'variation' | 'ask';

export type Density = 'comfortable' | 'compact';
export type TreeDirection = 'horizontal' | 'vertical';

export interface Settings {
  boardTheme: string;
  pieceSet: string;
  coordinates: boolean;
  /** Arrows for the moves that follow the current position (main line and variations). */
  variationArrows: boolean;
  animation: boolean;
  moveEntry: MoveEntryMode;
  density: Density;
  treeDirection: TreeDirection;
  treeLayout: TreeLayoutMode;
  /** Engine lines shown (MultiPV), 1–5. */
  engineLines: number;
  /** Keep analysing past the usual depth (uses more battery). */
  engineInfinite: boolean;
  /** Arrows for the engine's best moves. */
  engineArrows: boolean;
  /** Board width on phones and portrait tablets, as a fraction of the screen width. */
  boardScale: number;
  /** Which views the side panel shows, as tabs of stacked views. */
  panelLayout: PanelLayout;
  /** The preset `panelLayout` came from, or 'custom' once edited. */
  panelPreset: LayoutPreset | 'custom';
}

export const DEFAULT_SETTINGS: Settings = {
  boardTheme: DEFAULT_BOARD_THEME.name,
  pieceSet: DEFAULT_PIECE_SET,
  coordinates: true,
  variationArrows: true,
  animation: true,
  moveEntry: 'variation',
  density: 'comfortable',
  treeDirection: 'horizontal',
  treeLayout: 'clear',
  boardScale: 1,
  engineLines: 2,
  engineInfinite: false,
  engineArrows: true,
  panelLayout: presetLayout('standard'),
  panelPreset: 'standard',
};

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void;
  reset: () => void;
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    {
      name: 'holyoke.settings',
      version: 2,
      // Version 1 stored the panel layout as lists of view names; `merge` converts it. (Without
      // a migrate function, zustand would drop older saved settings altogether.)
      migrate: (persisted) => persisted as Settings,
      merge: (persisted, current) => {
        const s = { ...current, ...(persisted as Partial<Settings>) };
        s.panelLayout = cleanLayout(s.panelLayout); // (also reads version 1's lists of names)
        // A preset's layout follows the preset when it changes (e.g. new views), but keeps
        // the user's resized views when it hasn't.
        if (s.panelPreset !== 'custom' && LAYOUT_PRESETS[s.panelPreset]) {
          const preset = presetLayout(s.panelPreset);
          if (!sameShape(preset, s.panelLayout)) s.panelLayout = preset;
        }
        return s;
      },
    },
  ),
);
