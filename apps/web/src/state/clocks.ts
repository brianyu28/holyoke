import { getHeader, type GameDoc, type NodeId } from '@holyoke/core';

export interface Clocks {
  white?: number;
  black?: number;
}

/**
 * Does the game have clocks to show: a `[%clk]` on some move, and not a daily (correspondence)
 * game? A daily game's `TimeControl` is "1/86400" (a day per move), and the `[%clk]`s Chess.com
 * writes for one aren't the time left: they're mostly seconds or minutes, whatever the days per
 * move, so they'd only mislead.
 */
export const hasClocks = (doc: GameDoc) =>
  !getHeader(doc, 'TimeControl')?.includes('/') &&
  Object.values(doc.nodes).some((n) => n.clock !== undefined);

/** The base time from a `TimeControl` like "180+2" (not daily games, "1/86400"). */
function baseTime(doc: GameDoc): number | undefined {
  const m = /^(\d+)(?:\+\d+)?$/.exec(getHeader(doc, 'TimeControl') ?? '');
  return m ? Number(m[1]) : undefined;
}

/**
 * Each side's clock at a position: from the latest `[%clk]` of their moves up to here, or the
 * base time before they've moved (if the game has clocks at all).
 */
export function clocksAt(doc: GameDoc, id: NodeId): Clocks {
  if (!hasClocks(doc)) return {};
  const out: Clocks = {};
  for (let n = doc.nodes[id]; n?.parentId; n = doc.nodes[n.parentId]) {
    const side = n.ply % 2 === 1 ? 'white' : 'black'; // (who made the move leading here)
    if (out[side] === undefined && n.clock !== undefined) out[side] = n.clock;
    if (out.white !== undefined && out.black !== undefined) break;
  }
  const base = baseTime(doc);
  return { white: out.white ?? base, black: out.black ?? base };
}

/** "1:02:03", "4:05", or "0:07.3" under 10 seconds (when the clock has tenths). */
export function formatClock(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const ss =
    s < 10 && !Number.isInteger(s)
      ? sec.toFixed(1).padStart(4, '0')
      : String(Math.floor(sec)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
