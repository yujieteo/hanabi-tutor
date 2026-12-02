// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, chooseBot, evaluate, game, initEngine, memoryAdvice, score, seatGuidelines, start } from "../dist/core.js";

import { selectionHint } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

// The first 55 moves of deal 27870983. Freeze them independently of future bot changes.
const moves = [
  ["rank",1,1], ["play",0], ["color",1,1], ["color",0,4], ["play",0],
  ["color",2,1], ["play",3], ["rank",5,3], ["rank",5,4], ["discard",0],
  ["rank",5,1], ["play",0], ["discard",0], ["color",4,4], ["play",3],
  ["color",1,1], ["play",3], ["color",1,3], ["play",0], ["discard",0],
  ["rank",2,3], ["discard",3], ["discard",0], ["play",2], ["discard",0],
  ["rank",3,4], ["color",4,4], ["discard",0], ["discard",0], ["play",3],
  ["rank",4,2], ["discard",3], ["rank",4,4], ["color",2,4], ["play",3],
  ["discard",0], ["discard",3], ["discard",0], ["rank",2,4], ["play",1],
  ["color",3,4], ["color",0,4], ["discard",0], ["discard",1], ["play",2],
  ["rank",3,2], ["rank",3,0], ["play",3], ["rank",4,0], ["discard",2],
  ["play",1], ["play",0], ["rank",3,1], ["color",1,0], ["discard",2],
];

function reachFinalPair() {
  game.players = 5;
  game.strategyMode = "human";
  game.rules = seatGuidelines(5, "human");
  game.useSignal = true;
  let seed = 27870983;
  const original = Math.random;
  Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  try { start(); } finally { Math.random = original; }
  for (const move of moves) act(move);
}

test("a sure play unlocks the known Yellow 5 in both feasible hidden hands", () => {
  for (const swap of [false, true]) {
    reachFinalPair();
    assert.equal(game.s.last, 2);
    assert.equal(score(game.s), 15);
    const hand = game.s.h[game.s.p];
    if (swap) [hand[1], hand[2]] = [hand[2], hand[1]];
    game.cached = null;
    const { own, rows } = evaluate(true);
    assert.equal(own[1][12], 0.5); // Green 3.
    assert.equal(own[1][17], 0.5); // Blue 3.
    assert.equal(own[3][8], 1);    // Yellow 4.
    assert.deepEqual(game.possible[1][1], [9]); // The following player knows Yellow 5.
    const other = rows.find(row => row.a.join() === "play,1");
    const setup = rows.find(row => row.a.join() === "play,3");
    assert.equal(other.playOdds, 1);
    assert.equal(setup.playOdds, 1);
    assert.equal(other.focusExact, true);
    assert.equal(setup.focusExact, true);
    assert.equal(other.focus, 16.5);
    assert.equal(other.focusDeal, swap ? 17 : 16);
    assert.equal(setup.focus, 17);
    assert.equal(setup.focusDeal, 17);
    assert.deepEqual(memoryAdvice().a, setup.a);
    assert.deepEqual(chooseBot(), setup.a);
    assert.match(selectionHint(other, "focus"), /your teammate.*final turn/);
    assert.equal(selectionHint(setup, "focus"), "");
    assert.doesNotMatch(selectionHint(other, "literal"), /your teammate.*final turn/);
    act(chooseBot());
    assert.deepEqual(chooseBot(), ["play", 1]);
    act(chooseBot());
    assert.equal(score(game.s), 17);
  }
});
