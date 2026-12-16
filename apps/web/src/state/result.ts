import { getHeader, isMainline, positionFromFen, type GameDoc, type NodeId } from '@holyoke/core';

const WINNER: Record<string, string> = {
  '1-0': 'White won',
  '0-1': 'Black won',
  '1/2-1/2': 'Draw',
};
const SCORE: Record<string, string> = { '1-0': '1–0', '0-1': '0–1', '1/2-1/2': '½–½' };

/**
 * What a line that ends at `id` ended in: checkmate or a draw on the board, else (at the end
 * of the main line) the game's result and how it ended ("1–0 · Alice won by resignation"),
 * else nothing.
 */
export function endOfLine(doc: GameDoc, id: NodeId): string | undefined {
  const pos = positionFromFen(doc.nodes[id]!.fen);
  if (pos.isCheckmate()) return `Checkmate · ${pos.turn === 'white' ? 'Black' : 'White'} won`;
  if (pos.isStalemate()) return 'Stalemate · Draw';
  if (pos.isInsufficientMaterial()) return 'Insufficient material · Draw';
  if (!isMainline(doc, id)) return undefined;
  const result = getHeader(doc, 'Result') ?? '*';
  if (!WINNER[result]) return undefined;
  // lichess: "Normal", "Time forfeit"…; chess.com: "Alice won by resignation"
  const how = getHeader(doc, 'Termination')?.trim();
  const detail =
    !how || /^(normal|unterminated|\?)$/i.test(how)
      ? WINNER[result]
      : /^time forfeit$/i.test(how)
        ? `${WINNER[result]} on time`
        : how;
  return `${SCORE[result]} · ${detail}`;
}
