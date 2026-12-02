// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  act, chooseBot, evaluate, game, initEngine, score, seatGuidelines, start,
} from "../dist/core.js";
import { selectionHint, whatToLearn } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function replayToFinal(dealSeed, spendFuses = false) {
  let seed = dealSeed;
  game.players = 2;
  game.strategyMode = "human";
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
  const random = Math.random;
  try {
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    start();
  } finally { Math.random = random; }
  for (let turn = 0; turn < 100 && game.s.last !== 1; turn++) {
    const miss = spendFuses && game.s.f > 1 && game.s.last < 0
      ? evaluate().rows.find(r => r.a[0] === "play" && r.playOdds === 0) : null;
    // Reproduce the original final hand even after the bot learned to defer this draw.
    const recorded = dealSeed === 42070029 && turn === 67 ? ["play", 0] : null;
    act(recorded ?? miss?.a ?? chooseBot());
  }
  assert.equal(game.s.last, 1);
}

for (const scenario of [
  { seed: 41000721, discard: 0, play: 4, odds: 1, score: 20, fuses: 3, hint: /certain point/, gain: "one" },
  { seed: 42070029, discard: 1, play: 4, odds: 1 / 3, score: 20, fuses: 2, hint: /spare fuse/, gain: "0.33" },
  { seed: 58040329, spendFuses: true, play: 0, odds: 1, score: 18, fuses: 1, hint: /certain point/, gain: "one" },
  { seed: 58129438, spendFuses: true, odds: .5, score: 23, fuses: 1 },
  { seed: 41030424, odds: 0, score: 23, fuses: 3 },
]) {
  test(`final discard on deal ${scenario.seed}, ${scenario.fuses} fuses and best odds ${scenario.odds}`, () => {
    replayToFinal(scenario.seed, scenario.spendFuses);
    assert.equal(score(game.s), scenario.score);
    assert.equal(game.s.f, scenario.fuses);
    const rows = evaluate().rows;
    const copySafe = rows.filter(r => r.a[0] === "discard" && r.focusCopyRisk === 0);
    const discard = scenario.discard === undefined ? copySafe[0] : copySafe.find(r => r.a[1] === scenario.discard);
    assert.ok(discard);
    assert.equal(discard.focusRated, false);
    const bestOdds = Math.max(...rows.filter(r => r.a[0] === "play").map(r => r.signalPlayOdds ?? r.playOdds));
    assert.ok(Math.abs(bestOdds - scenario.odds) < 1e-9);
    const hint = selectionHint(discard, "focus");
    if (scenario.hint) {
      assert.match(hint, scenario.hint);
      assert.doesNotMatch(hint, /slot|#/i);
    } else assert.equal(hint, "");
    const rated = evaluate(true).rows;
    const chosen = rated.find(r => r.a.join() === discard.a.join());
    assert.equal(selectionHint(chosen, "focus"), hint);
    const best = rated.filter(r => r.a[0] === "play").sort((a, b) => b.focus - a.focus)[0];
    if (scenario.seed === 42070029) {
      assert.ok(best.focus > chosen.focus);
      const missed = rated.find(r => r.a.join() === "play,4");
      assert.equal(missed.focus, best.focus);
      assert.equal(missed.focusDeal, chosen.focusDeal); // This equally strong slot missed.
      assert.ok(best.focusDeal > chosen.focusDeal);
    }
    act(chosen.a);
    const entry = game.log.at(-1);
    const review = whatToLearn(entry, chosen, "focus");
    if (scenario.gain) {
      assert.ok(review.includes(scenario.gain + " more point"));
      const slot = Number(review.match(/slot (\d+)/)?.[1]) - 1;
      assert.ok(rated.some(r => r.a[0] === "play" && r.a[1] === slot && r.focus === best.focus));
      assert.match(review, /clues ruled out losing a needed last copy/);
    } else assert.doesNotMatch(review, /more point/);
  });
}

test("the same final-turn evidence gives the same advice after a hidden swap", () => {
  replayToFinal(42070029);
  const state = game.s, hand = state.h[state.p], masks = game.possible[state.p];
  const record = () => {
    const rows = evaluate(true).rows;
    const discard = rows.find(r => r.a.join() === "discard,1");
    const entry = { s: state, rows, a: discard.a };
    return {
      hint: selectionHint(discard, "focus"),
      lesson: whatToLearn(entry, discard, "focus"),
      values: rows.filter(r => r.a[0] === "play").map(r => r.focus),
      revealed: rows.filter(r => r.a[0] === "play").map(r => r.focusDeal),
    };
  };
  const before = record();
  const missed = 4;
  const hit = before.revealed.findIndex((result, i) => result > before.revealed[missed] &&
    masks[i].includes(hand[missed]) && masks[missed].includes(hand[i]));
  assert.ok(hit >= 0);
  [hand[missed], hand[hit]] = [hand[hit], hand[missed]];
  game.cached = null;
  const after = record();
  assert.notDeepEqual(after.revealed, before.revealed);
  assert.deepEqual(after.values, before.values);
  assert.equal(after.hint, before.hint);
  assert.equal(after.lesson, before.lesson);
});
