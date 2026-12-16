import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { IconArrowsDownUp, IconEraser, IconHandStop } from '@tabler/icons-react';
import { Board as ChessBoard } from 'chessops/board';
import { makeSquare } from 'chessops/util';
import type { Piece, Role, Square } from 'chessops/types';
import { Squares, boardTheme, pieceUrl, squareToXY, xyToSquare, type Color } from '@holyoke/board';
import { INITIAL_FEN } from '@holyoke/core';
import { useSettings } from '../state/settings';
import {
  CASTLE_RIGHTS,
  canCastle,
  epCandidates,
  setupFen,
  setupFromFen,
  setupProblem,
  type SetupState,
} from '../state/setup';
import styles from './SetupEditor.module.scss';

type Tool = 'move' | 'erase' | Piece;
const ROLES: Role[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';
const CASTLE_LABELS = { K: 'White O-O', Q: 'White O-O-O', k: 'Black O-O', q: 'Black O-O-O' };

interface Drag {
  piece: Piece;
  /** Where it was picked up; null for a new piece from a palette. */
  from: Square | null;
  startX: number;
  startY: number;
  /** Pointer position (client px). */
  x: number;
  y: number;
  /** Past the threshold that tells a drag from a tap. */
  moved: boolean;
  touch: boolean;
  /** A square's size on screen, in px. */
  size: number;
}

/** How far above the pointer a dragged piece is drawn: above the finger on touch screens. */
const liftFor = (d: Drag) => (d.touch ? d.size / 2 : 0);

const samePiece = (a: Piece | undefined, b: Piece) => a?.color === b.color && a.role === b.role;

/** Set up a position: place pieces, choose who moves, castling and en passant. */
export function SetupEditor({
  initialFen,
  onDone,
  onCancel,
}: {
  initialFen: string;
  onDone: (fen: string) => void;
  onCancel: () => void;
}) {
  const [state, setState] = useState<SetupState>(
    () => setupFromFen(initialFen) ?? setupFromFen(INITIAL_FEN)!,
  );
  const [tool, setTool] = useState<Tool>('move');
  const [orientation, setOrientation] = useState<Color>('white');
  const [fenDraft, setFenDraft] = useState<string | null>(null); // while typing a FEN
  const pieceSet = useSettings((s) => s.pieceSet);
  const theme = boardTheme(useSettings((s) => s.boardTheme));

  const fen = setupFen(state);
  const problem = setupProblem(fen);
  const eps = epCandidates(state.board, state.turn);

  const editBoard = (change: (b: ChessBoard) => void) => {
    const board = state.board.clone();
    change(board);
    setState({ ...state, board });
  };

  // Dragging a piece: one already on the board (move tool), or a new one from a palette. The
  // dragged piece floats above everything, so it can leave the board (to be removed).
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragged = useRef(false); // a palette press that became a drag isn't also a click

  const squareAt = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 8;
    const y = ((e.clientY - r.top) / r.height) * 8;
    return xyToSquare(x, y, orientation);
  };
  const startDrag = (e: React.PointerEvent, piece: Piece, from: Square | null) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      piece,
      from,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      touch: e.pointerType !== 'mouse',
      size: svgRef.current!.getBoundingClientRect().width / 8,
    });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
  };
  /** Ends a drag; whether it moved, and the square it was dropped on (null: off the board). */
  const endDrag = (e: React.PointerEvent) => {
    if (!drag) return null;
    setDrag(null);
    if (!drag.moved) return { moved: false, to: null };
    // on touch screens the piece floats above the finger: drop it where it's shown
    const to = squareAt({ clientX: e.clientX, clientY: e.clientY - liftFor(drag) });
    return { moved: true, to };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const sq = squareAt(e);
    if (sq === null) return;
    const here = state.board.get(sq);
    if (tool === 'erase') return editBoard((b) => void b.take(sq));
    if (tool !== 'move') {
      return editBoard((b) => (samePiece(here, tool) ? void b.take(sq) : b.set(sq, tool)));
    }
    if (here) startDrag(e, here, sq);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag;
    const end = endDrag(e);
    if (!d || !end) return;
    const to = end.to;
    if (to === d.from) return;
    editBoard((b) => {
      if (d.from !== null) b.take(d.from);
      if (to !== null) b.set(to, d.piece); // dropped off the board: removed
    });
  };

  const palette = (color: Color) => (
    <div className={styles.palette} role="radiogroup" aria-label={`${color} pieces`}>
      {ROLES.map((role) => {
        const piece = { color, role };
        const active = typeof tool === 'object' && samePiece(tool, piece);
        return (
          <UnstyledButton
            key={role}
            role="radio"
            aria-checked={active}
            aria-label={`Place ${color} ${role}`}
            className={styles.tool}
            data-active={active || undefined}
            // drag onto the board to place one; tap (or click) to place several by tapping squares
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              dragged.current = false;
              startDrag(e, piece, null);
            }}
            onPointerMove={moveDrag}
            onPointerUp={(e) => {
              const end = endDrag(e);
              if (!end?.moved) return;
              dragged.current = true;
              const to = end.to;
              if (to !== null) editBoard((b) => b.set(to, piece));
            }}
            onPointerCancel={() => setDrag(null)}
            onClick={() => {
              if (!dragged.current) setTool(piece);
              dragged.current = false;
            }}
          >
            <img src={pieceUrl(pieceSet, piece)} alt="" draggable={false} />
          </UnstyledButton>
        );
      })}
    </div>
  );

  return (
    <div className={styles.root}>
      <div className={styles.boardColumn}>
        {palette(orientation === 'white' ? 'black' : 'white')}
        <svg
          ref={svgRef}
          viewBox="0 0 8 8"
          className={styles.board}
          role="application"
          aria-label="Setup board"
          data-tool={typeof tool === 'string' ? tool : 'place'}
          onPointerDown={onPointerDown}
          onPointerMove={moveDrag}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setDrag(null)}
        >
          <Squares theme={theme} />
          {[...state.board].map(([sq, piece]) => {
            if (drag?.moved && drag.from === sq) return null;
            const [x, y] = squareToXY(sq, orientation);
            return (
              <image
                key={sq}
                href={pieceUrl(pieceSet, piece)}
                x={x}
                y={y}
                width={1}
                height={1}
                data-square={makeSquare(sq)}
              />
            );
          })}
        </svg>
        {palette(orientation)}
        <Group gap={4} justify="center" mt={4}>
          <Tooltip label="Move pieces (drag off the board to remove)" openDelay={400}>
            <ActionIcon
              variant={tool === 'move' ? 'filled' : 'subtle'}
              color="gray"
              size="lg"
              aria-label="Move pieces"
              aria-pressed={tool === 'move'}
              onClick={() => setTool('move')}
            >
              <IconHandStop size={18} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Remove pieces" openDelay={400}>
            <ActionIcon
              variant={tool === 'erase' ? 'filled' : 'subtle'}
              color="gray"
              size="lg"
              aria-label="Remove pieces"
              aria-pressed={tool === 'erase'}
              onClick={() => setTool('erase')}
            >
              <IconEraser size={18} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Flip board" openDelay={400}>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="lg"
              aria-label="Flip board"
              onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')}
            >
              <IconArrowsDownUp size={18} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </div>

      {drag?.moved &&
        createPortal(
          <img
            src={pieceUrl(pieceSet, drag.piece)}
            alt=""
            className={styles.dragging}
            style={{
              width: drag.size,
              height: drag.size,
              left: drag.x - drag.size / 2,
              top: drag.y - drag.size / 2 - liftFor(drag),
            }}
          />,
          document.body,
        )}

      <Stack gap="sm" className={styles.controls}>
        <Group gap="xs">
          <Button variant="default" size="xs" onClick={() => setState(setupFromFen(INITIAL_FEN)!)}>
            Start position
          </Button>
          <Button variant="default" size="xs" onClick={() => setState(setupFromFen(EMPTY_FEN)!)}>
            Clear board
          </Button>
        </Group>
        <div>
          <Text size="sm" fw={500} mb={4}>
            To move
          </Text>
          <SegmentedControl
            fullWidth
            value={state.turn}
            onChange={(v) => setState({ ...state, turn: v as Color, ep: undefined })}
            data={[
              { value: 'white', label: 'White' },
              { value: 'black', label: 'Black' },
            ]}
          />
        </div>
        <div>
          <Text size="sm" fw={500} mb={4}>
            Castling
          </Text>
          <Group gap="md">
            {CASTLE_RIGHTS.map((r) => (
              <Checkbox
                key={r}
                size="xs"
                label={CASTLE_LABELS[r]}
                checked={state.castling[r] && canCastle(state.board, r)}
                disabled={!canCastle(state.board, r)}
                onChange={(e) =>
                  setState({
                    ...state,
                    castling: { ...state.castling, [r]: e.currentTarget.checked },
                  })
                }
              />
            ))}
          </Group>
        </div>
        <Group grow align="flex-start">
          <Select
            label="En passant"
            size="xs"
            placeholder="None"
            clearable
            data={eps.map((sq) => makeSquare(sq))}
            value={state.ep !== undefined && eps.includes(state.ep) ? makeSquare(state.ep) : null}
            disabled={eps.length === 0}
            onChange={(v) =>
              setState({ ...state, ep: v ? eps.find((s) => makeSquare(s) === v) : undefined })
            }
          />
          <NumberInput
            label="Move number"
            size="xs"
            min={1}
            value={state.fullmoves}
            onChange={(v) => setState({ ...state, fullmoves: Math.max(1, Number(v) || 1) })}
          />
        </Group>
        <TextInput
          label="FEN"
          size="xs"
          classNames={{ input: styles.fen }}
          value={fenDraft ?? fen}
          error={fenDraft !== null && !setupFromFen(fenDraft) ? 'Not a valid FEN' : undefined}
          onChange={(e) => {
            const v = e.currentTarget.value;
            const parsed = setupFromFen(v);
            if (parsed) {
              setState(parsed);
              setFenDraft(null);
            } else setFenDraft(v);
          }}
          onBlur={() => setFenDraft(null)}
          spellCheck={false}
        />
        <Text size="sm" c={problem ? 'red' : 'dimmed'} role={problem ? 'alert' : undefined}>
          {problem ?? 'Ready to play from here.'}
        </Text>
        <Group justify="flex-end" mt="auto">
          <Button variant="default" onClick={onCancel}>
            Cancel
          </Button>
          <Button disabled={!!problem} onClick={() => onDone(fen)}>
            Start a new game here
          </Button>
        </Group>
      </Stack>
    </div>
  );
}
