import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActionIcon, Alert, Button, Menu, Tabs, UnstyledButton } from '@mantine/core';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { notifications } from '@mantine/notifications';
import {
  IconDots,
  IconGripVertical,
  IconLayoutGrid,
  IconPencil,
  IconPlus,
  IconX,
} from '@tabler/icons-react';
import { AnnotationBar } from './AnnotationBar';
import { EngineView } from './EngineView';
import { ReviewView } from './ReviewView';
import { GameInfo } from './GameInfo';
import { GamesList } from './GamesList';
import { LineView } from './LineView';
import { MoveList } from './MoveList';
import { NextMoves } from './NextMoves';
import { TreeView } from './TreeView';
import { useFile } from '../state/file';
import {
  LAYOUT_PRESETS,
  VIEW_IDS,
  VIEW_KIND,
  VIEW_LABELS,
  addTab,
  addView,
  cleanLayout,
  isFlexible,
  moveTab,
  moveView,
  presetLayout,
  removeTab,
  removeView,
  renameTab,
  resizeViews,
  TAB_NAME_MAX,
  tabLabel,
  type LayoutPreset,
  type PanelLayout,
  type PanelTab,
  type PanelView,
  type ViewId,
} from '../state/layout';
import { useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import styles from './Panel.module.scss';

const RENDER: Record<ViewId, () => ReactNode> = {
  engine: () => <EngineView />,
  review: () => <ReviewView />,
  moves: () => <MoveList />,
  line: () => <LineView />,
  next: () => <NextMoves />,
  tree: () => <TreeView />,
  annotate: () => <AnnotationBar />,
  game: () => <GameInfo />,
  games: () => <GamesList />,
};

const MIN_HEIGHT = 48;

// Clicking a tab shouldn't focus it: a focused tab takes the arrow keys and Home/End, which
// should keep moving through the game. (Tabs are still reachable with the Tab key.)
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/**
 * A file with several games needs the game list: if no tab has it, there's a Games tab at the
 * end while the file is open. It isn't part of the layout (which only changes when edited).
 */
function withGamesTab(layout: PanelLayout, gameCount: number): PanelLayout {
  if (gameCount < 2 || layout.some((t) => t.views.some((v) => v.view === 'games'))) {
    return layout;
  }
  return [...layout, { id: 'file-games', views: [{ view: 'games' }] }];
}

/** Change the layout from an edit (it's now the user's own). */
const editLayout = (next: PanelLayout) =>
  useSettings.getState().set({ panelLayout: next, panelPreset: 'custom' });

/**
 * The side panel (below the board on phones): tabs, each a stack of views with draggable
 * dividers between them. "Customize" edits it in place: drag tabs and views to rearrange them
 * (a view dropped on a tab moves there), add and remove them, or start from a preset.
 */
export function Panel() {
  const stored = useSettings((s) => s.panelLayout);
  const layout = useMemo(() => cleanLayout(stored), [stored]);
  const gameCount = useFile((s) => s.games.length);
  const tabs = useMemo(() => withGamesTab(layout, gameCount), [layout, gameCount]);
  // (a tab that's gone, e.g. the file's Games tab once it's down to one game: the first)
  const chosen = useUi((s) => s.panelTab);
  const tab = chosen < tabs.length ? chosen : 0;
  const setTab = useUi((s) => s.setPanelTab);
  const customizing = useUi((s) => s.customizing);

  if (customizing) {
    return <Customizer tabs={layout} active={Math.min(tab, layout.length - 1)} />;
  }

  return (
    <Tabs
      value={String(tab)}
      onChange={(v) => v && setTab(Number(v))}
      className={styles.tabs}
      keepMounted={false}
    >
      <Tabs.List className={styles.tabList}>
        {tabs.map((t, i) => (
          <Tabs.Tab
            key={t.id}
            value={String(i)}
            onMouseDown={keepFocus}
            rightSection={
              t.views[0]?.view === 'games' && gameCount > 1 ? (
                <span className={styles.count}>{gameCount}</span>
              ) : null
            }
          >
            {tabLabel(t)}
          </Tabs.Tab>
        ))}
        <LayoutMenu />
      </Tabs.List>
      {tabs.map((t, i) => (
        <Tabs.Panel key={t.id} value={String(i)} className={styles.panelBody}>
          <Stack tabs={tabs} index={i} />
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}

/** A tab's views, top to bottom, with dividers to resize them. */
function Stack({
  tabs,
  index,
  customizing = false,
}: {
  tabs: PanelLayout;
  index: number;
  customizing?: boolean;
}) {
  const tab = tabs[index]!;
  const errors = useFile((s) => s.games[s.activeIndex]?.errors);
  const ref = useRef<HTMLDivElement>(null);
  const showErrors =
    !customizing &&
    errors?.length &&
    tab.views.some((v) => v.view === 'moves' || v.view === 'tree');

  // The comment box at the bottom of a tab whose views all fit their content: space above it.
  const last = tab.views.length - 1;
  const pinLast =
    !customizing &&
    tab.views[last]?.view === 'annotate' &&
    !tab.views.some((v) => isFlexible(v.view));

  const items = tab.views.map((v, i) => {
    const prev = i - 1;
    return (
      <Fragment key={v.view}>
        {pinLast && i === last && <div className={styles.spacer} />}
        <ViewSection
          tabs={tabs}
          tabIndex={index}
          index={i}
          item={v}
          customizing={customizing}
          divider={
            prev >= 0 ? (
              <Divider tabs={tabs} tabIndex={index} above={prev} below={i} stack={ref} />
            ) : null
          }
        />
      </Fragment>
    );
  });

  return (
    <div ref={ref} className={styles.stack} data-customizing={customizing || undefined}>
      {showErrors ? (
        <Alert color="yellow" className={styles.alert} title="Part of this game couldn’t be read">
          {errors.slice(0, 3).join(' ')}
        </Alert>
      ) : null}
      {customizing ? (
        <SortableContext
          items={tab.views.map((v) => `view:${v.view}`)}
          strategy={verticalListSortingStrategy}
        >
          {items}
        </SortableContext>
      ) : (
        items
      )}
      {customizing && <AddViewMenu tabs={tabs} tabIndex={index} />}
    </div>
  );
}

function sizeStyle(v: PanelView): React.CSSProperties {
  if (isFlexible(v.view)) return { flex: `${v.size ?? 1} 1 0` };
  return v.size ? { flex: 'none', height: v.size, maxHeight: 'none' } : {};
}

interface SectionProps {
  tabs: PanelLayout;
  tabIndex: number;
  index: number;
  item: PanelView;
  customizing: boolean;
  divider: ReactNode;
}

function ViewSection(props: SectionProps) {
  if (props.customizing) return <SortableSection {...props} />;
  const { item, index, divider } = props;
  return (
    <>
      {divider}
      <section
        style={sizeStyle(item)}
        className={styles[VIEW_KIND[item.view]]}
        data-view={item.view}
        data-index={index}
        aria-label={VIEW_LABELS[item.view]}
      >
        <div className={styles.viewBody}>{RENDER[item.view]()}</div>
      </section>
    </>
  );
}

/** A view while customizing: a bar to drag it by and a menu; its content can't be used. */
function SortableSection({ tabs, tabIndex, index, item, divider }: SectionProps) {
  const { view } = item;
  const sortable = useSortable({ id: `view:${view}` });
  const style: React.CSSProperties = {
    ...sizeStyle(item),
    transform: CSS.Translate.toString(sortable.transform),
    transition: sortable.transition,
  };
  return (
    <>
      {divider}
      <section
        ref={sortable.setNodeRef}
        style={style}
        className={styles[VIEW_KIND[view]]}
        data-view={view}
        data-index={index}
        data-dragging={sortable.isDragging || undefined}
        aria-label={VIEW_LABELS[view]}
      >
        <div className={styles.viewBar}>
          <UnstyledButton
            className={styles.grip}
            aria-label={`Drag ${VIEW_LABELS[view]}`}
            {...sortable.attributes}
            {...sortable.listeners}
          >
            <IconGripVertical size={16} />
          </UnstyledButton>
          <span className={styles.viewName}>{VIEW_LABELS[view]}</span>
          <ViewMenu tabs={tabs} tabIndex={tabIndex} index={index} />
        </div>
        <div className={styles.viewBody} inert>
          {RENDER[view]()}
        </div>
      </section>
    </>
  );
}

/** Move up/down, to another tab or a new one, or remove. */
function ViewMenu({
  tabs,
  tabIndex,
  index,
}: {
  tabs: PanelLayout;
  tabIndex: number;
  index: number;
}) {
  const tab = tabs[tabIndex]!;
  const view = tab.views[index]!.view;
  const others = tabs
    .map((t, i) => ({ t, i }))
    .filter(({ t, i }) => i !== tabIndex && !t.views.some((v) => v.view === view));
  const go = (next: PanelLayout, showTab?: number) => {
    editLayout(next);
    if (showTab !== undefined) useUi.getState().setPanelTab(showTab);
  };
  return (
    <Menu position="bottom-end" shadow="md" withinPortal>
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={`${VIEW_LABELS[view]} options`}
        >
          <IconDots size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          disabled={index === 0}
          onClick={() => go(moveView(tabs, tabIndex, index, tabIndex, index - 1))}
        >
          Move up
        </Menu.Item>
        <Menu.Item
          disabled={index === tab.views.length - 1}
          onClick={() => go(moveView(tabs, tabIndex, index, tabIndex, index + 1))}
        >
          Move down
        </Menu.Item>
        <Menu.Divider />
        {others.map(({ t, i }) => (
          <Menu.Item
            key={t.id}
            onClick={() => {
              const next = moveView(tabs, tabIndex, index, i);
              go(
                next,
                next.findIndex((x) => x.id === t.id),
              );
            }}
          >
            Move to the {tabLabel(t)} tab
          </Menu.Item>
        ))}
        <Menu.Item
          disabled={tab.views.length === 1}
          onClick={() => {
            const withTab = addTab(tabs, view, tabIndex);
            go(removeView(withTab, tabIndex, index), tabIndex + 1);
          }}
        >
          Move to a new tab
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          color="red"
          disabled={tabs.length === 1 && tab.views.length === 1}
          onClick={() => go(removeView(tabs, tabIndex, index))}
        >
          Remove
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

function AddViewMenu({ tabs, tabIndex }: { tabs: PanelLayout; tabIndex: number }) {
  const present = new Set(tabs[tabIndex]!.views.map((v) => v.view));
  const missing = VIEW_IDS.filter((v) => !present.has(v));
  if (!missing.length) return null;
  return (
    <Menu position="bottom-start" shadow="md" withinPortal>
      <Menu.Target>
        <Button
          variant="subtle"
          color="gray"
          size="xs"
          leftSection={<IconPlus size={14} />}
          className={styles.addView}
        >
          Add a view to this tab
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {missing.map((v) => (
          <Menu.Item key={v} onClick={() => editLayout(addView(tabs, tabIndex, v))}>
            {VIEW_LABELS[v]}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

/**
 * Drag to share the space between the views above and below. A view sized to its content
 * gets a fixed height; between two views that fill, it changes their shares. Double-click to
 * reset; arrow keys move it too.
 */
function Divider({
  tabs,
  tabIndex,
  above,
  below,
  stack,
}: {
  tabs: PanelLayout;
  tabIndex: number;
  /** The views on either side (not always neighbours: a hidden view may be between them). */
  above: number;
  below: number;
  stack: React.RefObject<HTMLDivElement | null>;
}) {
  const tab = tabs[tabIndex]!;
  const a = tab.views[above]!;
  const b = tab.views[below]!;
  const drag = useRef<{ y: number; ha: number; hb: number } | null>(null);
  const height = (i: number) =>
    stack.current?.querySelector<HTMLElement>(`:scope > section[data-index="${i}"]`)
      ?.offsetHeight ?? 0;

  const resize = (dy: number, ha: number, hb: number) => {
    const s = useSettings.getState();
    let sizes: Record<number, number | undefined>;
    // Two views sized to their content: size the one away from the space that gives way (a
    // view that fills, above it, or the space over a comment box pinned to the bottom), so the
    // divider follows the pointer. E.g. the comment box under the tree and the next moves.
    const gives =
      tab.views.slice(0, above).some((v) => isFlexible(v.view)) ||
      (below === tab.views.length - 1 &&
        b.view === 'annotate' &&
        !tab.views.some((v) => isFlexible(v.view)));
    if (!isFlexible(a.view) && !isFlexible(b.view) && gives) {
      sizes = { [below]: Math.max(MIN_HEIGHT, Math.round(hb - dy)) };
    } else if (!isFlexible(a.view)) {
      sizes = { [above]: Math.max(MIN_HEIGHT, Math.round(ha + dy)) };
    } else if (!isFlexible(b.view)) {
      sizes = { [below]: Math.max(MIN_HEIGHT, Math.round(hb - dy)) };
    } else {
      // two views that fill: split their combined share by their new heights
      const total = (a.size ?? 1) + (b.size ?? 1);
      const top = Math.min(Math.max(ha + dy, MIN_HEIGHT), ha + hb - MIN_HEIGHT);
      const wa = (total * top) / (ha + hb);
      sizes = { [above]: wa, [below]: total - wa };
    }
    s.set({ panelLayout: resizeViews(tabs, tabIndex, sizes) }); // keeps the preset name
  };

  return (
    <div
      className={styles.divider}
      role="separator"
      aria-orientation="horizontal"
      aria-label={`Resize ${VIEW_LABELS[a.view]} and ${VIEW_LABELS[b.view]}`}
      tabIndex={0}
      onPointerDown={(e) => {
        drag.current = { y: e.clientY, ha: height(above), hb: height(below) };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // (a pointer that's already gone)
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) resize(e.clientY - d.y, d.ha, d.hb);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (d && e.clientY !== d.y) resize(e.clientY - d.y, d.ha, d.hb);
      }}
      onPointerCancel={() => (drag.current = null)}
      onDoubleClick={() =>
        useSettings.getState().set({
          panelLayout: resizeViews(tabs, tabIndex, { [above]: undefined, [below]: undefined }),
        })
      }
      onKeyDown={(e) => {
        const step = e.key === 'ArrowUp' ? -16 : e.key === 'ArrowDown' ? 16 : 0;
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        resize(step, height(above), height(below));
      }}
    />
  );
}

// ---- Customize mode ----

/** Tabs and views first, then the pointer's closest target. */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : closestCenter(args);
};

function Customizer({ tabs, active }: { tabs: PanelLayout; active: number }) {
  const setTab = useUi((s) => s.setPanelTab);
  const [dragging, setDragging] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragStart = (e: DragStartEvent) => setDragging(String(e.active.id));
  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    setDragging(null);
    if (!over) return;
    const [kind, id] = String(a.id).split(':') as [string, string];
    const [overKind, overId] = String(over.id).split(':') as [string, string];
    const tabAt = (tid: string) => tabs.findIndex((t) => t.id === tid);
    if (kind === 'tab' && overKind === 'tab') {
      const from = tabAt(id);
      const to = tabAt(overId);
      if (from !== to) {
        editLayout(moveTab(tabs, from, to));
        if (from === active) setTab(to);
      }
      return;
    }
    if (kind !== 'view') return;
    const from = tabs[active]!.views.findIndex((v) => v.view === id);
    if (overKind === 'view') {
      const to = tabs[active]!.views.findIndex((v) => v.view === overId);
      if (to >= 0 && to !== from) editLayout(moveView(tabs, active, from, active, to));
    } else if (overKind === 'tab') {
      const target = tabs[tabAt(overId)]!;
      if (target.id === tabs[active]!.id) return;
      const next = moveView(tabs, active, from, tabAt(overId));
      if (next === tabs) return; // that tab already has this view
      editLayout(next);
      setTab(next.findIndex((t) => t.id === target.id));
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <div className={styles.tabs} data-customizing>
        <div className={styles.customizeBar}>
          <span className={styles.customizeHint}>
            Drag tabs and views to rearrange. Drop a view on a tab to move it there.
          </span>
          <Button size="xs" color="dark" onClick={() => useUi.getState().setCustomizing(false)}>
            Done
          </Button>
        </div>
        <div className={styles.chipBar} role="tablist" aria-label="Tabs">
          <SortableContext
            items={tabs.map((t) => `tab:${t.id}`)}
            strategy={horizontalListSortingStrategy}
          >
            {tabs.map((t, i) => (
              <TabChip
                key={t.id}
                tab={t}
                selected={i === active}
                canRemove={tabs.length > 1}
                onSelect={() => setTab(i)}
                onRename={(name) => editLayout(renameTab(tabs, i, name))}
                onRemove={() => {
                  editLayout(removeTab(tabs, i));
                  if (active >= i && active > 0) setTab(active - 1);
                }}
              />
            ))}
          </SortableContext>
          <Menu position="bottom-end" shadow="md" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label="Add a tab">
                <IconPlus size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>New tab with</Menu.Label>
              {VIEW_IDS.map((v) => (
                <Menu.Item
                  key={v}
                  onClick={() => {
                    editLayout(addTab(tabs, v));
                    setTab(tabs.length);
                  }}
                >
                  {VIEW_LABELS[v]}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        </div>
        <div className={styles.panelBody}>
          <Stack tabs={tabs} index={active} customizing />
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging ? (
          <div className={styles.dragChip}>
            {dragging.startsWith('tab:')
              ? tabLabel(tabs.find((t) => `tab:${t.id}` === dragging)!)
              : VIEW_LABELS[dragging.slice(5) as ViewId]}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function TabChip({
  tab,
  selected,
  canRemove,
  onSelect,
  onRename,
  onRemove,
}: {
  tab: PanelTab;
  selected: boolean;
  canRemove: boolean;
  onSelect: () => void;
  onRename: (name: string) => void;
  onRemove: () => void;
}) {
  const sortable = useSortable({ id: `tab:${tab.id}` });
  const [editing, setEditing] = useState(false);
  // a view dragged over a tab chip lands in that tab
  const viewOver = sortable.isOver && String(sortable.active?.id).startsWith('view:');
  return (
    <div
      ref={sortable.setNodeRef}
      className={styles.chip}
      data-selected={selected || undefined}
      data-over={viewOver || undefined}
      data-dragging={sortable.isDragging || undefined}
      style={{
        transform: CSS.Translate.toString(sortable.transform),
        transition: sortable.transition,
      }}
    >
      {editing ? (
        <TabNameInput
          tab={tab}
          onDone={(name) => {
            setEditing(false);
            if (name !== undefined) onRename(name);
          }}
        />
      ) : (
        <UnstyledButton
          {...sortable.attributes}
          {...sortable.listeners}
          role="tab"
          aria-selected={selected}
          className={styles.chipLabel}
          onClick={onSelect}
          onDoubleClick={() => setEditing(true)}
        >
          {tabLabel(tab)}
        </UnstyledButton>
      )}
      {selected && !editing && (
        <ActionIcon
          variant="subtle"
          color="gray"
          size="xs"
          aria-label={`Rename the ${tabLabel(tab)} tab`}
          onClick={() => setEditing(true)}
        >
          <IconPencil size={12} />
        </ActionIcon>
      )}
      {canRemove && (
        <ActionIcon
          variant="subtle"
          color="gray"
          size="xs"
          aria-label={`Remove the ${tabLabel(tab)} tab`}
          onClick={onRemove}
        >
          <IconX size={12} />
        </ActionIcon>
      )}
    </div>
  );
}

/**
 * A tab's name, being edited: Enter or leaving keeps it, Escape doesn't. Left empty, the tab
 * goes back to being named after its views.
 */
function TabNameInput({ tab, onDone }: { tab: PanelTab; onDone: (name?: string) => void }) {
  const [value, setValue] = useState(tab.name ?? '');
  return (
    <input
      className={styles.chipInput}
      // eslint-disable-next-line jsx-a11y/no-autofocus -- it appears because they asked to rename
      autoFocus
      aria-label="Tab name"
      value={value}
      placeholder={tabLabel({ ...tab, name: undefined })}
      maxLength={TAB_NAME_MAX}
      size={Math.max(6, (value || tabLabel({ ...tab, name: undefined })).length + 1)}
      onChange={(e) => setValue(e.currentTarget.value)}
      onBlur={() => onDone(value)}
      onKeyDown={(e) => {
        e.stopPropagation(); // (not the panel's or the app's keys)
        if (e.key === 'Enter') onDone(value);
        if (e.key === 'Escape') onDone();
      }}
    />
  );
}

/** Replace the whole panel (every tab) with a preset, with a way back. */
function applyPreset(key: LayoutPreset) {
  const before = useSettings.getState();
  const undo = { panelLayout: before.panelLayout, panelPreset: before.panelPreset };
  const tab = useUi.getState().panelTab;
  before.set({ panelPreset: key, panelLayout: presetLayout(key) });
  useUi.getState().setPanelTab(0);
  const id = notifications.show({
    autoClose: 6000,
    message: (
      <>
        All tabs replaced with the {LAYOUT_PRESETS[key].label} layout.{' '}
        <UnstyledButton
          className={styles.undo}
          onClick={() => {
            useSettings.getState().set(undo);
            useUi.getState().setPanelTab(tab);
            notifications.hide(id);
          }}
        >
          Undo
        </UnstyledButton>
      </>
    ),
  });
}

/** The panel's layouts: a preset, or "Custom…" to edit the tabs and views. */
function LayoutMenu() {
  const preset = useSettings((s) => s.panelPreset);
  return (
    <Menu position="bottom-end" shadow="md" withinPortal width={280}>
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          className={styles.customize}
          aria-label="Customize the panel"
        >
          <IconLayoutGrid size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Panel layout</Menu.Label>
        {Object.entries(LAYOUT_PRESETS).map(([key, p]) => (
          <Menu.Item
            key={key}
            rightSection={preset === key ? '✓' : null}
            onClick={() => preset !== key && applyPreset(key as LayoutPreset)}
          >
            <div>{p.label}</div>
            <div className={styles.presetDescription}>{p.description}</div>
            <div className={styles.presetTabs}>
              {presetLayout(key as LayoutPreset).map((t) => (
                <span key={t.id}>{tabLabel(t)}</span>
              ))}
            </div>
          </Menu.Item>
        ))}
        <Menu.Divider />
        <Menu.Item
          rightSection={preset === 'custom' ? '✓' : null}
          onClick={() => useUi.getState().setCustomizing(true)}
        >
          <div>Custom…</div>
          <div className={styles.presetDescription}>Arrange the tabs and views yourself</div>
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
