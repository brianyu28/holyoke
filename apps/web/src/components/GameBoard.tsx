import { useMemo } from 'react';
import { makeSquare } from 'chessops/util';
import { Board, boardTheme, type MoveIntent } from '@holyoke/board';
import { boardView, engineArrows } from '../state/boardView';
import { useEngine } from '../state/engine';
import { gameStore, useGame } from '../state/game';
import { useSettings } from '../state/settings';
import { actions } from '../state/actions';
import { useUi } from '../state/ui';

const PROMOTION_LETTER = { queen: 'q', rook: 'r', bishop: 'b', knight: 'n', king: 'k', pawn: '' };

/** The board, wired to the current game and settings. */
export function GameBoard({ className }: { className?: string }) {
  const doc = useGame((s) => s.doc);
  const currentId = useGame((s) => s.currentId);
  const nextChild = useGame((s) => s.lastChild[s.currentId]);
  const orientation = useGame((s) => s.orientation);
  const settings = useSettings();
  const brush = useUi((s) => s.brush);
  const analysis = useEngine((s) => (s.enabled ? s.analysis : null));

  const view = useMemo(
    () =>
      boardView(doc, currentId, {
        variationArrows: settings.variationArrows,
        nextChild:
          nextChild && doc.nodes[currentId]!.children.includes(nextChild) ? nextChild : undefined,
      }),
    [doc, currentId, nextChild, settings.variationArrows],
  );

  const autoShapes = useMemo(() => {
    const engine = settings.engineArrows ? engineArrows(analysis, view.fen) : [];
    return engine.length ? [...view.autoShapes, ...engine] : view.autoShapes;
  }, [view, analysis, settings.engineArrows]);

  const onMove = ({ from, to, promotion }: MoveIntent) => {
    const uci = makeSquare(from) + makeSquare(to) + (promotion ? PROMOTION_LETTER[promotion] : '');
    // a move that differs from the game asks how to add it
    gameStore.getState().playMove(uci, 'ask');
  };

  return (
    <Board
      className={className}
      fen={view.fen}
      orientation={orientation}
      turnColor={view.turnColor}
      dests={view.dests}
      lastMove={view.lastMove}
      check={view.check}
      shapes={view.shapes}
      autoShapes={autoShapes}
      theme={boardTheme(settings.boardTheme)}
      pieceSet={settings.pieceSet}
      coordinates={settings.coordinates}
      animationMs={settings.animation ? 150 : 0}
      onMove={onMove}
      drawBrush={brush}
      onDrawShape={(shape) => actions.drawShape(gameStore.getState().currentId, shape)}
      onSwipe={(dir) =>
        dir === 'left' ? gameStore.getState().forward() : gameStore.getState().back()
      }
    />
  );
}
