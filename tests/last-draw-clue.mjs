// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, chooseBot, evaluate, game, initEngine, memoryAdvice, over, score, seatGuidelines, start } from "../dist/core.js";
import { selectionHint } from "../dist/review.js";
await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

test("a two-player clue can leave the last draw to the partner and preserve both scoring plays", () => {
  const random = Math.random;
  let seed = 1518212229;
  game.players = 2;
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
  try {
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    start();
  } finally { Math.random = random; }
  for (let i = 1; i < 64; i++) act(chooseBot());
  assert.equal(game.s.d.length, 1);
  assert.equal(score(game.s), 22);
  assert.equal(memoryAdvice().finalPlan, "lastDraw");
  const play = evaluate().rows.find(row => row.a.join() === "play,0");
  assert.match(selectionHint(play, "focus"), /One card is left to draw/);
  assert.doesNotMatch(selectionHint(play, "literal"), /set up your partner/);
  for (const move of [["color", 3, 0], ["play", 4], ["play", 0], ["play", 2]]) {
    assert.deepEqual(chooseBot(), move);
    act(move);
  }
  assert.equal(score(game.s), 25);
});

function reachTwoFives() {
  let seed = 38;
  game.players = 2;
  game.strategyMode = "human";
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
  const random = Math.random;
  try {
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    start();
  } finally { Math.random = random; }
  for (let i = 1; i < 60; i++) act(chooseBot());
  assert.deepEqual(game.s.t, [4, 4, 5, 5, 5]);
  assert.deepEqual([game.s.p, game.s.k, game.s.d.length], [1, 1, 4]);
  assert.deepEqual(game.possible[1][0], [4]);
  assert.equal(game.s.h[0][3], 9);
}

test("clueing the other ready five first finishes two-player deal 38", () => {
  for (const [first, expectedScore] of [[["rank", 5, 0], 25], [["play", 0], 24]]) {
    reachTwoFives();
    assert.deepEqual(chooseBot(), ["rank", 5, 0]);
    assert.deepEqual(memoryAdvice().a, ["rank", 5, 0]);
    const ownFive = evaluate().rows.find(row => row.a.join() === "play,0");
    assert.match(selectionHint(ownFive, "focus"), /set up both remaining points/);
    assert.doesNotMatch(selectionHint(ownFive, "literal"), /set up both remaining points/);
    act(first);
    if (first[0] === "rank") {
      assert.deepEqual(chooseBot(), ["play", 3]);
      act(chooseBot());
      assert.deepEqual(chooseBot(), ["play", 0]);
    }
    while (!over(game.s)) act(chooseBot());
    assert.equal(score(game.s), expectedScore);
  }
});

test("the two-five finish uses the giver's public marks and requires another turn", () => {
  reachTwoFives();
  const slot = 1;
  const hidden = game.s.h[1][slot];
  const alternative = game.s.d.findIndex(id => id !== hidden && game.possible[1][slot].includes(id));
  assert.ok(alternative >= 0);
  [game.s.h[1][slot], game.s.d[alternative]] = [game.s.d[alternative], hidden];
  game.s.d.reverse();
  game.cached = null;
  assert.deepEqual(chooseBot(), ["rank", 5, 0]);

  reachTwoFives();
  // The giver can see the last unplayed Yellow 4 in the recipient's hand.
  // The recipient cannot exclude that duplicate from the giver's slot.
  game.possible[1][0] = [4, 8];
  game.literalPossible[1][0] = [4, 8];
  assert.equal(evaluate().rows.find(r => r.a.join() === "play,0").playOdds, 1);
  assert.deepEqual(chooseBot(), ["play", 0]);
  reachTwoFives();
  game.s.k = 0;
  assert.deepEqual(chooseBot(), ["play", 0]);
  reachTwoFives();
  game.possible[0][3] = [9]; // The next player already knows the Yellow 5.
  assert.deepEqual(chooseBot(), ["play", 0]);
  reachTwoFives();
  game.s.d = [];
  game.s.last = 1;
  assert.deepEqual(chooseBot(), ["play", 0]);
});
