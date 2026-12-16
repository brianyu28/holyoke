import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { parseBoardFen } from 'chessops/fen';
import { diffPieces } from './animation';
import { isLightSquare, isPromotionRank, squareToXY, xyToSquare } from './geometry';
import { pieceUrl } from './pieces';
import { Shapes } from './Shapes';
import { HIGHLIGHT } from './themes';
import type {
  BoardShape,
  BoardTheme,
  Brush,
  Color,
  MoveIntent,
  Piece,
  Role,
  Square,
} from './types';
import styles from './Board.module.scss';

export interface BoardProps {
  /** Board part of a FEN (a full FEN also works). */
  fen: string;
  orientation?: Color;
  /** Side whose pieces can be moved. */
  turnColor: Color;
  /** Legal destinations per origin square. Omit to make the board view-only. */
  dests?: ReadonlyMap<Square, readonly Square[]>;
  lastMove?: readonly [Square, Square];
  /** Square of a king in check. */
  check?: Square;
  /** Shapes stored with the position (PGN `[%cal]`/`[%csl]`). */
  shapes?: readonly BoardShape[];
  /** Computed hints (variation arrows, engine moves), drawn thinner. */
  autoShapes?: readonly BoardShape[];
  theme: BoardTheme;
  pieceSet: string;
  coordinates?: boolean;
  animationMs?: number;
  onMove?: (move: MoveIntent) => void;
  /** Horizontal swipe on an empty part of the board (touch). */
  onSwipe?: (direction: 'left' | 'right') => void;
  /**
   * An arrow or circle drawn by the user: right-drag with a mouse (Shift = red, Alt = blue,
   * Shift+Alt = yellow), or long-press then drag on a touch screen. Omit to disable drawing.
   */
  onDrawShape?: (shape: BoardShape) => void;
  /** Brush for drawing without modifier keys (and always on touch). */
  drawBrush?: Brush;
  className?: string;
}

const PROMOTION_ROLES: Role[] = ['queen', 'knight', 'rook', 'bishop'];
const DRAG_THRESHOLD = 0.12; // squares
const LONG_PRESS_MS = 450;

interface PointerState {
  pointerId: number;
  kind: 'piece' | 'swipe' | 'draw';
  from: Square | null;
  startX: number;
  startY: number;
  moved: boolean;
  wasSelected: boolean;
  brush: Brush;
  longPress?: ReturnType<typeof setTimeout>;
}

const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

function brushFor(e: { shiftKey: boolean; altKey: boolean; metaKey: boolean }, base: Brush): Brush {
  const alt = e.altKey || (e.metaKey && !isMac);
  if (e.shiftKey && alt) return 'yellow';
  if (e.shiftKey) return 'red';
  if (alt) return 'blue';
  return base;
}

export function Board({
  fen,
  orientation = 'white',
  turnColor,
  dests,
  lastMove,
  check,
  shapes = [],
  autoShapes = [],
  theme,
  pieceSet,
  coordinates = true,
  animationMs = 150,
  onMove,
  onSwipe,
  onDrawShape,
  drawBrush = 'green',
  className,
}: BoardProps) {
  const id = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const pieceRefs = useRef(new Map<Square, SVGImageElement>());
  const pointer = useRef<PointerState | null>(null);
  const skipAnimation = useRef<{ from: Square; to: Square } | null>(null);
  const [selected, setSelected] = useState<Square | null>(null);
  const [drag, setDrag] = useState<{ from: Square; x: number; y: number } | null>(null);
  const [drawing, setDrawing] = useState<BoardShape | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square; color: Color } | null>(
    null,
  );

  const pieces = useMemo(() => {
    const board = parseBoardFen(fen.split(' ')[0]!).unwrap();
    const map = new Map<Square, Piece>();
    for (const [sq, p] of board) map.set(sq, p);
    return map;
  }, [fen]);

  // Reset interaction state when the position changes.
  const [prevPieces, setPrevPieces] = useState(pieces);
  if (prevPieces !== pieces) {
    setPrevPieces(pieces);
    setSelected(null);
    setPromotion(null);
  }

  // Animate pieces from their previous squares (Web Animations API; no extra renders).
  const animFrom = useRef(pieces);
  useLayoutEffect(() => {
    const before = animFrom.current;
    animFrom.current = pieces;
    if (before === pieces || animationMs <= 0) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const skip = skipAnimation.current;
    skipAnimation.current = null;
    for (const { from, to } of diffPieces(before, pieces)) {
      if (skip && skip.from === from && skip.to === to) continue;
      const el = pieceRefs.current.get(to);
      if (!el) continue;
      const [fx, fy] = squareToXY(from, orientation);
      const [tx, ty] = squareToXY(to, orientation);
      el.animate(
        [{ transform: `translate(${fx - tx}px, ${fy - ty}px)` }, { transform: 'translate(0, 0)' }],
        { duration: animationMs, easing: 'ease-out' },
      );
    }
  }, [pieces, orientation, animationMs]);

  const movable = (sq: Square) => {
    const p = pieces.get(sq);
    return !!p && p.color === turnColor && !!dests?.get(sq)?.length;
  };
  const isDest = (from: Square, to: Square) => !!dests?.get(from)?.includes(to);

  const boardPoint = (e: { clientX: number; clientY: number }): [number, number] => {
    const rect = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * 8, ((e.clientY - rect.top) / rect.height) * 8];
  };

  const complete = (from: Square, to: Square, dragged: boolean) => {
    const piece = pieces.get(from);
    if (!piece) return;
    if (piece.role === 'pawn' && isPromotionRank(to, piece.color)) {
      setPromotion({ from, to, color: piece.color });
      return;
    }
    if (dragged) skipAnimation.current = { from, to };
    onMove?.({ from, to });
  };

  const capture = (pointerId: number) => {
    try {
      svgRef.current!.setPointerCapture(pointerId);
    } catch {
      // stale or synthetic pointer: capture is optional
    }
  };

  const startDrawing = (p: PointerState, from: Square) => {
    clearTimeout(p.longPress);
    p.kind = 'draw';
    p.from = from;
    setSelected(null);
    setDrag(null);
    setDrawing({ from, to: from, brush: p.brush });
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (promotion) return;
    const [x, y] = boardPoint(e);
    const sq = xyToSquare(x, y, orientation);
    if (sq === null) return;
    const secondary = e.button === 2 || (e.button === 0 && e.ctrlKey && isMac);
    if (secondary) {
      if (!onDrawShape) return;
      capture(e.pointerId);
      const p: PointerState = {
        pointerId: e.pointerId,
        kind: 'draw',
        from: sq,
        startX: x,
        startY: y,
        moved: false,
        wasSelected: false,
        brush: brushFor(e, drawBrush),
      };
      pointer.current = p;
      startDrawing(p, sq);
      return;
    }
    if (e.button !== 0) return;
    if (selected !== null && selected !== sq && isDest(selected, sq)) {
      setSelected(null);
      complete(selected, sq, false);
      return;
    }
    capture(e.pointerId);
    const p: PointerState = {
      pointerId: e.pointerId,
      kind: movable(sq) ? 'piece' : 'swipe',
      from: movable(sq) ? sq : null,
      startX: x,
      startY: y,
      moved: false,
      wasSelected: selected === sq,
      brush: drawBrush,
    };
    pointer.current = p;
    setSelected(p.kind === 'piece' ? sq : null);
    // Touch: holding still turns the gesture into drawing.
    if (e.pointerType !== 'mouse' && onDrawShape) {
      p.longPress = setTimeout(() => {
        if (pointer.current === p && !p.moved) {
          startDrawing(p, sq);
          navigator.vibrate?.(10);
        }
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = pointer.current;
    if (!p || p.pointerId !== e.pointerId) return;
    const [x, y] = boardPoint(e);
    if (p.kind === 'draw') {
      const to = xyToSquare(x, y, orientation);
      if (to !== null && to !== drawing?.to) setDrawing({ from: p.from!, to, brush: p.brush });
      return;
    }
    if (!p.moved && Math.hypot(x - p.startX, y - p.startY) > DRAG_THRESHOLD) {
      p.moved = true;
      clearTimeout(p.longPress);
    }
    if (p.kind === 'piece' && p.moved) setDrag({ from: p.from!, x, y });
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = pointer.current;
    if (!p || p.pointerId !== e.pointerId) return;
    pointer.current = null;
    clearTimeout(p.longPress);
    setDrag(null);
    const [x, y] = boardPoint(e);
    if (p.kind === 'draw') {
      const to = xyToSquare(x, y, orientation) ?? drawing?.to ?? p.from!;
      setDrawing(null);
      onDrawShape?.({ from: p.from!, to, brush: p.brush });
      return;
    }
    if (p.kind === 'swipe') {
      const dx = x - p.startX;
      if (e.pointerType !== 'mouse' && Math.abs(dx) > 1 && Math.abs(dx) > Math.abs(y - p.startY)) {
        onSwipe?.(dx < 0 ? 'left' : 'right');
      }
      return;
    }
    if (p.moved) {
      const to = xyToSquare(x, y, orientation);
      setSelected(null);
      if (to !== null && to !== p.from && isDest(p.from!, to)) complete(p.from!, to, true);
    } else if (p.wasSelected) {
      setSelected(null); // second click on the same piece deselects
    }
  };

  const onPointerCancel = () => {
    clearTimeout(pointer.current?.longPress);
    pointer.current = null;
    setDrag(null);
    setDrawing(null);
  };

  const choosePromotion = (role: Role | null) => {
    if (promotion && role) onMove?.({ from: promotion.from, to: promotion.to, promotion: role });
    setPromotion(null);
  };

  const at = (sq: Square) => squareToXY(sq, orientation);
  const active = drag?.from ?? selected;
  const hoverSquare = drag ? xyToSquare(drag.x, drag.y, orientation) : null;
  const dragged = drag ? pieces.get(drag.from) : undefined;
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  return (
    <svg
      ref={svgRef}
      className={[styles.board, className].filter(Boolean).join(' ')}
      viewBox="0 0 8 8"
      role="application"
      aria-label="Chess board"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <defs>
        <radialGradient id={`${id}-check`}>
          <stop offset="0%" stopColor="#ff0000" />
          <stop offset="25%" stopColor="#e70000" />
          <stop offset="89%" stopColor="#a90000" stopOpacity="0" />
        </radialGradient>
      </defs>

      <Squares theme={theme} />

      {/* highlights */}
      {lastMove?.map((sq, i) => {
        const [x, y] = at(sq);
        return <rect key={`lm${i}`} x={x} y={y} width={1} height={1} fill={HIGHLIGHT.lastMove} />;
      })}
      {active !== null &&
        (() => {
          const [x, y] = at(active);
          return <rect x={x} y={y} width={1} height={1} fill={HIGHLIGHT.selected} />;
        })()}
      {hoverSquare !== null &&
        drag &&
        isDest(drag.from, hoverSquare) &&
        (() => {
          const [x, y] = at(hoverSquare);
          return <rect x={x} y={y} width={1} height={1} fill={HIGHLIGHT.hover} />;
        })()}
      {check !== undefined &&
        (() => {
          const [x, y] = at(check);
          return <rect x={x} y={y} width={1} height={1} fill={`url(#${id}-check)`} />;
        })()}

      {coordinates && <Coordinates orientation={orientation} theme={theme} />}

      {/* pieces */}
      {[...pieces].map(([sq, piece]) => {
        const [x, y] = at(sq);
        return (
          <image
            key={sq}
            ref={(el) => {
              if (el) pieceRefs.current.set(sq, el);
              else pieceRefs.current.delete(sq);
            }}
            href={pieceUrl(pieceSet, piece)}
            x={x}
            y={y}
            width={1}
            height={1}
            className={styles.piece}
            opacity={drag?.from === sq ? 0.3 : 1}
          />
        );
      })}

      {/* legal destinations */}
      {active !== null &&
        dests?.get(active)?.map((to) => {
          const [x, y] = at(to);
          return pieces.has(to) ? (
            <path
              key={`d${to}`}
              d={`M${x},${y} h0.28 a0.72,0.72 0 0 0 -0.28,0.28 z M${x + 1},${y} v0.28 a0.72,0.72 0 0 0 -0.28,-0.28 z M${x + 1},${y + 1} h-0.28 a0.72,0.72 0 0 0 0.28,-0.28 z M${x},${y + 1} v-0.28 a0.72,0.72 0 0 0 0.28,0.28 z`}
              fill={HIGHLIGHT.dest}
              pointerEvents="none"
            />
          ) : (
            <circle
              key={`d${to}`}
              cx={x + 0.5}
              cy={y + 0.5}
              r={0.14}
              fill={HIGHLIGHT.dest}
              pointerEvents="none"
            />
          );
        })}

      <Shapes shapes={shapes} orientation={orientation} idPrefix={`${id}-u`} width={0.16} />
      <Shapes shapes={autoShapes} orientation={orientation} idPrefix={`${id}-a`} width={0.12} />
      {drawing && (
        <Shapes
          shapes={[{ ...drawing, opacity: 0.6 }]}
          orientation={orientation}
          idPrefix={`${id}-d`}
          width={0.16}
        />
      )}

      {/* dragged piece follows the pointer (lifted above the finger on touch screens) */}
      {dragged && drag && (
        <image
          href={pieceUrl(pieceSet, dragged)}
          x={drag.x - 0.5}
          y={drag.y - (coarse ? 1 : 0.5)}
          width={1}
          height={1}
          pointerEvents="none"
          className={styles.dragging}
        />
      )}

      {promotion && (
        <PromotionPicker
          {...promotion}
          orientation={orientation}
          pieceSet={pieceSet}
          onChoose={choosePromotion}
        />
      )}
    </svg>
  );
}

/**
 * The 64 squares: a dark board with the light squares drawn over it as one path, so there are no
 * antialiasing seams where squares meet (which separate rects show as hairlines on some screens).
 * The pattern is the same for both orientations.
 */
export function Squares({ theme }: { theme: BoardTheme }) {
  return (
    <g shapeRendering="crispEdges">
      <rect width={8} height={8} fill={theme.dark} />
      <path d={LIGHT_SQUARES} fill={theme.light} />
    </g>
  );
}

const LIGHT_SQUARES = Array.from({ length: 64 }, (_, i) => [i % 8, Math.floor(i / 8)])
  .filter(([x, y]) => (x! + y!) % 2 === 0)
  .map(([x, y]) => `M${x},${y}h1v1h-1z`)
  .join('');

function Coordinates({ orientation, theme }: { orientation: Color; theme: BoardTheme }) {
  const files = 'abcdefgh';
  return (
    <g className={styles.coords} pointerEvents="none">
      {Array.from({ length: 8 }, (_, i) => {
        // files along the bottom row, ranks along the left column
        const fileIdx = orientation === 'white' ? i : 7 - i;
        const rankIdx = orientation === 'white' ? 7 - i : i;
        const fileSq = fileIdx + (orientation === 'white' ? 0 : 56);
        const rankSq = (orientation === 'white' ? 0 : 7) + rankIdx * 8;
        return (
          <g key={i}>
            <text
              x={i + 0.95}
              y={7.94}
              textAnchor="end"
              fill={isLightSquare(fileSq) ? theme.dark : theme.light}
            >
              {files[fileIdx]}
            </text>
            <text x={0.05} y={i + 0.2} fill={isLightSquare(rankSq) ? theme.dark : theme.light}>
              {rankIdx + 1}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function PromotionPicker({
  to,
  color,
  orientation,
  pieceSet,
  onChoose,
}: {
  to: Square;
  color: Color;
  orientation: Color;
  pieceSet: string;
  onChoose: (role: Role | null) => void;
}) {
  const [x, y] = squareToXY(to, orientation);
  const down = y === 0; // picker extends from the edge toward the center
  return (
    <g
      className={styles.promotion}
      onPointerDown={(e) => {
        e.stopPropagation();
        onChoose(null);
      }}
    >
      <rect width={8} height={8} fill="rgba(250, 250, 250, 0.7)" />
      {PROMOTION_ROLES.map((role, i) => {
        const py = down ? y + i : y - i;
        return (
          <g
            key={role}
            role="button"
            aria-label={`Promote to ${role}`}
            className={styles.promotionChoice}
            onPointerDown={(e) => {
              e.stopPropagation();
              onChoose(role);
            }}
          >
            <circle cx={x + 0.5} cy={py + 0.5} r={0.5} />
            <image
              href={pieceUrl(pieceSet, { color, role })}
              x={x + 0.1}
              y={py + 0.1}
              width={0.8}
              height={0.8}
            />
          </g>
        );
      })}
    </g>
  );
}
