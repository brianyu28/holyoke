import {
  Button,
  ColorSwatch,
  Drawer,
  Group,
  Select,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Tooltip,
  UnstyledButton,
  useMantineColorScheme,
  type MantineColorScheme,
} from '@mantine/core';
import { BOARD_THEMES, PIECE_SETS, pieceUrl } from '@holyoke/board';
import { useSettings, type Density } from '../state/settings';
import styles from './SettingsDrawer.module.scss';

export function SettingsDrawer({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const s = useSettings();
  // (Mantine keeps the color scheme itself, in localStorage)
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  return (
    <Drawer opened={opened} onClose={onClose} title="Settings" position="right" size="sm">
      <Stack gap="lg">
        <div>
          <Text fw={500} size="sm">
            Theme
          </Text>
          <SegmentedControl
            mt={6}
            fullWidth
            value={colorScheme}
            onChange={(v) => setColorScheme(v as MantineColorScheme)}
            data={[
              { value: 'auto', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </div>

        <div>
          <Text fw={500} size="sm" mb={6}>
            Board
          </Text>
          <Group gap="xs">
            {BOARD_THEMES.map((t) => (
              <Tooltip key={t.name} label={t.name} openDelay={300}>
                <UnstyledButton
                  aria-label={`${t.name} board`}
                  aria-pressed={s.boardTheme === t.name}
                  className={styles.theme}
                  data-active={s.boardTheme === t.name || undefined}
                  onClick={() => s.set({ boardTheme: t.name })}
                >
                  <ColorSwatch color={t.light} radius={0} size={16} />
                  <ColorSwatch color={t.dark} radius={0} size={16} />
                </UnstyledButton>
              </Tooltip>
            ))}
          </Group>
        </div>

        <Select
          label="Pieces"
          value={s.pieceSet}
          onChange={(v) => v && s.set({ pieceSet: v })}
          data={PIECE_SETS.map((p) => ({ value: p.name, label: p.label }))}
          allowDeselect={false}
          renderOption={({ option }) => (
            <Group gap="xs" wrap="nowrap">
              <img
                src={pieceUrl(option.value, { color: 'white', role: 'knight' })}
                alt=""
                width={24}
                height={24}
              />
              {option.label}
            </Group>
          )}
        />

        <Switch
          label="Coordinates"
          checked={s.coordinates}
          onChange={(e) => s.set({ coordinates: e.currentTarget.checked })}
        />
        <Switch
          label="Arrows for the next moves"
          description="Show the main move and variations from the current position"
          checked={s.variationArrows}
          onChange={(e) => s.set({ variationArrows: e.currentTarget.checked })}
        />
        <Switch
          label="Animate moves"
          checked={s.animation}
          onChange={(e) => s.set({ animation: e.currentTarget.checked })}
        />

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

        <Button
          variant="subtle"
          color="gray"
          onClick={() => {
            s.reset();
            setColorScheme('auto');
          }}
        >
          Reset to defaults
        </Button>
      </Stack>
    </Drawer>
  );
}
