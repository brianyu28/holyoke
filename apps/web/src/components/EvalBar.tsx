import { formatScore, winningChances } from '@holyoke/engine';
import { useEngine } from '../state/engine';
import { useGame } from '../state/game';
import styles from './EvalBar.module.scss';

/** White's share of the bar shows who's better (beside the board; under it on phones). */
export function EvalBar() {
  const enabled = useEngine((s) => s.enabled);
  const analysis = useEngine((s) => s.analysis);
  const fen = useGame((s) => s.doc.nodes[s.currentId]!.fen);
  const flipped = useGame((s) => s.orientation === 'black');
  if (!enabled) return null;
  const score = analysis?.fen === fen ? analysis.lines[0]?.score : undefined;
  const white = score ? (1 + winningChances(score)) / 2 : 0.5;
  return (
    <div
      className={styles.bar}
      data-flipped={flipped || undefined}
      role="meter"
      aria-label={score ? `Evaluation ${formatScore(score)}` : 'Evaluation'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white * 100)}
      style={{ '--white': white } as React.CSSProperties}
    >
      <div className={styles.white} />
      <div className={styles.middle} />
    </div>
  );
}
