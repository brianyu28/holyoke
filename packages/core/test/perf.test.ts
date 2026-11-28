import { describe, expect, it } from 'vitest';
import { loadPgnFile, openGame, serializePgnFile } from '../src';
import { fixture } from './helpers';

describe('large files', () => {
  // ~20k games / ~15MB, like a big lichess export
  const big = (fixture('lichess-export.pgn').trim() + '\n\n').repeat(10_000);

  it('indexes 20k games quickly and writes them back unchanged', () => {
    const t0 = performance.now();
    const file = loadPgnFile(big);
    const indexMs = performance.now() - t0;
    expect(file.games).toHaveLength(20_000);
    expect(file.games[19_999]!.headers.White).toBe('carol');
    expect(indexMs).toBeLessThan(2000); // ~100–200ms locally; generous for CI

    file.games[123] = openGame(file.games[123]!);
    expect(file.games[123]!.doc).not.toBeNull();
    expect(serializePgnFile(file)).toBe(big.trim() + '\n');
  });
});
