// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  act, chooseBot, evaluate, game, initEngine, memoryAdvice, seatGuidelines, start,
} from "../dist/core.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function dealAt(players, seed, turn) {
  game.players = players;
  game.strategyMode = "human";
  game.rules = seatGuidelines(players, "human");
  game.useSignal = true;
  const original = Math.random;
  try {
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    start();
  } finally {
    Math.random = original;
  }
  for (let i = 1; i < turn; i++) act(chooseBot());
}

for (const [players, seed, turn, first, setup, follow] of [
  [2, 412330129, 70, 1, 3, 0],
  [3, 412025804, 57, 1, 2, 1],
  [4, 413439062, 60, 1, 2, 0],
  [5, 412550928, 54, 2, 3, 1],
]) {
  test(`coach and bots set up a known follow-up at ${players} players`, () => {
    dealAt(players, seed, turn);
    const plays = evaluate().rows.filter(({ a }) => a[0] === "play");
    assert.equal(plays[first].certainPlay, true);
    assert.equal(plays[setup].certainPlay, true);
    const advice = memoryAdvice();
    assert.deepEqual(advice.a, ["play", setup]);
    assert.match(advice.reason, /next player a certain play/);
    assert.deepEqual(chooseBot(), advice.a);
    act(advice.a);
    assert.deepEqual(chooseBot(), ["play", follow]);
    assert.equal(evaluate().rows.find(({ a }) => a[0] === "play" && a[1] === follow).certainPlay, true);
  });
}

test("a signal comes first and an existing certain play needs no setup", () => {
  dealAt(3, 412025804, 57);
  // Yellow 4 and White 4 can both score. The next hand knows its White 5.
  game.lastSignal = 1;
  assert.deepEqual(chooseBot(), ["play", 1]);
  assert.match(memoryAdvice().reason, /last clue/);
  game.lastSignal = null;
  // The next player also identifies their currently playable Red 3.
  game.possible[0][4] = [2];
  assert.deepEqual(chooseBot(), ["play", 1]);
  assert.doesNotMatch(memoryAdvice().reason, /next player/);
});

test("a possible follow-up is insufficient, even when the hidden face happens to unlock it", () => {
  dealAt(3, 412025804, 57);
  const hand = game.s.h[2];
  // Both Blue 3 and White 4 score now. Only White 4 unlocks a sure play.
  game.possible[2][2] = [17, 23];
  game.possible[2][4] = [17, 23];
  assert.deepEqual([hand[2], hand[4]], [23, 17]);
  assert.deepEqual(chooseBot(), ["play", 1]);
  [hand[2], hand[4]] = [hand[4], hand[2]];
  game.s.d.reverse();
  assert.deepEqual(memoryAdvice().a, ["play", 1]);
  assert.deepEqual(chooseBot(), ["play", 1]);
  assert.doesNotMatch(memoryAdvice().reason, /next player/);
});
