import { useState } from 'react';
import { Spotlight, type SpotlightActionGroupData } from '@mantine/spotlight';
import { IconSearch } from '@tabler/icons-react';
import { allCommands } from '../commands';
import styles from './CommandPalette.module.scss';

/** ⌘/Ctrl+K: every action, searchable. */
export function CommandPalette() {
  const [groups, setGroups] = useState<SpotlightActionGroupData[]>([]);
  const refresh = () => {
    const byGroup = new Map<string, SpotlightActionGroupData>();
    for (const c of allCommands()) {
      if (c.disabled) continue;
      let group = byGroup.get(c.group);
      if (!group) byGroup.set(c.group, (group = { group: c.group, actions: [] }));
      group.actions.push({
        id: c.id,
        label: c.label,
        keywords: c.keywords,
        rightSection: c.keys ? <kbd className={styles.kbd}>{c.keys}</kbd> : undefined,
        onClick: c.run,
      });
    }
    setGroups([...byGroup.values()]);
  };
  return (
    <Spotlight
      actions={groups}
      shortcut={['mod + K']}
      onSpotlightOpen={refresh}
      nothingFound="No matching command"
      highlightQuery
      limit={200}
      scrollable
      maxHeight={420}
      searchProps={{
        leftSection: <IconSearch size={18} />,
        placeholder: 'Type a command…',
        'aria-label': 'Command',
      }}
    />
  );
}
