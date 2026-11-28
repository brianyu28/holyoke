import { Button, SegmentedControl, Select, Stack, Switch, Text } from '@mantine/core';
import { IconLayoutGrid } from '@tabler/icons-react';
import { LAYOUT_PRESETS, presetLayout, type LayoutPreset } from '../state/layout';
import { useSettings, type Density } from '../state/settings';
import { useUi } from '../state/ui';

/** Settings for the side panel: layout preset (customized on the panel itself), density. */
export function PanelSettings() {
  const s = useSettings();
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
          s.set({ panelPreset: preset, panelLayout: presetLayout(preset) });
          useUi.getState().setPanelTab(0);
        }}
      />
      <Button
        variant="default"
        leftSection={<IconLayoutGrid size={16} />}
        onClick={() => {
          useUi.getState().setSettingsOpen(false);
          useUi.getState().setCustomizing(true);
        }}
      >
        Customize the panel…
      </Button>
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
