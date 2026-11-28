import { Menu } from '@mantine/core';
import {
  IconArrowBarToUp,
  IconArrowDown,
  IconArrowUp,
  IconClipboard,
  IconCut,
  IconMessage,
  IconTrash,
} from '@tabler/icons-react';
import { extractLine, isMainline, writeGame } from '@holyoke/core';
import { actions } from '../state/actions';
import { gameStore, useGame } from '../state/game';
import { focusCommentEditor, useUi } from '../state/ui';

/** Context menu for a move (right-click, or long-press on touch screens). */
export function MoveMenu() {
  const menu = useUi((s) => s.menu);
  const close = useUi((s) => s.closeMenu);
  const doc = useGame((s) => s.doc);
  const node = menu ? doc.nodes[menu.id] : undefined;
  if (!menu || !node) return null;

  const { id } = menu;
  const main = isMainline(doc, id);
  let canDemote = false; // some move on the path has a later sibling to swap with
  for (let n = node; n.parentId; n = doc.nodes[n.parentId]!) {
    const sib = doc.nodes[n.parentId]!.children;
    if (sib.indexOf(n.id) < sib.length - 1) {
      canDemote = true;
      break;
    }
  }
  const copy = (text: string) => void navigator.clipboard?.writeText(text);

  return (
    <Menu
      opened
      onChange={(o) => !o && close()}
      position="bottom-start"
      offset={2}
      withinPortal
      shadow="md"
      width={230}
    >
      <Menu.Target>
        <div style={{ position: 'fixed', left: menu.x, top: menu.y, width: 1, height: 1 }} />
      </Menu.Target>
      <Menu.Dropdown aria-label={`Move ${node.san}`}>
        <Menu.Label>{node.san}</Menu.Label>
        <Menu.Item
          leftSection={<IconArrowUp size={16} />}
          disabled={main}
          onClick={() => actions.promote(id)}
        >
          Promote variation
        </Menu.Item>
        <Menu.Item
          leftSection={<IconArrowBarToUp size={16} />}
          disabled={main}
          onClick={() => actions.makeMainline(id)}
        >
          Make main line
        </Menu.Item>
        <Menu.Item
          leftSection={<IconArrowDown size={16} />}
          disabled={!canDemote}
          onClick={() => actions.demote(id)}
        >
          Demote variation
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          leftSection={<IconMessage size={16} />}
          onClick={() => {
            gameStore.getState().goTo(id);
            focusCommentEditor();
          }}
        >
          Comment
        </Menu.Item>
        <Menu.Item
          leftSection={<IconClipboard size={16} />}
          onClick={() => copy(writeGame(extractLine(doc, id)))}
        >
          Copy line as PGN
        </Menu.Item>
        <Menu.Item leftSection={<IconClipboard size={16} />} onClick={() => copy(node.fen)}>
          Copy FEN
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          leftSection={<IconCut size={16} />}
          disabled={node.children.length === 0}
          onClick={() => actions.deleteAfter(id)}
        >
          Delete moves after
        </Menu.Item>
        <Menu.Item
          color="red"
          leftSection={<IconTrash size={16} />}
          onClick={() => actions.deleteFrom(id)}
        >
          Delete from here
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
