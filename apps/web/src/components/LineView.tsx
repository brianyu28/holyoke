import { Fragment } from 'react';
import { UnstyledButton } from '@mantine/core';
import { isWhiteMove, moveNumber, nagGlyph, pathTo, type NodeId } from '@holyoke/core';
import { gameStore, useGame } from '../state/game';
import styles from './LineView.module.scss';

/**
 * The line through the current move, with the alternatives at the current position.
 * (A stand-in until the full move list with variations lands in Phase 3.)
 */
export function LineView() {
  const doc = useGame((s) => s.doc);
  const currentId = useGame((s) => s.currentId);
  const lastChild = useGame((s) => s.lastChild);

  const ids: NodeId[] = pathTo(doc, currentId);
  for (let id = currentId; ;) {
    const node = doc.nodes[id]!;
    const r = lastChild[id];
    const next = r && node.children.includes(r) ? r : node.children[0];
    if (!next) break;
    ids.push(next);
    id = next;
  }
  const current = doc.nodes[currentId]!;
  const goTo = (id: NodeId) => gameStore.getState().goTo(id);

  return (
    <div className={styles.root}>
      <div className={styles.line}>
        {ids.map((id, i) => {
          const n = doc.nodes[id]!;
          const showNumber = isWhiteMove(n) || i === 0;
          return (
            <Fragment key={id}>
              {showNumber && <span className={styles.number}>{moveNumber(n)}</span>}
              <UnstyledButton
                className={styles.move}
                data-current={id === currentId || undefined}
                onClick={() => goTo(id)}
              >
                {n.san}
                {n.nags.map(nagGlyph).join('')}
              </UnstyledButton>
            </Fragment>
          );
        })}
        {ids.length === 0 && <span className={styles.empty}>Make a move on the board.</span>}
      </div>
      {current.children.length > 1 && (
        <div className={styles.alternatives}>
          <span className={styles.label}>Next:</span>
          {current.children.map((cid) => (
            <UnstyledButton key={cid} className={styles.chip} onClick={() => goTo(cid)}>
              {moveNumber(doc.nodes[cid]!)} {doc.nodes[cid]!.san}
            </UnstyledButton>
          ))}
        </div>
      )}
      {current.comments.length > 0 && (
        <p className={styles.comment}>{current.comments.join(' ')}</p>
      )}
    </div>
  );
}
