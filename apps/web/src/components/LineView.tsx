import { memo, useEffect, useMemo, useRef } from 'react';
import { UnstyledButton } from '@mantine/core';
import { isWhiteMove, moveNumber, nagGlyph, pathTo, sortNags, type NodeId } from '@holyoke/core';
import { forwardLine, gameStore, useGame } from '../state/game';
import { revealInScroller } from '../scroll';
import styles from './LineView.module.scss';

/**
 * The whole game along the current line, from the start: the moves played to reach the current
 * position (through any variations and sub-variations) and, faded, where → would go next.
 * Moves where other moves were possible are marked, and (with a dot, as in the tree) moves with
 * a comment.
 */
export function LineView() {
  const doc = useGame((s) => s.doc);
  const currentId = useGame((s) => s.currentId);
  const lastChild = useGame((s) => s.lastChild);
  const past = useMemo(() => pathTo(doc, currentId), [doc, currentId]);
  const future = useMemo(() => forwardLine(doc, lastChild, currentId), [doc, lastChild, currentId]);

  if (past.length + future.length === 0) {
    return <p className={styles.empty}>No moves yet.</p>;
  }
  const ids = [...past, ...future];
  return (
    <div className={styles.root} aria-label="Current line">
      <UnstyledButton
        className={styles.start}
        data-here={currentId === doc.rootId || undefined}
        onClick={() => gameStore.getState().goTo(doc.rootId)}
      >
        Start
      </UnstyledButton>
      {ids.map((id, i) => (
        <LineMove
          key={id}
          id={id}
          here={id === currentId}
          ahead={i >= past.length}
          first={i === 0}
        />
      ))}
    </div>
  );
}

const LineMove = memo(function LineMove({
  id,
  here,
  ahead,
  first,
}: {
  id: NodeId;
  here: boolean;
  ahead: boolean;
  first: boolean;
}) {
  const node = useGame((s) => s.doc.nodes[id]!);
  const others = useGame((s) => s.doc.nodes[node.parentId!]!.children.length - 1);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (here && ref.current) revealInScroller(ref.current);
  }, [here]);
  const nags = sortNags(node.nags).map(nagGlyph).join('');
  const comment = node.comments[0] ?? node.startingComments[0];
  return (
    <UnstyledButton
      ref={ref}
      className={styles.move}
      data-here={here || undefined}
      data-ahead={ahead || undefined}
      aria-current={here ? 'step' : undefined}
      onClick={() => gameStore.getState().goTo(id)}
    >
      {(first || isWhiteMove(node)) && <span className={styles.number}>{moveNumber(node)}</span>}
      {node.san}
      {nags}
      {comment && <span className={styles.commentDot} title={comment} aria-label="Has a comment" />}
      {others > 0 && (
        <span
          className={styles.branch}
          title={`${others} other ${others === 1 ? 'move' : 'moves'} here`}
          aria-label={`${others} other ${others === 1 ? 'move' : 'moves'} here`}
        >
          +{others}
        </span>
      )}
    </UnstyledButton>
  );
});
