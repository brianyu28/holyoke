import { useState } from 'react';
import { Menu, Tooltip, UnstyledButton } from '@mantine/core';
import {
  IconArrowMerge,
  IconChartLine,
  IconChessKnight,
  IconClipboardText,
  IconDeviceFloppy,
  IconFile,
  IconFileDownload,
  IconFilePlus,
  IconFolderOpen,
  IconHistory,
  IconMenu2,
  IconWorldDownload,
} from '@tabler/icons-react';
import { backend } from '../files/backends';
import { newFile, openDialog, openRecent, save, saveAs } from '../files/actions';
import { library, type LibraryMeta } from '../files/library';
import { mergeFiles } from '../files/merge';
import { useFile } from '../state/file';
import { useUi } from '../state/ui';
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
  const touch = matchMedia('(pointer: coarse)').matches;

  return (
    <Menu
      position="bottom-start"
      shadow="md"
      width={250}
      onOpen={() => void library.list().then((l) => setRecent(l.filter((m) => m.id !== id)))}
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
        <Menu.Item leftSection={<IconChartLine size={16} />} onClick={() => setDialog('recent')}>
          Review a recent game…
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item leftSection={<IconFilePlus size={16} />} onClick={() => void newFile()}>
          New file
        </Menu.Item>
        <Menu.Item
          leftSection={<IconFolderOpen size={16} />}
          rightSection={<kbd className={styles.kbd}>{mod}O</kbd>}
          onClick={() => void openDialog()}
        >
          Open…
        </Menu.Item>
        <Menu.Item leftSection={<IconClipboardText size={16} />} onClick={() => setDialog('paste')}>
          Paste PGN or FEN…
        </Menu.Item>
        <Menu.Item
          leftSection={<IconWorldDownload size={16} />}
          onClick={() => setDialog('import')}
        >
          Import from Lichess or Chess.com…
        </Menu.Item>
        <Menu.Item leftSection={<IconChessKnight size={16} />} onClick={() => setDialog('setup')}>
          Set up a position…
        </Menu.Item>
        <Menu.Item leftSection={<IconArrowMerge size={16} />} onClick={() => void mergeFiles()}>
          Merge files into one tree…
        </Menu.Item>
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
        {recent.length > 0 && (
          <>
            <Menu.Divider />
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
          </>
        )}
        <Menu.Item leftSection={<IconHistory size={16} />} onClick={() => setDialog('library')}>
          All recent files…
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
