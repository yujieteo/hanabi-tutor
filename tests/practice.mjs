// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  act,
  chooseBot,
  evaluate,
  game,
  initEngine,
  over,
  recommendedRow,
  score,
  seatGuidelines,
  start,
} from "../dist/core.js";

await initEngine(
  await readFile(new URL("../dist/engine.wasm", import.meta.url)),
);
const fixtures = await readFile(
  new URL("./prior-release.jsonl", import.meta.url),
  "utf8",
);
for (const line of fixtures.trim().split("\n")) {
  const example = JSON.parse(line);
  test(`${example.mode} policy at ${example.players} seats matches the published tutor`, () => {
    const originalRandom = Math.random;
    let seed = 93421;
    Math.random =
      () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) /
        4294967296);
    try {
      game.players = example.players;
      game.strategyMode = example.mode;
      game.rules = seatGuidelines(game.players);
      start();
      const recommendation = recommendedRow(evaluate(true).rows);
      assert.deepEqual(recommendation.a, example.move);
      assert.equal(recommendation.focus, example.expected);
      while (!over(game.s)) {
        assert.ok(game.log.length < 150);
        act(chooseBot());
      }
      assert.equal(game.log.length, example.turns);
      assert.equal(score(game.s), example.score);
    } finally {
      Math.random = originalRandom;
    }
  });
}
