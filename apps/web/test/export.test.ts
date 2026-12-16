import { describe, expect, it } from 'vitest';
import { mainline, parseGame } from '@holyoke/core';
import { lichessAnalysisUrl } from '../src/export';

describe('lichess analysis link', () => {
  it('sends the line, opening at the current move, the board turned the same way', () => {
    const doc = parseGame('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0').doc;
    const ids = mainline(doc);
    const url = lichessAnalysisUrl(doc, ids[2]!, ids.slice(3), 'black');
    expect(decodeURIComponent(url)).toBe(
      'https://lichess.org/analysis/pgn/1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6 4.Qxf7#?color=black#3',
    );
    expect(url).toContain('Qxf7%23'); // (# in a move isn't the fragment)
  });

  it('opens a set-up position as a FEN', () => {
    const doc = parseGame('[SetUp "1"]\n[FEN "6k1/8/8/8/8/8/8/R5K1 w - - 0 1"]\n\n*').doc;
    expect(lichessAnalysisUrl(doc, doc.rootId, [], 'white')).toBe(
      'https://lichess.org/analysis/standard/6k1/8/8/8/8/8/8/R5K1_w_-_-_0_1?color=white',
    );
  });
});
