import {
  ActionIcon,
  Button,
  Group,
  MultiSelect,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
} from '@mantine/core';
import { IconPlus, IconX } from '@tabler/icons-react';
import {
  LAYOUT_PRESETS,
  VIEW_IDS,
  VIEW_LABELS,
  cleanLayout,
  type LayoutPreset,
  type ViewId,
} from '../state/layout';
import { useSettings, type Density } from '../state/settings';
import { useUi } from '../state/ui';

const VIEW_OPTIONS = VIEW_IDS.map((v) => ({ value: v, label: VIEW_LABELS[v] }));

/** Settings for the side panel: layout preset, custom tabs, density. */
export function PanelSettings() {
  const s = useSettings();
  const tabs = cleanLayout(s.panelLayout);
  const setTabs = (next: ViewId[][]) => s.set({ panelLayout: next, panelPreset: 'custom' });

  return (
    <Stack gap="sm">
      <Select
        label="Side panel"
        description={
          s.panelPreset === 'custom'
            ? 'Your own arrangement'
            : LAYOUT_PRESETS[s.panelPreset].description
        }
        value={s.panelPreset}
        allowDeselect={false}
        data={[
          ...Object.entries(LAYOUT_PRESETS).map(([value, p]) => ({ value, label: p.label })),
          { value: 'custom', label: 'Custom', disabled: true },
        ]}
        onChange={(v) => {
          if (!v || v === 'custom') return;
          const preset = v as LayoutPreset;
          s.set({ panelPreset: preset, panelLayout: LAYOUT_PRESETS[preset].tabs });
          useUi.getState().setPanelTab(0);
        }}
      />
      <div>
        <Text size="xs" c="dimmed" mb={4}>
          Tabs, each a stack of views from top to bottom (in the order you pick them):
        </Text>
        <Stack gap={6}>
          {tabs.map((views, i) => (
            <Group key={i} gap={4} wrap="nowrap" align="flex-start">
              <MultiSelect
                style={{ flex: 1 }}
                size="xs"
                aria-label={`Tab ${i + 1} views`}
                data={VIEW_OPTIONS}
                value={views}
                onChange={(v) => setTabs(tabs.with(i, v as ViewId[]))}
              />
              <ActionIcon
                variant="subtle"
                color="gray"
                mt={4}
                aria-label={`Remove tab ${i + 1}`}
                disabled={tabs.length === 1}
                onClick={() => setTabs(tabs.toSpliced(i, 1))}
              >
                <IconX size={14} />
              </ActionIcon>
            </Group>
          ))}
        </Stack>
        <Button
          variant="subtle"
          color="gray"
          size="xs"
          mt={4}
          leftSection={<IconPlus size={14} />}
          onClick={() => setTabs([...tabs, ['moves']])}
        >
          Add tab
        </Button>
      </div>
      <Switch
        label="Compact tree"
        description="Packs variations tighter, but their connecting lines may cross other lines"
        checked={s.treeLayout === 'compact'}
        onChange={(e) => s.set({ treeLayout: e.currentTarget.checked ? 'compact' : 'clear' })}
      />
      <div>
        <Text fw={500} size="sm">
          Density
        </Text>
        <SegmentedControl
          mt={6}
          fullWidth
          value={s.density}
          onChange={(v) => s.set({ density: v as Density })}
          data={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' },
          ]}
        />
      </div>
    </Stack>
  );
}
