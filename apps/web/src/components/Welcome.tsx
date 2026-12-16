import { useEffect, useState, type ReactNode } from 'react';
import { UnstyledButton } from '@mantine/core';
import {
  IconChessKnight,
  IconClipboardText,
  IconFile,
  IconFolderOpen,
  IconWorldDownload,
} from '@tabler/icons-react';
import { openDialog, openRecent } from '../files/actions';
import { library, type LibraryMeta } from '../files/library';
import { useShallow } from 'zustand/react/shallow';
import { isBlankFile } from '../state/blank';
import { useFile } from '../state/file';
import { useGame } from '../state/game';
import { useUi } from '../state/ui';
import styles from './Welcome.module.scss';

const RECENT = 5;

/** Nothing to show yet (see isBlankFile). Playing a move on the board ends it. */
export function useBlankStart(): boolean {
  const file = useFile(useShallow((s) => ({ isNew: s.isNew, handle: s.handle, games: s.games })));
  return useGame((s) => isBlankFile(file, s.doc));
}

/** In place of the panel while there's nothing to show: ways to get a game. */
export function Welcome() {
  const setDialog = useUi((s) => s.setDialog);
  const fileId = useFile((s) => s.id);
  const [recent, setRecent] = useState<LibraryMeta[]>([]);
  useEffect(() => {
    void library.list().then((l) => setRecent(l.filter((m) => m.id !== fileId)));
  }, [fileId]);

  return (
    <div className={styles.root} role="region" aria-label="Welcome">
      <div className={styles.inner}>
        <h1 className={styles.title}>Holyoke</h1>
        <div className={styles.actions}>
          <Action
            icon={<IconFolderOpen size={20} />}
            title="Open a game"
            hint="A PGN file"
            onClick={() => void openDialog()}
          />
          <Action
            icon={<IconWorldDownload size={20} />}
            title="Review a recent game"
            hint="A game on Chess.com or Lichess"
            onClick={() => setDialog('online')}
          />
          <Action
            icon={<IconClipboardText size={20} />}
            title="Paste a game"
            hint="PGN or FEN"
            onClick={() => setDialog('paste')}
          />
          <Action
            icon={<IconChessKnight size={20} />}
            title="Set up a position"
            hint="Use the board editor"
            onClick={() => setDialog('setup')}
          />
        </div>

        {recent.length > 0 && (
          <section className={styles.recent} aria-label="Recent files">
            <h2 className={styles.heading}>Recent files</h2>
            {recent.slice(0, RECENT).map((m) => (
              <UnstyledButton
                key={m.id}
                className={styles.recentRow}
                onClick={() => void openRecent(m.id)}
              >
                <IconFile size={16} className={styles.dim} />
                <span className={styles.recentName}>{m.name.replace(/\.pgn$/i, '')}</span>
                <span className={styles.dim}>
                  {m.gameCount === 1 ? '1 game' : `${m.gameCount} games`}
                </span>
              </UnstyledButton>
            ))}
            {recent.length > RECENT && (
              <UnstyledButton className={styles.link} onClick={() => setDialog('library')}>
                All recent files…
              </UnstyledButton>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function Action({
  icon,
  title,
  hint,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <UnstyledButton className={styles.action} onClick={onClick}>
      <span className={styles.icon}>{icon}</span>
      <span className={styles.text}>
        <span className={styles.actionTitle}>{title}</span>
        <span className={styles.dim}>{hint}</span>
      </span>
    </UnstyledButton>
  );
}
