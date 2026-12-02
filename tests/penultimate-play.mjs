// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { act, chooseBot, evaluate, game, initEngine, memoryAdvice, score, seatGuidelines, start } from "../dist/core.js";

import { recommendedTactic, selectionHint, whatToLearn } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

// The first 55 moves of deal 27870983. Freeze them independently of future bot changes.
const moves = [
  ["rank",1,1], ["play",0], ["color",1,1], ["color",0,4], ["play",0],
  ["color",2,1], ["play",3], ["rank",5,3], ["rank",5,4], ["discard",0],
  ["rank",5,1], ["play",0], ["discard",0], ["color",4,4], ["play",3],
  ["color",1,1], ["play",3], ["color",1,3], ["play",0], ["discard",0],
  ["rank",2,3], ["discard",3], ["discard",0], ["play",2], ["discard",0],
  ["rank",3,4], ["color",4,4], ["discard",0], ["discard",0], ["play",3],
  ["rank",4,2], ["discard",3], ["rank",4,4], ["color",2,4], ["play",3],
  ["discard",0], ["discard",3], ["discard",0], ["rank",2,4], ["play",1],
  ["color",3,4], ["color",0,4], ["discard",0], ["discard",1], ["play",2],
  ["rank",3,2], ["rank",3,0], ["play",3], ["rank",4,0], ["discard",2],
  ["play",1], ["play",0], ["rank",3,1], ["color",1,0], ["discard",2],
];

function reachFinalPair() {
  game.players = 5;
  game.strategyMode = "human";
  game.rules = seatGuidelines(5, "human");
  game.useSignal = true;
  let seed = 27870983;
  const original = Math.random;
  Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  try { start(); } finally { Math.random = original; }
  for (const move of moves) act(move);
}

test("a sure play unlocks the known Yellow 5 in both feasible hidden hands", () => {
  for (const swap of [false, true]) {
    reachFinalPair();
    assert.equal(game.s.last, 2);
    assert.equal(score(game.s), 15);
    const hand = game.s.h[game.s.p];
    if (swap) [hand[1], hand[2]] = [hand[2], hand[1]];
    game.cached = null;
    const { own, rows } = evaluate(true);
    assert.equal(own[1][12], 0.5); // Green 3.
    assert.equal(own[1][17], 0.5); // Blue 3.
    assert.equal(own[3][8], 1);    // Yellow 4.
    assert.deepEqual(game.possible[1][1], [9]); // The following player knows Yellow 5.
    const other = rows.find(row => row.a.join() === "play,1");
    const setup = rows.find(row => row.a.join() === "play,3");
    assert.equal(other.playOdds, 1);
    assert.equal(setup.playOdds, 1);
    assert.equal(other.focusExact, true);
    assert.equal(setup.focusExact, true);
    assert.equal(other.focus, 16.5);
    assert.equal(other.focusDeal, swap ? 17 : 16);
    assert.equal(setup.focus, 17);
    assert.equal(setup.focusDeal, 17);
    assert.deepEqual(memoryAdvice().a, setup.a);
    assert.deepEqual(chooseBot(), setup.a);
    assert.match(selectionHint(other, "focus"), /your teammate.*final turn/);
    assert.equal(selectionHint(setup, "focus"), "");
    assert.doesNotMatch(selectionHint(other, "literal"), /your teammate.*final turn/);
    act(chooseBot());
    assert.deepEqual(chooseBot(), ["play", 1]);
    act(chooseBot());
    assert.equal(score(game.s), 17);
  }
});

function replaySurePlay(slot, swap = false) {
  reachFinalPair();
  if (swap) {
    const hand = game.s.h[game.s.p];
    [hand[1], hand[2]] = [hand[2], hand[1]];
    game.cached = null;
  }
  const { rows } = evaluate(true);
  const chosen = rows.find(row => row.a[0] === "play" && row.a[1] === slot);
  act(chosen.a);
  const entry = game.log.at(-1);
  act(chooseBot());
  return { chosen, entry };
}

test("a stronger sure play recommends the matching lesson in either lens", () => {
  for (const slot of [0, 1, 3]) {
    const { chosen, entry } = replaySurePlay(slot);
    for (const lens of ["focus", "literal"]) {
      assert.equal(recommendedTactic(entry, chosen, lens), slot === 0 ? 0 : null);
      if (slot !== 0) continue;
      const withoutWitness = entry.rows.filter(candidate => candidate.a[0] !== "play" || candidate === chosen);
      assert.equal(recommendedTactic({ ...entry, rows: withoutWitness }, chosen, lens), null);
      const tied = { ...chosen, [lens]: 17 };
      assert.equal(recommendedTactic(entry, tied, lens), null);
      const unrated = { ...chosen, [lens + "Rated"]: false };
      assert.equal(recommendedTactic(entry, unrated, lens), null);
      const overlap = { ...chosen, [lens + "Exact"]: false, [lens + "Close"]: true };
      assert.equal(recommendedTactic(entry, overlap, lens), null);
      const restricted = entry.rows.map(other => other.a[0] === "play" && other.a[1] !== 0
        ? { ...other, focusRestriction: "Excluded by the table agreement." } : other);
      assert.equal(recommendedTactic({ ...entry, rows: restricted }, chosen, lens),
        lens === "focus" ? null : 0);
    }
  }
});

test("replay compares final teammate chances from the original seat's evidence", () => {
  for (const slot of [1, 3]) {
    let previous;
    for (const swap of [false, true]) {
      const { chosen, entry } = replaySurePlay(slot, swap);
      assert.equal(entry.s.last, 2);
      assert.equal(game.s.last, 0);
      const lesson = whatToLearn(entry, chosen, "focus");
      assert.match(lesson, /Slot 4 sets up your teammate’s known Yellow 5/);
      if (slot === 1) {
        assert.match(lesson, /50% after your play.*100% after playing slot 4/);
      } else {
        assert.match(lesson, /100% after your play.*50% after playing slot [23]/);
      }
      previous ??= lesson;
      assert.equal(lesson, previous);
      assert.doesNotMatch(whatToLearn(entry, chosen, "literal"), /100%/);
    }
  }
});

test("replay gives no teammate percentage without an exact, distinct, spare-fuse comparison", () => {
  const { entry } = replaySurePlay(1);
  for (const invalidate of [
    (e, row) => { row.focusRated = false; },
    (e, row) => { row.focusExact = false; },
    e => { for (const r of e.rows) r.focusExact = false; },
    e => { e.s.f = 1; e.context.s.f = 1; },
    e => { e.context.rules.human = false; },
    e => { for (const r of e.rows.filter(r => r.a[0] === "play" && r.playOdds === 1)) r.focus = 16.5; },
  ]) {
    const changed = structuredClone(entry);
    const row = changed.rows.find(r => r.a.join() === changed.a.join());
    invalidate(changed, row);
    assert.doesNotMatch(whatToLearn(changed, row, "focus"), /50%|100%/);
  }
});

test("the replay names a follow-up only when the teammate knew its face", () => {
  const { entry, chosen } = replaySurePlay(1);
  const next = (entry.s.p + 1) % entry.s.h.length;
  entry.context.possible[next][1] = [4, 9]; // Could be a red or yellow five from the marks.
  assert.doesNotMatch(whatToLearn(entry, chosen, "focus"), /known Yellow 5/);
});
