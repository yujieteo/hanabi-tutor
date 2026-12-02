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
  memoryAdvice,
  over,
  recommendedRow,
  score,
  seatGuidelines,
  start,
  suit,
} from "../dist/core.js";

import { selectionHint } from "../dist/review.js";

await initEngine(
  await readFile(new URL("../dist/engine.wasm", import.meta.url)),
);
async function baselines(filename) {
  const content = await readFile(new URL(filename, import.meta.url), "utf8");
  return content.trim().split("\n").map(line => JSON.parse(line));
}
const original = await baselines("./prior-release.jsonl");
const currentHuman = await baselines("./human-endgame-baseline.jsonl");
for (const example of [...currentHuman, ...original.filter(row => row.mode === "algorithm")]) {
  const baseline = example.mode === "human" ? "the revised endgame baseline" : "the published tutor";
  test(`${example.mode} policy at ${example.players} seats matches ${baseline}`, () => {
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

test("the human coach accepts its own advice and warns about a false colour signal", () => {
  game.players = 3;
  game.strategyMode = "human";
  game.rules = seatGuidelines(game.players);
  start();
  // An opening colour clue touches both reds. The newest red is a two.
  const cards = game.s.h.flat().concat(game.s.d);
  const take = (id) => cards.splice(cards.indexOf(id), 1)[0];
  const partner = [0, 1, 6, 12, 18].map(take);
  const other = [5, 10, 15, 20, 24].map(take);
  game.s.h = [cards.splice(0, 5), partner, other];
  game.s.d = cards;
  const rows = evaluate().rows;
  const preferred = rows.find((row) => row.a.join() === memoryAdvice().a.join());
  assert.ok(preferred);
  assert.equal(selectionHint(preferred, "focus"), "");
  const red = rows.find(({ a }) => a[0] === "color" && a[1] === suit(0) && a[2] === 1);
  assert.match(selectionHint(red, "focus"), /rightmost/);
  const blindPlay = rows.find(({ a }) => a[0] === "play");
  assert.match(selectionHint(blindPlay, "focus"), /miss/);
});
