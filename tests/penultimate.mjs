// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, chooseBot, counts, evaluate, game, initEngine, memoryAdvice, rank, score, seatGuidelines, start, suit } from "../dist/core.js";
import { selectionHint } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function humanGame() {
  game.players = 2;
  game.strategyMode = "human";
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
}

// The last teammate knows their Red 2. A Red 1 would unlock a second point;
// the human rule's simpler immediate odds favour the two remaining Blue 1s.
function installChain() {
  humanGame();
  start();
  const red = [0, 1, 2, 3, 4], blue = [15, 16, 17, 18, 19];
  game.s = { p: 0, h: [[0, 2, 15, 15, 16], [1, 5, 5, 10, 20]], t: [0, 4, 4, 0, 4], k: 0, f: 3, d: [], last: 2 };
  game.possible = [[red, red, blue, blue, blue], game.s.h[1].map(c => [c])];
  game.literalPossible = structuredClone(game.possible);
  game.discards = Array.from({ length: 25 }, (_, card) => counts[rank(card)] -
    Number(rank(card) <= game.s.t[suit(card)]) - game.s.h.flat().filter(c => c === card).length);
  game.cached = null;
}

test("three fuses with two turns allow an informed shot; human immediate odds and exact continuation may disagree", () => {
  installChain();
  const { rows } = evaluate(true);
  const red = rows.find(r => r.a.join() === "play,0"), blue = rows.find(r => r.a.join() === "play,2");
  assert.equal(red.playOdds, .5);
  assert.ok(Math.abs(blue.playOdds - 2 / 3) < 1e-10);
  assert.equal(blue.focusRestriction, "");
  assert.notEqual(blue.literalRestriction, "");
  assert.deepEqual(memoryAdvice().a, blue.a);
  assert.equal(red.focusRank, 1);
  assert.equal(red.focus, 13);
  assert.equal(blue.focusRank, 3);
  assert.ok(Math.abs(blue.focus - (12 + 2 / 3)) < 1e-10);
  assert.equal(selectionHint(red, "focus"), "");
  const discard = rows.find(r => r.a.join() === "discard,2");
  assert.match(selectionHint(discard, "focus"), /three fuses/);

  // Permute actual own cards without changing visible identities, clues or unseen counts.
  [game.s.h[0][0], game.s.h[0][1]] = [game.s.h[0][1], game.s.h[0][0]];
  [game.s.h[0][2], game.s.h[0][4]] = [game.s.h[0][4], game.s.h[0][2]];
  game.cached = null;
  assert.deepEqual(memoryAdvice().a, blue.a);
  assert.equal(evaluate().rows.find(r => r.a.join() === "play,0").playOdds, .5);

  game.s.f = 2;
  game.cached = null;
  assert.notEqual(memoryAdvice().a[0], "play");
  assert.notEqual(evaluate().rows.find(r => r.a.join() === "play,2").focusRestriction, "");
  game.s.f = 3;
  game.rules = seatGuidelines(2, "computer");
  game.cached = null;
  assert.notEqual(evaluate().rows.find(r => r.a.join() === "play,2").focusRestriction, "");
});

test("a clue creating a final scoring turn takes priority over an uncertain play", () => {
  installChain();
  const red = [0, 1, 2, 3, 4], all = Array.from({ length: 25 }, (_, c) => c);
  game.s = { ...game.s, t: [0, 1, 1, 1, 1], k: 1, h: [[1, 3, 16, 18, 23], [4, 0, 2, 5, 10]] };
  game.possible = [Array(5).fill(all), [red, red, red, [5], [10]]];
  game.literalPossible = structuredClone(game.possible);
  game.discards = Array.from({ length: 25 }, (_, c) => counts[rank(c)] -
    Number(rank(c) <= game.s.t[suit(c)]) - game.s.h.flat().filter(v => v === c).length);
  game.cached = null;
  assert.deepEqual(memoryAdvice().a, ["rank", 1, 1]);
  const play = evaluate().rows.find(r => r.a.join() === "play,0");
  assert.ok(Math.abs(play.playOdds - .2) < 1e-10);
  assert.match(selectionHint(play, "focus"), /clue/);
});

test("with no scoring chance, an ordinary save clue does not promise a final scoring play", () => {
  installChain();
  game.players = 3;
  game.rules = seatGuidelines(3, "human");
  game.s = { ...game.s, t: [3, 4, 4, 3, 4], k: 2,
    h: [[0, 2, 15, 15, 16], [4, 5, 5, 10, 20], [3, 0, 6, 11, 21]] };
  game.possible = game.s.h.map(hand => hand.map(card => [card]));
  game.possible[1][0] = [0, 1, 2, 3, 4];
  game.literalPossible = structuredClone(game.possible);
  game.discards = Array.from({ length: 25 }, (_, c) => counts[rank(c)] -
    Number(rank(c) <= game.s.t[suit(c)]) - game.s.h.flat().filter(v => v === c).length);
  assert.ok(game.discards.every(count => count >= 0));
  const decision = memoryAdvice();
  assert.deepEqual(decision.a, ["rank", 5, 1]);
  assert.equal(decision.finalPlan, undefined);
  const rows = evaluate().rows;
  assert.ok(rows.filter(row => row.a[0] === "play").every(row => row.playOdds === 0));
  assert.equal(selectionHint(rows.find(row => row.a[0] === "discard"), "focus"), "");
});

test("seeded two-player deal 3594735 converts a late save clue into a point", () => {
  humanGame();
  let seed = 3594735;
  const previous = Math.random;
  try {
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    start();
  } finally { Math.random = previous; }
  let moves = 0;
  while (game.s.last !== 2 && ++moves < 100) act(chooseBot());
  assert.equal(game.s.last, 2);
  assert.equal(game.s.f, 3);
  assert.deepEqual(chooseBot(), ["play", 0]);
  assert.match(memoryAdvice().reason, /two misses/i);
  act(chooseBot());
  act(chooseBot());
  assert.equal(score(game.s), 21);
});
