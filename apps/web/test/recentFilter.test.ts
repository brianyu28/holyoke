import { describe, expect, it } from 'vitest';
import type { GameEntry } from '@holyoke/core';
import { NO_FILTER, gameEnd, matches, outcomeFor } from '../src/files/recentFilter';

const game = (headers: Record<string, string>) => ({ headers }) as unknown as GameEntry;
const NOW = Date.parse('2026-12-15T12:00:00Z');

describe('recent games', () => {
  it('dates a game by when it ended, where the site says', () => {
    // a daily game: started a month ago, ended yesterday
    const daily = {
      UTCDate: '2026.11.14',
      UTCTime: '09:00:00',
      EndDate: '2026.12.14',
      EndTime: '20:00:00',
    };
    expect(gameEnd(daily)?.toISOString()).toBe('2026-12-14T20:00:00.000Z');
    expect(gameEnd({ UTCDate: '2026.12.01', UTCTime: '10:00:00' })?.toISOString()).toBe(
      '2026-12-01T10:00:00.000Z',
    );
    expect(gameEnd({ Date: '????.??.??' })).toBeUndefined();
  });

  it('filters by speed, color, result, opponent and date', () => {
    const won = game({
      White: 'Me',
      Black: 'Magnus',
      Result: '1-0',
      TimeControl: '180+2',
      UTCDate: '2026.12.15',
      UTCTime: '10:00:00',
      Opening: 'Sicilian Defense',
    });
    const lost = game({
      White: 'Kasparov',
      Black: 'me',
      Result: '1-0',
      TimeControl: '1/86400',
      EndDate: '2026.11.01',
      EndTime: '10:00:00',
    });
    expect(outcomeFor(won.headers, 'me')).toBe('win');
    expect(outcomeFor(lost.headers, 'me')).toBe('loss');
    const pass = (g: GameEntry, f: Partial<typeof NO_FILTER>) =>
      matches(g, { ...NO_FILTER, ...f }, 'me', NOW);
    expect(pass(won, {})).toBe(true);
    expect(pass(won, { speed: 'blitz' })).toBe(true);
    expect(pass(lost, { speed: 'blitz' })).toBe(false);
    expect(pass(lost, { color: 'black' })).toBe(true);
    expect(pass(won, { color: 'black' })).toBe(false);
    expect(pass(lost, { outcome: 'win' })).toBe(false);
    expect(pass(won, { text: 'magn' })).toBe(true);
    expect(pass(won, { text: 'sicilian' })).toBe(true);
    expect(pass(won, { text: 'me' })).toBe(false); // (not your own name)
    expect(pass(won, { days: 7 })).toBe(true);
    expect(pass(lost, { days: 7 })).toBe(false);
  });
});
