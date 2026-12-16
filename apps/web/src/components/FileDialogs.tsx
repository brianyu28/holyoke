import { useEffect, useState } from 'react';
import {
  ActionIcon,
  Button,
  Group,
  Modal,
  Text,
  Textarea,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { openPasted, openRecent } from '../files/actions';
import { backend } from '../files/backends';
import { SetupEditor } from './SetupEditor';
import { MergeForm } from './MergeDialog';
import { RecentGames } from './RecentGames';
import { FollowLive } from './FollowLive';
import { useMediaQuery } from '@mantine/hooks';
import { newGame } from '@holyoke/core';
import { useGame } from '../state/game';
import { library, type LibraryMeta } from '../files/library';
import { useFile } from '../state/file';
import { useUi, type SaveChoice } from '../state/ui';
import styles from './FileDialogs.module.scss';

/** Save the open file's changes before leaving it? (see leaveFile in files/actions.ts) */
function SavePrompt() {
  const prompt = useUi((s) => s.savePrompt);
  // keep the name while the modal closes
  const [name, setName] = useState('');
  if (prompt && prompt.name !== name) setName(prompt.name);
  const choose = (c: SaveChoice) => prompt?.resolve(c);
  const isNew = useFile((s) => s.isNew);
  return (
    <Modal
      opened={!!prompt}
      onClose={() => choose('cancel')}
      zIndex={400} // over the dialog it may come from (Paste, Import…)
      title={`Save changes to ${name.replace(/\.pgn$/i, '')}?`}
      size="sm"
    >
      <Text size="sm" c="dimmed">
        {isNew
          ? 'This file hasn’t been saved yet. If you don’t save it, it’s gone.'
          : 'If you don’t save, your changes since the last save are lost.'}
      </Text>
      <Group justify="space-between" mt="lg">
        <Button variant="subtle" color="red" onClick={() => choose('discard')}>
          Don’t save
        </Button>
        <Group gap="xs">
          <Button variant="default" onClick={() => choose('cancel')}>
            Cancel
          </Button>
          <Button color="dark" onClick={() => choose('save')} data-autofocus>
            {isNew ? 'Save…' : 'Save'}
          </Button>
        </Group>
      </Group>
    </Modal>
  );
}

export function FileDialogs() {
  const dialog = useUi((s) => s.dialog);
  const close = () => useUi.getState().setDialog(null);
  const phone = useMediaQuery('(max-width: 48em)');
  const currentFen = useGame((s) => s.doc.nodes[s.currentId]!.fen);
  return (
    <>
      <SavePrompt />
      <Modal opened={dialog === 'paste'} onClose={close} title="Paste PGN or FEN" size="lg">
        <PasteForm onDone={close} />
      </Modal>
      <Modal opened={dialog === 'library'} onClose={close} title="Recent files" size="lg">
        <RecentFiles onDone={close} />
      </Modal>
      <Modal opened={dialog === 'merge'} onClose={close} title="Merge games into one tree">
        <MergeForm onDone={close} />
      </Modal>
      <Modal
        opened={dialog === 'online'}
        onClose={close}
        title="Your games on Lichess and Chess.com"
        size="lg"
      >
        <RecentGames onDone={close} />
      </Modal>
      <Modal opened={dialog === 'live'} onClose={close} title="Follow a live game" size="lg">
        <FollowLive onDone={close} />
      </Modal>
      <Modal
        opened={dialog === 'setup'}
        onClose={close}
        title="Set up a position"
        size="auto"
        fullScreen={phone}
      >
        <SetupEditor
          initialFen={currentFen}
          onCancel={close}
          onDone={(fen) => {
            useFile.getState().addGame(newGame({ fen }));
            close();
          }}
        />
      </Modal>
    </>
  );
}

function PasteForm({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (await openPasted(text)) onDone();
    else setError('That doesn’t look like PGN or a FEN.');
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Textarea
        data-autofocus
        aria-label="PGN or FEN"
        placeholder={'[Event "…"]\n\n1. e4 e5 2. Nf3 …'}
        autosize
        minRows={8}
        maxRows={16}
        value={text}
        error={error}
        onChange={(e) => {
          setText(e.currentTarget.value);
          setError(null);
        }}
        classNames={{ input: styles.mono }}
      />
      <Group justify="flex-end" mt="md">
        <Button variant="default" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={!text.trim()}>
          Open
        </Button>
      </Group>
    </form>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function RecentFiles({ onDone }: { onDone: () => void }) {
  const [files, setFiles] = useState<LibraryMeta[] | null>(null);
  const currentId = useFile((s) => s.id);
  useEffect(() => {
    void library.list().then(setFiles);
  }, []);
  if (!files) return null;
  if (files.length === 0) return <Text c="dimmed">No recent files.</Text>;

  const remove = async (m: LibraryMeta) => {
    if (
      m.modified &&
      !confirm(`“${m.name}” has changes that were never saved to disk. Remove it anyway?`)
    ) {
      return;
    }
    await library.remove(m.id);
    setFiles(files.filter((f) => f.id !== m.id));
  };

  return (
    <>
      <ul className={styles.list} aria-label="Recent files">
        {files.map((m) => (
          <li key={m.id} className={styles.item} data-current={m.id === currentId || undefined}>
            <UnstyledButton
              className={styles.open}
              onClick={() => {
                onDone();
                void openRecent(m.id);
              }}
            >
              <span className={styles.name}>
                {m.name}
                {m.modified && <span className={styles.dot} aria-label="Unsaved changes" />}
              </span>
              <span className={styles.meta}>
                {m.gameCount} {m.gameCount === 1 ? 'game' : 'games'} ·{' '}
                {dateFormat.format(m.updatedAt)}
                {m.modified && ' · not saved to disk'}
              </span>
            </UnstyledButton>
            <Tooltip label="Remove from recent files" openDelay={400}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={`Remove ${m.name}`}
                disabled={m.id === currentId}
                onClick={() => void remove(m)}
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Tooltip>
          </li>
        ))}
      </ul>
      <Text size="xs" c="dimmed" mt="sm">
        {backend.inPlace
          ? 'Files you’ve opened or saved. Removing one here leaves the file itself alone.'
          : 'Files are kept in this browser, with any unsaved changes, until you remove them.'}
      </Text>
    </>
  );
}
