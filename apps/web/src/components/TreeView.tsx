import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Group } from '@mantine/core';
import {
  IconArrowsHorizontal,
  IconArrowsVertical,
  IconFocusCentered,
  IconZoomIn,
  IconZoomOut,
} from '@tabler/icons-react';
import { MOVE_NAGS, isWhiteMove, moveNumber, pathTo, type NodeId } from '@holyoke/core';
import { forwardLine, gameStore, useGame } from '../state/game';
import { useSettings } from '../state/settings';
import { layoutTree, type TreeCell } from '../state/treeLayout';
import { useUi } from '../state/ui';
import { useLongPress } from '../hooks/useLongPress';
import { ToolButton } from './ToolButton';
import styles from './TreeView.module.scss';

const SIZES = {
  comfortable: { pillW: 46, pillH: 22, gap: 10, laneGap: 12, font: 11 },
  compact: { pillW: 38, pillH: 18, gap: 6, laneGap: 8, font: 10 },
};
const PAD = 24;
/** The move-number ruler along the top (or left, laid out top to bottom). */
const RULER = { horizontal: 18, vertical: 26 };
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2;

interface Geometry {
  horizontal: boolean;
  /** Distance between consecutive moves, and between lanes (variations). */
  step: number;
  lane: number;
  pillW: number;
  pillH: number;
  font: number;
  /** Where the first lane is, clear of the ruler. */
  cross: number;
}

const point = (g: Geometry, depth: number, lane: number) =>
  g.horizontal
    ? { x: PAD + depth * g.step, y: g.cross + lane * g.lane }
    : { x: g.cross + lane * g.lane, y: PAD + depth * g.step };

/**
 * The game as a graph (like Sabaki's game tree): moves are pills, the main line runs along the
 * top (or left), variations branch below it. The current line is drawn solid, the rest faded.
 * Scroll or drag to pan; ⌘/Ctrl+wheel or pinch to zoom.
 */
export function TreeView() {
  const doc = useGame((s) => s.doc);
  const currentId = useGame((s) => s.currentId);
  const lastChild = useGame((s) => s.lastChild);
  const density = useSettings((s) => s.density);
  const direction = useSettings((s) => s.treeDirection);
  const mode = useSettings((s) => s.treeLayout);
  const zoom = useUi((s) => s.treeZoom);
  const setZoom = useUi((s) => s.setTreeZoom);

  const layout = useMemo(() => layoutTree(doc, mode), [doc, mode]);
  const geo = useMemo<Geometry>(() => {
    const sz = SIZES[density];
    const horizontal = direction === 'horizontal';
    const along = horizontal ? sz.pillW + sz.gap : sz.pillH + sz.gap;
    const across = horizontal ? sz.pillH + sz.laneGap : sz.pillW + sz.laneGap;
    const pillW = sz.pillW * zoom;
    const pillH = sz.pillH * zoom;
    const ruler = horizontal ? RULER.horizontal : RULER.vertical;
    return {
      horizontal,
      step: along * zoom,
      lane: across * zoom,
      pillW,
      pillH,
      font: sz.font * zoom,
      cross: ruler + Math.max(PAD / 2, (horizontal ? pillH : pillW) / 2 + 8),
    };
  }, [density, direction, zoom]);

  // the current line: the path to the cursor and where → would go from there
  const onLine = useMemo(
    () =>
      new Set([...pathTo(doc, currentId), ...forwardLine(doc, lastChild, currentId), doc.rootId]),
    [doc, currentId, lastChild],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, top: 0, width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = scrollRef.current!;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setView({
          left: el.scrollLeft,
          top: el.scrollTop,
          width: el.clientWidth,
          height: el.clientHeight,
        }),
      );
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);

  // keep the current move in view
  const current = layout.cells.get(currentId);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !current) return;
    const p = point(geo, current.col, current.row);
    const margin = Math.max(geo.pillW, geo.pillH) * 1.5;
    const outside =
      p.x < el.scrollLeft + margin ||
      p.x > el.scrollLeft + el.clientWidth - margin ||
      p.y < el.scrollTop + margin ||
      p.y > el.scrollTop + el.clientHeight - margin;
    if (outside) {
      el.scrollTo({ left: p.x - el.clientWidth / 2, top: p.y - el.clientHeight / 2 });
    }
  }, [current, geo]);

  useZoomGestures(scrollRef, zoom, setZoom);
  const pan = useMousePan(scrollRef);

  const end = point(geo, layout.cols - 1, layout.rows - 1);
  const width = end.x + PAD + geo.pillW;
  const height = end.y + PAD + geo.pillH;

  // only draw what's on screen (plus a margin)
  const m = 200;
  const onScreen = (a: { x: number; y: number }, b = a) =>
    Math.max(a.x, b.x) > view.left - m &&
    Math.min(a.x, b.x) < view.left + view.width + m &&
    Math.max(a.y, b.y) > view.top - m &&
    Math.min(a.y, b.y) < view.top + view.height + m;
  const shown: TreeCell[] = [];
  for (const c of layout.cells.values()) if (onScreen(point(geo, c.col, c.row))) shown.push(c);

  // Move numbers, at white's moves (and at black's first, if it starts), over the moves on screen
  const rootPly = doc.nodes[doc.rootId]!.ply;
  const currentCol = current?.col;
  const ruler: { at: number; text: string; current: boolean }[] = [];
  for (let col = 1; col < layout.cols; col++) {
    const ply = rootPly + col; // of the moves in this column
    const white = (ply - 1) % 2 === 0;
    if (!white && col > 1) continue;
    const p = point(geo, col, 0);
    const at = geo.horizontal ? p.x : p.y;
    const [from, size] = geo.horizontal ? [view.left, view.width] : [view.top, view.height];
    if (at < from - m || at > from + size + m) continue;
    const n = Math.floor((ply - 1) / 2) + 1;
    ruler.push({
      at,
      text: white ? String(n) : `${n}…`,
      current: currentCol === col || (white && currentCol === col + 1),
    });
  }

  // Every edge that crosses the screen, even with both ends off it (a long drop to a variation).
  const edges = [...layout.cells.values()].flatMap((c) => {
    const parentId = doc.nodes[c.id]!.parentId;
    const parent = parentId ? layout.cells.get(parentId) : undefined;
    if (!parent || !onScreen(point(geo, parent.col, parent.row), point(geo, c.col, c.row))) {
      return [];
    }
    // Variations drop down in the gap between columns, so the line never crosses a move.
    const pts = [point(geo, parent.col, parent.row)];
    if (c.row - 1 > parent.row) {
      pts.push(point(geo, parent.col + 0.5, parent.row + 0.5));
      pts.push(point(geo, parent.col + 0.5, c.row - 0.5));
    }
    pts.push(point(geo, c.col, c.row));
    return [
      <polyline
        key={c.id}
        points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
        className={styles.edge}
        data-on-line={onLine.has(c.id) || undefined}
      />,
    ];
  });

  return (
    <div className={styles.root}>
      <div ref={scrollRef} className={styles.scroll} aria-label="Game tree" role="tree" {...pan}>
        <div className={styles.canvas}>
          <svg width={Math.max(width, view.width)} height={Math.max(height, view.height)}>
            <g>{edges}</g>
            <g>
              {shown.map((c) => (
                <TreeNode
                  key={c.id}
                  id={c.id}
                  x={point(geo, c.col, c.row).x}
                  y={point(geo, c.col, c.row).y}
                  geo={geo}
                  current={c.id === currentId}
                  onLine={onLine.has(c.id)}
                />
              ))}
            </g>
          </svg>
          <div
            className={styles.ruler}
            data-horizontal={geo.horizontal || undefined}
            aria-hidden
            style={
              geo.horizontal
                ? { width: Math.max(width, view.width), height: RULER.horizontal }
                : { width: RULER.vertical, height: Math.max(height, view.height) }
            }
          >
            {ruler.map((r) => (
              <span
                key={r.at}
                data-current={r.current || undefined}
                style={geo.horizontal ? { left: r.at } : { top: r.at }}
              >
                {r.text}
              </span>
            ))}
          </div>
        </div>
      </div>
      <Group gap={2} className={styles.tools}>
        <ToolButton
          size="sm"
          label="Zoom out"
          onClick={() => setZoom(zoom / 1.2)}
          disabled={zoom <= MIN_ZOOM}
        >
          <IconZoomOut size={16} />
        </ToolButton>
        <ToolButton
          size="sm"
          label="Zoom in"
          onClick={() => setZoom(zoom * 1.2)}
          disabled={zoom >= MAX_ZOOM}
        >
          <IconZoomIn size={16} />
        </ToolButton>
        <ToolButton size="sm" label="Reset zoom" onClick={() => setZoom(1)}>
          <IconFocusCentered size={16} />
        </ToolButton>
        <ToolButton
          size="sm"
          label={geo.horizontal ? 'Lay out top to bottom' : 'Lay out left to right'}
          onClick={() =>
            useSettings
              .getState()
              .set({ treeDirection: geo.horizontal ? 'vertical' : 'horizontal' })
          }
        >
          {geo.horizontal ? <IconArrowsVertical size={16} /> : <IconArrowsHorizontal size={16} />}
        </ToolButton>
      </Group>
    </div>
  );
}

const TreeNode = memo(function TreeNode({
  id,
  x,
  y,
  geo,
  current,
  onLine,
}: {
  id: NodeId;
  x: number;
  y: number;
  geo: Geometry;
  current: boolean;
  onLine: boolean;
}) {
  const node = useGame((s) => s.doc.nodes[id]);
  const openMenu = useUi((s) => s.openMenu);
  const longPress = useLongPress((cx, cy) => openMenu(id, cx, cy));
  if (!node) return null;
  const goTo = () => gameStore.getState().goTo(id);

  if (node.parentId === null) {
    return (
      <g
        transform={`translate(${x},${y})`}
        className={styles.node}
        data-node
        data-current={current || undefined}
        role="treeitem"
        aria-label="Start position"
        aria-selected={current}
        onClick={goTo}
      >
        {current && <circle r={geo.pillH / 2.6 + 3} className={styles.ring} />}
        <circle r={geo.pillH / 2.6} className={styles.start} />
      </g>
    );
  }

  const label = node.san;
  const nag = node.nags.find((n) => (MOVE_NAGS as readonly number[]).includes(n));
  const commented = node.comments.length > 0 || node.startingComments.length > 0;
  const { pillW: w, pillH: h } = geo;
  const long = label.length * geo.font * 0.62 > w - 6;
  return (
    <g
      transform={`translate(${x},${y})`}
      className={styles.node}
      data-node
      data-white={isWhiteMove(node) || undefined}
      data-current={current || undefined}
      data-on-line={onLine || undefined}
      data-nag={nag}
      role="treeitem"
      aria-label={`${moveNumber(node)} ${label}`}
      aria-selected={current}
      onClick={(e) => {
        if (longPress.fired()) return e.preventDefault();
        goTo();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(id, e.clientX, e.clientY);
      }}
      {...longPress.handlers}
    >
      <title>{`${moveNumber(node)} ${label}`}</title>
      {current && (
        <rect
          x={-w / 2 - 3}
          y={-h / 2 - 3}
          width={w + 6}
          height={h + 6}
          rx={h / 2 + 3}
          className={styles.ring}
        />
      )}
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} className={styles.backing} />
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} className={styles.pill} />
      <text
        className={styles.label}
        fontSize={geo.font}
        dy="0.35em"
        {...(long ? { textLength: w - 8, lengthAdjust: 'spacingAndGlyphs' } : {})}
      >
        {label}
      </text>
      {commented && (
        <circle
          cx={w / 2 - 2}
          cy={-h / 2 + 2}
          r={2.5 * Math.min(1, geo.pillH / 22)}
          className={styles.commentDot}
        />
      )}
    </g>
  );
});

/** ⌘/Ctrl+wheel (and trackpad pinch, which browsers send as ctrl+wheel; Safari: gestures). */
function useZoomGestures(
  ref: React.RefObject<HTMLDivElement | null>,
  zoom: number,
  setZoom: (z: number) => void,
) {
  const zoomRef = useRef(zoom);
  useLayoutEffect(() => {
    zoomRef.current = zoom;
  });
  useEffect(() => {
    const el = ref.current!;
    // zoom about the pointer: keep the content under it in place
    const zoomAt = (next: number, clientX: number, clientY: number) => {
      const prev = zoomRef.current;
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
      if (z === prev) return;
      const r = el.getBoundingClientRect();
      const mx = clientX - r.left;
      const my = clientY - r.top;
      const ratio = z / prev;
      const left = (el.scrollLeft + mx - PAD) * ratio + PAD - mx;
      const top = (el.scrollTop + my - PAD) * ratio + PAD - my;
      zoomRef.current = z;
      setZoom(z);
      requestAnimationFrame(() => el.scrollTo({ left, top }));
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomAt(zoomRef.current * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    };
    let gestureStart = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureStart = zoomRef.current;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      zoomAt(gestureStart * g.scale, g.clientX, g.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart);
    el.addEventListener('gesturechange', onGestureChange);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
    };
  }, [ref, setZoom]);
}

/** Drag the background with the mouse to pan (touch screens scroll natively). */
function useMousePan(ref: React.RefObject<HTMLDivElement | null>) {
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      const el = ref.current!;
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if ((e.target as Element).closest('[data-node]')) return;
      drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
      el.setPointerCapture(e.pointerId);
      el.dataset.panning = '';
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      ref.current!.scrollTo({ left: d.left - (e.clientX - d.x), top: d.top - (e.clientY - d.y) });
    },
    onPointerUp: () => {
      drag.current = null;
      delete ref.current!.dataset.panning;
    },
  };
}
