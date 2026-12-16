import { useMemo } from 'react';
import {
  ActionIcon,
  Button,
  Group,
  Menu,
  Progress,
  Text,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import {
  IconAdjustmentsHorizontal,
  IconChartLine,
  IconDeviceFloppy,
  IconX,
} from '@tabler/icons-react';
import { formatScore } from '@holyoke/engine';
import { getHeader, moveNumber, nagGlyph, type NodeId } from '@holyoke/core';
import { actions } from '../state/actions';
import { forwardLine, gameStore, useGame } from '../state/game';
import { pvMoves } from '../state/pv';
import {
  JUDGMENT_LABEL,
  JUDGMENT_NAG,
  lookupIn,
  reviewIds,
  reviewKey,
  reviewLine,
  useReview,
  type Judgment,
  type LineReview,
  type MoveReview,
  type SideSummary,
} from '../state/review';
import {
  analyzeLine,
  cancelAnalysis,
  clearReview,
  refineDepth,
  refineTodo,
  scanDepth,
  scanTodo,
} from '../state/reviewRunner';
import { useEvals, type PositionEval } from '../state/evals';
import { useFile } from '../state/file';
import { useSettings, type ReviewDepth } from '../state/settings';
import { EvalGraph, type GraphPoint } from './EvalGraph';
import styles from './ReviewView.module.scss';

const JUDGMENTS: Judgment[] = ['inaccuracy', 'mistake', 'blunder'];
const PLURAL: Record<Judgment, string> = {
  inaccuracy: 'inaccuracies',
  mistake: 'mistakes',
  blunder: 'blunders',
};

/**
 * Game review: evaluate every move of the current line, then show the evaluation graph,
 * each side's accuracy and mistakes (click to jump to them), and what was better.
 */
export function ReviewView() {
  const doc = useGame((s) => s.doc);
  const currentId = useGame((s) => s.currentId);
  const lastChild = useGame((s) => s.lastChild);
  const evals = useEvals((s) => s.evals);
  const running = useReview((s) => s.running);
  const phase = useReview((s) => s.phase);
  const reviewDepth = useSettings((s) => s.reviewDepth);
  const refine = useSettings((s) => s.reviewRefine);
  const done = useReview((s) => s.done);
  const total = useReview((s) => s.total);
  const compact = useSettings((s) => s.density === 'compact');

  const ids = useMemo(
    () => reviewIds(doc, currentId, forwardLine(doc, lastChild, currentId)),
    [doc, currentId, lastChild],
  );
  const lookup = useMemo(() => lookupIn(evals), [evals]);
  const review = useMemo(() => reviewLine(doc, ids, lookup), [doc, ids, lookup]);
  const complete = review.known === review.total;
  const key = useFile(reviewKey);
  const requested = useReview((s) => s.requested.has(key));
  const started = requested && review.known > 1;
  // left to do at the chosen depth (e.g. after switching to Deep, or stopping)
  const pending = useMemo(
    () => (running ? 0 : scanTodo(doc, ids).length + (refine ? refineTodo(doc, ids).length : 0)),
    // eslint-disable-next-line -- reviewDepth changes what's left to do
    [doc, ids, evals, refine, reviewDepth, running],
  );

  const points: GraphPoint[] = useMemo(() => {
    const root = doc.nodes[doc.nodes[ids[0] ?? doc.rootId]!.parentId ?? doc.rootId]!;
    const first = review.moves[0];
    return [
      { value: first?.before, label: 'Start' + scoreText(lookup(root)) },
      ...review.moves.map((m) => {
        const node = doc.nodes[m.id]!;
        const glyph = m.judgment ? nagGlyph(JUDGMENT_NAG[m.judgment]) : '';
        return {
          value: m.after,
          judgment: m.judgment,
          label: `${moveNumber(node)} ${node.san}${glyph}${scoreText(lookup(node))}`,
        };
      }),
    ];
  }, [doc, ids, review, lookup]);

  // Not analyzed yet: just a button, which opens up into the review as it runs.
  if (!requested) {
    return (
      <div className={styles.collapsed}>
        <Button
          size="compact-sm"
          variant="subtle"
          color="gray"
          leftSection={<IconChartLine size={16} />}
          disabled={ids.length === 0}
          onClick={() => void analyzeLine(doc, ids)}
        >
          Analyze this game
        </Button>
      </div>
    );
  }
  const current = Math.max(0, ids.indexOf(currentId) + 1);

  return (
    <div className={styles.root}>
      <Group gap="xs" wrap="nowrap" className={styles.header}>
        <span className={styles.title}>
          <IconChartLine size={16} /> Game review
        </span>
        {running ? (
          <>
            <Progress
              value={(100 * done) / Math.max(total, 1)}
              className={styles.progress}
              animated
            />
            <Text size="xs" c="dimmed" className={styles.count}>
              {phase === 'refine' ? `Refining ${done}/${total}` : `${done}/${total}`}
            </Text>
            <Button size="compact-xs" variant="default" onClick={cancelAnalysis}>
              Stop
            </Button>
          </>
        ) : (
          <>
            <span className={styles.spacer} />
            {pending > 0 && (
              <Button
                size="compact-xs"
                variant="default"
                onClick={() => void analyzeLine(doc, ids)}
              >
                Continue
              </Button>
            )}
            {complete && pending === 0 && (
              <Tooltip
                label="Add the evaluations, ?!/?/?? marks and better moves to the game"
                openDelay={400}
              >
                <Button
                  size="compact-xs"
                  variant="default"
                  leftSection={<IconDeviceFloppy size={14} />}
                  onClick={() => actions.saveReview(review, lookup)}
                >
                  Add to game
                </Button>
              </Tooltip>
            )}
          </>
        )}
        <DepthMenu />
        <Tooltip label="Clear the review" openDelay={400}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label="Clear the review"
            onClick={clearReview}
          >
            <IconX size={14} />
          </ActionIcon>
        </Tooltip>
      </Group>

      {started ? (
        <>
          <EvalGraph
            points={points}
            current={current}
            height={compact ? 48 : 64}
            onSelect={(i) =>
              gameStore.getState().goTo(i === 0 ? doc.nodes[ids[0]!]!.parentId! : ids[i - 1]!)
            }
          />
          <Side
            name={getHeader(doc, 'White')}
            color="white"
            summary={review.white}
            review={review}
          />
          <Side
            name={getHeader(doc, 'Black')}
            color="black"
            summary={review.black}
            review={review}
          />
          <Verdict review={review} currentId={currentId} />
        </>
      ) : null}
    </div>
  );
}

const scoreText = (e: PositionEval | undefined) =>
  e ? `  ${formatScore(e.score)} · depth ${e.depth}` : '';

/** How deep the review looks, and whether it refines. */
function DepthMenu() {
  const depth = useSettings((s) => s.reviewDepth);
  const refine = useSettings((s) => s.reviewRefine);
  const set = useSettings((s) => s.set);
  const options: [ReviewDepth, string][] = [
    ['fast', 'Fast'],
    ['normal', 'Normal'],
    ['deep', 'Deep'],
  ];
  return (
    <Menu position="bottom-end" shadow="md" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Review depth">
          <IconAdjustmentsHorizontal size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Every move</Menu.Label>
        {options.map(([value, label]) => (
          <Menu.Item
            key={value}
            onClick={() => set({ reviewDepth: value })}
            rightSection={depth === value ? '✓' : null}
          >
            {label} (depth {scanDepth(value)})
          </Menu.Item>
        ))}
        <Menu.Divider />
        <Menu.Item
          onClick={() => set({ reviewRefine: !refine })}
          rightSection={refine ? '✓' : null}
        >
          Refine critical moves (depth {refineDepth(depth)})
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

/** One side: accuracy, average centipawn loss, and its mistakes (click to go to the next). */
function Side({
  name,
  color,
  summary,
  review,
}: {
  name: string | undefined;
  color: 'white' | 'black';
  summary: SideSummary;
  review: LineReview;
}) {
  const next = (j: Judgment) => {
    const g = gameStore.getState();
    const mine = review.moves.filter((m) => m.white === (color === 'white') && m.judgment === j);
    if (!mine.length) return;
    const at = review.moves.findIndex((m) => m.id === g.currentId);
    const after = mine.find((m) => review.moves.indexOf(m) > at) ?? mine[0]!;
    g.goTo(after.id);
  };
  return (
    <div className={styles.side}>
      <span className={styles.swatch} data-color={color} />
      <span className={styles.name} title={name}>
        {name && name !== '?' ? name : color === 'white' ? 'White' : 'Black'}
      </span>
      {summary.accuracy !== undefined && (
        <Tooltip
          label={`Accuracy (lichess-style). Average centipawn loss: ${Math.round(summary.acpl ?? 0)}`}
          openDelay={300}
        >
          <span className={styles.accuracy}>{Math.round(summary.accuracy)}%</span>
        </Tooltip>
      )}
      {JUDGMENTS.map((j) => (
        <UnstyledButton
          key={j}
          className={styles.judgment}
          data-judgment={j}
          disabled={summary[j] === 0}
          aria-label={`${summary[j]} ${summary[j] === 1 ? j : PLURAL[j]} by ${color}${summary[j] ? ', go to the next' : ''}`}
          onClick={() => next(j)}
        >
          {summary[j]} {nagGlyph(JUDGMENT_NAG[j])}
        </UnstyledButton>
      ))}
    </div>
  );
}

/** About the current move: how it was judged, and the engine's better move. */
function Verdict({ review, currentId }: { review: LineReview; currentId: NodeId }) {
  const doc = useGame((s) => s.doc);
  const m: MoveReview | undefined = review.moves.find((x) => x.id === currentId);
  if (!m?.judgment) return null;
  const node = doc.nodes[m.id]!;
  const parent = doc.nodes[node.parentId!]!;
  const best = m.best ? pvMoves(parent.fen, m.best, 8) : [];
  return (
    <div className={styles.verdict} data-judgment={m.judgment} role="status">
      <strong>{JUDGMENT_LABEL[m.judgment]}.</strong>{' '}
      {best[0] && (
        <>
          {best[0].san} was best.{' '}
          <UnstyledButton
            className={styles.show}
            onClick={() =>
              actions.playLine(
                parent.id,
                best.map((b) => b.uci),
              )
            }
          >
            Show the line
          </UnstyledButton>
        </>
      )}
    </div>
  );
}
