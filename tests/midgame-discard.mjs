// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, chooseBot, evaluate, game, initEngine, seatGuidelines, start } from "../dist/core.js";
import { oddsText, selectionHint, whatToLearn } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function replay(seed, turn, players = 3, numberPlay = false) {
  const originalRandom = Math.random;
  try {
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    game.players = players;
    game.strategyMode = "human";
    game.rules = seatGuidelines(players, "human");
    if (numberPlay) game.rules.numberPlay = true;
    game.useSignal = true;
    start();
  } finally { Math.random = originalRandom; }
  while (game.log.length < turn - 1) act(chooseBot());
}

const selected = (rows) => rows.find(row => row.a.join() === "discard,2");

test("a copy-safe discard can pass a stronger turn, even when the human bot chose it", () => {
  replay(48322053, 52);
  assert.deepEqual(chooseBot(), ["discard", 2]);
  const preview = selected(evaluate().rows);
  assert.equal(preview.focusCopyRisk, 0);
  assert.equal(preview.focusCheckTempo, true);
  assert.equal(selectionHint(preview, "focus"), "");
  const rows = evaluate(true).rows, discard = selected(rows);
  assert.equal(discard.focusOrders, 96);
  assert.equal(discard.focusDiscardEvidence, undefined);
  const evidence = discard.focusTempoEvidence;
  assert.deepEqual(evidence.alternative, ["rank", 5, 2]);
  assert.ok(Math.abs(evidence.gap - 59 / 96) < 1e-9);
  assert.ok(Math.abs(evidence.margin - 0.51346737568) < 1e-9);
  const alternative = rows.find(row => row.a.join() === evidence.alternative.join());
  assert.equal(alternative.focusRestriction, "");
  assert.equal(alternative.usefulClue, true);
  assert.equal(selectionHint(discard, "focus"), "This discard looks copy-safe. Could a play or clue use this turn better?");
  assert.match(oddsText(discard, "focus"), /0\.61 points on average/);
  act(discard.a);
  const entry = game.log.at(-1);
  assert.match(whatToLearn(entry, discard, "focus"), /0\.61 more points on average across 96 paired deals/);
  for (const change of [{ error: true }, { focusRated: false }, { focusCopyRisk: .25 },
    { focusTempoEvidence: { ...evidence, margin: evidence.gap } }]) {
    const stale = { ...discard, ...change };
    assert.doesNotMatch(selectionHint(stale, "focus"), /use this turn better/);
    assert.doesNotMatch(whatToLearn(entry, stale, "focus"), /0\.61 more points/);
  }
});

test("a promising clue does not warn when the paired scores still overlap", () => {
  replay(48383139, 48);
  assert.equal(selected(evaluate().rows).focusCheckTempo, true);
  const rows = evaluate(true).rows, discard = selected(rows);
  const clue = rows.find(row => row.a.join() === "rank,5,1");
  assert.ok(clue.focus > discard.focus + .2);
  assert.equal(discard.focusCopyRisk, 0);
  assert.equal(discard.focusTempoEvidence, undefined);
  assert.equal(selectionHint(discard, "focus"), "");
});

test("hidden draw order changes hindsight without changing the copy-safe comparison", () => {
  replay(48322053, 52);
  const before = evaluate(true).rows;
  game.s.d.reverse();
  game.cached = null;
  const after = evaluate(true).rows;
  assert.ok(before.some((r, i) => r.focusDeal !== after[i].focusDeal));
  assert.deepEqual(selected(before).focusTempoEvidence, selected(after).focusTempoEvidence);
  assert.equal(selectionHint(selected(before), "focus"), selectionHint(selected(after), "focus"));
});

test("a different continuation agreement does not inherit the human-table comparison", () => {
  replay(48322053, 52);
  // With no clue token or certain play, a copy-safe discard can confirm immediately.
  const clues = game.s.k;
  game.s.k = 0;
  game.cached = null;
  assert.equal(selected(evaluate().rows).focusCheckTempo, undefined);
  game.s.k = clues;
  game.lastSignal = 1;
  game.cached = null;
  assert.equal(selected(evaluate().rows).literalCheckTempo, undefined);
  assert.equal(selected(evaluate(true).rows).focusTempoEvidence, undefined);
  game.lastSignal = null;
  game.rules = seatGuidelines(3, "algorithm");
  game.cached = null;
  assert.equal(selected(evaluate().rows).focusCheckTempo, undefined);
  assert.equal(selected(evaluate(true).rows).focusTempoEvidence, undefined);
});


test("an opening play clears the human margin only under the agreed continuation", () => {
  replay(197372884, 5, 5);
  assert.equal(game.s.d.length, 29);
  const choice = rows => rows.find(r => r.a.join() === "discard,0");
  const preview = choice(evaluate().rows);
  assert.equal(preview.focusCheckTempo, true);
  assert.equal(preview.literalCheckTempo, true);
  const row = choice(evaluate(true).rows);
  assert.deepEqual(row.focusTempoEvidence.alternative, ["play", 3]);
  assert.equal(row.literalTempoEvidence, undefined);
  assert.match(selectionHint(row, "focus"), /use this turn better/);
  assert.equal(selectionHint(row, "literal"), "");
  assert.doesNotMatch(oddsText(row, "literal"), /Using the turn/);
});

test("a literal clue can qualify while the human agreement rules it out", () => {
  replay(197013682, 69, 2);
  const choice = rows => rows.find(r => r.a.join() === "discard,4");
  const preview = choice(evaluate().rows);
  assert.equal(preview.literalCheckTempo, true);
  assert.equal(preview.focusCheckTempo, undefined);
  const r = choice(evaluate(true).rows);
  assert.deepEqual(r.literalTempoEvidence.alternative, ["color", 3, 1]);
  assert.equal(r.literalTempoEvidence.margin, 0);
  assert.equal(r.literalOrders, 48);
  assert.equal(r.focusTempoEvidence, undefined);
  assert.equal(selectionHint(r, "focus"), "");
  assert.match(selectionHint(r, "literal"), /use this turn better/);
});

for (const fixture of [
  { seed: 197426649, turn: 51, seats: 5, deck: 1, slot: 0, orders: 8, rank: 17,
    focus: [["color", 2, 1], .5], literal: [["rank", 2, 4], 1.5] },
  { seed: 198702244, turn: 55, seats: 3, deck: 2, slot: 4, orders: 60, rank: 13, numberPlay: true,
    focus: [["rank", 5, 1], 1.15], literal: [["play", 0], .9] },
]) {
  test(`both lenses enumerate all ${fixture.orders} feasible orders on deal ${fixture.seed}`, () => {
    replay(fixture.seed, fixture.turn, fixture.seats, fixture.numberPlay);
    assert.equal(game.s.d.length, fixture.deck);
    const rows = evaluate(true).rows, r = rows.find(r => r.a.join() === "discard," + fixture.slot);
    assert.equal(r.focusRank, fixture.rank);
    act(r.a);
    const entry = game.log.at(-1);
    for (const key of ["focus", "literal"]) {
      assert.equal(r[key + "Exact"], true);
      assert.equal(r[key + "Orders"], fixture.orders);
      const evidence = r[key + "TempoEvidence"];
      assert.deepEqual(evidence.alternative, fixture[key][0]);
      assert.ok(Math.abs(evidence.gap - fixture[key][1]) < 1e-9);
      assert.equal(evidence.margin, 0);
      assert.match(whatToLearn(entry, r, key), new RegExp("all " + fixture.orders + " feasible card orders"));
      assert.doesNotMatch(oddsText(r, key), /standard errors/);
    }
  });
}
