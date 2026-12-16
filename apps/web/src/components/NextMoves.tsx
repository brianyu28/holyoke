import { UnstyledButton } from '@mantine/core';
import { IconArrowRight } from '@tabler/icons-react';
import { moveNumber, nagGlyph, sortNags, type GameDoc, type NodeId } from '@holyoke/core';
import { gameStore, nextChild, useGame } from '../state/game';
import { endOfLine } from '../state/result';
import { useUi } from '../state/ui';
import styles from './NextMoves.module.scss';

/** Moves from `id` on, in every line: the move and all its variations. */
function subtreeSize(doc: GameDoc, id: NodeId): number {
  let n = 0;
  for (const stack = [id]; stack.length; n++) stack.push(...doc.nodes[stack.pop()!]!.children);
  return n;
}

/**
 * The current move (with its comment), then the moves from here: the main move first, then
 * the variations, each with the start of its comment (cut to one line) and how many moves follow, in all
 * lines; or how the line ended. The one → will play is marked; ↑/↓ on the keyboard
 * switch between variations.
 */
export function NextMoves() {
  const doc = useGame((s) => s.doc);
  const currentId = useGame((s) => s.currentId);
  const next = useGame((s) => nextChild(s.doc, s.lastChild, s.currentId));
  const openMenu = useUi((s) => s.openMenu);
  const current = doc.nodes[currentId]!;
  const children = current.children;
  const currentComment = current.comments[0];

  return (
    <div className={styles.wrap}>
      <div className={styles.current} aria-label="Current move">
        {current.parentId === null ? (
          <span className={styles.move}>Start position</span>
        ) : (
          <span className={styles.move}>
            <span className={styles.number}>{moveNumber(current)}</span>
            {current.san}
            {sortNags(current.nags).map(nagGlyph).join('')}
          </span>
        )}
        {currentComment && <span className={styles.comment}>{currentComment}</span>}
      </div>
      {children.length === 0 ? (
        <p className={styles.empty} aria-label="End of the line">
          {endOfLine(doc, currentId) ?? 'End of the line.'}
        </p>
      ) : (
        <ul className={styles.root} aria-label="Next moves">
          {children.map((id) => {
            const node = doc.nodes[id]!;
            const comment = node.comments[0] ?? node.startingComments[0];
            const size = subtreeSize(doc, id);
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
                  {comment && (
                    <span className={styles.note} title={comment}>
                      {comment}
                    </span>
                  )}
                  <span
                    className={styles.count}
                    title={`${size} ${size === 1 ? 'move' : 'moves'} from here, in all lines`}
                  >
                    {size}
                  </span>
                </UnstyledButton>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
