import { Tabs } from '@mantine/core';
import { AnnotationBar } from './AnnotationBar';
import { GameInfo } from './GameInfo';
import { MoveList } from './MoveList';
import { useUi } from '../state/ui';
import styles from './Panel.module.scss';

/** The side panel (below the board on phones): moves and annotations, game info. */
export function Panel() {
  const tab = useUi((s) => s.panelTab);
  const setTab = useUi((s) => s.setPanelTab);
  return (
    <Tabs
      value={tab}
      onChange={(v) => v && setTab(v as typeof tab)}
      className={styles.tabs}
      keepMounted={false}
    >
      <Tabs.List>
        <Tabs.Tab value="moves">Moves</Tabs.Tab>
        <Tabs.Tab value="game">Game</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="moves" className={styles.movesPanel}>
        <div className={styles.scroll}>
          <MoveList />
        </div>
        <AnnotationBar />
      </Tabs.Panel>
      <Tabs.Panel value="game" className={styles.scroll}>
        <GameInfo />
      </Tabs.Panel>
    </Tabs>
  );
}
