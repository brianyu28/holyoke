/** The views that can be shown in the side panel, and how they're arranged into tabs. */
export const VIEW_IDS = [
  'engine',
  'review',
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
  review: 'Review',
  moves: 'Moves',
  line: 'Line',
  next: 'Next moves',
  tree: 'Tree',
  annotate: 'Annotate',
  game: 'Game',
  games: 'Games',
};

/**
 * How a view sits in a stack: `fill` views share the space left over (and scroll), `self`
 * views do too but scroll themselves, `fit` views take their content's height.
 */
export const VIEW_KIND: Record<ViewId, 'fill' | 'fit' | 'self'> = {
  engine: 'fit',
  review: 'fit',
  moves: 'fill',
  line: 'fit',
  next: 'fit',
  tree: 'self',
  annotate: 'fit',
  game: 'fill',
  games: 'self',
};

export const isFlexible = (view: ViewId) => VIEW_KIND[view] !== 'fit';

export interface PanelView {
  view: ViewId;
  /**
   * Set by dragging the divider below or above it: for a flexible view, its share of the space
   * (a weight, 1 by default); for a `fit` view, a fixed height in pixels (else its content's).
   */
  size?: number;
}

/** A tab: a stack of views, top to bottom. */
export interface PanelTab {
  id: string;
  views: PanelView[];
}

export type PanelLayout = PanelTab[];

const PRESETS = {
  standard: {
    label: 'Standard',
    description: 'Move list, with the tree in its own tab',
    tabs: [
      ['engine', 'review', 'moves', 'annotate'],
      ['engine', 'tree', 'annotate'],
      ['game'],
      ['games'],
    ],
  },
  study: {
    label: 'Study',
    description: 'The current line and the moves from here, above the move list',
    tabs: [
      ['engine', 'review', 'line', 'next', 'moves', 'annotate'],
      ['engine', 'tree', 'annotate'],
      ['game'],
      ['games'],
    ],
  },
  tree: {
    label: 'Tree',
    description: 'The tree first, with the next moves under it',
    tabs: [
      ['engine', 'review', 'tree', 'next', 'annotate'],
      ['engine', 'moves', 'annotate'],
      ['game'],
      ['games'],
    ],
  },
  database: {
    label: 'Database',
    description: 'For files with many games: the game list first',
    tabs: [['games'], ['engine', 'review', 'moves', 'annotate'], ['game'], ['tree']],
  },
} satisfies Record<string, { label: string; description: string; tabs: ViewId[][] }>;

export type LayoutPreset = keyof typeof PRESETS;
export const LAYOUT_PRESETS: Readonly<
  Record<LayoutPreset, { label: string; description: string }>
> = PRESETS;

export function presetLayout(preset: LayoutPreset): PanelLayout {
  return PRESETS[preset].tabs.map((views, i) => ({
    id: `${preset}-${i}`,
    views: views.map((view) => ({ view })),
  }));
}

/** Same tabs and views (ignoring sizes and ids)? */
export const sameShape = (a: PanelLayout, b: PanelLayout) =>
  JSON.stringify(a.map((t) => t.views.map((v) => v.view))) ===
  JSON.stringify(b.map((t) => t.views.map((v) => v.view)));

let nextId = 0;
export const newTabId = () => `tab-${Date.now().toString(36)}-${nextId++}`;

/**
 * Make a stored layout safe to use: accepts the old form (lists of view names) too, drops
 * unknown and repeated views and empty tabs, and gives every tab a unique id. Falls back to
 * the standard layout if nothing's left.
 */
export function cleanLayout(input: unknown): PanelLayout {
  const known = new Set<string>(VIEW_IDS);
  const ids = new Set<string>();
  const out: PanelLayout = [];
  for (const raw of Array.isArray(input) ? input : []) {
    const tab = raw as Partial<PanelTab> | unknown[];
    const items: unknown[] = Array.isArray(tab) ? tab : Array.isArray(tab.views) ? tab.views : [];
    const seen = new Set<string>();
    const views: PanelView[] = [];
    for (const item of items) {
      const v: { view?: unknown; size?: unknown } | null =
        typeof item === 'string'
          ? { view: item }
          : (item as { view?: unknown; size?: unknown } | null);
      if (!v || typeof v.view !== 'string' || !known.has(v.view) || seen.has(v.view)) continue;
      seen.add(v.view);
      const size = typeof v.size === 'number' && v.size > 0 ? v.size : undefined;
      views.push(size ? { view: v.view as ViewId, size } : { view: v.view as ViewId });
    }
    if (!views.length) continue;
    let id = !Array.isArray(tab) && typeof tab.id === 'string' ? tab.id : '';
    if (!id || ids.has(id)) id = newTabId();
    ids.add(id);
    out.push({ id, views });
  }
  return out.length ? out : presetLayout('standard');
}

/** The tab's name: its first view's label (the engine and review don't count: they sit on top). */
export const tabLabel = (tab: PanelTab) =>
  VIEW_LABELS[
    (tab.views.find((v) => v.view !== 'engine' && v.view !== 'review') ?? tab.views[0]!).view
  ];

// Edits. Each returns a new layout.

export function moveTab(layout: PanelLayout, from: number, to: number): PanelLayout {
  if (from === to || !layout[from] || to < 0 || to >= layout.length) return layout;
  return layout.toSpliced(from, 1).toSpliced(to, 0, layout[from]!);
}

export function removeTab(layout: PanelLayout, index: number): PanelLayout {
  return layout.length > 1 ? layout.toSpliced(index, 1) : layout;
}

/** A new tab with one view, after `after` (default: at the end). */
export function addTab(layout: PanelLayout, view: ViewId, after = layout.length - 1): PanelLayout {
  return layout.toSpliced(after + 1, 0, { id: newTabId(), views: [{ view }] });
}

/** Add a view to a tab (at `at`, default the end); no change if the tab already has it. */
export function addView(layout: PanelLayout, tab: number, view: ViewId, at?: number): PanelLayout {
  const t = layout[tab];
  if (!t || t.views.some((v) => v.view === view)) return layout;
  const views = t.views.toSpliced(at ?? t.views.length, 0, { view });
  return layout.with(tab, { ...t, views });
}

/** Remove a view; a tab left empty goes too (but the last view of the last tab stays). */
export function removeView(layout: PanelLayout, tab: number, index: number): PanelLayout {
  const t = layout[tab];
  if (!t?.views[index]) return layout;
  if (t.views.length === 1) return removeTab(layout, tab);
  return layout.with(tab, { ...t, views: t.views.toSpliced(index, 1) });
}

/**
 * Move a view within a tab or to another (at `to`, default the end of that tab). Moving it
 * to a tab that already has it does nothing. A tab left empty is removed.
 */
export function moveView(
  layout: PanelLayout,
  fromTab: number,
  from: number,
  toTab: number,
  to?: number,
): PanelLayout {
  const src = layout[fromTab];
  const item = src?.views[from];
  const dst = layout[toTab];
  if (!src || !item || !dst) return layout;
  if (fromTab === toTab) {
    const at = Math.min(to ?? src.views.length - 1, src.views.length - 1);
    if (at === from) return layout;
    const views = src.views.toSpliced(from, 1).toSpliced(at, 0, item);
    return layout.with(fromTab, { ...src, views });
  }
  if (dst.views.some((v) => v.view === item.view)) return layout;
  let next = layout.with(toTab, {
    ...dst,
    views: dst.views.toSpliced(to ?? dst.views.length, 0, { view: item.view }),
  });
  next = next.with(fromTab, { ...src, views: src.views.toSpliced(from, 1) });
  return next.filter((t) => t.views.length > 0);
}

/** Set views' sizes (see PanelView.size); undefined resets to the default. */
export function resizeViews(
  layout: PanelLayout,
  tab: number,
  sizes: Record<number, number | undefined>,
): PanelLayout {
  const t = layout[tab];
  if (!t) return layout;
  const views = t.views.map((v, i) => {
    if (!(i in sizes)) return v;
    const size = sizes[i];
    return size === undefined ? { view: v.view } : { view: v.view, size };
  });
  return layout.with(tab, { ...t, views });
}
