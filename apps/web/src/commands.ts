import { notifications } from '@mantine/notifications';
import { extractLine, isMainline, writeGame } from '@holyoke/core';
import { backend } from './files/backends';
import { mergeFiles } from './files/merge';
import { newFile, openDialog, save, saveAs } from './files/actions';
import { actions, canDemote } from './state/actions';
import { useEngine } from './state/engine';
import { useFile } from './state/file';
import { gameStore } from './state/game';
import { useReview } from './state/review';
import { stopLive, useLive } from './live/live';
import { startReview } from './state/reviewRunner';
import {
  LAYOUT_PRESETS,
  cleanLayout,
  presetLayout,
  tabLabel,
  type LayoutPreset,
} from './state/layout';
import { useSettings } from './state/settings';
import { focusCommentEditor, useUi } from './state/ui';
import { mod } from './platform';
import {
  copyBoardImage,
  imageExports,
  openInLichess,
  saveBoardImage,
  shareBoardImage,
} from './export';

/** Something the command palette (⌘K) can do. */
export interface Command {
  id: string;
  label: string;
  group: string;
  /** Keyboard shortcut, as shown. */
  keys?: string;
  keywords?: string[];
  disabled?: boolean;
  run: () => void;
}

const copy = (what: string, text: string) =>
  void navigator.clipboard
    ?.writeText(text)
    .then(() => notifications.show({ message: `Copied ${what}`, autoClose: 1500 }));

/** Every command, with whether it applies right now. Built when the palette opens. */
export function allCommands(): Command[] {
  const images = imageExports();
  const g = gameStore.getState();
  const f = useFile.getState();
  const s = useSettings.getState();
  const ui = useUi.getState();
  const engine = useEngine.getState();
  const { doc, currentId } = g;
  const node = doc.nodes[currentId]!;
  const atRoot = currentId === doc.rootId;
  const toggle = (on: boolean) => (on ? 'Turn off' : 'Turn on');
  const tabs = cleanLayout(s.panelLayout);

  const list: Command[] = [
    // File
    {
      id: 'online',
      group: 'File',
      label: 'Lichess & Chess.com games…',
      keywords: ['lichess', 'chess.com', 'review', 'recent', 'import', 'download', 'my games'],
      run: () => ui.setDialog('online'),
    },
    {
      id: 'live',
      group: 'File',
      label: 'Follow live game…',
      keywords: ['broadcast', 'tournament', 'live', 'watch', 'lichess', 'stream', 'relay'],
      run: () => ui.setDialog('live'),
    },
    ...(useLive.getState().source
      ? [{ id: 'stopLive', group: 'File', label: 'Stop following the live game', run: stopLive }]
      : []),
    { id: 'new', group: 'File', label: 'New file', run: () => void newFile() },
    {
      id: 'open',
      group: 'File',
      label: 'Open file…',
      keys: `${mod}O`,
      run: () => void openDialog(),
    },
    {
      id: 'save',
      group: 'File',
      label: backend.inPlace ? 'Save' : 'Download',
      keys: `${mod}S`,
      run: () => void save(),
    },
    ...(backend.inPlace
      ? [
          {
            id: 'saveAs',
            group: 'File',
            label: 'Save as…',
            keys: `${mod}⇧S`,
            run: () => void saveAs(),
          },
        ]
      : []),
    { id: 'recent', group: 'File', label: 'Recent files…', run: () => ui.setDialog('library') },
    { id: 'paste', group: 'File', label: 'Paste PGN or FEN…', run: () => ui.setDialog('paste') },
    {
      id: 'setup',
      group: 'File',
      label: 'Set up a position…',
      keywords: ['fen', 'editor', 'board'],
      run: () => ui.setDialog('setup'),
    },
    {
      id: 'mergeFiles',
      group: 'File',
      label: 'Merge files into one tree…',
      run: () => void mergeFiles(),
    },

    // Game (the current move)
    {
      id: 'undo',
      group: 'Edit',
      label: 'Undo',
      keys: `${mod}Z`,
      disabled: !g.history.past.length,
      run: g.undo,
    },
    {
      id: 'redo',
      group: 'Edit',
      label: 'Redo',
      keys: `${mod}⇧Z`,
      disabled: !g.history.future.length,
      run: g.redo,
    },
    {
      id: 'comment',
      group: 'Edit',
      label: 'Comment on this move',
      keys: 'C',
      run: focusCommentEditor,
    },
    {
      id: 'promote',
      group: 'Edit',
      label: 'Promote variation',
      disabled: isMainline(doc, currentId),
      run: () => actions.promote(currentId),
    },
    {
      id: 'mainline',
      group: 'Edit',
      label: 'Make main line',
      disabled: isMainline(doc, currentId),
      run: () => actions.makeMainline(currentId),
    },
    {
      id: 'demote',
      group: 'Edit',
      label: 'Demote variation',
      disabled: !canDemote(doc, currentId),
      run: () => actions.demote(currentId),
    },
    {
      id: 'deleteAfter',
      group: 'Edit',
      label: 'Delete moves after this one',
      disabled: node.children.length === 0,
      run: () => actions.deleteAfter(currentId),
    },
    {
      id: 'deleteFrom',
      group: 'Edit',
      label: 'Delete from this move',
      keys: 'Delete',
      disabled: atRoot,
      run: () => actions.deleteFrom(currentId),
    },
    {
      id: 'clearShapes',
      group: 'Edit',
      label: 'Clear arrows and circles',
      disabled: node.shapes.length === 0,
      run: () => actions.clearShapes(currentId),
    },
    // Export
    { id: 'copyFen', group: 'Export', label: 'Copy FEN', run: () => copy('FEN', node.fen) },
    {
      id: 'copyLine',
      group: 'Export',
      label: 'Copy line as PGN',
      run: () => copy('the line as PGN', writeGame(extractLine(doc, currentId))),
    },
    {
      id: 'copyGame',
      group: 'Export',
      label: 'Copy game as PGN',
      run: () => copy('the game as PGN', writeGame(doc)),
    },
    ...(images.share
      ? [{ id: 'shareImage', group: 'Export', label: 'Share board image…', run: shareBoardImage }]
      : []),
    ...(images.copy
      ? [{ id: 'copyImage', group: 'Export', label: 'Copy board image', run: copyBoardImage }]
      : []),
    ...(images.save
      ? [{ id: 'saveImage', group: 'Export', label: 'Save board image', run: saveBoardImage }]
      : []),
    {
      id: 'lichess',
      group: 'Export',
      label: 'Open in Lichess analysis',
      keywords: ['lichess', 'analysis', 'share'],
      run: openInLichess,
    },

    // Navigate
    { id: 'start', group: 'Navigate', label: 'Go to start', keys: 'Home', run: g.toStart },
    { id: 'end', group: 'Navigate', label: 'Go to end of line', keys: 'End', run: g.toEnd },
    {
      id: 'prevBranch',
      group: 'Navigate',
      label: 'Previous branch point',
      keys: '⇧←',
      run: g.previousBranch,
    },
    {
      id: 'nextBranch',
      group: 'Navigate',
      label: 'Next branch point',
      keys: '⇧→',
      run: g.nextBranch,
    },
    { id: 'flip', group: 'Navigate', label: 'Flip board', keys: 'F', run: g.flip },
    {
      id: 'prevGame',
      group: 'Navigate',
      label: 'Previous game in file',
      disabled: f.activeIndex === 0,
      run: () => f.selectGame(f.activeIndex - 1),
    },
    {
      id: 'nextGame',
      group: 'Navigate',
      label: 'Next game in file',
      disabled: f.activeIndex >= f.games.length - 1,
      run: () => f.selectGame(f.activeIndex + 1),
    },

    // Games in the file
    { id: 'addGame', group: 'Games', label: 'New game in this file', run: () => f.addGame() },
    {
      id: 'dupGame',
      group: 'Games',
      label: 'Duplicate game',
      run: () => f.duplicateGame(f.activeIndex),
    },
    {
      id: 'mergeGames',
      group: 'Games',
      label: 'Merge games into one tree…',
      disabled: f.games.length < 2,
      run: () => ui.setDialog('merge'),
    },

    // Review
    {
      id: 'review',
      group: 'Engine',
      label: 'Analyze game (game review)',
      keywords: ['mistakes', 'blunders', 'accuracy', 'graph'],
      disabled: useReview.getState().running,
      run: startReview,
    },
    // Engine
    {
      id: 'engine',
      group: 'Engine',
      label: `${toggle(engine.enabled)} the engine`,
      keywords: ['stockfish', 'analysis'],
      run: engine.toggle,
    },
    {
      id: 'infinite',
      group: 'Engine',
      label: `${toggle(s.engineInfinite)} infinite analysis`,
      run: () => s.set({ engineInfinite: !s.engineInfinite }),
    },
    ...[1, 2, 3, 4, 5].map((n) => ({
      id: `lines${n}`,
      group: 'Engine',
      label: `Show ${n} engine ${n === 1 ? 'line' : 'lines'}`,
      disabled: s.engineLines === n,
      run: () => s.set({ engineLines: n }),
    })),

    // View
    ...tabs.map((t, i) => ({
      id: `tab${i}`,
      group: 'View',
      label: `Show the ${tabLabel(t)} tab`,
      run: () => ui.setPanelTab(i),
    })),
    ...Object.entries(LAYOUT_PRESETS).map(([key, p]) => ({
      id: `layout-${key}`,
      group: 'View',
      label: `Use the ${p.label} panel layout`,
      disabled: s.panelPreset === key,
      run: () => {
        s.set({ panelPreset: key as LayoutPreset, panelLayout: presetLayout(key as LayoutPreset) });
        ui.setPanelTab(0);
      },
    })),
    {
      id: 'density',
      group: 'View',
      label: s.density === 'compact' ? 'Comfortable density' : 'Compact density',
      run: () => s.set({ density: s.density === 'compact' ? 'comfortable' : 'compact' }),
    },
    {
      id: 'arrows',
      group: 'View',
      label: `${toggle(s.variationArrows)} arrows for the next moves`,
      run: () => s.set({ variationArrows: !s.variationArrows }),
    },
    {
      id: 'coords',
      group: 'View',
      label: `${toggle(s.coordinates)} coordinates`,
      run: () => s.set({ coordinates: !s.coordinates }),
    },
    {
      id: 'treeLayout',
      group: 'View',
      label: s.treeLayout === 'compact' ? 'Tree: no crossing lines' : 'Tree: compact',
      run: () => s.set({ treeLayout: s.treeLayout === 'compact' ? 'clear' : 'compact' }),
    },
    {
      id: 'customize',
      group: 'View',
      label: 'Customize the panel',
      keywords: ['tabs', 'views', 'layout', 'arrange'],
      run: () => ui.setCustomizing(true),
    },
    { id: 'settings', group: 'View', label: 'Settings…', run: () => ui.setSettingsOpen(true) },
  ];
  return list;
}
