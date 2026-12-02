// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, evaluate, game, initEngine, moves, seatGuidelines, start } from "../dist/core.js";

const deals = JSON.parse(await readFile(new URL("./five-decisions.json", import.meta.url), "utf8"));
await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function replay(deal) {
  let state = deal.seed;
  const originalRandom = Math.random;
  try {
    Math.random = () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    game.players = 3;
    game.strategyMode = "human";
    game.rules = seatGuidelines(3);
    game.useSignal = true;
    start();
  } finally {
    Math.random = originalRandom;
  }
  assert.deepEqual(game.s.h.flat().concat(game.s.d), deal.deck);
  assert.equal(deal.actions.length + 1, deal.turn);
  for (const action of deal.actions) {
    assert.ok(moves(game.s).some((legal) => legal.join() === action.join()));
    act(action);
  }
  assert.equal(game.s.p, deal.seat);
  assert.equal(game.s.k, 0);
  assert.equal(game.s.f, 3);
  assert.equal(game.lastSignal, null);
  assert.deepEqual(game.s.t, deal.stacks);
  assert.deepEqual(game.discards, deal.discards);
}

for (const deal of deals) {
  test(`discarding White 5 and Green 4 reproduces their public risks on deal ${deal.seed}`, () => {
    for (const {slot, card, risk, points} of deal.choices) {
      replay(deal);
      const before = evaluate();
      const possible = before.own[slot - 1].flatMap((p, id) => p > 0 ? [id] : []);
      assert.deepEqual(possible, [card], "the actor can identify this card");
      assert.equal(before.risk[slot - 1].prob, risk);
      assert.equal(before.risk[slot - 1].mean, points);
      act(["discard", slot - 1]);
      assert.equal(before.stock.ceiling - evaluate().stock.ceiling, points);
    }
  });
}
