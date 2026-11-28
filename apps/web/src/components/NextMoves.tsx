import { UnstyledButton } from '@mantine/core';
import { IconArrowRight } from '@tabler/icons-react';
import { moveNumber, nagGlyph, sortNags, type GameDoc, type NodeId } from '@holyoke/core';
import { gameStore, nextChild, useGame } from '../state/game';
import { useUi } from '../state/ui';
import styles from './NextMoves.module.scss';

/** Moves in the line starting at `id`. */
function lineLength(doc: GameDoc, id: NodeId): number {
  let n = 0;
  for (let cur: NodeId | undefined = id; cur; cur = doc.nodes[cur]!.children[0]) n++;
  return n;
}

/**
 * The moves from the current position: the main move first, then the variations. The one →
 * will play is marked; ↑/↓ on the keyboard switch between variations.
 */
export function NextMoves() {
  const doc = useGame((s) => s.doc);
  const currentId = useGame((s) => s.currentId);
  const next = useGame((s) => nextChild(s.doc, s.lastChild, s.currentId));
  const openMenu = useUi((s) => s.openMenu);
  const children = doc.nodes[currentId]!.children;

  if (children.length === 0) return <p className={styles.empty}>End of the line.</p>;
  return (
    <ul className={styles.root} aria-label="Next moves">
      {children.map((id, i) => {
        const node = doc.nodes[id]!;
        const length = lineLength(doc, id);
        const comment = node.comments[0] ?? node.startingComments[0];
        return (
          <li key={id}>
            <UnstyledButton
              className={styles.row}
              data-next={id === next || undefined}
              onClick={() => gameStore.getState().goTo(id)}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenu(id, e.clientX, e.clientY);
              }}
            >
              <span className={styles.marker}>
                {id === next && <IconArrowRight size={14} aria-label="Next with →" />}
              </span>
              <span className={styles.move}>
                <span className={styles.number}>{moveNumber(node)}</span>
                {node.san}
                {sortNags(node.nags).map(nagGlyph).join('')}
              </span>
              {comment && <span className={styles.comment}>{comment}</span>}
              <span className={styles.meta}>
                {i === 0 ? 'main' : `var. ${i}`} · {length} {length === 1 ? 'move' : 'moves'}
              </span>
            </UnstyledButton>
          </li>
        );
      })}
    </ul>
  );
}
