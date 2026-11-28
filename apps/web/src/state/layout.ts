/** The views that can be shown in the side panel, and how they're arranged into tabs. */
export const VIEW_IDS = [
  'engine',
  'moves',
  'line',
  'next',
  'tree',
  'annotate',
  'game',
  'games',
] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export const VIEW_LABELS: Record<ViewId, string> = {
  engine: 'Engine',
  moves: 'Moves',
  line: 'Line',
  next: 'Next moves',
  tree: 'Tree',
  annotate: 'Annotate',
  game: 'Game',
  games: 'Games',
};

/** Each tab is a stack of views, top to bottom. */
export type PanelLayout = ViewId[][];

export const LAYOUT_PRESETS = {
  standard: {
    label: 'Standard',
    description: 'Move list, with the tree in its own tab',
    tabs: [['engine', 'moves', 'annotate'], ['engine', 'tree', 'annotate'], ['game'], ['games']],
  },
  study: {
    label: 'Study',
    description: 'The current line and the moves from here, above the move list',
    tabs: [
      ['engine', 'line', 'next', 'moves', 'annotate'],
      ['engine', 'tree', 'annotate'],
      ['game'],
      ['games'],
    ],
  },
  tree: {
    label: 'Tree',
    description: 'The tree first, with the next moves under it',
    tabs: [
      ['engine', 'tree', 'next', 'annotate'],
      ['engine', 'moves', 'annotate'],
      ['game'],
      ['games'],
    ],
  },
  database: {
    label: 'Database',
    description: 'For files with many games: the game list first',
    tabs: [['games'], ['engine', 'moves', 'annotate'], ['game'], ['tree']],
  },
} satisfies Record<string, { label: string; description: string; tabs: PanelLayout }>;

export type LayoutPreset = keyof typeof LAYOUT_PRESETS;

/** Drop empty tabs and unknown views; fall back to the standard layout if nothing's left. */
export function cleanLayout(tabs: readonly (readonly string[])[]): PanelLayout {
  const known = new Set<string>(VIEW_IDS);
  const out = tabs
    .map((t) => [...new Set(t)].filter((v): v is ViewId => known.has(v)))
    .filter((t) => t.length > 0);
  return out.length ? out : LAYOUT_PRESETS.standard.tabs;
}

/** The tab's name: its first view's label (the engine bar doesn't count: it sits on top). */
export const tabLabel = (tab: readonly ViewId[]) =>
  VIEW_LABELS[tab.find((v) => v !== 'engine') ?? tab[0]!];
