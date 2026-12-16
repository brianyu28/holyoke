import { useState } from 'react';
import { Menu, Tooltip, UnstyledButton } from '@mantine/core';
import {
  IconArrowMerge,
  IconChessKnight,
  IconClipboardText,
  IconShare,
  IconDeviceFloppy,
  IconEdit,
  IconFile,
  IconFileDownload,
  IconFilePlus,
  IconFolderOpen,
  IconHistory,
  IconBroadcast,
  IconMenu2,
  IconWorldDownload,
} from '@tabler/icons-react';
import { backend } from '../files/backends';
import { newFile, openDialog, openRecent, save, saveAs } from '../files/actions';
import { library, type LibraryMeta } from '../files/library';
import { mergeFiles } from '../files/merge';
import { useFile } from '../state/file';
import { useUi } from '../state/ui';
import { allCommands, type Command } from '../commands';
import { mod } from '../platform';
import styles from './FileMenu.module.scss';

const RECENT_IN_MENU = 5;

/** File name (with a dot when there are unsaved changes) and the File menu. */
export function FileMenu() {
  const name = useFile((s) => s.name);
  const modified = useFile((s) => s.modified);
  const id = useFile((s) => s.id);
  const setDialog = useUi((s) => s.setDialog);
  const [recent, setRecent] = useState<LibraryMeta[]>([]);
  const [commands, setCommands] = useState<Command[]>([]);
  /** Items that run commands from the palette (with its labels and shortcuts). */
  const run = (...ids: (string | null)[]) =>
    ids.map((cid, i) => {
      if (cid === null) return <Menu.Divider key={`divider-${i}`} />;
      const c = commands.find((x) => x.id === cid);
      return c ? (
        <Menu.Item
          key={c.id}
          disabled={c.disabled}
          rightSection={c.keys ? <kbd className={styles.kbd}>{c.keys}</kbd> : null}
          onClick={c.run}
        >
          {c.label}
        </Menu.Item>
      ) : null;
    });
  const touch = matchMedia('(pointer: coarse)').matches;

  return (
    <Menu
      position="bottom-start"
      shadow="md"
      width={270}
      onOpen={() => {
        setCommands(allCommands());
        void library.list().then((l) => setRecent(l.filter((m) => m.id !== id)));
      }}
    >
      <Menu.Target>
        <UnstyledButton className={styles.target} aria-label="File menu">
          <IconMenu2 size={18} className={styles.icon} />
          <span className={styles.name} title={name}>
            {name.replace(/\.pgn$/i, '')}
          </span>
          {modified && (
            <Tooltip label="Not saved to disk (kept in this browser)" openDelay={400}>
              <span className={styles.dot} aria-label="Unsaved changes" />
            </Tooltip>
          )}
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<IconFilePlus size={16} />} onClick={() => void newFile()}>
          New file
        </Menu.Item>
        <Menu.Sub>
          <Menu.Sub.Target>
            <Menu.Sub.Item leftSection={<IconFolderOpen size={16} />}>Open</Menu.Sub.Item>
          </Menu.Sub.Target>
          <Menu.Sub.Dropdown className={styles.sub}>
            <Menu.Item
              leftSection={<IconFolderOpen size={16} />}
              rightSection={<kbd className={styles.kbd}>{mod}O</kbd>}
              onClick={() => void openDialog()}
            >
              Open file…
            </Menu.Item>
            <Menu.Label>Recent</Menu.Label>
            {recent.slice(0, RECENT_IN_MENU).map((m) => (
              <Menu.Item
                key={m.id}
                leftSection={<IconFile size={16} />}
                rightSection={m.modified ? <span className={styles.dot} /> : null}
                onClick={() => void openRecent(m.id)}
              >
                <span className={styles.recentName}>{m.name}</span>
              </Menu.Item>
            ))}
            {recent.length === 0 && (
              <Menu.Item disabled leftSection={<span className={styles.blank} />}>
                No recent files
              </Menu.Item>
            )}
            <Menu.Item leftSection={<IconHistory size={16} />} onClick={() => setDialog('library')}>
              All recent files…
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconArrowMerge size={16} />} onClick={() => void mergeFiles()}>
              Merge files into one tree…
            </Menu.Item>
          </Menu.Sub.Dropdown>
        </Menu.Sub>
        <Menu.Divider />
        <Menu.Item
          leftSection={<IconWorldDownload size={16} />}
          onClick={() => setDialog('online')}
        >
          Lichess &amp; Chess.com games…
        </Menu.Item>
        <Menu.Item leftSection={<IconBroadcast size={16} />} onClick={() => setDialog('live')}>
          Follow live game…
        </Menu.Item>
        <Menu.Item leftSection={<IconClipboardText size={16} />} onClick={() => setDialog('paste')}>
          Paste PGN or FEN…
        </Menu.Item>
        <Menu.Item leftSection={<IconChessKnight size={16} />} onClick={() => setDialog('setup')}>
          Set up a position…
        </Menu.Item>
        <Menu.Divider />
        <Menu.Sub>
          <Menu.Sub.Target>
            <Menu.Sub.Item leftSection={<IconEdit size={16} />}>Edit</Menu.Sub.Item>
          </Menu.Sub.Target>
          <Menu.Sub.Dropdown className={styles.sub}>
            {run(
              'undo',
              'redo',
              null,
              'promote',
              'mainline',
              'demote',
              null,
              'deleteAfter',
              'deleteFrom',
              'clearShapes',
            )}
          </Menu.Sub.Dropdown>
        </Menu.Sub>
        <Menu.Sub>
          <Menu.Sub.Target>
            <Menu.Sub.Item leftSection={<IconShare size={16} />}>Export</Menu.Sub.Item>
          </Menu.Sub.Target>
          <Menu.Sub.Dropdown className={styles.sub}>
            {run(
              'copyFen',
              'copyLine',
              'copyGame',
              null,
              'shareImage',
              'copyImage',
              'saveImage',
              null,
              'lichess',
            )}
          </Menu.Sub.Dropdown>
        </Menu.Sub>
        <Menu.Divider />
        <Menu.Item
          leftSection={
            backend.inPlace ? <IconDeviceFloppy size={16} /> : <IconFileDownload size={16} />
          }
          rightSection={<kbd className={styles.kbd}>{mod}S</kbd>}
          onClick={() => void save()}
        >
          {backend.inPlace ? 'Save' : touch ? 'Save to Files…' : 'Download'}
        </Menu.Item>
        {backend.inPlace && (
          <Menu.Item
            leftSection={<span className={styles.blank} />}
            rightSection={<kbd className={styles.kbd}>{mod}⇧S</kbd>}
            onClick={() => void saveAs()}
          >
            Save as…
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
