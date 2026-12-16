import { memo, useState } from 'react';
import { ActionIcon, Menu, Switch, Tooltip, UnstyledButton } from '@mantine/core';
import { IconDeviceFloppy, IconDots, IconInfinity, IconPlus } from '@tabler/icons-react';
import { formatScore, type Analysis, type EngineLine } from '@holyoke/engine';
import type { NodeId } from '@holyoke/core';
import { actions } from '../state/actions';
import { depthLimit, useEngine } from '../state/engine';
import { useGame } from '../state/game';
import { pvMoves } from '../state/pv';
import { useSettings } from '../state/settings';
import styles from './EngineView.module.scss';

const nf = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

/**
 * Stockfish: an on/off switch with the search's progress, then the best lines. Click a move in
 * a line to add the line up to there to the game (reusing moves already in it).
 */
export function EngineView() {
  const enabled = useEngine((s) => s.enabled);
  const status = useEngine((s) => s.status);
  const analysis = useEngine((s) => s.analysis);
  const message = useEngine((s) => s.message);
  const name = useEngine((s) => s.engineName);
  const threads = useEngine((s) => s.threads);
  const kind = useEngine((s) => s.kind);
  const infinite = useSettings((s) => s.engineInfinite);
  const lines = useSettings((s) => s.engineLines);
  const arrows = useSettings((s) => s.engineArrows);
  const set = useSettings((s) => s.set);
  const currentId = useGame((s) => s.currentId);
  const fen = useGame((s) => s.doc.nodes[s.currentId]!.fen);

  const best = analysis?.fen === fen ? analysis.lines[0] : undefined;
  const progress =
    status === 'loading'
      ? 'Loading…'
      : status === 'paused'
        ? 'Paused'
        : analysis && analysis.fen === fen
          ? `Depth ${analysis.depth}${status === 'done' ? '' : '…'}` +
            (analysis.nps ? ` · ${nf.format(analysis.nps)} nodes/s` : '')
          : status === 'thinking'
            ? 'Thinking…'
            : '';

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <Switch
          size="sm"
          checked={enabled}
          onChange={(e) => useEngine.getState().setEnabled(e.currentTarget.checked)}
          aria-label="Engine"
        />
        {/* (stays while the engine starts on a new position, so the title doesn't jump) */}
        {enabled &&
          (best ? (
            <span className={styles.score} data-side={sideOf(best)}>
              {formatScore(best.score)}
            </span>
          ) : (
            <span className={styles.score} data-side="none" aria-label="No evaluation yet">
              –
            </span>
          ))}
        <span className={styles.title}>
          <span className={styles.name}>{name || 'Stockfish'}</span>
          {enabled && (
            <span className={styles.progress} aria-live="polite">
              {message ?? progress}
            </span>
          )}
        </span>
        {enabled && (
          <>
            <Tooltip
              label={infinite ? 'Analysing until stopped' : `Stops at depth ${depthLimit()}`}
              openDelay={400}
            >
              <ActionIcon
                variant={infinite ? 'light' : 'subtle'}
                color="gray"
                aria-label="Infinite analysis"
                aria-pressed={infinite}
                onClick={() => set({ engineInfinite: !infinite })}
              >
                <IconInfinity size={18} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Save the evaluation in the game ([%eval])" openDelay={400}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label="Save evaluation"
                disabled={!best}
                onClick={() => best && actions.setEval(currentId, toEvaluation(best))}
              >
                <IconDeviceFloppy size={18} />
              </ActionIcon>
            </Tooltip>
            <Menu position="bottom-end" shadow="md" withinPortal>
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" aria-label="Engine options">
                  <IconDots size={18} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>Lines</Menu.Label>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Menu.Item
                    key={n}
                    onClick={() => set({ engineLines: n })}
                    rightSection={n === lines ? '✓' : null}
                  >
                    {n} {n === 1 ? 'line' : 'lines'}
                  </Menu.Item>
                ))}
                <Menu.Divider />
                <Menu.Item
                  onClick={() => set({ engineArrows: !arrows })}
                  rightSection={arrows ? '✓' : null}
                >
                  Best-move arrows
                </Menu.Item>
                <Menu.Label>{engineDescription(kind, threads)}</Menu.Label>
              </Menu.Dropdown>
            </Menu>
          </>
        )}
      </div>
      {enabled && (
        <Lines
          analysis={analysis?.fen === fen ? analysis : null}
          count={lines}
          fen={fen}
          at={currentId}
        />
      )}
    </div>
  );
}

/**
 * The engine's lines. While the mouse is over them they hold still, so a move can be clicked
 * without the line changing under the pointer. There's always room for `count` lines, each
 * the same height, so stepping through moves doesn't shift what's below while the engine
 * starts on the new position.
 */
function Lines({
  analysis,
  count,
  fen,
  at,
}: {
  analysis: Analysis | null;
  count: number;
  fen: string;
  at: NodeId;
}) {
  const [frozen, setFrozen] = useState<Analysis | null>(null);
  // (not once there are more lines than when it froze, e.g. after asking for more)
  const shown =
    frozen?.fen === fen && frozen.lines.length >= (analysis?.lines.length ?? 0) ? frozen : analysis;
  const lines = shown?.lines ?? [];
  return (
    <ol
      className={styles.lines}
      aria-label="Engine lines"
      onPointerEnter={(e) => e.pointerType === 'mouse' && analysis && setFrozen(analysis)}
      onPointerLeave={() => setFrozen(null)}
    >
      {lines.map((l) => (
        <PvLine key={l.multipv} line={l} fen={fen} at={at} />
      ))}
      {Array.from({ length: Math.max(0, count - lines.length) }, (_, i) => (
        <li key={`empty-${i}`} className={styles.line} aria-hidden />
      ))}
    </ol>
  );
}

const PvLine = memo(function PvLine({
  line,
  fen,
  at,
}: {
  line: EngineLine;
  fen: string;
  at: NodeId;
}) {
  const moves = pvMoves(fen, line.pv);
  return (
    <li className={styles.line}>
      <span className={styles.lineScore} data-side={sideOf(line)}>
        {formatScore(line.score)}
      </span>
      <span className={styles.pv}>
        {moves.map((m, i) => (
          <UnstyledButton
            key={i}
            className={styles.move}
            onClick={() =>
              actions.playLine(
                at,
                moves.slice(0, i + 1).map((x) => x.uci),
              )
            }
          >
            {m.number && <span className={styles.number}>{m.number}</span>}
            {m.san}
          </UnstyledButton>
        ))}
      </span>
      <Tooltip label="Add this line to the game" openDelay={400}>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          className={styles.add}
          aria-label="Add line to the game"
          onClick={() =>
            actions.playLine(
              at,
              moves.map((x) => x.uci),
            )
          }
        >
          <IconPlus size={14} />
        </ActionIcon>
      </Tooltip>
    </li>
  );
});

const sideOf = (l: EngineLine) =>
  (l.score.mate ?? l.score.cp ?? 0) > 0
    ? 'white'
    : (l.score.mate ?? l.score.cp ?? 0) < 0
      ? 'black'
      : 'even';

function toEvaluation(l: EngineLine) {
  return l.score.mate !== undefined
    ? { mate: l.score.mate, depth: l.depth }
    : { pawns: l.score.cp / 100, depth: l.depth };
}

function engineDescription(kind: string | null, threads: number) {
  const t = threads > 1 ? `${threads} threads` : 'one thread';
  return kind === 'native' ? `Native engine · ${t}` : `WebAssembly (lite) · ${t}`;
}
