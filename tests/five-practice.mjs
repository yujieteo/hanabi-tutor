// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  choosePracticeCard, commitPractice, initialPractice, matchedFiveCases, nextPractice, practiceView,
} from "../dist/transfer.js";

const deals = JSON.parse(await readFile(new URL("./five-decisions.json", import.meta.url), "utf8"));

test("both checks offer only the cards deducible from their recorded public position", () => {
  assert.equal(matchedFiveCases.length, deals.length);
  for (const [i, deal] of deals.entries()) {
    const position = matchedFiveCases[i];
    assert.equal(position.seed, deal.seed);
    assert.equal(position.turn, deal.turn);
    assert.deepEqual(position.stacks, deal.stacks);
    assert.deepEqual(position.discards, deal.discards);
    assert.deepEqual(position.cards, deal.choices.map(({ slot, card }) => ({ slot, possibilities: [card] })));
    assert.equal(position.safeSlot, deal.choices.find(({ points }) => points === 0).slot);
  }
});

test("both answers are unaided, and checking the same answer twice earns no extra credit", () => {
  // Includes always discarding the five, always keeping it, and both mixed choices.
  for (const first of deals[0].choices) {
    for (const second of deals[1].choices) {
      let state = initialPractice(1);
      for (const [i, card] of [first, second].entries()) {
        assert.equal(state.index, i);
        assert.equal(commitPractice(state).committed, false);
        for (const candidate of deals[i].choices) {
          const preview = practiceView(choosePracticeCard(state, candidate.slot));
          assert.doesNotMatch(preview, /id="practice-feedback"|\d of 2 safe|correct answer/i);
        }
        state = commitPractice(choosePracticeCard(state, card.slot));
        assert.equal(state.committed, true);
        assert.deepEqual(choosePracticeCard(state, deals[i].choices.find((c) => c.slot !== card.slot).slot), state);
        assert.deepEqual(commitPractice(state), state);
        if (i === 0) {
          const recorded = practiceView(state);
          assert.match(recorded, /choice recorded/i);
          assert.doesNotMatch(recorded, /safe discard|correct answer|\d of 2 safe/i);
          state = nextPractice(state);
        }
      }
      const score = Number(first.points === 0) + Number(second.points === 0);
      assert.equal(state.correctCount, score);
      assert.match(practiceView(state), new RegExp(score + " (?:of|out of) 2"));
    }
  }
});
