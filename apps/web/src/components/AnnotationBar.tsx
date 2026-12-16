import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActionIcon, ColorSwatch, Popover, Textarea, Tooltip, UnstyledButton } from '@mantine/core';
import { IconEraser } from '@tabler/icons-react';
import {
  MOVE_NAGS,
  NAG_NAMES,
  POSITION_NAGS,
  moveNumber,
  nagGlyph,
  type NodeId,
} from '@holyoke/core';
import { BRUSH_COLORS } from '@holyoke/board';
import { actions } from '../state/actions';
import { useGame } from '../state/game';
import { COMMENT_EDITOR_ID, useUi } from '../state/ui';
import styles from './AnnotationBar.module.scss';

const BRUSHES = ['green', 'red', 'blue', 'yellow'] as const;

/** NAGs, drawing color and comment for the current move. */
export function AnnotationBar() {
  const id = useGame((s) => s.currentId);
  const node = useGame((s) => s.doc.nodes[s.currentId]!);
  const isRoot = node.parentId === null;
  const brush = useUi((s) => s.brush);
  const setBrush = useUi((s) => s.setBrush);
  const moveNag = node.nags.find((n) => (MOVE_NAGS as readonly number[]).includes(n));
  const positionNag = node.nags.find((n) => (POSITION_NAGS as readonly number[]).includes(n));
  const marks = [moveNag, positionNag].filter((n) => n !== undefined);

  return (
    <div className={styles.root}>
      <CommentEditor
        key={id}
        id={id}
        initial={node.comments.join('\n\n')}
        placeholder={isRoot ? 'Comment on the game' : `Comment on ${moveNumber(node)} ${node.san}`}
      />
      <div className={styles.toolbar}>
        <Popover position="top-start" shadow="md" withinPortal disabled={isRoot}>
          <Popover.Target>
            <UnstyledButton
              className={styles.tool}
              aria-label="Move annotation"
              disabled={isRoot}
              data-set={marks.length > 0 || undefined}
              data-nag={moveNag}
            >
              {marks.length ? marks.map((n) => nagGlyph(n)).join(' ') : '!?'}
            </UnstyledButton>
          </Popover.Target>
          <Popover.Dropdown className={styles.popover}>
            <div className={styles.nags}>
              {MOVE_NAGS.map((nag, i) => (
                <Tooltip key={nag} label={`${NAG_NAMES[nag]} (${i + 1})`} openDelay={400}>
                  <UnstyledButton
                    className={styles.nag}
                    data-nag={nag}
                    aria-label={NAG_NAMES[nag]}
                    aria-pressed={node.nags.includes(nag)}
                    onClick={() => actions.toggleNag(id, nag)}
                  >
                    {nagGlyph(nag)}
                  </UnstyledButton>
                </Tooltip>
              ))}
            </div>
            <div className={styles.nags}>
              {POSITION_NAGS.map((nag) => (
                <Tooltip key={nag} label={NAG_NAMES[nag]} openDelay={400}>
                  <UnstyledButton
                    className={styles.nag}
                    aria-label={NAG_NAMES[nag]}
                    aria-pressed={node.nags.includes(nag)}
                    onClick={() => actions.toggleNag(id, nag)}
                  >
                    {nagGlyph(nag)}
                  </UnstyledButton>
                </Tooltip>
              ))}
            </div>
          </Popover.Dropdown>
        </Popover>

        <span className={styles.spacer} />

        <Popover position="top-end" shadow="md" withinPortal>
          <Popover.Target>
            <UnstyledButton className={styles.tool} aria-label={`Drawing color: ${brush}`}>
              <ColorSwatch color={BRUSH_COLORS[brush]} size={12} />
            </UnstyledButton>
          </Popover.Target>
          <Popover.Dropdown className={styles.popover}>
            <div className={styles.nags}>
              {BRUSHES.map((b) => (
                <UnstyledButton
                  key={b}
                  aria-label={`Draw in ${b}`}
                  aria-pressed={brush === b}
                  className={styles.brush}
                  data-active={brush === b || undefined}
                  onClick={() => setBrush(b)}
                >
                  <ColorSwatch color={BRUSH_COLORS[b]} size={14} />
                </UnstyledButton>
              ))}
            </div>
          </Popover.Dropdown>
        </Popover>
        <Tooltip label="Clear arrows and circles" openDelay={400}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label="Clear arrows and circles"
            disabled={node.shapes.length === 0}
            onClick={() => actions.clearShapes(id)}
          >
            <IconEraser size={15} />
          </ActionIcon>
        </Tooltip>
      </div>
    </div>
  );
}

/**
 * Edits one node's comment. Saves on blur, on ⌘/Ctrl+Enter, and when the cursor moves to
 * another move (this component is keyed by node), so each edit is a single undo step.
 * Blank lines separate multiple `{ }` comments.
 */
function CommentEditor({
  id,
  initial,
  placeholder,
}: {
  id: NodeId;
  initial: string;
  placeholder: string;
}) {
  const [text, setText] = useState(initial);

  // pick up changes made elsewhere (undo, merges) while not editing
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setText(initial);
  }

  // the latest values, for saving on unmount
  const latest = useRef({ text, initial });
  useLayoutEffect(() => {
    latest.current = { text, initial };
  });

  const save = useCallback(() => {
    const { text: draft, initial: saved } = latest.current;
    if (draft.trim() !== saved.trim()) actions.setComment(id, draft);
  }, [id]);
  useEffect(() => save, [save]); // save when unmounting (moving to another move)

  return (
    <Textarea
      id={COMMENT_EDITOR_ID}
      aria-label="Comment"
      placeholder={placeholder}
      value={text}
      onChange={(e) => setText(e.currentTarget.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          save();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setText(initial);
          requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.blur());
        }
      }}
      autosize
      minRows={1}
      maxRows={8}
      className={styles.comment}
      classNames={{ wrapper: styles.commentWrapper, input: styles.commentInput }}
    />
  );
}
