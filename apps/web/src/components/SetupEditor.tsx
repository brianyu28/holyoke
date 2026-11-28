import { useRef, useState } from 'react';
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
import { boardTheme, pieceUrl, squareToXY, xyToSquare, type Color } from '@holyoke/board';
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

  // dragging a piece (move tool)
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ from: Square; piece: Piece; x: number; y: number } | null>(
    null,
  );
  const toBoard = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 8, y: ((e.clientY - r.top) / r.height) * 8 };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const { x, y } = toBoard(e);
    const sq = xyToSquare(x, y, orientation);
    if (sq === null) return;
    const here = state.board.get(sq);
    if (tool === 'erase') return editBoard((b) => void b.take(sq));
    if (tool !== 'move') {
      return editBoard((b) => (samePiece(here, tool) ? void b.take(sq) : b.set(sq, tool)));
    }
    if (!here) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ from: sq, piece: here, x, y });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (drag) setDrag({ ...drag, ...toBoard(e) });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    const { x, y } = toBoard(e);
    const to = xyToSquare(x, y, orientation);
    setDrag(null);
    if (to === drag.from) return;
    editBoard((b) => {
      b.take(drag.from);
      if (to !== null) b.set(to, drag.piece); // dropped off the board: removed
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
            onClick={() => setTool(piece)}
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
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setDrag(null)}
        >
          {Array.from({ length: 64 }, (_, sq) => {
            const [x, y] = squareToXY(sq, orientation);
            const light = (x + y) % 2 === 0;
            return (
              <rect
                key={sq}
                x={x}
                y={y}
                width={1}
                height={1}
                fill={light ? theme.light : theme.dark}
              />
            );
          })}
          {[...state.board].map(([sq, piece]) => {
            if (drag?.from === sq) return null;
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
          {drag && (
            <image
              href={pieceUrl(pieceSet, drag.piece)}
              x={drag.x - 0.5}
              y={drag.y - 0.5}
              width={1}
              height={1}
              pointerEvents="none"
            />
          )}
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
