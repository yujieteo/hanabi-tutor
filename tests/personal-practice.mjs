// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, chooseBot, game, initEngine, moves, next, over, score, seatGuidelines, start } from "../dist/core.js";
import { createPersonalPractice, emptyPracticeHistory, recordPractice } from "../dist/personal-practice.js";

import { choosePracticeCard, commitPractice, initialReviewPractice, initialRiskExample, nextRiskExample, practiceView } from "../dist/transfer.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

const original = Math.random;
let seed = 27963468;
try {
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  game.players = 2;
  game.rules = seatGuidelines(2, "human");
  start();
} finally {
  Math.random = original;
}
while (!over(game.s)) act(chooseBot());
const log = game.log;
const witness = log[28];

test("public evidence gives the exact reachable-copy risk on a real turn", () => {
  const deal = createPersonalPractice([witness], 0);
  assert.equal(deal.safeSlot, 1);
  assert.equal(deal.players, 2);
  assert.equal(deal.clues, 2);
  assert.deepEqual(deal.stacks, [2, 4, 1, 1, 0]);
  assert.deepEqual(deal.discards, witness.context.discards);
  const [white, yellow] = deal.cards;
  assert.deepEqual(white.possibilities, [23]);
  assert.equal(white.risk, 0);
  assert.match(white.explanation, /White 4 has 2 copies/);
  assert.deepEqual(yellow.possibilities, [5, 6, 9]);
  assert.deepEqual(yellow.losses, [0, 0, 1]);
  assert.equal(yellow.risk, .25);
  assert.equal(yellow.expectedLoss, .25);
});

test("different legal hidden cards, draw order and later actions cannot reveal an answer", () => {
  const expected = createPersonalPractice(log, 0);
  assert.ok(expected);
  assert.equal(log[expected.turn - 1].context.s.p, 0);
  const alternative = structuredClone(log);
  for (const row of alternative) {
    row.a = ["play", 0];
    row.advice = null;
    row.rows = [];
    row.s = null;
  }
  const ctx = alternative[28].context;
  const hidden = ctx.s.h[0][1];
  const index = ctx.s.d.findIndex((id) => id !== hidden && ctx.literalPossible[0][1].includes(id));
  assert.ok(index >= 0);
  [ctx.s.d[index], ctx.s.h[0][1]] = [hidden, ctx.s.d[index]];
  ctx.s.d.reverse();
  assert.deepEqual(createPersonalPractice([alternative[28]], 0), createPersonalPractice([witness], 0));
  assert.deepEqual(createPersonalPractice(alternative, 0), expected);
});

test("turns without a legal two-card comparison leave the prepared exercise available", () => {
  assert.equal(createPersonalPractice([], 0), null);
  assert.equal(createPersonalPractice([witness], 1), null);
  for (const change of [
    (ctx) => { ctx.s.k = 8; },
    (ctx) => { ctx.lastSignal = 0; },
    (ctx) => { ctx.relayTail = 0; },
    (ctx) => { ctx.rules.coded = true; },
    (ctx) => { ctx.literalPossible[0] = ctx.literalPossible[0].map(() =>
      Array.from({ length: 25 }, (_, i) => i)); },
  ]) {
    const row = structuredClone(witness);
    change(row.context);
    assert.equal(createPersonalPractice([row], 0), null);
  }
});

test("manual replay uses the selected human's public evidence and original turn number", () => {
  const ordinary = createPersonalPractice(log, 0);
  assert.equal(ordinary.turn, 69);
  const selected = createPersonalPractice(log, 0, 28);
  assert.deepEqual(selected, { ...createPersonalPractice([witness], 0), turn: 29 });
  assert.equal(selected.cards[1].risk, .25);
  assert.equal(createPersonalPractice(log, 1, 47).turn, 48);
  assert.deepEqual(createPersonalPractice(log, 1, 28), createPersonalPractice(log, 1));
  assert.deepEqual(createPersonalPractice(log, 0, 0), ordinary);
  assert.equal(createPersonalPractice([witness], 1, 0), null);
});

test("review practice names the source of an eligible, alternate or sample hand", () => {
  const heading = (seat, index) => practiceView(initialReviewPractice(createPersonalPractice(log, seat, index), index))
    .match(/id="practice-title"[^>]*>([^<]+)/)[1];
  assert.equal(heading(0, null), "Your game · Turn 69");
  assert.equal(heading(0, 28), "Your game · Turn 29");
  assert.equal(heading(1, 28), "Another turn from your game · Turn 46");
  assert.equal(heading(2, 28), "Sample hand");
});

test("review explains the safe alternative only after the learner commits", () => {
  const hand = createPersonalPractice([witness], 0);
  const [safe, risky] = hand.cards;
  for (const choice of [safe, risky]) {
    const selected = choosePracticeCard(initialReviewPractice(hand), choice.slot);
    assert.ok(!practiceView(selected).includes(safe.explanation));
    const feedback = practiceView(commitPractice(selected)).split('id="practice-feedback"')[1];
    const [visible, details] = feedback.split("<details>");
    assert.ok(visible.includes(safe.explanation));
    assert.ok(!visible.includes(risky.explanation));
    const riskyOdds = details.split("<li>").find(item => item.startsWith("Slot " + risky.slot + " · "));
    assert.ok(riskyOdds.includes("25% chance"));
    assert.ok(riskyOdds.includes(risky.explanation));
    assert.ok(!details.includes(safe.explanation));
  }
});

test("either replay choice can appear first without changing the original slots or grade", (t) => {
  const random = t.mock.method(Math, "random", () => 0);
  const order = state => [...practiceView(state).matchAll(/data-click="practice-card" data-slot="(\d+)"/g)]
    .map(match => Number(match[1]));
  for (const hand of [null, createPersonalPractice([witness], 0)]) {
    for (const roll of [0, 0.5]) {
      random.mock.mockImplementation(() => roll);
      const initial = initialReviewPractice(hand);
      const { cards, safeSlot } = initial.reviewHand;
      const expected = cards.map(card => card.slot);
      if (roll < 0.5) expected.reverse();
      assert.deepEqual(order(initial), expected);
      random.mock.mockImplementation(() => { throw Error("Rerolled during the exercise"); });
      for (const slot of expected) {
        const selected = choosePracticeCard(initial, slot);
        const graded = commitPractice(selected);
        assert.deepEqual(order(selected), expected);
        assert.deepEqual(order(graded), expected);
        assert.equal(graded.correctCount, Number(slot === safeSlot));
      }
    }
  }
});

test("a rank clue spanning four colours retains the unequal odds of the original hand", (t) => {
  let seed = 9797291;
  t.mock.method(Math, "random", () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32));
  game.players = 2;
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
  start();
  while (!over(game.s)) act(chooseBot());
  const hand = createPersonalPractice(game.log, 0, 16);
  assert.equal(hand.turn, 17);
  const [fours, ones] = hand.cards;
  assert.deepEqual(fours.possibilities, [3, 8, 13, 18]);
  assert.deepEqual(fours.losses, [0, 0, 0, 2]);
  assert.equal(fours.risk, 1 / 6);
  assert.equal(ones.risk, 0);
  const exercise = initialReviewPractice(hand, 16);
  const before = practiceView(exercise);
  assert.match(before, /Rank 4 · Red, Yellow, Green, Blue/);
  assert.match(before, /Rank 1 · any colour/);
  assert.doesNotMatch(before, /16.67%|last reachable copy/);
  const after = practiceView(commitPractice(choosePracticeCard(exercise, ones.slot)));
  assert.match(after, /16.67% chance/);
  assert.match(after, /On average this discard costs 0\.33 reachable points/);
  assert.match(after, /Blue 4 is the last reachable copy/);
});

test("graded capstones exhaust distinct own turns and leave manual replay available", () => {
  const history = emptyPracticeHistory();
  const manual = createPersonalPractice(log, 0, 28);
  assert.deepEqual(createPersonalPractice(log, 0, 28, history), manual);
  const visited = new Set();
  let exercise = manual;
  while (exercise) {
    assert.equal(log[exercise.turn - 1].context.s.p, 0);
    assert.ok(!visited.has(exercise.turn), "Graded turn repeated");
    visited.add(exercise.turn);
    const previousCount = history.decisions.size;
    recordPractice(history, exercise);
    assert.equal(history.decisions.size, previousCount + 1, "Graded decision repeated");
    assert.ok(history.turns.has(exercise.turn));
    exercise = createPersonalPractice(log, 0, 28, history);
  }
  assert.ok(visited.size > 1, "Expected more than one distinct case in this game");
  assert.deepEqual(createPersonalPractice(log, 0, 28), manual);
  assert.deepEqual(createPersonalPractice(log, 0, 28, emptyPracticeHistory()), manual);
});

test("moving slots or reordering possible faces cannot reintroduce a graded decision", () => {
  const original = createPersonalPractice([witness], 0);
  const reordered = structuredClone(original);
  reordered.turn = 99;
  reordered.safeSlot = 4;
  reordered.cards.reverse();
  for (const card of reordered.cards) {
    card.slot = card.risk === 0 ? 4 : 3;
    card.possibilities.reverse();
    card.losses.reverse();
  }
  const recorded = emptyPracticeHistory();
  recordPractice(recorded, original);
  const elsewhere = emptyPracticeHistory();
  recordPractice(elsewhere, reordered);
  assert.deepEqual(elsewhere.decisions, recorded.decisions);
  assert.ok(!elsewhere.turns.has(original.turn));
  // Any other pair from the same position can still be used. None can
  // reproduce the earlier decision simply because its turn number changed.
  const next = createPersonalPractice([witness], 0, null, elsewhere);
  if (next) {
    const count = elsewhere.decisions.size;
    recordPractice(elsewhere, next);
    assert.equal(elsewhere.decisions.size, count + 1);
  }
  const otherOdds = structuredClone(reordered);
  otherOdds.cards.find(card => card.risk > 0).risk = 0.5;
  const count = elsewhere.decisions.size;
  recordPractice(elsewhere, otherOdds);
  assert.equal(elsewhere.decisions.size, count + 1);
});

function humanReplay(seed, t, players = 2) {
  t.mock.method(Math, "random", () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32));
  game.players = players;
  game.strategyMode = "human";
  game.rules = seatGuidelines(players, "human");
  game.useSignal = true;
  start();
  while (!over(game.s)) act(chooseBot());
  return game.log;
}

for (const [players, seed] of [[2, 3], [3, 1], [4, 3], [5, 2]]) {
  test(`every final discard banks the same score at a ${players}-player table`, t => {
    const replay = humanReplay(seed, t, players);
    const last = replay.at(-1), state = last.context.s;
    assert.equal(state.last, 1);
    const discards = moves(state).filter(move => move[0] === "discard");
    assert.ok(discards.length >= 2);
    for (const move of discards) {
      const result = next(state, move);
      assert.ok(over(result));
      assert.equal(score(result), score(state));
    }
    assert.equal(createPersonalPractice([last], state.p, 0), null);
    const earlier = createPersonalPractice(replay, state.p, replay.length - 1);
    assert.ok(earlier && earlier.turn < replay.length);
    assert.notEqual(replay[earlier.turn - 1].context.s.last, 1);
  });
}

test("the less frequent loss can cost more points on a real two-risk turn", t => {
  const replay = humanReplay(2, t);
  const hand = createPersonalPractice(replay, 0, 56);
  assert.equal(hand.turn, 57);
  assert.equal(hand.safeSlot, null);
  assert.equal(hand.preferredSlot, 1);
  const sample = initialRiskExample();
  const { source, reverseChoices, ...sampleFacts } = sample.reviewHand;
  assert.equal(source, "sample");
  assert.equal(typeof reverseChoices, "boolean");
  assert.deepEqual(JSON.parse(JSON.stringify(sampleFacts)), JSON.parse(JSON.stringify(hand)));
  assert.match(practiceView(sample), /id="practice-title"[^>]*>Sample game · Turn 57</);
  const [blue, redOrGreen] = hand.cards;
  assert.deepEqual([blue.slot, blue.possibilities, blue.weights, blue.losses], [1, [17], [1], [1]]);
  assert.deepEqual([redOrGreen.slot, redOrGreen.possibilities, redOrGreen.weights, redOrGreen.losses],
    [2, [2, 12], [.5, .5], [0, 3]]);
  assert.deepEqual([blue.risk, redOrGreen.risk], [1, .5]);
  assert.deepEqual([blue.expectedLoss, redOrGreen.expectedLoss], [1, 1.5]);
  assert.deepEqual(hand.stacks, [3, 3, 2, 1, 2]);
  assert.equal(hand.discards[18], 2); // Blue 4 is blocked, so losing Blue 3 costs only one.
  assert.equal(hand.discards[12], 1); // Green 3 is the last copy on a still-open path through 5.

  for (const card of hand.cards) {
    const selected = choosePracticeCard(initialReviewPractice(hand, 56), card.slot);
    const before = practiceView(selected);
    assert.match(before, /Which of these two discards costs fewer reachable points on average\?/);
    assert.match(before, /Blue 3/);
    assert.match(before, /Green 3/);
    assert.match(before, /Red 3/);
    assert.match(before, /50%/);
    assert.match(before, /100%/);
    assert.doesNotMatch(before, /1\.5|last reachable copy|id="practice-feedback"/);
    const graded = commitPractice(selected);
    assert.equal(graded.correctCount, Number(card.slot === 1));
    const after = practiceView(graded);
    const feedback = after.split('id="practice-feedback"')[1];
    assert.match(feedback.split("<details>")[0], /Slot 1 costs fewer points on average/);
    assert.match(feedback.split("<details>")[0], /1\.5/);
    assert.ok(!feedback.split("<details>")[0].includes("50% × 0 + 50% × 3"));
    assert.ok(feedback.split("<details>")[1].includes("50% × 0 + 50% × 3"));
    assert.ok(feedback.includes(blue.explanation));
    assert.ok(feedback.includes(redOrGreen.explanation));
    assert.doesNotMatch(feedback, /safe discard|was safe to discard/i);
  }

  // The acting player's hand and the draw order are private. Change both
  // while retaining the same publicly visible cards and permitted faces.
  const alternative = structuredClone(replay);
  const ctx = alternative[56].context;
  const slot = 1;
  const other = redOrGreen.possibilities.find(id => id !== ctx.s.h[0][slot]);
  const drawIndex = ctx.s.d.indexOf(other);
  assert.ok(drawIndex >= 0);
  [ctx.s.h[0][slot], ctx.s.d[drawIndex]] = [ctx.s.d[drawIndex], ctx.s.h[0][slot]];
  ctx.s.d.reverse();
  assert.deepEqual(createPersonalPractice(alternative, 0, 56), hand);
});

test("a tie between the final Green 5 and Blue 5 cannot be graded as a mistake", t => {
  const row = humanReplay(4, t)[56];
  assert.equal(row.context.s.p, 0);
  assert.deepEqual(row.context.s.t, [5, 5, 3, 3, 5]);
  assert.equal(row.context.discards[13], 1); // Green 4 remains reachable.
  assert.equal(row.context.discards[18], 1); // Blue 4 remains reachable.
  assert.deepEqual(row.context.possible[0].slice(0, 2), [[14], [19]]);
  assert.equal(createPersonalPractice([row], 0, 0), null);
});

test("only a committed standalone sample unlocks a fresh risk check", () => {
  for (const generic of [initialReviewPractice(null), initialReviewPractice(createPersonalPractice([witness], 0))]) {
    const graded = commitPractice(choosePracticeCard(generic, generic.reviewHand.preferredSlot));
    assert.equal(nextRiskExample(graded), graded);
  }
  const first = initialRiskExample();
  assert.equal(first.riskExample, 0);
  assert.equal(nextRiskExample(first), first);
  assert.doesNotMatch(practiceView(first), /data-click="practice-risk-next"/);
  for (const card of first.reviewHand.cards) {
    const selected = { ...choosePracticeCard(first, card.slot), reason: "My first answer" };
    assert.equal(nextRiskExample(selected), selected);
    const graded = commitPractice(selected);
    assert.match(practiceView(graded), /data-click="practice-risk-next"/);
    const second = nextRiskExample(graded);
    assert.equal(second.riskExample, 1);
    assert.equal(second.reviewHand.source, "sample");
    assert.notDeepEqual(second.reviewHand.cards, first.reviewHand.cards);
    assert.equal(second.choice, null);
    assert.equal(second.reason, "");
    assert.equal(second.committed, false);
    assert.equal(second.correctCount, graded.correctCount);
    assert.equal(nextRiskExample(second), second);
    for (const answer of second.reviewHand.cards) {
      const chosen = choosePracticeCard(second, answer.slot);
      const before = practiceView(chosen);
      assert.doesNotMatch(before, /id="practice-feedback"|My first answer|costs fewer points on average/);
      assert.ok(second.reviewHand.cards.every(candidate => !before.includes(candidate.explanation)));
      const result = commitPractice(chosen);
      assert.equal(result.correctCount - second.correctCount, Number(answer.slot === second.reviewHand.preferredSlot));
      assert.equal(commitPractice(result), result);
      assert.equal(nextRiskExample(result), result);
      const feedback = practiceView(result);
      assert.doesNotMatch(feedback, /data-click="practice-risk-next"/);
      assert.ok(second.reviewHand.cards.every(candidate => feedback.includes(candidate.explanation)));
    }
  }
});

test("the second sample reverses the first deal's preference for a certain one-point loss", t => {
  const replay = humanReplay(1, t);
  const hand = createPersonalPractice(replay, 0, 42);
  assert.equal(hand.turn, 43);
  assert.equal(hand.safeSlot, null);
  assert.equal(hand.preferredSlot, 2);
  const first = initialRiskExample();
  const second = nextRiskExample(commitPractice(choosePracticeCard(first, 1)));
  const { source, reverseChoices, ...sampleFacts } = second.reviewHand;
  assert.equal(source, "sample");
  assert.equal(typeof reverseChoices, "boolean");
  assert.deepEqual(JSON.parse(JSON.stringify(sampleFacts)), JSON.parse(JSON.stringify(hand)));

  const [onePoint, uncertain] = hand.cards;
  assert.deepEqual([onePoint.possibilities, onePoint.weights, onePoint.losses], [[24], [1], [1]]);
  assert.deepEqual([uncertain.possibilities, uncertain.weights, uncertain.losses],
    [[18, 23], [2 / 3, 1 / 3], [0, 2]]);
  assert.equal(onePoint.expectedLoss, 1);
  assert.equal(uncertain.expectedLoss, 2 / 3);
  const before = practiceView(second);
  assert.match(before, /Sample game · Turn 43/);
  assert.match(before, /Blue 4/);
  assert.match(before, /White 4/);
  assert.match(before, /66\.67%/);
  assert.match(before, /33\.33%/);
  assert.doesNotMatch(before, /0\.67 reachable|33\.33% × 2/);
  const result = commitPractice(choosePracticeCard(second, 2));
  assert.equal(result.correctCount, 2);
  const [summary, details] = practiceView(result).split('id="practice-feedback"')[1].split("<details>");
  assert.match(summary, /Slot 2 costs fewer points on average/);
  assert.match(summary, /0\.67 reachable points/);
  assert.doesNotMatch(summary, /33\.33% × 2/);
  assert.match(details, /66\.67% × 0 \+ 33\.33% × 2/);
});
