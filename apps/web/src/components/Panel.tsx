import type { ReactNode } from 'react';
import { Alert, Tabs } from '@mantine/core';
import { AnnotationBar } from './AnnotationBar';
import { EngineView } from './EngineView';
import { GameInfo } from './GameInfo';
import { GamesList } from './GamesList';
import { LineView } from './LineView';
import { MoveList } from './MoveList';
import { NextMoves } from './NextMoves';
import { TreeView } from './TreeView';
import { useFile } from '../state/file';
import { VIEW_LABELS, cleanLayout, tabLabel, type ViewId } from '../state/layout';
import { useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import styles from './Panel.module.scss';

/**
 * How each view sits in a stack: `fill` views share the space left over, `fit` views take
 * their content's height (up to a limit), `self` views fill and do their own scrolling.
 */
const VIEWS: Record<ViewId, { size: 'fill' | 'fit' | 'self'; render: () => ReactNode }> = {
  engine: { size: 'fit', render: () => <EngineView /> },
  moves: { size: 'fill', render: () => <MoveList /> },
  line: { size: 'fit', render: () => <LineView /> },
  next: { size: 'fit', render: () => <NextMoves /> },
  tree: { size: 'self', render: () => <TreeView /> },
  annotate: { size: 'fit', render: () => <AnnotationBar /> },
  game: { size: 'fill', render: () => <GameInfo /> },
  games: { size: 'self', render: () => <GamesList /> },
};

// Clicking a tab shouldn't focus it: a focused tab takes the arrow keys and Home/End, which
// should keep moving through the game. (Tabs are still reachable with the Tab key.)
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** The side panel (below the board on phones): tabs of stacked views, as set in Settings. */
export function Panel() {
  const tabs = cleanLayout(useSettings((s) => s.panelLayout));
  const tab = Math.min(
    useUi((s) => s.panelTab),
    tabs.length - 1,
  );
  const setTab = useUi((s) => s.setPanelTab);
  const gameCount = useFile((s) => s.games.length);
  const errors = useFile((s) => s.games[s.activeIndex]?.errors);

  return (
    <Tabs
      value={String(tab)}
      onChange={(v) => v && setTab(Number(v))}
      className={styles.tabs}
      keepMounted={false}
    >
      <Tabs.List>
        {tabs.map((views, i) => (
          <Tabs.Tab
            key={i}
            value={String(i)}
            onMouseDown={keepFocus}
            rightSection={
              views[0] === 'games' && gameCount > 1 ? (
                <span className={styles.count}>{gameCount}</span>
              ) : null
            }
          >
            {tabLabel(views)}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {tabs.map((views, i) => (
        <Tabs.Panel key={i} value={String(i)} className={styles.stack}>
          {errors && errors.length > 0 && views.some((v) => v === 'moves' || v === 'tree') && (
            <Alert
              color="yellow"
              className={styles.alert}
              title="Part of this game couldn’t be read"
            >
              {errors.slice(0, 3).join(' ')}
            </Alert>
          )}
          {views.map((v) => (
            <section
              key={v}
              className={styles[VIEWS[v].size]}
              data-view={v}
              aria-label={VIEW_LABELS[v]}
            >
              {VIEWS[v].render()}
            </section>
          ))}
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}
