import { useMemo } from 'react';
import { Group, Text, Title } from '@mantine/core';
import { getHeader, mainline, moveNumber, isWhiteMove, nagGlyph, parseGame } from '@holyoke/core';
import { SAMPLE_PGN } from './sample';
import styles from './App.module.scss';

export function App() {
  const { doc } = useMemo(() => parseGame(SAMPLE_PGN), []);
  const moves = mainline(doc).map((id) => doc.nodes[id]!);

  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <Title order={1} className={styles.wordmark}>
          Holyoke
        </Title>
      </header>
      <main className={styles.main}>
        <section className={styles.boardArea} aria-label="Board">
          <div className={styles.boardPlaceholder} />
        </section>
        <section className={styles.panel} aria-label="Moves">
          <Text size="sm" c="dimmed">
            {getHeader(doc, 'Event')}
          </Text>
          <Group gap={6} className={styles.moves}>
            {moves.map((n) => (
              <span key={n.id}>
                {isWhiteMove(n) && <span className={styles.moveNumber}>{moveNumber(n)}</span>}
                {n.san}
                {n.nags.map(nagGlyph).join('')}
              </span>
            ))}
          </Group>
        </section>
      </main>
    </div>
  );
}
