// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  chooseBot,
  copy,
  counts,
  evaluate,
  game,
  initEngine,
  memoryAdvice,
  next,
  rank,
  score,
  seatGuidelines,
  start,
  suit,
} from "../dist/core.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function syncDiscards() {
  game.discards = Array.from({ length: 25 }, (_, c) =>
    counts[rank(c)] -
    Number(rank(c) <= game.s.t[suit(c)]) -
    game.s.h.flat().filter((x) => x === c).length -
    game.s.d.filter((x) => x === c).length
  );
}

test("final-turn single-copy exclusion ignores a 0%-odds signal and avoids blowing the last fuse", () => {
  game.players = 2;
  game.humanCount = 1;
  game.local = false;
  game.strategyMode = "human";
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
  start();

  // Score 24/25, 1 fuse left, final turn: only Red 5 (card 4) is playable.
  // Slot 1 is known Red 5 (only 1 copy exists), so slot 0 {Red 5, Blue 1} has 0% play odds.
  game.s = {
    p: 0,
    h: [
      [15, 4, 0, 1, 2],
      [5, 6, 7, 10, 11],
    ],
    d: [],
    t: [4, 5, 5, 5, 5],
    k: 3,
    f: 1,
    last: 1,
  };
  syncDiscards();
  game.possible = [
    [[4, 15], [4], [0], [1], [2]],
    [[5], [6], [7], [10], [11]],
  ];
  game.literalPossible = copy(game.possible);
  game.lastSignal = 0;
  game.relayTail = -1;
  game.cached = null;

  const ev = evaluate(true);
  const row0 = ev.rows.find((r) => r.a.join() === "play,0");
  const row1 = ev.rows.find((r) => r.a.join() === "play,1");
  assert.equal(row0.playOdds, 0);
  assert.equal(row1.playOdds, 1);

  const advice = memoryAdvice();
  assert.deepEqual(advice.a, ["play", 1]);
  const botMove = chooseBot();
  assert.deepEqual(botMove, ["play", 1]);
  assert.equal(score(next(game.s, botMove)), 25);
});

test("midgame single-copy exclusion ignores an impossible play signal in both human and algorithm modes", () => {
  game.players = 2;
  game.humanCount = 1;
  game.local = false;
  game.strategyMode = "human";
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
  start();

  // Deck is still non-empty (midgame), only Red 5 (card 4) is playable,
  // and slot 1 is known Red 5, leaving 0 copies of Red 5 for slot 0.
  game.s = {
    p: 0,
    h: [
      [15, 4, 0, 1, 2],
      [5, 6, 7, 10, 11],
    ],
    d: [12, 13, 14, 16, 17],
    t: [4, 5, 5, 5, 5],
    k: 3,
    f: 1,
    last: -1,
  };
  syncDiscards();
  game.possible = [
    [[4, 15], [4], [0], [1], [2]],
    [[5], [6], [7], [10], [11]],
  ];
  game.literalPossible = copy(game.possible);
  game.lastSignal = 0;
  game.relayTail = -1;
  game.cached = null;

  assert.deepEqual(memoryAdvice().a, ["play", 1]);
  assert.deepEqual(chooseBot(), ["play", 1]);

  game.strategyMode = "algorithm";
  game.rules = seatGuidelines(2, "algorithm");
  game.cached = null;
  assert.deepEqual(chooseBot(), ["play", 1]);
});

test("broken relay lead ruled out by visible cards is not forced by policyReason or continuation", () => {
  game.players = 3;
  game.humanCount = 1;
  game.local = false;
  game.strategyMode = "custom";
  game.rules = {
    human: false,
    coded: false,
    single: true,
    newest: true,
    relay: true,
    fives: false,
    risk: false,
    numberPlay: false,
    rememberColour: false,
  };
  game.useSignal = true;
  start();

  // Stacks all 0. Relay tail at seat 1 slot 0 is Green 2 (card 11),
  // so completing the relay requires seat 0 slot 0 to be Green 1 (card 10).
  // Seat 0 slot 0 is {Red 1 (0), Green 1 (10)}, but all 3 copies of Green 1 are
  // visible in seat 2's hand! So slot 0 is 100% Red 1 (playable, NOT Green 1),
  // meaning the relay is impossible. Slot 1 is known Yellow 1 (card 5), also playable.
  game.s = {
    p: 0,
    h: [
      [0, 5, 1, 2, 3],       // Seat 0: Red 1, Yellow 1, ...
      [11, 6, 7, 8, 9],      // Seat 1: slot 0 = Green 2 (relay tail)
      [10, 10, 10, 15, 16],  // Seat 2: all three Green 1s visible!
    ],
    d: [12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24],
    t: [0, 0, 0, 0, 0],
    k: 6,
    f: 3,
    last: -1,
  };
  syncDiscards();
  game.possible = [
    [[0, 10], [5], [1], [2], [3]],
    [[11], [6], [7], [8], [9]],
    [[10], [10], [10], [15], [16]],
  ];
  game.literalPossible = copy(game.possible);
  game.lastSignal = 0;
  game.relayTail = 0;
  game.cached = null;

  const ev = evaluate(false);
  const play0 = ev.rows.find((r) => r.a.join() === "play,0");
  const play1 = ev.rows.find((r) => r.a.join() === "play,1");
  assert.match(play0.comparison, /rule out the signalled play/);
  // Because the relay is ruled out, policyReason must NOT force play,0 by restricting play,1.
  assert.equal(play1.focusRestriction, "");

  // Also test when slot 0 is {Red 2 (1), Green 1 (10)} -> slot 0 cannot even complete relay,
  // and slot 0 is NOT playable either; or slot 0 is {Red 1 (0)} while slot 1 is known Blue 1 (15)
  // that follows Blue 2 in seat 1: continuation must not blindly obey the broken relay signal on slot 0.
  game.s.h[0] = [0, 15, 1, 2, 3];
  game.s.h[1] = [11, 16, 7, 8, 9]; // Blue 2 (16) follows Blue 1 (15)
  syncDiscards();
  game.possible[0] = [[0, 10], [15], [1], [2], [3]];
  game.literalPossible = copy(game.possible);
  game.cached = null;

  assert.deepEqual(chooseBot(), ["play", 1]);
});
