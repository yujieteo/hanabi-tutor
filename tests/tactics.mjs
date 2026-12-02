// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseTactic, initialTactics, nextTactic, reviewTactic, tacticsView } from "../dist/tactics.js";

// Expected actions come from the stacks, public copy counts and table agreement
// in each position. Match the card or clue so button order can change.
const solutions = [
  ["Red 1", "Green 3", "A 4 that could be Red or White"],
  ["Blue 2", "Red 2 or Red 3", "A 2 that could be Yellow or Blue"],
  ["White 3", "Red 5", "Green 4"],
  ["Slot 3", "Clue Green", "Clue White"],
  ["Blue 3 or Blue 4", "Green 3, Green 4 or Green 5", "Blue 3 or Blue 5"],
];

function option(state, label) {
  const choices = [...tacticsView(state).matchAll(/data-choice="(\d+)"[^>]*>([^<]+)<\/button>/g)];
  assert.equal(choices.length, 2);
  const match = choices.find(([, , text]) => text === label);
  assert.ok(match, "Expected choice: " + label);
  return Number(match[1]);
}

function resume(state) {
  const restored = initialTactics(JSON.stringify(state));
  assert.deepEqual(restored, state);
  assert.equal(tacticsView(restored), tacticsView(state));
  return restored;
}

test("damaged or out-of-range progress opens a fresh guided hand", (t) => {
  t.mock.method(Math, "random", () => 0.75);
  for (const saved of [undefined, "", "[", "null", "1", "[]", "{}",
    '{"level":-1,"hand":0,"choice":null}', '{"level":6,"hand":0,"choice":null}',
    '{"level":1,"hand":3,"choice":null}', '{"level":1,"hand":0,"choice":2}',
    '{"level":5,"hand":1,"choice":null}', '{"level":5,"hand":0,"choice":1}',
    '{"level":2,"hand":0,"choice":null,"flipped":"false"}',
    '{"level":"2","hand":0,"choice":null}', '{"level":0,"hand":0.5,"choice":1}']) {
    assert.deepEqual(initialTactics(saved), initialTactics());
  }
});

test("all five tactics require an unassisted check and preserve progress at each step", (t) => {
  t.mock.method(Math, "random", () => 0.75);
  let state = initialTactics();
  for (const [level, [guided, firstCheck, secondCheck]] of solutions.entries()) {
    assert.equal(state.level, level);
    assert.equal(state.hand, 0);
    assert.equal(state.choice, null);
    assert.deepEqual(nextTactic(state), state);
    assert.deepEqual(chooseTactic(state, -1), state);
    const guideChoice = option(state, guided);
    const incorrect = resume(chooseTactic(state, 1 - guideChoice));
    assert.deepEqual(incorrect.missed, Array.from({ length: level + 1 }, (_, i) => i));
    assert.match(tacticsView(incorrect), /Look again/);
    assert.deepEqual(chooseTactic(incorrect, guideChoice), incorrect);
    state = nextTactic(incorrect);
    assert.equal(state.hand, 0);
    state = resume(nextTactic(chooseTactic(state, guideChoice)));
    assert.equal(state.level, level);
    assert.match(tacticsView(state), /Your check/);
    assert.doesNotMatch(tacticsView(state), /id="tactic-feedback"/);
    const checkChoice = option(state, firstCheck);
    const direct = nextTactic(chooseTactic(state, checkChoice));
    assert.equal(direct.level, level + 1);
    const firstFacts = tacticsView(state);
    state = resume(nextTactic(chooseTactic(state, 1 - checkChoice)));
    assert.equal(state.level, level);
    assert.notEqual(tacticsView(state), firstFacts);
    assert.doesNotMatch(tacticsView(state), /id="tactic-feedback"/);
    const alternateChoice = option(state, secondCheck);
    const solved = resume(chooseTactic(state, alternateChoice));
    assert.match(tacticsView(solved), /Correct/);
    state = resume(nextTactic(solved));
    assert.deepEqual(state, direct);
  }
  assert.match(tacticsView(state), /Five tactics complete/);
  assert.doesNotMatch(tacticsView(state), /data-click="tactic-choice"/);
  assert.deepEqual(nextTactic(state), state);
  assert.deepEqual(chooseTactic(state, 0), state);
});

test("displayed order is independent of the solution and fixed while resuming a hand", (t) => {
  const rng = t.mock.method(Math, "random", () => 0.1);
  const first = initialTactics();
  rng.mock.mockImplementation(() => 0.9);
  const second = initialTactics();
  assert.notEqual(option(first, "Red 1"), option(second, "Red 1"));
  for (const state of [first, second]) {
    const correct = option(state, "Red 1");
    const chosen = chooseTactic(state, correct);
    assert.equal(option(chosen, "Red 1"), correct);
    assert.equal(option(initialTactics(JSON.stringify(chosen)), "Red 1"), correct);
    assert.equal(nextTactic(chosen).hand, 1);
  }
});

function finishCourse(missChecks) {
  let state = initialTactics();
  for (const [guide, first, alternate] of solutions) {
    state = nextTactic(chooseTactic(state, option(state, guide)));
    const answer = option(state, first);
    if (missChecks) {
      state = nextTactic(chooseTactic(state, 1 - answer));
      state = nextTactic(chooseTactic(state, option(state, alternate)));
    } else {
      state = nextTactic(chooseTactic(state, answer));
    }
  }
  return state;
}

test("a perfect course finishes without a review prompt", () => {
  const completed = resume(finishCourse(false));
  assert.deepEqual(completed.missed, []);
  assert.equal(completed.reviewing, false);
  assert.doesNotMatch(tacticsView(completed), /data-click="tactic-review"/);
  assert.deepEqual(reviewTactic(completed), completed);
});

test("targeted review independently clears each missed skill on a fresh hand", () => {
  let state = resume(finishCourse(true));
  const reviewSolutions = ["Blue 2 or Yellow 1", "White 1 or White 4", "Red 4", "Clue Yellow", "The red card"];
  for (const [i, correctLabel] of reviewSolutions.entries()) {
    const remaining = solutions.map((_, index) => index).slice(i);
    assert.deepEqual(state.missed, remaining);
    assert.match(tacticsView(state), /data-click="tactic-review"/);
    const fresh = resume(reviewTactic(state));
    assert.equal(fresh.reviewing, true);
    assert.equal(fresh.hand, 3);
    assert.doesNotMatch(tacticsView(fresh), /id="tactic-feedback"/);
    const answer = option(fresh, correctLabel);
    const cleared = resume(nextTactic(chooseTactic(fresh, answer)));
    assert.equal(cleared.reviewing, false);
    assert.deepEqual(cleared.missed, remaining.slice(1));

    const miss = resume(chooseTactic(fresh, 1 - answer));
    assert.deepEqual(miss.missed, remaining);
    assert.match(tacticsView(miss), /Look again/);
    assert.deepEqual(chooseTactic(miss, answer), miss);
    const changed = resume(nextTactic(miss));
    assert.equal(changed.reviewing, true);
    assert.deepEqual(changed.missed, remaining);
    assert.notEqual(changed.hand, fresh.hand);
    assert.doesNotMatch(tacticsView(changed), /id="tactic-feedback"/);
    state = resume(nextTactic(chooseTactic(changed, option(changed, solutions[i][changed.hand]))));
    assert.deepEqual(state.missed, cleared.missed);
    assert.equal(state.reviewing, false);
    assert.equal(state.level, solutions.length);
  }
  assert.doesNotMatch(tacticsView(state), /data-click="tactic-review"/);
});
