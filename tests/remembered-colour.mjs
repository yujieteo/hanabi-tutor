// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  act, chooseBot, clueMasks, counts, evaluate, falseRememberedColour, game, initEngine,
  memoryAdvice, over, rank, rememberedColour, score, seatGuidelines, simulate, snapshot, start,
} from "../dist/core.js";

import { initialReviewPractice, practiceView, commitPractice, choosePracticeCard } from "../dist/transfer.js";

import { createPersonalPractice } from "../dist/personal-practice.js";

import { cardRow, teammateDiscardKnowledge } from "../dist/table.js";
import { compareMoves, rankPair, reviewLessons } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));
const clue = ["color", 0, 2];

function opening(enabled = true) {
  game.players = 4;
  game.rules = seatGuidelines(4, "human");
  if (enabled) game.rules.rememberColour = true;
  game.useSignal = true;
  start();
  const stock = game.s.h.flat().concat(game.s.d);
  function hand(faces) {
    return faces.map((id) => {
      const i = stock.indexOf(id);
      assert.ok(i >= 0);
      return stock.splice(i, 1)[0];
    });
  }
  game.s.h = [
    hand([5, 6, 15, 4]), hand([0, 10, 11, 12]),
    hand([1, 17, 0, 23]), hand([3, 7, 13, 22]),
  ];
  game.s.d = stock;
}
function findRow(move, run = false) {
  return evaluate(run).rows.find(({ a }) => a.join() === move.join());
}
test("a distant colour names the rank at clue time without signalling the intervening seat", () => {
  opening();
  assert.deepEqual(rememberedColour(clue, game.s), { slot: 2, card: 0 });
  assert.equal(findRow(clue).playSignal, true);
  act(clue);
  assert.deepEqual(game.possible[2][2], [0]);
  assert.deepEqual(game.literalPossible[2][2], [0, 1, 2, 3, 4]);
  assert.deepEqual(game.possible[2][0], [0, 1, 2, 3, 4]);
  assert.deepEqual(game.notes[2][2], [0, null]);
  assert.equal(game.lastSignal, null);
  const interveningTurn = snapshot();
  const visible = cardRow(game.s, 2, interveningTurn, game.s.p, false);
  assert.equal(visible.match(/Rank from agreement/g)?.length, 1);
  assert.match(visible, /With the table agreement, Red, rank 1/);
  act(["rank", 5, 0]);
  const ownHand = cardRow(game.s, 2, snapshot(), 2, false);
  assert.equal(ownHand.match(/Rank from agreement/g)?.length, 1);
  const play = ["play", 2], row = findRow(play);
  assert.equal(row.playOdds, 1);
  assert.ok(row.literalPlayOdds < 1);
  assert.deepEqual(memoryAdvice().a, play);
  assert.deepEqual(chooseBot(), play);
  act(play);
  assert.deepEqual(interveningTurn.possible[2][2], [0]);
  assert.deepEqual(game.log[2].context.possible[2][2], [0]);
  assert.equal(game.s.t[0], 1);
  assert.notDeepEqual(game.possible[2][2], [0]);
});

test("a promised red one stays a red one after another player scores it", () => {
  opening();
  act(clue);
  act(["play", 0]);
  assert.deepEqual(game.possible[2][2], [0]);
  const row = findRow(["play", 2]);
  const ctx = snapshot();
  const rowHtml = cardRow(game.s, 2, ctx, 2, false);
  assert.match(rowHtml, /Rank from agreement · Already built/);
  // Even a highlighted signal in review cannot make an already built rank playable.
  const replay = cardRow(game.s, 2, { ...ctx, lastSignal: 2 }, 2, true);
  assert.match(replay, /Already built/);
  assert.doesNotMatch(replay, /Play now/);
  assert.equal(row.playOdds, 0);
  assert.ok(row.literalPlayOdds > 0);
  assert.notDeepEqual(chooseBot(), ["play", 2]);
});

test("only the giver checks the actual rank; a false promise cannot mutate the game", () => {
  opening();
  const witness = rememberedColour(clue, game.s);
  [game.s.h[2][0], game.s.h[2][2]] = [game.s.h[2][2], game.s.h[2][0]];
  assert.deepEqual(rememberedColour(clue, game.s), witness);
  assert.equal(falseRememberedColour(clue, game.s), true);
  const before = snapshot();
  assert.throws(() => act(clue), /newest touched card/);
  assert.deepEqual(snapshot(), before);
  assert.equal(game.log.length, 0);
  const row = findRow(clue, true);
  assert.match(row.focusRestriction, /promises/);
  assert.equal(row.focusDealRank, null);
  assert.equal(row.focusRank, null);
  assert.equal(row.literalRestriction, "");
  assert.ok(row.literalDealRank >= 1);
  game.s.t[0] = 5;
  assert.equal(falseRememberedColour(clue, game.s), true);
});

test("the default, two-player table, non-human policy and literal view keep their original clue meaning", () => {
  opening(false);
  act(clue);
  assert.deepEqual(game.possible[2], game.literalPossible[2]);
  const board = game.log[0].s;
  assert.equal(rememberedColour(clue, board, { rememberColour: true }), null);
  const twoPlayer = { ...board, h: board.h.slice(0, 2) };
  assert.equal(rememberedColour(["color", 0, 1], twoPlayer, { human: true, rememberColour: true }), null);
  opening();
  game.useSignal = false;
  act(clue);
  assert.deepEqual(game.possible[2], game.literalPossible[2]);
});

test("next-seat promises still signal their holder immediately when combined with number plays", () => {
  opening();
  game.rules.numberPlay = true;
  act(["color", 0, 1]);
  assert.equal(game.lastSignal, 0);
  assert.deepEqual(game.possible[1][0], [0]);
  assert.deepEqual(chooseBot(), ["play", 0]);
});

for (const players of [3, 4, 5]) {
  test(`the ${players}-player rollout and live bots finish the same remembered-colour deal`, () => {
    game.players = players;
    game.rules = { ...seatGuidelines(players, "human"), rememberColour: true };
    game.useSignal = true;
    const original = Math.random;
    let seed = 1249918319 + players * 271;
    try {
      Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
      start();
    } finally {
      Math.random = original;
    }
    const expected = simulate(
      { h: game.s.h, d: game.s.d.toReversed() }, clueMasks(game.possible),
      Array.from({ length: 25 }, (_, id) => counts[rank(id)]), chooseBot(), true, -1,
    );
    let distant = 0;
    while (!over(game.s)) {
      const a = chooseBot();
      if (rememberedColour(a, game.s) && a[2] !== (game.s.p + 1) % players) distant++;
      assert.equal(falseRememberedColour(a, game.s), false);
      act(a);
    }
    assert.ok(distant > 0);
    assert.equal(score(game.s), expected);
  });
}

test("the literal comparison matches a literal-only replay after an identity was remembered", () => {
  opening();
  act(clue);
  act(["rank", 5, 0]);
  const agreed = evaluate(true).rows;
  game.rules.rememberColour = false;
  game.possible = structuredClone(game.literalPossible);
  game.cached = null;
  const literal = evaluate(true).rows;
  for (const [i, row] of agreed.entries()) {
    assert.equal(row.literalPlayOdds, literal[i].playOdds);
    for (const key of ["literal", "literalRank", "literalDeal", "literalDealRank", "literalCopyRisk"]) {
      assert.equal(row[key], literal[i][key]);
    }
  }
});

test("a replay discard exercise keeps the recipient's public remembered rank", () => {
  opening();
  // The recipient had already identified their White 5.
  const index = game.s.d.indexOf(24);
  [game.s.h[2][3], game.s.d[index]] = [game.s.d[index], game.s.h[2][3]];
  game.possible[2][3] = [24];
  game.literalPossible[2][3] = [24];
  act(clue);
  act(["play", 0]);
  const exercise = createPersonalPractice([{ context: snapshot() }], 2);
  assert.deepEqual(exercise.cards.map(({ slot, possibilities, risk }) =>
    [slot, possibilities, risk]), [[3, [0], 0], [4, [24], 1]]);
});

test("discard review ranks compare truthful moves, while the literal lens keeps every clue", () => {
  opening();
  game.s.k = 7;
  const rows = evaluate(true).rows;
  const discard = rows.find((row) => row.a[0] === "discard");
  const entry = { a: discard.a, s: game.s, rows, context: snapshot() };
  const truthful = rows.filter((row) => !falseRememberedColour(row.a, game.s));
  assert.ok(truthful.length < rows.length);
  for (const [key, pool] of [["focus", truthful], ["literal", rows]]) {
    const rank = 1 + pool.filter((row) => row[key] > discard[key] + 1e-9).length;
    const place = "#" + rank + " of " + pool.length + " legal moves";
    assert.ok(rankPair(discard, rows, true, key).includes(place));
    assert.ok(reviewLessons(entry, discard, key).includes(place));
    assert.equal(compareMoves(entry, key).split("<tr><td>").length - 1, pool.length);
  }
});

test("replay asks for the rank promised on turn 24 before revealing the spent card", () => {
  game.players = game.humanCount = 5;
  game.rules = { ...seatGuidelines(5, "human"), rememberColour: true };
  game.useSignal = true;
  const random = Math.random;
  let seed = 8;
  try {
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    start();
  } finally { Math.random = random; }
  for (let i = 0; i < 28; i++) act(chooseBot());
  const hand = createPersonalPractice(game.log, 2, 27);
  assert.equal(hand.safeSlot, 4);
  assert.deepEqual(hand.cards[1].clue, { turn: 24, colour: 4, height: 0 });
  const exercise = initialReviewPractice(hand, 27);
  assert.match(practiceView(exercise), /turn 24, this was the rightmost White match/);
  assert.doesNotMatch(practiceView(exercise), /White 1/);
  assert.match(practiceView(commitPractice(choosePracticeCard(exercise, 4))), /White 1 is already on its stack/);
});

test("both three-player lesson outcomes preserve the same rank promised on deal 49955", t => {
  const rules = { ...seatGuidelines(3, "human"), rememberColour: true };
  let seed = 49955;
  t.mock.method(Math, "random", () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32));
  for (const middleCard of [1, 16]) { // Red 2 or Blue 2
    seed = 49955;
    game.players = 3;
    game.rules = rules;
    game.strategyMode = "human";
    game.useSignal = true;
    start();
    act(["play", 1]); // Giver plays Red 1.
    act(["play", 2]); // Middle player plays Blue 1.
    act(["rank", 3, 0]); // Recipient gives the giver a legal rank clue.
    assert.deepEqual(game.s.t, [1, 0, 0, 1, 0]);
    assert.deepEqual(game.s.h[2].map(id => id < 5), [true, false, true, false, false]);
    assert.deepEqual(rememberedColour(clue, game.s), { slot: 2, card: 1 });
    assert.equal(falseRememberedColour(clue, game.s), false);
    act(clue);
    assert.deepEqual(game.possible[2][2], [1]);
    const middleSlot = game.s.h[1].indexOf(middleCard);
    assert.ok(middleSlot >= 0);
    act(["play", middleSlot]);
    assert.equal(game.s.p, 2);
    assert.deepEqual(game.possible[2][2], [1]);
    assert.deepEqual(game.literalPossible[2][2], [0, 1, 2, 3, 4]);
    const beforeScore = score(game.s), beforeClues = game.s.k, beforeFuses = game.s.f;
    assert.equal(findRow(["play", 2]).playOdds, Number(middleCard === 16));
    if (middleCard === 1) {
      assert.ok(beforeClues < 8);
      act(["discard", 2]);
      assert.equal(game.s.k, beforeClues + 1);
      assert.equal(score(game.s), beforeScore);
    } else {
      act(["play", 2]);
      assert.equal(score(game.s), beforeScore + 1);
    }
    assert.equal(game.s.f, beforeFuses);
  }
});

test("the final clue can give two different seats a play on the same deal", t => {
  let seed;
  t.mock.method(Math, "random", () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (const target of [2, 4]) {
    seed = 3423024771;
    game.players = 5;
    game.strategyMode = "human";
    game.rules = seatGuidelines(5, "human");
    game.rules.rememberColour = true;
    game.useSignal = true;
    game.botLevel = "best";
    start();
    while (game.log.length < 51) act(chooseBot());
    assert.equal(game.s.p, 1);
    assert.equal(game.s.last, 4);
    assert.deepEqual(chooseBot(), ["rank", 2, 2]);
    act(["rank", 2, target]);
    while (!over(game.s)) act(chooseBot());
    assert.equal(score(game.s), target === 2 ? 19 : 18);
  }
});

test("a teammate can deduce a ready Green 4 using only cards both seats can see", t => {
  let seed = 1;
  t.mock.method(Math, "random", () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  game.players = 3;
  game.strategyMode = "human";
  game.rules = seatGuidelines(3, "human");
  game.useSignal = true;
  game.botLevel = "best";
  start();
  while (game.log.length < 54) act(chooseBot());
  const state = structuredClone(game.s), ctx = snapshot();
  assert.equal(state.p, 0);
  assert.deepEqual(ctx.possible[1][0], [3,13,18]);
  const slot = () => cardRow(state,1,ctx,0,false).split('id="hand-1-slot-1"')[0];
  assert.match(slot(), /Knows Green 4 · Ready/);
  assert.match(slot(), /Clues and visible copies allow Green, rank 4/);
  assert.doesNotMatch(slot(), /Rank from agreement/);
  // Move the surviving Blue 4 from the third hand to the viewer's hidden hand.
  [state.h[0][0],state.h[2][0]] = [state.h[2][0],state.h[0][0]];
  const ambiguous = slot();
  assert.doesNotMatch(ambiguous, /Knows Green 4|Knows it plays|Ready/);
  // Moving that same face between the hidden hand and deck changes no shared evidence.
  [state.h[0][0],state.d[0]] = [state.d[0],state.h[0][0]];
  assert.equal(slot(), ambiguous);
});

test("a clue giver can distinguish known discard safety, a duplicate, and an unknown last copy", t => {
  let seed;
  t.mock.method(Math, "random", () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  game.players = 3;
  game.humanCount = 1;
  game.strategyMode = "human";
  game.rules = seatGuidelines(3, "human");
  game.useSignal = true;
  game.botLevel = "best";
  for (const [deal,turn,seat,slot,expected] of [
    [1,4,1,0,""], [1,4,2,1,"Bea knows discarding this card keeps every reachable rank in play."],
    [1,22,1,3,"Alex knows this slot holds a needed last copy."],
    [5,10,1,1,"Alex can tell another Red 4 would survive a discard."],
  ]) {
    seed = deal;
    start();
    while (game.log.length < turn - 1) act(chooseBot());
    const board = structuredClone(game.s), ctx = snapshot();
    assert.equal(teammateDiscardKnowledge(board,ctx,seat,slot),expected);
    [board.h[0][0],board.d[0]] = [board.d[0],board.h[0][0]];
    assert.equal(teammateDiscardKnowledge(board,ctx,seat,slot),expected);
    board.last = seat + 1; // The recipient would be the last player to act.
    assert.equal(teammateDiscardKnowledge(board,ctx,seat,slot),"");
  }
});
