import { Alert, Tabs } from '@mantine/core';
import { AnnotationBar } from './AnnotationBar';
import { GameInfo } from './GameInfo';
import { GamesList } from './GamesList';
import { MoveList } from './MoveList';
import { useFile } from '../state/file';
import { useUi } from '../state/ui';
import styles from './Panel.module.scss';

// Clicking a tab shouldn't focus it: a focused tab takes the arrow keys and Home/End, which
// should keep moving through the game. (Tabs are still reachable with the Tab key.)
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** The side panel (below the board on phones): moves and annotations, game info, games. */
export function Panel() {
  const tab = useUi((s) => s.panelTab);
  const setTab = useUi((s) => s.setPanelTab);
  const gameCount = useFile((s) => s.games.length);
  const errors = useFile((s) => s.games[s.activeIndex]?.errors);
  return (
    <Tabs
      value={tab}
      onChange={(v) => v && setTab(v as typeof tab)}
      className={styles.tabs}
      keepMounted={false}
    >
      <Tabs.List>
        <Tabs.Tab value="moves" onMouseDown={keepFocus}>
          Moves
        </Tabs.Tab>
        <Tabs.Tab value="game" onMouseDown={keepFocus}>
          Game
        </Tabs.Tab>
        <Tabs.Tab
          value="games"
          onMouseDown={keepFocus}
          rightSection={gameCount > 1 ? <span className={styles.count}>{gameCount}</span> : null}
        >
          Games
        </Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="moves" className={styles.movesPanel}>
        {errors && errors.length > 0 && (
          <Alert color="yellow" className={styles.alert} title="Part of this game couldn’t be read">
            {errors.slice(0, 3).join(' ')}
          </Alert>
        )}
        <div className={styles.scroll}>
          <MoveList />
        </div>
        <AnnotationBar />
      </Tabs.Panel>
      <Tabs.Panel value="game" className={styles.scroll}>
        <GameInfo />
      </Tabs.Panel>
      <Tabs.Panel value="games" className={styles.movesPanel}>
        <GamesList />
      </Tabs.Panel>
    </Tabs>
  );
}
