// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, chooseBot, evaluate, game, initEngine, memoryAdvice, score, seatGuidelines, start } from "../dist/core.js";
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
