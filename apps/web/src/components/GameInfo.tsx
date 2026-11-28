import { useState } from 'react';
import { ActionIcon, Button, Group, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconPlus, IconX } from '@tabler/icons-react';
import { actions } from '../state/actions';
import { useGame } from '../state/game';
import styles from './GameInfo.module.scss';

/** The Seven Tag Roster, always shown first. */
const ROSTER = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result'] as const;
const RESULTS = ['*', '1-0', '0-1', '1/2-1/2'];

/** Edit the game's headers (PGN tags). Each field saves when it loses focus. */
export function GameInfo() {
  const headers = useGame((s) => s.doc.headers);
  const value = (name: string) => headers.find(([k]) => k === name)?.[1] ?? '';
  const others = headers.filter(([k]) => !(ROSTER as readonly string[]).includes(k));
  const [newTag, setNewTag] = useState('');

  const addTag = () => {
    const name = newTag.trim();
    if (!/^[A-Za-z0-9_]+$/.test(name) || headers.some(([k]) => k === name)) return;
    actions.setHeader(name, '');
    setNewTag('');
  };

  return (
    <Stack gap="xs" className={styles.root}>
      <Group grow gap="xs">
        <Field name="White" value={value('White')} />
        <Field name="Black" value={value('Black')} />
      </Group>
      <Field name="Event" value={value('Event')} />
      <Group grow gap="xs">
        <Field name="Site" value={value('Site')} />
        <Field name="Date" value={value('Date')} placeholder="YYYY.MM.DD" />
        <Field name="Round" value={value('Round')} />
      </Group>
      <Select
        label="Result"
        size="xs"
        data={RESULTS}
        value={value('Result') || '*'}
        allowDeselect={false}
        onChange={(v) => v && actions.setHeader('Result', v)}
        w={140}
      />

      {others.length > 0 && (
        <Text size="xs" fw={500} mt="sm" c="dimmed">
          Other tags
        </Text>
      )}
      {others.map(([name, v]) => (
        <Group key={name} gap="xs" wrap="nowrap" align="flex-end">
          <Field name={name} value={v} style={{ flex: 1 }} />
          <Tooltip label={`Remove ${name}`} openDelay={400}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={`Remove ${name}`}
              onClick={() => actions.setHeader(name, null)}
              mb={2}
            >
              <IconX size={14} />
            </ActionIcon>
          </Tooltip>
        </Group>
      ))}
      <Group gap="xs" wrap="nowrap" align="flex-end" mt="xs">
        <TextInput
          size="xs"
          label="Add tag"
          placeholder="e.g. Annotator"
          value={newTag}
          onChange={(e) => setNewTag(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && addTag()}
          style={{ flex: 1 }}
        />
        <Button size="xs" variant="default" leftSection={<IconPlus size={14} />} onClick={addTag}>
          Add
        </Button>
      </Group>
    </Stack>
  );
}

function Field({
  name,
  value,
  placeholder,
  style,
}: {
  name: string;
  value: string;
  placeholder?: string;
  style?: React.CSSProperties;
}) {
  const [text, setText] = useState(value);
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    setText(value);
  }
  const save = () => text !== value && actions.setHeader(name, text);
  return (
    <TextInput
      size="xs"
      label={name}
      placeholder={placeholder}
      value={text}
      onChange={(e) => setText(e.currentTarget.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      style={style}
    />
  );
}
