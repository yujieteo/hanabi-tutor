// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, chooseBot, evaluate, game, initEngine, recommendedRow, seatGuidelines, start } from "../dist/core.js";
import { eventMarker, pileView, selectionHint } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

test("the live pile shows discarded counts against the starting copies for each rank", () => {
  const discards = Array(25).fill(0);
  discards[0] = 1; // Red 1 has already been played.
  discards[2] = 1; // One of the two Red 3s remains reachable.
  discards[8] = 2; // Both Yellow 4s are gone.
  discards[19] = 1; // Blue had a single 5.
  const html = pileView({ t: [1, 0, 0, 0, 0] }, { discards }, 0);
  assert.match(html, /Discard pile · 5 cards/);
  assert.match(html, /<th>Card<\/th><th>Discarded<\/th><th>Status<\/th>/);
  const rows = [...html.matchAll(/<tr><th>([^<]+)<\/th><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g)];
  assert.deepEqual(rows.map(row => row.slice(1)), [
    ["Red 1", "1 of 3", "Played"],
    ["Red 3", "1 of 2", "! One copy left"],
    ["Yellow 4", "2 of 2", "Blocked"],
    ["Blue 5", "1 of 1", "Blocked"],
  ]);
});

test("discarding a blocked five explains the missing rank without adding a second loss", t => {
  let seed = 1;
  t.mock.method(Math, "random", () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  game.players = 2;
  game.strategyMode = "human";
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
  start();
  while (game.log.length < 49) act(chooseBot());
  const before = pileView(game.s, game, 49);
  const summary = html => html.match(/<summary>(.*?)<\/summary>/)[1].split(" · ").at(-1);
  assert.match(before, /<th>Green 4<\/th><td>2 of 2<\/td><td>Last copy lost · −2 possible points/);
  act(chooseBot());
  const entry = game.log.at(-1);
  assert.equal(entry.a[0], "discard");
  assert.equal(entry.s.h[entry.s.p][entry.a[1]], 14);
  const after = pileView(game.s, game, 50);
  assert.match(eventMarker(entry), /Last copy · blocked by missing Green 4/);
  assert.match(after, /<th>Green 5<\/th><td>1 of 1<\/td><td>Last copy · blocked by missing Green 4/);
  assert.equal(summary(before), summary(after));
  assert.match(summary(after), /possible points lost/);
});

// Four complete stacks and the red four give 24. The only scoring card is R5.
// Construct the public discards by accounting for every physical card in the box.
function position({ hand, deck, masks, fuses = 2 }) {
  game.players = 2;
  game.strategyMode = "human";
  game.rules = seatGuidelines(2, "human");
  start();
  const partner = deck.length ? [20, 21, 22, 23, 15] : [20, 21, 22, 23];
  game.s = {
    p: 0, h: [hand, partner], d: deck, t: [4, 5, 5, 5, 5],
    k: 1, f: fuses, last: deck.length ? -1 : 1,
  };
  game.possible = [masks, partner.map(c => [c])];
  game.literalPossible = structuredClone(game.possible);
  const copies = [3, 2, 2, 2, 1];
  game.discards = Array.from({length: 25}, (_, id) =>
    copies[id % 5] - Number(id % 5 < game.s.t[Math.floor(id / 5)]));
  for (const card of [...hand, ...partner, ...deck]) game.discards[card]--;
  assert.ok(game.discards.every(count => count >= 0), "fixture must conserve each physical card");
  game.cached = null;
  const evaluation = evaluate(true);
  const publicRows = evaluation.rows.map(row => ({
    move: row.a, odds: row.playOdds, loss: row.expectedLoss, detail: row.detail,
    views: ["focus", "literal"].map(key => ({
      rank: row[key + "Rank"], score: row[key], restriction: row[key + "Restriction"],
      oddsOf25: row[key + "Perfect"], hint: selectionHint(row, key),
      copyRisk: row[key + "CopyRisk"], copyLoss: row[key + "CopyLoss"],
      comparison: row[key + "DiscardEvidence"],
    })),
  }));
  return {
    ...evaluation, publicRows,
    recommendation: recommendedRow(evaluation.rows).a,
    play: (slot) => evaluation.rows.find(row => row.a[0] === "play" && row.a[1] === slot),
  };
}

test("final turn: both hidden red slots have equal live odds, only the actual five scores in hindsight", () => {
  const masks = [[0, 4], [0, 4], [5], [10], [15]];
  const original = position({hand: [4, 0, 5, 10, 15], deck: [], masks});
  const swapped = position({hand: [0, 4, 5, 10, 15], deck: [], masks});
  assert.deepEqual(original.publicRows, swapped.publicRows);
  assert.deepEqual(original.recommendation, swapped.recommendation);
  for (const result of [original, swapped]) {
    for (const slot of [0, 1]) {
      assert.equal(result.risk[slot].prob, .5);
      assert.equal(result.risk[slot].mean, .5);
      assert.equal(result.risk[slot].five, .5);
      for (const key of ["focus", "literal"]) {
        const play = result.play(slot);
        assert.equal(play[key + "Rank"], 1);
        assert.equal(play[key], 24.5); // 1/2 × 25 + 1/2 × 24
        assert.equal(play[key + "Perfect"], .5);
      }
    }
    assert.equal(result.risk[2].prob, 0);
  }
  for (const key of ["focus", "literal"]) {
    assert.equal(original.play(0)[key + "Deal"], 25);
    assert.equal(swapped.play(0)[key + "Deal"], 24);
    assert.equal(original.play(0)[key + "DealRank"], 1);
    assert.equal(swapped.play(1)[key + "DealRank"], 1);
    assert.ok(swapped.play(0)[key + "DealRank"] > 1);
  }
  const lastFuse = position({hand: [4, 0, 5, 10, 15], deck: [], masks, fuses: 1});
  for (const key of ["focus", "literal"]) {
    assert.equal(lastFuse.play(0)[key], 12.5); // 1/2 × 25 + 1/2 × 0
    const pass = lastFuse.rows.find(row => row.a[0] === "discard" && row.a[1] === 2);
    assert.equal(pass[key], 24);
    assert.equal(pass[key + "Rank"], 1);
  }
});

test("moving the unseen five between a hidden slot and the draw pile preserves all pre-move hints and ratings", () => {
  const masks = [[0, 4], [0], [5], [10], [15]];
  const held = position({hand: [4, 0, 5, 10, 15], deck: [0], masks, fuses: 1});
  const undealt = position({hand: [0, 0, 5, 10, 15], deck: [4], masks, fuses: 1});
  assert.equal(held.risk[0].prob, .5);
  assert.deepEqual(held.publicRows, undealt.publicRows);
  assert.deepEqual(held.recommendation, undealt.recommendation);
  for (const key of ["focus", "literal"]) {
    assert.equal(held.play(0)[key + "Exact"], true);
    assert.equal(held.play(0)[key + "Orders"], 2);
    assert.equal(held.play(0)[key + "Deal"], 25);
    assert.equal(undealt.play(0)[key + "Deal"], 0);
  }
});
