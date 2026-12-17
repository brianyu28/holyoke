import { memo, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import {
  MOVE_NAGS,
  getHeader,
  isWhiteMove,
  moveNumber,
  nagGlyph,
  sortNags,
  type GameDoc,
  type MoveNode,
  type NodeId,
} from '@holyoke/core';
import { gameStore, useGame } from '../state/game';
import { useUi } from '../state/ui';
import { useLongPress } from '../hooks/useLongPress';
import { revealInScroller } from '../scroll';
import styles from './MoveList.module.scss';

/**
 * The game's moves: the main line in two columns, interrupted (like lichess) by comments and
 * variations, which are shown as indented lines with nested variations in parentheses.
 */
export function MoveList() {
  const doc = useGame((s) => s.doc);
  const collapsed = useUi((s) => s.collapsed);
  const items = useMemo(() => mainline(doc, collapsed), [doc, collapsed]);
  const root = doc.nodes[doc.rootId]!;
  const result = getHeader(doc, 'Result');

  return (
    <div className={styles.root} aria-label="Move list">
      {root.comments.length > 0 && (
        <div className={styles.gameComment}>
          <Comments texts={root.comments} />
        </div>
      )}
      {root.children.length === 0 ? (
        <p className={styles.empty}>No moves yet. Make a move on the board.</p>
      ) : (
        <div className={styles.mainline}>{items}</div>
      )}
      {result && result !== '*' && <p className={styles.result}>{result}</p>}
    </div>
  );
}

function mainline(doc: GameDoc, collapsed: ReadonlySet<NodeId>): ReactNode[] {
  const out: ReactNode[] = [];
  let parent = doc.nodes[doc.rootId]!;
  let needIndex = true; // a black move after an interruption gets "12. …"
  while (parent.children[0]) {
    const id = parent.children[0];
    const node = doc.nodes[id]!;
    const alts = parent.children.slice(1);
    const white = isWhiteMove(node);
    const n = Math.floor((node.ply - 1) / 2) + 1;
    if (white) {
      out.push(<Index key={`n${id}`} n={n} />);
    } else if (needIndex) {
      out.push(<Index key={`n${id}`} n={n} />, <Filler key={`f${id}`} />);
    }
    out.push(<Move key={id} id={id} />);
    const interrupted = node.comments.length > 0 || node.startingComments.length > 0 || alts.length;
    if (interrupted) {
      if (white) out.push(<Filler key={`g${id}`} />);
      out.push(
        <div key={`i${id}`} className={styles.interrupt}>
          <Comments texts={[...node.startingComments, ...node.comments]} />
          {alts.map((a) => (
            <Variation key={a} doc={doc} id={a} collapsed={collapsed} />
          ))}
        </div>,
      );
    }
    needIndex = !!interrupted;
    parent = node;
  }
  return out;
}

function Variation({
  doc,
  id,
  collapsed,
}: {
  doc: GameDoc;
  id: NodeId;
  collapsed: ReadonlySet<NodeId>;
}) {
  const isCollapsed = collapsed.has(id);
  const toggle = useUi((s) => s.toggleCollapsed);
  const length = lineLength(doc, id);
  return (
    <div className={styles.variation}>
      <UnstyledButton
        className={styles.toggle}
        aria-label={isCollapsed ? 'Expand variation' : 'Collapse variation'}
        aria-expanded={!isCollapsed}
        onClick={() => toggle(id)}
      >
        {isCollapsed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
      </UnstyledButton>
      <div className={styles.line}>
        {isCollapsed ? (
          <>
            <Move id={id} inline withNumber />
            {length > 1 && <span className={styles.more}>… {length - 1} more</span>}
          </>
        ) : (
          inlineLine(doc, id)
        )}
      </div>
    </div>
  );
}

/** A line as flowing text, with nested variations in parentheses. */
function inlineLine(doc: GameDoc, startId: NodeId): ReactNode[] {
  const out: ReactNode[] = [];
  let showNumber = true;
  for (let id: NodeId | undefined = startId; id;) {
    const node: MoveNode = doc.nodes[id]!;
    if (node.startingComments.length) {
      out.push(<Comments key={`s${id}`} texts={node.startingComments} />);
      showNumber = true;
    }
    out.push(<Move key={id} id={id} inline withNumber={showNumber || isWhiteMove(node)} />);
    showNumber = false;
    if (node.comments.length) {
      out.push(<Comments key={`c${id}`} texts={node.comments} />);
      showNumber = true;
    }
    if (id !== startId) {
      for (const alt of doc.nodes[node.parentId!]!.children.slice(1)) {
        out.push(
          <span key={`v${alt}`} className={styles.nested}>
            ({inlineLine(doc, alt)})
          </span>,
        );
        showNumber = true;
      }
    }
    id = node.children[0];
  }
  return out;
}

function lineLength(doc: GameDoc, id: NodeId): number {
  let n = 0;
  for (let cur: NodeId | undefined = id; cur; cur = doc.nodes[cur]!.children[0]) n++;
  return n;
}

const Index = ({ n }: { n: number }) => <span className={styles.index}>{n}</span>;
const Filler = () => <span className={styles.filler}>…</span>;

function Comments({ texts }: { texts: readonly string[] }) {
  return texts.map((t, i) => (
    <span key={i} className={styles.comment}>
      {t}
    </span>
  ));
}

const Move = memo(function Move({
  id,
  inline = false,
  withNumber = false,
}: {
  id: NodeId;
  inline?: boolean;
  withNumber?: boolean;
}) {
  const node = useGame((s) => s.doc.nodes[id]);
  const current = useGame((s) => s.currentId === id);
  const ref = useRef<HTMLButtonElement>(null);
  const openMenu = useUi((s) => s.openMenu);
  const longPress = useLongPress((x, y) => openMenu(id, x, y));

  useEffect(() => {
    if (current && ref.current) revealInScroller(ref.current);
  }, [current]);

  if (!node) return null;
  const nags = sortNags(node.nags);
  const moveNag = nags.find((g) => (MOVE_NAGS as readonly number[]).includes(g));
  return (
    <UnstyledButton
      ref={ref}
      className={inline ? styles.inlineMove : styles.move}
      data-current={current || undefined}
      data-nag={moveNag}
      aria-current={current ? 'step' : undefined}
      onClick={(e) => {
        if (longPress.fired()) return e.preventDefault();
        gameStore.getState().goTo(id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(id, e.clientX, e.clientY);
      }}
      {...longPress.handlers}
    >
      {withNumber && <span className={styles.number}>{moveNumber(node)}</span>}
      {node.san}
      {nags.length > 0 && <span className={styles.nags}>{nags.map(nagGlyph).join('')}</span>}
    </UnstyledButton>
  );
});
