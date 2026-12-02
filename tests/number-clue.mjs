// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  act, chooseBot, conventionSlot, evaluate, game, initEngine, memoryAdvice,
  score, seatGuidelines, signalsAfter, start,
} from "../dist/core.js";
import { selectionHint } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function deal(enabled) {
  game.players = 5;
  game.strategyMode = "human";
  game.rules = seatGuidelines(5, "human");
  if (enabled) game.rules.numberPlay = true;
  game.useSignal = true;
  const original = Math.random;
  let seed = 7072529;
  try {
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    start();
  } finally {
    Math.random = original;
  }
}

test("only a single non-oldest 2–4 in the next hand requests a play", () => {
  deal(true);
  const state = { ...game.s, p: 4 };
  for (const value of [2, 3, 4]) {
    state.h = [[0, value - 1, 4, 5], ...game.s.h.slice(1)];
    const clue = ["rank", value, 0];
    assert.equal(conventionSlot(clue, state), 1);
    assert.deepEqual(signalsAfter(state, clue, null, -1, false), [-1, -1]);
    assert.equal(conventionSlot(clue, { ...state, last: 1 }), -1);
    assert.equal(conventionSlot(clue, { ...state, last: 2 }), 1);
    assert.equal(conventionSlot(["rank", value, 1], state), -1);
    state.h[0] = [value - 1, 0, 4, 5];
    assert.equal(conventionSlot(clue, state), -1);
    state.h[0] = [0, value - 1, 5 + value - 1, 4];
    assert.equal(conventionSlot(clue, state), -1);
  }
  state.h[0] = [2, 0, 4, 5];
  for (const value of [1, 5]) {
    assert.equal(conventionSlot(["rank", value, 0], state), -1);
  }
  assert.equal(conventionSlot(["color", 0, 0], state), 2);
});

for (const enabled of [false, true]) {
  test(`five-player deal 7072529 with number plays ${enabled ? "on" : "off"}`, () => {
    deal(enabled);
    const prefix = [["rank", 1, 4], ["rank", 1, 3], ["rank", 5, 3], ["play", 0]];
    for (const [i, move] of prefix.entries()) {
      if (i === 2) {
        // The sole two in the next hand is a yellow 2 on an empty stack.
        const row = evaluate().rows.find(({ a }) => a.join() === "rank,2,3");
        assert.equal(row.literalRestriction, "");
        if (enabled) {
          assert.match(row.focusRestriction, /miss/);
          assert.match(selectionHint(row, "focus"), /only match/);
        } else {
          assert.equal(row.focusRestriction, "");
        }
      }
      assert.deepEqual(chooseBot(), move);
      act(move);
    }
    // Blue 2 is playable. A newer blue 3 would be the focus of a colour clue.
    assert.deepEqual(game.s.h[0], [18, 16, 17, 7]);
    assert.equal(game.s.t[3], 1);
    const clue = ["rank", 2, 0];
    const expected = enabled ? clue : ["discard", 1];
    assert.deepEqual(chooseBot(), expected);
    assert.deepEqual(memoryAdvice().a, expected);
    const row = evaluate().rows.find(({ a }) => a.join() === clue.join());
    assert.equal(row.playSignal, enabled);
    assert.equal(row.focusRestriction, "");
    act(clue);
    assert.deepEqual(game.notes[0][1], [null, 2]);
    assert.equal(game.lastSignal, enabled ? 1 : null);
    if (enabled) {
      assert.deepEqual(chooseBot(), ["play", 1]);
      const before = score(game.s);
      act(chooseBot());
      assert.equal(score(game.s), before + 1);
      assert.equal(game.s.f, 3);
    }
  });
}
