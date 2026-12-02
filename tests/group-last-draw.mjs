// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, allMask, chooseBot, clueMasks, game, initEngine, memoryAdvice, over,
  score, seatGuidelines, start, visitOrders } from "../dist/core.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function replay(players, seed, turn) {
  game.players = players;
  game.strategyMode = "human";
  game.rules = seatGuidelines(players, "human");
  game.useSignal = true;
  const original = Math.random;
  try {
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    start();
  } finally { Math.random = original; }
  for (let i = 1; i < turn; i++) act(chooseBot());
  assert.equal(game.s.d.length, 1);
}

for (const [players, seed, turn, clue, play, final] of [
  [3, 1583248479, 58, ["color", 2, 1], ["play", 4], 25],
  [4, 3246119285, 57, ["color", 3, 1], ["play", 3], 22],
  [5, 2000469263, 50, ["color", 3, 0], ["play", 2], 20],
]) {
  test(players + " players can pass the last draw with a truthful play clue", () => {
    replay(players, seed, turn);
    const before = score(game.s);
    assert.equal(memoryAdvice().finalPlan, "lastDraw");
    assert.deepEqual(chooseBot(), clue);
    act(clue);
    assert.equal(game.s.d.length, 1);
    assert.deepEqual(chooseBot(), play);
    act(play);
    assert.equal(score(game.s), before + 1);
    assert.equal(game.s.last, players);
    while (!over(game.s)) act(chooseBot());
    assert.equal(score(game.s), final);
  });
}

test("an intervening visible duplicate makes playing now preferable to delaying the draw", () => {
  replay(4, 3461637897, 58);
  assert.equal(game.s.p, 1);
  assert.deepEqual(game.possible[1][0], [3]); // Red 4.
  assert.ok(game.s.h[0].includes(3)); // Seat 0 acts before seat 1's next turn.
  assert.notEqual(memoryAdvice().finalPlan, "lastDraw");
  assert.deepEqual(chooseBot(), ["play", 0]);
  act(chooseBot());
  assert.equal(game.s.t[0], 4);
  assert.equal(game.s.d.length, 0);
});

test("group last-draw clue is independent of all compatible hidden hands and deck cards", () => {
  replay(3, 1583248479, 58);
  const board = game.s, seat = board.p, originalHand = board.h[seat], originalDeck = board.d;
  const counts = Array(25).fill(0);
  for (const id of [...originalHand, ...originalDeck]) counts[id]++;
  let alternatives = 0;
  try {
    visitOrders(counts, [...clueMasks(game.possible)[seat], allMask], order => {
      board.h[seat] = order.slice(0, -1);
      board.d = order.slice(-1);
      game.cached = null;
      assert.deepEqual(chooseBot(), ["color", 2, 1]);
      alternatives++;
    });
  } finally {
    board.h[seat] = originalHand;
    board.d = originalDeck;
    game.cached = null;
  }
  assert.ok(alternatives > 1);
});
