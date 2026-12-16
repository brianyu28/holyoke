import { describe, expect, it } from 'vitest';
import { mainline, parseGame } from '@holyoke/core';
import { endOfLine } from '../src/state/result';

const end = (pgn: string) => {
  const doc = parseGame(pgn).doc;
  return endOfLine(doc, mainline(doc).at(-1) ?? doc.rootId);
};

describe('end of line', () => {
  it('reads the board, then the result and how the game ended', () => {
    expect(end('1. f3 e5 2. g4 Qh4# 0-1')).toBe('Checkmate · Black won');
    expect(end('[Result "1-0"]\n[Termination "Alice won by resignation"]\n\n1. e4 1-0')).toBe(
      '1–0 · Alice won by resignation',
    );
    expect(end('[Result "0-1"]\n[Termination "Time forfeit"]\n\n1. e4 0-1')).toBe(
      '0–1 · Black won on time',
    );
    expect(end('[Result "1/2-1/2"]\n[Termination "Normal"]\n\n1. e4 1/2-1/2')).toBe('½–½ · Draw');
    expect(end('1. e4 *')).toBeUndefined();
  });

  it('says nothing of the result at the end of a variation', () => {
    const doc = parseGame('[Result "1-0"]\n\n1. e4 (1. d4) 1-0').doc;
    const d4 = doc.nodes[doc.rootId]!.children[1]!;
    expect(endOfLine(doc, d4)).toBeUndefined();
  });
});
