// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseTactic, initialTactics, nextTactic, tacticsView } from "../dist/tactics.js";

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
  const resume = state => {
    const restored = initialTactics(JSON.stringify(state));
    assert.deepEqual(restored, state);
    assert.equal(tacticsView(restored), tacticsView(state));
    return restored;
  };
  for (const [level, [guided, firstCheck, secondCheck]] of solutions.entries()) {
    assert.equal(state.level, level);
    assert.equal(state.hand, 0);
    assert.equal(state.choice, null);
    assert.deepEqual(nextTactic(state), state);
    assert.deepEqual(chooseTactic(state, -1), state);
    const guideChoice = option(state, guided);
    const incorrect = resume(chooseTactic(state, 1 - guideChoice));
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
