import { describe, expect, it } from 'vitest';
import { mainline, parseGame } from '@holyoke/core';
import { clocksAt } from '../src/state/clocks';

const game = parseGame(
  '[TimeControl "180+2"]\n\n1. e4 { [%clk 0:03:01] } e5 { [%clk 0:02:59.5] } 2. Nf3 { [%clk 0:02:50] } *',
).doc;

describe('clocks', () => {
  it("gives each side's latest clock, or the base time before they've moved", () => {
    const [e4, e5, nf3] = mainline(game);
    expect(clocksAt(game, game.rootId)).toEqual({ white: 180, black: 180 });
    expect(clocksAt(game, e4!)).toEqual({ white: 181, black: 180 });
    expect(clocksAt(game, e5!)).toEqual({ white: 181, black: 179.5 });
    expect(clocksAt(game, nf3!)).toEqual({ white: 170, black: 179.5 });
    expect(clocksAt(parseGame('1. e4 e5 *').doc, game.rootId)).toEqual({});
    const daily = parseGame('[TimeControl "1/259200"]\n\n1. e4 { [%clk 0:01:02] } *').doc;
    expect(clocksAt(daily, mainline(daily)[0]!)).toEqual({});
  });
});
