// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, evaluate, game, initEngine, name, seatGuidelines, start } from "../dist/core.js";

import {
  practiceCases, initialPractice, practiceView, choosePracticeCard, commitPractice, nextPractice,
} from "../dist/transfer.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function loadTurn(seed, actions) {
  const originalRandom = Math.random;
  try {
    Math.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    game.players = 3;
    game.strategyMode = "human";
    game.rules = seatGuidelines(3);
    start();
  } finally {
    Math.random = originalRandom;
  }
  for (const action of actions) act(action);
}

// Fixed chronological actions keep the original public positions reproducible as bots change.
const traces = new Map([
  [870144, [
    ["rank", 1, 1], ["play", 3], ["color", 1, 1], ["color", 4, 1],
    ["play", 4], ["rank", 5, 0], ["color", 0, 1], ["play", 4],
    ["rank", 1, 0], ["discard", 0], ["play", 3], ["color", 1, 0],
    ["play", 4], ["color", 1, 2], ["play", 2], ["discard", 0],
    ["color", 0, 2], ["play", 4], ["color", 0, 1], ["play", 2],
    ["discard", 2], ["rank", 4, 2], ["discard", 2], ["play", 0],
    ["color", 4, 1], ["play", 4], ["discard", 2], ["rank", 5, 1],
  ]],
  [870150, [
    ["rank", 1, 1], ["play", 1], ["color", 1, 0], ["play", 2],
    ["rank", 5, 2], ["color", 2, 0], ["play", 2], ["rank", 2, 0],
    ["discard", 1], ["play", 0], ["color", 3, 2], ["play", 4],
    ["play", 0], ["rank", 4, 2], ["discard", 3], ["color", 0, 1],
    ["play", 3], ["discard", 3], ["rank", 5, 1], ["discard", 4],
    ["rank", 1, 0], ["discard", 2], ["rank", 3, 0], ["color", 0, 0],
    ["play", 4], ["discard", 0], ["rank", 4, 0], ["discard", 0],
    ["discard", 1], ["color", 2, 0], ["play", 4], ["discard", 2],
    ["rank", 4, 1], ["color", 2, 1], ["play", 3], ["discard", 3],
    ["color", 3, 1], ["play", 3], ["discard", 3], ["color", 1, 1],
    ["play", 4], ["discard", 3], ["color", 4, 1], ["play", 4],
    ["color", 4, 0], ["play", 3], ["discard", 2], ["discard", 3],
    ["color", 0, 2], ["color", 2, 2], ["play", 0], ["rank", 5, 2],
    ["discard", 2], ["discard", 1], ["rank", 3, 2], ["color", 4, 2],
    ["play", 4],
  ]],
]);

const expectedRisks = [[0], [0.5, 0]];
for (const [index, position] of practiceCases.entries()) {
  test(`practice ${index + 1} uses the original public evidence for its discard question`, () => {
    const actions = traces.get(position.seed);
    assert.equal(actions.length + 1, position.turn);
    loadTurn(position.seed, actions);
    assert.equal(game.s.k, 0);
    assert.equal(game.lastSignal, null);
    assert.deepEqual(position.stacks, game.s.t);
    assert.deepEqual(position.discards, game.discards);
    const { own, risk } = evaluate();
    for (const [i, candidate] of position.cards.entries()) {
      const slot = candidate.slot - 1;
      const possible = own[slot].flatMap((p, id) => p > 0 ? [name(id)] : []).sort();
      assert.deepEqual(candidate.possibilities.map(name).sort(), possible);
      assert.equal(risk[slot].prob, expectedRisks[index][i]);
    }
    assert.equal(risk[position.safeSlot - 1].prob, 0);
  });
}

test("practice grades copy safety after commitment and gives each case one point", () => {
  let state = initialPractice();
  for (const [index, position] of practiceCases.entries()) {
    assert.equal(state.index, index);
    assert.equal(state.committed, false);
    const explanation = index === 0 ? /earns a clue without putting a point out of reach/i
      : /one-in-two chance of being the last Yellow 4/i;
    const before = practiceView(state);
    assert.doesNotMatch(before, explanation);
    assert.doesNotMatch(before, /id="practice-feedback"|\b50%|best (?:move|play)/i);
    assert.equal(commitPractice(state).committed, false);
    const wrong = index === 0 ? "keep" : 1;
    for (const [choice, correct] of [[wrong, false], [position.safeSlot, true]]) {
      const pending = choosePracticeCard(state, choice);
      assert.doesNotMatch(practiceView(pending), /id="practice-feedback"|\b50%/i);
      assert.doesNotMatch(practiceView(pending), explanation);
      const done = commitPractice(pending);
      assert.equal(done.committed, true);
      assert.equal(done.correctCount, state.correctCount + Number(correct));
      assert.equal(commitPractice(done).correctCount, done.correctCount);
      assert.match(practiceView(done), /id="practice-feedback"/);
      assert.match(practiceView(done), explanation);
      assert.equal(practiceView(done).includes("Safe discard</h3>"), correct);
    }
    const done = commitPractice(choosePracticeCard(state, position.safeSlot));
    if (index === 0) state = nextPractice(done);
    else assert.equal(done.correctCount, 2);
  }
});
